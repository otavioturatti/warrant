/**
 * `npm run operator -- deploy` without --wasm: the pinned build shipped in
 * wasm/warrant/, checked against its pin, so deploying needs no Rust. A local
 * build of contracts/warrant that is not the pinned build is refused unless
 * the operator asks for it (--local-build).
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { defaultWarrantWasm } from "../../cli/src/wasm.js";

const roots: string[] = [];
after(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })));

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const PINNED = Buffer.from("\0asm pinned build");
const BUILT = Buffer.from("\0asm local build");

function repo(opts: { built?: boolean; copy?: Buffer | null; pins?: boolean }): string {
  const root = mkdtempSync(join(tmpdir(), "warrant-opwasm-"));
  roots.push(root);
  if (opts.pins !== false) {
    mkdirSync(join(root, "deployments"));
    const pins = [
      { name: "old", crate: "contracts/warrant", sha256: "11".repeat(32) },
      { name: "bench", crate: "contracts/grumpkin-bench", sha256: "22".repeat(32) },
      { name: "current", crate: "contracts/warrant", sha256: sha(PINNED) },
    ];
    writeFileSync(join(root, "deployments/warrant-wasm.json"), JSON.stringify({ pins }));
  }
  if (opts.copy !== null) {
    mkdirSync(join(root, "wasm/warrant"), { recursive: true });
    writeFileSync(join(root, "wasm/warrant", `warrant-${sha(PINNED).slice(0, 8)}.wasm`), opts.copy ?? PINNED);
  }
  if (opts.built) {
    mkdirSync(join(root, "contracts/warrant/target/wasm32v1-none/release"), { recursive: true });
    writeFileSync(join(root, "contracts/warrant/target/wasm32v1-none/release/warrant.wasm"), BUILT);
  }
  return root;
}

test("without a local build, deploy uses the pinned copy in wasm/warrant", () => {
  const w = defaultWarrantWasm(repo({}));
  assert.equal(w.sha256, sha(PINNED));
  assert.deepEqual(w.bytes, PINNED);
  assert.match(w.source, /pinned build current/);
});

test("a local build that is not the pinned build is refused, unless asked for explicitly (known defect: an old build was deployed)", () => {
  assert.throws(() => defaultWarrantWasm(repo({ built: true })), /local build.*not the pinned build current.*--local-build/s);
  const w = defaultWarrantWasm(repo({ built: true }), { localBuild: true });
  assert.equal(w.sha256, sha(BUILT));
  assert.match(w.source, /local build, not pinned/);
});

test("a local build equal to the pin is the pinned build", () => {
  const root = repo({ built: true });
  writeFileSync(join(root, "contracts/warrant/target/wasm32v1-none/release/warrant.wasm"), PINNED);
  const w = defaultWarrantWasm(root);
  assert.equal(w.sha256, sha(PINNED));
  assert.match(w.source, /pinned build current/);
});

test("--local-build without a local build says how to make one", () => {
  assert.throws(() => defaultWarrantWasm(repo({}), { localBuild: true }), /stellar contract build/);
});

test("a copy whose bytes do not match the pin is refused", () => {
  assert.throws(() => defaultWarrantWasm(repo({ copy: Buffer.from("tampered") })), /does not match pin current/);
});

test("with neither, the error says how to get one", () => {
  assert.throws(() => defaultWarrantWasm(repo({ copy: null })), /stellar contract build.*--wasm/);
  assert.throws(() => defaultWarrantWasm(repo({ copy: null, pins: false })), /stellar contract build.*--wasm/);
});
