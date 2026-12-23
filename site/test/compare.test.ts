/**
 * How the page decides that the archive and the live chain agree, and how
 * npm run site:snapshot keeps what the chain forgets: tested on archived
 * records and on copies changed the way the chain could change them.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { eventsOf, type InstanceRecord } from "../src/archive.js";
import { compareRecords } from "../src/compare.js";
import { mergeRecord } from "../src/merge.js";
import { loadArchive } from "../src/snapshot-cli.js";

const archive = loadArchive()!;
const FULL = "CBIVJ4Q4LIM7O74YQCPVZYXDY6JXA6IUPCHCT6U7KBUH3EP4LWN7TMBW";
const OLDER = "CCZYXO4H2QNSSOHCOZ3PMCNP7HUJ7QAJMSE5PNGSZSFZGNJVCAINVVJC";
const copy = (c: string): InstanceRecord => structuredClone(archive.records[c]!);

/** The same record as a later read that no longer sees events before `from`. */
function laterRead(r: InstanceRecord, from: number): InstanceRecord {
  const out = structuredClone(r);
  out.eventsFrom = from;
  if (out.snapshot) out.snapshot.events = out.snapshot.events.filter((e) => e.ledger >= from);
  else out.events = (out.events ?? []).filter((e) => e.ledger >= from);
  return out;
}

test("a record agrees with itself, fact by fact and event by event", () => {
  for (const c of [FULL, OLDER]) {
    const cmp = compareRecords(copy(c), copy(c));
    assert.equal(cmp.agreement, "match");
    assert.ok(cmp.factsCompared > 10);
    assert.equal(cmp.factsMatched, cmp.factsCompared);
    assert.equal(cmp.events.matched, eventsOf(archive.records[c]!).length);
    assert.deepEqual(cmp.differences, []);
  }
});

test("a guardian, a scope hash or a violation the chain does not confirm makes the records differ", () => {
  const a = copy(FULL);
  const guardian = copy(FULL);
  guardian.snapshot!.guardians[0]!.address = guardian.snapshot!.guardians[1]!.address;
  assert.equal(compareRecords(a, guardian).agreement, "differs");
  const scope = copy(FULL);
  scope.snapshot!.warrants[0]!.warrant.scopeHash = "00".repeat(32);
  assert.equal(compareRecords(a, scope).agreement, "differs");
  assert.match(compareRecords(a, scope).differences.join("\n"), /warrant 1/);
  const violation = copy(FULL);
  violation.snapshot!.warrants[0]!.violations = [];
  assert.equal(compareRecords(a, violation).agreement, "differs");
  const older = copy(OLDER);
  older.older!.warrants[1]!.rejections = [1];
  assert.equal(compareRecords(copy(OLDER), older).agreement, "differs");
});

test("an event missing on chain inside the window both cover, or missing in the archive, makes the records differ", () => {
  const a = copy(FULL);
  const dropped = copy(FULL);
  dropped.snapshot!.events.splice(5, 1);
  const cmp = compareRecords(a, dropped);
  assert.equal(cmp.agreement, "differs");
  assert.equal(cmp.events.missingOnChain.length, 1);
  const back = compareRecords(dropped, a);
  assert.equal(back.agreement, "differs");
  assert.equal(back.events.missingInArchive.length, 1);
});

test("events past the RPC window are the archive's alone, and newer events are news, not differences", () => {
  const a = copy(FULL);
  const evs = a.snapshot!.events;
  const cut = evs[10]!.ledger;
  const live = laterRead(a, cut);
  const extra = { ...structuredClone(evs[evs.length - 1]!), ledger: a.readAt.ledger + 5, txHash: "ee".repeat(32) };
  live.snapshot!.events.push(extra);
  const cmp = compareRecords(a, live);
  assert.equal(cmp.agreement, "match", cmp.differences.join("; "));
  assert.equal(cmp.events.archiveOnly, evs.filter((e) => e.ledger < cut).length);
  assert.equal(cmp.events.newSinceArchive, 1);
});

test("a state that changes is reported as a change, and an expired instance compares on events only", () => {
  const a = copy(FULL);
  const changed = copy(FULL);
  changed.snapshot!.registryKey = "11".repeat(64);
  const cmp = compareRecords(a, changed);
  assert.equal(cmp.agreement, "match");
  assert.match(cmp.changed.join(";"), /registry key/);
  const expired: InstanceRecord = { ...copy(FULL), format: "unreadable", snapshot: undefined, events: eventsOf(a), wasmSha256: null, liveUntilLedger: null, mode: null };
  delete expired.snapshot;
  assert.equal(compareRecords(a, expired).agreement, "events-only");
});

test("a new archive keeps the events the RPC forgot, the transfers it cannot read and the state of an expired instance", () => {
  const prev = copy(FULL);
  const evs = prev.snapshot!.events;
  const fresh = laterRead(prev, evs[12]!.ledger);
  fresh.snapshot!.transfers = [];
  const m = mergeRecord(prev, fresh);
  assert.deepEqual(m.conflicts, []);
  assert.equal(m.record.snapshot!.events.length, evs.length);
  assert.equal(m.record.eventsFrom, prev.eventsFrom);
  assert.equal(m.record.snapshot!.transfers.length, prev.snapshot!.transfers.length);

  const gone: InstanceRecord = { contract: FULL, readAt: { ledger: prev.readAt.ledger + 100, ledgerTime: prev.readAt.ledgerTime + 500, iso: "2027-01-20T00:00:00.000Z" }, format: "unreadable", wasmSha256: null, liveUntilLedger: null, mode: null, events: [], eventsFrom: prev.readAt.ledger + 1, gaps: [] };
  const kept = mergeRecord(prev, gone).record;
  assert.equal(kept.format, "current");
  assert.equal(kept.stateFrom, prev.readAt.iso);
  assert.equal(eventsOf(kept).length, evs.length);
  assert.ok(kept.gaps.some((g) => g.includes("no longer live")));
});

test("a new read that contradicts the archive is a conflict", () => {
  const prev = copy(FULL);
  const fresh = copy(FULL);
  fresh.snapshot!.warrants[0]!.warrant.authority = fresh.snapshot!.guardians[0]!.address;
  assert.ok(mergeRecord(prev, fresh).conflicts.length > 0);
});

/** A record of the current build before any swap: one generation, the guardians and K_i the contract answers. */
function beforeSwap(): InstanceRecord {
  const out = copy(FULL);
  const s = out.snapshot!;
  s.generations = [{ generation: 1, guardians: structuredClone(s.guardians), verification: [...s.groupKey!.verification], startedAt: 0, endedAt: null, reshare: null, dealers: [] }];
  return out;
}

/** The record after a guardian swap: generation 2, with a new guardian 1 and new K_i under the same key. */
function afterSwap(r: InstanceRecord): InstanceRecord {
  const out = structuredClone(r);
  const s = out.snapshot!;
  const first = s.generations![0]!;
  const guardians = structuredClone(first.guardians);
  guardians[0] = { ...guardians[0]!, address: "GNEW", x25519: "ab".repeat(32), suspended: false, suspendedIn: null };
  const verification = first.verification.map((_, i) => `${i + 1}`.repeat(128));
  s.generations!.push({ ...structuredClone(first), generation: 2, guardians, verification, reshare: 1 });
  s.guardians = structuredClone(guardians);
  s.groupKey!.verification = [...verification];
  return out;
}

test("guardians replaced after the archive was taken are news, not a contradiction, and the page's archive can be renewed", () => {
  const prev = beforeSwap();
  assert.equal(prev.snapshot!.generations!.length, 1);
  const live = afterSwap(prev);
  const cmp = compareRecords(prev, live);
  assert.deepEqual(cmp.differences, []);
  assert.equal(cmp.agreement, "match");
  assert.ok(cmp.newFacts.includes("generation 2 guardian 1 address"));
  assert.deepEqual(mergeRecord(prev, live).conflicts, []);
});

test("a swap does not hide a rewritten past: the first generation, the key and a generation taken back still differ", () => {
  const prev = beforeSwap();
  const rewritten = afterSwap(prev);
  rewritten.snapshot!.generations![0]!.guardians[1]!.address = "GOTHER";
  assert.match(compareRecords(prev, rewritten).differences.join("; "), /^guardian 2 address/);
  const share = afterSwap(prev);
  share.snapshot!.generations![0]!.verification[2] = "00".repeat(64);
  assert.match(compareRecords(prev, share).differences.join("; "), /^verification key K_3/);
  const key = afterSwap(prev);
  key.snapshot!.groupKey!.key = "00".repeat(64);
  assert.match(compareRecords(prev, key).differences.join("; "), /^group key/);
  assert.match(compareRecords(afterSwap(prev), prev).differences.join("; "), /generation 2 guardian 1 address: .*missing on chain/);
});
