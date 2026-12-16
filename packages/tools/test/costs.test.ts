/**
 * docs/COSTS.md quotes measured fees. Every fee it quotes next to a
 * transaction of the recorded demo must be the fee that transaction paid
 * (fixtures/demo/snapshot.json, read from the chain), so the document cannot
 * drift from the measurement.
 */

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { REPO_ROOT } from "../src/infra.js";
import { xlmText } from "../src/report.js";
import { parseSnapshot } from "../src/snapshot.js";

const DOC = join(REPO_ROOT, "docs", "COSTS.md");
const SNAP = join(REPO_ROOT, "fixtures", "demo", "snapshot.json");

test("docs/COSTS.md quotes the fee each recorded transaction really paid", { skip: !existsSync(SNAP) }, () => {
  assert.ok(existsSync(DOC), "docs/COSTS.md is missing");
  const doc = readFileSync(DOC, "utf8");
  const s = parseSnapshot(readFileSync(SNAP, "utf8"), "snapshot.json");
  const fee = new Map(s.txs.map((t) => [t.hash, BigInt(t.feeCharged)]));
  let checked = 0;
  for (const line of doc.split("\n")) {
    for (const m of line.matchAll(/stellar\.expert\/explorer\/testnet\/tx\/([0-9a-f]{64})/g)) {
      const f = fee.get(m[1]!);
      if (f === undefined) continue;
      assert.ok(line.includes(`| ${xlmText(f)} |`), `${m[1]!.slice(0, 12)}: the row must quote ${xlmText(f)} XLM\n${line}`);
      checked += 1;
    }
  }
  assert.ok(checked >= 10, `only ${checked} fees of the recording are quoted`);
  assert.match(doc, /Measured on 2026-12-16/);
  assert.match(doc, /testnet/i);
});

test("docs/COSTS.md per-warrant total is the sum of the warrant transactions of the recording", { skip: !existsSync(SNAP) }, async () => {
  const { costGroup } = await import("../src/report.js");
  const s = parseSnapshot(readFileSync(SNAP, "utf8"), "snapshot.json");
  const sum = s.txs.filter((t) => costGroup(t) === "Warrants").reduce((a, t) => a + BigInt(t.feeCharged), 0n);
  assert.match(readFileSync(DOC, "utf8"), new RegExp(`\\| \\*\\*${xlmText(sum).replace(".", "\\.")}\\*\\* \\|`));
});
