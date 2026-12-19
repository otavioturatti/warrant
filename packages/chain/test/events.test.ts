/**
 * The transfer payload read back from a transaction envelope (events.ts):
 * the token's arguments, also when a sponsor wrapped the transaction in a fee
 * bump (audit of Dec 18, F8), and never from a call to another contract.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { Account, Address, Keypair, Operation, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { H, pointToBytes, toHex } from "@warrant/core";

import { TESTNET, cTransferOf, innerEnvelope, transferPayloadOf } from "../src/index.js";

const TOKEN = "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO";
const OTHER = "CAX5XZXMSXRMJ4DKCVSDPFUQ246WFS2UZKYGKOWTOBGVAYSZGMUHMX7Y";

function signedTransfer(contract: string) {
  const kp = Keypair.random();
  const c = Buffer.from(pointToBytes(H));
  const payload = xdr.ScVal.scvMap([new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("payload"), val: xdr.ScVal.scvMap([new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("c_transfer"), val: xdr.ScVal.scvBytes(c) })]) })]);
  const op = Operation.invokeContractFunction({ contract, function: "transfer", args: [new Address(kp.publicKey()).toScVal(), xdr.ScVal.scvBytes(payload.toXDR())] });
  const inner = new TransactionBuilder(new Account(kp.publicKey(), "1"), { fee: "100", networkPassphrase: TESTNET.passphrase }).addOperation(op).setTimeout(0).build();
  inner.sign(kp);
  return { inner, c };
}

test("cTransferOf reads C_transfer from a plain envelope and from the inner transaction of a fee-bump envelope", () => {
  const { inner, c } = signedTransfer(TOKEN);
  assert.equal(toHex(pointToBytes(cTransferOf(inner.toEnvelope()))), toHex(c), "plain envelope");
  const sponsor = Keypair.random();
  const fb = TransactionBuilder.buildFeeBumpTransaction(sponsor, "200", inner, TESTNET.passphrase);
  fb.sign(sponsor);
  assert.equal(toHex(pointToBytes(cTransferOf(fb.toEnvelope()))), toHex(c), "fee-bump envelope");
  assert.equal(innerEnvelope(fb.toEnvelope()).switch().name, "envelopeTypeTx");
});

test("with the token named, a payload is read only from a call to that token", () => {
  const { inner } = signedTransfer(OTHER);
  assert.throws(() => transferPayloadOf(inner.toEnvelope(), TOKEN), /calls .*CAX5XZXM.*, not the token/);
  assert.ok(transferPayloadOf(inner.toEnvelope(), OTHER)["c_transfer"]);
  assert.throws(() => cTransferOf(inner.toEnvelope(), TOKEN), /not the token/);
});
