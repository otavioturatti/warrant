/**
 * Transaction retries. Found on testnet on 15/12: three guardians posting
 * their DKG round 1 in the same ledger; the later two failed on chain with
 * invokeHostFunctionResourceLimitExceeded, because the first one changed the
 * state their simulation had measured. Such a failure must be simulated and
 * sent again, not reported to the guardian.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { Account, Contract, FeeBumpTransaction, Keypair, SorobanDataBuilder, rpc, xdr, type Transaction } from "@stellar/stellar-sdk";

import { ContractError, MAX_TX_FEE, ledgerTime, submitOp, type TxPort } from "../src/index.js";

const kp = Keypair.random();
const op = new Contract("CDIHT3EWGS3M2MQBHK4P2DOPKQBUTIB3Q4TYN5QMJPPEELPBTWX3OMVQ").call("post_dkg");

/** A getTransaction answer, only as deep as submitOp reads it. */
function failed(innerName: string) {
  const inner = { switch: () => ({ name: innerName }) };
  const result = { switch: () => ({ name: "txFailed" }), results: () => [{ tr: () => ({ value: () => inner }) }] };
  return { status: rpc.Api.GetTransactionStatus.FAILED, resultXdr: { result: () => result } };
}
function succeeded(ledger: number) {
  return {
    status: rpc.Api.GetTransactionStatus.SUCCESS,
    ledger,
    resultXdr: { feeCharged: () => 1234, result: () => ({ switch: () => ({ name: "txSuccess" }) }) },
    envelopeXdr: { switch: () => ({ name: "envelopeTypeTx" }), v1: () => ({ tx: () => ({ ext: () => ({ value: () => ({ resources: () => ({ instructions: () => 130_000_000 }) }) }) }) }) },
    returnValue: undefined,
  };
}

function port(outcomes: unknown[], simulateErrors: (Error | null)[] = []): TxPort & { sent: number; prepared: number } {
  let n = 0;
  const p = {
    sent: 0,
    prepared: 0,
    getAccount: async (a: string) => new Account(a, "1"),
    prepareTransaction: async (tx: Transaction) => {
      const e = simulateErrors[p.prepared];
      p.prepared += 1;
      if (e) throw e;
      return tx;
    },
    sendTransaction: async () => {
      p.sent += 1;
      return { status: "PENDING", hash: `h${p.sent}` } as rpc.Api.SendTransactionResponse;
    },
    getTransaction: async () => outcomes[n++] as rpc.Api.GetTransactionResponse,
  };
  return p;
}

test("submit: a ResourceLimitExceeded failure on chain is simulated and sent again", async () => {
  const p = port([failed("invokeHostFunctionResourceLimitExceeded"), succeeded(77)]);
  const r = await submitOp(kp, op, "post_dkg", p, 0);
  assert.equal(r.ledger, 77);
  assert.equal(r.hash, "h2");
  assert.equal(p.sent, 2);
  assert.equal(p.prepared, 2);
});

test("submit: when the new simulation shows a contract error, that error is what the caller gets", async () => {
  const p = port([failed("invokeHostFunctionResourceLimitExceeded")], [null, new Error("HostError: Error(Contract, #2)")]);
  await assert.rejects(submitOp(kp, op, "post_dkg", p, 0), (e: unknown) => e instanceof ContractError && e.errorName === "AlreadyPosted");
});

test("submit: a failure that keeps happening is reported after a few attempts", async () => {
  const p = port(Array.from({ length: 10 }, () => failed("invokeHostFunctionTrapped")));
  await assert.rejects(submitOp(kp, op, "post_dkg", p, 0), /failed on chain.*invokeHostFunctionTrapped/);
  assert.ok(p.sent >= 2 && p.sent <= 6, `sent ${p.sent}`);
});

test("ledger time: read from the RPC's JSON (ledgerCloseTime), never by decoding the ledger header XDR", async () => {
  const calls: string[] = [];
  const call = async (method: string) => {
    calls.push(method);
    if (method === "getLatestLedger") return { sequence: 6269300 };
    // A header the SDK 14.6.1 cannot decode (protocol 30 adds StellarValueType 3): must not matter.
    return { ledgers: [{ sequence: 6269300, ledgerCloseTime: "1797381234", headerXdr: "AAAAAw==" }] };
  };
  assert.equal(await ledgerTime(call), 1797381234);
  assert.deepEqual(calls, ["getLatestLedger", "getLedgers"]);
});

/**
 * Found on testnet on Dec 22, 2026: the third confirm_dkg of the reference
 * instance simulated to a resource fee of about 748 XLM, above the 32-bit fee
 * field of a transaction, and the SDK refused to write it ("XDR Write Error:
 * invalid u32 value") before anything was sent.
 */
function bumpPort(resourceFee: bigint, prepareError: Error) {
  const p = {
    sent: undefined as Transaction | FeeBumpTransaction | undefined,
    simulated: 0,
    getAccount: async (a: string) => new Account(a, "1"),
    prepareTransaction: async (): Promise<Transaction> => {
      throw prepareError;
    },
    simulateTransaction: async () => {
      p.simulated += 1;
      return {
        _parsed: true,
        id: "1",
        latestLedger: 6383913,
        events: [],
        minResourceFee: resourceFee.toString(),
        transactionData: new SorobanDataBuilder().setResources(7_391_678, 0, 3452).setResourceFee(resourceFee.toString()),
        result: { auth: [], retval: xdr.ScVal.scvVoid() },
      } as unknown as rpc.Api.SimulateTransactionResponse;
    },
    sendTransaction: async (tx: Transaction | FeeBumpTransaction) => {
      p.sent = tx;
      return { status: "PENDING", hash: "hb" } as rpc.Api.SendTransactionResponse;
    },
    getTransaction: async () =>
      ({
        status: rpc.Api.GetTransactionStatus.SUCCESS,
        ledger: 88,
        resultXdr: { feeCharged: () => 1 },
        envelopeXdr: p.sent!.toEnvelope(),
        returnValue: undefined,
      }) as unknown as rpc.Api.GetTransactionResponse,
  };
  return p;
}

test("submit: a resource fee above the 32-bit fee field goes out as a fee bump from the same signer", async () => {
  const resourceFee = 7_484_747_821n;
  const p = bumpPort(resourceFee, new Error("XDR Write Error: invalid u32 value"));
  const r = await submitOp(kp, op, "confirm_dkg", p satisfies TxPort, 0);
  assert.equal(r.ledger, 88);
  assert.equal(r.instructions, 7_391_678, "the instructions are read from the inner transaction");
  assert.ok(p.sent instanceof FeeBumpTransaction, "a fee bump was sent");
  const bump = p.sent;
  const inner = bump.innerTransaction;
  assert.equal(bump.feeSource, kp.publicKey());
  assert.equal(inner.source, kp.publicKey());
  assert.ok(Number(inner.fee) <= MAX_TX_FEE, `inner fee ${inner.fee} fits 32 bits`);
  assert.equal(inner.toEnvelope().v1().tx().ext().sorobanData().resourceFee().toString(), resourceFee.toString(), "the inner transaction declares the real resource fee");
  assert.ok(BigInt(bump.fee) >= resourceFee + 200n, `fee bump ${bump.fee} pays the resource fee and the inclusion fee`);
  assert.equal(inner.signatures.length, 1);
  assert.equal(bump.signatures.length, 1);
  assert.ok(kp.verify(inner.hash(), inner.signatures[0]!.signature()), "the inner transaction is signed by the signer");
  assert.ok(kp.verify(bump.hash(), bump.signatures[0]!.signature()), "the fee bump is signed by the signer");
});

test("submit: any other error while preparing is not turned into a fee bump", async () => {
  const p = bumpPort(1n, new Error("HostError: Error(Contract, #2)"));
  await assert.rejects(submitOp(kp, op, "post_dkg", p satisfies TxPort, 0), (e: unknown) => e instanceof ContractError && e.errorName === "AlreadyPosted");
  assert.equal(p.simulated, 0);
  assert.equal(p.sent, undefined);
});
