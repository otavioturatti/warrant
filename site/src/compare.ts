/**
 * Does the archive match the chain? Two kinds of comparison, both pure:
 *
 *   events  every archived event inside the ledgers the live read covers must
 *           be on chain, byte for byte (as decoded JSON), and the chain must
 *           have no event in those ledgers that the archive lacks;
 *   facts   what a Warrant contract writes once and never changes (the
 *           configuration, each generation's guardians, the key ceremony, a warrant's
 *           hashes, votes, deliveries, publications, violations, extensions)
 *           must read the same live. What may change after the archive (a
 *           warrant's state by the clock, the registry key, new votes) is
 *           reported as new, not as a difference.
 */

import type { EventJson, Snapshot } from "../../packages/tools/src/snapshot.js";

import { eventsOf, type InstanceRecord } from "./archive.js";

/** JSON with object keys sorted, so two decodings of the same value compare equal. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}

export const eventIdentity = (e: EventJson): string => `${e.txHash}|${e.name}|${canonical(e.topics)}|${canonical(e.data)}`;

export interface EventComparison {
  /** Archived events inside the live window found on chain. */
  matched: number;
  /** Archived events older than the ledgers the live read covers: only the archive has them now. */
  archiveOnly: number;
  /** Live events after the archive was taken. */
  newSinceArchive: number;
  /** Archived events inside the live window that the chain does not have. */
  missingOnChain: EventJson[];
  /** Live events inside the archived ledgers that the archive does not have. */
  missingInArchive: EventJson[];
}

/**
 * `archived` covers ledgers [archivedFrom, archivedTo]; `live` covers
 * [liveFrom, liveTo]. Only the ledgers both cover are compared.
 */
export function compareEvents(archived: EventJson[], archivedFrom: number, archivedTo: number, live: EventJson[], liveFrom: number): EventComparison {
  const lo = Math.max(archivedFrom, liveFrom);
  const liveCount = new Map<string, number>();
  for (const e of live) if (e.ledger >= lo && e.ledger <= archivedTo) liveCount.set(eventIdentity(e), (liveCount.get(eventIdentity(e)) ?? 0) + 1);
  const archCount = new Map<string, number>();
  for (const e of archived) if (e.ledger >= lo && e.ledger <= archivedTo) archCount.set(eventIdentity(e), (archCount.get(eventIdentity(e)) ?? 0) + 1);
  let matched = 0;
  let archiveOnly = 0;
  const missingOnChain: EventJson[] = [];
  const left = new Map(liveCount);
  for (const e of archived) {
    if (e.ledger < liveFrom) {
      archiveOnly += 1;
      continue;
    }
    if (e.ledger > archivedTo) continue;
    const k = eventIdentity(e);
    const n = left.get(k) ?? 0;
    if (n > 0) {
      left.set(k, n - 1);
      matched += 1;
    } else missingOnChain.push(e);
  }
  const archLeft = new Map(archCount);
  const missingInArchive: EventJson[] = [];
  for (const e of live) {
    if (e.ledger < lo || e.ledger > archivedTo) continue;
    const k = eventIdentity(e);
    const n = archLeft.get(k) ?? 0;
    if (n > 0) archLeft.set(k, n - 1);
    else missingInArchive.push(e);
  }
  return { matched, archiveOnly, newSinceArchive: live.filter((e) => e.ledger > archivedTo).length, missingOnChain, missingInArchive };
}

// ---------------------------------------------------------------- facts

/** Facts a Warrant contract writes once: key to value. */
export function permanentFacts(r: InstanceRecord): Map<string, string> {
  const f = new Map<string, string>();
  const put = (k: string, v: unknown) => {
    if (v !== null && v !== undefined) f.set(k, typeof v === "string" ? v : canonical(v));
  };
  put("wasm", r.wasmSha256);
  put("mode", r.mode);
  if (r.boundTo !== undefined) put("registry binds the auditor id to", r.boundTo);
  const s: Snapshot | undefined = r.snapshot;
  if (s) {
    put("registry", s.registry);
    put("auditor id", s.auditorId);
    put("profile", { ...s.profile, sunset: undefined });
    // A redistribution replaces guardians and K_i under the same key, so each generation is a fact of its own
    // (the first keeps the plain names). The current one is read last, from what the contract answers now.
    const current = s.generations?.at(-1)?.generation ?? 1;
    const shares = (generation: number, guardians: Snapshot["guardians"], verification: string[]) => {
      const of = generation === 1 ? "" : `generation ${generation} `;
      for (const g of guardians) {
        put(`${of}guardian ${g.index} address`, g.address);
        put(`${of}guardian ${g.index} X25519 key`, g.x25519);
        if (g.suspended) put(`${of}guardian ${g.index} suspended in warrant`, g.suspendedIn);
      }
      verification.forEach((k, i) => put(`${of}verification key K_${i + 1}`, k));
    };
    for (const g of s.generations ?? []) shares(g.generation, g.guardians, g.verification);
    shares(current, s.guardians, s.groupKey?.verification ?? []);
    for (const d of s.dkg) {
      put(`key ceremony epoch ${d.epoch} disqualified`, d.phase === "Collecting" ? null : d.disqualified);
      for (const x of d.dealings) put(`key ceremony epoch ${d.epoch} dealer ${x.dealer}`, { a0: x.a0, a1: x.a1, pok: x.pok });
      if (d.phase !== "Collecting") put(`key ceremony epoch ${d.epoch} outcome`, d.phase);
    }
    if (s.groupKey) put("group key", { epoch: s.groupKey.epoch, key: s.groupKey.key });
    for (const a of s.authorities) {
      put(`authority ${a.address} key`, { key: a.key, x25519: a.x25519, labelHash: a.labelHash });
      if (a.state === "Active") put(`authority ${a.address} active`, true);
      for (const g of a.approvals) put(`authority ${a.address} endorsed by guardian ${g}`, true);
    }
    for (const wj of s.warrants) {
      const w = wj.warrant;
      const p = `warrant ${wj.id}`;
      put(`${p} request`, { authority: w.authority, epoch: w.epoch, scopeHash: w.scopeHash, legalBasisHash: w.legalBasisHash, openedAt: w.openedAt, expiresAt: w.expiresAt, originalNoticeAt: w.originalNoticeAt });
      for (const g of w.approvals) put(`${p} approved by guardian ${g}`, true);
      for (const g of w.rejections) put(`${p} rejected by guardian ${g}`, true);
      if (w.decision !== "Pending") put(`${p} decision`, w.decision);
      for (const d of wj.deliveries) put(`${p} delivery of guardian ${d.guardian}`, { bundleHash: d.bundleHash, deliveredAt: d.deliveredAt });
      for (const pub of wj.published) put(`${p} published bundle of guardian ${pub.guardian}`, pub.items);
      if (wj.scope) put(`${p} revealed scope`, wj.scope);
      if (w.lateFlaggedAt !== null) put(`${p} LATE recorded at`, w.lateFlaggedAt);
      wj.violations.forEach((v, i) => put(`${p} violation ${i + 1}`, v));
      // The chain's record of each extension; its order text, salt and sealed copies come from the instance file.
      wj.extensions.forEach((e, i) => put(`${p} extension ${i + 1}`, { orderHash: e.orderHash, previousNoticeAt: e.previousNoticeAt, newNoticeAt: e.newNoticeAt, approvers: e.approvers, recordedAt: e.recordedAt }));
    }
  } else if (r.older) {
    const o = r.older;
    put("registry", o.registry);
    put("auditor id", o.auditorId);
    put("public trail", o.publicTrail);
    for (const g of o.guardians) {
      put(`guardian ${g.index} address`, g.address);
      if (g.suspended) put(`guardian ${g.index} suspended in warrant`, g.suspendedIn);
    }
    put("group key", o.groupKey);
    for (const w of o.warrants) {
      const p = `warrant ${w.id}`;
      put(`${p} request`, { authority: w.authority, scopeHash: w.scopeHash, legalBasisHash: w.legalBasisHash, openedAt: w.openedAt, expiresAt: w.expiresAt, originalNoticeAt: w.originalNoticeAt });
      for (const g of w.approvals) put(`${p} approved by guardian ${g}`, true);
      for (const g of w.rejections) put(`${p} rejected by guardian ${g}`, true);
      if (w.decision && w.decision !== "Pending") put(`${p} decision`, w.decision);
      for (const g of w.delivered) put(`${p} delivery of guardian ${g}`, true);
      for (const g of w.published) put(`${p} published bundle of guardian ${g}`, true);
      if (w.revealedAt !== null) put(`${p} revealed at`, w.revealedAt);
      if (w.lateFlaggedAt !== null) put(`${p} LATE recorded at`, w.lateFlaggedAt);
      w.violations.forEach((v, i) => put(`${p} violation ${i + 1}`, v));
    }
  }
  return f;
}

export type Agreement = "match" | "differs" | "events-only";

export interface Comparison {
  agreement: Agreement;
  /** Permanent facts compared, and how many read the same live. */
  factsCompared: number;
  factsMatched: number;
  /** "fact: archive says A, chain says B" (or "missing on chain"). */
  differences: string[];
  /** Facts the chain has that the archive predates. */
  newFacts: string[];
  /** Values that may change and did: the registry key, the state of a warrant. */
  changed: string[];
  events: EventComparison;
}

const shortValue = (v: string): string => (v.length > 40 ? `${v.slice(0, 18)}...${v.slice(-12)}` : v);

/** Compares an archived record with a live read of the same instance. */
export function compareRecords(archived: InstanceRecord, live: InstanceRecord): Comparison {
  const events = compareEvents(eventsOf(archived), archived.eventsFrom, archived.readAt.ledger, eventsOf(live), live.eventsFrom);
  const differences: string[] = [];
  for (const e of events.missingOnChain) differences.push(`event ${e.name} in transaction ${e.txHash.slice(0, 8)}... (ledger ${e.ledger}) is archived but not on chain`);
  for (const e of events.missingInArchive) differences.push(`event ${e.name} in transaction ${e.txHash.slice(0, 8)}... (ledger ${e.ledger}) is on chain but not in the archive`);
  const newFacts: string[] = [];
  const changed: string[] = [];
  let factsCompared = 0;
  let factsMatched = 0;
  const stateLive = live.format !== "unreadable";
  if (stateLive && archived.format !== "unreadable") {
    const a = permanentFacts(archived);
    const l = permanentFacts(live);
    for (const [k, v] of a) {
      factsCompared += 1;
      const w = l.get(k);
      if (w === v) factsMatched += 1;
      else differences.push(w === undefined ? `${k}: archived as ${shortValue(v)}, missing on chain` : `${k}: archived as ${shortValue(v)}, chain says ${shortValue(w)}`);
    }
    for (const k of l.keys()) if (!a.has(k)) newFacts.push(k);
    const ak = archived.snapshot?.registryKey ?? archived.older?.registryKey ?? null;
    const lk = live.snapshot?.registryKey ?? live.older?.registryKey ?? null;
    if (ak !== lk) changed.push(`registry key: ${ak ? shortValue(ak) : "none"} in the archive, ${lk ? shortValue(lk) : "none"} now`);
    const states = (r: InstanceRecord) => new Map((r.snapshot?.warrants.map((w) => [w.id, w.status.state as string]) ?? r.older?.warrants.map((w) => [w.id, w.state ?? "?"]) ?? []) as [number, string][]);
    const as = states(archived);
    for (const [id, st] of states(live)) if (as.has(id) && as.get(id) !== st) changed.push(`warrant ${id}: ${as.get(id)} in the archive, ${st} now`);
  }
  const agreement: Agreement = differences.length > 0 ? "differs" : stateLive && archived.format !== "unreadable" ? "match" : "events-only";
  return { agreement, factsCompared, factsMatched, differences, newFacts, changed, events };
}
