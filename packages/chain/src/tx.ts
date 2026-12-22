/**
 * Transactions and reads against the testnet RPC: simulate, assemble, sign,
 * send and wait, with retries for the transient answers the RPC gives
 * (TRY_AGAIN_LATER, a stale sequence number, a transaction not yet seen, a
 * timeout, an HTTP 5xx, the RPC's internal error), each after a longer wait
 * than the one before. Whatever stops a call is an Error with a readable
 * message (errors.ts), never the RPC's bare error object.
 */

import {
  Account,
  BASE_FEE,
  Contract,
  FeeBumpTransaction,
  Keypair,
  Operation,
  SorobanDataBuilder,
  Transaction,
  TransactionBuilder,
  rpc,
  xdr,
} from "@stellar/stellar-sdk";

import { ContractError, RpcError, SimulationError, asContractError, errorMessage, isTransient, toError } from "./errors.js";
import { TESTNET } from "./network.js";
import type { TxResult } from "./types.js";

/** The all-zero account: a source for read-only simulations that needs no funding. */
export const NULL_ACCOUNT = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));

export interface RetryOptions {
  /** Calls in all, the first one included. Default 5. */
  attempts?: number;
  /** The first wait; each next one doubles it (1, 2, 4, 8 s by default). */
  baseMs?: number;
  /** The longest single wait. Default 15 s. */
  maxMs?: number;
  /** What is being called (the RPC method), put in front of the error text. */
  label?: string;
  sleep?: (ms: number) => Promise<void>;
}

/** The wait before attempt `attempt` (2, 3, ...): base, 2 base, 4 base, ... up to maxMs, plus up to half a base of jitter. */
export function backoffMs(attempt: number, baseMs: number, maxMs = 15_000): number {
  if (baseMs <= 0) return 0;
  return Math.min(maxMs, baseMs * 2 ** (attempt - 2)) + Math.floor(Math.random() * (baseMs / 2));
}

/** The error that ends a series of attempts: what the last attempt said, and that it kept failing. */
function gaveUp(err: unknown, label: string | undefined, attempts: number): Error {
  if (err instanceof ContractError || err instanceof TxFailedError) return err;
  const text = errorMessage(err);
  const head = label && !text.startsWith(`${label}:`) ? `${label}: ` : "";
  const code = err !== null && typeof err === "object" && typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : undefined;
  return new RpcError(`${head}${text} (still failing after ${attempts} attempts)`, code, { cause: err, exhausted: true });
}

/**
 * Calls `fn`; a transient failure (errors.ts, isTransient) is tried again
 * after a longer wait each time. A failure that is not transient comes back
 * at once: an Error as it was thrown, anything else as an RpcError.
 */
export async function withRetry<T>(fn: () => Promise<T>, o: RetryOptions = {}): Promise<T> {
  const attempts = Math.max(1, o.attempts ?? 5);
  const wait = o.sleep ?? sleep;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      if (!isTransient(err)) throw toError(err, o.label);
      if (attempt >= attempts) throw gaveUp(err, o.label, attempts);
      await wait(backoffMs(attempt + 1, o.baseMs ?? 1000, o.maxMs));
    }
  }
}

/** The RPC reads a retrying server retries (nothing that sends a transaction). */
const READS = new Set([
  "getHealth",
  "getNetwork",
  "getLatestLedger",
  "getLedgerEntries",
  "_getLedgerEntries",
  "getLedgerEntry",
  "getEvents",
  "getTransaction",
  "getTransactions",
  "getLedgers",
  "getAccount",
  "getFeeStats",
  "getVersionInfo",
  "getContractData",
  "getContractWasmByContractId",
  "getContractWasmByHash",
  "simulateTransaction",
]);
const RETRYING = Symbol("warrant.retrying");

/**
 * The same RPC client, whose reads retry transient failures (withRetry) and
 * whose errors are always Errors with a readable message. Sending is left to
 * submitOp, which retries with a new simulation and a new sequence number.
 */
export function retrying<T extends object>(server: T, o: Omit<RetryOptions, "label"> = {}): T {
  return new Proxy(server, {
    get(target, prop, receiver) {
      if (prop === RETRYING) return true;
      const v = Reflect.get(target, prop, receiver) as unknown;
      if (typeof v === "function" && typeof prop === "string" && READS.has(prop)) {
        const f = v as (...a: unknown[]) => unknown;
        return (...args: unknown[]) => withRetry(() => Promise.resolve(f.apply(target, args)), { ...o, label: prop });
      }
      // Everything else as it is: other methods (prepareTransaction, sendTransaction) run with `this`
      // being the proxy, so the reads they make are retried too; the client's own properties (its
      // HTTP client is itself a function with methods) are not wrapped.
      return v;
    },
  });
}

/** Whether `server` came from retrying(). */
export function isRetrying(server: object): boolean {
  return (server as Record<symbol, unknown>)[RETRYING] === true;
}

let shared: rpc.Server | undefined;
/** The testnet RPC client every command shares; its reads retry transient failures. */
export function rpcServer(): rpc.Server {
  shared ??= retrying(new rpc.Server(TESTNET.rpcUrl));
  return shared;
}

export interface SentTx extends TxResult {
  returnValue?: xdr.ScVal;
  envelope: xdr.TransactionEnvelope;
}

/** The part of the RPC server that sending a transaction needs (a fake one in tests). */
export interface TxPort {
  getAccount(address: string): Promise<Account>;
  prepareTransaction(tx: Transaction): Promise<Transaction | FeeBumpLike>;
  sendTransaction(tx: Transaction | FeeBumpTransaction): Promise<rpc.Api.SendTransactionResponse>;
  /** Needed only when a resource fee does not fit the fee field of a transaction (feeBumped). */
  simulateTransaction?(tx: Transaction): Promise<rpc.Api.SimulateTransactionResponse>;
  getTransaction(hash: string): Promise<rpc.Api.GetTransactionResponse>;
}
type FeeBumpLike = { sign(...k: Keypair[]): void };

/** A transaction that was included in a ledger but failed there. */
export class TxFailedError extends Error {
  constructor(
    readonly hash: string,
    readonly code: string,
  ) {
    super(`transaction ${hash} failed on chain (${code})`);
    this.name = "TxFailedError";
  }
}

function failureCode(r: rpc.Api.GetTransactionResponse): string {
  try {
    const res = (r as rpc.Api.GetFailedTransactionResponse).resultXdr.result();
    const outer = res.switch().name;
    try {
      return `${outer}: ${res.results()[0]!.tr().value().switch().name}`;
    } catch {
      return outer;
    }
  } catch {
    return "unknown";
  }
}

/** Waits for a sent transaction; throws TxFailedError if it failed on chain. */
export async function waitForTx(hash: string, port: TxPort = rpcServer(), timeoutMs = 120_000): Promise<SentTx> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    let r: rpc.Api.GetTransactionResponse;
    try {
      r = await port.getTransaction(hash);
    } catch (err) {
      if (Date.now() > until) throw err;
      await sleep(2000);
      continue;
    }
    if (r.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      const env = r.envelopeXdr;
      const v1 = env.switch().name === "envelopeTypeTxFeeBump" ? env.feeBump().tx().innerTx().v1() : env.v1();
      const data = v1.tx().ext().value() as xdr.SorobanTransactionData | undefined;
      const instructions = data && typeof data.resources === "function" ? data.resources().instructions() : 0;
      return {
        hash,
        ledger: r.ledger,
        feeCharged: BigInt(r.resultXdr.feeCharged().toString()),
        instructions,
        returnValue: r.returnValue,
        envelope: r.envelopeXdr,
      };
    }
    if (r.status === rpc.Api.GetTransactionStatus.FAILED) throw new TxFailedError(hash, failureCode(r));
    if (Date.now() > until) throw new Error(`transaction ${hash} not confirmed after ${Math.round(timeoutMs / 1000)} s`);
    await sleep(1500);
  }
}

/** The largest fee a transaction that is not a fee bump can carry: its fee field is 32 bits (about 429 XLM). */
export const MAX_TX_FEE = 0xffff_ffff;

/** Whether `err` is the SDK refusing to write a fee above MAX_TX_FEE into a transaction. */
export function feeTooLargeForTransaction(err: unknown): boolean {
  return /invalid u32 value/i.test(errorMessage(err));
}

/**
 * The transaction for a call whose resource fee does not fit the 32-bit fee
 * field of a transaction. Found on testnet on Dec 22, 2026: the third
 * confirm_dkg of the reference instance writes the group key and the trail
 * entries for months, and the testnet's rent put its resource fee at about
 * 748 XLM. The inner transaction keeps a fee that fits and declares the real
 * resource fee; a fee bump from the same signer, whose fee field is 64 bits,
 * pays it. The network accepts an inner fee below the resource fee when a fee
 * bump covers it (checked on testnet the same day). Returns the signed fee bump.
 */
export async function feeBumped(signer: Keypair, raw: Transaction, port: Pick<TxPort, "simulateTransaction">, method: string): Promise<FeeBumpTransaction> {
  if (!port.simulateTransaction) throw new Error(`${method}: the resource fee does not fit a transaction, and this RPC client cannot simulate for a fee bump`);
  const sim = await port.simulateTransaction(raw);
  if (rpc.Api.isSimulationError(sim)) throw asContractError(new Error(sim.error), method);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(`${method}: the simulation did not succeed`);
  const resourceFee = BigInt(sim.minResourceFee);
  // Assemble with a zero resource fee so that the inner fee stays BASE_FEE, then declare the real one.
  const data = sim.transactionData.build();
  data.resourceFee(xdr.Int64.fromString("0"));
  const assembled = rpc.assembleTransaction(raw, { ...sim, minResourceFee: "0", transactionData: new SorobanDataBuilder(data) }).build();
  const env = assembled.toEnvelope();
  env.v1().tx().ext().sorobanData().resourceFee(xdr.Int64.fromString(resourceFee.toString()));
  const inner = new Transaction(env, TESTNET.passphrase);
  inner.sign(signer);
  // The SDK adds the resource fee the inner transaction declares to the fee bump's fee.
  const bump = TransactionBuilder.buildFeeBumpTransaction(signer, BASE_FEE, inner, TESTNET.passphrase);
  bump.sign(signer);
  return bump;
}

/**
 * Simulate, assemble, sign, send and wait for one operation. Transient RPC
 * answers (TRY_AGAIN_LATER, txBadSeq, a timeout, an HTTP 5xx) are retried
 * after growing waits; so is a failure on chain (for example
 * ResourceLimitExceeded when another guardian's transaction in the same
 * ledger changed the state the simulation measured): the operation is
 * simulated again, and a contract error found by that simulation is thrown.
 * What stops it is an Error with the last answer and the number of attempts.
 */
export async function submitOp(signer: Keypair, op: xdr.Operation, method: string, port: TxPort = rpcServer(), baseMs = 1000): Promise<SentTx> {
  const attempts = 5;
  let lastErr: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (attempt > 1) await sleep(backoffMs(attempt, baseMs));
    let tx: Transaction | FeeBumpTransaction;
    try {
      const account = await port.getAccount(signer.publicKey());
      const raw = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: TESTNET.passphrase }).addOperation(op).setTimeout(120).build();
      try {
        const prepared = (await port.prepareTransaction(raw)) as Transaction;
        prepared.sign(signer);
        tx = prepared;
      } catch (err) {
        // A resource fee above MAX_TX_FEE: the same call, paid by a fee bump from the same signer.
        if (!feeTooLargeForTransaction(err)) throw err;
        tx = await feeBumped(signer, raw, port, method);
      }
    } catch (err) {
      const mapped = asContractError(err, method);
      if (mapped !== err) throw mapped;
      if (!isTransient(err)) throw toError(err, method);
      lastErr = err;
      continue;
    }
    let sent: rpc.Api.SendTransactionResponse;
    try {
      sent = await port.sendTransaction(tx);
    } catch (err) {
      lastErr = err;
      continue;
    }
    if (sent.status === "TRY_AGAIN_LATER") {
      lastErr = new Error(`${method}: the RPC said TRY_AGAIN_LATER`);
      continue;
    }
    if (sent.status === "ERROR") {
      const code = sent.errorResult?.result().switch().name ?? "unknown";
      lastErr = new Error(`${method}: transaction refused (${code})`);
      if (code === "txBadSeq" || code === "txInsufficientFee" || code === "txTooLate") continue;
      throw lastErr;
    }
    try {
      return await waitForTx(sent.hash, port);
    } catch (err) {
      lastErr = err;
      if (err instanceof TxFailedError) continue;
      throw toError(err, method);
    }
  }
  throw gaveUp(lastErr, method, attempts);
}

/**
 * Sign, send and wait for a transaction without contract calls (for example
 * createAccount operations), retried like submitOp: TRY_AGAIN_LATER, a stale
 * sequence number or a lost answer is sent again with a new sequence number
 * after a growing wait. A refusal for any other reason stops at once.
 */
export async function submitClassic(signer: Keypair, ops: xdr.Operation[], label: string, port: Pick<TxPort, "getAccount" | "sendTransaction" | "getTransaction"> = rpcServer(), baseMs = 1000): Promise<SentTx> {
  const attempts = 5;
  let lastErr: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (attempt > 1) await sleep(backoffMs(attempt, baseMs));
    let tx: Transaction;
    try {
      const account = await port.getAccount(signer.publicKey());
      let b = new TransactionBuilder(account, { fee: String(Number(BASE_FEE) * ops.length), networkPassphrase: TESTNET.passphrase });
      for (const op of ops) b = b.addOperation(op);
      tx = b.setTimeout(120).build();
    } catch (err) {
      if (!isTransient(err)) throw toError(err, label);
      lastErr = err;
      continue;
    }
    tx.sign(signer);
    let sent: rpc.Api.SendTransactionResponse;
    try {
      sent = await port.sendTransaction(tx);
    } catch (err) {
      lastErr = err;
      continue;
    }
    if (sent.status === "TRY_AGAIN_LATER") {
      lastErr = new Error(`${label}: the RPC said TRY_AGAIN_LATER`);
      continue;
    }
    if (sent.status === "ERROR") {
      const code = sent.errorResult?.result().switch().name ?? "unknown";
      lastErr = new Error(`${label}: transaction refused (${code})`);
      if (code === "txBadSeq" || code === "txInsufficientFee" || code === "txTooLate") continue;
      throw lastErr;
    }
    return waitForTx(sent.hash, port as TxPort);
  }
  throw gaveUp(lastErr, label, attempts);
}

export async function invokeContract(signer: Keypair, contractId: string, method: string, args: xdr.ScVal[]): Promise<SentTx> {
  return submitOp(signer, new Contract(contractId).call(method, ...args), method);
}

/** Read-only call through simulation (the shared client retries transient failures); contract errors become ContractError. */
export async function simulateRead(contractId: string, method: string, args: xdr.ScVal[]): Promise<xdr.ScVal> {
  const tx = new TransactionBuilder(new Account(NULL_ACCOUNT, "0"), { fee: BASE_FEE, networkPassphrase: TESTNET.passphrase })
    .addOperation(new Contract(contractId).call(method, ...args))
    .setTimeout(60)
    .build();
  const sim = await rpcServer().simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw asContractError(new SimulationError(`${method}: ${sim.error}`), method);
  const ok = sim as rpc.Api.SimulateTransactionSuccessResponse;
  if (!ok.result) throw new Error(`${method}: simulation returned no result`);
  return ok.result.retval;
}

/** A JSON-RPC call to the testnet RPC that returns the raw JSON result (no XDR decoding). */
export type RawRpc = (method: string, params?: Record<string, unknown>) => Promise<any>;

/** Raw JSON-RPC calls to `url`, retried like the shared client's reads; errors become RpcErrors with the RPC's code and message. */
export function rawRpcAt(url: string, o: Omit<RetryOptions, "label"> = {}): RawRpc {
  const once = async (method: string, params?: Record<string, unknown>): Promise<unknown> => {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, ...(params ? { params } : {}) }),
    });
    if (!res.ok) throw new RpcError(`${method}: the RPC answered HTTP ${res.status}`);
    const body = (await res.json()) as { result?: unknown; error?: unknown };
    if (body.error !== undefined) throw toError(body.error, method);
    return body.result;
  };
  return (method, params) => withRetry(() => once(method, params), { ...o, label: method });
}

export const rawRpc: RawRpc = rawRpcAt(TESTNET.rpcUrl);

/**
 * Close time of the latest ledger, the contract's clock. Read from the JSON
 * field ledgerCloseTime: the SDK's getLedgers also decodes the ledger header,
 * which fails on headers newer than the SDK (seen on testnet on 15/12/2026).
 */
export async function ledgerTime(call: RawRpc = rawRpc): Promise<number> {
  const latest = (await call("getLatestLedger")) as { sequence: number };
  const res = (await call("getLedgers", { startLedger: latest.sequence, pagination: { limit: 1 } })) as { ledgers?: { ledgerCloseTime: string }[] };
  const l = res.ledgers?.[0];
  if (!l) throw new Error("the RPC returned no ledger");
  return Number(l.ledgerCloseTime);
}

export async function accountExists(address: string): Promise<boolean> {
  try {
    await rpcServer().getAccount(address);
    return true;
  } catch {
    return false;
  }
}

/** Funds a testnet account through Friendbot unless it already exists. */
export async function fundWithFriendbot(address: string): Promise<"funded" | "existed"> {
  if (await accountExists(address)) return "existed";
  const res = await fetch(`${TESTNET.friendbotUrl}/?addr=${encodeURIComponent(address)}`);
  if (!res.ok) {
    // Friendbot answers 400 when the account was created in the meantime.
    if (await accountExists(address)) return "existed";
    throw new Error(`Friendbot answered ${res.status}`);
  }
  for (let i = 0; i < 10; i += 1) {
    if (await accountExists(address)) return "funded";
    await sleep(1500);
  }
  throw new Error("Friendbot accepted the request but the account does not show up yet");
}

/** Whether a wasm with this hash is installed on the network. */
export async function wasmInstalled(hashHex: string): Promise<boolean> {
  const key = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(hashHex, "hex") }));
  const res = await rpcServer().getLedgerEntries(key);
  return res.entries.length > 0;
}

export async function uploadWasm(signer: Keypair, wasm: Buffer): Promise<SentTx> {
  return submitOp(signer, Operation.uploadContractWasm({ wasm }), "upload wasm");
}
