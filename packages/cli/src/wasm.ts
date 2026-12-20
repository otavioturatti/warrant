/**
 * Which Warrant wasm `npm run operator -- deploy` uploads when no --wasm is
 * given: the pinned build (the last contracts/warrant pin of
 * deployments/warrant-wasm.json that is a current build for an instance: not
 * the gate skeleton, a cost bench or a superseded build, the same rule as
 * deploy-plan.ts and the checks of verify), from the copy in wasm/warrant/ checked
 * against its pin, so the operator needs no Rust toolchain. A local build of
 * contracts/warrant is used only when it is that same build; any other local
 * build (an old commit, a change not pinned yet) is refused unless the
 * operator asks for it with --local-build.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { warrantPins } from "@warrant/chain";

export interface WasmChoice {
  path: string;
  bytes: Buffer;
  sha256: string;
  /** Where it came from, for the operator's output. */
  source: string;
}

const sha256hex = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const HOW = "run stellar contract build in contracts/warrant, or pass --wasm <path>";

export function defaultWarrantWasm(root: string, o: { localBuild?: boolean } = {}): WasmChoice {
  const built = join(root, "contracts/warrant/target/wasm32v1-none/release/warrant.wasm");
  // Not merely the last pin: a later gate, bench or superseded pin is not what an instance should run (verification of Dec 20, N11 c).
  const pin = warrantPins(root)
    .filter((p) => (p.role ?? "instance") === "instance" && !p.supersededBy)
    .pop();
  const local = existsSync(built) ? readFileSync(built) : null;
  if (o.localBuild) {
    if (!local) throw new Error(`--local-build: there is no local build at ${built}; run stellar contract build in contracts/warrant`);
    const h = sha256hex(local);
    return { path: built, bytes: local, sha256: h, source: h === pin?.sha256 ? `pinned build ${pin.name}` : "local build, not pinned" };
  }
  if (!pin) throw new Error(`no Warrant wasm: ${HOW}`);
  if (local) {
    const h = sha256hex(local);
    if (h === pin.sha256) return { path: built, bytes: local, sha256: h, source: `pinned build ${pin.name} (local build)` };
    throw new Error(
      `the local build ${built} (sha256 ${h}) is not the pinned build ${pin.name} (${pin.sha256}). Deploy uses the pinned build: delete the local build or build it again from this commit, or pass --local-build to deploy it on purpose`,
    );
  }
  const copy = join(root, "wasm/warrant", `warrant-${pin.sha256.slice(0, 8)}.wasm`);
  if (!existsSync(copy)) throw new Error(`no Warrant wasm (${copy} is missing): ${HOW}`);
  const bytes = readFileSync(copy);
  const h = sha256hex(bytes);
  if (h !== pin.sha256) throw new Error(`${copy}: sha256 ${h} does not match pin ${pin.name} (${pin.sha256})`);
  return { path: copy, bytes, sha256: h, source: `pinned build ${pin.name}` };
}
