#!/usr/bin/env node
/**
 * Prior work: compares this repository with Mandacaru, the author's earlier
 * project, at the commit the README declares, and lists every block of text
 * the two share.
 *
 *   npm run prior-work-check                       clones Mandacaru at the pinned commit into a temporary folder
 *   npm run prior-work-check -- --mandacaru <dir>  uses a clone already on disk (checked out at the pinned commit)
 *
 * A block is 6 consecutive non-empty lines, each trimmed and with its inner
 * whitespace collapsed. Both sides are the files git tracks at their commit,
 * text only. Left out on this side: vendor/ (third-party code, declared in
 * REUSE.md). Left out on both sides: lockfiles (package-lock.json,
 * Cargo.lock), which npm and cargo write from the third-party packages a
 * project depends on.
 *
 * Exit 0 when every shared block is one of the two expected below (the MIT
 * license text and the release profile of a Soroban contract's Cargo.toml),
 * 1 when anything else is shared, 2 when the comparison could not run.
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const MANDACARU_URL = "https://github.com/otavioturatti/mandacaru";
export const MANDACARU_COMMIT = "0bb5e4031e8e06ebc8bd5c65eab7b78a3d9479ba";
export const BLOCK = 6;

const LOCKFILE = /(^|\/)(package-lock\.json|Cargo\.lock)$/;

/** Lines that count: trimmed, inner whitespace collapsed, empty ones dropped, each with its 1-based line number. */
export function normalize(text) {
  const out = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim().replace(/\s+/g, " ");
    if (line.length > 0) out.push({ line, at: i + 1 });
  });
  return out;
}

/**
 * Every run of at least `n` consecutive normalized lines that appears in a file
 * of `ours` and in a file of `theirs`. Files are { path, text }. Overlapping
 * windows are merged into one run per pair of files.
 */
export function sharedBlocks(ours, theirs, n = BLOCK) {
  const index = new Map();
  for (const f of theirs) {
    const lines = normalize(f.text);
    for (let i = 0; i + n <= lines.length; i++) {
      const key = lines.slice(i, i + n).map((l) => l.line).join("\n");
      const hits = index.get(key) ?? [];
      hits.push({ path: f.path, i, lines });
      index.set(key, hits);
    }
  }
  const runs = [];
  for (const f of ours) {
    const lines = normalize(f.text);
    for (let i = 0; i + n <= lines.length; i++) {
      const key = lines.slice(i, i + n).map((l) => l.line).join("\n");
      for (const hit of index.get(key) ?? []) {
        const last = runs.find((r) => r.ours === f.path && r.theirs === hit.path && r.endI === i - 1 && r.endJ === hit.i - 1);
        if (last) {
          last.endI = i;
          last.endJ = hit.i;
          last.text.push(lines[i + n - 1].line);
          last.oursTo = lines[i + n - 1].at;
          last.theirsTo = hit.lines[hit.i + n - 1].at;
        } else {
          runs.push({
            ours: f.path,
            theirs: hit.path,
            endI: i,
            endJ: hit.i,
            oursFrom: lines[i].at,
            oursTo: lines[i + n - 1].at,
            theirsFrom: hit.lines[hit.i].at,
            theirsTo: hit.lines[hit.i + n - 1].at,
            text: lines.slice(i, i + n).map((l) => l.line),
          });
        }
      }
    }
  }
  return runs.map(({ endI, endJ, ...r }) => r);
}

/** The MIT license, normalized as above, without its copyright line. */
export const MIT_TEXT = new Set(
  normalize(`MIT License
Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:
The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.
THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`).map((l) => l.line),
);

/** The release profile Stellar's Soroban contract template writes into Cargo.toml. */
export const SOROBAN_RELEASE_PROFILE = [
  "[profile.release]",
  'opt-level = "z"',
  "overflow-checks = true",
  "debug = 0",
  'strip = "symbols"',
  "debug-assertions = false",
  'panic = "abort"',
  "codegen-units = 1",
  "lto = true",
];

/** What a shared block is, when it is one of the two this repository declares; null otherwise. */
export function expected(run) {
  if (run.text.every((l) => MIT_TEXT.has(l))) return "the MIT license text (Mandacaru's LICENSE, or a third-party notice)";
  const profile = new Set(SOROBAN_RELEASE_PROFILE);
  if (/(^|\/)Cargo\.toml$/.test(run.ours) && /(^|\/)Cargo\.toml$/.test(run.theirs) && run.text.every((l) => profile.has(l))) {
    return "the release profile of Stellar's Soroban contract template";
  }
  return null;
}

/** The text files git tracks in `dir`, without the ones `skip` matches. */
function trackedText(dir, skip) {
  const files = execFileSync("git", ["ls-files", "-z"], { cwd: dir }).toString("utf8").split("\0").filter(Boolean);
  const out = [];
  for (const path of files) {
    if (skip(path)) continue;
    let buf;
    try {
      buf = readFileSync(join(dir, path));
    } catch {
      continue; // a submodule or a file deleted in the working tree
    }
    if (buf.includes(0)) continue; // binary
    out.push({ path, text: buf.toString("utf8") });
  }
  return out;
}

function main(argv) {
  const given = argv.indexOf("--mandacaru");
  let dir = given >= 0 ? argv[given + 1] : undefined;
  let tmp;
  if (given >= 0 && !dir) throw new Error("--mandacaru needs a folder");
  if (!dir) {
    tmp = mkdtempSync(join(tmpdir(), "warrant-prior-work-"));
    dir = join(tmp, "mandacaru");
    console.log(`cloning ${MANDACARU_URL} into ${dir}`);
    execFileSync("git", ["clone", "--quiet", MANDACARU_URL, dir], { stdio: "inherit" });
    execFileSync("git", ["checkout", "--quiet", MANDACARU_COMMIT], { cwd: dir, stdio: "inherit" });
  }
  try {
    const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: dir }).toString("utf8").trim();
    if (head !== MANDACARU_COMMIT) throw new Error(`${dir} is at ${head}, not at the pinned commit ${MANDACARU_COMMIT}`);
    const ours = trackedText(ROOT, (p) => p.startsWith("vendor/") || LOCKFILE.test(p));
    const theirs = trackedText(dir, (p) => LOCKFILE.test(p));
    console.log(`Warrant: ${ours.length} text files (without vendor/ and lockfiles)`);
    console.log(`Mandacaru at ${MANDACARU_COMMIT.slice(0, 7)}: ${theirs.length} text files (without lockfiles)`);
    console.log(`shared blocks of ${BLOCK} or more consecutive non-empty lines, whitespace collapsed:`);
    const runs = sharedBlocks(ours, theirs);
    let unexpected = 0;
    for (const r of runs) {
      const what = expected(r);
      if (!what) unexpected++;
      console.log(`  ${what ? "expected  " : "UNEXPECTED"} ${r.ours}:${r.oursFrom}-${r.oursTo} = mandacaru/${r.theirs}:${r.theirsFrom}-${r.theirsTo} (${r.text.length} lines)${what ? `: ${what}` : ""}`);
      if (!what) for (const l of r.text) console.log(`      ${l}`);
    }
    if (runs.length === 0) console.log("  none");
    console.log(unexpected === 0 ? `ok: ${runs.length} shared block(s), all expected` : `${unexpected} unexpected shared block(s)`);
    return unexpected === 0 ? 0 : 1;
  } finally {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (err) {
    console.error(`prior-work-check: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 2;
  }
}
