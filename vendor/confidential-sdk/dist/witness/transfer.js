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
import { H, commit, scalarMul, ecdh } from "../crypto/grumpkin.js";
import { randomScalar, frAdd } from "../crypto/field.js";
import { DOMAIN } from "../crypto/constants.js";
import { deriveEphemeralRE, deriveSpendR, deriveTransferBlind, encryptAmount, encryptAuditorSender, encryptBalance, spongeSqueeze2, } from "../crypto/poseidon2.js";
import { fieldIn, pointIn } from "./common.js";
export function buildTransferWitness(p) {
    const { keys, v, r, amount, pvkB, kAudR, kAudS } = p;
    if (amount < 0n)
        throw new Error("transfer amount must be non-negative");
    const vNew = v - amount;
    if (vNew < 0n)
        throw new Error("transfer amount exceeds spendable balance");
    const sigma = p.sigma ?? randomScalar();
    // Deterministic by default (vk + sigma) so the sender can re-derive r_e
    // from the emitted event alone and build D-sender disclosures later. The
    // circuit only constrains R_e = r_e·H and r_e ≠ 0, so an explicit random
    // p.rE remains equally valid.
    const rE = p.rE ?? deriveEphemeralRE(keys.vk, sigma);
    // Sender balance conservation.
    const cSpend = commit(v, r);
    const rNew = deriveSpendR(keys.vk, sigma);
    const cSpendNew = commit(vNew, rNew);
    const bTilde = encryptBalance(vNew, keys.vk, sigma);
    const rePoint = scalarMul(rE, H);
    // Recipient ECDH → transfer commitment + encrypted amount.
    const sX = ecdh(rE, pvkB);
    const rTransfer = deriveTransferBlind(sX, sigma);
    const cTransfer = commit(amount, rTransfer);
    const vTilde = encryptAmount(amount, sX, sigma);
    // Recipient-auditor channel, two-wide (amount mask, then r_transfer mask).
    const sArX = ecdh(rE, kAudR);
    const mR = spongeSqueeze2(DOMAIN.AUDITOR_RECIPIENT, sArX, sigma);
    const vAudR = frAdd(amount, mR[0]);
    const rAudR = frAdd(rTransfer, mR[1]);
    // Sender-auditor channel (T_a6–T_a9): amount, balance checkpoint, and the
    // escrow of the new spendable blinding r_A'.
    const sAsX = ecdh(rE, kAudS);
    const { vAudS, bAudS, rAudS } = encryptAuditorSender(sAsX, sigma, { amount, vNew, rNew });
    const inputs = {
        sk: fieldIn(keys.sk),
        v: fieldIn(v),
        r: fieldIn(r),
        v_transfer: fieldIn(amount),
        r_e: fieldIn(rE),
        ...pointIn("c_spend", cSpend),
        ...pointIn("y", keys.Y),
        ...pointIn("pvk_b", pvkB),
        addr_f: fieldIn(keys.addrF),
        ...pointIn("k_aud_r", kAudR),
        ...pointIn("k_aud_s", kAudS),
        ...pointIn("c_spend_new", cSpendNew),
        ...pointIn("c_transfer", cTransfer),
        ...pointIn("r_e", rePoint),
        v_tilde: fieldIn(vTilde),
        b_tilde: fieldIn(bTilde),
        sigma: fieldIn(sigma),
        v_tilde_aud_r: fieldIn(vAudR),
        r_tilde_aud_r: fieldIn(rAudR),
        v_tilde_aud_s: fieldIn(vAudS),
        b_tilde_aud_s: fieldIn(bAudS),
        r_tilde_aud_s: fieldIn(rAudS),
    };
    return {
        inputs,
        payload: {
            cSpendNew,
            cTransfer,
            rE: rePoint,
            vTilde,
            bTilde,
            sigma,
            vAudR,
            rAudR,
            vAudS,
            bAudS,
            rAudS,
        },
        next: { v: vNew, r: rNew, cSpend: cSpendNew },
        recipientView: { vTransfer: amount, rTransfer, cTransfer },
        rEScalar: rE,
    };
}
//# sourceMappingURL=transfer.js.map