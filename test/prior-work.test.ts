/**
 * The prior-work comparison (scripts/prior-work-check.mjs), without network:
 * how it finds shared blocks, what it accepts as expected, and that the README
 * documents the command at the pinned commit. The comparison with Mandacaru
 * itself clones it: `npm run prior-work-check`.
 *
 * Run: npm run test:repo
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");

type Run = { ours: string; theirs: string; oursFrom: number; oursTo: number; theirsFrom: number; theirsTo: number; text: string[] };
type PriorWork = {
  MANDACARU_COMMIT: string;
  BLOCK: number;
  SOROBAN_RELEASE_PROFILE: string[];
  sharedBlocks: (ours: { path: string; text: string }[], theirs: { path: string; text: string }[], n?: number) => Run[];
  expected: (run: Run) => string | null;
};
const load = async (): Promise<PriorWork> => (await import(pathToFileURL(join(ROOT, "scripts/prior-work-check.mjs")).href)) as PriorWork;

const lines = (prefix: string, n: number): string => Array.from({ length: n }, (_, i) => `${prefix} line ${i + 1};`).join("\n");

test("prior work: a block counts from 6 shared lines, whitespace and blank lines aside, and a longer run is reported once", async () => {
  const pw = await load();
  assert.equal(pw.BLOCK, 6);
  const five = pw.sharedBlocks([{ path: "a.ts", text: lines("x", 5) }], [{ path: "b.ts", text: lines("x", 5) }]);
  assert.deepEqual(five, [], "5 shared lines are not a block");
  const theirs = `unrelated\n${lines("x", 9).replace(/;/g, ";   ").replace(/\n/g, "\n\n")}\nmore`;
  const runs = pw.sharedBlocks([{ path: "a.ts", text: `  ${lines("x", 9).replace(/ /g, "\t ")}\nours only` }], [{ path: "b.ts", text: theirs }]);
  assert.equal(runs.length, 1);
  assert.equal(runs[0]!.text.length, 9);
  assert.deepEqual([runs[0]!.oursFrom, runs[0]!.oursTo], [1, 9]);
  assert.deepEqual([runs[0]!.theirsFrom, runs[0]!.theirsTo], [2, 18]);
});

test("prior work: only the MIT license text and the Soroban release profile are expected; any other shared block is not", async () => {
  const pw = await load();
  const mit = read("LICENSE");
  const [license] = pw.sharedBlocks([{ path: "LICENSE", text: mit }], [{ path: "THIRD_PARTY.md", text: `# notices\n${mit.replace(/^Copyright.*$/m, "Copyright (c) someone else")}` }]);
  assert.ok(license && pw.expected(license), "the MIT text in a third-party notice is expected");
  const profile = pw.SOROBAN_RELEASE_PROFILE.join("\n");
  const [cargo] = pw.sharedBlocks([{ path: "contracts/x/Cargo.toml", text: `[package]\nname = "x"\n\n${profile}\n` }], [{ path: "contracts/y/Cargo.toml", text: `[package]\nname = "y"\n${profile}` }]);
  assert.ok(cargo && pw.expected(cargo), "the release profile in two Cargo.toml is expected");
  const [same] = pw.sharedBlocks([{ path: "src/a.ts", text: profile }], [{ path: "src/b.ts", text: profile }]);
  assert.equal(pw.expected(same!), null, "the same lines outside a Cargo.toml are not");
  const [code] = pw.sharedBlocks([{ path: "src/a.ts", text: lines("y", 6) }], [{ path: "src/b.ts", text: lines("y", 6) }]);
  assert.equal(pw.expected(code!), null, "shared code is never expected");
});

test("prior work: the README documents the comparison at the commit the script pins", async () => {
  const pw = await load();
  const readme = read("README.md").replace(/\s+/g, " ");
  const scripts = (JSON.parse(read("package.json")) as { scripts: Record<string, string> }).scripts;
  assert.equal(scripts["prior-work-check"], "node scripts/prior-work-check.mjs");
  assert.ok(readme.includes("npm run prior-work-check"), "README.md must give the command");
  assert.ok(readme.includes(`https://github.com/otavioturatti/mandacaru/tree/${pw.MANDACARU_COMMIT}`), "README.md must link Mandacaru at the pinned commit");
  assert.match(readme, /## Prior work and pre-existing code/);
  assert.doesNotMatch(readme, /\bwon\b|winner|winning/i, "the README claims no prize it does not link a public source for");
});
