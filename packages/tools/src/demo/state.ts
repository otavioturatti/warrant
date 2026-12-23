/**
 * The demo's memory between runs, in the demo folder (.warrant-demo/ by
 * default, WARRANT_DEMO_DIR overrides; gitignored):
 *   state.json      public progress: contract ids, transaction hashes, what is done
 *   keys.json       testnet secrets of the issuer, Alice and Bob (mode 600)
 *   authority/      the authority's identity (mode 600)
 *   guardian-N/     each guardian's WARRANT_HOME, written only by `npm run guardian`
 *   instance.json   the instance file the guardians read (WARRANT_INSTANCE)
 * Every transaction hash is saved before the next step, so a second run
 * continues where the first stopped and never repeats a transfer.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { Keypair } from "@stellar/stellar-sdk";
import { scalarHex, secureScalar } from "@warrant/core";

import type { RogueMode } from "./rogue.js";

export interface DemoTx {
  step: number;
  label: string;
  hash: string;
}

export interface DemoTransfer {
  label: string;
  from?: "alice" | "carol";
  amount: string;
  /** Ledger before sending: on resume, the token's events from here tell whether it went through. */
  pendingFrom?: number;
  hash?: string;
  ledger?: number;
  /** What Alice's own wallet says after this transfer (her new spendable balance, in stroops). */
  aliceBalanceAfter?: string;
}

export interface DemoState {
  version: 1;
  rogue: RogueMode;
  /** npm run demo -- --full: with the extension and challenge_item. */
  full?: boolean;
  startedAt: string;
  elapsedMs: number;
  runs: number;
  stepMs: Record<string, number>;
  accounts?: { issuer: string; alice: string; bob: string; carol?: string; authority: string; guardians: string[] };
  verifier?: string;
  registry?: string;
  token?: string;
  tokenLedger?: number;
  oldKeySet?: boolean;
  wallets?: { fromLedger: number; alice?: boolean; bob?: boolean; carol?: boolean; funded?: boolean; carolFunded?: boolean };
  complianceKeySet?: boolean;
  contract?: string;
  deployedLedger?: number;
  deployTx?: string;
  wasmSha256?: string;
  granted?: boolean;
  keyReady?: boolean;
  transfers: DemoTransfer[];
  authorityRegistered?: boolean;
  warrantId?: number;
  noticeAt?: number;
  expiresAt?: number;
  decided?: boolean;
  opened?: { amount: string; senderBalance: string; used: number[]; invalid: number[] };
  /** --full: the authority's extension request and whether two guardians applied it. */
  extension?: { previousNoticeAt: number; newNoticeAt: number; applied: boolean };
  /** --full: the challenge_item sent on a published item. */
  challenge?: { guardian: number; slot: number; valid: boolean; hash: string; instructions: number };
  lateFlagged?: boolean;
  published?: boolean;
  /** The order texts were published with their salts at the notice date. */
  textsPublished?: boolean;
  done?: boolean;
  txs: DemoTx[];
}

export const statePath = (dir: string) => join(dir, "state.json");

/**
 * The state without its warrant and everything that came from it (decision,
 * opening, extension, challenge, trail), for a run that opens a fresh one;
 * the accounts, contracts, transfers and the list of transactions stay.
 */
export function forgetWarrant(s: DemoState): DemoState {
  const { warrantId: _w, noticeAt: _n, expiresAt: _e, decided: _d, opened: _o, extension: _x, challenge: _c, lateFlagged: _l, published: _p, textsPublished: _t, done: _f, ...rest } = s;
  return rest;
}

export function loadState(dir: string, rogue: RogueMode): DemoState {
  if (existsSync(statePath(dir))) return JSON.parse(readFileSync(statePath(dir), "utf8")) as DemoState;
  return { version: 1, rogue, startedAt: new Date().toISOString(), elapsedMs: 0, runs: 0, stepMs: {}, transfers: [], txs: [] };
}

export function saveState(dir: string, s: DemoState): void {
  mkdirSync(dir, { recursive: true });
  const tmp = `${statePath(dir)}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(s, null, 2)}\n`);
  renameSync(tmp, statePath(dir));
}

interface KeysFile {
  version: 1;
  note: string;
  issuer: string;
  alice: string;
  bob: string;
  /** An institutional account that stays under the issuer's compliance desk. */
  carol?: string;
  /** The issuer's single auditor key before adopting Warrant (scalar, hex). */
  oldAuditorKey: string;
  /** The compliance desk's single key for auditor id 1 (scalar, hex). */
  complianceKey?: string;
}

export interface DemoKeys {
  issuer: Keypair;
  alice: Keypair;
  bob: Keypair;
  carol: Keypair;
  oldAuditorKey: bigint;
  complianceKey: bigint;
}

/** Testnet keys of the demo's own accounts, created once (mode 600). Never printed. */
export function demoKeys(dir: string): DemoKeys {
  const path = join(dir, "keys.json");
  let f: KeysFile;
  if (existsSync(path)) f = JSON.parse(readFileSync(path, "utf8")) as KeysFile;
  else {
    mkdirSync(dir, { recursive: true });
    f = {
      version: 1,
      note: "Testnet-only keys of npm run demo. Never use them on mainnet.",
      issuer: Keypair.random().secret(),
      alice: Keypair.random().secret(),
      bob: Keypair.random().secret(),
      carol: Keypair.random().secret(),
      oldAuditorKey: scalarHex(secureScalar()),
      complianceKey: scalarHex(secureScalar()),
    };
    writeFileSync(path, `${JSON.stringify(f, null, 2)}\n`, { mode: 0o600 });
  }
  if (!f.carol || !f.complianceKey) {
    f = { ...f, carol: f.carol ?? Keypair.random().secret(), complianceKey: f.complianceKey ?? scalarHex(secureScalar()) };
    writeFileSync(path, `${JSON.stringify(f, null, 2)}\n`, { mode: 0o600 });
  }
  return {
    issuer: Keypair.fromSecret(f.issuer),
    alice: Keypair.fromSecret(f.alice),
    bob: Keypair.fromSecret(f.bob),
    carol: Keypair.fromSecret(f.carol!),
    oldAuditorKey: BigInt(`0x${f.oldAuditorKey}`),
    complianceKey: BigInt(`0x${f.complianceKey!}`),
  };
}

/** One printed line of the run, kept for `npm run demo -- --offline`. */
export interface RunLine {
  t: number;
  step: number;
  text: string;
}

export const runLogPath = (dir: string) => join(dir, "run.json");
