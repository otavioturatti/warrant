/**
 * The start of every guardian command (src/keystore/session.ts): which
 * commands open the vault, the passphrase asked at a terminal when the system
 * has no keystore, and the lines that tell the guardian where the secret is.
 */

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, test } from "node:test";

import { initIdentity } from "../src/identity.js";
import { ForeignKeyError, type KeyProtector, type ProtectorName, type ProtectorRecord } from "../src/keystore/protector.js";
import { keystoreLine, needsVault, noteLines, openKeystore, type KeystoreIO } from "../src/keystore/session.js";
import { closeVaults, openVault, useVault, type VaultContext } from "../src/keystore/vault.js";

const made: string[] = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
afterEach(() => closeVaults());
const fresh = () => {
  const d = mkdtempSync(join(tmpdir(), "warrant-session-"));
  made.push(d);
  return join(d, "home");
};
const fund = async () => "funded" as const;

class Fake implements KeyProtector {
  readonly keys = new Map<string, Buffer>();
  constructor(
    readonly name: ProtectorName,
    public up: boolean,
  ) {}
  available() {
    return this.up;
  }
  protect(k: Buffer, id: string): ProtectorRecord {
    this.keys.set(id, Buffer.from(k));
    return {};
  }
  unprotect(_r: ProtectorRecord, id: string): Buffer {
    const k = this.keys.get(id);
    if (!k) throw new ForeignKeyError("none");
    return k;
  }
  forget() {}
}

/** A server: no system keystore at all. */
const server = (): VaultContext => ({ env: {}, platform: "linux", protector: () => new Fake("secret-service", false), params: { N: 1024, r: 8, p: 1 } });
const windows = (): VaultContext => {
  const dpapi = new Fake("dpapi", true);
  return { env: {}, platform: "win32", protector: () => dpapi };
};

/** A terminal that answers from a script and records what it shows. */
function terminal(answers: string[], isTerminal = true): KeystoreIO & { shown: string[]; asked: string[] } {
  const shown: string[] = [];
  const asked: string[] = [];
  return {
    terminal: isTerminal,
    ask: async (q) => {
      asked.push(q);
      const a = answers.shift();
      if (a === undefined) throw new Error(`unexpected question: ${q}`);
      return a;
    },
    say: (l) => shown.push(l),
    shown,
    asked,
  };
}

test("which commands open the vault: everything that reads or writes a secret; status on a computer without an identity sets nothing up", () => {
  const home = fresh();
  assert.equal(needsVault(home, "help"), false);
  assert.equal(needsVault(home, "status"), false);
  assert.equal(needsVault(home, "next"), false);
  for (const c of ["init", "interactive", "restore"]) assert.equal(needsVault(home, c), true, c);
});

test("a computer whose system keystore answers: nothing is asked, nothing extra is said on a new folder", async () => {
  const home = fresh();
  const io = terminal([]);
  const v = await openKeystore(home, "pt", "init", io, windows());
  assert.equal(v!.backend, "dpapi");
  assert.deepEqual(io.asked, []);
  assert.deepEqual(io.shown, []);
  assert.equal(keystoreLine("dpapi", "pt"), "Segredo protegido pelo cofre do sistema: DPAPI do Windows (esta conta do Windows neste computador).");
  assert.equal(keystoreLine("dpapi", "en"), "Secret protected by the system keystore: Windows DPAPI (this Windows account on this computer).");
  assert.equal(keystoreLine("passphrase", "pt"), "Segredo cifrado com uma senha (scrypt, funciona em qualquer sistema).");
  assert.equal(keystoreLine(null, "pt"), null, "WARRANT_KEYSTORE=off says nothing");
});

test("no system keystore and no terminal: the command stops with the list of choices, nothing asked or written", async () => {
  const home = fresh();
  const io = terminal([], false);
  await assert.rejects(openKeystore(home, "pt", "init", io, server()), /no system keystore answers on this computer .*WARRANT_PASSPHRASE_FILE.*WARRANT_KEYSTORE=off/);
  assert.deepEqual(io.asked, []);
  assert.equal(existsSync(home), false);
});

test("no system keystore at a terminal: create a passphrase (8 characters or more, typed twice), then the portable backend", async () => {
  const home = fresh();
  const io = terminal(["short", "a long passphrase", "a different one!!", "a long passphrase", "a long passphrase"]);
  const v = await openKeystore(home, "pt", "init", io, server());
  assert.equal(v!.backend, "passphrase");
  assert.deepEqual(io.asked, ["Senha nova (não aparece ao digitar):", "Senha nova (não aparece ao digitar):", "Repita a senha:", "Senha nova (não aparece ao digitar):", "Repita a senha:"]);
  assert.match(io.shown[0]!, /^Nenhum cofre de segredos do sistema respondeu neste computador\. Para a sua parte da chave não ficar em texto claro, crie uma senha/);
  assert.ok(io.shown.includes("A senha precisa de pelo menos 8 caracteres."));
  assert.ok(io.shown.includes("As duas senhas não são iguais. Tente de novo."));
  assert.ok(existsSync(join(home, "keystore.json")));
});

test("a folder under a passphrase at a terminal: the passphrase is asked (a wrong one again, up to three times)", async () => {
  const home = fresh();
  const ctx = server();
  useVault(openVault(home, { ...ctx, typed: "the right passphrase" }));
  await initIdentity(home, { fund });
  closeVaults();
  const io = terminal(["a wrong passphrase", "the right passphrase"]);
  const v = await openKeystore(home, "en", "status", io, ctx);
  assert.equal(v!.backend, "passphrase");
  assert.deepEqual(io.asked, ["Warrant passphrase (not shown):", "Warrant passphrase (not shown):"]);
  assert.deepEqual(io.shown, ["Wrong passphrase."]);
  closeVaults();
  await assert.rejects(openKeystore(home, "en", "status", terminal(["x1234567", "x1234567", "x1234567"]), ctx), /does not open with this passphrase/);
});

test("a folder in clear text: migrated on the next command, said once", async () => {
  const home = fresh();
  useVault(openVault(home, { env: { WARRANT_KEYSTORE: "off" } }));
  await initIdentity(home, { fund });
  closeVaults();
  const io = terminal([]);
  const v = await openKeystore(home, "pt", "status", io, windows());
  assert.deepEqual(io.shown, [`Os arquivos secretos de ${home} foram cifrados com DPAPI do Windows (esta conta do Windows neste computador); as cópias antigas foram apagadas.`]);
  assert.deepEqual(noteLines(v!, "en"), [`The secret files in ${home} are now encrypted with Windows DPAPI (this Windows account on this computer); the old copies were removed.`]);
});
