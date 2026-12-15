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
import { fromHex, toHex32, bytesToHex } from "../crypto/field.js";
import { eventRef } from "../chain/events.js";
import { buildDiscloseRecipientWitness } from "../witness/disclose-recipient.js";
import { buildDiscloseSenderWitness, NotDisclosableError, } from "../witness/disclose-sender.js";
import { DISCLOSE_RECIPIENT_CIRCUIT_ID, DISCLOSE_SENDER_CIRCUIT_ID, disclosureNonce, isDisclosableEvent, } from "./types.js";
import { pointFromJson, pointToJson } from "./recipient.js";
export async function proveRecipientDisclosure(params) {
    const { keys, event, request, prover } = params;
    requireZk(prover, DISCLOSE_RECIPIENT_CIRCUIT_ID);
    requireDisclosable(event, DISCLOSE_RECIPIENT_CIRCUIT_ID);
    const w = buildDiscloseRecipientWitness({
        keys,
        event: { rE: event.rE, sigma: disclosureNonce(event), vTilde: event.vTilde },
        pR: pointFromJson(request.pR),
        nu: fromHex(request.nu),
    });
    const { proof } = await prover.prove(w.inputs);
    return bundle(DISCLOSE_RECIPIENT_CIRCUIT_ID, event, proof, w);
}
export async function proveSenderDisclosure(params) {
    const { keys, event, pvkB, request, prover } = params;
    requireZk(prover, DISCLOSE_SENDER_CIRCUIT_ID);
    requireDisclosable(event, DISCLOSE_SENDER_CIRCUIT_ID);
    // The builder establishes disclosability first, so a non-disclosable event
    // never reaches the prover.
    let w;
    try {
        w = buildDiscloseSenderWitness({
            keys,
            event: { rE: event.rE, sigma: disclosureNonce(event), vTilde: event.vTilde },
            pvkB,
            pR: pointFromJson(request.pR),
            nu: fromHex(request.nu),
        });
    }
    catch (e) {
        if (e instanceof NotDisclosableError)
            return { disclosable: false, reason: e.reason };
        throw e;
    }
    const { proof } = await prover.prove(w.inputs);
    return { disclosable: true, bundle: bundle(DISCLOSE_SENDER_CIRCUIT_ID, event, proof, w) };
}
/** Disclosure proofs are ZK-flavour; a non-ZK proof never verifies against the pin. */
function requireZk(prover, circuitId) {
    if (!prover.zk) {
        throw new Error(`${circuitId}: disclosure provers must be constructed with { zk: true } (circuits/disclosure/${circuitId}.vk.json)`);
    }
}
/**
 * The type already says so; this catches an untyped caller passing another
 * event, which would otherwise fail deep in the witness builder.
 */
function requireDisclosable(event, circuitId) {
    if (!isDisclosableEvent(event)) {
        throw new Error(`${circuitId}: disclosures cover Transfer and SpenderTransfer events, not "${event.type}"`);
    }
}
function bundle(circuitId, event, proof, w) {
    return {
        circuitId,
        refE: eventRef(event),
        proof: "0x" + bytesToHex(proof),
        rDisc: pointToJson(w.rDisc),
        vTildeDisc: toHex32(w.vTildeDisc),
    };
}
//# sourceMappingURL=prove.js.map