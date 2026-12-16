//! The binding factors of the proof of possession follow RFC 9591, section
//! 4.4, with H1 = hash_to_field (RFC 9380, section 5.2) over
//! expand_message_xmd SHA-256 and L = 48, as FROST(secp256k1, SHA-256) does:
//! checked here on the RFC's own test vectors (Appendix E.5) and, for the
//! Grumpkin instance, against a transcript rebuilt in this file with the sha2
//! crate and num-bigint (not the contract's code).

extern crate std;

use std::vec::Vec as StdVec;

use num_bigint::BigUint;
use proptest::prelude::*;
use sha2::{Digest, Sha256};
use soroban_sdk::{Bytes, BytesN, Env};

use super::kit::*;
use crate::pop;

const E5: &str = include_str!("../../../../packages/core/test/vectors/rfc9591-e5.json");

fn env() -> Env {
    let e = Env::default();
    e.cost_estimate().budget().reset_unlimited();
    e
}

fn hexb(s: &str) -> StdVec<u8> {
    hex::decode(s).unwrap()
}

/// RFC 9591, Appendix E.5: the contract's compute_binding_factors code, run
/// with the secp256k1 suite's context string and 33-byte encodings, gives the
/// RFC's binding_factor_input and, reduced modulo the secp256k1 order, its
/// binding_factor.
#[test]
fn rfc9591_secp256k1_vectors_pass_through_the_contract_code() {
    let v: serde_json::Value = serde_json::from_str(E5).unwrap();
    let e = env();
    let ctx = v["contextString"].as_str().unwrap().as_bytes();
    let order = BigUint::from_bytes_be(&hexb(v["order"].as_str().unwrap()));
    let key = Bytes::from_slice(&e, &hexb(v["groupPublicKey"].as_str().unwrap()));
    let msg = Bytes::from_slice(&e, &hexb(v["message"].as_str().unwrap()));
    let ps = v["participants"].as_array().unwrap();
    let mut list = Bytes::new(&e);
    for p in ps {
        list.extend_from_array(&pop::scalar_id(p["identifier"].as_u64().unwrap() as u32));
        list.extend_from_slice(&hexb(p["hidingNonceCommitment"].as_str().unwrap()));
        list.extend_from_slice(&hexb(p["bindingNonceCommitment"].as_str().unwrap()));
    }
    let prefix = pop::binding_factor_prefix(&e, ctx, &key, &msg, &list);
    for p in ps {
        let mut input = prefix.clone();
        input.extend_from_array(&pop::scalar_id(p["identifier"].as_u64().unwrap() as u32));
        let want_input = hexb(p["bindingFactorInput"].as_str().unwrap());
        assert_eq!(input, Bytes::from_slice(&e, &want_input), "binding_factor_input of {}", p["identifier"]);
        let uniform = pop::h1_uniform(&e, ctx, &input);
        let rho = BigUint::from_bytes_be(&uniform) % &order;
        assert_eq!(rho, BigUint::from_bytes_be(&hexb(p["bindingFactor"].as_str().unwrap())), "binding_factor of {}", p["identifier"]);
    }
}

/// expand_message_xmd with SHA-256 and 48 output bytes, written from RFC 9380
/// section 5.3.1 with the sha2 crate.
fn spec_expand(msg: &[u8], dst: &[u8]) -> [u8; 48] {
    let mut dst_prime = dst.to_vec();
    dst_prime.push(dst.len() as u8);
    let mut h = Sha256::new();
    h.update([0u8; 64]);
    h.update(msg);
    h.update([0u8, 48, 0]);
    h.update(&dst_prime);
    let b0: [u8; 32] = h.finalize().into();
    let mut h = Sha256::new();
    h.update(b0);
    h.update([1u8]);
    h.update(&dst_prime);
    let b1: [u8; 32] = h.finalize().into();
    let x: StdVec<u8> = b0.iter().zip(b1.iter()).map(|(a, b)| a ^ b).collect();
    let mut h = Sha256::new();
    h.update(&x);
    h.update([2u8]);
    h.update(&dst_prime);
    let b2: [u8; 32] = h.finalize().into();
    let mut out = [0u8; 48];
    out[..32].copy_from_slice(&b1);
    out[32..].copy_from_slice(&b2[..16]);
    out
}

/// The Grumpkin instance, rebuilt from the specification: rho_i =
/// OS2IP(expand_message_xmd(K || H4(msg) || H5(list) || be256(i), DST, 48)) mod n.
fn spec_binding_factor(key: &[u8; 64], msg: &[u8], set: &[(u32, [u8; 64], [u8; 64]); 2], i: u32) -> BigUint {
    let ctx = b"WARRANT-FROST-grumpkin-SHA256-v1";
    let tagged = |tag: &[u8], m: &[u8]| -> [u8; 32] {
        let mut h = Sha256::new();
        h.update(ctx);
        h.update(tag);
        h.update(m);
        h.finalize().into()
    };
    let mut list = StdVec::new();
    for (id, d, ee) in set.iter() {
        list.extend_from_slice(&be32(&BigUint::from(*id)));
        list.extend_from_slice(d);
        list.extend_from_slice(ee);
    }
    let mut input = key.to_vec();
    input.extend_from_slice(&tagged(b"msg", msg));
    input.extend_from_slice(&tagged(b"com", &list));
    input.extend_from_slice(&be32(&BigUint::from(i)));
    let mut dst = ctx.to_vec();
    dst.extend_from_slice(b"rho");
    BigUint::from_bytes_be(&spec_expand(&input, &dst)) % n()
}

#[test]
fn the_constants_are_the_ones_the_protocol_document_names() {
    assert_eq!(pop::FROST_CONTEXT, b"WARRANT-FROST-grumpkin-SHA256-v1");
    assert_eq!(pop::HASH_TO_FIELD_L, 48);
    // L = ceil((ceil(log2(n)) + k) / 8) with k = 128 (RFC 9380, section 5).
    assert_eq!(n().bits(), 254);
    assert_eq!((n().bits() as usize + 128).div_ceil(8), pop::HASH_TO_FIELD_L);
}

#[test]
fn reduce_wide_matches_num_bigint_at_the_edges() {
    let n_big = n();
    let edges: StdVec<BigUint> = StdVec::from([
        BigUint::from(0u32),
        BigUint::from(1u32),
        n_big.clone() - 1u32,
        n_big.clone(),
        n_big.clone() + 1u32,
        n_big.clone() * 2u32,
        n_big.clone() * 5u32 + 7u32,
        (BigUint::from(1u32) << 384) - 1u32,
        (BigUint::from(1u32) << 383),
        (BigUint::from(1u32) << 256) - 1u32,
    ]);
    for x in edges {
        let mut b = [0u8; 48];
        let xb = x.to_bytes_be();
        b[48 - xb.len()..].copy_from_slice(&xb);
        assert_eq!(BigUint::from_bytes_be(&pop::reduce_wide(&b)), &x % &n_big, "{x}");
    }
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(64))]

    #[test]
    fn reduce_wide_matches_num_bigint(b in proptest::collection::vec(any::<u8>(), 48)) {
        let a: [u8; 48] = b.clone().try_into().unwrap();
        prop_assert_eq!(BigUint::from_bytes_be(&pop::reduce_wide(&a)), BigUint::from_bytes_be(&b) % n());
    }

    #[test]
    fn expand_message_xmd_matches_the_specification(msg in proptest::collection::vec(any::<u8>(), 0..300), dst in proptest::collection::vec(any::<u8>(), 1..80)) {
        let e = env();
        let got = pop::expand_message_xmd(&e, &Bytes::from_slice(&e, &msg), &Bytes::from_slice(&e, &dst));
        prop_assert_eq!(got, spec_expand(&msg, &dst));
    }

    #[test]
    fn binding_factors_match_a_transcript_rebuilt_from_the_specification(
        ks in proptest::collection::vec(1u64..u64::MAX, 5),
        id in any::<u32>(),
        pair in prop_oneof![Just((1u32, 2u32)), Just((1, 3)), Just((2, 3))],
    ) {
        let e = env();
        let pt = |k: u64| mul_h(&e, &BigUint::from(k));
        let key = pt(ks[0]);
        let set = [(pair.0, pt(ks[1]), pt(ks[2])), (pair.1, pt(ks[3]), pt(ks[4]))];
        let reg = *b"CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU";
        let msg = pop::signed_message(&e, &reg, id);
        let rhos = pop::binding_factors(&e, &key, &set, &msg);
        let arr = |p: &BytesN<64>| p.to_array();
        let spec_set = [(set[0].0, arr(&set[0].1), arr(&set[0].2)), (set[1].0, arr(&set[1].1), arr(&set[1].2))];
        let mut want_msg = pop::KEY_POSSESSION_TAG.to_vec();
        want_msg.extend_from_slice(&reg);
        want_msg.extend_from_slice(&id.to_be_bytes());
        prop_assert_eq!(msg, Bytes::from_slice(&e, &want_msg));
        for x in 0..2 {
            let want = spec_binding_factor(&arr(&key), &want_msg, &spec_set, set[x].0);
            prop_assert_eq!(BigUint::from_bytes_be(&rhos[x]), want);
            prop_assert!(BigUint::from_bytes_be(&rhos[x]) < n());
        }
    }
}

#[test]
fn binding_factors_are_full_size_and_bind_the_key_the_message_and_every_commitment() {
    let e = env();
    let pt = |label: &str| mul_h(&e, &sc(label));
    let key = pt("rfc key");
    let set = [(1u32, pt("d1"), pt("e1")), (3u32, pt("d3"), pt("e3"))];
    let reg = *b"CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU";
    let msg = pop::signed_message(&e, &reg, 0);
    let rhos = pop::binding_factors(&e, &key, &set, &msg);
    assert_ne!(rhos[0], rhos[1], "each signer has its own binding factor");
    // Full size: a 128-bit truncation would leave the top 16 bytes zero in both.
    assert!(rhos.iter().any(|r| r[..16] != [0u8; 16]));
    let big = |r: &[u8; 32]| BigUint::from_bytes_be(r);
    let changed = |k: &BytesN<64>, s: &[(u32, BytesN<64>, BytesN<64>); 2], m: &Bytes| pop::binding_factors(&e, k, s, m);
    assert_ne!(changed(&pt("other key"), &set, &msg), rhos, "the group key");
    assert_ne!(changed(&key, &set, &pop::signed_message(&e, &reg, 1)), rhos, "the auditor id");
    let other_reg = *b"CCZYXO4H2QNSSOHCOZ3PMCNP7HUJ7QAJMSE5PNGSZSFZGNJVCAINVVJC";
    assert_ne!(changed(&key, &set, &pop::signed_message(&e, &other_reg, 0)), rhos, "the registry");
    for (x, part) in [(0usize, 1usize), (0, 2), (1, 1), (1, 2)] {
        let mut s = set.clone();
        if part == 1 {
            s[x].1 = pt("moved");
        } else {
            s[x].2 = pt("moved");
        }
        let r = changed(&key, &s, &msg);
        assert!(r[0] != rhos[0] && r[1] != rhos[1], "commitment {part} of signer {x} moves both factors");
    }
    let mut ids = set.clone();
    ids[1].0 = 2;
    assert_ne!(changed(&key, &ids, &msg)[0], rhos[0], "the identifiers of the set");
    assert!(big(&rhos[0]) < n() && big(&rhos[1]) < n());
}
