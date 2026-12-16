/**
 * The plan of `npm run demo`: its options, its steps and its clock.
 *
 * The default run is the short one a judge sits through (about 5 minutes,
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
 * Default: deliveries take about 30 s on the testnet, so 65 s to approve and
 * deliver; the notice date 5 s later; with the 10 s grace the trail is LATE
 * 80 s after opening. Full: the extension is asked and approved (about 40 s)
 * before the first notice date, and moves it 45 s later.
 */
export function demoTiming(full: boolean): DemoTiming {
  return full ? { noticeIn: 120, expiresIn: 100, extendBy: 45 } : { noticeIn: 70, expiresIn: 65, extendBy: 0 };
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

/** The line the demo prints when a step fails: the error's own words, never "[object Object]". */
export function stoppedLine(err: unknown): string {
  return `stopped: ${errorMessage(err)}`;
}
