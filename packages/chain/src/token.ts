/**
 * The confidential token an instance file names, checked on the network.
 *
 * A guardian answers with k_i·R_e for the R_e of a transfer event of this
 * token, so the token must be one whose transfer events only a real, proved
 * transfer can produce. The instance file is written by hand and by the
 * authority's own command, so its `token` proves nothing by itself. What is
 * read here, from the ledger entries of the contract instances:
 *
 *   - the token runs a plain Wasm hash that this repository pins
 *     (wasm/SHA256SUMS: OpenZeppelin's confidential token, v0.8.0);
 *   - its `Auditor` is the registry of the Warrant contract's own config;
 *   - its `Verifier` runs the pinned verifier Wasm, has no admin, and holds
 *     the five verification keys of the SDK bundle
 *     (vendor/confidential-sdk/circuits/vks), byte for byte.
 *
 * Any token deployed from that code for this registry passes; no other
 * contract does.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { Address, Contract, StrKey, xdr } from "@stellar/stellar-sdk";
import { CIRCUIT_TYPE } from "@warrant/confidential-token-sdk";

import { executableOf, wasmOf, type Executable, type RawEntries } from "./executable.js";

/** A contract instance read from its ledger entry: what it runs and its instance storage. */
export interface ContractInstanceRead {
  executable: Executable;
  /** Instance storage by key name ("Auditor", "VerificationKey:2"); empty unless the executable is a plain Wasm hash. */
  storage: Map<string, xdr.ScVal>;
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

/** The instance of `contractId` from the RPC: the executable from the raw bytes (the SDK throws on types it does not know), the storage only for plain Wasm. */
export async function readContractInstance(server: RawEntries, contractId: string): Promise<ContractInstanceRead> {
  const e = (await server._getLedgerEntries(new Contract(contractId).getFootprint())).entries?.[0];
  if (!e) return { executable: { kind: "not-live" }, storage: new Map() };
  const raw = Uint8Array.from(atob(e.xdr), (c) => c.charCodeAt(0));
  // The entry must be the one asked for: an answer with another contract's instance is not this contract (N2, as F14).
  const executable = executableOf(raw, StrKey.decodeContract(contractId));
  const storage = new Map<string, xdr.ScVal>();
  if (executable.kind === "wasm") {
    const inst = xdr.LedgerEntryData.fromXDR(Buffer.from(raw)).contractData().val().instance();
    for (const kv of inst.storage() ?? []) storage.set(keyName(kv.key()), kv.val());
  }
  return { executable, storage };
}

/** The code and keys a token must be wired to. */
export interface TokenPins {
  tokenWasm: readonly string[];
  verifierWasm: readonly string[];
  /** Circuit type (as a string) to the SHA-256 of its verification key. */
  verificationKeys: Readonly<Record<string, string>>;
}

const VK_FILES: ReadonlyArray<[string, number]> = [
  ["register", CIRCUIT_TYPE.Register],
  ["withdraw", CIRCUIT_TYPE.Withdraw],
  ["transfer", CIRCUIT_TYPE.Transfer],
  ["spender_transfer", CIRCUIT_TYPE.SpenderTransfer],
  ["set_spender", CIRCUIT_TYPE.SetSpender],
];

const sha256hex = (b: Uint8Array): string => createHash("sha256").update(b).digest("hex");

/** The pins from the repository: wasm/SHA256SUMS and the SDK bundle's verification keys. Empty lists when a file is missing (then nothing passes). */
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
  return { tokenWasm: pick("oz-0.8.0-compliant-token.wasm"), verifierWasm: pick("oz-0.8.0-verifier.wasm"), verificationKeys };
}

/** What the token is wired to, as read on the network. */
export interface TokenWiring {
  token: Executable;
  /** The token's `Auditor` (the auditor registry), or null when it has none. */
  auditor: string | null;
  verifier: string | null;
  verifierExecutable: Executable | null;
  verifierHasAdmin: boolean;
  /** Circuit type to the SHA-256 of the verification key the verifier holds. */
  verificationKeys: Record<string, string>;
}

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
  return { token: t.executable, auditor, verifier, verifierExecutable: v ? v.executable : null, verifierHasAdmin: v ? v.storage.has("Admin") : false, verificationKeys };
}

/** Why a token does not pass, or null when it does. */
export type TokenProblem =
  | { kind: "token-code"; found: Executable }
  | { kind: "token-registry"; found: string | null }
  | { kind: "verifier-code"; verifier: string | null; found: Executable | null }
  | { kind: "verifier-admin"; verifier: string }
  | { kind: "verifier-keys"; verifier: string; circuits: string[] };

export function tokenProblem(w: TokenWiring, registry: string, pins: TokenPins): TokenProblem | null {
  const tw = wasmOf(w.token);
  if (tw === null || !pins.tokenWasm.includes(tw)) return { kind: "token-code", found: w.token };
  if (w.auditor !== registry) return { kind: "token-registry", found: w.auditor };
  const vw = w.verifierExecutable ? wasmOf(w.verifierExecutable) : null;
  if (w.verifier === null || vw === null || !pins.verifierWasm.includes(vw)) return { kind: "verifier-code", verifier: w.verifier, found: w.verifierExecutable };
  if (w.verifierHasAdmin) return { kind: "verifier-admin", verifier: w.verifier };
  const wanted = Object.keys(pins.verificationKeys);
  const bad = wanted.filter((c) => w.verificationKeys[c] !== pins.verificationKeys[c]);
  if (wanted.length === 0 || bad.length > 0) return { kind: "verifier-keys", verifier: w.verifier, circuits: wanted.length === 0 ? ["(no pinned key)"] : bad };
  return null;
}
