/**
 * A new archive must not forget what the old one kept: the RPC forgets
 * events after about 7 days, and a short-lived instance's entries expire.
 * mergeRecord keeps the archived events older than the new read, keeps the
 * archived state when the instance can no longer be read, and refuses (as
 * conflicts) any archived event or fact the chain now contradicts.
 */

import { eventKey as transferKey, type EventJson } from "../../packages/tools/src/snapshot.js";

import { eventsOf, type InstanceRecord } from "./archive.js";
import { compareRecords } from "./compare.js";

export interface Merged {
  record: InstanceRecord;
  /** Archived events or facts the fresh read contradicts. A non-empty list stops npm run site:snapshot. */
  conflicts: string[];
}

function withEvents(r: InstanceRecord, events: EventJson[], eventsFrom: number): InstanceRecord {
  if (r.snapshot) return { ...r, eventsFrom, snapshot: { ...r.snapshot, events } };
  return { ...r, eventsFrom, events };
}

export function mergeRecord(prev: InstanceRecord | undefined, fresh: InstanceRecord): Merged {
  if (!prev) return { record: fresh, conflicts: [] };
  const cmp = compareRecords(prev, fresh);
  const conflicts = [...cmp.differences];
  const older = eventsOf(prev).filter((e) => e.ledger < fresh.eventsFrom);
  const events = [...older, ...eventsOf(fresh)];
  const eventsFrom = older.length > 0 || prev.eventsFrom < fresh.eventsFrom ? Math.min(prev.eventsFrom, fresh.eventsFrom) : fresh.eventsFrom;

  if (fresh.format === "unreadable" && prev.format !== "unreadable") {
    // The state can no longer be read: keep the archived one, with the date it was read.
    const kept: InstanceRecord = {
      ...prev,
      readAt: fresh.readAt,
      liveUntilLedger: null,
      stateFrom: prev.stateFrom ?? prev.readAt.iso,
      gaps: [...new Set([...prev.gaps.filter((g) => !g.startsWith("the instance entry")), `the instance entry is no longer live on the ledger; its state is the one read on ${prev.stateFrom ?? prev.readAt.iso}`])],
    };
    return { record: withEvents(kept, events, eventsFrom), conflicts };
  }

  let record = withEvents(fresh, events, eventsFrom);
  if (record.snapshot && prev.snapshot && prev.snapshot.token === record.snapshot.token) {
    // Transfers older than the RPC window are only in the archive. Only those read from the same token are kept:
    // a scope R_e counts as checked only against a transfer of the token the read names.
    const have = new Set(record.snapshot.transfers.map((t) => transferKey(t.event)));
    const keep = prev.snapshot.transfers.filter((t) => !have.has(transferKey(t.event)));
    if (keep.length > 0) {
      const transfers = [...record.snapshot.transfers, ...keep];
      const kept = new Set(keep.map((t) => transferKey(t.event)));
      const gaps = record.snapshot.gaps.filter((g) => ![...kept].some((k) => g.includes(k)));
      record = { ...record, snapshot: { ...record.snapshot, transfers, gaps } };
    }
  }
  return { record, conflicts };
}
