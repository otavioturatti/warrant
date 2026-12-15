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

/** Waits for a sent transaction; throws if it failed on chain. */
export async function waitForTx(hash: string, timeoutMs = 120_000): Promise<SentTx> {
  const server = rpcServer();
  const until = Date.now() + timeoutMs;
  for (;;) {
    let r: rpc.Api.GetTransactionResponse;
    try {
      r = await server.getTransaction(hash);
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
    if (r.status === rpc.Api.GetTransactionStatus.FAILED) {
      throw new Error(`transaction ${hash} failed on chain (result ${r.resultXdr.result().switch().name})`);
    }
    if (Date.now() > until) throw new Error(`transaction ${hash} not confirmed after ${Math.round(timeoutMs / 1000)} s`);
    await sleep(1500);
  }
}

/** Simulate, assemble, sign, send and wait for one operation, retrying transient failures. */
export async function submitOp(signer: Keypair, op: xdr.Operation, method: string): Promise<SentTx> {
  const server = rpcServer();
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    let tx: Transaction;
    try {
      const account = await server.getAccount(signer.publicKey());
      const raw = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: TESTNET.passphrase }).addOperation(op).setTimeout(120).build();
      tx = (await server.prepareTransaction(raw)) as Transaction;
    } catch (err) {
      const mapped = asContractError(err, method);
      if (mapped !== err) throw mapped;
      lastErr = err;
      if (!isTransient(err)) throw err;
      await sleep(2000 * attempt);
      continue;
    }
    tx.sign(signer);
    let sent: rpc.Api.SendTransactionResponse;
    try {
      sent = await server.sendTransaction(tx);
    } catch (err) {
      lastErr = err;
      await sleep(2000 * attempt);
      continue;
    }
    if (sent.status === "TRY_AGAIN_LATER") {
      lastErr = new Error(`${method}: RPC said TRY_AGAIN_LATER`);
      await sleep(3000 * attempt);
      continue;
    }
    if (sent.status === "ERROR") {
      const code = sent.errorResult?.result().switch().name ?? "unknown";
      lastErr = new Error(`${method}: transaction refused (${code})`);
      if (code === "txBadSeq" || code === "txInsufficientFee") {
        await sleep(2000 * attempt);
        continue;
      }
      throw lastErr;
    }
    return waitForTx(sent.hash);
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

/** Close time of the latest ledger, the contract's clock. */
export async function ledgerTime(): Promise<number> {
  const server = rpcServer();
  const latest = await server.getLatestLedger();
  const res = await server.getLedgers({ startLedger: latest.sequence, pagination: { limit: 1 } });
  const l = res.ledgers[0];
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
