/**
 * The demo's confidential-token wallets (Alice, Bob, Carol), built on the
 * unmodified OpenZeppelin SDK exactly as its README shows: confidential keys
 * derived from the account's signature over the SDK's SEP-53 payload,
 * register with a proof, deposit, merge, and transfer with a proof.
 */

import { join } from "node:path";

import { Keypair } from "@stellar/stellar-sdk";
import { TESTNET } from "@warrant/chain";
import {
  ChainClient,
  CircuitProver,
  StateEngine,
  buildRegisterWitness,
  buildTransferWitness,
  deriveKeys,
  deriveSk,
  keypairSigner,
  sep53Payload,
  skSigningMessage,
  submitDeposit,
  submitMerge,
  submitRegister,
  submitTransfer,
  type KeyPair,
  type Signer,
} from "stellar-confidential-token-sdk";
import { loadCircuit, type CircuitName } from "stellar-confidential-token-sdk/proving/artifacts";
import { JsonFileStore } from "stellar-confidential-token-sdk/state/json-store";

export interface Stack {
  token: string;
  verifier: string;
  registry: string;
}

export function sdkClient(s: Stack): ChainClient {
  return new ChainClient({ rpcUrl: TESTNET.rpcUrl, networkPassphrase: TESTNET.passphrase, contracts: { token: s.token, verifier: s.verifier, auditor: s.registry } });
}

export interface Wallet {
  name: string;
  keypair: Keypair;
  address: string;
  signer: Signer;
  keys: KeyPair;
}

/** Confidential keys from the account's Ed25519 signature over the SDK's SEP-53 payload (the recoverable path). */
export function wallet(name: string, keypair: Keypair, token: string): Wallet {
  const payload = Buffer.from(sep53Payload(skSigningMessage(token, keypair.publicKey())));
  const sig = keypair.sign(payload);
  if (!sig.equals(keypair.sign(payload))) throw new Error(`${name}: key-derivation signature is not deterministic`);
  const d = deriveSk(new Uint8Array(sig), token, keypair.publicKey());
  return { name, keypair, address: keypair.publicKey(), signer: keypairSigner(keypair.secret(), TESTNET.passphrase), keys: deriveKeys(d.sk, d.addrF) };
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
  return { proof, ms: Date.now() - t0 };
}

export async function closeProvers(): Promise<void> {
  await Promise.all([...provers.values()].map((p) => p.destroy()));
  provers.clear();
}

export function engine(client: ChainClient, w: Wallet, fromLedger: number, dir: string): StateEngine {
  return new StateEngine({ client, store: new JsonFileStore(join(dir, `wallet-${w.name}.json`)), keys: w.keys, address: w.address, fromLedger });
}

/** Sync, then read the spendable opening; the RPC's events can lag a balance read for a few seconds. */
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

export async function registeredUnder(client: ChainClient, w: Wallet): Promise<number | null> {
  const b = await client.confidentialBalance(w.address);
  return b ? b.auditorId : null;
}

export async function register(client: ChainClient, w: Wallet, auditorId: number): Promise<{ hash: string; proofMs: number }> {
  const wit = buildRegisterWitness(w.keys, w.address);
  const { proof, ms } = await prove("register", wit.inputs);
  const r = await submitRegister(client, w.signer, w.address, auditorId, wit, proof);
  return { hash: r.hash, proofMs: ms };
}

export async function deposit(client: ChainClient, w: Wallet, amount: bigint): Promise<string> {
  return (await submitDeposit(client, w.signer, w.address, w.address, amount)).hash;
}

export async function merge(client: ChainClient, w: Wallet): Promise<string> {
  return (await submitMerge(client, w.signer, w.address)).hash;
}

/** A confidential transfer, encrypted by the SDK to the registry keys of both parties' auditor ids. */
export async function transfer(client: ChainClient, from: Wallet, fromEngine: StateEngine, to: Wallet, amount: bigint): Promise<{ hash: string; proofMs: number }> {
  const { v, r } = await spendable(fromEngine);
  if (v < amount) throw new Error(`${from.name} can spend ${v} stroops, needs ${amount}`);
  const sender = await client.confidentialBalance(from.address);
  const recipient = await client.confidentialBalance(to.address);
  if (!sender || !recipient) throw new Error("both parties must be registered");
  const kAudS = await client.auditorKey(sender.auditorId);
  const kAudR = await client.auditorKey(recipient.auditorId);
  const wit = buildTransferWitness({ keys: from.keys, v, r, amount, pvkB: to.keys.PVK, kAudR, kAudS });
  const { proof, ms } = await prove("transfer", wit.inputs);
  const sent = await submitTransfer(client, from.signer, from.address, to.address, wit, proof);
  return { hash: sent.hash, proofMs: ms };
}
