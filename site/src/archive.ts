/**
 * The data behind the transparency page: one record per Warrant instance,
 * read from the testnet (live, in the browser) or kept in the repository
 * (site/data/archive.js, written by npm run site:snapshot) because the
 * public RPC keeps events for about 7 days only.
 *
 * An instance of the current build is kept as a verifier snapshot
 * (packages/tools/src/snapshot.ts), so the checks of npm run verify run on it
 * unchanged. An instance of an older build, whose read functions return
 * older shapes, is kept as its event trail plus what its reads say, picked
 * field by field.
 */

import type { EventJson, Snapshot, ViolationJson } from "../../packages/tools/src/snapshot.js";

export const ARCHIVE_KIND = "warrant-transparency-archive";
export const ARCHIVE_VERSION = 1;

export type Mode = "V080" | "Bound";

/** What an older build's reads say, field by field (absent fields are null). */
export interface OlderState {
  registry: string | null;
  auditorId: number | null;
  profileName: string | null;
  publicTrail: boolean | null;
  grace: number | null;
  guardians: { index: number; address: string; suspended: boolean; suspendedIn: number | null }[];
  groupKey: string | null;
  registryKey: string | null;
  warrants: OlderWarrant[];
}

export interface OlderWarrant {
  id: number;
  authority: string | null;
  scopeHash: string | null;
  legalBasisHash: string | null;
  openedAt: number | null;
  expiresAt: number | null;
  noticeAt: number | null;
  originalNoticeAt: number | null;
  approvals: number[];
  rejections: number[];
  decision: string | null;
  delivered: number[];
  published: number[];
  revealedAt: number | null;
  lateFlaggedAt: number | null;
  state: string | null;
  violations: ViolationJson[];
}

export interface InstanceRecord {
  contract: string;
  /** The ledger the reads were made at, and its close time (the contract's clock). */
  readAt: { ledger: number; ledgerTime: number; iso: string };
  /** current: a verifier snapshot; older: an older build, trail and picked fields; unreadable: the instance entry is not live. */
  format: "current" | "older" | "unreadable";
  wasmSha256: string | null;
  /** Last ledger the instance entry lives to, when live. */
  liveUntilLedger: number | null;
  mode: Mode | null;
  /** Bound mode: the address the #983 registry binds the auditor id to (get_auditor). */
  boundTo?: string | null;
  snapshot?: Snapshot;
  older?: OlderState;
  /** The trail of an older or unreadable instance (a current one keeps it in snapshot.events). */
  events?: EventJson[];
  /** Ledgers whose events this record holds: from the first ledger scanned to readAt.ledger. */
  eventsFrom: number;
  /** When the record keeps state from an earlier read because the entry is no longer live. */
  stateFrom?: string;
  gaps: string[];
}

export interface Pin {
  name: string;
  sha256: string;
  commit: string;
  /** As in deployments/warrant-wasm.json: "gate" and "bench" builds are not for an instance; a superseded build lacks later security fixes. */
  role?: "instance" | "gate" | "bench";
  supersededBy?: string;
  lacks?: string;
}

export interface Archive {
  kind: typeof ARCHIVE_KIND;
  version: typeof ARCHIVE_VERSION;
  network: "testnet";
  takenAt: string;
  ledger: number;
  rpc: string;
  /** The ledgers the RPC still held when the archive was taken. */
  rpcWindow: { oldestLedger: number; latestLedger: number };
  /** reference/testnet.json as it was, and the reference instance when it named a contract. */
  reference: { file: Record<string, unknown>; record: InstanceRecord | null };
  /** Records of the demonstration runs, by contract. */
  records: Record<string, InstanceRecord>;
  /** The Warrant builds pinned in deployments/warrant-wasm.json. */
  pins: Pin[];
}

export function eventsOf(r: InstanceRecord): EventJson[] {
  return r.snapshot?.events ?? r.events ?? [];
}

export function parseArchive(value: unknown): Archive {
  const a = value as Archive;
  if (!a || typeof a !== "object" || a.kind !== ARCHIVE_KIND) throw new Error("not a Warrant transparency archive");
  if (a.version !== ARCHIVE_VERSION) throw new Error(`archive version ${String(a.version)}, expected ${ARCHIVE_VERSION}`);
  if (a.network !== "testnet") throw new Error("not a testnet archive");
  if (!a.records || typeof a.records !== "object" || !a.reference) throw new Error("archive without records");
  return a;
}

/** The archive as a script that the page loads with a plain script tag (fetch of a local file is blocked under file://). */
export function archiveScript(a: Archive): string {
  const json = JSON.stringify(a, null, 1).replace(/</g, "\\u003c");
  return `/* Written by npm run site:snapshot from the Stellar testnet; read by site/index.html. Do not edit by hand. */\nwindow.WARRANT_ARCHIVE = ${json};\n`;
}

/** Reads the archive back from its script text. */
export function archiveFromScript(text: string): Archive {
  const head = "window.WARRANT_ARCHIVE = ";
  const start = text.indexOf(head);
  const end = text.lastIndexOf(";");
  if (start < 0 || end < start) throw new Error("not an archive script");
  return parseArchive(JSON.parse(text.slice(start + head.length, end)));
}
