//! The GLV decomposition, the endomorphism, the multi-scalar multiplication
//! and the delivery proof check built on them, each against an independent
//! reference: num-bigint for scalars, the contract's plain double-and-add for
//! points, and the earlier Straus (Shamir's trick) check for the proof.

extern crate std;

use std::format;
use std::vec::Vec as StdVec;

use num_bigint::{BigInt, BigUint, Sign};
use proptest::prelude::*;
use soroban_sdk::{Bytes, BytesN, Env};

use super::kit::*;
use crate::glv;
use crate::grumpkin::{Affine, Curve};
use crate::proofs::{self, DELIVERY_DOMAIN, H_BYTES, N_BE};

fn lambda() -> BigUint {
    BigUint::from_bytes_be(&glv::LAMBDA_BE)
}

fn signed(h: &glv::Half) -> BigInt {
    let m = BigInt::from_bytes_be(Sign::Plus, &h.mag);
    if h.neg {
        -m
    } else {
        m
    }
}

fn check_split(k: &BigUint) {
    let (a, b) = glv::split(&be32(k));
    let (ka, kb) = (signed(&a), signed(&b));
    assert!(ka.bits() <= 128 && kb.bits() <= 128, "halves of {k} are {ka} and {kb}");
    let n = BigInt::from(n());
    let back = ((ka + kb * BigInt::from(lambda())) % &n + &n) % &n;
    assert_eq!(back, BigInt::from(k.clone()), "k1 + lambda k2 == k mod n");
}

#[test]
fn glv_constants_are_a_cube_root_of_unity_and_its_lattice() {
    let l = lambda();
    let n = n();
    assert_eq!(l.modpow(&BigUint::from(3u32), &n), BigUint::from(1u32));
    assert_ne!(l, BigUint::from(1u32));
    let beta = BigUint::from_bytes_be(&glv::BETA_BE);
    let r = BigUint::parse_bytes(b"30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001", 16).unwrap();
    assert_eq!(beta.modpow(&BigUint::from(3u32), &r), BigUint::from(1u32));
}

#[test]
fn glv_split_recombines_edge_scalars() {
    let n = n();
    let l = lambda();
    let one = BigUint::from(1u32);
    let mut ks =
        StdVec::from([BigUint::from(0u32), one.clone(), BigUint::from(2u32), &n - &one, &n - BigUint::from(2u32), (&n - &one) / 2u32]);
    ks.push(l.clone());
    ks.push(&n - &l);
    ks.push((&l * &l) % &n);
    for bits in [64u32, 126, 127, 128, 129, 200, 253] {
        ks.push(&one << bits);
        ks.push((&one << bits) - &one);
    }
    for k in ks {
        check_split(&(k % &n));
    }
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 2000, failure_persistence: None, ..ProptestConfig::default() })]

    #[test]
    fn glv_split_recombines_random_scalars(bytes in any::<[u8; 32]>()) {
        check_split(&(BigUint::from_bytes_be(&bytes) % n()));
    }
}

#[test]
fn the_endomorphism_is_multiplication_by_lambda() {
    let e = Env::default();
    e.cost_estimate().budget().reset_unlimited();
    let c = Curve::new(&e);
    for p in [h(&e), mul_h(&e, &sc("endo 1")), mul_h(&e, &sc("endo 2")), r_e(&e, 7)] {
        let a = c.decode(&p).unwrap();
        assert_eq!(c.encode(&c.endo(&a)), mul(&e, &lambda(), &p));
    }
    let hp = c.decode(&h(&e)).unwrap();
    assert_eq!(c.encode(&c.endo(&hp)).to_array(), glv::PHI_H_BYTES, "phi(H) constant");
}

/// sum_i s_i * P_i with the plain double-and-add of the test kit.
fn naive(e: &Env, terms: &[(BytesN<64>, BigUint)]) -> BytesN<64> {
    terms.iter().fold(BytesN::from_array(e, &[0u8; 64]), |acc, (p, s)| add(e, &acc, &mul(e, s, p)))
}

fn msm_bytes(e: &Env, terms: &[(BytesN<64>, BigUint)]) -> BytesN<64> {
    let c = Curve::new(e);
    let t: StdVec<(Affine, [u8; 32])> = terms.iter().map(|(p, s)| (c.decode(p).unwrap(), be32(s))).collect();
    c.to_bytes(&c.msm(&t))
}

#[test]
fn msm_matches_separate_multiplications_and_handles_edges() {
    let e = Env::default();
    e.cost_estimate().budget().reset_unlimited();
    let c = Curve::new(&e);
    let p = mul_h(&e, &sc("msm p"));
    let q = mul_h(&e, &sc("msm q"));
    let neg_p = c.encode(&c.neg(&c.decode(&p).unwrap()));
    let big = (BigUint::from(1u32) << 255u32) - BigUint::from(19u32);
    let cases: StdVec<StdVec<(BytesN<64>, BigUint)>> = StdVec::from([
        StdVec::from([(p.clone(), BigUint::from(1u32))]),
        StdVec::from([(p.clone(), BigUint::from(0u32)), (q.clone(), BigUint::from(0u32))]),
        StdVec::from([(p.clone(), sc("s1")), (q.clone(), sc("s2"))]),
        StdVec::from([(p.clone(), sc("s3")), (neg_p.clone(), sc("s3"))]),
        StdVec::from([(p.clone(), sc("s4")), (p.clone(), sc("s5")), (q.clone(), big.clone())]),
        StdVec::from([(p.clone(), sc("s6")), (neg_p.clone(), sc("s7")), (q.clone(), sc("s8")), (h(&e), sc("s9")), (r_e(&e, 3), big)]),
    ]);
    for (i, t) in cases.iter().enumerate() {
        assert_eq!(msm_bytes(&e, t), naive(&e, t), "case {i}");
    }
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 24, failure_persistence: None, ..ProptestConfig::default() })]

    #[test]
    fn msm_matches_separate_multiplications_on_random_terms(seeds in proptest::collection::vec((any::<u32>(), any::<[u8; 32]>()), 1..=5)) {
        let e = Env::default();
        e.cost_estimate().budget().reset_unlimited();
        let terms: StdVec<(BytesN<64>, BigUint)> = seeds.iter().map(|(p, s)| (mul_h(&e, &sc(&format!("rand point {p}"))), BigUint::from_bytes_be(s))).collect();
        prop_assert_eq!(msm_bytes(&e, &terms), naive(&e, &terms));
    }
}

/// The delivery check as it was before GLV (Straus over full 256-bit scalars):
/// the reference the new check must agree with.
#[allow(clippy::too_many_arguments)]
fn straus_verify_delivery(
    e: &Env,
    k_i: &BytesN<64>,
    r_e: &BytesN<64>,
    a: &BytesN<64>,
    u: &BytesN<64>,
    v: &BytesN<64>,
    ctx: &Bytes,
    proof: &BytesN<80>,
) -> bool {
    let c = Curve::new(e);
    let pb = proof.to_array();
    let cb: [u8; 16] = pb[..16].try_into().unwrap();
    let z1: [u8; 32] = pb[16..48].try_into().unwrap();
    let z2: [u8; 32] = pb[48..].try_into().unwrap();
    if z1 >= N_BE || z2 >= N_BE {
        return false;
    }
    let (Some(ki), Some(re), Some(ap), Some(up), Some(vp)) = (c.decode(k_i), c.decode(r_e), c.decode(a), c.decode(u), c.decode(v)) else {
        return false;
    };
    let h_bytes = BytesN::from_array(e, &H_BYTES);
    let hp = c.decode(&h_bytes).unwrap();
    let ch = u128::from_be_bytes(cb);
    let t1 = c.to_bytes(&c.lin_comb(&z1, &hp, ch, &ki));
    let t2 = c.to_bytes(&c.lin_comb(&z2, &hp, ch, &up));
    let t3 = c.to_bytes(&c.lin_comb3(&z1, &re, &z2, &ap, ch, &vp));
    proofs::challenge(e, DELIVERY_DOMAIN, ctx, &[&h_bytes, k_i, u, v, r_e, a, &t1, &t2, &t3]) == cb
}

#[test]
fn the_glv_delivery_check_agrees_with_the_straus_check() {
    let e = Env::default();
    e.cost_estimate().budget().reset_unlimited();
    let a_secret = sc("glv authority");
    let a = mul_h(&e, &a_secret);
    for case in 0..6u32 {
        let share = sc(&format!("glv share {case}"));
        let k_i = mul_h(&e, &share);
        let r = mul_h(&e, &sc(&format!("glv r_e {case}")));
        let ctx = Bytes::from_array(&e, &[case as u8; 40]);
        let (u, v, proof) = prove_delivery(&e, case + 1, &share, &r, &a, &ctx, &format!("glv seed {case}"));
        let mut ictx = ctx.clone();
        ictx.extend_from_array(&(case + 1).to_be_bytes());
        let both = |k_i: &BytesN<64>, r: &BytesN<64>, u: &BytesN<64>, v: &BytesN<64>, ctx: &Bytes, proof: &BytesN<80>| {
            let new = proofs::verify_delivery(&e, k_i, r, &a, u, v, ctx, proof);
            assert_eq!(new, straus_verify_delivery(&e, k_i, r, &a, u, v, ctx, proof), "case {case}: the two checks disagree");
            new
        };
        assert!(both(&k_i, &r, &u, &v, &ictx, &proof), "case {case}: honest proof");
        let mut bad = proof.to_array();
        bad[79] ^= 1;
        assert!(!both(&k_i, &r, &u, &v, &ictx, &BytesN::from_array(&e, &bad)));
        let mut bad_c = proof.to_array();
        bad_c[0] ^= 0x80;
        assert!(!both(&k_i, &r, &u, &v, &ictx, &BytesN::from_array(&e, &bad_c)));
        assert!(!both(&k_i, &r, &v, &u, &ictx, &proof), "U and V swapped");
        assert!(!both(&mul_h(&e, &sc("other share")), &r, &u, &v, &ictx, &proof), "another K_i");
        assert!(!both(&k_i, &r_e(&e, 1), &u, &v, &ictx, &proof), "another R_e");
        assert!(!both(&k_i, &r, &u, &add(&e, &v, &h(&e)), &ictx, &proof), "V moved");
        let mut other_ctx = ctx.clone();
        other_ctx.extend_from_array(&(case + 2).to_be_bytes());
        assert!(!both(&k_i, &r, &u, &v, &other_ctx, &proof), "another guardian index");
        let mut big_z = proof.to_array();
        big_z[16..48].copy_from_slice(&N_BE);
        assert!(!both(&k_i, &r, &u, &v, &ictx, &BytesN::from_array(&e, &big_z)), "z1 = n is refused");
        assert!(!both(&k_i, &r, &BytesN::from_array(&e, &[0u8; 64]), &v, &ictx, &proof), "identity U is refused");
    }
}
