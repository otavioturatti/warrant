/**
 * npm run demo -- --offline (src/demo/offline.ts): replays a recorded run and
 * recomputes the verifier, the evidence check and the report from the
 * recorded public data, with no network.
 */

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync as mkdtempSyncFs, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { recordFixtures, replay } from "../src/demo/offline.js";
import { REPO_ROOT } from "../src/infra.js";
import { toJsonText } from "../src/snapshot.js";
import { approveWith, evidence, passNotice, publish, scenario } from "./helpers.js";

// Every temporary folder a test makes is removed when the file ends.
const made: string[] = [];
const mkdtempSync = (prefix: string): string => {
  const d = mkdtempSyncFs(prefix);
  made.push(d);
  return d;
};
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

async function fixtureDir(tamper = false): Promise<string> {
  const sc = await scenario();
  await approveWith(sc, "disguise");
  const ev = await evidence(sc);
  passNotice(sc);
  await publish(sc);
  const s = await sc.snapshot();
  if (tamper) s.warrants[0]!.scope!.salt = "00".repeat(32);
  const dir = mkdtempSync(join(tmpdir(), "warrant-fixture-"));
  writeFileSync(join(dir, "snapshot.json"), toJsonText(s));
  writeFileSync(join(dir, "evidence.json"), JSON.stringify(ev));
  const lines = [
    { t: 0, step: 0, text: "Warrant demo on the Stellar testnet" },
    { t: 10, step: 1, text: "[1/10] Accounts" },
    { t: 20, step: 1, text: "  created 3 account(s)" },
    { t: 30, step: 10, text: "[10/10] Independent check and report" },
  ];
  writeFileSync(join(dir, "run.json"), JSON.stringify({ startedAt: "2026-12-16T01:00:00Z", run: 1, totalMs: 600000, lines }));
  return dir;
}

test("the replay prints the recorded run, then recomputes everything offline: exit 0, report written", async () => {
  const dir = await fixtureDir();
  const outDir = mkdtempSync(join(tmpdir(), "warrant-offline-"));
  const out: string[] = [];
  const code = await replay({ fast: true, fixtures: dir, pinned: undefined, outDir, out: (l) => out.push(l) });
  const text = out.join("\n");
  assert.equal(code, 0, text);
  assert.match(text, /recorded run/i);
  assert.match(text, /no network/i);
  assert.match(text, /\[1\/10\] Accounts/);
  assert.match(text, /\[10\/10\]/);
  assert.match(text, /facts checked/);
  assert.match(text, /0 failed/);
  assert.match(text, /evidence .*ACCEPTED/i);
  assert.match(text, /10 min/);
  assert.ok(existsSync(join(outDir, "warrant-report-offline.html")));
});

test("a tampered recording is caught by the offline recomputation: exit 1", async () => {
  const dir = await fixtureDir(true);
  const out: string[] = [];
  const code = await replay({ fast: true, fixtures: dir, pinned: undefined, outDir: mkdtempSync(join(tmpdir(), "warrant-offline-")), out: (l) => out.push(l) });
  assert.equal(code, 1);
  assert.match(out.join("\n"), /FAIL/);
});

test("recording fixtures from a demo folder keeps only public files and no local path", async () => {
  const src = await fixtureDir();
  const demo = mkdtempSync(join(tmpdir(), "warrant-demo-"));
  mkdirSync(join(demo, "guardian-1"));
  writeFileSync(join(demo, "keys.json"), "{}");
  writeFileSync(join(demo, "snapshot.json"), readFileSync(join(src, "snapshot.json")));
  writeFileSync(join(demo, "evidence-warrant-1.json"), readFileSync(join(src, "evidence.json")));
  // elapsedMs also counts later runs that only showed the result again; run.json has the time of the runs that did the work.
  writeFileSync(join(demo, "state.json"), JSON.stringify({ warrantId: 1, elapsedMs: 1000, runs: 2, startedAt: "x" }));
  writeFileSync(join(demo, "run.json"), JSON.stringify({ startedAt: "x", run: 1, totalMs: 900, lines: [{ t: 0, step: 0, text: `state in ${demo}; more` }] }));
  const to = mkdtempSync(join(tmpdir(), "warrant-fixtures-"));
  const page = join(mkdtempSync(join(tmpdir(), "warrant-page-")), "index.html");
  recordFixtures(demo, to, page);
  const files = ["run.json", "snapshot.json", "evidence.json"].map((f) => join(to, f)).concat(page);
  for (const f of files) assert.ok(existsSync(f), f);
  for (const f of files) assert.ok(!readFileSync(f, "utf8").includes(demo), `${f} contains the local path`);
  assert.ok(!existsSync(join(to, "keys.json")));
  assert.equal(JSON.parse(readFileSync(join(to, "run.json"), "utf8")).totalMs, 900);
});

test("the replay names the report it writes relative to the working folder, and never overwrites a live demo's report", async () => {
  const dir = await fixtureDir();
  const out: string[] = [];
  const outDir = mkdtempSync(join(tmpdir(), "warrant-offline-"));
  await replay({ fast: true, fixtures: dir, pinned: undefined, outDir, out: (l) => out.push(l) });
  const line = out.find((l) => /audit report written/.test(l))!;
  assert.match(line, /warrant-report-offline\.html/);
  assert.ok(existsSync(join(outDir, "warrant-report-offline.html")));
  assert.ok(!existsSync(join(outDir, "warrant-report.html")));
});

test("docs/report/index.html is the report of the committed recording", { skip: !existsSync(join(REPO_ROOT, "fixtures/demo/snapshot.json")) }, async () => {
  const { renderReport } = await import("../src/report.js");
  const { parseSnapshot } = await import("../src/snapshot.js");
  const { pinnedBuilds } = await import("../src/facts.js");
  const { tokenPins } = await import("@warrant/chain");
  const s = parseSnapshot(readFileSync(join(REPO_ROOT, "fixtures/demo/snapshot.json"), "utf8"));
  assert.equal(readFileSync(join(REPO_ROOT, "docs/report/index.html"), "utf8"), renderReport(s, pinnedBuilds(), tokenPins(REPO_ROOT)));
});

test("the committed recording in fixtures/demo replays and checks clean", { skip: !existsSync(join(REPO_ROOT, "fixtures/demo/run.json")) }, async () => {
  const out: string[] = [];
  const code = await replay({ fast: true, outDir: mkdtempSync(join(tmpdir(), "warrant-offline-")), out: (l) => out.push(l) });
  assert.equal(code, 0, out.join("\n"));
});
