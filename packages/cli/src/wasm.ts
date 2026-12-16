/**
 * Which Warrant wasm `npm run operator -- deploy` uploads when no --wasm is
 * given: the local build of contracts/warrant if there is one; otherwise the
 * pinned build shipped in wasm/warrant/ (the last contracts/warrant pin of
 * deployments/warrant-wasm.json), checked against its pin, so the operator
 * needs no Rust toolchain.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface WasmChoice {
  path: string;
  bytes: Buffer;
  sha256: string;
  /** Where it came from, for the operator's output. */
  source: string;
}

const sha256hex = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const HOW = "run stellar contract build in contracts/warrant, or pass --wasm <path>";

export function defaultWarrantWasm(root: string): WasmChoice {
  const built = join(root, "contracts/warrant/target/wasm32v1-none/release/warrant.wasm");
  if (existsSync(built)) {
    const bytes = readFileSync(built);
    return { path: built, bytes, sha256: sha256hex(bytes), source: "local build of contracts/warrant" };
  }
  const pinsFile = join(root, "deployments/warrant-wasm.json");
  if (!existsSync(pinsFile)) throw new Error(`no Warrant wasm: ${HOW}`);
  const pins = (JSON.parse(readFileSync(pinsFile, "utf8")) as { pins: { name: string; crate: string; sha256: string }[] }).pins;
  const pin = pins.filter((p) => p.crate === "contracts/warrant").pop();
  if (!pin) throw new Error(`no Warrant wasm: ${HOW}`);
  const copy = join(root, "wasm/warrant", `warrant-${pin.sha256.slice(0, 8)}.wasm`);
  if (!existsSync(copy)) throw new Error(`no Warrant wasm (${copy} is missing): ${HOW}`);
  const bytes = readFileSync(copy);
  const h = sha256hex(bytes);
  if (h !== pin.sha256) throw new Error(`${copy}: sha256 ${h} does not match pin ${pin.name} (${pin.sha256})`);
  return { path: copy, bytes, sha256: h, source: `pinned build ${pin.name}` };
}
