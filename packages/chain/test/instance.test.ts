import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { toHex, x25519Keypair } from "@warrant/core";

import { instancePath, loadInstance, parseInstance, saveInstance, type InstanceFile } from "../src/index.js";

const contract = StrKey.encodeContract(Buffer.alloc(32, 7));
const registry = StrKey.encodeContract(Buffer.alloc(32, 8));
const token = StrKey.encodeContract(Buffer.alloc(32, 9));
const guardians = [1, 2, 3].map((index) => ({ index, address: Keypair.random().publicKey(), x25519: `x25519:${toHex(x25519Keypair().publicKey)}`, label: `g${index}` }));

const deployed: InstanceFile = { network: "testnet", contract, deployedLedger: 100, registry, auditorId: 0, token, guardians };

test("instance: a deployed reference parses", () => {
  const i = parseInstance(deployed, "x.json");
  assert.equal(i.deployed, true);
  if (!i.deployed) return;
  assert.equal(i.contract, contract);
  assert.equal(i.guardians.length, 3);
  assert.equal(i.guardians[1]!.address, guardians[1]!.address);
  assert.equal(i.auditorId, 0);
});

test("instance: a file with no contract yet means not deployed, with its note", () => {
  const i = parseInstance({ network: "testnet", contract: null, note: "comes on 18/12" }, "x.json");
  assert.equal(i.deployed, false);
  if (i.deployed) return;
  assert.match(i.note, /18\/12/);
});

test("instance: refuses mainnet and unknown networks", () => {
  assert.throws(() => parseInstance({ ...deployed, network: "mainnet" }, "x.json"), /testnet/);
  assert.throws(() => parseInstance({ ...deployed, networkPassphrase: "Public Global Stellar Network ; September 2015" }, "x.json"), /testnet/);
});

test("instance: refuses a malformed contract id or guardian list", () => {
  assert.throws(() => parseInstance({ ...deployed, contract: "CABC" }, "x.json"), /contract/);
  assert.throws(() => parseInstance({ ...deployed, guardians: guardians.slice(0, 2) }, "x.json"), /3 guardians/);
});

test("instance: WARRANT_INSTANCE overrides the versioned reference file", () => {
  assert.equal(instancePath({ WARRANT_INSTANCE: "/tmp/i.json" }, "/repo"), "/tmp/i.json");
  assert.equal(instancePath({}, "/repo"), join("/repo", "reference", "testnet.json"));
});

test("instance: save then load round-trips, and a missing file says not deployed", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "warrant-inst-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "testnet.json");
  const missing = loadInstance(path);
  assert.equal(missing.deployed, false);
  saveInstance(path, deployed);
  const back = loadInstance(path);
  assert.equal(back.deployed, true);
  assert.equal(JSON.parse(readFileSync(path, "utf8")).contract, contract);
  writeFileSync(path, "{ not json");
  assert.throws(() => loadInstance(path), /JSON/);
});

test("instance: previousGuardians, which update-guardians writes during a redistribution, is checked like the guardian list", () => {
  const i = parseInstance({ ...deployed, previousGuardians: guardians }, "x.json");
  assert.equal(i.deployed && i.previousGuardians?.[2]!.address, guardians[2]!.address);
  assert.equal(parseInstance(deployed, "x.json").deployed && (parseInstance(deployed, "x.json") as { previousGuardians?: unknown }).previousGuardians, undefined);
  assert.throws(() => parseInstance({ ...deployed, previousGuardians: guardians.slice(0, 2) }, "x.json"), /expected 3 previousGuardians/);
  assert.throws(() => parseInstance({ ...deployed, previousGuardians: [guardians[0]!, { ...guardians[1]!, address: "GABC" }, guardians[2]!] }, "x.json"), /previous guardian 2 address/);
});
