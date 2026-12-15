/**
 * Cross-language constants shared with the Noir circuits and the on-chain
 * contract. Every value here is a hard contract: if any of these diverges from
 * `circuits/lib/src/lib.nr` (generators, domain tags, IV base) or from the
 * Soroban host's field (the BN254 scalar field `F_r`), proofs silently fail to
 * verify or — worse — verify against the wrong statement.
 *
 * Source of truth: the Noir circuit library (`lib.nr`) that the deployed
 * circuits are compiled from.
 */
/**
 * BN254 scalar field order `r`. This is Noir's native `Field` modulus and the
 * Grumpkin **base** field (point coordinates live here). The Soroban host's
 * `Bn254Fr` is this field; "canonical" means a 32-byte big-endian value `< r`.
 */
export declare const FR_MODULUS = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
/**
 * BN254 base field order `p`. This is the Grumpkin **scalar** field — the
 * modulus that scalars are reduced by during point multiplication.
 *
 * Note `r < p`, so every `F_r` element (key material, blinding factors, salts —
 * all in `[0, r)`) is already a valid Grumpkin scalar with no reduction. That
 * is exactly why a Noir `Field` can be fed to `multi_scalar_mul` unambiguously.
 */
export declare const FP_MODULUS = 21888242871839275222246405745257275088696311157297823662689037894645226208583n;
/** Pedersen generator G (index 0). */
export declare const G_X = 3728882899078719075161482178784387565366481897740339799480980287259621149274n;
export declare const G_Y = 11985179162806396554955778097047359550576116765952231747549784474790041064285n;
/** Pedersen generator H (index 1). */
export declare const H_X = 2393473289045184898987089634332637236754766663897650125720167164137088869378n;
export declare const H_Y = 14752839959415467457196082350231122454649853219840744672802853620609001898278n;
/** IV multiplier: `iv = (input_length) * 2^64`, placed at the capacity slot. */
export declare const POSEIDON2_IV_BASE: bigint;
export declare const DOMAIN: {
    /** address_to_field(a) = Poseidon2(ADDRESS, lo, hi). */
    readonly ADDRESS: 1n;
    /** vk = Poseidon2(VIEWING_KEY, sk, addr_f). */
    readonly VIEWING_KEY: 2n;
    /** dvk = Poseidon2(DELEGATION_VIEWING_KEY, vk, op_i). */
    readonly DELEGATION_VIEWING_KEY: 3n;
    /** r' = Poseidon2(SPEND_RANDOMNESS, vk, sigma). */
    readonly SPEND_RANDOMNESS: 4n;
    /** r_transfer = Poseidon2(TRANSFER_BLINDING, s, sigma). */
    readonly TRANSFER_BLINDING: 5n;
    /** v_tilde = v_transfer + Poseidon2(TRANSFER_AMOUNT, s, sigma). */
    readonly TRANSFER_AMOUNT: 6n;
    /** b_tilde = v_new + Poseidon2(ENCRYPTED_BALANCE, vk, sigma). */
    readonly ENCRYPTED_BALANCE: 7n;
    /** a_tilde = v_a + Poseidon2(ENCRYPTED_ALLOWANCE, dvk, sigma_a). */
    readonly ENCRYPTED_ALLOWANCE: 8n;
    /** r_a = Poseidon2(ALLOWANCE_RANDOMNESS, dvk, sigma_a). */
    readonly ALLOWANCE_RANDOMNESS: 9n;
    /** escrowed_dvk = dvk + Poseidon2(ESCROWED_DELEGATION_VIEWING_KEY, s, op_i). */
    readonly ESCROWED_DELEGATION_VIEWING_KEY: 10n;
    /**
     * Sender / owner-auditor channel tag — the only tag squeezed three-wide:
     * lane 0 amount mask, lane 1 balance/allowance checkpoint mask, lane 2 the
     * escrow of the blinding the operation writes (W_a3 / T_a6 / S_a3 / O_a6).
     */
    readonly AUDITOR_SENDER: 11n;
    /** Recipient-auditor channel tag, squeezed two-wide (T_a2 / O_a2). */
    readonly AUDITOR_RECIPIENT: 12n;
    /**
     * ECDH shared-secret scalar extraction: `s = Poseidon2(ECDH_SHARED_SECRET,
     * S.x, S.y)` where `S = scalar · P`.
     *
     * Absorbing `S.y` (rather than taking `S.x` alone, as the previous revision
     * did) removes the negation invariance of an x-only extraction: `P` and
     * `-P = (P.x, -P.y)` share an x-coordinate, so `(scalar · P).x` mapped a key
     * and its negation — itself a valid, canonical registration — to the same
     * shared secret for every scalar. See {@link ecdh}.
     */
    readonly ECDH_SHARED_SECRET: 13n;
    /**
     * Wallet-side deterministic ephemeral scalar:
     * `r_e = Poseidon2(EPHEMERAL_KEY, vk, sigma)` (`delta_eph`).
     *
     * Absorbed neither in a circuit nor on-chain — `r_e` is a free private
     * witness there (only `R_e = r_e·H` and `r_e ≠ 0` are constrained) — so this
     * is not part of the on-chain wire contract. It IS part of the CROSS-CLIENT
     * contract: two wallets serving the same account must derive the same `r_e`
     * or transfers sent from one are not disclosable from the other. The value
     * is therefore fixed by the protocol, not chosen locally.
     */
    readonly EPHEMERAL_KEY: 14n;
    /**
     * Disclosure ciphertext to the disclosure recipient, aggregate variant
     * (`delta_disc_bind`, selective-disclosure/circuits/aggregate.md). Not yet
     * used: this SDK implements no aggregate disclosure.
     */
    readonly DISCLOSURE_BIND: 15n;
    /**
     * Off-chain selective-disclosure ciphertext to a disclosure recipient:
     * `v_tilde_disc = v_transfer + Poseidon2(DISCLOSURE, s_disc, nu)` with
     * `s_disc = ecdh(r_disc, P_R)` (`delta_disc`). Value fixed by
     * docs/protocol/domain-separators.md; absorbed by
     * `circuits/disclosure/noir/*` (`DISCLOSURE`).
     *
     * 16 rather than 13: the circuit library uses 13 for {@link DOMAIN.ECDH_SHARED_SECRET},
     * and the disclosure circuits call `ecdh()` themselves — a shared tag would put
     * two unrelated two-input Poseidon calls on one domain inside a single circuit,
     * making a disclosure pad collide with an ECDH scalar.
     */
    readonly DISCLOSURE: 16n;
    /**
     * Allowance-blinding escrow to the owner's auditor (S14):
     * `r_a_tilde_aud_s = r_a + Poseidon2(ESCROWED_ALLOWANCE_BLINDING_AUDITOR,
     * s_a_s, op_i)`. Absorbed inside the set_spender circuit, so it is on-chain
     * wire format.
     */
    readonly ESCROWED_ALLOWANCE_BLINDING_AUDITOR: 17n;
};
/**
 * Verifier circuit-type discriminants (verifier/mod.rs `CircuitType`). Core
 * token circuits occupy 0..=4; circuits shipped by optional extensions start
 * at 100. There is no revoke_spender circuit: revocation is a proofless fold.
 */
export declare const CIRCUIT_TYPE: {
    readonly Register: 0;
    readonly Withdraw: 1;
    readonly Transfer: 2;
    readonly SpenderTransfer: 3;
    readonly SetSpender: 4;
    readonly Clawback: 100;
};
export type CircuitTypeName = keyof typeof CIRCUIT_TYPE;
//# sourceMappingURL=constants.d.ts.map