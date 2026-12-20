/**
 * TEST SUPPORT. An in-memory Warrant contract that follows INTERFACE.md
 * (checks in the documented order for the paths the commands use), and
 * synthetic confidential transfers encrypted to a given auditor key. The
 * offline tests run guardians, the authority and the operator against it.
 * With `{ mode: "Bound" }` it plays an instance bound to the #983 registry:
 * the third confirmation opens the threshold proof of possession, and K goes
 * to the registry (an in-memory map) only with the aggregated proof.
 * Redistributions of the shares (propose_reshare to reshare_timeout) follow
 * the contract: generations, b0 == K_j, the dealer set D and K'_i over D.
 * Nothing in src/ imports this file.
 */

import { randomBytes } from "node:crypto";

import { Account, Address, Contract, Keypair, MuxedAccount, Operation, SorobanDataBuilder, StrKey, TransactionBuilder, hash, xdr } from "@stellar/stellar-sdk";
import {
  AUTHORITY_POP_DOMAIN,
  H,
  IDENTITY,
  N,
  authorityCtx,
  be32,
  bundleHash,
  concat,
  deliveryCtx,
  deliveryProofFromBytes,
  dkgCtx,
  instanceCtx,
  modN,
  mul,
  networkId,
  reshareCardsHash,
  reshareCtx,
  reshareVerification,
  verifyNewShare,
  pointFromBytes,
  pointToBytes,
  proofFromBytes,
  scopeHash,
  secureScalar,
  toHex,
  verifyDelivery,
  verifyPok,
  verifySchnorr,
  type DeliveryItem,
  type EventRef,
  type Point,
  type ScopeItem,
  bytesToBigInt,
  groupCommitment,
  possessionChallenge,
  scalarToBytes,
  signerSet,
  verifyKeyPossession,
  verifyPopPartial,
  type PopCommitment,
  type PopBinding,
  type PopSessionContext,
} from "@warrant/core";
import { DOMAIN, commit, frMod, poseidonWithDomain, spongeSqueeze2, spongeSqueeze3, type TransferEvent } from "@warrant/confidential-token-sdk";

import { ContractError } from "../src/errors.js";
import type { Executable } from "../src/executable.js";
import { TESTNET } from "../src/network.js";
import { cap71, withAddressPreimage } from "../src/xdr-cap71.js";
import { addrVal, bytesVal, structVal, u32Val, vecVal } from "../src/scval.js";
import { DKG_ANSWER_WINDOW, DKG_STEP_WINDOW, POP_SESSION_TIMEOUT, RESHARE_COOLDOWN } from "../src/types.js";
import type {
  Authority,
  Complaint,
  Config,
  Dealing,
  DeliveryRecord,
  DkgStatus,
  EncryptedShare,
  Extension,
  ExtensionRequest,
  ExtensionVote,
  FoundTransfer,
  GenerationInfo,
  GroupKey,
  GuardianInfo,
  KeyProof,
  OpenWarrantArgs,
  PopState,
  Profile,
  RegistryMode,
  ReshareDealingRecord,
  ReshareState,
  RevealedScope,
  SignedTx,
  TransferLookup,
  TxResult,
  Violation,
  Warrant,
  WarrantApi,
  WarrantStatus,
} from "../src/types.js";

const fail = (code: number, method: string): never => {
  throw new ContractError(code, method);
};
const hex = (b: Uint8Array) => toHex(b);
const eq = (a: Uint8Array, b: Uint8Array) => hex(a) === hex(b);

/**
 * sunset "Optional" emulates an instance of an older wasm (phase 2 pins on
 * testnet) that still accepted a sunset, so the guardian's refusal of such
 * warrants stays tested. The current contract has no sunset at all.
 */
export const FAST_PROFILE: Profile = { name: "transparency", minNotice: 60, maxNotice: 90 * 86400, maxExtension: 30 * 86400, grace: 60, sunset: "Optional", publicTrail: true };


type DkgRec = { phase: DkgStatus["phase"]; dealings: Map<number, Dealing>; shared: Set<number>; confirmed: Set<number>; complaints: Complaint[]; disqualified: number[]; updatedAt: number };

/** X25519 u-coordinates of small order, top bit cleared (as the contract refuses them). */
const LOW_ORDER_X25519 = new Set([
  "00".repeat(32),
  "01" + "00".repeat(31),
  "e0eb7a7c3b41b8ae1656e3faf19fc46ada098deb9c32b1fd866205165f49b800",
  "5f9c95bca3508c24b1d0b1559c83ef5b04445cc4581c8e86d8224eddd09f1157",
  "ec" + "ff".repeat(30) + "7f",
  "ed" + "ff".repeat(30) + "7f",
  "ee" + "ff".repeat(30) + "7f",
]);
export function lowOrderX25519(key: Uint8Array): boolean {
  const b = new Uint8Array(key);
  b[31] = b[31]! & 0x7f;
  return LOW_ORDER_X25519.has(hex(b));
}

interface WarrantRec extends Warrant {
  envelope: Uint8Array;
  deliveries: Map<number, DeliveryRecord>;
  revealed: RevealedScope | null;
  violations: Violation[];
  items: Map<number, DeliveryItem[]>;
  request: ExtensionRequest | null;
  votes: ExtensionVote[];
  extensions: Extension[];
}

/**
 * The base64 envelope of a transaction that calls `method` on `contractId`, sent by `signer` (or by `source`)
 * and signed by `signer` for the testnet (or `passphrase`): what the RPC returns for a real call, and what a
 * lying one can make with a key it holds.
 */
export function signedInvocation(
  signer: Keypair,
  contractId: string,
  method: string,
  args: xdr.ScVal[],
  o: { passphrase?: string; source?: string; muxedId?: string; via?: string; auth?: AuthOptions; footprint?: xdr.LedgerKey[] } = {},
): string {
  const passphrase = o.passphrase ?? TESTNET.passphrase;
  // `via`: the call made from inside another contract (its `relay`), the entry rooted at this contract's call.
  const op = o.via
    ? Operation.invokeContractFunction({ contract: o.via, function: "relay", args: [xdr.ScVal.scvSymbol(method), xdr.ScVal.scvVec(args)], auth: o.auth ? [authEntry(contractId, method, args, passphrase, o.auth)] : [] })
    : o.auth
      ? Operation.invokeContractFunction({ contract: contractId, function: method, args, auth: [authEntry(contractId, method, args, passphrase, o.auth)] })
      : new Contract(contractId).call(method, ...args);
  // `muxedId`: the source written as a muxed account (M..., SEP-23) of the same key.
  const account = new Account(o.source ?? signer.publicKey(), "1");
  const b = new TransactionBuilder(o.muxedId ? (new MuxedAccount(account, o.muxedId) as unknown as Account) : account, { fee: "100", networkPassphrase: passphrase }).addOperation(op).setTimeout(0);
  if (o.footprint) b.setSorobanData(new SorobanDataBuilder().setReadOnly(o.footprint).build());
  const tx = b.build();
  tx.sign(signer);
  return tx.toEnvelope().toXDR("base64");
}

/**
 * An authorization entry with address credentials, as a guardian that sends its call through another account
 * signs it (stellar-base's authorizeEntry: an ed25519 signature over the HashIdPreimage of a Soroban
 * authorization, in a vec of {public_key, signature}), as ADDRESS credentials or as CAP-71's ADDRESS_V2 or
 * ADDRESS_WITH_DELEGATES (`kind`). The other fields forge one: `signer` signs for `by`, another network, another
 * contract or other arguments in the invocation, an `expiration` before the ledger, the `preimage` of the other kind.
 */
export interface AuthOptions {
  by: Keypair;
  kind?: "address" | "address_v2" | "address_with_delegates";
  preimage?: "address" | "with_address";
  signer?: Keypair;
  expiration?: number;
  passphrase?: string;
  contract?: string;
  args?: xdr.ScVal[];
}

function authEntry(contractId: string, method: string, args: xdr.ScVal[], passphrase: string, a: AuthOptions): xdr.SorobanAuthorizationEntry {
  const invocation = new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({ contractAddress: Address.fromString(a.contract ?? contractId).toScAddress(), functionName: method, args: a.args ?? args }),
    ),
    subInvocations: [],
  });
  const nonce = xdr.Int64.fromString(BigInt.asIntN(64, BigInt(`0x${randomBytes(8).toString("hex")}`)).toString());
  const expiration = a.expiration ?? 1_000_000;
  const kind = a.kind ?? "address";
  const networkId = hash(Buffer.from(a.passphrase ?? passphrase));
  const address = Address.fromString(a.by.publicKey()).toScAddress();
  const unsigned = new xdr.SorobanAddressCredentials({ address, nonce, signatureExpirationLedger: expiration, signature: xdr.ScVal.scvVoid() });
  const preimage =
    (a.preimage ?? (kind === "address" ? "address" : "with_address")) === "address"
      ? xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(new xdr.HashIdPreimageSorobanAuthorization({ networkId, nonce, signatureExpirationLedger: expiration, invocation })).toXDR()
      : withAddressPreimage(networkId, unsigned, invocation);
  const signer = a.signer ?? a.by;
  const sig = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("public_key"), val: xdr.ScVal.scvBytes(signer.rawPublicKey()) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("signature"), val: xdr.ScVal.scvBytes(signer.sign(hash(preimage))) }),
  ]);
  const signed = new xdr.SorobanAddressCredentials({ address, nonce, signatureExpirationLedger: expiration, signature: xdr.ScVal.scvVec([sig]) });
  const { WithDelegates } = cap71();
  const C = xdr.SorobanCredentials as unknown as Record<string, (v: unknown) => xdr.SorobanCredentials>;
  const credentials =
    kind === "address"
      ? xdr.SorobanCredentials.sorobanCredentialsAddress(signed)
      : kind === "address_v2"
        ? C["sorobanCredentialsAddressV2"]!(signed)
        : C["sorobanCredentialsAddressWithDelegates"]!(new WithDelegates({ addressCredentials: signed, delegates: [] }));
  return new xdr.SorobanAuthorizationEntry({ credentials, rootInvocation: invocation });
}

export class MemoryWarrant implements WarrantApi {
  readonly contractId: string;
  clock = 1_800_000_000;
  /** Registry key written by the third confirmation (auditor id -> key). */
  readonly registry = new Map<number, Uint8Array>();
  readonly auditorId: number;
  readonly txs: { method: string; by: string; hash: string }[] = [];
  private readonly g: GuardianInfo[];
  private curEpoch = 1;
  private readonly dkg = new Map<number, DkgRec>();
  private gk: GroupKey | null = null;
  private keyTx: string | null = null;
  /** The signed envelope of each complaint filed here, by "epoch:by:against". */
  private readonly complaintTxs = new Map<string, SignedTx>();
  /** The key that posted each dealing, by "epoch:dealer" (dkgRoundTx). */
  private readonly dealers = new Map<string, Keypair>();
  private readonly authorities = new Map<string, Authority>();
  private readonly warrants: WarrantRec[] = [];
  private readonly instance: Uint8Array;
  readonly mode: RegistryMode;
  /** The binding factors of the build this instance plays (RFC 9591 by default; "v1" for warrant-phase3 and warrant-phase4). */
  readonly popBinding: PopBinding;
  /** The registry's contract id (a strkey: the proof of possession binds it). */
  readonly registryId: string;
  /** Bound mode: false plays a registry that has not bound this contract yet (register_key fails, the key stays pending). */
  registryAccepts = true;
  private readonly pops = new Map<number, PopState>();
  private readonly popProofs = new Map<number, KeyProof>();
  private readonly usedNonces = new Set<string>();
  private curGeneration = 0;
  private readonly generations = new Map<number, GenerationInfo>();
  private readonly reshares: ReshareState[] = [];
  private readonly reshareDealings = new Map<string, ReshareDealingRecord>();
  private activeId: number | null = null;
  private readonly departed = new Map<string, number>();
  /** Until when each address may not propose a redistribution again. */
  private readonly cooldown = new Map<string, number>();
  /** Addresses suspended by a violation, with the warrant: a suspension follows the address. */
  private readonly suspensions = new Map<string, number>();
  /** Optional hook run at the start of pop_commit, before the state is read (tests of races). */
  beforePopCommit: (() => Promise<void>) | null = null;

  constructor(
    cards: { address: string; x25519: Uint8Array }[],
    readonly profile: Profile = FAST_PROFILE,
    auditorId = 0,
    opts: { mode?: RegistryMode; popBinding?: PopBinding } = {},
  ) {
    if (cards.length !== 3) throw new Error("3 cards");
    if (cards.some((c) => lowOrderX25519(c.x25519))) fail(13, "__constructor");
    this.contractId = StrKey.encodeContract(randomBytes(32));
    this.registryId = StrKey.encodeContract(randomBytes(32));
    this.mode = opts.mode ?? "V080";
    this.popBinding = opts.popBinding ?? "rfc9591";
    this.auditorId = auditorId;
    this.g = cards.map((c, i) => ({ index: i + 1, address: c.address, x25519: c.x25519, suspended: false, suspendedIn: null }));
    this.instance = instanceCtx(networkId(TESTNET.passphrase), this.contractId);
    this.newEpoch(1);
  }

  private newEpoch(e: number): void {
    this.curEpoch = e;
    this.dkg.set(e, { phase: "Collecting", dealings: new Map(), shared: new Set(), confirmed: new Set(), complaints: [], disqualified: [], updatedAt: this.clock });
  }

  private tx(method: string, by: string): TxResult {
    const hash = hex(new Uint8Array(randomBytes(32)));
    this.txs.push({ method, by, hash });
    return { hash, ledger: this.txs.length, feeCharged: 100n, instructions: 1_000_000 };
  }

/** A current guardian, not suspended (the contract's acting_guardian). */
  private acting(address: string, method: string): number {
    const i = this.guardianIndex(address, method);
    this.notSuspended(i, method);
    return i;
  }

  /** Guardians and K_i of generation `g` (live for the current one). */
  private genGuardians(g: number): GuardianInfo[] {
    if (g >= 1 && g === this.curGeneration) return this.g;
    return (this.generations.get(g) ?? fail(63, "generation_info")).guardians;
  }
  private genVerification(g: number): Uint8Array[] {
    return (this.generations.get(g) ?? fail(63, "generation_info")).verification;
  }
  private votingGeneration(): number {
    return Math.max(this.curGeneration, 1);
  }

  /** Suspends the guardian that held `guardian` in generation `g`, if its address is still a guardian. */
  private suspendFrom(g: number, guardian: number, id: number): void {
    const who = this.genGuardians(g)[guardian - 1]!.address;
    const now = this.g.find((x) => x.address === who);
    if (now) this.suspend(now.index, id);
    else if (!this.suspensions.has(who)) this.suspensions.set(who, id);
  }

  /** Approved, not expired, delivered by fewer than two guardians, with a delivery due from an approver not suspended (an undecided warrant does not block). */
  private pending(w: WarrantRec): boolean {
    if (this.clock > w.expiresAt) return false;
    if (w.decision !== "Approved") return false;
    if (w.delivered.length >= 2) return false;
    const gs = this.genGuardians(w.generation);
    return w.approvals.some((g) => !w.delivered.includes(g) && !gs[g - 1]!.suspended);
  }

  /** New warrants and warrant votes wait while an approved redistribution runs (ReshareActive); a proposal with one approval holds nothing. */
  private noReshare(method: string): void {
    if (this.activeId !== null && this.reshares[this.activeId - 1]!.phase === "Dealing") fail(64, method);
  }

  private guardianIndex(address: string, method: string): number {
    const g = this.g.find((x) => x.address === address);
    return g ? g.index : fail(1, method);
  }

  private notSuspended(i: number, method: string): void {
    if (this.g[i - 1]!.suspended) fail(22, method);
  }

  /** Votes of guardians not suspended: a vote cast before a suspension no longer counts. */
  private counted(votes: number[]): number {
    return votes.filter((i) => !this.g[i - 1]!.suspended).length;
  }

  private rec(id: number, method: string): WarrantRec {
    return this.warrants[id - 1] ?? fail(6, method);
  }

  // ------------------------------------------------------------ reads

  async now(): Promise<number> {
    return this.clock;
  }
  /** The computer's clock in a simulation: the same simulated time as the ledger (the guardian command reads it in place of the system clock; the network client has no such method). */
  localNow(): number {
    return this.clock;
  }
  async config(): Promise<Config> {
    return { registry: this.registryId, auditorId: this.auditorId, profile: this.profile, mode: this.mode, ttl: { trail: 0xffffffff, working: 518_400 } };
  }
  async guardians(): Promise<GuardianInfo[]> {
    return this.g.map((x) => ({ ...x }));
  }
  async epoch(): Promise<number> {
    return this.curEpoch;
  }
  async dkgStatus(epoch: number): Promise<DkgStatus> {
    const d = this.dkg.get(epoch) ?? fail(14, "dkg_status");
    return {
      epoch,
      phase: d.phase,
      posted: [...d.dealings.keys()].sort(),
      shared: [...d.shared].sort(),
      confirmed: [...d.confirmed].sort(),
      complaints: structuredClone(d.complaints),
      disqualified: [...d.disqualified],
      updatedAt: d.updatedAt,
    };
  }
  async dealing(epoch: number, dealer: number): Promise<Dealing | null> {
    return this.dkg.get(epoch)?.dealings.get(dealer) ?? null;
  }
  async groupKey(): Promise<GroupKey | null> {
    return this.gk;
  }
  async keySetTx(): Promise<string | null> {
    return this.keyTx;
  }
  /** The wasm hash the in-memory instance reports (tests set it; null by default: no ledger entry is read). */
  wasm: string | null = null;
  /** What the instance runs instead, when a test sets it (a CAP-85 external reference, say). */
  exe: Executable | null = null;
  async executable(): Promise<Executable> {
    return this.exe ?? (this.wasm !== null ? { kind: "wasm", sha256: this.wasm } : { kind: "not-read" });
  }
  async authority(address: string): Promise<Authority | null> {
    const a = this.authorities.get(address);
    return a ? { ...a, approvals: [...a.approvals] } : null;
  }
  async warrantCount(): Promise<number> {
    return this.warrants.length;
  }
  async warrant(id: number): Promise<Warrant | null> {
    const w = this.warrants[id - 1];
    if (!w) return null;
    const { envelope: _e, deliveries: _d, revealed: _r, violations: _v, items: _i, request: _q, votes: _o, extensions: _x, ...pub } = w;
    return structuredClone(pub);
  }
  async envelope(id: number): Promise<Uint8Array> {
    return this.rec(id, "envelope").envelope;
  }
  async status(id: number): Promise<WarrantStatus> {
    const w = this.rec(id, "status");
    const now = this.clock;
    const unpublished = w.delivered.filter((i) => !w.published.includes(i));
    let state: WarrantStatus["state"];
    if (w.decision === "Rejected") state = "Rejected";
    else if (w.decision === "Pending") state = now > w.expiresAt ? "Expired" : "Open";
    else if (w.revealed) state = w.delivered.length > 0 && unpublished.length === 0 ? "Published" : "Revealed";
    else if (this.profile.publicTrail && now > w.noticeAt + this.profile.grace) state = "Late";
    else state = w.delivered.length >= 2 ? "Delivered" : "Approved";
    return {
      id,
      state,
      decision: w.decision,
      noticeAt: w.noticeAt,
      lateAfter: this.profile.publicTrail ? w.noticeAt + this.profile.grace : null,
      sunsetAt: w.sunsetAt,
      approvals: [...w.approvals],
      rejections: [...w.rejections],
      delivered: [...w.delivered],
      published: [...w.published],
      unpublished,
      extensions: w.extensions.length,
      violations: w.violations.length,
    };
  }
  async delivery(id: number, guardian: number): Promise<DeliveryRecord | null> {
    return this.rec(id, "delivery").deliveries.get(guardian) ?? null;
  }
  async scope(id: number): Promise<RevealedScope | null> {
    return this.rec(id, "scope").revealed;
  }
  async violations(id: number): Promise<Violation[]> {
    return [...this.rec(id, "violations").violations];
  }
  async published(id: number, guardian: number): Promise<DeliveryItem[] | null> {
    return structuredClone(this.rec(id, "published").items.get(guardian) ?? null);
  }
  async extensionRequest(id: number): Promise<ExtensionRequest | null> {
    return structuredClone(this.rec(id, "extension_request").request);
  }
  async extensionVotes(id: number): Promise<ExtensionVote[]> {
    return structuredClone(this.rec(id, "extension_votes").votes);
  }
  async extensions(id: number): Promise<Extension[]> {
    return structuredClone(this.rec(id, "extensions").extensions);
  }

  // ------------------------------------------------------------ DKG

  /** Optional hook run between the read of the DKG state and the write of a confirmation (tests of races). */
  beforeConfirm: (() => void) | null = null;

  async postDkg(signer: Keypair, epoch: number, a0: Uint8Array, a1: Uint8Array, pok: Uint8Array): Promise<TxResult> {
    const m = "post_dkg";
    const i = this.guardianIndex(signer.publicKey(), m);
    const d = this.collecting(epoch, m);
    if (d.dealings.has(i)) fail(2, m);
    if (d.disqualified.includes(i)) fail(57, m);
    let A0: Point;
    try {
      A0 = pointFromBytes(a0);
      A0.assertValidity();
      pointFromBytes(a1).assertValidity();
    } catch {
      return fail(4, m);
    }
    if (!verifyPok(proofFromBytes(pok), A0, concat(dkgCtx(this.instance, epoch), be32(i)))) fail(11, m);
    d.dealings.set(i, { a0, a1, pok, shares: [] });
    this.dealers.set(`${epoch}:${i}`, signer);
    d.updatedAt = this.clock;
    return this.tx(m, signer.publicKey());
  }

  /**
   * A dealer's round as its signed transaction: signed, when asked, with the key that posted it, over the round as
   * this contract holds it now. A test that changes a stored dealing plays a dealer that posted that (a lying RPC
   * is a proxy over this contract instead).
   */
  async dkgRoundTx(round: 1 | 2, epoch: number, dealer: number): Promise<SignedTx | null> {
    const rec = this.dkg.get(epoch);
    const d = rec?.dealings.get(dealer);
    const k = this.dealers.get(`${epoch}:${dealer}`);
    if (!rec || !d || !k || (round === 2 && !rec.shared.has(dealer))) return null;
    const who = addrVal(k.publicKey());
    const envelope =
      round === 1
        ? signedInvocation(k, this.contractId, "post_dkg", [u32Val(epoch), who, bytesVal(d.a0), bytesVal(d.a1), bytesVal(d.pok)])
        : signedInvocation(k, this.contractId, "post_dkg_shares", [u32Val(epoch), who, vecVal(d.shares.map((s) => structVal({ to: u32Val(s.to), ciphertext: bytesVal(s.ciphertext) })))]);
    return { envelope, ledger: this.txs.length };
  }

  async postDkgShares(signer: Keypair, epoch: number, shares: EncryptedShare[]): Promise<TxResult> {
    const m = "post_dkg_shares";
    const i = this.guardianIndex(signer.publicKey(), m);
    const d = this.collecting(epoch, m);
    if (d.disqualified.includes(i)) fail(57, m);
    const mine = d.dealings.get(i) ?? fail(16, m);
    if (d.shared.has(i)) fail(2, m);
    const tos = shares.map((s) => s.to);
    if (shares.length < 2 || new Set(tos).size !== tos.length || tos.some((t) => t < 1 || t > 3)) fail(18, m);
    mine.shares = shares.map((s) => ({ to: s.to, ciphertext: new Uint8Array(s.ciphertext) }));
    d.shared.add(i);
    d.updatedAt = this.clock;
    return this.tx(m, signer.publicKey());
  }

  /** Guardians not disqualified and not in `done`. */
  private missing(d: DkgRec, done: { has(j: number): boolean }): number[] {
    return [1, 2, 3].filter((j) => !d.disqualified.includes(j) && !done.has(j));
  }

  /**
   * As the contract's `one_guardian_holds_k`: guardian m holds its own polynomial and f_j(m) from every
   * dealer, so a share f_j(i) revealed in answer to a complaint by i != m gives it a_j0; when that holds for
   * every qualified dealer j != m, m alone holds k.
   */
  private oneGuardianHoldsK(d: DkgRec): boolean {
    const qualified = [1, 2, 3].filter((j) => !d.disqualified.includes(j));
    return [1, 2, 3].some((m) => qualified.filter((j) => j !== m).every((j) => d.complaints.some((c) => c.against === j && c.by !== m && c.outcome === "ShareRevealed")));
  }

  private completeDkg(d: DkgRec, epoch: number, txHash: string): void {
    if (this.oneGuardianHoldsK(d)) {
      // As the contract: such a key is not made; the epoch fails and the next one starts.
      d.phase = "Failed";
      this.newEpoch(epoch + 1);
      return;
    }
    d.phase = "Confirmed";
    const ds = [1, 2, 3].filter((j) => !d.disqualified.includes(j)).map((j) => d.dealings.get(j)!);
    const K = ds.reduce((acc, x) => acc.add(pointFromBytes(x.a0)), IDENTITY);
    const S1 = ds.reduce((acc, x) => acc.add(pointFromBytes(x.a1)), IDENTITY);
    const verification = [1, 2, 3].map((k) => pointToBytes(K.add(mul(BigInt(k), S1))));
    if (this.mode === "Bound") {
      // As the contract: K is stored and session 1 of the proof of possession opens; the registry waits for the proof.
      this.gk = { epoch, key: pointToBytes(K), verification, inRegistry: false, rotated: false };
      this.startGeneration(verification);
      this.openPopSession(epoch, 1, [], []);
      return;
    }
    const rotated = this.registry.has(this.auditorId);
    this.startGeneration(verification);
    this.registry.set(this.auditorId, pointToBytes(K));
    this.gk = { epoch, key: pointToBytes(K), verification, inRegistry: true, rotated };
    this.keyTx = txHash;
  }

  /** Generation 1 starts with the key (as complete_dkg does, in both modes). */
  private startGeneration(verification: Uint8Array[]): void {
    this.curGeneration = 1;
    this.generations.set(1, { generation: 1, guardians: [], verification, startedAt: this.clock, endedAt: null, reshare: null, dealers: [] });
  }

  // ------------------------------------------------------------ proof of possession (bound mode)

  /** As the contract: keeps out the faulted guardians and the signers silent in the session before, never so many that fewer than two may commit. */
  private openPopSession(epoch: number, session: number, faulted: number[], silent: number[]): void {
    let blamed = [...faulted, ...silent.filter((g) => !faulted.includes(g))];
    if (3 - blamed.length < 2) blamed = [...faulted];
    if (3 - blamed.length < 2) blamed = [];
    this.pops.set(epoch, { epoch, session, openedAt: this.clock, commitments: [], signers: [], r: null, c: null, responses: [], blamed, faulted: [...faulted], done: false });
  }

  private popOpen(epoch: number, m: string): PopState {
    if (this.mode !== "Bound") fail(49, m);
    const ps = this.pops.get(epoch) ?? fail(50, m);
    if (ps.done) fail(50, m);
    return ps;
  }

  private popCtx(epoch: number, session: number): PopSessionContext {
    return { instance: this.instance, epoch, session, registry: this.registryId, auditorId: this.auditorId, key: pointFromBytes(this.gk!.key), binding: this.popBinding };
  }

  private popSet(ps: PopState): [PopCommitment, PopCommitment] {
    return signerSet(ps.commitments.map((c) => ({ guardian: c.guardian, D: pointFromBytes(c.d), E: pointFromBytes(c.e) })));
  }

  async popState(epoch: number): Promise<PopState | null> {
    const ps = this.pops.get(epoch);
    return ps ? structuredClone(ps) : null;
  }

  async popProof(epoch: number): Promise<KeyProof | null> {
    const p = this.popProofs.get(epoch);
    return p ? structuredClone(p) : null;
  }

  async popCommit(signer: Keypair, epoch: number, d: Uint8Array, e: Uint8Array): Promise<TxResult> {
    const m = "pop_commit";
    await this.beforePopCommit?.();
    const i = this.guardianIndex(signer.publicKey(), m);
    this.notSuspended(i, m);
    const ps = this.popOpen(epoch, m);
    if (ps.blamed.includes(i)) fail(53, m);
    if (ps.signers.length > 0) fail(50, m);
    if (ps.commitments.some((c) => c.guardian === i)) fail(51, m);
    try {
      pointFromBytes(d).assertValidity();
      pointFromBytes(e).assertValidity();
    } catch {
      return fail(4, m);
    }
    if (eq(d, e)) fail(4, m);
    if (this.usedNonces.has(hex(d)) || this.usedNonces.has(hex(e))) fail(52, m);
    this.usedNonces.add(hex(d));
    this.usedNonces.add(hex(e));
    ps.commitments.push({ guardian: i, d: new Uint8Array(d), e: new Uint8Array(e) });
    if (ps.commitments.length === 2) {
      const set = this.popSet(ps);
      const R = groupCommitment(this.popCtx(epoch, ps.session), set);
      ps.signers = [set[0].guardian, set[1].guardian];
      ps.r = pointToBytes(R);
      ps.c = possessionChallenge(this.registryId, this.auditorId, pointFromBytes(this.gk!.key), R);
      ps.openedAt = this.clock;
    }
    return this.tx(m, signer.publicKey());
  }

  async popRespond(signer: Keypair, epoch: number, s: Uint8Array): Promise<TxResult & { accepted: boolean }> {
    const m = "pop_respond";
    const i = this.guardianIndex(signer.publicKey(), m);
    this.notSuspended(i, m);
    const ps = this.popOpen(epoch, m);
    if (!ps.signers.includes(i) || ps.responses.some((r) => r.guardian === i)) fail(51, m);
    const t = this.tx(m, signer.publicKey());
    const Ki = pointFromBytes(this.gk!.verification[i - 1]!);
    if (!verifyPopPartial(this.popCtx(epoch, ps.session), i, bytesToBigInt(s), Ki, this.popSet(ps))) {
      this.openPopSession(epoch, ps.session + 1, ps.faulted.includes(i) ? ps.faulted : [...ps.faulted, i], []);
      return { ...t, accepted: false };
    }
    ps.responses.push({ guardian: i, s: new Uint8Array(s) });
    if (ps.responses.length === 2) {
      const agg = modN(bytesToBigInt(ps.responses[0]!.s) + bytesToBigInt(ps.responses[1]!.s));
      const K = pointFromBytes(this.gk!.key);
      if (!verifyKeyPossession(this.registryId, this.auditorId, K, ps.c!, agg)) fail(11, m);
      ps.done = true;
      this.popProofs.set(epoch, { c: ps.c!, s: scalarToBytes(agg), r: ps.r! });
      if (this.registryAccepts) {
        const rotated = this.registry.has(this.auditorId);
        this.registry.set(this.auditorId, this.gk!.key);
        this.gk = { ...this.gk!, inRegistry: true, rotated };
        this.keyTx = t.hash;
      }
    }
    return { ...t, accepted: true };
  }

  async popRestart(signer: Keypair, epoch: number): Promise<TxResult> {
    const m = "pop_restart";
    const ps = this.popOpen(epoch, m);
    if (this.clock <= ps.openedAt + POP_SESSION_TIMEOUT) fail(54, m);
    const silent = ps.responses.length > 0 ? ps.signers.filter((g) => !ps.responses.some((r) => r.guardian === g)) : [];
    const t = this.tx(m, signer.publicKey());
    this.openPopSession(epoch, ps.session + 1, ps.faulted, silent);
    return t;
  }

  async confirmDkg(signer: Keypair, epoch: number): Promise<TxResult> {
    const m = "confirm_dkg";
    const i = this.guardianIndex(signer.publicKey(), m);
    this.beforeConfirm?.();
    const d = this.collecting(epoch, m);
    if (this.missing(d, d.dealings).length > 0 || this.missing(d, d.shared).length > 0) fail(3, m);
    if (d.confirmed.has(i)) fail(17, m);
    if (d.complaints.some((c) => c.outcome === "Open")) fail(48, m);
    d.confirmed.add(i);
    d.updatedAt = this.clock;
    const t = this.tx(m, signer.publicKey());
    if (this.missing(d, d.confirmed).length === 0) this.completeDkg(d, epoch, t.hash);
    return t;
  }

  private collecting(epoch: number, m: string): DkgRec {
    if (epoch !== this.curEpoch) fail(14, m);
    const d = this.dkg.get(epoch)!;
    if (d.phase !== "Collecting") fail(15, m);
    return d;
  }

  async complain(signer: Keypair, epoch: number, against: number): Promise<TxResult> {
    const m = "complain";
    const i = this.guardianIndex(signer.publicKey(), m);
    const d = this.collecting(epoch, m);
    if (against < 1 || against > 3 || against === i) fail(1, m);
    if (!d.shared.has(against)) fail(3, m);
    if (d.confirmed.has(i)) fail(17, m);
    if (d.complaints.some((c) => c.by === i && c.against === against)) fail(45, m);
    d.complaints.push({ by: i, against, filedAt: this.clock, outcome: "Open", share: null });
    d.updatedAt = this.clock;
    const sent = this.tx(m, signer.publicKey());
    this.complaintTxs.set(`${epoch}:${i}:${against}`, { envelope: signedInvocation(signer, this.contractId, m, [u32Val(epoch), addrVal(signer.publicKey()), u32Val(against)]), ledger: sent.ledger });
    return sent;
  }

  async complaintTx(epoch: number, by: number, against: number): Promise<SignedTx | null> {
    return this.complaintTxs.get(`${epoch}:${by}:${against}`) ?? null;
  }

  private disqualify(d: DkgRec, j: number, epoch: number): void {
    if (d.phase !== "Collecting" || d.disqualified.includes(j)) return;
    d.disqualified.push(j);
    d.confirmed.clear();
    if (3 - d.disqualified.length < 2) {
      d.phase = "Failed";
      this.newEpoch(epoch + 1);
    }
  }

  private decide(d: DkgRec, c: Complaint, outcome: Complaint["outcome"], share: Uint8Array | null, epoch: number): void {
    c.outcome = outcome;
    c.share = share;
    if (outcome === "DealerFault") this.disqualify(d, c.against, epoch);
    d.updatedAt = this.clock;
  }

  async answerComplaint(signer: Keypair, epoch: number, by: number, share: Uint8Array): Promise<TxResult> {
    const m = "answer_complaint";
    const against = this.guardianIndex(signer.publicKey(), m);
    const d = this.collecting(epoch, m);
    const c = d.complaints.find((x) => x.by === by && x.against === against && x.outcome === "Open") ?? fail(46, m);
    const dl = d.dealings.get(against)!;
    const x = share.reduce((acc, b) => (acc << 8n) | BigInt(b), 0n);
    const ok = x < N && mul(x, H).equals(pointFromBytes(dl.a0).add(mul(BigInt(by), pointFromBytes(dl.a1))));
    this.decide(d, c, ok ? "ShareRevealed" : "DealerFault", new Uint8Array(share), epoch);
    return this.tx(m, signer.publicKey());
  }

  async resolveComplaint(signer: Keypair, epoch: number, by: number, against: number): Promise<TxResult> {
    const m = "resolve_complaint";
    const d = this.collecting(epoch, m);
    const c = d.complaints.find((x) => x.by === by && x.against === against && x.outcome === "Open") ?? fail(46, m);
    if (this.clock <= c.filedAt + DKG_ANSWER_WINDOW) fail(47, m);
    this.decide(d, c, "DealerFault", null, epoch);
    return this.tx(m, signer.publicKey());
  }

  async dkgTimeout(signer: Keypair, epoch: number): Promise<TxResult & { disqualified: number[] }> {
    const m = "dkg_timeout";
    const d = this.collecting(epoch, m);
    if (this.clock <= d.updatedAt + DKG_STEP_WINDOW) fail(56, m);
    if (d.complaints.some((c) => c.outcome === "Open")) fail(48, m);
    const t = this.tx(m, signer.publicKey());
    let silent = this.missing(d, d.dealings);
    if (silent.length === 0) silent = this.missing(d, d.shared);
    if (silent.length === 0) {
      if (d.confirmed.size >= 2) this.completeDkg(d, epoch, t.hash);
      else silent = this.missing(d, d.confirmed);
    }
    // As the contract: every silent guardian at once, so the record does not depend on their order.
    if (silent.length > 0 && d.phase === "Collecting") {
      for (const j of silent) if (!d.disqualified.includes(j)) d.disqualified.push(j);
      d.confirmed.clear();
      if (3 - d.disqualified.length < 2) {
        d.phase = "Failed";
        this.newEpoch(epoch + 1);
      }
    }
    d.updatedAt = this.clock;
    return { ...t, disqualified: silent };
  }

  // ------------------------------------------------------------ authorities and warrants

  async proposeAuthority(signer: Keypair, key: Uint8Array, pop: Uint8Array, x25519: Uint8Array, labelHash: Uint8Array): Promise<TxResult> {
    const m = "propose_authority";
    const addr = signer.publicKey();
    if (this.authorities.has(addr)) fail(20, m);
    let A: Point;
    try {
      A = pointFromBytes(key);
      A.assertValidity();
    } catch {
      return fail(4, m);
    }
    if (!verifySchnorr(AUTHORITY_POP_DOMAIN, proofFromBytes(pop), A, authorityCtx(this.instance, addr))) fail(11, m);
    if (lowOrderX25519(x25519)) fail(58, m);
    this.authorities.set(addr, { key, x25519, labelHash, state: "Pending", approvals: [], generation: this.votingGeneration() });
    return this.tx(m, addr);
  }

  async approveAuthority(signer: Keypair, authority: string): Promise<TxResult> {
    const m = "approve_authority";
    const i = this.guardianIndex(signer.publicKey(), m);
    this.notSuspended(i, m);
    const a = this.authorities.get(authority) ?? fail(19, m);
    if (a.state === "Active") fail(39, m);
    if (a.generation !== this.votingGeneration()) {
      a.approvals = [];
      a.generation = this.votingGeneration();
    }
    if (a.approvals.includes(i)) fail(7, m);
    a.approvals.push(i);
    if (this.counted(a.approvals) >= 2) a.state = "Active";
    return this.tx(m, signer.publicKey());
  }

  async openWarrant(signer: Keypair, a: OpenWarrantArgs): Promise<TxResult & { id: number }> {
    const m = "open_warrant";
    const addr = signer.publicKey();
    if (!this.authorities.has(addr)) fail(19, m);
    if (!this.gk || !this.gk.inRegistry) fail(5, m);
    this.noReshare(m);
    if (a.envelope.length > 16384) fail(36, m);
    const now = this.clock;
    const notice = a.noticeAt - now;
    if (!(now < a.expiresAt && a.expiresAt <= a.noticeAt) || notice < this.profile.minNotice || notice > this.profile.maxNotice) fail(23, m);
    // Legacy instances only (see FAST_PROFILE); the current contract has no sunset argument.
    if (a.sunsetAt !== null && (this.profile.sunset === "Forbidden" || a.sunsetAt < a.noticeAt)) fail(23, m);
    this.warrants.push({
      authority: addr,
      epoch: this.gk!.epoch,
      generation: this.curGeneration,
      scopeHash: a.scopeHash,
      legalBasisHash: a.legalBasisHash,
      openedAt: now,
      expiresAt: a.expiresAt,
      originalNoticeAt: a.noticeAt,
      noticeAt: a.noticeAt,
      sunsetAt: a.sunsetAt,
      approvals: [],
      rejections: [],
      decision: "Pending",
      delivered: [],
      published: [],
      revealedAt: null,
      lateFlaggedAt: null,
      envelope: a.envelope,
      deliveries: new Map(),
      revealed: null,
      violations: [],
      items: new Map(),
      request: null,
      votes: [],
      extensions: [],
    });
    return { ...this.tx(m, addr), id: this.warrants.length };
  }

  private vote(signer: Keypair, id: number, approve: boolean): TxResult {
    const m = approve ? "approve" : "reject";
    const i = this.guardianIndex(signer.publicKey(), m);
    this.notSuspended(i, m);
    const w = this.rec(id, m);
    this.noReshare(m);
    if (w.generation !== this.curGeneration) fail(74, m);
    // As the contract: a guardian may also join an approved warrant that two guardians have not delivered yet.
    const joining = approve && w.decision === "Approved";
    if (w.decision !== "Pending" && !joining) fail(25, m);
    if (this.clock > w.expiresAt) fail(24, m);
    if (w.approvals.includes(i) || w.rejections.includes(i)) fail(7, m);
    if (approve) {
      const a = this.authorities.get(w.authority)!;
      if (a.state !== "Active" && !(a.generation === this.votingGeneration() && a.approvals.includes(i))) fail(21, m);
      w.approvals.push(i);
      if (!joining && this.counted(w.approvals) >= 2) w.decision = "Approved";
    } else {
      w.rejections.push(i);
      if (this.counted(w.rejections) >= 2) w.decision = "Rejected";
    }
    return this.tx(m, signer.publicKey());
  }

  async approve(signer: Keypair, id: number): Promise<TxResult> {
    return this.vote(signer, id, true);
  }
  async reject(signer: Keypair, id: number): Promise<TxResult> {
    return this.vote(signer, id, false);
  }

  async deliver(signer: Keypair, id: number, bundle: Uint8Array, envelope: Uint8Array): Promise<TxResult> {
    const m = "deliver";
    const i = this.guardianIndex(signer.publicKey(), m);
    this.notSuspended(i, m);
    const w = this.rec(id, m);
    if (w.decision !== "Approved") fail(8, m);
    if (w.generation !== this.curGeneration) fail(74, m);
    if (!w.approvals.includes(i)) fail(9, m);
    if (w.delivered.includes(i)) fail(10, m);
    if (this.clock > w.expiresAt) fail(24, m);
    if (envelope.length > 16384) fail(36, m);
    w.delivered.push(i);
    w.deliveries.set(i, { bundleHash: bundle, envelope, deliveredAt: this.clock });
    return this.tx(m, signer.publicKey());
  }

  async revealScope(signer: Keypair, id: number, items: ScopeItem[], salt: Uint8Array): Promise<TxResult> {
    const m = "reveal_scope";
    if (!this.profile.publicTrail) fail(35, m);
    const w = this.rec(id, m);
    if (w.revealed) fail(28, m);
    if (this.clock < w.noticeAt) fail(26, m);
    if (items.length > 8) fail(30, m);
    if (!eq(scopeHash(items, salt), w.scopeHash)) fail(29, m);
    w.revealed = { items: structuredClone(items), salt, revealedAt: this.clock };
    w.revealedAt = this.clock;
    return this.tx(m, signer.publicKey());
  }

  async publishDelivery(signer: Keypair, id: number, guardian: number, items: DeliveryItem[]): Promise<TxResult> {
    const m = "publish_delivery";
    if (!this.profile.publicTrail) fail(35, m);
    const w = this.rec(id, m);
    if (!w.revealed) fail(31, m);
    const d = w.deliveries.get(guardian) ?? fail(32, m);
    if (w.published.includes(guardian)) fail(33, m);
    // MAX_BUNDLE_ITEMS: what a 16 KB envelope carries; a larger bundle than any scope is checked item by item.
    if (items.length > 53) fail(30, m);
    if (!eq(bundleHash(id, guardian, items), d.bundleHash)) fail(34, m);
    items.forEach((it, slot) => {
      const inScope = w.revealed!.items.find((s) => eq(s.event.txHash, it.event.txHash) && s.event.eventIndex === it.event.eventIndex);
      if (!inScope) w.violations.push({ guardian, kind: "OutOfScope", event: it.event, slot, recordedAt: this.clock });
      else if (!eq(inScope.rE, it.rE)) w.violations.push({ guardian, kind: "WrongPoint", event: it.event, slot, recordedAt: this.clock });
    });
    if (w.violations.some((v) => v.guardian === guardian)) this.suspendFrom(w.generation, guardian, id);
    w.published.push(guardian);
    w.items.set(guardian, structuredClone(items));
    // As the contract does: the items are public now, so the sealed copy is dropped and the commitment stays.
    w.deliveries.set(guardian, { ...d, envelope: new Uint8Array(0) });
    return this.tx(m, signer.publicKey());
  }

  private suspend(guardian: number, id: number): void {
    const g = this.g[guardian - 1]!;
    if (!g.suspended) {
      g.suspended = true;
      g.suspendedIn = id;
      this.suspensions.set(g.address, id);
    }
  }

  /** The bounds shared by request_extension and extend (INTERFACE.md). */
  private checkExtension(w: WarrantRec, newNoticeAt: number, m: string): void {
    if (w.decision === "Rejected") fail(25, m);
    if (w.decision === "Pending" && this.clock > w.expiresAt) fail(24, m);
    const beyondSunset = w.sunsetAt !== null && newNoticeAt > w.sunsetAt;
    if (this.clock >= w.noticeAt || newNoticeAt <= w.noticeAt || newNoticeAt > w.originalNoticeAt + this.profile.maxExtension || beyondSunset) fail(27, m);
  }

  async requestExtension(signer: Keypair, id: number, newNoticeAt: number, orderHash: Uint8Array): Promise<TxResult> {
    const m = "request_extension";
    const w = this.rec(id, m);
    if (signer.publicKey() !== w.authority) throw new Error(`${m}: only the warrant's authority can sign (host auth error)`);
    this.checkExtension(w, newNoticeAt, m);
    const same = w.request !== null && w.request.newNoticeAt === newNoticeAt && eq(w.request.orderHash, orderHash);
    if (!same) {
      w.request = { newNoticeAt, orderHash: new Uint8Array(orderHash), requestedAt: this.clock };
      w.votes = [];
    }
    return this.tx(m, signer.publicKey());
  }

  async extend(signer: Keypair, id: number, newNoticeAt: number, orderHash: Uint8Array): Promise<TxResult> {
    const m = "extend";
    const i = this.guardianIndex(signer.publicKey(), m);
    this.notSuspended(i, m);
    const w = this.rec(id, m);
    this.checkExtension(w, newNoticeAt, m);
    if (!w.request || w.request.newNoticeAt !== newNoticeAt || !eq(w.request.orderHash, orderHash)) fail(41, m);
    const g = this.curGeneration;
    // A vote of an earlier generation does not count for the current set and is dropped.
    const others = w.votes.filter((v) => v.guardian !== i && v.generation === g);
    const match = others.find((v) => v.newNoticeAt === newNoticeAt && eq(v.orderHash, orderHash) && !this.g[v.guardian - 1]!.suspended);
    if (match) {
      w.extensions.push({ orderHash: new Uint8Array(orderHash), previousNoticeAt: w.noticeAt, newNoticeAt, approvers: [Math.min(i, match.guardian), Math.max(i, match.guardian)], recordedAt: this.clock, generation: g });
      w.noticeAt = newNoticeAt;
      w.votes = [];
      w.request = null;
    } else {
      w.votes = [...others, { guardian: i, newNoticeAt, orderHash: new Uint8Array(orderHash), generation: g }];
    }
    return this.tx(m, signer.publicKey());
  }

  async challengeItem(signer: Keypair, id: number, guardian: number, slot: number): Promise<TxResult & { valid: boolean }> {
    const m = "challenge_item";
    if (!this.profile.publicTrail) fail(35, m);
    const w = this.rec(id, m);
    const items = w.items.get(guardian) ?? fail(32, m);
    const it = items[slot] ?? fail(42, m);
    if (w.violations.some((v) => v.guardian === guardian && v.slot === slot && v.kind === "BadProof")) fail(43, m);
    let valid: boolean;
    try {
      const del = { index: guardian, U: pointFromBytes(it.u), V: pointFromBytes(it.v), proof: deliveryProofFromBytes(it.proof) };
      const A = pointFromBytes(this.authorities.get(w.authority)!.key);
      // K_i of the generation the warrant was opened in.
      valid = verifyDelivery(del, pointFromBytes(this.genVerification(w.generation)[guardian - 1]!), pointFromBytes(it.rE), A, deliveryCtx(this.instance, id, it.event, it.rE));
    } catch {
      valid = false;
    }
    if (!valid) {
      w.violations.push({ guardian, kind: "BadProof", event: it.event, slot, recordedAt: this.clock });
      this.suspendFrom(w.generation, guardian, id);
    }
    return { ...this.tx(m, signer.publicKey()), valid };
  }

  async flagLate(signer: Keypair, id: number): Promise<TxResult> {
    const m = "flag_late";
    const w = this.rec(id, m);
    if (w.lateFlaggedAt !== null) fail(40, m);
    const st = await this.status(id);
    if (st.state !== "Late") fail(37, m);
    w.lateFlaggedAt = this.clock;
    return this.tx(m, signer.publicKey());
  }

  // ------------------------------------------------------------ generations of shares

  async generation(): Promise<number> {
    return this.curGeneration;
  }
  async generationInfo(g: number): Promise<GenerationInfo | null> {
    const rec = this.generations.get(g);
    if (!rec) return null;
    const guardians = g === this.curGeneration ? this.g : rec.guardians;
    return structuredClone({ ...rec, guardians });
  }
  async activeReshare(): Promise<ReshareState | null> {
    return this.activeId === null ? null : structuredClone(this.reshares[this.activeId - 1]!);
  }
  async reshareState(id: number): Promise<ReshareState | null> {
    const r = this.reshares[id - 1];
    return r ? structuredClone(r) : null;
  }
  async reshareDealing(id: number, dealer: number): Promise<ReshareDealingRecord | null> {
    const d = this.reshareDealings.get(`${id}/${dealer}`);
    return d ? structuredClone(d) : null;
  }
  async departedAt(address: string): Promise<number | null> {
    return this.departed.get(address) ?? null;
  }

  private reshareRec(id: number, m: string): ReshareState {
    return this.reshares[id - 1] ?? fail(66, m);
  }
  private dealingPhase(id: number, m: string): ReshareState {
    const r = this.reshareRec(id, m);
    if (r.phase === "Voting") fail(73, m);
    if (r.phase !== "Dealing") fail(67, m);
    return r;
  }

  async proposeReshare(signer: Keypair, cards: { address: string; x25519: Uint8Array }[]): Promise<TxResult & { id: number }> {
    const m = "propose_reshare";
    const i = this.acting(signer.publicKey(), m);
    if (!this.gk || !this.gk.inRegistry) fail(5, m);
    if (this.activeId !== null) fail(64, m);
    if (this.clock < (this.cooldown.get(signer.publicKey()) ?? 0)) fail(75, m);
    const distinct = (xs: string[]) => new Set(xs).size === xs.length;
    if (cards.length !== 3 || !distinct(cards.map((c) => c.address)) || !distinct(cards.map((c) => hex(c.x25519))) || cards.some((c) => lowOrderX25519(c.x25519))) fail(13, m);
    if (this.warrants.some((w) => this.pending(w))) fail(65, m);
    const id = this.reshares.length + 1;
    this.reshares.push({
      id,
      generation: this.curGeneration,
      newGuardians: cards.map((c) => ({ address: c.address, x25519: new Uint8Array(c.x25519) })),
      phase: "Voting",
      approvals: [i],
      held: false,
      dealt: [],
      dealers: [],
      confirmed: [],
      proposedAt: this.clock,
      updatedAt: this.clock,
      verification: [],
    });
    this.activeId = id;
    return { ...this.tx(m, signer.publicKey()), id };
  }

  async voteReshare(signer: Keypair, id: number, cards: { address: string; x25519: Uint8Array }[]): Promise<TxResult & { recorded: boolean }> {
    const m = "vote_reshare";
    const i = this.acting(signer.publicKey(), m);
    const r = this.reshareRec(id, m);
    if (r.phase === "Dealing") fail(25, m);
    if (r.phase !== "Voting") fail(67, m);
    if (!eq(reshareCardsHash(id, cards), reshareCardsHash(id, r.newGuardians))) fail(76, m);
    if (r.approvals.includes(i)) fail(7, m);
    const approvals = [...r.approvals, i];
    // Held by a warrant with a delivery due: not counted; the proposal records it (no cooldown for its proposer).
    if (this.counted(approvals) >= 2 && this.warrants.some((w) => this.pending(w))) {
      r.held = true;
      return { ...this.tx(m, signer.publicKey()), recorded: false };
    }
    if (this.counted(approvals) >= 2) r.phase = "Dealing";
    r.approvals = approvals;
    r.updatedAt = this.clock;
    return { ...this.tx(m, signer.publicKey()), recorded: true };
  }

  async postReshareDealing(signer: Keypair, id: number, b0: Uint8Array, b1: Uint8Array, shares: EncryptedShare[]): Promise<TxResult> {
    const m = "post_reshare_dealing";
    const j = this.acting(signer.publicKey(), m);
    const r = this.dealingPhase(id, m);
    if (r.dealt.includes(j)) fail(2, m);
    try {
      for (const b of [b0, b1]) {
        const P = pointFromBytes(b);
        P.assertValidity();
        if (P.is0()) throw new Error("identity");
      }
    } catch {
      return fail(4, m);
    }
    if (!eq(b0, this.genVerification(r.generation)[j - 1]!)) fail(68, m);
    const tos = shares.map((s) => s.to);
    if (shares.length !== 3 || new Set(tos).size !== 3 || tos.some((t) => t < 1 || t > 3) || shares.some((s) => s.ciphertext.length === 0 || s.ciphertext.length > 256)) fail(18, m);
    this.reshareDealings.set(`${id}/${j}`, { b0: new Uint8Array(b0), b1: new Uint8Array(b1), shares: shares.map((s) => ({ to: s.to, ciphertext: new Uint8Array(s.ciphertext) })) });
    r.dealt.push(j);
    r.updatedAt = this.clock;
    return this.tx(m, signer.publicKey());
  }

  async confirmReshare(signer: Keypair, id: number, dealers: number[], pok: Uint8Array): Promise<TxResult> {
    const m = "confirm_reshare";
    const r = this.dealingPhase(id, m);
    const pos = r.newGuardians.findIndex((c) => c.address === signer.publicKey());
    if (pos < 0) fail(70, m);
    const i = pos + 1;
    if (r.confirmed.includes(i)) fail(17, m);
    const set = [1, 2, 3].filter((j) => dealers.includes(j));
    if (set.some((j) => !r.dealt.includes(j)) || set.length !== dealers.length || set.length < 2) fail(69, m);
    if (r.dealers.length === 0) {
      const ds = set.map((j) => {
        const d = this.reshareDealings.get(`${r.id}/${j}`)!;
        return { dealer: j, b0: pointFromBytes(d.b0), b1: pointFromBytes(d.b1) };
      });
      try {
        r.verification = reshareVerification(pointFromBytes(this.gk!.key), ds).map(pointToBytes);
      } catch {
        return fail(72, m);
      }
      r.dealers = set;
    } else if (r.dealers.join() !== set.join()) fail(69, m);
    const ctx = reshareCtx(this.instance, id, r.generation + 1, i, signer.publicKey());
    let proofOk = false;
    try {
      proofOk = pok.length === 48 && verifyNewShare(proofFromBytes(pok), pointFromBytes(r.verification[i - 1]!), ctx);
    } catch {
      proofOk = false;
    }
    if (!proofOk) fail(11, m);
    r.confirmed.push(i);
    r.updatedAt = this.clock;
    if (r.confirmed.length === 3) this.completeReshare(r);
    return this.tx(m, signer.publicKey());
  }

  /** The third confirmation: the next generation with the K'_i of the first, departures. */
  private completeReshare(r: ReshareState): void {
    const verification = r.verification.map((v) => new Uint8Array(v));
    const old = this.generations.get(r.generation)!;
    const oldGs = this.g.map((x) => ({ ...x }));
    old.guardians = oldGs;
    old.endedAt = this.clock;
    const newGs: GuardianInfo[] = r.newGuardians.map((c, k) => {
      const w = this.suspensions.get(c.address);
      return { index: k + 1, address: c.address, x25519: new Uint8Array(c.x25519), suspended: w !== undefined, suspendedIn: w ?? null };
    });
    const next = r.generation + 1;
    this.generations.set(next, { generation: next, guardians: [], verification, startedAt: this.clock, endedAt: null, reshare: r.id, dealers: [...r.dealers] });
    this.g.splice(0, 3, ...newGs);
    this.curGeneration = next;
    this.gk = { ...this.gk!, verification };
    for (const o of oldGs) if (!newGs.some((n) => n.address === o.address)) this.departed.set(o.address, this.clock);
    for (const n of newGs) this.departed.delete(n.address);
    r.phase = "Completed";
    this.activeId = null;
  }

  async reshareTimeout(signer: Keypair, id: number): Promise<TxResult> {
    const m = "reshare_timeout";
    const r = this.reshareRec(id, m);
    if (r.phase !== "Voting" && r.phase !== "Dealing") fail(67, m);
    if (this.clock <= r.updatedAt + DKG_STEP_WINDOW) fail(71, m);
    // Nobody seconded it: its proposer waits before proposing again; not when another guardian's approval was held by a warrant.
    if (r.phase === "Voting" && !r.held) this.cooldown.set(this.genGuardians(r.generation)[r.approvals[0]! - 1]!.address, this.clock + RESHARE_COOLDOWN);
    r.phase = "Cancelled";
    r.updatedAt = this.clock;
    this.activeId = null;
    return this.tx(m, signer.publicKey());
  }
}

// ---------------------------------------------------------------- synthetic transfers

export interface SyntheticTransfer extends FoundTransfer {
  amount: bigint;
  senderBalance: bigint;
}

/** A confidential transfer as the SDK would emit it, encrypted for both auditor channels to K. */
export function syntheticTransfer(K: Point, amount: bigint, senderBalance = 1_000_000_000n): SyntheticTransfer {
  const rE = secureScalar();
  const R = mul(rE, H);
  const S = mul(rE, K);
  const { x, y } = S.toAffine();
  const s = poseidonWithDomain(DOMAIN.ECDH_SHARED_SECRET, [x, y]);
  const sigma = frMod(BigInt(`0x${hex(new Uint8Array(randomBytes(31)))}`));
  const senderBlinding = frMod(BigInt(`0x${hex(new Uint8Array(randomBytes(31)))}`));
  const rTransfer = frMod(BigInt(`0x${hex(new Uint8Array(randomBytes(31)))}`));
  const [mV, mB, mR] = spongeSqueeze3(DOMAIN.AUDITOR_SENDER, s, sigma);
  const [nV, nR] = spongeSqueeze2(DOMAIN.AUDITOR_RECIPIENT, s, sigma);
  const txHash = new Uint8Array(randomBytes(32));
  const transfer: TransferEvent = {
    type: "transfer",
    ledger: 1000,
    txHash: hex(txHash),
    cursor: `1000-${hex(txHash)}-0-0`,
    from: Keypair.random().publicKey(),
    to: Keypair.random().publicKey(),
    rE: R,
    vTilde: 0n,
    sigma,
    bTilde: 0n,
    vAudS: frMod(amount + mV),
    bAudS: frMod(senderBalance + mB),
    rAudS: frMod(senderBlinding + mR),
    vAudR: frMod(amount + nV),
    rAudR: frMod(rTransfer + nR),
  } as TransferEvent;
  return { event: { txHash, eventIndex: 0 }, ledger: 1000, transfer, cTransfer: commit(amount, rTransfer), amount, senderBalance };
}

export class MemoryTransfers implements TransferLookup {
  readonly byTx = new Map<string, FoundTransfer[]>();

  add(t: FoundTransfer): void {
    const k = hex(t.event.txHash);
    this.byTx.set(k, [...(this.byTx.get(k) ?? []), t]);
  }
  async transfersOf(txHash: Uint8Array): Promise<FoundTransfer[]> {
    return this.byTx.get(hex(txHash)) ?? [];
  }
  async transferAt(ref: EventRef): Promise<FoundTransfer | null> {
    return (this.byTx.get(hex(ref.txHash)) ?? []).find((t) => t.event.eventIndex === ref.eventIndex) ?? null;
  }
}

export const modNTestOnly = modN;
