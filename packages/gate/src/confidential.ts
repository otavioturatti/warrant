/**
 * Thin layer over the OpenZeppelin confidential-token SDK for the gate:
 * participants with recoverable keys, provers, state engines, event lookup and
 * decoding the transfer payload (where C_transfer lives) from a transaction.
 */

import { join } from "node:path";

import { Keypair, xdr } from "@stellar/stellar-sdk";
import {
  buildRegisterWitness,
  buildTransferWitness,
  submitDeposit,
  submitMerge,
  submitRegister,
  submitTransfer,
  ChainClient,
  CircuitProver,
  StateEngine,
  deriveKeys,
  deriveSk,
  fetchEvents,
  keypairSigner,
  pointFromBytes,
  sep53Payload,
  skSigningMessage,
  type KeyPair,
  type Point,
  type Signer,
  type TransferEvent,
} from "stellar-confidential-token-sdk";
import { loadCircuit, type CircuitName } from "stellar-confidential-token-sdk/proving/artifacts";
import { JsonFileStore } from "stellar-confidential-token-sdk/state/json-store";

import { saveDeployment, type Deployment } from "./deployment.js";
import { NET, STATE_DIR, confirm, friendbot, keypair, log, type TxRecord } from "./net.js";

export function chainClient(dep: Deployment): ChainClient {
  return new ChainClient({
    rpcUrl: NET.rpcUrl,
    networkPassphrase: NET.passphrase,
    contracts: { token: dep.token!, verifier: dep.verifier!, auditor: dep.registry! },
  });
}

export interface Participant {
  label: string;
  keypair: Keypair;
  address: string;
  signer: Signer;
  keys: KeyPair;
}

/**
 * Confidential keys derived from the account's Ed25519 signature over the
 * SDK's SEP-53 payload (the recoverable path): signed twice, verified, compared.
 */
export function participant(label: string, token: string): Participant {
  const kp = keypair(label);
  const payload = Buffer.from(sep53Payload(skSigningMessage(token, kp.publicKey())));
  const a = kp.sign(payload);
  const b = kp.sign(payload);
  if (!kp.verify(payload, a) || !a.equals(b)) throw new Error(`${label}: key-derivation signature is not deterministic`);
  const d = deriveSk(new Uint8Array(a), token, kp.publicKey());
  return { label, keypair: kp, address: kp.publicKey(), signer: keypairSigner(kp.secret(), NET.passphrase), keys: deriveKeys(d.sk, d.addrF) };
}

const provers = new Map<CircuitName, CircuitProver>();

export async function prove(name: CircuitName, inputs: Record<string, string>): Promise<{ proof: Uint8Array; ms: number }> {
  let p = provers.get(name);
  if (!p) {
    p = new CircuitProver(loadCircuit(name));
    provers.set(name, p);
  }
  const t0 = Date.now();
  const { proof } = await p.prove(inputs);
  const ms = Date.now() - t0;
  log(`${name} proof: ${proof.length} bytes in ${ms} ms`);
  return { proof, ms };
}

export async function closeProvers(): Promise<void> {
  await Promise.all([...provers.values()].map((p) => p.destroy()));
  provers.clear();
}

export function engine(client: ChainClient, p: Participant, fromLedger: number): StateEngine {
  return new StateEngine({
    client,
    store: new JsonFileStore(join(STATE_DIR, `openings.${p.label}.json`)),
    keys: p.keys,
    address: p.address,
    fromLedger,
  });
}

/** The parsed `transfer` event emitted by a given transaction. */
export async function transferEventOf(client: ChainClient, txHash: string, ledger: number): Promise<TransferEvent> {
  const res = await fetchEvents(client, { startLedger: ledger, contractId: client.cfg.contracts.token, pageLimit: 200 });
  const ev = res.events.find((e) => e.type === "transfer" && e.txHash === txHash);
  if (!ev || ev.type !== "transfer") throw new Error(`no transfer event for tx ${txHash} at ledger ${ledger}`);
  return ev;
}

/** The transfer payload as the token received it (fields named as in OpenZeppelin's TransferPayload). */
export function transferPayloadOf(envelope: xdr.TransactionEnvelope): Record<string, Uint8Array> {
  const op = envelope.v1().tx().operations()[0]!;
  const args = op.body().invokeHostFunctionOp().hostFunction().invokeContract().args();
  const data = args[args.length - 1]!;
  const outer = xdr.ScVal.fromXDR(Buffer.from(data.bytes()));
  const payload = outer.map()!.find((e) => e.key().sym().toString() === "payload")!.val();
  const out: Record<string, Uint8Array> = {};
  for (const e of payload.map()!) out[e.key().sym().toString()] = new Uint8Array(e.val().bytes());
  return out;
}

export function cTransferOf(envelope: xdr.TransactionEnvelope): Point {
  const c = transferPayloadOf(envelope)["c_transfer"];
  if (!c) throw new Error("no c_transfer in the transfer payload");
  return pointFromBytes(c);
}

/** Sync, then read the spendable opening; retry while the RPC's events lag the balance read. */
export async function spendable(e: StateEngine): Promise<{ v: bigint; r: bigint }> {
  for (let i = 0; ; i += 1) {
    await e.sync();
    try {
      return await e.spendableForProof();
    } catch (err) {
      if (i >= 8) throw err;
      await new Promise((res) => setTimeout(res, 2000));
    }
  }
}

/** Register under `auditorId` unless already registered; returns the registration ledger. */
export async function ensureRegistered(client: ChainClient, dep: Deployment, p: Participant, auditorId: number): Promise<number> {
  await friendbot(p.address);
  const reg = (dep.registeredLedger ??= {});
  const onChain = await client.confidentialBalance(p.address);
  if (onChain) {
    if (onChain.auditorId !== auditorId) throw new Error(`${p.label} is registered under auditor id ${onChain.auditorId}, not ${auditorId}`);
    log(`${p.label} ${p.address}: already registered under auditor id ${onChain.auditorId}`);
    return reg[p.label]!;
  }
  const w = buildRegisterWitness(p.keys, p.address);
  const { proof } = await prove("register", w.inputs);
  const t0 = Date.now();
  const r = await submitRegister(client, p.signer, p.address, auditorId, w, proof);
  const tx = await confirm(`${p.label} register (auditor id ${auditorId})`, r.hash, t0);
  reg[p.label] = tx.ledger;
  saveDeployment(dep);
  return tx.ledger;
}

/** Make sure `p` can spend `amount`: deposit 100 XLM (public) and merge when short. */
export async function ensureSpendable(client: ChainClient, p: Participant, e: StateEngine, amount: bigint): Promise<void> {
  const st = await e.sync();
  if (st.spendable.v >= amount) return;
  const deposit = 1_000_000_000n;
  let t0 = Date.now();
  const d = await submitDeposit(client, p.signer, p.address, p.address, deposit);
  await confirm(`${p.label} deposit ${deposit} stroops (public)`, d.hash, t0);
  t0 = Date.now();
  const m = await submitMerge(client, p.signer, p.address);
  await confirm(`${p.label} merge (no proof)`, m.hash, t0);
}

export interface SentTransfer {
  tx: TxRecord & { envelope: xdr.TransactionEnvelope };
  ev: TransferEvent;
  cTransfer: Point;
  proofMs: number;
}

/** A confidential transfer built and proven with the SDK, encrypted to the registry keys of both parties' auditor ids. */
export async function confidentialTransfer(
  client: ChainClient,
  from: Participant,
  fromEngine: StateEngine,
  to: Participant,
  amount: bigint,
  label: string,
): Promise<SentTransfer> {
  await ensureSpendable(client, from, fromEngine, amount);
  const { v, r } = await spendable(fromEngine);
  const sender = await client.confidentialBalance(from.address);
  const recipient = await client.confidentialBalance(to.address);
  if (!sender || !recipient) throw new Error("both parties must be registered");
  const kAudS = await client.auditorKey(sender.auditorId);
  const kAudR = await client.auditorKey(recipient.auditorId);
  log(`${label}: sender auditor id ${sender.auditorId}, recipient auditor id ${recipient.auditorId}`);
  const w = buildTransferWitness({ keys: from.keys, v, r, amount, pvkB: to.keys.PVK, kAudR, kAudS });
  const { proof, ms } = await prove("transfer", w.inputs);
  const t0 = Date.now();
  const sent = await submitTransfer(client, from.signer, from.address, to.address, w, proof);
  const tx = await confirm(`${from.label} confidential transfer ${amount} stroops to ${to.label} (${label})`, sent.hash, t0);
  const ev = await transferEventOf(client, tx.hash, tx.ledger);
  return { tx, ev, cTransfer: cTransferOf(tx.envelope), proofMs: ms };
}
