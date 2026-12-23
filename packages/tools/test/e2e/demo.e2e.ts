/**
 * End to end on the testnet: `npm run demo` in a fresh folder, then again
 * (it must resume without sending anything), then a TEST ORACLE that exists
 * only here: two guardians' shares are combined into the auditor key k (no
 * production path does this) and the SDK's auditTransfer(k, transfer 1) must
 * equal what the authority opened through the warrant.
 *
 *   npm run test:e2e                              (fresh demo, about 6 minutes, needs Friendbot)
 *   WARRANT_DEMO_E2E_DIR=.warrant-demo npm run test:e2e   (check a demo that already ran)
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { RpcTransferLookup, loadInstance, registryKey } from "@warrant/chain";
import { fromHex, toHex } from "@warrant/core";
import { H, auditTransfer, pointToBytes, scalarMul } from "@warrant/confidential-token-sdk";

import { reconstructSecretTestOnly } from "../../../core/test/helpers.js";
import { loadShare } from "../../../guardian/src/secrets.js";
import { REPO_ROOT } from "../../src/infra.js";
import type { DemoState } from "../../src/demo/state.js";

function run(script: string, args: string[], env: Record<string, string>): Promise<{ code: number; out: string }> {
  return new Promise((res) => {
    const c = spawn(process.execPath, ["--import", "tsx", script, ...args], { cwd: REPO_ROOT, env: { ...process.env, NO_COLOR: "1", ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    c.stdout.on("data", (b: Buffer) => {
      out += b.toString();
      process.stdout.write(b);
    });
    c.stderr.on("data", (b: Buffer) => (out += b.toString()));
    c.on("close", (code) => res({ code: code ?? 1, out }));
  });
}

test("npm run demo on the testnet: ten steps, resumable, and the opening equals auditTransfer (test oracle)", { timeout: 40 * 60_000 }, async () => {
  const given = process.env.WARRANT_DEMO_E2E_DIR;
  const dir = given ? resolve(given) : join(mkdtempSync(join(tmpdir(), "warrant-demo-e2e-")), "demo");
  const env = { WARRANT_DEMO_DIR: dir };
  if (!given) {
    const first = await run("packages/tools/src/demo/main.ts", [], env);
    assert.equal(first.code, 0, first.out.slice(-3000));
    for (let n = 1; n <= 10; n += 1) assert.match(first.out, new RegExp(`\\[${n}/10\\]`));
    assert.match(first.out, /done in \d+/);
    assert.match(first.out, /reads Carol's side of transfer 3: amount 9\.9 XLM/);
    assert.match(first.out, /transfer 2 with guardian 2's smuggled partial: fails/);
  }
  const before = JSON.parse(readFileSync(join(dir, "state.json"), "utf8")) as DemoState;
  assert.equal(before.done, true);

  // Resume: everything is already on chain, so nothing new is sent.
  const again = await run("packages/tools/src/demo/main.ts", [], env);
  assert.equal(again.code, 0, again.out.slice(-3000));
  assert.match(again.out, /already finished/);
  const after = JSON.parse(readFileSync(join(dir, "state.json"), "utf8")) as DemoState;
  assert.deepEqual(after.txs.map((t) => t.hash), before.txs.map((t) => t.hash));

  // TEST ORACLE (tests only): k from two shares, then the SDK's own auditTransfer.
  const inst = loadInstance(join(dir, "instance.json"));
  assert.ok(inst.deployed);
  const shares = [1, 2].map((i) => [i, loadShare(join(dir, `guardian-${i}`), inst.contract)!.share] as const);
  const k = reconstructSecretTestOnly(new Map(shares));
  const reg = await registryKey(inst.registry, inst.auditorId);
  assert.equal(toHex(reg!), toHex(pointToBytes(scalarMul(k, H))), "the oracle's k is the registry key's secret");
  const t1 = await new RpcTransferLookup(inst.token).transferAt({ txHash: fromHex(after.transfers[0]!.hash!), eventIndex: 0 });
  assert.ok(t1);
  const sdk = auditTransfer(k, t1.transfer);
  const ev = JSON.parse(readFileSync(join(dir, `evidence-warrant-${after.warrantId}.json`), "utf8")) as { amount: string; rTransfer: string };
  assert.equal(sdk.amount.toString(), ev.amount);
  assert.equal(sdk.rTransfer.toString(), ev.rTransfer);
  assert.equal(sdk.amount.toString(), after.opened!.amount);
  assert.equal(sdk.senderBalance.toString(), after.opened!.senderBalance);
  assert.equal(sdk.channelsAgree, true);
  assert.equal(sdk.amount, 250_000_000n);

  // The independent verifier agrees, live.
  const v = await run("packages/tools/src/verify.ts", ["--instance", join(dir, "instance.json"), "--evidence", join(dir, `evidence-warrant-${after.warrantId}.json`)], env);
  assert.equal(v.code, 0, v.out.slice(-3000));
  assert.match(v.out, /0 failed/);
  assert.match(v.out, /ACCEPTED/);
  assert.ok(existsSync(join(dir, "warrant-report.html")));
});
