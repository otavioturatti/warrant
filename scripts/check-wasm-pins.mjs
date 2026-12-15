#!/usr/bin/env node
/**
 * Rebuilds every pinned contract wasm at the commit it was deployed from and
 * compares the SHA-256 with the hash recorded at deployment
 * (deployments/warrant-wasm.json).
 *
 *   node scripts/check-wasm-pins.mjs              rebuild and compare (needs git, cargo, stellar-cli)
 *   node scripts/check-wasm-pins.mjs --chain-only fetch each pinned contract's wasm from testnet and compare
 *   node scripts/check-wasm-pins.mjs --list       print the pins
 *
 * Environment: STELLAR_CLI (default "stellar"), the stellar-cli binary of the
 * version recorded in each pin. The build runs in a fresh directory per pin,
 * from `git archive <commit>`, so local changes never leak into it.
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PINS_FILE = join(ROOT, "deployments", "warrant-wasm.json");
const TESTNET = { rpc: "https://soroban-testnet.stellar.org", passphrase: "Test SDF Network ; September 2015" };

export function loadPins(file = PINS_FILE) {
  const doc = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(doc.pins) || doc.pins.length === 0) throw new Error(`${file}: no pins`);
  for (const p of doc.pins) {
    for (const k of ["name", "commit", "crate", "artifact", "sha256", "network", "contracts", "stellarCli"]) {
      if (p[k] === undefined) throw new Error(`${file}: pin ${p.name ?? "?"} has no ${k}`);
    }
    if (!/^[0-9a-f]{40}$/.test(p.commit)) throw new Error(`pin ${p.name}: commit must be a full 40-hex hash`);
    if (!/^[0-9a-f]{64}$/.test(p.sha256)) throw new Error(`pin ${p.name}: sha256 must be 64 hex`);
  }
  return doc.pins;
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: ["ignore", "pipe", "inherit"], ...opts });

function stellarCli() {
  return process.env.STELLAR_CLI || "stellar";
}

function checkCliVersion(pin) {
  const out = run(stellarCli(), ["--version"]).toString();
  if (!out.includes(`stellar ${pin.stellarCli} `)) {
    throw new Error(`pin ${pin.name} was built with stellar-cli ${pin.stellarCli}; ${stellarCli()} reports: ${out.split("\n")[0]}`);
  }
}

function rebuild(pin) {
  checkCliVersion(pin);
  const dir = mkdtempSync(join(tmpdir(), `wasm-pin-${pin.name}-`));
  try {
    const tarball = join(dir, "source.tar");
    run("git", ["-C", ROOT, "archive", "--format=tar", "-o", tarball, pin.commit]);
    const src = join(dir, "src");
    mkdirSync(src);
    run("tar", ["-xf", tarball, "-C", src]);
    const crate = join(src, pin.crate);
    run(stellarCli(), ["contract", "build"], { cwd: crate, stdio: ["ignore", "inherit", "inherit"] });
    return sha256(readFileSync(join(crate, pin.artifact)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function fetchFromChain(pin, contract) {
  if (pin.network !== "testnet") throw new Error(`pin ${pin.name}: only testnet pins can be fetched`);
  const dir = mkdtempSync(join(tmpdir(), "wasm-fetch-"));
  try {
    const out = join(dir, "contract.wasm");
    run(stellarCli(), ["contract", "fetch", "--id", contract, "--rpc-url", TESTNET.rpc, "--network-passphrase", TESTNET.passphrase, "-o", out]);
    return sha256(readFileSync(out));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function main() {
  const mode = process.argv[2] ?? "--rebuild";
  const pins = loadPins();
  let failures = 0;
  for (const pin of pins) {
    if (mode === "--list") {
      console.log(`${pin.name}  ${pin.commit.slice(0, 7)}  ${pin.sha256}  ${pin.contracts.join(", ")}`);
      continue;
    }
    if (mode === "--chain-only") {
      for (const c of pin.contracts) {
        const got = fetchFromChain(pin, c);
        const ok = got === pin.sha256;
        if (!ok) failures += 1;
        console.log(`${ok ? "OK  " : "FAIL"} ${pin.name}: ${c} on ${pin.network} runs ${got}`);
      }
      continue;
    }
    const got = rebuild(pin);
    const ok = got === pin.sha256;
    if (!ok) failures += 1;
    console.log(`${ok ? "OK  " : "FAIL"} ${pin.name}: ${pin.crate} at ${pin.commit.slice(0, 7)} builds ${got}, deployed ${pin.sha256}`);
  }
  if (failures > 0) {
    console.error(`${failures} pin(s) do not match`);
    process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
