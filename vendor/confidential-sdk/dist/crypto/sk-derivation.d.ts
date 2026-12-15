/**
 * Deterministic account-secret derivation — stellar-confidential
 * docs/sdk/key-derivation.md.
 *
 * The protocol's recovery guarantee (docs/protocol/wallet-state.md#recovery,
 * docs/indexer.md#why-the-indexer-is-load-bearing) rests on
 * `sk` being *derivable*, not stored: given the same root and the same
 * `(contract, account)` pair, every conformant client MUST arrive at the same
 * `sk`, on any device, forever. A client that draws `sk` randomly can never
 * rebuild the account from a seed, whatever history it replays.
 *
 * The chain, verbatim from key-derivation.md#derivation and #signer-roots:
 *
 *   msg  = "openzeppelin/confidential-token/v1/sk" || 0x0a
 *          || enc(contract) || 0x0a || enc(account)
 *   root = Ed25519-Sign(sk_ed, SHA-256("Stellar Signed Message:\n" || msg))
 *   sk   = RS(HKDF-SHA-512(
 *            IKM  = root,
 *            salt = "openzeppelin/confidential-token/v1/sk",
 *            info = be_32(addr_f) || be_32(acct_f) || le_4(j)))
 *
 * where `RS` is the docs/sdk/crypto-core.md#scalar-sampling rejection procedure
 * ({@link rejectionSample}) and `j`
 * starts at 0, incrementing on every rejection — both when `RS` rejects the
 * candidate and when the induced `vk` would be zero (register constraint R5
 * forbids a zero `vk`, and `vk` is a function of `sk`).
 *
 * Nothing here is constrained by any circuit (register constrains only
 * `Y = sk·H` and `vk`'s derivation from `sk`), so every constant below is a
 * cross-client wire contract in the same sense as the domain tags: a client
 * that disagrees on any byte derives a different, wrong-but-usable `sk`, and
 * `register` being single-use makes that unrepairable. The chain vector
 * docs/sdk/conformance.md#vectors-this-specification-requires asks for
 * (`test/vectors/sk_derivation_chain.json`) pins the whole chain end-to-end.
 *
 * Note the domain string is used TWICE, in two different roles: as the
 * newline-delimited first line of the signed message (#signer-roots) and as
 * the HKDF salt (#derivation). That is intentional in the spec, not a transcription error.
 *
 * This layer deliberately does not touch a wallet. The caller obtains the
 * root — a SEP-0053 signature over {@link skSigningMessage} (#signer-roots) or
 * a raw 32-byte value (#raw-roots-and-imported-keys) — and hands it in,
 * keeping the derivation pure.
 * Callers with a signer MUST follow #signer-roots' obligations that live outside this
 * function: verify the signature against the expected ed25519 key, obtain it
 * twice to detect non-deterministic signers, and never persist the root.
 */
/**
 * The protocol/deployment domain string, used as the first line of the
 * signed message (docs/sdk/key-derivation.md#signer-roots) AND as the HKDF salt (#derivation).
 */
export declare const SK_DOMAIN = "openzeppelin/confidential-token/v1/sk";
/** SEP-0053's fixed 24-ASCII-byte signing prefix. */
export declare const SEP53_PREFIX = "Stellar Signed Message:\n";
/** `le_4(j)` — 4-byte little-endian encoding of the rejection counter. */
export declare function le4(j: number): Uint8Array;
/**
 * The message a signer root (docs/sdk/key-derivation.md#signer-roots) signs:
 * `SK_DOMAIN || 0x0a || enc(contract) || 0x0a || enc(account)`.
 *
 * Carries the full 56-char strkeys (not their `address_to_field` compressions)
 * so a wallet rendering SEP-0053 messages as text shows the user addresses
 * they can compare against the deployment they intend to register on.
 *
 * @param contract  the confidential-token contract's `C…` strkey.
 * @param account   the `G…` strkey of the address being registered.
 */
export declare function skSigningMessage(contract: string, account: string): Uint8Array;
/**
 * The SEP-0053 signing payload `SHA-256(prefix || msg)`. This 32-byte digest —
 * not the message — is what ed25519 signs, so a wallet's `signMessage` and a
 * raw `Keypair.sign` agree only if the caller hashes exactly this way.
 */
export declare function sep53Payload(message: Uint8Array): Uint8Array;
/** Convenience: the exact 32 bytes to sign for a `(contract, account)` pair. */
export declare function skSigningPayload(contract: string, account: string): Uint8Array;
export interface DerivedSecret {
    /** The account secret `sk`, a nonzero element of `[1, r)`. */
    sk: bigint;
    /** The induced viewing key `vk = Poseidon2(VIEWING_KEY, sk, addr_f)`. */
    vk: bigint;
    /**
     * How many rejections occurred (0 in the overwhelming majority of cases).
     * An OUTPUT of the derivation, not an input: a client that samples
     * candidates differently lands on a different `j` and a different `sk`.
     */
    j: number;
}
/**
 * Derive `sk` (and the `vk` it implies) from a root, per docs/sdk/key-derivation.md#derivation.
 *
 * @param root   the root's bytes verbatim — a 64-byte ed25519 SEP-0053
 *               signature (#signer-roots) or a raw 32-byte value
 *               (#raw-roots-and-imported-keys). The IKM is
 *               these bytes as-is; HKDF accepts any length, so only emptiness
 *               is rejected here.
 * @param addrF  `address_to_field(contract)`.
 * @param acctF  `address_to_field(account)` of the address being registered.
 *               Folding it in gives each address a distinct `sk`; reusing one
 *               `sk` across addresses would publish identical `Y`/`PVK` under
 *               both, linking them for any observer (#derivation).
 */
export declare function deriveSkFromRoot(root: Uint8Array, addrF: bigint, acctF: bigint): DerivedSecret;
/**
 * Full docs/sdk/key-derivation.md#derivation from strkeys: resolves both addresses through
 * `address_to_field` and derives the secret. Feed the result's `sk`/`addrF`
 * to `deriveKeys` for the full key set (`Y`, `PVK`).
 */
export declare function deriveSk(root: Uint8Array, contract: string, account: string): DerivedSecret & {
    addrF: bigint;
    acctF: bigint;
};
//# sourceMappingURL=sk-derivation.d.ts.map