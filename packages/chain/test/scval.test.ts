import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";

import { xdr } from "@stellar/stellar-sdk";

import { ContractError, ERROR_NAMES, asContractError, bundleVal, native, scopeVal, toDeliveryItem, toExtensionRequest, toExtensionVotes, toExtensions, toScopeItem, toViolations, toWarrantStatus, structVal, symVal, u32Val, u64Val, vecVal, voidVal } from "../src/index.js";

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

test("scval: extension request, votes, applied extensions and BadProof violations decode", () => {
  const h = new Uint8Array(randomBytes(32));
  assert.equal(toExtensionRequest(native(voidVal())), null);
  const req = native(structVal({ new_notice_at: u64Val(1_800_003_600), order_hash: xdr.ScVal.scvBytes(Buffer.from(h)), requested_at: u64Val(1_800_000_000) }));
  assert.deepEqual(toExtensionRequest(req), { newNoticeAt: 1_800_003_600, orderHash: h, requestedAt: 1_800_000_000 });
  const vote = structVal({ guardian: u32Val(3), new_notice_at: u64Val(5), order_hash: xdr.ScVal.scvBytes(Buffer.from(h)) });
  // A build without redistribution records no generation: the vote is of generation 1.
  assert.deepEqual(toExtensionVotes(native(vecVal([vote]))), [{ guardian: 3, newNoticeAt: 5, orderHash: h, generation: 1 }]);
  const voteG2 = structVal({ guardian: u32Val(3), new_notice_at: u64Val(5), order_hash: xdr.ScVal.scvBytes(Buffer.from(h)), generation: u32Val(2) });
  assert.deepEqual(toExtensionVotes(native(vecVal([voteG2]))), [{ guardian: 3, newNoticeAt: 5, orderHash: h, generation: 2 }]);
  const ext = structVal({
    order_hash: xdr.ScVal.scvBytes(Buffer.from(h)),
    previous_notice_at: u64Val(4),
    new_notice_at: u64Val(5),
    approvers: vecVal([u32Val(1), u32Val(3)]),
    recorded_at: u64Val(3),
  });
  // A build without redistribution records no generation: the approvers are of generation 1.
  assert.deepEqual(toExtensions(native(vecVal([ext]))), [{ orderHash: h, previousNoticeAt: 4, newNoticeAt: 5, approvers: [1, 3], recordedAt: 3, generation: 1 }]);
  const extG2 = structVal({
    order_hash: xdr.ScVal.scvBytes(Buffer.from(h)),
    previous_notice_at: u64Val(4),
    new_notice_at: u64Val(5),
    approvers: vecVal([u32Val(1), u32Val(3)]),
    recorded_at: u64Val(3),
    generation: u32Val(2),
  });
  assert.equal(toExtensions(native(vecVal([extG2])))[0]!.generation, 2);
  const ev = structVal({ tx_hash: xdr.ScVal.scvBytes(Buffer.from(h)), event_index: u32Val(0) });
  const v = structVal({ guardian: u32Val(2), kind: vecVal([symVal("BadProof")]), event: ev, slot: u32Val(7), recorded_at: u64Val(9) });
  assert.equal(toViolations(native(vecVal([v])))[0]!.kind, "BadProof");
  assert.deepEqual([ERROR_NAMES[41], ERROR_NAMES[42], ERROR_NAMES[43]], ["ExtensionNotRequested", "NoSuchItem", "AlreadyChallenged"]);
});
