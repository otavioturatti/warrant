/**
 * Offline (verification of Dec 20, deliverWarrant): the delivery is k_i
 * applied to the R_e of each event in the scope, encrypted to the authority's
 * key. Before this, `next` delivered any warrant the network said this
 * guardian had approved, to the authority key and guardian keys the network
 * showed: a lying RPC alone, with no approval by anyone, got k_i R_e for the
 * events it chose. Now a delivery needs the approval record that `approve`
 * writes on this computer once the review passes (scope, authority and its
 * keys, epoch, generation), and the envelope is sealed to the instance file's
 * guardian keys.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { parseInstance, type DeployedInstance } from "@warrant/chain";
import { pointFromBytes, pointToBytes, toHex, x25519Keypair } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant, syntheticTransfer } from "../../chain/testing/memory.js";
import { createAuthority, openWarrant, registerAuthority, scopeFromTransfers } from "../../cli/src/authority-core.js";
import { approveAndDeliver, deliverWarrant, dkgStep, guardianContext, reviewWarrant, runNext, type GuardianContext } from "../src/guardian.js";
import { initIdentity } from "../src/identity.js";
import type { GuardianEvent } from "../src/messages.js";

async function setup(t: { after: (fn: () => void) => void }) {
  const root = mkdtempSync(join(tmpdir(), "warrant-deliver-rpc-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const homes = [1, 2, 3].map((i) => join(root, `g${i}`));
  const ids = await Promise.all(homes.map((h, i) => initIdentity(h, { label: `g${i + 1}`, fund: async () => "funded" })));
  const chain = new MemoryWarrant(ids.map((r) => ({ address: r.identity.address, x25519: r.identity.box.publicKey })));
  const transfers = new MemoryTransfers();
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
  for (const [i, r] of ids.entries()) ctxs.push(await guardianContext({ home: homes[i]!, identity: r.identity, instance, chain, transfers }));
  for (let r = 0; r < 6; r += 1) for (const c of ctxs) await dkgStep(c);
  const auth = createAuthority(join(root, "authority"), "Example Court, testnet fiction");
  instance.labels[auth.address] = auth.label;
  await registerAuthority(chain, auth);
  for (const c of ctxs.slice(0, 2)) await chain.approveAuthority(c.identity.keypair, auth.address);
  const tr = syntheticTransfer(pointFromBytes((await chain.groupKey())!.key), 7_000_000n);
  transfers.add(tr);
  const w = await openWarrant(chain, auth, { items: await scopeFromTransfers(transfers, [{ txHash: tr.event.txHash }]), legalText: "order of Dec 20", noticeIn: 240, expiresIn: 200 });
  instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;
  return { chain, transfers, ctxs, homes, ids, instance, id: w.id };
}

const quiet = { waitSeconds: 0, emit: () => {} };

test("deliverWarrant: a warrant the network says this guardian approved, with no approval made on this computer, is not delivered; approve <id>, with its screen, delivers it", async (t) => {
  const { chain, ctxs, id } = await setup(t);
  // The votes on chain, but no approve on guardian 1's computer: what a lying RPC can show about any warrant.
  for (const c of ctxs.slice(0, 2)) await chain.approve(c.identity.keypair, id);
  await assert.rejects(deliverWarrant(ctxs[0]!, id, () => {}), /^Error: this computer has no record that you approved warrant 1 here/);
  const ev: GuardianEvent[] = [];
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: (e) => ev.push(e) });
  assert.ok(ev.some((e) => e.kind === "warrant-error" && e.id === id && /no record that you approved warrant 1/.test(e.message)));
  assert.deepEqual((await chain.status(id)).delivered, []);
  // Without a screen, approveAndDeliver does not turn the network's word into a record either (round 2, R1).
  await assert.rejects(approveAndDeliver(ctxs[0]!, id, { ...quiet, recordFromReading: true }), /no record of a screen on which you approved warrant 1, and the network says you already voted/);
  assert.deepEqual((await chain.status(id)).delivered, []);
  // The person reviews it and says yes on this computer (approve <id>): the record is written from that screen and the delivery goes out.
  const { approvalSeen } = await import("../src/decide.js");
  await approveAndDeliver(ctxs[0]!, id, { ...quiet, approval: approvalSeen(ctxs[0]!, await reviewWarrant(ctxs[0]!, id)) });
  assert.deepEqual((await chain.status(id)).delivered, [1]);
});

test("deliverWarrant: the authority's keys at delivery must be the ones the review showed; another key gets nothing", async (t) => {
  const { chain, ctxs, homes, ids, instance, transfers, id } = await setup(t);
  await approveAndDeliver(ctxs[0]!, id, { ...quiet, recordFromReading: true }); // guardian 1 approves on its computer; not approved yet, so nothing delivered
  await approveAndDeliver(ctxs[1]!, id, { ...quiet, recordFromReading: true });
  assert.deepEqual((await chain.status(id)).delivered, [2]);
  const evil = x25519Keypair();
  const other = createAuthority(join(homes[0]!, "..", "other"), "someone else");
  const lying = new Proxy(chain, {
    get(target, prop, recv) {
      if (prop === "authority") return async (a: string) => ({ ...(await target.authority(a))!, key: pointToBytes(other.A), x25519: evil.publicKey });
      const v = Reflect.get(target, prop, recv);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
  const c1 = await guardianContext({ home: homes[0]!, identity: ids[0]!.identity, instance, chain: lying, transfers });
  await assert.rejects(deliverWarrant(c1, id, () => {}), /^Error: refusing to deliver warrant 1: the network shows authority \S+ with keys that are not the ones of your review/);
  assert.deepEqual((await chain.status(id)).delivered, [2]);
  await deliverWarrant(ctxs[0]!, id, () => {});
  assert.deepEqual((await chain.status(id)).delivered.sort(), [1, 2]);
});

test("deliverWarrant: the envelope is sealed only to the instance file's guardian keys", async (t) => {
  const { chain, ctxs, id } = await setup(t);
  await approveAndDeliver(ctxs[0]!, id, { ...quiet, recordFromReading: true });
  await approveAndDeliver(ctxs[1]!, id, { ...quiet, recordFromReading: true });
  const evil = [0, 1, 2].map(() => x25519Keypair());
  const c1 = ctxs[0]!;
  const honest = c1.guardians;
  c1.guardians = honest.map((g) => (g.index === 1 ? g : { ...g, x25519: evil[g.index - 1]!.publicKey }));
  await assert.rejects(deliverWarrant(c1, id, () => {}), /^Error: refusing to seal for the guardians: the network's guardian 2 is not the one the instance file memory lists/);
  assert.deepEqual((await chain.status(id)).delivered, [2]);
  c1.guardians = honest;
  await deliverWarrant(c1, id, () => {});
  assert.deepEqual((await chain.status(id)).delivered.sort(), [1, 2]);
});
