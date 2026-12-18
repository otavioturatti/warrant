/**
 * The product never names its author: messages point at "the operator" of
 * the instance, whose contact is operator_contact in the instance file.
 */

import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");

function files(dir: string): string[] {
  const out: string[] = [];
  for (const f of readdirSync(join(ROOT, dir))) {
    const p = `${dir}/${f}`;
    if (statSync(join(ROOT, p)).isDirectory()) out.push(...files(p));
    else if (p.endsWith(".ts")) out.push(p);
  }
  return out;
}

test("no message of the guardian, authority, operator or judge tools names a person", () => {
  for (const f of [...files("packages/guardian/src"), ...files("packages/cli/src"), ...files("packages/tools/src")]) {
    assert.doesNotMatch(readFileSync(join(ROOT, f), "utf8"), /Ot[aá]vio/, f);
  }
});

test("the reference instance file names no person and keeps the operator_contact field", () => {
  const raw = readFileSync(join(ROOT, "reference/testnet.json"), "utf8");
  assert.doesNotMatch(raw, /Ot[aá]vio/);
  const f = JSON.parse(raw) as Record<string, unknown>;
  assert.ok("operator_contact" in f, "operator_contact is documented in the file");
  assert.match(String(f.contract), /^C[A-Z2-7]{55}$/, "the reference instance names its contract");
});
