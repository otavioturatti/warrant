/**
 * UltraHonk proving via `bb.js`, driven by a `noir_js`-solved witness.
 *
 * Keccak transcript is MANDATORY: the on-chain `ultrahonk-soroban-verifier`
 * (NethermindEth/rs-soroban-ultrahonk) uses a keccak256 Fiat-Shamir transcript,
 * so every proof must be generated and verified with `{ keccak: true }`. A
 * Poseidon-transcript proof (the bb.js default) silently fails on-chain. The
 * off-chain disclosure circuits use the same transcript in the ZK flavour
 * (`{ zk: true }`, see {@link CircuitProverOptions}).
 *
 * The contract reconstructs the public inputs from the submitted payload plus
 * on-chain state, so only the `proof` bytes travel on the wire; `publicInputs`
 * is returned here for local verification and debugging.
 *
 * bb.js is loaded through a pluggable async loader rather than a static import.
 * In Node (scripts, tests) the default loader imports `@aztec/bb.js` directly.
 * In a webpack/Next browser build that default is broken: bb.js spawns its wasm
 * Web Worker via `new Worker(new URL('./main.worker.js', import.meta.url))` with
 * a `webpackIgnore`, so once bundled into a hashed chunk the worker URL no
 * longer resolves and proving hangs. The browser app therefore overrides the
 * loader (see the app's lib/bb-loader.ts) to import bb.js as native ESM from a
 * stable public path where its sibling worker/wasm files stay intact.
 */
import { type CompiledCircuit } from "@noir-lang/noir_js";
import type { UltraHonkBackend } from "@aztec/bb.js";
import type { NoirInputs } from "../witness/common.js";
export interface CircuitProverOptions {
    /**
     * Prove and verify in the ZK flavour. Required for the disclosure circuits
     * (`circuits/disclosure/*.vk.json` records `"zk": true`); MUST stay off for
     * every circuit the on-chain verifier checks.
     */
    zk?: boolean;
}
type UltraHonkBackendCtor = new (bytecode: string, options?: {
    threads?: number;
}) => UltraHonkBackend;
/**
 * Override how the `UltraHonkBackend` constructor is obtained. Browser bundlers
 * that cannot serve bb.js's worker assets must call this (typically pointing at
 * a native-ESM copy of bb.js's `dest/browser/`) before any proving happens.
 */
export declare function setUltraHonkBackendLoader(loader: () => Promise<UltraHonkBackendCtor>): void;
export interface ProofResult {
    /** Raw UltraHonk proof bytes — this is what the contract receives. */
    proof: Uint8Array;
    /** Field-element public inputs (hex), as bb.js split them out. */
    publicInputs: string[];
}
/**
 * Wraps one circuit: a `Noir` solver and a lazily-created `UltraHonkBackend`.
 * Construct once per circuit and reuse — backend init loads WASM and the CRS,
 * which is expensive. Call `destroy()` when done.
 */
export declare class CircuitProver {
    #private;
    /** Whether this prover uses the ZK flavour ({@link CircuitProverOptions.zk}). */
    readonly zk: boolean;
    constructor(circuit: CompiledCircuit, options?: CircuitProverOptions);
    /** Solve the witness from `inputs` and generate a keccak-transcript proof. */
    prove(inputs: NoirInputs): Promise<ProofResult>;
    /**
     * Verify a proof locally. For on-chain circuits this is a sanity check (the
     * chain is the real authority); for disclosure circuits it is the verdict.
     */
    verify(result: ProofResult): Promise<boolean>;
    /**
     * Derive this circuit's verification key (keccak transcript). Off-chain
     * disclosure verifiers compare these bytes against the pinned VK shipped in
     * `circuits/disclosure/` before trusting a verify result — the VK is the
     * cryptographic fingerprint of the circuit. Derived once per prover (it
     * depends only on the bytecode and flavour); each call returns a copy.
     */
    verificationKey(): Promise<Uint8Array>;
    destroy(): Promise<void>;
}
/**
 * Build a {@link CircuitProver} from an imported circuit artifact (the JSON
 * produced by `nargo compile`). Lets callers pass a bundler-imported JSON
 * without depending on the noir `CompiledCircuit` type.
 */
export declare function proverFromArtifact(artifact: {
    bytecode: string;
} & Record<string, unknown>, options?: CircuitProverOptions): CircuitProver;
export {};
//# sourceMappingURL=prover.d.ts.map