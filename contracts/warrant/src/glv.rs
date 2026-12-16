//! GLV scalar decomposition for Grumpkin (Gallant, Lambert and Vanstone).
//!
//! Grumpkin has a = 0 and its base field F_r has a cube root of unity BETA, so
//! phi(x, y) = (BETA * x, y) is an endomorphism that acts on every point as
//! multiplication by LAMBDA, a cube root of unity modulo the group order n.
//! Any scalar k splits as k = k1 + LAMBDA * k2 (mod n) with |k1|, |k2| below
//! 2^127, so k * P = k1 * P + k2 * phi(P) needs half the doublings of a
//! 256-bit double-and-add.
//!
//! The split is plain integer arithmetic on 64-bit limbs (no host calls). It
//! is exact by construction: whatever the rounding, k1 + LAMBDA * k2 == k
//! (mod n), because both lattice vectors (A1, -B1) and (A2, B2) satisfy
//! a + LAMBDA * b == 0 (mod n). Rounding only affects the size of k1 and k2,
//! and the multi-scalar multiplication accepts any size.
//!
//! Constants (checked by the tests against num-bigint):
//!   LAMBDA^3 == 1 (mod n), BETA^3 == 1 (mod r), phi(H) == LAMBDA * H
//!   basis v1 = (A1, -B1), v2 = (A2, B2) with A2 == B1 and B2 == A1 + B1
//!   G1 = round(2^256 * B2 / n), G2 = round(2^256 * B1 / n)

/// Cube root of unity modulo the group order n, big-endian.
pub const LAMBDA_BE: [u8; 32] = [
    0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0x5e, 0x6d, 0xd9, 0xe7, 0xe0, 0xac, 0xcc, 0xb0, 0xc2, 0x8f, 0x06, 0x9f, 0xbb, 0x96,
    0x6e, 0x3d, 0xe4, 0xbd, 0x44, 0xe5, 0x60, 0x7c, 0xfd, 0x48,
];

/// Cube root of unity in F_r (Grumpkin's base field) paired with LAMBDA, big-endian.
pub const BETA_BE: [u8; 32] = [
    0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0x04, 0x8b, 0x6e, 0x19, 0x3f, 0xd8, 0x41, 0x04, 0xcc, 0x37, 0xa7, 0x3f, 0xec, 0x2b,
    0xc5, 0xe9, 0xb8, 0xca, 0x0b, 0x2d, 0x36, 0x63, 0x6f, 0x23,
];

/// phi(H) = (BETA * H.x, H.y) for the SDK's generator H.
pub const PHI_H_BYTES: [u8; 64] = [
    0x30, 0x00, 0xea, 0xd2, 0x8e, 0x8b, 0x22, 0xb5, 0xb8, 0x49, 0xa1, 0x8d, 0x4c, 0xd1, 0x9a, 0xa6, 0xa3, 0xb2, 0x3a, 0xe3, 0x37, 0x39,
    0x6a, 0x6a, 0x67, 0xdf, 0x53, 0x47, 0x14, 0xf6, 0x3b, 0x3b, 0x20, 0x9d, 0xcf, 0xbf, 0x2c, 0xfb, 0x57, 0xf9, 0xf6, 0x04, 0x6f, 0x44,
    0xd7, 0x1a, 0xc6, 0xfa, 0xf8, 0x72, 0x54, 0xaf, 0xc7, 0x40, 0x7c, 0x04, 0xeb, 0x62, 0x1a, 0x62, 0x87, 0xca, 0xc1, 0x26,
];

/// 256-bit integers as four little-endian 64-bit limbs.
pub(crate) type Limbs = [u64; 4];

const A1: Limbs = [0x8211bbeb7d4f1129, 0x6f4d8248eeb859fc, 0, 0];
/// |b1| of v1 = (A1, -B1); also A2 of v2 = (A2, B2).
const B1: Limbs = [0x89d3256894d213e2, 0, 0, 0];
const B2: Limbs = [0x0be4e1541221250b, 0x6f4d8248eeb859fd, 0, 0];
const G1: Limbs = [0x5398fd0300ff6560, 0x4ccef014a773d2d2, 0x2, 0];
const G2: Limbs = [0xd91d232ec7e0b3d2, 0x2, 0, 0];

/// A signed half of the split: magnitude as 32 big-endian bytes, and its sign.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Half {
    pub neg: bool,
    pub mag: [u8; 32],
}

pub(crate) fn from_be(b: &[u8; 32]) -> Limbs {
    let mut out = [0u64; 4];
    for (i, limb) in out.iter_mut().enumerate() {
        let mut w = [0u8; 8];
        w.copy_from_slice(&b[32 - 8 * (i + 1)..32 - 8 * i]);
        *limb = u64::from_be_bytes(w);
    }
    out
}

pub(crate) fn to_be(x: &Limbs) -> [u8; 32] {
    let mut out = [0u8; 32];
    for (i, limb) in x.iter().enumerate() {
        out[32 - 8 * (i + 1)..32 - 8 * i].copy_from_slice(&limb.to_be_bytes());
    }
    out
}

/// The full 512-bit product a * b.
fn mul_wide(a: &Limbs, b: &Limbs) -> [u64; 8] {
    let mut out = [0u64; 8];
    for (i, &ai) in a.iter().enumerate() {
        let mut carry = 0u128;
        for (j, &bj) in b.iter().enumerate() {
            let t = (ai as u128) * (bj as u128) + (out[i + j] as u128) + carry;
            out[i + j] = t as u64;
            carry = t >> 64;
        }
        out[i + 4] = carry as u64;
    }
    out
}

/// a * b modulo 2^256.
fn mul_lo(a: &Limbs, b: &Limbs) -> Limbs {
    let w = mul_wide(a, b);
    [w[0], w[1], w[2], w[3]]
}

/// a - b modulo 2^256.
pub(crate) fn sub(a: &Limbs, b: &Limbs) -> Limbs {
    let mut out = [0u64; 4];
    let mut borrow = false;
    for i in 0..4 {
        let (d1, b1) = a[i].overflowing_sub(b[i]);
        let (d2, b2) = d1.overflowing_sub(borrow as u64);
        out[i] = d2;
        borrow = b1 || b2;
    }
    out
}

/// a < b.
pub(crate) fn lt(a: &Limbs, b: &Limbs) -> bool {
    for i in (0..4).rev() {
        if a[i] != b[i] {
            return a[i] < b[i];
        }
    }
    false
}

/// round(k * g / 2^256) = floor((k * g + 2^255) / 2^256).
fn round_shift(k: &Limbs, g: &Limbs) -> Limbs {
    let mut w = mul_wide(k, g);
    let (s, mut carry) = w[3].overflowing_add(1u64 << 63);
    w[3] = s;
    for limb in w.iter_mut().skip(4) {
        let (s, c) = limb.overflowing_add(carry as u64);
        *limb = s;
        carry = c;
    }
    [w[4], w[5], w[6], w[7]]
}

/// Reads a 256-bit two's complement value (whose true value is far below
/// 2^255 in magnitude) as sign and magnitude.
fn signed(x: Limbs) -> Half {
    if x[3] >> 63 == 1 {
        Half { neg: true, mag: to_be(&sub(&[0; 4], &x)) }
    } else {
        Half { neg: false, mag: to_be(&x) }
    }
}

/// k = k1 + LAMBDA * k2 (mod n) with |k1|, |k2| < 2^127 for k < n.
pub fn split(k: &[u8; 32]) -> (Half, Half) {
    let kl = from_be(k);
    let c1 = round_shift(&kl, &G1);
    let c2 = round_shift(&kl, &G2);
    // k1 = k - c1*A1 - c2*A2 and k2 = c1*B1 - c2*B2, exact in 256-bit two's complement.
    let k1 = sub(&sub(&kl, &mul_lo(&c1, &A1)), &mul_lo(&c2, &B1));
    let k2 = sub(&mul_lo(&c1, &B1), &mul_lo(&c2, &B2));
    (signed(k1), signed(k2))
}
