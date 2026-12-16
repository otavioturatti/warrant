/**
 * The optional backup (npm run guardian -- backup <file> and restore <file>):
 * the secret sealed with a passphrase, so it can be put back on another
 * computer or account, where the system keystore of that computer protects
 * it again.
 */

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, test } from "node:test";

import { parseArgs } from "../src/args.js";
import { initIdentity, loadIdentity } from "../src/identity.js";
import { exportBackup, importBackup, runBackup, runRestore } from "../src/keystore/backup.js";
import { ForeignKeyError, type KeyProtector, type ProtectorName, type ProtectorRecord } from "../src/keystore/protector.js";
import type { KeystoreIO } from "../src/keystore/session.js";
import { closeVaults, openVault, useVault, type VaultContext } from "../src/keystore/vault.js";
import { errorText } from "../src/messages.js";
import { sealText } from "../src/passphrase.js";
import { loadShare, saveShare } from "../src/secrets.js";
import { saveTold } from "../src/told.js";

const made: string[] = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
afterEach(() => {
  closeVaults();
  delete process.env.WARRANT_BACKUP_PASSPHRASE_FILE;
});
const dir = () => {
  const d = mkdtempSync(join(tmpdir(), "warrant-backup-"));
  made.push(d);
  return d;
};

const PASS = "a backup passphrase 5d1e";
const FAST = { N: 1024, r: 8, p: 1 };
const CONTRACT = "CBAHK4VD5U2RD6GNHFRNEY6IDB764MQOKLXFZXUGGKQC3ZDXMBDNUPSO";
const fund = async () => "funded" as const;

class Fake implements KeyProtector {
  readonly keys = new Map<string, Buffer>();
  constructor(readonly name: ProtectorName) {}
  available() {
    return true;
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

/** One computer: its own DPAPI. */
const computer = (): VaultContext => {
  const dpapi = new Fake("dpapi");
  return { env: {}, platform: "win32", protector: () => dpapi };
};

async function guardianOn(ctx: VaultContext) {
  const home = join(dir(), ".warrant");
  useVault(openVault(home, ctx));
  const r = await initIdentity(home, { label: "Ana", fund });
  saveShare(home, CONTRACT, { epoch: 1, index: 2, share: 0xabcdefn });
  saveTold(home, CONTRACT, { groupKey: "ff", trails: [] });
  return { home, address: r.identity.address, secret: r.identity.keypair.secret() };
}

test("backup then restore on another computer: the same identity and share, protected there by that computer's keystore", async () => {
  const a = await guardianOn(computer());
  const file = join(dir(), "warrant-backup.json");
  assert.deepEqual(exportBackup(a.home, file, PASS, FAST), { address: a.address, files: 3 });
  const text = readFileSync(file, "utf8");
  const b = JSON.parse(text) as { warrantBackup: number; address: string; files: number; sealed: { kdf: { name: string } } };
  assert.equal(b.warrantBackup, 1);
  assert.equal(b.address, a.address);
  assert.equal(b.files, 3);
  assert.equal(b.sealed.kdf.name, "scrypt");
  for (const s of [a.secret, "stellarSecret", "x25519Secret", "abcdef", '"share"']) assert.ok(!text.includes(s), `${s} in clear`);
  if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o600);

  closeVaults();
  const other = computer();
  const home2 = join(dir(), ".warrant");
  useVault(openVault(home2, other));
  assert.deepEqual(importBackup(home2, file, PASS), { address: a.address, written: 3, kept: 0 });
  assert.equal(loadIdentity(home2)!.address, a.address);
  assert.equal(loadShare(home2, CONTRACT)!.share, 0xabcdefn);
  assert.match(readFileSync(join(home2, "card.txt"), "utf8"), new RegExp(a.address));
  assert.equal((JSON.parse(readFileSync(join(home2, "keystore.json"), "utf8")) as { backend: string }).backend, "dpapi");
  assert.ok(!readFileSync(join(home2, "identity.json"), "utf8").includes(a.secret));
});

test("backup refuses to overwrite a file; restore refuses a wrong passphrase, another identity and entries outside the folder", async () => {
  const ctx = computer();
  const a = await guardianOn(ctx);
  const file = join(dir(), "b.json");
  writeFileSync(file, "keep me");
  assert.throws(() => exportBackup(a.home, file, PASS, FAST), /^Error: backup: .+b\.json already exists; choose a new file name$/);
  assert.equal(readFileSync(file, "utf8"), "keep me");
  const good = join(dir(), "good.json");
  exportBackup(a.home, good, PASS, FAST);
  assert.throws(() => importBackup(a.home, good, "not the passphrase"), /good\.json does not open with this passphrase/);

  closeVaults();
  const b = await guardianOn(computer());
  assert.throws(() => importBackup(b.home, good, PASS), (e: Error) => {
    assert.equal(e.message, `restore: ${b.home} already holds the guardian identity ${b.address}; the backup holds ${a.address}. Restore into another folder (WARRANT_HOME) or move this one away first`);
    assert.match(errorText("pt", e.message), /^restore: .+ já tem a identidade de guardião /);
    return true;
  });

  const evil = join(dir(), "evil.json");
  const sealed = JSON.parse(sealText(JSON.stringify({ files: { "identity.json": {}, "../outside.json": { x: 1 } } }), PASS, FAST)) as unknown;
  writeFileSync(evil, JSON.stringify({ warrantBackup: 1, createdAt: "x", address: "G", files: 2, sealed }));
  assert.throws(() => importBackup(join(dir(), ".warrant"), evil, PASS), /^Error: restore: .+evil\.json holds an entry this version does not restore: \.\.\/outside\.json$/);
  writeFileSync(evil, "{}");
  assert.throws(() => importBackup(join(dir(), ".warrant"), evil, PASS), /^Error: restore: .+evil\.json is not a Warrant backup$/);
});

test("restore over the same identity keeps the files this computer already has (a newer share is never replaced by an older one)", async () => {
  const ctx = computer();
  const a = await guardianOn(ctx);
  const file = join(dir(), "b.json");
  exportBackup(a.home, file, PASS, FAST);
  saveShare(a.home, CONTRACT, { epoch: 2, index: 2, share: 0x1234n });
  assert.deepEqual(importBackup(a.home, file, PASS), { address: a.address, written: 0, kept: 3 });
  assert.equal(loadShare(a.home, CONTRACT)!.epoch, 2);
});

test("the commands: the passphrase from WARRANT_BACKUP_PASSPHRASE_FILE or typed at a terminal; without either, a clear error", async () => {
  const ctx = computer();
  const a = await guardianOn(ctx);
  const noTerminal: KeystoreIO = { terminal: false, ask: async () => assert.fail("no question without a terminal"), say: () => undefined };
  const file = join(dir(), "b.json");
  await assert.rejects(runBackup(a.home, file, "en", noTerminal, FAST), /^Error: backup needs a passphrase: run it in a terminal to type one, or set WARRANT_BACKUP_PASSPHRASE_FILE to a file that holds it$/);
  assert.equal(existsSync(file), false);
  const passFile = join(dir(), "pass.txt");
  writeFileSync(passFile, `${PASS}\n`);
  process.env.WARRANT_BACKUP_PASSPHRASE_FILE = passFile;
  const said: string[] = [];
  await runBackup(a.home, file, "pt", { terminal: false, ask: async () => "", say: (l) => said.push(l) }, FAST);
  assert.match(said.join("\n"), /^Cópia de segurança gravada em .+b\.json \(3 arquivos, guardião G[A-Z0-9]{55}\)\./);
  delete process.env.WARRANT_BACKUP_PASSPHRASE_FILE;

  closeVaults();
  const home2 = join(dir(), ".warrant");
  useVault(openVault(home2, computer()));
  const asked: string[] = [];
  const typed = ["wrong passphrase 1", PASS];
  const out: string[] = [];
  await runRestore(home2, file, "pt", { terminal: true, ask: async (q) => (asked.push(q), typed.shift()!), say: (l) => out.push(l) });
  assert.deepEqual(asked, ["Senha da cópia de segurança (não aparece ao digitar):", "Senha da cópia de segurança (não aparece ao digitar):"]);
  assert.ok(out.includes("Senha errada."));
  assert.match(out.join("\n"), new RegExp(`Segredo restaurado em .+ \\(guardião ${a.address}\\): 3 arquivos gravados\\.`, "m"));
});

test("args: backup and restore take one file name", () => {
  assert.deepEqual(parseArgs(["backup", "copy.json"]), { command: "backup", file: "copy.json" });
  assert.deepEqual(parseArgs(["restore", "D:\\copy.json"]), { command: "restore", file: "D:\\copy.json" });
  assert.throws(() => parseArgs(["backup"]), /^Error: backup needs a file name: npm run guardian -- backup <file>$/);
  assert.throws(() => parseArgs(["restore", "a", "b"]), /unexpected argument "b"/);
  assert.match(errorText("pt", "backup needs a file name: npm run guardian -- backup <file>"), /^backup precisa do nome de um arquivo/);
});
