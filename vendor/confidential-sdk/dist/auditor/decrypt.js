/**
 * Auditor-side event decryption.
 *
 * The auditor holds the Grumpkin secret `k` behind the registry key
 * `K_aud = k·H` and decrypts the auditor ciphertexts every withdraw, transfer,
 * set_spender and spender_transfer event carries — using nothing but the
 * public event and `k`. No viewing
 * keys, no holder cooperation, no extra on-chain data:
 *
 *   s     = ecdh(k, R_e)             (ECDH against the event's ephemeral point;
 *                                     equals the prover's ecdh(r_e, K_aud))
 *   masks = SpongeSqueeze3(δ_aud_s, s, σ)   sender channel, three lanes
 *         | SpongeSqueeze2(δ_aud_r, s, σ)   recipient channel, two lanes
 *   plaintext = ciphertext − mask
 *
 * Channels:
 *   - sender channel (δ_aud_s):    transfer amount + sender's post-op balance
 *     + sender's post-op spendable blinding r' (lane 2) — together a full
 *     opening of the sender's new C_spend
 *   - recipient channel (δ_aud_r): transfer amount + per-transfer Pedersen
 *     randomness r_transfer (a full opening of C_transfer, hence of the
 *     recipient's receiving balance between merges)
 *
 * Withdraw events carry only the sender channel's checkpoint lanes: lane 1
 * (post-op balance) and lane 2 (post-op blinding). Lane 0, the amount slot,
 * goes unused because the withdrawn amount is public.
 *
 * Delegations (docs/protocol/auditing.md#spender-allowance-auditing): the
 * sender channel of `set_spender` and `spender_transfer` belongs to the
 * funds' OWNER, keyed by the owner's `auditor_id`. `set_spender` carries the
 * escrowed amount, the owner's post-escrow checkpoint (lanes 0–2), and the
 * allowance blinding `r_a` under its own tag 17 over `op_i`. A
 * `spender_transfer` keys both channels by `σ_a'` and its owner channel
 * carries the post-transfer allowance and its blinding `r_a'` in lanes 1–2.
 * Each event alone opens the `C_a` it wrote. `revoke_spender` opens no
 * channel: folding it needs the opening from the delegation's last
 * state-changing event, which a single-event decryptor does not keep.
 */
import { H, ecdh, scalarMul } from "../crypto/grumpkin.js";
import { frMod } from "../crypto/field.js";
import { DOMAIN } from "../crypto/constants.js";
import { addressToField } from "../crypto/address.js";
import { poseidonWithDomain, spongeSqueeze2, spongeSqueeze3 } from "../crypto/poseidon2.js";
/** Decrypt a transfer's sender-auditor channel with the auditor secret `k`. */
export function auditTransferSenderChannel(k, ev) {
    const sX = ecdh(k, ev.rE);
    const [mV, mB, mR] = spongeSqueeze3(DOMAIN.AUDITOR_SENDER, sX, ev.sigma);
    return {
        amount: frMod(ev.vAudS - mV),
        senderBalance: frMod(ev.bAudS - mB),
        senderBlinding: frMod(ev.rAudS - mR),
    };
}
/** Decrypt a transfer's recipient-auditor channel with the auditor secret `k`. */
export function auditTransferRecipientChannel(k, ev) {
    const sX = ecdh(k, ev.rE);
    const [mV, mR] = spongeSqueeze2(DOMAIN.AUDITOR_RECIPIENT, sX, ev.sigma);
    return { amount: frMod(ev.vAudR - mV), rTransfer: frMod(ev.rAudR - mR) };
}
/**
 * Decrypt everything a transfer reveals to an auditor holding `k` for BOTH
 * the sender's and the recipient's `auditor_id` — the single-auditor setup
 * where every account registers under auditor id 0.
 */
export function auditTransfer(k, ev) {
    const s = auditTransferSenderChannel(k, ev);
    const r = auditTransferRecipientChannel(k, ev);
    return {
        amount: s.amount,
        senderBalance: s.senderBalance,
        senderBlinding: s.senderBlinding,
        rTransfer: r.rTransfer,
        channelsAgree: s.amount === r.amount,
    };
}
/**
 * Decrypt a withdraw's sender-auditor checkpoint: the post-withdrawal
 * spendable balance `v − a` and blinding `r'`, a full opening of the new
 * `C_spend`. The amount itself is public in the event.
 *
 * The pads are lanes 1 and 2 of `sponge_squeeze_3(δ_aud_s, s, σ)` — the same
 * lanes the transfer sender channel uses (W_a3–W_a5). Lane 0, the amount slot,
 * is deliberately skipped.
 */
export function auditWithdraw(k, ev) {
    const sX = ecdh(k, ev.rE);
    const [, mB, mR] = spongeSqueeze3(DOMAIN.AUDITOR_SENDER, sX, ev.sigma);
    return { senderBalance: frMod(ev.bAudS - mB), senderBlinding: frMod(ev.rAudS - mR) };
}
/**
 * Decrypt a `set_spender` under the owner's auditor secret `k`: the three
 * lanes of a transfer's sender channel, plus `r_a` under tag 17. `op_i` for
 * the `r_a` escrow comes from the event's `spender` topic.
 */
export function auditSetSpender(k, ev) {
    const mRa = poseidonWithDomain(DOMAIN.ESCROWED_ALLOWANCE_BLINDING_AUDITOR, [ecdh(k, ev.rE), addressToField(ev.spender)]);
    return { ...auditTransferSenderChannel(k, ev), allowanceBlinding: frMod(ev.raAudS - mRa) };
}
/**
 * Decrypt a spender transfer's owner-auditor channel: the three lanes of a
 * transfer's sender channel, keyed by `σ_a'`, with the allowance in place of
 * the balance.
 */
export function auditSpenderTransferOwnerChannel(k, ev) {
    const s = auditTransferSenderChannel(k, {
        rE: ev.rE, sigma: ev.sigmaANew, vAudS: ev.vAudS, bAudS: ev.aAudS, rAudS: ev.rAudS,
    });
    return { amount: s.amount, allowance: s.senderBalance, allowanceBlinding: s.senderBlinding };
}
/**
 * Decrypt a spender transfer's recipient-auditor channel: the same two lanes
 * as a transfer's, keyed by `σ_a'` instead of `σ`.
 */
export function auditSpenderTransferRecipientChannel(k, ev) {
    return auditTransferRecipientChannel(k, { rE: ev.rE, sigma: ev.sigmaANew, vAudR: ev.vAudR, rAudR: ev.rAudR });
}
/** {@link auditTransfer} for a `spender_transfer`: one key for owner and recipient. */
export function auditSpenderTransfer(k, ev) {
    const o = auditSpenderTransferOwnerChannel(k, ev);
    const r = auditSpenderTransferRecipientChannel(k, ev);
    return { ...o, rTransfer: r.rTransfer, channelsAgree: o.amount === r.amount };
}
/** The registry public key `K_aud = k·H` for an auditor secret `k`. */
export function auditorPublicKey(k) {
    return scalarMul(k, H);
}
//# sourceMappingURL=decrypt.js.map