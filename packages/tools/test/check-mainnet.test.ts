/**
 * npm run check-mainnet (src/check-mainnet.ts) on recorded mainnet answers:
 * the wasm identity check, who controls the auditor key, the adoption plan
 * and the unsigned simulation. Nothing in it can sign.
 */

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { REMURA, RecordedPort, checkMainnet, type Recording } from "../src/check-mainnet.js";
import { REPO_ROOT, wasmBytes } from "../src/infra.js";

const ADMIN = "GCILSMVUOUEPYFNY5EDVBOL4P4YGELKZLMZOHL2VL5OD54NJG5BC5EZG";

function recording(over: Partial<Recording["answers"]> = {}): Recording {
  const answers: Recording["answers"] = {
    passphrase: "Public Global Stellar Network ; September 2015",
    latestLedger: 66018069,
    [`wasm:${REMURA.verifier}`]: wasmBytes("verifier").sha256,
    [`wasm:${REMURA.registry}`]: wasmBytes("registry").sha256,
    [`wasm:${REMURA.token}`]: wasmBytes("token").sha256,
    [`read:${REMURA.verifier}:get_admin:[]`]: { value: null },
    [`read:${REMURA.registry}:get_admin:[]`]: { value: ADMIN },
    [`read:${REMURA.registry}:get_existing_roles:[]`]: { value: ["manager"] },
    [`read:${REMURA.registry}:get_role_member_count:[{"sym":"manager"}]`]: { value: 1 },
    [`read:${REMURA.registry}:get_role_member:[{"sym":"manager"},{"u32":0}]`]: { value: ADMIN },
    [`read:${REMURA.registry}:get_key:[{"u32":0}]`]: { value: "29c42dd0db3884ea66c0".padEnd(128, "0") },
    [`read:${REMURA.registry}:get_key:[{"u32":1}]`]: { error: "HostError: Error(Contract, #3301)" },
    [`read:${REMURA.registry}:get_key:[{"u32":2}]`]: { error: "HostError: Error(Contract, #3301)" },
    [`read:${REMURA.registry}:get_key:[{"u32":3}]`]: { error: "HostError: Error(Contract, #3301)" },
    [`read:${REMURA.token}:get_admin:[]`]: { value: ADMIN },
    [`read:${REMURA.token}:get_existing_roles:[]`]: { value: ["freezer", "config_manager"] },
    [`read:${REMURA.token}:compliance_config:[]`]: { value: { policy: null, sac_passthrough: true } },
    [`account:${ADMIN}`]: { thresholds: { low: 2, med: 2, high: 2 }, signers: [{ key: "GA1", weight: 1 }, { key: "GA2", weight: 1 }, { key: ADMIN, weight: 1 }] },
    "simulate:grant_role": { ok: true, minResourceFee: "123456", auth: [ADMIN] },
    ...over,
  };
  return { recordedAt: "2026-12-16T02:00:00Z", answers };
}

async function run(r: Recording): Promise<{ code: number; text: string }> {
  const out: string[] = [];
  const code = await checkMainnet(new RecordedPort(r), (l) => out.push(l));
  return { code, text: out.join("\n") };
}

test("identical wasm, the registry's admin and managers, the auditor keys, the token's admin: exit 0", async () => {
  const { code, text } = await run(recording());
  assert.equal(code, 0, text);
  assert.match(text, /read-only/i);
  assert.match(text, /verifier .*v0\.8\.0/);
  assert.match(text, /registry .*v0\.8\.0/);
  assert.match(text, /token .*v0\.8\.0/);
  assert.ok(text.includes(ADMIN));
  assert.match(text, /2 of 3/);
  assert.match(text, /auditor id 0: key 29c42dd0/);
  assert.match(text, /ids? 1.*no key/);
  assert.match(text, /freezer, config_manager/);
});

test("the adoption plan names the registry, the admin and both ways to adopt", async () => {
  const { text } = await run(recording());
  assert.match(text, /grant_role\(/);
  assert.match(text, /rotate_key\(0/);
  assert.match(text, /register_key\(1/);
  assert.ok(text.includes(REMURA.registry));
  assert.match(text, /testnet only/i);
});

test("the adoption transaction is simulated unsigned and nothing is sent", async () => {
  const { text } = await run(recording());
  assert.match(text, /simulat/i);
  assert.match(text, /0\.0123456 XLM/);
  assert.match(text, /not signed/i);
  assert.match(text, /nothing was signed or sent/i);
});

test("a different wasm on mainnet is reported and exits 1", async () => {
  const { code, text } = await run(recording({ [`wasm:${REMURA.token}`]: "00".repeat(32) }));
  assert.equal(code, 1);
  assert.match(text, /token .*NOT the v0\.8\.0/);
});

test("a wrong network passphrase stops before reading anything else", async () => {
  const { code, text } = await run(recording({ passphrase: "Test SDF Network ; September 2015" }));
  assert.equal(code, 2);
  assert.match(text, /not the mainnet/i);
});

test("the recorded real answers in fixtures/mainnet replay clean", { skip: !existsSync(join(REPO_ROOT, "fixtures/mainnet/remura.json")) }, async () => {
  const r = JSON.parse(readFileSync(join(REPO_ROOT, "fixtures/mainnet/remura.json"), "utf8")) as Recording;
  const { code, text } = await run(r);
  assert.equal(code, 0, text);
});

test("step 6 of the plan: the admin gives up the ADMIN role (renounce_admin) after revoking manager from everyone but Warrant, as docs/THREAT_MODEL.md says; its manager role alone is not enough", async () => {
  const { text } = await run(recording());
  const step6 = text.split("\n").slice(text.split("\n").findIndex((l) => /^\s*6\. /.test(l))).join("\n");
  assert.match(step6, /renounce_admin/);
  assert.match(step6, /revoke_role/);
  assert.match(step6, /get_role_admin/);
  assert.ok(step6.includes(ADMIN), "names today's manager (the admin itself)");
  assert.match(step6, /manager role alone is not enough/i);
  assert.match(step6, /cannot be undone/i);
  assert.doesNotMatch(text, /renounces its own manager role \(renounce_role\)\.$/m);
});
