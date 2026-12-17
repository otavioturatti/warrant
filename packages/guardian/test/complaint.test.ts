/**
 * DKG complaints with verifiable blame (offline, in-memory contract): the
 * accused guardian's software answers by revealing the share, the contract
 * checks it against the dealer's commitments (a mismatch or no answer
 * disqualifies the dealer; a match blames nobody), and the key is made without
 * restarting the epoch.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { DKG_ANSWER_WINDOW, parseInstance, type DeployedInstance } from "@warrant/chain";
import { H, N, mul, pointFromBytes, pointToBytes, scalarHex, secureScalar, toHex } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant } from "../../chain/testing/memory.js";
import { dkgStep, guardianContext, type GuardianContext } from "../src/guardian.js";
import { writeSecretJson } from "../src/home.js";
import { initIdentity } from "../src/identity.js";
import { loadShare } from "../src/secrets.js";

async function setup(t: { after: (fn: () => void) => void }) {
  const root = mkdtempSync(join(tmpdir(), "warrant-complaint-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const homes = [1, 2, 3].map((i) => join(root, `g${i}`));
  const ids = await Promise.all(homes.map((h, i) => initIdentity(h, { label: `g${i + 1}`, fund: async () => "funded" })));
  const chain = new MemoryWarrant(ids.map((r) => ({ address: r.identity.address, x25519: r.identity.box.publicKey })));
  const instance = parseInstance(
    {
      network: "testnet",
      contract: chain.contractId,
      registry: "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU",
      auditorId: 0,
      token: "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO",
      guardians: ids.map((r, i) => ({ index: i + 1, address: r.identity.address, x25519: `x25519:${toHex(r.identity.box.publicKey)}`, label: `g${i + 1}` })),
      labels: {},
      documents: {},
    },
    "memory",
  ) as DeployedInstance;
  const ctxs: GuardianContext[] = [];
  for (const [i, r] of ids.entries()) ctxs.push(await guardianContext({ home: homes[i]!, identity: r.identity, instance, chain, transfers: new MemoryTransfers() }));
  return { homes, chain, ctxs };
}

/** Rounds 1 and 2 for everyone, then garble the share dealer 3 sealed to guardian 1. */
async function garbledShareFrom3(chain: MemoryWarrant, ctxs: GuardianContext[]) {
  for (let r = 0; r < 2; r += 1) for (const c of ctxs) await dkgStep(c);
  const d3 = (await chain.dealing(1, 3))!;
  const box = d3.shares.find((s) => s.to === 1)!;
  box.ciphertext = new Uint8Array(box.ciphertext.length).fill(7);
}

test("a share that does not decrypt: guardian 1 complains, guardian 3's software reveals the share, the share checks out on chain, nobody is blamed and the key includes all three dealers", async (t) => {
  const { homes, chain, ctxs } = await setup(t);
  await garbledShareFrom3(chain, ctxs);
  const c1 = await dkgStep(ctxs[0]!);
  assert.deepEqual([c1.kind, c1.kind === "complained" && c1.against], ["complained", 3]);
  assert.deepEqual(await dkgStep(ctxs[0]!), { kind: "waiting", step: "answer" }, "the complainer waits; no second complaint");
  assert.deepEqual(await dkgStep(ctxs[1]!), { kind: "waiting", step: "answer" }, "nobody confirms while a complaint is open");
  const a3 = await dkgStep(ctxs[2]!);
  assert.deepEqual([a3.kind, a3.kind === "acted" && a3.step], ["acted", "answer"]);
  const st = await chain.dkgStatus(1);
  assert.equal(st.complaints[0]!.outcome, "ShareRevealed", "the contract cannot see what the box held: it blames nobody");
  assert.deepEqual(st.disqualified, []);
  for (let r = 0; r < 3; r += 1) for (const c of ctxs) await dkgStep(c);
  const gk = (await chain.groupKey())!;
  assert.equal(await chain.epoch(), 1, "same epoch, no restart");
  const all = [1, 2, 3].map(async (j) => pointFromBytes((await chain.dealing(1, j))!.a0));
  const K = (await Promise.all(all)).reduce((a, b) => a.add(b));
  assert.equal(toHex(gk.key), toHex(pointToBytes(K)));
  for (const [i, h] of homes.entries()) assert.equal(toHex(pointToBytes(mul(loadShare(h, chain.contractId)!.share, H))), toHex(gk.verification[i]!));
});

test("a dealer that confirmed before the complaint against it still answers it: the share is revealed and the key includes all three dealers", async (t) => {
  const { homes, chain, ctxs } = await setup(t);
  await garbledShareFrom3(chain, ctxs);
  // Guardian 3 opens the boxes of dealers 1 and 2 and confirms before guardian 1 looks at its box from 3.
  const c3 = await dkgStep(ctxs[2]!);
  assert.deepEqual([c3.kind, c3.kind === "acted" && c3.step], ["acted", "confirm"]);
  const c1 = await dkgStep(ctxs[0]!);
  assert.deepEqual([c1.kind, c1.kind === "complained" && c1.against], ["complained", 3]);
  const a3 = await dkgStep(ctxs[2]!);
  assert.deepEqual([a3.kind, a3.kind === "acted" && a3.step], ["acted", "answer"], "its own confirmation does not stop the dealer from answering");
  const st = await chain.dkgStatus(1);
  assert.equal(st.complaints[0]!.outcome, "ShareRevealed");
  assert.deepEqual(st.disqualified, []);
  for (let r = 0; r < 3; r += 1) for (const c of ctxs) await dkgStep(c);
  const gk = await chain.groupKey();
  assert.ok(gk, "the key is made the same day, not after the one-day answer window");
  const K = (await Promise.all([1, 2, 3].map(async (j) => pointFromBytes((await chain.dealing(1, j))!.a0)))).reduce((a, b) => a.add(b));
  assert.equal(toHex(gk.key), toHex(pointToBytes(K)));
  for (const [i, h] of homes.entries()) assert.equal(toHex(pointToBytes(mul(loadShare(h, chain.contractId)!.share, H))), toHex(gk.verification[i]!));
});

test("a dealer that never answers is decided against after a day: it leaves the key and the other two finish without it", async (t) => {
  const { homes, chain, ctxs } = await setup(t);
  await garbledShareFrom3(chain, ctxs);
  await dkgStep(ctxs[0]!); // complains against 3
  // Guardian 3 is offline from here on.
  assert.deepEqual(await dkgStep(ctxs[0]!), { kind: "waiting", step: "answer" });
  chain.clock += DKG_ANSWER_WINDOW + 1;
  const r1 = await dkgStep(ctxs[0]!);
  assert.deepEqual([r1.kind, r1.kind === "acted" && r1.step], ["acted", "resolve"]);
  const st = await chain.dkgStatus(1);
  assert.equal(st.complaints[0]!.outcome, "DealerFault");
  assert.deepEqual(st.disqualified, [3]);
  for (let r = 0; r < 2; r += 1) for (const c of ctxs.slice(0, 2)) await dkgStep(c);
  const gk = (await chain.groupKey())!;
  assert.ok(gk, "guardians 1 and 2 are enough once 3 is out");
  const K = pointFromBytes((await chain.dealing(1, 1))!.a0).add(pointFromBytes((await chain.dealing(1, 2))!.a0));
  assert.equal(toHex(gk.key), toHex(pointToBytes(K)));
  for (const i of [0, 1]) assert.equal(toHex(pointToBytes(mul(loadShare(homes[i]!, chain.contractId)!.share, H))), toHex(gk.verification[i]!));
});

test("guardians 2 and 3 cannot open each other's box: both complaints are answered with the right share, guardian 1 could then compute k alone, so epoch 1 fails and the key is made in epoch 2", async (t) => {
  const { homes, chain, ctxs } = await setup(t);
  for (let r = 0; r < 2; r += 1) for (const c of ctxs) await dkgStep(c);
  for (const [dealer, to] of [
    [2, 3],
    [3, 2],
  ]) {
    const box = (await chain.dealing(1, dealer!))!.shares.find((s) => s.to === to)!;
    box.ciphertext = new Uint8Array(box.ciphertext.length).fill(7);
  }
  for (let r = 0; r < 12 && !(await chain.groupKey()); r += 1) for (const c of ctxs) await dkgStep(c);
  const st = await chain.dkgStatus(1);
  assert.deepEqual(st.complaints.map((c) => `${c.by}/${c.against}/${c.outcome}`).sort(), ["2/3/ShareRevealed", "3/2/ShareRevealed"]);
  assert.deepEqual(st.disqualified, [], "nobody is at fault");
  assert.equal(st.phase, "Failed", "f_2(3) and f_3(2) are public: with f_2(1) and f_3(1), guardian 1 would hold k");
  const gk = await chain.groupKey();
  assert.ok(gk, "the guardians made the key in the next epoch");
  assert.equal(gk.epoch, 2);
  const K = (await Promise.all([1, 2, 3].map(async (j) => pointFromBytes((await chain.dealing(2, j))!.a0)))).reduce((a, b) => a.add(b));
  assert.equal(toHex(gk.key), toHex(pointToBytes(K)));
  for (const [i, h] of homes.entries()) assert.equal(toHex(pointToBytes(mul(loadShare(h, chain.contractId)!.share, H))), toHex(gk.verification[i]!));
});

test("a dealer whose share to guardian 1 is zero (a0 = -a1): the zero share is accepted, and the key is made with all three dealers (review C2)", async (t) => {
  const { homes, chain, ctxs } = await setup(t);
  // Guardian 3's polynomial, written where its software keeps it before round 1: f_3(1) = 0.
  const a1 = secureScalar();
  writeSecretJson(join(homes[2]!, "instances", chain.contractId, "dkg-epoch1.json"), { contract: chain.contractId, epoch: 1, index: 3, a: [scalarHex(N - a1), scalarHex(a1)] });
  for (let r = 0; r < 6; r += 1) for (const c of ctxs) await dkgStep(c);
  const gk = await chain.groupKey();
  assert.ok(gk, `the DKG finished (complaints: ${JSON.stringify((await chain.dkgStatus(1)).complaints.map((c) => [c.by, c.against, c.outcome]))})`);
  assert.deepEqual((await chain.dkgStatus(1)).disqualified, []);
  const K = (await Promise.all([1, 2, 3].map(async (j) => pointFromBytes((await chain.dealing(1, j))!.a0)))).reduce((a, b) => a.add(b));
  assert.equal(toHex(gk.key), toHex(pointToBytes(K)));
  for (const [i, h] of homes.entries()) assert.equal(toHex(pointToBytes(mul(loadShare(h, chain.contractId)!.share, H))), toHex(gk.verification[i]!));
});
