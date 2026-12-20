/**
 * The Warrant builds this repository vouches for: the pins of
 * contracts/warrant in deployments/warrant-wasm.json (each built from a
 * commit of this history; CI rebuilds them and compares the hash).
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { PopBinding } from "@warrant/core";

export interface WasmPin {
  name: string;
  crate: string;
  sha256: string;
  commit: string;
  /** Builds with the threshold proof of possession: which binding factors they use ("v1" 128 bits, "rfc9591" RFC 9591 section 4.4). */
  popBinding?: PopBinding;
  /** "instance": a build for a Warrant instance; "gate" (the gate skeleton) and "bench" (cost measurements) are not. Absent: an instance build. */
  role?: "instance" | "gate" | "bench";
  /** An instance build that a later one replaced with security fixes: the name of that build. */
  supersededBy?: string;
  /** What a superseded build lacks, in words. */
  lacks?: string;
}

/** The pins of contracts/warrant, oldest first: the last one is the current build. None when the file is missing. */
export function warrantPins(root: string): WasmPin[] {
  const file = join(root, "deployments/warrant-wasm.json");
  if (!existsSync(file)) return [];
  return (JSON.parse(readFileSync(file, "utf8")) as { pins: WasmPin[] }).pins.filter((p) => p.crate === "contracts/warrant");
}

/** wasm SHA-256 to binding factors, for the pins that have a proof of possession: guardians sign with the variant of the instance's build. */
export function popBindings(pins: readonly WasmPin[]): Record<string, PopBinding> {
  return Object.fromEntries(pins.filter((p) => p.popBinding).map((p) => [p.sha256, p.popBinding!]));
}
