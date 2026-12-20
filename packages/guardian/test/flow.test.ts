/**
 * Offline end to end: three guardians (three homes), an authority and four
 * warrants against the in-memory contract of packages/chain/testing. The same
 * code paths run against the testnet in test/e2e/testnet.e2e.ts.
 */

import assert from "node:assert/strict";
import { existsSync, mkdtempSync as mkdtempSyncFs, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { parseInstance, type DeployedInstance } from "@warrant/chain";
import { H, mul, pointFromBytes, pointToBytes, toHex } from "@warrant/core";
import { auditTransfer } from "@warrant/confidential-token-sdk";

import { MemoryTransfers, MemoryWarrant, syntheticTransfer } from "../../chain/testing/memory.js";
import { createAuthority, openResult, openWarrant, registerAuthority, scopeFromTransfers } from "../../cli/src/authority-core.js";
import { reconstructSecretTestOnly } from "../../core/test/helpers.js";
import { approveAndDeliver, deliverWarrant, dkgStep, guardianContext, rejectWarrant, reviewWarrant, runNext, runPending, NotAGuardianError, type GuardianContext } from "../src/guardian.js";
import { initIdentity } from "../src/identity.js";
import type { GuardianEvent } from "../src/messages.js";
import { loadShare } from "../src/secrets.js";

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

const fresh = () => join(mkdtempSync(join(tmpdir(), "warrant-flow-")), "home");
const posix = process.platform !== "win32";

async function setup() {
  const homes = [fresh(), fresh(), fresh()];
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
  return { homes, ids, chain, transfers, instance, ctxs };
}

async function runDkgInterleaved(ctxs: GuardianContext[]) {
  for (let round = 0; round < 12; round += 1) {
    const outs = [];
    for (const c of ctxs) outs.push(await dkgStep(c));
    if (outs.every((o) => o.kind === "done")) return outs;
  }
  throw new Error("DKG did not finish");
}

test("offline: plain npm run guardian says group key created once, in the run that took part", async () => {
  const { ctxs } = await setup();
  const g3: GuardianEvent[] = [];
  // Guardian 3 runs the plain command; the other two act while it waits.
  const others = async () => {
    await dkgStep(ctxs[0]!);
    await dkgStep(ctxs[1]!);
  };
  const r = await runPending(ctxs[2]!, { waitSeconds: 3600, emit: (e) => g3.push(e), sleep: others });
  assert.equal(r, "done");
  assert.ok(g3.some((e) => e.kind === "dkg-waiting"), "guardian 3 waited for the others");
  assert.equal(g3.filter((e) => e.kind === "dkg-done").length, 1, "said once");
  // Days later, the same command does not announce the key again.
  const later: GuardianEvent[] = [];
  assert.equal(await runPending(ctxs[2]!, { waitSeconds: 3600, emit: (e) => later.push(e), sleep: others }), "done");
  assert.equal(later.filter((e) => e.kind === "dkg-done").length, 0);
});

test("offline: a guardian who closed the window before the DKG ended hears group key created on the next run, once", async () => {
  const { ctxs } = await setup();
  await runDkgInterleaved(ctxs); // the steps ran, but no run of these guardians saw the end
  const first: GuardianEvent[] = [];
  await runPending(ctxs[1]!, { waitSeconds: 0, emit: (e) => first.push(e) });
  assert.equal(first.filter((e) => e.kind === "dkg-done").length, 1, "plain npm run guardian, next run");
  const again: GuardianEvent[] = [];
  await runPending(ctxs[1]!, { waitSeconds: 0, emit: (e) => again.push(e) });
  assert.equal(again.filter((e) => e.kind === "dkg-done").length, 0, "and not after that");
  const viaNext: GuardianEvent[] = [];
  await runNext(ctxs[2]!, { waitSeconds: 0, emit: (e) => viaNext.push(e) });
  assert.equal(viaNext.filter((e) => e.kind === "dkg-done").length, 1, "npm run guardian -- next, next run");
  const viaNextAgain: GuardianEvent[] = [];
  await runNext(ctxs[2]!, { waitSeconds: 0, emit: (e) => viaNextAgain.push(e) });
  assert.equal(viaNextAgain.filter((e) => e.kind === "dkg-done").length, 0);
});

test("offline: DKG through the contract, then two warrants opened, delivered, published, one LATE", async () => {
  const { homes, chain, transfers, instance, ctxs } = await setup();
  assert.deepEqual(
    ctxs.map((c) => c.index),
    [1, 2, 3],
  );

  // DKG: each guardian alone decides its next step from chain state.
  const first = await dkgStep(ctxs[0]!);
  assert.equal(first.kind, "acted");
  const second = await dkgStep(ctxs[0]!);
  assert.deepEqual(second, { kind: "waiting", step: "round1" });
  const outs = await runDkgInterleaved(ctxs);
  const gk = (await chain.groupKey())!;
  assert.ok(gk);
  assert.equal(toHex(chain.registry.get(0)!), toHex(gk.key));
  for (const o of outs) assert.equal(o.kind === "done" && o.key, toHex(gk.key));
  for (const [i, h] of homes.entries()) {
    const s = loadShare(h, chain.contractId)!;
    assert.equal(s.epoch, 1);
    assert.equal(toHex(pointToBytes(mul(s.share, H))), toHex(gk.verification[i]!), "share matches K_i on chain");
    if (posix) for (const f of readdirSync(join(h, "instances", chain.contractId))) assert.equal(statSync(join(h, "instances", chain.contractId, f)).mode & 0o077, 0, f);
    assert.ok(!existsSync(join(h, "instances", chain.contractId, "dkg-epoch1.json")), "DKG coefficients are deleted once the key is confirmed");
  }

  // Authority with a proof of possession; a confidential transfer under K.
  const authHome = fresh();
  const auth = createAuthority(authHome, "Example Court, testnet fiction");
  instance.labels[auth.address] = auth.label;
  await registerAuthority(chain, auth);
  const K = pointFromBytes(gk.key);
  const t = syntheticTransfer(K, 123_000_000n);
  transfers.add(t);
  const items = await scopeFromTransfers(transfers, [{ txHash: t.event.txHash }]);
  assert.equal(items.length, 1);
  const w1 = await openWarrant(chain, auth, { items, legalText: "Example Court, testnet fiction: order 2026-12-22/1", noticeIn: 240, expiresIn: 200 });
  instance.sealedDocuments[toHex(w1.legalHash)] = w1.legalDocument;

  // Review: every automatic check passes.
  const rv = await reviewWarrant(ctxs[0]!, w1.id);
  assert.equal(rv.items!.length, 1);
  assert.ok(rv.allOk, JSON.stringify(rv.checks.filter((c) => !c.ok)));
  assert.equal(rv.authority.label, "Example Court, testnet fiction");
  assert.ok(rv.checks.find((c) => c.id === "event")!.ok);
  // One language per line: the Portuguese text of the event check names sender and receiver in Portuguese.
  const event = rv.checks.find((c) => c.id === "event")!;
  assert.match(event.en, /\(ledger \d+, from G\w{5}\.\.\. to G\w{5}\.\.\.\)$/);
  assert.match(event.pt, /\(ledger \d+, de G\w{5}\.\.\. para G\w{5}\.\.\.\)$/);

  // Guardian 1 approves first (and endorses the new authority); it has to wait for a second approval.
  const ev1: GuardianEvent[] = [];
  await approveAndDeliver(ctxs[0]!, w1.id, { waitSeconds: 0, emit: (e) => ev1.push(e), recordFromReading: true });
  assert.ok(ev1.some((e) => e.kind === "authority-endorsed"));
  assert.ok(ev1.some((e) => e.kind === "waiting-approval"));
  assert.ok(!ev1.some((e) => e.kind === "delivered"));
  const ev2: GuardianEvent[] = [];
  await approveAndDeliver(ctxs[1]!, w1.id, { waitSeconds: 0, emit: (e) => ev2.push(e), recordFromReading: true });
  assert.ok(ev2.some((e) => e.kind === "delivered"));
  // Guardian 1's next run delivers.
  const ev1b: GuardianEvent[] = [];
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: (e) => ev1b.push(e) });
  assert.ok(ev1b.some((e) => e.kind === "delivered" && e.id === w1.id));
  assert.deepEqual((await chain.status(w1.id)).delivered.sort(), [1, 2]);

  // The authority opens the transfer from the two deliveries: same as the SDK's auditTransfer.
  const res = await openResult(chain, auth, transfers, w1.id);
  const opened = res.events[0]!;
  assert.equal(opened.amount, 123_000_000n);
  assert.ok(opened.cTransferOk);
  assert.ok(opened.channelsAgree);
  const shares = new Map(homes.map((h, i) => [i + 1, loadShare(h, chain.contractId)!.share] as const));
  const k = reconstructSecretTestOnly(new Map([...shares].slice(0, 2)));
  const sdk = auditTransfer(k, t.transfer);
  assert.deepEqual(
    { amount: opened.amount, senderBalance: opened.senderBalance, senderBlinding: opened.senderBlinding, rTransfer: opened.rTransfer, channelsAgree: opened.channelsAgree },
    sdk,
  );

  // Before the notice date nothing is published; after it, the guardian's next run publishes the trail.
  const early: GuardianEvent[] = [];
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: (e) => early.push(e) });
  assert.ok(early.some((e) => e.kind === "publish-later" && e.id === w1.id));
  chain.clock += 241;
  const pub: GuardianEvent[] = [];
  await runNext(ctxs[1]!, { waitSeconds: 0, emit: (e) => pub.push(e) });
  assert.ok(pub.some((e) => e.kind === "trail-published" && e.id === w1.id), JSON.stringify(pub.map((e) => e.kind)));
  const st1 = await chain.status(w1.id);
  assert.equal(st1.state, "Published");
  assert.equal(st1.violations, 0);
  // As on chain, publication drops the sealed copy of each bundle; the authority still opens the transfer, from the published items.
  for (const g of [1, 2]) assert.equal((await chain.delivery(w1.id, g))!.envelope.length, 0, `guardian ${g}: the sealed copy is dropped`);
  const reopened = await openResult(chain, auth, transfers, w1.id);
  assert.equal(reopened.events[0]!.amount, 123_000_000n);
  assert.ok(reopened.events[0]!.cTransferOk);
  assert.deepEqual(reopened.deliveries.map((d) => d.proofsOk), [true, true]);
  // Guardian 2 published guardian 1's bundle too: guardian 1's next run says so, once.
  const told: GuardianEvent[] = [];
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: (e) => told.push(e) });
  assert.deepEqual(
    told.filter((e) => e.kind === "trail-published").map((e) => "id" in e && e.id),
    [w1.id],
  );
  const toldAgain: GuardianEvent[] = [];
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: (e) => toldAgain.push(e) });
  assert.equal(toldAgain.filter((e) => e.kind === "trail-published").length, 0);
  const toldPublisher: GuardianEvent[] = [];
  await runNext(ctxs[1]!, { waitSeconds: 0, emit: (e) => toldPublisher.push(e) });
  assert.equal(toldPublisher.filter((e) => e.kind === "trail-published").length, 0, "the guardian who published already saw it");

  // Warrant 2: approved by guardians 1 and 3, delivered, then nobody publishes: LATE.
  const w2 = await openWarrant(chain, auth, { items, legalText: "order 2", noticeIn: 120, expiresIn: 100 });
  instance.sealedDocuments[toHex(w2.legalHash)] = w2.legalDocument;
  await approveAndDeliver(ctxs[0]!, w2.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  await approveAndDeliver(ctxs[2]!, w2.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: () => {} });
  assert.deepEqual((await chain.status(w2.id)).delivered.sort(), [1, 3]);
  chain.clock += 120 + 60 + 1;
  const st2 = await chain.status(w2.id);
  assert.equal(st2.state, "Late");
  assert.deepEqual(st2.unpublished.sort(), [1, 3]);
});

test("offline: an approver that never delivers cannot hold a warrant: the third guardian joins it, delivers, and the authority opens the transfer (audit C2)", async () => {
  const { chain, transfers, instance, ctxs } = await setup();
  await runDkgInterleaved(ctxs);
  const gk = (await chain.groupKey())!;
  const auth = createAuthority(fresh(), "Example Court, testnet fiction");
  instance.labels[auth.address] = auth.label;
  await registerAuthority(chain, auth);
  const t = syntheticTransfer(pointFromBytes(gk.key), 77_000_000n);
  transfers.add(t);
  const items = await scopeFromTransfers(transfers, [{ txHash: t.event.txHash }]);
  const w = await openWarrant(chain, auth, { items, legalText: "Example Court, testnet fiction: order C2", noticeIn: 240, expiresIn: 200 });
  instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;

  // Guardian 2 votes first and is never seen again; guardian 1 approves second and delivers.
  await approveAndDeliver(ctxs[1]!, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  await approveAndDeliver(ctxs[0]!, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  let st = await chain.status(w.id);
  assert.deepEqual([st.decision, st.approvals, st.delivered], ["Approved", [2, 1], [1]]);

  // Guardian 3 joins the approved warrant and delivers in place of guardian 2.
  const ev3: GuardianEvent[] = [];
  await approveAndDeliver(ctxs[2]!, w.id, { waitSeconds: 0, emit: (e) => ev3.push(e), recordFromReading: true });
  assert.ok(ev3.some((e) => e.kind === "voted") && ev3.some((e) => e.kind === "delivered"), JSON.stringify(ev3.map((e) => e.kind)));
  st = await chain.status(w.id);
  assert.deepEqual([st.state, st.approvals, st.delivered], ["Delivered", [2, 1, 3], [1, 3]]);
  const res = await openResult(chain, auth, transfers, w.id);
  assert.equal(res.events[0]!.amount, 77_000_000n);
});

test("offline: two deliveries, one of them junk, do not keep the third guardian out: it joins before the expiry, delivers, and the authority opens the transfer (verification of Dec 20, N1)", async () => {
  const { chain, transfers, instance, ctxs, ids } = await setup();
  await runDkgInterleaved(ctxs);
  const gk = (await chain.groupKey())!;
  const auth = createAuthority(fresh(), "Example Court, testnet fiction");
  instance.labels[auth.address] = auth.label;
  await registerAuthority(chain, auth);
  const t = syntheticTransfer(pointFromBytes(gk.key), 78_000_000n);
  transfers.add(t);
  const items = await scopeFromTransfers(transfers, [{ txHash: t.event.txHash }]);
  const w = await openWarrant(chain, auth, { items, legalText: "Example Court, testnet fiction: order N1", noticeIn: 240, expiresIn: 200 });
  instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;

  // Guardian 2 votes first; guardian 1 approves second and delivers; guardian 2 then commits to a bundle that opens nothing.
  await approveAndDeliver(ctxs[1]!, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  await approveAndDeliver(ctxs[0]!, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  await chain.deliver(ids[1]!.identity.keypair, w.id, new Uint8Array(32).fill(0xee), new Uint8Array(10));
  let st = await chain.status(w.id);
  assert.deepEqual([st.state, st.approvals, st.delivered], ["Delivered", [2, 1], [1, 2]]);

  // Guardian 3, honest, has not voted: the warrant has not expired, so it joins, approves and delivers.
  const ev3: GuardianEvent[] = [];
  await approveAndDeliver(ctxs[2]!, w.id, { waitSeconds: 0, emit: (e) => ev3.push(e), recordFromReading: true });
  assert.ok(ev3.some((e) => e.kind === "voted") && ev3.some((e) => e.kind === "delivered"), JSON.stringify(ev3.map((e) => e.kind)));
  st = await chain.status(w.id);
  assert.deepEqual([st.approvals, st.delivered], [[2, 1, 3], [1, 2, 3]]);
  const res = await openResult(chain, auth, transfers, w.id);
  assert.equal(res.events[0]!.amount, 78_000_000n);
  assert.deepEqual(res.deliveries.filter((d) => d.unreadable).map((d) => d.guardian), [2]);

  // Run again, it has nothing left to do: it already delivered.
  const again: GuardianEvent[] = [];
  await approveAndDeliver(ctxs[2]!, w.id, { waitSeconds: 0, emit: (e) => again.push(e), recordFromReading: true });
  assert.deepEqual(again, []);
});

test("offline: a forged R_e fails review, cannot be approved or delivered; two rejections close a warrant", async () => {
  const { chain, transfers, ctxs } = await setup();
  await runDkgInterleaved(ctxs);
  const gk = (await chain.groupKey())!;
  const auth = createAuthority(fresh(), "Example Court, testnet fiction");
  await registerAuthority(chain, auth);
  const t = syntheticTransfer(pointFromBytes(gk.key), 5_000_000n);
  transfers.add(t);
  const forged = [{ event: t.event, rE: pointToBytes(mul(12345n, H)) }];
  const w = await openWarrant(chain, auth, { items: forged, legalText: "forged", noticeIn: 240, expiresIn: 200 });
  const rv = await reviewWarrant(ctxs[0]!, w.id);
  assert.equal(rv.allOk, false);
  assert.equal(rv.checks.find((c) => c.id === "event")!.ok, false);
  await assert.rejects(approveAndDeliver(ctxs[0]!, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true }), /check/);
  assert.deepEqual((await chain.status(w.id)).approvals, []);
  // Even if a warrant with that scope were approved, deliver refuses the point that is not on chain.
  await assert.rejects(deliverWarrant(ctxs[0]!, w.id, () => {}), /not approved|R_e/);

  await rejectWarrant(ctxs[1]!, w.id, () => {});
  await rejectWarrant(ctxs[2]!, w.id, () => {});
  assert.equal((await chain.status(w.id)).state, "Rejected");
});

test("offline: an address that is not one of the three guardians is told so", async () => {
  const { chain, transfers, instance } = await setup();
  const outsider = await initIdentity(fresh(), { label: "x", fund: async () => "funded" });
  await assert.rejects(guardianContext({ home: fresh(), identity: outsider.identity, instance, chain, transfers }), (e: unknown) => e instanceof NotAGuardianError && e.address === outsider.identity.address);
});

test("offline: another account copies a warrant's scope_hash, legal basis and sealed scope into a warrant of its own; the guardians refuse it (review C1)", async () => {
  const { chain, transfers, instance, ctxs } = await setup();
  await runDkgInterleaved(ctxs);
  const K = pointFromBytes((await chain.groupKey())!.key);
  const t = syntheticTransfer(K, 123_000_000n);
  transfers.add(t);
  const legal = "Example Court, testnet fiction: order 2026-12-22/c1";
  const a = createAuthority(fresh(), "Example Court, testnet fiction");
  instance.labels[a.address] = a.label;
  await registerAuthority(chain, a);
  const w1 = await openWarrant(chain, a, { items: await scopeFromTransfers(transfers, [{ txHash: t.event.txHash }]), legalText: legal, noticeIn: 240, expiresIn: 200 });
  instance.sealedDocuments[toHex(w1.legalHash)] = w1.legalDocument;
  // Any account registers itself (no name in the instance file) and replays warrant 1 under its own key.
  const b = createAuthority(fresh(), "someone");
  await registerAuthority(chain, b);
  const copied = (await chain.warrant(w1.id))!;
  const now = await chain.now();
  const w2 = await chain.openWarrant(b.keypair, { scopeHash: copied.scopeHash, legalBasisHash: copied.legalBasisHash, envelope: await chain.envelope(w1.id), noticeAt: now + 240, sunsetAt: null, expiresAt: now + 200 });
  const rv = await reviewWarrant(ctxs[0]!, w2.id);
  assert.equal(rv.allOk, false);
  assert.equal(rv.checks.find((c) => c.id === "scope-seal")!.ok, false, "the sealed scope is bound to its authority and legal basis");
  assert.equal(rv.checks.find((c) => c.id === "authority-label")!.ok, false, "an authority the instance file does not name");
  await assert.rejects(approveAndDeliver(ctxs[0]!, w2.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true }), /refusing to approve warrant 2/);
  assert.equal((await chain.authority(b.address))!.approvals.length, 0, "nobody endorsed the unknown account");
  // Warrant 1 itself still checks out.
  assert.ok((await reviewWarrant(ctxs[0]!, w1.id)).allOk);
});

test("offline: a warrant whose legal basis text is not in the instance file is not approved (review M1)", async () => {
  const { chain, transfers, instance, ctxs } = await setup();
  await runDkgInterleaved(ctxs);
  const t = syntheticTransfer(pointFromBytes((await chain.groupKey())!.key), 1_000_000n);
  transfers.add(t);
  const a = createAuthority(fresh(), "Example Court, testnet fiction");
  instance.labels[a.address] = a.label;
  await registerAuthority(chain, a);
  const w = await openWarrant(chain, a, { items: await scopeFromTransfers(transfers, [{ txHash: t.event.txHash }]), legalText: "order m1", noticeIn: 240, expiresIn: 200 });
  const rv = await reviewWarrant(ctxs[0]!, w.id);
  assert.equal(rv.allOk, false);
  assert.equal(rv.checks.find((c) => c.id === "legal-basis")?.ok, false);
  instance.documents[toHex(w.legalHash)] = "order m1";
  const junk = await reviewWarrant(ctxs[0]!, w.id);
  assert.equal(junk.checks.find((c) => c.id === "legal-basis")?.ok, false, "a text that does not open the salted commitment is set aside, and there is still no sealed copy");
  assert.equal(junk.notes.length, 1);
  delete instance.documents[toHex(w.legalHash)];
  instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;
  assert.ok((await reviewWarrant(ctxs[0]!, w.id)).allOk);
});

test("offline: a guardian refuses an instance whose contract runs a wasm that is not a pinned build (review A5)", async () => {
  const { ids, chain, transfers, instance, homes } = await setup();
  const pinned = ["aa".repeat(32), "bb".repeat(32)];
  chain.wasm = "cc".repeat(32);
  await assert.rejects(guardianContext({ home: homes[0]!, identity: ids[0]!.identity, instance, chain, transfers, pinnedWasm: pinned }), /not a pinned build/);
  chain.wasm = "bb".repeat(32);
  assert.equal((await guardianContext({ home: homes[0]!, identity: ids[0]!.identity, instance, chain, transfers, pinnedWasm: pinned })).index, 1);
});

test("offline: a guardian refuses an instance whose executable is not a plain Wasm hash, or was not read (CAP-85)", async () => {
  const { ids, chain, transfers, instance, homes } = await setup();
  const ctx = () => guardianContext({ home: homes[0]!, identity: ids[0]!.identity, instance, chain, transfers, pinnedWasm: ["bb".repeat(32)] });
  chain.wasm = "bb".repeat(32);
  chain.exe = { kind: "external-ref" };
  await assert.rejects(ctx(), /the executable of contract \S+ is not a plain Wasm hash \(a CAP-85 external reference can be repointed by its owner\): it is a CAP-85 external reference/);
  chain.exe = { kind: "unknown", detail: "executable type 7" };
  await assert.rejects(ctx(), /not a plain Wasm hash .*executable type 7/);
  chain.exe = null;
  chain.wasm = null;
  await assert.rejects(ctx(), /not a plain Wasm hash .*: it is not read/, "no ledger entry read: refused, as before");
  chain.wasm = "bb".repeat(32);
  assert.equal((await ctx()).index, 1);
});
