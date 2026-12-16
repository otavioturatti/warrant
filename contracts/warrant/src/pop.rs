//! Threshold proof of possession of the group key, for the auditor registry
//! with the fix for OpenZeppelin issue #983 (bound mode).
//!
//! That registry accepts a key K = k*H only with a Schnorr proof (c, s):
//!   c = SHA-256(TAG || strkey(registry) || be32(auditor_id) || K || R)
//!   s = n + c*k mod q            (c read as a 256-bit big-endian integer)
//! and checks it as R' = s*H - c*K, c == SHA-256(... || R').
//!
//! Nobody holds k: guardian i holds a Shamir share k_i, and K_i = k_i*H is on
//! chain. Two guardians produce (c, s) together, FROST style, with this
//! contract as the message board:
//!   round 1  each signer i posts D_i = d_i*H, E_i = e_i*H (fresh nonces);
//!            with two commitments the signer set {a, b} (a < b) is fixed and
//!            rho_i = challenge(POP_BINDING_DOMAIN, ctx_i, [K, D_a, E_a, D_b, E_b])
//!            ctx_i = instance || be32(epoch) || be32(session) || strkey(registry)
//!                    || be32(auditor_id) || be32(i) || be32(a) || be32(b)
//!            R = sum_i (D_i + rho_i*E_i), and c as the registry computes it;
//!   round 2  s_i = d_i + rho_i*e_i + lambda_i*c*k_i mod q, lambda_i the
//!            Lagrange coefficient of i in {a, b}; s = s_a + s_b mod q.
//! Each partial is checked here as s_i*H == D_i + rho_i*E_i + c*lambda_i*K_i,
//! so a wrong one is pinned on its guardian. With two signers
//! lambda_i = j/(j - i) for the other signer j; multiplying by m = j - i keeps
//! every coefficient a small integer:
//!   s_i*(m*H) - rho_i*(m*E_i) - c*(j*K_i) == m*D_i.
//! The binding factor is 128 bits, like every challenge of this contract; one
//! session runs at a time and a nonce point is never accepted twice.

use soroban_sdk::{Bytes, BytesN, Env, U256};

use crate::glv;
use crate::grumpkin::{Affine, Curve};
use crate::proofs::{self, H_BYTES, N_BE};

/// Domain of the binding factors.
pub const POP_BINDING_DOMAIN: &[u8] = b"WARRANT_POP_BINDING_V1";
/// The #983 registry's challenge tag.
pub const KEY_POSSESSION_TAG: &[u8] = b"openzeppelin/confidential-token/v1:auditor-key-possession";

fn n(e: &Env) -> U256 {
    U256::from_be_bytes(e, &Bytes::from_array(e, &N_BE))
}

fn to32(e: &Env, x: &U256) -> [u8; 32] {
    let b = x.to_be_bytes();
    let mut out = [0u8; 32];
    let off = 32 - b.len() as usize;
    for (i, v) in b.iter().enumerate() {
        out[off + i] = v;
    }
    let _ = e;
    out
}

/// x mod n for any 256-bit big-endian x.
pub fn reduce(e: &Env, x: &[u8; 32]) -> [u8; 32] {
    let v = U256::from_be_bytes(e, &Bytes::from_array(e, x));
    to32(e, &v.rem_euclid(&n(e)))
}

/// (a + b) mod n for a, b < n.
pub fn add_mod_n(e: &Env, a: &[u8; 32], b: &[u8; 32]) -> [u8; 32] {
    let x = U256::from_be_bytes(e, &Bytes::from_array(e, a));
    let y = U256::from_be_bytes(e, &Bytes::from_array(e, b));
    to32(e, &x.add(&y).rem_euclid(&n(e)))
}

/// The #983 registry's challenge for K and R.
/// `registry` is the registry's 56-character strkey.
pub fn possession_challenge(e: &Env, registry: &[u8; 56], auditor_id: u32, key: &BytesN<64>, r: &BytesN<64>) -> BytesN<32> {
    let mut b = Bytes::from_slice(e, KEY_POSSESSION_TAG);
    b.extend_from_array(registry);
    b.extend_from_array(&auditor_id.to_be_bytes());
    b.extend_from_array(&key.to_array());
    b.extend_from_array(&r.to_array());
    e.crypto().sha256(&b).into()
}

/// The binding factor of signer `i` for the signer set (a, D_a, E_a), (b, D_b, E_b), a < b.
/// `instance` is proofs::instance_ctx (network id || strkey of the Warrant
/// contract) and `registry` the registry's strkey.
#[allow(clippy::too_many_arguments)]
pub fn binding_factor(
    e: &Env,
    instance: &Bytes,
    epoch: u32,
    session: u32,
    registry: &[u8; 56],
    auditor_id: u32,
    key: &BytesN<64>,
    i: u32,
    set: &[(u32, BytesN<64>, BytesN<64>); 2],
) -> [u8; 16] {
    let mut ctx = instance.clone();
    ctx.extend_from_array(&epoch.to_be_bytes());
    ctx.extend_from_array(&session.to_be_bytes());
    ctx.extend_from_array(registry);
    ctx.extend_from_array(&auditor_id.to_be_bytes());
    ctx.extend_from_array(&i.to_be_bytes());
    ctx.extend_from_array(&set[0].0.to_be_bytes());
    ctx.extend_from_array(&set[1].0.to_be_bytes());
    proofs::challenge(e, POP_BINDING_DOMAIN, &ctx, &[key, &set[0].1, &set[0].2, &set[1].1, &set[1].2])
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

/// R = sum_i (D_i + rho_i*E_i) over the two signers, in one multi-scalar
/// multiplication; all zeros for the identity.
pub fn group_commitment(e: &Env, set: &[(u32, BytesN<64>, BytesN<64>); 2], rhos: &[[u8; 16]; 2]) -> BytesN<64> {
    let c = Curve::new(e);
    let mut one = [0u8; 32];
    one[31] = 1;
    let r32 = |r: &[u8; 16]| {
        let mut out = [0u8; 32];
        out[16..].copy_from_slice(r);
        out
    };
    let terms = [
        (c.decode(&set[0].1).unwrap(), one),
        (c.decode(&set[0].2).unwrap(), r32(&rhos[0])),
        (c.decode(&set[1].1).unwrap(), one),
        (c.decode(&set[1].2).unwrap(), r32(&rhos[1])),
    ];
    c.to_bytes(&c.msm(&terms))
}

/// s_i*(m*H) - rho_i*(m*E_i) - c*(j*K_i) == m*D_i with m = j - i, for signer
/// i and the other signer j. `c_red` is c mod n. False for s_i >= n or bad points.
#[allow(clippy::too_many_arguments)]
pub fn verify_partial(
    e: &Env,
    k_i: &BytesN<64>,
    d: &BytesN<64>,
    ee: &BytesN<64>,
    rho: &[u8; 16],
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
    let mh = small(&c, &h, m);
    let neg_me = small(&c, &ep, -m);
    let neg_jk = small(&c, &ki, -(j as i32));
    let md = small(&c, &dp, m);
    let mut r32 = [0u8; 32];
    r32[16..].copy_from_slice(rho);
    let (sa, sb) = glv::split(s);
    let (ca, cb) = glv::split(c_red);
    let lhs = c.msm(&[
        signed(&c, &mh, &sa),
        signed(&c, &c.endo(&mh), &sb),
        (neg_me, r32),
        signed(&c, &neg_jk, &ca),
        signed(&c, &c.endo(&neg_jk), &cb),
    ]);
    c.to_bytes(&lhs) == c.encode(&md)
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
