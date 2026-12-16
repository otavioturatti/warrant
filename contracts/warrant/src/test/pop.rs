//! Threshold proof of possession (bound mode) against the real registry with
//! the fix for OpenZeppelin issue #983: FROST rounds, the binding factors and
//! the challenge, blame for a wrong partial response, refusal of a reused
//! nonce, and the registry accepting the aggregated proof.

extern crate std;

use num_bigint::BigUint;
use soroban_sdk::{BytesN, Vec};

use super::kit::*;
use crate::pop;
use crate::types::*;

fn bound() -> Kit {
    let k = Kit::with(KitOptions { bound: true, ..KitOptions::default() });
    k.dkg();
    k
}

fn s32(e: &soroban_sdk::Env, x: &BigUint) -> BytesN<32> {
    BytesN::from_array(e, &be32(x))
}

/// Commits guardians `who` (1-based) with nonces derived from `label`; returns their nonces.
fn commit_all(k: &Kit, who: &[u32], label: &str) -> std::vec::Vec<(u32, (BigUint, BigUint))> {
    who.iter()
        .map(|&i| {
            let (n, d, ee) = k.pop_nonces(&std::format!("{label}/{i}"));
            k.c.pop_commit(&1, &k.g[i as usize - 1], &d, &ee);
            (i, n)
        })
        .collect()
}

#[test]
fn round_one_fixes_the_signers_binding_factors_r_and_the_registry_challenge() {
    let k = bound();
    let e = &k.e;
    let gk = k.c.group_key();
    assert!(!gk.in_registry, "bound mode: the key waits for the proof");
    assert!(k.reg.try_get_key(&0).is_err());
    let ps = k.c.pop_state(&1);
    assert_eq!((ps.session, ps.done, ps.signers.len()), (1, false, 0));

    let nonces = commit_all(&k, &[3], "r1");
    assert!(k.topics_seen().contains(&"pop_commit".into()));
    assert!(k.c.pop_state(&1).c.is_none(), "one commitment does not fix the set");
    let (_, d3, e3) = k.pop_nonces("r1/3");
    assert_eq!(k.c.try_pop_commit(&1, &k.g[2], &d3, &e3).unwrap_err(), err(Error::NotSigner), "one commitment per guardian");
    let more = commit_all(&k, &[2], "r1");
    assert!(k.topics_seen().contains(&"pop_challenge".into()));
    let _ = (nonces, more);
    let ps = k.c.pop_state(&1);
    assert_eq!(ps.signers, Vec::from_array(e, [2u32, 3]), "sorted signer set");
    let (_, d4, e4) = k.pop_nonces("late/1");
    assert_eq!(k.c.try_pop_commit(&1, &k.g[0], &d4, &e4).unwrap_err(), err(Error::PopNotOpen), "the set is fixed");

    // R = D_2 + rho_2*E_2 + D_3 + rho_3*E_3, recomputed with plain point arithmetic.
    let set = k.pop_set(1);
    let rho2 = k.pop_rho(1, 2);
    let rho3 = k.pop_rho(1, 3);
    assert_ne!(rho2, rho3, "each signer has its own binding factor");
    // Full-size scalars below n (RFC 9591, section 4.4), not 128-bit truncations.
    assert!(rho2 < n() && rho3 < n());
    assert!(rho2.bits() > 128 || rho3.bits() > 128);
    let r = add(e, &add(e, &set[0].1, &mul(e, &rho2, &set[0].2)), &add(e, &set[1].1, &mul(e, &rho3, &set[1].2)));
    assert_eq!(ps.r.clone().unwrap(), r);
    // c is exactly the #983 registry's challenge over K and R.
    assert_eq!(ps.c.unwrap().to_array(), k.possession_challenge_independent(&r));

    // A binding factor depends on every commitment of the set.
    let mut other = set.clone();
    other[1].1 = add(e, &other[1].1, &h(e));
    let cfg = k.c.config();
    let changed = e.as_contract(&k.c.address, || {
        pop::binding_factors(e, &gk.key, &other, &pop::signed_message(e, &crate::proofs::strkey(&cfg.registry), 0))[0]
    });
    assert_ne!(BigUint::from_bytes_be(&changed), rho2);
}

#[test]
fn the_quorum_proves_possession_and_the_bound_registry_accepts_the_key() {
    let k = bound();
    let e = &k.e;
    let key = k.c.group_key().key;
    let nonces = commit_all(&k, &[2, 3], "ok");
    for (i, n) in &nonces {
        let s = k.pop_partial(1, *i, n);
        assert!(k.c.pop_respond(&1, &k.g[*i as usize - 1], &s32(e, &s)));
    }
    let seen = k.topics_seen();
    for t in ["pop_response", "pop_complete", "key_set", "auditor_registered"] {
        assert!(seen.contains(&t.into()), "{t}: {seen:?}");
    }
    // The registry with the #983 fix checked the proof and holds K for id 0, owned by this contract.
    assert_eq!(k.reg.get_key(&0), key);
    let reg983 = k.reg983.as_ref().unwrap();
    assert_eq!(reg983.get_auditor(&0), Some(k.c.address.clone()));
    let gk = k.c.group_key();
    assert!(gk.in_registry && !gk.rotated);
    let ps = k.c.pop_state(&1);
    assert!(ps.done);
    assert_eq!(k.c.try_pop_commit(&1, &k.g[0], &k.pop_nonces("x/1").1, &k.pop_nonces("x/1").2).unwrap_err(), err(Error::PopNotOpen));

    // The aggregated proof is a plain Schnorr proof for K: s*H - c*K == R, and s = s_2 + s_3.
    let p = k.c.pop_proof(&1);
    let c = BigUint::from_bytes_be(&p.c.to_array());
    let s = BigUint::from_bytes_be(&p.s.to_array());
    assert_eq!(add(e, &mul_h(e, &s), &mul(e, &(n() - (c.clone() % n())), &key)), p.r);
    assert_eq!(p.r, ps.r.unwrap());
    // Nobody computed k, but the test can: the same proof, made with k, is identical.
    let nonce_sum = nonces.iter().fold(BigUint::from(0u32), |acc, (i, (d, ee))| {
        let rho = k.pop_rho(1, *i);
        (acc + d + rho * ee) % n()
    });
    assert_eq!(s, (nonce_sum + c * k.group_secret()) % n());
    assert_eq!(k.c.try_finalize_key(&1).unwrap_err(), err(Error::KeyAlreadySet));
}

#[test]
fn every_signer_pair_produces_a_valid_proof() {
    for pair in [[1u32, 2], [1, 3], [2, 3]] {
        let k = bound();
        let nonces = commit_all(&k, &pair, "pair");
        for (i, n) in nonces.iter().rev() {
            let s = k.pop_partial(1, *i, n);
            assert!(k.c.pop_respond(&1, &k.g[*i as usize - 1], &s32(&k.e, &s)), "pair {pair:?}, signer {i}");
        }
        assert_eq!(k.reg.get_key(&0), k.c.group_key().key, "pair {pair:?}");
    }
}

#[test]
fn a_wrong_partial_response_is_refused_and_blames_its_guardian() {
    let k = bound();
    let e = &k.e;
    let nonces = commit_all(&k, &[1, 2], "s1");
    // Guardian 1 answers correctly; guardian 2 adds one to its response.
    let s1 = k.pop_partial(1, 1, &nonces[0].1);
    assert!(k.c.pop_respond(&1, &k.g[0], &s32(e, &s1)));
    assert_eq!(k.c.try_pop_respond(&1, &k.g[0], &s32(e, &s1)).unwrap_err(), err(Error::NotSigner), "one response per signer");
    assert_eq!(k.c.try_pop_respond(&1, &k.g[2], &s32(e, &s1)).unwrap_err(), err(Error::NotSigner), "not in the set");
    let bad = (k.pop_partial(1, 2, &nonces[1].1) + 1u32) % n();
    assert!(!k.c.pop_respond(&1, &k.g[1], &s32(e, &bad)));
    assert!(k.topics_seen().contains(&"pop_fault".into()));
    let ps = k.c.pop_state(&1);
    assert_eq!((ps.session, ps.blamed.clone()), (2, Vec::from_array(e, [2u32])), "a new session without guardian 2");
    assert!(ps.commitments.is_empty() && ps.responses.is_empty() && ps.c.is_none());
    assert!(k.reg.try_get_key(&0).is_err(), "nothing reached the registry");

    // Guardian 2 is out for this epoch; 1 and 3 finish with fresh nonces.
    let (_, d, ee) = k.pop_nonces("s2/2");
    assert_eq!(k.c.try_pop_commit(&1, &k.g[1], &d, &ee).unwrap_err(), err(Error::Blamed));
    let nonces = commit_all(&k, &[3, 1], "s2");
    for (i, n) in &nonces {
        let s = k.pop_partial(1, *i, n);
        assert!(k.c.pop_respond(&1, &k.g[*i as usize - 1], &s32(e, &s)));
    }
    assert_eq!(k.reg.get_key(&0), k.c.group_key().key);
    assert_eq!(k.c.pop_state(&1).blamed, Vec::from_array(e, [2u32]), "the blame stays on record");

    // A response at or above n is refused as wrong too (fresh instance).
    let k = bound();
    let nonces = commit_all(&k, &[1, 3], "big");
    let s = k.pop_partial(1, 1, &nonces[0].1) + n();
    assert!(!k.c.pop_respond(&1, &k.g[0], &s32(&k.e, &s)));
    assert_eq!(k.c.pop_state(&1).blamed, Vec::from_array(&k.e, [1u32]));
}

#[test]
fn a_reused_nonce_is_refused() {
    let k = bound();
    let e = &k.e;
    let (_, d1, e1) = k.pop_nonces("n/1");
    assert_eq!(k.c.try_pop_commit(&1, &k.g[0], &d1, &d1).unwrap_err(), err(Error::InvalidPoint), "D and E must differ");
    k.c.pop_commit(&1, &k.g[0], &d1, &e1);
    // Another guardian cannot post a point already used.
    let (_, d2, _) = k.pop_nonces("n/2");
    assert_eq!(k.c.try_pop_commit(&1, &k.g[1], &d2, &e1).unwrap_err(), err(Error::NonceReused));
    let nonces = commit_all(&k, &[2], "n");
    // Session 1 ends with a fault; guardian 1 may not bring the same nonces to session 2.
    let bad = (k.pop_partial(1, 2, &nonces[0].1) + 7u32) % n();
    assert!(!k.c.pop_respond(&1, &k.g[1], &s32(e, &bad)));
    assert_eq!(k.c.try_pop_commit(&1, &k.g[0], &d1, &e1).unwrap_err(), err(Error::NonceReused));
    let (_, d1b, _) = k.pop_nonces("n2/1");
    assert_eq!(k.c.try_pop_commit(&1, &k.g[0], &d1b, &e1).unwrap_err(), err(Error::NonceReused), "either point counts");
    let (_, d1c, e1c) = k.pop_nonces("n3/1");
    k.c.pop_commit(&1, &k.g[0], &d1c, &e1c);
}

#[test]
fn proof_of_possession_needs_bound_mode_and_a_stale_session_restarts_without_blame() {
    let k = Kit::new();
    k.dkg();
    let (_, d, ee) = k.pop_nonces("v080/1");
    assert_eq!(k.c.try_pop_commit(&1, &k.g[0], &d, &ee).unwrap_err(), err(Error::WrongMode));
    assert_eq!(k.c.try_pop_restart(&1).unwrap_err(), err(Error::WrongMode));

    let k = bound();
    commit_all(&k, &[1], "stale");
    assert_eq!(k.c.try_pop_restart(&1).unwrap_err(), err(Error::PopSessionActive));
    assert_eq!(k.c.try_finalize_key(&1).unwrap_err(), err(Error::NoPopProof), "no proof, no key");
    k.advance(POP_SESSION_TIMEOUT + 1);
    k.c.pop_restart(&1);
    let ps = k.c.pop_state(&1);
    assert_eq!((ps.session, ps.blamed.len(), ps.commitments.len()), (2, 0, 0));
    let nonces = commit_all(&k, &[1, 2], "fresh");
    for (i, n) in &nonces {
        let s = k.pop_partial(1, *i, n);
        assert!(k.c.pop_respond(&1, &k.g[*i as usize - 1], &s32(&k.e, &s)));
    }
    assert_eq!(k.reg.get_key(&0), k.c.group_key().key);
}

#[test]
fn partial_checks_reject_a_response_for_the_wrong_signer_or_challenge() {
    let k = bound();
    let e = &k.e;
    let nonces = commit_all(&k, &[1, 3], "unit");
    let ps = k.c.pop_state(&1);
    let set = k.pop_set(1);
    let gk = k.c.group_key();
    let c_red = e.as_contract(&k.c.address, || pop::reduce(e, &ps.c.clone().unwrap().to_array()));
    let rho1 = k.pop_rho(1, 1);
    let rho32 = be32(&rho1);
    let s1 = be32(&k.pop_partial(1, 1, &nonces[0].1));
    let k1 = gk.verification.get(0).unwrap();
    let check = |ki: &BytesN<64>, rho: &[u8; 32], c: &[u8; 32], s: &[u8; 32], i: u32, j: u32| {
        e.as_contract(&k.c.address, || pop::verify_partial(e, ki, &set[0].1, &set[0].2, rho, c, s, i, j))
    };
    assert!(check(&k1, &rho32, &c_red, &s1, 1, 3));
    assert!(!check(&k1, &rho32, &c_red, &s1, 1, 2), "Lagrange coefficient of another set");
    assert!(!check(&gk.verification.get(1).unwrap(), &rho32, &c_red, &s1, 1, 3), "another guardian's K_i");
    let mut c2 = c_red;
    c2[31] ^= 1;
    assert!(!check(&k1, &rho32, &c2, &s1, 1, 3), "another challenge");
    let mut r2 = rho32;
    r2[31] ^= 1;
    assert!(!check(&k1, &r2, &c_red, &s1, 1, 3), "another binding factor");
    assert!(!check(&k1, &rho32, &c_red, &s1, 1, 1), "i == j");
}
