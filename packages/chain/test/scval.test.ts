import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";

import { xdr } from "@stellar/stellar-sdk";

import { ContractError, asContractError, bundleVal, native, scopeVal, toDeliveryItem, toScopeItem, toWarrantStatus, structVal, symVal, u32Val, u64Val, vecVal, voidVal } from "../src/index.js";

const rb = (n: number) => new Uint8Array(randomBytes(n));

test("scval: struct keys are sorted, as soroban contracttype requires", () => {
  const v = structVal({ z: u32Val(1), a: u32Val(2), m: u32Val(3) });
  assert.deepEqual(
    v.map()!.map((e) => e.key().sym().toString()),
    ["a", "m", "z"],
  );
});

test("scval: scope and bundle items survive encode then native", () => {
  const scope = [{ event: { txHash: rb(32), eventIndex: 3 }, rE: rb(64) }];
  const back = (native(scopeVal(scope)) as unknown[]).map(toScopeItem);
  assert.deepEqual(back, scope);
  const bundle = [{ event: { txHash: rb(32), eventIndex: 0 }, rE: rb(64), u: rb(64), v: rb(64), proof: rb(80) }];
  assert.deepEqual((native(bundleVal(bundle)) as unknown[]).map(toDeliveryItem), bundle);
});

test("scval: WarrantStatus with an enum state and options decodes", () => {
  const raw = structVal({
    id: u32Val(2),
    state: vecVal([symVal("Late")]),
    decision: vecVal([symVal("Approved")]),
    notice_at: u64Val(1000),
    late_after: u64Val(1060),
    sunset_at: voidVal(),
    approvals: vecVal([u32Val(1), u32Val(2)]),
    rejections: vecVal([]),
    delivered: vecVal([u32Val(1)]),
    published: vecVal([]),
    unpublished: vecVal([u32Val(1)]),
    extensions: u32Val(0),
    violations: u32Val(0),
  });
  const s = toWarrantStatus(native(raw));
  assert.equal(s.state, "Late");
  assert.equal(s.decision, "Approved");
  assert.equal(s.lateAfter, 1060);
  assert.equal(s.sunsetAt, null);
  assert.deepEqual(s.approvals, [1, 2]);
});

test("errors: a contract error code in an RPC message becomes a named ContractError", () => {
  const e = asContractError(new Error("HostError: Error(Contract, #7)\n\nEvent log ..."), "approve");
  assert.ok(e instanceof ContractError);
  assert.equal((e as ContractError).errorName, "AlreadyVoted");
  const other = new Error("socket hang up");
  assert.equal(asContractError(other, "approve"), other);
  assert.ok(xdr.ScVal.scvVoid());
});
