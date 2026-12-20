/**
 * npm run archive (src/archive-cli.ts): one run per day appends the token's
 * new events, and reports a gap when a run came after the RPC forgot some.
 * The RPC here is a fake that serves the events of fixtures/archive.
 */

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { TransactionBuilder, xdr, type rpc } from "@stellar/stellar-sdk";

import type { ArchiveFile } from "../../guardian/src/archive.js";
import { WINDOW_MARGIN, archiveOnce, missingEnvelopes, target, type ArchiveRpc } from "../src/archive-cli.js";
import { REPO_ROOT } from "../src/infra.js";

const fixture = () => JSON.parse(readFileSync(join(REPO_ROOT, "fixtures", "archive", "demo-token.json"), "utf8")) as ArchiveFile;

function fakeRpc(f: ArchiveFile, oldest: number, latest: number): ArchiveRpc & { pages: number } {
  const events = f.events.map((e) => ({ id: e.id, ledger: e.ledger, txHash: e.txHash, topic: e.topic.map((t) => xdr.ScVal.fromXDR(t, "base64")), value: xdr.ScVal.fromXDR(e.value, "base64") }) as unknown as rpc.Api.EventResponse);
  const rpcFake = {
    pages: 0,
    getHealth: async () => ({ oldestLedger: oldest, latestLedger: latest }),
    getEvents: async (req: unknown) => {
      rpcFake.pages += 1;
      const r = req as { startLedger?: number; cursor?: string; limit: number };
      const from = r.cursor ? events.findIndex((e) => e.id === r.cursor) + 1 : events.findIndex((e) => e.ledger >= r.startLedger!);
      const page = from < 0 ? [] : events.slice(from, from + r.limit).filter((e) => e.ledger <= latest);
      return { events: page, cursor: page.at(-1)?.id ?? "" };
    },
    getTransaction: async (hash: string) => {
      const b64 = f.envelopes[hash];
      return b64 ? { status: "SUCCESS", envelopeXdr: TransactionBuilder.fromXDR(b64, f.networkPassphrase).toEnvelope() } : { status: "NOT_FOUND" };
    },
  };
  return rpcFake;
}

test("archive run: the first run takes every event in the RPC window and the envelope of each transfer", async () => {
  const f = fixture();
  const dir = mkdtempSync(join(tmpdir(), "warrant-archive-cli-"));
  try {
    const out = join(dir, "a.json");
    const log: string[] = [];
    const a = await archiveOnce({ server: fakeRpc(f, f.fromLedger - 1_000, f.toLedger), token: f.token, out, now: f.updatedAt, log: (l) => log.push(l) });
    assert.equal(a.events.length, f.events.length);
    assert.deepEqual(Object.keys(a.envelopes).sort(), Object.keys(f.envelopes).sort());
    assert.match(log.join("\n"), /sha256 [0-9a-f]{64}/);
    assert.doesNotMatch(log.join("\n"), /WARNING/);
    // The next day: nothing new, the same events, the previous hash chained.
    const b = await archiveOnce({ server: fakeRpc(f, f.fromLedger - 1_000, f.toLedger + 17_280), token: f.token, out, log: () => undefined });
    assert.equal(b.events.length, f.events.length);
    assert.equal(b.previousSha256, a.sha256);
    assert.equal(b.toLedger, f.toLedger + 17_280);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * Like the public testnet RPC: each getEvents request scans at most `span`
 * ledgers, and a page with fewer events than the limit ends with a cursor at
 * the last ledger it scanned (a TOID: the ledger in the high 32 bits).
 */
function windowedRpc(f: ArchiveFile, oldest: number, latest: number, span = 10_000): ArchiveRpc {
  const base = fakeRpc(f, oldest, latest);
  const events = f.events.map((e) => ({ id: e.id, ledger: e.ledger, txHash: e.txHash, topic: e.topic.map((t) => xdr.ScVal.fromXDR(t, "base64")), value: xdr.ScVal.fromXDR(e.value, "base64") }) as unknown as rpc.Api.EventResponse);
  const toid = (ledger: number) => ((BigInt(ledger + 1) << 32n) - 1n).toString().padStart(19, "0");
  return {
    ...base,
    getEvents: async (req: unknown) => {
      const r = req as { startLedger?: number; cursor?: string; limit: number };
      const from = r.cursor ? Number(BigInt(r.cursor.split("-")[0]!) >> 32n) : r.startLedger!;
      const last = Math.min(from + span - 1, latest);
      const page = events.filter((e) => e.ledger >= from && e.ledger <= last && (!r.cursor || e.id > r.cursor)).slice(0, r.limit);
      return { events: page, cursor: page.length === r.limit ? page.at(-1)!.id : `${toid(last)}-4294967295` };
    },
  };
}

test("archive run: an empty page is not the end when the RPC scans only part of its window per request", async () => {
  const f = fixture();
  const dir = mkdtempSync(join(tmpdir(), "warrant-archive-cli-"));
  try {
    // The events sit about 100,000 ledgers after the oldest one, as on day 6 of the RPC's 7-day window.
    const a = await archiveOnce({ server: windowedRpc(f, f.fromLedger - 100_000, f.toLedger), token: f.token, out: join(dir, "a.json"), log: () => undefined });
    assert.equal(a.events.length, f.events.length);
    assert.deepEqual(Object.keys(a.envelopes).sort(), Object.keys(f.envelopes).sort());
    assert.equal(a.toLedger, f.toLedger);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("archive run: a run after the RPC forgot some ledgers says which ones are missing", async () => {
  const f = fixture();
  const dir = mkdtempSync(join(tmpdir(), "warrant-archive-cli-"));
  try {
    const log: string[] = [];
    await archiveOnce({ server: fakeRpc(f, f.fromLedger + 10, f.toLedger), token: f.token, out: join(dir, "a.json"), from: f.fromLedger, log: (l) => log.push(l) });
    // Ten ledgers are gone, and the next WINDOW_MARGIN are too close to the edge to ask for.
    assert.match(log.join("\n"), new RegExp(`WARNING: ledgers ${f.fromLedger} to ${f.fromLedger + 10 + WINDOW_MARGIN - 1} are already outside the RPC window`));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * Like a public RPC behind a load balancer: getHealth answers from one node,
 * getEvents from another whose window already starts `moved` ledgers later,
 * and getEvents refuses a startLedger before it with the RPC's own error.
 */
function movingRpc(f: ArchiveFile, oldest: number, latest: number, moved: number): ArchiveRpc & { health: number; refused: number } {
  const base = fakeRpc(f, oldest, latest);
  const r = {
    ...base,
    health: 0,
    refused: 0,
    getHealth: async () => {
      r.health += 1;
      return { oldestLedger: r.health === 1 ? oldest : oldest + moved, latestLedger: latest };
    },
    getEvents: async (req: unknown) => {
      const q = req as { startLedger?: number };
      if (q.startLedger !== undefined && q.startLedger < oldest + moved) {
        r.refused += 1;
        throw new Error(`getEvents: RPC error -32600: startLedger must be within the ledger range: ${oldest + moved} - ${latest}`);
      }
      return base.getEvents(req);
    },
  };
  return r;
}

test("archive run: a window that moves between getHealth and getEvents is read with a margin and asked again, not a failure", async () => {
  const f = fixture();
  const dir = mkdtempSync(join(tmpdir(), "warrant-archive-cli-"));
  try {
    // A few ledgers of drift: the margin above the oldest ledger is enough, no refusal.
    const small = movingRpc(f, f.fromLedger - 1_000, f.toLedger, 3);
    const a = await archiveOnce({ server: small, token: f.token, out: join(dir, "a.json"), log: () => undefined });
    assert.equal(a.events.length, f.events.length);
    assert.equal(small.refused, 0);
    // More drift than the margin: refused once, then read again from a fresh getHealth.
    const large = movingRpc(f, f.fromLedger - 1_000, f.toLedger, WINDOW_MARGIN + 30);
    const log: string[] = [];
    const b = await archiveOnce({ server: large, token: f.token, out: join(dir, "b.json"), from: f.fromLedger - 995, log: (l) => log.push(l) });
    assert.equal(b.events.length, f.events.length);
    assert.equal(large.refused, 1);
    assert.equal(large.health, 2);
    assert.match(log.join("\n"), new RegExp(`WARNING: ledgers ${f.fromLedger - 995} to ${f.fromLedger - 1_000 + WINDOW_MARGIN + 30 + WINDOW_MARGIN - 1} are already outside`));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("archive run: a window that keeps moving, or another RPC error, still stops with the RPC's message", async () => {
  const f = fixture();
  const always = { ...fakeRpc(f, f.fromLedger - 1_000, f.toLedger), getEvents: async () => { throw new Error("getEvents: RPC error -32600: startLedger must be within the ledger range: 1 - 2"); } };
  await assert.rejects(archiveOnce({ server: always, token: f.token, out: join(tmpdir(), "warrant-archive-never.json"), log: () => undefined }), /startLedger must be within the ledger range/);
  let calls = 0;
  const other = { ...fakeRpc(f, f.fromLedger - 1_000, f.toLedger), getEvents: async () => { calls += 1; throw new Error("getEvents: RPC error -32602: invalid filter"); } };
  await assert.rejects(archiveOnce({ server: other, token: f.token, out: join(tmpdir(), "warrant-archive-never.json"), log: () => undefined }), /invalid filter/);
  assert.equal(calls, 1);
});

// Audit of Dec 18, F11: a transfer whose transaction getTransaction did not return was kept without its envelope, in silence.
test("archive run: a transfer whose transaction the RPC does not return is asked again, reported, and filled in by a later run", async () => {
  const f = fixture();
  const dir = mkdtempSync(join(tmpdir(), "warrant-archive-cli-"));
  try {
    const out = join(dir, "a.json");
    const log: string[] = [];
    let asked = 0;
    const lagging = { ...fakeRpc(f, f.fromLedger - 1_000, f.toLedger), getTransaction: async () => { asked += 1; return { status: "NOT_FOUND" }; } };
    const a = await archiveOnce({ server: lagging, token: f.token, out, now: f.updatedAt, log: (l) => log.push(l), pauseMs: 0 });
    const transfers = Object.keys(f.envelopes).length;
    assert.ok(asked > transfers, `asked ${asked} times for ${transfers} transactions: no second try`);
    assert.match(log.join("\n"), new RegExp(`WARNING: ${transfers} transfer transaction\\(s\\) have no signed envelope`), log.join("\n"));
    assert.deepEqual(missingEnvelopes(a).sort(), Object.keys(f.envelopes).sort());
    // The next run, with an RPC that answers, fills them in although their ledgers were already covered.
    const log2: string[] = [];
    const b = await archiveOnce({ server: fakeRpc(f, f.fromLedger - 1_000, f.toLedger + 10), token: f.token, out, log: (l) => log2.push(l), pauseMs: 0 });
    assert.deepEqual(Object.keys(b.envelopes).sort(), Object.keys(f.envelopes).sort());
    assert.deepEqual(missingEnvelopes(b), []);
    assert.doesNotMatch(log2.join("\n"), /WARNING/);
    assert.match(log2.join("\n"), new RegExp(`${transfers} envelope\\(s\\) missing from earlier runs filled in`));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Verification of Dec 20, N8: once the RPC had forgotten the transaction, every later run still warned and exited with 1.
test("archive run: an envelope the RPC has forgotten for good is no longer asked for nor warned about, and does not fail the run; the archive still lacks it", async () => {
  const f = fixture();
  const dir = mkdtempSync(join(tmpdir(), "warrant-archive-cli-"));
  try {
    const out = join(dir, "a.json");
    const never = (base: ArchiveRpc, count: { n: number }) => ({ ...base, getTransaction: async () => ((count.n += 1), { status: "NOT_FOUND" }) });
    const first = { n: 0 };
    const a = await archiveOnce({ server: never(fakeRpc(f, f.fromLedger - 1_000, f.toLedger), first), token: f.token, out, log: () => undefined, pauseMs: 0 });
    assert.ok(a.stillMissing.length > 0, "while the RPC may still have them, they fail the run");
    // Later runs: the RPC's window now starts after every event of the archive.
    const lastEvent = Math.max(...f.events.map((e) => e.ledger));
    for (const later of [17_280, 34_560]) {
      const log: string[] = [];
      const asked = { n: 0 };
      const b = await archiveOnce({ server: never(fakeRpc(f, lastEvent + 1, f.toLedger + later), asked), token: f.token, out, log: (l) => log.push(l), pauseMs: 0 });
      const text = log.join("\n");
      assert.doesNotMatch(text, /WARNING: \d+ transfer transaction/, text);
      assert.match(text, new RegExp(`${missingEnvelopes(a).length} transfer transaction\\(s\\) of ledgers before ${lastEvent + 1} have no signed envelope and the RPC no longer has them`), text);
      assert.equal(asked.n, 0, "a transaction the RPC has forgotten is not asked for");
      assert.deepEqual(b.stillMissing, []);
      assert.deepEqual(missingEnvelopes(b).sort(), missingEnvelopes(a).sort(), "the archive still says which envelopes it lacks");
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("archive target: --token and --out, else the reference instance, else the demo; unknown options refused", () => {
  assert.deepEqual(target(["--token", "CTOKEN", "--out", "x.json"]), { token: "CTOKEN", out: "x.json" });
  assert.deepEqual(target(["--token", "CTOKEN", "--out", "x.json", "--from", "12"]), { token: "CTOKEN", out: "x.json", from: 12 });
  assert.equal(target(["--token", "CTOKEN"]).out, join(REPO_ROOT, "reference", "archive", "CTOKEN.json"));
  assert.throws(() => target(["--token", "CTOKEN", "--days", "3"]), /unknown option --days/);
  assert.equal(target([], REPO_ROOT).token, JSON.parse(readFileSync(join(REPO_ROOT, "reference", "testnet.json"), "utf8")).token);
  const empty = mkdtempSync(join(tmpdir(), "warrant-no-reference-"));
  mkdirSync(join(empty, "reference"));
  writeFileSync(join(empty, "reference", "testnet.json"), JSON.stringify({ network: "testnet", contract: null }));
  assert.throws(() => target([], empty, join(tmpdir(), "warrant-no-demo-here")), /no instance to archive/);
});
