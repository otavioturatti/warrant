/**
 * Optional encryption of the guardian's secret files with a passphrase
 * (WARRANT_PASSPHRASE_FILE or WARRANT_PASSPHRASE). Off by default: the files
 * stay JSON in clear text and nothing asks for a passphrase, so the commands
 * of the guardian guides do not change.
 */

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";

import { readSecretJson, writeSecretJson } from "../src/home.js";
import { initIdentity, loadIdentity } from "../src/identity.js";
import { errorText } from "../src/messages.js";
import { openSealedText, passphraseFromEnv, passphraseSource, sealText, SEAL_DEFAULTS } from "../src/passphrase.js";
import { loadShare, saveShare } from "../src/secrets.js";

const made: string[] = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
const fresh = () => {
  const d = mkdtempSync(join(tmpdir(), "warrant-pass-"));
  made.push(d);
  return join(d, "home");
};

const PASS = "correct horse battery staple 7f3a";
const OTHER = "a different passphrase 91c2";
const fund = async () => "funded" as const;

afterEach(() => {
  delete process.env.WARRANT_PASSPHRASE;
  delete process.env.WARRANT_PASSPHRASE_FILE;
});

const FAST = { N: 1024, r: 8, p: 1 };

test("seal: ChaCha20-Poly1305 under a scrypt key; the text comes back, the nonce and salt are fresh, the header is bound", () => {
  const a = sealText('{"x":1}', PASS, FAST);
  const b = sealText('{"x":1}', PASS, FAST);
  assert.equal(openSealedText(a, PASS), '{"x":1}');
  const fa = JSON.parse(a) as Record<string, unknown> & { kdf: { salt: string; N: number } };
  const fb = JSON.parse(b) as typeof fa;
  assert.equal(fa.warrantSealed, 1);
  assert.equal(fa.cipher, "chacha20-poly1305");
  assert.equal(fa.kdf.N, 1024);
  assert.notEqual(fa.nonce, fb.nonce);
  assert.notEqual(fa.kdf.salt, fb.kdf.salt);
  assert.ok(!a.includes('"x"'), "nothing of the text in clear");
  assert.throws(() => openSealedText(a, OTHER), /does not open with this passphrase/);
  const tampered = { ...fa, ciphertext: (fa.ciphertext as string).replace(/^./, (c) => (c === "0" ? "1" : "0")) };
  assert.throws(() => openSealedText(JSON.stringify(tampered), PASS), /does not open with this passphrase/);
  const header = { ...fa, kdf: { ...fa.kdf, N: 2048 } };
  assert.throws(() => openSealedText(JSON.stringify(header), PASS), /does not open with this passphrase/);
  assert.throws(() => openSealedText(JSON.stringify({ ...fa, kdf: { ...fa.kdf, N: 2 ** 30 } }), PASS), /unsupported scrypt parameters/);
  assert.deepEqual(SEAL_DEFAULTS, { N: 2 ** 17, r: 8, p: 1 });
});

test("default: without a passphrase the files are clear JSON, as before", () => {
  const home = fresh();
  writeSecretJson(join(home, "x.json"), { a: 1 });
  assert.deepEqual(JSON.parse(readFileSync(join(home, "x.json"), "utf8")), { a: 1 });
  assert.equal(passphraseSource(process.env), null);
  assert.equal(passphraseFromEnv(process.env), null);
});

test("with WARRANT_PASSPHRASE: identity.json and share.json are sealed on disk and read back", async () => {
  process.env.WARRANT_PASSPHRASE = PASS;
  const home = fresh();
  const r = await initIdentity(home, { label: "g1", fund });
  const disk = readFileSync(join(home, "identity.json"), "utf8");
  assert.equal((JSON.parse(disk) as { warrantSealed?: number }).warrantSealed, 1);
  assert.equal((JSON.parse(disk) as { kdf: { N: number } }).kdf.N, 2 ** 17);
  assert.ok(!disk.includes("stellarSecret") && !disk.includes(r.identity.keypair.secret()), "no secret in clear");
  assert.equal(loadIdentity(home)!.address, r.identity.address);
  saveShare(home, "CXYZ", { epoch: 1, index: 2, share: 123456789n });
  const share = readFileSync(join(home, "instances", "CXYZ", "share.json"), "utf8");
  assert.ok(!share.includes('"share"'), "no share in clear");
  assert.equal(loadShare(home, "CXYZ")!.share, 123456789n);
  assert.equal(passphraseSource(process.env), "WARRANT_PASSPHRASE");
});

test("a sealed file without the passphrase, or with a wrong one, stops with a clear error that never shows a passphrase", async () => {
  process.env.WARRANT_PASSPHRASE = PASS;
  const home = fresh();
  await initIdentity(home, { fund });
  delete process.env.WARRANT_PASSPHRASE;
  assert.throws(() => loadIdentity(home), (e: Error) => {
    assert.match(e.message, /identity\.json is encrypted with a passphrase: set WARRANT_PASSPHRASE_FILE to a file that holds it \(or WARRANT_PASSPHRASE\) and run the command again$/);
    return true;
  });
  process.env.WARRANT_PASSPHRASE = OTHER;
  assert.throws(() => loadIdentity(home), (e: Error) => {
    assert.match(e.message, /identity\.json does not open with this passphrase \(a wrong passphrase, or the file was changed\)$/);
    assert.ok(!e.message.includes(PASS) && !e.message.includes(OTHER));
    return true;
  });
});

test("WARRANT_PASSPHRASE_FILE: the passphrase comes from a file (one final newline ignored) and opens what WARRANT_PASSPHRASE sealed", async () => {
  const dir = join(fresh(), "..");
  const file = join(dir, "pass.txt");
  writeFileSync(file, `${PASS}\r\n`);
  process.env.WARRANT_PASSPHRASE = PASS;
  const home = fresh();
  const r = await initIdentity(home, { fund });
  delete process.env.WARRANT_PASSPHRASE;
  process.env.WARRANT_PASSPHRASE_FILE = file;
  assert.equal(passphraseSource(process.env), "WARRANT_PASSPHRASE_FILE");
  assert.equal(loadIdentity(home)!.address, r.identity.address);
});

test("a passphrase that is set wrong stops before anything is read or written", () => {
  process.env.WARRANT_PASSPHRASE = PASS;
  process.env.WARRANT_PASSPHRASE_FILE = "/nowhere";
  assert.throws(() => passphraseFromEnv(process.env), /^Error: set WARRANT_PASSPHRASE_FILE or WARRANT_PASSPHRASE, not both$/);
  delete process.env.WARRANT_PASSPHRASE;
  assert.throws(() => passphraseFromEnv(process.env), /^Error: WARRANT_PASSPHRASE_FILE: cannot read \/nowhere$/);
  delete process.env.WARRANT_PASSPHRASE_FILE;
  process.env.WARRANT_PASSPHRASE = "short";
  assert.throws(() => passphraseFromEnv(process.env), /^Error: the passphrase in WARRANT_PASSPHRASE is shorter than 8 characters$/);
  process.env.WARRANT_PASSPHRASE = "";
  assert.throws(() => passphraseFromEnv(process.env), /^Error: the passphrase in WARRANT_PASSPHRASE is shorter than 8 characters$/);
  assert.throws(() => writeSecretJson(join(fresh(), "x.json"), { a: 1 }), /shorter than 8 characters/);
});

test("a clear file read while a passphrase is set is sealed in place (turning encryption on later)", async () => {
  const home = fresh();
  const r = await initIdentity(home, { fund });
  saveShare(home, "CXYZ", { epoch: 1, index: 1, share: 42n });
  process.env.WARRANT_PASSPHRASE = PASS;
  assert.equal(loadIdentity(home)!.address, r.identity.address);
  assert.equal(loadShare(home, "CXYZ")!.share, 42n);
  for (const f of [join(home, "identity.json"), join(home, "instances", "CXYZ", "share.json")]) {
    assert.equal((JSON.parse(readFileSync(f, "utf8")) as { warrantSealed?: number }).warrantSealed, 1, f);
  }
  assert.deepEqual(readSecretJson(join(home, "missing.json")), null);
});

test("the passphrase errors read in Portuguese too", () => {
  const msgs = [
    "/h/.warrant/identity.json is encrypted with a passphrase: set WARRANT_PASSPHRASE_FILE to a file that holds it (or WARRANT_PASSPHRASE) and run the command again",
    "/h/.warrant/identity.json does not open with this passphrase (a wrong passphrase, or the file was changed)",
    "set WARRANT_PASSPHRASE_FILE or WARRANT_PASSPHRASE, not both",
    "WARRANT_PASSPHRASE_FILE: cannot read /nowhere",
    "the passphrase in WARRANT_PASSPHRASE is shorter than 8 characters",
  ];
  for (const m of msgs) {
    const pt = errorText("pt", m);
    assert.doesNotMatch(pt, /texto técnico em inglês/, m);
    assert.match(pt, /senha|WARRANT_PASSPHRASE/, m);
  }
  assert.match(errorText("pt", msgs[0]!), /^\/h\/\.warrant\/identity\.json está cifrado com uma senha/);
});

test("the guardian README documents both variables, the parameters and the Windows permissions", () => {
  const readme = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../README.md"), "utf8");
  for (const s of ["WARRANT_PASSPHRASE_FILE", "WARRANT_PASSPHRASE`", "N = 2^17, r = 8, p = 1", "ChaCha20-Poly1305", "icacls", "Off by default"]) assert.ok(readme.includes(s), s);
});
