/**
 * How the guardians read an anchor from the RPC: the manage_data operations
 * of a signed transaction envelope (a fee bump included), and nothing for a
 * transaction the RPC does not have or that failed. No network: the RPC is a
 * stand-in that returns real envelopes.
 *
 * Run: npm run test:examples
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { Account, Keypair, Operation, TransactionBuilder, type rpc } from "@stellar/stellar-sdk";
import { TESTNET } from "@warrant/chain";
import { H, mul, secureScalar, toHex } from "@warrant/core";

import { RpcAnchors, anchorName, anchorOperation } from "../src/anchor.js";
import { FICTITIOUS_BENEFICIARIES, encodeBeneficiary } from "../src/beneficiary.js";
import { registerDigest, sealRegister } from "../src/records.js";

test("the RPC reader returns every manage_data operation of the anchor transaction, with its source, also inside a fee bump", async () => {
  const org = Keypair.random();
  const register = sealRegister(mul(secureScalar(), H), FICTITIOUS_BENEFICIARIES.map(encodeBeneficiary));
  const tx = new TransactionBuilder(new Account(org.publicKey(), "1"), { fee: "100", networkPassphrase: TESTNET.passphrase })
    .addOperation(anchorOperation(register))
    .addOperation(Operation.manageData({ name: "something-else", value: "x" }))
    .setTimeout(0)
    .build();
  tx.sign(org);
  const sponsor = Keypair.random();
  const bump = TransactionBuilder.buildFeeBumpTransaction(sponsor, "200", tx, TESTNET.passphrase);
  bump.sign(sponsor);

  const txs = new Map<string, unknown>([
    ["aa".repeat(32), { status: "SUCCESS", envelopeXdr: tx.toEnvelope() }],
    ["bb".repeat(32), { status: "SUCCESS", envelopeXdr: bump.toEnvelope() }],
    ["cc".repeat(32), { status: "FAILED", envelopeXdr: tx.toEnvelope() }],
  ]);
  const server = { getTransaction: async (hash: string) => txs.get(hash) ?? { status: "NOT_FOUND" } } as unknown as Pick<rpc.Server, "getTransaction">;
  const anchors = new RpcAnchors(server);

  for (const hash of ["aa", "bb"]) {
    const entries = await anchors.dataEntriesOf(Uint8Array.from(Buffer.from(hash.repeat(32), "hex")));
    assert.ok(entries, hash);
    assert.deepEqual(
      entries.map((e) => [e.source, e.name, toHex(e.value)]),
      [
        [org.publicKey(), anchorName(register.id), toHex(registerDigest(register))],
        [org.publicKey(), "something-else", toHex(new TextEncoder().encode("x"))],
      ],
      hash,
    );
  }
  assert.equal(await anchors.dataEntriesOf(Uint8Array.from(Buffer.from("cc".repeat(32), "hex"))), null, "a failed transaction anchors nothing");
  assert.equal(await anchors.dataEntriesOf(new Uint8Array(32)), null, "a transaction the RPC does not have");
});
