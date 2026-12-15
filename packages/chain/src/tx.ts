/**
 * Transactions and reads against the testnet RPC: simulate, assemble, sign,
 * send and wait, with retries for the transient answers the RPC gives
 * (TRY_AGAIN_LATER, a stale sequence number, a transaction not yet seen).
 */

import {
  Account,
  BASE_FEE,
  Contract,
  Keypair,
  Operation,
  TransactionBuilder,
  rpc,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";

import { asContractError } from "./errors.js";
import { TESTNET } from "./network.js";
import type { TxResult } from "./types.js";

/** The all-zero account: a source for read-only simulations that needs no funding. */
export const NULL_ACCOUNT = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));

let shared: rpc.Server | undefined;
export function rpcServer(): rpc.Server {
  shared ??= new rpc.Server(TESTNET.rpcUrl);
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
  sendTransaction(tx: Transaction): Promise<rpc.Api.SendTransactionResponse>;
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
      const data = r.envelopeXdr.v1().tx().ext().value() as xdr.SorobanTransactionData | undefined;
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

/**
 * Simulate, assemble, sign, send and wait for one operation. Transient RPC
 * answers are retried; so is a failure on chain (for example
 * ResourceLimitExceeded when another guardian's transaction in the same
 * ledger changed the state the simulation measured): the operation is
 * simulated again, and a contract error found by that simulation is thrown.
 */
export async function submitOp(signer: Keypair, op: xdr.Operation, method: string, port: TxPort = rpcServer(), backoffMs = 1000): Promise<SentTx> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    if (attempt > 1) await sleep(backoffMs * attempt + Math.floor(Math.random() * backoffMs));
    let tx: Transaction;
    try {
      const account = await port.getAccount(signer.publicKey());
      const raw = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: TESTNET.passphrase }).addOperation(op).setTimeout(120).build();
      tx = (await port.prepareTransaction(raw)) as Transaction;
    } catch (err) {
      const mapped = asContractError(err, method);
      if (mapped !== err) throw mapped;
      lastErr = err;
      if (!isTransient(err)) throw err;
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
      throw err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(`${method}: gave up after retries`);
}

function isTransient(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /timeout|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|503|502|504|429|fetch failed|network/i.test(msg);
}

export async function invokeContract(signer: Keypair, contractId: string, method: string, args: xdr.ScVal[]): Promise<SentTx> {
  return submitOp(signer, new Contract(contractId).call(method, ...args), method);
}

/** Read-only call through simulation; contract errors become ContractError. */
export async function simulateRead(contractId: string, method: string, args: xdr.ScVal[]): Promise<xdr.ScVal> {
  const server = rpcServer();
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const tx = new TransactionBuilder(new Account(NULL_ACCOUNT, "0"), { fee: BASE_FEE, networkPassphrase: TESTNET.passphrase })
        .addOperation(new Contract(contractId).call(method, ...args))
        .setTimeout(60)
        .build();
      const sim = await server.simulateTransaction(tx);
      if (rpc.Api.isSimulationError(sim)) throw asContractError(new Error(sim.error), method);
      const ok = sim as rpc.Api.SimulateTransactionSuccessResponse;
      if (!ok.result) throw new Error(`${method}: simulation returned no result`);
      return ok.result.retval;
    } catch (err) {
      lastErr = err;
      if (!isTransient(err)) throw err;
      await sleep(1500 * attempt);
    }
  }
  throw lastErr;
}

/** A JSON-RPC call to the testnet RPC that returns the raw JSON result (no XDR decoding). */
export type RawRpc = (method: string, params?: Record<string, unknown>) => Promise<any>;

export const rawRpc: RawRpc = async (method, params) => {
  const res = await fetch(TESTNET.rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, ...(params ? { params } : {}) }),
  });
  if (!res.ok) throw new Error(`${method}: the RPC answered HTTP ${res.status}`);
  const body = (await res.json()) as { result?: unknown; error?: { message?: string } };
  if (body.error) throw new Error(`${method}: ${body.error.message ?? "RPC error"}`);
  return body.result;
};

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
