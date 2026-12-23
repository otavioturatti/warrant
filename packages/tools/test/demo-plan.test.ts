/**
 * The plan of `npm run demo` (src/demo/plan.ts): the default run is short
 * (a judge waits a few minutes, with a countdown instead of a still screen)
 * and `--full` adds the extension and the on-chain proof challenge. A run
 * started again after its warrant expired opens another one (resumeChoice).
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { DEMO_PROFILE } from "../src/demo/profile.js";
import { FreshWarrantError, countdownLine, demoSteps, demoTiming, parseDemoOptions, resumeChoice, retryLine, type ChainWarrant } from "../src/demo/plan.js";
import { forgetWarrant, type DemoState } from "../src/demo/state.js";

test("options: --full is off by default and on with the flag; unknown options are refused", () => {
  assert.equal(parseDemoOptions([]).full, false);
  assert.equal(parseDemoOptions(["--full"]).full, true);
  assert.equal(parseDemoOptions(["--rogue", "label"]).rogue, "label");
  assert.equal(parseDemoOptions(["--rogue=label", "--full"]).full, true);
  assert.throws(() => parseDemoOptions(["--rogue", "nope"]), /--rogue must be one of/);
  assert.throws(() => parseDemoOptions(["--quick"]), /unknown option --quick/);
});

test("default timing: guardians keep 180 s to approve and deliver, the notice date follows, and the trail is LATE about 3 min after opening", () => {
  const t = demoTiming(false);
  assert.deepEqual(t, { expiresIn: 180, noticeIn: 185, extendBy: 0 });
  assert.ok(t.expiresIn >= 180, "a slow computer (two guardian processes, each checking the chain) still approves and delivers in time");
  assert.ok(t.expiresIn <= t.noticeIn, "approvals close no later than the notice date (contract rule: expires_at <= notice_at)");
  assert.ok(t.noticeIn >= DEMO_PROFILE.minNotice && t.noticeIn <= DEMO_PROFILE.maxNotice, "the notice lies in the profile's bounds");
  assert.ok(t.noticeIn + DEMO_PROFILE.grace <= 200, `LATE after ${t.noticeIn + DEMO_PROFILE.grace} s`);
});

test("full timing: 240 s to approve and deliver, room for the extension after a late delivery, and the extension moves the notice date later", () => {
  const t = demoTiming(true);
  assert.deepEqual(t, { expiresIn: 240, noticeIn: 290, extendBy: 45 });
  assert.ok(t.expiresIn >= 240);
  assert.ok(t.expiresIn < t.noticeIn);
  assert.ok(t.noticeIn - t.expiresIn >= 45, "a delivery at the last second still leaves time to open, ask for the extension and get two votes before the first notice date");
  assert.ok(t.extendBy >= 30 && t.extendBy <= DEMO_PROFILE.maxExtension);
  assert.ok(t.noticeIn + t.extendBy <= DEMO_PROFILE.maxNotice);
  assert.ok(t.noticeIn > demoTiming(false).noticeIn, "the extension is requested before the first notice date");
});

const W = (o: Partial<ChainWarrant> = {}): ChainWarrant => ({ decision: "Pending", delivered: [], expiresAt: 1_000, noticeAt: 1_005, ...o });

test("resume: no warrant yet, or a warrant still in its window, continues", () => {
  assert.deepEqual(resumeChoice({}, null, 5_000), { action: "continue" });
  assert.deepEqual(resumeChoice({ warrantId: 1 }, W(), 900), { action: "continue" });
  assert.deepEqual(resumeChoice({ warrantId: 1 }, W({ decision: "Approved", delivered: [2] }), 1_000), { action: "continue" }, "the expiry second itself still takes a delivery");
});

test("resume: a warrant that expired without the quorum of deliveries is reopened", () => {
  const pending = resumeChoice({ warrantId: 1 }, W(), 1_001);
  assert.equal(pending.action, "reopen");
  assert.match(pending.action === "reopen" ? pending.why : "", /warrant 1 expired/);
  assert.equal(resumeChoice({ warrantId: 1 }, W({ decision: "Approved", delivered: [1] }), 1_001).action, "reopen", "approved, one delivery: the authority cannot open it");
  assert.equal(resumeChoice({ warrantId: 1 }, W({ decision: "Rejected" }), 900).action, "reopen");
  assert.equal(resumeChoice({ warrantId: 1 }, null, 900).action, "reopen", "a saved warrant the chain does not show");
});

test("resume: a warrant whose quorum delivered goes on, also after its expiry", () => {
  assert.deepEqual(resumeChoice({ warrantId: 1 }, W({ decision: "Approved", delivered: [2, 1] }), 99_999), { action: "continue" });
  assert.deepEqual(resumeChoice({ warrantId: 1, full: true, extensionApplied: true }, W({ decision: "Approved", delivered: [1, 2] }), 99_999), { action: "continue" });
});

test("resume --full: a warrant whose first notice date passed before the extension is reopened (the extension can no longer be asked for)", () => {
  const w = W({ decision: "Approved", delivered: [1, 2] });
  assert.equal(resumeChoice({ warrantId: 1, full: true }, w, 1_005).action, "reopen");
  assert.deepEqual(resumeChoice({ warrantId: 1, full: true }, w, 1_004), { action: "continue" });
  assert.deepEqual(resumeChoice({ warrantId: 1 }, w, 1_005), { action: "continue" }, "the default run has no extension");
});

test("a reopened warrant forgets everything that depended on it, and keeps the rest of the demo", () => {
  const s: DemoState = {
    version: 1,
    rogue: "disguise",
    full: true,
    startedAt: "x",
    elapsedMs: 9,
    runs: 2,
    stepMs: { "1": 5 },
    transfers: [{ label: "t1", amount: "1", hash: "aa" }],
    txs: [{ step: 6, label: "warrant 1 opened", hash: "bb" }],
    contract: "C",
    keyReady: true,
    authorityRegistered: true,
    warrantId: 1,
    noticeAt: 5,
    expiresAt: 4,
    decided: true,
    opened: { amount: "1", senderBalance: "2", used: [1, 2], invalid: [] },
    extension: { previousNoticeAt: 5, newNoticeAt: 50, applied: false },
    challenge: { guardian: 1, slot: 0, valid: true, hash: "cc", instructions: 1 },
    lateFlagged: true,
    published: true,
    textsPublished: true,
    done: false,
  };
  const f = forgetWarrant(s);
  for (const k of ["warrantId", "noticeAt", "expiresAt", "decided", "opened", "extension", "challenge", "lateFlagged", "published", "textsPublished", "done"] as const) assert.equal(f[k], undefined, k);
  assert.deepEqual([f.contract, f.keyReady, f.authorityRegistered, f.full, f.transfers, f.txs, f.runs], [s.contract, true, true, true, s.transfers, s.txs, 2]);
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
  assert.equal(countdownLine(75, "the notice date plus 10 s of grace"), "  waiting for the notice date plus 10 s of grace: 1 min 15 s left (ledger clock)");
  assert.equal(countdownLine(9, "x"), "  waiting for x: 9 s left (ledger clock)");
  assert.equal(countdownLine(-3, "x"), "  waiting for x: 0 s left (ledger clock)");
});

test("after a failure the demo says what the next run does, and how to start over", () => {
  assert.equal(retryLine(new FreshWarrantError("warrant 1 expired"), false), "run npm run demo again: it opens a fresh warrant and goes on from there (npm run demo -- --fresh starts over from zero); npm run doctor checks the network");
  assert.equal(retryLine(new Error("network"), false), "run npm run demo again to continue from here (npm run demo -- --fresh starts over from zero); npm run doctor checks the network");
  assert.equal(retryLine(new FreshWarrantError("x"), true), "run npm run demo -- --full again: it opens a fresh warrant and goes on from there (npm run demo -- --fresh --full starts over from zero); npm run doctor checks the network");
});
