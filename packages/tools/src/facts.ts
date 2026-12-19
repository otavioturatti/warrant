/**
 * The facts the verifier checks for an instance, counted the same way by
 * npm run verify, npm run demo (live and offline) and npm run report: the
 * setup, with the check that the instance runs a pinned build when this is a
 * checkout of the repository, and every warrant.
 */

import { warrantPins } from "@warrant/chain";

import { setupChecks, warrantChecks, type CheckLine } from "./checks.js";
import { REPO_ROOT } from "./infra.js";
import type { Snapshot } from "./snapshot.js";

/** SHA-256 of the Warrant builds pinned in deployments/warrant-wasm.json under `root`; empty when there is none (setupChecks then says the code was not checked). */
export function pinnedBuilds(root: string = REPO_ROOT): string[] {
  return warrantPins(root).map((p) => p.sha256);
}

export function factLines(s: Snapshot, pinned: readonly string[] | undefined): CheckLine[] {
  return [...setupChecks(s, pinned), ...s.warrants.flatMap((w) => warrantChecks(s, w.id))];
}
