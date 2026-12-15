/**
 * SetSpender-circuit witness. The owner moves `amount` (`v_a`) out of its
 * spendable balance into a per-spender allowance `C_a`, escrows the
 * delegation viewing key `dvk` to the spender under `Y_op`, and emits the
 * owner-auditor channel plus the auditor-side escrow of `r_a` (S14).
 *
 * Public-input order (26 fields, matches `storage.rs::set_spender`):
 *   C_spend, Y, Y_op, op_i, addr_f, K_aud_s, C_spend', C_a,
 *   escrowed_dvk (R_x, dvk_cipher), b_tilde, a_tilde, sigma, sigma_a, R_e,
 *   v_tilde_aud_s, b_tilde_aud_s, r_tilde_aud_s, r_a_tilde_aud_s
 */
import type { KeyPair } from "../crypto/keys.js";
import { type Point } from "../crypto/grumpkin.js";
import type { EscrowedDvk } from "../crypto/delegation.js";
import { type NoirInputs } from "./common.js";
export interface SetSpenderParams {
    /** Owner's contract-bound key set. */
    keys: KeyPair;
    /**
     * Owner's current spendable plaintext / blinding. Take them from
     * `StateEngine.spendableForProof()`, which checks them against on-chain
     * C_spend; this builder does not.
     */
    v: bigint;
    r: bigint;
    /** Allowance escrowed to the spender, `v_a` (0 ≤ v_a ≤ v). */
    amount: bigint;
    /** Spender's Stellar address (the `spender` argument; `op_i` is its address-as-field). */
    spender: string;
    /** Spender's spending key `Y_op` (its registered `spending_public_key`). */
    yOp: Point;
    /** Owner's auditor key `K_aud_s`. */
    kAudS: Point;
    /** Owner-channel salt (defaults to a fresh random scalar). */
    sigma?: bigint;
    /** Allowance salt `σ_a` (defaults to a fresh random scalar). */
    sigmaA?: bigint;
    /**
     * Optional fixed ephemeral scalar `r_e ≠ 0`. Defaults to
     * `Poseidon2(EPHEMERAL_KEY, vk, sigma)` from the owner's `vk`
     * (docs/protocol/keys-and-commitments.md#ecdh-derived-blinding).
     */
    rE?: bigint;
}
export interface SetSpenderWitness {
    inputs: NoirInputs;
    /** On-chain `SetSpenderPayload`. `rE` is the POINT `R_e = r_e·H`. */
    payload: {
        cSpendNew: Point;
        cA: Point;
        escrowedDvk: EscrowedDvk;
        bTilde: bigint;
        aTilde: bigint;
        rE: Point;
        sigma: bigint;
        sigmaA: bigint;
        vAudS: bigint;
        bAudS: bigint;
        rAudS: bigint;
        raAudS: bigint;
    };
    /** Post-op owner spendable opening, for the local state engine. */
    next: {
        v: bigint;
        r: bigint;
        cSpend: Point;
    };
    /** The delegation the contract stores: its key, salt and allowance opening. */
    allowance: {
        dvk: bigint;
        sigmaA: bigint;
        v: bigint;
        r: bigint;
        cA: Point;
        aTilde: bigint;
    };
    /** The ephemeral SCALAR `r_e`, for inspection and tests. */
    rEScalar: bigint;
}
export declare function buildSetSpenderWitness(p: SetSpenderParams): SetSpenderWitness;
//# sourceMappingURL=set-spender.d.ts.map