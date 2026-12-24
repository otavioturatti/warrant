/**
 * From an instance record (archived or live) to what the page shows: the
 * instance (guardians, threshold, registry mode and binding, public trail)
 * and each warrant (who asked, the hashes, the dates, each guardian's vote,
 * delivery and publication, violations, LATE), with the chain of custody of
 * every step and the transaction that wrote it. Pure: no DOM, no network.
 */

import { sha256 } from "@noble/hashes/sha2";
import { fromHex, publishedOrderMatches, toHex } from "@warrant/core";

import type { PublishedDocument, SealedDocument } from "../../packages/chain/src/instance.js";
import { supersededText } from "../../packages/tools/src/checks.js";
import type { EventJson, ExtensionJson, ViolationJson } from "../../packages/tools/src/snapshot.js";

import { eventsOf, type InstanceRecord, type Mode, type Pin } from "./archive.js";
import { eventIdentity } from "./compare.js";

export type Tone = "ok" | "warn" | "bad" | "neutral";

export interface Step {
  /** The event's identity (compare.ts), to say where it was read. */
  key: string;
  /** Ledger close time, ISO. */
  at: string;
  ledger: number;
  txHash: string;
  text: string;
  tone: Tone;
  event: string;
}

export interface GuardianView {
  index: number;
  address: string;
  /** The guardian's X25519 key on chain (hex), or null when the record has none (older builds). */
  x25519: string | null;
  label: string | null;
  suspended: boolean;
  suspendedIn: number | null;
  /** Blamed in the proof of possession (a wrong or a missing response). */
  popBlamed: boolean;
}

export interface GuardianRow {
  index: number;
  vote: "approved" | "rejected" | null;
  delivered: boolean;
  published: boolean;
  violations: string[];
}

export interface ViolationView {
  guardian: number;
  kind: string;
  slot: number;
  explanation: string;
  txHash: string | null;
}

export interface WarrantView {
  id: number;
  state: string;
  tone: Tone;
  authority: string | null;
  authorityLabel: string | null;
  legalBasisHash: string | null;
  /** The legal basis text, only once it is public (published at the notice date, or kept in the clear by an older run). */
  legalText: string | null;
  /**
   * sealed: before the notice date, only its commitment is public (copies sealed to the guardians);
   * published: published at the notice date, and with its salt it opens the commitment;
   * mismatch: a published text that does NOT open the commitment;
   * early: a text that opens the commitment but is public before the notice date (it tips off the target);
   * legacy: an older run kept the text in the clear under its plain SHA-256;
   * unpublished: the warrant was approved, the notice date passed and the text is not published (a warning);
   * unapproved: the warrant was rejected or expired: its text stays sealed, a normal state.
   */
  legalState: LegalState | null;
  scopeHash: string | null;
  openedAt: number | null;
  expiresAt: number | null;
  noticeAt: number | null;
  originalNoticeAt: number | null;
  lateAfter: number | null;
  guardians: GuardianRow[];
  /** Two deliveries committed: enough for the authority to open the named transfer, off chain. */
  openable: boolean;
  scopeItems: number | null;
  revealedAt: number | null;
  violations: ViolationView[];
  checks: { guardian: number; slot: number; valid: boolean; txHash: string }[];
  extensions: { from: number; to: number; approvers: number[]; txHash: string | null }[];
  late: { flaggedAt: number | null; txHash: string | null } | null;
  steps: Step[];
}

/** One redistribution of the shares that completed: who left, who joined; K and the registry key unchanged. */
export interface GenerationView {
  generation: number;
  reshare: number | null;
  dealers: number[];
  left: string[];
  joined: string[];
  startedAt: number;
  txHash: string | null;
}

export interface InstanceView {
  contract: string;
  format: InstanceRecord["format"];
  readAt: InstanceRecord["readAt"];
  stateFrom: string | null;
  /** `caveat`: a pinned build that is not current (a gate or bench build, or one superseded by security fixes), in words. */
  build: { name: string | null; commit: string | null; sha256: string | null; caveat: string | null };
  mode: Mode | null;
  registry: string | null;
  auditorId: number | null;
  /** registry.get_key(auditor id) equals the group key. */
  registryHoldsGroupKey: boolean | null;
  /** Bound mode: the registry binds the auditor id to this contract. */
  boundToThis: boolean | null;
  publicTrail: boolean | null;
  profileName: string | null;
  grace: number | null;
  guardians: GuardianView[];
  keyEpoch: number | null;
  confirmedBy: number[];
  keySetTx: string | null;
  /** Generations of shares after the first: each a redistribution to new guardians (or a refresh), with the same key. */
  generations: GenerationView[];
  /** The key ceremony, the proof of possession and the authorities, in order. */
  ceremony: Step[];
  warrants: WarrantView[];
  liveUntilLedger: number | null;
  gaps: string[];
}

// ---------------------------------------------------------------- reading event fields

type Data = Record<string, unknown>;
const data = (e: EventJson): Data => (e.data !== null && typeof e.data === "object" && !Array.isArray(e.data) ? (e.data as Data) : {});
const n = (v: unknown): number | null => (typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : null);
const list = (v: unknown): number[] => (Array.isArray(v) ? v.map(n).filter((x): x is number => x !== null) : []);
const enumName = (v: unknown): string | null => (Array.isArray(v) && typeof v[0] === "string" ? v[0] : typeof v === "string" ? v : null);
const topicId = (e: EventJson): number | null => n(e.topics[0]);

export const shortHash = (h: string): string => (h.length > 16 ? `${h.slice(0, 8)}...${h.slice(-6)}` : h);
export const utc = (t: number): string => new Date(t * 1000).toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
const and = (xs: (number | string)[]): string => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const guardians = (xs: number[]): string => (xs.length === 1 ? `guardian ${xs[0]}` : `guardians ${and(xs)}`);

export const VIOLATION_TEXT: Record<string, string> = {
  WrongPoint: "an item labelled as a transfer of the scope but computed on another transfer's point: a partial of a transfer the warrant does not name",
  OutOfScope: "an item for a transfer outside the warrant's scope",
  BadProof: "an item whose delivery proof does not verify",
};

export interface Names {
  authority: (address: string) => string;
}

/** One sentence for a contract event (INTERFACE.md section 7), with how it reads for oversight. */
export function describe(e: EventJson, names: Names): { text: string; tone: Tone } {
  const d = data(e);
  const id = topicId(e);
  const g = n(d.guardian);
  switch (e.name) {
    case "dkg_round1":
      return { text: `Guardian ${n(e.topics[1]) ?? "?"} posts its key-ceremony commitments; the contract checks its proof of knowledge (epoch ${id ?? "?"})`, tone: "neutral" };
    case "dkg_round2":
      return { text: `Guardian ${n(e.topics[1]) ?? "?"} posts its shares, each sealed to one other guardian (epoch ${id ?? "?"})`, tone: "neutral" };
    case "dkg_confirmed":
      return { text: `Guardian ${n(e.topics[1]) ?? "?"} checks its shares against the commitments and confirms (epoch ${id ?? "?"})`, tone: "neutral" };
    case "dkg_complaint":
      return { text: `Guardian ${n(d.by) ?? "?"} complains on chain: the share from guardian ${n(d.against) ?? "?"} does not verify`, tone: "warn" };
    case "dkg_blame": {
      const outcome = enumName(d.outcome);
      return outcome === "DealerFault"
        ? { text: `Guardian ${n(d.against) ?? "?"} is disqualified: its revealed share does not match its commitments`, tone: "bad" }
        : { text: `Guardian ${n(d.against) ?? "?"} reveals the share in question; it matches its commitments, so nobody is blamed`, tone: "neutral" };
    }
    case "dkg_failed":
      return { text: `Key ceremony epoch ${id ?? "?"} fails${list(d.disqualified).length ? ` (${guardians(list(d.disqualified))} disqualified)` : ""}; epoch ${n(d.next_epoch) ?? "?"} starts`, tone: "warn" };
    case "dkg_timeout":
      return { text: `Silent past the deadline: ${guardians(list(d.silent))} disqualified${d.key_made === true ? "; the key is made from the confirmations there are" : ""}`, tone: "warn" };
    case "key_set":
      return { text: `The group key goes into the registry for auditor id ${n(d.auditor_id) ?? "?"}${d.rotated === true ? ", replacing the previous key" : ""}: new transfers are encrypted to the quorum`, tone: "ok" };
    case "key_pending":
      return { text: "Key ceremony complete; the registry does not accept the key yet (the contract is not its manager yet), and anyone can write it later", tone: "neutral" };
    case "pop_session":
      return { text: `Proof of possession: session ${n(d.session) ?? "?"} opens`, tone: "neutral" };
    case "pop_commit":
      return { text: `Guardian ${g ?? "?"} commits its nonces (session ${n(d.session) ?? "?"})`, tone: "neutral" };
    case "pop_challenge":
      return { text: `Signers fixed: ${guardians(list(d.signers))}; the registry's challenge is computed (session ${n(d.session) ?? "?"})`, tone: "neutral" };
    case "pop_response":
      return { text: `Guardian ${g ?? "?"}'s partial response checks out (session ${n(d.session) ?? "?"})`, tone: "neutral" };
    case "pop_fault":
      return { text: `Guardian ${g ?? "?"}'s partial response is wrong: refused, the guardian is blamed, and a new session opens without it`, tone: "bad" };
    case "pop_complete":
      return { text: "The two partial responses add up to a valid proof of possession; the registry accepts the key with it", tone: "ok" };
    case "pop_silent":
      return { text: `Guardian ${g ?? "?"} committed and never responded: blamed, and a new session opens without it`, tone: "bad" };
    case "authority_proposed":
      return { text: `${names.authority(String(e.topics[0]))} registers as an authority; the contract checks its proof of possession of its key`, tone: "neutral" };
    case "authority_approval":
      return { text: `Guardian ${g ?? "?"} endorses ${names.authority(String(e.topics[0]))}`, tone: "neutral" };
    case "authority_active":
      return { text: `${names.authority(String(e.topics[0]))} is active: endorsed by ${guardians(list(d.approvers))}`, tone: "neutral" };
    case "warrant_opened":
      return { text: `${typeof d.authority === "string" ? names.authority(d.authority) : "An authority"} opens warrant ${id ?? "?"}: the scope is sealed under its hash; notice date ${n(d.notice_at) !== null ? utc(n(d.notice_at)!) : "?"}`, tone: "neutral" };
    case "warrant_vote":
      return d.approve === false ? { text: `Guardian ${g ?? "?"} votes to reject`, tone: "neutral" } : { text: `Guardian ${g ?? "?"} votes to approve`, tone: "neutral" };
    case "warrant_approved":
      return { text: `Approved by ${guardians(list(d.approvers))}: two of three`, tone: "neutral" };
    case "reshare_proposed":
      return { text: `Guardian ${n(d.proposer) ?? "?"} proposes to replace the guardians (redistribution ${id ?? "?"}); the key stays the same`, tone: "neutral" };
    case "reshare_vote":
      return { text: `Guardian ${g ?? "?"} approves redistribution ${id ?? "?"}`, tone: "neutral" };
    case "reshare_held":
      return { text: `Guardian ${g ?? "?"} approves redistribution ${id ?? "?"}, but an approved warrant still waits for a delivery: the approval is not counted, and the proposer is spared the cooldown`, tone: "neutral" };
    case "reshare_approved":
      return { text: `Redistribution ${id ?? "?"} approved by ${guardians(list(d.approvers))}: the current guardians deal their shares`, tone: "neutral" };
    case "reshare_dealing":
      return { text: `Guardian ${n(d.dealer) ?? "?"} deals its share to the new guardians; the contract checks that its b0 is its K_${n(d.dealer) ?? "i"}`, tone: "neutral" };
    case "reshare_confirmed":
      return { text: `New guardian ${n(d.guardian) ?? "?"} checks its subshares and confirms over dealers ${list(d.dealers).join(", ")}`, tone: "neutral" };
    case "reshare_completed":
      return { text: `Guardians replaced, same key: generation ${n(d.generation) ?? "?"} starts with new verification shares; the registry is not written`, tone: "ok" };
    case "reshare_cancelled":
      return { text: `Redistribution ${id ?? "?"} stood still for a day and was cancelled; the guardians stay as they were`, tone: "warn" };
    case "warrant_rejected":
      return { text: `Rejected by ${guardians(list(d.rejecters))}: two of three`, tone: "neutral" };
    case "delivery_committed":
      return { text: `Guardian ${g ?? "?"} delivers its encrypted partial and commits to it (commitment ${typeof d.bundle_hash === "string" ? shortHash(d.bundle_hash) : "?"})`, tone: "neutral" };
    case "extension_requested":
      return { text: `The authority asks to move the notice date to ${n(d.new_notice_at) !== null ? utc(n(d.new_notice_at)!) : "?"} under a new order (its hash is on chain)`, tone: "neutral" };
    case "extension_vote":
      return { text: `Guardian ${g ?? "?"} votes to move the notice date`, tone: "neutral" };
    case "notice_extended":
      return { text: `Notice date moved from ${n(d.previous_notice_at) !== null ? utc(n(d.previous_notice_at)!) : "?"} to ${n(d.new_notice_at) !== null ? utc(n(d.new_notice_at)!) : "?"}, approved by ${guardians(list(d.approvers))}`, tone: "neutral" };
    case "warrant_late": {
      const un = list(d.unpublished);
      // Builds before the audit of Dec 18 (C2) do not record `undelivered`.
      const nd = list(d.undelivered);
      const never = nd.length ? `; ${guardians(nd)} approved and never delivered` : "";
      return { text: `LATE recorded: nothing was published by the notice date plus its grace${un.length ? `; unpublished deliveries of ${guardians(un)}` : ""}${never}`, tone: "warn" };
    }
    case "scope_revealed":
      return { text: `Scope revealed: ${n(d.items) ?? "?"} transfer(s), accepted because it hashes to the scope hash committed at opening`, tone: "ok" };
    case "delivery_published": {
      const v = n(d.violations) ?? 0;
      return { text: `Guardian ${g ?? "?"}'s delivery published: ${n(d.items) ?? "?"} item(s), checked against its commitment; ${v === 0 ? "no violation" : `${v} violation(s)`}`, tone: v === 0 ? "ok" : "bad" };
    }
    case "scope_violation": {
      const kind = enumName(d.kind) ?? "violation";
      return { text: `Violation recorded: ${kind} by guardian ${g ?? "?"}, item ${n(d.slot) ?? "?"}: ${VIOLATION_TEXT[kind] ?? "see the contract's interface"}`, tone: "bad" };
    }
    case "item_checked":
      return d.valid === true
        ? { text: `On request, the contract checks guardian ${g ?? "?"}'s delivery proof for item ${n(d.slot) ?? "?"}: valid`, tone: "ok" }
        : { text: `On request, the contract checks guardian ${g ?? "?"}'s delivery proof for item ${n(d.slot) ?? "?"}: invalid, recorded as BadProof`, tone: "bad" };
    case "guardian_suspended":
      // Index 0: the guardian had left the set; the event names its address.
      if (id === 0) return { text: `A guardian that left, ${typeof d.address === "string" ? shortHash(d.address) : "?"}, is suspended by address for its violation in warrant ${n(d.warrant) ?? "?"}: if it is named again, it comes back suspended`, tone: "bad" };
      return { text: `Guardian ${id ?? "?"} is suspended for its violation in warrant ${n(d.warrant) ?? "?"}: it can no longer vote, endorse, extend or deliver`, tone: "bad" };
    default:
      return { text: `Contract event ${e.name}`, tone: "neutral" };
  }
}

const WARRANT_EVENTS = new Set(["warrant_opened", "warrant_vote", "warrant_approved", "warrant_rejected", "delivery_committed", "extension_requested", "extension_vote", "notice_extended", "warrant_late", "scope_revealed", "delivery_published", "scope_violation", "item_checked"]);

export function warrantOf(e: EventJson): number | null {
  if (WARRANT_EVENTS.has(e.name)) return topicId(e);
  if (e.name === "guardian_suspended") return n(data(e).warrant);
  return null;
}

function step(e: EventJson, names: Names): Step {
  const d = describe(e, names);
  return { key: eventIdentity(e), at: e.closedAt, ledger: e.ledger, txHash: e.txHash, text: d.text, tone: d.tone, event: e.name };
}

// ---------------------------------------------------------------- normalized state

interface NormWarrant {
  id: number;
  authority: string | null;
  scopeHash: string | null;
  legalBasisHash: string | null;
  legalText: string | null;
  legalSalt: string | null;
  legalSealedFor: number[] | null;
  openedAt: number | null;
  expiresAt: number | null;
  noticeAt: number | null;
  originalNoticeAt: number | null;
  approvals: number[];
  rejections: number[];
  delivered: number[];
  published: number[];
  revealedAt: number | null;
  lateFlaggedAt: number | null;
  state: string | null;
  lateAfter: number | null;
  violations: ViolationJson[];
  extensions: ExtensionJson[] | null;
  scopeItems: number | null;
}

function normalize(r: InstanceRecord) {
  const s = r.snapshot;
  if (s) {
    return {
      registry: s.registry,
      auditorId: s.auditorId,
      publicTrail: s.profile.publicTrail as boolean | null,
      profileName: s.profile.name as string | null,
      grace: s.profile.grace as number | null,
      guardians: s.guardians.map((g) => ({ index: g.index, address: g.address, x25519: g.x25519, label: g.label ?? null, suspended: g.suspended, suspendedIn: g.suspendedIn })),
      groupKey: s.groupKey?.key ?? null,
      keyEpoch: s.groupKey?.epoch ?? null,
      confirmedBy: s.dkg.find((d) => d.epoch === s.groupKey?.epoch)?.confirmed ?? [],
      generations: s.generations ?? [],
      registryKey: s.registryKey,
      labels: { ...(s.labels ?? {}), ...Object.fromEntries(s.authorities.filter((a) => a.label).map((a) => [a.address, a.label!])) },
      warrants: s.warrants.map(
        (w): NormWarrant => ({
          id: w.id,
          authority: w.warrant.authority,
          scopeHash: w.warrant.scopeHash,
          legalBasisHash: w.warrant.legalBasisHash,
          legalText: w.legalText ?? null,
          legalSalt: w.legalSalt ?? null,
          legalSealedFor: w.legalSealedFor ?? null,
          openedAt: w.warrant.openedAt,
          expiresAt: w.warrant.expiresAt,
          noticeAt: w.warrant.noticeAt,
          originalNoticeAt: w.warrant.originalNoticeAt,
          approvals: w.warrant.approvals,
          rejections: w.warrant.rejections,
          delivered: w.warrant.delivered,
          published: w.warrant.published,
          revealedAt: w.warrant.revealedAt,
          lateFlaggedAt: w.warrant.lateFlaggedAt,
          state: w.status.state,
          lateAfter: w.status.lateAfter,
          violations: w.violations,
          extensions: w.extensions,
          scopeItems: w.scope ? w.scope.items.length : null,
        }),
      ),
    };
  }
  const o = r.older;
  return {
    registry: o?.registry ?? null,
    auditorId: o?.auditorId ?? null,
    publicTrail: o?.publicTrail ?? null,
    profileName: o?.profileName ?? null,
    grace: o?.grace ?? null,
    guardians: (o?.guardians ?? []).map((g) => ({ ...g, x25519: null as string | null, label: null as string | null })),
    groupKey: o?.groupKey ?? null,
    keyEpoch: null as number | null,
    confirmedBy: [] as number[],
    generations: [] as NonNullable<NonNullable<InstanceRecord["snapshot"]>["generations"]>,
    registryKey: o?.registryKey ?? null,
    labels: {} as Record<string, string>,
    warrants: (o?.warrants ?? []).map(
      (w): NormWarrant => ({
        ...w,
        legalText: null,
        legalSalt: null,
        legalSealedFor: null,
        lateAfter: w.noticeAt !== null && o?.grace !== null && o?.grace !== undefined && o.publicTrail ? w.noticeAt + o.grace : null,
        extensions: null,
        scopeItems: null,
      }),
    ),
  };
}

const TONE_OF_STATE: Record<string, Tone> = { Open: "neutral", Approved: "neutral", Delivered: "neutral", Rejected: "neutral", Expired: "neutral", Late: "warn", Revealed: "warn", Published: "ok" };

export interface ViewOptions {
  pins: Pin[];
  /** Labels the page knows off chain (authority labels by address), merged over the record's. */
  labels?: Record<string, string>;
  /** Older runs: legal basis texts in the clear, by their plain SHA-256. */
  documents?: Record<string, string>;
  /** Court orders sealed to the guardians, by their commitment. */
  sealedDocuments?: Record<string, SealedDocument>;
  /** Court order texts published at the notice date, with their salts, by their commitment. */
  publishedDocuments?: Record<string, PublishedDocument>;
}

export type LegalState = "sealed" | "published" | "mismatch" | "early" | "legacy" | "unpublished" | "unapproved";

/** What the page may say about a legal basis at `now`: its text only once public, and whether it opens the commitment on chain. */
export function legalBasisState(commitment: string | null, text: string | null, salt: string | null, sealedFor: number[] | null, noticeAt: number | null, now: number, unapproved = false, sealedFormat = false): { state: LegalState | null; text: string | null } {
  if (!commitment) return { state: null, text: null };
  if (text !== null) {
    let matches = false;
    try {
      matches = salt !== null ? publishedOrderMatches(fromHex(commitment), text, fromHex(salt)) : toHex(sha256(new TextEncoder().encode(text))) === commitment;
    } catch {
      matches = false;
    }
    if (!matches) return { state: "mismatch", text };
    // In the clear before the notice date tips off the target, salted or under the plain SHA-256 of older runs.
    if (noticeAt !== null && now < noticeAt) return { state: "early", text };
    return { state: salt === null ? "legacy" : "published", text };
  }
  const sealed = (sealedFor?.length ?? 0) > 0;
  // A warrant never approved (rejected, expired): its text stays sealed, also after the notice date.
  if (unapproved && sealed) return { state: "unapproved", text: null };
  if (noticeAt !== null && now < noticeAt) return { state: "sealed", text: null };
  if (unapproved) return { state: null, text: null };
  return { state: sealed || sealedFormat ? "unpublished" : null, text: null };
}

function legalOf(w: NormWarrant | undefined, commitment: string | null, noticeAt: number | null, now: number, o: ViewOptions, unapproved: boolean, sealedFormat: boolean): { legalText: string | null; legalState: LegalState | null } {
  const pub = commitment ? o.publishedDocuments?.[commitment] : undefined;
  const legacy = commitment ? o.documents?.[commitment] : undefined;
  const text = w?.legalText ?? pub?.text ?? legacy ?? null;
  const salt = w?.legalText != null ? w.legalSalt : (pub?.salt ?? null);
  const sealed = commitment ? o.sealedDocuments?.[commitment] : undefined;
  const sealedFor = w?.legalSealedFor ?? (sealed ? Object.keys(sealed.boxes).map(Number).filter((x) => x >= 1) : null);
  const r = legalBasisState(commitment, text, salt, sealedFor, noticeAt, now, unapproved, sealedFormat || o.sealedDocuments !== undefined);
  return { legalText: r.text, legalState: r.state };
}

export function instanceView(r: InstanceRecord, o: ViewOptions): InstanceView {
  const s = normalize(r);
  const labels = { ...s.labels, ...(o.labels ?? {}) };
  const names: Names = { authority: (a) => (labels[a] ? `${labels[a]} (${shortHash(a)})` : `Authority ${shortHash(a)}`) };
  const events = eventsOf(r);
  const pin = r.wasmSha256 ? o.pins.find((p) => p.sha256 === r.wasmSha256) : undefined;
  const blamed = new Set(events.filter((e) => e.name === "pop_fault" || e.name === "pop_silent").map((e) => n(data(e).guardian)));

  const ceremony = events.filter((e) => warrantOf(e) === null).map((e) => step(e, names));
  const keySet = [...events].reverse().find((e) => e.name === "key_set");
  const keyEpoch = s.keyEpoch ?? (keySet ? topicId(keySet) : null);
  const confirmedBy = [...(s.confirmedBy.length ? s.confirmedBy : events.filter((e) => e.name === "dkg_confirmed" && keyEpoch !== null && topicId(e) === keyEpoch).map((e) => n(e.topics[1])!).filter((x) => x !== null))].sort((a, b) => a - b);

  const warrantIds = new Set<number>([...s.warrants.map((w) => w.id), ...events.map(warrantOf).filter((x): x is number => x !== null)]);
  const warrants: WarrantView[] = [...warrantIds]
    .sort((a, b) => a - b)
    .map((id) => {
      const w = s.warrants.find((x) => x.id === id);
      const evs = events.filter((e) => warrantOf(e) === id);
      const opened = evs.find((e) => e.name === "warrant_opened");
      const od = opened ? data(opened) : {};
      const approvals = w?.approvals ?? evs.filter((e) => e.name === "warrant_vote" && data(e).approve !== false).map((e) => n(data(e).guardian)!);
      const rejections = w?.rejections ?? evs.filter((e) => e.name === "warrant_vote" && data(e).approve === false).map((e) => n(data(e).guardian)!);
      const delivered = w?.delivered ?? evs.filter((e) => e.name === "delivery_committed").map((e) => n(data(e).guardian)!);
      const published = w?.published ?? evs.filter((e) => e.name === "delivery_published").map((e) => n(data(e).guardian)!);
      const violationEvents = evs.filter((e) => e.name === "scope_violation");
      const violations: ViolationView[] = (w?.violations.length ? w.violations.map((v) => ({ guardian: v.guardian, kind: v.kind as string, slot: v.slot })) : violationEvents.map((e) => ({ guardian: n(data(e).guardian) ?? 0, kind: enumName(data(e).kind) ?? "?", slot: n(data(e).slot) ?? 0 }))).map((v) => ({
        ...v,
        explanation: VIOLATION_TEXT[v.kind] ?? "",
        txHash: violationEvents.find((e) => n(data(e).guardian) === v.guardian && n(data(e).slot) === v.slot && enumName(data(e).kind) === v.kind)?.txHash ?? null,
      }));
      const lateEvent = evs.find((e) => e.name === "warrant_late");
      const lateFlaggedAt = w?.lateFlaggedAt ?? null;
      const state = w?.state ?? (rejections.length >= 2 ? "Rejected" : published.length > 0 && delivered.every((g) => published.includes(g)) ? "Published" : evs.some((e) => e.name === "scope_revealed") ? "Revealed" : lateEvent ? "Late" : delivered.length >= 2 ? "Delivered" : approvals.length >= 2 ? "Approved" : "Open");
      const revealed = evs.find((e) => e.name === "scope_revealed");
      const extensionEvents = evs.filter((e) => e.name === "notice_extended");
      const extensions = (w?.extensions ?? extensionEvents.map((e) => ({ previousNoticeAt: n(data(e).previous_notice_at) ?? 0, newNoticeAt: n(data(e).new_notice_at) ?? 0, approvers: list(data(e).approvers), orderHash: "", recordedAt: 0 }))).map((x) => ({
        from: x.previousNoticeAt,
        to: x.newNoticeAt,
        approvers: x.approvers,
        txHash: extensionEvents.find((e) => n(data(e).new_notice_at) === x.newNoticeAt)?.txHash ?? null,
      }));
      const authority = w?.authority ?? (typeof od.authority === "string" ? od.authority : null);
      const legalBasisHash = w?.legalBasisHash ?? (typeof od.legal_basis_hash === "string" ? od.legal_basis_hash : null);
      const rows: GuardianRow[] = [1, 2, 3].map((i) => ({
        index: i,
        vote: approvals.includes(i) ? "approved" : rejections.includes(i) ? "rejected" : null,
        delivered: delivered.includes(i),
        published: published.includes(i),
        violations: violations.filter((v) => v.guardian === i).map((v) => v.kind),
      }));
      const tone: Tone = violations.length > 0 ? "bad" : (TONE_OF_STATE[state] ?? "neutral");
      return {
        id,
        state,
        tone,
        authority,
        authorityLabel: authority ? (labels[authority] ?? null) : null,
        legalBasisHash,
        ...legalOf(w, legalBasisHash, w?.noticeAt ?? n(od.notice_at), r.readAt.ledgerTime, o, state === "Rejected" || state === "Expired", r.snapshot?.sealedOrders === true),
        scopeHash: w?.scopeHash ?? (typeof od.scope_hash === "string" ? od.scope_hash : null),
        openedAt: w?.openedAt ?? (opened ? Math.floor(Date.parse(opened.closedAt) / 1000) : null),
        expiresAt: w?.expiresAt ?? n(od.expires_at),
        noticeAt: w?.noticeAt ?? n(od.notice_at),
        originalNoticeAt: w?.originalNoticeAt ?? n(od.notice_at),
        lateAfter: w?.lateAfter ?? null,
        guardians: rows,
        openable: delivered.length >= 2,
        scopeItems: w?.scopeItems ?? (revealed ? n(data(revealed).items) : null),
        revealedAt: w?.revealedAt ?? (revealed ? Math.floor(Date.parse(revealed.closedAt) / 1000) : null),
        violations,
        checks: evs.filter((e) => e.name === "item_checked").map((e) => ({ guardian: n(data(e).guardian) ?? 0, slot: n(data(e).slot) ?? 0, valid: data(e).valid === true, txHash: e.txHash })),
        extensions,
        late: lateFlaggedAt !== null || lateEvent || state === "Late" ? { flaggedAt: lateFlaggedAt ?? (lateEvent ? Math.floor(Date.parse(lateEvent.closedAt) / 1000) : null), txHash: lateEvent?.txHash ?? null } : null,
        steps: evs.map((e) => step(e, names)),
      };
    });

  return {
    contract: r.contract,
    format: r.format,
    readAt: r.readAt,
    stateFrom: r.stateFrom ?? null,
    build: {
      name: pin?.name ?? null,
      commit: pin?.commit ?? null,
      sha256: r.wasmSha256,
      caveat: pin?.role === "gate" || pin?.role === "bench" ? `not a build for an instance (${pin.role === "gate" ? "the gate skeleton" : "a cost bench"})` : pin?.supersededBy ? supersededText(pin, o.pins) : null,
    },
    mode: r.mode,
    registry: s.registry,
    auditorId: s.auditorId,
    registryHoldsGroupKey: s.groupKey && s.registryKey !== undefined ? s.registryKey === s.groupKey : null,
    boundToThis: r.mode === "Bound" && r.boundTo !== undefined ? r.boundTo === r.contract : null,
    publicTrail: s.publicTrail,
    profileName: s.profileName,
    grace: s.grace,
    guardians: s.guardians.map((g) => ({ ...g, popBlamed: blamed.has(g.index) })),
    keyEpoch,
    confirmedBy,
    keySetTx: keySet?.txHash ?? null,
    generations: s.generations.slice(1).map((g, k) => {
      const before = s.generations[k]!.guardians.map((x) => x.address);
      const after = g.guardians.map((x) => x.address);
      return {
        generation: g.generation,
        reshare: g.reshare,
        dealers: g.dealers,
        left: before.filter((a) => !after.includes(a)),
        joined: after.filter((a) => !before.includes(a)),
        startedAt: g.startedAt,
        txHash: events.find((e) => e.name === "reshare_completed" && topicId(e) === g.reshare)?.txHash ?? null,
      };
    }),
    ceremony,
    warrants,
    liveUntilLedger: r.liveUntilLedger,
    gaps: [...r.gaps, ...(r.snapshot?.gaps ?? [])],
  };
}

/** The docket: every warrant of every instance, one line each, plus totals for the head of the page. */
export interface DocketLine {
  contract: string;
  instance: string;
  role: "reference" | "demo";
  warrant: WarrantView;
}

export function totals(views: { role: "reference" | "demo"; view: InstanceView }[]): { instances: number; warrants: number; violations: number; late: number; rejected: number } {
  const ws = views.flatMap((v) => v.view.warrants);
  return {
    instances: views.length,
    warrants: ws.length,
    violations: ws.reduce((a, w) => a + w.violations.length, 0),
    late: ws.filter((w) => w.late !== null).length,
    rejected: ws.filter((w) => w.state === "Rejected").length,
  };
}
