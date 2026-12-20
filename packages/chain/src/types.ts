/**
 * The Warrant contract's types as the TypeScript commands see them
 * (contracts/warrant/INTERFACE.md, section 2), and the interface every client
 * of the contract implements: the testnet client (client.ts) and the
 * in-memory contract the offline tests use.
 */

import type { Executable } from "./executable.js";
import type { Keypair } from "@stellar/stellar-sdk";
import type { DeliveryItem, EventRef, ScopeItem } from "@warrant/core";
import type { Point, TransferEvent } from "@warrant/confidential-token-sdk";

export type { DeliveryItem, EventRef, ScopeItem };

export interface GuardianInfo {
  /** 1-based index, constructor order. */
  index: number;
  address: string;
  x25519: Uint8Array;
  suspended: boolean;
  suspendedIn: number | null;
}

export interface Profile {
  name: string;
  minNotice: number;
  maxNotice: number;
  maxExtension: number;
  grace: number;
  /**
   * @deprecated The contract has no sunsets any more (no drand time lock);
   * the decoder always reports "Forbidden". Kept so older readers compile.
   */
  sunset: "Forbidden" | "Optional" | "Required";
  publicTrail: boolean;
}

/** V080: the v0.8.0 registry (set_key, manager role). Bound: the #983 registry (bind_auditor, register_key with a proof of possession). */
export type RegistryMode = "V080" | "Bound";

/** Storage lifetimes in ledgers: the published trail, and working data renewed on use. */
export interface TtlConfig {
  trail: number;
  working: number;
}

export interface Config {
  registry: string;
  auditorId: number;
  profile: Profile;
  mode: RegistryMode;
  ttl: TtlConfig;
}

export type DkgPhase = "Collecting" | "Confirmed" | "Failed";

export interface DkgStatus {
  epoch: number;
  phase: DkgPhase;
  posted: number[];
  shared: number[];
  confirmed: number[];
  complaints: Complaint[];
  /** Dealers found at fault, or silent past the deadline: their commitments do not enter K. */
  disqualified: number[];
  /** Ledger time of the last change; dkg_timeout is open DKG_STEP_WINDOW seconds after it. */
  updatedAt: number;
}

/** Seconds a DKG may stand still before anyone may disqualify the silent guardians (contract: DKG_STEP_WINDOW). */
export const DKG_STEP_WINDOW = 86_400;

/** Seconds the accused dealer has to answer a complaint before anyone may decide it against it (contract: DKG_ANSWER_WINDOW). */
export const DKG_ANSWER_WINDOW = 86_400;

/** Seconds a proof-of-possession session may stand still before anyone may restart it (contract: POP_SESSION_TIMEOUT, from the moment the signer set was fixed). */
export const POP_SESSION_TIMEOUT = 3_600;

/** One complaint per (by, against) pair and epoch; the accused answers by revealing f_against(by). */
export interface Complaint {
  by: number;
  against: number;
  filedAt: number;
  /** ShareRevealed: the dealer revealed a share that matches its commitments; nobody is blamed. */
  outcome: "Open" | "DealerFault" | "ShareRevealed";
  /** The revealed share, 32 bytes, once answered. */
  share: Uint8Array | null;
}

/** The threshold proof-of-possession session of an epoch (bound mode). */
export interface PopState {
  epoch: number;
  session: number;
  openedAt: number;
  commitments: { guardian: number; d: Uint8Array; e: Uint8Array }[];
  signers: number[];
  r: Uint8Array | null;
  c: Uint8Array | null;
  responses: { guardian: number; s: Uint8Array }[];
  /** Guardians kept out of this session: those in `faulted`, and a signer that stayed silent in the session before while the other answered (never so many that fewer than two may commit). */
  blamed: number[];
  /** Guardians whose partial response failed in this epoch, on record for the rest of it (empty on builds before audit C1, which had no such field). */
  faulted: number[];
  done: boolean;
}

/** The aggregated proof the contract checked and handed to the #983 registry. */
export interface KeyProof {
  c: Uint8Array;
  s: Uint8Array;
  r: Uint8Array;
}

export interface EncryptedShare {
  to: number;
  ciphertext: Uint8Array;
}

export interface Dealing {
  a0: Uint8Array;
  a1: Uint8Array;
  pok: Uint8Array;
  shares: EncryptedShare[];
}

export interface GroupKey {
  epoch: number;
  key: Uint8Array;
  /** verification[i - 1] = K_i. */
  verification: Uint8Array[];
  inRegistry: boolean;
  rotated: boolean;
}

export interface Authority {
  key: Uint8Array;
  x25519: Uint8Array;
  labelHash: Uint8Array;
  state: "Pending" | "Active";
  approvals: number[];
  /** The generation of shares whose guardians gave `approvals` (1 for builds without redistribution). */
  generation: number;
}

/** One generation of shares of the same key K (generation 1 is the DKG's). */
export interface GenerationInfo {
  generation: number;
  /** Live for the current generation; as they ended for an earlier one. */
  guardians: GuardianInfo[];
  /** verification[i - 1] = K_i of this generation. */
  verification: Uint8Array[];
  startedAt: number;
  endedAt: number | null;
  /** The redistribution that made it (null for generation 1). */
  reshare: number | null;
  /** The old guardians whose dealings made it, sorted (empty for generation 1). */
  dealers: number[];
}

export type ResharePhase = "Voting" | "Dealing" | "Completed" | "Cancelled";

/** A redistribution of the shares of K to `newGuardians` (INTERFACE.md, propose_reshare). */
export interface ReshareState {
  id: number;
  /** The generation whose shares are redistributed. */
  generation: number;
  newGuardians: { address: string; x25519: Uint8Array }[];
  phase: ResharePhase;
  approvals: number[];
  /** A second approval, by another guardian, was held by a warrant with a delivery due: no cooldown for the proposer (absent or false: none, or an older build). */
  held?: boolean;
  dealt: number[];
  /** The dealer set D, fixed by the first confirmation (empty before). */
  dealers: number[];
  confirmed: number[];
  proposedAt: number;
  updatedAt: number;
  /** K'_1..K'_3 over D, computed by the first confirmation (empty before it). */
  verification: Uint8Array[];
}

/** What an old guardian posted: b0 = k_j·H (= K_j), b1 = c_j·H and the sealed subshares. */
export interface ReshareDealingRecord {
  b0: Uint8Array;
  b1: Uint8Array;
  shares: EncryptedShare[];
}

/** Seconds a redistribution may stand still before anyone may cancel it (contract: DKG_STEP_WINDOW). */
export const RESHARE_WINDOW = 86_400;
/** Seconds a guardian whose proposal was cancelled with one approval waits before proposing again (ReshareCooldown, 75). */
export const RESHARE_COOLDOWN = 7 * 86_400;

export type Decision = "Pending" | "Approved" | "Rejected";

export interface Warrant {
  authority: string;
  epoch: number;
  /** Generation of shares current at opening (1 for builds without redistribution): its guardian indices and K_i apply. */
  generation: number;
  scopeHash: Uint8Array;
  legalBasisHash: Uint8Array;
  openedAt: number;
  expiresAt: number;
  originalNoticeAt: number;
  noticeAt: number;
  /** @deprecated Always null: the contract has no sunsets any more. */
  sunsetAt: number | null;
  approvals: number[];
  rejections: number[];
  decision: Decision;
  delivered: number[];
  published: number[];
  revealedAt: number | null;
  lateFlaggedAt: number | null;
}

export type WarrantState = "Open" | "Approved" | "Delivered" | "Rejected" | "Expired" | "Late" | "Revealed" | "Published";

export interface WarrantStatus {
  id: number;
  state: WarrantState;
  decision: Decision;
  noticeAt: number;
  lateAfter: number | null;
  /** @deprecated Always null: the contract has no sunsets any more. */
  sunsetAt: number | null;
  approvals: number[];
  rejections: number[];
  delivered: number[];
  published: number[];
  unpublished: number[];
  extensions: number;
  violations: number;
}

export interface DeliveryRecord {
  bundleHash: Uint8Array;
  envelope: Uint8Array;
  deliveredAt: number;
}

export interface RevealedScope {
  items: ScopeItem[];
  salt: Uint8Array;
  revealedAt: number;
}

export interface Violation {
  guardian: number;
  kind: "OutOfScope" | "WrongPoint" | "BadProof";
  event: EventRef;
  slot: number;
  recordedAt: number;
}

/** The authority's pending request to move the notice date (INTERFACE.md, request_extension). */
export interface ExtensionRequest {
  newNoticeAt: number;
  orderHash: Uint8Array;
  requestedAt: number;
}

export interface ExtensionVote {
  guardian: number;
  newNoticeAt: number;
  orderHash: Uint8Array;
  /** Generation of shares at the vote (1 for builds without redistribution); a vote from an earlier set does not count. */
  generation: number;
}

/** An applied extension. */
export interface Extension {
  orderHash: Uint8Array;
  previousNoticeAt: number;
  newNoticeAt: number;
  /** Indices of the guardians of generation `generation`. */
  approvers: number[];
  recordedAt: number;
  /** The generation current when it was applied (1 for builds before redistribution). */
  generation: number;
}

export interface TxResult {
  hash: string;
  ledger: number;
  feeCharged: bigint;
  instructions: number;
}

export interface OpenWarrantArgs {
  scopeHash: Uint8Array;
  legalBasisHash: Uint8Array;
  envelope: Uint8Array;
  noticeAt: number;
  /** @deprecated Must be null: the contract has no sunsets any more; the client refuses anything else. */
  sunsetAt: number | null;
  expiresAt: number;
}

/** Reads and writes of one Warrant instance. Reads that the contract answers with "not found" return null. */
/** A transaction as the RPC returns it: its envelope (base64 XDR) and the ledger it entered. */
export interface SignedTx {
  envelope: string;
  ledger: number;
}

export interface WarrantApi {
  readonly contractId: string;
  /** Close time of the latest ledger: the clock the contract uses. */
  now(): Promise<number>;
  config(): Promise<Config>;
  guardians(): Promise<GuardianInfo[]>;
  epoch(): Promise<number>;
  dkgStatus(epoch: number): Promise<DkgStatus>;
  dealing(epoch: number, dealer: number): Promise<Dealing | null>;
  groupKey(): Promise<GroupKey | null>;
  authority(address: string): Promise<Authority | null>;
  warrantCount(): Promise<number>;
  warrant(id: number): Promise<Warrant | null>;
  envelope(id: number): Promise<Uint8Array>;
  status(id: number): Promise<WarrantStatus>;
  delivery(id: number, guardian: number): Promise<DeliveryRecord | null>;
  scope(id: number): Promise<RevealedScope | null>;
  violations(id: number): Promise<Violation[]>;
  /** The items a guardian's bundle published, or null when it is not published. */
  published(id: number, guardian: number): Promise<DeliveryItem[] | null>;
  extensionRequest(id: number): Promise<ExtensionRequest | null>;
  extensionVotes(id: number): Promise<ExtensionVote[]>;
  extensions(id: number): Promise<Extension[]>;
  /** Hash of the transaction that wrote the group key to the registry, if the client can find it. */
  keySetTx(): Promise<string | null>;
  /** What the instance runs, read from its ledger entry: only a plain Wasm hash pins the code (executable.ts). */
  executable(): Promise<Executable>;

  postDkg(signer: Keypair, epoch: number, a0: Uint8Array, a1: Uint8Array, pok: Uint8Array): Promise<TxResult>;
  postDkgShares(signer: Keypair, epoch: number, shares: EncryptedShare[]): Promise<TxResult>;
  confirmDkg(signer: Keypair, epoch: number): Promise<TxResult>;
  /** One complaint per pair and epoch; the accused must answer within a day. */
  complain(signer: Keypair, epoch: number, against: number): Promise<TxResult>;
  /** The accused reveals f_me(by); the contract checks it against the Feldman commitments: a mismatch disqualifies the dealer. */
  answerComplaint(signer: Keypair, epoch: number, by: number, share: Uint8Array): Promise<TxResult>;
  /**
   * The transaction that, as the RPC reports, filed complaint `by` against `against` in `epoch` (at `filedAt`, the
   * ledger's clock); null when it shows none. Nothing in it counts before isSignedComplaint checks the accuser's
   * signature: the RPC can make up the event and the envelope, not the signature.
   */
  complaintTx(epoch: number, by: number, against: number, filedAt: number): Promise<SignedTx | null>;
  /**
   * The transaction that, as the RPC reports, posted `dealer`'s round 1 (`post_dkg`) or round 2 (`post_dkg_shares`)
   * in `epoch`; null when it shows none. Nothing in it counts before signedDkgRound1 or signedDkgRound2 checks the
   * dealer's signature.
   */
  dkgRoundTx(round: 1 | 2, epoch: number, dealer: number): Promise<SignedTx | null>;
  /** Anyone, after the answer window: an unanswered complaint disqualifies the accused dealer. */
  resolveComplaint(signer: Keypair, epoch: number, by: number, against: number): Promise<TxResult>;
  /** Anyone, once the DKG stood still for DKG_STEP_WINDOW: disqualifies the guardians that did not take their step (or makes the key with two confirmations). */
  dkgTimeout(signer: Keypair, epoch: number): Promise<TxResult & { disqualified: number[] }>;
  proposeAuthority(signer: Keypair, key: Uint8Array, pop: Uint8Array, x25519: Uint8Array, labelHash: Uint8Array): Promise<TxResult>;
  approveAuthority(signer: Keypair, authority: string): Promise<TxResult>;
  openWarrant(signer: Keypair, args: OpenWarrantArgs): Promise<TxResult & { id: number }>;
  approve(signer: Keypair, id: number): Promise<TxResult>;
  reject(signer: Keypair, id: number): Promise<TxResult>;
  deliver(signer: Keypair, id: number, bundleHash: Uint8Array, envelope: Uint8Array): Promise<TxResult>;
  revealScope(signer: Keypair, id: number, items: ScopeItem[], salt: Uint8Array): Promise<TxResult>;
  publishDelivery(signer: Keypair, id: number, guardian: number, items: DeliveryItem[]): Promise<TxResult>;
  flagLate(signer: Keypair, id: number): Promise<TxResult>;
  /** Signed by the warrant's authority. */
  requestExtension(signer: Keypair, id: number, newNoticeAt: number, orderHash: Uint8Array): Promise<TxResult>;
  extend(signer: Keypair, id: number, newNoticeAt: number, orderHash: Uint8Array): Promise<TxResult>;
  /** Checks one published delivery proof on chain; `valid` is the contract's answer. */
  challengeItem(signer: Keypair, id: number, guardian: number, slot: number): Promise<TxResult & { valid: boolean }>;

  /** Bound mode: the proof-of-possession session of `epoch`, or null when there is none. */
  popState(epoch: number): Promise<PopState | null>;
  /** Bound mode: the aggregated proof the contract checked, or null before it exists. */
  popProof(epoch: number): Promise<KeyProof | null>;
  /** Round 1: the nonce commitments D = d·H and E = e·H for the open session. */
  popCommit(signer: Keypair, epoch: number, d: Uint8Array, e: Uint8Array): Promise<TxResult>;
  /** Round 2: the partial response; `accepted` is false when the contract found it wrong (the guardian is blamed). */
  popRespond(signer: Keypair, epoch: number, s: Uint8Array): Promise<TxResult & { accepted: boolean }>;
  /** Anyone, once a session stood still for POP_SESSION_TIMEOUT: a new session; a signer that stayed silent while the other answered sits out the next session. */
  popRestart(signer: Keypair, epoch: number): Promise<TxResult>;

  /** The current generation of shares: 0 before the key; a build without redistribution reports 1 once the key exists. */
  generation(): Promise<number>;
  /** Generation `g`, or null when there is none (a build without redistribution: none). */
  generationInfo(g: number): Promise<GenerationInfo | null>;
  /** The redistribution in progress, or null (also for a build without redistribution). */
  activeReshare(): Promise<ReshareState | null>;
  reshareState(id: number): Promise<ReshareState | null>;
  reshareDealing(id: number, dealer: number): Promise<ReshareDealingRecord | null>;
  /** When `address` left the guardian set, or null. */
  departedAt(address: string): Promise<number | null>;
  /** A current guardian proposes to redistribute the shares to `cards` (its approval counts). */
  proposeReshare(signer: Keypair, cards: { address: string; x25519: Uint8Array }[]): Promise<TxResult & { id: number }>;
  /** A second current guardian approves the redistribution. */
  /** `recorded` is false when a warrant with a delivery due held the approval: the proposal records only that (`held`). */
  /** `cards`: the proposal's cards as the guardian saw them; the vote sends their hash, and the contract refuses other cards (CardsMismatch). */
  voteReshare(signer: Keypair, id: number, cards: { address: string; x25519: Uint8Array }[]): Promise<TxResult & { recorded: boolean }>;
  /** A current guardian deals its share: b0 must be its K_j; one sealed subshare per new guardian. */
  postReshareDealing(signer: Keypair, id: number, b0: Uint8Array, b1: Uint8Array, shares: EncryptedShare[]): Promise<TxResult>;
  /** A new guardian confirms over the dealer set it used; the third confirmation starts the next generation. */
  /** `pok`: the new guardian's proof of possession of k'_i (48 bytes, `proveNewShare` over `reshareCtx`). */
  confirmReshare(signer: Keypair, id: number, dealers: number[], pok: Uint8Array): Promise<TxResult>;
  /** Anyone, once the redistribution stood still for RESHARE_WINDOW: it is cancelled. */
  reshareTimeout(signer: Keypair, id: number): Promise<TxResult>;
}

/** A confidential `transfer` event as read back from the token, with where it came from. */
export interface FoundTransfer {
  event: EventRef;
  ledger: number;
  transfer: TransferEvent;
  /** C_transfer from the transaction's arguments (the commitment the verifier accepted). */
  cTransfer: Point;
  /** Where it was read: the RPC (default), or the event archive for a transfer older than the RPC window. */
  source?: "rpc" | "archive";
}

/** Looks up transfer events of the instance's token on chain. */
export interface TransferLookup {
  /** The transfer event at (tx, event index), or null if there is none (or it aged out of the RPC window). */
  transferAt(event: EventRef): Promise<FoundTransfer | null>;
  /** Every transfer event of a transaction. */
  transfersOf(txHash: Uint8Array): Promise<FoundTransfer[]>;
}
