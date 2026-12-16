/**
 * npm run demo and npm run doctor deploy the last Warrant pin of
 * deployments/warrant-wasm.json, from the copy in wasm/warrant/. That build
 * must be the contract the rest of the code talks to: the guardian command
 * calls contract functions that an older build does not have, and the demo
 * then stops halfway (HostError: Error(WasmVm, MissingValue)).
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { REPO_ROOT, wasmBytes, warrantPin } from "../src/infra.js";

/** Node's WebAssembly global (the project's TypeScript lib has no DOM types). */
const wasm = (globalThis as unknown as { WebAssembly: { Module: { new (bytes: Uint8Array): object; exports(m: object): { name: string }[] } } }).WebAssembly;

test("the pinned Warrant wasm exports every contract function the chain client calls", () => {
  const client = readFileSync(join(REPO_ROOT, "packages/chain/src/client.ts"), "utf8");
  const called = new Set([...client.matchAll(/this\.(?:read|write)\((?:signer, )?"([a-z0-9_]+)"/g)].map((m) => m[1]!));
  assert.ok(called.has("request_extension") && called.has("open_warrant"), "the client calls were not found in client.ts");
  const exported = new Set(wasm.Module.exports(new wasm.Module(wasmBytes("warrant").bytes)).map((e) => e.name));
  const missing = [...called].filter((f) => !exported.has(f)).sort();
  assert.deepEqual(missing, [], `pin ${warrantPin().name} lacks ${missing.join(", ")}`);
});

test("the last Warrant pin was built from the contract source of this commit", () => {
  const pin = warrantPin();
  // The tests in src/test do not enter the wasm; every other file of the crate does.
  const changed = execFileSync(
    "git",
    ["diff", "--name-only", pin.commit, "HEAD", "--", "contracts/warrant/src", "contracts/warrant/Cargo.toml", "contracts/warrant/Cargo.lock", ":(exclude)contracts/warrant/src/test"],
    { cwd: REPO_ROOT },
  )
    .toString()
    .trim();
  assert.equal(changed, "", `the contract changed after pin ${pin.name} (${pin.commit.slice(0, 7)}); deploy it and add a pin:\n${changed}`);
});
