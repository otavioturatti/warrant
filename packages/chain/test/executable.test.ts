/**
 * The executable of a contract instance (Stellar security notice on
 * Address::executable, https://github.com/orgs/stellar/discussions/2092).
 * Only a plain Wasm hash pins the code: since Protocol 28 (CAP-85) an
 * executable can also be an external reference that its owner can repoint to
 * other code. stellar-sdk 14.6.1 throws on that type while decoding an entry,
 * so the type is read from the raw bytes of the entry, and an SDK decode that
 * meets it elsewhere fails with a message that says so.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { Address, StrKey, xdr } from "@stellar/stellar-sdk";

import { executableLabel, executableOf, notPlainWasm, readExecutable, retrying, toError, wasmOf, type Executable } from "../src/index.js";

const CONTRACT = "CDIHT3EWGS3M2MQBHK4P2DOPKQBUTIB3Q4TYN5QMJPPEELPBTWX3OMVQ";
const HASH = "ab".repeat(32);
/** The 32 bytes of CONTRACT: the id every entry below is read for. */
const ID = StrKey.decodeContract(CONTRACT);

/** A contract instance entry (LedgerEntryData) as getLedgerEntries returns it, base64, in `xdr`. */
function entry(exe: xdr.ContractExecutable): Buffer {
  const val = xdr.ScVal.scvContractInstance(new xdr.ScContractInstance({ executable: exe, storage: [new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("k"), val: xdr.ScVal.scvU32(1) })] }));
  const data = xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({ ext: new xdr.ExtensionPoint(0), contract: new Address(CONTRACT).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent(), val }),
  );
  return Buffer.from(data.toXDR());
}
const wasmEntry = () => entry(xdr.ContractExecutable.contractExecutableWasm(Buffer.from(HASH, "hex")));
const assetEntry = () => entry(xdr.ContractExecutable.contractExecutableStellarAsset());
/** The asset entry with executable type `type` in its place: how an entry with a newer type starts. */
function withType(type: number): Buffer {
  const b = assetEntry();
  b.writeInt32BE(type, 56);
  return b;
}

test("stellar-sdk 14.6.1 throws while decoding an instance whose executable has type 2 (CAP-85): the reason the type is read from the bytes", () => {
  assert.equal(xdr.LedgerEntryData.fromXDR(assetEntry()).contractData().val().instance().executable().switch().name, "contractExecutableStellarAsset", "offset 56 is the executable type");
  assert.throws(() => xdr.LedgerEntryData.fromXDR(withType(2)), /unknown ContractExecutableType member for value 2/);
});

test("the executable is read from the raw entry: a plain Wasm hash, a Stellar asset, a CAP-85 external reference or a type this reader does not know", () => {
  const cases: [Buffer, Executable, string | null][] = [
    [wasmEntry(), { kind: "wasm", sha256: HASH }, HASH],
    [assetEntry(), { kind: "stellar-asset" }, "stellar-asset"],
    [withType(2), { kind: "external-ref" }, "external-ref"],
  ];
  for (const [bytes, want, label] of cases) {
    assert.deepEqual(executableOf(bytes, ID), want);
    assert.equal(executableLabel(want), label, "infra labels each kind apart");
  }
  assert.equal(wasmOf(executableOf(wasmEntry(), ID)), HASH);
  assert.equal(wasmOf(executableOf(withType(2), ID)), null, "only a plain Wasm hash is a wasm hash");
  const seven = executableOf(withType(7), ID);
  assert.equal(seven.kind, "unknown");
  assert.equal(executableLabel(seven), "unknown");
  assert.match(notPlainWasm(seven), /executable type 7/);
  assert.equal(executableOf(wasmEntry().subarray(0, 70), ID).kind, "unknown", "a hash cut short is not a hash");
  assert.equal(executableOf(Buffer.from([0, 0, 0, 6]), ID).kind, "unknown", "an entry cut short");
  const other = wasmEntry();
  other.writeInt32BE(3, 44); // a contract data entry under another key (SCV_U32), not the instance
  assert.equal(executableOf(other, ID).kind, "unknown");
  assert.match(notPlainWasm({ kind: "external-ref" }), /CAP-85 external reference, which its owner can repoint to other code/);
  assert.equal(executableLabel({ kind: "not-live" }), null, "an instance that is not live has no executable");
});

test("readExecutable names a type-2 instance instead of throwing, through the retrying client too; no entry means not live", async () => {
  const raw = (b: Buffer | null) => ({ _getLedgerEntries: async (..._k: xdr.LedgerKey[]) => ({ latestLedger: 1, entries: b ? [{ key: "", xdr: b.toString("base64"), lastModifiedLedgerSeq: 1 }] : [] }) });
  const key = xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: new Address(CONTRACT).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent() }));
  assert.deepEqual(await readExecutable(raw(withType(2)), key), { kind: "external-ref" });
  assert.deepEqual(await readExecutable(retrying(raw(withType(2))), key), { kind: "external-ref" });
  assert.deepEqual(await readExecutable(raw(wasmEntry()), key), { kind: "wasm", sha256: HASH });
  assert.deepEqual(await readExecutable(raw(null), key), { kind: "not-live" });
});

test("an SDK decode that meets a type-2 executable elsewhere fails closed, with a message that names it", async () => {
  const server = retrying({ getLedgerEntries: async () => xdr.LedgerEntryData.fromXDR(withType(2)) });
  await assert.rejects(server.getLedgerEntries(), /getLedgerEntries: the RPC returned a contract instance whose executable has type 2, which stellar-sdk does not decode: it is not a plain Wasm hash \(a CAP-85 external reference can be repointed by its owner\)/);
  assert.match(toError(new Error("XDR Read Error: unknown ContractExecutableType member for value 5")).message, /executable has type 5/);
  assert.equal(toError(new Error("other")).message, "other");
});

// Audit of Dec 18, F14: the entry's contract id (bytes 12 to 44) and its durability were not compared with the key asked for.
test("readExecutable refuses an instance entry of another contract, or a temporary one: a mixed-up answer is not a pinned build", async () => {
  const raw = (b: Buffer) => ({ _getLedgerEntries: async (..._k: xdr.LedgerKey[]) => ({ entries: [{ xdr: b.toString("base64") }] }) });
  const keyOf = (c: string) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: new Address(c).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent() }));
  const other = "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO";
  const exe = await readExecutable(raw(wasmEntry()), keyOf(other));
  assert.notEqual(exe.kind, "wasm", JSON.stringify(exe));
  assert.match(notPlainWasm(exe), /another contract/);
  const temporary = wasmEntry();
  temporary.writeInt32BE(0, 48); // ContractDataDurability TEMPORARY
  const t = await readExecutable(raw(temporary), keyOf(CONTRACT));
  assert.notEqual(t.kind, "wasm", JSON.stringify(t));
  assert.deepEqual(await readExecutable(raw(wasmEntry()), keyOf(CONTRACT)), { kind: "wasm", sha256: HASH });
});
