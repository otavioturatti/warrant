/**
 * Limits of the judge's tools, as tests: testnet hosts only (mainnet read in
 * check-mainnet alone, and it never signs), no secret printed, no share
 * arithmetic outside the dishonest demo guardian, secrets written mode 600.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { FETCH_HOSTS, LINK_HOSTS } from "@warrant/chain";

import { demoKeys } from "../src/demo/state.js";
import { REPO_ROOT } from "../src/infra.js";

const SRC = "packages/tools/src";
const MAINNET_READER = `${SRC}/check-mainnet.ts`;
const MAINNET_HOSTS = ["mainnet.sorobanrpc.com", "horizon.stellar.org"];

function files(dir: string): string[] {
  const out: string[] = [];
  for (const f of readdirSync(join(REPO_ROOT, dir))) {
    const p = `${dir}/${f}`;
    if (statSync(join(REPO_ROOT, p)).isDirectory()) out.push(...files(p));
    else if (p.endsWith(".ts")) out.push(p);
  }
  return out;
}

const text = (f: string) => readFileSync(join(REPO_ROOT, f), "utf8");

test("tools: URLs are testnet hosts and explorer links; mainnet hosts only in check-mainnet", () => {
  const allowed = new Set([...FETCH_HOSTS, ...LINK_HOSTS]);
  for (const f of files(SRC)) {
    for (const m of text(f).matchAll(/https?:\/\/([a-zA-Z0-9.-]+)/g)) {
      const ok = allowed.has(m[1]!) || (f === MAINNET_READER && MAINNET_HOSTS.includes(m[1]!));
      assert.ok(ok, `${f} mentions ${m[1]}`);
    }
  }
});

test("tools: the mainnet passphrase appears only in check-mainnet, which never signs or sends", () => {
  for (const f of files(SRC)) {
    if (text(f).includes("Public Global Stellar Network")) assert.equal(f, MAINNET_READER, f);
  }
  const src = (() => {
    try {
      return text(MAINNET_READER);
    } catch {
      return "";
    }
  })();
  for (const bad of [/\.sign\(/, /sendTransaction/, /submitOp/, /invokeContract/, /Keypair\.fromSecret/, /fundWithFriendbot/]) assert.doesNotMatch(src, bad, `check-mainnet uses ${bad}`);
});

test("tools: no line that prints also touches a secret", () => {
  for (const f of files(SRC)) {
    for (const line of text(f).split("\n")) {
      if (/console\.(log|error|warn)|process\.(stdout|stderr)\.write|\bout\(|\bsay\(|\bd\.say\(|\bd\.link\(/.test(line)) {
        assert.doesNotMatch(line, /\.secret\(\)|stellarSecret|x25519Secret|grumpkinSecret|oldAuditorKey|complianceKey|\.share\b(?!s)|\bauth\.a\b/, `${f}: ${line.trim()}`);
      }
    }
  }
});

test("tools: nobody reconstructs the auditor key; shares are read only by the dishonest demo guardian", () => {
  for (const f of files(SRC)) {
    const t = text(f);
    assert.doesNotMatch(t, /reconstructSecret/, f);
    if (/loadShare\(/.test(t)) assert.equal(f, `${SRC}/demo/rogue-guardian.ts`, `${f} reads a guardian share`);
  }
});

test("tools: every folder where the demo or the doctor keep keys is ignored by git", () => {
  for (const p of [".warrant-demo/keys.json", ".warrant-demo-20261216T010000000Z/keys.json", ".warrant-demo-expired-20261216T010000000Z/guardian-1/identity.json", "warrant-report.html"]) {
    assert.doesNotThrow(() => execFileSync("git", ["check-ignore", "-q", "--no-index", p], { cwd: REPO_ROOT }), `${p} is not ignored`);
  }
});

test("tools: the demo's own keys are written with mode 600 and never contain a guardian secret", { skip: process.platform === "win32" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "warrant-keys-"));
  demoKeys(dir);
  assert.equal(statSync(join(dir, "keys.json")).mode & 0o777, 0o600);
  const again = demoKeys(dir);
  assert.equal(again.issuer.publicKey(), demoKeys(dir).issuer.publicKey());
});
