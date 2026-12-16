/**
 * Step 12 of `npm run demo -- --full` (the independent check, collect() over
 * the live reader) as a judge saw it on Dec 16, 2026: the RPC answered a
 * JSON-RPC error object, the SDK threw it as it was, and the demo printed
 * "stopped: [object Object]". Here the same answer comes from a local fake
 * RPC, through the real SDK client.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { rpc } from "@stellar/stellar-sdk";
import { rawRpcAt, retrying } from "@warrant/chain";

import { fakeRpc, type FakeAnswer } from "../../chain/testing/fake-rpc.js";
import { stoppedLine } from "../src/demo/plan.js";
import { LiveReader } from "../src/live.js";

const RPC_ERROR = { code: -32603, message: "[-32603] request timed out" };
const INFO = { contract: "CDIHT3EWGS3M2MQBHK4P2DOPKQBUTIB3Q4TYN5QMJPPEELPBTWX3OMVQ", registry: "CDIHT3EWGS3M2MQBHK4P2DOPKQBUTIB3Q4TYN5QMJPPEELPBTWX3OMVQ", auditorId: 0, token: "", deployedLedger: 100 };
const PAGE = { latestLedger: 150, oldestLedger: 1, latestLedgerCloseTime: "0", oldestLedgerCloseTime: "0", cursor: "", events: [] };

async function readerAgainst(answer: (method: string, n: number) => FakeAnswer) {
  const f = await fakeRpc(answer);
  const reader = new LiveReader(INFO, null, { server: retrying(new rpc.Server(f.url, { allowHttp: true }), { baseMs: 1 }), raw: rawRpcAt(f.url, { baseMs: 1 }) });
  return { f, reader };
}

test("step 12 of npm run demo -- --full: an RPC error object on the first getEvents is retried and the events are read", async () => {
  const { f, reader } = await readerAgainst((m, n) => (m === "getEvents" ? (n === 1 ? { error: RPC_ERROR } : { result: PAGE }) : { error: { code: -32601, message: "method not found" } }));
  try {
    const r = await reader.events(INFO.deployedLedger);
    assert.deepEqual(r, { events: [], gaps: [] });
    assert.deepEqual(f.calls, ["getEvents", "getEvents"]);
  } finally {
    await f.close();
  }
});

test("step 12: the ledger clock (raw JSON-RPC) is retried too", async () => {
  const { f, reader } = await readerAgainst((m, n) => {
    if (m === "getLatestLedger") return n === 1 ? { status: 503 } : { result: { sequence: 150 } };
    if (m === "getLedgers") return n === 1 ? { error: RPC_ERROR } : { result: { ledgers: [{ sequence: 150, ledgerCloseTime: "1797381234" }] } };
    return { error: { code: -32601, message: "method not found" } };
  });
  try {
    assert.deepEqual(await reader.ledger(), { sequence: 150, closeTime: 1797381234 });
  } finally {
    await f.close();
  }
});

test("step 12: when the RPC keeps failing, the demo stops with the RPC's own words, not [object Object]", async () => {
  const { f, reader } = await readerAgainst(() => ({ error: RPC_ERROR }));
  try {
    let line = "";
    await assert.rejects(reader.events(INFO.deployedLedger), (e: unknown) => {
      line = stoppedLine(e);
      return true;
    });
    assert.equal(line, "stopped: getEvents: RPC error -32603: [-32603] request timed out (still failing after 5 attempts)");
    assert.equal(f.calls.length, 5);
  } finally {
    await f.close();
  }
});

test("the stop line of the demo never prints [object Object], whatever was thrown", () => {
  assert.equal(stoppedLine({ code: -32603, message: "boom" }), "stopped: RPC error -32603: boom");
  assert.equal(stoppedLine(new Error("plain")), "stopped: plain");
  for (const v of [{}, { a: { b: 1 } }, null, undefined, 42, [{}]]) assert.doesNotMatch(stoppedLine(v), /\[object Object\]/);
});
