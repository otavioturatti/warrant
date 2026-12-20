/**
 * The reader the page and npm run site:snapshot share, replayed from
 * recorded testnet answers: an instance on the current build (V080 mode), one
 * in Bound mode with its proof of possession, and one on an older build.
 * The recorded reads agree with the archive, and the browser's path (read,
 * merge with the archive, recheck) gives the counts npm run verify gives.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { compareRecords } from "../src/compare.js";
import { mergeRecord } from "../src/merge.js";
import { cursorLedger, latestLedger, readInstance, scanEvents, WINDOW_MARGIN } from "../src/reader.js";
import { recheck } from "../src/recheck.js";
import { RpcError, makeRpc } from "../src/rpc.js";
import { RUNS } from "../src/runs.js";
import { encodeScVal, sym } from "../src/xdr.js";
import { loadArchive, loadPins } from "../src/snapshot-cli.js";

import { loadRecording, replay } from "./rpc-fixture.js";

const archive = loadArchive()!;
const pins = loadPins();
const optionsOf = (contract: string) => {
  const run = RUNS.find((r) => r.contract === contract)!;
  return { ...(run.token ? { token: run.token } : {}), ...(run.labels ? { labels: run.labels } : {}), ...(run.documents ? { documents: run.documents } : {}), ...(run.sealedDocuments ? { sealedDocuments: run.sealedDocuments } : {}), ...(run.publishedDocuments ? { publishedDocuments: run.publishedDocuments } : {}) };
};

test("an instance on the current build reads as the verifier's snapshot and agrees with the archive", async () => {
  const rec = loadRecording("rpc-full-demo.json");
  const r = await readInstance(replay(rec), rec.contract, optionsOf(rec.contract));
  assert.equal(r.format, "current");
  assert.equal(r.mode, "V080");
  assert.equal(r.wasmSha256, pins.find((p) => p.name === "warrant-phase4")!.sha256);
  const s = r.snapshot!;
  assert.equal(s.warrants.length, 1);
  const w = s.warrants[0]!;
  assert.equal(w.status.state, "Published");
  assert.deepEqual(w.violations.map((v) => [v.guardian, v.kind]), [[2, "WrongPoint"]]);
  assert.equal(w.extensions.length, 1);
  assert.notEqual(w.warrant.lateFlaggedAt, null);
  assert.equal(s.guardians.find((g) => g.index === 2)!.suspended, true);
  assert.equal(s.registryKey, s.groupKey!.key);
  const cmp = compareRecords(archive.records[rec.contract]!, r);
  assert.equal(cmp.agreement, "match", cmp.differences.join("; "));
  assert.equal(cmp.factsMatched, cmp.factsCompared);
  assert.ok(cmp.events.matched >= 30);
});

test("the browser's path, a live read merged with the archive and rechecked, counts what npm run verify counts", async () => {
  const rec = loadRecording("rpc-full-demo.json");
  const live = await readInstance(replay(rec), rec.contract, optionsOf(rec.contract));
  // The browser does not read the token: the transfers' points come from the archive.
  assert.equal(live.snapshot!.transfers.length, 0);
  const { record, conflicts } = mergeRecord(archive.records[rec.contract]!, live);
  assert.deepEqual(conflicts, []);
  const r = recheck(record.snapshot!, pins);
  // 27 ok with the token's check (verification of Dec 20, N1): the page reads the token's wiring as npm run verify does.
  // Two warnings the demo plants (guardian 2 suspended, its violation) and the build, warrant-phase4, superseded by warrant-dec18.
  assert.deepEqual([r.ok, r.warn, r.fail], [27, 3, 0], r.lines.filter((l) => l.verdict !== "ok").map((l) => l.text).join("\n"));
});

test("an instance in Bound mode reads its binding in the #983 registry and its proof of possession", async () => {
  const rec = loadRecording("rpc-pop.json");
  const r = await readInstance(replay(rec), rec.contract, optionsOf(rec.contract));
  assert.equal(r.format, "current");
  assert.equal(r.mode, "Bound");
  assert.equal(r.boundTo, rec.contract);
  assert.ok(r.snapshot!.events.some((e) => e.name === "pop_complete"));
  assert.equal(r.snapshot!.registryKey, r.snapshot!.groupKey!.key);
  assert.equal(compareRecords(archive.records[rec.contract]!, r).agreement, "match");
});

test("an instance on an older build is read field by field, with its trail", async () => {
  const rec = loadRecording("rpc-phase2.json");
  const r = await readInstance(replay(rec), rec.contract, optionsOf(rec.contract));
  assert.equal(r.format, "older");
  assert.equal(r.snapshot, undefined);
  assert.ok(r.gaps.some((g) => g.includes("older shapes")));
  const ws = r.older!.warrants;
  assert.deepEqual(ws.map((w) => w.id), [1, 2, 3]);
  assert.deepEqual(ws[0]!.violations.map((v) => [v.guardian, v.kind]), [[2, "OutOfScope"], [2, "BadProof"]]);
  assert.equal(ws[1]!.state, "Rejected");
  assert.equal(ws[2]!.state, "Late");
  assert.ok(r.events!.length >= 50);
  const cmp = compareRecords(archive.records[rec.contract]!, r);
  assert.equal(cmp.agreement, "match", cmp.differences.join("; "));
});

test("the event scan asks for up to five contracts per filter, pages by cursor and files each event under its contract", async () => {
  const ids = Array.from({ length: 7 }, (_, i) => RUNS[i]!.contract);
  const asked: Record<string, unknown>[] = [];
  const topic = encodeScVal(sym("scope_revealed"));
  const value = encodeScVal({ t: "void" });
  const toid = (ledger: number) => (BigInt(ledger) << 32n).toString();
  const rpc = async (method: string, params?: Record<string, unknown>) => {
    if (method === "getHealth") return { oldestLedger: 100, latestLedger: 200 };
    assert.equal(method, "getEvents");
    asked.push(params!);
    const first = asked.length === 1;
    return {
      events: [{ contractId: first ? ids[0] : ids[6], txHash: "ab".repeat(32), ledger: first ? 150 : 190, ledgerClosedAt: "2026-12-16T00:00:00Z", topic: [topic], value }],
      cursor: first ? `${toid(150)}-1` : `${toid(200)}-0`,
      latestLedger: 200,
    };
  };
  const scan = await scanEvents(rpc, ids, 50);
  // A margin inside the RPC window: its first ledger moves while the scan runs.
  assert.equal(scan.from, 100 + WINDOW_MARGIN);
  assert.equal(asked.length, 2);
  const filters = asked[0]!.filters as { contractIds: string[] }[];
  assert.deepEqual(filters.map((f) => f.contractIds.length), [5, 2]);
  assert.equal(asked[0]!.startLedger, 100 + WINDOW_MARGIN);
  assert.equal((asked[1]!.pagination as { cursor: string }).cursor, `${toid(150)}-1`);
  assert.equal(scan.byContract.get(ids[0]!)![0]!.name, "scope_revealed");
  assert.equal(scan.byContract.get(ids[6]!)![0]!.ledger, 190);
  assert.equal(cursorLedger(`${toid(6284540)}-3`), 6284540);
});

test("the event scan asks again from a fresh getHealth when the RPC window moved past its first ledger", async () => {
  const ids = [RUNS[0]!.contract];
  let health = 0;
  let refused = 0;
  const moved = WINDOW_MARGIN + 30;
  const rpc = async (method: string, params?: Record<string, unknown>) => {
    if (method === "getHealth") return { oldestLedger: health++ === 0 ? 100 : 100 + moved, latestLedger: 400 };
    const p = params as { startLedger?: number };
    if (p.startLedger !== undefined && p.startLedger < 100 + moved) {
      refused += 1;
      throw new RpcError(`startLedger must be within the ledger range: ${100 + moved} - 400`, -32602, false);
    }
    return { events: [], cursor: `${(400n << 32n).toString()}-0`, latestLedger: 400 };
  };
  const scan = await scanEvents(rpc, ids, null);
  assert.equal(refused, 1);
  assert.equal(scan.from, 100 + moved + WINDOW_MARGIN);
  let calls = 0;
  const other = async (method: string) => {
    if (method === "getHealth") return { oldestLedger: 100, latestLedger: 400 };
    calls += 1;
    throw new RpcError("invalid filter", -32602, false);
  };
  await assert.rejects(scanEvents(other, ids, null), /invalid filter/);
  assert.equal(calls, 1);
});

test("the RPC client tries a busy or failing RPC again, and stops at once on a real error", async () => {
  let calls = 0;
  const answers = [
    () => new Response("", { status: 503 }),
    () => Response.json({ jsonrpc: "2.0", id: 2, error: { code: -32603, message: "the preflight queue is full" } }),
    // The testnet RPC's own words on Dec 17, 2026.
    () => Response.json({ jsonrpc: "2.0", id: 3, error: { code: -32004, message: "preflight queue full; retry later" } }),
    () => Response.json({ jsonrpc: "2.0", id: 4, result: { sequence: 42 } }),
  ];
  const rpc = makeRpc({ fetch: (async () => answers[calls++]!()) as typeof fetch, sleep: async () => {} });
  assert.deepEqual(await rpc("getLatestLedger"), { sequence: 42 });
  assert.equal(calls, 4);

  let tries = 0;
  const strict = makeRpc({ fetch: (async () => (tries++, Response.json({ jsonrpc: "2.0", id: 1, error: { code: -32602, message: "startLedger must be within the ledger range: 1 - 2" } }))) as typeof fetch, sleep: async () => {} });
  await assert.rejects(strict("getEvents", {}), (e: unknown) => e instanceof RpcError && !e.transient && /ledger range/.test(e.message));
  assert.equal(tries, 1);

  const down = makeRpc({ fetch: (async () => { throw new TypeError("fetch failed"); }) as typeof fetch, attempts: 2, sleep: async () => {} });
  await assert.rejects(down("getHealth"), (e: unknown) => e instanceof RpcError && e.transient);
});

// Audit of Dec 18, F3 (aggravating): npm run site:snapshot turned any error while reading a transfer into null, in silence.
test("a transfer the snapshot's source could not read is a gap with the source's reason, not an anonymous null", async () => {
  const rec = loadRecording("rpc-full-demo.json");
  const source = Object.assign(async () => null, { whyNot: () => "the transaction calls CAX5XZXM, not the token" });
  const r = await readInstance(replay(rec), rec.contract, { ...optionsOf(rec.contract), transfers: source });
  const gaps = r.snapshot!.gaps.filter((g) => g.startsWith("transfer "));
  assert.ok(gaps.length > 0, r.snapshot!.gaps.join("\n"));
  for (const g of gaps) assert.match(g, /not readable \(the transaction calls CAX5XZXM, not the token\)/);
});

// Audit of Dec 18, F15: the page's clock is the chain's; with no close time from the RPC it stops, it does not use the browser's clock.
test("the page's latest ledger time comes from the RPC or the read fails, never from the local clock", async () => {
  const none = (async (method: string) => (method === "getLatestLedger" ? { sequence: 5 } : { ledgers: [] })) as unknown as Parameters<typeof latestLedger>[0];
  await assert.rejects(latestLedger(none), /getLedgers returned no close time for ledger 5/);
  const given = (async (method: string) => (method === "getLatestLedger" ? { sequence: 5 } : { ledgers: [{ ledgerCloseTime: "1766000000" }] })) as unknown as Parameters<typeof latestLedger>[0];
  assert.deepEqual(await latestLedger(given), { sequence: 5, closeTime: 1766000000 });
});

// Verification of Dec 20, N13: a closeTime from getLatestLedger was taken as Number(...) unchecked; "the chain's time or none" held only on the getLedgers path.
test("the page refuses a close time from getLatestLedger that is not a positive whole number of seconds, as it does on the getLedgers path", async () => {
  const head = (closeTime: unknown) => (async (method: string) => (method === "getLatestLedger" ? { sequence: 1000, closeTime } : { ledgers: [] })) as never;
  for (const bad of ["soon", "", "-5", "0", "1.5", "99999999999999999999"]) await assert.rejects(latestLedger(head(bad)), /close time .*ledger 1000/, JSON.stringify(bad));
  assert.deepEqual(await latestLedger(head("1766000000")), { sequence: 1000, closeTime: 1766000000 });
});
