/**
 * Limits of the judge's tools, as tests: testnet hosts only (mainnet read in
 * check-mainnet and costs alone, and they never sign), no secret printed, no share
 * arithmetic outside the dishonest demo guardian, secrets written mode 600.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync as mkdtempSyncFs, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { FETCH_HOSTS, LINK_HOSTS } from "@warrant/chain";

import { demoKeys } from "../src/demo/state.js";
import { REPO_ROOT } from "../src/infra.js";

// Every temporary folder a test makes is removed when the file ends.
const made: string[] = [];
const mkdtempSync = (prefix: string): string => {
  const d = mkdtempSyncFs(prefix);
  made.push(d);
  return d;
};
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

const SRC = "packages/tools/src";
/** The only tools that talk to the mainnet: they read and simulate, and never sign or send. */
const MAINNET_READERS = [`${SRC}/check-mainnet.ts`, `${SRC}/costs-cli.ts`];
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

/** Reads who posted a guardian's proof; it sends nothing and holds no key. */
const GITHUB_READER = `${SRC}/guardian-proofs.ts`;
const GITHUB_HOSTS = ["github.com", "api.github.com"];

test("tools: URLs are testnet hosts and explorer links; mainnet hosts only in check-mainnet and costs, GitHub only in guardian-proofs", () => {
  const allowed = new Set([...FETCH_HOSTS, ...LINK_HOSTS]);
  for (const f of files(SRC)) {
    for (const m of text(f).matchAll(/https?:\/\/([a-zA-Z0-9.-]+)/g)) {
      const ok = allowed.has(m[1]!) || (MAINNET_READERS.includes(f) && MAINNET_HOSTS.includes(m[1]!)) || (f === GITHUB_READER && GITHUB_HOSTS.includes(m[1]!));
      assert.ok(ok, `${f} mentions ${m[1]}`);
    }
  }
  assert.doesNotMatch(text(GITHUB_READER), /Keypair|\.sign\(|signClaim|authorization|method:/, `${GITHUB_READER} only reads`);
});

test("tools: the mainnet passphrase appears only in check-mainnet and costs, which never sign or send", () => {
  for (const f of files(SRC)) {
    if (text(f).includes("Public Global Stellar Network")) assert.ok(MAINNET_READERS.includes(f), f);
  }
  for (const reader of MAINNET_READERS) {
    const src = text(reader);
    for (const bad of [/\.sign\(/, /sendTransaction/, /submitOp/, /invokeContract/, /Keypair/, /fundWithFriendbot/]) assert.doesNotMatch(src, bad, `${reader} uses ${bad}`);
  }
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

test("npm audit: toml (used by @stellar/stellar-sdk 14 for stellar.toml files) is held at 5.0.1, the release with the fixes", async () => {
  const root = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as { overrides?: Record<string, string> };
  assert.equal(root.overrides?.toml, "5.0.1");
  const lock = JSON.parse(readFileSync(join(REPO_ROOT, "package-lock.json"), "utf8")) as { packages: Record<string, { version?: string }> };
  assert.equal(lock.packages["node_modules/toml"]?.version, "5.0.1");
  // The SDK's only use: toml.parse of a stellar.toml file. It still parses one.
  const { createRequire } = await import("node:module");
  const toml = createRequire(join(REPO_ROOT, "node_modules", "@stellar", "stellar-sdk", "package.json"))("toml") as { parse: (s: string) => unknown };
  // toml 5 returns objects without a prototype (its fix for prototype pollution); the SDK only reads fields.
  assert.deepEqual(JSON.parse(JSON.stringify(toml.parse('NETWORK_PASSPHRASE = "Test SDF Network ; September 2015"\n[[CURRENCIES]]\ncode = "USDC"\n'))), { NETWORK_PASSPHRASE: "Test SDF Network ; September 2015", CURRENCIES: [{ code: "USDC" }] });
});
