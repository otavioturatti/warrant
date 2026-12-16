/**
 * The plan of `npm run demo` (src/demo/plan.ts): the default run is short
 * (a judge waits at most 5 minutes, with a countdown instead of a still
 * screen) and `--full` adds the extension and the on-chain proof challenge.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { DEMO_PROFILE } from "../src/demo/profile.js";
import { countdownLine, demoSteps, demoTiming, parseDemoOptions } from "../src/demo/plan.js";

test("options: --full is off by default and on with the flag; unknown options are refused", () => {
  assert.equal(parseDemoOptions([]).full, false);
  assert.equal(parseDemoOptions(["--full"]).full, true);
  assert.equal(parseDemoOptions(["--rogue", "label"]).rogue, "label");
  assert.equal(parseDemoOptions(["--rogue=label", "--full"]).full, true);
  assert.throws(() => parseDemoOptions(["--rogue", "nope"]), /--rogue must be one of/);
  assert.throws(() => parseDemoOptions(["--quick"]), /unknown option --quick/);
});

test("default timing: the trail can be flagged LATE about a minute and a half after the warrant opens", () => {
  const t = demoTiming(false);
  assert.ok(t.expiresIn < t.noticeIn, "approvals close before the notice date (contract rule)");
  assert.ok(t.expiresIn >= 60, "guardians keep at least a minute to approve and deliver");
  assert.ok(t.noticeIn >= DEMO_PROFILE.minNotice, "the notice respects the instance's minimum");
  assert.ok(t.noticeIn + DEMO_PROFILE.grace <= 95, `LATE after ${t.noticeIn + DEMO_PROFILE.grace} s`);
  assert.equal(t.extendBy, 0);
});

test("full timing: room for an extension before the first notice date, and the extension moves it later", () => {
  const t = demoTiming(true);
  assert.ok(t.expiresIn < t.noticeIn);
  assert.ok(t.extendBy >= 30);
  assert.ok(t.noticeIn - t.expiresIn >= 0);
  assert.ok(t.noticeIn > demoTiming(false).noticeIn, "the extension is requested before the first notice date");
});

test("steps: 10 by default; --full adds the extension and the on-chain proof challenge", () => {
  const plain = demoSteps(false);
  const full = demoSteps(true);
  assert.equal(plain.length, 10);
  assert.equal(full.length, 12);
  assert.ok(!plain.some((s) => /extension|challenge/i.test(s.title)));
  const ext = full.findIndex((s) => s.key === "extension");
  const open = full.findIndex((s) => s.key === "open");
  const notice = full.findIndex((s) => s.key === "notice");
  const challenge = full.findIndex((s) => s.key === "challenge");
  assert.ok(open < ext && ext < notice && notice < challenge, full.map((s) => s.key).join(","));
  assert.equal(full.at(-1)!.key, "verify");
  assert.match(full[challenge]!.title, /challenge_item/);
});

test("the countdown says how long is left, in minutes and seconds, and what it waits for", () => {
  assert.equal(countdownLine(75, "the notice date plus 15 s of grace"), "  waiting for the notice date plus 15 s of grace: 1 min 15 s left (ledger clock)");
  assert.equal(countdownLine(9, "x"), "  waiting for x: 9 s left (ledger clock)");
  assert.equal(countdownLine(-3, "x"), "  waiting for x: 0 s left (ledger clock)");
});
