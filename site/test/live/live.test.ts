/**
 * The archive in the repository against the testnet as it is now: when the
 * RPC answers, every archived instance must agree with the chain (events in
 * the window both cover, and every write-once fact). Older events past the
 * RPC's 7 days stay the archive's alone. Skipped when the RPC cannot be
 * reached.
 *
 * In its own folder so that `npm test`, which runs site/test/*.test.ts, stays
 * without network; `npm run test:site` runs this one too.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { compareRecords } from "../../src/compare.js";
import { readInstances } from "../../src/reader.js";
import { RpcError, makeRpc } from "../../src/rpc.js";
import { RUNS } from "../../src/runs.js";
import { loadArchive } from "../../src/snapshot-cli.js";

test("the archive agrees with the testnet when the testnet answers", { timeout: 300_000 }, async (t) => {
  const archive = loadArchive()!;
  const rpc = makeRpc({ attempts: 3, timeoutMs: 15_000 });
  try {
    await rpc("getHealth");
  } catch (err) {
    if (err instanceof RpcError && (err.transient || err.code === null)) return t.skip(`the testnet RPC did not answer: ${err.message}`);
    throw err;
  }
  const { records } = await readInstances(
    rpc,
    RUNS.map((r) => ({ contract: r.contract, options: { ...(r.labels ? { labels: r.labels } : {}), ...(r.documents ? { documents: r.documents } : {}), ...(r.sealedDocuments ? { sealedDocuments: r.sealedDocuments } : {}), ...(r.publishedDocuments ? { publishedDocuments: r.publishedDocuments } : {}) } })),
    null,
    2,
  );
  const report: string[] = [];
  for (const live of records) {
    const cmp = compareRecords(archive.records[live.contract]!, live);
    report.push(`${live.contract.slice(0, 8)} ${cmp.agreement}: ${cmp.factsMatched}/${cmp.factsCompared} facts, ${cmp.events.matched} events, ${cmp.events.archiveOnly} archive only, ${cmp.events.newSinceArchive} new`);
    assert.notEqual(cmp.agreement, "differs", `${live.contract}: ${cmp.differences.join("; ")}`);
  }
  for (const line of report) t.diagnostic(line);
});
