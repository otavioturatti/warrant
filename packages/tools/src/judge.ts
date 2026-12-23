/**
 * npm run judge: one command that runs the checks a judge would run by hand
 * and prints a short summary of what was checked and what passed.
 *
 *   npm run judge                    no network, under a minute: the recorded demo replayed
 *                                    (npm run demo -- --offline --fast), npm run verify on the
 *                                    recorded snapshot and evidence package, the core tests
 *                                    and the repository checks (npm run test:repo)
 *   npm run judge -- --live          also the read-only network checks: npm run verify -- --reference,
 *                                    npm run doctor (without --fix) and npm run check-mainnet
 *   npm run judge -- --full          the whole npm test instead of the core tests, and npm run typecheck
 *   npm run judge -- --verbose       print every step's own output as it runs
 *
 * Nothing here signs or sends a transaction or reads a key: every step is a
 * command the README already documents, run in its read-only form. The
 * recorded demo writes its report into .warrant-demo/ as it always does; the
 * full output of each step goes to a fresh folder in the system's temp
 * directory, deleted when every step passed and kept (its path printed) when
 * one failed. Exit code 0 only when every step passed, 1 otherwise, 2 on bad
 * usage. Runs on Windows, macOS and Linux with Node 22.12 or newer.
 */

import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

import { REPO_ROOT } from "./infra.js";
import { bold, dim, duration, green, red, type Sink } from "./ui.js";

export interface JudgeOptions {
  live: boolean;
  full: boolean;
  verbose: boolean;
}

export type JudgeCommand = { kind: "npm"; script: string; args: string[] } | { kind: "node"; args: string[]; shown: string };

export interface JudgeStep {
  id: string;
  title: string;
  /** What a pass shows, in one line. */
  proves: string;
  command: JudgeCommand;
  /** What the step reads: nothing, the testnet, or the public mainnet RPC (always read-only). */
  network: "none" | "testnet" | "mainnet";
  timeoutMs: number;
}

export interface StepResult {
  step: JudgeStep;
  status: "passed" | "failed";
  /** The exit code, or null when the step could not start or was stopped. */
  code: number | null;
  ms: number;
  detail?: string;
  /** The last lines of a failed step's output. */
  logTail: string[];
}

export interface JudgeDeps {
  steps?: JudgeStep[];
  run: (step: JudgeStep) => Promise<{ code: number | null; output: string }>;
  now: () => number;
  out: Sink;
  /** Keeps a step's whole output; returns where. */
  saveLog?: (step: JudgeStep, output: string) => string | undefined;
  /** Deletes the folder saveLog wrote, called only when every step passed. */
  removeLogs?: (dir: string) => void;
}

export function parseJudgeArgs(argv: string[]): JudgeOptions {
  const o: JudgeOptions = { live: false, full: false, verbose: false };
  for (const a of argv) {
    if (a === "--live") o.live = true;
    else if (a === "--full") o.full = true;
    else if (a === "--verbose") o.verbose = true;
    else throw new Error(`unknown option ${a} (npm run judge -- --help)`);
  }
  return o;
}

const MIN = 60_000;
const npmStep = (script: string, args: string[] = []): JudgeCommand => ({ kind: "npm", script, args });

/** The test files of the fast suites, one by one (no shell glob, so it runs the same on every system). */
function coreTestFiles(root: string): string[] {
  const dirs = ["packages/core/test", "packages/chain/test", "examples/sealed-records/test"];
  return dirs.flatMap((d) =>
    readdirSync(join(root, d))
      .filter((f) => f.endsWith(".test.ts"))
      .sort()
      .map((f) => `${d}/${f}`),
  );
}

export function judgeSteps(o: Pick<JudgeOptions, "live" | "full">, root = REPO_ROOT): JudgeStep[] {
  const steps: JudgeStep[] = [
    {
      id: "demo-offline",
      title: "Recorded demo, offline",
      proves: "the recorded Dec 20 testnet run replays and every verifier check is recomputed here from its public data",
      command: npmStep("demo", ["--offline", "--fast"]),
      network: "none",
      timeoutMs: 5 * MIN,
    },
    {
      id: "verify-recorded",
      title: "Verifier on the recorded data",
      proves: "npm run verify, a separate code path, checks the recorded instance and accepts the authority's evidence package",
      command: npmStep("verify", ["--snapshot", "fixtures/demo/snapshot.json", "--evidence", "fixtures/demo/evidence.json"]),
      network: "none",
      timeoutMs: 5 * MIN,
    },
  ];
  if (o.full) {
    steps.push({
      id: "npm-test",
      title: "All unit tests (npm test)",
      proves: "threshold core, chain client, guardian command, judge tools, the page and the example, with no network",
      command: npmStep("test"),
      network: "none",
      timeoutMs: 20 * MIN,
    });
  } else {
    const files = coreTestFiles(root);
    steps.push({
      id: "tests-core",
      title: "Core tests (threshold, chain)",
      proves: "two shares open exactly what the SDK's auditTransfer opens, one share opens nothing, one opening covers one event",
      command: { kind: "node", args: ["--import", "tsx", "--import", "./test/setup/keystore-off.ts", "--test", ...files], shown: "node --test packages/core/test packages/chain/test examples/sealed-records/test" },
      network: "none",
      timeoutMs: 10 * MIN,
    });
  }
  steps.push({
    id: "test-repo",
    title: "Repository checks",
    proves: "the README's claims and counts, the SEP draft and the shared vectors agree with the code and the contract",
    command: npmStep("test:repo"),
    network: "none",
    timeoutMs: 10 * MIN,
  });
  if (o.full) {
    steps.push({
      id: "typecheck",
      title: "Type check",
      proves: "every package, example, test folder and the page compile under strict TypeScript",
      command: npmStep("typecheck"),
      network: "none",
      timeoutMs: 10 * MIN,
    });
  }
  if (o.live) {
    steps.push(
      {
        id: "verify-reference",
        title: "Reference instance, live",
        proves: "the instance of the three real guardians, recomputed from the testnet RPC: key creation, registry key, every warrant",
        command: npmStep("verify", ["--reference"]),
        network: "testnet",
        timeoutMs: 5 * MIN,
      },
      {
        id: "doctor",
        title: "Testnet health (doctor)",
        proves: "Node, the testnet RPC, Friendbot, our verifier and the time to live of the contracts the demo uses, read-only",
        command: npmStep("doctor"),
        network: "testnet",
        timeoutMs: 5 * MIN,
      },
      {
        id: "check-mainnet",
        title: "Remura's mainnet pilot",
        proves: "Remura's mainnet token, registry and verifier run the same wasm bytes as our testnet stack (read, simulate, sign nothing)",
        command: npmStep("check-mainnet"),
        network: "mainnet",
        timeoutMs: 5 * MIN,
      },
    );
  }
  return steps;
}

export function shownCommand(s: JudgeStep): string {
  if (s.command.kind === "node") return s.command.shown;
  const script = s.command.script === "test" ? "npm test" : `npm run ${s.command.script}`;
  return s.command.args.length ? `${script} -- ${s.command.args.join(" ")}` : script;
}

// ---------------------------------------------------------------- what a step measured

const plain = (text: string): string => text.replace(/\x1b\[[0-9;]*m/g, "");

function factsLine(text: string): string | undefined {
  const m = /(\d+) facts checked: (\d+) ok, (\d+) warnings?.*?, (\d+) failed(?:; (\d+) NOT checked)?/.exec(text);
  if (!m) return undefined;
  return `${m[1]} facts checked: ${m[2]} ok, ${m[3]} warnings, ${m[4]} failed${m[5] ? `, ${m[5]} NOT checked` : ""}`;
}

function testsLine(text: string): string | undefined {
  const n = (name: string) => new RegExp(`^(?:#|\\u2139) ${name} (\\d+)`, "m").exec(text)?.[1];
  const tests = n("tests");
  if (tests === undefined) return undefined;
  return `${tests} tests: ${n("pass") ?? "?"} passed, ${n("skipped") ?? "0"} skipped, ${n("fail") ?? "?"} failed`;
}

function marksLine(text: string): string | undefined {
  const count = (mark: string) => (text.match(new RegExp(`^\\s+${mark}\\s`, "gm")) ?? []).length;
  const ok = count("ok");
  const warn = count("WARN");
  const fail = count("FAIL");
  if (ok + warn + fail === 0) return undefined;
  return `${ok} ok, ${warn} warning${warn === 1 ? "" : "s"}, ${fail} failed`;
}

/** One line of what the step measured, read from its own summary lines; undefined when there is none. */
export function stepDetail(s: JudgeStep, output: string): string | undefined {
  const text = plain(output);
  switch (s.id) {
    case "demo-offline":
    case "verify-recorded":
    case "verify-reference": {
      const facts = factsLine(text);
      const verdict = /evidence package of warrant \d+ checked against the recorded chain data: (\w+)/.exec(text)?.[1] ?? /verdict: (ACCEPTED|PENDING|REJECTED)/.exec(text)?.[1];
      if (!facts) return verdict ? `evidence ${verdict}` : undefined;
      return verdict ? `${facts}; evidence ${verdict}` : facts;
    }
    case "tests-core":
    case "npm-test":
    case "test-repo":
      return testsLine(text);
    case "doctor":
    case "check-mainnet":
      return marksLine(text);
    default:
      return undefined;
  }
}

// ---------------------------------------------------------------- summary

export function formatTime(ms: number): string {
  return ms < MIN ? `${(ms / 1000).toFixed(1)} s` : duration(ms);
}

export function judgeExitCode(results: StepResult[]): number {
  return results.length > 0 && results.every((r) => r.status === "passed") ? 0 : 1;
}

export function formatSummary(results: StepResult[], o: { live: boolean; full: boolean; totalMs: number; logDir?: string }): string[] {
  const lines: string[] = ["", bold("Warrant judge: summary"), ""];
  lines.push(`  ${"Result".padEnd(6)}  ${"Time".padStart(10)}  Check (command)`);
  for (const r of results) {
    const status = r.status === "passed" ? green("PASSED") : red("FAILED");
    lines.push(`  ${status}  ${formatTime(r.ms).padStart(10)}  ${bold(r.step.title)} (${shownCommand(r.step)})`);
    const pad = " ".repeat(22);
    lines.push(`${pad}proves: ${r.step.proves}`);
    const got = [r.detail, r.status === "failed" ? (r.code === null ? "did not finish (could not start, or stopped)" : `exit code ${r.code}`) : undefined].filter(Boolean).join("; ");
    if (got) lines.push(`${pad}got:  ${got}`);
  }
  lines.push("");
  const failed = results.filter((r) => r.status === "failed").length;
  lines.push(
    failed === 0 && results.length > 0
      ? green(`All ${results.length} checks passed in ${formatTime(o.totalMs)}.`)
      : red(`${failed} of ${results.length} checks FAILED (${results.filter((r) => r.status === "failed").map((r) => r.step.title).join(", ")}); total ${formatTime(o.totalMs)}.`),
  );
  if (o.logDir) lines.push(dim(`Full output of each check, kept: ${o.logDir}`));
  if (o.live) lines.push("The network checks only read the testnet RPC, Friendbot's status and the public mainnet RPC and Horizon: signed nothing, sent nothing.");
  else lines.push("Used no network: signed nothing, sent nothing. The recorded data is checked for internal consistency only: npm run judge -- --live also compares the reference instance with the testnet (read-only).");
  if (!o.full) lines.push(dim("npm run judge -- --full runs the whole npm test and the type check instead of the core tests (a few minutes)."));
  lines.push(dim("Not run here: a fresh demo on the testnet (npm run demo, about 6 minutes, signs testnet transactions) and the Rust contract tests (cargo test --release, needs Rust)."));
  return lines;
}

// ---------------------------------------------------------------- run

const TAIL = 15;

/** What to show of a failed step: the failing tests and their first error line when it ran node --test, else its last lines. */
export function failureLines(output: string): string[] {
  const lines = plain(output).trimEnd().split("\n");
  const picked: string[] = [];
  for (const [i, l] of lines.entries()) {
    if (!/^\s*not ok \d+ - /.test(l) || /# (SKIP|TODO)/.test(l)) continue;
    picked.push(l.trim());
    for (let j = i + 1; j < Math.min(lines.length, i + 12); j += 1) {
      const m = /^\s*error: (.*)$/.exec(lines[j]!);
      if (!m) continue;
      const msg = m[1] === "|-" || m[1] === "|" ? lines[j + 1]?.trim() : m[1];
      if (msg) picked.push(`  ${msg}`);
      break;
    }
  }
  return picked.length ? picked.slice(0, TAIL) : lines.slice(-TAIL);
}

export async function runJudge(o: JudgeOptions, d: JudgeDeps): Promise<number> {
  const steps = d.steps ?? judgeSteps(o);
  const start = d.now();
  d.out(bold("Warrant judge") + dim(o.live ? " (offline checks, then read-only network checks; signs nothing)" : " (no network; signs nothing)"));
  const results: StepResult[] = [];
  let logDir: string | undefined;
  for (const [i, step] of steps.entries()) {
    d.out("");
    d.out(`[${i + 1}/${steps.length}] ${bold(step.title)}: ${shownCommand(step)}`);
    const t0 = d.now();
    let code: number | null;
    let output: string;
    try {
      ({ code, output } = await d.run(step));
    } catch (err) {
      code = null;
      output = `could not run: ${err instanceof Error ? err.message : String(err)}\n`;
    }
    const ms = d.now() - t0;
    const status = code === 0 ? "passed" : "failed";
    const detail = stepDetail(step, output);
    const tail = status === "failed" ? failureLines(output) : [];
    const saved = d.saveLog?.(step, output);
    if (saved) logDir = saved;
    results.push({ step, status, code, ms, logTail: tail, ...(detail ? { detail } : {}) });
    if (status === "passed") d.out(`      ${green("passed")} in ${formatTime(ms)}${detail ? `: ${detail}` : ""}`);
    else {
      d.out(`      ${red("FAILED")} in ${formatTime(ms)}${code === null ? "" : ` (exit code ${code})`}; what failed:`);
      for (const l of tail) d.out(`        ${l}`);
    }
  }
  if (logDir && d.removeLogs && judgeExitCode(results) === 0) {
    try {
      d.removeLogs(logDir);
      logDir = undefined;
    } catch {
      // could not delete it: keep naming it
    }
  }
  for (const l of formatSummary(results, { live: o.live, full: o.full, totalMs: d.now() - start, ...(logDir ? { logDir } : {}) })) d.out(l);
  return judgeExitCode(results);
}

/**
 * How to start npm without a shell: through npm's own script with this Node
 * when npm started us (npm_execpath), so no npm.cmd is involved on Windows.
 * Without it (the file run directly), npm.cmd on Windows, which Node can only
 * start through a shell; the arguments are this file's own, never user input.
 */
export function npmInvocation(platform: NodeJS.Platform, env: Record<string, string | undefined>, execPath: string): { command: string; prefix: string[]; shell: boolean } {
  const cli = env.npm_execpath;
  if (cli && /^npm-cli\.(c|m)?js$/.test(basename(cli))) return { command: execPath, prefix: [cli], shell: false };
  return platform === "win32" ? { command: "npm.cmd", prefix: [], shell: true } : { command: "npm", prefix: [], shell: false };
}

function liveRun(verbose: boolean): (step: JudgeStep) => Promise<{ code: number | null; output: string }> {
  return (step) =>
    new Promise((resolve, reject) => {
      let command: string;
      let args: string[];
      let shell = false;
      if (step.command.kind === "npm") {
        const inv = npmInvocation(process.platform, process.env, process.execPath);
        command = inv.command;
        shell = inv.shell;
        args = [...inv.prefix, "run", "--silent", step.command.script, ...(step.command.args.length ? ["--", ...step.command.args] : [])];
      } else {
        command = process.execPath;
        args = step.command.args;
      }
      const child = spawn(command, args, { cwd: REPO_ROOT, env: { ...process.env, NO_COLOR: "1" }, stdio: ["ignore", "pipe", "pipe"], shell, timeout: step.timeoutMs, windowsHide: true });
      const chunks: Buffer[] = [];
      const take = (b: Buffer) => {
        chunks.push(b);
        if (verbose) process.stdout.write(b);
      };
      child.stdout.on("data", take);
      child.stderr.on("data", take);
      child.on("error", reject);
      child.on("close", (code) => resolve({ code, output: Buffer.concat(chunks).toString("utf8") }));
    });
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(`${readFileSync(new URL(import.meta.url), "utf8").split("*/")[0]!.replace(/^\/\*\*?|^ \* ?/gm, "")}\n`);
    return;
  }
  let o: JudgeOptions;
  try {
    o = parseJudgeArgs(argv);
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 2;
    return;
  }
  let dir: string | undefined;
  process.exitCode = await runJudge(o, {
    run: liveRun(o.verbose),
    now: () => Date.now(),
    out: (l) => process.stdout.write(`${l}\n`),
    saveLog: (step, output) => {
      dir ??= mkdtempSync(join(tmpdir(), "warrant-judge-"));
      writeFileSync(join(dir, `${step.id}.log`), output);
      return dir;
    },
    removeLogs: (logDir) => rmSync(logDir, { recursive: true, force: true }),
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    process.stderr.write(`error: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  });
}
