/**
 * Reads Warrant instances from the testnet with fetch only: getEvents for the
 * trail, getLedgerEntries for the instance entry (the wasm it runs, how long
 * it lives), and simulateTransaction for the contract's read functions. The
 * same code runs in the browser (the live page) and in Node (npm run
 * site:snapshot), so the archive and the live page decode the chain the same
 * way. The snapshot of a current-build instance is made by the verifier's own
 * collector (packages/tools/src/collect.ts) and the contract's own
 * conversions (packages/chain/src/scval.ts).
 */

import { sha256 } from "@noble/hashes/sha2";

import { ERROR_NAMES } from "../../packages/chain/src/errors.js";
import { NOT_PLAIN_WASM, executableOf, notPlainWasm, wasmOf, type Executable } from "../../packages/chain/src/executable.js";
import {
  toAuthority,
  toConfig,
  toDealing,
  toDelivery,
  toDeliveryItems,
  toDkgStatus,
  toGenerationInfo,
  toGroupKey,
  toGuardians,
  toReshareDealing,
  toReshareState,
  toRevealedScope,
  toViolations,
  toWarrant,
  toWarrantStatus,
} from "../../packages/chain/src/scval.js";
import type { PublishedDocument, SealedDocument } from "../../packages/chain/src/instance.js";
import type { TokenWiring } from "../../packages/chain/src/token-rules.js";
import type { DeliveryItem, EventRef, WarrantApi } from "../../packages/chain/src/types.js";
import { collect, type InstanceInfo, type InstanceReader, type NamedGuardian } from "../../packages/tools/src/collect.js";
import type { EventJson, ExtensionJson, TransferJson, TxJson, ViolationJson } from "../../packages/tools/src/snapshot.js";

import type { InstanceRecord, Mode, OlderState, OlderWarrant } from "./archive.js";
import { RpcError, pool, type Rpc } from "./rpc.js";
import { addr, contractDataKey, contractInstanceKey, decodeContractData, decodeScVal, decodeStrKey, fromBase64, invokeEnvelope, jsonSafe, sym, toHex, toNative, u32, type ScVal } from "./xdr.js";

/** A read the contract refused with one of its own errors. */
export class ContractFailure extends Error {
  constructor(
    readonly fn: string,
    readonly code: number,
  ) {
    super(`${fn}: Error(Contract, #${code}) ${ERROR_NAMES[code] ?? ""}`.trim());
    this.name = "ContractFailure";
  }

  get errorName(): string {
    return ERROR_NAMES[this.code] ?? `#${this.code}`;
  }
}

/** A simulation the host refused for another reason (no such function, no such entry, an archived entry). */
export class HostFailure extends Error {
  constructor(
    readonly fn: string,
    readonly detail: string,
  ) {
    super(`${fn}: ${detail}`);
    this.name = "HostFailure";
  }
}

/** Calls a read function of `contract` through simulateTransaction and returns its value as scValToNative would. */
export async function simulateRead(rpc: Rpc, contract: string, fn: string, args: ScVal[] = []): Promise<unknown> {
  const res = (await rpc("simulateTransaction", { transaction: invokeEnvelope(contract, fn, args) })) as { error?: string; results?: { xdr: string }[] };
  if (res.error) {
    const m = /Error\(Contract, #(\d+)\)/.exec(res.error);
    if (m) throw new ContractFailure(fn, Number(m[1]));
    throw new HostFailure(fn, res.error.split("\n")[0]!);
  }
  const x = res.results?.[0]?.xdr;
  if (!x) throw new HostFailure(fn, "the simulation returned no result");
  return toNative(decodeScVal(x));
}

async function orNull<T>(p: Promise<T>, notFound: string[]): Promise<T | null> {
  try {
    return await p;
  } catch (err) {
    if (err instanceof ContractFailure && notFound.includes(err.errorName)) return null;
    throw err;
  }
}

/** The instance entry of a contract: the wasm it runs and the last ledger it lives to, or null when it is not live. */
export async function instanceEntry(rpc: Rpc, contract: string): Promise<{ wasm: string | null; executable: Executable; liveUntil: number | null; latest: number } | null> {
  const res = (await rpc("getLedgerEntries", { keys: [contractInstanceKey(contract)] })) as { entries?: { xdr: string; liveUntilLedgerSeq?: number }[]; latestLedger: number };
  const e = res.entries?.[0];
  if (!e) return null;
  if (e.liveUntilLedgerSeq !== undefined && e.liveUntilLedgerSeq < res.latestLedger) return null;
  // The executable's type from the bytes: a CAP-85 external reference (type 2) is named, not misread; an entry of another contract is refused.
  const executable = executableOf(fromBase64(e.xdr), decodeStrKey(contract).payload);
  return { wasm: wasmOf(executable), executable, liveUntil: e.liveUntilLedgerSeq ?? null, latest: res.latestLedger };
}

/** The latest ledger and its close time. */
export async function latestLedger(rpc: Rpc): Promise<{ sequence: number; closeTime: number }> {
  const l = (await rpc("getLatestLedger")) as { sequence: number; closeTime?: string };
  if (l.closeTime !== undefined) {
    // The same rule on both paths: a time that is not a whole number of seconds is no time (verification of Dec 20, N13).
    const t = /^\d+$/.test(String(l.closeTime)) ? Number(l.closeTime) : NaN;
    if (!Number.isSafeInteger(t) || t <= 0) throw new Error(`getLatestLedger returned the close time ${JSON.stringify(l.closeTime)} for ledger ${l.sequence}, not a time: the time of the chain is unknown, read again`);
    return { sequence: l.sequence, closeTime: t };
  }
  const res = (await rpc("getLedgers", { startLedger: l.sequence, pagination: { limit: 1 } })) as { ledgers?: { ledgerCloseTime: string }[] };
  // The chain's time or none: the states are recomputed from it, never from the browser's clock (audit of Dec 18, F15).
  const closeTime = Number(res.ledgers?.[0]?.ledgerCloseTime);
  if (!Number.isSafeInteger(closeTime) || closeTime <= 0) throw new Error(`getLedgers returned no close time for ledger ${l.sequence}: the time of the chain is unknown, read again`);
  return { sequence: l.sequence, closeTime };
}

interface RawEvent {
  contractId: string;
  txHash: string;
  ledger: number;
  ledgerClosedAt: string;
  topic: string[];
  value: string;
}

/** A contract event as the snapshots store it: the first topic is the name, the rest and the data as JSON. */
export function eventJson(e: RawEvent): EventJson {
  const [name, ...rest] = e.topic.map((t) => toNative(decodeScVal(t)));
  return {
    name: name === undefined ? "" : String(name),
    txHash: e.txHash,
    ledger: e.ledger,
    closedAt: e.ledgerClosedAt,
    topics: rest.map(jsonSafe),
    data: jsonSafe(toNative(decodeScVal(e.value))),
  };
}

/** The ledger a getEvents cursor points at ("<toid>-<index>", ledger = toid >> 32). */
/**
 * Ledgers kept clear of the RPC's oldest one: the window moves about one
 * ledger every 5 s, and the nodes behind a public RPC can disagree on where
 * it starts, so asking for exactly `oldestLedger` can be refused.
 */
export const WINDOW_MARGIN = 12;
const WINDOW_RETRIES = 3;
const OUT_OF_RANGE = /startLedger must be within the ledger range/i;

export function cursorLedger(cursor: string): number {
  const toid = /^(\d+)/.exec(cursor)?.[1];
  return toid ? Number(BigInt(toid) >> 32n) : Number.MAX_SAFE_INTEGER;
}

export interface EventScan {
  /** Events by contract, in ledger order. */
  byContract: Map<string, EventJson[]>;
  /** The first ledger the scan covered (the request, or the RPC's oldest ledger plus WINDOW_MARGIN if that was later). */
  from: number;
  /** The latest ledger when the scan ended. */
  to: number;
  /** The oldest ledger the RPC holds. */
  oldestLedger: number;
}

/**
 * Every event of `contracts` from `fromLedger` (or the start of the RPC
 * window) to the latest ledger, in one paged scan: up to five contracts per
 * filter and five filters per request.
 */
export async function scanEvents(rpc: Rpc, contracts: string[], fromLedger: number | null): Promise<EventScan> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await scanOnce(rpc, contracts, fromLedger);
    } catch (err) {
      // The window moved past the first ledger asked for: again, from a fresh getHealth.
      if (attempt + 1 >= WINDOW_RETRIES || !OUT_OF_RANGE.test(err instanceof Error ? err.message : String(err))) throw err;
    }
  }
}

async function scanOnce(rpc: Rpc, contracts: string[], fromLedger: number | null): Promise<EventScan> {
  const byContract = new Map<string, EventJson[]>(contracts.map((c) => [c, []] as const));
  const health = (await rpc("getHealth")) as { oldestLedger: number; latestLedger: number };
  const floor = health.oldestLedger + WINDOW_MARGIN;
  let from = Math.max(fromLedger ?? floor, floor);
  if (from > health.latestLedger) from = health.latestLedger;
  const groups: string[][] = [];
  for (let i = 0; i < contracts.length; i += 5) groups.push(contracts.slice(i, i + 5));
  const batches: string[][][] = [];
  for (let i = 0; i < groups.length; i += 5) batches.push(groups.slice(i, i + 5));
  let to = health.latestLedger;
  let oldest = health.oldestLedger;
  for (const batch of batches) {
    const filters = batch.map((ids) => ({ type: "contract", contractIds: ids }));
    let page = (await rpc("getEvents", { startLedger: from, filters, pagination: { limit: 1000 } })) as { events: RawEvent[]; cursor: string; latestLedger: number; oldestLedger?: number };
    const push = (evs: RawEvent[]) => {
      for (const e of evs) byContract.get(e.contractId)?.push(eventJson(e));
    };
    push(page.events);
    const end = page.latestLedger;
    oldest = page.oldestLedger ?? oldest;
    for (let guard = 0; guard < 2000 && cursorLedger(page.cursor) < end; guard += 1) {
      page = (await rpc("getEvents", { filters, pagination: { cursor: page.cursor, limit: 1000 } })) as typeof page;
      push(page.events);
    }
    to = Math.max(to, end);
  }
  return { byContract, from, to, oldestLedger: oldest };
}

/** The reads collect() makes (packages/tools/src/collect.ts). */
export type CollectReads = Pick<
  WarrantApi,
  | "contractId"
  | "now"
  | "executable"
  | "config"
  | "guardians"
  | "epoch"
  | "dkgStatus"
  | "dealing"
  | "groupKey"
  | "authority"
  | "warrantCount"
  | "warrant"
  | "status"
  | "delivery"
  | "scope"
  | "violations"
  | "generation"
  | "generationInfo"
  | "reshareState"
  | "reshareDealing"
  | "departedAt"
>;

/** A read of a function that builds before the redistribution of shares do not have: they answer as such a build would. */
async function orOlder<T>(p: Promise<T>, older: () => T | Promise<T>, notFound: string[] = []): Promise<T> {
  try {
    return await p;
  } catch (err) {
    if (err instanceof HostFailure && /non-existent contract function|MissingValue/.test(err.detail)) return older();
    if (err instanceof ContractFailure && notFound.includes(err.errorName)) return older();
    throw err;
  }
}

/** The read functions of a Warrant instance that the collector uses, through simulation. */
export class SimChain implements CollectReads {
  constructor(
    private readonly rpc: Rpc,
    readonly contractId: string,
  ) {}

  read(fn: string, args: ScVal[] = []): Promise<unknown> {
    return simulateRead(this.rpc, this.contractId, fn, args);
  }

  async executable(): Promise<Executable> {
    return (await instanceEntry(this.rpc, this.contractId))?.executable ?? { kind: "not-live" };
  }
  async now(): Promise<number> {
    return (await latestLedger(this.rpc)).closeTime;
  }
  async config() {
    return toConfig(await this.read("config"));
  }
  async guardians() {
    return toGuardians(await this.read("guardians"));
  }
  async epoch() {
    return Number(await this.read("epoch"));
  }
  async dkgStatus(epoch: number) {
    return toDkgStatus(await this.read("dkg_status", [u32(epoch)]));
  }
  dealing(epoch: number, dealer: number) {
    return orNull(this.read("dealing", [u32(epoch), u32(dealer)]).then(toDealing), ["NotPosted"]);
  }
  groupKey() {
    return orNull(this.read("group_key").then(toGroupKey), ["KeyNotSet"]);
  }
  authority(address: string) {
    return orNull(this.read("authority", [addr(address)]).then(toAuthority), ["UnknownAuthority"]);
  }
  async warrantCount() {
    return Number(await this.read("warrant_count"));
  }
  warrant(id: number) {
    return orNull(this.read("warrant", [u32(id)]).then(toWarrant), ["UnknownWarrant"]);
  }
  async status(id: number) {
    return toWarrantStatus(await this.read("status", [u32(id)]));
  }
  delivery(id: number, guardian: number) {
    return orNull(this.read("delivery", [u32(id), u32(guardian)]).then(toDelivery), ["NoDelivery"]);
  }
  scope(id: number) {
    return orNull(this.read("scope", [u32(id)]).then(toRevealedScope), ["ScopeNotRevealed"]);
  }
  async violations(id: number) {
    return toViolations(await this.read("violations", [u32(id)]));
  }
  generation() {
    return orOlder(
      this.read("generation").then((v) => Number(v)),
      async () => ((await this.groupKey()) ? 1 : 0),
    );
  }
  generationInfo(g: number) {
    return orOlder(this.read("generation_info", [u32(g)]).then(toGenerationInfo), () => null, ["UnknownGeneration"]);
  }
  reshareState(id: number) {
    return orOlder(this.read("reshare_state", [u32(id)]).then(toReshareState), () => null, ["UnknownReshare"]);
  }
  reshareDealing(id: number, dealer: number) {
    return orOlder(this.read("reshare_dealing", [u32(id), u32(dealer)]).then(toReshareDealing), () => null, ["NotPosted", "UnknownReshare"]);
  }
  departedAt(address: string) {
    return orOlder(
      this.read("departed_at", [addr(address)]).then((v) => (v === null || v === undefined ? null : Number(v))),
      () => null,
    );
  }
}

/**
 * Transfers of the instance's token: the browser has no reader for them (they are only context for the checks).
 * `whyNot` says why a transfer answered null, when the source knows (an error while reading it).
 */
export type TransferSource = ((ref: EventRef) => Promise<TransferJson | null>) & { whyNot?: (ref: EventRef) => string | undefined };

/** collect()'s reader over fetch. Events can be handed in from a shared scan. */
export class FetchReader implements InstanceReader {
  /** Only the reads of CollectReads exist: collect() calls no other. */
  readonly chain: WarrantApi;
  private readonly sim: SimChain;

  constructor(
    private readonly rpc: Rpc,
    readonly info: InstanceInfo,
    private readonly scanned: { events: EventJson[] } | null = null,
    private readonly transfers: TransferSource | null = null,
  ) {
    this.sim = new SimChain(rpc, info.contract);
    this.chain = this.sim as CollectReads as WarrantApi;
  }

  ledger(): Promise<{ sequence: number; closeTime: number }> {
    return latestLedger(this.rpc);
  }

  async registryKey(registry: string, auditorId: number): Promise<Uint8Array | null> {
    try {
      const v = await simulateRead(this.rpc, registry, "get_key", [u32(auditorId)]);
      return v instanceof Uint8Array ? v : null;
    } catch (err) {
      if (err instanceof ContractFailure || err instanceof HostFailure) return null;
      throw err;
    }
  }

  published(id: number, guardian: number): Promise<DeliveryItem[] | null> {
    return orNull(this.sim.read("published", [u32(id), u32(guardian)]).then(toDeliveryItems), ["NoDelivery"]);
  }

  async extensions(id: number): Promise<ExtensionJson[]> {
    const v = (await this.sim.read("extensions", [u32(id)])) as Record<string, unknown>[];
    return v.map((e) => ({
      orderHash: toHex(e.order_hash as Uint8Array),
      previousNoticeAt: Number(e.previous_notice_at),
      newNoticeAt: Number(e.new_notice_at),
      approvers: (e.approvers as unknown[]).map(Number),
      recordedAt: Number(e.recorded_at),
    }));
  }

  transfer(ref: EventRef): Promise<TransferJson | null> {
    return this.transfers ? this.transfers(ref) : Promise.resolve(null);
  }

  whyNot(ref: EventRef): string | undefined {
    return this.transfers?.whyNot?.(ref);
  }

  async events(fromLedger: number | undefined): Promise<{ events: EventJson[]; gaps: string[] }> {
    if (this.scanned) return { events: this.scanned.events, gaps: [] };
    const scan = await scanEvents(this.rpc, [this.info.contract], fromLedger ?? null);
    return { events: scan.byContract.get(this.info.contract) ?? [], gaps: [] };
  }

  async txs(): Promise<TxJson[]> {
    return [];
  }

  /** The named token's wiring, read as chain/token.ts reads it (judged by the checks with the pins built into the page). */
  tokenWiring(token: string): Promise<TokenWiring> {
    return readTokenWiring(this.rpc, token);
  }
}

// ---------------------------------------------------------------- the confidential token a file names

const ascii = new TextDecoder();

/** "Auditor", "VerificationKey:2": a storage key as one string, as chain/token.ts names it. */
function keyName(k: ScVal): string {
  const one = (v: ScVal): string => (v.t === "symbol" || v.t === "string" ? ascii.decode(v.v) : v.t === "u32" ? String(v.v) : `<${v.t}>`);
  return k.t === "vec" ? (k.v ?? []).map(one).join(":") : one(k);
}

/** A contract's instance as the token check reads it: what it runs, its instance storage by key name, its ExistingRoles (null when unread). */
async function contractRead(rpc: Rpc, contract: string): Promise<{ executable: Executable; storage: Map<string, ScVal>; roles: string[] | null }> {
  const res = (await rpc("getLedgerEntries", { keys: [contractInstanceKey(contract)] })) as { entries?: { xdr: string }[] };
  const e = res.entries?.[0];
  if (!e) return { executable: { kind: "not-live" }, storage: new Map(), roles: null };
  // Only the entry of the contract asked for (an answer for another contract is an unknown executable).
  const executable = executableOf(fromBase64(e.xdr), decodeStrKey(contract).payload);
  const storage = new Map<string, ScVal>();
  if (executable.kind !== "wasm") return { executable, storage, roles: null };
  const d = decodeContractData(e.xdr);
  if (d.val.t === "instance") for (const kv of d.val.storage ?? []) storage.set(keyName(kv.key), kv.val);
  return { executable, storage, roles: await rolesOf(rpc, contract) };
}

/** OpenZeppelin's ExistingRoles of `contract` (a persistent entry): the roles that hold an account; null when absent or not that entry. */
async function rolesOf(rpc: Rpc, contract: string): Promise<string[] | null> {
  const key: ScVal = { t: "vec", v: [sym("ExistingRoles")] };
  const res = (await rpc("getLedgerEntries", { keys: [contractDataKey(contract, key)] })) as { entries?: { xdr: string }[] };
  const e = res.entries?.[0];
  if (!e) return null;
  try {
    const d = decodeContractData(e.xdr);
    const same = d.contract === contract && d.durability === 1 && keyName(d.key) === "ExistingRoles" && d.key.t === "vec";
    if (!same || d.val.t !== "vec") return null;
    const roles = (d.val.v ?? []).map((r) => (r.t === "symbol" ? ascii.decode(r.v) : null));
    return roles.every((r): r is string => r !== null) ? roles : null;
  } catch {
    return null;
  }
}

/** What `token` runs and is wired to (its registry, its verifier: code, admin, roles, keys), as chain/token.ts reads it with the SDK. */
export async function readTokenWiring(rpc: Rpc, token: string): Promise<TokenWiring> {
  const t = await contractRead(rpc, token);
  const addressOf = (v: ScVal | undefined): string | null => (v?.t === "address" ? v.v : null);
  const auditor = addressOf(t.storage.get("Auditor"));
  const verifier = addressOf(t.storage.get("Verifier"));
  const v = verifier ? await contractRead(rpc, verifier) : null;
  const verificationKeys: Record<string, string> = {};
  for (const [k, val] of v?.storage ?? []) {
    const m = /^VerificationKey:(\d+)$/.exec(k);
    if (m && val.t === "bytes") verificationKeys[m[1]!] = toHex(sha256(val.v));
  }
  return {
    token: t.executable,
    auditor,
    verifier,
    verifierExecutable: v ? v.executable : null,
    verifierHasAdmin: v ? v.storage.has("Admin") : false,
    verifierRoles: v ? v.roles : null,
    verificationKeys,
  };
}

// ---------------------------------------------------------------- older builds, field by field

const numOr = (v: unknown): number | null => (typeof v === "number" ? v : typeof v === "bigint" ? Number(v) : null);
const strOr = (v: unknown): string | null => (typeof v === "string" ? v : null);
const hexOr = (v: unknown): string | null => (v instanceof Uint8Array ? toHex(v) : null);
const numsOr = (v: unknown): number[] => (Array.isArray(v) ? v.map((x) => numOr(x)).filter((x): x is number => x !== null) : []);
const enumOr = (v: unknown): string | null => (Array.isArray(v) && typeof v[0] === "string" ? v[0] : typeof v === "string" ? v : null);
const objOr = (v: unknown): Record<string, unknown> => (v !== null && typeof v === "object" && !(v instanceof Uint8Array) ? (v as Record<string, unknown>) : {});

async function tryRead(chain: SimChain, fn: string, args: ScVal[] = []): Promise<unknown> {
  try {
    return await chain.read(fn, args);
  } catch (err) {
    if (err instanceof ContractFailure || err instanceof HostFailure) return undefined;
    throw err;
  }
}

/** Picks what the page shows from the reads of a build whose shapes predate the verifier's. */
export async function readOlder(rpc: Rpc, contract: string): Promise<OlderState> {
  const chain = new SimChain(rpc, contract);
  const cfg = objOr(await tryRead(chain, "config"));
  const profile = objOr(cfg.profile);
  const guardians = ((await tryRead(chain, "guardians")) as unknown[] | undefined) ?? [];
  const gk = objOr(await tryRead(chain, "group_key"));
  const registry = strOr(cfg.registry);
  const auditorId = numOr(cfg.auditor_id);
  let registryKey: string | null = null;
  if (registry && auditorId !== null) registryKey = hexOr(await tryRead(new SimChain(rpc, registry), "get_key", [u32(auditorId)]));
  const count = numOr(await tryRead(chain, "warrant_count")) ?? 0;
  const warrants: OlderWarrant[] = [];
  for (let id = 1; id <= count; id += 1) {
    const w = objOr(await tryRead(chain, "warrant", [u32(id)]));
    const st = objOr(await tryRead(chain, "status", [u32(id)]));
    const vs = ((await tryRead(chain, "violations", [u32(id)])) as unknown[] | undefined) ?? [];
    warrants.push({
      id,
      authority: strOr(w.authority),
      scopeHash: hexOr(w.scope_hash),
      legalBasisHash: hexOr(w.legal_basis_hash),
      openedAt: numOr(w.opened_at),
      expiresAt: numOr(w.expires_at),
      noticeAt: numOr(w.notice_at),
      originalNoticeAt: numOr(w.original_notice_at),
      approvals: numsOr(w.approvals),
      rejections: numsOr(w.rejections),
      decision: enumOr(w.decision),
      delivered: numsOr(w.delivered),
      published: numsOr(w.published),
      revealedAt: numOr(w.revealed_at),
      lateFlaggedAt: numOr(w.late_flagged_at),
      state: enumOr(st.state),
      violations: vs.map((x) => {
        const o = objOr(x);
        const ev = objOr(o.event);
        return {
          guardian: numOr(o.guardian) ?? 0,
          kind: (enumOr(o.kind) ?? "OutOfScope") as ViolationJson["kind"],
          event: { txHash: hexOr(ev.tx_hash) ?? "", eventIndex: numOr(ev.event_index) ?? 0 },
          slot: numOr(o.slot) ?? 0,
          recordedAt: numOr(o.recorded_at) ?? 0,
        };
      }),
    });
  }
  return {
    registry,
    auditorId,
    profileName: strOr(profile.name),
    publicTrail: typeof profile.public_trail === "boolean" ? profile.public_trail : null,
    grace: numOr(profile.grace),
    guardians: guardians.map((g, i) => {
      const o = objOr(g);
      return { index: i + 1, address: strOr(o.address) ?? "", suspended: o.suspended === true, suspendedIn: numOr(o.suspended_in) };
    }),
    groupKey: hexOr(gk.key),
    registryKey,
    warrants,
  };
}

// ---------------------------------------------------------------- one instance

export interface ReadOptions {
  /** Ledger of the deployment, where the event scan starts. */
  deployedLedger?: number;
  /** Events from a shared scan of several instances. */
  scan?: EventScan;
  /** Labels known off chain (authority labels by address, legal texts by hash). */
  labels?: Record<string, string>;
  /** The guardians the instance file names, with their labels: compared with the chain's, a label shown only on its address. */
  guardians?: NamedGuardian[];
  /** The guardians the file keeps in previousGuardians (during a redistribution, the current ones). */
  previousGuardians?: NamedGuardian[];
  documents?: Record<string, string>;
  /** Court orders sealed to the guardians, and order texts published at the notice date, by their commitment. */
  sealedDocuments?: Record<string, SealedDocument>;
  publishedDocuments?: Record<string, PublishedDocument>;
  registry?: string;
  auditorId?: number;
  token?: string;
  transfers?: TransferSource;
}

/** Reads one instance: a verifier snapshot when the build's reads have the current shapes, else its trail and picked fields. */
export async function readInstance(rpc: Rpc, contract: string, o: ReadOptions = {}): Promise<InstanceRecord> {
  const head = await latestLedger(rpc);
  const readAt = { ledger: head.sequence, ledgerTime: head.closeTime, iso: new Date(head.closeTime * 1000).toISOString() };
  const scan = o.scan ?? (await scanEvents(rpc, [contract], o.deployedLedger ?? null));
  const events = scan.byContract.get(contract) ?? [];
  const eventsFrom = scan.from;
  const gaps: string[] = [];
  if (o.deployedLedger !== undefined && scan.from > o.deployedLedger) gaps.push(`events before ledger ${scan.from} are outside the RPC window (about 7 days)`);
  const entry = await instanceEntry(rpc, contract);
  if (!entry) {
    return { contract, readAt, format: "unreadable", wasmSha256: null, liveUntilLedger: null, mode: null, events, eventsFrom, gaps: [...gaps, "the instance entry is not live on the ledger (archived or expired): its state cannot be read now"] };
  }
  if (entry.executable.kind !== "wasm") gaps.push(`the instance's executable ${NOT_PLAIN_WASM}: it is ${notPlainWasm(entry.executable)}`);
  const base = { contract, readAt, wasmSha256: entry.wasm, liveUntilLedger: entry.liveUntil, eventsFrom };
  try {
    const config = await new SimChain(rpc, contract).config();
    const info: InstanceInfo = {
      contract,
      // What the instance file names: collect() reads the contract's config() and fails a file that names another registry or id.
      registry: o.registry ?? "",
      auditorId: o.auditorId ?? -1,
      token: o.token ?? "",
      ...(o.deployedLedger !== undefined ? { deployedLedger: o.deployedLedger } : {}),
      ...(o.guardians ? { guardians: o.guardians } : {}),
      ...(o.previousGuardians ? { previousGuardians: o.previousGuardians } : {}),
      ...(o.labels ? { labels: o.labels } : {}),
      ...(o.documents ? { documents: o.documents } : {}),
      ...(o.sealedDocuments ? { sealedDocuments: o.sealedDocuments } : {}),
      ...(o.publishedDocuments ? { publishedDocuments: o.publishedDocuments } : {}),
    };
    const reader = new FetchReader(rpc, info, { events }, o.transfers ?? null);
    const snapshot = await collect(reader, info, { readTxs: false });
    snapshot.gaps.push(...gaps);
    let boundTo: string | null | undefined;
    if (config.mode === "Bound") {
      try {
        const v = await simulateRead(rpc, config.registry, "get_auditor", [u32(config.auditorId)]);
        boundTo = typeof v === "string" ? v : null;
      } catch (err) {
        if (!(err instanceof ContractFailure || err instanceof HostFailure)) throw err;
        boundTo = null;
      }
    }
    return { ...base, readAt: { ledger: snapshot.ledger, ledgerTime: snapshot.ledgerTime, iso: snapshot.takenAt }, format: "current", mode: config.mode, ...(boundTo !== undefined ? { boundTo } : {}), snapshot, gaps: [] };
  } catch (err) {
    // The RPC failing is a failure; a build whose reads have older shapes is read field by field.
    if (err instanceof RpcError) throw err;
    gaps.push(`the reads of this build have older shapes than the verifier's (${err instanceof Error ? err.message : String(err)}): the page shows its trail and the fields it can pick`);
  }
  const older = await readOlder(rpc, contract);
  const mode: Mode = events.some((e) => e.name.startsWith("pop_")) ? "Bound" : "V080";
  return { ...base, format: "older", mode, older, events, gaps };
}

/** Reads several instances with one shared event scan. */
export async function readInstances(rpc: Rpc, items: { contract: string; options?: ReadOptions }[], fromLedger: number | null, concurrency = 2): Promise<{ records: InstanceRecord[]; scan: EventScan }> {
  const scan = await scanEvents(rpc, items.map((i) => i.contract), fromLedger);
  const records = await pool(
    items.map((i) => () => readInstance(rpc, i.contract, { ...i.options, scan })),
    concurrency,
  );
  return { records, scan };
}
