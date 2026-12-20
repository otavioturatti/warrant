/**
 * Offline (audit of Dec 18, P3): the first confirmation fixes the dealer set
 * D. A guardian being removed that deals good subshares to some new
 * guardians and a bad one to the joining guardian used to get into D through
 * the first honest confirmation, and the joining guardian could then never
 * confirm: it stalled its own removal, alone. The command now builds D from
 * dealers that stay when two of them check out, and takes a leaving dealer
 * only when the staying ones cannot deal. Verification of Dec 20 (N2): "cannot
 * deal" used to be "half the window passed", so the guardian being removed
 * got into D whenever a staying guardian was 12 hours late, or had not
 * approved because the one being removed approved first. Now the new
 * guardians wait for every staying guardian for the whole window; only a
 * staying guardian that knows it has no share leaves itself out.
 */

import assert from "node:assert/strict";
import { mkdtempSync as mkdtempSyncFs, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { RESHARE_WINDOW, TESTNET, parseInstance, type DeployedInstance } from "@warrant/chain";
import { dealReshare, instanceCtx, networkId, pointToBytes, reshareInfo, scalarToBytes, sealTo, toHex } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant } from "../../chain/testing/memory.js";
import { approveReshare, consentReshare, dkgStep, guardianContext, proposeReshare, reshareAwaitsConsent, runNext, type GuardianContext } from "../src/guardian.js";
import { initIdentity, type Identity } from "../src/identity.js";
import { render, type GuardianEvent } from "../src/messages.js";
import { loadShare } from "../src/secrets.js";

const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
const fresh = () => {
  const d = mkdtempSyncFs(join(tmpdir(), "warrant-dealers-"));
  made.push(d);
  return join(d, "home");
};

function instanceFor(chain: MemoryWarrant, ids: Identity[], previous?: Identity[]): DeployedInstance {
  return parseInstance(
    {
      network: "testnet",
      contract: chain.contractId,
      registry: "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU",
      auditorId: 0,
      token: "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO",
      guardians: ids.map((id, i) => ({ index: i + 1, address: id.address, x25519: `x25519:${toHex(id.box.publicKey)}`, label: id.label })),
      // As update-guardians writes it while the file already lists a redistribution's new guardians.
      ...(previous ? { previousGuardians: previous.map((id, i) => ({ index: i + 1, address: id.address, x25519: `x25519:${toHex(id.box.publicKey)}`, label: id.label })) } : {}),
      labels: {},
      documents: {},
    },
    "memory",
  ) as DeployedInstance;
}

async function setup() {
  const homes = [fresh(), fresh(), fresh(), fresh()];
  const ids = (await Promise.all(homes.map((h, i) => initIdentity(h, { label: `g${i + 1}`, fund: async () => "funded" })))).map((r) => r.identity);
  const chain = new MemoryWarrant(ids.slice(0, 3).map((id) => ({ address: id.address, x25519: id.box.publicKey })));
  const transfers = new MemoryTransfers();
  const instance = instanceFor(chain, ids.slice(0, 3));
  const ctxs: GuardianContext[] = [];
  for (let i = 0; i < 3; i += 1) ctxs.push(await guardianContext({ home: homes[i]!, identity: ids[i]!, instance, chain, transfers }));
  for (let round = 0; round < 12; round += 1) {
    const outs = [];
    for (const c of ctxs) outs.push(await dkgStep(c));
    if (outs.every((o) => o.kind === "done")) break;
  }
  const updated = instanceFor(chain, [ids[0]!, ids[1]!, ids[3]!], ids.slice(0, 3));
  // The operator writes the new guardians into the instance file once the redistribution is proposed.
  const ctx = (i: number, inst: DeployedInstance = updated) => guardianContext({ home: homes[i]!, identity: ids[i]!, instance: inst, chain, transfers });
  return { homes, ids, chain, transfers, instance, updated, ctx };
}

test("P3: a departing guardian that sends the joining guardian a bad subshare does not stop its removal", async () => {
  const { homes, ids, chain, instance, ctx } = await setup();
  const k3 = loadShare(homes[2]!, chain.contractId)!.share;
  // Guardians 1 and 2 replace guardian 3 (malicious) by a new guardian 4.
  const cards = [ids[0]!, ids[1]!, ids[3]!].map((x) => ({ address: x.address, x25519: x.box.publicKey }));
  const id = await proposeReshare(await ctx(0, instance), cards, () => {});
  const g2 = await ctx(1);
  await approveReshare(g2, id, () => {});
  await runNext(g2, { waitSeconds: 0, emit: () => {} });
  // Guardian 3 deals at once (b0 = K_3 checks out): good subshares for new guardians 1 and 2, a wrong one for new guardian 3.
  const r = (await chain.activeReshare())!;
  const inst = instanceCtx(networkId(TESTNET.passphrase), chain.contractId);
  const d = dealReshare(3, k3);
  const boxes = r.newGuardians.map((c, x) => {
    const to = x + 1;
    const s = to === 3 ? d.subshares.get(to)! + 1n : d.subshares.get(to)!;
    return { to, ciphertext: sealTo(c.x25519, scalarToBytes(s), reshareInfo(inst, id, r.generation + 1, 3, to)) };
  });
  await chain.postReshareDealing(ids[2]!.keypair, id, pointToBytes(d.b0), pointToBytes(d.b1), boxes);
  // Guardian 1 deals and confirms first: D holds the two dealers that stay.
  await runNext(await ctx(0), { waitSeconds: 0, emit: () => {} });
  assert.deepEqual((await chain.activeReshare())!.dealers, [1, 2], "the first confirmation fixed D without the guardian that leaves");
  const errs: string[] = [];
  await runNext(await ctx(3), { waitSeconds: 0, emit: (e) => (e.kind === "reshare-error" ? errs.push(e.message) : undefined) });
  assert.deepEqual(errs, []);
  await runNext(await ctx(1), { waitSeconds: 0, emit: () => {} });
  assert.equal(await chain.generation(), 2, "the redistribution completed");
  assert.ok(!(await chain.guardians()).some((g) => g.address === ids[2]!.address), "guardian 3 is out");
});

test("P3 and N2: a leaving dealer is used only when a staying guardian cannot deal: the one that lost its share fixes the dealer set itself", async () => {
  const { homes, ids, chain, instance, ctx } = await setup();
  // Guardian 2 lost its share: guardians 1 and 2 still replace guardian 3, which agrees to deal.
  rmSync(join(homes[1]!, "instances", chain.contractId, "share.json"));
  const cards = [ids[0]!, ids[1]!, ids[3]!].map((x) => ({ address: x.address, x25519: x.box.publicKey }));
  const id = await proposeReshare(await ctx(0, instance), cards, () => {});
  await approveReshare(await ctx(1), id, () => {});
  const c3 = await ctx(2);
  await consentReshare(c3, id, () => {});
  await runNext(c3, { waitSeconds: 0, emit: () => {} });
  await runNext(await ctx(0), { waitSeconds: 0, emit: () => {} });
  let r = (await chain.activeReshare())!;
  assert.deepEqual([r.dealt, r.dealers], [[3, 1], []], "guardian 1 waits for guardian 2, which stays");
  // Half a window later the other new guardians still wait: they cannot tell a lost share from a late one (N2).
  chain.clock += Math.floor(RESHARE_WINDOW / 2) + 1;
  for (const i of [0, 3]) await runNext(await ctx(i), { waitSeconds: 0, emit: () => {} });
  r = (await chain.activeReshare())!;
  assert.deepEqual(r.dealers, [], "no confirmation took the guardian that leaves");
  // Guardian 2 knows it has no share: its confirmation fixes D with the guardian that leaves.
  await runNext(await ctx(1), { waitSeconds: 0, emit: () => {} });
  assert.deepEqual((await chain.activeReshare())!.dealers, [1, 3]);
  await runNext(await ctx(3), { waitSeconds: 0, emit: () => {} });
  await runNext(await ctx(0), { waitSeconds: 0, emit: () => {} });
  assert.equal(await chain.generation(), 2);
});

/** The guardian being removed (3) deals at once: b0 = K_3 checks out, good subshares for new guardians 1 and 2, a bad one for new guardian 3. */
async function badDeal(chain: MemoryWarrant, m: Identity, id: number, k3: bigint): Promise<void> {
  const r = (await chain.activeReshare())!;
  const inst = instanceCtx(networkId(TESTNET.passphrase), chain.contractId);
  const d = dealReshare(3, k3);
  const boxes = r.newGuardians.map((c, x) => {
    const to = x + 1;
    const s = to === 3 ? d.subshares.get(to)! + 1n : d.subshares.get(to)!;
    return { to, ciphertext: sealTo(c.x25519, scalarToBytes(s), reshareInfo(inst, id, r.generation + 1, 3, to)) };
  });
  await chain.postReshareDealing(m.keypair, id, pointToBytes(d.b0), pointToBytes(d.b1), boxes);
}

test("N2 (V-P3a): the guardian being removed approves before guardian 2; the new guardians wait for guardian 2 past half the window, guardian 2 is asked to agree and deal, and the removal completes", async () => {
  const { homes, ids, chain, instance, ctx } = await setup();
  const k3 = loadShare(homes[2]!, chain.contractId)!.share;
  const cards = [ids[0]!, ids[1]!, ids[3]!].map((x) => ({ address: x.address, x25519: x.box.publicKey }));
  const id = await proposeReshare(await ctx(0, instance), cards, () => {});
  // Guardian 3 approves its own removal with its own tool, before guardian 2, and deals a bad subshare to new guardian 3.
  await chain.voteReshare(ids[2]!.keypair, id, cards);
  await badDeal(chain, ids[2]!, id, k3);
  // Guardian 2 did not approve on its computer: it does not deal, and is told the new guardians wait for it.
  const told: GuardianEvent[] = [];
  await runNext(await ctx(1), { waitSeconds: 0, emit: (e) => told.push(e) });
  const nd = told.find((e) => e.kind === "reshare-not-dealt");
  assert.ok(nd && nd.kind === "reshare-not-dealt" && nd.needed === true, JSON.stringify(told));
  assert.match(render("en", nd), /^redistribution 1: the new guardians wait for your dealing\b.*npm run guardian -- reshare 1/s);
  assert.match(render("pt", nd), /^Troca de guardiões 1: os guardiões novos esperam a sua parte\b.*npm run guardian -- reshare 1/s);
  await runNext(await ctx(0), { waitSeconds: 0, emit: () => {} });
  chain.clock += Math.floor(RESHARE_WINDOW / 2) + 1;
  for (const i of [0, 3]) await runNext(await ctx(i), { waitSeconds: 0, emit: () => {} });
  const r = (await chain.activeReshare())!;
  assert.deepEqual([[...r.dealt].sort(), r.dealers], [[1, 3], []], "no confirmation took the guardian that leaves");
  // Guardian 2 agrees and deals (npm run guardian asks; npm run guardian -- reshare 1 does the same).
  const g2 = await ctx(1);
  assert.equal(await reshareAwaitsConsent(g2, (await chain.activeReshare())!), true, "npm run guardian asks guardian 2 to agree and deal");
  assert.equal(await reshareAwaitsConsent(await ctx(0), (await chain.activeReshare())!), false, "not the proposer, which dealt");
  await consentReshare(g2, id, () => {});
  assert.equal(await reshareAwaitsConsent(g2, (await chain.activeReshare())!), false, "asked once: the consent is recorded");
  await runNext(g2, { waitSeconds: 0, emit: () => {} });
  assert.deepEqual((await chain.activeReshare())!.dealers, [1, 2]);
  const errs: string[] = [];
  for (const i of [3, 0]) await runNext(await ctx(i), { waitSeconds: 0, emit: (e) => (e.kind === "reshare-error" ? errs.push(e.message) : undefined) });
  assert.deepEqual(errs, []);
  assert.equal(await chain.generation(), 2, "the redistribution completed");
  assert.ok(!(await chain.guardians()).some((g) => g.address === ids[2]!.address), "guardian 3 is out");
});

test("N2 (V-P3b): the proposer deals more than half a window late; the new guardians still wait for it, and the bad dealing of the guardian being removed does not stall the removal", async () => {
  const { homes, ids, chain, instance, ctx } = await setup();
  const k3 = loadShare(homes[2]!, chain.contractId)!.share;
  const cards = [ids[0]!, ids[1]!, ids[3]!].map((x) => ({ address: x.address, x25519: x.box.publicKey }));
  const id = await proposeReshare(await ctx(0, instance), cards, () => {});
  const g2 = await ctx(1);
  await approveReshare(g2, id, () => {});
  await runNext(g2, { waitSeconds: 0, emit: () => {} });
  await badDeal(chain, ids[2]!, id, k3);
  // The proposer comes back the next morning; guardian 2 and the new guardian 4 run after half a window.
  chain.clock += Math.floor(RESHARE_WINDOW / 2) + 1;
  for (const i of [1, 3]) await runNext(await ctx(i), { waitSeconds: 0, emit: () => {} });
  assert.deepEqual((await chain.activeReshare())!.dealers, [], "no confirmation took the guardian that leaves");
  await runNext(await ctx(0), { waitSeconds: 0, emit: () => {} });
  assert.deepEqual((await chain.activeReshare())!.dealers, [1, 2]);
  for (const i of [1, 3]) await runNext(await ctx(i), { waitSeconds: 0, emit: () => {} });
  assert.equal(await chain.generation(), 2);
  assert.ok(!(await chain.guardians()).some((g) => g.address === ids[2]!.address));
});
