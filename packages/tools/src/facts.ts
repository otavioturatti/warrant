/**
 * The facts the verifier checks for an instance, counted the same way by
 * npm run verify, npm run demo (live and offline) and npm run report: the
 * setup, with the check that the instance runs a pinned build when this is a
 * checkout of the repository, and every warrant.
 */

import { tokenPins, warrantPins, type TokenPins } from "@warrant/chain";

import { setupChecks, warrantChecks, type CheckLine, type Pinned, type PinnedBuild } from "./checks.js";
import { REPO_ROOT } from "./infra.js";
import type { Snapshot } from "./snapshot.js";

/** The Warrant builds pinned in deployments/warrant-wasm.json under `root`, with their role and what superseded them; empty when there is none (setupChecks then says the code was not checked). */
export function pinnedBuilds(root: string = REPO_ROOT): PinnedBuild[] {
  return warrantPins(root).map((p) => ({ sha256: p.sha256, name: p.name, commit: p.commit, ...(p.role ? { role: p.role } : {}), ...(p.supersededBy ? { supersededBy: p.supersededBy } : {}), ...(p.lacks ? { lacks: p.lacks } : {}) }));
}

/** `token`: the pins the instance's token is judged with (those of this checkout by default; chain/token.ts). */
export function factLines(s: Snapshot, pinned: readonly Pinned[] | undefined, token: TokenPins | undefined = tokenPins(REPO_ROOT)): CheckLine[] {
  return [...setupChecks(s, pinned, token), ...s.warrants.flatMap((w) => warrantChecks(s, w.id, token))];
}
