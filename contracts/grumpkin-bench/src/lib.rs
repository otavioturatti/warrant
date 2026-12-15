//! What does Grumpkin cost on chain if all we use is what OpenZeppelin ships?
//!
//! OpenZeppelin stellar-contracts v0.8.0 (`stellar-contract-utils`) offers
//! affine Grumpkin arithmetic over the host's BN254 `Fr` (CAP-80):
//! `add`, `sub`, `neg` and `mul(p, scalar: u128)`. A Warrant partial carries a
//! DLEQ proof whose response `z` is a full scalar mod n (254 bits), so checking
//! it on chain needs a 256-bit multiplication composed from those calls.
//!
//! Two compositions are measured:
//!   - `mul256_via_mul`: P·k = ((P·k_hi)·2^64)·2^64 + P·k_lo, four `mul(u128)` calls.
//!   - `mul256_double_add`: MSB-first double-and-add with `add` only.
//!
//! It also measures the full DLEQ check `verify_dleq`, byte-compatible with
//! `packages/core/src/proofs.ts` (shared vectors in the tests).
#![no_std]

use soroban_sdk::{contract, contractimpl, Bytes, BytesN, Env};
use stellar_contract_utils::crypto::grumpkin::Grumpkin;

/// The confidential-token SDK's generator H (Barretenberg index 1): auditor keys are k·H.
pub const H_BYTES: [u8; 64] = [
    0x05, 0x4a, 0xa8, 0x6a, 0x73, 0xcb, 0x8a, 0x34, 0x52, 0x5e, 0x5b, 0xbe, 0xd6, 0xe4, 0x3b, 0xa1,
    0x19, 0x8e, 0x86, 0x0f, 0x5f, 0x39, 0x50, 0x26, 0x8f, 0x71, 0xdf, 0x45, 0x91, 0xbd, 0xe4, 0x02,
    0x20, 0x9d, 0xcf, 0xbf, 0x2c, 0xfb, 0x57, 0xf9, 0xf6, 0x04, 0x6f, 0x44, 0xd7, 0x1a, 0xc6, 0xfa,
    0xf8, 0x72, 0x54, 0xaf, 0xc7, 0x40, 0x7c, 0x04, 0xeb, 0x62, 0x1a, 0x62, 0x87, 0xca, 0xc1, 0x26,
];

/// Grumpkin group order n (BN254 base-field prime), big-endian.
pub const N_BYTES: [u8; 32] = [
    0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58, 0x5d,
    0x97, 0x81, 0x6a, 0x91, 0x68, 0x71, 0xca, 0x8d, 0x3c, 0x20, 0x8c, 0x16, 0xd8, 0x7c, 0xfd, 0x47,
];

pub const DLEQ_DOMAIN: &[u8] = b"WARRANT_DLEQ_V1";

fn split(k: &BytesN<32>) -> (u128, u128) {
    let b = k.to_array();
    let mut hi = [0u8; 16];
    let mut lo = [0u8; 16];
    hi.copy_from_slice(&b[..16]);
    lo.copy_from_slice(&b[16..]);
    (u128::from_be_bytes(hi), u128::from_be_bytes(lo))
}

/// P·k with four calls to OpenZeppelin's `Grumpkin::mul(u128)`.
pub fn mul256_via_mul(e: &Env, p: &BytesN<64>, k: &BytesN<32>) -> BytesN<64> {
    let (hi, lo) = split(k);
    let t = Grumpkin::mul(e, p, hi);
    let t = Grumpkin::mul(e, &t, 1u128 << 64);
    let t = Grumpkin::mul(e, &t, 1u128 << 64);
    Grumpkin::add(e, &t, &Grumpkin::mul(e, p, lo))
}

/// P·k by MSB-first double-and-add over OpenZeppelin's `Grumpkin::add`.
pub fn mul256_double_add(e: &Env, p: &BytesN<64>, k: &BytesN<32>) -> BytesN<64> {
    let mut acc = Grumpkin::identity(e);
    for byte in k.to_array() {
        for bit in (0..8).rev() {
            acc = Grumpkin::add(e, &acc, &acc);
            if (byte >> bit) & 1 == 1 {
                acc = Grumpkin::add(e, &acc, p);
            }
        }
    }
    acc
}

/// Chaum-Pedersen check of log_H(K_i) == log_{R_e}(D) as produced by `proveDleq`
/// in packages/core (proof = c (16 bytes) || z (32 bytes)).
pub fn verify_dleq(
    e: &Env,
    k_i: &BytesN<64>,
    r_e: &BytesN<64>,
    d: &BytesN<64>,
    ctx: &Bytes,
    proof: &BytesN<48>,
) -> bool {
    let pb = proof.to_array();
    let mut c_bytes = [0u8; 16];
    c_bytes.copy_from_slice(&pb[..16]);
    let mut z_bytes = [0u8; 32];
    z_bytes.copy_from_slice(&pb[16..]);
    if z_bytes >= N_BYTES {
        return false;
    }
    for p in [k_i, r_e, d] {
        if Grumpkin::is_identity(p) || !Grumpkin::is_on_curve(e, p) {
            return false;
        }
    }
    let c = u128::from_be_bytes(c_bytes);
    let z = BytesN::from_array(e, &z_bytes);
    let h = BytesN::from_array(e, &H_BYTES);
    let a1 = Grumpkin::sub(e, &mul256_via_mul(e, &h, &z), &Grumpkin::mul(e, k_i, c));
    let a2 = Grumpkin::sub(e, &mul256_via_mul(e, r_e, &z), &Grumpkin::mul(e, d, c));

    let mut t = Bytes::new(e);
    t.extend_from_array(&(DLEQ_DOMAIN.len() as u32).to_be_bytes());
    t.extend_from_slice(DLEQ_DOMAIN);
    t.extend_from_array(&ctx.len().to_be_bytes());
    t.append(ctx);
    for p in [&h, k_i, r_e, d, &a1, &a2] {
        t.extend_from_array(&p.to_array());
    }
    let digest = e.crypto().sha256(&t).to_array();
    digest[..16] == c_bytes
}

#[contract]
pub struct GrumpkinBench;

#[contractimpl]
impl GrumpkinBench {
    /// One OpenZeppelin `Grumpkin::mul` with a 128-bit scalar.
    pub fn mul_u128(e: Env, p: BytesN<64>, k: u128) -> BytesN<64> {
        Grumpkin::mul(&e, &p, k)
    }

    pub fn mul_256_via_mul(e: Env, p: BytesN<64>, k: BytesN<32>) -> BytesN<64> {
        mul256_via_mul(&e, &p, &k)
    }

    pub fn mul_256_double_add(e: Env, p: BytesN<64>, k: BytesN<32>) -> BytesN<64> {
        mul256_double_add(&e, &p, &k)
    }

    /// Sum of points (what `finalize_key` does with the DKG commitments).
    pub fn add_n(e: Env, points: soroban_sdk::Vec<BytesN<64>>) -> BytesN<64> {
        let mut acc = Grumpkin::identity(&e);
        for p in points.iter() {
            acc = Grumpkin::add(&e, &acc, &p);
        }
        acc
    }

    pub fn verify_dleq(
        e: Env,
        k_i: BytesN<64>,
        r_e: BytesN<64>,
        d: BytesN<64>,
        ctx: Bytes,
        proof: BytesN<48>,
    ) -> bool {
        verify_dleq(&e, &k_i, &r_e, &d, &ctx, &proof)
    }
}

#[cfg(test)]
mod test;
