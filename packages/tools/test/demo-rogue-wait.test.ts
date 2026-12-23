/**
 * Guardian 2 of `npm run demo` (src/demo/rogue-guardian.ts) waits for the
 * second approval before it delivers. It waits no longer than the warrant
 * allows: once the ledger clock passes expires_at the contract takes no vote
 * and no delivery, so the process stops with an error instead of hanging for
 * the rest of its --wait (a judge's run on a slow computer, Dec 23).
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { rogueWaitStep } from "../src/demo/rogue.js";

const w = (o: Partial<{ decision: "Pending" | "Approved" | "Rejected"; delivered: number[]; expiresAt: number }> = {}) => ({ decision: "Pending" as const, delivered: [], expiresAt: 1_000, ...o });

test("guardian 2 waits while the warrant is pending and in its window, delivers once it is approved", () => {
  assert.equal(rogueWaitStep(7, w(), 2, 900, false), "wait");
  assert.equal(rogueWaitStep(7, w({ decision: "Approved" }), 2, 1_000, false), "approved");
  assert.equal(rogueWaitStep(7, w({ decision: "Approved", delivered: [2] }), 2, 5_000, true), "delivered");
});

test("guardian 2 stops waiting when the ledger clock passes expires_at, with an error that says so", () => {
  assert.throws(() => rogueWaitStep(7, w(), 2, 1_001, false), /warrant 7 expired at 1970-01-01 00:16:40 UTC \(ledger clock\)/);
  assert.throws(() => rogueWaitStep(7, w({ decision: "Approved", delivered: [1] }), 2, 1_001, false), /warrant 7 expired/, "approved, but too late to deliver");
});

test("guardian 2 stops on a rejection and at the end of its own --wait", () => {
  assert.throws(() => rogueWaitStep(7, w({ decision: "Rejected" }), 2, 900, false), /warrant 7 was rejected/);
  assert.throws(() => rogueWaitStep(7, w(), 2, 900, true), /warrant 7 was not approved within --wait/);
});
