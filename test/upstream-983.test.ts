/**
 * The fix for OpenZeppelin #983 lives in upstream/openzeppelin-983, byte for
 * byte as offered upstream, with its status, tests and cost, and the README
 * points at it. Reads files only.
 *
 * Run: npm run test:repo
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");
const exists = (path: string): boolean => existsSync(join(ROOT, path));
/** Markdown wraps lines: compare phrases with whitespace collapsed. */
const flat = (path: string): string => read(path).replace(/\s+/g, " ");

const COMMENT_983 = "https://github.com/OpenZeppelin/stellar-contracts/issues/983#issuecomment-7744959826";
const UPSTREAM = "upstream/openzeppelin-983";
const PATCHES: Record<string, string> = {
  "0001-feat-contract-utils-add-Grumpkin-double-scalar-multi.patch": "9d13861badfce938cebb0b811fb4e8bbabb43caf0059f38b563703703a966df2",
  "0002-feat-confidential-bind-auditor-ids-and-require-proof.patch": "a2fcb07caaeb238e5253cbfd741f3280d44770603ddbf4b4d169363438914206",
  "0003-docs-confidential-document-auditor-binding-and-key-p.patch": "2d21e5f3800be66b9f7be0e4b6d95a20295bb7c8b9682391b62ec1fa3cfb3338",
};

test("the #983 fix lives in upstream/openzeppelin-983, byte for byte, with its status, tests and cost", () => {
  for (const [file, sha] of Object.entries(PATCHES)) {
    assert.ok(exists(`${UPSTREAM}/${file}`), `${UPSTREAM}/${file} is missing`);
    const bytes = readFileSync(join(ROOT, UPSTREAM, file));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), sha, `${file} changed`);
    assert.match(bytes.toString("utf8"), /^From: otavioturatti <64998205\+otavioturatti@users\.noreply\.github\.com>$/m);
  }
  assert.equal(exists("vendor/openzeppelin-983"), false, "the patches are ours: upstream/, not vendor/");
  const readme = flat(`${UPSTREAM}/README.md`);
  for (const s of [COMMENT_983, "727 tests passing", "81.0M", "a3725b841f2209cb686e7597258b71e852c928f1", "not an OpenZeppelin release", "git am"]) {
    assert.ok(readme.includes(s), `${UPSTREAM}/README.md must say: ${s}`);
  }
  assert.ok(read("README.md").includes(`(${UPSTREAM}/README.md)`), "README.md must link the #983 folder");
  for (const p of ["wasm/oz-983/README.md", "docs/PROTOCOL.md", "examples/pop/demo-pop.ts"]) {
    assert.ok(!read(p).includes("vendor/openzeppelin-983"), `${p} still points at vendor/openzeppelin-983`);
  }
});
