/**
 * Wire types for the off-chain selective-disclosure protocol. Everything
 * here is JSON: field elements are
 * 0x-prefixed 32-byte hex, points are `{ x, y }` hex pairs. These objects are
 * what the two parties copy/paste (or POST) between each other — they never
 * touch the chain.
 */
/** Whether a decoded event is one a disclosure circuit covers. */
export function isDisclosableEvent(ev) {
    return ev.type === "transfer" || ev.type === "spender_transfer";
}
/** `σ_E`: `σ` for a Transfer, `σ_a'` for a SpenderTransfer. */
export function disclosureNonce(ev) {
    return ev.type === "transfer" ? ev.sigma : ev.sigmaANew;
}
/**
 * The account whose ephemeral scalar keyed the event, i.e. who can D-sender
 * it, and the event field it is read from: `from` for a Transfer, the
 * `spender` (NOT the owner) for a SpenderTransfer
 * (d-sender.md#coverage-asymmetry-owner-cannot-d-sender-a-spendertransfer).
 */
export function disclosureOriginator(ev) {
    return ev.type === "transfer"
        ? { field: "from", account: ev.from }
        : { field: "spender", account: ev.spender };
}
/** D-recipient: "this on-chain payment paid me this amount". */
export const DISCLOSE_RECIPIENT_CIRCUIT_ID = "disclose_recipient";
/** D-sender: "this on-chain payment was sent by me for this amount". */
export const DISCLOSE_SENDER_CIRCUIT_ID = "disclose_sender";
export const DISCLOSURE_CIRCUIT_IDS = [
    DISCLOSE_RECIPIENT_CIRCUIT_ID,
    DISCLOSE_SENDER_CIRCUIT_ID,
];
//# sourceMappingURL=types.js.map