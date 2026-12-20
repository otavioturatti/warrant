/**
 * npm run archive: keeps the token's events beyond the RPC's 7-day window.
 *
 *   npm run archive                         the reference instance's token, else the demo's
 *   npm run archive -- --token C... [--out <file>] [--from <ledger>]
 *
 * Appends every event of the token since the last run, and the signed
 * envelope of each transfer transaction, to a JSON archive that carries the
 * SHA-256 of its content and of its previous version. Run it every day (for
 * example from cron): the RPC forgets events after about 7 days, and a run
 * that comes later than that leaves a gap, which it reports. A transfer
 * whose transaction the RPC did not return (a node behind the load balancer
 * that lags) is asked again, then reported with a WARNING and an exit code
 * of 1; each later run asks for it again while the RPC may still have it.
 * Once its ledger is older than the RPC's window it is lost for good: later
 * runs no longer ask for it, name it in a plain line (not a WARNING) and do
 * not fail for it; the archive still lacks it, and the review and verify
 * say so for that transfer.
 *
 * Default file: reference/archive/<token>.json for the reference instance
 * (commit it: guardians read it after git pull), <demo folder>/archive/<token>.json
 * for the demo. The guardian's review and npm run verify -- --archive <file>
 * read it for transfers the RPC no longer has, each checked against its
 * signed transaction. Reads the testnet only; signs nothing.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";

import { xdr, type rpc } from "@stellar/stellar-sdk";
import { errorMessage, loadInstance, rpcServer } from "@warrant/chain";

import { loadArchive, mergeArchive, type ArchiveFile, type ArchivedEvent } from "../../guardian/src/archive.js";
import { REPO_ROOT, demoDir } from "./infra.js";
import { cursorLedger } from "./live.js";
import type { Sink } from "./ui.js";

/** What the archive needs from the RPC (a fake in tests). */
export interface ArchiveRpc {
  getHealth(): Promise<{ oldestLedger: number; latestLedger: number }>;
  getEvents(req: unknown): Promise<{ events: rpc.Api.EventResponse[]; cursor?: string }>;
  getTransaction(hash: string): Promise<{ status: string; envelopeXdr?: { toXDR(f: "base64"): string } }>;
}

const PAGE = 200;
/**
 * Ledgers kept clear of the RPC's oldest one. The window moves about one
 * ledger every 5 s, and the nodes behind a public RPC's load balancer can
 * disagree on where it starts, so asking for exactly `oldestLedger` can be
 * refused ("startLedger must be within the ledger range").
 */
export const WINDOW_MARGIN = 12;
/** Fresh getHealth reads after such a refusal, before giving up. */
const WINDOW_RETRIES = 3;
const OUT_OF_RANGE = /startLedger must be within the ledger range/i;

export interface Fetched {
  fromLedger: number;
  toLedger: number;
  events: ArchivedEvent[];
  envelopes: Record<string, string>;
  /** Ledgers the RPC had already forgotten (between the last run and its window). */
  gap: { from: number; to: number } | null;
  /** The RPC's oldest ledger at this run: a transaction of an earlier ledger cannot be asked for any more. */
  oldestLedger: number;
}

/** Second tries for a transaction getTransaction did not return, and the pause before each (ms). */
const ENVELOPE_RETRIES = 2;
const ENVELOPE_PAUSE_MS = 3_000;

const isTransfer = (topic0: string | undefined) => {
  if (!topic0) return false;
  const v = xdr.ScVal.fromXDR(topic0, "base64");
  return v.switch().name === "scvSymbol" && v.sym().toString() === "transfer";
};

/** The transfer transactions of an archive that have no signed envelope in it: the archive cannot answer for them. */
export function missingEnvelopes(f: { events: ArchivedEvent[]; envelopes: Record<string, string> }): string[] {
  return [...new Set(f.events.filter((e) => isTransfer(e.topic[0]) && !f.envelopes[e.txHash]).map((e) => e.txHash))];
}

/** Asks getTransaction for each hash, again after a pause for those it did not return; the envelopes found. */
async function envelopesOf(server: ArchiveRpc, hashes: string[], pauseMs: number): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  let left = [...new Set(hashes)];
  for (let attempt = 0; left.length > 0 && attempt <= ENVELOPE_RETRIES; attempt++) {
    if (attempt > 0 && pauseMs > 0) await new Promise((r) => setTimeout(r, pauseMs));
    for (const h of left) {
      const tx = await server.getTransaction(h);
      if (tx.status === "SUCCESS" && tx.envelopeXdr) found[h] = tx.envelopeXdr.toXDR("base64");
    }
    left = left.filter((h) => !found[h]);
  }
  return found;
}

/** Every event of `token` from `fromLedger` to the RPC's latest ledger, and the envelope of each transfer transaction. */
export async function fetchTokenEvents(server: ArchiveRpc, token: string, fromLedger: number | null, pauseMs = ENVELOPE_PAUSE_MS): Promise<Fetched> {
  const filters = [{ type: "contract", contractIds: [token] }];
  // The first page fixes the range. A refusal because the window moved is
  // asked again from a fresh getHealth; any other error stops the run.
  let h: { oldestLedger: number; latestLedger: number };
  let start: number;
  let first: { events: rpc.Api.EventResponse[]; cursor?: string } | null = null;
  for (let attempt = 0; ; attempt++) {
    h = await server.getHealth();
    const floor = h.oldestLedger + WINDOW_MARGIN;
    start = fromLedger !== null && fromLedger >= floor ? fromLedger : floor;
    if (start > h.latestLedger) break;
    try {
      first = await server.getEvents({ filters, startLedger: start, limit: PAGE });
      break;
    } catch (err) {
      if (attempt + 1 >= WINDOW_RETRIES || !OUT_OF_RANGE.test(errorMessage(err))) throw err;
    }
  }
  const gap = fromLedger !== null && fromLedger < start ? { from: fromLedger, to: start - 1 } : null;
  const end = h.latestLedger;
  const events: ArchivedEvent[] = [];
  const envelopes: Record<string, string> = {};
  if (start > end || !first) return { fromLedger: start, toLedger: end, events, envelopes, gap, oldestLedger: h.oldestLedger };
  let cursor: string | undefined;
  for (;;) {
    const page = cursor ? await server.getEvents({ filters, cursor, limit: PAGE }) : first;
    for (const e of page.events) {
      if (e.ledger > end) continue;
      events.push({ id: e.id, ledger: e.ledger, txHash: e.txHash, topic: e.topic.map((t) => t.toXDR("base64")), value: e.value.toXDR("base64") });
    }
    if (!page.cursor || page.cursor === cursor || page.events.some((e) => e.ledger > end)) break;
    // The RPC scans a bounded range of ledgers per request (10,000 on the
    // public testnet RPC): a short or empty page ends the search only when its
    // cursor has reached the latest ledger.
    if (page.events.length < PAGE && cursorLedger(page.cursor) >= end) break;
    cursor = page.cursor;
  }
  Object.assign(envelopes, await envelopesOf(server, missingEnvelopes({ events, envelopes }), pauseMs));
  return { fromLedger: start, toLedger: end, events, envelopes, gap, oldestLedger: h.oldestLedger };
}

/** Splits the transfers an archive has no envelope for: those the RPC may still return, and those of ledgers it has forgotten. */
function byWindow(f: { events: ArchivedEvent[]; envelopes: Record<string, string> }, oldestLedger: number): { open: string[]; lost: string[] } {
  const ledger = new Map(f.events.map((e) => [e.txHash, e.ledger]));
  const missing = missingEnvelopes(f);
  return { open: missing.filter((h) => (ledger.get(h) ?? 0) >= oldestLedger), lost: missing.filter((h) => (ledger.get(h) ?? 0) < oldestLedger) };
}

/**
 * One run: reads the previous file if any, fetches what is new, writes the merged archive. `stillMissing`, not
 * written to the file: the transfers left without an envelope that the RPC may still return (the run failed for them).
 */
export async function archiveOnce(o: { server: ArchiveRpc; token: string; out: string; from?: number; now?: string; log: Sink; pauseMs?: number }): Promise<ArchiveFile & { stillMissing: string[] }> {
  const prev = existsSync(o.out) ? loadArchive(o.out) : null;
  const from = prev ? prev.toLedger + 1 : (o.from ?? null);
  const f = await fetchTokenEvents(o.server, o.token, from, o.pauseMs);
  if (f.gap) o.log(`WARNING: ledgers ${f.gap.from} to ${f.gap.to} are already outside the RPC window, or within ${WINDOW_MARGIN} ledgers of its edge; their events are not in this archive (run npm run archive every day)`);
  // Envelopes an earlier run did not get: asked again while the RPC may still have them (audit of Dec 18, F11),
  // and no longer once their ledger is older than its window (verification of Dec 20, N8).
  const earlier = prev ? byWindow(prev, f.oldestLedger).open : [];
  const filled = earlier.length > 0 ? await envelopesOf(o.server, earlier, 0) : {};
  if (Object.keys(filled).length > 0) o.log(`${Object.keys(filled).length} envelope(s) missing from earlier runs filled in`);
  const merged = mergeArchive(prev, { token: o.token, fromLedger: f.fromLedger, toLedger: f.toLedger, events: f.events, envelopes: { ...filled, ...f.envelopes }, now: o.now ?? new Date().toISOString() });
  mkdirSync(dirname(o.out), { recursive: true });
  writeFileSync(o.out, `${JSON.stringify(merged, null, 1)}\n`);
  const transfers = Object.keys(merged.envelopes).length;
  o.log(`${f.events.length} new event(s) of ${o.token} (ledgers ${f.fromLedger} to ${f.toLedger}); the archive now holds ${merged.events.length} event(s) and ${transfers} transfer transaction(s), ledgers ${merged.fromLedger} to ${merged.toLedger}`);
  o.log(`sha256 ${merged.sha256}${merged.previousSha256 ? ` (previous ${merged.previousSha256.slice(0, 16)}...)` : ""}`);
  const { open: missing, lost } = byWindow(merged, f.oldestLedger);
  if (missing.length > 0) {
    o.log(
      `WARNING: ${missing.length} transfer transaction(s) have no signed envelope in the archive (the RPC did not return them): ${missing.map((h) => `${h.slice(0, 12)}...`).join(", ")}. ` +
        "The archive cannot answer for those transfers; the next run asks again, until the RPC forgets them (about 7 days).",
    );
  }
  if (lost.length > 0)
    o.log(
      `${lost.length} transfer transaction(s) of ledgers before ${f.oldestLedger} have no signed envelope and the RPC no longer has them: ${lost.map((h) => `${h.slice(0, 12)}...`).join(", ")}. ` +
        "Lost for good: not asked for again, and the archive cannot answer for those transfers.",
    );
  return { ...merged, stillMissing: missing };
}

/** The token to archive and where: --token/--out, else the reference instance, else the demo's. */
export function target(argv: string[], root = REPO_ROOT, demo = demoDir()): { token: string; out: string; from?: number } {
  const opt = (name: string) => {
    const i = argv.indexOf(name);
    if (i < 0) return undefined;
    const v = argv[i + 1];
    if (v === undefined || v.startsWith("--")) throw new Error(`${name} needs a value`);
    return v;
  };
  for (const a of argv) if (a.startsWith("--") && !["--token", "--out", "--from"].includes(a)) throw new Error(`unknown option ${a} (npm run archive -- --help)`);
  const fromText = opt("--from");
  const from = fromText === undefined ? undefined : Number(fromText);
  if (from !== undefined && !Number.isInteger(from)) throw new Error("--from needs a ledger number");
  let token = opt("--token");
  let out = opt("--out");
  if (!token) {
    const ref = loadInstance(join(root, "reference", "testnet.json"));
    if (ref.deployed) {
      token = ref.token;
      out ??= join(root, "reference", "archive", `${token}.json`);
    } else {
      const demoInst = join(demo, "instance.json");
      if (!existsSync(demoInst)) throw new Error("no instance to archive: the reference instance is not deployed and there is no demo; give --token C...");
      const inst = loadInstance(demoInst);
      if (!inst.deployed) throw new Error(`${demoInst}: no contract`);
      token = inst.token;
      out ??= join(demo, "archive", `${token}.json`);
    }
  }
  out ??= join(root, "reference", "archive", `${token}.json`);
  return { token, out, ...(from !== undefined ? { from } : {}) };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(`${readFileSync(new URL(import.meta.url), "utf8").split("*/")[0]!.replace(/^\/\*\*?|^ \* ?/gm, "")}\n`);
    return;
  }
  const t = target(argv);
  const shown = relative(process.cwd(), t.out);
  process.stdout.write(`archiving the events of ${t.token} into ${shown.startsWith("..") ? t.out : shown} (testnet, read only)\n`);
  const a = await archiveOnce({ server: rpcServer() as unknown as ArchiveRpc, token: t.token, out: t.out, ...(t.from !== undefined ? { from: t.from } : {}), log: (l) => process.stdout.write(`${l}\n`) });
  // A cron job sees a run that left transfers without their envelope while the RPC may still return them.
  if (a.stillMissing.length > 0) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    process.stderr.write(`error: ${errorMessage(err)}\n`);
    process.exitCode = 1;
  });
}
