/**
 * A guardian that goes silent during the DKG (offline, in-memory contract):
 * after DKG_STEP_WINDOW the other two call dkg_timeout and make the key
 * without it, and the silent guardian, once back, computes its share from the
 * boxes on chain. Also the race where the dealer set changes between a
 * guardian's computation of its share and its confirmation.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { DKG_STEP_WINDOW, parseInstance, type DeployedInstance } from "@warrant/chain";
import { H, mul, pointFromBytes, pointToBytes, scalarToBytes, toHex } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant } from "../../chain/testing/memory.js";
import { dkgStep, guardianContext, type GuardianContext } from "../src/guardian.js";
import { initIdentity } from "../src/identity.js";
import { loadShare } from "../src/secrets.js";

async function setup(t: { after: (fn: () => void) => void }) {
  const root = mkdtempSync(join(tmpdir(), "warrant-dkg-timeout-"));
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

const sumA0 = async (chain: MemoryWarrant, dealers: number[]) => (await Promise.all(dealers.map(async (j) => pointFromBytes((await chain.dealing(1, j))!.a0)))).reduce((a, b) => a.add(b));
const shareFits = (chain: MemoryWarrant, home: string, Ki: Uint8Array) => toHex(pointToBytes(mul(loadShare(home, chain.contractId)!.share, H))) === toHex(Ki);

test("a guardian that never posts round 1: after a day the other two disqualify it and make the key; back later, it computes its share from the boxes (review C3)", async (t) => {
  const { homes, chain, ctxs } = await setup(t);
  for (let r = 0; r < 3; r += 1) for (const c of ctxs.slice(0, 2)) await dkgStep(c);
  assert.deepEqual(await dkgStep(ctxs[0]!), { kind: "waiting", step: "round1" });
  chain.clock += DKG_STEP_WINDOW + 1;
  const timeout = await dkgStep(ctxs[0]!);
  assert.deepEqual([timeout.kind, timeout.kind === "acted" && timeout.step], ["acted", "timeout"]);
  assert.deepEqual((await chain.dkgStatus(1)).disqualified, [3]);
  for (let r = 0; r < 4; r += 1) for (const c of ctxs.slice(0, 2)) await dkgStep(c);
  const gk = await chain.groupKey();
  assert.ok(gk, "the key is made by guardians 1 and 2");
  assert.equal(toHex(gk.key), toHex(pointToBytes(await sumA0(chain, [1, 2]))));
  // Guardian 3 comes back: no round to post, its share comes from the boxes of dealers 1 and 2.
  const back = await dkgStep(ctxs[2]!);
  assert.equal(back.kind, "done");
  for (const [i, h] of homes.entries()) assert.ok(shareFits(chain, h, gk.verification[i]!), `share of guardian ${i + 1}`);
});

test("a guardian that posts round 1 and then goes silent: disqualified after a day, the key is made over the other two dealers (review C3)", async (t) => {
  const { homes, chain, ctxs } = await setup(t);
  for (const c of ctxs) await dkgStep(c); // everyone posts round 1
  for (let r = 0; r < 3; r += 1) for (const c of ctxs.slice(0, 2)) await dkgStep(c);
  assert.deepEqual(await dkgStep(ctxs[0]!), { kind: "waiting", step: "round2" });
  chain.clock += DKG_STEP_WINDOW + 1;
  for (let r = 0; r < 4; r += 1) for (const c of ctxs.slice(0, 2)) await dkgStep(c);
  assert.deepEqual((await chain.dkgStatus(1)).disqualified, [3]);
  const gk = (await chain.groupKey())!;
  assert.equal(toHex(gk.key), toHex(pointToBytes(await sumA0(chain, [1, 2]))));
  // Back later, guardian 3 must not try to post round 2 (the contract refuses a disqualified dealer).
  assert.equal((await dkgStep(ctxs[2]!)).kind, "done");
  for (const [i, h] of homes.entries()) assert.ok(shareFits(chain, h, gk.verification[i]!), `share of guardian ${i + 1}`);
});

test("a guardian that never confirms: after a day the two confirmations make the key over all three dealers (review C3)", async (t) => {
  const { homes, chain, ctxs } = await setup(t);
  for (let r = 0; r < 2; r += 1) for (const c of ctxs) await dkgStep(c); // rounds 1 and 2 for everyone
  for (let r = 0; r < 2; r += 1) for (const c of ctxs.slice(0, 2)) await dkgStep(c);
  assert.deepEqual((await chain.dkgStatus(1)).confirmed, [1, 2]);
  assert.deepEqual(await dkgStep(ctxs[0]!), { kind: "waiting", step: "confirm" });
  chain.clock += DKG_STEP_WINDOW + 1;
  for (let r = 0; r < 2; r += 1) for (const c of ctxs.slice(0, 2)) await dkgStep(c);
  const gk = (await chain.groupKey())!;
  assert.ok(gk);
  assert.deepEqual((await chain.dkgStatus(1)).disqualified, []);
  assert.equal(toHex(gk.key), toHex(pointToBytes(await sumA0(chain, [1, 2, 3]))));
  assert.equal((await dkgStep(ctxs[2]!)).kind, "done");
  for (const [i, h] of homes.entries()) assert.ok(shareFits(chain, h, gk.verification[i]!), `share of guardian ${i + 1}`);
});

test("the dealer set changes between a guardian's share computation and its confirmation: the share is computed again over the final set (review C5)", async (t) => {
  const { homes, chain, ctxs } = await setup(t);
  for (let r = 0; r < 2; r += 1) for (const c of ctxs) await dkgStep(c);
  // Guardian 1 computes k_1 over {1, 2, 3}; before its confirmation lands, guardian 2 complains
  // against 3 and 3 answers with a wrong share: 3 leaves the key and earlier confirmations are void.
  let raced = false;
  chain.beforeConfirm = () => {
    if (raced) return;
    raced = true;
    void chain.complain(ctxs[1]!.identity.keypair, 1, 3);
    void chain.answerComplaint(ctxs[2]!.identity.keypair, 1, 2, scalarToBytes(12345n));
  };
  await dkgStep(ctxs[0]!);
  chain.beforeConfirm = null;
  assert.deepEqual((await chain.dkgStatus(1)).disqualified, [3]);
  for (let r = 0; r < 3; r += 1) for (const c of ctxs.slice(0, 2)) await dkgStep(c);
  const gk = (await chain.groupKey())!;
  assert.equal(toHex(gk.key), toHex(pointToBytes(await sumA0(chain, [1, 2]))));
  assert.equal((await dkgStep(ctxs[0]!)).kind, "done", "guardian 1 recovers instead of stopping on a share that does not match K_1");
  for (const i of [0, 1]) assert.ok(shareFits(chain, homes[i]!, gk.verification[i]!), `share of guardian ${i + 1}`);
});
