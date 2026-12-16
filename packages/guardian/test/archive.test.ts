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

import { xdr } from "@stellar/stellar-sdk";
import type { FoundTransfer, TransferLookup } from "@warrant/chain";
import { fromHex, toHex, type EventRef } from "@warrant/core";

import { ArchiveTransferLookup, FallbackTransferLookup, loadArchive, mergeArchive, parseArchive, sealArchive, type ArchiveFile } from "../src/archive.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const FIXTURE = join(ROOT, "fixtures", "archive", "demo-token.json");
const raw = () => JSON.parse(readFileSync(FIXTURE, "utf8")) as ArchiveFile;

const transferEvents = (f: ArchiveFile) => f.events.filter((e) => xdr.ScVal.fromXDR(e.topic[0]!, "base64").sym().toString() === "transfer");
const refOf = (e: ArchiveFile["events"][number]): EventRef => ({ txHash: fromHex(e.txHash), eventIndex: Number(e.id.split("-")[1] ?? "0") });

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
  assert.equal((await new FallbackTransferLookup(rpcHas, new ArchiveTransferLookup(f)).transferAt(refOf(e)))!.ledger, -1);
  assert.equal((await new FallbackTransferLookup(rpcLost, new ArchiveTransferLookup(f)).transferAt(refOf(e)))!.ledger, e.ledger);
  assert.equal((await new FallbackTransferLookup(rpcLost, new ArchiveTransferLookup(f)).transfersOf(refOf(e).txHash)).length, 1);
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
