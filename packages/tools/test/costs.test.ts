/**
 * docs/COSTS.md quotes measured fees and mainnet estimates. Every fee it
 * quotes next to a transaction of the recorded demo must be the fee that
 * transaction paid (fixtures/demo/snapshot.json, read from the chain), rounded
 * as written; every mainnet figure must come from the recomputation in
 * contracts/warrant/evidence/costs-mainnet.json (npm run costs -- --write);
 * and no table carries more digits than a reader can use.
 */

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { currentBuildSource } from "../src/costs-cli.js";
import { REPO_ROOT, warrantPin } from "../src/infra.js";
import { parseSnapshot } from "../src/snapshot.js";

const DOC = join(REPO_ROOT, "docs", "COSTS.md");
const SNAP = join(REPO_ROOT, "fixtures", "demo", "snapshot.json");
const EST = join(REPO_ROOT, "contracts", "warrant", "evidence", "costs-mainnet.json");

/** Stroops as XLM with `digits` decimals, rounded half up. */
function xlmRounded(stroops: bigint, digits: number): string {
  const unit = 10n ** BigInt(7 - digits);
  const q = (stroops + unit / 2n) / unit;
  const s = q.toString().padStart(digits + 1, "0");
  return digits === 0 ? s : `${s.slice(0, -digits)}.${s.slice(-digits)}`;
}

test("xlmRounded rounds stroops half up", () => {
  assert.equal(xlmRounded(41_295_639n, 4), "4.1296");
  assert.equal(xlmRounded(79_034n, 4), "0.0079");
  assert.equal(xlmRounded(890_262_706n, 2), "89.03");
  assert.equal(xlmRounded(5_000n, 3), "0.001");
  assert.equal(xlmRounded(861_244_112n, 1), "86.1");
});

test("docs/COSTS.md quotes the fee each recorded transaction really paid, to four decimals", { skip: !existsSync(SNAP) }, () => {
  const doc = readFileSync(DOC, "utf8");
  const s = parseSnapshot(readFileSync(SNAP, "utf8"), "snapshot.json");
  const fee = new Map(s.txs.map((t) => [t.hash, BigInt(t.feeCharged)]));
  let checked = 0;
  for (const line of doc.split("\n")) {
    for (const m of line.matchAll(/stellar\.expert\/explorer\/testnet\/tx\/([0-9a-f]{64})/g)) {
      const f = fee.get(m[1]!);
      if (f === undefined) continue;
      assert.ok(line.includes(`| ${xlmRounded(f, 4)} |`), `${m[1]!.slice(0, 12)}: the row must quote ${xlmRounded(f, 4)} XLM\n${line}`);
      checked += 1;
    }
  }
  assert.ok(checked >= 10, `only ${checked} fees of the recording are quoted`);
  assert.match(doc, /Measured on 2026-12-20/);
  assert.match(doc, /testnet/i);
});

test("docs/COSTS.md per-warrant total is the sum of the warrant transactions of the recording", { skip: !existsSync(SNAP) }, async () => {
  const { costGroup } = await import("../src/report.js");
  const s = parseSnapshot(readFileSync(SNAP, "utf8"), "snapshot.json");
  const sum = s.txs.filter((t) => costGroup(t) === "Warrants").reduce((a, t) => a + BigInt(t.feeCharged), 0n);
  assert.match(readFileSync(DOC, "utf8"), new RegExp(`\\| \\*\\*${xlmRounded(sum, 4).replace(".", "\\.")}\\*\\* \\|`));
});

test("no table in docs/COSTS.md has a figure with more than four decimals", () => {
  const rows = readFileSync(DOC, "utf8").split("\n").filter((l) => l.startsWith("|"));
  assert.ok(rows.length > 10);
  for (const r of rows) assert.doesNotMatch(r, /\d\.\d{5,}/, r);
});

interface Estimate {
  testnet: { rentRatePer1Kb: string };
  mainnet: { rentRatePer1Kb: string; params: { minPersistentTtl: number } };
  simulationMargin: { min: number; max: number };
  warrantCode: { billedBytes: number; wasm30Days: { mainnet: string; testnetAtCurrentRate: string } };
  simulations: { mainnetUpload: { minResourceFee: string; chargedEstimate: string } };
  groups: { id: string; runs: { testnetFee: string; testnetFeeAtCurrentRate: string | null; mainnet: { low: string; high: string }; complete: boolean }[] }[];
  transactions: { hash: string; rentReproduced?: boolean; feeCharged: string | null }[];
}

test("the mainnet figures of docs/COSTS.md are the ones npm run costs computed, from transactions it reproduced to the stroop", { skip: !existsSync(EST) }, () => {
  const doc = readFileSync(DOC, "utf8");
  const e = JSON.parse(readFileSync(EST, "utf8")) as Estimate;
  const available = e.transactions.filter((t) => t.feeCharged !== null);
  assert.ok(available.length >= 50, `${available.length} transactions recomputed`);
  assert.deepEqual(available.filter((t) => !t.rentReproduced).map((t) => t.hash), [], "every recomputed transaction's rent matches what it paid");
  const say = (stroops: string, digits: number) => xlmRounded(BigInt(stroops), digits);
  assert.ok(doc.includes(say(e.simulations.mainnetUpload.minResourceFee, 2)), "the simulated upload fee");
  assert.ok(doc.includes(say(e.simulations.mainnetUpload.chargedEstimate, 1)), "the upload's computed charge");
  assert.ok(doc.includes(say(e.warrantCode.wasm30Days.mainnet, 1)), "30 days of wasm on the mainnet");
  assert.ok(doc.includes(e.warrantCode.billedBytes.toLocaleString("en-US")), "the billed size of the code entry");
  for (const id of ["adopt", "dkg", "pop", "warrant", "extension", "authority"]) {
    const g = e.groups.find((x) => x.id === id);
    assert.ok(g && g.runs.every((r) => r.complete), `group ${id} is complete`);
    const low = g!.runs.map((r) => BigInt(r.mainnet.low)).reduce((a, b) => (b < a ? b : a));
    const high = g!.runs.map((r) => BigInt(r.mainnet.high)).reduce((a, b) => (b > a ? b : a));
    const text = low === high || xlmRounded(low, 2) === xlmRounded(high, 2) ? `| ${xlmRounded(low, 2)} |` : `| ${xlmRounded(low, 2)} to ${xlmRounded(high, 2)} |`;
    assert.ok(doc.includes(text), `group ${id}: the summary must quote ${text}`);
  }
  assert.ok(doc.includes(`${e.simulationMargin.min.toFixed(2)}`), "the simulation margin");
});

test("the testnet ranges of docs/COSTS.md run from what was paid to the same changes at the rate npm run costs read", { skip: !existsSync(EST) }, () => {
  const doc = readFileSync(DOC, "utf8");
  const e = JSON.parse(readFileSync(EST, "utf8")) as Estimate;
  const rate = Number(e.testnet.rentRatePer1Kb).toLocaleString("en-US");
  assert.ok(doc.includes(`| ${rate} (`), `the settings table quotes the testnet rate npm run costs read, ${rate}`);
  for (const id of ["upload", "adopt", "dkg", "pop", "authority", "warrant", "extension", "instance30", "wasm30"]) {
    const g = e.groups.find((x) => x.id === id)!;
    const paid = g.runs.map((r) => BigInt(r.testnetFee));
    const all = [...paid, ...g.runs.filter((r) => r.testnetFeeAtCurrentRate !== null).map((r) => BigInt(r.testnetFeeAtCurrentRate!))];
    const low = xlmRounded(paid.reduce((a, b) => (b < a ? b : a)), 2);
    const high = xlmRounded(all.reduce((a, b) => (b > a ? b : a)), 2);
    const text = low === high ? `| ${low} |` : `| ${low} to ${high} |`;
    assert.ok(doc.includes(text), `group ${id}: the testnet range must be ${text}`);
  }
});

test("the code entry of the current pinned build is billed from its own upload, and COSTS.md names the build of each run", { skip: !existsSync(EST) }, () => {
  // Before Dec 20 npm run costs solved the billed size of the code entry from
  // the upload of warrant-phase4 but keyed it by the current pin's hash, so
  // after the pin of warrant-dec20 that upload, its first deploy and the
  // 30-day renewal of the wasm were not reproduced, and the current build's
  // own upload was not measured at all.
  const pin = warrantPin();
  const source = currentBuildSource();
  assert.ok(source, `an evidence file with the upload of ${pin.name} (testnet-pop-guardians*.json)`);
  const e = JSON.parse(readFileSync(EST, "utf8")) as Estimate & {
    warrantCode: { wasmSha256: string; billedBytesByCode: Record<string, number> };
    transactions: { hash: string; codeWritten?: string; rentReproduced?: boolean; feeCharged: string | null }[];
    groups: { id: string; runs: { run: string }[] }[];
  };
  assert.equal(e.warrantCode.wasmSha256, pin.sha256, "the code entry priced is the current pin's");
  const upload = e.transactions.find((t) => t.codeWritten === pin.sha256);
  assert.ok(upload?.rentReproduced, `the upload of ${pin.name} is measured and reproduced to the stroop`);
  assert.equal(e.warrantCode.billedBytes, e.warrantCode.billedBytesByCode[pin.sha256], "the billed size is solved from that upload");
  for (const t of e.transactions.filter((x) => x.codeWritten)) assert.ok(t.rentReproduced, `upload ${t.hash} reproduced with the size of its own code`);
  for (const id of ["upload", "deployFirst", "dkg", "pop"]) {
    assert.ok(e.groups.find((g) => g.id === id)!.runs.some((r) => r.run.includes(pin.name)), `group ${id} has a run of ${pin.name}`);
  }
  const doc = readFileSync(DOC, "utf8");
  for (const name of [pin.name, "warrant-phase4"]) assert.ok(doc.includes(`\`${name}\``), `docs/COSTS.md names the build ${name}`);
});
