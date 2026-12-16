/**
 * The page decodes and encodes XDR by hand (site/src/xdr.ts) so the browser
 * needs no SDK. Every value here is checked against the Stellar SDK the
 * rest of the repository uses: the recorded testnet answers decode to what
 * scValToNative gives, encode back byte for byte, and the keys and
 * envelopes the page sends parse in the SDK as what they claim to be.
 */

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";

import { Address, Networks, Operation, StrKey, TransactionBuilder, scValToNative, xdr } from "@stellar/stellar-sdk";

import { NULL_ACCOUNT, VERSION, addr, contractInstanceKey, decodeContractData, decodeScVal, decodeStrKey, encodeScVal, encodeStrKey, invokeEnvelope, jsonSafe, sym, toNative, u32 } from "../src/xdr.js";

import { loadRecording, recordedXdr } from "./rpc-fixture.js";

const RECORDINGS = ["rpc-full-demo.json", "rpc-pop.json", "rpc-phase2.json"].map(loadRecording);

test("every recorded event topic, event value and read result decodes as the SDK decodes it, and encodes back byte for byte", () => {
  let n = 0;
  for (const rec of RECORDINGS) {
    for (const x of recordedXdr(rec)) {
      const mine = decodeScVal(x);
      assert.deepEqual(jsonSafe(toNative(mine)), jsonSafe(scValToNative(xdr.ScVal.fromXDR(x, "base64"))), `${rec.contract}: ${x.slice(0, 60)}`);
      assert.equal(encodeScVal(mine), x);
      n += 1;
    }
  }
  assert.ok(n > 300, `only ${n} values recorded`);
});

test("values of every kind the contract uses decode as the SDK decodes them", () => {
  const values = [
    xdr.ScVal.scvVoid(),
    xdr.ScVal.scvBool(true),
    xdr.ScVal.scvU32(4294967295),
    xdr.ScVal.scvI32(-7),
    xdr.ScVal.scvU64(xdr.Uint64.fromString("18446744073709551615")),
    xdr.ScVal.scvI64(xdr.Int64.fromString("-9223372036854775808")),
    xdr.ScVal.scvU128(new xdr.UInt128Parts({ hi: xdr.Uint64.fromString("1"), lo: xdr.Uint64.fromString("2") })),
    xdr.ScVal.scvI128(new xdr.Int128Parts({ hi: xdr.Int64.fromString("-1"), lo: xdr.Uint64.fromString("5") })),
    xdr.ScVal.scvBytes(Buffer.from(randomBytes(64))),
    xdr.ScVal.scvString("Example Court (testnet fiction)"),
    xdr.ScVal.scvSymbol("warrant_opened"),
    xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("WrongPoint")]),
    xdr.ScVal.scvMap([
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("guardian"), val: xdr.ScVal.scvU32(2) }),
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("slot"), val: xdr.ScVal.scvU32(0) }),
    ]),
    new Address(StrKey.encodeEd25519PublicKey(Buffer.from(randomBytes(32)))).toScVal(),
    new Address(StrKey.encodeContract(Buffer.from(randomBytes(32)))).toScVal(),
  ];
  for (const v of values) {
    const b64 = v.toXDR("base64");
    assert.deepEqual(jsonSafe(toNative(decodeScVal(b64))), jsonSafe(scValToNative(v)), v.switch().name);
    // The page writes only call arguments; 128-bit numbers it only reads.
    if (!/128/.test(v.switch().name)) assert.equal(encodeScVal(decodeScVal(b64)), b64, v.switch().name);
  }
  assert.equal(encodeScVal(u32(9)), xdr.ScVal.scvU32(9).toXDR("base64"));
  assert.equal(encodeScVal(sym("config")), xdr.ScVal.scvSymbol("config").toXDR("base64"));
});

test("account and contract strkeys match the SDK's, and a wrong checksum is refused", () => {
  for (let i = 0; i < 20; i += 1) {
    const p = Buffer.from(randomBytes(32));
    const g = encodeStrKey(VERSION.G, p);
    const c = encodeStrKey(VERSION.C, p);
    assert.equal(g, StrKey.encodeEd25519PublicKey(p));
    assert.equal(c, StrKey.encodeContract(p));
    assert.deepEqual(Buffer.from(decodeStrKey(g).payload), p);
  }
  const g = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 7));
  const broken = `${g.slice(0, -1)}${g.endsWith("A") ? "B" : "A"}`;
  assert.throws(() => decodeStrKey(broken));
  assert.equal(NULL_ACCOUNT, StrKey.encodeEd25519PublicKey(Buffer.alloc(32)));
});

test("the instance key the page asks for is the SDK's ledger key, and the recorded entry decodes to the wasm the SDK reads", () => {
  for (const rec of RECORDINGS) {
    const sdkKey = xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({ contract: new Address(rec.contract).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent() }),
    ).toXDR("base64");
    assert.equal(contractInstanceKey(rec.contract), sdkKey);
    const res = rec.calls[`getLedgerEntries ${JSON.stringify({ keys: [sdkKey] })}`] as { entries: { xdr: string }[] };
    const entry = res.entries[0]!.xdr;
    const mine = decodeContractData(entry);
    const sdk = xdr.LedgerEntryData.fromXDR(entry, "base64").contractData();
    assert.equal(mine.contract, Address.fromScAddress(sdk.contract()).toString());
    assert.equal(mine.val.t, "instance");
    const wasm = sdk.val().instance().executable().wasmHash().toString("hex");
    assert.equal(mine.val.t === "instance" && mine.val.wasm ? Buffer.from(mine.val.wasm).toString("hex") : null, wasm);
  }
});

test("the simulation envelope parses in the SDK as one read call from the all-zero account", () => {
  const contract = RECORDINGS[0]!.contract;
  const registry = StrKey.encodeContract(Buffer.alloc(32, 3));
  const env = invokeEnvelope(contract, "warrant", [u32(1), addr(registry)]);
  const tx = TransactionBuilder.fromXDR(env, Networks.TESTNET);
  assert.ok(!("innerTransaction" in tx));
  assert.equal(tx.source, NULL_ACCOUNT);
  assert.equal(tx.operations.length, 1);
  const op = tx.operations[0] as Operation.InvokeHostFunction;
  assert.equal(op.type, "invokeHostFunction");
  const call = op.func.invokeContract();
  assert.equal(Address.fromScAddress(call.contractAddress()).toString(), contract);
  assert.equal(call.functionName().toString(), "warrant");
  assert.deepEqual(call.args().map((a) => scValToNative(a)), [1, registry]);
});
