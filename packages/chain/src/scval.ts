/**
 * ScVal encodings of the Warrant contract types (INTERFACE.md section 2) and
 * the conversions from what `scValToNative` returns to the typed records of
 * types.ts.
 *
 * Rules (soroban `#[contracttype]`): a struct is a map with symbol keys sorted
 * by name; an enum without data is `vec[symbol]`; `Option::None` is void.
 */

import { Address, nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk";
import type { DeliveryItem, EventRef, ScopeItem } from "@warrant/core";

import type {
  Authority,
  Complaint,
  Config,
  Dealing,
  DeliveryRecord,
  DkgStatus,
  Extension,
  ExtensionRequest,
  ExtensionVote,
  GenerationInfo,
  GroupKey,
  GuardianInfo,
  KeyProof,
  ReshareDealingRecord,
  ReshareState,
  PopState,
  RevealedScope,
  Violation,
  Warrant,
  WarrantStatus,
} from "./types.js";

// ---------------------------------------------------------------- builders

export const bytesVal = (b: Uint8Array): xdr.ScVal => xdr.ScVal.scvBytes(Buffer.from(b));
export const u32Val = (n: number): xdr.ScVal => xdr.ScVal.scvU32(n);
export const u64Val = (n: number | bigint): xdr.ScVal => nativeToScVal(BigInt(n), { type: "u64" });
export const symVal = (s: string): xdr.ScVal => xdr.ScVal.scvSymbol(s);
export const boolVal = (b: boolean): xdr.ScVal => xdr.ScVal.scvBool(b);
export const addrVal = (a: string): xdr.ScVal => new Address(a).toScVal();
export const vecVal = (xs: xdr.ScVal[]): xdr.ScVal => xdr.ScVal.scvVec(xs);
export const unitEnumVal = (name: string): xdr.ScVal => vecVal([symVal(name)]);
export const voidVal = (): xdr.ScVal => xdr.ScVal.scvVoid();
export const optionVal = <T>(v: T | null | undefined, enc: (x: T) => xdr.ScVal): xdr.ScVal => (v === null || v === undefined ? voidVal() : enc(v));

/** A contracttype struct: map entries sorted by key. */
export function structVal(fields: Record<string, xdr.ScVal>): xdr.ScVal {
  return xdr.ScVal.scvMap(
    Object.keys(fields)
      .sort()
      .map((k) => new xdr.ScMapEntry({ key: symVal(k), val: fields[k]! })),
  );
}

export const eventRefVal = (ev: EventRef): xdr.ScVal => structVal({ tx_hash: bytesVal(ev.txHash), event_index: u32Val(ev.eventIndex) });
export const scopeVal = (items: readonly ScopeItem[]): xdr.ScVal => vecVal(items.map((it) => structVal({ event: eventRefVal(it.event), r_e: bytesVal(it.rE) })));
export const bundleVal = (items: readonly DeliveryItem[]): xdr.ScVal =>
  vecVal(
    items.map((it) =>
      structVal({ event: eventRefVal(it.event), r_e: bytesVal(it.rE), u: bytesVal(it.u), v: bytesVal(it.v), proof: bytesVal(it.proof) }),
    ),
  );

export interface GuardianCardValue {
  address: string;
  x25519: Uint8Array;
}
export const cardsVal = (cards: readonly GuardianCardValue[]): xdr.ScVal => vecVal(cards.map((c) => structVal({ address: addrVal(c.address), x25519: bytesVal(c.x25519) })));

export interface ProfileInput {
  name: string;
  minNotice: number;
  maxNotice: number;
  maxExtension: number;
  grace: number;
  /** @deprecated Ignored: the contract has no sunsets any more. */
  sunset?: "Forbidden" | "Optional" | "Required";
  publicTrail: boolean;
}
export const profileVal = (p: ProfileInput): xdr.ScVal =>
  structVal({
    name: symVal(p.name),
    min_notice: u64Val(p.minNotice),
    max_notice: u64Val(p.maxNotice),
    max_extension: u64Val(p.maxExtension),
    grace: u64Val(p.grace),
    public_trail: boolVal(p.publicTrail),
  });

/** Ledgers. Trail: the accountability record (published deliveries, warrants, the key); working: votes, envelopes before publication, DKG and proof rounds, renewed on use. */
export interface TtlInput {
  trail: number;
  working: number;
}
/** The contract's defaults: the trail at the network maximum, working data 30 days (518,400 ledgers). */
export const DEFAULT_TTL: TtlInput = { trail: 0xffffffff, working: 518_400 };
export interface InstanceOptionsInput {
  mode: "V080" | "Bound";
  ttl: TtlInput;
}
export const optionsVal = (o: InstanceOptionsInput): xdr.ScVal =>
  structVal({ mode: unitEnumVal(o.mode), ttl: structVal({ trail: u32Val(o.ttl.trail), working: u32Val(o.ttl.working) }) });

/**
 * @deprecated drand is no longer part of the contract (sunsets were removed);
 * QUICKNET is kept only for the doctor's reachability check.
 */
export interface DrandInput {
  chainHash: Uint8Array;
  genesis: number;
  period: number;
}
export const drandVal = (d: DrandInput): xdr.ScVal => structVal({ chain_hash: bytesVal(d.chainHash), genesis: u64Val(d.genesis), period: u64Val(d.period) });

/** @deprecated drand quicknet (period 3 s); the contract no longer stores it. */
export const QUICKNET: DrandInput = {
  chainHash: new Uint8Array(Buffer.from("52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971", "hex")),
  genesis: 1692803367,
  period: 3,
};

// ---------------------------------------------------------------- from scValToNative

type Native = Record<string, unknown>;

export const native = (v: xdr.ScVal): unknown => scValToNative(v);

const bytes = (v: unknown): Uint8Array => {
  if (v instanceof Uint8Array) return new Uint8Array(v);
  throw new Error(`expected bytes, got ${typeof v}`);
};
const num = (v: unknown): number => {
  if (typeof v === "number") return v;
  if (typeof v === "bigint") return Number(v);
  throw new Error(`expected a number, got ${typeof v}`);
};
const opt = <T>(v: unknown, f: (x: unknown) => T): T | null => (v === null || v === undefined ? null : f(v));
const nums = (v: unknown): number[] => (v as unknown[]).map(num);
/** A unit enum comes back as ["Name"]. */
const enumName = <T extends string>(v: unknown): T => {
  if (Array.isArray(v) && typeof v[0] === "string") return v[0] as T;
  if (typeof v === "string") return v as T;
  throw new Error(`expected an enum, got ${JSON.stringify(v)}`);
};
const obj = (v: unknown): Native => {
  if (v === null || typeof v !== "object") throw new Error("expected a struct");
  return v as Native;
};

export const toEventRef = (v: unknown): EventRef => {
  const o = obj(v);
  return { txHash: bytes(o.tx_hash), eventIndex: num(o.event_index) };
};

export const toScopeItem = (v: unknown): ScopeItem => {
  const o = obj(v);
  return { event: toEventRef(o.event), rE: bytes(o.r_e) };
};

export const toDeliveryItem = (v: unknown): DeliveryItem => {
  const o = obj(v);
  return { event: toEventRef(o.event), rE: bytes(o.r_e), u: bytes(o.u), v: bytes(o.v), proof: bytes(o.proof) };
};

/** The `generation` field of a record; builds without redistribution have none (generation 1). */
const generationOf = (o: Native): number => (o.generation === undefined ? 1 : num(o.generation));

export function toGuardians(v: unknown): GuardianInfo[] {
  return (v as unknown[]).map((g, i) => {
    const o = obj(g);
    return { index: i + 1, address: String(o.address), x25519: bytes(o.x25519), suspended: Boolean(o.suspended), suspendedIn: opt(o.suspended_in, num) };
  });
}

export function toConfig(v: unknown): Config {
  const o = obj(v);
  const p = obj(o.profile);
  const t = obj(o.ttl);
  return {
    registry: String(o.registry),
    auditorId: num(o.auditor_id),
    profile: {
      name: String(p.name),
      minNotice: num(p.min_notice),
      maxNotice: num(p.max_notice),
      maxExtension: num(p.max_extension),
      grace: num(p.grace),
      sunset: "Forbidden",
      publicTrail: Boolean(p.public_trail),
    },
    mode: enumName(o.mode),
    ttl: { trail: num(t.trail), working: num(t.working) },
  };
}

export function toDkgStatus(v: unknown): DkgStatus {
  const o = obj(v);
  return {
    epoch: num(o.epoch),
    phase: enumName(o.phase),
    posted: nums(o.posted),
    shared: nums(o.shared),
    confirmed: nums(o.confirmed),
    complaints: (o.complaints as unknown[]).map(toComplaint),
    disqualified: nums(o.disqualified),
    updatedAt: num(o.updated_at),
  };
}

export function toComplaint(v: unknown): Complaint {
  const o = obj(v);
  return { by: num(o.by), against: num(o.against), filedAt: num(o.filed_at), outcome: enumName(o.outcome), share: opt(o.share, bytes) };
}

export function toPopState(v: unknown): PopState {
  const o = obj(v);
  return {
    epoch: num(o.epoch),
    session: num(o.session),
    openedAt: num(o.opened_at),
    commitments: (o.commitments as unknown[]).map((c) => ({ guardian: num(obj(c).guardian), d: bytes(obj(c).d), e: bytes(obj(c).e) })),
    signers: nums(o.signers),
    r: opt(o.r, bytes),
    c: opt(o.c, bytes),
    responses: (o.responses as unknown[]).map((r) => ({ guardian: num(obj(r).guardian), s: bytes(obj(r).s) })),
    blamed: nums(o.blamed),
    faulted: o.faulted === undefined ? [] : nums(o.faulted),
    done: Boolean(o.done),
  };
}

export function toKeyProof(v: unknown): KeyProof {
  const o = obj(v);
  return { c: bytes(o.c), s: bytes(o.s), r: bytes(o.r) };
}

export function toDealing(v: unknown): Dealing {
  const o = obj(v);
  return {
    a0: bytes(o.a0),
    a1: bytes(o.a1),
    pok: bytes(o.pok),
    shares: (o.shares as unknown[]).map((s) => ({ to: num(obj(s).to), ciphertext: bytes(obj(s).ciphertext) })),
  };
}

export function toGroupKey(v: unknown): GroupKey {
  const o = obj(v);
  return { epoch: num(o.epoch), key: bytes(o.key), verification: (o.verification as unknown[]).map(bytes), inRegistry: Boolean(o.in_registry), rotated: Boolean(o.rotated) };
}

export function toAuthority(v: unknown): Authority {
  const o = obj(v);
  return { key: bytes(o.key), x25519: bytes(o.x25519), labelHash: bytes(o.label_hash), state: enumName(o.state), approvals: nums(o.approvals), generation: generationOf(o) };
}

export function toWarrant(v: unknown): Warrant {
  const o = obj(v);
  return {
    authority: String(o.authority),
    epoch: num(o.epoch),
    generation: generationOf(o),
    scopeHash: bytes(o.scope_hash),
    legalBasisHash: bytes(o.legal_basis_hash),
    openedAt: num(o.opened_at),
    expiresAt: num(o.expires_at),
    originalNoticeAt: num(o.original_notice_at),
    noticeAt: num(o.notice_at),
    sunsetAt: opt(o.sunset_at, num),
    approvals: nums(o.approvals),
    rejections: nums(o.rejections),
    decision: enumName(o.decision),
    delivered: nums(o.delivered),
    published: nums(o.published),
    revealedAt: opt(o.revealed_at, num),
    lateFlaggedAt: opt(o.late_flagged_at, num),
  };
}

export function toWarrantStatus(v: unknown): WarrantStatus {
  const o = obj(v);
  return {
    id: num(o.id),
    state: enumName(o.state),
    decision: enumName(o.decision),
    noticeAt: num(o.notice_at),
    lateAfter: opt(o.late_after, num),
    sunsetAt: opt(o.sunset_at, num),
    approvals: nums(o.approvals),
    rejections: nums(o.rejections),
    delivered: nums(o.delivered),
    published: nums(o.published),
    unpublished: nums(o.unpublished),
    extensions: num(o.extensions),
    violations: num(o.violations),
  };
}

export function toDelivery(v: unknown): DeliveryRecord {
  const o = obj(v);
  return { bundleHash: bytes(o.bundle_hash), envelope: bytes(o.envelope), deliveredAt: num(o.delivered_at) };
}

export function toRevealedScope(v: unknown): RevealedScope {
  const o = obj(v);
  return { items: (o.items as unknown[]).map(toScopeItem), salt: bytes(o.salt), revealedAt: num(o.revealed_at) };
}

export function toExtensionRequest(v: unknown): ExtensionRequest | null {
  if (v === null || v === undefined) return null;
  const o = obj(v);
  return { newNoticeAt: num(o.new_notice_at), orderHash: bytes(o.order_hash), requestedAt: num(o.requested_at) };
}

export function toExtensionVotes(v: unknown): ExtensionVote[] {
  return (v as unknown[]).map((x) => {
    const o = obj(x);
    return { guardian: num(o.guardian), newNoticeAt: num(o.new_notice_at), orderHash: bytes(o.order_hash), generation: generationOf(o) };
  });
}

export function toExtensions(v: unknown): Extension[] {
  return (v as unknown[]).map((x) => {
    const o = obj(x);
    return { orderHash: bytes(o.order_hash), previousNoticeAt: num(o.previous_notice_at), newNoticeAt: num(o.new_notice_at), approvers: nums(o.approvers), recordedAt: num(o.recorded_at), generation: generationOf(o) };
  });
}

export const toDeliveryItems = (v: unknown): DeliveryItem[] => (v as unknown[]).map(toDeliveryItem);

export function toViolations(v: unknown): Violation[] {
  return (v as unknown[]).map((x) => {
    const o = obj(x);
    return { guardian: num(o.guardian), kind: enumName(o.kind), event: toEventRef(o.event), slot: num(o.slot), recordedAt: num(o.recorded_at) };
  });
}

export function toGenerationInfo(v: unknown): GenerationInfo {
  const o = obj(v);
  return {
    generation: num(o.generation),
    guardians: toGuardians(o.guardians),
    verification: (o.verification as unknown[]).map(bytes),
    startedAt: num(o.started_at),
    endedAt: opt(o.ended_at, num),
    reshare: opt(o.reshare, num),
    dealers: nums(o.dealers),
  };
}

export function toReshareState(v: unknown): ReshareState {
  const o = obj(v);
  return {
    id: num(o.id),
    generation: num(o.generation),
    newGuardians: (o.new_guardians as unknown[]).map((c) => ({ address: String(obj(c).address), x25519: bytes(obj(c).x25519) })),
    phase: enumName(o.phase),
    approvals: nums(o.approvals),
    held: o.held === true,
    dealt: nums(o.dealt),
    dealers: nums(o.dealers),
    confirmed: nums(o.confirmed),
    proposedAt: num(o.proposed_at),
    updatedAt: num(o.updated_at),
    verification: o.verification === undefined ? [] : (o.verification as unknown[]).map(bytes),
  };
}

export function toReshareDealing(v: unknown): ReshareDealingRecord {
  const o = obj(v);
  return { b0: bytes(o.b0), b1: bytes(o.b1), shares: (o.shares as unknown[]).map((s) => ({ to: num(obj(s).to), ciphertext: bytes(obj(s).ciphertext) })) };
}
