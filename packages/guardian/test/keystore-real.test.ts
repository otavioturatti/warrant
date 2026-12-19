/**
 * The system keystore of the computer the tests run on, for real: Windows
 * DPAPI, the macOS keychain (in a throwaway keychain file) and the Secret
 * Service on Linux (when a session with an unlocked keyring answers). Each
 * test skips on the other systems. With WARRANT_REQUIRE_REAL_KEYSTORE=1 (the
 * CI matrix sets it) a skip of this system's own backend is a failure.
 */

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import { initIdentity, loadIdentity } from "../src/identity.js";
import { dpapiProtector } from "../src/keystore/dpapi.js";
import { keychainProtector } from "../src/keystore/keychain.js";
import { ForeignKeyError, KeystoreUnavailableError, type KeyProtector } from "../src/keystore/protector.js";
import { runProcess } from "../src/keystore/run.js";
import { secretServiceProtector } from "../src/keystore/secret-service.js";
import { closeVaults, defaultProtector, openVault, systemBackends, useVault, type Vault } from "../src/keystore/vault.js";

const required = process.env.WARRANT_REQUIRE_REAL_KEYSTORE === "1";
const keyId = () => randomBytes(16).toString("hex");

function skipOrFail(t: TestContext, why: string): void {
  if (required) assert.fail(`the real keystore of this system did not run: ${why}`);
  t.skip(why);
}

/** Protect, open, forget, and then the key is gone. */
function roundTrip(p: KeyProtector): void {
  const key = randomBytes(32);
  const id = keyId();
  const rec = p.protect(key, id);
  for (const v of Object.values(rec)) assert.ok(!v.includes(key.toString("hex")) && !v.includes(key.toString("base64")), "no key in clear in the record");
  assert.deepEqual(p.unprotect(rec, id), key);
  p.forget(rec, id);
  if (p.name !== "dpapi") assert.throws(() => p.unprotect(rec, id), ForeignKeyError);
}

test("real DPAPI (Windows): protect and open; another entropy or a changed blob does not open", { skip: process.platform !== "win32" && "Windows only" }, () => {
  const p = dpapiProtector();
  assert.equal(p.available(), true);
  roundTrip(p);
  const key = randomBytes(32);
  const rec = p.protect(key, keyId());
  assert.ok(rec.blob!.length > 100);
  assert.throws(() => dpapiProtector({ entropy: "another entropy" }).unprotect(rec, ""), ForeignKeyError);
  const b = Buffer.from(rec.blob!, "base64");
  b.writeUInt8(b.readUInt8(b.length - 20) ^ 0x01, b.length - 20);
  assert.throws(() => p.unprotect({ ...rec, blob: b.toString("base64") }, ""), ForeignKeyError);
});

test("real keychain (macOS): add, read back and delete in a throwaway keychain file", { skip: process.platform !== "darwin" && "macOS only" }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), "warrant-kc-"));
  const kc = join(dir, "warrant-test.keychain");
  // The password of this throwaway keychain file only; it protects nothing else.
  const pw = randomBytes(12).toString("hex");
  try {
    const made = runProcess("/usr/bin/security", ["create-keychain", "-p", pw, kc]);
    if (made.status !== 0) return skipOrFail(t, `security create-keychain: ${made.stderr.trim()}`);
    runProcess("/usr/bin/security", ["unlock-keychain", "-p", pw, kc]);
    runProcess("/usr/bin/security", ["set-keychain-settings", kc]);
    const p = keychainProtector({ keychain: kc });
    assert.equal(p.available(), true);
    roundTrip(p);
  } finally {
    runProcess("/usr/bin/security", ["delete-keychain", kc]);
    rmSync(dir, { recursive: true, force: true });
  }
});

test("real Secret Service (Linux): store, look up and clear through secret-tool", { skip: (process.platform === "win32" || process.platform === "darwin") && "Linux only" }, (t) => {
  const p = secretServiceProtector();
  if (!p.available()) return skipOrFail(t, "no secret-tool in a system folder or no session bus");
  try {
    p.protect(randomBytes(32), "0".repeat(32));
    p.forget({}, "0".repeat(32));
  } catch (err) {
    if (err instanceof KeystoreUnavailableError) return skipOrFail(t, err.message);
    throw err;
  }
  roundTrip(p);
});

test("real vault: this system's default backend seals a guardian folder and opens it again", async (t) => {
  const name = systemBackends(process.platform)[0]!;
  if (!defaultProtector(name).available()) return skipOrFail(t, `${name} is not available here`);
  const dir = mkdtempSync(join(tmpdir(), "warrant-real-"));
  const home = join(dir, ".warrant");
  try {
    let v: Vault;
    try {
      v = openVault(home, { env: {} });
    } catch (err) {
      return skipOrFail(t, (err as Error).message);
    }
    assert.equal(v.backend, name);
    useVault(v);
    const r = await initIdentity(home, { fund: async () => "funded" });
    assert.ok(!readFileSync(join(home, "identity.json"), "utf8").includes(r.identity.keypair.secret()));
    closeVaults();
    useVault(openVault(home, { env: {} }));
    assert.equal(loadIdentity(home)!.address, r.identity.address);
  } finally {
    closeVaults();
    if (existsSync(join(home, "keystore.json"))) {
      const ks = JSON.parse(readFileSync(join(home, "keystore.json"), "utf8")) as { keyId: string; record: Record<string, string> };
      defaultProtector(name).forget(ks.record, ks.keyId);
    }
    rmSync(dir, { recursive: true, force: true });
  }
});
