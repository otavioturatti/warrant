/**
 * SpenderTransfer-circuit witness (`confidential_transfer_from`). A spender
 * moves `amount` out of an owner's allowance `C_a` into the recipient's
 * receiving balance, re-commits the remainder as `C_a'`, and emits the
 * recipient-auditor channel plus the OWNER-auditor channel.
 *
 * Every pad, and the ephemeral scalar, is keyed by the fresh replacement salt
 * `σ_a'`; the stored `σ_a` only opens the current allowance (O3). The circuit
 * does not constrain `vk`: contract binding comes through `C_a` (O2/O3).
 *
 * Public-input order (25 fields, matches `storage.rs::confidential_transfer_from`):
 *   C_a, sigma_a, Y_op, PVK_recipient, K_aud_r, K_aud_s, C_a', C_transfer,
 *   R_e, v_tilde, a_tilde', sigma_a', v_tilde_aud_r, r_tilde_aud_r,
 *   v_tilde_aud_s, a_tilde_aud_s, r_tilde_aud_s
 */
import { H, commit, scalarMul, ecdh } from "../crypto/grumpkin.js";
import { randomScalar, frAdd } from "../crypto/field.js";
import { DOMAIN } from "../crypto/constants.js";
import { deriveAllowR, deriveEphemeralRE, deriveTransferBlind, encryptAllowance, encryptAmount, encryptAuditorSender, spongeSqueeze2, } from "../crypto/poseidon2.js";
import { fieldIn, pointIn } from "./common.js";
export function buildSpenderTransferWitness(p) {
    const { keys, allowance, amount, pvkRecipient, kAudR, kAudS } = p;
    const { dvk, sigmaA, v: vA } = allowance;
    if (amount < 0n)
        throw new Error("transfer amount must be non-negative");
    const vANew = vA - amount;
    if (vANew < 0n)
        throw new Error("transfer amount exceeds the allowance");
    // O14: the replacement salt must differ from the stored one.
    if (p.sigmaANew !== undefined && p.sigmaANew === sigmaA) {
        throw new Error("sigmaANew must differ from the delegation's current salt (O14)");
    }
    let sigmaANew = p.sigmaANew ?? randomScalar();
    while (sigmaANew === sigmaA)
        sigmaANew = randomScalar();
    const rE = p.rE ?? deriveEphemeralRE(keys.vk, sigmaANew);
    // Current allowance (O2, O3).
    const rA = deriveAllowR(dvk, sigmaA);
    const cA = commit(vA, rA);
    const rePoint = scalarMul(rE, H);
    // Recipient ECDH → transfer commitment + encrypted amount (O5–O9).
    const sX = ecdh(rE, pvkRecipient);
    const rTransfer = deriveTransferBlind(sX, sigmaANew);
    const cTransfer = commit(amount, rTransfer);
    const vTilde = encryptAmount(amount, sX, sigmaANew);
    // New allowance (O10–O12).
    const rANew = deriveAllowR(dvk, sigmaANew);
    const cANew = commit(vANew, rANew);
    const aTildeNew = encryptAllowance(vANew, dvk, sigmaANew);
    // Recipient-auditor channel (O_a1–O_a4), two-wide.
    const sArX = ecdh(rE, kAudR);
    const mR = spongeSqueeze2(DOMAIN.AUDITOR_RECIPIENT, sArX, sigmaANew);
    const vAudR = frAdd(amount, mR[0]);
    const rAudR = frAdd(rTransfer, mR[1]);
    // Owner-auditor channel (O_a5–O_a9): amount, post-transfer allowance, and
    // the escrow of the new allowance blinding r_a'.
    const sAsX = ecdh(rE, kAudS);
    const { vAudS, bAudS: aAudS, rAudS } = encryptAuditorSender(sAsX, sigmaANew, {
        amount,
        vNew: vANew,
        rNew: rANew,
    });
    const inputs = {
        sk_op: fieldIn(keys.sk),
        dvk_i: fieldIn(dvk),
        v_a: fieldIn(vA),
        r_a: fieldIn(rA),
        v_transfer: fieldIn(amount),
        r_e: fieldIn(rE),
        ...pointIn("c_a", cA),
        sigma_a: fieldIn(sigmaA),
        ...pointIn("y_op", keys.Y),
        ...pointIn("pvk_recipient", pvkRecipient),
        ...pointIn("k_aud_r", kAudR),
        ...pointIn("k_aud_s", kAudS),
        ...pointIn("c_a_new", cANew),
        ...pointIn("c_transfer", cTransfer),
        ...pointIn("r_e", rePoint),
        v_tilde: fieldIn(vTilde),
        a_tilde_new: fieldIn(aTildeNew),
        sigma_a_new: fieldIn(sigmaANew),
        v_tilde_aud_r: fieldIn(vAudR),
        r_tilde_aud_r: fieldIn(rAudR),
        v_tilde_aud_s: fieldIn(vAudS),
        a_tilde_aud_s: fieldIn(aAudS),
        r_tilde_aud_s: fieldIn(rAudS),
    };
    return {
        inputs,
        payload: {
            cANew,
            cTransfer,
            rE: rePoint,
            vTilde,
            aTildeNew,
            sigmaANew,
            vAudR,
            rAudR,
            vAudS,
            aAudS,
            rAudS,
        },
        next: { v: vANew, r: rANew, cA: cANew, sigmaA: sigmaANew, aTilde: aTildeNew },
        recipientView: { vTransfer: amount, rTransfer, cTransfer },
        rEScalar: rE,
    };
}
//# sourceMappingURL=spender-transfer.js.map