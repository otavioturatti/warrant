/**
 * Offline (audit of Dec 18, P6): when the second approval of a redistribution
 * is refused because a warrant holds (WarrantsPending, an approved warrant with
 * a delivery due), the proposal used to die with one approval and its honest
 * proposer got the seven-day cooldown, for a warrant another guardian approved
 * after the proposal. The contract (and the in-memory one) now records no
 * cooldown when a warrant holds at the cancellation.
 */

import assert from "node:assert/strict";
import { mkdtempSync as mkdtempSyncFs, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { ContractError, RESHARE_WINDOW, parseInstance, type DeployedInstance } from "@warrant/chain";
import { pointFromBytes, toHex } from "@warrant/core";

import { createAuthority, openWarrant, registerAuthority, scopeFromTransfers } from "../../cli/src/authority-core.js";
import { MemoryTransfers, MemoryWarrant, syntheticTransfer } from "../../chain/testing/memory.js";
import { approveReshare, deliverWarrant, dkgStep, guardianContext, proposeReshare, runNext, type GuardianContext } from "../src/guardian.js";
import { initIdentity, type Identity } from "../src/identity.js";
import { saveApproval } from "../src/secrets.js";

const DAY = 86_400;
const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
const fresh = () => {
  const d = mkdtempSyncFs(join(tmpdir(), "warrant-cooldown-"));
  made.push(d);
  return join(d, "home");
};

function instanceFor(chain: MemoryWarrant, ids: Identity[]): DeployedInstance {
  return parseInstance(
    {
      network: "testnet",
      contract: chain.contractId,
      registry: "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU",
      auditorId: 0,
      token: "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO",
      guardians: ids.map((id, i) => ({ index: i + 1, address: id.address, x25519: `x25519:${toHex(id.box.publicKey)}`, label: id.label })),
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
  return { ids, chain, transfers, instance, ctxs };
}

const code = (n: number) => (e: unknown) => e instanceof ContractError && e.code === n;

/** What approve writes on the guardian's computer once the review passes (fix2-reshare): deliverWarrant delivers only with it. */
async function recordApproval(ctx: GuardianContext, id: number): Promise<void> {
  const w = (await ctx.chain.warrant(id))!;
  const a = (await ctx.chain.authority(w.authority))!;
  saveApproval(ctx.home, ctx.chain.contractId, { warrant: id, scopeHash: w.scopeHash, authority: w.authority, key: a.key, x25519: a.x25519, epoch: w.epoch, generation: w.generation, noticeAt: w.noticeAt });
}

test("P6: a proposal whose second approval waits for a warrant does not put its honest proposer in cooldown", async () => {
  const { ids, chain, transfers, instance, ctxs } = await setup();
  const t = syntheticTransfer(pointFromBytes((await chain.groupKey())!.key), 5_000_000n);
  transfers.add(t);
  const auth = createAuthority(fresh(), "Example Court, testnet fiction");
  instance.labels[auth.address] = auth.label;
  await registerAuthority(chain, auth);
  await chain.approveAuthority(ids[1]!.keypair, auth.address);
  await chain.approveAuthority(ids[2]!.keypair, auth.address);
  const items = await scopeFromTransfers(transfers, [{ txHash: t.event.txHash }]);
  // A legitimate warrant, approved by guardian 2 alone: nothing pending yet. It outlasts the proposal's one-day window.
  const w = await openWarrant(chain, auth, { items, legalText: "legitimate order", noticeIn: 3 * DAY, expiresIn: 2 * DAY });
  await chain.approve(ids[1]!.keypair, w.id);
  // Guardian 1 proposes to replace guardian 3 (M) by guardian 4.
  const cards = [ids[0]!, ids[1]!, ids[3]!].map((x) => ({ address: x.address, x25519: x.box.publicKey }));
  const id = await proposeReshare(ctxs[0]!, cards, () => {});
  // M approves the warrant (approved, M's delivery due) and never delivers: guardian 2's approval is refused.
  await chain.approve(ids[2]!.keypair, w.id);
  await assert.rejects(approveReshare(ctxs[1]!, id, () => {}), code(65));
  chain.clock += RESHARE_WINDOW + 1;
  await chain.reshareTimeout(ids[1]!.keypair, id);
  // While the warrant holds nobody proposes (WarrantsPending), but the proposer is not in cooldown (no ReshareCooldown).
  await assert.rejects(proposeReshare(ctxs[0]!, cards, () => {}), code(65));
  chain.clock += DAY;
  assert.equal(await proposeReshare(ctxs[0]!, cards, () => {}), id + 1, "once the warrant expired, the honest proposer proposes again at once");
});

test("P6: a lone proposal that no warrant held still costs its proposer the cooldown", async () => {
  const { ids, chain, ctxs } = await setup();
  const cards = [ids[0]!, ids[1]!, ids[3]!].map((x) => ({ address: x.address, x25519: x.box.publicKey }));
  const id = await proposeReshare(ctxs[0]!, cards, () => {});
  chain.clock += RESHARE_WINDOW + 1;
  await chain.reshareTimeout(ids[1]!.keypair, id);
  await assert.rejects(proposeReshare(ctxs[0]!, cards, () => {}), code(75));
});

// Verification of Dec 20 (protocol N3 and N4): the exemption was judged at the cancellation, which its caller chooses.
// It now rests on a record the proposer cannot make: a second approval, by another guardian, held by a warrant.

async function warrantSetup(expiresIn: number) {
  const s = await setup();
  const { ids, chain, transfers, instance } = s;
  const t = syntheticTransfer(pointFromBytes((await chain.groupKey())!.key), 5_000_000n);
  transfers.add(t);
  const auth = createAuthority(fresh(), "Example Court, testnet fiction");
  instance.labels[auth.address] = auth.label;
  await registerAuthority(chain, auth);
  await chain.approveAuthority(ids[1]!.keypair, auth.address);
  await chain.approveAuthority(ids[2]!.keypair, auth.address);
  const items = await scopeFromTransfers(transfers, [{ txHash: t.event.txHash }]);
  const w = await openWarrant(chain, auth, { items, legalText: "legitimate order", noticeIn: Math.max(3 * DAY, expiresIn + DAY), expiresIn });
  await chain.approve(ids[1]!.keypair, w.id);
  await recordApproval(s.ctxs[1]!, w.id);
  return { ...s, w };
}

test("V-P6a: a warrant that expires within the window, and guardian 2's own routine cancels: the honest proposer proposes again at once", async () => {
  const { ids, chain, ctxs, w } = await warrantSetup(30_000);
  const cards = [ids[0]!, ids[1]!, ids[3]!].map((x) => ({ address: x.address, x25519: x.box.publicKey }));
  const id = await proposeReshare(ctxs[0]!, cards, () => {});
  await chain.approve(ids[2]!.keypair, w.id);
  await assert.rejects(approveReshare(ctxs[1]!, id, () => {}), code(65));
  chain.clock += RESHARE_WINDOW + 1;
  await runNext(ctxs[1]!, { waitSeconds: 0, emit: () => {} });
  assert.equal((await chain.reshareState(id))!.phase, "Cancelled");
  assert.equal(await proposeReshare(ctxs[0]!, cards, () => {}), id + 1);
});

test("V-P6b: M delivers right after the window and cancels at once: the honest proposer proposes again at once", async () => {
  const { ids, chain, ctxs, w } = await warrantSetup(2 * DAY);
  const cards = [ids[0]!, ids[1]!, ids[3]!].map((x) => ({ address: x.address, x25519: x.box.publicKey }));
  const id = await proposeReshare(ctxs[0]!, cards, () => {});
  await chain.approve(ids[2]!.keypair, w.id);
  await recordApproval(ctxs[2]!, w.id);
  await deliverWarrant(ctxs[1]!, w.id, () => {});
  await assert.rejects(approveReshare(ctxs[1]!, id, () => {}), code(65));
  chain.clock += RESHARE_WINDOW + 1;
  await deliverWarrant(ctxs[2]!, w.id, () => {});
  await chain.reshareTimeout(ids[2]!.keypair, id);
  assert.equal(await proposeReshare(ctxs[0]!, cards, () => {}), id + 1);
});

test("V-P6c: a malicious proposer that cancels its lone proposal while a warrant is pending still waits the cooldown", async () => {
  const { ids, chain, ctxs, w } = await warrantSetup(2 * DAY);
  const mine = [ids[0]!, ids[3]!, ids[2]!].map((x) => ({ address: x.address, x25519: x.box.publicKey }));
  const { id } = await chain.proposeReshare(ids[2]!.keypair, mine);
  chain.clock += RESHARE_WINDOW + 1;
  await chain.approve(ids[2]!.keypair, w.id);
  await recordApproval(ctxs[2]!, w.id);
  await chain.reshareTimeout(ids[2]!.keypair, id);
  await deliverWarrant(ctxs[1]!, w.id, () => {});
  await deliverWarrant(ctxs[2]!, w.id, () => {});
  await assert.rejects(chain.proposeReshare(ids[2]!.keypair, mine), code(75));
  assert.equal(await proposeReshare(ctxs[0]!, [ids[0]!, ids[1]!, ids[3]!].map((x) => ({ address: x.address, x25519: x.box.publicKey })), () => {}), id + 1);
});
