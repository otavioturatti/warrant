/**
 * Holder-side disclosure proving:
 * take a recipient's request `(P_R, nu)` and a `Transfer` or `SpenderTransfer`
 * event, produce the proof bundle to hand back. One entry point per role:
 *
 *   - proveRecipientDisclosure — the event paid me (D-recipient)
 *   - proveSenderDisclosure    — I sent the event (D-sender; r_e is
 *                                re-derived from vk + the event's σ_E, and
 *                                an event it does not reproduce is reported
 *                                as not disclosable)
 *
 * The event nonce `σ_E` is `σ` for a Transfer and `σ_a'` for a
 * SpenderTransfer. The D-sender originator of a SpenderTransfer is the
 * spender; the owner cannot D-sender it.
 *
 * Pure orchestration over the witness builders + prover; the heavy lifting
 * (ECDH decrypt, U-block) is in witness/disclose-{recipient,sender}.ts.
 */
import type { KeyPair } from "../crypto/keys.js";
import type { Point } from "../crypto/grumpkin.js";
import type { CircuitProver } from "../proving/prover.js";
import { NotDisclosableError } from "../witness/disclose-sender.js";
import { type DisclosableEvent, type DisclosureBundle, type DisclosureRequest } from "./types.js";
/**
 * Outcome of a D-sender attempt. `disclosable: false` carries neither a proof
 * nor an amount: the event's `R_e` is not `deriveEphemeralRE(vk, sigma) · H`
 * for these keys, so no D-sender proof exists for it (see
 * `senderEphemeralScalar`). It is not an error — the transfer may predate
 * deterministic ephemeral scalars.
 */
export type SenderDisclosureOutcome = {
    disclosable: true;
    bundle: DisclosureBundle;
} | {
    disclosable: false;
    reason: NotDisclosableError["reason"];
};
export declare function proveRecipientDisclosure(params: {
    /** Holder's key set — must be the event's `to` account. */
    keys: KeyPair;
    /** The inbound transfer or spender-transfer event being disclosed. */
    event: DisclosableEvent;
    /** The recipient's request, received out-of-band. */
    request: DisclosureRequest;
    /** ZK prover over the shared disclose_recipient artifact (`circuits/disclosure/`). */
    prover: CircuitProver;
}): Promise<DisclosureBundle>;
export declare function proveSenderDisclosure(params: {
    /**
     * Originator's key set: the event's `from` account for a Transfer, its
     * `spender` for a SpenderTransfer.
     */
    keys: KeyPair;
    /** The outbound transfer or spender-transfer event being disclosed. */
    event: DisclosableEvent;
    /** Transfer recipient's stored viewing key (read from the account at `E.to`). */
    pvkB: Point;
    /** The recipient's request, received out-of-band. */
    request: DisclosureRequest;
    /** ZK prover over the shared disclose_sender artifact (`circuits/disclosure/`). */
    prover: CircuitProver;
}): Promise<SenderDisclosureOutcome>;
//# sourceMappingURL=prove.d.ts.map