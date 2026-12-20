/**
 * A snapshot: everything public about one Warrant instance, read from the
 * chain at one moment, as plain JSON (hex strings, no bigint). The verifier
 * and the report work on snapshots only, so the same checks run on live
 * data (collect.ts) and on recorded data (fixtures/demo, --offline).
 */

import type { Authority, Dealing, DeliveryItem, DkgStatus, EventRef, GroupKey, GuardianInfo, Profile, RevealedScope, ScopeItem, TokenWiring, Violation, Warrant, WarrantStatus } from "@warrant/chain";
import { fromHex, toHex, type TransferEventJson } from "@warrant/core";

export const SNAPSHOT_VERSION = 1;

export interface EventRefJson {
  txHash: string;
  eventIndex: number;
}

export interface ScopeItemJson {
  event: EventRefJson;
  rE: string;
}

export interface DeliveryItemJson extends ScopeItemJson {
  u: string;
  v: string;
  proof: string;
}

export interface GuardianJson {
  index: number;
  address: string;
  x25519: string;
  suspended: boolean;
  suspendedIn: number | null;
  label?: string;
}

export interface DealingJson {
  dealer: number;
  a0: string;
  a1: string;
  pok: string;
  shares: number;
}

export interface DkgEpochJson extends DkgStatus {
  dealings: DealingJson[];
}

export interface GroupKeyJson {
  epoch: number;
  key: string;
  verification: string[];
  inRegistry: boolean;
  rotated: boolean;
}

export interface AuthorityJson {
  address: string;
  key: string;
  x25519: string;
  labelHash: string;
  state: "Pending" | "Active";
  approvals: number[];
  label?: string;
}

export interface WarrantRecordJson extends Omit<Warrant, "scopeHash" | "legalBasisHash" | "generation"> {
  scopeHash: string;
  legalBasisHash: string;
  /** Generation of shares it was opened in (absent in snapshots of builds without redistribution: 1). */
  generation?: number;
}

/** One generation of shares of K (generation_info). */
export interface GenerationJson {
  generation: number;
  guardians: GuardianJson[];
  verification: string[];
  startedAt: number;
  endedAt: number | null;
  reshare: number | null;
  dealers: number[];
}

/** A dealing of a redistribution: b0 = k_j·H (must be K_j), b1 = c_j·H, and how many sealed subshares. */
export interface ReshareDealingJson {
  dealer: number;
  b0: string;
  b1: string;
  shares: number;
}

/** A redistribution of the shares (reshare_state) with the dealings posted for it. */
export interface ReshareJson {
  id: number;
  generation: number;
  newGuardians: { address: string; x25519: string }[];
  phase: "Voting" | "Dealing" | "Completed" | "Cancelled";
  approvals: number[];
  dealt: number[];
  dealers: number[];
  confirmed: number[];
  proposedAt: number;
  updatedAt: number;
  dealings: ReshareDealingJson[];
}

export interface DeliveryJson {
  guardian: number;
  bundleHash: string;
  envelope: string;
  deliveredAt: number;
}

export interface RevealedScopeJson {
  items: ScopeItemJson[];
  salt: string;
  revealedAt: number;
}

export interface PublishedJson {
  guardian: number;
  items: DeliveryItemJson[];
}

export interface ViolationJson {
  guardian: number;
  /** BadProof exists only in the contract with challenge_item (gaps branch). */
  kind: "OutOfScope" | "WrongPoint" | "BadProof";
  event: EventRefJson;
  slot: number;
  recordedAt: number;
}

export interface ExtensionJson {
  orderHash: string;
  previousNoticeAt: number;
  newNoticeAt: number;
  approvers: number[];
  recordedAt: number;
  /** The order text, once public (with its salt; without one, an older run that kept it in the clear). */
  orderText?: string;
  orderSalt?: string;
  /** The guardians with a sealed copy of the order in the instance file. */
  orderSealedFor?: number[];
}

export interface WarrantJson {
  id: number;
  warrant: WarrantRecordJson;
  status: WarrantStatus;
  deliveries: DeliveryJson[];
  scope: RevealedScopeJson | null;
  published: PublishedJson[];
  violations: ViolationJson[];
  extensions: ExtensionJson[];
  /**
   * The legal basis text, once public: published at the notice date with
   * `legalSalt`, or (older runs, no salt) kept in the clear under its plain
   * SHA-256. Before the notice date only `legalSealedFor` is known.
   */
  legalText?: string;
  /** The salt (hex) that, with legalText, opens the commitment legal_basis_hash. */
  legalSalt?: string;
  /** The guardians with a sealed copy of the legal basis in the instance file. */
  legalSealedFor?: number[];
}

/** A confidential transfer event with the commitments of its transaction. */
export interface TransferJson {
  event: EventRefJson;
  ledger: number;
  transfer: TransferEventJson;
  /** C_transfer from the transaction's arguments. */
  cTransfer: string;
  /** The sender's new spendable commitment from the transaction's arguments. */
  cSpendNew?: string;
  /** What the demo calls it ("transfer 1: Alice to Bob, 25 XLM"). */
  label?: string;
}

/** A contract event of the instance, as the RPC returned it. */
export interface EventJson {
  name: string;
  txHash: string;
  ledger: number;
  closedAt: string;
  /** Topics after the name, as JSON (bytes in hex). */
  topics: unknown[];
  data: unknown;
}

/** A transaction that touched the instance (or the demo's stack), with what it cost. */
export interface TxJson {
  hash: string;
  ledger: number;
  closedAt?: string;
  /** Function called, or the operation ("upload wasm", "create contract"). */
  fn: string;
  source: string;
  feeCharged: string;
  instructions?: number;
  /** Who ran it in the demo ("guardian 1", "authority", "issuer"). */
  who?: string;
  label?: string;
}

export interface Snapshot {
  /** The instance file seals its order texts (it has the sealedDocuments map): an authorized order with no sealed copy and no published text is then a warning. */
  sealedOrders?: boolean;
  version: number;
  network: "testnet";
  takenAt: string;
  ledger: number;
  /** Close time of `ledger` (Unix seconds): the contract's clock. */
  ledgerTime: number;
  contract: string;
  deployedLedger?: number;
  deployTx?: string;
  wasmSha256?: string;
  /** Set when no ledger entry was read (the in-memory contract): wasmSha256 is what the instance file says was deployed, not what the instance runs. */
  wasmFrom?: "instance-file";
  /** Set when the instance's executable is not a plain Wasm hash: what it is, in words (a CAP-85 external reference, say). */
  executable?: string;
  /** The registry and the auditor id registryKey was read under: the contract's config() (registryFrom "config"); older snapshots took them from the instance file. */
  registry: string;
  auditorId: number;
  /** "config": registry and auditorId are the contract's own config(), read with the rest of the snapshot. Absent in snapshots taken before that comparison. */
  registryFrom?: "config";
  /**
   * What the instance file named, compared with the chain: a registry or an auditor id that differs from config(),
   * or a guardian at another address or with another X25519 key (hex), is a failure. Absent with --contract alone.
   */
  named?: { registry?: string; auditorId?: number; guardians?: { index: number; address: string; x25519: string }[]; previousGuardians?: { index: number; address: string; x25519: string }[] };
  /** The confidential token the transfers were read from; "" when none was named (--contract without --token), and then no R_e counts as checked. */
  token: string;
  /**
   * What that token is wired to, read on the network (its code, its registry, its verifier: chain/token-rules.ts
   * judges it against the pins). Absent in snapshots taken before Dec 20, 2026 and from readers that do not read
   * it: the token is then not confirmed, and no R_e of it counts as checked.
   */
  tokenWiring?: TokenWiring;
  /** The ledger tokenWiring was read at, when it is not this snapshot's (a reading added to an older recording). */
  tokenWiringLedger?: number;
  /** Why tokenWiring could not be read. */
  tokenWiringError?: string;
  profile: Profile;
  guardians: GuardianJson[];
  epoch: number;
  dkg: DkgEpochJson[];
  groupKey: GroupKeyJson | null;
  /** Generations of shares of K, oldest first (absent for builds without redistribution). */
  generations?: GenerationJson[];
  /** Redistributions proposed so far, with their dealings (absent for builds without redistribution). */
  reshares?: ReshareJson[];
  /** When each departed guardian left (address to Unix seconds). */
  departed?: Record<string, number>;
  /** registry.get_key(auditor_id), or null when the id has no key. */
  registryKey: string | null;
  authorities: AuthorityJson[];
  warrants: WarrantJson[];
  transfers: TransferJson[];
  events: EventJson[];
  txs: TxJson[];
  /** Names of known accounts (address to name: the issuer, the authority's label), for the report. */
  labels?: Record<string, string>;
  /** What could not be read (for example events older than the RPC window). */
  gaps: string[];
}

// ---------------------------------------------------------------- conversions

export const hex = (b: Uint8Array): string => toHex(b);
export const unhex = (h: string): Uint8Array => fromHex(h);

export const eventRefJson = (e: EventRef): EventRefJson => ({ txHash: hex(e.txHash), eventIndex: e.eventIndex });
export const eventRefOf = (e: EventRefJson): EventRef => ({ txHash: unhex(e.txHash), eventIndex: e.eventIndex });
export const eventKey = (e: EventRefJson): string => `${e.txHash}#${e.eventIndex}`;

export const scopeItemJson = (s: ScopeItem): ScopeItemJson => ({ event: eventRefJson(s.event), rE: hex(s.rE) });
export const scopeItemOf = (s: ScopeItemJson): ScopeItem => ({ event: eventRefOf(s.event), rE: unhex(s.rE) });

export const deliveryItemJson = (d: DeliveryItem): DeliveryItemJson => ({ event: eventRefJson(d.event), rE: hex(d.rE), u: hex(d.u), v: hex(d.v), proof: hex(d.proof) });
export const deliveryItemOf = (d: DeliveryItemJson): DeliveryItem => ({ event: eventRefOf(d.event), rE: unhex(d.rE), u: unhex(d.u), v: unhex(d.v), proof: unhex(d.proof) });

export const guardianJson = (g: GuardianInfo, label?: string): GuardianJson => ({
  index: g.index,
  address: g.address,
  x25519: hex(g.x25519),
  suspended: g.suspended,
  suspendedIn: g.suspendedIn,
  ...(label ? { label } : {}),
});

export const dealingJson = (dealer: number, d: Dealing): DealingJson => ({ dealer, a0: hex(d.a0), a1: hex(d.a1), pok: hex(d.pok), shares: d.shares.length });

export const groupKeyJson = (g: GroupKey): GroupKeyJson => ({ epoch: g.epoch, key: hex(g.key), verification: g.verification.map(hex), inRegistry: g.inRegistry, rotated: g.rotated });

export const authorityJson = (address: string, a: Authority, label?: string): AuthorityJson => ({
  address,
  key: hex(a.key),
  x25519: hex(a.x25519),
  labelHash: hex(a.labelHash),
  state: a.state,
  approvals: [...a.approvals],
  ...(label ? { label } : {}),
});

export const warrantRecordJson = (w: Warrant): WarrantRecordJson => ({ ...w, scopeHash: hex(w.scopeHash), legalBasisHash: hex(w.legalBasisHash) });

export const revealedScopeJson = (s: RevealedScope): RevealedScopeJson => ({ items: s.items.map(scopeItemJson), salt: hex(s.salt), revealedAt: s.revealedAt });

export const violationJson = (v: Violation): ViolationJson => ({ guardian: v.guardian, kind: v.kind, event: eventRefJson(v.event), slot: v.slot, recordedAt: v.recordedAt });

/** JSON with bigint written as decimal strings and Uint8Array as hex. */
export function toJsonText(value: unknown): string {
  return `${JSON.stringify(value, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v instanceof Uint8Array ? hex(v) : v), 2)}\n`;
}

export function parseSnapshot(text: string, source = "snapshot"): Snapshot {
  const s = JSON.parse(text) as Snapshot;
  if (s.version !== SNAPSHOT_VERSION) throw new Error(`${source}: snapshot version ${String(s.version)}, expected ${SNAPSHOT_VERSION}`);
  if (s.network !== "testnet") throw new Error(`${source}: not a testnet snapshot`);
  return s;
}
