/**
 * Writes the RPC recordings the site tests replay (site/test/fixtures):
 * one instance on the current build in V080 mode, one in Bound mode with a
 * proof of possession, and one on an older build. Read-only.
 *
 *   npx tsx site/test/record.ts
 */

import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { readInstance } from "../src/reader.js";
import { makeRpc } from "../src/rpc.js";
import { RUNS } from "../src/runs.js";

import { FIXTURES, recording, type Recording } from "./rpc-fixture.js";

export const RECORDED = [
  { file: "rpc-full-demo.json", contract: "CBIVJ4Q4LIM7O74YQCPVZYXDY6JXA6IUPCHCT6U7KBUH3EP4LWN7TMBW" },
  { file: "rpc-pop.json", contract: "CAX2FGFYRCEFF7M3OW6QZA3UMWXVTHPDMHXKURM6SQXKXMZ2EOFXIBMT" },
  { file: "rpc-phase2.json", contract: "CCZYXO4H2QNSSOHCOZ3PMCNP7HUJ7QAJMSE5PNGSZSFZGNJVCAINVVJC" },
];

async function main(): Promise<void> {
  const rpc = makeRpc();
  for (const r of RECORDED) {
    const run = RUNS.find((x) => x.contract === r.contract);
    if (!run) throw new Error(`${r.contract} is not in site/src/runs.ts`);
    const calls: Record<string, unknown> = {};
    // With the run's token, as the page reads it: its wiring is read too (verification of Dec 20, N1).
    await readInstance(recording(rpc, calls), r.contract, { ...(run.token ? { token: run.token } : {}), ...(run.labels ? { labels: run.labels } : {}), ...(run.documents ? { documents: run.documents } : {}), ...(run.sealedDocuments ? { sealedDocuments: run.sealedDocuments } : {}), ...(run.publishedDocuments ? { publishedDocuments: run.publishedDocuments } : {}) });
    const rec: Recording = { note: "Soroban testnet RPC answers recorded by site/test/record.ts; replayed by the site tests.", contract: r.contract, recordedAt: new Date().toISOString(), calls };
    writeFileSync(join(FIXTURES, r.file), `${JSON.stringify(rec, null, 1)}\n`);
    process.stdout.write(`${r.file}: ${Object.keys(calls).length} calls\n`);
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
