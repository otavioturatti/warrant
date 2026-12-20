/**
 * The live reader: everything collect() needs, read from the testnet RPC.
 * Read-only: simulations, getEvents, getTransaction, getLedgerEntries.
 */

import { StrKey, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import {
  ContractError,
  RpcTransferLookup,
  WarrantClient,
  errorMessage,
  rawRpc,
  readContractInstance,
  readTokenWiring,
  registryKey,
  rpcServer,
  simulateRead,
  toDeliveryItem,
  transferPayloadOf,
  u32Val,
  type DeliveryItem,
  type DeployedInstance,
  type EventRef,
  type RawEntries,
  type RawRpc,
  type TokenWiring,
  type TransferLookup,
} from "@warrant/chain";
import { pointHex, toHex, transferEventToJson } from "@warrant/core";

import { FallbackTransferLookup, rpcOldestLedger, type ArchiveTransferLookup } from "../../guardian/src/archive.js";
import { namedGuardians, type InstanceInfo, type InstanceReader } from "./collect.js";
import { eventRefJson, hex, type EventJson, type ExtensionJson, type TransferJson, type TxJson } from "./snapshot.js";

/** Bytes as hex, bigint as a number when it fits (else a string), recursively. */
export function jsonSafe(v: unknown): unknown {
  if (v instanceof Uint8Array) return hex(v);
  if (typeof v === "bigint") return v <= BigInt(Number.MAX_SAFE_INTEGER) && v >= -BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v.toString();
  if (Array.isArray(v)) return v.map(jsonSafe);
  if (v !== null && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, jsonSafe(x)]));
  return v;
}

/** A contract event from the RPC as EventJson: the first topic is the event name. */
export function eventJson(e: { topic: xdr.ScVal[]; value: xdr.ScVal; txHash: string; ledger: number; ledgerClosedAt: string }): EventJson {
  const [name, ...rest] = e.topic;
  return {
    name: name ? String(scValToNative(name)) : "",
    txHash: e.txHash,
    ledger: e.ledger,
    closedAt: e.ledgerClosedAt,
    topics: rest.map((t) => jsonSafe(scValToNative(t))),
    data: jsonSafe(scValToNative(e.value)),
  };
}

/** What a transaction did, from its envelope: the contract function, or the operation. */
export function describeEnvelope(env: xdr.TransactionEnvelope): { fn: string; source: string; contract?: string } {
  const tx = env.switch().name === "envelopeTypeTxFeeBump" ? env.feeBump().tx().innerTx().v1().tx() : env.v1().tx();
  const src = tx.sourceAccount();
  const source = src.switch().name === "keyTypeMuxedEd25519" ? StrKey.encodeEd25519PublicKey(src.med25519().ed25519()) : StrKey.encodeEd25519PublicKey(src.ed25519());
  const op = tx.operations()[0];
  if (!op) return { fn: "empty", source };
  const body = op.body();
  const kind = body.switch().name;
  if (kind !== "invokeHostFunction") {
    const n = tx.operations().length;
    return { fn: n > 1 ? `${kind} x${n}` : kind, source };
  }
  const hf = body.invokeHostFunctionOp().hostFunction();
  switch (hf.switch().name) {
    case "hostFunctionTypeInvokeContract": {
      const ic = hf.invokeContract();
      return { fn: ic.functionName().toString(), source, contract: StrKey.encodeContract(ic.contractAddress().contractId() as unknown as Buffer) };
    }
    case "hostFunctionTypeUploadContractWasm":
      return { fn: "upload wasm", source };
    default:
      return { fn: "create contract", source };
  }
}

const RETENTION = /ledger range: (\d+) - (\d+)/;

/** The ledger a getEvents cursor points at ("<toid>-<index>", ledger = toid >> 32). */
export function cursorLedger(cursor: string): number {
  const toid = /^(\d+)/.exec(cursor)?.[1];
  return toid ? Number(BigInt(toid) >> 32n) : Number.MAX_SAFE_INTEGER;
}

/** The RPC lookup of `token`, falling back to the event archive (for ledgers older than the RPC window) when it is the archive of that token. */
export function lookupWithArchive(rpcLookup: TransferLookup, archive: ArchiveTransferLookup | null, token: string, oldestLedger: (() => Promise<number>) | null = rpcOldestLedger): TransferLookup {
  return archive && archive.file.token === token ? new FallbackTransferLookup(rpcLookup, archive, oldestLedger) : rpcLookup;
}

/** The RPC calls the live reader makes itself: the shared testnet client by default (its reads retry transient failures), a fake one in tests. */
export interface LivePorts {
  server: Pick<rpc.Server, "getEvents" | "getTransaction" | "getLatestLedger">;
  raw: RawRpc;
  /** Ledger entries as raw bytes (the token's and its verifier's instances, chain/token.ts). */
  entries: RawEntries;
}

export class LiveReader implements InstanceReader {
  readonly chain: WarrantClient;
  private readonly lookups = new Map<string, TransferLookup>();
  private readonly txCache = new Map<string, rpc.Api.GetSuccessfulTransactionResponse | null>();
  private readonly ports: LivePorts;

  constructor(
    readonly info: InstanceInfo,
    readonly archive: ArchiveTransferLookup | null = null,
    ports: Partial<LivePorts> = {},
  ) {
    this.chain = new WarrantClient(info.contract, info.deployedLedger);
    this.ports = { server: ports.server ?? rpcServer(), raw: ports.raw ?? rawRpc, entries: ports.entries ?? (rpcServer() as unknown as RawEntries) };
  }

  /** The token's transfer lookup; without a token id, the contract the transfer transaction called. */
  private async lookupFor(txHash: string): Promise<TransferLookup | null> {
    let token = this.info.token;
    if (!token) {
      const tx = await this.tx(txHash);
      token = tx ? (describeEnvelope(tx.envelopeXdr).contract ?? "") : "";
      if (!token) return null;
    }
    let l = this.lookups.get(token);
    if (!l) {
      l = lookupWithArchive(new RpcTransferLookup(token), this.archive, token);
      this.lookups.set(token, l);
    }
    return l;
  }

  async ledger(): Promise<{ sequence: number; closeTime: number }> {
    const latest = (await this.ports.raw("getLatestLedger")) as { sequence: number };
    const res = (await this.ports.raw("getLedgers", { startLedger: latest.sequence, pagination: { limit: 1 } })) as { ledgers?: { ledgerCloseTime: string }[] };
    // The states (Approved, Delivered, LATE...) are recomputed from this time: it comes from the chain or the run
    // stops, never from this computer's clock (audit of Dec 18, F15).
    const closeTime = Number(res.ledgers?.[0]?.ledgerCloseTime);
    if (!Number.isSafeInteger(closeTime) || closeTime <= 0) throw new Error(`getLedgers returned no close time for ledger ${latest.sequence}: the time of the chain is unknown, run again`);
    return { sequence: latest.sequence, closeTime };
  }

  registryKey(registry: string, auditorId: number): Promise<Uint8Array | null> {
    return registryKey(registry, auditorId);
  }

  async published(id: number, guardian: number): Promise<DeliveryItem[] | null> {
    try {
      return (scValToNative(await simulateRead(this.info.contract, "published", [u32Val(id), u32Val(guardian)])) as unknown[]).map(toDeliveryItem);
    } catch (err) {
      if (err instanceof ContractError && err.errorName === "NoDelivery") return null;
      throw err;
    }
  }

  async extensions(id: number): Promise<ExtensionJson[]> {
    const v = scValToNative(await simulateRead(this.info.contract, "extensions", [u32Val(id)])) as Record<string, unknown>[];
    return v.map((e) => ({
      orderHash: hex(e.order_hash as Uint8Array),
      previousNoticeAt: Number(e.previous_notice_at),
      newNoticeAt: Number(e.new_notice_at),
      approvers: (e.approvers as unknown[]).map(Number),
      recordedAt: Number(e.recorded_at),
    }));
  }

  async tx(hash: string): Promise<rpc.Api.GetSuccessfulTransactionResponse | null> {
    if (this.txCache.has(hash)) return this.txCache.get(hash)!;
    let r: rpc.Api.GetTransactionResponse;
    try {
      r = await this.ports.server.getTransaction(hash);
    } catch {
      return null;
    }
    const ok = r.status === rpc.Api.GetTransactionStatus.SUCCESS ? (r as rpc.Api.GetSuccessfulTransactionResponse) : null;
    this.txCache.set(hash, ok);
    return ok;
  }

  private readonly unreadable = new Map<string, string>();

  /** Why reading a transfer failed, when it threw: that transfer is not readable, and the rest of the collection goes on. */
  whyNot(ref: EventRef): string | undefined {
    return this.unreadable.get(`${toHex(ref.txHash)}#${ref.eventIndex}`);
  }

  async transfer(ref: EventRef): Promise<TransferJson | null> {
    try {
      const lookup = await this.lookupFor(toHex(ref.txHash));
      const t = lookup ? await lookup.transferAt(ref) : null;
      if (!t) return null;
      const tx = await this.tx(toHex(ref.txHash));
      const spend = tx ? transferPayloadOf(tx.envelopeXdr)["c_spend_new"] : undefined;
      return { event: eventRefJson(t.event), ledger: t.ledger, transfer: transferEventToJson(t.transfer), cTransfer: pointHex(t.cTransfer), ...(spend ? { cSpendNew: hex(spend) } : {}) };
    } catch (err) {
      // One transfer that cannot be read (a transaction of an unexpected shape, an RPC error) is not readable: a SKIP
      // line where it is needed, never an ok, and never the end of the whole run.
      this.unreadable.set(`${toHex(ref.txHash)}#${ref.eventIndex}`, errorMessage(err));
      return null;
    }
  }

  /** What the named token runs and is wired to, read from the ledger entries (judged by the checks, chain/token-rules.ts). */
  tokenWiring(token: string): Promise<TokenWiring> {
    return readTokenWiring((id) => readContractInstance(this.ports.entries, id), token);
  }

  async events(fromLedger: number | undefined): Promise<{ events: EventJson[]; gaps: string[] }> {
    const server = this.ports.server;
    const gaps: string[] = [];
    const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [this.info.contract] }];
    let start = fromLedger ?? (await server.getLatestLedger()).sequence - 120_000;
    let page: rpc.Api.GetEventsResponse;
    try {
      page = await server.getEvents({ startLedger: start, filters, limit: 200 });
    } catch (err) {
      const m = RETENTION.exec(errorMessage(err));
      if (!m) throw err;
      start = Number(m[1]) + 1;
      gaps.push(`events before ledger ${start} are outside the RPC window (about 7 days); transaction links of older steps are missing`);
      page = await server.getEvents({ startLedger: start, filters, limit: 200 });
    }
    // Each call scans a bounded range of ledgers (about 10,000): page on until
    // the cursor passes the latest ledger, even through empty pages.
    const out: EventJson[] = page.events.map(eventJson);
    const end = page.latestLedger;
    for (let guard = 0; guard < 1000 && cursorLedger(page.cursor) < end; guard += 1) {
      page = await server.getEvents({ cursor: page.cursor, filters, limit: 200 });
      out.push(...page.events.map(eventJson));
    }
    return { events: out, gaps };
  }

  async txs(hashes: string[]): Promise<TxJson[]> {
    const out: TxJson[] = [];
    for (const h of hashes) {
      const r = await this.tx(h);
      if (!r) continue;
      const d = describeEnvelope(r.envelopeXdr);
      const data = r.envelopeXdr.switch().name === "envelopeTypeTx" ? (r.envelopeXdr.v1().tx().ext().value() as xdr.SorobanTransactionData | undefined) : undefined;
      out.push({
        hash: h,
        ledger: r.ledger,
        closedAt: new Date(Number(r.createdAt) * 1000).toISOString(),
        fn: d.fn,
        source: d.source,
        feeCharged: r.resultXdr.feeCharged().toString(),
        ...(data && typeof data.resources === "function" ? { instructions: data.resources().instructions() } : {}),
      });
    }
    return out;
  }
}

export function infoOf(inst: DeployedInstance): InstanceInfo {
  return {
    contract: inst.contract,
    registry: inst.registry,
    auditorId: inst.auditorId,
    token: inst.token,
    ...(inst.deployedLedger !== undefined ? { deployedLedger: inst.deployedLedger } : {}),
    ...(inst.file.deployTx ? { deployTx: inst.file.deployTx } : {}),
    ...(inst.file.wasmSha256 ? { wasmSha256: inst.file.wasmSha256 } : {}),
    guardians: namedGuardians(inst.guardians)!,
    ...(inst.file.previousGuardians ? { previousGuardians: namedGuardians(inst.file.previousGuardians)! } : {}),
    labels: inst.labels,
    documents: inst.documents,
    // Only an instance file that has the map seals its order texts (older ones kept them in the clear).
    ...(inst.file.sealedDocuments ? { sealedDocuments: inst.sealedDocuments } : {}),
    publishedDocuments: inst.publishedDocuments,
  };
}
