/**
 * npm run demo -- --offline: for a judge without internet or without
 * Friendbot. Prints a recorded run of `npm run demo` (fixtures/demo/run.json;
 * its links still point at the real testnet transactions), then recomputes,
 * on this machine and with no network, everything the verifier checks from
 * the recorded public data (fixtures/demo/snapshot.json), the authority's
 * evidence package (evidence.json), and writes the audit report.
 *
 * `npm run demo -- --record` copies a finished demo folder into
 * fixtures/demo: public files only, local paths removed.
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

import { tokenPins } from "@warrant/chain";

import { evidenceChecks, type Evidence, type Pinned } from "../checks.js";
import { factLines, pinnedBuilds } from "../facts.js";
import { REPO_ROOT, demoDir } from "../infra.js";
import { renderReport } from "../report.js";
import { parseSnapshot } from "../snapshot.js";
import { bold, checkLine, dim, duration, green, red, tally, yellow, type Sink } from "../ui.js";
import type { DemoState, RunLine } from "./state.js";

export const FIXTURES = join(REPO_ROOT, "fixtures", "demo");

interface RunFile {
  startedAt: string;
  runs?: number;
  totalMs?: number;
  lines: RunLine[];
}

export interface ReplayOptions {
  fast: boolean;
  fixtures?: string;
  /** The pinned builds the recorded instance must run (default: this checkout's, facts.ts); undefined for none. */
  pinned?: readonly Pinned[];
  outDir?: string;
  out?: Sink;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function replay(o: ReplayOptions): Promise<number> {
  const out = o.out ?? ((l: string) => process.stdout.write(`${l}\n`));
  const dir = o.fixtures ?? FIXTURES;
  const run = JSON.parse(readFileSync(join(dir, "run.json"), "utf8")) as RunFile;
  out(bold("Warrant demo, recorded run (offline: no network, nothing is sent)"));
  out(dim(`recorded on ${run.startedAt} against the Stellar testnet; every link points at the real transaction`));
  for (const l of run.lines) {
    const header = /^\[\d+\/\d+\]/.test(l.text);
    if (!o.fast) await sleep(header ? 700 : 45);
    out(header ? bold(l.text) : l.text);
  }
  if (run.totalMs) out(dim(`the recorded run took ${duration(run.totalMs)} on the testnet`));

  out("");
  out(bold("Recomputed here, offline, from the recorded public data"));
  const s = parseSnapshot(readFileSync(join(dir, "snapshot.json"), "utf8"), "snapshot.json");
  const pinned = "pinned" in o ? o.pinned : pinnedBuilds();
  const token = tokenPins(REPO_ROOT);
  const lines = factLines(s, pinned, token);
  for (const l of lines) if (l.verdict === "fail" || l.verdict === "warn" || l.verdict === "unchecked") out(checkLine(l));
  const t = tally(lines);
  const counted = t.ok + t.warn + t.fail;
  out(`  ${counted} facts checked: ${green(`${t.ok} ok`)}, ${t.warn ? yellow(`${t.warn} warnings`) : "0 warnings"} (misbehaviour or lateness the contract recorded, or a superseded build), ${t.fail ? red(`${t.fail} failed`) : "0 failed"}${t.unchecked ? `; ${yellow(`${t.unchecked} NOT checked`)}` : ""}`);
  const recorded = run.lines.map((l) => /recomputed (\d+) facts/.exec(l.text)).find((m) => m !== null);
  if (recorded && Number(recorded[1]) !== counted) {
    out(dim(`  (the recorded run counted ${recorded[1]} facts: the demo of that day left out a check that npm run verify makes, such as the pinned-build check; it counts them now)`));
  }
  let code = t.fail > 0 ? 1 : t.unchecked > 0 ? 3 : 0;
  const evPath = join(dir, "evidence.json");
  if (existsSync(evPath)) {
    const e = JSON.parse(readFileSync(evPath, "utf8")) as Evidence;
    const ev = evidenceChecks(s, e, token);
    out(`  evidence package of warrant ${e.warrant} checked against the recorded chain data: ${ev.verdict === "ACCEPTED" ? green(ev.verdict) : red(ev.verdict)}`);
    if (ev.verdict === "REJECTED") code = 1;
  }
  const outDir = o.outDir ?? demoDir();
  mkdirSync(outDir, { recursive: true });
  // Its own name, so a live demo's warrant-report.html in the same folder is never overwritten.
  const report = join(outDir, "warrant-report-offline.html");
  writeFileSync(report, renderReport(s, pinned, token));
  const shown = relative(process.cwd(), report);
  out(`  audit report written: ${shown.startsWith("..") ? report : shown} (one file, opens offline)`);
  out(dim("  the same checks run live with npm run verify; npm run demo runs it all again on the testnet"));
  return code;
}

export const REPORT_PAGE = join(REPO_ROOT, "docs", "report", "index.html");

/** Copies a finished demo folder into fixtures (run log, snapshot, evidence) and writes the example report page. No key, no local path. */
export function recordFixtures(from: string, to = FIXTURES, page = REPORT_PAGE): void {
  const st = JSON.parse(readFileSync(join(from, "state.json"), "utf8")) as Partial<DemoState>;
  const scrub = (text: string) => text.split(from).join(".warrant-demo");
  mkdirSync(to, { recursive: true });
  const run = JSON.parse(readFileSync(join(from, "run.json"), "utf8")) as RunFile;
  run.totalMs = run.totalMs ?? st.elapsedMs;
  writeFileSync(join(to, "run.json"), scrub(`${JSON.stringify(run, null, 1)}\n`));
  const snap = scrub(readFileSync(join(from, "snapshot.json"), "utf8"));
  writeFileSync(join(to, "snapshot.json"), snap);
  copyFileSync(join(from, `evidence-warrant-${st.warrantId ?? 1}.json`), join(to, "evidence.json"));
  mkdirSync(dirname(page), { recursive: true });
  writeFileSync(page, renderReport(parseSnapshot(snap, "snapshot.json"), pinnedBuilds(), tokenPins(REPO_ROOT)));
}
