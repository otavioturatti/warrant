/**
 * npm run site:snapshot: reads every instance the transparency page lists
 * from the testnet and writes the archive the page falls back on,
 * site/data/archive.js. Read-only: it signs and sends nothing.
 *
 *   npm run site:snapshot              read, merge with the archive in the repository, write it
 *   npm run site:snapshot -- --check   read and compare with the archive, write nothing
 *
 * The new archive keeps what the old one holds and the chain no longer
 * serves (events older than the RPC's 7 days, the state of an instance
 * whose entries expired). If the chain contradicts the old archive, nothing
 * is written and the command exits with 1.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import type { PublishedDocument, SealedDocument } from "../../packages/chain/src/instance.js";
import type { EventRef } from "../../packages/chain/src/types.js";
import { namedGuardians } from "../../packages/tools/src/collect.js";
import { LiveReader } from "../../packages/tools/src/live.js";
import { eventKey } from "../../packages/tools/src/snapshot.js";

import { ARCHIVE_KIND, ARCHIVE_VERSION, archiveFromScript, archiveScript, type Archive, type InstanceRecord, type Pin } from "./archive.js";
import { compareRecords } from "./compare.js";
import { mergeRecord } from "./merge.js";
import { readInstances, type ReadOptions, type TransferSource } from "./reader.js";
import { TESTNET_RPC, makeRpc, type Rpc } from "./rpc.js";
import { ARCHIVE_PATH, REPO_ROOT, SITE_DIR } from "./paths.js";
import { RUNS } from "./runs.js";

export { ARCHIVE_PATH, REPO_ROOT, SITE_DIR };

export function loadPins(root = REPO_ROOT): Pin[] {
  const file = JSON.parse(readFileSync(join(root, "deployments/warrant-wasm.json"), "utf8")) as { pins: (Pin & { crate: string })[] };
  return file.pins
    .filter((p) => p.crate === "contracts/warrant")
    .map((p) => ({ name: p.name, sha256: p.sha256, commit: p.commit, ...(p.role ? { role: p.role } : {}), ...(p.supersededBy ? { supersededBy: p.supersededBy } : {}), ...(p.lacks ? { lacks: p.lacks } : {}) }));
}

export function loadReferenceFile(root = REPO_ROOT): Record<string, unknown> {
  return JSON.parse(readFileSync(join(root, "reference/testnet.json"), "utf8")) as Record<string, unknown>;
}

export function loadArchive(path = ARCHIVE_PATH): Archive | null {
  return existsSync(path) ? archiveFromScript(readFileSync(path, "utf8")) : null;
}

/** The reference instance's read options, from its instance file. */
export function referenceOptions(f: Record<string, unknown>): ReadOptions {
  const guardians = namedGuardians(f.guardians as { index: number; address: string; x25519: string; label?: string }[] | undefined);
  const previousGuardians = namedGuardians(f.previousGuardians as { index: number; address: string; x25519: string; label?: string }[] | undefined);
  return {
    ...(typeof f.deployedLedger === "number" ? { deployedLedger: f.deployedLedger } : {}),
    ...(typeof f.registry === "string" ? { registry: f.registry } : {}),
    ...(typeof f.auditorId === "number" ? { auditorId: f.auditorId } : {}),
    ...(typeof f.token === "string" ? { token: f.token } : {}),
    ...(f.labels ? { labels: f.labels as Record<string, string> } : {}),
    ...(f.documents ? { documents: f.documents as Record<string, string> } : {}),
    ...(f.sealedDocuments ? { sealedDocuments: f.sealedDocuments as Record<string, SealedDocument> } : {}),
    ...(f.publishedDocuments ? { publishedDocuments: f.publishedDocuments as Record<string, PublishedDocument> } : {}),
    ...(guardians ? { guardians } : {}),
    ...(previousGuardians ? { previousGuardians } : {}),
  };
}

/**
 * Transfers read with the verifier's own live reader (Node only: it needs the SDK's event parser). A transfer it
 * could not read is null with the reason, which collect() puts in the snapshot's gaps (audit of Dec 18, F3).
 */
function transferSource(contract: string, token: string): TransferSource {
  const live = new LiveReader({ contract, registry: "", auditorId: 0, token });
  return Object.assign((ref: EventRef) => live.transfer(ref), { whyNot: (ref: EventRef) => live.whyNot(ref) });
}

export interface SnapshotResult {
  archive: Archive;
  conflicts: string[];
  report: string[];
}

export async function takeSnapshot(rpc: Rpc, previous: Archive | null, root = REPO_ROOT, withTransfers = true): Promise<SnapshotResult> {
  const reference = loadReferenceFile(root);
  const refContract = typeof reference.contract === "string" ? reference.contract : null;
  const items: { contract: string; options?: ReadOptions }[] = RUNS.map((r) => ({
    contract: r.contract,
    options: {
      ...(r.token ? { token: r.token } : {}),
      ...(r.labels ? { labels: r.labels } : {}),
      ...(r.documents ? { documents: r.documents } : {}),
      ...(r.sealedDocuments ? { sealedDocuments: r.sealedDocuments } : {}),
      ...(r.publishedDocuments ? { publishedDocuments: r.publishedDocuments } : {}),
      ...(withTransfers ? { transfers: transferSource(r.contract, r.token ?? "") } : {}),
    },
  }));
  if (refContract) {
    const o = referenceOptions(reference);
    items.unshift({ contract: refContract, options: { ...o, ...(withTransfers ? { transfers: transferSource(refContract, o.token ?? "") } : {}) } });
  }
  const { records, scan } = await readInstances(rpc, items, null);
  const conflicts: string[] = [];
  const report: string[] = [];
  const out: Record<string, InstanceRecord> = {};
  let refRecord: InstanceRecord | null = null;
  for (const fresh of records) {
    const prev = fresh.contract === refContract ? (previous?.reference.record ?? undefined) : previous?.records[fresh.contract];
    const m = mergeRecord(prev?.contract === fresh.contract ? prev : undefined, fresh);
    for (const c of m.conflicts) conflicts.push(`${fresh.contract}: ${c}`);
    const run = RUNS.find((r) => r.contract === fresh.contract);
    const rec = m.record;
    if (rec.snapshot && run?.transferLabels) {
      for (const t of rec.snapshot.transfers) {
        const label = run.transferLabels[eventKey(t.event)];
        if (label) t.label = label;
      }
    }
    const n = (rec.snapshot?.events ?? rec.events ?? []).length;
    report.push(`${fresh.contract} ${rec.format}${rec.stateFrom ? ` (state kept from ${rec.stateFrom})` : ""}: ${n} events, ${rec.snapshot?.warrants.length ?? rec.older?.warrants.length ?? 0} warrant(s)`);
    if (fresh.contract === refContract) refRecord = rec;
    else out[fresh.contract] = rec;
  }
  const archive: Archive = {
    kind: ARCHIVE_KIND,
    version: ARCHIVE_VERSION,
    network: "testnet",
    takenAt: records[0]?.readAt.iso ?? new Date().toISOString(),
    ledger: scan.to,
    rpc: TESTNET_RPC,
    rpcWindow: { oldestLedger: scan.oldestLedger, latestLedger: scan.to },
    reference: { file: reference, record: refRecord },
    records: out,
    pins: loadPins(root),
  };
  return { archive, conflicts, report };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(`${readFileSync(new URL(import.meta.url), "utf8").split("*/")[0]!.replace(/^\/\*\*?|^ \* ?/gm, "")}\n`);
    return;
  }
  const check = argv.includes("--check");
  const previous = loadArchive();
  process.stdout.write(`Reading ${RUNS.length} demonstration instance(s) and reference/testnet.json from ${TESTNET_RPC} (read-only)...\n`);
  const rpc = makeRpc();
  if (check) {
    if (!previous) throw new Error(`no archive at ${ARCHIVE_PATH}`);
    const { archive } = await takeSnapshot(rpc, null, REPO_ROOT, false);
    let bad = 0;
    const pairs: [string, InstanceRecord][] = [...Object.entries(archive.records), ...(archive.reference.record ? ([[archive.reference.record.contract, archive.reference.record]] as [string, InstanceRecord][]) : [])];
    const archived = (c: string) => (previous.reference.record?.contract === c ? previous.reference.record : previous.records[c]);
    for (const [c, live] of pairs) {
      const a = archived(c);
      if (!a) {
        process.stdout.write(`${c}: not in the archive\n`);
        continue;
      }
      const cmp = compareRecords(a, live);
      process.stdout.write(`${c}: ${cmp.agreement}, ${cmp.factsMatched}/${cmp.factsCompared} facts, ${cmp.events.matched} events matched, ${cmp.events.archiveOnly} archive only, ${cmp.events.newSinceArchive} new\n`);
      for (const d of cmp.differences) process.stdout.write(`  differs: ${d}\n`);
      if (cmp.agreement === "differs") bad += 1;
    }
    process.exitCode = bad > 0 ? 1 : 0;
    return;
  }
  const r = await takeSnapshot(rpc, previous);
  for (const l of r.report) process.stdout.write(`  ${l}\n`);
  if (r.conflicts.length > 0) {
    for (const c of r.conflicts) process.stderr.write(`conflict: ${c}\n`);
    process.stderr.write("The chain contradicts the archive in the repository: nothing was written.\n");
    process.exitCode = 1;
    return;
  }
  writeFileSync(ARCHIVE_PATH, archiveScript(r.archive));
  process.stdout.write(`Wrote ${ARCHIVE_PATH.slice(REPO_ROOT.length + 1)} (ledger ${r.archive.ledger}, ${r.archive.takenAt}).\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    process.stderr.write(`error: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  });
}
