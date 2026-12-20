/**
 * Builds a snapshot (snapshot.ts) of one instance from a reader: the live
 * testnet (live.ts) or, in the tests, the in-memory contract. Only reads.
 */

import { notPlainWasm, type DeliveryItem, type EventRef, type PublishedDocument, type SealedDocument, type TokenWiring, type WarrantApi } from "@warrant/chain";

import {
  SNAPSHOT_VERSION,
  authorityJson,
  dealingJson,
  deliveryItemJson,
  eventKey,
  eventRefJson,
  eventRefOf,
  groupKeyJson,
  guardianJson,
  hex,
  revealedScopeJson,
  violationJson,
  warrantRecordJson,
  type DkgEpochJson,
  type EventJson,
  type EventRefJson,
  type ExtensionJson,
  type GenerationJson,
  type ReshareDealingJson,
  type ReshareJson,
  type Snapshot,
  type TransferJson,
  type TxJson,
  type WarrantJson,
} from "./snapshot.js";

/** Everything the collector reads. The live reader talks to the RPC; tests implement it in memory. */
export interface InstanceReader {
  readonly chain: WarrantApi;
  /** Latest ledger and its close time (the contract's clock). */
  ledger(): Promise<{ sequence: number; closeTime: number }>;
  registryKey(registry: string, auditorId: number): Promise<Uint8Array | null>;
  /** published(id, guardian): the items of a published bundle, or null. */
  published(id: number, guardian: number): Promise<DeliveryItem[] | null>;
  extensions(id: number): Promise<ExtensionJson[]>;
  /** A confidential transfer event with C_transfer (and the sender's new commitment), or null. */
  transfer(ref: EventRef): Promise<TransferJson | null>;
  /** Why transfer(ref) answered null, when the reader knows (an error while reading it). */
  whyNot?(ref: EventRef): string | undefined;
  /** The instance's contract events from `fromLedger`, with what could not be read. */
  events(fromLedger: number | undefined): Promise<{ events: EventJson[]; gaps: string[] }>;
  /** Transactions by hash; unknown ones are left out. */
  txs(hashes: string[]): Promise<TxJson[]>;
  /** What the confidential token `token` is wired to, read on the network; a reader without it leaves the token unconfirmed. */
  tokenWiring?(token: string): Promise<TokenWiring>;
}

export interface InstanceInfo {
  contract: string;
  /** The registry and the auditor id the instance file names ("" and -1 when it names none): compared with the contract's config(), which is what is read. */
  registry: string;
  auditorId: number;
  token: string;
  deployedLedger?: number;
  deployTx?: string;
  wasmSha256?: string;
  /**
   * The guardians the instance file names, with their labels: compared with the chain's, and a label is shown
   * only on the address (and X25519 key) the file gives for it.
   */
  guardians?: NamedGuardian[];
  /**
   * The guardians the file keeps in previousGuardians: during a redistribution, the current ones (update-guardians
   * writes them, the guardian command takes the file only when the network's are exactly these). setupChecks
   * compares them with the chain's; their labels go on the same addresses (and keys) only.
   */
  previousGuardians?: NamedGuardian[];
  /** Authority labels by address (the contract stores only the hash). */
  labels?: Record<string, string>;
  /** Older runs: legal basis texts in the clear, by their plain SHA-256 hex. */
  documents?: Record<string, string>;
  /** Court orders sealed to the guardians, by their commitment (hex): the text stays secret until the notice date. */
  sealedDocuments?: Record<string, SealedDocument>;
  /** Court order texts published at the notice date with their salts, by their commitment (hex). */
  publishedDocuments?: Record<string, PublishedDocument>;
}

/** A guardian as an instance file names it: index, address, X25519 key (hex, with or without "x25519:"), label. */
export interface NamedGuardian {
  index: number;
  address: string;
  x25519: string;
  label?: string;
}

/** The X25519 key of an instance file ("x25519:" and hex) as plain lower-case hex. */
export const namedKeyHex = (text: unknown): string => (typeof text === "string" ? text.trim().replace(/^x25519:/, "").toLowerCase() : "");

/** The guardians an instance file lists, as InstanceInfo carries them. */
export function namedGuardians(gs: readonly { index: number; address: string; x25519: string; label?: string }[] | undefined): NamedGuardian[] | undefined {
  return gs?.map((g) => ({ index: g.index, address: g.address, x25519: namedKeyHex(g.x25519), ...(g.label ? { label: g.label } : {}) }));
}

/**
 * The label the file gives the guardian at `index`, only if the file names it at `address` (and, when given, with
 * `x25519`): in its guardians, or else in its previousGuardians (during a redistribution, the current guardians).
 */
export function labelOf(info: Pick<InstanceInfo, "guardians" | "previousGuardians">, index: number, address: string, x25519?: string): string | undefined {
  for (const list of [info.guardians, info.previousGuardians]) {
    const n = list?.find((g) => g.index === index);
    if (n?.label && n.address === address && (x25519 === undefined || namedKeyHex(n.x25519) === x25519)) return n.label;
  }
  return undefined;
}

/** What the instance file says about the court order under `commitment`: its public text and salt, and who has a sealed copy. */
export function orderTextOf(info: Pick<InstanceInfo, "documents" | "sealedDocuments" | "publishedDocuments">, commitment: string): { text?: string; salt?: string; sealedFor?: number[] } {
  const pub = info.publishedDocuments?.[commitment];
  const legacy = info.documents?.[commitment];
  const sealed = info.sealedDocuments?.[commitment];
  const sealedFor = sealed
    ? Object.keys(sealed.boxes)
        .map(Number)
        .filter((r) => r >= 1)
        .sort((a, b) => a - b)
    : undefined;
  return {
    ...(pub ? { text: pub.text, salt: pub.salt } : legacy !== undefined ? { text: legacy } : {}),
    ...(sealedFor ? { sealedFor } : {}),
  };
}

/** A transaction hash the caller knows, with how to call it in the report. */
export interface KnownTx {
  hash: string;
  label?: string;
  who?: string;
}

export interface CollectOptions {
  /** Transfers to read even before any scope is revealed (the demo knows them), with labels. */
  transfers?: { event: EventRefJson; label?: string }[];
  /** Transactions the caller made and recorded (labels, who), merged with what the chain shows. */
  knownTxs?: KnownTx[];
  /** Read fee and function of every transaction (one RPC call each). Default true. */
  readTxs?: boolean;
}

const legalFields = (o: ReturnType<typeof orderTextOf>) => ({
  ...(o.text !== undefined ? { legalText: o.text } : {}),
  ...(o.salt ? { legalSalt: o.salt } : {}),
  ...(o.sealedFor ? { legalSealedFor: o.sealedFor } : {}),
});

export async function collect(reader: InstanceReader, info: InstanceInfo, opts: CollectOptions = {}): Promise<Snapshot> {
  const chain = reader.chain;
  const gaps: string[] = [];
  const { sequence, closeTime } = await reader.ledger();
  // The code the instance runs, from its ledger entry (the instance file only says what was deployed). The file
  // stands in only when no ledger entry was read at all (the in-memory contract), and the snapshot says so.
  const exe = await chain.executable();
  const fromFile = exe.kind === "not-read" && info.wasmSha256 !== undefined;
  const wasm = exe.kind === "wasm" ? exe.sha256 : fromFile ? info.wasmSha256 : undefined;
  // The registry and the auditor id are the contract's own (the key under them is the one the token encrypts to):
  // the instance file only names them, and a file that names others is a failure in setupChecks, never what is read.
  const config = await chain.config();
  const named =
    info.registry !== "" || info.auditorId >= 0 || info.guardians
      ? {
          ...(info.registry !== "" || info.auditorId >= 0 ? { registry: info.registry, auditorId: info.auditorId } : {}),
          ...(info.guardians ? { guardians: info.guardians.map((g) => ({ index: g.index, address: g.address, x25519: namedKeyHex(g.x25519) })) } : {}),
          ...(info.previousGuardians ? { previousGuardians: info.previousGuardians.map((g) => ({ index: g.index, address: g.address, x25519: namedKeyHex(g.x25519) })) } : {}),
        }
      : undefined;
  // A label from the file goes only on the address (and X25519 key) the file names for it: setupChecks fails any difference.
  const guardians = (await chain.guardians()).map((g) => guardianJson(g, labelOf(info, g.index, g.address, hex(g.x25519))));
  const epoch = await chain.epoch();

  const dkg: DkgEpochJson[] = [];
  for (let e = 1; e <= epoch; e += 1) {
    const st = await chain.dkgStatus(e);
    const dealings = [];
    for (let j = 1; j <= 3; j += 1) {
      const d = await chain.dealing(e, j);
      if (d) dealings.push(dealingJson(j, d));
    }
    dkg.push({ ...st, dealings });
  }
  const gk = await chain.groupKey();
  const registryKey = await reader.registryKey(config.registry, config.auditorId);
  // The token the transfers are read from is only named (by --token or the instance file): what it runs and is
  // wired to is read here and judged by the checks against the pins (verification of Dec 20, N1).
  let tokenRead: Pick<Snapshot, "tokenWiring" | "tokenWiringError"> = {};
  if (info.token && reader.tokenWiring) {
    try {
      tokenRead = { tokenWiring: await reader.tokenWiring(info.token) };
    } catch (err) {
      tokenRead = { tokenWiringError: err instanceof Error ? err.message : String(err) };
    }
  }
  const reshareFields = await collectGenerations(chain, (i, address) => labelOf(info, i, address));

  const { events, gaps: eventGaps } = await reader.events(info.deployedLedger);
  gaps.push(...eventGaps);

  const count = await chain.warrantCount();
  const warrants: WarrantJson[] = [];
  const authorityAddrs = new Set<string>(events.filter((e) => e.name === "authority_proposed").map((e) => String(e.topics[0])));
  const wantTransfers = new Map<string, { event: EventRefJson; label?: string }>();
  for (const t of opts.transfers ?? []) wantTransfers.set(eventKey(t.event), t);

  for (let id = 1; id <= count; id += 1) {
    const w = (await chain.warrant(id))!;
    authorityAddrs.add(w.authority);
    const status = await chain.status(id);
    const deliveries = [];
    for (const g of w.delivered) {
      const d = await chain.delivery(id, g);
      if (d) deliveries.push({ guardian: g, bundleHash: hex(d.bundleHash), envelope: hex(d.envelope), deliveredAt: d.deliveredAt });
    }
    const scope = await chain.scope(id);
    const published = [];
    for (const g of w.published) {
      const items = await reader.published(id, g);
      if (items) published.push({ guardian: g, items: items.map(deliveryItemJson) });
    }
    for (const it of scope?.items ?? []) if (!wantTransfers.has(eventKey(eventRefJson(it.event)))) wantTransfers.set(eventKey(eventRefJson(it.event)), { event: eventRefJson(it.event) });
    for (const p of published) for (const it of p.items) if (!wantTransfers.has(eventKey(it.event))) wantTransfers.set(eventKey(it.event), { event: it.event });
    const legalHash = hex(w.legalBasisHash);
    warrants.push({
      id,
      warrant: warrantRecordJson(w),
      status,
      deliveries,
      scope: scope ? revealedScopeJson(scope) : null,
      published,
      violations: (await chain.violations(id)).map(violationJson),
      extensions: (await reader.extensions(id)).map((x) => {
        const o = orderTextOf(info, x.orderHash);
        return { ...x, ...(o.text !== undefined ? { orderText: o.text } : {}), ...(o.salt ? { orderSalt: o.salt } : {}), ...(o.sealedFor ? { orderSealedFor: o.sealedFor } : {}) };
      }),
      ...legalFields(orderTextOf(info, legalHash)),
    });
  }

  const authorities = [];
  for (const a of authorityAddrs) {
    const rec = await chain.authority(a);
    if (rec) authorities.push(authorityJson(a, rec, info.labels?.[a]));
  }

  const transfers: TransferJson[] = [];
  for (const t of wantTransfers.values()) {
    const found = await reader.transfer(eventRefOf(t.event));
    if (found) transfers.push({ ...found, ...(t.label ? { label: t.label } : {}) });
    else {
      const why = reader.whyNot?.(eventRefOf(t.event));
      gaps.push(`transfer ${t.event.txHash}#${t.event.eventIndex} not readable (${why ?? "older than the RPC window?"})`);
    }
  }

  const known = new Map((opts.knownTxs ?? []).map((t) => [t.hash, t] as const));
  const hashes = new Set<string>([...events.map((e) => e.txHash), ...known.keys(), ...(info.deployTx ? [info.deployTx] : [])]);
  let txs: TxJson[] = [];
  if (opts.readTxs !== false) {
    const read = await reader.txs([...hashes]);
    const byHash = new Map(read.map((t) => [t.hash, t] as const));
    txs = [...hashes].map((h) => {
      const r = byHash.get(h);
      const k = known.get(h);
      return r ? { ...r, ...(k?.who ? { who: k.who } : {}), ...(k?.label ? { label: k.label } : {}) } : undefined;
    }).filter((t): t is TxJson => t !== undefined);
    for (const h of hashes) if (!byHash.has(h)) gaps.push(`transaction ${h} not readable (older than the RPC window?)`);
  }
  txs.sort((a, b) => a.ledger - b.ledger || a.hash.localeCompare(b.hash));

  return {
    version: SNAPSHOT_VERSION,
    network: "testnet",
    takenAt: new Date(closeTime * 1000).toISOString(),
    ledger: sequence,
    ledgerTime: closeTime,
    contract: info.contract,
    ...(info.deployedLedger !== undefined ? { deployedLedger: info.deployedLedger } : {}),
    ...(info.deployTx ? { deployTx: info.deployTx } : {}),
    ...(wasm ? { wasmSha256: wasm } : {}),
    ...(fromFile ? { wasmFrom: "instance-file" as const } : {}),
    ...(exe.kind !== "wasm" && exe.kind !== "not-read" ? { executable: notPlainWasm(exe) } : {}),
    ...(info.sealedDocuments !== undefined ? { sealedOrders: true } : {}),
    registry: config.registry,
    auditorId: config.auditorId,
    registryFrom: "config" as const,
    ...(named ? { named } : {}),
    token: info.token,
    ...tokenRead,
    profile: config.profile,
    guardians,
    epoch,
    dkg,
    groupKey: gk ? groupKeyJson(gk) : null,
    ...reshareFields,
    registryKey: registryKey ? hex(registryKey) : null,
    authorities,
    warrants,
    transfers,
    events,
    txs,
    ...(info.labels && Object.keys(info.labels).length > 0 ? { labels: { ...info.labels } } : {}),
    gaps,
  };
}

/**
 * Generations of shares, redistributions and their dealings. Empty for a
 * build without redistribution (generation_info answers null there).
 */
async function collectGenerations(chain: WarrantApi, label: (index: number, address: string) => string | undefined): Promise<Pick<Snapshot, "generations" | "reshares" | "departed">> {
  const current = await chain.generation();
  const generations: GenerationJson[] = [];
  for (let g = 1; g <= current; g += 1) {
    const r = await chain.generationInfo(g);
    if (!r) return {};
    generations.push({
      generation: r.generation,
      guardians: r.guardians.map((x) => guardianJson(x, g === current ? label(x.index, x.address) : undefined)),
      verification: r.verification.map(hex),
      startedAt: r.startedAt,
      endedAt: r.endedAt,
      reshare: r.reshare,
      dealers: [...r.dealers],
    });
  }
  if (generations.length === 0) return {};
  const reshares: ReshareJson[] = [];
  for (let id = 1; ; id += 1) {
    const r = await chain.reshareState(id);
    if (!r) break;
    const dealings: ReshareDealingJson[] = [];
    for (const j of r.dealt) {
      const d = await chain.reshareDealing(id, j);
      if (d) dealings.push({ dealer: j, b0: hex(d.b0), b1: hex(d.b1), shares: d.shares.length });
    }
    reshares.push({ ...r, newGuardians: r.newGuardians.map((c) => ({ address: c.address, x25519: hex(c.x25519) })), dealings });
  }
  const departed: Record<string, number> = {};
  for (const g of generations.slice(0, -1)) {
    for (const x of g.guardians) {
      const t = await chain.departedAt(x.address);
      if (t !== null) departed[x.address] = t;
    }
  }
  return { generations, reshares, ...(Object.keys(departed).length > 0 ? { departed } : {}) };
}
