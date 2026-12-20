/**
 * The checks of npm run verify, run on a snapshot wherever this code runs
 * (in the page, the reader's browser): the setup (proofs of knowledge, the
 * group key, each verification key, the registry key, the pinned build, the
 * token the instance names)
 * and every warrant (votes, deliveries, state, scope hash, published bundles,
 * delivery proofs, violations recomputed). The same functions and the same
 * count as packages/tools/src/facts.ts.
 */

import tokenFile from "../../deployments/confidential-token.json" with { type: "json" };
import pinsFile from "../../deployments/warrant-wasm.json" with { type: "json" };
import type { TokenPins } from "../../packages/chain/src/token-rules.js";
import { setupChecks, warrantChecks, type CheckLine, type Pinned } from "../../packages/tools/src/checks.js";
import type { Snapshot } from "../../packages/tools/src/snapshot.js";

import type { Pin } from "./archive.js";

/**
 * The Warrant builds pinned in deployments/warrant-wasm.json, built into the page by npm run site:build (the
 * bundle test keeps them current): the page compares the code an instance runs with them even when no archive
 * is next to it, and never skips that check.
 */
export const PAGE_PINS: readonly Pin[] = (pinsFile.pins as unknown as (Pin & { crate: string })[])
  .filter((p) => p.crate === "contracts/warrant")
  .map((p) => ({ sha256: p.sha256, name: p.name, commit: p.commit, ...(p.role ? { role: p.role } : {}), ...(p.supersededBy ? { supersededBy: p.supersededBy } : {}), ...(p.lacks ? { lacks: p.lacks } : {}) }));

/**
 * What a named confidential token is judged with, built into the page from deployments/confidential-token.json
 * (the token's and the verifier's code, the SDK's verification keys, the verifiers pinned by address): the same
 * pins as tokenPins of a checkout, which a test keeps equal. The page judges the token as npm run verify does.
 */
export const PAGE_TOKEN_PINS: TokenPins = {
  tokenWasm: [tokenFile.code.tokenWasm],
  verifierWasm: [tokenFile.code.verifierWasm],
  verificationKeys: { ...tokenFile.code.verificationKeys },
  verifiers: tokenFile.verifiers.filter((v) => v.network === "testnet").map((v) => v.address),
};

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

/** `pinned`: the builds to compare the code with; none given (or an empty list), the ones built into the page. */
export function recheck(s: Snapshot, pinned?: readonly Pinned[]): Recheck {
  const t0 = Date.now();
  const lines = [...setupChecks(s, pinned && pinned.length > 0 ? pinned : PAGE_PINS, PAGE_TOKEN_PINS), ...s.warrants.flatMap((w) => warrantChecks(s, w.id, PAGE_TOKEN_PINS))];
  const count = (v: CheckLine["verdict"]) => lines.filter((l) => l.verdict === v).length;
  return { lines, ok: count("ok"), warn: count("warn"), fail: count("fail"), unchecked: count("unchecked"), info: count("info"), ms: Date.now() - t0 };
}
