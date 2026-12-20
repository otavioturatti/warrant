/**
 * What a contract instance runs, read from its ledger entry.
 *
 * Only a plain Wasm hash pins the code. Since Protocol 28 (CAP-85) an
 * executable can also be an external reference (an owner and a tag) that its
 * owner can repoint to other code without touching the instance: see the
 * Stellar security notice on Address::executable, cited in
 * docs/THREAT_MODEL.md. stellar-sdk 14.6.1 knows
 * only the Wasm and Stellar asset types and throws while decoding an entry with
 * any other, so the type is read here from the raw bytes of the entry.
 */

import type { xdr } from "@stellar/stellar-sdk";

export type Executable =
  | { kind: "wasm"; sha256: string }
  | { kind: "stellar-asset" }
  /** Type 2, CAP-85: its owner can repoint it to other code. */
  | { kind: "external-ref" }
  | { kind: "unknown"; detail: string }
  /** The instance entry is not on the ledger (archived, expired or never deployed). */
  | { kind: "not-live" }
  /** No ledger entry was read: the in-memory contract of the tests and offline runs. */
  | { kind: "not-read" };

/** Why only a plain Wasm hash will do, in the words every refusal and check line uses. */
export const NOT_PLAIN_WASM = "is not a plain Wasm hash (a CAP-85 external reference can be repointed by its owner)";

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

/**
 * The executable of a contract instance entry: the LedgerEntryData bytes that
 * getLedgerEntries returns (base64) in `xdr`. The layout up to the executable
 * is fixed: CONTRACT_DATA (6), extension 0, the contract's address
 * (SC_ADDRESS_TYPE_CONTRACT, 1, then 32 bytes), the key
 * SCV_LEDGER_KEY_CONTRACT_INSTANCE (20), the durability (PERSISTENT, 1), the
 * value SCV_CONTRACT_INSTANCE (19), then the executable's type at byte 56.
 * `contractId`: the 32 bytes of the contract asked for; an entry of another
 * contract (a mixed-up or false answer) is refused. Required, so that a new
 * reader cannot forget it (verification of Dec 20, N2).
 */
export function executableOf(entry: Uint8Array, contractId: Uint8Array): Executable {
  const v = new DataView(entry.buffer, entry.byteOffset, entry.byteLength);
  const at = (o: number) => (o + 4 <= entry.length ? v.getInt32(o) : null);
  if (at(0) !== 6 || at(4) !== 0 || at(8) !== 1 || at(44) !== 20 || at(52) !== 19) return { kind: "unknown", detail: "the ledger entry is not a contract instance entry" };
  if (at(48) !== 1) return { kind: "unknown", detail: "the instance entry is not persistent" };
  if (contractId.length !== 32 || entry.subarray(12, 44).some((b, i) => b !== contractId[i])) return { kind: "unknown", detail: "the ledger entry returned is the instance of another contract" };
  const type = at(56);
  switch (type) {
    case 0:
      return entry.length >= 92 ? { kind: "wasm", sha256: hex(entry.subarray(60, 92)) } : { kind: "unknown", detail: "the Wasm hash is cut short" };
    case 1:
      return { kind: "stellar-asset" };
    case 2:
      return { kind: "external-ref" };
    case null:
      return { kind: "unknown", detail: "the entry ends before the executable" };
    default:
      return { kind: "unknown", detail: `executable type ${type}` };
  }
}

/** The part of the RPC client that returns ledger entries undecoded (rpc.Server has it). */
export interface RawEntries {
  _getLedgerEntries(...keys: xdr.LedgerKey[]): Promise<{ entries?: { xdr: string }[] | null }>;
}

/** The executable of the instance under `instanceKey`, from the raw entry (no SDK decoding, which throws on types it does not know). */
export async function readExecutable(server: RawEntries, instanceKey: xdr.LedgerKey): Promise<Executable> {
  const e = (await server._getLedgerEntries(instanceKey)).entries?.[0];
  const asked = new Uint8Array(instanceKey.contractData().contract().contractId() as unknown as Uint8Array);
  return e ? executableOf(Uint8Array.from(atob(e.xdr), (c) => c.charCodeAt(0)), asked) : { kind: "not-live" };
}

/** The wasm hash when the executable is a plain Wasm hash; otherwise null. */
export function wasmOf(x: Executable): string | null {
  return x.kind === "wasm" ? x.sha256 : null;
}

/** The wasm hash, or a label for what runs instead ("stellar-asset", "external-ref", "unknown"); null when nothing was read. */
export function executableLabel(x: Executable): string | null {
  switch (x.kind) {
    case "wasm":
      return x.sha256;
    case "not-live":
    case "not-read":
      return null;
    default:
      return x.kind;
  }
}

/** What the executable is, in words that follow "it is", for refusals and check lines. */
export function notPlainWasm(x: Executable): string {
  switch (x.kind) {
    case "wasm":
      return `the plain Wasm hash ${x.sha256}`;
    case "stellar-asset":
      return "a Stellar asset contract (built into the network, not Wasm)";
    case "external-ref":
      return "a CAP-85 external reference, which its owner can repoint to other code";
    case "unknown":
      return `of a type this reader does not know (${x.detail})`;
    case "not-live":
      return "missing from the ledger (archived, expired or never deployed)";
    case "not-read":
      return "not read (an in-memory contract has no ledger entry)";
  }
}
