/**
 * The token's event archive (src/archive.ts): the RPC keeps about 7 days of
 * events, so the issuer runs `npm run archive` every day and the guardian's
 * review and `npm run verify` fall back to the archive for older transfers.
 * Each archived transfer is checked against its signed transaction: the
 * envelope must hash to the transaction hash the scope names, and the R_e of
 * the event must be the r_e_point the sender signed.
 *
 * fixtures/archive/demo-token.json was written by `npm run archive` from a
 * demo token on the testnet (public data only).
 */

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { Address, Keypair, StrKey, TransactionBuilder, xdr, type Transaction } from "@stellar/stellar-sdk";
import type { FoundTransfer, TransferLookup } from "@warrant/chain";
import { fromHex, toHex, type EventRef } from "@warrant/core";

import { transferPayloadOf } from "@warrant/chain";
import { pointToBytes } from "@warrant/confidential-token-sdk";

import { ArchiveTransferLookup, FallbackTransferLookup, horizonTransaction, loadArchive, mergeArchive, parseArchive, sealArchive, type ArchiveFile, type ConfirmedTx, type TxConfirmer } from "../src/archive.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const FIXTURE = join(ROOT, "fixtures", "archive", "demo-token.json");
const raw = () => JSON.parse(readFileSync(FIXTURE, "utf8")) as ArchiveFile;

const transferEvents = (f: ArchiveFile) => f.events.filter((e) => xdr.ScVal.fromXDR(e.topic[0]!, "base64").sym().toString() === "transfer");
const refOf = (e: ArchiveFile["events"][number]): EventRef => ({ txHash: fromHex(e.txHash), eventIndex: Number(e.id.split("-")[1] ?? "0") });

/**
 * The testnet's Horizon as it answers for the fixture (checked on 18/12: the
 * same ledger and the same envelope for its transactions), offline; `over`
 * replaces the answer for one hash. Unknown hashes are not found.
 */
const horizonOf =
  (f: ArchiveFile, over: Record<string, ConfirmedTx | null | Error> = {}): TxConfirmer =>
  async (h) => {
    if (h in over) {
      const v = over[h]!;
      if (v instanceof Error) throw v;
      return v;
    }
    const e = f.events.find((x) => x.txHash === h);
    return e && f.envelopes[h] ? { successful: true, ledger: e.ledger, envelopeXdr: f.envelopes[h]!, hash: h } : null;
  };

test("archive: the file carries the SHA-256 of its content; any change is caught when loading", () => {
  const f = raw();
  assert.match(f.sha256, /^[0-9a-f]{64}$/);
  assert.equal(parseArchive(JSON.stringify(f), "fixture").sha256, f.sha256);
  const bad = { ...f, toLedger: f.toLedger + 1 };
  assert.throws(() => parseArchive(JSON.stringify(bad), "tampered"), /sha256/);
});

test("archive: a transfer older than the RPC window is found in the archive, bound to its signed transaction", async () => {
  const f = raw();
  const ts = transferEvents(f);
  assert.ok(ts.length >= 3, "the demo made three transfers");
  const lookup = new ArchiveTransferLookup(f);
  for (const e of ts) {
    const found = await lookup.transferAt(refOf(e));
    assert.ok(found, `transfer ${e.txHash} found`);
    assert.equal(found.ledger, e.ledger);
    assert.equal(toHex(found.event.txHash), e.txHash);
  }
  assert.equal(await lookup.transferAt({ txHash: fromHex("00".repeat(32)), eventIndex: 0 }), null);
});

test("archive: an envelope that does not hash to the transaction is refused", async () => {
  const f = raw();
  const e = transferEvents(f)[0]!;
  const env = Buffer.from(f.envelopes[e.txHash]!, "base64");
  // A byte of the source account inside the signed transaction (signatures are not part of the hash).
  const at = 20;
  env.writeUInt8(env.readUInt8(at) ^ 1, at);
  const bad = sealArchive({ ...f, envelopes: { ...f.envelopes, [e.txHash]: env.toString("base64") } });
  await assert.rejects(new ArchiveTransferLookup(bad).transferAt(refOf(e)), /does not hash to/);
});

test("archive: an event whose R_e is not what the sender signed is refused", async () => {
  const f = raw();
  const [a, b] = transferEvents(f);
  // The event of transfer a, with the value (R_e and ciphertexts) of transfer b.
  const events = f.events.map((e) => (e.id === a!.id ? { ...e, value: b!.value } : e));
  const bad = sealArchive({ ...f, events });
  await assert.rejects(new ArchiveTransferLookup(bad).transferAt(refOf(a!)), /R_e/);
});

test("archive: the RPC answers first; the archive answers only what the RPC no longer has", async () => {
  const f = raw();
  const e = transferEvents(f)[0]!;
  const fromRpc = { event: refOf(e), ledger: -1 } as unknown as FoundTransfer;
  const rpcHas: TransferLookup = { transferAt: async () => fromRpc, transfersOf: async () => [fromRpc] };
  const rpcLost: TransferLookup = { transferAt: async () => null, transfersOf: async () => [] };
  assert.equal((await new FallbackTransferLookup(rpcHas, new ArchiveTransferLookup(f), null, horizonOf(f)).transferAt(refOf(e)))!.ledger, -1);
  assert.equal((await new FallbackTransferLookup(rpcLost, new ArchiveTransferLookup(f), null, horizonOf(f)).transferAt(refOf(e)))!.ledger, e.ledger);
  assert.equal((await new FallbackTransferLookup(rpcLost, new ArchiveTransferLookup(f), null, horizonOf(f)).transfersOf(refOf(e).txHash)).length, 1);
});

test("archive: a daily run appends new events once, keeps the old ones and chains the previous hash", () => {
  const f = raw();
  const half = Math.floor(f.events.length / 2);
  const first = mergeArchive(null, { token: f.token, fromLedger: f.fromLedger, toLedger: f.events[half]!.ledger, events: f.events.slice(0, half + 1), envelopes: f.envelopes, now: "2026-12-16T00:00:00.000Z" });
  assert.equal(first.previousSha256, null);
  const second = mergeArchive(first, { token: f.token, fromLedger: f.events[half]!.ledger, toLedger: f.toLedger, events: f.events.slice(half), envelopes: f.envelopes, now: "2026-12-17T00:00:00.000Z" });
  assert.equal(second.events.length, f.events.length, "the overlapping event is kept once");
  assert.equal(second.fromLedger, f.fromLedger);
  assert.equal(second.toLedger, f.toLedger);
  assert.equal(second.previousSha256, first.sha256);
  assert.throws(() => mergeArchive(first, { token: "CBAD", fromLedger: 1, toLedger: 2, events: [], envelopes: {}, now: "x" }), /another token/);
});

test("archive: loadArchive reads a file and refuses a missing or foreign one", () => {
  const dir = mkdtempSync(join(tmpdir(), "warrant-archive-"));
  try {
    const p = join(dir, "a.json");
    writeFileSync(p, readFileSync(FIXTURE));
    assert.equal(loadArchive(p).token, raw().token);
    writeFileSync(p, JSON.stringify({ ...raw(), network: "mainnet" }));
    assert.throws(() => loadArchive(p), /testnet/);
    assert.throws(() => loadArchive(join(dir, "missing.json")), /no archive/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("archive: the guardian finds the archive of its token in WARRANT_ARCHIVE or in reference/archive/<token>.json", async () => {
  const { archiveFor } = await import("../src/archive.js");
  const f = raw();
  assert.equal(archiveFor(f.token, { WARRANT_ARCHIVE: FIXTURE }, ROOT)?.file.sha256, f.sha256);
  assert.equal(archiveFor("CNOTTHISTOKEN", { WARRANT_ARCHIVE: FIXTURE }, ROOT), null, "an archive of another token is not used");
  assert.equal(archiveFor(f.token, {}, join(tmpdir(), "warrant-no-repo")), null);
});

/** The envelope of an archived transfer, changed by `edit`, re-signed by `signer` (or with no signature), added to the archive under its new hash. */
function phantom(f: ArchiveFile, edit: (env: xdr.TransactionEnvelope) => void, signer: Keypair | null) {
  const e = transferEvents(f)[0]!;
  const env = xdr.TransactionEnvelope.fromXDR(f.envelopes[e.txHash]!, "base64");
  edit(env);
  env.v1().signatures([]);
  const unsigned = TransactionBuilder.fromXDR(env.toXDR("base64"), f.networkPassphrase);
  const hash = unsigned.hash();
  if (signer) env.v1().signatures([new xdr.DecoratedSignature({ hint: signer.signatureHint(), signature: signer.sign(hash) })]);
  const h = hash.toString("hex");
  const event = { ...e, txHash: h, topic: [...e.topic] };
  const bad = sealArchive({ ...f, events: [...f.events, event], envelopes: { ...f.envelopes, [h]: env.toXDR("base64") } });
  return { bad, event, ref: { txHash: new Uint8Array(hash), eventIndex: refOf(e).eventIndex } };
}

test("archive: a copy of a transfer that never entered a ledger (fee changed, signatures dropped) is refused (review A1)", async () => {
  const f = raw();
  const { bad, ref } = phantom(f, (env) => env.v1().tx().fee(env.v1().tx().fee() + 1), null);
  await assert.rejects(new ArchiveTransferLookup(bad).transferAt(ref), /not signed by the sender/);
  // The RPC does not know that transaction: the fallback must not answer for it either.
  const rpcLost: TransferLookup = { transferAt: async () => null, transfersOf: async () => [] };
  await assert.rejects(new FallbackTransferLookup(rpcLost, new ArchiveTransferLookup(bad), null, horizonOf(f)).transferAt(ref), /not signed by the sender/);
});

test("archive: a copy re-signed by another account (the source is not the sender) is refused (review A1)", async () => {
  const f = raw();
  const other = Keypair.random();
  const { bad, ref } = phantom(f, (env) => env.v1().tx().sourceAccount(xdr.MuxedAccount.keyTypeEd25519(other.rawPublicKey())), other);
  await assert.rejects(new ArchiveTransferLookup(bad).transferAt(ref), /not signed by the sender/);
});

test("archive: a transaction to another contract is refused, even signed by the sender (review A1)", async () => {
  const f = raw();
  // Only a test can sign as a sender: a fresh key stands in for it, as the event's from and as the signer.
  const stand = Keypair.random();
  const fake = StrKey.encodeContract(Buffer.alloc(32, 7));
  const { bad, ref, event } = phantom(
    f,
    (env) => {
      env.v1().tx().sourceAccount(xdr.MuxedAccount.keyTypeEd25519(stand.rawPublicKey()));
      env.v1().tx().operations()[0]!.body().invokeHostFunctionOp().hostFunction().invokeContract().contractAddress(Address.fromString(fake).toScAddress());
    },
    stand,
  );
  event.topic[1] = Address.fromString(stand.publicKey()).toScVal().toXDR("base64");
  await assert.rejects(new ArchiveTransferLookup(sealArchive(bad)).transferAt(ref), /another contract/);
});

test("archive: the fallback refuses an archived transaction inside the RPC window that the RPC does not know (review A1)", async () => {
  const f = raw();
  const e = transferEvents(f)[0]!;
  const rpcLost: TransferLookup = { transferAt: async () => null, transfersOf: async () => [] };
  const inside = new FallbackTransferLookup(rpcLost, new ArchiveTransferLookup(f), async () => e.ledger - 10, horizonOf(f));
  await assert.rejects(inside.transferAt(refOf(e)), /inside the RPC window/);
  const older = new FallbackTransferLookup(rpcLost, new ArchiveTransferLookup(f), async () => e.ledger + 10, horizonOf(f));
  const found = await older.transferAt(refOf(e));
  assert.equal(found?.source, "archive");
});

// ---------------------------------------------------------------- audit 18/12, G2: the archive is confirmed outside itself

/** The proof of concept of the audit (aud/g-archive-phantom.test.ts): a transfer signed by a "sender" and never sent, with the R_e of another transfer and an invented ledger. */
function phantomOfAudit(f: ArchiveFile) {
  const [a, b] = transferEvents(f);
  const victim = transferPayloadOf(xdr.TransactionEnvelope.fromXDR(f.envelopes[b!.txHash]!, "base64"));
  const victimRe = victim["r_e_point"]!;
  const stand = Keypair.random();
  const env = xdr.TransactionEnvelope.fromXDR(f.envelopes[a!.txHash]!, "base64");
  env.v1().tx().sourceAccount(xdr.MuxedAccount.keyTypeEd25519(stand.rawPublicKey()));
  const fn = env.v1().tx().operations()[0]!.body().invokeHostFunctionOp().hostFunction().invokeContract();
  const args = fn.args();
  const outer = xdr.ScVal.fromXDR(Buffer.from(args[args.length - 1]!.bytes()));
  const payload = outer.map()!.find((x) => x.key().sym().toString() === "payload")!.val();
  // The audit's proof swapped only r_e_point; a forger signs the victim's ciphertexts too, so the event matches the payload.
  for (const x of payload.map()!) {
    const k = x.key().sym().toString();
    if (victim[k]) x.val(xdr.ScVal.scvBytes(Buffer.from(victim[k]!)));
  }
  args[args.length - 1] = xdr.ScVal.scvBytes(outer.toXDR());
  fn.args(args);
  env.v1().signatures([]);
  const hash = TransactionBuilder.fromXDR(env.toXDR("base64"), f.networkPassphrase).hash();
  env.v1().signatures([new xdr.DecoratedSignature({ hint: stand.signatureHint(), signature: stand.sign(hash) })]);
  const h = hash.toString("hex");
  const topic = [...a!.topic];
  topic[1] = Address.fromString(stand.publicKey()).toScVal().toXDR("base64");
  const event = { ...a!, txHash: h, ledger: 1, topic, value: b!.value };
  const forged = sealArchive({ ...f, events: [...f.events, event], envelopes: { ...f.envelopes, [h]: env.toXDR("base64") } });
  return { forged, victimRe, ref: { txHash: fromHex(h), eventIndex: Number(a!.id.split("-")[1] ?? "0") } };
}

const rpcLostG2: TransferLookup = { transferAt: async () => null, transfersOf: async () => [] };

test("archive: a transfer signed by its sender that the network does not confirm cannot be used to approve (audit G2)", async () => {
  const f = raw();
  const { forged, ref } = phantomOfAudit(f);
  // The file alone still checks out: signed by the sender, R_e as signed.
  assert.ok(await new ArchiveTransferLookup(forged).transferAt(ref), "the archive's own checks pass");
  // With the real RPC window of the audit (oldestLedger 6201688), Horizon does not know the transaction.
  const lookup = new FallbackTransferLookup(rpcLostG2, new ArchiveTransferLookup(forged), async () => 6_201_688, horizonOf(f));
  await assert.rejects(lookup.transferAt(ref), /Horizon does not know transaction/);
  await assert.rejects(lookup.transfersOf(ref.txHash), /Horizon does not know transaction/);
});

test("archive: the ledger that decides the RPC window does not come from the archive (audit G2)", async () => {
  const f = raw();
  const e = transferEvents(f)[0]!;
  // The archive says ledger 1 (before any RPC window); Horizon knows the transaction at its real ledger, inside the window.
  const moved = sealArchive({ ...f, events: f.events.map((x) => (x.txHash === e.txHash ? { ...x, ledger: 1 } : x)) });
  const inside = new FallbackTransferLookup(rpcLostG2, new ArchiveTransferLookup(moved), async () => e.ledger - 10, horizonOf(f));
  await assert.rejects(inside.transferAt(refOf(e)), /at ledger \d+ \(Horizon\), not 1 as the archive says/);
  // Even when the archive's ledger matches, the window is Horizon's ledger: inside it and unknown to the RPC, refused.
  const same = new FallbackTransferLookup(rpcLostG2, new ArchiveTransferLookup(f), async () => e.ledger - 10, horizonOf(f));
  await assert.rejects(same.transferAt(refOf(e)), /\(Horizon\), inside the RPC window/);
  // Older than the window and confirmed: used, with Horizon's ledger.
  const older = new FallbackTransferLookup(rpcLostG2, new ArchiveTransferLookup(f), async () => e.ledger + 10, horizonOf(f));
  assert.equal((await older.transferAt(refOf(e)))?.ledger, e.ledger);
});

test("archive: Horizon must say the transaction succeeded, with the archive's envelope, and must answer (audit G2)", async () => {
  const f = raw();
  const [e, other] = transferEvents(f);
  const h = e!.txHash;
  const old = async () => e!.ledger + 10;
  const lk = (c: TxConfirmer) => new FallbackTransferLookup(rpcLostG2, new ArchiveTransferLookup(f), old, c);
  await assert.rejects(lk(horizonOf(f, { [h]: { successful: false, ledger: e!.ledger, envelopeXdr: f.envelopes[h]!, hash: h } })).transferAt(refOf(e!)), /failed on chain/);
  await assert.rejects(lk(horizonOf(f, { [h]: { successful: true, ledger: e!.ledger, envelopeXdr: f.envelopes[other!.txHash]!, hash: h } })).transferAt(refOf(e!)), /not the one Horizon has/);
  await assert.rejects(lk(horizonOf(f, { [h]: new Error("timeout") })).transferAt(refOf(e!)), /did not confirm transaction .*timeout/);
  await assert.rejects(lk(horizonOf(f, { [h]: null })).transferAt(refOf(e!)), /does not know transaction/);
});

test("archive: the recipient and the ciphertexts of an archived event are the ones the sender signed (audit G2)", async () => {
  const f = raw();
  const [a, b] = transferEvents(f);
  // The event of transfer a with another recipient.
  const topic = [...a!.topic];
  topic[2] = Address.fromString(Keypair.random().publicKey()).toScVal().toXDR("base64");
  const otherTo = sealArchive({ ...f, events: f.events.map((x) => (x.id === a!.id ? { ...x, topic } : x)) });
  await assert.rejects(new ArchiveTransferLookup(otherTo).transferAt(refOf(a!)), /does not carry what the sender signed \(the recipient differs/);
  // The event of transfer a with the ciphertexts of b but a's own R_e: the R_e check alone does not see it.
  const aRe = transferPayloadOf(xdr.TransactionEnvelope.fromXDR(f.envelopes[a!.txHash]!, "base64"))["r_e_point"]!;
  const bVal = xdr.ScVal.fromXDR(b!.value, "base64");
  for (const x of bVal.map() ?? []) if (x.key().sym().toString() === "r_e_point") x.val(xdr.ScVal.scvBytes(Buffer.from(aRe)));
  const mixed = sealArchive({ ...f, events: f.events.map((x) => (x.id === a!.id ? { ...x, value: bVal.toXDR("base64") } : x)) });
  const r = new ArchiveTransferLookup(mixed).transferAt(refOf(a!));
  await assert.rejects(r, /does not carry what the sender signed|R_e/);
  assert.equal(toHex(pointToBytes((await new ArchiveTransferLookup(f).transferAt(refOf(a!)))!.transfer.rE)), toHex(aRe), "the untouched archive still answers");
});

// ---------------------------------------------------------------- audit F8 (tools): a transfer sent inside a fee bump

/**
 * Transfer a of the fixture as a sponsor sends it: the sender's signed
 * envelope (changed by `edit`, if given) inside a fee bump the sponsor signs.
 * Its events carry the fee bump's hash, and so does the archive: on 19/12 the
 * testnet's RPC gave, for fee bump 00410c6a42d6... at ledger 6325746, events
 * with the fee bump's hash, and getTransaction gave the fee bump envelope,
 * which is what `npm run archive` stores.
 */
function feeBumped(f: ArchiveFile, o: { edit?: (inner: xdr.TransactionEnvelope) => void; sponsor?: Keypair; from?: Keypair } = {}) {
  const a = transferEvents(f)[0]!;
  const env = xdr.TransactionEnvelope.fromXDR(f.envelopes[a.txHash]!, "base64");
  o.edit?.(env);
  const inner = TransactionBuilder.fromXDR(env.toXDR("base64"), f.networkPassphrase) as Transaction;
  const sponsor = o.sponsor ?? Keypair.random();
  const fb = TransactionBuilder.buildFeeBumpTransaction(sponsor, inner.fee, inner, f.networkPassphrase);
  fb.sign(sponsor);
  const outer = fb.hash().toString("hex");
  const topic = [...a.topic];
  if (o.from) topic[1] = Address.fromString(o.from.publicKey()).toScVal().toXDR("base64");
  const xdrB64 = fb.toXDR();
  const file = sealArchive({ ...f, events: [...f.events, { ...a, txHash: outer, topic }], envelopes: { ...f.envelopes, [outer]: xdrB64 } });
  return { file, a, outer, inner: inner.hash().toString("hex"), xdr: xdrB64, ref: { txHash: fromHex(outer), eventIndex: refOf(a).eventIndex } };
}

/**
 * The testnet's Horizon for one fee bump, offline, as it answered on 19/12
 * for 00410c6a42d6... (inner f6bd16e0ad2e...): asked by either hash, the same
 * record, with `hash` the one asked, `envelope_xdr` the fee bump's, and both
 * hashes in `fee_bump_transaction` and `inner_transaction`.
 */
async function withHorizonOfFeeBump<T>(fb: { outer: string; inner: string; xdr: string; ledger: number }, run: () => Promise<T>): Promise<T> {
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL) => {
    const asked = String(url).split("/").pop()!;
    if (asked !== fb.outer && asked !== fb.inner) return new Response("{}", { status: 404 });
    const record = { hash: asked, successful: true, ledger: fb.ledger, envelope_xdr: fb.xdr, fee_bump_transaction: { hash: fb.outer, signatures: [] }, inner_transaction: { hash: fb.inner, signatures: [], max_fee: "1" } };
    return new Response(JSON.stringify(record), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    return await run();
  } finally {
    globalThis.fetch = real;
  }
}

test("archive: a transfer a sponsor sent inside a fee bump is read from the archive, checked against the inner transaction its sender signed (audit F8)", async () => {
  const f = raw();
  const { file, a, outer, ref } = feeBumped(f);
  const found = await new ArchiveTransferLookup(file).transferAt(ref);
  const plain = (await new ArchiveTransferLookup(f).transferAt(refOf(a)))!;
  assert.ok(found, "found");
  assert.equal(found.source, "archive");
  assert.equal(toHex(found.event.txHash), outer, "under the fee bump's hash, the one its event carries");
  assert.equal(found.transfer.from, plain.transfer.from);
  assert.equal(toHex(pointToBytes(found.cTransfer)), toHex(pointToBytes(plain.cTransfer)), "C_transfer read from the payload the sender signed");
});

test("archive: inside a fee bump, only the sender's signature on the inner transaction counts, not the sponsor's (audit F8)", async () => {
  const f = raw();
  // The sender's signature dropped (it is not part of the hash): the sponsor's signature does not stand for it.
  const unsigned = feeBumped(f, { edit: (env) => env.v1().signatures([]) });
  await assert.rejects(new ArchiveTransferLookup(unsigned.file).transferAt(unsigned.ref), /not signed by the sender/);
  // A stand-in "sender", source of the inner transaction and sponsor, that signs only the fee bump.
  const stand = Keypair.random();
  const edit = (env: xdr.TransactionEnvelope) => {
    env.v1().tx().sourceAccount(xdr.MuxedAccount.keyTypeEd25519(stand.rawPublicKey()));
    env.v1().signatures([]);
  };
  const sponsored = feeBumped(f, { edit, sponsor: stand, from: stand });
  await assert.rejects(new ArchiveTransferLookup(sponsored.file).transferAt(sponsored.ref), /not signed by the sender/);
});

test("archive: Horizon confirms a fee bump under its own hash, the one the events carry, not under the hash of the transaction inside it (audit F8, G2 path)", async () => {
  const f = raw();
  const fb = feeBumped(f);
  const ledger = fb.a.ledger;
  await withHorizonOfFeeBump({ ...fb, ledger }, async () => {
    // Horizon's answer, read: asked by either hash, the transaction that entered the ledger is the fee bump.
    assert.deepEqual(await horizonTransaction(fb.outer), { successful: true, ledger, envelopeXdr: fb.xdr, hash: fb.outer });
    assert.equal((await horizonTransaction(fb.inner))?.hash, fb.outer);
    // Archived under the fee bump's hash, older than the RPC window: used, at Horizon's ledger.
    const lookup = new FallbackTransferLookup(rpcLostG2, new ArchiveTransferLookup(fb.file), async () => ledger + 10, horizonTransaction);
    const found = await lookup.transferAt(fb.ref);
    assert.equal(found?.ledger, ledger);
    assert.equal(found?.source, "archive");
    // Archived under the inner hash (the fixture's own entry for transfer a, whose envelope checks out by itself):
    // Horizon knows that hash only as part of the fee bump, so the events of the token cannot carry it.
    assert.equal(fb.inner, fb.a.txHash);
    assert.ok(await new ArchiveTransferLookup(f).transferAt(refOf(fb.a)), "the file alone checks out");
    const innerKeyed = new FallbackTransferLookup(rpcLostG2, new ArchiveTransferLookup(f), async () => ledger + 10, horizonTransaction);
    await assert.rejects(innerKeyed.transferAt(refOf(fb.a)), /inside fee bump/);
  });
});
