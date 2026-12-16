//! Threshold proof of possession of the group key, for the auditor registry
//! with the fix for OpenZeppelin issue #983 (bound mode).
//!
//! That registry accepts a key K = k*H only with a Schnorr proof (c, s):
//!   c = SHA-256(TAG || strkey(registry) || be32(auditor_id) || K || R)
//!   s = n + c*k mod q            (c read as a 256-bit big-endian integer)
//! and checks it as R' = s*H - c*K, c == SHA-256(... || R').
//!
//! Nobody holds k: guardian i holds a Shamir share k_i, and K_i = k_i*H is on
//! chain. Two guardians produce (c, s) together with FROST (RFC 9591) as the
//! two-round signing protocol and this contract as the coordinator:
//!   round 1  each signer i posts D_i = d_i*H, E_i = e_i*H (fresh nonces);
//!            with two commitments the signer set {a, b} (a < b) is fixed and
//!            the binding factors are RFC 9591 section 4.4 exactly:
//!              msg    = TAG || strkey(registry) || be32(auditor_id)
//!              prefix = K || H4(msg) || H5(be256(a) || D_a || E_a || be256(b) || D_b || E_b)
//!              rho_i  = H1(prefix || be256(i))
//!            with H1 = hash_to_field (RFC 9380, 5.2), expand_message_xmd
//!            SHA-256, L = 48, DST = FROST_CONTEXT || "rho", p = n; H4 and
//!            H5 = SHA-256(FROST_CONTEXT || "msg" / "com" || m), as the
//!            FROST(secp256k1, SHA-256) ciphersuite does (RFC 9591, 6.5).
//!            R = sum_i (D_i + rho_i*E_i) (section 4.5), and c as the registry
//!            computes it (the one place where this is not RFC 9591's H2);
//!   round 2  s_i = d_i + rho_i*e_i + lambda_i*c*k_i mod q, lambda_i the
//!            Lagrange coefficient of i in {a, b}; s = s_a + s_b mod q.
//! Each partial is checked here as s_i*H == D_i + rho_i*E_i + c*lambda_i*K_i
//! (section 5.4), so a wrong one is pinned on its guardian. With two signers
//! lambda_i = j/(j - i) for the other signer j; multiplying by m = j - i keeps
//! every coefficient a small integer:
//!   s_i*(m*H) - rho_i*(m*E_i) - c*(j*K_i) == m*D_i,
//! one six-term multi-scalar multiplication with GLV halves. One session runs
//! at a time and a nonce point is never accepted twice.

use soroban_sdk::{Bytes, BytesN, Env, U256};

use crate::glv;
use crate::grumpkin::{Affine, Curve};
use crate::proofs::{H_BYTES, N_BE};

/// RFC 9591 contextString of this adaptation of FROST(secp256k1, SHA-256) to
/// Grumpkin: H1 (DST FROST_CONTEXT || "rho"), H4 and H5 are domain-separated
/// with it.
pub const FROST_CONTEXT: &[u8] = b"WARRANT-FROST-grumpkin-SHA256-v1";
/// L of hash_to_field: ceil((ceil(log2(n)) + 128) / 8) = ceil((254 + 128) / 8).
pub const HASH_TO_FIELD_L: usize = 48;
/// The #983 registry's challenge tag.
pub const KEY_POSSESSION_TAG: &[u8] = b"openzeppelin/confidential-token/v1:auditor-key-possession";

fn n(e: &Env) -> U256 {
    U256::from_be_bytes(e, &Bytes::from_array(e, &N_BE))
}

fn to32(x: &U256) -> [u8; 32] {
    let b = x.to_be_bytes();
    let mut out = [0u8; 32];
    let off = 32 - b.len() as usize;
    for (i, v) in b.iter().enumerate() {
        out[off + i] = v;
    }
    out
}

/// x mod n for any 256-bit big-endian x.
pub fn reduce(e: &Env, x: &[u8; 32]) -> [u8; 32] {
    let v = U256::from_be_bytes(e, &Bytes::from_array(e, x));
    to32(&v.rem_euclid(&n(e)))
}

/// (a + b) mod n for a, b < n.
pub fn add_mod_n(e: &Env, a: &[u8; 32], b: &[u8; 32]) -> [u8; 32] {
    let x = U256::from_be_bytes(e, &Bytes::from_array(e, a));
    let y = U256::from_be_bytes(e, &Bytes::from_array(e, b));
    to32(&x.add(&y).rem_euclid(&n(e)))
}

/// OS2IP(x) mod n for a 48-byte big-endian x: the reduction step of
/// hash_to_field. Plain 64-bit limb arithmetic, one bit at a time.
pub fn reduce_wide(x: &[u8; HASH_TO_FIELD_L]) -> [u8; 32] {
    let n = glv::from_be(&N_BE);
    let mut acc = [0u64; 4];
    for byte in x.iter() {
        for bit in (0..8).rev() {
            // acc < n < 2^254, so 2*acc + 1 < 2^255 fits and one subtraction suffices.
            let mut carry = ((byte >> bit) & 1) as u64;
            for limb in acc.iter_mut() {
                let top = *limb >> 63;
                *limb = (*limb << 1) | carry;
                carry = top;
            }
            if !glv::lt(&acc, &n) {
                acc = glv::sub(&acc, &n);
            }
        }
    }
    glv::to_be(&acc)
}

/// expand_message_xmd with SHA-256 (RFC 9380, section 5.3.1) for
/// len_in_bytes = 48 (ell = 2) and a DST of 1 to 255 bytes.
pub fn expand_message_xmd(e: &Env, msg: &Bytes, dst: &Bytes) -> [u8; HASH_TO_FIELD_L] {
    assert!(!dst.is_empty() && dst.len() <= 255, "DST must have 1 to 255 bytes");
    let mut dst_prime = dst.clone();
    dst_prime.push_back(dst.len() as u8);
    // msg_prime = Z_pad (64 zero bytes) || msg || I2OSP(48, 2) || I2OSP(0, 1) || DST_prime
    let mut m = Bytes::from_array(e, &[0u8; 64]);
    m.append(msg);
    m.extend_from_array(&[0u8, HASH_TO_FIELD_L as u8, 0]);
    m.append(&dst_prime);
    let b0 = e.crypto().sha256(&m).to_array();
    let mut t = Bytes::from_array(e, &b0);
    t.push_back(1);
    t.append(&dst_prime);
    let b1 = e.crypto().sha256(&t).to_array();
    let mut x = [0u8; 32];
    for (k, v) in x.iter_mut().enumerate() {
        *v = b0[k] ^ b1[k];
    }
    let mut t = Bytes::from_array(e, &x);
    t.push_back(2);
    t.append(&dst_prime);
    let b2 = e.crypto().sha256(&t).to_array();
    let mut out = [0u8; HASH_TO_FIELD_L];
    out[..32].copy_from_slice(&b1);
    out[32..].copy_from_slice(&b2[..16]);
    out
}

/// H(contextString || tag || m) with SHA-256: RFC 9591's H4 with tag "msg"
/// and H5 with tag "com" in FROST(secp256k1, SHA-256) (section 6.5).
fn tagged(e: &Env, context: &[u8], tag: &[u8], m: &Bytes) -> [u8; 32] {
    let mut b = Bytes::from_slice(e, context);
    b.extend_from_slice(tag);
    b.append(m);
    e.crypto().sha256(&b).to_array()
}

/// rho_input_prefix of RFC 9591, section 4.4, with H4 and H5 as in
/// FROST(secp256k1, SHA-256) for the context string `context`:
/// SerializeElement(K) || H4(msg) || H5(encoded commitment list).
pub fn binding_factor_prefix(e: &Env, context: &[u8], key: &Bytes, msg: &Bytes, list: &Bytes) -> Bytes {
    let mut prefix = key.clone();
    prefix.extend_from_array(&tagged(e, context, b"msg", msg));
    prefix.extend_from_array(&tagged(e, context, b"com", list));
    prefix
}

/// H1 of the same ciphersuite before its reduction mod n: the L = 48 bytes
/// expand_message_xmd(m, context || "rho", 48) that hash_to_field (RFC 9380,
/// section 5.2) reads as one big-endian integer.
pub fn h1_uniform(e: &Env, context: &[u8], m: &Bytes) -> [u8; HASH_TO_FIELD_L] {
    let mut dst = Bytes::from_slice(e, context);
    dst.extend_from_slice(b"rho");
    expand_message_xmd(e, m, &dst)
}

/// G.SerializeScalar of a guardian index: 32 bytes, big-endian.
pub fn scalar_id(i: u32) -> [u8; 32] {
    let mut out = [0u8; 32];
    out[28..].copy_from_slice(&i.to_be_bytes());
    out
}

/// The message the registry's challenge signs besides K and R:
/// TAG || strkey(registry) || be32(auditor_id).
pub fn signed_message(e: &Env, registry: &[u8; 56], auditor_id: u32) -> Bytes {
    let mut b = Bytes::from_slice(e, KEY_POSSESSION_TAG);
    b.extend_from_array(registry);
    b.extend_from_array(&auditor_id.to_be_bytes());
    b
}

/// The #983 registry's challenge for K and R.
/// `registry` is the registry's 56-character strkey.
pub fn possession_challenge(e: &Env, registry: &[u8; 56], auditor_id: u32, key: &BytesN<64>, r: &BytesN<64>) -> BytesN<32> {
    let mut b = signed_message(e, registry, auditor_id);
    b.extend_from_array(&key.to_array());
    b.extend_from_array(&r.to_array());
    e.crypto().sha256(&b).into()
}

/// compute_binding_factors of RFC 9591, section 4.4, with FROST_CONTEXT, for
/// the signer set (a, D_a, E_a), (b, D_b, E_b), a < b (the encoded list of
/// section 4.3: be256(a) || D_a || E_a || be256(b) || D_b || E_b), the group
/// key K and `msg` (`signed_message`). Returns [rho_a, rho_b], each below n.
pub fn binding_factors(e: &Env, key: &BytesN<64>, set: &[(u32, BytesN<64>, BytesN<64>); 2], msg: &Bytes) -> [[u8; 32]; 2] {
    let mut list = Bytes::new(e);
    for (id, d, ee) in set.iter() {
        list.extend_from_array(&scalar_id(*id));
        list.extend_from_array(&d.to_array());
        list.extend_from_array(&ee.to_array());
    }
    let prefix = binding_factor_prefix(e, FROST_CONTEXT, &Bytes::from_array(e, &key.to_array()), msg, &list);
    [0usize, 1].map(|x| {
        let mut input = prefix.clone();
        input.extend_from_array(&scalar_id(set[x].0));
        reduce_wide(&h1_uniform(e, FROST_CONTEXT, &input))
    })
}

/// k*P for a small non-zero integer k (|k| <= 3).
fn small(c: &Curve, p: &Affine, k: i32) -> Affine {
    let mut acc = c.lift(p);
    for _ in 1..k.unsigned_abs() {
        acc = c.add_affine(&acc, p);
    }
    let a = c.to_affine(&acc).unwrap();
    if k < 0 {
        c.neg(&a)
    } else {
        a
    }
}

fn signed(c: &Curve, p: &Affine, half: &glv::Half) -> (Affine, [u8; 32]) {
    (if half.neg { c.neg(p) } else { p.clone() }, half.mag)
}

/// The two GLV terms of k*P: k1*P + k2*phi(P).
fn glv_terms(c: &Curve, p: &Affine, k: &[u8; 32]) -> [(Affine, [u8; 32]); 2] {
    let (a, b) = glv::split(k);
    [signed(c, p, &a), signed(c, &c.endo(p), &b)]
}

/// R = sum_i (D_i + rho_i*E_i) over the two signers (RFC 9591, section 4.5):
/// one multi-scalar multiplication over the GLV halves of rho_a and rho_b,
/// then D_a and D_b; all zeros for the identity.
pub fn group_commitment(e: &Env, set: &[(u32, BytesN<64>, BytesN<64>); 2], rhos: &[[u8; 32]; 2]) -> BytesN<64> {
    let c = Curve::new(e);
    let [a1, a2] = glv_terms(&c, &c.decode(&set[0].2).unwrap(), &rhos[0]);
    let [b1, b2] = glv_terms(&c, &c.decode(&set[1].2).unwrap(), &rhos[1]);
    let acc = c.msm(&[a1, a2, b1, b2]);
    let acc = c.add_affine(&acc, &c.decode(&set[0].1).unwrap());
    let acc = c.add_affine(&acc, &c.decode(&set[1].1).unwrap());
    c.to_bytes(&acc)
}

/// s_i*(m*H) - rho_i*(m*E_i) - c*(j*K_i) == m*D_i with m = j - i, for signer
/// i and the other signer j. `rho` and `c_red` (c mod n) are below n. False
/// for s_i >= n or bad points.
#[allow(clippy::too_many_arguments)]
pub fn verify_partial(
    e: &Env,
    k_i: &BytesN<64>,
    d: &BytesN<64>,
    ee: &BytesN<64>,
    rho: &[u8; 32],
    c_red: &[u8; 32],
    s: &[u8; 32],
    i: u32,
    j: u32,
) -> bool {
    if *s >= N_BE || i == j {
        return false;
    }
    let c = Curve::new(e);
    let (Some(ki), Some(dp), Some(ep)) = (c.decode(k_i), c.decode(d), c.decode(ee)) else {
        return false;
    };
    let h = c.decode(&BytesN::from_array(e, &H_BYTES)).unwrap();
    let m = j as i32 - i as i32;
    let [s1, s2] = glv_terms(&c, &small(&c, &h, m), s);
    let [r1, r2] = glv_terms(&c, &small(&c, &ep, -m), rho);
    let [c1, c2] = glv_terms(&c, &small(&c, &ki, -(j as i32)), c_red);
    let lhs = c.msm(&[s1, s2, r1, r2, c1, c2]);
    c.to_bytes(&lhs) == c.encode(&small(&c, &dp, m))
}

/// s*H - c*K == R: the aggregated proof, as the #983 registry will check it.
pub fn verify_aggregate(e: &Env, key: &BytesN<64>, r: &BytesN<64>, c_red: &[u8; 32], s: &[u8; 32]) -> bool {
    if *s >= N_BE {
        return false;
    }
    let c = Curve::new(e);
    let Some(k) = c.decode(key) else {
        return false;
    };
    let h = c.decode(&BytesN::from_array(e, &H_BYTES)).unwrap();
    let phi_h = c.decode(&BytesN::from_array(e, &glv::PHI_H_BYTES)).unwrap();
    let neg_k = c.neg(&k);
    let (sa, sb) = glv::split(s);
    let (ca, cb) = glv::split(c_red);
    let lhs = c.msm(&[signed(&c, &h, &sa), signed(&c, &phi_h, &sb), signed(&c, &neg_k, &ca), signed(&c, &c.endo(&neg_k), &cb)]);
    c.to_bytes(&lhs) == *r
}
