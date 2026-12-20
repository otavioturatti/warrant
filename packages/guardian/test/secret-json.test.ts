/**
 * A secret file that is not valid JSON does not put a piece of the secret in
 * the error (verification of 20/12, N3). V8's message for an unexpected
 * character quotes about 10 characters on each side of it, so a share.json
 * in clear text with one wrong character printed 8 hex characters of the
 * share. The errors name the file and, when V8 gives it, the position.
 */

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { initIdentity } from "../src/identity.js";
import { readSecretJson } from "../src/home.js";
import { ForeignKeyError, type KeyProtector, type ProtectorRecord } from "../src/keystore/protector.js";
import { closeVaults, openVault, useVault } from "../src/keystore/vault.js";
import { loadShare } from "../src/secrets.js";

const made: string[] = [];
after(() => {
  closeVaults();
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

const CONTRACT = "CAX5XZXMSXRMJ4DKCVSDPFUQ246WFS2UZKYGKOWTOBGVAYSZGMUHMX7Y";
const SECRET = "1d2c3b4a59687766554433221100ffeeddccbbaa99887766554433221100ffe0";
/** share.json with an `x` before the string of the share: V8 quotes the characters around it. */
const BROKEN = `{"contract":"${CONTRACT}","epoch":1,"index":1,"share":x"${SECRET}","savedAt":"2026-12-20T00:00:00Z"}`;

/** The error does not hold any 6 characters of the secret in a row, and names the file. */
function noEcho(file: string) {
  return (e: Error) => {
    for (let i = 0; i + 6 <= SECRET.length; i += 1) {
      assert.ok(!e.message.includes(SECRET.slice(i, i + 6)), `the message echoes the share: ${e.message}`);
    }
    assert.ok(e.message.includes(file), `the message names the file: ${e.message}`);
    assert.match(e.message, /not valid JSON/);
    assert.equal((e as Error & { cause?: unknown }).cause, undefined, "the parser's error is not kept as a cause");
    return true;
  };
}

function folder() {
  const home = join(mkdtempSync(join(tmpdir(), "warrant-n3-")), "home");
  made.push(home);
  const dir = join(home, "instances", CONTRACT);
  mkdirSync(dir, { recursive: true });
  return { home, share: join(dir, "share.json") };
}

/** The system keystore, in memory. */
class FakeKeystore implements KeyProtector {
  readonly name = "secret-service" as const;
  readonly keys = new Map<string, Buffer>();
  available() {
    return true;
  }
  protect(k: Buffer, id: string): ProtectorRecord {
    this.keys.set(id, Buffer.from(k));
    return { fake: "1" };
  }
  unprotect(_r: ProtectorRecord, id: string): Buffer {
    const k = this.keys.get(id);
    if (!k) throw new ForeignKeyError("not here");
    return Buffer.from(k);
  }
  forget() {}
}

test("a share.json in clear text that is not valid JSON does not echo the share (verification 20/12, N3)", () => {
  const { home, share } = folder();
  writeFileSync(share, BROKEN);
  assert.throws(() => loadShare(home, CONTRACT), noEcho(share));
});

test("the migration of a clear folder does not echo a share.json that is not valid JSON (verification 20/12, N3)", async () => {
  const { home, share } = folder();
  useVault(openVault(home, { env: { WARRANT_KEYSTORE: "off" }, platform: "linux" }));
  await initIdentity(home, { label: "g1", fund: async () => "funded" });
  closeVaults();
  writeFileSync(share, BROKEN);
  const fake = new FakeKeystore();
  assert.throws(() => openVault(home, { env: {}, platform: "linux", protector: () => fake }), noEcho(share));
});

test("the error of a secret file that is not valid JSON says the file and the position, in both languages (verification 20/12, N3)", async () => {
  const { home, share } = folder();
  // Cut short after the share: the parser says where it stopped, which is the end of the text.
  const cut = `{"contract":"${CONTRACT}","epoch":1,"index":1,"share":"${SECRET}"`;
  writeFileSync(share, cut);
  let message = "";
  assert.throws(() => loadShare(home, CONTRACT), (e: Error) => ((message = e.message), noEcho(share)(e)));
  assert.equal(message, `${share}: not valid JSON (at position ${cut.length})`);
  const { errorText } = await import("../src/messages.js");
  assert.match(errorText("pt", message), /share\.json: não é um JSON válido \(na posição \d+\)$/);
  assert.match(errorText("pt", `${share}: not valid JSON`), /share\.json: não é um JSON válido$/);
});

test("an encrypted secret whose clear text is not valid JSON does not echo it (verification 20/12, N3)", async () => {
  const { home, share } = folder();
  const fake = new FakeKeystore();
  const vault = useVault(openVault(home, { env: {}, platform: "linux", protector: () => fake }));
  writeFileSync(share, vault.seal(BROKEN));
  assert.throws(() => readSecretJson(share), noEcho(share));
  closeVaults();
});
