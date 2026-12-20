/**
 * A contract call read back from its transaction envelope only as its signer
 * signed it (signed.ts; verification of Dec 20, K2 residue): the source of the
 * transaction must be the expected account and must have signed it for this
 * network, with one call to this contract and this method. Anything else, an
 * RPC can make up.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { Account, Address, Contract, Keypair, Networks, Transaction, TransactionBuilder, xdr } from "@stellar/stellar-sdk";

import { signedInvocation, type AuthOptions } from "../testing/memory.js";
import { TESTNET, bytesVal, isSignedComplaint, signedCall, signedDkgRound1, signedDkgRound2, structVal, u32Val, vecVal } from "../src/index.js";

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

const query = (kp: Keypair) => ({ passphrase: TESTNET.passphrase, contract: CONTRACT, method: "complain", signer: kp.publicKey(), ledger: 1 });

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
  const o = { passphrase: TESTNET.passphrase, contract: CONTRACT, epoch: 1, accuser: kp.publicKey(), against: 3, ledger: 1 };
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

test("signedDkgRound1 and signedDkgRound2 read a round only as its dealer signed it, for this epoch", () => {
  const kp = Keypair.random();
  const other = Keypair.random();
  const q = { passphrase: TESTNET.passphrase, contract: CONTRACT, epoch: 2, dealer: kp.publicKey(), ledger: 1 };
  const sign = (method: string, args: xdr.ScVal[], by = kp) => {
    const tx = new TransactionBuilder(new Account(by.publicKey(), "1"), { fee: "100", networkPassphrase: TESTNET.passphrase }).addOperation(new Contract(CONTRACT).call(method, ...args)).setTimeout(0).build();
    tx.sign(by);
    return tx.toEnvelope().toXDR("base64");
  };
  const me = (k = kp) => new Address(k.publicKey()).toScVal();
  const b = (n: number, len = 64) => bytesVal(new Uint8Array(len).fill(n));
  const r1 = signedDkgRound1(sign("post_dkg", [u32Val(2), me(), b(1), b(2), b(3, 48)]), q);
  assert.deepEqual(r1 && [r1.a0[0], r1.a1[0], r1.pok.length], [1, 2, 48]);
  const shares = vecVal([structVal({ to: u32Val(1), ciphertext: b(9, 80) }), structVal({ to: u32Val(3), ciphertext: b(8, 80) })]);
  const r2 = signedDkgRound2(sign("post_dkg_shares", [u32Val(2), me(), shares]), q);
  assert.deepEqual(r2?.map((s) => [s.to, s.ciphertext[0]]), [
    [1, 9],
    [3, 8],
  ]);
  const none: [string, unknown][] = [
    ["round 1 of another epoch", signedDkgRound1(sign("post_dkg", [u32Val(1), me(), b(1), b(2), b(3, 48)]), q)],
    ["round 1 naming another dealer", signedDkgRound1(sign("post_dkg", [u32Val(2), me(other), b(1), b(2), b(3, 48)]), q)],
    ["round 1 sent by another account", signedDkgRound1(sign("post_dkg", [u32Val(2), me(), b(1), b(2), b(3, 48)], other), q)],
    ["round 2 read as round 1", signedDkgRound1(sign("post_dkg_shares", [u32Val(2), me(), shares]), q)],
    ["round 2 of another epoch", signedDkgRound2(sign("post_dkg_shares", [u32Val(3), me(), shares]), q)],
    ["round 2 with a share that is not a map", signedDkgRound2(sign("post_dkg_shares", [u32Val(2), me(), vecVal([u32Val(1)])]), q)],
  ];
  for (const [what, got] of none) assert.equal(got, null, what);
});

for (const kind of ["address", "address_v2", "address_with_delegates"] as const)
  test(`signedCall takes a call the signer authorized in an entry with its ${kind} credentials, in a transaction another account sent (verification of Dec 20, round 3, S2 and S3)`, () => {
    const kp = Keypair.random();
    const relayer = Keypair.random();
    const args = [u32Val(1), new Address(kp.publicKey()).toScVal(), u32Val(3)];
    const env = (auth: AuthOptions) => signedInvocation(relayer, CONTRACT, "complain", args, { auth: { kind, ...auth } });
    const q = { ...query(kp), ledger: 50 };
    const ok = env({ by: kp, expiration: 50 });
    assert.deepEqual(signedCall(ok, q).map((a) => a.toXDR("base64")), args.map((a) => a.toXDR("base64")));
    const sponsor = Keypair.random();
    const bump = TransactionBuilder.buildFeeBumpTransaction(sponsor, "200", TransactionBuilder.fromXDR(ok, TESTNET.passphrase) as Transaction, TESTNET.passphrase);
    bump.sign(sponsor);
    assert.equal(signedCall(bump.toEnvelope().toXDR("base64"), q).length, 3, "also inside a fee bump");
    assert.equal(isSignedComplaint(ok, { passphrase: TESTNET.passphrase, contract: CONTRACT, epoch: 1, accuser: kp.publicKey(), against: 3, ledger: 50 }), true);
    const no: [string, string][] = [
      ["signed by another key", env({ by: kp, signer: Keypair.random() })],
      ["signed for another network", env({ by: kp, passphrase: Networks.PUBLIC })],
      ["authorizing a call to another contract", env({ by: kp, contract: OTHER })],
      ["authorizing other arguments", env({ by: kp, args: [u32Val(1), new Address(kp.publicKey()).toScVal(), u32Val(2)] })],
      ["expired before the ledger of the transaction", env({ by: kp, expiration: 49 })],
      ["the entry of another address", env({ by: Keypair.random() })],
      ["signed over the payload of the other kind of credentials", env({ by: kp, preimage: kind === "address" ? "with_address" : "address" })],
      ["no entry", signedInvocation(relayer, CONTRACT, "complain", args)],
    ];
    for (const [what, e] of no) assert.throws(() => signedCall(e, q), /the transaction's source is G[A-Z2-7]{55}, not G[A-Z2-7]{55}, and no authorization entry of it verifies/, what);
  });

test("signedCall takes a source written as a muxed account (M...) of the signer's own key, not one of another key (verification of Dec 20, round 4, T1 a)", () => {
  const kp = Keypair.random();
  const args = [u32Val(1), new Address(kp.publicKey()).toScVal(), u32Val(3)];
  const muxed = signedInvocation(kp, CONTRACT, "complain", args, { muxedId: "7" });
  assert.match((TransactionBuilder.fromXDR(muxed, TESTNET.passphrase) as Transaction).source, /^M/);
  assert.equal(signedCall(muxed, query(kp)).length, 3);
  assert.equal(isSignedComplaint(muxed, { passphrase: TESTNET.passphrase, contract: CONTRACT, epoch: 1, accuser: kp.publicKey(), against: 3, ledger: 1 }), true);
  const other = Keypair.random();
  assert.throws(() => signedCall(signedInvocation(other, CONTRACT, "complain", args, { muxedId: "7" }), query(kp)), /source is G[A-Z2-7]{55}, not/);
  assert.throws(() => signedCall(signedInvocation(other, CONTRACT, "complain", args, { muxedId: "7", source: kp.publicKey() }), query(kp)), /did not sign the transaction/);
});
