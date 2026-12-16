/**
 * The code a reader opens says only what the code does: no references to
 * private design notes, no "not here yet" promises, no Portuguese
 * identifiers, no links to documents that do not exist, and no drand input
 * that the contract ignores. contracts/warrant/src is left out on purpose:
 * it is the source of the pinned build, and a comment change there would
 * need a new pin.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const code = execFileSync("git", ["ls-files", "*.ts", "*.rs"], { cwd: ROOT, encoding: "utf8" })
  .split("\n")
  .filter((f) => f && !f.startsWith("vendor/") && !f.startsWith("contracts/warrant/src/") && existsSync(join(ROOT, f)));

const BANNED: Array<[RegExp, string]> = [
  [/\bdesenho\b/i, "a reference to the private design notes"],
  [/not used yet|Not here yet|planned in /i, "a promise in a code comment"],
  [/\b(const|let|var)\s+onde\b/, "a Portuguese identifier"],
  [/drand: QUICKNET/, "the drand input the contract ignores"],
];

/** Tests may hold these words in the patterns they ban elsewhere. */
const isTest = (f: string) => f.startsWith("test/") || f.includes("/test/");

test("code hygiene: no design-note references, promises, Portuguese identifiers or ignored drand inputs", () => {
  assert.ok(code.length > 50);
  const found: string[] = [];
  for (const f of code) {
    if (isTest(f)) continue;
    const lines = readFileSync(join(ROOT, f), "utf8").split("\n");
    lines.forEach((l, i) => {
      for (const [re, why] of BANNED) if (re.test(l)) found.push(`${f}:${i + 1}: ${why}: ${l.trim()}`);
    });
  }
  assert.deepEqual(found, []);
});

test("code hygiene: every docs/*.md a source file names exists", () => {
  const missing: string[] = [];
  for (const f of code) {
    for (const m of readFileSync(join(ROOT, f), "utf8").matchAll(/\bdocs\/([A-Za-z_]+\.md)/g)) if (!existsSync(join(ROOT, "docs", m[1]!))) missing.push(`${f}: docs/${m[1]}`);
  }
  assert.deepEqual(missing, []);
});
