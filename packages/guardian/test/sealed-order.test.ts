/**
 * Offline: the text of a court order (the legal basis of a warrant, the order
 * behind an extension) never reaches the public instance file before the
 * notice date. The authority seals it to each guardian; the guardian opens
 * its own box to review it and checks it against the commitment on chain;
 * at the notice date the authority publishes the text and its salt.
 * Against the in-memory contract of packages/chain/testing.
 */

import assert from "node:assert/strict";
import { mkdtempSync as mkdtempSyncFs, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { sha256 } from "@noble/hashes/sha2";
import { parseInstance, withPublishedDocuments, type DeployedInstance } from "@warrant/chain";
import { encodeOrderText, fromHex, orderBoxInfo, pointFromBytes, publishedOrderMatches, sealTo, toHex } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant, syntheticTransfer } from "../../chain/testing/memory.js";
import { createAuthority, openWarrant, publishableOrders, recordOpened, recordSealed, registerAuthority, requestExtension, scopeFromTransfers } from "../../cli/src/authority-core.js";
import { approveAndDeliver, approveExtension, dkgStep, guardianContext, rejectWarrant, reviewWarrant, runNext, type GuardianContext } from "../src/guardian.js";
import { initIdentity } from "../src/identity.js";

const made: string[] = [];
const mkdtempSync = (prefix: string): string => {
  const d = mkdtempSyncFs(prefix);
  made.push(d);
  return d;
};
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

const fresh = () => join(mkdtempSync(join(tmpdir(), "warrant-sealed-order-")), "home");
const utf8 = (s: string) => new TextEncoder().encode(s);
const LEGAL = "Example Court, testnet fiction: order 2026-12-22/tipoff, suspected fraud by the holder of account GXYZ";
const SECRET_PART = "suspected fraud by the holder";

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
      guardians: ids.map((r, i) => ({ index: i + 1, address: r.identity.address, x25519: `x25519:${toHex(r.identity.box.publicKey)}` })),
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
  const auth = createAuthority(fresh(), "Example Court, testnet fiction");
  await registerAuthority(chain, auth);
  const t = syntheticTransfer(pointFromBytes((await chain.groupKey())!.key), 42_000_000n);
  transfers.add(t);
  const items = await scopeFromTransfers(transfers, [{ txHash: t.event.txHash }]);
  return { ids, chain, instance, ctxs, auth, items };
}

/** What `npm run authority -- open --record` writes, put where the guardians read it (the instance file after git pull). */
function adopt(instance: DeployedInstance, file: ReturnType<typeof recordOpened>): void {
  const again = parseInstance(file, "memory") as DeployedInstance;
  instance.labels = again.labels;
  instance.sealedDocuments = again.sealedDocuments;
  instance.publishedDocuments = again.publishedDocuments;
  instance.file = again.file;
}

test("offline: the public instance file and the chain hold a salted commitment and one sealed box per guardian, never the legal basis text", async () => {
  const { chain, instance, auth, items } = await setup();
  const w = await openWarrant(chain, auth, { items, legalText: LEGAL, noticeIn: 240, expiresIn: 200 });
  const file = recordOpened(instance.file, auth, w);
  const written = JSON.stringify(file);
  assert.ok(!written.includes(SECRET_PART), "no part of the order text in the instance file");
  assert.ok(!written.includes(toHex(utf8(SECRET_PART))), "nor in hex");
  const doc = file.sealedDocuments?.[toHex(w.legalHash)];
  assert.ok(doc, "the sealed copies are filed under the commitment on chain");
  assert.equal(doc.kind, "legal-basis");
  assert.deepEqual(Object.keys(doc.boxes).sort(), ["0", "1", "2", "3"], "one box per guardian and one for the authority");
  assert.equal(file.labels?.[auth.address], "Example Court, testnet fiction", "the authority's name stays public");
  assert.equal(file.documents, undefined, "no clear text documents");
  const onChain = (await chain.warrant(w.id))!;
  assert.equal(toHex(onChain.legalBasisHash), toHex(w.legalHash));
  assert.notEqual(toHex(onChain.legalBasisHash), toHex(sha256(utf8(LEGAL))), "not a plain hash that a guess of the order could confirm");
});

test("offline: each guardian's review opens its own box and shows the legal basis; another guardian's box does not open for it", async () => {
  const { chain, instance, ctxs, auth, items } = await setup();
  const w = await openWarrant(chain, auth, { items, legalText: LEGAL, noticeIn: 240, expiresIn: 200 });
  adopt(instance, recordOpened(instance.file, auth, w));
  for (const c of ctxs) {
    const rv = await reviewWarrant(c, w.id);
    assert.ok(rv.allOk, `guardian ${c.index}: ${JSON.stringify(rv.checks.filter((x) => !x.ok))}`);
    assert.equal(rv.legalBasis.text, LEGAL);
    assert.equal(rv.legalBasis.state, "sealed");
    assert.match(rv.checks.find((x) => x.id === "legal-basis")!.pt, /abre com a sua chave e confere com o compromisso/);
  }
  // Guardian 1 is handed guardian 2's box: it does not open with guardian 1's key.
  const doc = instance.sealedDocuments[toHex(w.legalHash)]!;
  doc.boxes["1"] = doc.boxes["2"]!;
  const g1 = await reviewWarrant(ctxs[0]!, w.id);
  assert.equal(g1.allOk, false);
  assert.equal(g1.legalBasis.text, null);
  assert.match(g1.checks.find((x) => x.id === "legal-basis")!.pt, /não abre com a sua chave/);
  assert.ok((await reviewWarrant(ctxs[1]!, w.id)).allOk, "guardian 2 still opens its own");
});

test("offline: a tampered box, a text that does not match the commitment, or no sealed copy fails the review and blocks the approval", async () => {
  const { ids, chain, instance, ctxs, auth, items } = await setup();
  const w = await openWarrant(chain, auth, { items, legalText: LEGAL, noticeIn: 240, expiresIn: 200 });
  adopt(instance, recordOpened(instance.file, auth, w));
  const hash = toHex(w.legalHash);
  const good = instance.sealedDocuments[hash]!.boxes["1"]!;

  const flipped = fromHex(good);
  flipped[flipped.length - 20]! ^= 1;
  instance.sealedDocuments[hash]!.boxes["1"] = toHex(flipped);
  const rv1 = await reviewWarrant(ctxs[0]!, w.id);
  assert.equal(rv1.checks.find((x) => x.id === "legal-basis")!.ok, false);
  assert.match(rv1.checks.find((x) => x.id === "legal-basis")!.en, /does not open with your key/);
  await assert.rejects(approveAndDeliver(ctxs[0]!, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true }), /refusing to approve warrant/);

  // Someone who knows guardian 1's public key seals another text under the right commitment: it opens, but does not match.
  const salt = new Uint8Array(32).fill(3);
  const forged = sealTo(ids[0]!.identity.box.publicKey, encodeOrderText(salt, "Example Court, testnet fiction: a harmless order"), orderBoxInfo(ctxs[0]!.instanceBytes, auth.address, w.legalHash, 1));
  instance.sealedDocuments[hash]!.boxes["1"] = toHex(forged);
  const rv2 = await reviewWarrant(ctxs[0]!, w.id);
  assert.equal(rv2.checks.find((x) => x.id === "legal-basis")!.ok, false);
  assert.match(rv2.checks.find((x) => x.id === "legal-basis")!.pt, /NÃO confere com o compromisso/);
  assert.equal(rv2.legalBasis.text, null, "a text that does not match is not shown as the order");
  await assert.rejects(approveAndDeliver(ctxs[0]!, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true }), /refusing to approve warrant/);

  delete instance.sealedDocuments[hash];
  const rv3 = await reviewWarrant(ctxs[0]!, w.id);
  assert.match(rv3.checks.find((x) => x.id === "legal-basis")!.pt, /não está no arquivo da instância: rode git pull/);
  await assert.rejects(approveAndDeliver(ctxs[0]!, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true }), /refusing to approve warrant/);
  assert.deepEqual((await chain.status(w.id)).approvals, [], "nobody approved");

  // The text in the clear in the public file before the notice date is a leak: the review says so and does not pass.
  instance.sealedDocuments[hash] = { kind: "legal-basis", authority: auth.address, boxes: { "1": good } };
  instance.publishedDocuments[hash] = { text: LEGAL, salt: toHex(w.legalSalt) };
  const rv4 = await reviewWarrant(ctxs[0]!, w.id);
  assert.equal(rv4.checks.find((x) => x.id === "legal-basis")!.ok, false);
  assert.match(rv4.checks.find((x) => x.id === "legal-basis")!.en, /public before the notice date/);
});

test("offline: an entry in the public file that does not open the commitment is no leak: the review ignores it with a note and reads the guardian's own box", async () => {
  const { chain, instance, ctxs, auth, items } = await setup();
  const w = await openWarrant(chain, auth, { items, legalText: LEGAL, noticeIn: 240, expiresIn: 200 });
  adopt(instance, recordOpened(instance.file, auth, w));
  const hash = toHex(w.legalHash);
  instance.publishedDocuments[hash] = { text: LEGAL, salt: "00".repeat(32) };
  instance.documents[hash] = "Example Court, testnet fiction: some other order";
  const rv = await reviewWarrant(ctxs[0]!, w.id);
  assert.ok(rv.allOk, JSON.stringify(rv.checks));
  assert.equal(rv.legalBasis.text, LEGAL);
  assert.equal(rv.legalBasis.state, "sealed");
  assert.equal(rv.notes.length, 2, JSON.stringify(rv.notes));
  assert.ok(rv.notes.every((n) => /does not open its commitment/.test(n.en) && /não abre o compromisso/.test(n.pt)));
  await approveAndDeliver(ctxs[0]!, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  assert.deepEqual((await chain.status(w.id)).approvals, [1], "the approval goes through");
  // One that opens the commitment (the real salt) is the leak.
  instance.publishedDocuments[hash] = { text: LEGAL, salt: toHex(w.legalSalt) };
  const leak = await reviewWarrant(ctxs[1]!, w.id);
  assert.match(leak.checks.find((x) => x.id === "legal-basis")!.en, /public before the notice date/);
});

test("offline: at the notice date the authority publishes the text and its salt, which match the commitment; not before", async () => {
  const { chain, instance, ctxs, auth, items } = await setup();
  const w = await openWarrant(chain, auth, { items, legalText: LEGAL, noticeIn: 240, expiresIn: 200 });
  adopt(instance, recordOpened(instance.file, auth, w));
  await approveAndDeliver(ctxs[0]!, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  await approveAndDeliver(ctxs[1]!, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: () => {} });
  await assert.rejects(publishableOrders(chain, auth, instance, w.id), /notice date/);

  chain.clock += 241;
  const out = await publishableOrders(chain, auth, instance, w.id);
  assert.deepEqual(out.missing, []);
  assert.equal(out.documents.length, 1);
  const d = out.documents[0]!;
  assert.equal(d.hash, toHex(w.legalHash));
  assert.equal(d.kind, "legal-basis");
  assert.equal(d.document.text, LEGAL);
  assert.ok(publishedOrderMatches(w.legalHash, d.document.text, fromHex(d.document.salt)), "anyone recomputes the commitment");
  const file = withPublishedDocuments(instance.file, out.documents);
  assert.deepEqual(file.publishedDocuments?.[d.hash], d.document);
  // After the notice date, the review of a guardian shows the published text, checked.
  adopt(instance, file);
  const rv = await reviewWarrant(ctxs[2]!, w.id);
  assert.equal(rv.legalBasis.text, LEGAL);
  assert.equal(rv.legalBasis.state, "published");
});

test("offline: the text of an order never approved (rejected, or expired without a quorum) stays sealed after the notice date; only the unapproved option publishes it", async () => {
  const { chain, instance, ctxs, auth, items } = await setup();
  const rejected = await openWarrant(chain, auth, { items, legalText: LEGAL, noticeIn: 240, expiresIn: 200 });
  adopt(instance, recordOpened(instance.file, auth, rejected));
  const expired = await openWarrant(chain, auth, { items, legalText: `${LEGAL}, second order`, noticeIn: 240, expiresIn: 200 });
  adopt(instance, recordOpened(instance.file, auth, expired));
  await rejectWarrant(ctxs[1]!, rejected.id, () => {});
  await rejectWarrant(ctxs[2]!, rejected.id, () => {});
  assert.equal((await chain.warrant(rejected.id))!.decision, "Rejected");
  // Before the notice date nothing is published, not even with the option.
  await assert.rejects(publishableOrders(chain, auth, instance, rejected.id, { unapproved: true }), /notice date/);

  chain.clock += 241;
  assert.equal((await chain.status(expired.id)).state, "Expired");
  for (const w of [rejected, expired]) {
    const kept = await publishableOrders(chain, auth, instance, w.id);
    assert.deepEqual(kept.documents, [], "nothing to publish by default");
    assert.deepEqual(kept.missing, []);
    assert.deepEqual(kept.unapproved, [toHex(w.legalHash)], "the text stays sealed: the warrant was never approved");
  }
  // On purpose, the authority publishes it anyway; the text and salt still open the commitment.
  const forced = await publishableOrders(chain, auth, instance, rejected.id, { unapproved: true });
  assert.deepEqual(forced.unapproved, []);
  assert.equal(forced.documents.length, 1);
  assert.equal(forced.documents[0]!.document.text, LEGAL);
  assert.ok(publishedOrderMatches(rejected.legalHash, LEGAL, fromHex(forced.documents[0]!.document.salt)));
});

test("offline: the order behind an extension is sealed too; a guardian votes for it only when its box opens and matches", async () => {
  const { chain, instance, ctxs, auth, items } = await setup();
  const w = await openWarrant(chain, auth, { items, legalText: LEGAL, noticeIn: 240, expiresIn: 200 });
  adopt(instance, recordOpened(instance.file, auth, w));
  await approveAndDeliver(ctxs[0]!, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  await approveAndDeliver(ctxs[1]!, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  const orderText = "Example Court, testnet fiction: order 2026-12-22/tipoff-b, the investigation goes on";
  const req = await requestExtension(chain, auth, w.id, { noticeIn: 3600, orderText });
  const file = recordSealed(instance.file, auth, req.orderHash, req.orderDocument);
  assert.ok(!JSON.stringify(file).includes("investigation goes on"));
  assert.equal(file.sealedDocuments?.[toHex(req.orderHash)]?.kind, "extension-order");
  assert.notEqual(toHex(req.orderHash), toHex(sha256(utf8(orderText))));
  adopt(instance, file);
  const rv = await reviewWarrant(ctxs[2]!, w.id);
  assert.equal(rv.extension?.orderText, orderText);
  assert.ok(rv.extension?.allOk, JSON.stringify(rv.extension?.checks));

  const box = fromHex(instance.sealedDocuments[toHex(req.orderHash)]!.boxes["3"]!);
  box[40]! ^= 1;
  instance.sealedDocuments[toHex(req.orderHash)]!.boxes["3"] = toHex(box);
  const bad = await reviewWarrant(ctxs[2]!, w.id);
  assert.equal(bad.extension?.allOk, false);
  await assert.rejects(approveExtension(ctxs[2]!, w.id, () => {}), /refusing to approve the extension/);
  assert.deepEqual(await chain.extensionVotes(w.id), []);
});
