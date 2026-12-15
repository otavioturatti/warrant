/**
 * Transfer-circuit witness. Moves `amount` from the sender's
 * spendable balance into the recipient's receiving balance, and emits dual
 * auditor channels (recipient + sender).
 *
 * Public-input order (25 fields, matches `storage.rs::confidential_transfer`):
 *   C_spend_A, Y_A, PVK_B, addr_f, K_aud_r, K_aud_s, C_spend', C_transfer,
 *   R_e, v_tilde, b_tilde, sigma, v_tilde_aud_r, r_tilde_aud_r, v_tilde_aud_s,
 *   b_tilde_aud_s, r_tilde_aud_s
 */
import type { KeyPair } from "../crypto/keys.js";
import { type Point } from "../crypto/grumpkin.js";
import { type NoirInputs } from "./common.js";
export interface TransferParams {
    /** Sender's contract-bound key set. */
    keys: KeyPair;
    /**
     * Sender's current spendable plaintext / blinding. Take them from
     * `StateEngine.spendableForProof()`, which checks them against on-chain
     * C_spend; this builder does not.
     */
    v: bigint;
    r: bigint;
    /** Confidential transfer amount `v_transfer` (0 ≤ v_transfer ≤ v). */
    amount: bigint;
    /** Recipient's public viewing key `PVK_B` (from their account). */
    pvkB: Point;
    /** Recipient's auditor key `K_aud_r`. */
    kAudR: Point;
    /** Sender's auditor key `K_aud_s`. */
    kAudS: Point;
    sigma?: bigint;
    rE?: bigint;
}
export interface TransferWitness {
    inputs: NoirInputs;
    /** On-chain `TransferPayload`. `rE` is the POINT `R_e = r_e·H`. */
    payload: {
        cSpendNew: Point;
        cTransfer: Point;
        rE: Point;
        vTilde: bigint;
        bTilde: bigint;
        sigma: bigint;
        vAudR: bigint;
        rAudR: bigint;
        vAudS: bigint;
        bAudS: bigint;
        rAudS: bigint;
    };
    /** Post-op sender spendable opening, for the local state engine. */
    next: {
        v: bigint;
        r: bigint;
        cSpend: Point;
    };
    /**
     * Plaintext the recipient would recover from the emitted event (amount and
     * the C_transfer blinding it folds into their receiving balance). Exposed for
     * tests; on-chain the recipient derives these from the event.
     */
    recipientView: {
        vTransfer: bigint;
        rTransfer: bigint;
        cTransfer: Point;
    };
    /**
     * The ephemeral SCALAR `r_e` used for this transfer. Exposed for
     * inspection and tests only: D-sender re-derives it as
     * `Poseidon2(EPHEMERAL_KEY, vk, sigma)` from `vk` + the event's public
     * `sigma` (`senderEphemeralScalar`), so there is nothing to retain.
     */
    rEScalar: bigint;
}
export declare function buildTransferWitness(p: TransferParams): TransferWitness;
//# sourceMappingURL=transfer.d.ts.map