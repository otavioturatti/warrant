/**
 * A contract call read back from its transaction envelope only as its signer
 * signed it (signed.ts; verification of Dec 20, K2 residue): the source of the
 * transaction must be the expected account and must have signed it for this
 * network, with one call to this contract and this method. Anything else, an
 * RPC can make up.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { Account, Address, Contract, Keypair, Networks, TransactionBuilder, xdr } from "@stellar/stellar-sdk";

import { TESTNET, isSignedComplaint, signedCall, u32Val } from "../src/index.js";

const CONTRACT = "CAJVPJ4SHX3MADQVHJ7F4WFWNUKDC6V3BUYVPPH2EXA3QBF4UC5BMCHP";
const OTHER = "CAX5XZXMSXRMJ4DKCVSDPFUQ246WFS2UZKYGKOWTOBGVAYSZGMUHMX7Y";

interface Build {
  signer?: Keypair;
  source?: string;
  contract?: string;
  method?: string;
  passphrase?: string;
  ops?: number;
  unsigned?: boolean;
}

function complaint(kp: Keypair, o: Build = {}) {
  const args = [u32Val(1), new Address(kp.publicKey()).toScVal(), u32Val(3)];
  const b = new TransactionBuilder(new Account(o.source ?? kp.publicKey(), "1"), { fee: "100", networkPassphrase: o.passphrase ?? TESTNET.passphrase });
  for (let n = 0; n < (o.ops ?? 1); n += 1) b.addOperation(new Contract(o.contract ?? CONTRACT).call(o.method ?? "complain", ...args));
  const tx = b.setTimeout(0).build();
  if (!o.unsigned) tx.sign(o.signer ?? kp);
  return tx;
}

const query = (kp: Keypair) => ({ passphrase: TESTNET.passphrase, contract: CONTRACT, method: "complain", signer: kp.publicKey() });

test("signedCall gives the arguments of a call its signer signed, also inside a fee bump", () => {
  const kp = Keypair.random();
  const tx = complaint(kp);
  const args = signedCall(tx.toEnvelope().toXDR("base64"), query(kp));
  assert.deepEqual(args.map((a) => a.toXDR("base64")), [u32Val(1), new Address(kp.publicKey()).toScVal(), u32Val(3)].map((a) => a.toXDR("base64")));
  const sponsor = Keypair.random();
  const bump = TransactionBuilder.buildFeeBumpTransaction(sponsor, "200", tx, TESTNET.passphrase);
  bump.sign(sponsor);
  assert.equal(signedCall(bump.toEnvelope().toXDR("base64"), query(kp)).length, 3, "the sender signed the inner transaction");
});

test("signedCall refuses what the signer did not sign: another signer, no signature, another network, another contract or method, extra operations", () => {
  const kp = Keypair.random();
  const other = Keypair.random();
  const cases: [string, string, RegExp][] = [
    ["signed by another key", complaint(kp, { signer: other }).toEnvelope().toXDR("base64"), /did not sign/],
    ["not signed", complaint(kp, { unsigned: true }).toEnvelope().toXDR("base64"), /did not sign/],
    ["another source, signed by it", complaint(kp, { source: other.publicKey(), signer: other }).toEnvelope().toXDR("base64"), /source/],
    ["signed for another network", complaint(kp, { passphrase: Networks.PUBLIC }).toEnvelope().toXDR("base64"), /did not sign/],
    ["another contract", complaint(kp, { contract: OTHER }).toEnvelope().toXDR("base64"), /another contract/],
    ["another method", complaint(kp, { method: "confirm_dkg" }).toEnvelope().toXDR("base64"), /confirm_dkg, not complain/],
    ["two operations", complaint(kp, { ops: 2 }).toEnvelope().toXDR("base64"), /one operation/],
    ["not an envelope", "AAAA", /not a transaction envelope/],
  ];
  for (const [what, env, re] of cases) assert.throws(() => signedCall(env, query(kp)), re, what);
});

test("signedCall refuses an operation whose source is another account", () => {
  const kp = Keypair.random();
  const other = Keypair.random();
  const op = new Contract(CONTRACT).call("complain", u32Val(1), new Address(other.publicKey()).toScVal(), u32Val(3));
  const withSource = new xdr.Operation({ sourceAccount: xdr.MuxedAccount.keyTypeEd25519(other.rawPublicKey()), body: op.body() });
  const tx = new TransactionBuilder(new Account(kp.publicKey(), "1"), { fee: "100", networkPassphrase: TESTNET.passphrase }).addOperation(withSource).setTimeout(0).build();
  tx.sign(kp);
  assert.throws(() => signedCall(tx.toEnvelope().toXDR("base64"), query(kp)), /operation's source/);
});

test("isSignedComplaint holds only for the accuser's own complain(epoch, accuser, against) on this contract", () => {
  const kp = Keypair.random();
  const other = Keypair.random();
  const o = { passphrase: TESTNET.passphrase, contract: CONTRACT, epoch: 1, accuser: kp.publicKey(), against: 3 };
  const signed = (args: xdr.ScVal[], method = "complain") => {
    const tx = new TransactionBuilder(new Account(kp.publicKey(), "1"), { fee: "100", networkPassphrase: TESTNET.passphrase }).addOperation(new Contract(CONTRACT).call(method, ...args)).setTimeout(0).build();
    tx.sign(kp);
    return tx.toEnvelope().toXDR("base64");
  };
  const me = new Address(kp.publicKey()).toScVal();
  assert.equal(isSignedComplaint(signed([u32Val(1), me, u32Val(3)]), o), true);
  const no: [string, string][] = [
    ["another epoch", signed([u32Val(2), me, u32Val(3)])],
    ["against another dealer", signed([u32Val(1), me, u32Val(2)])],
    ["naming another guardian", signed([u32Val(1), new Address(other.publicKey()).toScVal(), u32Val(3)])],
    ["the epoch as another type", signed([xdr.ScVal.scvU64(new xdr.Uint64(1n)), me, u32Val(3)])],
    ["a missing argument", signed([u32Val(1), me])],
    ["another method", signed([u32Val(1), me, u32Val(3)], "answer_complaint")],
  ];
  for (const [what, env] of no) assert.equal(isSignedComplaint(env, o), false, what);
  assert.equal(isSignedComplaint(signed([u32Val(1), me, u32Val(3)]), { ...o, accuser: other.publicKey() }), false, "another accuser");
});
