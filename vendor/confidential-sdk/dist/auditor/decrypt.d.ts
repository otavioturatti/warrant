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
import { type Point } from "../crypto/grumpkin.js";
import type { SetSpenderEvent, SpenderTransferEvent, TransferEvent, WithdrawEvent } from "../chain/events.js";
/** What the sender's auditor learns from one transfer (T_a5–T_a9). */
export interface AuditedSenderChannel {
    /** Transfer amount `v_transfer`. */
    amount: bigint;
    /** Sender's post-transfer spendable balance `v_A − v_transfer`. */
    senderBalance: bigint;
    /**
     * Sender's post-transfer spendable blinding `r_A'` — with `senderBalance`, a
     * full opening of the sender's new `C_spend`.
     */
    senderBlinding: bigint;
}
/** What the recipient's auditor learns from one transfer (T_a1–T_a4). */
export interface AuditedRecipientChannel {
    /** Transfer amount `v_transfer`. */
    amount: bigint;
    /**
     * Per-transfer Pedersen randomness `r_transfer` — with `amount`, a full
     * opening of `C_transfer`.
     */
    rTransfer: bigint;
}
/** Decrypt a transfer's sender-auditor channel with the auditor secret `k`. */
export declare function auditTransferSenderChannel(k: bigint, ev: Pick<TransferEvent, "rE" | "sigma" | "vAudS" | "bAudS" | "rAudS">): AuditedSenderChannel;
/** Decrypt a transfer's recipient-auditor channel with the auditor secret `k`. */
export declare function auditTransferRecipientChannel(k: bigint, ev: Pick<TransferEvent, "rE" | "sigma" | "vAudR" | "rAudR">): AuditedRecipientChannel;
/** Both channels of one transfer, decrypted under a single auditor key. */
export interface AuditedTransfer {
    /** Transfer amount `v_transfer` (from the sender channel). */
    amount: bigint;
    /** Sender's post-transfer spendable balance. */
    senderBalance: bigint;
    /** Sender's post-transfer spendable blinding (sender channel, lane 2). */
    senderBlinding: bigint;
    /** Per-transfer Pedersen randomness (recipient channel). */
    rTransfer: bigint;
    /**
     * The amount decrypts independently on each channel; under the correct key
     * the two MUST agree (the circuit constrains both to the same `v_transfer`).
     * `false` means `k` is not the auditor key for both parties of this event.
     */
    channelsAgree: boolean;
}
/**
 * Decrypt everything a transfer reveals to an auditor holding `k` for BOTH
 * the sender's and the recipient's `auditor_id` — the single-auditor setup
 * where every account registers under auditor id 0.
 */
export declare function auditTransfer(k: bigint, ev: TransferEvent): AuditedTransfer;
/**
 * Decrypt a withdraw's sender-auditor checkpoint: the post-withdrawal
 * spendable balance `v − a` and blinding `r'`, a full opening of the new
 * `C_spend`. The amount itself is public in the event.
 *
 * The pads are lanes 1 and 2 of `sponge_squeeze_3(δ_aud_s, s, σ)` — the same
 * lanes the transfer sender channel uses (W_a3–W_a5). Lane 0, the amount slot,
 * is deliberately skipped.
 */
export declare function auditWithdraw(k: bigint, ev: Pick<WithdrawEvent, "rE" | "sigma" | "bAudS" | "rAudS">): {
    senderBalance: bigint;
    senderBlinding: bigint;
};
/** What the owner's auditor learns from one `set_spender` (S_a1–S_a6, S14). */
export interface AuditedSetSpender {
    /** The escrowed allowance `v_a` (lane 0). */
    amount: bigint;
    /** Owner's post-escrow spendable balance `v − v_a` (lane 1). */
    senderBalance: bigint;
    /** Owner's post-escrow spendable blinding `r'` (lane 2); opens `C_spend'` with `senderBalance`. */
    senderBlinding: bigint;
    /** Allowance blinding `r_a` (tag 17); opens the new `C_a` with `amount`. */
    allowanceBlinding: bigint;
}
/**
 * Decrypt a `set_spender` under the owner's auditor secret `k`: the three
 * lanes of a transfer's sender channel, plus `r_a` under tag 17. `op_i` for
 * the `r_a` escrow comes from the event's `spender` topic.
 */
export declare function auditSetSpender(k: bigint, ev: Pick<SetSpenderEvent, "spender" | "rE" | "sigma" | "vAudS" | "bAudS" | "rAudS" | "raAudS">): AuditedSetSpender;
/** What the owner's auditor learns from one `spender_transfer` (O_a5–O_a9). */
export interface AuditedOwnerChannel {
    /** Transfer amount `v_transfer` (lane 0). */
    amount: bigint;
    /** Post-transfer allowance `v_a − v_transfer` (lane 1). */
    allowance: bigint;
    /** Post-transfer allowance blinding `r_a'` (lane 2); opens `C_a'` with `allowance`. */
    allowanceBlinding: bigint;
}
/**
 * Decrypt a spender transfer's owner-auditor channel: the three lanes of a
 * transfer's sender channel, keyed by `σ_a'`, with the allowance in place of
 * the balance.
 */
export declare function auditSpenderTransferOwnerChannel(k: bigint, ev: Pick<SpenderTransferEvent, "rE" | "sigmaANew" | "vAudS" | "aAudS" | "rAudS">): AuditedOwnerChannel;
/**
 * Decrypt a spender transfer's recipient-auditor channel: the same two lanes
 * as a transfer's, keyed by `σ_a'` instead of `σ`.
 */
export declare function auditSpenderTransferRecipientChannel(k: bigint, ev: Pick<SpenderTransferEvent, "rE" | "sigmaANew" | "vAudR" | "rAudR">): AuditedRecipientChannel;
/** Both channels of one spender transfer, decrypted under a single auditor key. */
export interface AuditedSpenderTransfer extends AuditedOwnerChannel {
    /** Per-transfer Pedersen randomness (recipient channel). */
    rTransfer: bigint;
    /**
     * The amount decrypts independently on each channel and MUST agree under
     * the correct key; `false` means `k` is not the auditor key of both the
     * owner (`from`) and the recipient (`to`).
     */
    channelsAgree: boolean;
}
/** {@link auditTransfer} for a `spender_transfer`: one key for owner and recipient. */
export declare function auditSpenderTransfer(k: bigint, ev: SpenderTransferEvent): AuditedSpenderTransfer;
/** The registry public key `K_aud = k·H` for an auditor secret `k`. */
export declare function auditorPublicKey(k: bigint): Point;
//# sourceMappingURL=decrypt.d.ts.map