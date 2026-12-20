/**
 * The confidential token an instance file names, read on the network.
 *
 * A guardian answers with k_i·R_e for the R_e of a transfer event of this
 * token, so the token must be one whose transfer events only a real, proved
 * transfer can produce. The instance file is written by hand and by the
 * authority's own command, so its `token` proves nothing by itself. What is
 * read here, from the ledger entries of the contract instances (the instance
 * of the token and of its verifier, and the verifier's `ExistingRoles`), is
 * judged by token-rules.ts against the pins: wasm/SHA256SUMS, the SDK
 * bundle's verification keys and the verifiers pinned by address, with
 * their history, in deployments/confidential-token.json.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { Address, Contract, StrKey, xdr } from "@stellar/stellar-sdk";
import { CIRCUIT_TYPE } from "@warrant/confidential-token-sdk";

import { executableOf, type Executable, type RawEntries } from "./executable.js";
import type { TokenPins, TokenWiring } from "./token-rules.js";

export * from "./token-rules.js";

/** A contract instance read from its ledger entry: what it runs and its instance storage. */
export interface ContractInstanceRead {
  executable: Executable;
  /** Instance storage by key name ("Auditor", "VerificationKey:2"); empty unless the executable is a plain Wasm hash. */
  storage: Map<string, xdr.ScVal>;
  /**
   * The roles that hold at least one account (OpenZeppelin's access control keeps them in the persistent entry
   * `ExistingRoles`, and drops a role when its last account leaves); null when that entry could not be read.
   * Absent: not read.
   */
  roles?: string[] | null;
}

export type ContractReader = (contractId: string) => Promise<ContractInstanceRead>;

/** "Auditor", "VerificationKey:2": a storage key (a vector of a symbol and plain values) as one string. */
function keyName(k: xdr.ScVal): string {
  const one = (v: xdr.ScVal): string => {
    switch (v.switch().name) {
      case "scvSymbol":
        return v.sym().toString();
      case "scvU32":
        return String(v.u32());
      case "scvString":
        return v.str().toString();
      default:
        return `<${v.switch().name}>`;
    }
  };
  return k.switch().name === "scvVec" ? (k.vec() ?? []).map(one).join(":") : one(k);
}

/** The instance of `contractId` from the RPC: the executable from the raw bytes (the SDK throws on types it does not know), the storage and the roles only for plain Wasm. */
export async function readContractInstance(server: RawEntries, contractId: string): Promise<ContractInstanceRead> {
  const e = (await server._getLedgerEntries(new Contract(contractId).getFootprint())).entries?.[0];
  if (!e) return { executable: { kind: "not-live" }, storage: new Map(), roles: null };
  const raw = Uint8Array.from(atob(e.xdr), (c) => c.charCodeAt(0));
  // The entry must be the one asked for: an answer with another contract's instance is not this contract (N2, as F14).
  const executable = executableOf(raw, StrKey.decodeContract(contractId));
  const storage = new Map<string, xdr.ScVal>();
  if (executable.kind !== "wasm") return { executable, storage, roles: null };
  const inst = xdr.LedgerEntryData.fromXDR(Buffer.from(raw)).contractData().val().instance();
  for (const kv of inst.storage() ?? []) storage.set(keyName(kv.key()), kv.val());
  return { executable, storage, roles: await readRoles(server, contractId) };
}

const ROLES_KEY = (): xdr.ScVal => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("ExistingRoles")]);

/** The contract's `ExistingRoles` (a persistent entry), or null when there is none or the answer is not that entry of this contract. */
async function readRoles(server: RawEntries, contractId: string): Promise<string[] | null> {
  const contract = new Contract(contractId).address().toScAddress();
  const key = xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract, key: ROLES_KEY(), durability: xdr.ContractDataDurability.persistent() }));
  const e = (await server._getLedgerEntries(key)).entries?.[0];
  if (!e) return null;
  try {
    const d = xdr.LedgerEntryData.fromXDR(e.xdr, "base64").contractData();
    const same = d.contract().toXDR("hex") === contract.toXDR("hex") && d.key().toXDR("hex") === ROLES_KEY().toXDR("hex") && d.durability().name === "persistent";
    const v = d.val();
    if (!same || v.switch().name !== "scvVec") return null;
    const roles = (v.vec() ?? []).map((r) => (r.switch().name === "scvSymbol" ? r.sym().toString() : null));
    return roles.every((r): r is string => r !== null) ? roles : null;
  } catch {
    return null;
  }
}

const VK_FILES: ReadonlyArray<[string, number]> = [
  ["register", CIRCUIT_TYPE.Register],
  ["withdraw", CIRCUIT_TYPE.Withdraw],
  ["transfer", CIRCUIT_TYPE.Transfer],
  ["spender_transfer", CIRCUIT_TYPE.SpenderTransfer],
  ["set_spender", CIRCUIT_TYPE.SetSpender],
];

const sha256hex = (b: Uint8Array): string => createHash("sha256").update(b).digest("hex");

/**
 * The pins from the repository: wasm/SHA256SUMS, the SDK bundle's verification keys and the verifiers of
 * deployments/confidential-token.json. Empty lists when a file is missing (then nothing passes).
 */
export function tokenPins(root: string): TokenPins {
  const sums = join(root, "wasm/SHA256SUMS");
  const byFile = new Map<string, string>();
  if (existsSync(sums)) {
    for (const line of readFileSync(sums, "utf8").split(/\r?\n/)) {
      const [h, f] = line.trim().split(/\s+/);
      if (h && f) byFile.set(f, h.toLowerCase());
    }
  }
  const verificationKeys: Record<string, string> = {};
  for (const [name, type] of VK_FILES) {
    const p = join(root, "vendor/confidential-sdk/circuits/vks", `${name}.vk.bin`);
    if (existsSync(p)) verificationKeys[String(type)] = sha256hex(readFileSync(p));
  }
  const pick = (f: string) => (byFile.has(f) ? [byFile.get(f)!] : []);
  return { tokenWasm: pick("oz-0.8.0-compliant-token.wasm"), verifierWasm: pick("oz-0.8.0-verifier.wasm"), verificationKeys, verifiers: pinnedVerifiers(root) };
}

/** The verifiers recorded in deployments/confidential-token.json (one entry per address, with its history). */
export interface PinnedVerifier {
  network: string;
  address: string;
  deployedBy: string;
  deploy: { tx: string; ledger: number; wasm: string; args: { admin: string; manager: string } };
  keys: { circuit: number; name: string; tx: string; ledger: number; sha256: string }[];
  renounced: { manager: { tx: string; ledger: number }; admin: { tx: string; ledger: number } };
  events: { ledger: number; tx: string; name: string; topics: string[] }[];
}

export function pinnedVerifierRecords(root: string): PinnedVerifier[] {
  const p = join(root, "deployments/confidential-token.json");
  if (!existsSync(p)) return [];
  return (JSON.parse(readFileSync(p, "utf8")) as { verifiers?: PinnedVerifier[] }).verifiers ?? [];
}

const pinnedVerifiers = (root: string): string[] => pinnedVerifierRecords(root).filter((v) => v.network === "testnet").map((v) => v.address);

const addressOf = (v: xdr.ScVal | undefined): string | null => {
  if (!v) return null;
  try {
    return Address.fromScVal(v).toString();
  } catch {
    return null;
  }
};

export async function readTokenWiring(read: ContractReader, token: string): Promise<TokenWiring> {
  const t = await read(token);
  const auditor = addressOf(t.storage.get("Auditor"));
  const verifier = addressOf(t.storage.get("Verifier"));
  const v = verifier ? await read(verifier) : null;
  const verificationKeys: Record<string, string> = {};
  for (const [k, val] of v?.storage ?? []) {
    const m = /^VerificationKey:(\d+)$/.exec(k);
    if (m && val.switch().name === "scvBytes") verificationKeys[m[1]!] = sha256hex(new Uint8Array(val.bytes()));
  }
  return {
    token: t.executable,
    auditor,
    verifier,
    verifierExecutable: v ? v.executable : null,
    verifierHasAdmin: v ? v.storage.has("Admin") : false,
    verifierRoles: v?.roles ?? null,
    verificationKeys,
  };
}
