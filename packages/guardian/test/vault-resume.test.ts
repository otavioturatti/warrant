/**
 * A migration of a clear folder to encryption that stops halfway (a power
 * cut, a write error) is finished by the next run (verification of 20/12,
 * V6). The migration writes keystore.json first and then seals file by file;
 * since audit G3 a clear file in a folder with keystore.json is refused, so
 * a stop in between left the guardian's own share refused for good. Now
 * keystore.json lists, sealed with the data key, the files the migration
 * planned and the SHA-256 of each one's bytes; the next run seals exactly
 * those and nothing else, then drops the list.
 */

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { secureScalar } from "@warrant/core";

import { initIdentity } from "../src/identity.js";
import { ForeignKeyError, type KeyProtector, type ProtectorRecord } from "../src/keystore/protector.js";
import { closeVaults, openVault, useVault, vaultSeam } from "../src/keystore/vault.js";
import { loadShare, saveShare } from "../src/secrets.js";

const made: string[] = [];
after(() => {
  closeVaults();
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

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

const CONTRACT = "CAX5XZXMSXRMJ4DKCVSDPFUQ246WFS2UZKYGKOWTOBGVAYSZGMUHMX7Y";

/** A clear folder of an earlier version (identity and share), whose migration stops before sealing the share. */
async function stoppedMigration() {
  const d = mkdtempSync(join(tmpdir(), "warrant-vault-resume-"));
  made.push(d);
  const home = join(d, "home");
  useVault(openVault(home, { env: { WARRANT_KEYSTORE: "off" }, platform: "linux" }));
  await initIdentity(home, { label: "g1", fund: async () => "funded" });
  const k = secureScalar();
  saveShare(home, CONTRACT, { epoch: 1, index: 1, share: k });
  closeVaults();
  const share = join(home, "instances", CONTRACT, "share.json");
  const fake = new FakeKeystore();
  const real = vaultSeam.beforeSeal;
  vaultSeam.beforeSeal = (path) => {
    if (path === share) throw new Error("EIO: the disk stopped");
  };
  try {
    assert.throws(() => openVault(home, { env: {}, platform: "linux", protector: () => fake }), /EIO/);
  } finally {
    vaultSeam.beforeSeal = real;
  }
  assert.ok(existsSync(join(home, "keystore.json")), "keystore.json was written");
  assert.match(readFileSync(join(home, "identity.json"), "utf8"), /warrantSealed/, "identity.json sealed");
  assert.doesNotMatch(readFileSync(share, "utf8"), /warrantSealed/, "share.json still in clear text");
  const open = () => useVault(openVault(home, { env: {}, platform: "linux", protector: () => fake }));
  return { home, k, share, open, dir: join(home, "instances", CONTRACT) };
}

test("vault: a migration that stopped halfway is finished by the next run, with the share that was there (verification 20/12, V6)", async () => {
  const s = await stoppedMigration();
  const v = s.open();
  assert.deepEqual(v.notes.map((n) => n.kind), ["migrated"], "the next run says the folder is now encrypted");
  assert.equal(loadShare(s.home, CONTRACT)?.share, s.k, "the guardian's own share, unchanged");
  assert.match(readFileSync(s.share, "utf8"), /warrantSealed/);
  assert.doesNotMatch(readFileSync(join(s.home, "keystore.json"), "utf8"), /migrating/, "the list is dropped once the migration is over");
  closeVaults();
});

test("vault: an unfinished migration seals only the files it planned, as they were: a clear file planted or changed meanwhile is refused (verification 20/12, V6)", async () => {
  const planted = await stoppedMigration();
  writeFileSync(join(planted.dir, "pop-epoch1.json"), JSON.stringify({ contract: CONTRACT, epoch: 1, session: 1, index: 1, d: "01".repeat(32), e: "02".repeat(32) }));
  assert.throws(() => planted.open(), /pop-epoch1\.json is in clear text, but .* is encrypted/);
  closeVaults();

  const changed = await stoppedMigration();
  const f = JSON.parse(readFileSync(changed.share, "utf8")) as Record<string, unknown>;
  writeFileSync(changed.share, JSON.stringify({ ...f, share: secureScalar().toString(16).padStart(64, "0") }));
  assert.throws(() => changed.open(), /share\.json is in clear text, but .* is encrypted/);
  closeVaults();
});

test("vault: the list of an unfinished migration opens only with the data key (verification 20/12, V6)", async () => {
  const s = await stoppedMigration();
  const ks = JSON.parse(readFileSync(join(s.home, "keystore.json"), "utf8")) as Record<string, unknown>;
  assert.ok(ks.migrating, "keystore.json carries the list while the migration is unfinished");
  // Someone who can write to the folder, but has no data key, rewrites the list.
  const list = ks.migrating as Record<string, string>;
  writeFileSync(join(s.home, "keystore.json"), JSON.stringify({ ...ks, migrating: { ...list, ciphertext: Buffer.from("[]").toString("base64") } }));
  assert.throws(() => s.open(), /keystore\.json: the list of an unfinished encryption does not open with its data key/);
  closeVaults();
});
