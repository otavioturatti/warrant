/**
 * npm run judge (src/judge.ts): which checks each mode runs, how the summary
 * reads, and the exit code. The steps are run by an injected runner, so these
 * tests never start the real demo, verifier or test suites.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { failureLines, formatSummary, judgeExitCode, judgeSteps, npmInvocation, parseJudgeArgs, runJudge, shownCommand, stepDetail, type JudgeStep, type StepResult } from "../src/judge.js";

const ids = (steps: JudgeStep[]) => steps.map((s) => s.id);

test("judge: the default mode runs only offline checks, and --live adds read-only network checks after them", () => {
  const offline = judgeSteps({ live: false, full: false });
  assert.deepEqual(ids(offline), ["demo-offline", "verify-recorded", "tests-core", "test-repo"]);
  assert.ok(offline.every((s) => s.network === "none"), "the default mode must need no network");

  const live = judgeSteps({ live: true, full: false });
  assert.deepEqual(ids(live), [...ids(offline), "verify-reference", "doctor", "check-mainnet"]);
  for (const s of live.slice(offline.length)) assert.notEqual(s.network, "none");

  const full = judgeSteps({ live: false, full: true });
  assert.deepEqual(ids(full), ["demo-offline", "verify-recorded", "npm-test", "test-repo", "typecheck"]);
});

test("judge: no step can sign, send or write a fixture (no --fix, no --record, no live demo)", () => {
  for (const s of judgeSteps({ live: true, full: true })) {
    const cmd = shownCommand(s);
    assert.doesNotMatch(cmd, /--fix|--record|--fresh|--full\b/, cmd);
    if (s.command.kind === "npm" && s.command.script === "demo") assert.ok(s.command.args.includes("--offline"), cmd);
  }
  const verifyRef = judgeSteps({ live: true, full: false }).find((s) => s.id === "verify-reference")!;
  assert.equal(shownCommand(verifyRef), "npm run verify -- --reference");
  const doctor = judgeSteps({ live: true, full: false }).find((s) => s.id === "doctor")!;
  assert.equal(shownCommand(doctor), "npm run doctor");
});

test("judge: every step says in one line what it proves", () => {
  for (const s of judgeSteps({ live: true, full: true })) {
    assert.ok(s.proves.length > 20 && !s.proves.includes("\n"), s.id);
    assert.ok(s.title.length > 0 && s.title.length <= 34, s.id);
  }
});

test("judge: the fast tests are named file by file, with no shell glob", () => {
  const core = judgeSteps({ live: false, full: false }).find((s) => s.id === "tests-core")!;
  assert.equal(core.command.kind, "node");
  if (core.command.kind !== "node") return;
  assert.ok(core.command.args.includes("--test"));
  const files = core.command.args.filter((a) => a.endsWith(".test.ts"));
  assert.ok(files.some((f) => f === "packages/core/test/threshold.test.ts"), files.join(" "));
  assert.ok(files.every((f) => !f.includes("*")));
});

test("judge: arguments", () => {
  assert.deepEqual(parseJudgeArgs([]), { live: false, full: false, verbose: false });
  assert.deepEqual(parseJudgeArgs(["--live", "--full", "--verbose"]), { live: true, full: true, verbose: true });
  assert.throws(() => parseJudgeArgs(["--fix"]), /unknown option --fix/);
});

test("judge: what each step measured, read from its own output", () => {
  const steps = [...judgeSteps({ live: true, full: true }), ...judgeSteps({ live: false, full: false })];
  const step = (id: string) => steps.find((s) => s.id === id)!;
  assert.equal(
    stepDetail(step("demo-offline"), "  32 facts checked: 30 ok, 2 warnings (misbehaviour ...), 0 failed\n  evidence package of warrant 1 checked against the recorded chain data: ACCEPTED\n"),
    "32 facts checked: 30 ok, 2 warnings, 0 failed; evidence ACCEPTED",
  );
  assert.equal(stepDetail(step("verify-recorded"), "  verdict: ACCEPTED (against the recorded snapshot)\n\n40 facts checked: 38 ok, 0 warnings (x), 0 failed\n"), "40 facts checked: 38 ok, 0 warnings, 0 failed; evidence ACCEPTED");
  assert.equal(stepDetail(step("verify-reference"), "9 facts checked: 8 ok, 0 warnings (x), 0 failed; 1 NOT checked (the SKIP lines)\n"), "9 facts checked: 8 ok, 0 warnings, 0 failed, 1 NOT checked");
  assert.equal(stepDetail(step("npm-test"), "# tests 726\n# pass 722\n# fail 0\n# skipped 4\n"), "726 tests: 722 passed, 4 skipped, 0 failed");
  assert.equal(stepDetail(step("tests-core"), "\u2139 tests 149\n\u2139 pass 149\n\u2139 fail 0\n\u2139 skipped 0\n"), "149 tests: 149 passed, 0 skipped, 0 failed");
  assert.equal(stepDetail(step("doctor"), "Warrant doctor\n  ok   Node 22\n  ok   testnet RPC healthy\n  WARN reference: 3 days left\n"), "2 ok, 1 warning, 0 failed");
  assert.equal(stepDetail(step("tests-core"), "garbage"), undefined);
});

const fakeSteps = (): JudgeStep[] => [
  { id: "a", title: "First check", proves: "the first thing holds, for a test", command: { kind: "npm", script: "demo", args: ["--offline"] }, network: "none", timeoutMs: 1000 },
  { id: "b", title: "Second check", proves: "the second thing holds, for a test", command: { kind: "node", args: ["--test", "x.test.ts"], shown: "node --test x.test.ts" }, network: "none", timeoutMs: 1000 },
];

const result = (step: JudgeStep, status: StepResult["status"], ms: number, detail?: string, code: number | null = status === "passed" ? 0 : 1): StepResult => ({ step, status, code, ms, logTail: [], ...(detail ? { detail } : {}) });

test("judge: the summary names each check, what it proves, passed or failed, and its time", () => {
  const [a, b] = fakeSteps() as [JudgeStep, JudgeStep];
  const lines = formatSummary([result(a, "passed", 4_560, "32 facts checked"), result(b, "failed", 61_000, undefined, 3)], { live: false, full: false, totalMs: 65_560 });
  const text = lines.join("\n");
  assert.match(text, /PASSED\s+4\.6 s\s+First check/);
  assert.match(text, /FAILED\s+1 min 01 s\s+Second check/);
  assert.match(text, /proves: the first thing holds, for a test/);
  assert.match(text, /got: {2}32 facts checked/);
  assert.match(text, /got: {2}exit code 3/);
  assert.match(text, /1 of 2 checks FAILED/);
  assert.match(text, /no network/);
  assert.match(text, /npm run judge -- --live/, "the default mode says what it left out");
  assert.doesNotMatch(text, /\u2014|\u2013/, "no dashes");
});

test("judge: all passed reads as such, and --live says it read the network and signed nothing", () => {
  const [a, b] = fakeSteps() as [JudgeStep, JudgeStep];
  const text = formatSummary([result(a, "passed", 100), result(b, "passed", 200)], { live: true, full: false, totalMs: 300 }).join("\n");
  assert.match(text, /All 2 checks passed in 0\.3 s/);
  assert.match(text, /signed nothing/);
});

test("judge: exit code 0 only when every step passed", () => {
  const [a, b] = fakeSteps() as [JudgeStep, JudgeStep];
  assert.equal(judgeExitCode([result(a, "passed", 1), result(b, "passed", 1)]), 0);
  assert.equal(judgeExitCode([result(a, "passed", 1), result(b, "failed", 1)]), 1);
  assert.equal(judgeExitCode([]), 1, "a run that checked nothing is not a success");
});

test("judge: runJudge runs every step in order, keeps going after a failure, and returns 1", async () => {
  const ran: string[] = [];
  const out: string[] = [];
  let clock = 0;
  const code = await runJudge(
    { live: false, full: false, verbose: false },
    {
      steps: fakeSteps(),
      run: async (s) => {
        ran.push(s.id);
        clock += 1500;
        return s.id === "a" ? { code: 2, output: "line 1\nboom: the replay failed\n" } : { code: 0, output: "fine\n" };
      },
      now: () => clock,
      out: (l) => out.push(l),
    },
  );
  assert.equal(code, 1);
  assert.deepEqual(ran, ["a", "b"]);
  const text = out.join("\n");
  assert.match(text, /boom: the replay failed/, "the tail of a failed step is shown");
  assert.match(text, /FAILED\s+1\.5 s\s+First check/);
  assert.match(text, /PASSED\s+1\.5 s\s+Second check/);
});

test("judge: runJudge returns 0 when every step passes, a step that cannot start is a failure, and the output folder is kept only after a failure", async () => {
  const ok = await runJudge({ live: false, full: false, verbose: false }, { steps: fakeSteps(), run: async () => ({ code: 0, output: "" }), now: () => 0, out: () => {} });
  assert.equal(ok, 0);
  const out: string[] = [];
  const bad = await runJudge(
    { live: false, full: false, verbose: false },
    {
      steps: fakeSteps(),
      run: async (s) => {
        if (s.id === "b") throw new Error("spawn npm ENOENT");
        return { code: 0, output: "" };
      },
      now: () => 0,
      out: (l) => out.push(l),
    },
  );
  assert.equal(bad, 1);
  assert.match(out.join("\n"), /spawn npm ENOENT/);

  // the output folder is removed when every check passed, and kept and named when one failed
  const run = (failing: string | undefined) => async (s: JudgeStep) => ({ code: s.id === failing ? 1 : 0, output: "out\n" });
  for (const failing of [undefined, "b"]) {
    const removed: string[] = [];
    const lines: string[] = [];
    const code = await runJudge(
      { live: false, full: false, verbose: false },
      { steps: fakeSteps(), run: run(failing), now: () => 0, out: (l) => lines.push(l), saveLog: () => "/tmp/warrant-judge-x", removeLogs: (dir) => removed.push(dir) },
    );
    const text = lines.join("\n");
    if (failing === undefined) {
      assert.equal(code, 0);
      assert.deepEqual(removed, ["/tmp/warrant-judge-x"], "a passing run leaves nothing in the temp directory");
      assert.doesNotMatch(text, /warrant-judge-x/);
    } else {
      assert.equal(code, 1);
      assert.deepEqual(removed, [], "a failing run keeps its output");
      assert.match(text, /Full output of each check, kept: \/tmp\/warrant-judge-x/);
    }
  }
});

test("judge: npm is started without a shell through npm's own script when known, else npm.cmd on Windows", () => {
  const viaNode = npmInvocation("linux", { npm_execpath: "/usr/lib/node_modules/npm/bin/npm-cli.js" }, "/usr/bin/node");
  assert.deepEqual(viaNode, { command: "/usr/bin/node", prefix: ["/usr/lib/node_modules/npm/bin/npm-cli.js"], shell: false });
  assert.deepEqual(npmInvocation("win32", {}, "C:\\node.exe"), { command: "npm.cmd", prefix: [], shell: true });
  assert.deepEqual(npmInvocation("darwin", {}, "/usr/local/bin/node"), { command: "npm", prefix: [], shell: false });
  assert.deepEqual(npmInvocation("linux", { npm_execpath: "/usr/lib/node_modules/pnpm/bin/pnpm.cjs" }, "/usr/bin/node"), { command: "npm", prefix: [], shell: false }, "another package manager's script is not npm");
});

test("judge: a failed test run shows which tests failed and why, not only its last lines", () => {
  const tap = ["ok 1 - fine", "not ok 2 - the README states the count", "  ---", "  duration_ms: 1", "  failureType: 'testCodeFailure'", "  error: |-", "    README.md must say that npm test runs 706 tests", "  ...", "1..2", "# fail 1"].join("\n");
  assert.deepEqual(failureLines(tap), ["not ok 2 - the README states the count", "  README.md must say that npm test runs 706 tests"]);
  const plainOut = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join("\n");
  assert.deepEqual(failureLines(plainOut), Array.from({ length: 15 }, (_, i) => `line ${i + 16}`));
});
