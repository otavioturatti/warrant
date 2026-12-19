/**
 * The checks of npm run verify, run on a snapshot wherever this code runs
 * (in the page, the reader's browser): the setup (proofs of knowledge, the
 * group key, each verification key, the registry key, the pinned build)
 * and every warrant (votes, deliveries, state, scope hash, published bundles,
 * delivery proofs, violations recomputed). The same functions and the same
 * count as packages/tools/src/facts.ts.
 */

import { setupChecks, warrantChecks, type CheckLine, type Pinned } from "../../packages/tools/src/checks.js";
import type { Snapshot } from "../../packages/tools/src/snapshot.js";

export interface Recheck {
  lines: CheckLine[];
  ok: number;
  warn: number;
  fail: number;
  /** Facts that could not be checked (data the page could not read): the page then never says "Rechecked here". */
  unchecked: number;
  info: number;
  ms: number;
}

export function recheck(s: Snapshot, pinned: readonly Pinned[] | undefined): Recheck {
  const t0 = Date.now();
  const lines = [...setupChecks(s, pinned && pinned.length > 0 ? pinned : undefined), ...s.warrants.flatMap((w) => warrantChecks(s, w.id))];
  const count = (v: CheckLine["verdict"]) => lines.filter((l) => l.verdict === v).length;
  return { lines, ok: count("ok"), warn: count("warn"), fail: count("fail"), unchecked: count("unchecked"), info: count("info"), ms: Date.now() - t0 };
}
