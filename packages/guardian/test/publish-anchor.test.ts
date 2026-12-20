/**
 * Offline (verification of Dec 20, R2): publication reveals a warrant's scope
 * and salt and its bundles, so what it trusts is what this computer knows,
 * not the RPC's word. A guardian publishes only a warrant approved on this
 * computer (its approval record), and not before the latest notice date this
 * computer knows of: the one its approval screen showed, an extension voted
 * here, or the network's when later (an extension only moves the date later).
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { parseInstance, type DeployedInstance } from "@warrant/chain";
import { pointFromBytes, toHex } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant, syntheticTransfer } from "../../chain/testing/memory.js";
import { createAuthority, openWarrant, registerAuthority, requestExtension, scopeFromTransfers } from "../../cli/src/authority-core.js";
import { approveAndDeliver, approveExtension, dkgStep, guardianContext, runNext, warrantWork, type GuardianContext } from "../src/guardian.js";
import { initIdentity } from "../src/identity.js";
import { render, type GuardianEvent } from "../src/messages.js";

async function setup(t: { after: (f: () => void) => void }) {
  const root = mkdtempSync(join(tmpdir(), "warrant-publish-anchor-"));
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
  const w = await openWarrant(chain, auth, { items: await scopeFromTransfers(transfers, [{ txHash: tr.event.txHash }]), legalText: "order of Dec 20", noticeIn: 40_000, expiresIn: 200 });
  instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;
  return { homes, ids, chain, transfers, instance, ctxs, auth, w };
}

/** The chain as an RPC shows it, with warrant `id` changed by `change`; revealScope and publishDelivery are only recorded. */
function lying(chain: MemoryWarrant, id: number, change: (w: NonNullable<Awaited<ReturnType<MemoryWarrant["warrant"]>>>) => object, sent: unknown[]): MemoryWarrant {
  const fake = { hash: "00".repeat(32), ledger: 1, feeCharged: 100n, instructions: 1 };
  return new Proxy(chain, {
    get(target, prop, recv) {
      if (prop === "warrant") return async (x: number) => { const w = await target.warrant(x); return w && x === id ? { ...w, ...change(w) } : w; };
      if (prop === "status") return async (x: number) => { const s = await target.status(x); if (x !== id) return s; const w = (await target.warrant(x))!; const c = change(w) as { decision?: string; delivered?: number[] }; return { ...s, ...(c.decision === "Approved" ? { state: "Approved" } : {}), ...(c.delivered ? { delivered: c.delivered } : {}) }; };
      if (prop === "revealScope") return async (...a: unknown[]) => (sent.push(["revealScope", a[1]]), fake);
      if (prop === "publishDelivery") return async (...a: unknown[]) => (sent.push(["publishDelivery", a[1], a[2]]), fake);
      const v = Reflect.get(target, prop, recv);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
}

test("R2 A: a notice date the RPC moves into the past publishes nothing before the date this computer approved; at that date it publishes", async (t) => {
  const { homes, ids, chain, transfers, instance, ctxs, w } = await setup(t);
  for (const c of ctxs.slice(0, 2)) await approveAndDeliver(c, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: () => {} });
  assert.deepEqual((await chain.status(w.id)).delivered.sort(), [1, 2]);
  const real = (await chain.warrant(w.id))!.noticeAt;
  chain.clock += 600;
  const sent: unknown[] = [];
  const rpc = lying(chain, w.id, () => ({ noticeAt: chain.clock - 600 }), sent);
  for (const g of [0, 1]) {
    const c = await guardianContext({ home: homes[g]!, identity: ids[g]!.identity, instance, chain: rpc, transfers });
    const ev: GuardianEvent[] = [];
    await runNext(c, { waitSeconds: 0, emit: (e) => ev.push(e) });
    assert.deepEqual(sent, [], `guardian ${g + 1}: ${JSON.stringify(ev)}`);
    assert.ok(ev.some((e) => e.kind === "publish-later" && e.id === w.id && e.at === real), `guardian ${g + 1} says the date it knows: ${JSON.stringify(ev)}`);
  }
  // At the real date, with the same lying RPC, the scope goes out.
  chain.clock = real;
  const c1 = await guardianContext({ home: homes[0]!, identity: ids[0]!.identity, instance, chain, transfers });
  await runNext(c1, { waitSeconds: 0, emit: () => {} });
  assert.equal((await chain.status(w.id)).state, "Published");
});

test("R2 B: a warrant this computer did not approve, shown approved and delivered by it with its date passed, is not published; the run says why", async (t) => {
  const { homes, ids, chain, transfers, instance, ctxs, w } = await setup(t);
  for (const c of ctxs.slice(0, 2)) await chain.reject(c.identity.keypair, w.id);
  assert.equal((await chain.warrant(w.id))!.decision, "Rejected");
  chain.clock += 600;
  const sent: unknown[] = [];
  const rpc = lying(chain, w.id, () => ({ decision: "Approved", approvals: [1, 2], rejections: [], delivered: [1], noticeAt: chain.clock - 600 }), sent);
  const c1 = await guardianContext({ home: homes[0]!, identity: ids[0]!.identity, instance, chain: rpc, transfers });
  assert.deepEqual((await warrantWork(c1)).publish, []);
  const ev: GuardianEvent[] = [];
  await runNext(c1, { waitSeconds: 0, emit: (e) => ev.push(e) });
  assert.deepEqual(sent, [], JSON.stringify(ev));
  const told = ev.find((e) => e.kind === "publish-unrecorded" && e.id === w.id);
  assert.ok(told, JSON.stringify(ev));
  assert.match(render("en", told), /no record that you approved warrant \d+ on this computer.*does not publish/);
  assert.match(render("pt", told), /não tem registro de que você aprovou a ordem \d+ neste computador/);
});

test("R2: an extension voted on this computer holds publication back to its date, even when the RPC hides it", async (t) => {
  const { homes, ids, chain, transfers, instance, ctxs, auth, w } = await setup(t);
  for (const c of ctxs.slice(0, 2)) await approveAndDeliver(c, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: () => {} });
  assert.deepEqual((await chain.status(w.id)).delivered.sort(), [1, 2]);
  const original = (await chain.warrant(w.id))!.noticeAt;
  const req = await requestExtension(chain, auth, w.id, { noticeIn: 80_000, orderText: "Example Court, testnet fiction: notice extended" });
  instance.sealedDocuments[toHex(req.orderHash)] = req.orderDocument;
  for (const c of ctxs.slice(0, 2)) await approveExtension(c, w.id, () => {}, "from-reading");
  assert.equal((await chain.warrant(w.id))!.noticeAt, req.newNoticeAt);
  // Between the two dates, an RPC that shows the original date (the extension hidden).
  chain.clock = original + 60;
  const sent: unknown[] = [];
  const rpc = lying(chain, w.id, () => ({ noticeAt: original }), sent);
  for (const g of [0, 1]) {
    const c = await guardianContext({ home: homes[g]!, identity: ids[g]!.identity, instance, chain: rpc, transfers });
    const ev: GuardianEvent[] = [];
    await runNext(c, { waitSeconds: 0, emit: (e) => ev.push(e) });
    assert.deepEqual(sent, [], `guardian ${g + 1}: ${JSON.stringify(ev)}`);
    assert.ok(ev.some((e) => e.kind === "publish-later" && e.at === req.newNoticeAt), JSON.stringify(ev));
  }
});
