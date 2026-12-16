/**
 * What a guardian's own assistant checks before running the command
 * (the guardian guide for AI assistants, limit 6), as tests: no install
 * scripts, only testnet hosts, no secret printed, no share arithmetic.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { FETCH_HOSTS, LINK_HOSTS, MAINNET_PASSPHRASE } from "@warrant/chain";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const SRC_DIRS = ["packages/guardian/src", "packages/chain/src", "packages/cli/src"];

function files(dir: string): string[] {
  const out: string[] = [];
  for (const f of readdirSync(join(ROOT, dir))) {
    const p = `${dir}/${f}`;
    if (statSync(join(ROOT, p)).isDirectory()) out.push(...files(p));
    else if (p.endsWith(".ts")) out.push(p);
  }
  return out;
}

test("safety: no package.json of the repository (vendored SDK included) has an install-time script", () => {
  const pkgs = ["package.json", "vendor/confidential-sdk/package.json", ...readdirSync(join(ROOT, "packages")).map((p) => `packages/${p}/package.json`)];
  for (const p of pkgs) {
    const scripts = (JSON.parse(readFileSync(join(ROOT, p), "utf8")) as { scripts?: Record<string, string> }).scripts ?? {};
    for (const k of ["preinstall", "install", "postinstall", "prepare", "prepublish", "preprepare", "postprepare"]) assert.equal(scripts[k], undefined, `${p} has a "${k}" script`);
  }
});

test("safety: the vendored SDK is usable without running any script (its build output is versioned)", () => {
  const tracked = execFileSync("git", ["ls-files", "vendor/confidential-sdk/dist"], { cwd: ROOT, encoding: "utf8" });
  for (const f of ["vendor/confidential-sdk/dist/index.js", "vendor/confidential-sdk/dist/index.d.ts", "vendor/confidential-sdk/dist/proving/artifacts.js", "vendor/confidential-sdk/dist/state/json-store.js"]) {
    assert.ok(tracked.split("\n").includes(f), `${f} is not in git`);
  }
});

test("safety: the root package exposes the guardian command the guides use", () => {
  const scripts = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;
  assert.match(scripts.guardian ?? "", /packages\/guardian\/src\/main\.ts/);
});

test("safety: the only URLs in the command sources are testnet RPC, Horizon, Friendbot and explorer links", () => {
  assert.deepEqual([...FETCH_HOSTS].sort(), ["friendbot.stellar.org", "horizon-testnet.stellar.org", "soroban-testnet.stellar.org"]);
  const allowed = new Set([...FETCH_HOSTS, ...LINK_HOSTS]);
  for (const f of SRC_DIRS.flatMap(files)) {
    const text = readFileSync(join(ROOT, f), "utf8");
    for (const m of text.matchAll(/https?:\/\/([a-zA-Z0-9.-]+)/g)) assert.ok(allowed.has(m[1]!), `${f} mentions ${m[1]}`);
  }
});

test("safety: the mainnet passphrase appears only where it is refused", () => {
  for (const f of SRC_DIRS.flatMap(files)) {
    const text = readFileSync(join(ROOT, f), "utf8");
    if (text.includes("Public Global Stellar Network")) assert.equal(f, "packages/chain/src/network.ts", f);
  }
  assert.match(MAINNET_PASSPHRASE, /Public Global/);
});

test("safety: no command source prints a secret field or interpolates scalar shares", () => {
  for (const f of SRC_DIRS.flatMap(files)) {
    const text = readFileSync(join(ROOT, f), "utf8");
    for (const line of text.split("\n")) {
      if (/console\.(log|error|warn)|process\.stdout\.write|\bout\(|\bsay\(/.test(line)) assert.doesNotMatch(line, /\.secret\(\)|stellarSecret|x25519Secret|\.share\b(?!s)|coefficients/, `${f}: ${line.trim()}`);
    }
    assert.doesNotMatch(text, /reconstructSecret|lagrangeAtZero\([^)]*\)\s*;?\s*[^\n]*\.share/, f);
  }
});

test("safety: the writes stay in the home folder or the instance file", () => {
  for (const f of files("packages/guardian/src")) {
    const text = readFileSync(join(ROOT, f), "utf8");
    if (/writeFileSync|renameSync|mkdirSync|rmSync|unlinkSync/.test(text)) assert.ok(["packages/guardian/src/home.ts"].includes(f), `${f} writes files directly`);
  }
});

test("safety: outside the home folder only the backup file a guardian names is written, never over an existing file", () => {
  const users = files("packages/guardian/src").filter((f) => /\bwriteNewFile\(/.test(readFileSync(join(ROOT, f), "utf8")) && f !== "packages/guardian/src/home.ts");
  assert.deepEqual(users, ["packages/guardian/src/keystore/backup.ts"]);
  assert.match(readFileSync(join(ROOT, "packages/guardian/src/home.ts"), "utf8"), /openSync\(path, "wx", 0o600\)/);
});

test("safety: only keystore/run.ts starts other programs, without a shell, and only the system keystore tools", () => {
  for (const f of SRC_DIRS.flatMap(files)) {
    if (/node:child_process/.test(readFileSync(join(ROOT, f), "utf8"))) assert.equal(f, "packages/guardian/src/keystore/run.ts", `${f} starts programs`);
  }
  const run = readFileSync(join(ROOT, "packages/guardian/src/keystore/run.ts"), "utf8");
  assert.match(run, /spawnSync\(/);
  assert.match(run, /shell: false/);
  assert.doesNotMatch(run, /\bexecSync\b|\bexec\(|shell: true|execFile/);
  const tools: Record<string, RegExp> = {
    "packages/guardian/src/keystore/dpapi.ts": /"System32", "WindowsPowerShell", "v1\.0", "powershell\.exe"/,
    "packages/guardian/src/keystore/keychain.ts": /const SECURITY = "\/usr\/bin\/security";/,
    "packages/guardian/src/keystore/secret-service.ts": /"secret-tool"/,
  };
  const users = files("packages/guardian/src").filter((f) => /\brunProcess\b/.test(readFileSync(join(ROOT, f), "utf8")) && f !== "packages/guardian/src/keystore/run.ts");
  assert.deepEqual(users.sort(), Object.keys(tools).sort());
  for (const [f, re] of Object.entries(tools)) assert.match(readFileSync(join(ROOT, f), "utf8"), re, f);
});

test("safety: no dash characters in the command sources", () => {
  for (const f of SRC_DIRS.flatMap(files)) assert.doesNotMatch(readFileSync(join(ROOT, f), "utf8"), /[\u2013\u2014]/, f);
});
