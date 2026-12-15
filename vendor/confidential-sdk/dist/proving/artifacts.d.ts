/**
 * Circuit-artifact loading.
 *
 * The compiled ACIR circuits live in `circuits/<name>.json` (committed,
 * compiled by nargo 1.0.0-beta.11 from stellar-contracts v0.8.0; provenance
 * and sha256s in `circuits/manifest.json`). In the browser, import these JSON
 * files through the bundler and construct a {@link CircuitProver} directly. In
 * Node (scripts, tests) use {@link loadCircuit} below.
 *
 * `clawback` is shipped for auditor tooling; this SDK has no clawback witness
 * builder yet. Every other circuit has a builder in `witness/`.
 */
import type { CompiledCircuit } from "@noir-lang/noir_js";
export type CircuitName = "register" | "withdraw" | "transfer" | "set_spender" | "spender_transfer" | "clawback";
/** Synchronously load a compiled circuit by name (Node only). */
export declare function loadCircuit(name: CircuitName): CompiledCircuit;
//# sourceMappingURL=artifacts.d.ts.map