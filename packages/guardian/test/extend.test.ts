/**
 * Offline: the extension of a notice date (the authority asks under a new
 * order, two guardians approve the same parameters), the on-chain challenge
 * of a published delivery proof, and what a warrant with a sunset looks like
 * in this version. Against the in-memory contract of packages/chain/testing.
 */

import assert from "node:assert/strict";
import { mkdtempSync as mkdtempSyncFs, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { sha256 } from "@noble/hashes/sha2";
import { parseInstance, type DeployedInstance } from "@warrant/chain";
import { H, bundleHash, deliverPartial, deliveryCtx, deliveryProofToBytes, encodeBundle, mul, pointFromBytes, pointToBytes, publishedOrderMatches, sealEnvelope, concat, be32, toHex, type DeliveryItem } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant, syntheticTransfer } from "../../chain/testing/memory.js";
import { createAuthority, openWarrant, publishTrail, registerAuthority, requestExtension, scopeFromTransfers } from "../../cli/src/authority-core.js";
import { challengeInvalid, checkPublishedProofs } from "../../cli/src/challenge.js";
import { deployProfile } from "../../cli/src/profile.js";
import { approveAndDeliver, approveExtension, dkgStep, guardianContext, reviewWarrant, runNext, warrantWork, type GuardianContext } from "../src/guardian.js";
import { initIdentity } from "../src/identity.js";
import { render, type GuardianEvent } from "../src/messages.js";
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

const fresh = () => join(mkdtempSync(join(tmpdir(), "warrant-extend-")), "home");
const utf8 = (s: string) => new TextEncoder().encode(s);
/** Built from code points so this file does not contain the characters it bans. */
const DASHES = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`);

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
  for (let round = 0; round < 12; round += 1) {
    const outs = [];
    for (const c of ctxs) outs.push(await dkgStep(c));
    if (outs.every((o) => o.kind === "done")) break;
  }
  const gk = (await chain.groupKey())!;
  const auth = createAuthority(fresh(), "Example Court, testnet fiction");
  instance.labels[auth.address] = auth.label;
  await registerAuthority(chain, auth);
  const t = syntheticTransfer(pointFromBytes(gk.key), 42_000_000n);
  transfers.add(t);
  const items = await scopeFromTransfers(transfers, [{ txHash: t.event.txHash }]);
  return { homes, ids, chain, transfers, instance, ctxs, auth, items, t };
}

test("offline: the authority asks for an extension, the review shows it, two guardians approve the same parameters", async () => {
  const { chain, instance, ctxs, auth, items } = await setup();
  const w = await openWarrant(chain, auth, { items, legalText: "order 1", noticeIn: 240, expiresIn: 200 });
  instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;
  await approveAndDeliver(ctxs[0]!, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  await approveAndDeliver(ctxs[1]!, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: () => {} });

  // No request yet: nothing to approve, and the command says why.
  assert.equal((await reviewWarrant(ctxs[2]!, w.id)).extension, null);
  await assert.rejects(approveExtension(ctxs[2]!, w.id, () => {}), /no extension request/);

  const orderText = "Example Court, testnet fiction: order 2026-12-22/1, notice extended by one hour";
  const req = await requestExtension(chain, auth, w.id, { noticeIn: 3600, orderText });
  assert.equal(req.newNoticeAt, (await chain.now()) + 3600);
  assert.notEqual(toHex(req.orderHash), toHex(sha256(utf8(orderText))), "a salted commitment, not the plain hash of the order");
  assert.ok(publishedOrderMatches(req.orderHash, orderText, req.orderSalt));
  instance.sealedDocuments[toHex(req.orderHash)] = req.orderDocument;

  const rv = await reviewWarrant(ctxs[2]!, w.id);
  assert.ok(rv.extension, "the review shows the pending extension");
  assert.equal(rv.extension.newNoticeAt, req.newNoticeAt);
  assert.equal(rv.extension.orderHash, toHex(req.orderHash));
  assert.equal(rv.extension.orderText, orderText);
  assert.deepEqual(rv.extension.votes, []);
  assert.equal(rv.extension.myVote, false);
  assert.ok(rv.extension.allOk, JSON.stringify(rv.extension.checks.filter((c) => !c.ok)));
  assert.ok(rv.allOk, "the warrant's own checks are unchanged");

  // Every guardian sees it as pending work, and `next` says so.
  for (const c of ctxs) assert.deepEqual((await warrantWork(c)).extend, [w.id]);
  const told: GuardianEvent[] = [];
  await runNext(ctxs[2]!, { waitSeconds: 0, emit: (e) => told.push(e) });
  assert.ok(told.some((e) => e.kind === "needs-extension" && e.id === w.id), JSON.stringify(told.map((e) => e.kind)));

  // First vote: recorded, not applied; the same guardian cannot vote twice.
  const ev1: GuardianEvent[] = [];
  await approveExtension(ctxs[2]!, w.id, (e) => ev1.push(e), "from-reading");
  assert.deepEqual(
    ev1.map((e) => e.kind === "extension-voted" && e.applied),
    [false],
  );
  assert.deepEqual((await chain.extensionVotes(w.id)).map((v) => v.guardian), [3]);
  assert.equal((await reviewWarrant(ctxs[2]!, w.id)).extension!.myVote, true);
  await assert.rejects(approveExtension(ctxs[2]!, w.id, () => {}), /already voted/);
  assert.deepEqual((await warrantWork(ctxs[2]!)).extend, []);

  // Second vote with the same parameters applies it.
  const ev2: GuardianEvent[] = [];
  await approveExtension(ctxs[0]!, w.id, (e) => ev2.push(e), "from-reading");
  assert.ok(ev2.some((e) => e.kind === "extension-voted" && e.applied && e.at === req.newNoticeAt));
  const st = await chain.status(w.id);
  assert.equal(st.noticeAt, req.newNoticeAt);
  assert.equal(st.extensions, 1);
  assert.equal(await chain.extensionRequest(w.id), null);
  const applied = await chain.extensions(w.id);
  assert.deepEqual(applied[0]!.approvers, [1, 3]);
  assert.equal(applied[0]!.previousNoticeAt, w.noticeAt);

  // The review lists the applied extension; nothing is pending any more.
  const after = await reviewWarrant(ctxs[1]!, w.id);
  assert.equal(after.extension, null);
  assert.equal(after.extensions.length, 1);
  assert.equal(after.extensions[0]!.orderText, orderText);
  for (const c of ctxs) assert.deepEqual((await warrantWork(c)).extend, []);

  // The old notice date passes: nothing is published before the new one.
  chain.clock += 241;
  const early: GuardianEvent[] = [];
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: (e) => early.push(e) });
  assert.ok(early.some((e) => e.kind === "publish-later" && e.at === req.newNoticeAt));
  assert.equal((await chain.status(w.id)).state, "Delivered");
  chain.clock = req.newNoticeAt;
  const pub: GuardianEvent[] = [];
  await runNext(ctxs[1]!, { waitSeconds: 0, emit: (e) => pub.push(e) });
  assert.ok(pub.some((e) => e.kind === "trail-published"));
});

test("offline: an extension whose order text is missing or does not match its hash is not approved", async () => {
  const { chain, instance, ctxs, auth, items } = await setup();
  const w = await openWarrant(chain, auth, { items, legalText: "order 1", noticeIn: 600, expiresIn: 500 });
  instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;
  const req = await requestExtension(chain, auth, w.id, { noticeIn: 7200, orderText: "the real order" });
  const missing = (await reviewWarrant(ctxs[0]!, w.id)).extension!;
  assert.equal(missing.orderText, null);
  assert.equal(missing.allOk, false);
  await assert.rejects(approveExtension(ctxs[0]!, w.id, () => {}), /refusing to approve the extension/);
  // Sealed copies made for another order (here the legal basis), filed under this order's commitment, do not open for it.
  instance.sealedDocuments[toHex(req.orderHash)] = w.legalDocument;
  const forged = (await reviewWarrant(ctxs[0]!, w.id)).extension!;
  assert.equal(forged.allOk, false);
  assert.ok(forged.checks.some((c) => !c.ok && /does not open with your key/.test(c.en)));
  await assert.rejects(approveExtension(ctxs[0]!, w.id, () => {}), /refusing/);
  assert.deepEqual(await chain.extensionVotes(w.id), []);
  // The authority changes its request: the new one replaces the old.
  const again = await requestExtension(chain, auth, w.id, { noticeAt: w.noticeAt + 3600, orderText: "a different text" });
  instance.sealedDocuments[toHex(again.orderHash)] = again.orderDocument;
  assert.equal((await chain.extensionRequest(w.id))!.newNoticeAt, again.newNoticeAt);
  assert.ok((await reviewWarrant(ctxs[0]!, w.id)).extension!.allOk);
  // Bounds are the contract's: past the profile's maximum is refused there.
  await assert.rejects(requestExtension(chain, auth, w.id, { noticeIn: 31 * 86400 + 600, orderText: "too far" }), /ExtensionNotAllowed/);
});

test("offline: a published proof that does not verify is challenged on chain and suspends its guardian", async () => {
  const { homes, chain, instance, ctxs, auth, items, t } = await setup();
  const w = await openWarrant(chain, auth, { items, legalText: "order 1", noticeIn: 240, expiresIn: 200 });
  instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;
  await approveAndDeliver(ctxs[0]!, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  const g2 = ctxs[1]!;
  await chain.approveAuthority(g2.identity.keypair, auth.address);
  await chain.approve(g2.identity.keypair, w.id);
  // Guardian 1 delivers honestly; guardian 2 commits to a bundle whose V is moved by H.
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: () => {} });
  const share = loadShare(homes[1]!, chain.contractId)!.share;
  const A = auth.A;
  const dctx = deliveryCtx(g2.instanceBytes, w.id, items[0]!.event, items[0]!.rE);
  const d = deliverPartial(2, share, t.transfer.rE, A, dctx);
  const bad: DeliveryItem[] = [{ event: items[0]!.event, rE: items[0]!.rE, u: pointToBytes(d.U), v: pointToBytes(d.V.add(H)), proof: deliveryProofToBytes(d.proof) }];
  const guardians = await chain.guardians();
  const envelope = sealEnvelope([auth.box.publicKey, ...guardians.map((g) => g.x25519)], encodeBundle(bad), concat(utf8("WARRANT_BUNDLE_ENVELOPE_V1"), g2.instanceBytes, be32(w.id), be32(2)));
  await chain.deliver(g2.identity.keypair, w.id, bundleHash(w.id, 2, bad), envelope);

  // Before publication there is nothing to check.
  assert.deepEqual(await checkPublishedProofs(chain, w.id), []);
  chain.clock += 241;
  await publishTrail(chain, auth, w.id);
  const checked = await checkPublishedProofs(chain, w.id);
  assert.deepEqual(
    checked.map((c) => [c.guardian, c.slot, c.valid]),
    [
      [1, 0, true],
      [2, 0, false],
    ],
  );
  const sent = await challengeInvalid(chain, auth.keypair, w.id);
  assert.deepEqual(
    sent.map((s) => [s.guardian, s.slot, s.valid]),
    [[2, 0, false]],
  );
  const v = await chain.violations(w.id);
  assert.deepEqual(
    v.map((x) => [x.guardian, x.kind, x.slot]),
    [[2, "BadProof", 0]],
  );
  assert.equal((await chain.guardians())[1]!.suspended, true);
  // Already recorded: a second run sends nothing; an honest item challenged directly is just valid.
  assert.deepEqual(await challengeInvalid(chain, auth.keypair, w.id), []);
  await assert.rejects(chain.challengeItem(auth.keypair, w.id, 2, 0), /AlreadyChallenged/);
  assert.equal((await chain.challengeItem(auth.keypair, w.id, 1, 0)).valid, true);
  await assert.rejects(chain.challengeItem(auth.keypair, w.id, 1, 5), /NoSuchItem/);
  await assert.rejects(chain.challengeItem(auth.keypair, w.id, 3, 0), /NoDelivery/);
  assert.equal(toHex(pointToBytes(mul(share, H))), toHex((await chain.groupKey())!.verification[1]!));
});

test("offline: a warrant with a sunset fails review with a clear reason, and new instances forbid sunsets", async () => {
  const { chain, instance, ctxs, auth, items } = await setup();
  const w = await openWarrant(chain, auth, { items, legalText: "order 1", noticeIn: 240, expiresIn: 200 });
  instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;
  // An authority calling the contract directly with a sunset (the in-memory profile allows it).
  const now = await chain.now();
  const env = await chain.envelope(w.id);
  const withSunset = await chain.openWarrant(auth.keypair, { scopeHash: w.scopeHash, legalBasisHash: w.legalHash, envelope: env, noticeAt: now + 240, sunsetAt: now + 86400, expiresAt: now + 200 });
  const rv = await reviewWarrant(ctxs[0]!, withSunset.id);
  const c = rv.checks.find((x) => x.id === "time-lock")!;
  assert.equal(c.ok, false);
  assert.match(c.en, /sunset/);
  assert.match(c.en, /without a sunset/);
  assert.match(c.pt, /sem sunset/);
  await assert.rejects(approveAndDeliver(ctxs[0]!, withSunset.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true }), /check/);
  const profile = deployProfile({});
  assert.equal(profile.sunset, "Forbidden");
  assert.equal(profile.publicTrail, true);
  assert.equal(deployProfile({ minNotice: "2m", grace: "90" }).minNotice, 120);
  assert.equal(deployProfile({ minNotice: "2m", grace: "90" }).grace, 90);
});

test("messages: extension events and the extension question", () => {
  const link = "https://stellar.expert/explorer/testnet/tx/ab";
  assert.equal(render("pt", { kind: "ask-extend", id: 2 }), "Aprovar esta prorrogação? (s/n)");
  assert.equal(render("en", { kind: "ask-extend", id: 2 }), "Approve this extension? (y/n)");
  const events: GuardianEvent[] = [
    { kind: "extension-voted", id: 2, applied: false, at: 1_800_000_000, link },
    { kind: "extension-voted", id: 2, applied: true, at: 1_800_000_000, link },
    { kind: "needs-extension", id: 2, at: 1_800_000_000 },
  ];
  for (const lang of ["en", "pt"] as const) {
    for (const ev of events) {
      const text = render(lang, ev);
      assert.doesNotMatch(text, DASHES);
      if (ev.kind === "extension-voted") assert.ok(text.includes(link));
    }
  }
  assert.match(render("en", events[2]!), /npm run guardian -- extend 2/);
  assert.match(render("en", events[1]!), /notice date moved/);
  assert.match(render("pt", events[0]!), /aguardando/);
});
