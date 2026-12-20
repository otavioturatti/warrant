/**
 * One count of facts: the offline replay of the demo, npm run report and
 * npm run verify check the same lines for the same instance, the pinned-build
 * check included, and the demo prints what npm run verify would print.
 */

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { replay } from "../src/demo/offline.js";
import { factLines, pinnedBuilds } from "../src/facts.js";
import { REPO_ROOT } from "../src/infra.js";
import { runReport } from "../src/report-cli.js";
import { parseSnapshot } from "../src/snapshot.js";
import { tally } from "../src/ui.js";
import { parseVerifyArgs, runVerify, type VerifyDeps } from "../src/verify.js";

const SNAP = join(REPO_ROOT, "fixtures", "demo", "snapshot.json");
const PAGE = join(REPO_ROOT, "docs", "report", "index.html");
const plain = (l: string) => l.replace(/\x1b\[[0-9;]*m/g, "");

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "warrant-facts-"));
  dirs.push(d);
  return d;
};
after(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

const deps = (out: string[]): VerifyDeps => ({
  out: (l) => out.push(plain(l)),
  root: REPO_ROOT,
  env: {},
  reader: () => {
    throw new Error("no network in this test");
  },
  sleep: async () => undefined,
});

function factsIn(lines: string[]): number {
  const l = lines.filter((x) => /\d+ facts checked/.test(x)).pop();
  assert.ok(l, lines.join("\n"));
  return Number(/(\d+) facts checked/.exec(l)![1]);
}

test("the pinned builds come from deployments/warrant-wasm.json, and none outside a checkout", () => {
  const pins = pinnedBuilds();
  assert.ok(pins.some((p) => p.sha256 === "a165917f1c39594b6aa1a4d1b2fbd260b37e1bc09d4dbb7babd01101fde5306e" && p.name === "warrant-phase4"));
  assert.deepEqual(pinnedBuilds(tmp()), []);
});

test("the offline replay, the report page, npm run report and npm run verify count the same facts for the recording", { skip: !existsSync(SNAP) }, async () => {
  const s = parseSnapshot(readFileSync(SNAP, "utf8"), "snapshot.json");
  const lines = factLines(s, pinnedBuilds());
  const t = tally(lines);
  const expected = t.ok + t.warn + t.fail;
  assert.ok(lines.some((l) => /a pinned build of deployments\/warrant-wasm\.json/.test(l.text)), "the facts include the pinned-build check");

  const verifyOut: string[] = [];
  assert.equal(await runVerify(parseVerifyArgs(["--snapshot", SNAP]), deps(verifyOut)), 0);
  assert.equal(factsIn(verifyOut), expected, "npm run verify -- --snapshot");

  const replayOut: string[] = [];
  assert.equal(await replay({ fast: true, outDir: tmp(), out: (l) => replayOut.push(plain(l)) }), 0);
  const recomputed = replayOut.slice(replayOut.findIndex((l) => /Recomputed here/.test(l)));
  assert.equal(factsIn(recomputed), expected, "npm run demo -- --offline");
  // The recording keeps what the demo printed then; when that count differs, the replay says why.
  const recorded = replayOut.map((l) => /recomputed (\d+) facts/.exec(l)).find(Boolean);
  if (recorded && Number(recorded[1]) !== expected) {
    assert.ok(recomputed.some((l) => l.includes(`the recorded run counted ${recorded[1]} facts`)), recomputed.join("\n"));
  }

  const page = /<strong>(\d+) facts checked<\/strong>/.exec(readFileSync(PAGE, "utf8"));
  assert.equal(Number(page?.[1]), expected, "docs/report/index.html");

  const out = join(tmp(), "r.html");
  assert.equal(await runReport(["--snapshot", SNAP, "--out", out], deps([])), 0);
  assert.equal(Number(/<strong>(\d+) facts checked<\/strong>/.exec(readFileSync(out, "utf8"))?.[1]), expected, "npm run report");
});

test("the live demo counts its facts with the same function as the replay", () => {
  const src = readFileSync(join(REPO_ROOT, "packages", "tools", "src", "demo", "main.ts"), "utf8");
  const step = src.slice(src.indexOf("async function stepVerify"), src.indexOf("// ---------------------------------------------------------------- main"));
  assert.match(step, /factLines\(snap, pinnedBuilds\(\)\)/);
  assert.match(step, /renderReport\(snap, pinnedBuilds\(\), tokenPins\(REPO_ROOT\)\)/);
  // The evidence package is judged with the token's pins too (verification of Dec 20, N1).
  assert.match(step, /evidenceChecks\(snap, [^\n]*, tokenPins\(REPO_ROOT\)\)/);
  assert.doesNotMatch(step, /setupChecks\(/);
});
