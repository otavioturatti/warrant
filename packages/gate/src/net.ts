/**
 * Testnet plumbing for the gate: configuration, a transaction runner that
 * records hash, ledger, fee and simulated instructions, a log that goes to the
 * terminal and to gate/logs, and the split between public records
 * (gate/deployments, committed) and secrets (.state, gitignored).
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  Operation,
  TransactionBuilder,
  rpc,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";

export const NET = {
  name: "testnet",
  rpcUrl: "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
  friendbotUrl: "https://friendbot.stellar.org",
  passphrase: "Test SDF Network ; September 2015",
} as const;

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const STATE_DIR = join(ROOT, ".state");
export const DEPLOY_FILE = join(ROOT, "gate/deployments/testnet.json");
export const TX_FILE = join(ROOT, "gate/deployments/testnet-txs.json");

export const server = new rpc.Server(NET.rpcUrl);

export const explorerTx = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
export const explorerContract = (id: string) => `https://stellar.expert/explorer/testnet/contract/${id}`;

// ---------------------------------------------------------------- logging

let logFile: string | undefined;

export function openLog(name: string): void {
  logFile = join(ROOT, "gate/logs", `${name}.log`);
  mkdirSync(dirname(logFile), { recursive: true });
  appendFileSync(logFile, `\n# ${name}, started ${new Date().toISOString()}\n`);
}

export function log(line: string): void {
  const stamped = `${new Date().toISOString().replace(/\.\d{3}Z$/, "Z")}  ${line}`;
  console.log(stamped);
  if (logFile) appendFileSync(logFile, `${stamped}\n`);
}

// ---------------------------------------------------------------- JSON state

export function readJson<T>(path: string, fallback: T): T {
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : fallback;
}

export function writeJson(path: string, value: unknown, mode?: number): void {
  mkdirSync(dirname(path), { recursive: true });
  const text = `${JSON.stringify(value, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v), 2)}\n`;
  writeFileSync(path, text, mode === undefined ? undefined : { mode });
}

/** Secrets live in .state/secrets.json (mode 600, gitignored) and are never printed. */
export function secret(name: string, create: () => string): string {
  const path = join(STATE_DIR, "secrets.json");
  const all = readJson<Record<string, string>>(path, {});
  if (all[name] === undefined) {
    all[name] = create();
    writeJson(path, all, 0o600);
  }
  return all[name]!;
}

export function keypair(name: string): Keypair {
  return Keypair.fromSecret(secret(`account.${name}`, () => Keypair.random().secret()));
}

export async function friendbot(address: string): Promise<void> {
  try {
    await server.getAccount(address);
    return;
  } catch {
    /* not found: fund it */
  }
  const res = await fetch(`${NET.friendbotUrl}/?addr=${encodeURIComponent(address)}`);
  if (!res.ok && res.status !== 400) throw new Error(`friendbot ${res.status} for ${address}`);
  log(`friendbot funded ${address}`);
}

// ---------------------------------------------------------------- transactions

export interface TxRecord {
  label: string;
  hash: string;
  ledger: number;
  feeCharged: string;
  /** CPU instructions the RPC simulation measured (declared in the transaction's Soroban resources). */
  instructions: number;
  readBytes?: number;
  writeBytes: number;
  latencyMs: number;
  at: string;
}

export function recordTx(rec: TxRecord): void {
  const all = readJson<TxRecord[]>(TX_FILE, []);
  all.push(rec);
  writeJson(TX_FILE, all);
}

/** Ledger, fee and declared resources of a transaction that already succeeded. */
export async function txFacts(hash: string): Promise<{ ledger: number; feeCharged: bigint; instructions: number; writeBytes: number; envelope: xdr.TransactionEnvelope; returnValue?: xdr.ScVal }> {
  for (let i = 0; i < 40; i += 1) {
    const r = await server.getTransaction(hash);
    if (r.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      const env = r.envelopeXdr;
      const data = env.v1().tx().ext().sorobanData();
      return {
        ledger: r.ledger,
        feeCharged: BigInt(r.resultXdr.feeCharged().toString()),
        instructions: data.resources().instructions(),
        writeBytes: data.resources().writeBytes(),
        envelope: env,
        returnValue: r.returnValue,
      };
    }
    if (r.status === rpc.Api.GetTransactionStatus.FAILED) throw new Error(`transaction ${hash} failed on chain`);
    await new Promise((res) => setTimeout(res, 1000));
  }
  throw new Error(`transaction ${hash} not found after 40 s`);
}

/** Log and record a confirmed transaction (also for ones the confidential SDK submitted). */
export async function confirm(label: string, hash: string, startedAt: number): Promise<TxRecord & { returnValue?: xdr.ScVal; envelope: xdr.TransactionEnvelope }> {
  const f = await txFacts(hash);
  const rec: TxRecord = {
    label,
    hash,
    ledger: f.ledger,
    feeCharged: f.feeCharged.toString(),
    instructions: f.instructions,
    writeBytes: f.writeBytes,
    latencyMs: Date.now() - startedAt,
    at: new Date().toISOString(),
  };
  recordTx(rec);
  log(`${label}: tx ${hash} ledger ${f.ledger}, ${f.instructions.toLocaleString("en-US")} instructions, fee ${f.feeCharged} stroops, ${rec.latencyMs} ms`);
  log(`  ${explorerTx(hash)}`);
  return { ...rec, returnValue: f.returnValue, envelope: f.envelope };
}

/** Simulate, assemble, sign, send and wait for one Soroban operation. */
export async function submit(label: string, source: Keypair, op: xdr.Operation, extraSigners: Keypair[] = []) {
  const t0 = Date.now();
  const account = await server.getAccount(source.publicKey());
  const raw = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: NET.passphrase })
    .addOperation(op)
    .setTimeout(60)
    .build();
  const tx = (await server.prepareTransaction(raw)) as Transaction;
  tx.sign(source, ...extraSigners);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error(`${label}: send failed ${JSON.stringify(sent.errorResult?.toXDR("base64"))}`);
  return confirm(label, sent.hash, t0);
}

export async function invoke(label: string, source: Keypair, contractId: string, method: string, args: xdr.ScVal[]) {
  return submit(label, source, new Contract(contractId).call(method, ...args));
}

/** Read-only call: simulation result and the instructions it measured. */
export async function simulateRead(contractId: string, method: string, args: xdr.ScVal[], sourceAddress: string) {
  const account = await server.getAccount(sourceAddress);
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: NET.passphrase })
    .addOperation(new Contract(contractId).call(method, ...args))
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`simulate ${method}: ${sim.error}`);
  const ok = sim as rpc.Api.SimulateTransactionSuccessResponse;
  return { retval: ok.result?.retval, instructions: ok.transactionData.build().resources().instructions() };
}

export async function uploadWasm(label: string, source: Keypair, wasm: Buffer): Promise<string> {
  const r = await submit(label, source, Operation.uploadContractWasm({ wasm }));
  return Buffer.from(r.returnValue!.bytes()).toString("hex");
}

export async function deployContract(label: string, source: Keypair, wasmHashHex: string, constructorArgs: xdr.ScVal[], salt?: Buffer): Promise<string> {
  const op = Operation.createCustomContract({
    address: new Address(source.publicKey()),
    wasmHash: Buffer.from(wasmHashHex, "hex"),
    constructorArgs,
    ...(salt ? { salt } : {}),
  });
  const r = await submit(label, source, op);
  return Address.fromScVal(r.returnValue!).toString();
}
