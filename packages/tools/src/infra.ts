/**
 * What every demo run depends on, on the testnet: the three OpenZeppelin
 * v0.8.0 wasm (bytes fetched from mainnet, in wasm/), the Warrant wasm pinned
 * in deployments/warrant-wasm.json (bytes in wasm/warrant/), and our verifier
 * with its five verification keys and no admin. `npm run doctor` checks and
 * renews them; the demo calls the same functions when something is missing.
 */

import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { Address, Keypair, Operation, SorobanDataBuilder, TransactionBuilder, BASE_FEE, rpc, xdr, type Transaction } from "@stellar/stellar-sdk";
import { TESTNET, addrVal, invokeContract, rpcServer, simulateRead, submitOp, u32Val, waitForTx, bytesVal, symVal } from "@warrant/chain";
import { CIRCUIT_TYPE } from "@warrant/confidential-token-sdk";

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

/** Our verifier on testnet (desenho 3.2): the five VKs of v0.8.0, manager and admin renounced. */
export const DEFAULT_VERIFIER = "CAEYQ5TWWCWHX74KDVMBLUVQY3ZHT7SYXKYVGXWKUQ6VI2FDDAS5HZXS";

export const OZ_WASM = {
  verifier: "oz-0.8.0-verifier.wasm",
  registry: "oz-0.8.0-auditor-registry.wasm",
  token: "oz-0.8.0-compliant-token.wasm",
} as const;
export type OzRole = keyof typeof OZ_WASM;

export const VKS: ReadonlyArray<[string, number]> = [
  ["register", CIRCUIT_TYPE.Register],
  ["withdraw", CIRCUIT_TYPE.Withdraw],
  ["transfer", CIRCUIT_TYPE.Transfer],
  ["spender_transfer", CIRCUIT_TYPE.SpenderTransfer],
  ["set_spender", CIRCUIT_TYPE.SetSpender],
];

export const sha256hex = (b: Uint8Array): string => createHash("sha256").update(b).digest("hex");

/** The pinned Warrant wasm the demo deploys: the last pin of contracts/warrant. */
export function warrantPin(root = REPO_ROOT): { name: string; sha256: string; commit: string; bytes: number } {
  const pins = (JSON.parse(readFileSync(join(root, "deployments/warrant-wasm.json"), "utf8")) as { pins: { name: string; crate: string; sha256: string; commit: string; bytes: number }[] }).pins;
  const p = pins.filter((x) => x.crate === "contracts/warrant").pop();
  if (!p) throw new Error("deployments/warrant-wasm.json has no pin for contracts/warrant");
  return p;
}

/** Bytes of a wasm we may have to upload, checked against its expected hash. */
export function wasmBytes(role: OzRole | "warrant", root = REPO_ROOT): { bytes: Buffer; sha256: string; path: string } {
  if (role === "warrant") {
    const pin = warrantPin(root);
    const path = join(root, "wasm/warrant", `warrant-${pin.sha256.slice(0, 8)}.wasm`);
    const built = join(root, "contracts/warrant/target/wasm32v1-none/release/warrant.wasm");
    for (const p of [path, built]) {
      if (!existsSync(p)) continue;
      const bytes = readFileSync(p);
      if (sha256hex(bytes) === pin.sha256) return { bytes, sha256: pin.sha256, path: p };
    }
    throw new Error(`no Warrant wasm with sha256 ${pin.sha256} in wasm/warrant/ or contracts/warrant/target`);
  }
  const path = join(root, "wasm", OZ_WASM[role]);
  const sums = new Map(
    readFileSync(join(root, "wasm/SHA256SUMS"), "utf8")
      .trim()
      .split("\n")
      .map((l) => {
        const [h, f] = l.trim().split(/\s+/);
        return [f!, h!] as const;
      }),
  );
  const bytes = readFileSync(path);
  const h = sha256hex(bytes);
  if (h !== sums.get(OZ_WASM[role])) throw new Error(`${path}: sha256 ${h} does not match wasm/SHA256SUMS`);
  return { bytes, sha256: h, path };
}

// ---------------------------------------------------------------- local override

export function demoDir(env: Record<string, string | undefined> = process.env): string {
  return env.WARRANT_DEMO_DIR ? resolve(env.WARRANT_DEMO_DIR) : join(REPO_ROOT, ".warrant-demo");
}

interface InfraFile {
  verifier?: string;
  note?: string;
}

const infraPath = (dir: string) => join(dir, "infra.json");

/** The verifier to use: ours, unless the doctor had to deploy a new one (written in the demo folder). */
export function currentVerifier(dir = demoDir()): string {
  if (!existsSync(infraPath(dir))) return DEFAULT_VERIFIER;
  return (JSON.parse(readFileSync(infraPath(dir), "utf8")) as InfraFile).verifier ?? DEFAULT_VERIFIER;
}

export function saveVerifier(dir: string, verifier: string, note: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(infraPath(dir), `${JSON.stringify({ verifier, note } satisfies InfraFile, null, 2)}\n`);
}

// ---------------------------------------------------------------- ledger entries and TTL

export const instanceKey = (contractId: string): xdr.LedgerKey =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({ contract: new Address(contractId).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent() }),
  );

export const codeKey = (hashHex: string): xdr.LedgerKey => xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(hashHex, "hex") }));

export interface EntryLife {
  /** The entry exists and is live. */
  live: boolean;
  /** Last ledger it lives to (when live). */
  liveUntil: number | null;
  /** Ledgers left (when live). */
  left: number | null;
}

/** Live-until ledgers of entries; a missing one is archived, expired or never existed. */
export async function entryLives(keys: xdr.LedgerKey[]): Promise<{ latest: number; lives: EntryLife[] }> {
  const server = rpcServer();
  const res = await server.getLedgerEntries(...keys);
  const latest = res.latestLedger;
  const byKey = new Map(res.entries.map((e) => [e.key.toXDR("base64"), e] as const));
  const lives = keys.map((k) => {
    const e = byKey.get(k.toXDR("base64"));
    if (!e || e.liveUntilLedgerSeq === undefined || e.liveUntilLedgerSeq < latest) return { live: false, liveUntil: null, left: null };
    return { live: true, liveUntil: e.liveUntilLedgerSeq, left: e.liveUntilLedgerSeq - latest };
  });
  return { latest, lives };
}

/** The executable wasm hash of a contract instance, or null when the instance is not live. */
export async function contractWasmHash(contractId: string): Promise<string | null> {
  const res = await rpcServer().getLedgerEntries(instanceKey(contractId));
  const e = res.entries[0];
  if (!e) return null;
  const inst = e.val.contractData().val().instance();
  const exe = inst.executable();
  return exe.switch().name === "contractExecutableWasm" ? Buffer.from(exe.wasmHash()).toString("hex") : "stellar-asset";
}

/** Sends one footprint operation (extend or restore) with its footprint set before simulation. */
async function footprintOp(signer: Keypair, op: xdr.Operation, keys: xdr.LedgerKey[], readWrite: boolean, what: string) {
  const server = rpcServer();
  const data = readWrite ? new SorobanDataBuilder().setReadWrite(keys).build() : new SorobanDataBuilder().setReadOnly(keys).build();
  for (let attempt = 1; ; attempt += 1) {
    try {
      const account = await server.getAccount(signer.publicKey());
      const raw = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: TESTNET.passphrase }).addOperation(op).setSorobanData(data).setTimeout(120).build();
      const tx = (await server.prepareTransaction(raw)) as Transaction;
      tx.sign(signer);
      const sent = await server.sendTransaction(tx);
      if (sent.status === "ERROR") throw new Error(`${what}: transaction refused`);
      return await waitForTx(sent.hash);
    } catch (err) {
      if (attempt >= 3) throw err;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

/** Extends entries so they live at least `ledgers` more. */
export function extendTtl(signer: Keypair, keys: xdr.LedgerKey[], ledgers: number) {
  return footprintOp(signer, Operation.extendFootprintTtl({ extendTo: ledgers }), keys, false, "extend TTL");
}

/** Restores archived entries. */
export function restoreEntries(signer: Keypair, keys: xdr.LedgerKey[]) {
  return footprintOp(signer, Operation.restoreFootprint({}), keys, true, "restore");
}

// ---------------------------------------------------------------- wasm and the verifier

export async function wasmLive(hashHex: string): Promise<boolean> {
  return (await entryLives([codeKey(hashHex)])).lives[0]!.live;
}

/** Makes sure a wasm is installed and live: restores it if archived, uploads it if gone. */
export async function ensureWasm(signer: Keypair, role: OzRole | "warrant"): Promise<{ sha256: string; action: "ok" | "restored" | "uploaded"; tx?: string }> {
  const w = wasmBytes(role);
  if (await wasmLive(w.sha256)) return { sha256: w.sha256, action: "ok" };
  try {
    const r = await restoreEntries(signer, [codeKey(w.sha256)]);
    if (await wasmLive(w.sha256)) return { sha256: w.sha256, action: "restored", tx: r.hash };
  } catch {
    /* not archived: it is gone (for example after a testnet reset) */
  }
  const up = await submitOp(signer, Operation.uploadContractWasm({ wasm: w.bytes }), `upload ${role} wasm`);
  const got = Buffer.from(up.returnValue!.bytes()).toString("hex");
  if (got !== w.sha256) throw new Error(`uploaded ${role} wasm has hash ${got}, expected ${w.sha256}`);
  return { sha256: w.sha256, action: "uploaded", tx: up.hash };
}

export async function deployContract(signer: Keypair, wasmHash: string, args: xdr.ScVal[], what: string): Promise<{ contractId: string; tx: string; ledger: number; fee: bigint }> {
  const op = Operation.createCustomContract({ address: new Address(signer.publicKey()), wasmHash: Buffer.from(wasmHash, "hex"), constructorArgs: args, salt: randomBytes(32) });
  const t = await submitOp(signer, op, what);
  return { contractId: Address.fromScVal(t.returnValue!).toString(), tx: t.hash, ledger: t.ledger, fee: t.feeCharged };
}

/** Whether the verifier is live and holds the five keys of v0.8.0 (byte-identical to the SDK bundle). */
export async function verifierHealthy(verifier: string): Promise<{ ok: boolean; why?: string }> {
  const h = await contractWasmHash(verifier);
  if (h === null) return { ok: false, why: "instance not found (archived, expired or a testnet reset)" };
  if (h !== wasmBytes("verifier").sha256) return { ok: false, why: `runs wasm ${h}, not v0.8.0's verifier` };
  const vkDir = join(REPO_ROOT, "vendor/confidential-sdk/circuits/vks");
  for (const [name, type] of VKS) {
    try {
      const v = await simulateRead(verifier, "get_verification_key", [u32Val(type)]);
      if (sha256hex(new Uint8Array(v.bytes())) !== sha256hex(readFileSync(join(vkDir, `${name}.vk.bin`)))) return { ok: false, why: `VK ${name} differs from the SDK bundle` };
    } catch {
      return { ok: false, why: `VK ${name} is missing` };
    }
  }
  return { ok: true };
}

/** Deploys a verifier like ours: the five VKs, read back, then manager and admin renounced. */
export async function deployVerifier(signer: Keypair, say: (s: string) => void): Promise<string> {
  await ensureWasm(signer, "verifier");
  const me = signer.publicKey();
  const d = await deployContract(signer, wasmBytes("verifier").sha256, [addrVal(me), addrVal(me)], "deploy verifier");
  say(`verifier deployed: ${d.contractId}`);
  const vkDir = join(REPO_ROOT, "vendor/confidential-sdk/circuits/vks");
  for (const [name, type] of VKS) {
    const vk = readFileSync(join(vkDir, `${name}.vk.bin`));
    await invokeContract(signer, d.contractId, "register_verification_key", [u32Val(type), bytesVal(vk), addrVal(me)]);
    say(`  VK ${name} registered`);
  }
  await invokeContract(signer, d.contractId, "renounce_role", [symVal("manager"), addrVal(me)]);
  await invokeContract(signer, d.contractId, "renounce_admin", []);
  const check = await verifierHealthy(d.contractId);
  if (!check.ok) throw new Error(`the new verifier is not right: ${check.why}`);
  say("  manager and admin renounced (as on mainnet)");
  return d.contractId;
}

export const isRpcAlive = async (): Promise<boolean> => {
  try {
    return (await rpcServer().getHealth()).status === "healthy";
  } catch {
    return false;
  }
};

export type { rpc };
