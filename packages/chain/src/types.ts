/**
 * The Warrant contract's types as the TypeScript commands see them
 * (contracts/warrant/INTERFACE.md, section 2), and the interface every client
 * of the contract implements: the testnet client (client.ts) and the
 * in-memory contract the offline tests use.
 */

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
  sunset: "Forbidden" | "Optional" | "Required";
  publicTrail: boolean;
}

export interface Config {
  registry: string;
  auditorId: number;
  profile: Profile;
}

export type DkgPhase = "Collecting" | "Confirmed" | "Failed";

export interface DkgStatus {
  epoch: number;
  phase: DkgPhase;
  posted: number[];
  shared: number[];
  confirmed: number[];
  complaints: { by: number; against: number }[];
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
}

export type Decision = "Pending" | "Approved" | "Rejected";

export interface Warrant {
  authority: string;
  epoch: number;
  scopeHash: Uint8Array;
  legalBasisHash: Uint8Array;
  openedAt: number;
  expiresAt: number;
  originalNoticeAt: number;
  noticeAt: number;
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
}

/** An applied extension. */
export interface Extension {
  orderHash: Uint8Array;
  previousNoticeAt: number;
  newNoticeAt: number;
  approvers: number[];
  recordedAt: number;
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
  sunsetAt: number | null;
  expiresAt: number;
}

/** Reads and writes of one Warrant instance. Reads that the contract answers with "not found" return null. */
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

  postDkg(signer: Keypair, epoch: number, a0: Uint8Array, a1: Uint8Array, pok: Uint8Array): Promise<TxResult>;
  postDkgShares(signer: Keypair, epoch: number, shares: EncryptedShare[]): Promise<TxResult>;
  confirmDkg(signer: Keypair, epoch: number): Promise<TxResult>;
  complain(signer: Keypair, epoch: number, against: number): Promise<TxResult>;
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
}

/** A confidential `transfer` event as read back from the token, with where it came from. */
export interface FoundTransfer {
  event: EventRef;
  ledger: number;
  transfer: TransferEvent;
  /** C_transfer from the transaction's arguments (the commitment the verifier accepted). */
  cTransfer: Point;
}

/** Looks up transfer events of the instance's token on chain. */
export interface TransferLookup {
  /** The transfer event at (tx, event index), or null if there is none (or it aged out of the RPC window). */
  transferAt(event: EventRef): Promise<FoundTransfer | null>;
  /** Every transfer event of a transaction. */
  transfersOf(txHash: Uint8Array): Promise<FoundTransfer[]>;
}
