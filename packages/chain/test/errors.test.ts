/**
 * Errors from the RPC as people read them, and retries of transient answers.
 *
 * Found on testnet on Dec 16, 2026: a judge's first `npm run demo -- --full`
 * stopped at step 12 with "stopped: [object Object]"; running it again went
 * through. The SDK's JSON-RPC client throws the RPC's error object
 * ({ code, message }) as it is, not an Error, and the demo printed it with
 * String(). The tests below reproduce that answer with the real SDK client
 * against a local fake RPC.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { Account, Contract, Keypair, Operation, TransactionBuilder, rpc, type Transaction } from "@stellar/stellar-sdk";

import { ContractError, errorMessage, isRetrying, isTransient, rawRpcAt, registryKey, retrying, rpcServer, SimulationError, submitClassic, submitOp, TESTNET, withRetry, type TxPort } from "../src/index.js";
import { fakeRpc } from "../testing/fake-rpc.js";

const RPC_TIMEOUT = { code: -32603, message: "[-32603] request timed out" };
const BAD_PARAMS = { code: -32602, message: "startLedger must be between the oldest ledger: 100 and the latest ledger: 200" };

test("error text: a JSON-RPC error object reads as its code and message, never [object Object]", () => {
  assert.equal(errorMessage({ code: -32603, message: "database is locked" }), "RPC error -32603: database is locked");
  assert.equal(errorMessage({ message: "no code here" }), "no code here");
  assert.equal(errorMessage({ code: -32600, message: "invalid request", data: { field: "x" } }), 'RPC error -32600: invalid request ({"field":"x"})');
  assert.equal(errorMessage({ error: { code: -32601, message: "method not found" } }), "RPC error -32601: method not found");
});

test("error text: Error, string, null, undefined, an object without a message, a circular object, a bigint inside", () => {
  assert.equal(errorMessage(new Error("plain")), "plain");
  assert.equal(errorMessage("a string"), "a string");
  assert.equal(errorMessage(null), "unknown error (null)");
  assert.equal(errorMessage(undefined), "unknown error (undefined)");
  assert.equal(errorMessage({ status: 503 }), '{"status":503}');
  assert.equal(errorMessage({}), "Object without a message");
  const loop: Record<string, unknown> = { a: 1 };
  loop.self = loop;
  assert.doesNotMatch(errorMessage(loop), /\[object Object\]/);
  assert.equal(errorMessage({ n: 10n }), '{"n":"10"}');
  for (const v of [{}, loop, { toString: undefined }, Object.create(null), [], [1, { a: 2 }]]) assert.doesNotMatch(errorMessage(v), /\[object Object\]/, JSON.stringify(Object.keys(v as object)));
});

test("error text: an Error with a cause names the cause (fetch failed, then the socket error)", () => {
  const err = new Error("fetch failed", { cause: Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }) });
  assert.equal(errorMessage(err), "fetch failed (read ECONNRESET)");
  // An axios error carries the RPC's answer in response.data.
  const ax = Object.assign(new Error("Request failed with status code 503"), { response: { status: 503, data: { error: { code: -32603, message: "overloaded" } } } });
  assert.equal(errorMessage(ax), "Request failed with status code 503: RPC error -32603: overloaded");
});

test("transient: timeouts, 5xx, 429, TRY_AGAIN_LATER, a full preflight queue, txBadSeq, lost connections and the RPC's internal errors; not a contract error, bad params or a missing account", () => {
  for (const e of [
    RPC_TIMEOUT,
    { code: -32603, message: "internal error" },
    new Error("Request failed with status code 503"),
    new Error("Request failed with status code 429"),
    new Error("getLatestLedger: the RPC answered HTTP 502"),
    new Error("post_dkg: the RPC said TRY_AGAIN_LATER"),
    new Error("post_dkg: transaction refused (txBadSeq)"),
    new Error("fetch failed", { cause: new Error("connect ETIMEDOUT 192.0.2.1:443") }),
    new Error("socket hang up"),
    new Error("timeout of 60000ms exceeded"),
    { code: -32004, message: "preflight queue full; retry later" },
    new Error("simulateTransaction: RPC error -32004: preflight queue full; retry later"),
  ]) {
    assert.equal(isTransient(e), true, errorMessage(e));
  }
  for (const e of [
    BAD_PARAMS,
    new Error("HostError: Error(Contract, #2)"),
    { code: -32603, message: "HostError: Error(Contract, #11) timeout" },
    new Error("Account not found: GABC"),
    new Error("transaction ab5030cd failed on chain (txFailed: invokeHostFunctionTrapped)"),
    "refusing network",
  ]) {
    assert.equal(isTransient(e), false, errorMessage(e));
  }
});

test("retry: a transient failure is retried with growing waits, then the call succeeds", async () => {
  const waits: number[] = [];
  let n = 0;
  const r = await withRetry(
    async () => {
      n += 1;
      if (n < 4) throw RPC_TIMEOUT;
      return 7;
    },
    { label: "getEvents", baseMs: 10, sleep: async (ms) => void waits.push(ms) },
  );
  assert.equal(r, 7);
  assert.equal(n, 4);
  assert.equal(waits.length, 3);
  for (let i = 1; i < waits.length; i += 1) assert.ok(waits[i]! > waits[i - 1]!, `waits ${waits.join(", ")}`);
});

test("retry: a failure that is not transient is not retried, and comes back as an Error naming the method and the RPC's message", async () => {
  let n = 0;
  await assert.rejects(
    withRetry(
      async () => {
        n += 1;
        throw BAD_PARAMS;
      },
      { label: "getEvents", baseMs: 1 },
    ),
    (e: unknown) => e instanceof Error && e.message === `getEvents: RPC error -32602: ${BAD_PARAMS.message}`,
  );
  assert.equal(n, 1);
  // An Error that is not transient keeps its class (a ContractError stays a ContractError).
  await assert.rejects(withRetry(async () => Promise.reject(new ContractError(5, "rotate")), { baseMs: 1 }), ContractError);
});

test("retry: a transient failure that keeps happening stops after a few attempts with a readable Error", async () => {
  let n = 0;
  await assert.rejects(
    withRetry(
      async () => {
        n += 1;
        throw RPC_TIMEOUT;
      },
      { label: "getLatestLedger", baseMs: 1, attempts: 4 },
    ),
    (e: unknown) => e instanceof Error && /^getLatestLedger: RPC error -32603: \[-32603\] request timed out \(still failing after 4 attempts\)$/.test(e.message),
  );
  assert.equal(n, 4);
});

test("step 12 of npm run demo -- --full, reproduced: the real SDK client throws the RPC's error object as it is, which String() prints as [object Object]", async () => {
  const f = await fakeRpc(() => ({ error: RPC_TIMEOUT }));
  try {
    const raw = new rpc.Server(f.url, { allowHttp: true });
    await assert.rejects(raw.getEvents({ startLedger: 100, filters: [], limit: 200 }), (e: unknown) => {
      assert.ok(!(e instanceof Error));
      assert.equal(String(e), "[object Object]");
      assert.equal(errorMessage(e), "RPC error -32603: [-32603] request timed out");
      return true;
    });
  } finally {
    await f.close();
  }
});

test("step 12, fixed: through retrying(), the same answer once is retried and the read succeeds; HTTP 503 too", async () => {
  const page = { latestLedger: 123, oldestLedger: 1, latestLedgerCloseTime: "0", oldestLedgerCloseTime: "0", cursor: "", events: [] };
  const f = await fakeRpc((method, n) => {
    if (method === "getEvents") return n === 1 ? { error: RPC_TIMEOUT } : { result: page };
    if (method === "getLatestLedger") return n === 1 ? { status: 503, body: "busy" } : { result: { id: "x", protocolVersion: 25, sequence: 456 } };
    return { error: { code: -32601, message: "method not found" } };
  });
  try {
    const server = retrying(new rpc.Server(f.url, { allowHttp: true }), { baseMs: 1 });
    const got = await server.getEvents({ startLedger: 100, filters: [], limit: 200 });
    assert.equal(got.latestLedger, 123);
    assert.equal((await server.getLatestLedger()).sequence, 456);
    assert.deepEqual(f.calls, ["getEvents", "getEvents", "getLatestLedger", "getLatestLedger"]);
    // A method the RPC does not know is not retried, and reads as text.
    await assert.rejects(server.getHealth(), (e: unknown) => e instanceof Error && e.message === "getHealth: RPC error -32601: method not found");
    assert.equal(f.calls.filter((m) => m === "getHealth").length, 1);
  } finally {
    await f.close();
  }
});

test("raw JSON-RPC reads (getLedgers and friends) are retried the same way, and their errors read as text", async () => {
  const f = await fakeRpc((method, n) => (method === "getLatestLedger" ? (n < 3 ? { error: RPC_TIMEOUT } : { result: { sequence: 9 } }) : { error: BAD_PARAMS }));
  try {
    const call = rawRpcAt(f.url, { baseMs: 1 });
    assert.deepEqual(await call("getLatestLedger"), { sequence: 9 });
    await assert.rejects(call("getLedgers", { startLedger: 1 }), (e: unknown) => e instanceof Error && e.message === `getLedgers: RPC error -32602: ${BAD_PARAMS.message}`);
    assert.deepEqual(f.calls, ["getLatestLedger", "getLatestLedger", "getLatestLedger", "getLedgers"]);
  } finally {
    await f.close();
  }
});

test("rpcServer(): the shared testnet client retries its reads", () => {
  assert.equal(isRetrying(rpcServer()), true);
  assert.equal(isRetrying(new rpc.Server("https://soroban-testnet.stellar.org")), false);
});

// ---------------------------------------------------------------- submitOp

const kp = Keypair.random();
const op = new Contract("CDIHT3EWGS3M2MQBHK4P2DOPKQBUTIB3Q4TYN5QMJPPEELPBTWX3OMVQ").call("post_dkg");
const okTx = {
  status: rpc.Api.GetTransactionStatus.SUCCESS,
  ledger: 77,
  resultXdr: { feeCharged: () => 1 },
  envelopeXdr: { switch: () => ({ name: "envelopeTypeTx" }), v1: () => ({ tx: () => ({ ext: () => ({ value: () => undefined }) }) }) },
  returnValue: undefined,
};

function port(prepare: (n: number) => unknown, send: (n: number) => rpc.Api.SendTransactionResponse = (n) => ({ status: "PENDING", hash: `h${n}` }) as rpc.Api.SendTransactionResponse): TxPort & { prepared: number; sent: number } {
  const p = {
    prepared: 0,
    sent: 0,
    getAccount: async (a: string) => new Account(a, "1"),
    prepareTransaction: async (tx: Transaction) => {
      p.prepared += 1;
      const e = prepare(p.prepared);
      if (e) throw e;
      return tx;
    },
    sendTransaction: async () => {
      p.sent += 1;
      return send(p.sent);
    },
    getTransaction: async () => okTx as unknown as rpc.Api.GetTransactionResponse,
  };
  return p;
}

test("submit: a JSON-RPC error object from the simulation that is transient is retried, then the transaction goes through", async () => {
  const p = port((n) => (n === 1 ? RPC_TIMEOUT : null));
  const r = await submitOp(kp, op, "post_dkg", p, 0);
  assert.equal(r.ledger, 77);
  assert.equal(p.prepared, 2);
});

test("submit: a contract error inside a JSON-RPC error object is a ContractError", async () => {
  const p = port(() => ({ code: -32603, message: "HostError: Error(Contract, #2)" }));
  await assert.rejects(submitOp(kp, op, "post_dkg", p, 0), (e: unknown) => e instanceof ContractError && e.errorName === "AlreadyPosted");
});

test("submit: what stops it is always an Error with a readable message (a plain error object that is not transient; TRY_AGAIN_LATER that never ends)", async () => {
  await assert.rejects(submitOp(kp, op, "post_dkg", port(() => BAD_PARAMS), 0), (e: unknown) => e instanceof Error && e.message === `post_dkg: RPC error -32602: ${BAD_PARAMS.message}`);
  const busy = port(
    () => null,
    () => ({ status: "TRY_AGAIN_LATER", hash: "h" }) as rpc.Api.SendTransactionResponse,
  );
  await assert.rejects(submitOp(kp, op, "post_dkg", busy, 0), (e: unknown) => e instanceof Error && /^post_dkg: the RPC said TRY_AGAIN_LATER \(still failing after 5 attempts\)$/.test(e.message));
  assert.equal(busy.sent, 5);
});

test("classic transactions (the demo's account creation) are retried the same way: TRY_AGAIN_LATER, then txBadSeq, then through", async () => {
  const answers = ["TRY_AGAIN_LATER", "ERROR:txBadSeq", "PENDING"];
  let accounts = 0;
  const p = port(
    () => null,
    (n) => {
      const a = answers[n - 1]!;
      if (a.startsWith("ERROR:")) return { status: "ERROR", hash: "h", errorResult: { result: () => ({ switch: () => ({ name: a.slice(6) }) }) } } as unknown as rpc.Api.SendTransactionResponse;
      return { status: a, hash: `h${n}` } as rpc.Api.SendTransactionResponse;
    },
  );
  const counted = { ...p, getAccount: async (a: string) => (accounts += 1, new Account(a, String(accounts))) };
  const r = await submitClassic(kp, [Operation.createAccount({ destination: Keypair.random().publicKey(), startingBalance: "100" })], "create accounts", counted, 0);
  assert.equal(r.ledger, 77);
  assert.equal(accounts, 3, "a new sequence number for each attempt");
});

test("classic transactions: a refusal that is not transient stops at once, in words", async () => {
  const p = port(
    () => null,
    () => ({ status: "ERROR", hash: "h", errorResult: { result: () => ({ switch: () => ({ name: "txInsufficientBalance" }) }) } }) as unknown as rpc.Api.SendTransactionResponse,
  );
  await assert.rejects(submitClassic(kp, [Operation.createAccount({ destination: Keypair.random().publicKey(), startingBalance: "100" })], "create accounts", p, 0), /^Error: create accounts: transaction refused \(txInsufficientBalance\)$/);
});

test("registry key: no key (a contract error) is null; an RPC failure is not hidden as \"no key\"", async () => {
  assert.equal(await registryKey("C", 0, async () => Promise.reject(new ContractError(3301, "get_key"))), null);
  assert.equal(await registryKey("C", 0, async () => Promise.reject(new SimulationError("get_key: HostError: Error(Storage, MissingValue)"))), null);
  await assert.rejects(registryKey("C", 0, async () => Promise.reject(new Error("getEvents: RPC error -32603: x (still failing after 5 attempts)"))), /still failing/);
});

test("retry: an error that already went through its retries is not retried again by an outer loop (no retries of retries)", async () => {
  let inner = 0;
  const once = () =>
    withRetry(
      async () => {
        inner += 1;
        throw RPC_TIMEOUT;
      },
      { label: "simulateTransaction", baseMs: 1, attempts: 3 },
    );
  let outer = 0;
  await assert.rejects(
    withRetry(
      async () => {
        outer += 1;
        return once();
      },
      { label: "post_dkg", baseMs: 1, attempts: 3 },
    ),
    /simulateTransaction: RPC error -32603: \[-32603\] request timed out \(still failing after 3 attempts\)/,
  );
  assert.equal(outer, 1);
  assert.equal(inner, 3);
});

test("retrying(): sending through the wrapped client still works (its own properties, such as the HTTP client, are left alone)", async () => {
  const hash = "ab".repeat(32);
  const f = await fakeRpc((method) => (method === "sendTransaction" ? { result: { status: "PENDING", hash, latestLedger: 1, latestLedgerCloseTime: "0" } } : { error: BAD_PARAMS }));
  try {
    const server = retrying(new rpc.Server(f.url, { allowHttp: true }), { baseMs: 1 });
    const tx = new TransactionBuilder(new Account(kp.publicKey(), "1"), { fee: "100", networkPassphrase: TESTNET.passphrase })
      .addOperation(Operation.bumpSequence({ bumpTo: "2" }))
      .setTimeout(60)
      .build();
    tx.sign(kp);
    const sent = await server.sendTransaction(tx);
    assert.equal(sent.status, "PENDING");
    assert.equal(sent.hash, hash);
    assert.deepEqual(f.calls, ["sendTransaction"]);
  } finally {
    await f.close();
  }
});
