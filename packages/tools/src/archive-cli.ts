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
 * that comes later than that leaves a gap, which it reports.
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

import type { rpc } from "@stellar/stellar-sdk";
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
}

/** Every event of `token` from `fromLedger` to the RPC's latest ledger, and the envelope of each transfer transaction. */
export async function fetchTokenEvents(server: ArchiveRpc, token: string, fromLedger: number | null): Promise<Fetched> {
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
  if (start > end || !first) return { fromLedger: start, toLedger: end, events, envelopes, gap };
  let cursor: string | undefined;
  for (;;) {
    const page = cursor ? await server.getEvents({ filters, cursor, limit: PAGE }) : first;
    for (const e of page.events) {
      if (e.ledger > end) continue;
      events.push({ id: e.id, ledger: e.ledger, txHash: e.txHash, topic: e.topic.map((t) => t.toXDR("base64")), value: e.value.toXDR("base64") });
      const name = e.topic[0]?.switch().name === "scvSymbol" ? e.topic[0].sym().toString() : "";
      if (name === "transfer" && !envelopes[e.txHash]) {
        const tx = await server.getTransaction(e.txHash);
        if (tx.status === "SUCCESS" && tx.envelopeXdr) envelopes[e.txHash] = tx.envelopeXdr.toXDR("base64");
      }
    }
    if (!page.cursor || page.cursor === cursor || page.events.some((e) => e.ledger > end)) break;
    // The RPC scans a bounded range of ledgers per request (10,000 on the
    // public testnet RPC): a short or empty page ends the search only when its
    // cursor has reached the latest ledger.
    if (page.events.length < PAGE && cursorLedger(page.cursor) >= end) break;
    cursor = page.cursor;
  }
  return { fromLedger: start, toLedger: end, events, envelopes, gap };
}

/** One run: reads the previous file if any, fetches what is new, writes the merged archive. */
export async function archiveOnce(o: { server: ArchiveRpc; token: string; out: string; from?: number; now?: string; log: Sink }): Promise<ArchiveFile> {
  const prev = existsSync(o.out) ? loadArchive(o.out) : null;
  const from = prev ? prev.toLedger + 1 : (o.from ?? null);
  const f = await fetchTokenEvents(o.server, o.token, from);
  if (f.gap) o.log(`WARNING: ledgers ${f.gap.from} to ${f.gap.to} are already outside the RPC window, or within ${WINDOW_MARGIN} ledgers of its edge; their events are not in this archive (run npm run archive every day)`);
  const merged = mergeArchive(prev, { token: o.token, fromLedger: f.fromLedger, toLedger: f.toLedger, events: f.events, envelopes: f.envelopes, now: o.now ?? new Date().toISOString() });
  mkdirSync(dirname(o.out), { recursive: true });
  writeFileSync(o.out, `${JSON.stringify(merged, null, 1)}\n`);
  const transfers = Object.keys(merged.envelopes).length;
  o.log(`${f.events.length} new event(s) of ${o.token} (ledgers ${f.fromLedger} to ${f.toLedger}); the archive now holds ${merged.events.length} event(s) and ${transfers} transfer transaction(s), ledgers ${merged.fromLedger} to ${merged.toLedger}`);
  o.log(`sha256 ${merged.sha256}${merged.previousSha256 ? ` (previous ${merged.previousSha256.slice(0, 16)}...)` : ""}`);
  return merged;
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
  await archiveOnce({ server: rpcServer() as unknown as ArchiveRpc, token: t.token, out: t.out, ...(t.from !== undefined ? { from: t.from } : {}), log: (l) => process.stdout.write(`${l}\n`) });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    process.stderr.write(`error: ${errorMessage(err)}\n`);
    process.exitCode = 1;
  });
}
