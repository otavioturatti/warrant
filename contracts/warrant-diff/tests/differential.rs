//! Differential tests: the contract's own Grumpkin arithmetic (Jacobian
//! doubling and mixed addition, double-and-add, Straus MSM, the GLV split and
//! the endomorphism) against arkworks' independent implementation
//! (ark-grumpkin), and the Fiat-Shamir transcripts (DLEQ, Schnorr, the #983
//! possession challenge, the RFC 9591 binding factors) against SHA-256
//! transcripts written here from the specifications, on random inputs
//! (proptest). The binding factors are reduced mod n by arkworks
//! (from_be_bytes_mod_order); expand_message_xmd is written here from RFC 9380
//! section 5.3.1, not taken from arkworks: ark-ff 0.6's DefaultFieldHasher pads
//! with L = 48 zero bytes where RFC 9380 asks for SHA-256's block size, 64.

use ark_ec::{AffineRepr, CurveGroup, PrimeGroup};
use ark_ff::{AdditiveGroup, BigInteger, Field, PrimeField};
use ark_grumpkin::{Affine as AAffine, Fq as AFq, Fr as AFr, Projective as AProj};
use num_bigint::BigUint;
use proptest::prelude::*;
use sha2::{Digest, Sha256};
use soroban_sdk::{Bytes, BytesN, Env};
use warrant::glv;
use warrant::grumpkin::{Affine, Curve, MSM_MAX};
use warrant::pop;
use warrant::proofs::{self, DLEQ_DOMAIN, H_BYTES, N_BE, POK_DOMAIN};

fn env() -> Env {
    let e = Env::default();
    e.cost_estimate().budget().reset_unlimited();
    e
}

fn be32<F: PrimeField>(x: &F) -> [u8; 32] {
    let v = x.into_bigint().to_bytes_be();
    let mut out = [0u8; 32];
    out[32 - v.len()..].copy_from_slice(&v);
    out
}

/// The SDK generator H, read into arkworks from the contract's bytes.
fn h_ark() -> AProj {
    let x = AFq::from_be_bytes_mod_order(&H_BYTES[..32]);
    let y = AFq::from_be_bytes_mod_order(&H_BYTES[32..]);
    let a = AAffine::new(x, y);
    assert!(a.is_on_curve() && a.is_in_correct_subgroup_assuming_on_curve());
    a.into()
}

fn enc(p: &AProj) -> [u8; 64] {
    let a = p.into_affine();
    let mut out = [0u8; 64];
    out[..32].copy_from_slice(&be32(&a.x));
    out[32..].copy_from_slice(&be32(&a.y));
    out
}

fn bn(e: &Env, b: [u8; 64]) -> BytesN<64> {
    BytesN::from_array(e, &b)
}

fn dec(c: &Curve, e: &Env, p: &AProj) -> Affine {
    c.decode(&bn(e, enc(p))).expect("a valid point decodes")
}

fn fr(b: &[u8; 32]) -> AFr {
    AFr::from_be_bytes_mod_order(b)
}

fn n() -> BigUint {
    BigUint::from_bytes_be(&N_BE)
}

fn arb_bytes() -> impl Strategy<Value = [u8; 32]> {
    any::<[u8; 32]>()
}

/// A scalar in [1, n): random bytes reduced.
fn arb_scalar() -> impl Strategy<Value = [u8; 32]> {
    any::<[u8; 32]>().prop_map(|b| {
        let x = fr(&b);
        if x == AFr::from(0u64) {
            be32(&AFr::from(1u64))
        } else {
            be32(&x)
        }
    })
}

fn first16(d: &[u8]) -> [u8; 16] {
    let mut c = [0u8; 16];
    c.copy_from_slice(&d[..16]);
    c
}

/// The 128-bit challenge from its specification (PROTOCOL.md), written independently.
fn spec_challenge(domain: &[u8], ctx: &[u8], points: &[[u8; 64]]) -> [u8; 16] {
    let mut h = Sha256::new();
    h.update((domain.len() as u32).to_be_bytes());
    h.update(domain);
    h.update((ctx.len() as u32).to_be_bytes());
    h.update(ctx);
    for p in points {
        h.update(p);
    }
    first16(&h.finalize())
}

/// expand_message_xmd(msg, dst, 48) with SHA-256, from RFC 9380 section 5.3.1.
fn spec_expand_48(msg: &[u8], dst: &[u8]) -> [u8; 48] {
    let mut dst_prime = dst.to_vec();
    dst_prime.push(dst.len() as u8);
    let b0: [u8; 32] = Sha256::new()
        .chain_update([0u8; 64])
        .chain_update(msg)
        .chain_update([0u8, 48, 0])
        .chain_update(&dst_prime)
        .finalize()
        .into();
    let b1: [u8; 32] = Sha256::new()
        .chain_update(b0)
        .chain_update([1u8])
        .chain_update(&dst_prime)
        .finalize()
        .into();
    let x: Vec<u8> = b0.iter().zip(b1.iter()).map(|(p, q)| p ^ q).collect();
    let b2: [u8; 32] = Sha256::new()
        .chain_update(&x)
        .chain_update([2u8])
        .chain_update(&dst_prime)
        .finalize()
        .into();
    let mut out = [0u8; 48];
    out[..32].copy_from_slice(&b1);
    out[32..].copy_from_slice(&b2[..16]);
    out
}

/// RFC 9591 section 4.4 for this protocol (PROTOCOL.md section 9): rho_i in arkworks' Fr.
fn spec_binding_factors(
    key: &[u8; 64],
    registry: &[u8; 56],
    id: u32,
    set: &[(u32, [u8; 64], [u8; 64]); 2],
) -> [AFr; 2] {
    let ctx = b"WARRANT-FROST-grumpkin-SHA256-v1";
    let be256 = |i: u32| {
        let mut out = [0u8; 32];
        out[28..].copy_from_slice(&i.to_be_bytes());
        out
    };
    let msg = [pop::KEY_POSSESSION_TAG, registry, &id.to_be_bytes()].concat();
    let list: Vec<u8> = set
        .iter()
        .flat_map(|(i, d, e)| [be256(*i).to_vec(), d.to_vec(), e.to_vec()].concat())
        .collect();
    let h4: [u8; 32] = Sha256::new()
        .chain_update(ctx)
        .chain_update(b"msg")
        .chain_update(&msg)
        .finalize()
        .into();
    let h5: [u8; 32] = Sha256::new()
        .chain_update(ctx)
        .chain_update(b"com")
        .chain_update(&list)
        .finalize()
        .into();
    let dst = [&ctx[..], b"rho"].concat();
    [0usize, 1].map(|x| {
        fr48(&spec_expand_48(
            &[&key[..], &h4, &h5, &be256(set[x].0)].concat(),
            &dst,
        ))
    })
}

fn fr48(b: &[u8; 48]) -> AFr {
    AFr::from_be_bytes_mod_order(b)
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 48, .. ProptestConfig::default() })]

    #[test]
    fn mul_matches_arkworks(k in arb_bytes(), a in arb_scalar()) {
        let e = env();
        let c = Curve::new(&e);
        let p = h_ark() * fr(&a);
        let mine = c.to_bytes(&c.mul(&dec(&c, &e, &p), &k));
        // Any 256-bit k: the contract reads it as an integer; arkworks reduces mod n first.
        prop_assert_eq!(mine.to_array(), enc(&(p * fr(&k))));
    }

    #[test]
    fn add_and_double_match_arkworks(a in arb_scalar(), b in arb_scalar()) {
        let e = env();
        let c = Curve::new(&e);
        let p = h_ark() * fr(&a);
        let q = h_ark() * fr(&b);
        let (pa, qa) = (dec(&c, &e, &p), dec(&c, &e, &q));
        prop_assert_eq!(c.to_bytes(&c.add_affine(&c.lift(&pa), &qa)).to_array(), enc(&(p + q)));
        prop_assert_eq!(c.to_bytes(&c.double(&c.lift(&pa))).to_array(), enc(&p.double()));
        // The special cases of mixed addition: P + P doubles, P + (-P) is the identity.
        prop_assert_eq!(c.to_bytes(&c.add_affine(&c.lift(&pa), &pa)).to_array(), enc(&p.double()));
        prop_assert!(c.to_affine(&c.add_affine(&c.lift(&pa), &c.neg(&pa))).is_none());
    }

    #[test]
    fn straus_msm_matches_the_sum_of_arkworks_products(pts in proptest::collection::vec(arb_scalar(), 1..=MSM_MAX), ks in proptest::collection::vec(arb_bytes(), MSM_MAX)) {
        let e = env();
        let c = Curve::new(&e);
        let mut want = AProj::default();
        let mut terms = std::vec::Vec::new();
        for (i, a) in pts.iter().enumerate() {
            let p = h_ark() * fr(a);
            want += p * fr(&ks[i]);
            terms.push((dec(&c, &e, &p), ks[i]));
        }
        let got = c.msm(&terms);
        match c.to_affine(&got) {
            Some(_) => prop_assert_eq!(c.to_bytes(&got).to_array(), enc(&want)),
            None => prop_assert!(want.into_affine().is_zero()),
        }
    }

    #[test]
    fn glv_split_and_endomorphism_match_arkworks(k in arb_scalar(), a in arb_scalar()) {
        let (k1, k2) = glv::split(&k);
        let bound = BigUint::from(1u8) << 127;
        let m1 = BigUint::from_bytes_be(&k1.mag);
        let m2 = BigUint::from_bytes_be(&k2.mag);
        prop_assert!(m1 < bound && m2 < bound, "halves below 2^127");
        let lambda = BigUint::from_bytes_be(&glv::LAMBDA_BE);
        let signed = |neg: bool, m: &BigUint| if neg { (n() - (m % n())) % n() } else { m % n() };
        let recombined = (signed(k1.neg, &m1) + lambda.clone() * signed(k2.neg, &m2)) % n();
        prop_assert_eq!(recombined, BigUint::from_bytes_be(&k) % n());
        // phi(P) = (BETA x, y) equals LAMBDA * P in arkworks, and BETA is a cube root of unity.
        let e = env();
        let c = Curve::new(&e);
        let p = h_ark() * fr(&a);
        let phi = c.endo(&dec(&c, &e, &p));
        prop_assert_eq!(c.encode(&phi).to_array(), enc(&(p * fr(&glv::LAMBDA_BE))));
        let beta = AFq::from_be_bytes_mod_order(&glv::BETA_BE);
        prop_assert_eq!(beta.pow([3u64]), AFq::from(1u64));
    }

    #[test]
    fn fiat_shamir_challenge_matches_the_specification(domain in proptest::collection::vec(any::<u8>(), 0..40), ctx in proptest::collection::vec(any::<u8>(), 0..120), ks in proptest::collection::vec(arb_scalar(), 0..6)) {
        let e = env();
        let pts: std::vec::Vec<[u8; 64]> = ks.iter().map(|k| enc(&(h_ark() * fr(k)))).collect();
        let held: std::vec::Vec<BytesN<64>> = pts.iter().map(|p| bn(&e, *p)).collect();
        let refs: std::vec::Vec<&BytesN<64>> = held.iter().collect();
        prop_assert_eq!(proofs::challenge(&e, &domain, &Bytes::from_slice(&e, &ctx), &refs), spec_challenge(&domain, &ctx, &pts));
    }

    /// A DLEQ prover written here on arkworks: the contract accepts its proofs and refuses them altered.
    #[test]
    fn dleq_from_an_arkworks_prover_verifies_on_the_contract(x in arb_scalar(), r in arb_scalar(), w in arb_scalar(), ctx in proptest::collection::vec(any::<u8>(), 0..64)) {
        let e = env();
        let h = h_ark();
        let (xs, ws) = (fr(&x), fr(&w));
        let ki = h * xs;
        let re = h * fr(&r);
        let d = re * xs;
        let (a1, a2) = (h * ws, re * ws);
        let c = spec_challenge(DLEQ_DOMAIN, &ctx, &[enc(&h), enc(&ki), enc(&re), enc(&d), enc(&a1), enc(&a2)]);
        let mut c32 = [0u8; 32];
        c32[16..].copy_from_slice(&c);
        let z = ws + fr(&c32) * xs;
        let mut proof = [0u8; 48];
        proof[..16].copy_from_slice(&c);
        proof[16..].copy_from_slice(&be32(&z));
        let ctxb = Bytes::from_slice(&e, &ctx);
        let ok = |pf: [u8; 48], dd: [u8; 64]| proofs::verify_dleq(&e, &bn(&e, enc(&ki)), &bn(&e, enc(&re)), &bn(&e, dd), &ctxb, &BytesN::from_array(&e, &pf));
        prop_assert!(ok(proof, enc(&d)));
        let mut bad = proof;
        bad[47] ^= 1;
        prop_assert!(!ok(bad, enc(&d)));
        prop_assert!(!ok(proof, enc(&(d + h))));
    }

    /// Schnorr proof of knowledge (DKG round 1) from an arkworks prover.
    #[test]
    fn schnorr_from_an_arkworks_prover_verifies_on_the_contract(x in arb_scalar(), t in arb_scalar(), ctx in proptest::collection::vec(any::<u8>(), 0..64)) {
        let e = env();
        let h = h_ark();
        let big_x = h * fr(&x);
        let big_t = h * fr(&t);
        let c = spec_challenge(POK_DOMAIN, &ctx, &[enc(&h), enc(&big_x), enc(&big_t)]);
        let mut c32 = [0u8; 32];
        c32[16..].copy_from_slice(&c);
        let z = fr(&t) + fr(&c32) * fr(&x);
        let mut proof = [0u8; 48];
        proof[..16].copy_from_slice(&c);
        proof[16..].copy_from_slice(&be32(&z));
        prop_assert!(proofs::verify_schnorr(&e, POK_DOMAIN, &bn(&e, enc(&big_x)), &Bytes::from_slice(&e, &ctx), &BytesN::from_array(&e, &proof)));
        prop_assert!(!proofs::verify_schnorr(&e, POK_DOMAIN, &bn(&e, enc(&(big_x + h))), &Bytes::from_slice(&e, &ctx), &BytesN::from_array(&e, &proof)));
    }

    /// The #983 possession challenge and a whole threshold proof computed on arkworks,
    /// with the RFC 9591 binding factors rebuilt from the specification: the
    /// contract's binding factors, R, challenge, partial check and aggregate check agree.
    #[test]
    fn threshold_possession_proof_from_arkworks_passes_the_contract_checks(k0 in arb_scalar(), k1 in arb_scalar(), nonces in proptest::collection::vec(arb_scalar(), 4), id in any::<u32>()) {
        let e = env();
        let h = h_ark();
        let registry = *b"CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU";
        let share = |i: u64| fr(&k0) + fr(&k1) * AFr::from(i);
        let key = h * fr(&k0);
        let (a, b) = (1u32, 3u32);
        let (da, ea, db, eb) = (fr(&nonces[0]), fr(&nonces[1]), fr(&nonces[2]), fr(&nonces[3]));
        let set = [(a, bn(&e, enc(&(h * da))), bn(&e, enc(&(h * ea)))), (b, bn(&e, enc(&(h * db))), bn(&e, enc(&(h * eb))))];
        let kb = bn(&e, enc(&key));
        // The binding factors of RFC 9591 section 4.4: the contract's against the specification's.
        let [ra, rb] = pop::binding_factors(&e, &kb, &set, &pop::signed_message(&e, &registry, id));
        let plain = [(set[0].0, set[0].1.to_array(), set[0].2.to_array()), (set[1].0, set[1].1.to_array(), set[1].2.to_array())];
        let want = spec_binding_factors(&enc(&key), &registry, id, &plain);
        prop_assert_eq!(ra, be32(&want[0]));
        prop_assert_eq!(rb, be32(&want[1]));
        let as_fr = |r: [u8; 32]| fr(&r);
        let big_r = h * da + h * ea * as_fr(ra) + h * db + h * eb * as_fr(rb);
        prop_assert_eq!(pop::group_commitment(&e, &set, &[ra, rb]).to_array(), enc(&big_r));
        // The registry's challenge, from its specification.
        let mut t = Sha256::new();
        t.update(pop::KEY_POSSESSION_TAG);
        t.update(registry);
        t.update(id.to_be_bytes());
        t.update(enc(&key));
        t.update(enc(&big_r));
        let c: [u8; 32] = t.finalize().into();
        prop_assert_eq!(pop::possession_challenge(&e, &registry, id, &kb, &bn(&e, enc(&big_r))).to_array(), c);
        let c_red = pop::reduce(&e, &c);
        let cf = fr(&c);
        let lam_a = AFr::from(b as u64) * (AFr::from(b as u64) - AFr::from(a as u64)).inverse().unwrap();
        let lam_b = AFr::from(a as u64) * (AFr::from(a as u64) - AFr::from(b as u64)).inverse().unwrap();
        let sa = da + as_fr(ra) * ea + lam_a * cf * share(a as u64);
        let sb = db + as_fr(rb) * eb + lam_b * cf * share(b as u64);
        let kia = bn(&e, enc(&(h * share(a as u64))));
        let kib = bn(&e, enc(&(h * share(b as u64))));
        prop_assert!(pop::verify_partial(&e, &kia, &set[0].1, &set[0].2, &ra, &c_red, &be32(&sa), a, b));
        prop_assert!(pop::verify_partial(&e, &kib, &set[1].1, &set[1].2, &rb, &c_red, &be32(&sb), b, a));
        prop_assert!(!pop::verify_partial(&e, &kia, &set[0].1, &set[0].2, &ra, &c_red, &be32(&(sa + AFr::from(1u64))), a, b));
        let s = sa + sb;
        prop_assert!(pop::verify_aggregate(&e, &kb, &bn(&e, enc(&big_r)), &c_red, &be32(&s)));
        // What the registry itself checks: s*H - c*K == R.
        prop_assert_eq!(enc(&(h * s - key * cf)), enc(&big_r));
    }
}

#[test]
fn the_generator_and_the_group_order_are_those_of_arkworks_grumpkin() {
    assert_eq!(N_BE.to_vec(), AFr::MODULUS.to_bytes_be());
    let h = h_ark();
    assert!((h * -AFr::from(1u64) + h).into_affine().is_zero());
    assert!(AProj::generator().into_affine().is_on_curve());
}
