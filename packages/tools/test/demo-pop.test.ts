/**
 * npm run demo:pop writes its run to .warrant-demo/pop (not versioned)
 * unless --record asks to replace the versioned evidence, and step 5 shows
 * why the manager's rotate_key is refused, from a simulation with
 * authorization enforced, before the transaction fails on chain.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { popOutput } from "../../../examples/pop/output.js";
import { REPO_ROOT } from "../src/infra.js";

test("demo:pop writes to .warrant-demo/pop by default (or WARRANT_DEMO_DIR), and into the versioned evidence only with --record", () => {
  const o = popOutput([], {});
  assert.equal(o.json, join(REPO_ROOT, ".warrant-demo", "pop", "testnet-pop.json"));
  assert.equal(o.log, join(REPO_ROOT, ".warrant-demo", "pop", "testnet-pop.log"));
  assert.equal(o.recorded, false);
  assert.equal(popOutput([], { WARRANT_DEMO_DIR: "elsewhere" }).json, join(resolve("elsewhere"), "pop", "testnet-pop.json"));
  const r = popOutput(["--record"], {});
  assert.equal(r.json, join(REPO_ROOT, "contracts", "warrant", "evidence", "testnet-pop.json"));
  assert.equal(r.recorded, true);
  assert.match(readFileSync(join(REPO_ROOT, ".gitignore"), "utf8"), /^\.warrant-demo\/$/m);
});

test("demo-pop.ts writes only where popOutput says, and step 5 prints the enforced simulation's reason", () => {
  const src = readFileSync(join(REPO_ROOT, "examples/pop/demo-pop.ts"), "utf8");
  assert.doesNotMatch(src, /contracts\/warrant\/evidence\/testnet-pop/);
  assert.match(src, /popOutput\(process\.argv/);
  assert.match(src, /simulateEnforced\(issuer\.publicKey\(\), registry\.contractId, "rotate_key"/);
  assert.match(src, /failure\.line/);
  assert.match(src, /--record/);
});
