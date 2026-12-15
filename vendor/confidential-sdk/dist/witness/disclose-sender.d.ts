/**
 * D-sender disclosure-circuit witness.
 *
 * The ORIGINATOR of a confidential transfer proves to a third party that they
 * paid exactly `v_tx` to the on-chain `to` recorded in the event. The event
 * ciphertext is keyed to the recipient's `PVK_B`, so the sender's necessary
 * witness is the ephemeral scalar `r_e` from transfer time — recomputed as
 * `Poseidon2(EPHEMERAL_KEY, vk, sigma_E)` from the event's public `sigma`
 * (see `deriveEphemeralRE`), so no per-transfer state is needed.
 *
 * Public-input order (matches `circuits/disclosure/noir/disclose_sender/src/main.nr`):
 *   addr_f, PVK_A, R_e, sigma, v_tilde, PVK_B, P_R, nu, R_disc, v_tilde_disc
 */
import type { KeyPair } from "../crypto/keys.js";
import { type Point } from "../crypto/grumpkin.js";
import { type NoirInputs } from "./common.js";
/** The per-event fields of the on-chain `Transfer` or `SpenderTransfer` being disclosed. */
export interface DisclosedTransferFields {
    rE: Point;
    /** The event nonce `σ_E`: `sigma` on a Transfer, `sigma_a_new` on a SpenderTransfer. */
    sigma: bigint;
    vTilde: bigint;
}
export interface DiscloseSenderParams {
    /**
     * Originator's contract-bound key set: the event's `from` account for a
     * Transfer, its `spender` for a SpenderTransfer.
     */
    keys: KeyPair;
    event: DisclosedTransferFields;
    /** Transfer recipient's stored viewing key (from the account at `E.to`). */
    pvkB: Point;
    /** Disclosure recipient's Grumpkin pubkey `P_R`. */
    pR: Point;
    /** Recipient-supplied request nonce `nu`. */
    nu: bigint;
    rDisc?: bigint;
}
export interface DiscloseSenderWitness {
    inputs: NoirInputs;
    /** Plaintext amount the event decrypts to (what the proof discloses). */
    vTx: bigint;
    /** Disclosure ciphertext — travels in the bundle alongside the proof. */
    rDisc: Point;
    vTildeDisc: bigint;
}
/**
 * The transfer is not disclosable by these keys: `deriveEphemeralRE(vk,
 * sigma_E) · H` is not the event's `R_e`. Either the keys are not the event's
 * originator, or the transfer was sent with a non-derived ephemeral scalar
 * (one predating deterministic `r_e`, or an explicit `rE` override). This is
 * an outcome, not a proving failure (stellar-confidential
 * docs/sdk/clients.md#disclosure-construction); {@link proveSenderDisclosure}
 * returns it as a value instead of throwing.
 */
export declare class NotDisclosableError extends Error {
    readonly reason: "ephemeral-scalar-mismatch";
    constructor();
}
/**
 * Establish D-sender disclosability (docs/sdk/clients.md#disclosure-construction):
 * derive the candidate `r_e` from `(vk, sigma_E)` and compare `r_e · H` with
 * the event's `R_e`. Returns the scalar, or `null` when the event is not
 * disclosable by `keys`. Authoritative, and costs one Poseidon2 call and one
 * scalar multiplication — check this rather than a stored per-transfer flag.
 */
export declare function senderEphemeralScalar(keys: KeyPair, event: Pick<DisclosedTransferFields, "rE" | "sigma">): bigint | null;
/** @throws {NotDisclosableError} when {@link senderEphemeralScalar} returns null. */
export declare function buildDiscloseSenderWitness(p: DiscloseSenderParams): DiscloseSenderWitness;
//# sourceMappingURL=disclose-sender.d.ts.map