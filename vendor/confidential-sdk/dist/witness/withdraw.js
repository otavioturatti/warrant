/**
 * Withdraw-circuit witness. Debits `amount` from the spendable
 * balance to the public SEP-41 side, re-blinds the remainder, and emits a
 * sender-auditor balance checkpoint plus an escrow of the new blinding.
 *
 * Public-input order (16 fields, matches `storage.rs::withdraw`):
 *   C_spend, Y, addr_f, K_aud_s, a, C_spend', sigma, b_tilde, R_e,
 *   b_tilde_aud_s, r_tilde_aud_s
 */
import { H, commit, scalarMul, ecdh } from "../crypto/grumpkin.js";
import { randomScalar } from "../crypto/field.js";
import { deriveEphemeralRE, deriveSpendR, encryptAuditorSender, encryptBalance, } from "../crypto/poseidon2.js";
import { fieldIn, pointIn } from "./common.js";
export function buildWithdrawWitness(p) {
    const { keys, v, r, amount, kAudS } = p;
    if (amount < 0n)
        throw new Error("withdraw amount must be non-negative");
    const vNew = v - amount;
    if (vNew < 0n)
        throw new Error("withdraw amount exceeds spendable balance");
    const sigma = p.sigma ?? randomScalar();
    // Deterministic (vk + sigma), like transfer: the holder can re-derive r_e
    // from the emitted event alone. deriveEphemeralRE throws on the
    // negligible zero output (W8 requires r_e ≠ 0) — resample sigma then.
    const rE = p.rE ?? deriveEphemeralRE(keys.vk, sigma);
    const cSpend = commit(v, r);
    const rNew = deriveSpendR(keys.vk, sigma);
    const cSpendNew = commit(vNew, rNew);
    const bTilde = encryptBalance(vNew, keys.vk, sigma);
    const rePoint = scalarMul(rE, H);
    // Sender-auditor channel (W_a3): only the balance checkpoint (W_a4) and the
    // escrow of the new blinding r' (W_a5) — the withdrawn amount is public, so
    // the amount lane is not emitted.
    const sAsX = ecdh(rE, kAudS);
    const { bAudS, rAudS } = encryptAuditorSender(sAsX, sigma, { amount, vNew, rNew });
    const inputs = {
        sk: fieldIn(keys.sk),
        v: fieldIn(v),
        r: fieldIn(r),
        r_e: fieldIn(rE),
        ...pointIn("c_spend", cSpend),
        ...pointIn("y", keys.Y),
        addr_f: fieldIn(keys.addrF),
        ...pointIn("k_aud_s", kAudS),
        a: fieldIn(amount),
        ...pointIn("c_spend_new", cSpendNew),
        sigma: fieldIn(sigma),
        b_tilde: fieldIn(bTilde),
        ...pointIn("r_e", rePoint),
        b_tilde_aud_s: fieldIn(bAudS),
        r_tilde_aud_s: fieldIn(rAudS),
    };
    return {
        inputs,
        payload: { cSpendNew, bTilde, rE: rePoint, sigma, bAudS, rAudS },
        next: { v: vNew, r: rNew, cSpend: cSpendNew },
    };
}
//# sourceMappingURL=withdraw.js.map