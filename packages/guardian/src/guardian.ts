/**
 * What a guardian does, decided each time from the contract's state, so every
 * step is resumable: run it again and it continues where it stopped.
 *
 *   DKG       post round 1 (commitments and proof of knowledge), then the sealed
 *             shares, then open and check the shares received and confirm
 *   PoP       bound mode only (the #983 registry): the threshold proof of
 *             possession of the key, in two rounds with nonces kept in
 *             ~/.warrant; a session stalled by a silent signer is restarted
 *   review    open the sealed scope, check every R_e against the transfer on
 *             chain, the authority's registration and the dates, and open
 *             this guardian's sealed copy of the legal basis and check it
 *             against the commitment on chain
 *   approve   endorse a pending authority when the guardian's answer included
 *             that (the name in the instance file is the authority's own
 *             claim; the endorsements on chain are what vouch for it), vote,
 *             and once the warrant is approved deliver the encrypted partials
 *             with their proofs
 *   extend    vote for the authority's request to move the notice date, with
 *             exactly its parameters, once the new order's text checks out
 *   publish   at the notice date, reveal the scope and publish the bundles
 *   reshare   a redistribution of the shares of K to a new set of guardians
 *             (or the same, refreshed): after two approvals each current
 *             guardian deals its own share (b0 = K_j), and each new guardian
 *             opens its subshares, checks them against b0 + i*b1, combines
 *             them over the dealer set and confirms; the old share file is
 *             erased once the next generation starts
 *
 * The share k_i never leaves this computer and is never combined with
 * another guardian's: only points (U, V and proofs) and the partial
 * responses of the proof of possession (s_i, checked on chain against K_i) go
 * out.
 */

import { sha256 } from "@noble/hashes/sha2";
import type { Keypair } from "@stellar/stellar-sdk";
import {
  NOT_PLAIN_WASM,
  notPlainWasm,
  readTokenWiring,
  tokenProblem,
  tokenProblemText,
  wasmOf,
  ContractError,
  DKG_ANSWER_WINDOW,
  DKG_STEP_WINDOW,
  POP_SESSION_TIMEOUT,
  RESHARE_WINDOW,
  TESTNET,
  errorMessage,
  explorerContract,
  explorerTx,
  isSignedComplaint,
  signedDkgRound1,
  signedDkgRound2,
  unverifiedDealerCall,
  type Authority,
  type Complaint,
  type Config,
  type ContractReader,
  type DeployedInstance,
  type DkgStatus,
  type ExtensionRequest,
  type FoundTransfer,
  type GuardianInfo,
  type InstanceGuardian,
  type PopState,
  type RegistryMode,
  type ReshareState,
  type SignedTx,
  type UnverifiedRound,
  type TokenPins,
  type TransferLookup,
  type TxResult,
  type Warrant,
  type WarrantApi,
  type WarrantStatus,
  x25519FromText,
  x25519ToText,
} from "@warrant/chain";
import {
  H,
  be32,
  bundleHash,
  bytesToBigInt,
  combineSubshares,
  concat,
  deal,
  dealReshare,
  decodeBundle,
  decodeScope,
  deliverPartial,
  deliveryCtx,
  deliveryProofToBytes,
  dkgCtx,
  encodeBundle,
  finalShareQualified,
  fromHex,
  instanceCtx,
  mul,
  networkId,
  openEnvelope,
  openOrderText,
  openSealed,
  pointFromBytes,
  pointToBytes,
  proofFromBytes,
  popRespond,
  proofToBytes,
  publishedOrderMatches,
  proveNewShare,
  reshareCtx,
  reshareInfo,
  reshareVerification,
  scalarToBytes,
  scopeEnvelopeInfo,
  scopeHash,
  signerSet,
  sealEnvelope,
  sealTo,
  secureScalar,
  toHex,
  verifyDealing,
  verifyDelivery,
  verifyPopPartial,
  verifyShare,
  verifySubshare,
  type DeliveryItem,
  type DkgParams,
  type EventRef,
  type PopCommitment,
  type PopBinding,
  type PopSessionContext,
  type PublicDealing,
  type ScopeItem,
} from "@warrant/core";

import type { Identity } from "./identity.js";
import { when, type DkgStep, type GuardianEvent, type PopStepName } from "./messages.js";
import {
  coefficientsFor,
  deleteCoefficients,
  deleteConsent,
  deletePendingShare,
  eraseDkgPolynomials,
  erasePendingShares,
  listConsents,
  loadApproval,
  loadExtensionVote,
  loadConsent,
  saveApproval,
  saveExtensionVote,
  type WarrantApproval,
  saveConsent,
  eraseUnmatchedShares,
  listPendingShares,
  deletePopNonces,
  eraseShare,
  loadCoefficients,
  loadPendingShare,
  loadPopNonces,
  loadShare,
  markPopAnswered,
  markRevealed,
  popNoncesFor,
  revealedTo,
  savePendingShare,
  saveShare,
  setAsideShare,
  unmatchedShares,
} from "./secrets.js";
import { loadTold, saveTold } from "./told.js";
import { terminalLine } from "./ui.js";

const utf8 = (s: string) => new TextEncoder().encode(s);
const same = (a: Uint8Array, b: Uint8Array) => toHex(a) === toHex(b);
const shortHex = (b: Uint8Array | string) => {
  const h = typeof b === "string" ? b : toHex(b);
  return `${h.slice(0, 8)}...${h.slice(-6)}`;
};
export const eventLabel = (e: EventRef): string => `${toHex(e.txHash).slice(0, 12)}...#${e.eventIndex}`;

/** Seconds between two looks at the chain while waiting: 10, or WARRANT_POLL_SECONDS (1 to 600; the demo uses 2). */
export function pollSeconds(env: Record<string, string | undefined> = process.env): number {
  const v = env.WARRANT_POLL_SECONDS;
  if (v === undefined || !/^\d+$/.test(v)) return 10;
  const n = Number(v);
  return n >= 1 && n <= 600 ? n : 10;
}
export const POLL_SECONDS = pollSeconds();
const realSleep = (s: number) => new Promise<void>((res) => setTimeout(res, s * 1000));

export class NotAGuardianError extends Error {
  constructor(
    readonly address: string,
    readonly contract: string,
  ) {
    super(`your address ${address} is not one of the 3 guardians of the instance ${contract}`);
    this.name = "NotAGuardianError";
  }
}

/** A redistribution that would have made this address a guardian was cancelled; any share it gave is erased. */
export class CancelledJoinError extends Error {
  constructor(
    readonly address: string,
    readonly contract: string,
    readonly reshare: number,
    readonly erased: boolean,
  ) {
    super(`redistribution ${reshare} of the instance ${contract}, which would have made your address ${address} a guardian, was cancelled; you are not a guardian of this instance${erased ? "; the share it gave you was erased from this computer" : ""}`);
    this.name = "CancelledJoinError";
  }
}

/** The address left the guardian set in a completed redistribution; the old share on this computer is erased. */
export class DepartedError extends Error {
  constructor(
    readonly address: string,
    readonly contract: string,
    readonly at: number,
    readonly erased: boolean,
  ) {
    super(`your address ${address} left the guardians of the instance ${contract} on ${new Date(at * 1000).toISOString().replace(/\.\d{3}Z$/, "Z")} (the shares were redistributed without it)${erased ? "; your old share was erased from this computer" : ""}`);
    this.name = "DepartedError";
  }
}

export interface GuardianContext {
  home: string;
  identity: Identity;
  instance: DeployedInstance;
  chain: WarrantApi;
  transfers: TransferLookup;
  /** 1-based guardian index; 0 while joining (not in the current set yet). */
  index: number;
  /** A new guardian of the redistribution in progress, not in the current set: its index in the new set. */
  joining: { id: number; index: number } | null;
  /** The address left the guardian set (with ContextInput.allowDeparted): only the trail of its earlier generations' warrants is left for it. */
  departed: { at: number; erased: boolean } | null;
  /** The instance file names the new guardians of redistribution `reshare`, which was cancelled: the contract's guardians are used, and the operator writes the file again. */
  staleInstance: { reshare: number } | null;
  guardians: GuardianInfo[];
  /** network id || contract strkey: the prefix of every context and seal. */
  instanceBytes: Uint8Array;
  publicTrail: boolean;
  /** V080: the third confirmation writes K to the registry. Bound (#983 registry): K goes there only with the quorum's proof of possession. */
  mode: RegistryMode;
  /** The registry and auditor id from the contract's own config: the proof of possession binds them. */
  registry: string;
  auditorId: number;
  /** The binding factors of the instance's build, read from its wasm hash (RFC 9591 unless the pins say otherwise). */
  popBinding: PopBinding;
  /**
   * The instance file's token, registry and auditor id checked against the
   * chain (ContextInput.token): a review check, and deliver refuses when it
   * fails. Null when no reader was given (the in-memory tests).
   */
  tokenCheck: Check | null;
}

export interface ContextInput {
  home: string;
  identity: Identity;
  instance: DeployedInstance;
  chain: WarrantApi;
  transfers: TransferLookup;
  /** SHA-256 of the Warrant builds this repository pins (deployments/warrant-wasm.json): the instance must run one of them. */
  pinnedWasm?: readonly string[];
  /** wasm SHA-256 to the binding factors of that build (popBindings of deployments/warrant-wasm.json). */
  popBindings?: Readonly<Record<string, PopBinding>>;
  /** A guardian that left still gets a context (index 0, `departed` set) for the trail of its earlier warrants, instead of DepartedError. */
  allowDeparted?: boolean;
  /**
   * Reads contract instances on the network, with the pins of the token's code
   * (tokenPins): the instance file's token, registry and auditor id are
   * checked against the chain. main.ts always passes it.
   */
  token?: { read: ContractReader; pins: TokenPins };
}

/**
 * Why the instance file does not confirm that this guardian left (null when it does): the file no longer lists the
 * address, lists it with this computer's key among previousGuardians (the guardians before the redistribution, as
 * update-guardians writes them), and the network's guardians are exactly the file's, in order and with their keys.
 */
function departureUnconfirmed(instance: DeployedInstance, network: { address: string; x25519: Uint8Array }[], identity: Identity): string | null {
  const file = `the instance file ${instance.source}`;
  const still = instance.guardians.find((g) => g.address === identity.address);
  if (still) return `${file} still lists you as guardian ${still.index}`;
  if (!(instance.previousGuardians ?? []).some((g) => g.address === identity.address && same(x25519FromText(g.x25519), identity.box.publicKey))) {
    return `${file} does not list you, with this computer's key, in previousGuardians (the guardians before the redistribution that removed you)`;
  }
  const differs = network.length !== instance.guardians.length || network.some((g, k) => instance.guardians[k]!.address !== g.address || !same(x25519FromText(instance.guardians[k]!.x25519), g.x25519));
  if (differs) return `the network's guardians are not the ones the instance file lists`;
  return null;
}

/** Refusing to erase on the network's word alone that `address` left: `why` is departureUnconfirmed's reason. */
const unconfirmedDeparture = (address: string, contract: string, why: string) =>
  new Error(
    `the network says your address ${address} left the guardians of the instance ${contract}, but ${why}: nothing was erased. Run git pull and the command again; if the file still does not confirm it, do not act on this instance and tell the operator`,
  );

/** Finds this guardian in the instance and cross-checks the instance file against the chain (and, with `pinnedWasm`, the contract's code against the pins). */
export async function guardianContext(i: ContextInput): Promise<GuardianContext> {
  const contract = i.chain.contractId;
  const address = i.identity.address;
  const guardians = await i.chain.guardians();
  const me = guardians.find((g) => g.address === address);
  const active = await i.chain.activeReshare();
  // The contract refuses a redistribution before the key exists (KeyNotSet): one shown then is the RPC's own (N1).
  if (active && !(await i.chain.groupKey())) {
    throw new Error(`the network reports redistribution ${active.id}, but this instance has no key yet and the contract refuses a redistribution before it: the RPC is not telling the truth. Do not act on this instance and tell the operator`);
  }
  // A share from a redistribution that was cancelled (or is already adopted) never stays on this computer.
  const swept = await sweepPendingShares(i.chain, i.home);
  await sweepConsents(i.chain, i.home);
  let joining: GuardianContext["joining"] = null;
  let departed: GuardianContext["departed"] = null;
  if (!me) {
    const k = active ? active.newGuardians.findIndex((c) => c.address === address) : -1;
    if (active && k >= 0) joining = { id: active.id, index: k + 1 };
    else {
      const at = await i.chain.departedAt(address);
      if (at !== null) {
        // Erasing is for good: the RPC's word is not enough (verification of Dec 20, R3). With one endpoint for
        // everyone, a list without this address and a departure time, shown to each guardian in turn, would erase
        // the three shares and k with them. The instance file from git must say so too; in doubt, nothing is erased.
        const why = departureUnconfirmed(i.instance, guardians, i.identity);
        if (why) throw unconfirmedDeparture(address, contract, why);
        // The redistribution that removed it has completed on chain, and the file says so: a share kept aside goes too.
        const share = eraseShare(i.home, contract);
        const erased = eraseUnmatchedShares(i.home, contract) > 0 || share;
        erasePendingShares(i.home, contract);
        // A guardian silent at the confirmation never stored share.json: its DKG polynomial is that share (P5).
        eraseDkgPolynomials(i.home, contract);
        for (const id of listConsents(i.home, contract)) deleteConsent(i.home, contract, id);
        if (!i.allowDeparted) throw new DepartedError(address, contract, at, erased);
        departed = { at, erased };
      } else {
        const last = await latestReshare(i.chain);
        if (last && last.phase === "Cancelled" && last.newGuardians.some((c) => c.address === address)) throw new CancelledJoinError(address, contract, last.id, swept.includes(last.id));
        throw new NotAGuardianError(address, contract);
      }
    }
  }
  let staleInstance: GuardianContext["staleInstance"] = null;
  if (!departed) {
    // The instance file lists the current guardians or, during a redistribution, the new ones (the operator may
    // update it early); after a cancelled redistribution it may still list that one's new guardians. The RPC is
    // not authenticated, so the network's word that a redistribution names the file's guardians is not enough to
    // take the current ones (and their X25519 keys) from the network alone (N1): the file then keeps the current
    // guardians in previousGuardians (update-guardians writes them), and the network's must be exactly those.
    const mismatch = (set: { address: string; x25519: Uint8Array }[], file: InstanceGuardian[] = i.instance.guardians) =>
      set.findIndex((g, k) => {
        const f = file[k];
        return !f || f.address !== g.address || !same(x25519FromText(f.x25519), g.x25519);
      });
    const bad = mismatch(guardians);
    if (bad >= 0) {
      const prior = i.instance.previousGuardians;
      const before = prior ? mismatch(guardians, prior) : bad;
      const last = active ? null : await latestReshare(i.chain);
      const listsNew = active ? mismatch(active.newGuardians) < 0 : !!last && last.phase === "Cancelled" && mismatch(last.newGuardians) < 0;
      if (!listsNew || before >= 0 || !(await i.chain.groupKey())) {
        throw new Error(`the instance file ${i.instance.source} does not match the contract's guardian ${(listsNew && before >= 0 ? before : bad) + 1}; run git pull, and if it still does not match, the operator runs npm run operator -- update-guardians and publishes the file`);
      }
      if (last) staleInstance = { reshare: last.id };
    }
    const myKey = me ? me.x25519 : active!.newGuardians[joining!.index - 1]!.x25519;
    if (!same(myKey, i.identity.box.publicKey)) throw new Error("the x25519 key on chain for your address is not the one in your ~/.warrant identity");
  }
  // Read again on every run: only a plain Wasm hash pins the code (a CAP-85 external reference can be repointed).
  const exe = i.pinnedWasm || i.popBindings ? await i.chain.executable() : null;
  const wasm = exe ? wasmOf(exe) : null;
  if (i.pinnedWasm) {
    if (exe && exe.kind !== "wasm") {
      throw new Error(`the executable of contract ${i.chain.contractId} ${NOT_PLAIN_WASM}: it is ${notPlainWasm(exe)}; do not act on this instance and tell the operator`);
    }
    if (wasm === null || !i.pinnedWasm.includes(wasm)) {
      throw new Error(`the contract ${i.chain.contractId} runs wasm ${wasm ?? "(unknown)"}, which is not a pinned build of deployments/warrant-wasm.json: run git pull; if it is still not pinned, do not act on this instance and tell the operator`);
    }
  }
  const cfg = await i.chain.config();
  const ctx: GuardianContext = {
    home: i.home,
    identity: i.identity,
    instance: i.instance,
    chain: i.chain,
    transfers: i.transfers,
    index: me ? me.index : 0,
    joining,
    departed,
    staleInstance,
    guardians,
    instanceBytes: instanceCtx(networkId(TESTNET.passphrase), i.chain.contractId),
    publicTrail: cfg.profile.publicTrail,
    mode: cfg.mode,
    registry: cfg.registry,
    auditorId: cfg.auditorId,
    popBinding: (wasm !== null && i.popBindings?.[wasm]) || "rfc9591",
    tokenCheck: i.token ? await instanceBinding(i.instance, cfg, i.token) : null,
  };
  if (!departed) await adoptGeneration(ctx);
  return ctx;
}

const shortId = (c: string) => `${c.slice(0, 6)}...${c.slice(-4)}`;

/**
 * Whether the instance file's registry, auditor id and token are the ones on
 * chain: the registry and auditor id of the contract's own config, and a token
 * that runs the pinned code of OpenZeppelin's confidential token, wired to that
 * registry and to a verifier pinned by address, with the SDK's verification
 * keys and no admin or role (chain/token-rules.ts).
 * The review reads transfers from this token, so a file that names another
 * contract would make any R_e look like a transfer on chain.
 */
async function instanceBinding(inst: DeployedInstance, cfg: Config, src: { read: ContractReader; pins: TokenPins }): Promise<Check> {
  const fail = (en: string, pt: string): Check => ({ id: "token", ok: false, en: `${en}. Do not approve; tell the operator`, pt: `${pt}. Não aprove; avise o operador` });
  if (inst.registry !== cfg.registry) {
    return fail(
      `the instance file names the registry ${inst.registry}, but the contract's config on chain says ${cfg.registry}: the file was changed or is stale (run git pull)`,
      `o arquivo da instância diz que o registro é ${inst.registry}, mas a configuração do contrato na rede diz ${cfg.registry}: o arquivo foi mudado ou está velho (rode git pull)`,
    );
  }
  if (inst.auditorId !== cfg.auditorId) {
    return fail(
      `the instance file names auditor id ${inst.auditorId}, but the contract's config on chain says ${cfg.auditorId}: the file was changed or is stale (run git pull)`,
      `o arquivo da instância diz que o auditor id é ${inst.auditorId}, mas a configuração do contrato na rede diz ${cfg.auditorId}: o arquivo foi mudado ou está velho (rode git pull)`,
    );
  }
  const t = inst.token;
  let problem;
  try {
    problem = tokenProblem(await readTokenWiring(src.read, t), cfg.registry, src.pins);
  } catch (err) {
    return fail(`the token ${t} could not be read on the network (${errorMessage(err)}): nothing confirms that its transfers are real; run the command again later`, `não deu para ler o token ${t} na rede (${errorMessage(err)}): nada confirma que as transferências dele são reais; rode o comando de novo mais tarde`);
  }
  if (problem) {
    const m = tokenProblemText(problem, t, cfg.registry);
    return fail(m.en, m.pt);
  }
  return {
    id: "token",
    ok: true,
    en: `token ${shortId(t)} on chain: the pinned code of OpenZeppelin's confidential token, wired to this contract's registry ${shortId(cfg.registry)} and to a pinned verifier (deployments/confidential-token.json) with the SDK's verification keys, no admin and no account in any role; the instance file's registry and auditor id ${cfg.auditorId} match the contract's config`,
    pt: `token ${shortId(t)} na rede: o código fixado do token confidencial da OpenZeppelin, ligado ao registro deste contrato, ${shortId(cfg.registry)}, e a um verificador fixado (deployments/confidential-token.json) com as chaves de verificação do SDK, sem administrador e sem conta em nenhum papel; o registro e o auditor id ${cfg.auditorId} do arquivo da instância conferem com a configuração do contrato`,
  };
}

/**
 * The X25519 keys of the current guardians as the instance file lists them (N1). Round 2 of the DKG and every
 * delivery envelope are sealed to these, never to keys the network alone shows: the RPC is not authenticated.
 * The file lists the current guardians, or keeps them in previousGuardians while it already lists a
 * redistribution's new ones. When the network's current guardians are neither, nothing is sealed.
 */
export function fileGuardianKeys(ctx: GuardianContext): Map<number, Uint8Array> {
  return new Map(fileGuardianList(ctx, "refusing to seal for the guardians").map((f) => [f.index, x25519FromText(f.x25519)]));
}

/** The instance file's list (guardians, or previousGuardians) that is exactly the network's current guardians; else `refusing` is thrown. */
function fileGuardianList(ctx: GuardianContext, refusing: string): InstanceGuardian[] {
  let first = -1;
  for (const list of [ctx.instance.guardians, ctx.instance.previousGuardians ?? []]) {
    const bad = ctx.guardians.findIndex((g, k) => {
      const f = list[k];
      return !f || f.index !== g.index || f.address !== g.address || !same(x25519FromText(f.x25519), g.x25519);
    });
    if (bad < 0) return list;
    if (first < 0) first = bad;
  }
  throw new Error(
    `${refusing}: the network's guardian ${first + 1} is not the one the instance file ${ctx.instance.source} lists; run git pull, and if it still does not match, do not act on this instance and tell the operator`,
  );
}

/**
 * Whether the accuser signed the call that filed complaint `c` against this guardian (verification of Dec 20, K2
 * residue). The complaints come from the RPC: alone it could make one up for each honest dealer, by the other
 * honest guardian, and a malicious guardian, which holds the other point of each line, would then learn k. The
 * RPC cannot sign for an honest guardian: the transaction it reports must be one call to `complain` on this
 * contract with this epoch, the accuser's address in the instance file and this guardian, authorized by that
 * address for this network as the source that signed it or in a signed authorization entry (signedCall; round 3,
 * S2 and S3: sent through another account, a malicious accuser's complaints against both honest dealers went
 * unanswered and failed the epoch). Whether it entered a ledger is the RPC's word; an accuser that
 * signed it asked for the share anyway.
 */
async function complaintSigned(ctx: GuardianContext, epoch: number, c: Complaint): Promise<boolean> {
  const accuser = fileGuardianList(ctx, "refusing to answer a complaint").find((g) => g.index === c.by);
  if (!accuser) return false;
  const tx = await ctx.chain.complaintTx(epoch, c.by, ctx.index, c.filedAt).catch(() => null);
  if (tx === null) return false;
  return isSignedComplaint(tx.envelope, { passphrase: TESTNET.passphrase, contract: ctx.chain.contractId, epoch, accuser: accuser.address, against: ctx.index, ledger: tx.ledger });
}

/** The latest redistribution ever proposed on this instance, if any. */
async function latestReshare(chain: WarrantApi): Promise<ReshareState | null> {
  let last: ReshareState | null = null;
  for (let id = 1; ; id += 1) {
    const r = await chain.reshareState(id);
    if (!r) return last;
    last = r;
  }
}

/**
 * Erases every reshare<id>.json no redistribution can still use: one that
 * was cancelled (or is unknown), and one that completed and is already
 * adopted, or did not make the current generation. A new share of a
 * cancelled redistribution lies on a line of its own: two of them give k, so
 * none stays on disk. Returns the ids erased.
 */
export async function sweepPendingShares(chain: WarrantApi, home: string): Promise<number[]> {
  const contract = chain.contractId;
  const ids = listPendingShares(home, contract);
  if (ids.length === 0) return [];
  const cur = await chain.generation();
  const made = cur > 1 ? ((await chain.generationInfo(cur))?.reshare ?? null) : null;
  const stored = loadShare(home, contract);
  const adopted = stored !== null && (stored.generation ?? 1) >= cur;
  const out: number[] = [];
  for (const id of ids) {
    const r = await chain.reshareState(id);
    const live = r !== null && (r.phase === "Voting" || r.phase === "Dealing");
    const toAdopt = r !== null && r.phase === "Completed" && id === made && !adopted;
    if (!live && !toAdopt) {
      deletePendingShare(home, contract, id);
      out.push(id);
    }
  }
  return out;
}

/** Deletes the consent record of every redistribution no longer voting or dealing. */
export async function sweepConsents(chain: WarrantApi, home: string): Promise<void> {
  const contract = chain.contractId;
  for (const id of listConsents(home, contract)) {
    const r = await chain.reshareState(id);
    if (r === null || (r.phase !== "Voting" && r.phase !== "Dealing")) deleteConsent(home, contract, id);
  }
}

const signer = (ctx: GuardianContext): Keypair => ctx.identity.keypair;
const link = (tx: TxResult) => explorerTx(tx.hash);

// ---------------------------------------------------------------- DKG

export type DkgOutcome =
  | { kind: "acted"; step: DkgStep; tx: TxResult }
  | { kind: "complained"; against: number; tx: TxResult }
  /**
   * `refused`: a complaint by `by` is left unanswered, a point was already revealed to `revealed` this epoch.
   * `unsigned`: a complaint by that guardian is left unanswered, the RPC shows no transaction it signed to file it.
   * `unbacked`: the share that dealer sent does not verify, but the RPC shows no round it signed: no complaint yet.
   * `unverified`: the share that dealer sent does not verify, and the RPC shows its round authorized in a form this
   * command cannot verify (`why`): no confirmation and no complaint; the key of this epoch must not be used.
   */
  | {
      kind: "waiting";
      step: DkgStep;
      refused?: { by: number; revealed: number };
      unsigned?: number;
      unbacked?: number;
      unverified?: { dealer: number; why: UnverifiedRound };
    }
  /** `setAside`: a stored share that did not match K_i was moved aside, and this guardian gets a new share in redistribution `reshare`. */
  | { kind: "done"; key: string; link: string; setAside?: { file: string; reshare: number; index: number } };

const dkgParams = (ctx: GuardianContext, epoch: number): DkgParams => ({ n: 3, t: 2, ctx: dkgCtx(ctx.instanceBytes, epoch) });
const shareInfo = (ctx: GuardianContext, epoch: number, dealer: number, to: number) => concat(utf8("WARRANT_DKG_SHARE_V1"), dkgCtx(ctx.instanceBytes, epoch), be32(dealer), be32(to));

/** The dealing of a stored polynomial (fresh nonce for the proof). */
function dealingOf(index: number, coeffs: bigint[], params: DkgParams) {
  let k = 0;
  return deal(index, params, () => (k < coeffs.length ? coeffs[k++]! : secureScalar()));
}

const RECOVERY = 'To get a new share, two current guardians name you again with your card in a redistribution, and this command then receives it (docs/KEY_LIFECYCLE.md, "Lose one share").';
const LOST = "this computer has no DKG polynomial for a round already on chain (was ~/.warrant deleted or copied from elsewhere?). Tell the operator of the instance.";

/** Guardians not disqualified that have not done `done`. */
const missing = (st: DkgStatus, done: number[]) => [1, 2, 3].filter((j) => !st.disqualified.includes(j) && !done.includes(j));

/** Waiting on another guardian's step: once the DKG stood still for DKG_STEP_WINDOW, anyone moves it on with dkg_timeout. */
async function waitOrTimeout(ctx: GuardianContext, st: DkgStatus, step: DkgStep): Promise<DkgOutcome> {
  if (!st.complaints.some((c) => c.outcome === "Open") && (await ctx.chain.now()) > st.updatedAt + DKG_STEP_WINDOW) {
    const tx = await ctx.chain.dkgTimeout(signer(ctx), st.epoch);
    return { kind: "acted", step: "timeout", tx };
  }
  return { kind: "waiting", step };
}

/** `unbacked`: dealer's share does not verify, but no round it signed is found yet: no complaint on the RPC's word alone. */
type Shares =
  | { kind: "ok"; share: bigint }
  | { kind: "complain"; against: number }
  | { kind: "waiting" }
  | { kind: "unbacked"; dealer: number }
  | { kind: "unverified"; dealer: number; why: UnverifiedRound };

/**
 * k_me over the dealers not disqualified: each share opened from its box (or
 * taken from the answer to my complaint, or from my own polynomial) and
 * checked against its dealer's commitments.
 */
async function shareOverQual(ctx: GuardianContext, st: DkgStatus, coeffs: bigint[] | null): Promise<Shares> {
  const { chain, index: me } = ctx;
  const epoch = st.epoch;
  const params = dkgParams(ctx, epoch);
  const dealings: PublicDealing[] = [];
  const received = new Map<number, bigint>();
  for (let j = 1; j <= 3; j += 1) {
    if (st.disqualified.includes(j)) continue; // out of the key (QUAL)
    const d = await chain.dealing(epoch, j);
    if (!d) return { kind: "waiting" };
    const pub: PublicDealing = { dealer: j, commitments: [pointFromBytes(d.a0), pointFromBytes(d.a1)], pok: proofFromBytes(d.pok) };
    // A complaint of mine against j that was answered: the revealed share was checked on chain against j's commitments.
    const answered = st.complaints.find((c) => c.by === me && c.against === j);
    let share: bigint | null = null;
    if (answered?.share) share = bytesToBigInt(answered.share);
    else if (j === me) {
      if (!coeffs) throw new Error(LOST);
      share = dealingOf(me, coeffs, params).shares.get(me)!;
    } else {
      const box = d.shares.find((s) => s.to === me);
      try {
        share = box ? bytesToBigInt(openSealed(ctx.identity.box, box.ciphertext, shareInfo(ctx, epoch, j, me))) : null;
      } catch {
        share = null;
      }
    }
    if (share === null || !verifyDealing(pub, params) || !verifyShare(pub, me, share)) {
      // One complaint per dealer and epoch: never a second one (the contract would refuse it on every run).
      if (answered) throw new Error(`the share guardian ${j} revealed on chain does not verify on this computer. Tell the operator of the instance.`);
      const backed = await signedRoundsFail(ctx, epoch, j);
      if (backed === "none") return { kind: "unbacked", dealer: j };
      if (backed !== "fail") return { kind: "unverified", dealer: j, why: backed };
      return { kind: "complain", against: j };
    }
    dealings.push(pub);
    received.set(j, share);
  }
  return { kind: "ok", share: finalShareQualified(me, params, dealings, received) };
}

/**
 * Before a complaint against dealer `j` (verification of Dec 20, K2 residue): the round 1 and round 2 that `j`
 * signed, as the RPC reports their transactions, must fail the same check. "fail" when they do; "none" when the RPC
 * shows no such rounds (yet: an event the RPC has not indexed, or a lie), and the command waits and looks again;
 * when they verify, the RPC showed something else, and this throws. When the RPC shows `j`'s round authorized in a
 * form this command cannot verify (unverifiedDealerCall: another signer of `j`'s account, a format newer than the
 * SDK, or a lie), that form (round 3d): no complaint either, and the key of this epoch must not be used. Nothing is
 * filed but on "fail". A complaint makes
 * `j` reveal a point of its line in clear. A lying RPC that showed an honest guardian a round `j` did not post
 * would get a signed complaint, hence that point, and with one malicious guardian (which holds another point of
 * each line) `a_j0`. An honest dealer never signs a bad round, so an honest guardian never complains against one.
 * The dealer's address is the instance file's.
 */
async function signedRoundsFail(ctx: GuardianContext, epoch: number, j: number): Promise<"fail" | "none" | UnverifiedRound> {
  const { chain, index: me } = ctx;
  const dealer = fileGuardianList(ctx, "refusing to complain").find((g) => g.index === j);
  const q = { passphrase: TESTNET.passphrase, contract: chain.contractId, epoch, dealer: dealer?.address ?? "" };
  const [t1, t2] = await Promise.all([chain.dkgRoundTx(1, epoch, j).catch(() => null), chain.dkgRoundTx(2, epoch, j).catch(() => null)]);
  const r1 = dealer && t1 !== null ? signedDkgRound1(t1.envelope, { ...q, ledger: t1.ledger }) : null;
  const r2 = dealer && t2 !== null ? signedDkgRound2(t2.envelope, { ...q, ledger: t2.ledger }) : null;
  if (r1 === null || r2 === null) {
    // Any transaction behind j's round event that is not j's round as signed here (round 4, T1 b: a call through a contract, say).
    const unverified = (t: SignedTx | null, r: unknown, method: string) => (dealer && t !== null && r === null ? unverifiedDealerCall(t.envelope, { ...q, ledger: t.ledger }, method) : null);
    return unverified(t1, r1, "post_dkg") ?? unverified(t2, r2, "post_dkg_shares") ?? "none";
  }
  let verifies = false;
  try {
    const pub: PublicDealing = { dealer: j, commitments: [pointFromBytes(r1.a0), pointFromBytes(r1.a1)], pok: proofFromBytes(r1.pok) };
    const box = r2.find((s) => s.to === me);
    const share = box ? bytesToBigInt(openSealed(ctx.identity.box, box.ciphertext, shareInfo(ctx, epoch, j, me))) : null;
    verifies = share !== null && verifyDealing(pub, dkgParams(ctx, epoch)) && verifyShare(pub, me, share);
  } catch {
    verifies = false; // points or a box the dealer signed that do not parse or open: the dealer's own fault
  }
  if (verifies)
    throw new Error(
      `the network shows guardian ${j}'s round 1 or round 2 other than the one guardian ${j} signed, which verifies: the RPC is not telling the truth, and nothing was filed. Do not act on this instance and tell the operator`,
    );
  return "fail";
}

/** One DKG action, or what it waits for. */
export async function dkgStep(ctx: GuardianContext): Promise<DkgOutcome> {
  const { chain, home, index: me } = ctx;
  const contract = chain.contractId;
  const epoch = await chain.epoch();
  const st = await chain.dkgStatus(epoch);
  const params = dkgParams(ctx, epoch);

  if (st.phase === "Confirmed") {
    const gk = await chain.groupKey();
    if (!gk) throw new Error("the DKG is confirmed but the contract has no group key");
    // The polynomials of epochs that failed are of no use any more; the key's own goes once the share is stored.
    eraseDkgPolynomials(home, contract, epoch);
    const fits = (k: bigint) => same(pointToBytes(mul(k, H)), gk.verification[me - 1]!);
    const stored = loadShare(home, contract);
    const named = async () => {
      const r = await chain.activeReshare();
      return r && r.newGuardians.some((c) => c.address === ctx.identity.address) ? r : null;
    };
    let setAside: { file: string; reshare: number; index: number } | undefined;
    if (!stored || stored.epoch !== epoch || !fits(stored.share)) {
      // A guardian back after the key was made without it, or a confirmation counted over a dealer set
      // that changed after the share was computed: the share is computed again over the final dealer set.
      const again = await shareOverQual(ctx, st, loadCoefficients(home, contract, epoch)).catch(() => null);
      if (again?.kind === "ok" && fits(again.share)) saveShare(home, contract, { epoch, index: me, share: again.share });
      else if (again?.kind === "unverified" && (!stored || stored.epoch !== epoch))
        // Round 3d: the key was made without this computer, and the dealer whose box failed authorized its round in a form this command cannot verify.
        throw new Error(
          `the group key was created without this computer's share, and guardian ${again.dealer}'s round is on the network but this computer cannot verify it was signed by guardian ${again.dealer}'s own key: either guardian ${again.dealer} or the RPC this computer reads is cheating. Do not use this key; check guardian ${again.dealer}'s round transactions (contract ${contract}, epoch ${epoch}, dealer ${again.dealer}: the dkg_round1 and dkg_round2 events) on another RPC or on Horizon before you redeploy the instance without guardian ${again.dealer}. Tell the operator of the instance`,
        );
      else if (!stored || stored.epoch !== epoch) {
        // A redistribution in progress names this guardian again: it gets a new share there (KEY_LIFECYCLE, a lost share).
        if (!(await named())) {
          const kept = unmatchedShares(home, contract);
          throw new Error(`the group key was created, but this computer has no share for it${kept.length > 0 ? ` (the one kept as ${kept.join(", ")} does not match K_i)` : ""}. ${RECOVERY} Tell the operator of the instance; 2 of 3 guardians still work.`);
        }
      } else {
        // A share that does not match K_i (a backup made before a redistribution, say) is never dealt. When a
        // redistribution names this guardian again, it is moved aside, unchanged, and goes only once the new
        // share is on chain (adoptGeneration); outside one, the command refuses as before.
        const r = await named();
        if (!r) throw new Error(`your stored share does not match K_i on chain. A backup made before a redistribution holds an old share, which is never used. ${RECOVERY} Tell the operator of the instance.`);
        setAside = { file: setAsideShare(home, contract), reshare: r.id, index: me };
      }
    }
    deleteCoefficients(home, contract, epoch);
    const tx = await chain.keySetTx();
    return { kind: "done", key: toHex(gk.key), link: tx ? explorerTx(tx) : explorerContract(contract), ...(setAside ? { setAside } : {}) };
  }

  // A guardian disqualified for missing a round no longer posts; it still holds a share of K.
  const out = st.disqualified.includes(me);

  if (!st.posted.includes(me) && !out) {
    const d = dealingOf(me, coefficientsFor(home, contract, epoch, me), params);
    const tx = await chain.postDkg(signer(ctx), epoch, pointToBytes(d.commitments[0]!), pointToBytes(d.commitments[1]!), proofToBytes(d.pok));
    return { kind: "acted", step: "round1", tx };
  }

  if (!st.shared.includes(me) && !out) {
    if (missing(st, st.posted).length > 0) return waitOrTimeout(ctx, st, "round1");
    const coeffs = loadCoefficients(home, contract, epoch);
    if (!coeffs) throw new Error(LOST);
    const mine = await chain.dealing(epoch, me);
    if (!mine || !same(mine.a0, pointToBytes(mul(coeffs[0]!, H)))) throw new Error(`the round 1 on chain is not this computer's polynomial. ${LOST}`);
    const d = dealingOf(me, coeffs, params);
    // To the instance file's keys only: two points of each line under keys the RPC chose would give it k (N1).
    const keys = fileGuardianKeys(ctx);
    const shares = ctx.guardians
      .filter((g) => g.index !== me)
      .map((g) => ({ to: g.index, ciphertext: sealTo(keys.get(g.index)!, scalarToBytes(d.shares.get(g.index)!), shareInfo(ctx, epoch, me, g.index)) }));
    const tx = await chain.postDkgShares(signer(ctx), epoch, shares);
    return { kind: "acted", step: "round2", tx };
  }

  // Accused: answer by revealing f_me(by); the contract checks it against round 1. Also after this
  // guardian's own confirmation: a complaint can land after it, and an unanswered one disqualifies the dealer.
  // The complaint comes from the RPC: never one "by" this guardian (the contract refuses those), only one the
  // accuser signed (complaintSigned), and at most one point of the polynomial per epoch, written down before it
  // goes out. One point of a line says nothing about a_me0 to anyone who does not hold a second one; a second
  // point would make the line public. A second complaint is left unanswered, and so is one nobody shows signed
  // (the contract then leaves this dealer out of the key a day later, the other two make it).
  const coeffs = loadCoefficients(home, contract, epoch);
  const accused = st.complaints.find((c) => c.against === me && c.outcome === "Open" && c.by !== me && c.by >= 1 && c.by <= 3);
  let refused: { by: number; revealed: number } | null = null;
  let unsigned: number | null = null;
  if (accused && coeffs) {
    const before = revealedTo(home, contract, epoch);
    if (before !== null && before !== accused.by) refused = { by: accused.by, revealed: before };
    else if (!(await complaintSigned(ctx, epoch, accused))) unsigned = accused.by;
    else {
      markRevealed(home, contract, epoch, accused.by);
      const share = dealingOf(me, coeffs, params).shares.get(accused.by)!;
      const tx = await chain.answerComplaint(signer(ctx), epoch, accused.by, scalarToBytes(share));
      return { kind: "acted", step: "answer", tx };
    }
  }
  const next = await afterAnswers(ctx, st, coeffs);
  if (next.kind !== "waiting") return next;
  return { ...next, ...(refused ? { refused } : {}), ...(unsigned !== null ? { unsigned } : {}) };
}

/** The rest of a DKG step once complaints against this guardian are answered (or refused). */
async function afterAnswers(ctx: GuardianContext, st: DkgStatus, coeffs: bigint[] | null): Promise<DkgOutcome> {
  const { chain, home, index: me } = ctx;
  const contract = chain.contractId;
  const epoch = st.epoch;
  const out = st.disqualified.includes(me);

  if (!st.confirmed.includes(me)) {
    if (missing(st, st.posted).length > 0) return waitOrTimeout(ctx, st, "round1");
    if (missing(st, st.shared).length > 0) return waitOrTimeout(ctx, st, "round2");
    if (!coeffs && !out) throw new Error(LOST);
    // Own complaint unanswered: after the window it is decided against the silent dealer.
    const pending = st.complaints.find((c) => c.by === me && c.outcome === "Open");
    if (pending) {
      if ((await chain.now()) <= pending.filedAt + DKG_ANSWER_WINDOW) return { kind: "waiting", step: "answer" };
      const tx = await chain.resolveComplaint(signer(ctx), epoch, me, pending.against);
      return { kind: "acted", step: "resolve", tx };
    }
    if (st.complaints.some((c) => c.outcome === "Open")) return { kind: "waiting", step: "answer" };
    const r = await shareOverQual(ctx, st, coeffs);
    if (r.kind === "waiting") return { kind: "waiting", step: "round1" };
    if (r.kind === "unbacked") return { kind: "waiting", step: "round2", unbacked: r.dealer };
    if (r.kind === "unverified") return { kind: "waiting", step: "round2", unverified: { dealer: r.dealer, why: r.why } };
    if (r.kind === "complain") {
      const tx = await chain.complain(signer(ctx), epoch, r.against);
      return { kind: "complained", against: r.against, tx };
    }
    saveShare(home, contract, { epoch, index: me, share: r.share });
    const tx = await chain.confirmDkg(signer(ctx), epoch);
    return { kind: "acted", step: "confirm", tx };
  }

  return waitOrTimeout(ctx, st, "confirm");
}

export interface RunOptions {
  waitSeconds: number;
  emit: (e: GuardianEvent) => void;
  sleep?: (seconds: number) => Promise<void>;
  /** The clock the wait is measured on, in milliseconds (Date.now; the tests give their own, moved by `sleep`). */
  clock?: () => number;
}

/**
 * How many more steps a run takes once its wait is over, when every look at the chain finds one to take: enough
 * for a single run of `next` to go through the DKG rounds and the proof of possession, and a bound on a run whose
 * transactions the network keeps taking and never records (it would otherwise act again forever).
 */
export const STEPS_PAST_WAIT = 8;

/** DKG steps until the key exists or the wait runs out. */
export async function runDkg(ctx: GuardianContext, o: RunOptions): Promise<"done" | "waiting"> {
  const clock = o.clock ?? Date.now;
  const deadline = clock() + o.waitSeconds * 1000;
  const sleep = o.sleep ?? realSleep;
  let pastWait = 0;
  // Every branch looks at the wait: one that acts goes on at once, but only STEPS_PAST_WAIT times after the wait is over.
  const over = () => clock() >= deadline && ++pastWait > STEPS_PAST_WAIT;
  let lastWait = "";
  let acted = false;
  let blamedTold = false;
  let refusedTold = 0;
  let unsignedTold = 0;
  let unbackedTold = 0;
  let unverifiedTold = 0;
  for (;;) {
    const r = await dkgStep(ctx);
    if (r.kind === "acted") {
      acted = true;
      o.emit({ kind: "dkg-acted", step: r.step, link: link(r.tx) });
      if (over()) return "waiting";
      continue;
    }
    if (r.kind === "complained") {
      acted = true;
      o.emit({ kind: "dkg-complaint", against: r.against, link: link(r.tx) });
      if (over()) return "waiting";
      continue;
    }
    if (r.kind === "done") {
      if (r.setAside) o.emit({ kind: "share-set-aside", id: r.setAside.reshare, file: r.setAside.file, index: r.setAside.index });
      let link = r.link;
      if (ctx.mode === "Bound") {
        // The key is final once the quorum proved possession of it to the #983 registry.
        // A run that waits commits only within its wait, and stays past it while its commitment stands alone (at most
        // until the session window ends, when popStep withdraws it): the guardian answers when the set closes (verification of Dec 20, N4).
        const p = await popStep(ctx, { commit: o.waitSeconds === 0 || clock() < deadline });
        if (p.kind === "acted") {
          acted = true;
          o.emit({ kind: "pop-acted", step: p.step, session: p.session, link: explorerTx(p.tx.hash), silent: p.silent });
          if (over()) return "waiting";
          continue;
        }
        if (p.kind === "waiting" || p.kind === "blamed") {
          if (p.kind === "blamed" && !blamedTold) o.emit({ kind: "pop-blamed" });
          if (p.kind === "blamed") blamedTold = true;
          const step = p.kind === "waiting" ? p.step : "pop2";
          if (lastWait !== step) o.emit({ kind: "dkg-waiting", step });
          lastWait = step;
          const holding = p.kind === "waiting" && p.holding === true && o.waitSeconds > 0;
          if (clock() >= deadline && !holding) return "waiting";
          await sleep(POLL_SECONDS);
          continue;
        }
        if (p.leftOut && !blamedTold && loadTold(ctx.home, ctx.chain.contractId).groupKey !== r.key) {
          o.emit({ kind: "pop-blamed" });
          blamedTold = true;
        }
        if (!p.inRegistry) o.emit({ kind: "key-pending" });
        const tx = p.inRegistry ? await ctx.chain.keySetTx() : null;
        link = tx ? explorerTx(tx) : explorerContract(ctx.chain.contractId);
      }
      // Said in the run that took part in the end of the DKG, or else in the next run; not after that.
      const told = loadTold(ctx.home, ctx.chain.contractId);
      if (acted || lastWait !== "" || told.groupKey !== r.key) {
        o.emit({ kind: "dkg-done", key: r.key, link });
        saveTold(ctx.home, ctx.chain.contractId, { ...told, groupKey: r.key });
      }
      return "done";
    }
    if (r.refused && refusedTold !== r.refused.by) o.emit({ kind: "dkg-answer-refused", epoch: (await ctx.chain.epoch()), by: r.refused.by, revealed: r.refused.revealed });
    if (r.refused) refusedTold = r.refused.by;
    if (r.unsigned !== undefined && unsignedTold !== r.unsigned) o.emit({ kind: "dkg-answer-unsigned", epoch: await ctx.chain.epoch(), by: r.unsigned });
    if (r.unsigned !== undefined) unsignedTold = r.unsigned;
    if (r.unbacked !== undefined && unbackedTold !== r.unbacked) o.emit({ kind: "dkg-complaint-unbacked", epoch: await ctx.chain.epoch(), dealer: r.unbacked });
    if (r.unbacked !== undefined) unbackedTold = r.unbacked;
    if (r.unverified && unverifiedTold !== r.unverified.dealer) o.emit({ kind: "dkg-dealer-unverified", contract: ctx.chain.contractId, epoch: await ctx.chain.epoch(), dealer: r.unverified.dealer, why: r.unverified.why });
    if (r.unverified) unverifiedTold = r.unverified.dealer;
    if (lastWait !== r.step) o.emit({ kind: "dkg-waiting", step: r.step });
    lastWait = r.step;
    if (clock() >= deadline) return "waiting";
    await sleep(POLL_SECONDS);
  }
}

// ---------------------------------------------------------------- proof of possession (bound mode)

export type PopOutcome =
  | { kind: "acted"; step: PopStepName; session: number; tx: TxResult; silent: number[] }
  /** `holding`: this guardian's commitment stands alone in the session; leaving now would let a signer that closes the set later get it blamed. */
  | { kind: "waiting"; step: "pop1" | "pop2"; session: number; holding?: boolean }
  /** The contract left this guardian out of the current session (a wrong partial in this epoch, or silence after committing in the session before). */
  | { kind: "blamed"; session: number }
  /** The proof exists; `leftOut` when the contract left this guardian out of it. */
  | { kind: "done"; inRegistry: boolean; leftOut: boolean };

const popCtx = (ctx: GuardianContext, epoch: number, session: number, key: Uint8Array): PopSessionContext => ({
  instance: ctx.instanceBytes,
  epoch,
  session,
  registry: ctx.registry,
  auditorId: ctx.auditorId,
  key: pointFromBytes(key),
  binding: ctx.popBinding,
});

const popSet = (ps: PopState): [PopCommitment, PopCommitment] => signerSet(ps.commitments.map((c) => ({ guardian: c.guardian, D: pointFromBytes(c.d), E: pointFromBytes(c.e) })));

/**
 * One step of the threshold proof of possession of the group key (FROST
 * style, two rounds, the contract as message board), or what it waits for.
 * The nonces of a commitment are written to ~/.warrant before it is sent and
 * answer only the session in which that commitment stands on chain, and one
 * challenge ever: the response is checked here against K_i and written down,
 * with the nonces erased, before it is sent. A session whose
 * signer set has stood still for POP_SESSION_TIMEOUT is restarted by whoever
 * runs next (the contract blames a signer that committed and stayed silent
 * while the other answered).
 */
export async function popStep(ctx: GuardianContext, o: { commit?: boolean } = {}): Promise<PopOutcome> {
  const { chain, home, index: me } = ctx;
  const contract = chain.contractId;
  const gk = await chain.groupKey();
  if (!gk) throw new Error("the DKG is confirmed but the contract has no group key");
  const epoch = gk.epoch;
  const ps = await chain.popState(epoch);
  const leftOut = ps !== null && ps.blamed.includes(me);
  if (await chain.popProof(epoch)) {
    deletePopNonces(home, contract, epoch);
    return { kind: "done", inRegistry: gk.inRegistry, leftOut };
  }
  if (!ps) return { kind: "waiting", step: "pop1", session: 0 };
  const restart = async (): Promise<PopOutcome | null> => {
    if ((await chain.now()) <= ps.openedAt + POP_SESSION_TIMEOUT) return null;
    const silent = ps.responses.length > 0 ? ps.signers.filter((g) => !ps.responses.some((r) => r.guardian === g) && !ps.blamed.includes(g)) : [];
    const tx = await tolerate(chain.popRestart(signer(ctx), epoch), ["PopSessionActive", "PopNotOpen"]);
    return tx ? { kind: "acted", step: "restart", session: ps.session, tx, silent } : { kind: "waiting", step: "pop1", session: ps.session + 1 };
  };

  if (ps.signers.length === 0) {
    // Round 1: the first two commitments fix the signer set.
    if (ps.blamed.includes(me)) return { kind: "blamed", session: ps.session };
    if (ps.commitments.some((c) => c.guardian === me)) {
      // A lone commitment past the session window is withdrawn: this guardian restarts the session (nobody answered,
      // so nobody is blamed), and a signer that closes the set later cannot pair with it once it has gone (verification of Dec 20, N4).
      // A restart the contract refused (the set closed meanwhile, or the proof is done) is looked at again on the next poll.
      const r = await restart();
      if (r?.kind === "acted") return r;
      return { kind: "waiting", step: "pop1", session: ps.session, holding: true };
    }
    // A run past its wait makes no new commitment: it could not stay for the answer.
    if (o.commit === false) return { kind: "waiting", step: "pop1", session: ps.session };
    const share = loadShare(home, contract);
    if (!share || share.epoch !== epoch) throw new Error(`this computer has no share for key epoch ${epoch}`);
    const n = popNoncesFor(home, contract, epoch, ps.session, me, share.share);
    try {
      const tx = await chain.popCommit(signer(ctx), epoch, pointToBytes(n.D), pointToBytes(n.E));
      return { kind: "acted", step: "commit", session: ps.session, tx, silent: [] };
    } catch (err) {
      // Two other guardians fixed the set first: not an error, this session is theirs.
      if (err instanceof ContractError && ["PopNotOpen", "NotSigner"].includes(err.errorName)) return { kind: "waiting", step: "pop2", session: ps.session };
      throw err;
    }
  }

  // Round 2: the signer set {a, b}, R and the registry's challenge are fixed.
  const answered = ps.responses.some((r) => r.guardian === me);
  if (!ps.signers.includes(me) || answered) {
    const r = await restart();
    if (r) return r;
    return ps.blamed.includes(me) ? { kind: "blamed", session: ps.session } : { kind: "waiting", step: "pop2", session: ps.session };
  }
  const mine = ps.commitments.find((c) => c.guardian === me)!;
  const stored = loadPopNonces(home, contract, epoch);
  const ours = stored !== null && same(pointToBytes(stored.nonces.D), mine.d) && same(pointToBytes(stored.nonces.E), mine.e);
  if (!ours) {
    // The commitment on chain is not one this computer can answer (nonces lost, or the folder came from elsewhere):
    // never answer with other nonces; once the window passes the session restarts.
    return (await restart()) ?? { kind: "waiting", step: "pop2", session: ps.session };
  }
  const set = popSet(ps);
  const setBytes = set.map((c) => ({ guardian: c.guardian, D: pointToBytes(c.D), E: pointToBytes(c.E) }));
  let s: bigint;
  if (stored.answered) {
    // This pair answered once. The same session and signer set: the same response again (the first may not have
    // landed). Any other set would be a second challenge for the same nonces, which gives the share away: never.
    const a = stored.answered;
    const sameSet = a.session === ps.session && a.set.length === setBytes.length && a.set.every((x, k) => x.guardian === setBytes[k]!.guardian && same(x.D, setBytes[k]!.D) && same(x.E, setBytes[k]!.E));
    if (!sameSet) return (await restart()) ?? { kind: "waiting", step: "pop2", session: ps.session };
    s = a.s;
  } else {
    const share = loadShare(home, contract);
    if (!share || share.epoch !== epoch) throw new Error(`this computer has no share for key epoch ${epoch}`);
    const pctx = popCtx(ctx, epoch, ps.session, gk.key);
    s = popRespond(pctx, me, share.share, stored.nonces, set);
    if (!verifyPopPartial(pctx, me, s, pointFromBytes(gk.verification[me - 1]!), set)) throw new Error("internal error: a proof-of-possession response did not verify");
    // Written down, with d and e erased, before it goes out.
    markPopAnswered(home, contract, epoch, { session: ps.session, set: setBytes, s });
  }
  const tx = await chain.popRespond(signer(ctx), epoch, scalarToBytes(s));
  if (!tx.accepted) throw new Error(`the contract refused this guardian's proof-of-possession response in session ${ps.session}. Tell the operator of the instance.`);
  return { kind: "acted", step: "respond", session: ps.session, tx, silent: [] };
}

// ---------------------------------------------------------------- review

export type CheckId = "token" | "scope-seal" | "event" | "time-lock" | "authority-pop" | "authority-label" | "legal-basis" | "dates" | "share" | "extension-order" | "extension-date";

export interface Check {
  id: CheckId;
  ok: boolean;
  en: string;
  pt: string;
}

/** A one-line note in a review: something seen and set aside, not a check. */
export interface Note {
  en: string;
  pt: string;
}

/** The authority's pending request to move the notice date, as a guardian sees it. */
export interface ExtensionReview {
  newNoticeAt: number;
  orderHash: string;
  /** The new order's text from the instance file, or null when it is not there. */
  orderText: string | null;
  requestedAt: number;
  /** Guardians who already voted for this request. */
  votes: number[];
  myVote: boolean;
  checks: Check[];
  allOk: boolean;
  notes: Note[];
}

export interface AppliedExtension {
  previousNoticeAt: number;
  newNoticeAt: number;
  orderHash: string;
  orderText: string | null;
  approvers: number[];
  recordedAt: number;
}

export interface Review {
  id: number;
  warrant: Warrant;
  status: WarrantStatus;
  now: number;
  authority: { address: string; record: Authority | null; label: string | null };
  /**
   * Approving this warrant also endorses its authority on chain: it is still
   * pending and this guardian has not endorsed it (audit G8). The question
   * must say so, and approveAndDeliver endorses only when told (audit G4).
   */
  endorses: boolean;
  /**
   * `text` only when it checks against the commitment on chain. `state`:
   * "sealed" (opened from this guardian's own box; secret until the notice
   * date), "published" (published at the notice date), null (not readable).
   */
  legalBasis: { hash: string; text: string | null; state: "sealed" | "published" | null };
  items: ScopeItem[] | null;
  transfers: (FoundTransfer | null)[];
  checks: Check[];
  allOk: boolean;
  /** Entries of the instance file set aside (one that does not open its commitment is not the order). */
  notes: Note[];
  myVote: "approved" | "rejected" | null;
  /** The pending extension request, if any; its checks do not count in allOk. */
  extension: ExtensionReview | null;
  extensions: AppliedExtension[];
}

const scopeInfo = (ctx: GuardianContext, w: Warrant) => scopeEnvelopeInfo(ctx.instanceBytes, w.authority, w.legalBasisHash, w.scopeHash);
const bundleInfo = (ctx: GuardianContext, id: number, guardian: number) => concat(utf8("WARRANT_BUNDLE_ENVELOPE_V1"), ctx.instanceBytes, be32(id), be32(guardian));

/** The sealed scope opened with this guardian's slot (index - 1), if it opens under this warrant's authority and legal basis and matches scope_hash. */
async function openScope(ctx: GuardianContext, id: number, w: Warrant, me = ctx.index): Promise<{ items: ScopeItem[]; salt: Uint8Array } | null> {
  try {
    const env = await ctx.chain.envelope(id);
    const s = decodeScope(openEnvelope(ctx.identity.box, me - 1, env, scopeInfo(ctx, w)));
    return same(scopeHash(s.items, s.salt), w.scopeHash) ? s : null;
  } catch {
    return null;
  }
}

async function getWarrant(ctx: GuardianContext, id: number): Promise<Warrant> {
  const w = await ctx.chain.warrant(id);
  if (!w) throw new Error(`warrant ${id} does not exist in ${ctx.chain.contractId} (there are ${await ctx.chain.warrantCount()})`);
  return w;
}

export async function reviewWarrant(ctx: GuardianContext, id: number): Promise<Review> {
  const w = await getWarrant(ctx, id);
  const status = await ctx.chain.status(id);
  const now = await ctx.chain.now();
  const checks: Check[] = [];
  if (ctx.tokenCheck) checks.push(ctx.tokenCheck);

  const scope = await openScope(ctx, id, w);
  checks.push(
    scope
      ? { id: "scope-seal", ok: true, en: `sealed scope opens with your key and matches scope_hash ${shortHex(w.scopeHash)}`, pt: `o escopo lacrado abre com a sua chave e confere com o scope_hash ${shortHex(w.scopeHash)}` }
      : { id: "scope-seal", ok: false, en: "the sealed scope does not open with your key, or does not match scope_hash", pt: "o escopo lacrado não abre com a sua chave, ou não confere com o scope_hash" },
  );

  const found: (FoundTransfer | null)[] = [];
  if (scope && scope.items.length === 0) checks.push({ id: "event", ok: false, en: "the scope has no event", pt: "o escopo não tem nenhuma transferência" });
  for (const it of scope?.items ?? []) {
    // A transfer the archive cannot have confirmed (audit G2), or a lookup that fails, is a failed check, not a crash of the review.
    let t: FoundTransfer | null = null;
    let refused: string | null = null;
    try {
      t = await ctx.transfers.transferAt(it.event);
    } catch (err) {
      refused = errorMessage(err);
    }
    found.push(t);
    if (refused !== null) {
      checks.push({ id: "event", ok: false, en: `event ${eventLabel(it.event)}: not confirmed (${refused})`, pt: `transferência ${eventLabel(it.event)}: não confirmada (${refused})` });
      continue;
    }
    const ok = t !== null && same(pointToBytes(t.transfer.rE), it.rE);
    const whereEn = t ? ` (ledger ${t.ledger}, from ${t.transfer.from.slice(0, 6)}... to ${t.transfer.to.slice(0, 6)}...)` : "";
    const wherePt = t ? ` (ledger ${t.ledger}, de ${t.transfer.from.slice(0, 6)}... para ${t.transfer.to.slice(0, 6)}...)` : "";
    // Older than the RPC window: read from the event archive, bound to the transaction the sender signed and confirmed by Horizon.
    const archived = t?.source === "archive";
    checks.push({
      id: "event",
      ok,
      en: t === null ? `event ${eventLabel(it.event)}: no such transfer on chain (or older than the RPC window)` : `event ${eventLabel(it.event)}: R_e ${ok ? "matches" : "DIFFERS FROM"} the transfer ${archived ? "in the event archive (older than the RPC window; signed by its sender and confirmed by the testnet's Horizon)" : "on chain"}${whereEn}`,
      pt: t === null ? `transferência ${eventLabel(it.event)}: não existe na rede (ou é mais antiga que a janela da RPC)` : `transferência ${eventLabel(it.event)}: o R_e ${ok ? "confere" : "NÃO confere"} com a transferência ${archived ? "do arquivo de eventos (mais antiga que a janela da RPC; assinada pelo remetente e confirmada pela Horizon da testnet)" : "na rede"}${wherePt}`,
    });
  }

  checks.push(
    w.sunsetAt === null
      ? { id: "time-lock", ok: true, en: "seal: no sunset requested; scope and bundles are sealed to the 3 guardians and the authority", pt: "selo: sem sunset; escopo e pacotes lacrados só para os 3 guardiões e a autoridade" }
      : {
          id: "time-lock",
          ok: false,
          en: `sunset: this warrant asks for a sunset (${when(w.sunsetAt, "en")}), but this version makes no time-locked (drand) copy, so nothing would open at that date. Reject it; the authority can open it again without a sunset`,
          pt: `sunset: esta ordem pede um sunset (${when(w.sunsetAt, "pt")}), mas esta versão não faz a cópia travada por tempo (drand), então nada abriria nessa data. Recuse; a autoridade pode abrir de novo sem sunset`,
        },
  );

  const auth = await ctx.chain.authority(w.authority);
  const label = ctx.instance.labels[w.authority] ?? null;
  // What vouches for an authority is the guardians' endorsement on chain (audit G4): two make it active.
  const by = auth?.approvals.join(", ") ?? "";
  const standing = !auth
    ? { en: "", pt: "" }
    : auth.state === "Active"
      ? { en: `active, endorsed on chain by guardians ${by}`, pt: `ativa, endossada na rede pelos guardiões ${by}` }
      : auth.approvals.length
        ? { en: `pending, endorsed on chain so far by guardian ${by} (two endorsements make it active)`, pt: `pendente, endossada na rede até agora pelo guardião ${by} (dois endossos a tornam ativa)` }
        : { en: "pending: no guardian has endorsed it yet", pt: "pendente: nenhum guardião a endossou ainda" };
  checks.push(
    auth
      ? {
          id: "authority-pop",
          ok: true,
          en: `authority registered with a proof of possession of its key ${shortHex(auth.key)}, checked on chain; ${standing.en}`,
          pt: `autoridade cadastrada com prova de posse da chave ${shortHex(auth.key)}, conferida na rede; ${standing.pt}`,
        }
      : { id: "authority-pop", ok: false, en: "the authority is not registered in the contract", pt: "a autoridade não está cadastrada no contrato" },
  );
  // The name is the authority's own claim: any account registers itself under any name, and the authority's command
  // writes it into the instance file (audit G4). Checked here is only that it is the name whose hash is on chain.
  if (auth && label !== null) {
    const ok = same(sha256(utf8(label)), auth.labelHash);
    // Quoted on one line, as everywhere the name is shown (verification of Dec 20, round 2, I8).
    const shown = terminalLine(label);
    checks.push({
      id: "authority-label",
      ok,
      en: `the name "${shown}", as the authority itself declared it, ${ok ? "matches" : "does NOT match"} its hash on chain (this checks the spelling, not who the authority is)`,
      pt: `o nome "${shown}", como a própria autoridade o declarou, ${ok ? "confere" : "NÃO confere"} com o hash na rede (isso confere a grafia, não quem ela é)`,
    });
  } else if (auth) {
    checks.push({
      id: "authority-label",
      ok: false,
      en: "the instance file has no name for this authority (the chain keeps only its hash), so this review cannot say who asks. Run git pull; if it is still unnamed, reject",
      pt: "o arquivo da instância não tem o nome desta autoridade (a rede guarda só o hash dele), então esta revisão não diz quem pede. Rode git pull; se continuar sem nome, recuse",
    });
  }
  // Mirrors approveAndDeliver: a pending authority this guardian has not endorsed is endorsed by its approval.
  const endorses = auth !== null && auth.state === "Pending" && !auth.approvals.includes(ctx.index) && !w.approvals.includes(ctx.index);

  const legalHash = toHex(w.legalBasisHash);
  const legal = readOrder(ctx, w, w.legalBasisHash, now, "legal-basis");
  checks.push(legal.check);

  const open = w.decision === "Pending";
  const datesOk = !open || (now <= w.expiresAt && w.expiresAt <= w.noticeAt);
  checks.push({
    id: "dates",
    ok: datesOk,
    en: datesOk ? "dates: the request is still open and expires before the notice date" : "dates: the request has expired",
    pt: datesOk ? "datas: o pedido está aberto e vence antes da data de aviso" : "datas: o pedido já venceu",
  });

  const share = loadShare(ctx.home, ctx.chain.contractId);
  const shareOk = share !== null && share.epoch === w.epoch;
  checks.push({
    id: "share",
    ok: shareOk,
    en: shareOk ? `your share for key epoch ${w.epoch} is on this computer` : `this computer has no share for key epoch ${w.epoch}`,
    pt: shareOk ? `a sua parte da chave (época ${w.epoch}) está neste computador` : `este computador não tem a sua parte da chave (época ${w.epoch})`,
  });

  const request = await ctx.chain.extensionRequest(id);
  const extensions = (await ctx.chain.extensions(id)).map((x) => ({
    previousNoticeAt: x.previousNoticeAt,
    newNoticeAt: x.newNoticeAt,
    orderHash: toHex(x.orderHash),
    orderText: readOrder(ctx, w, x.orderHash, now, "extension-order").text,
    approvers: x.approvers,
    recordedAt: x.recordedAt,
  }));
  return {
    id,
    warrant: w,
    status,
    now,
    authority: { address: w.authority, record: auth, label },
    endorses,
    legalBasis: { hash: legalHash, text: legal.text, state: legal.state },
    items: scope?.items ?? null,
    transfers: found,
    checks,
    allOk: checks.every((c) => c.ok),
    notes: legal.notes,
    myVote: w.approvals.includes(ctx.index) ? "approved" : w.rejections.includes(ctx.index) ? "rejected" : null,
    extension: request ? await extensionReview(ctx, id, w, request, now) : null,
    extensions,
  };
}

/** The text of one court order of warrant `w` and the check of it, as `readOrder` finds it. */
interface OrderRead {
  text: string | null;
  state: "sealed" | "published" | null;
  check: Check;
  notes: Note[];
}

const ORDER_NAMES = {
  "legal-basis": { en: "the text of the legal basis", pt: "o texto da base legal", ptOf: "do texto da base legal" },
  "extension-order": { en: "the text of the new order", pt: "o texto da nova ordem", ptOf: "do texto da nova ordem" },
} as const;

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * A court order of warrant `w` (its legal basis, or an extension order) under
 * its commitment on chain. Before the notice date only this guardian's sealed
 * box counts: it must open with this guardian's key and match the commitment,
 * and the text must not be public yet (that would tip off the target). After
 * the notice date the text the authority published, with its salt, comes first.
 * An entry of the instance file that does not open the commitment (text and
 * salt, or an older run's text under the plain SHA-256) is not the order, so
 * it is no leak either: it is set aside with a note.
 */
function readOrder(ctx: GuardianContext, w: Warrant, commitment: Uint8Array, now: number, id: keyof typeof ORDER_NAMES): OrderRead {
  const n = ORDER_NAMES[id];
  const hash = toHex(commitment);
  const short = shortHex(hash);
  const notes: Note[] = [];
  const fail = (en: string, pt: string): OrderRead => ({ text: null, state: null, check: { id, ok: false, en, pt }, notes });
  const aside = () =>
    notes.push({
      en: `an entry under ${short} in the instance file does not open its commitment: set aside, it is not the order (tell the operator)`,
      pt: `uma entrada sob ${short} no arquivo da instância não abre o compromisso: ignorada, não é a ordem (avise o operador)`,
    });
  let published = ctx.instance.publishedDocuments[hash];
  if (published !== undefined) {
    let opens = false;
    try {
      opens = publishedOrderMatches(commitment, published.text, fromHex(published.salt));
    } catch {
      opens = false;
    }
    if (!opens) {
      aside();
      published = undefined;
    }
  }
  let legacy = ctx.instance.documents[hash];
  if (legacy !== undefined && !same(sha256(utf8(legacy)), commitment)) {
    aside();
    legacy = undefined;
  }
  if ((published !== undefined || legacy !== undefined) && now < w.noticeAt) {
    return fail(
      `${upper(n.en)} is public before the notice date: the instance file has it in the clear (commitment ${short}). That tips off the target; reject, and tell the operator`,
      `${upper(n.pt)} já está em claro no arquivo público da instância antes da data de aviso (compromisso ${short}): isso avisa o alvo antes da hora. Recuse e avise o operador`,
    );
  }
  if (published !== undefined) {
    return { text: published.text, state: "published", check: { id, ok: true, en: `${n.en}, published at the notice date, matches its commitment on chain ${short}`, pt: `${n.pt}, publicado na data de aviso, confere com o compromisso na rede ${short}` }, notes };
  }
  const doc = ctx.instance.sealedDocuments[hash];
  if (doc) {
    const hex = doc.boxes[String(ctx.index)];
    let box: Uint8Array | undefined;
    try {
      box = hex === undefined ? undefined : fromHex(hex);
    } catch {
      box = new Uint8Array(1);
    }
    const r = openOrderText(ctx.identity.box, ctx.index, box, ctx.instanceBytes, w.authority, commitment);
    if (r.ok) {
      return {
        text: r.text,
        state: "sealed",
        check: {
          id,
          ok: true,
          en: `${n.en} opens with your key and matches its commitment on chain ${short}; it stays sealed until the notice date`,
          pt: `${n.pt} abre com a sua chave e confere com o compromisso na rede ${short}; fica lacrado até a data de aviso`,
        },
        notes,
      };
    }
    if (r.reason === "missing") {
      return fail(`the instance file has no sealed copy of ${n.en} for you (commitment ${short}): run git pull, or tell the operator`, `o arquivo da instância não tem cópia lacrada ${n.ptOf} para você (compromisso ${short}): rode git pull, ou avise o operador`);
    }
    if (r.reason === "unopenable") {
      return fail(`${n.en} sealed for you does not open with your key (commitment ${short}): do not approve; tell the operator`, `${n.pt} lacrado para você não abre com a sua chave (compromisso ${short}): não aprove; avise o operador`);
    }
    return fail(`${n.en} sealed for you opens, but does NOT match its commitment on chain ${short}: do not approve; tell the operator`, `${n.pt} lacrado para você abre, mas NÃO confere com o compromisso na rede ${short}: não aprove; avise o operador`);
  }
  if (legacy !== undefined) {
    // Runs before the order texts were sealed kept them in the clear, under their plain SHA-256 (checked above).
    return { text: legacy, state: "published", check: { id, ok: true, en: `${n.en} is in the instance file in the clear (an older run) and matches its hash on chain`, pt: `${n.pt} está em claro no arquivo da instância (execução antiga) e confere com o hash na rede` }, notes };
  }
  return fail(`${n.en} (commitment ${short}) is not in the instance file: run git pull, or ask the authority to record it`, `${n.pt} (compromisso ${short}) não está no arquivo da instância: rode git pull, ou peça à autoridade que o registre`);
}

async function extensionReview(ctx: GuardianContext, id: number, w: Warrant, req: ExtensionRequest, now: number): Promise<ExtensionReview> {
  const hash = toHex(req.orderHash);
  const order = readOrder(ctx, w, req.orderHash, now, "extension-order");
  const text = order.text;
  const votes = (await ctx.chain.extensionVotes(id)).filter((v) => v.newNoticeAt === req.newNoticeAt && same(v.orderHash, req.orderHash)).map((v) => v.guardian);
  const checks: Check[] = [order.check];
  const dateOk = w.decision !== "Rejected" && now < w.noticeAt && req.newNoticeAt > w.noticeAt;
  checks.push({
    id: "extension-date",
    ok: dateOk,
    en: dateOk
      ? `the new notice date ${when(req.newNoticeAt, "en")} is later than the current one, ${when(w.noticeAt, "en")}, which has not passed`
      : `the extension cannot apply: the warrant is rejected, the current notice date has passed, or the new date is not later`,
    pt: dateOk
      ? `a nova data de aviso ${when(req.newNoticeAt, "pt")} é depois da atual, ${when(w.noticeAt, "pt")}, que ainda não passou`
      : `a prorrogação não pode valer: a ordem foi recusada, a data de aviso atual já passou, ou a nova data não é depois dela`,
  });
  return { newNoticeAt: req.newNoticeAt, orderHash: hash, orderText: text, requestedAt: req.requestedAt, votes, myVote: votes.includes(ctx.index), checks, allOk: checks.every((c) => c.ok), notes: order.notes };
}

// ---------------------------------------------------------------- vote, deliver, publish

/** The extension request a guardian's screen showed and the guardian said yes to (decide.ts). */
export interface ExtensionSeen {
  newNoticeAt: number;
  /** The commitment of the order, hex. */
  orderHash: string;
}

/**
 * Votes for the authority's pending extension request with exactly its
 * parameters; two votes apply it. `seen` is the request the guardian's
 * screen showed: the authority can swap its pending request at any moment
 * (the contract allows it), so a request that is not that one any more is
 * not voted (verification of 20/12, the crypto addendum). Without it nothing
 * is voted (round 3, R3-2); "from-reading", for the tests only, votes the
 * request of this reading.
 */
export async function approveExtension(ctx: GuardianContext, id: number, emit: (e: GuardianEvent) => void, seen?: ExtensionSeen | "from-reading"): Promise<TxResult> {
  const rv = await reviewWarrant(ctx, id);
  const x = rv.extension;
  if (!x) throw new Error(`warrant ${id} has no extension request from its authority`);
  if (seen && seen !== "from-reading" && (seen.newNoticeAt !== x.newNoticeAt || seen.orderHash !== x.orderHash)) {
    throw new Error(`the extension request of warrant ${id} changed after it was shown: nothing was voted. Run review ${id} again`);
  }
  if (x.myVote) throw new Error(`you already voted for this extension of warrant ${id}; a vote from another guardian applies it`);
  const failed = x.checks.filter((c) => !c.ok);
  if (failed.length > 0) throw new Error(`refusing to approve the extension of warrant ${id}: ${failed.length} check(s) failed (see review ${id})`);
  // Only the request of a screen is voted (round 3, R3-2: a first reading that said "you already voted" skipped the
  // question); the tests ask with "from-reading" for the request of this reading.
  if (!seen) {
    throw new Error(`the extension request of warrant ${id} was not shown on a screen of this computer: nothing was voted. Run npm run guardian -- extend ${id}: it shows the review and asks`);
  }
  // Written before the vote: publication waits for this date even if the RPC later hides the extension (R2).
  saveExtensionVote(ctx.home, ctx.chain.contractId, id, x.newNoticeAt);
  const tx = await ctx.chain.extend(signer(ctx), id, x.newNoticeAt, fromHex(x.orderHash));
  const w = await getWarrant(ctx, id);
  emit({ kind: "extension-voted", id, applied: w.noticeAt === x.newNoticeAt, at: x.newNoticeAt, link: link(tx) });
  return tx;
}

export async function rejectWarrant(ctx: GuardianContext, id: number, emit: (e: GuardianEvent) => void): Promise<TxResult> {
  const tx = await ctx.chain.reject(signer(ctx), id);
  emit({ kind: "voted", id, approve: false, link: link(tx) });
  return tx;
}

/**
 * The review a guardian's screen showed and the guardian said yes to
 * (decide.ts), and whether a new reading of the warrant is still that screen
 * (the full digest of its code).
 */
export interface ApprovalSeen {
  review: Review;
  matches: (now: Review) => boolean;
}

export interface ApproveOptions extends RunOptions {
  /**
   * Whether the guardian's answer included endorsing the authority, when it is
   * pending (Review.endorses; audit G4, G8). false: an approval that would
   * endorse is refused. The commands always say; left out, a pending
   * authority is endorsed, as before.
   */
  endorse?: boolean;
  /**
   * The screen the guardian said yes to. The commands always pass it: the
   * vote and the record are for that screen, and a new reading that is not
   * that screen any more does nothing (verification of Dec 20, round 2, R2-1).
   * Without it, and without this computer's record of an earlier screen,
   * nothing is voted or written (round 3, R3-1).
   */
  approval?: ApprovalSeen;
  /**
   * For the tests and the offline demo only, never the commands: with no
   * screen, the record and the vote come from this call's own reading.
   */
  recordFromReading?: boolean;
}

/** The network says this guardian voted, and this computer holds no screen it voted on (round 2, R1). */
function votedWithoutRecord(id: number): Error {
  return new Error(
    `this computer has no record of a screen on which you approved warrant ${id}, and the network says you already voted: nothing is delivered on the network's word. Run npm run guardian -- approve ${id}: it shows the review and asks; answer yes only if you approved this warrant yourself`,
  );
}

/** Approve (endorsing a new authority first if needed and agreed), wait for a second approval, deliver. */
export async function approveAndDeliver(ctx: GuardianContext, id: number, o: ApproveOptions): Promise<void> {
  // What this computer approved is the screen the person confirmed, recorded then (decide.ts). A reading of the
  // network that is not that warrant stops here, before the review looks up any event of its scope (verification of
  // Dec 20, round 2, R2-1: a lying RPC showed the confirmed warrant with the scope of another one after the code).
  const mine = loadApproval(ctx.home, ctx.chain.contractId, id);
  if (mine) {
    const now = await getWarrant(ctx, id);
    if (!matchesApproval(mine, now, await ctx.chain.authority(now.authority))) {
      throw new Error(
        `refusing to act on warrant ${id}: the network now shows it with another scope, authority, authority keys, epoch or generation than the screen you approved on this computer. Nothing was written. Do not act on this instance and tell the operator`,
      );
    }
  } else if (!o.approval && !o.recordFromReading) {
    // No screen and no record of one (round 3, R3-1: a first reading that said "Rejected" skipped the question):
    // nothing is voted or written, and only the warrant is read, to say why; no event of any scope is looked up.
    const now = await getWarrant(ctx, id);
    if (now.rejections.includes(ctx.index)) throw new Error(`you already rejected warrant ${id}`);
    if (now.decision === "Rejected") throw new Error(`warrant ${id} was rejected by two guardians`);
    if (now.delivered.includes(ctx.index)) return;
    if (now.approvals.includes(ctx.index)) throw votedWithoutRecord(id);
    throw new Error(`warrant ${id} was not approved on a screen of this computer: nothing was voted or written. Run npm run guardian -- approve ${id}: it shows the review and asks`);
  }
  const rv = await reviewWarrant(ctx, id);
  // Past its expiry nothing can be voted or delivered any more: said as such, before the checks (one of them is the expiry).
  const seen = rv.warrant;
  if (!seen.delivered.includes(ctx.index) && seen.decision !== "Rejected" && !seen.rejections.includes(ctx.index) && (await ctx.chain.now()) > seen.expiresAt) throw expiredError(id, seen.expiresAt);
  const failed = rv.checks.filter((c) => !c.ok);
  if (failed.length > 0) {
    throw new Error(`refusing to approve warrant ${id}: ${failed.length} automatic check(s) failed (see review ${id}). The recommendation is to reject it.`);
  }
  if (o.approval && !o.approval.matches(rv)) throw new Error(`warrant ${id} changed after it was shown: nothing was voted or delivered (this computer keeps the record of the screen you said yes to). Run review ${id} again`);
  const w = rv.warrant;
  if (w.rejections.includes(ctx.index)) throw new Error(`you already rejected warrant ${id}`);
  if (w.decision === "Rejected") throw new Error(`warrant ${id} was rejected by two guardians`);
  // Already delivered: nothing left to do. Otherwise an approved warrant takes a third approver until it expires, also after two deliveries (the contract allows it: verification of Dec 20, N1), so an approver that never delivers, or delivers a bundle that opens nothing, cannot hold it.
  if (w.delivered.includes(ctx.index)) return;
  // The record comes from the screen the person said yes to, and a later reading never replaces it. The network's
  // word that this guardian already voted never becomes one (verification of Dec 20, round 2, R1): the command
  // shows the review and asks (decide.ts). With no screen and no record nothing is voted or written either (above);
  // only the tests and the offline demo ask, with recordFromReading, for the record of this reading.
  if (o.approval) recordWarrantApproval(ctx, id, o.approval.review);
  else if (!mine) {
    if (w.approvals.includes(ctx.index)) throw votedWithoutRecord(id);
    recordWarrantApproval(ctx, id, rv);
  }
  if (!w.approvals.includes(ctx.index)) {
    const auth = rv.authority.record!;
    if (auth.state === "Pending" && !auth.approvals.includes(ctx.index)) {
      if (o.endorse === false) {
        throw new Error(
          `approving warrant ${id} also endorses its authority ${w.authority}, which is still pending, and this approval did not include that endorsement. Nothing was written. Run review ${id} again: it says so, and the question names the authority`,
        );
      }
      // Another guardian may have endorsed it in the meantime: that is fine.
      const tx = await tolerate(ctx.chain.approveAuthority(signer(ctx), w.authority), ["AuthorityActive", "AlreadyVoted"]);
      if (tx) o.emit({ kind: "authority-endorsed", id, link: link(tx) });
    }
    const tx = await ctx.chain.approve(signer(ctx), id);
    o.emit({ kind: "voted", id, approve: true, link: link(tx) });
  }
  const clock = o.clock ?? Date.now;
  const deadline = clock() + o.waitSeconds * 1000;
  const sleep = o.sleep ?? realSleep;
  let told = false;
  // The wait ends at the warrant's expiry too: after it the contract takes no vote and no delivery, so a second
  // approval can no longer come and waiting on would only hang the command (a judge's demo, Dec 23).
  for (;;) {
    const cur = await getWarrant(ctx, id);
    if (cur.delivered.includes(ctx.index)) return;
    if (cur.decision === "Rejected") throw new Error(`warrant ${id} was rejected by two guardians`);
    if ((await ctx.chain.now()) > cur.expiresAt) throw expiredError(id, cur.expiresAt);
    if (cur.decision === "Approved") {
      await deliverWarrant(ctx, id, o.emit);
      return;
    }
    if (!told) o.emit({ kind: "waiting-approval", id });
    told = true;
    if (clock() >= deadline) return;
    await sleep(POLL_SECONDS);
  }
}

/** A warrant this guardian can no longer vote on or deliver to: the ledger clock passed its expiry. */
export function expiredError(id: number, expiresAt: number): Error {
  const at = new Date(expiresAt * 1000).toISOString().replace("T", " ").replace(/\.\d{3}Z$/, "");
  return new Error(`warrant ${id} expired at ${at} UTC (ledger clock) before this guardian delivered: the contract takes no vote and no delivery after that, so this guardian stops here`);
}

/**
 * What the person approves on this computer, written from the screen they said yes to (decide.ts) and before any
 * vote: the scope, the authority and the keys that review read, the epoch and the generation. deliverWarrant
 * delivers only to such a record (verification of Dec 20): the network's word that this guardian approved is not
 * enough.
 */
export function recordWarrantApproval(ctx: GuardianContext, id: number, rv: Review): void {
  const auth = rv.authority.record;
  if (!auth) throw new Error(`the authority of warrant ${id} is not registered`);
  const w = rv.warrant;
  saveApproval(ctx.home, ctx.chain.contractId, {
    warrant: id,
    scopeHash: w.scopeHash,
    authority: w.authority,
    key: auth.key,
    x25519: auth.x25519,
    epoch: w.epoch,
    generation: w.generation,
    noticeAt: w.noticeAt,
  });
}

/** Whether the network's warrant and its authority are the ones of this computer's approval record. */
function matchesApproval(mine: WarrantApproval, w: Warrant, auth: Authority | null): boolean {
  return (
    same(mine.scopeHash, w.scopeHash) &&
    mine.authority === w.authority &&
    mine.epoch === w.epoch &&
    mine.generation === w.generation &&
    auth !== null &&
    same(auth.key, mine.key) &&
    same(auth.x25519, mine.x25519)
  );
}

/**
 * Encrypted partials for every event of the scope, sealed for the authority and the guardians, committed on chain.
 * Only for a warrant approved on this computer (its approval record), to the authority keys of that review and to
 * the instance file's guardian keys: what the RPC alone says never releases a partial.
 */
export async function deliverWarrant(ctx: GuardianContext, id: number, emit: (e: GuardianEvent) => void): Promise<TxResult | null> {
  const w = await getWarrant(ctx, id);
  if (w.decision !== "Approved") throw new Error(`warrant ${id} is not approved (decision ${w.decision})`);
  if (!w.approvals.includes(ctx.index)) throw new Error(`you did not approve warrant ${id}; only approvers deliver`);
  if (w.delivered.includes(ctx.index)) return null;
  if (ctx.tokenCheck && !ctx.tokenCheck.ok) throw new Error(`refusing to deliver warrant ${id}: ${ctx.tokenCheck.en}`);
  const mine = loadApproval(ctx.home, ctx.chain.contractId, id);
  if (!mine) {
    throw new Error(`this computer has no record that you approved warrant ${id} here, so it delivers nothing on the network's word alone: run npm run guardian -- approve ${id}, which shows the review again and asks: answer yes only if you approved this warrant yourself`);
  }
  if (!same(mine.scopeHash, w.scopeHash) || mine.authority !== w.authority || mine.epoch !== w.epoch || mine.generation !== w.generation) {
    throw new Error(`refusing to deliver warrant ${id}: the network shows it with another scope, authority, epoch or generation than the one you approved on this computer. Do not act on this instance and tell the operator`);
  }
  const share = loadShare(ctx.home, ctx.chain.contractId);
  if (!share || share.epoch !== w.epoch) throw new Error(`this computer has no share for key epoch ${w.epoch}`);
  if ((share.generation ?? 1) !== w.generation) throw new Error(`warrant ${id} was opened by the guardians of generation ${w.generation}; the share on this computer is of generation ${share.generation ?? 1}`);
  const scope = await openScope(ctx, id, w);
  if (!scope) throw new Error(`the sealed scope of warrant ${id} does not open or does not match scope_hash`);
  const auth = await ctx.chain.authority(w.authority);
  if (!auth) throw new Error(`the authority of warrant ${id} is not registered`);
  if (!same(auth.key, mine.key) || !same(auth.x25519, mine.x25519)) {
    throw new Error(`refusing to deliver warrant ${id}: the network shows authority ${w.authority} with keys that are not the ones of your review on this computer. Do not act on this instance and tell the operator`);
  }
  const A = pointFromBytes(mine.key);
  const Ki = mul(share.share, H);
  const items: DeliveryItem[] = [];
  for (const it of scope.items) {
    const t = await ctx.transfers.transferAt(it.event);
    if (!t || !same(pointToBytes(t.transfer.rE), it.rE)) throw new Error(`refusing to deliver: the R_e of event ${eventLabel(it.event)} in the scope is not the one on chain`);
    const dctx = deliveryCtx(ctx.instanceBytes, id, it.event, it.rE);
    const d = deliverPartial(ctx.index, share.share, t.transfer.rE, A, dctx);
    if (!verifyDelivery(d, Ki, t.transfer.rE, A, dctx)) throw new Error("internal error: a delivery proof did not verify");
    items.push({ event: it.event, rE: it.rE, u: pointToBytes(d.U), v: pointToBytes(d.V), proof: deliveryProofToBytes(d.proof) });
  }
  const keys = fileGuardianKeys(ctx);
  const envelope = sealEnvelope([mine.x25519, ...ctx.guardians.map((g) => keys.get(g.index)!)], encodeBundle(items), bundleInfo(ctx, id, ctx.index));
  const tx = await ctx.chain.deliver(signer(ctx), id, bundleHash(id, ctx.index, items), envelope);
  emit({ kind: "delivered", id, link: link(tx) });
  return tx;
}

async function tolerate<T>(p: Promise<T>, names: string[]): Promise<T | null> {
  try {
    return await p;
  } catch (err) {
    if (err instanceof ContractError && names.includes(err.errorName)) return null;
    throw err;
  }
}

/**
 * This computer's clock, in seconds. The in-memory contract of the tests and of the offline demo stands in for it
 * with `localNow()`, its own simulated time, which they move with the ledger's; the network client has no such
 * method, so a real run reads the operating system's clock.
 */
function localNow(ctx: GuardianContext): number {
  const simulated = (ctx.chain as { localNow?: () => number }).localNow;
  return typeof simulated === "function" ? simulated.call(ctx.chain) : Math.floor(Date.now() / 1000);
}

/** How far this computer's clock may lag the ledger at a notice date before the command says so. */
const CLOCK_SKEW = 300;

/**
 * The notice date publication waits for (verification of Dec 20, R2): the latest this computer knows of, never the
 * RPC's word alone. The date the approval screen showed (its approval record), an extension voted on this computer,
 * or the network's date when later (an extension only moves it later: the contract refuses an earlier one). Null:
 * no approval record of this warrant here, or one of another scope or authority; nothing is published then.
 * Residue: an extension voted by the two others and hidden by the RPC is not known here.
 */
function knownNoticeAt(ctx: GuardianContext, id: number, w: Warrant): number | null {
  const mine = loadApproval(ctx.home, ctx.chain.contractId, id);
  if (!mine || !same(mine.scopeHash, w.scopeHash) || mine.authority !== w.authority) return null;
  // A record from before the date was recorded (Dec 20) has only the network's.
  return Math.max(mine.noticeAt ?? w.noticeAt, loadExtensionVote(ctx.home, ctx.chain.contractId, id) ?? 0, w.noticeAt);
}

/** At the notice date: reveal the scope and publish every delivered bundle not yet published. */
export async function publishWarrant(ctx: GuardianContext, id: number, emit: (e: GuardianEvent) => void): Promise<boolean> {
  let w = await getWarrant(ctx, id);
  if (!ctx.publicTrail || w.decision !== "Approved" || w.delivered.length === 0) return false;
  // The decision and the date come from the RPC: only a warrant approved on this computer, at the date it knows (R2).
  const noticeAt = knownNoticeAt(ctx, id, w);
  if (noticeAt === null) return false;
  if ((await ctx.chain.now()) < noticeAt) return false;
  // The ledger time comes from the RPC: one that reports a later time would receive the scope and its salt before the
  // notice date (the contract refuses the transaction, but the RPC has read it). So this computer's clock must say
  // so too (verification of Dec 20).
  const local = localNow(ctx);
  if (local < noticeAt) {
    if (noticeAt - local <= CLOCK_SKEW) return false;
    throw new Error(
      `the network says the notice date of warrant ${id} has passed, but this computer's clock says it is ${noticeAt - local} s away: nothing was published. If this computer's clock is right, the RPC is not telling the truth; tell the operator`,
    );
  }
  // A warrant of an earlier generation: this guardian's slot in its envelopes is its index in that generation.
  const me = await indexIn(ctx, w.generation, await ctx.chain.generation());
  if (me === null) return false;
  let last: TxResult | null = null;
  if (w.revealedAt === null) {
    const scope = await openScope(ctx, id, w, me);
    if (!scope) throw new Error(`the sealed scope of warrant ${id} does not open or does not match scope_hash`);
    const tx = await tolerate(ctx.chain.revealScope(signer(ctx), id, scope.items, scope.salt), ["AlreadyRevealed"]);
    if (tx) {
      last = tx;
      emit({ kind: "revealed", id, link: link(tx) });
    }
    w = await getWarrant(ctx, id);
  }
  // Own bundle first; a bundle that does not open, or does not match its commitment, is named and skipped.
  const pending = w.delivered.filter((x) => !w.published.includes(x)).sort((a, b) => (a === me ? -1 : b === me ? 1 : a - b));
  for (const g of pending) {
    const d = await ctx.chain.delivery(id, g);
    if (!d) continue;
    let items: DeliveryItem[];
    try {
      items = decodeBundle(openEnvelope(ctx.identity.box, me, d.envelope, bundleInfo(ctx, id, g)));
      if (!same(bundleHash(id, g, items), d.bundleHash)) throw new Error("bundle does not match its commitment");
    } catch {
      emit({ kind: "bundle-unreadable", id, guardian: g });
      continue;
    }
    const tx = await tolerate(ctx.chain.publishDelivery(signer(ctx), id, g, items), ["AlreadyPublished"]);
    if (tx) {
      last = tx;
      emit({ kind: "published", id, guardian: g, link: link(tx) });
    }
  }
  const st = await ctx.chain.status(id);
  if (st.state === "Published") tellTrail(ctx, id, last ? link(last) : explorerContract(ctx.chain.contractId), emit, last !== null);
  return st.state === "Published";
}

/** "trail published": always from the run that published, else once (another guardian may have published this guardian's bundle). */
function tellTrail(ctx: GuardianContext, id: number, url: string, emit: (e: GuardianEvent) => void, published: boolean): void {
  const told = loadTold(ctx.home, ctx.chain.contractId);
  if (!published && told.trails.includes(id)) return;
  emit({ kind: "trail-published", id, link: url });
  if (!told.trails.includes(id)) saveTold(ctx.home, ctx.chain.contractId, { ...told, trails: [...told.trails, id] });
}

// ---------------------------------------------------------------- next

export interface Work {
  decide: number[];
  /** Warrants whose authority asks to move the notice date and this guardian has not voted for it. */
  extend: number[];
  deliver: number[];
  publish: number[];
  waitingApproval: number[];
  publishLater: { id: number; at: number }[];
  /** Shown delivered by this guardian, with no approval record of it here: not published on the network's word (R2). */
  publishUnrecorded: number[];
  /** Warrants this guardian delivered for whose trail is fully published (by anyone). */
  published: number[];
}

export async function warrantWork(ctx: GuardianContext): Promise<Work> {
  const out: Work = { decide: [], extend: [], deliver: [], publish: [], waitingApproval: [], publishLater: [], publishUnrecorded: [], published: [] };
  if (ctx.index === 0 && !ctx.departed) return out; // joining: no warrant work before the redistribution completes
  const n = await ctx.chain.warrantCount();
  const now = await ctx.chain.now();
  const cur = await ctx.chain.generation();
  const suspended = ctx.index > 0 && (await ctx.chain.guardians())[ctx.index - 1]!.suspended;
  // Once a redistribution is approved, warrant votes wait (the contract refuses them: ReshareActive); extensions go on.
  const active = await ctx.chain.activeReshare();
  const resharing = active !== null && active.phase === "Dealing";
  const slots = new Map<number, number | null>();
  for (let id = 1; id <= n; id += 1) {
    const w = (await ctx.chain.warrant(id))!;
    const live = w.decision === "Approved" || (w.decision === "Pending" && now <= w.expiresAt);
    if (ctx.index > 0 && live && now < w.noticeAt && !suspended) {
      const req = await ctx.chain.extensionRequest(id);
      if (req && !(await ctx.chain.extensionVotes(id)).some((v) => v.guardian === ctx.index && v.generation === Math.max(cur, 1))) out.extend.push(id);
    }
    // Votes and deliveries belong to the warrant's generation: this guardian's index there (none if it was not a guardian then).
    if (!slots.has(w.generation)) slots.set(w.generation, await indexIn(ctx, w.generation, cur));
    const me = slots.get(w.generation)!;
    if (me === null) continue;
    const current = w.generation === Math.max(cur, 1);
    if (w.decision === "Pending") {
      if (now > w.expiresAt) continue;
      if (!w.approvals.includes(me) && !w.rejections.includes(me)) {
        if (!suspended && current && !resharing) out.decide.push(id);
      } else if (w.approvals.includes(me) && current) out.waitingApproval.push(id);
    } else if (w.decision === "Approved") {
      if (w.approvals.includes(me) && !w.delivered.includes(me) && now <= w.expiresAt && !suspended && current) out.deliver.push(id);
      const unpublished = w.delivered.filter((g) => !w.published.includes(g));
      if (ctx.publicTrail && w.delivered.includes(me) && (w.revealedAt === null || unpublished.length > 0)) {
        const at = knownNoticeAt(ctx, id, w);
        if (at === null) out.publishUnrecorded.push(id);
        else if (now >= at) out.publish.push(id);
        else out.publishLater.push({ id, at });
      } else if (ctx.publicTrail && w.delivered.includes(me)) out.published.push(id);
    }
  }
  return out;
}

/**
 * Everything automatic: DKG rounds, a redistribution of the shares, deliveries after approval, publication at the notice date.
 * "nothing-left": a guardian that left, with no trail of its warrants left to publish (the command exits with 3).
 */
export async function runNext(ctx: GuardianContext, o: RunOptions): Promise<"done" | "nothing-left"> {
  const clock = o.clock ?? Date.now;
  const started = clock();
  const sleep = o.sleep ?? realSleep;
  const remaining = () => o.waitSeconds - (clock() - started) / 1000;
  if (ctx.departed) {
    // A guardian that left: no share any more; the trail of its earlier generations' warrants is still its to publish.
  } else if (ctx.joining) {
    // A new guardian: its share comes from the redistribution, then it works as any guardian.
    if ((await runReshare(ctx, o)) !== "done" || ctx.index === 0) return "done";
  } else {
    const dkg = await runDkg(ctx, o);
    if (dkg !== "done") return "done";
    // A redistribution that cannot go on (a subshare that does not verify, say) does not hold up deliveries and publications.
    try {
      await runReshare(ctx, { ...o, waitSeconds: Math.max(0, remaining()) });
    } catch (err) {
      o.emit({ kind: "reshare-error", message: errorMessage(err) });
    }
    if (ctx.index === 0) return "done";
  }
  const told = new Set<string>();
  const tell = (key: string, e: GuardianEvent) => {
    if (!told.has(key)) o.emit(e);
    told.add(key);
  };
  // One attempt per warrant and run: a warrant that cannot finish (a bundle nobody can open) does not hold up the others.
  const tried = new Set<string>();
  const attempt = async (key: string, id: number, step: () => Promise<unknown>) => {
    tried.add(key);
    try {
      await step();
    } catch (err) {
      o.emit({ kind: "warrant-error", id, message: errorMessage(err) });
    }
  };
  for (;;) {
    const work = await warrantWork(ctx);
    const deliver = work.deliver.filter((id) => !tried.has(`d${id}`));
    const publish = work.publish.filter((id) => !tried.has(`p${id}`));
    for (const id of deliver) await attempt(`d${id}`, id, () => deliverWarrant(ctx, id, o.emit));
    for (const id of publish) await attempt(`p${id}`, id, () => publishWarrant(ctx, id, o.emit));
    if (deliver.length > 0 || publish.length > 0) continue;
    for (const id of work.published) tellTrail(ctx, id, explorerContract(ctx.chain.contractId), o.emit, false);
    for (const id of work.decide) tell(`d${id}`, { kind: "needs-decision", id });
    for (const id of work.extend) {
      const req = await ctx.chain.extensionRequest(id);
      if (req) tell(`x${id}`, { kind: "needs-extension", id, at: req.newNoticeAt });
    }
    for (const id of work.waitingApproval) tell(`w${id}`, { kind: "waiting-approval", id });
    for (const p of work.publishLater) tell(`p${p.id}`, { kind: "publish-later", id: p.id, at: p.at });
    for (const id of work.publishUnrecorded) tell(`u${id}`, { kind: "publish-unrecorded", id });
    const now = await ctx.chain.now();
    const soon = work.waitingApproval.length > 0 || work.publishLater.some((p) => p.at - now <= remaining());
    if (!soon || remaining() <= 0) {
      // A guardian that left has nothing more to do only once no trail of its warrants is left to publish.
      if (ctx.departed && work.publish.length === 0 && work.publishLater.length === 0) {
        o.emit({ kind: "departed-done" });
        return "nothing-left";
      }
      if (told.size === 0) o.emit({ kind: "nothing-to-do" });
      return "done";
    }
    await sleep(Math.min(POLL_SECONDS, Math.max(1, remaining())));
  }
}

/**
 * The automatic part of plain `npm run guardian`: the DKG (waiting up to
 * `waitSeconds` for the other guardians), then the deliveries and
 * publications that are due now. Each milestone is said once (see told.ts).
 */
export async function runPending(ctx: GuardianContext, o: RunOptions): Promise<"done" | "waiting"> {
  if (!ctx.joining && (await runDkg(ctx, o)) !== "done") return "waiting";
  await runNext(ctx, { ...o, waitSeconds: 0 });
  return "done";
}

// ---------------------------------------------------------------- status

export interface WarrantLine {
  id: number;
  status: WarrantStatus;
  myVote: "approved" | "rejected" | null;
  iDelivered: boolean;
}

export interface StatusReport {
  index: number;
  suspended: boolean;
  mode: RegistryMode;
  /** Bound mode: the proof-of-possession session of the key's epoch (null when there is none). */
  pop: PopState | null;
  /** Bound mode: the aggregated proof exists. Always true in V080 mode. */
  popDone: boolean;
  epoch: number;
  dkg: Awaited<ReturnType<WarrantApi["dkgStatus"]>>;
  groupKey: string | null;
  inRegistry: boolean;
  shareMatches: boolean | null;
  warrants: WarrantLine[];
}

export async function statusReport(ctx: GuardianContext, maxWarrants = 10): Promise<StatusReport> {
  const epoch = await ctx.chain.epoch();
  const dkg = await ctx.chain.dkgStatus(epoch);
  const gk = await ctx.chain.groupKey();
  const share = loadShare(ctx.home, ctx.chain.contractId);
  const n = await ctx.chain.warrantCount();
  const warrants: WarrantLine[] = [];
  for (let id = Math.max(1, n - maxWarrants + 1); id <= n; id += 1) {
    const st = await ctx.chain.status(id);
    warrants.push({ id, status: st, myVote: st.approvals.includes(ctx.index) ? "approved" : st.rejections.includes(ctx.index) ? "rejected" : null, iDelivered: st.delivered.includes(ctx.index) });
  }
  const g = (await ctx.chain.guardians())[ctx.index - 1]!;
  const bound = ctx.mode === "Bound" && gk !== null;
  return {
    index: ctx.index,
    suspended: g.suspended,
    mode: ctx.mode,
    pop: bound ? await ctx.chain.popState(gk.epoch) : null,
    popDone: bound ? (await ctx.chain.popProof(gk.epoch)) !== null : true,
    epoch,
    dkg,
    groupKey: gk ? toHex(gk.key) : null,
    inRegistry: gk?.inRegistry ?? false,
    shareMatches: gk && share ? same(pointToBytes(mul(share.share, H)), gk.verification[ctx.index - 1]!) : null,
    warrants,
  };
}

// ---------------------------------------------------------------- redistribution of the shares

/** This guardian's index among the guardians of generation `g` (`cur`: the current one), or null if it was not one of them. */
async function indexIn(ctx: GuardianContext, g: number, cur: number): Promise<number | null> {
  if (g === Math.max(cur, 1)) return ctx.index || null;
  const info = await ctx.chain.generationInfo(g);
  const m = info?.guardians.find((x) => x.address === ctx.identity.address);
  return m ? m.index : null;
}

/** The seal info of the subshare dealer `dealer` sends new guardian `to` in redistribution `r` (which makes generation r.generation + 1). */
const subshareInfo = (ctx: GuardianContext, r: ReshareState, dealer: number, to: number) => reshareInfo(ctx.instanceBytes, r.id, r.generation + 1, dealer, to);

/**
 * Brings the share file in step with the chain: once a redistribution this
 * computer took part in has started the next generation, the new share
 * (reshare<id>.json, checked against K'_i on chain) replaces share.json and
 * the old share is gone; a redistribution that was cancelled leaves its file
 * deleted. Returns the generation adopted, if one was.
 */
export async function adoptGeneration(ctx: GuardianContext): Promise<number | null> {
  const { chain, home } = ctx;
  const contract = chain.contractId;
  const cur = await chain.generation();
  if (cur <= 1) return null;
  const stored = loadShare(home, contract);
  if (stored && (stored.generation ?? 1) >= cur) return null;
  const info = await chain.generationInfo(cur);
  if (!info || info.reshare === null) return null;
  const pending = loadPendingShare(home, contract, info.reshare);
  const gk = await chain.groupKey();
  if (!pending || !gk) return null;
  if (!same(pointToBytes(mul(pending.share, H)), info.verification[pending.index - 1]!)) throw new Error(`the share this computer computed in redistribution ${info.reshare} does not match K_${pending.index} on chain. Tell the operator of the instance.`);
  saveShare(home, contract, { epoch: gk.epoch, index: pending.index, share: pending.share, generation: cur });
  deletePendingShare(home, contract, info.reshare);
  // The new share is on chain: a share kept aside because it did not match K_i goes now, and so does any DKG polynomial.
  eraseUnmatchedShares(home, contract);
  eraseDkgPolynomials(home, contract);
  ctx.index = pending.index;
  ctx.joining = null;
  ctx.guardians = await chain.guardians();
  return cur;
}

export type ReshareStepName = "vote" | "deal" | "confirm" | "timeout";

export type ReshareOutcome =
  /** No redistribution in progress (and nothing left to adopt). */
  | { kind: "none" }
  /** A current guardian that has not approved the redistribution yet: the person decides. */
  | { kind: "needs-vote"; reshare: ReshareState }
  | { kind: "acted"; step: ReshareStepName; id: number; tx: TxResult }
  | { kind: "waiting"; step: ReshareStepName; id: number }
  /** This computer adopted the share of the generation the redistribution started; `left`: it is not in the new set (its share was erased). */
  | { kind: "done"; id: number; generation: number; left: boolean };

/** What redistribution `id` waits for, or a cancellation once it stood still for RESHARE_WINDOW. */
async function reshareWaitOrTimeout(ctx: GuardianContext, r: ReshareState, step: ReshareStepName): Promise<ReshareOutcome> {
  if ((await ctx.chain.now()) > r.updatedAt + RESHARE_WINDOW) {
    const tx = await ctx.chain.reshareTimeout(signer(ctx), r.id);
    return { kind: "acted", step: "timeout", id: r.id, tx };
  }
  return { kind: "waiting", step, id: r.id };
}

/** One step of the redistribution in progress for this guardian, as a current guardian (deal) and as a new one (confirm). */
export async function reshareStep(ctx: GuardianContext): Promise<ReshareOutcome> {
  const { chain, home } = ctx;
  const contract = chain.contractId;
  // The redistribution in progress is read before the generation: one that completes in between (each read is an
  // RPC call of its own, at its own ledger) shows as the next generation below, and its share is adopted in this run.
  const r = await chain.activeReshare();
  const adopted = await adoptGeneration(ctx);
  const cur = await chain.generation();
  if (adopted !== null) return { kind: "done", id: (await chain.generationInfo(cur))!.reshare!, generation: cur, left: false };
  if (!r) {
    // A cancelled redistribution leaves no new share on this computer, and no consent to deal.
    await sweepPendingShares(chain, home);
    await sweepConsents(chain, home);
    // A redistribution this guardian confirmed may have ended while it was away: completed without it (it left), or cancelled.
    const guardians = await chain.guardians();
    if (cur > 1 && ctx.index > 0 && !guardians.some((g) => g.address === ctx.identity.address)) {
      // As in guardianContext (R3), and here too (R3b): the network's word erases nothing unless the instance file
      // confirms the departure. A run whose context was built on honest answers reads the network again here.
      const why = departureUnconfirmed(ctx.instance, guardians, ctx.identity);
      if (why) throw unconfirmedDeparture(ctx.identity.address, contract, why);
      eraseShare(home, contract);
      eraseUnmatchedShares(home, contract);
      eraseDkgPolynomials(home, contract);
      ctx.index = 0;
      return { kind: "done", id: (await chain.generationInfo(cur))!.reshare!, generation: cur, left: true };
    }
    return { kind: "none" };
  }
  // Past its window it is cancelled first, whatever this guardian's part (a run that fails below would never get there).
  if ((await chain.now()) > r.updatedAt + RESHARE_WINDOW) return reshareWaitOrTimeout(ctx, r, "timeout");
  const me = ctx.index;
  const newIndex = r.newGuardians.findIndex((c) => c.address === ctx.identity.address) + 1;
  const current = me > 0 && !ctx.guardians[me - 1]!.suspended;
  if (r.phase === "Voting") {
    if (current && !r.approvals.includes(me)) return { kind: "needs-vote", reshare: r };
    return reshareWaitOrTimeout(ctx, r, "vote");
  }
  // Dealing: a current guardian deals its own share k_j (b0 = K_j on chain), only for a redistribution this
  // computer agreed to (proposed, approved, or `reshare <id>` in this phase) with exactly the cards on chain:
  // never on what the RPC alone says. Without a share matching K_i (lost), it does not deal: two other guardians
  // do, and as a new guardian it still confirms below.
  const share = current && !r.dealt.includes(me) ? await currentShare(ctx) : null;
  const agreed = share !== null ? consentState(ctx, r) : "no";
  // A current guardian that has not dealt and has no share matching its K_i: it never deals in this redistribution.
  const lost = current && !r.dealt.includes(me) && share === null;
  if (agreed === "other-cards") throw new Error(`refusing to deal in redistribution ${r.id}: the new guardians' cards on chain are not the ones approved on this computer. Do not approve it again; tell the other guardians and the operator.`);
  if (share !== null && agreed === "yes") {
    const d = dealReshare(me, share);
    const boxes = r.newGuardians.map((c, k) => ({ to: k + 1, ciphertext: sealTo(c.x25519, scalarToBytes(d.subshares.get(k + 1)!), subshareInfo(ctx, r, me, k + 1)) }));
    const tx = await chain.postReshareDealing(signer(ctx), r.id, pointToBytes(d.b0), pointToBytes(d.b1), boxes);
    return { kind: "acted", step: "deal", id: r.id, tx };
  }
  if (newIndex > 0 && !r.confirmed.includes(newIndex)) {
    // A new guardian: the subshares of the dealer set (fixed by the first confirmation, or every dealer so far), each checked against b0 + i*b1.
    const fixed = r.dealers.length > 0;
    const candidates = fixed ? r.dealers : [...r.dealt].sort((a, b) => a - b);
    let dealings = [];
    const received = new Map<number, bigint>();
    for (const j of candidates) {
      const rec = await chain.reshareDealing(r.id, j);
      const box = rec?.shares.find((s) => s.to === newIndex);
      let s: bigint | null = null;
      try {
        s = rec && box ? bytesToBigInt(openSealed(ctx.identity.box, box.ciphertext, subshareInfo(ctx, r, j, newIndex))) : null;
      } catch {
        s = null;
      }
      const pub = rec ? { dealer: j, b0: pointFromBytes(rec.b0), b1: pointFromBytes(rec.b1) } : null;
      if (s === null || !pub || !verifySubshare(pub, newIndex, s)) {
        if (r.dealers.length > 0) throw new Error(`the subshare guardian ${j} dealt to you in redistribution ${r.id} does not verify; the redistribution cannot complete and is cancelled after a day without progress. Tell the operator of the instance.`);
        continue;
      }
      dealings.push(pub);
      received.set(j, s);
    }
    if (!fixed) {
      // This confirmation fixes D, and every new guardian must then check out against all of D. A guardian that
      // leaves could deal good subshares to some new guardians and a bad one to another, get into D here and stall
      // its own removal, alone. So D is the dealers that stay in the new set when two of them check out; a dealer
      // that leaves comes in only when no staying guardian is left to deal. A staying guardian that has not dealt
      // is awaited for the whole window (each step opens a new one), however late: a fallback after some hours
      // let the guardian being removed into D whenever a staying one was late, or had not approved because the
      // one being removed approved first (verification of Dec 20, N2). Only this guardian, when it knows it has no
      // share (lost), leaves itself out: its own confirmation then fixes D with the dealer that leaves.
      const stays = (j: number) => r.newGuardians.some((c) => c.address === ctx.guardians[j - 1]?.address);
      const staying = dealings.filter((d) => stays(d.dealer));
      if (staying.length >= 2) {
        for (const d of dealings) if (!stays(d.dealer)) received.delete(d.dealer);
        dealings = staying;
      } else {
        const awaited = [1, 2, 3].filter((j) => stays(j) && !r.dealt.includes(j) && ctx.guardians[j - 1] && !ctx.guardians[j - 1]!.suspended && !(j === me && lost));
        if (awaited.length > 0) return reshareWaitOrTimeout(ctx, r, "deal");
      }
    }
    if (dealings.length < 2) return reshareWaitOrTimeout(ctx, r, "deal");
    const share = combineSubshares(newIndex, dealings, received);
    const gk = (await chain.groupKey())!;
    const mine = pointToBytes(mul(share, H));
    if (!same(mine, pointToBytes(reshareVerification(pointFromBytes(gk.key), dealings)[newIndex - 1]!))) throw new Error("internal error: the new share does not match K' from the dealings");
    if (r.verification.length > 0 && !same(mine, r.verification[newIndex - 1]!)) throw new Error(`your new share does not match K'_${newIndex} that the first confirmation of redistribution ${r.id} fixed on chain; the redistribution cannot complete and is cancelled after a day without progress. Tell the operator of the instance.`);
    // Kept apart until the redistribution completes: if it is cancelled, the current share still works.
    savePendingShare(home, contract, { reshare: r.id, generation: r.generation + 1, index: newIndex, share });
    // The proof of possession of k'_i, which the contract checks against K'_i.
    const pok = proofToBytes(proveNewShare(share, reshareCtx(ctx.instanceBytes, r.id, r.generation + 1, newIndex, ctx.identity.address)));
    const tx = await chain.confirmReshare(signer(ctx), r.id, dealings.map((x) => x.dealer), pok);
    return { kind: "acted", step: "confirm", id: r.id, tx };
  }
  return reshareWaitOrTimeout(ctx, r, newIndex > 0 ? "confirm" : "deal");
}

/**
 * Redistribution steps until there is nothing left for this guardian, a vote
 * is needed, or the wait runs out. "done": nothing in progress (or this
 * guardian's part is over); "needs-vote": the person must approve first.
 */
export async function runReshare(ctx: GuardianContext, o: RunOptions): Promise<"done" | "waiting" | "needs-vote"> {
  const clock = o.clock ?? Date.now;
  const deadline = clock() + o.waitSeconds * 1000;
  let pastWait = 0;
  const sleep = o.sleep ?? realSleep;
  let lastWait = "";
  const a = ctx.index > 0 ? await ctx.chain.activeReshare() : null;
  // This guardian's own address among the new cards with a key that is not its own: someone else would open its subshares.
  const k = a ? a.newGuardians.findIndex((c) => c.address === ctx.identity.address) : -1;
  if (a && k >= 0 && !same(a.newGuardians[k]!.x25519, ctx.identity.box.publicKey)) o.emit({ kind: "reshare-wrong-key", id: a.id, index: k + 1 });
  if (a && a.phase === "Dealing" && !a.dealt.includes(ctx.index) && !ctx.guardians[ctx.index - 1]!.suspended) {
    if ((await currentShare(ctx)) === null) o.emit({ kind: "reshare-no-share", id: a.id, joining: k >= 0 });
    else if (consentState(ctx, a) === "no") o.emit({ kind: "reshare-not-dealt", id: a.id, needed: reshareWaitsForMe(ctx, a) });
  }
  for (;;) {
    const r = await reshareStep(ctx);
    if (r.kind === "acted") {
      o.emit({ kind: "reshare-acted", step: r.step, id: r.id, link: link(r.tx) });
      if (clock() >= deadline && ++pastWait > STEPS_PAST_WAIT) return "waiting";
      continue;
    }
    if (r.kind === "done") {
      await tellGeneration(ctx, r.generation, r.left, o.emit);
      if (r.left) return "done";
      continue;
    }
    if (r.kind === "none") {
      // "old share erased" only once this computer holds the share of the current generation.
      const cur = await ctx.chain.generation();
      const s = loadShare(ctx.home, ctx.chain.contractId);
      if (cur > 1 && ctx.index > 0 && s !== null && (s.generation ?? 1) === cur) await tellGeneration(ctx, cur, false, o.emit);
      return "done";
    }
    if (r.kind === "needs-vote") {
      o.emit({ kind: "needs-reshare-vote", id: r.reshare.id });
      return "needs-vote";
    }
    // Only a guardian with a part in it waits: a current guardian that already approved and dealt, or a new one.
    if (lastWait !== r.step) o.emit({ kind: "reshare-waiting", step: r.step, id: r.id });
    lastWait = r.step;
    if (clock() >= deadline) return "waiting";
    await sleep(POLL_SECONDS);
  }
}

/** This guardian's share of the current generation, if this computer holds one that matches K_i on chain. */
async function currentShare(ctx: GuardianContext): Promise<bigint | null> {
  const share = loadShare(ctx.home, ctx.chain.contractId);
  const gk = await ctx.chain.groupKey();
  if (!share || !gk || ctx.index === 0) return null;
  return same(pointToBytes(mul(share.share, H)), gk.verification[ctx.index - 1]!) ? share.share : null;
}

/** "guardians replaced, same key": in the run that saw the generation start, or else in the next one; not again. */
async function tellGeneration(ctx: GuardianContext, generation: number, left: boolean, emit: (e: GuardianEvent) => void): Promise<void> {
  const told = loadTold(ctx.home, ctx.chain.contractId);
  if (told.generation === generation) return;
  // A guardian that was not in the generation before had no old share: it joined.
  const prev = left ? null : await ctx.chain.generationInfo(generation - 1);
  const joined = prev !== null && !prev.guardians.some((g) => g.address === ctx.identity.address);
  emit({ kind: "reshare-done", generation, left, index: ctx.index, joined });
  saveTold(ctx.home, ctx.chain.contractId, { ...told, generation });
}

// ---------------------------------------------------------------- what the person agrees to in a redistribution

type Card = { address: string; x25519: Uint8Array };

/** A guardian of the current generation as a person sees it. */
export interface ReshareMember {
  index: number;
  address: string;
  label: string | null;
}

export interface ReshareCardView {
  /** Its index in the new set. */
  index: number;
  address: string;
  x25519: Uint8Array;
  label: string | null;
  /** Its index among the current guardians, when the address is one. */
  now: number | null;
  /** The x25519 key this address has now (on chain, else in the instance file) when the card carries another one. */
  keyChangedFrom: Uint8Array | null;
  /** The instance file names this card, address and key. */
  inInstance: boolean;
  /** The card of this guardian's own address. */
  mine: boolean;
}

/** What `npm run guardian` shows before approving a redistribution (or agreeing to deal in one). */
export interface ReshareReview {
  reshare: ReshareState;
  proposer: ReshareMember;
  approvals: ReshareMember[];
  current: (ReshareMember & { stays: boolean })[];
  cards: ReshareCardView[];
  /** A card carries another x25519 key for an address that has one now: refused unless the person says otherwise. */
  keyChanged: boolean;
  /** This computer agreed to deal in it with these cards ("other-cards": with other cards). */
  consent: "yes" | "no" | "other-cards";
}

function cardViews(ctx: GuardianContext, cards: Card[]): ReshareCardView[] {
  return cards.map((c, k) => {
    const cur = ctx.guardians.find((g) => g.address === c.address) ?? null;
    const inFile = ctx.instance.guardians.find((f) => f.address === c.address) ?? null;
    const fileKey = inFile ? x25519FromText(inFile.x25519) : null;
    const before = cur ? cur.x25519 : fileKey;
    return {
      index: k + 1,
      address: c.address,
      x25519: new Uint8Array(c.x25519),
      label: inFile?.label || null,
      now: cur ? cur.index : null,
      keyChangedFrom: before !== null && !same(before, c.x25519) ? new Uint8Array(before) : null,
      inInstance: fileKey !== null && same(fileKey, c.x25519),
      mine: c.address === ctx.identity.address,
    };
  });
}

/** Whether this computer agreed to redistribution `r` with exactly its cards on chain. */
function consentState(ctx: GuardianContext, r: ReshareState): ReshareReview["consent"] {
  const c = loadConsent(ctx.home, ctx.chain.contractId, r.id);
  if (!c) return "no";
  const sameCards = c.generation === r.generation && c.cards.length === r.newGuardians.length && c.cards.every((x, k) => x.address === r.newGuardians[k]!.address && same(x.x25519, r.newGuardians[k]!.x25519));
  return sameCards ? "yes" : "other-cards";
}

/**
 * The new guardians wait for this guardian's dealing in redistribution `r` (verification of Dec 20, N2): it stays,
 * and fewer than two other staying guardians can deal, so the dealer that leaves is never taken while this one has
 * not dealt. That happens when one of the approvals is from a guardian the redistribution removes: this guardian then
 * did not approve, and nothing is dealt for it unless the person agrees.
 */
export function reshareWaitsForMe(ctx: GuardianContext, r: ReshareState): boolean {
  const stays = (address: string) => r.newGuardians.some((c) => c.address === address);
  const me = ctx.guardians[ctx.index - 1];
  if (!me || !stays(me.address)) return false;
  return ctx.guardians.filter((g) => g.index !== ctx.index && !g.suspended && stays(g.address)).length < 2;
}

/**
 * A redistribution in its dealing phase that waits for this guardian's share, which it holds, and that this
 * computer has not agreed to: `npm run guardian` asks the person to agree and deal now.
 */
export async function reshareAwaitsConsent(ctx: GuardianContext, r: ReshareState): Promise<boolean> {
  const me = ctx.guardians[ctx.index - 1];
  if (r.phase !== "Dealing" || !me || me.suspended || r.dealt.includes(ctx.index) || !reshareWaitsForMe(ctx, r)) return false;
  return consentState(ctx, r) === "no" && (await currentShare(ctx)) !== null;
}

/** Who proposed and approved redistribution `r`, who stays and leaves, and each new card with its x25519 key, checked against the chain and the instance file. */
export function reviewReshare(ctx: GuardianContext, r: ReshareState): ReshareReview {
  const member = (index: number): ReshareMember => {
    const g = ctx.guardians[index - 1];
    const f = g ? ctx.instance.guardians.find((x) => x.address === g.address) : undefined;
    return { index, address: g?.address ?? "?", label: f?.label || null };
  };
  const cards = cardViews(ctx, r.newGuardians);
  return {
    reshare: r,
    proposer: member(r.approvals[0]!),
    approvals: r.approvals.map(member),
    current: ctx.guardians.map((g) => ({ ...member(g.index), stays: r.newGuardians.some((c) => c.address === g.address) })),
    cards,
    keyChanged: cards.some((c) => c.keyChangedFrom !== null),
    consent: consentState(ctx, r),
  };
}

/** A card that carries another x25519 key for an address that has one: whoever holds that key would open the subshares. */
export function keyChangeRefusal(action: string, cards: ReshareCardView[], retry: string): Error {
  const c = cards.find((x) => x.keyChangedFrom !== null)!;
  const where = c.now !== null ? `guardian ${c.now} now` : "in the instance file";
  const than = c.now !== null ? "the one on chain" : "the one in the instance file";
  return new Error(`${action}: the card of new guardian ${c.index} (${where}) carries another x25519 key than ${than} (${x25519ToText(c.keyChangedFrom!)}); an address keeps its key in a redistribution unless its guardian confirms the new one by another channel, and only then ${retry} --allow-key-change`);
}

export interface ReshareConsentOptions {
  /** The redistribution as the person saw it (default: read now). */
  seen?: ReshareState;
  /** Accept a card that carries another x25519 key for an address that has one (the person checked it with that guardian). */
  allowKeyChange?: boolean;
}

/**
 * A current guardian approves redistribution `id` (the proposer's approval
 * already counts): the cards the person saw are recorded on this computer
 * first, and this guardian deals (in runReshare) only to exactly those cards.
 */
export async function approveReshare(ctx: GuardianContext, id: number, emit: (e: GuardianEvent) => void, o: ReshareConsentOptions = {}): Promise<TxResult> {
  const r = o.seen ?? (await ctx.chain.activeReshare());
  if (!r || r.id !== id || r.phase !== "Voting") throw new Error(`there is no redistribution ${id} waiting for approval (see npm run guardian -- status)`);
  const v = reviewReshare(ctx, r);
  if (v.keyChanged && !o.allowKeyChange) throw keyChangeRefusal(`refusing to approve redistribution ${id}`, v.cards, `run npm run guardian -- reshare ${id}`);
  saveConsent(ctx.home, ctx.chain.contractId, { reshare: id, generation: r.generation, cards: r.newGuardians, how: "approved", allowKeyChange: o.allowKeyChange === true });
  // The vote names the cards shown here: the contract refuses it for any other cards (CardsMismatch).
  const tx = await ctx.chain.voteReshare(signer(ctx), id, r.newGuardians);
  // A warrant with a delivery due held the approval: the proposal records only that (its proposer gets no cooldown); approve again once it no longer holds.
  if (!tx.recorded) throw new ContractError(65, "vote_reshare");
  emit({ kind: "reshare-voted", id, link: link(tx) });
  return tx;
}

/**
 * A current guardian that did not approve redistribution `id` agrees to deal
 * its share in it anyway (`npm run guardian -- reshare <id>` in the dealing
 * phase: two approvers, one of which cannot deal). No vote; the cards the
 * person saw are recorded, and runReshare deals to exactly those.
 */
export async function consentReshare(ctx: GuardianContext, id: number, emit: (e: GuardianEvent) => void, o: ReshareConsentOptions = {}): Promise<void> {
  const r = o.seen ?? (await ctx.chain.activeReshare());
  if (!r || r.id !== id || r.phase !== "Dealing") throw new Error(`there is no redistribution ${id} in its dealing phase (see npm run guardian -- status)`);
  const v = reviewReshare(ctx, r);
  if (v.keyChanged && !o.allowKeyChange) throw keyChangeRefusal(`refusing to deal in redistribution ${id}`, v.cards, `run npm run guardian -- reshare ${id}`);
  saveConsent(ctx.home, ctx.chain.contractId, { reshare: id, generation: r.generation, cards: r.newGuardians, how: "consented", allowKeyChange: o.allowKeyChange === true });
  emit({ kind: "reshare-consented", id });
}

/** A current guardian proposes to redistribute the shares to three guardian cards (the same three cards: a refresh); its approval counts and is recorded with these cards. */
export async function proposeReshare(ctx: GuardianContext, cards: Card[], emit: (e: GuardianEvent) => void, o: { allowKeyChange?: boolean } = {}): Promise<number> {
  const views = cardViews(ctx, cards);
  if (views.some((c) => c.keyChangedFrom !== null) && !o.allowKeyChange) throw keyChangeRefusal("refusing to propose", views, "propose again with");
  const generation = await ctx.chain.generation();
  const t = await ctx.chain.proposeReshare(signer(ctx), cards);
  saveConsent(ctx.home, ctx.chain.contractId, { reshare: t.id, generation, cards, how: "proposed", allowKeyChange: o.allowKeyChange === true });
  emit({ kind: "reshare-proposed", id: t.id, link: link(t) });
  return t.id;
}
