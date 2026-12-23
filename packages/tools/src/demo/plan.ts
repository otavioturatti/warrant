/**
 * The plan of `npm run demo`: its options, its steps and its clock.
 *
 * The default run is the short one a judge sits through (a few minutes,
 * with a countdown while the chain clock reaches the notice date). `--full`
 * adds the authority's extension, approved by two guardians, and the
 * on-chain check of a published delivery proof (challenge_item), on the same
 * real token transfers.
 */

import { readFileSync } from "node:fs";

import { errorMessage } from "@warrant/chain";

import { ROGUE_MODES, type RogueMode } from "./rogue.js";

export interface DemoOptions {
  record: boolean;
  offline: boolean;
  fast: boolean;
  fresh: boolean;
  full: boolean;
  rogue: RogueMode;
}

export function parseDemoOptions(argv: string[]): DemoOptions {
  const o: DemoOptions = { record: false, offline: false, fast: false, fresh: false, full: false, rogue: "disguise" };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]!;
    if (a === "--offline") o.offline = true;
    else if (a === "--record") o.record = true;
    else if (a === "--fast") o.fast = true;
    else if (a === "--fresh") o.fresh = true;
    else if (a === "--full") o.full = true;
    else if (a === "--rogue" || a.startsWith("--rogue=")) {
      const v = a.includes("=") ? a.split("=")[1]! : argv[++i];
      if (!ROGUE_MODES.includes(v as RogueMode)) throw new Error(`--rogue must be one of ${ROGUE_MODES.join(", ")}`);
      o.rogue = v as RogueMode;
    } else if (a === "--help" || a === "-h") {
      process.stdout.write(`${readFileSync(new URL("./main.ts", import.meta.url), "utf8").split("*/")[0]!.replace(/^\/\*\*?|^ \* ?/gm, "")}\n`);
      process.exit(0);
    } else throw new Error(`unknown option ${a} (try --help)`);
  }
  return o;
}

export interface DemoTiming {
  /** Seconds from opening to the notice date. */
  noticeIn: number;
  /** Seconds from opening to the end of approvals and deliveries (before the notice date). */
  expiresIn: number;
  /** Seconds the extension adds to the notice date (0: no extension). */
  extendBy: number;
}

/**
 * The clock of the warrant, counted from the ledger time read just before it
 * is opened (the opening itself lands a few seconds later).
 *
 * Default: 180 s to approve and deliver. Guardian 1 runs `review` and then
 * `approve` as two processes, each checking the chain again, and guardian 2
 * does the same work; that took about 40 s for the review alone on a loaded
 * Windows computer, and 65 s was not enough there (Dec 23). The notice date
 * 5 s after the expiry (the contract wants expires_at <= notice_at, and a
 * notice of 60 s to 90 days); with the 10 s grace the trail is LATE 195 s
 * after opening.
 *
 * Full: 240 s to approve and deliver, then 50 s more before the first notice
 * date, so that a delivery at the last second still leaves time to open the
 * transfer, ask for the extension and get two votes (the contract takes an
 * extension only before the notice date). The extension moves the notice
 * date 45 s later (at most 30 days), so the trail is LATE 345 s after opening.
 */
export function demoTiming(full: boolean): DemoTiming {
  return full ? { noticeIn: 290, expiresIn: 240, extendBy: 45 } : { noticeIn: 185, expiresIn: 180, extendBy: 0 };
}

/** Deliveries the authority needs to open a transfer (2 of 3). */
export const DEMO_QUORUM = 2;

/** What the demo saved about its warrant. */
export interface SavedWarrant {
  warrantId?: number;
  full?: boolean;
  /** --full: the extension is on chain. */
  extensionApplied?: boolean;
}

/** The warrant as the chain shows it. */
export interface ChainWarrant {
  decision: "Pending" | "Approved" | "Rejected";
  delivered: number[];
  expiresAt: number;
  noticeAt: number;
}

export type ResumeChoice = { action: "continue" } | { action: "reopen"; why: string };

/**
 * What a run started again does with the warrant of the run before it
 * (`ledgerNow` is the chain's clock). It goes on with a warrant whose quorum
 * delivered, expired or not: the authority can open it. It opens a fresh
 * warrant when the saved one can no longer finish: expired without two
 * deliveries, rejected, missing on chain, or (--full) past its first notice
 * date before the extension, which the contract then refuses.
 */
export function resumeChoice(saved: SavedWarrant, onChain: ChainWarrant | null, ledgerNow: number): ResumeChoice {
  const id = saved.warrantId;
  if (id === undefined) return { action: "continue" };
  if (!onChain) return { action: "reopen", why: `warrant ${id} of the previous run is not on chain` };
  if (onChain.decision === "Rejected") return { action: "reopen", why: `warrant ${id} was rejected` };
  const quorum = onChain.decision === "Approved" && onChain.delivered.length >= DEMO_QUORUM;
  if (!quorum && ledgerNow > onChain.expiresAt) return { action: "reopen", why: `warrant ${id} expired with ${onChain.delivered.length} of ${DEMO_QUORUM} deliveries` };
  if (saved.full === true && saved.extensionApplied !== true && ledgerNow >= onChain.noticeAt) return { action: "reopen", why: `warrant ${id} reached its notice date before the extension` };
  return { action: "continue" };
}

export type StepKey = "accounts" | "issuer" | "wallets" | "adoption" | "transfers" | "warrant" | "guardians" | "open" | "extension" | "notice" | "challenge" | "verify";

export interface DemoStep {
  key: StepKey;
  title: string;
}

const ALL: DemoStep[] = [
  { key: "accounts", title: "Accounts" },
  { key: "issuer", title: "The issuer today: confidential token, one auditor key" },
  { key: "wallets", title: "Alice, Bob and Carol join the token" },
  { key: "adoption", title: "Adoption: Warrant takes over the auditor key" },
  { key: "transfers", title: "Three confidential transfers" },
  { key: "warrant", title: "An authority asks for transfer 1" },
  { key: "guardians", title: "The guardians decide" },
  { key: "open", title: "The authority opens transfer 1 (amount and Alice's balance after it), nothing else" },
  { key: "extension", title: "The authority asks for more time; two guardians approve the extension" },
  { key: "notice", title: "Notice date: LATE, then the trail is published" },
  { key: "challenge", title: "Anyone makes the contract check a published delivery proof (challenge_item)" },
  { key: "verify", title: "Independent check and report" },
];

export function demoSteps(full: boolean): DemoStep[] {
  return full ? ALL : ALL.filter((s) => s.key !== "extension" && s.key !== "challenge");
}

function left(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
}

/** One line of the countdown while the demo waits for the chain clock. */
export function countdownLine(secondsLeft: number, what: string): string {
  return `  waiting for ${what}: ${left(secondsLeft)} left (ledger clock)`;
}

/** A step that cannot finish with the saved warrant: the next run opens a fresh one (resumeChoice). */
export class FreshWarrantError extends Error {
  override name = "FreshWarrantError";
}

/** The line after a failed step: what running the demo again does, and the way to start over. */
export function retryLine(err: unknown, full: boolean): string {
  const again = `npm run demo${full ? " -- --full" : ""}`;
  const what = err instanceof FreshWarrantError ? `run ${again} again: it opens a fresh warrant and goes on from there` : `run ${again} again to continue from here`;
  return `${what} (npm run demo -- --fresh${full ? " --full" : ""} starts over from zero); npm run doctor checks the network`;
}

/** The line the demo prints when a step fails: the error's own words, never "[object Object]". */
export function stoppedLine(err: unknown): string {
  return `stopped: ${errorMessage(err)}`;
}
