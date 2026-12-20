/** The testnet client of one Warrant instance (INTERFACE.md sections 3 and 4). */

import { Address, Contract, Keypair, Operation, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { reshareCardsHash, type DeliveryItem, type ScopeItem } from "@warrant/core";

import { ContractError, SimulationError, errorMessage } from "./errors.js";
import { readExecutable, type Executable } from "./executable.js";
import {
  addrVal,
  bundleVal,
  bytesVal,
  native,
  scopeVal,
  structVal,
  toAuthority,
  toConfig,
  toDealing,
  toDelivery,
  toDkgStatus,
  toDeliveryItems,
  toExtensionRequest,
  toExtensionVotes,
  toExtensions,
  toGroupKey,
  toGuardians,
  toRevealedScope,
  toViolations,
  toWarrant,
  toWarrantStatus,
  u32Val,
  u64Val,
  vecVal,
  type GuardianCardValue,
  cardsVal,
  profileVal,
  optionsVal,
  toKeyProof,
  toPopState,
  toGenerationInfo,
  toReshareDealing,
  toReshareState,
  DEFAULT_TTL,
  type DrandInput,
  type ProfileInput,
  type TtlInput,
} from "./scval.js";
import { invokeContract, ledgerTime, rpcServer, simulateRead, submitOp, type SentTx } from "./tx.js";
import "./xdr-cap71.js";
import type {
  Authority,
  Config,
  Dealing,
  DeliveryRecord,
  DkgStatus,
  EncryptedShare,
  Extension,
  ExtensionRequest,
  ExtensionVote,
  GenerationInfo,
  GroupKey,
  GuardianInfo,
  KeyProof,
  OpenWarrantArgs,
  PopState,
  ReshareDealingRecord,
  ReshareState,
  RevealedScope,
  SignedTx,
  TxResult,
  Violation,
  Warrant,
  WarrantApi,
  WarrantStatus,
} from "./types.js";

const strip = (t: SentTx): TxResult => ({ hash: t.hash, ledger: t.ledger, feeCharged: t.feeCharged, instructions: t.instructions });

async function orNull<T>(p: Promise<T>, notFound: string[]): Promise<T | null> {
  try {
    return await p;
  } catch (err) {
    if (err instanceof ContractError && notFound.includes(err.errorName)) return null;
    throw err;
  }
}

/** A build deployed before redistribution has no such function: the read answers as that build would. */
async function orOlderBuild<T>(p: Promise<T>, older: () => T | Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (err) {
    if (!(err instanceof ContractError) && /non-existent contract function|MissingValue/.test(errorMessage(err))) return older();
    throw err;
  }
}

/**
 * K_1..K_3 a warrant's deliveries are checked against: those of the
 * generation of shares it was opened in (a later redistribution gave the
 * guardians new shares, not the warrant).
 */
export async function warrantVerification(chain: Pick<WarrantApi, "generation" | "generationInfo" | "groupKey">, w: Pick<Warrant, "generation">): Promise<Uint8Array[] | null> {
  const gk = await chain.groupKey();
  if (!gk) return null;
  if (w.generation === Math.max(await chain.generation(), 1)) return gk.verification;
  return (await chain.generationInfo(w.generation))?.verification ?? null;
}

export class WarrantClient implements WarrantApi {
  constructor(
    readonly contractId: string,
    /** Ledger of the deployment, where event searches start (optional). */
    readonly fromLedger?: number,
  ) {}

  private async read(method: string, args: xdr.ScVal[] = []): Promise<unknown> {
    return native(await simulateRead(this.contractId, method, args));
  }

  private async write(signer: Keypair, method: string, args: xdr.ScVal[]): Promise<SentTx> {
    return invokeContract(signer, this.contractId, method, args);
  }

  now(): Promise<number> {
    return ledgerTime();
  }

  async config(): Promise<Config> {
    return toConfig(await this.read("config"));
  }

  async guardians(): Promise<GuardianInfo[]> {
    return toGuardians(await this.read("guardians"));
  }

  async epoch(): Promise<number> {
    return Number(await this.read("epoch"));
  }

  async dkgStatus(epoch: number): Promise<DkgStatus> {
    return toDkgStatus(await this.read("dkg_status", [u32Val(epoch)]));
  }

  async dealing(epoch: number, dealer: number): Promise<Dealing | null> {
    return orNull(this.read("dealing", [u32Val(epoch), u32Val(dealer)]).then(toDealing), ["NotPosted"]);
  }

  async groupKey(): Promise<GroupKey | null> {
    return orNull(this.read("group_key").then(toGroupKey), ["KeyNotSet"]);
  }

  async authority(address: string): Promise<Authority | null> {
    return orNull(this.read("authority", [addrVal(address)]).then(toAuthority), ["UnknownAuthority"]);
  }

  async warrantCount(): Promise<number> {
    return Number(await this.read("warrant_count"));
  }

  async warrant(id: number): Promise<Warrant | null> {
    return orNull(this.read("warrant", [u32Val(id)]).then(toWarrant), ["UnknownWarrant"]);
  }

  async envelope(id: number): Promise<Uint8Array> {
    return new Uint8Array((await this.read("envelope", [u32Val(id)])) as Uint8Array);
  }

  async status(id: number): Promise<WarrantStatus> {
    return toWarrantStatus(await this.read("status", [u32Val(id)]));
  }

  async delivery(id: number, guardian: number): Promise<DeliveryRecord | null> {
    return orNull(this.read("delivery", [u32Val(id), u32Val(guardian)]).then(toDelivery), ["NoDelivery"]);
  }

  async scope(id: number): Promise<RevealedScope | null> {
    return orNull(this.read("scope", [u32Val(id)]).then(toRevealedScope), ["ScopeNotRevealed"]);
  }

  async violations(id: number): Promise<Violation[]> {
    return toViolations(await this.read("violations", [u32Val(id)]));
  }

  async published(id: number, guardian: number): Promise<DeliveryItem[] | null> {
    return orNull(this.read("published", [u32Val(id), u32Val(guardian)]).then(toDeliveryItems), ["NoDelivery"]);
  }

  async extensionRequest(id: number): Promise<ExtensionRequest | null> {
    return toExtensionRequest(await this.read("extension_request", [u32Val(id)]));
  }

  async extensionVotes(id: number): Promise<ExtensionVote[]> {
    return toExtensionVotes(await this.read("extension_votes", [u32Val(id)]));
  }

  async extensions(id: number): Promise<Extension[]> {
    return toExtensions(await this.read("extensions", [u32Val(id)]));
  }

  async executable(): Promise<Executable> {
    return readExecutable(rpcServer(), new Contract(this.contractId).getFootprint());
  }

  async keySetTx(): Promise<string | null> {
    if (this.fromLedger === undefined) return null;
    try {
      const res = await rpcServer().getEvents({
        startLedger: this.fromLedger,
        filters: [{ type: "contract", contractIds: [this.contractId], topics: [[xdr.ScVal.scvSymbol("key_set").toXDR("base64"), "*"]] }],
        limit: 20,
      });
      const last = res.events[res.events.length - 1];
      return last ? last.txHash : null;
    } catch {
      return null; // outside the RPC's retention window
    }
  }

  /**
   * The envelope of the transaction behind the dkg_complaint event (topics: the symbol and the epoch; data: by and
   * against). The search starts before `filedAt`, assuming 4 s per ledger (testnet closes one about every 5 s) and
   * 120 ledgers more, and never before the RPC's oldest ledger or the deployment. Any failure is null: the guardian
   * then does not answer, and says so.
   */
  async complaintTx(epoch: number, by: number, against: number, filedAt: number): Promise<SignedTx | null> {
    const back = Math.ceil(Math.max(0, (await this.now().catch(() => filedAt)) - filedAt) / 4) + 120;
    return this.eventEnvelope([xdr.ScVal.scvSymbol("dkg_complaint"), u32Val(epoch)], back, (v) => {
      const o = v as { by?: unknown; against?: unknown } | null;
      return o !== null && Number(o.by) === by && Number(o.against) === against;
    });
  }

  /**
   * The envelope of the transaction behind the dkg_round1 or dkg_round2 event of `dealer` in `epoch` (topics: the
   * symbol, the epoch, the dealer), searched over the RPC's whole window from the deployment on. Null when none is
   * found or on any failure: the guardian then files no complaint against that dealer, and says so.
   */
  async dkgRoundTx(round: 1 | 2, epoch: number, dealer: number): Promise<SignedTx | null> {
    return this.eventEnvelope([xdr.ScVal.scvSymbol(`dkg_round${round}`), u32Val(epoch), u32Val(dealer)], null, () => true);
  }

  /**
   * The envelope (base64) of the first successful transaction that emitted an event of this contract with exactly
   * `topics` and a value `match` accepts, searched from `back` ledgers before the latest one (null: the RPC's whole
   * window), never before the RPC's oldest ledger or the deployment. The oldest ledger moves while the RPC prunes,
   * and the node that answers getEvents may have pruned more than the one that answered getHealth ("startLedger
   * must be within the ledger range", seen on testnet): the search starts 720 ledgers (about an hour) after it, and
   * runs once more on a failure. The RPC scans a bounded number of ledgers per request (10,000 on the testnet RPC)
   * and returns a cursor where it stopped: the search follows it up to the latest ledger, 40 requests at most.
   * Nothing in the envelope counts before its signature is checked (signed.ts).
   */
  private async eventEnvelope(topics: xdr.ScVal[], back: number | null, match: (value: unknown) => boolean): Promise<SignedTx | null> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const found = await this.eventEnvelopeOnce(topics, back, match);
      if (found !== undefined) return found;
    }
    return null;
  }

  /** One search of eventEnvelope: the transaction, null when there is none, undefined on a failure. */
  private async eventEnvelopeOnce(topics: xdr.ScVal[], back: number | null, match: (value: unknown) => boolean): Promise<SignedTx | null | undefined> {
    const server = rpcServer();
    try {
      const [latest, health] = await Promise.all([server.getLatestLedger(), server.getHealth()]);
      const startLedger = Math.max(health.oldestLedger + 720, back === null ? 0 : latest.sequence - back, this.fromLedger ?? 0);
      const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [this.contractId], topics: [topics.map((t) => t.toXDR("base64"))] }];
      // A cursor is "<TOID>-<event>"; the TOID's high 32 bits are the ledger.
      const ledgerOf = (c: string) => Number(BigInt(c.split("-")[0]!) >> 32n);
      let cursor: string | null = null;
      for (let page = 0; page < 40; page += 1) {
        const res: rpc.Api.GetEventsResponse = await server.getEvents(cursor === null ? { startLedger, filters, limit: 100 } : { cursor, filters, limit: 100 });
        for (const e of res.events) {
          if (!match(scValToNative(e.value))) continue;
          const tx = await server.getTransaction(e.txHash);
          if (tx.status === rpc.Api.GetTransactionStatus.SUCCESS) return { envelope: tx.envelopeXdr.toXDR("base64"), ledger: tx.ledger };
        }
        if (!res.cursor || res.cursor === cursor || ledgerOf(res.cursor) >= res.latestLedger) return null;
        cursor = res.cursor;
      }
      return null;
    } catch {
      return undefined;
    }
  }

  async postDkg(signer: Keypair, epoch: number, a0: Uint8Array, a1: Uint8Array, pok: Uint8Array): Promise<TxResult> {
    return strip(await this.write(signer, "post_dkg", [u32Val(epoch), addrVal(signer.publicKey()), bytesVal(a0), bytesVal(a1), bytesVal(pok)]));
  }

  async postDkgShares(signer: Keypair, epoch: number, shares: EncryptedShare[]): Promise<TxResult> {
    const v = vecVal(shares.map((s) => structVal({ to: u32Val(s.to), ciphertext: bytesVal(s.ciphertext) })));
    return strip(await this.write(signer, "post_dkg_shares", [u32Val(epoch), addrVal(signer.publicKey()), v]));
  }

  async confirmDkg(signer: Keypair, epoch: number): Promise<TxResult> {
    return strip(await this.write(signer, "confirm_dkg", [u32Val(epoch), addrVal(signer.publicKey())]));
  }

  async complain(signer: Keypair, epoch: number, against: number): Promise<TxResult> {
    return strip(await this.write(signer, "complain", [u32Val(epoch), addrVal(signer.publicKey()), u32Val(against)]));
  }

  async answerComplaint(signer: Keypair, epoch: number, by: number, share: Uint8Array): Promise<TxResult> {
    return strip(await this.write(signer, "answer_complaint", [u32Val(epoch), addrVal(signer.publicKey()), u32Val(by), bytesVal(share)]));
  }

  async resolveComplaint(signer: Keypair, epoch: number, by: number, against: number): Promise<TxResult> {
    return strip(await this.write(signer, "resolve_complaint", [u32Val(epoch), u32Val(by), u32Val(against)]));
  }

  async dkgTimeout(signer: Keypair, epoch: number): Promise<TxResult & { disqualified: number[] }> {
    const t = await this.write(signer, "dkg_timeout", [u32Val(epoch)]);
    return { ...strip(t), disqualified: (scValToNative(t.returnValue!) as number[]).map(Number) };
  }

  /** Bound mode, round 1 of the threshold proof of possession: D = d·H, E = e·H. */
  async popCommit(signer: Keypair, epoch: number, d: Uint8Array, e: Uint8Array): Promise<TxResult> {
    return strip(await this.write(signer, "pop_commit", [u32Val(epoch), addrVal(signer.publicKey()), bytesVal(d), bytesVal(e)]));
  }

  /** Round 2: the partial response. `accepted` is false when the contract found it wrong (the guardian is blamed and a new session opens). */
  async popRespond(signer: Keypair, epoch: number, s: Uint8Array): Promise<TxResult & { accepted: boolean }> {
    const t = await this.write(signer, "pop_respond", [u32Val(epoch), addrVal(signer.publicKey()), bytesVal(s)]);
    return { ...strip(t), accepted: Boolean(scValToNative(t.returnValue!)) };
  }

  /** Anyone: a new session when the current one stalled for an hour. */
  async popRestart(signer: Keypair, epoch: number): Promise<TxResult> {
    return strip(await this.write(signer, "pop_restart", [u32Val(epoch)]));
  }

  async popState(epoch: number): Promise<PopState | null> {
    return orNull(this.read("pop_state", [u32Val(epoch)]).then(toPopState), ["PopNotOpen"]);
  }

  async popProof(epoch: number): Promise<KeyProof | null> {
    return orNull(this.read("pop_proof", [u32Val(epoch)]).then(toKeyProof), ["NoPopProof"]);
  }

  /** Anyone: writes the confirmed key of `epoch` to the registry when the third confirmation could not (no manager role yet). */
  async finalizeKey(signer: Keypair, epoch: number): Promise<TxResult> {
    return strip(await this.write(signer, "finalize_key", [u32Val(epoch)]));
  }

  async proposeAuthority(signer: Keypair, key: Uint8Array, pop: Uint8Array, x25519: Uint8Array, labelHash: Uint8Array): Promise<TxResult> {
    return strip(await this.write(signer, "propose_authority", [addrVal(signer.publicKey()), bytesVal(key), bytesVal(pop), bytesVal(x25519), bytesVal(labelHash)]));
  }

  async approveAuthority(signer: Keypair, authority: string): Promise<TxResult> {
    return strip(await this.write(signer, "approve_authority", [addrVal(signer.publicKey()), addrVal(authority)]));
  }

  async openWarrant(signer: Keypair, a: OpenWarrantArgs): Promise<TxResult & { id: number }> {
    if (a.sunsetAt !== null) throw new Error("this contract version has no sunsets: sunsetAt must be null");
    const t = await this.write(signer, "open_warrant", [
      addrVal(signer.publicKey()),
      bytesVal(a.scopeHash),
      bytesVal(a.legalBasisHash),
      bytesVal(a.envelope),
      u64Val(a.noticeAt),
      u64Val(a.expiresAt),
    ]);
    return { ...strip(t), id: Number(scValToNative(t.returnValue!)) };
  }

  async approve(signer: Keypair, id: number): Promise<TxResult> {
    return strip(await this.write(signer, "approve", [u32Val(id), addrVal(signer.publicKey())]));
  }

  async reject(signer: Keypair, id: number): Promise<TxResult> {
    return strip(await this.write(signer, "reject", [u32Val(id), addrVal(signer.publicKey())]));
  }

  async deliver(signer: Keypair, id: number, bundleHash: Uint8Array, envelope: Uint8Array): Promise<TxResult> {
    return strip(await this.write(signer, "deliver", [u32Val(id), addrVal(signer.publicKey()), bytesVal(bundleHash), bytesVal(envelope)]));
  }

  async revealScope(signer: Keypair, id: number, items: ScopeItem[], salt: Uint8Array): Promise<TxResult> {
    return strip(await this.write(signer, "reveal_scope", [u32Val(id), scopeVal(items), bytesVal(salt)]));
  }

  async publishDelivery(signer: Keypair, id: number, guardian: number, items: DeliveryItem[]): Promise<TxResult> {
    return strip(await this.write(signer, "publish_delivery", [u32Val(id), u32Val(guardian), bundleVal(items)]));
  }

  async flagLate(signer: Keypair, id: number): Promise<TxResult> {
    return strip(await this.write(signer, "flag_late", [u32Val(id)]));
  }

  async requestExtension(signer: Keypair, id: number, newNoticeAt: number, orderHash: Uint8Array): Promise<TxResult> {
    return strip(await this.write(signer, "request_extension", [u32Val(id), u64Val(newNoticeAt), bytesVal(orderHash)]));
  }

  async extend(signer: Keypair, id: number, newNoticeAt: number, orderHash: Uint8Array): Promise<TxResult> {
    return strip(await this.write(signer, "extend", [u32Val(id), addrVal(signer.publicKey()), u64Val(newNoticeAt), bytesVal(orderHash)]));
  }

  async challengeItem(signer: Keypair, id: number, guardian: number, slot: number): Promise<TxResult & { valid: boolean }> {
    const t = await this.write(signer, "challenge_item", [u32Val(id), u32Val(guardian), u32Val(slot)]);
    return { ...strip(t), valid: Boolean(scValToNative(t.returnValue!)) };
  }

  /** The contract's own scope_hash, to check the TypeScript encoding before sending. */
  async scopeHashOnChain(items: ScopeItem[], salt: Uint8Array): Promise<Uint8Array> {
    return new Uint8Array((await this.read("scope_hash", [scopeVal(items), bytesVal(salt)])) as Uint8Array);
  }

  async bundleHashOnChain(id: number, guardian: number, items: DeliveryItem[]): Promise<Uint8Array> {
    return new Uint8Array((await this.read("bundle_hash", [u32Val(id), u32Val(guardian), bundleVal(items)])) as Uint8Array);
  }

  async generation(): Promise<number> {
    return orOlderBuild(
      this.read("generation").then((v) => Number(v)),
      async () => ((await this.groupKey()) ? 1 : 0),
    );
  }

  async generationInfo(g: number): Promise<GenerationInfo | null> {
    return orOlderBuild(orNull(this.read("generation_info", [u32Val(g)]).then(toGenerationInfo), ["UnknownGeneration"]), () => null);
  }

  async activeReshare(): Promise<ReshareState | null> {
    return orOlderBuild(
      this.read("active_reshare").then((v) => (v === null || v === undefined ? null : toReshareState(v))),
      () => null,
    );
  }

  async reshareState(id: number): Promise<ReshareState | null> {
    return orOlderBuild(orNull(this.read("reshare_state", [u32Val(id)]).then(toReshareState), ["UnknownReshare"]), () => null);
  }

  async reshareDealing(id: number, dealer: number): Promise<ReshareDealingRecord | null> {
    return orOlderBuild(orNull(this.read("reshare_dealing", [u32Val(id), u32Val(dealer)]).then(toReshareDealing), ["NotPosted", "UnknownReshare"]), () => null);
  }

  async departedAt(address: string): Promise<number | null> {
    return orOlderBuild(
      this.read("departed_at", [addrVal(address)]).then((v) => (v === null || v === undefined ? null : Number(v))),
      () => null,
    );
  }

  async proposeReshare(signer: Keypair, cards: GuardianCardValue[]): Promise<TxResult & { id: number }> {
    const t = await this.write(signer, "propose_reshare", [addrVal(signer.publicKey()), cardsVal(cards)]);
    return { ...strip(t), id: Number(scValToNative(t.returnValue!)) };
  }

  async voteReshare(signer: Keypair, id: number, cards: GuardianCardValue[]): Promise<TxResult & { recorded: boolean }> {
    const t = await this.write(signer, "vote_reshare", [addrVal(signer.publicKey()), u32Val(id), bytesVal(reshareCardsHash(id, cards))]);
    // Older builds return nothing and refuse a held approval with WarrantsPending: a success was recorded.
    const v = t.returnValue === undefined ? undefined : scValToNative(t.returnValue);
    return { ...strip(t), recorded: v !== false };
  }

  async postReshareDealing(signer: Keypair, id: number, b0: Uint8Array, b1: Uint8Array, shares: EncryptedShare[]): Promise<TxResult> {
    const v = vecVal(shares.map((s) => structVal({ to: u32Val(s.to), ciphertext: bytesVal(s.ciphertext) })));
    return strip(await this.write(signer, "post_reshare_dealing", [u32Val(id), addrVal(signer.publicKey()), bytesVal(b0), bytesVal(b1), v]));
  }

  async confirmReshare(signer: Keypair, id: number, dealers: number[], pok: Uint8Array): Promise<TxResult> {
    return strip(await this.write(signer, "confirm_reshare", [u32Val(id), addrVal(signer.publicKey()), vecVal(dealers.map(u32Val)), bytesVal(pok)]));
  }

  async reshareTimeout(signer: Keypair, id: number): Promise<TxResult> {
    return strip(await this.write(signer, "reshare_timeout", [u32Val(id)]));
  }
}

export interface DeployArgs {
  wasmHash: string;
  registry: string;
  auditorId: number;
  cards: GuardianCardValue[];
  profile: ProfileInput;
  /** V080 (default) or Bound (the #983 registry: the quorum proves possession of K). */
  mode?: "V080" | "Bound";
  /** Storage lifetimes; DEFAULT_TTL when absent. */
  ttl?: TtlInput;
  /** @deprecated Ignored: the contract no longer stores a drand chain. */
  drand?: DrandInput;
  salt: Buffer;
}

/** Deploys a Warrant instance from an installed wasm. */
export async function deployWarrant(signer: Keypair, a: DeployArgs): Promise<{ contractId: string; tx: TxResult }> {
  const op = Operation.createCustomContract({
    address: new Address(signer.publicKey()),
    wasmHash: Buffer.from(a.wasmHash, "hex"),
    constructorArgs: [addrVal(a.registry), u32Val(a.auditorId), cardsVal(a.cards), profileVal(a.profile), optionsVal({ mode: a.mode ?? "V080", ttl: a.ttl ?? DEFAULT_TTL })],
    salt: a.salt,
  });
  const t = await submitOp(signer, op, "deploy warrant");
  return { contractId: Address.fromScVal(t.returnValue!).toString(), tx: strip(t) };
}

/** registry.grant_role(warrant, "manager", admin): signed by the registry admin. */
export async function grantManager(admin: Keypair, registry: string, warrant: string): Promise<TxResult> {
  return strip(await invokeContract(admin, registry, "grant_role", [addrVal(warrant), xdr.ScVal.scvSymbol("manager"), addrVal(admin.publicKey())]));
}

/**
 * #983 registry: registry.bind_auditor(auditor_id, warrant, manager), signed
 * by the registry's manager. From then on only the Warrant contract registers
 * or rotates the key of that id, and only with a proof of possession.
 */
export async function bindAuditor(manager: Keypair, registry: string, auditorId: number, warrant: string): Promise<TxResult> {
  return strip(await invokeContract(manager, registry, "bind_auditor", [u32Val(auditorId), addrVal(warrant), addrVal(manager.publicKey())]));
}

/** #983 registry: the address bound to an auditor id, or null when the id is not bound (or the registry is a v0.8.0 one). */
export async function boundAuditor(registry: string, auditorId: number): Promise<string | null> {
  try {
    const v = scValToNative(await simulateRead(registry, "get_auditor", [u32Val(auditorId)]));
    return typeof v === "string" ? v : null;
  } catch (err) {
    if (err instanceof ContractError || err instanceof SimulationError) return null;
    throw err;
  }
}

/**
 * registry.get_key(id) as 64 bytes, or null when the id has no key (the
 * simulation fails on the ledger: a contract error, or no such contract).
 * A failure of the RPC itself is thrown, not reported as "no key".
 */
export async function registryKey(registry: string, auditorId: number, read: typeof simulateRead = simulateRead): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(scValToNative(await read(registry, "get_key", [u32Val(auditorId)])) as Uint8Array);
  } catch (err) {
    if (err instanceof ContractError || err instanceof SimulationError) return null;
    throw err;
  }
}
