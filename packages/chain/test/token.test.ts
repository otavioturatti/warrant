/**
 * The confidential token an instance file names, read on the network
 * (token.ts): the instance entries of the token and of its verifier, read
 * from the raw ledger bytes, and what a token must be wired to. Offline, with
 * a fake RPC that answers with hand-made ledger entries.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { Address, xdr } from "@stellar/stellar-sdk";

import { readContractInstance } from "../src/index.js";

const MINE = "CAX5XZXMSXRMJ4DKCVSDPFUQ246WFS2UZKYGKOWTOBGVAYSZGMUHMX7Y";
const OTHER = "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO";
const HASH = "ab".repeat(32);

/** The instance entry of `contract` (LedgerEntryData, as getLedgerEntries returns it in `xdr`), running a plain Wasm hash. */
function instanceEntry(contract: string, storage: Array<[xdr.ScVal, xdr.ScVal]> = []): Buffer {
  const val = xdr.ScVal.scvContractInstance(
    new xdr.ScContractInstance({ executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.from(HASH, "hex")), storage: storage.map(([key, v]) => new xdr.ScMapEntry({ key, val: v })) }),
  );
  return Buffer.from(
    xdr.LedgerEntryData.contractData(
      new xdr.ContractDataEntry({ ext: new xdr.ExtensionPoint(0), contract: new Address(contract).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent(), val }),
    ).toXDR(),
  );
}

/** An RPC that answers every getLedgerEntries with `entries`, whatever was asked. */
const answering = (...entries: Buffer[]) => ({ _getLedgerEntries: async (..._k: xdr.LedgerKey[]) => ({ entries: entries.map((b) => ({ xdr: b.toString("base64") })) }) });

// Verification of Dec 20, N2: readContractInstance called executableOf without the id of the contract asked for (audit F14 again).
test("readContractInstance refuses the instance entry of another contract: a mixed-up answer is not the token asked for", async () => {
  const got = await readContractInstance(answering(instanceEntry(OTHER)), MINE);
  assert.notEqual(got.executable.kind, "wasm", JSON.stringify(got.executable));
  assert.equal(got.storage.size, 0, "no storage is read from an entry that is not the contract's");
  assert.deepEqual((await readContractInstance(answering(instanceEntry(MINE)), MINE)).executable, { kind: "wasm", sha256: HASH });
});
