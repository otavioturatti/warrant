/**
 * npm run report (src/report-cli.ts): from a recorded snapshot or a live
 * reader to one HTML file.
 */

import assert from "node:assert/strict";
import { mkdtempSync as mkdtempSyncFs, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { runReport } from "../src/report-cli.js";
import { toJsonText } from "../src/snapshot.js";
import { approveWith, passNotice, publish, scenario } from "./helpers.js";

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

test("a recorded snapshot becomes one HTML file at --out", async () => {
  const sc = await scenario();
  await approveWith(sc, "disguise");
  passNotice(sc);
  await publish(sc);
  const dir = mkdtempSync(join(tmpdir(), "warrant-report-"));
  writeFileSync(join(dir, "s.json"), toJsonText(await sc.snapshot()));
  const out: string[] = [];
  const code = await runReport(["--snapshot", join(dir, "s.json"), "--out", join(dir, "r.html")], { out: (l) => out.push(l), root: dir, env: {}, reader: () => { throw new Error("offline"); }, sleep: async () => undefined });
  assert.equal(code, 0, out.join("\n"));
  const html = readFileSync(join(dir, "r.html"), "utf8");
  assert.match(html, /^<!DOCTYPE html>/);
  assert.match(html, /Warrant 1/);
  assert.match(out.join("\n"), /r\.html/);
});

test("live: the instance is read through the reader and written to the default file", async () => {
  const sc = await scenario();
  const dir = mkdtempSync(join(tmpdir(), "warrant-report-"));
  const out: string[] = [];
  const code = await runReport(["--contract", sc.info.contract], { out: (l) => out.push(l), root: dir, env: {}, reader: () => ({ reader: sc.reader, info: sc.info }), sleep: async () => undefined });
  assert.equal(code, 0, out.join("\n"));
  assert.match(readFileSync(join(dir, "warrant-report.html"), "utf8"), /Warrant 1/);
});

test("the reference instance that does not exist yet is explained, not an error", async () => {
  const dir = mkdtempSync(join(tmpdir(), "warrant-report-"));
  const { mkdirSync } = await import("node:fs");
  mkdirSync(join(dir, "reference"));
  writeFileSync(join(dir, "reference/testnet.json"), JSON.stringify({ network: "testnet", contract: null }));
  const out: string[] = [];
  const code = await runReport(["--reference"], { out: (l) => out.push(l), root: dir, env: {}, reader: () => { throw new Error("offline"); }, sleep: async () => undefined });
  assert.equal(code, 0);
  assert.match(out.join("\n"), /does not exist yet/);
});

// Audit of Dec 18, F5: the same rule as npm run verify -- --reference.
test("--reference with an unreadable, mainnet or invalid reference file is an error (exit 2), not the not-yet case", async () => {
  const { mkdirSync } = await import("node:fs");
  for (const body of ["{ not json", JSON.stringify({ network: "mainnet", contract: "CAX5XZXMSXRMJ4DKCVSDPFUQ246WFS2UZKYGKOWTOBGVAYSZGMUHMX7Y" }), JSON.stringify({ network: "testnet", contract: "not-a-contract" })]) {
    const dir = mkdtempSync(join(tmpdir(), "warrant-report-"));
    mkdirSync(join(dir, "reference"));
    writeFileSync(join(dir, "reference/testnet.json"), body);
    const out: string[] = [];
    const code = await runReport(["--reference"], { out: (l) => out.push(l), root: dir, env: {}, reader: () => { throw new Error("offline"); }, sleep: async () => undefined });
    assert.equal(code, 2, `${body}: ${out.join(" | ")}`);
  }
});
