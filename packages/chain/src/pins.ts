/**
 * The Warrant builds this repository vouches for: the pins of
 * contracts/warrant in deployments/warrant-wasm.json (each built from a
 * commit of this history; CI rebuilds them and compares the hash).
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface WasmPin {
  name: string;
  crate: string;
  sha256: string;
  commit: string;
}

/** The pins of contracts/warrant, oldest first: the last one is the current build. None when the file is missing. */
export function warrantPins(root: string): WasmPin[] {
  const file = join(root, "deployments/warrant-wasm.json");
  if (!existsSync(file)) return [];
  return (JSON.parse(readFileSync(file, "utf8")) as { pins: WasmPin[] }).pins.filter((p) => p.crate === "contracts/warrant");
}
