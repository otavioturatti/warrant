import assert from "node:assert/strict";
import { existsSync, mkdtempSync as mkdtempSyncFs, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";

import { parseCard } from "@warrant/chain";

import { warrantHome } from "../src/home.js";
import { initIdentity, loadIdentity } from "../src/identity.js";

// Every temporary folder a test makes is removed when the file ends.
const made: string[] = [];
const mkdtempSync = (prefix: string): string => {
  const d = mkdtempSyncFs(prefix);
  made.push(d);
  return d;
};
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

const posix = process.platform !== "win32";
const fresh = () => join(mkdtempSync(join(tmpdir(), "warrant-home-")), "home");

test("home: WARRANT_HOME wins, otherwise ~/.warrant", () => {
  assert.equal(warrantHome({ WARRANT_HOME: "/tmp/x" }), resolve("/tmp/x")); // a drive path on Windows
  assert.equal(warrantHome({}), join(homedir(), ".warrant"));
});

test("init: creates one identity, funds it, and prints a card that parses", async () => {
  const home = fresh();
  const funded: string[] = [];
  const r = await initIdentity(home, { label: "Ana", fund: async (a) => (funded.push(a), "funded") });
  assert.equal(r.created, true);
  assert.equal(r.funding, "funded");
  assert.deepEqual(funded, [r.identity.address]);
  const card = parseCard(r.card);
  assert.equal(card.address, r.identity.address);
  assert.deepEqual(card.x25519, r.identity.box.publicKey);
  assert.equal(card.label, "Ana");
});

test("init: run again it keeps the same identity (never a second one) and may update the label", async () => {
  const home = fresh();
  const a = await initIdentity(home, { label: "Ana", fund: async () => "funded" });
  const b = await initIdentity(home, { fund: async () => "existed" });
  assert.equal(b.created, false);
  assert.equal(b.identity.address, a.identity.address);
  assert.equal(b.identity.label, "Ana");
  const c = await initIdentity(home, { label: "Ana Souza", fund: async () => "existed" });
  assert.equal(c.identity.address, a.identity.address);
  assert.equal(c.identity.label, "Ana Souza");
  assert.equal(loadIdentity(home)!.label, "Ana Souza");
});

test("init: a Friendbot failure keeps the identity on disk and reports the error", async () => {
  const home = fresh();
  const r = await initIdentity(home, { label: "Bia", fund: async () => Promise.reject(new Error("Friendbot answered 502")) });
  assert.equal(r.created, true);
  assert.ok(r.funding instanceof Error);
  const again = await initIdentity(home, { fund: async () => "funded" });
  assert.equal(again.identity.address, r.identity.address);
  assert.equal(again.funding, "funded");
});

test("init: secrets live only in the home folder, with mode 600 (folder 700)", { skip: !posix }, async () => {
  const home = fresh();
  const r = await initIdentity(home, { label: "Caio", fund: async () => "funded" });
  assert.equal(statSync(home).mode & 0o777, 0o700);
  const id = join(home, "identity.json");
  assert.equal(statSync(id).mode & 0o777, 0o600);
  const text = readFileSync(id, "utf8");
  assert.match(text, /"stellarSecret": "S/);
  assert.ok(!r.card.includes("S") || !/\bS[A-Z2-7]{55}\b/.test(r.card), "the card never shows a secret key");
  for (const f of readdirSync(home)) if (f !== "card.txt") assert.equal(statSync(join(home, f)).mode & 0o077, 0, f);
  assert.ok(existsSync(join(home, "card.txt")));
});

test("load: no identity yet gives null", () => {
  assert.equal(loadIdentity(fresh()), null);
});
