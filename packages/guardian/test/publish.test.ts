/**
 * Publication when another guardian's delivery is bad (offline, in-memory
 * contract): a bundle that does not open, or that opens but does not match
 * the commitment on chain, must not stop the honest guardian from publishing
 * its own bundle and the other warrants, nor the authority from publishing
 * the rest of the trail.
 */

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { parseInstance, type DeployedInstance } from "@warrant/chain";
import { pointFromBytes, toHex } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant, syntheticTransfer } from "../../chain/testing/memory.js";
import { createAuthority, openResult, openWarrant, publishTrail, registerAuthority, scopeFromTransfers } from "../../cli/src/authority-core.js";
import { approveAndDeliver, deliverWarrant, dkgStep, guardianContext, runNext, type GuardianContext } from "../src/guardian.js";
import { initIdentity } from "../src/identity.js";
import type { GuardianEvent } from "../src/messages.js";

async function setup(t: { after: (fn: () => void) => void }) {
  const root = mkdtempSync(join(tmpdir(), "warrant-publish-"));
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
  const open = async (legal: string) => {
    const tr = syntheticTransfer(pointFromBytes((await chain.groupKey())!.key), 7_000_000n);
    transfers.add(tr);
    const w = await openWarrant(chain, auth, { items: await scopeFromTransfers(transfers, [{ txHash: tr.event.txHash }]), legalText: legal, noticeIn: 240, expiresIn: 200 });
    instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;
    // Approved on the guardians' own computers (a delivery needs that record); the second approval also delivers.
    for (const c of ctxs.slice(0, 2)) await approveAndDeliver(c, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
    return w.id;
  };
  return { chain, transfers, ctxs, auth, open };
}

test("a guardian delivers an envelope nobody can open: the honest guardian still publishes its bundle and the other warrants, names the bad one, and the authority publishes the rest (review A4)", async (t) => {
  const { chain, ctxs, auth, open, transfers } = await setup(t);
  const bad = await open("order a4-1");
  const good = await open("order a4-2");
  // Guardian 1 delivers first, a 3-byte envelope under a random commitment.
  await chain.deliver(ctxs[0]!.identity.keypair, bad, new Uint8Array(randomBytes(32)), new Uint8Array([1, 2, 3]));
  await deliverWarrant(ctxs[1]!, bad, () => {});
  for (const c of ctxs.slice(0, 2)) await deliverWarrant(c, good, () => {});
  chain.clock += 241;
  const ev: GuardianEvent[] = [];
  await runNext(ctxs[1]!, { waitSeconds: 0, emit: (e) => ev.push(e) });
  assert.ok(ev.some((e) => e.kind === "published" && e.id === bad && e.guardian === 2), "its own bundle is published");
  assert.ok(ev.some((e) => e.kind === "bundle-unreadable" && e.id === bad && e.guardian === 1), "the bad bundle is named");
  assert.ok(ev.some((e) => e.kind === "trail-published" && e.id === good), "the other warrant is published");
  assert.deepEqual((await chain.status(bad)).published, [2]);
  // The next run does not fail either.
  await runNext(ctxs[1]!, { waitSeconds: 0, emit: () => {} });
  // The authority's publication skips the same bundle and says so; its opening has one valid delivery only.
  const pub = await publishTrail(chain, auth, bad);
  assert.deepEqual(pub.unreadable, [1]);
  const r = await openResult(chain, auth, transfers, bad).catch((e: Error) => e);
  assert.ok(r instanceof Error && /need 2 valid deliveries, have 1/.test(r.message), String(r));
});

test("a guardian seals a readable bundle that does not match its commitment on chain: the authority does not use it (review A4)", async (t) => {
  const { chain, ctxs, auth, open, transfers } = await setup(t);
  const id = await open("order a4-3");
  // Guardian 1's honest bundle, committed under another hash.
  const deliver = chain.deliver.bind(chain);
  chain.deliver = (signer, wid, _hash, envelope) => deliver(signer, wid, new Uint8Array(randomBytes(32)), envelope);
  await deliverWarrant(ctxs[0]!, id, () => {});
  chain.deliver = deliver;
  await deliverWarrant(ctxs[1]!, id, () => {});
  const r = await openResult(chain, auth, transfers, id).catch((e: Error) => e);
  assert.ok(r instanceof Error && /need 2 valid deliveries, have 1/.test(r.message), `the mismatching bundle was used: ${String(r)}`);
  chain.clock += 241;
  const ev: GuardianEvent[] = [];
  await runNext(ctxs[1]!, { waitSeconds: 0, emit: (e) => ev.push(e) });
  assert.ok(ev.some((e) => e.kind === "bundle-unreadable" && e.id === id && e.guardian === 1));
  assert.deepEqual((await chain.status(id)).published, [2]);
  assert.deepEqual((await publishTrail(chain, auth, id)).unreadable, [1]);
});
