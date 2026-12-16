/**
 * `npm run operator` for an instance bound to the #983 auditor registry: the
 * operator deploys in bound mode (--mode bound) and binds the auditor id to
 * the new contract when it holds the registry\x27s manager role (bind_auditor),
 * or later with `bind`. The proof-of-possession round then opens by itself
 * when the DKG confirms, and the guardians run it with the same commands.
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { parseCommandLine } from "../../cli/src/args.js";
import { registryModeArg } from "../../cli/src/mode.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");

test("--mode picks the registry mode of a new instance: v080 by default, bound for the #983 registry", () => {
  const mode = (...a: string[]) => registryModeArg(parseCommandLine(["deploy", ...a]));
  assert.equal(mode(), "V080");
  assert.equal(mode("--mode", "v080"), "V080");
  assert.equal(mode("--mode", "bound"), "Bound");
  assert.equal(mode("--mode=Bound"), "Bound");
  assert.throws(() => mode("--mode", "both"), /--mode must be v080 or bound/);
});

test("the operator\x27s help shows how to deploy in bound mode and how to bind later", () => {
  const r = spawnSync(process.execPath, ["--import", "tsx", "packages/cli/src/operator.ts", "--help"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /--mode v080\|bound/);
  assert.match(r.stdout, /npm run operator -- bind/);
  assert.match(r.stdout, /bind_auditor/);
});
