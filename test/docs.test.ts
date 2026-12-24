/**
 * The documents say what the code does today. These tests read files only:
 *
 *   - no document calls a built feature planned or "in construction";
 *   - the protocol, the threat model and the policies cover what phase 3 built;
 *   - docs/ADOPTION.md and docs/ISSUERS.md quote only costs that docs/COSTS.md measured.
 *
 * Run: npm run test:repo
 */

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");
const exists = (path: string): boolean => existsSync(join(ROOT, path));
/** Markdown wraps lines: compare phrases with whitespace collapsed. */
const flat = (path: string): string => read(path).replace(/\s+/g, " ");

/** Phrases that described, before phase 3, things that are built now. */
const STALE: [RegExp, string][] = [
  [/challenge_item[^.]*(planned|specified, not built)/i, "challenge_item is built and ran on testnet"],
  [/planned `?verify/i, "npm run verify and --watch exist"],
  [/verify --watch`?[^.]*planned/i, "npm run verify -- --watch exists"],
  [/drand round/i, "there is no drand sunset in the contract"],
  [/not on testnet yet/i, "extensions ran on testnet"],
  [/Planned in the guardian command/i, "review checks every R_e"],
  [/\(in construction\)/i, "nothing in the protocol is in construction"],
  [/assigns no blame|no blame in the DKG/i, "the DKG blames a dealer now"],
  [/Planned reuse/i, "tlock-js is not used"],
  [/specified, not built/i, "the threshold proof of possession runs (npm run demo:pop)"],
  [/once they are in the repository/i, "the guardian command and the CLIs are in the repository"],
  [/Mainnet fees were not measured/i, "npm run costs estimates the mainnet fees (docs/COSTS.md)"],
];

test("no document calls a built feature planned", () => {
  const problems: string[] = [];
  for (const doc of ["README.md", "docs/REFERENCE.md", "docs/PROTOCOL.md", "docs/THREAT_MODEL.md", "SECURITY.md", "REUSE.md", "contracts/warrant/INTERFACE.md", "docs/COSTS.md", "docs/ADOPTION.md"]) {
    if (!exists(doc)) continue;
    const body = flat(doc);
    for (const [re, why] of STALE) if (re.test(body)) problems.push(`${doc}: ${body.match(re)![0]} (${why})`);
  }
  assert.deepEqual(problems, []);
});

test("the protocol documents every phase 3 mechanism in numbered sections", () => {
  const p = read("docs/PROTOCOL.md");
  const headings = [...p.matchAll(/^## (.+)$/gm)].map((m) => m[1]!);
  for (const h of headings) assert.match(h, /^\d+\. /, `PROTOCOL.md heading without a number: ${h}`);
  for (const s of ["pop_commit", "pop_respond", "answer_complaint", "resolve_complaint", "challenge_item", "BadProof", "trail", "working", "518,400", "WARRANT_POP_BINDING_V1", "warrant-diff", "notice"]) {
    assert.ok(p.includes(s), `PROTOCOL.md must cover ${s}`);
  }
  // The measured on-chain cost of challenge_item, as run by npm run demo -- --full.
  assert.match(p, /challenge_item[^\n]*\d{3}\.\dM|\d{3}\.\dM[^\n]*challenge_item/);
});

test("the threat model covers collusion, LATE, the unsealed partials, the RPC window, the registry admin and #983", () => {
  const t = flat("docs/THREAT_MODEL.md");
  for (const s of ["collude", "LATE", "npm run archive", "7 days", "re-grant", "#983", "Bound", "1-of-3", "renounce"]) {
    assert.ok(t.includes(s), `THREAT_MODEL.md must cover ${s}`);
  }
});

test("security and reuse policies describe the repository as it is", () => {
  const sec = flat("SECURITY.md");
  for (const s of ["packages/guardian", "packages/cli", "packages/tools", "npm run verify -- --watch", "Bound"]) assert.ok(sec.includes(s), `SECURITY.md must mention ${s}`);
  const reuse = flat("REUSE.md");
  for (const s of ["upstream/openzeppelin-983", "wasm/oz-983", "ark-grumpkin", "FROST", "toml"]) assert.ok(reuse.includes(s), `REUSE.md must mention ${s}`);
});

const XLM = /\b\d+\.\d{2,7}\b(?= XLM)|(?<=\| )\d+\.\d{2,7}(?= \|)/g;

test("docs/ADOPTION.md answers an issuer's questions with measured costs only", () => {
  assert.ok(exists("docs/ADOPTION.md"), "docs/ADOPTION.md is missing");
  const a = flat("docs/ADOPTION.md");
  for (const s of ["guardian", "who pays", "clawback", "mixed mode", "notice date", "extension", "npm run archive", "grant_role", "rotate_key", "future transfers", "Remura", "npm run check-mainnet", "not legal advice"]) {
    assert.ok(a.toLowerCase().includes(s.toLowerCase()), `docs/ADOPTION.md must cover ${s}`);
  }
  const costs = read("docs/COSTS.md");
  const quoted = [...read("docs/ADOPTION.md").matchAll(XLM)].map((m) => m[0]);
  assert.ok(quoted.length >= 5, `docs/ADOPTION.md quotes ${quoted.length} measured figures`);
  for (const q of quoted) assert.ok(costs.includes(q), `docs/ADOPTION.md quotes ${q} XLM, which docs/COSTS.md does not measure`);
  // The page for a regulated issuer quotes only figures that docs/COSTS.md gives.
  const issuers = [...read("docs/ISSUERS.md").matchAll(/\b\d+\.\d{2,}\b/g)].map((m) => m[0]);
  assert.ok(issuers.length >= 10, `docs/ISSUERS.md quotes ${issuers.length} figures`);
  for (const q of issuers) assert.ok(costs.includes(q), `docs/ISSUERS.md quotes ${q}, which docs/COSTS.md does not give`);
  const words = read("docs/ADOPTION.md").split(/\s+/).length;
  assert.ok(words <= 1300, `docs/ADOPTION.md is ${words} words; one or two pages`);
  assert.ok(read("README.md").includes("(docs/ADOPTION.md)"), "README.md must link docs/ADOPTION.md");
});

test("the README lists demo:pop as runnable and every judge command it names exists", () => {
  const readme = read("README.md");
  const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
  const reference = read("docs/REFERENCE.md");
  assert.match(reference, /^npm run demo:pop/m, "docs/REFERENCE.md must list npm run demo:pop in Commands");
  for (const m of `${readme}\n${reference}`.matchAll(/^npm run ([\w:-]+)/gm)) assert.ok(pkg.scripts[m[1]!], `the documents list npm run ${m[1]}, which package.json does not define`);
  assert.ok(!/Not runnable yet/.test(readme), "nothing listed in the README is unrunnable now");
  for (const f of readdirSync(join(ROOT, "docs")).filter((f) => f.endsWith(".md"))) {
    assert.ok(readme.includes(`(docs/${f})`), `README.md must link docs/${f}`);
  }
});

test("the README lists the judge's path, and docs/REFERENCE.md every command a judge runs, npm run costs included", () => {
  for (const s of ["judge", "demo", "verify"]) assert.match(read("README.md"), new RegExp(`^npm run ${s}(\\s|$)`, "m"), `README.md must list npm run ${s}`);
  const readme = read("docs/REFERENCE.md");
  for (const s of ["demo", "verify", "doctor", "check-mainnet", "report", "archive", "costs", "demo:pop"]) {
    assert.match(readme, new RegExp(`^npm run ${s}(\\s|$)`, "m"), `docs/REFERENCE.md must list npm run ${s}`);
  }
});
