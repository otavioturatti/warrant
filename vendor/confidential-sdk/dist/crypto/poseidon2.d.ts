/**
 * Poseidon2 over BN254 `F_r`, reconstructed on top of the raw permutation from
 * `@zkpassport/poseidon2` so the sponge matches `circuits/lib/src/lib.nr`
 * byte-for-byte. We deliberately do NOT use the package's own `poseidon2Hash`
 * sponge — its padding/IV convention is its own and we cannot let it drift from
 * the circuit's.
 *
 * Sponge (lib.nr `sponge`): width 4, rate 3, capacity 1.
 *   - `iv = len * 2^64` placed at `state[3]`; state starts `[0,0,0,iv]`.
 *   - absorb 3 elements at a time by ADDING into `state[0..3]`, then permute.
 *   - one trailing permute for any non-multiple-of-3 remainder.
 *   - squeeze `state[0]`.
 *
 * `poseidon_with_domain(d, inputs)` prepends the domain tag, so it is just
 * `sponge([d, ...inputs])`.
 */
/** Generic sponge over `F_r`, matching `lib.nr::sponge`. */
export declare function sponge(inputs: bigint[]): bigint;
/** The single Poseidon2 funnel: domain tag is always the first absorbed field. */
export declare function poseidonWithDomain(d: bigint, inputs: bigint[]): bigint;
/**
 * Three-squeeze sponge (`lib.nr::sponge_squeeze_3`): absorbs `(d, s, sigma)` —
 * `s` being the ECDH shared-secret scalar from {@link ecdh} — in one block and
 * returns `[state[0], state[1], state[2]]`. Lane 0 is the amount mask, lane 1
 * the balance/allowance mask, lane 2 the escrow of the blinding the operation
 * writes. Only the sender-auditor channel ({@link DOMAIN.AUDITOR_SENDER}) is
 * read three-wide.
 */
export declare function spongeSqueeze3(d: bigint, sx: bigint, sigma: bigint): [bigint, bigint, bigint];
/**
 * Two-squeeze sponge (`lib.nr::sponge_squeeze_2`): the first two lanes of
 * {@link spongeSqueeze3} — same absorb, same permutation. Index 0 is the amount
 * mask, index 1 the randomness mask. Only the recipient-auditor channel
 * ({@link DOMAIN.AUDITOR_RECIPIENT}) is read two-wide.
 */
export declare function spongeSqueeze2(d: bigint, sx: bigint, sigma: bigint): [bigint, bigint];
/** `vk = Poseidon2(VIEWING_KEY, sk, addr_f)`. */
export declare const vkFromSk: (sk: bigint, addrF: bigint) => bigint;
/** `dvk = Poseidon2(DELEGATION_VIEWING_KEY, vk, op_i)`. */
export declare const dvkFromVkOp: (vk: bigint, opI: bigint) => bigint;
/** `r' = Poseidon2(SPEND_RANDOMNESS, vk, sigma)`. */
export declare const deriveSpendR: (vk: bigint, sigma: bigint) => bigint;
/** `r_a = Poseidon2(ALLOWANCE_RANDOMNESS, dvk, sigma_a)`. */
export declare const deriveAllowR: (dvk: bigint, sigmaA: bigint) => bigint;
/**
 * `r_transfer = Poseidon2(TRANSFER_BLINDING, s, sigma)`. `s` is the recipient-ECDH
 * shared-secret SCALAR from {@link ecdh} (no longer a bare x-coordinate).
 */
export declare const deriveTransferBlind: (s: bigint, sigma: bigint) => bigint;
/**
 * Deterministic ephemeral scalar `r_e = Poseidon2(EPHEMERAL_KEY, vk, sigma)`.
 *
 * The circuits leave `r_e` a free witness, so deriving it (instead of
 * sampling) changes nothing on-chain — but it lets the SENDER re-derive the
 * scalar for any past outgoing transfer from `vk` plus the event's public
 * `sigma`, which is what makes D-sender disclosures work without retaining
 * per-transfer state. Uniqueness comes from `sigma` (fresh per attempt);
 * secrecy from `vk`. Throws {@link ZeroEphemeralScalarError} on the
 * ~2⁻²⁵⁴-probability zero output (T8/W8 require `r_e ≠ 0`) — resample `sigma`
 * if that ever happens.
 */
export declare const deriveEphemeralRE: (vk: bigint, sigma: bigint) => bigint;
/** {@link deriveEphemeralRE} produced the forbidden `r_e = 0`. */
export declare class ZeroEphemeralScalarError extends Error {
    constructor();
}
/** `v_tilde = v_transfer + Poseidon2(TRANSFER_AMOUNT, s, sigma)`. */
export declare const encryptAmount: (vTransfer: bigint, s: bigint, sigma: bigint) => bigint;
/** `b_tilde = v_new + Poseidon2(ENCRYPTED_BALANCE, vk, sigma)`. */
export declare const encryptBalance: (vNew: bigint, vk: bigint, sigma: bigint) => bigint;
/** `a_tilde = v_a + Poseidon2(ENCRYPTED_ALLOWANCE, dvk, sigma_a)`. */
export declare const encryptAllowance: (vA: bigint, dvk: bigint, sigmaA: bigint) => bigint;
/** `escrowed_dvk = dvk + Poseidon2(ESCROWED_DELEGATION_VIEWING_KEY, s, op_i)`. */
export declare const encryptEscDvk: (dvk: bigint, s: bigint, opI: bigint) => bigint;
/**
 * Sender-auditor channel ({@link DOMAIN.AUDITOR_SENDER}, read three-wide):
 * with `m = sponge_squeeze_3(AUDITOR_SENDER, s, sigma)`,
 * `v_tilde_aud_s = amount + m[0]`, the balance checkpoint
 * `b_tilde_aud_s = v_new + m[1]`, and the escrow of the new spendable blinding
 * `r_tilde_aud_s = r_new + m[2]`. Transfer emits all three (T_a6–T_a9);
 * withdraw only the checkpoint lanes (W_a3–W_a5) — its amount is public. Every
 * lane adds in-circuit, so mod r (`frAdd`), the blinding escrow included.
 */
export declare function encryptAuditorSender(sAs: bigint, sigma: bigint, plain: {
    amount: bigint;
    vNew: bigint;
    rNew: bigint;
}): {
    vAudS: bigint;
    bAudS: bigint;
    rAudS: bigint;
};
/**
 * `r_a_tilde_aud_s = r_a + Poseidon2(ESCROWED_ALLOWANCE_BLINDING_AUDITOR, s_a_s, op_i)`
 * — the set_spender allowance-blinding escrow to the owner's auditor (S14).
 */
export declare const encryptEscAllowRAuditor: (rA: bigint, sAs: bigint, opI: bigint) => bigint;
/**
 * `v_tilde_disc = v_tx + Poseidon2(DISCLOSURE, s_disc, nu)` — the U3 stage
 * of every selective-disclosure circuit, where `s_disc = ecdh(r_disc, P_R)`
 * is the ECDH scalar (U2), not a raw x-coordinate. The recipient inverts it
 * with {@link decryptWithDomain} after recovering `s_disc = ecdh(r_R, R_disc)`.
 */
export declare const encryptDisclosure: (vTx: bigint, sDisc: bigint, nu: bigint) => bigint;
/**
 * Decrypt a scalar ciphertext: `plaintext = ciphertext - Poseidon2(tag, ...)`.
 * Used by the state engine to recover `v_new` from an emitted `b_tilde`, etc.
 */
export declare const decryptWithDomain: (ciphertext: bigint, d: bigint, a: bigint, b: bigint) => bigint;
//# sourceMappingURL=poseidon2.d.ts.map