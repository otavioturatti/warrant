//! Findings of the internal adversarial review (docs/INTERNAL_REVIEW.md):
//! a silent guardian no longer stalls the DKG or the proof of possession, a
//! suspended guardian's earlier vote no longer decides a pending warrant, a
//! complaint answered with a matching share blames nobody, and low-order
//! X25519 keys are refused.

extern crate std;

use num_bigint::BigUint;
use soroban_sdk::testutils::Address as _;
use soroban_sdk::{Address, BytesN, Vec};

use super::kit::*;
use crate::proofs::AUTHORITY_POP_DOMAIN;
use crate::types::*;
use crate::WarrantContract;

fn post1(k: &Kit, who: &[u32]) {
    for &j in who {
        let (a0, a1, pok) = k.dealing(1, j);
        k.c.post_dkg(&1, &k.g[j as usize - 1], &a0, &a1, &pok);
    }
}

fn post2(k: &Kit, who: &[u32]) {
    for &j in who {
        k.c.post_dkg_shares(&1, &k.g[j as usize - 1], &k.shares_for(j));
    }
}

fn confirm(k: &Kit, who: &[u32]) {
    for &j in who {
        k.c.confirm_dkg(&1, &k.g[j as usize - 1]);
    }
}

// ------------------------------------------------------------------ C3, A2: DKG liveness

#[test]
fn a_guardian_that_never_posts_round_one_is_disqualified_after_the_window_and_the_other_two_make_the_key() {
    let k = Kit::new();
    let e = &k.e;
    post1(&k, &[1, 2]);
    assert_eq!(k.c.try_dkg_timeout(&1).unwrap_err(), err(Error::DkgActive), "nothing happens within the window");
    k.advance(DKG_STEP_WINDOW + 1);
    assert_eq!(k.c.dkg_timeout(&1), Vec::from_array(e, [3u32]));
    assert!(k.topics_seen().contains(&"dkg_timeout".into()));
    let st = k.c.dkg_status(&1);
    assert_eq!((st.phase, st.disqualified.clone()), (DkgPhase::Collecting, Vec::from_array(e, [3u32])));
    let (a0, a1, pok) = k.dealing(1, 3);
    assert_eq!(k.c.try_post_dkg(&1, &k.g[2], &a0, &a1, &pok).unwrap_err(), err(Error::Disqualified), "too late to deal");
    post2(&k, &[1, 2]);
    confirm(&k, &[1, 2]);
    let gk = k.c.group_key();
    assert_eq!(gk.key, add(e, &k.dealing(1, 1).0, &k.dealing(1, 2).0));
    // Guardian 3 still holds a share of K (dealers 1 and 2 sealed f_j(3) to it).
    assert_eq!(gk.verification.get(2).unwrap(), mul_h(e, &(k.fshare(1, 3) + k.fshare(2, 3))));
    assert_eq!(k.reg.get_key(&0), gk.key);
}

#[test]
fn a_guardian_that_never_posts_round_two_is_disqualified_after_the_window() {
    let k = Kit::new();
    let e = &k.e;
    post1(&k, &[1, 2, 3]);
    post2(&k, &[1, 2]);
    assert_eq!(k.c.try_confirm_dkg(&1, &k.g[0]).unwrap_err(), err(Error::DkgIncomplete));
    k.advance(DKG_STEP_WINDOW + 1);
    assert_eq!(k.c.dkg_timeout(&1), Vec::from_array(e, [3u32]));
    assert_eq!(k.c.try_post_dkg_shares(&1, &k.g[2], &k.shares_for(3)).unwrap_err(), err(Error::Disqualified));
    confirm(&k, &[1, 2]);
    assert_eq!(k.c.group_key().key, add(e, &k.dealing(1, 1).0, &k.dealing(1, 2).0));
}

#[test]
fn a_guardian_that_never_confirms_does_not_block_the_key_and_one_confirmation_is_not_enough() {
    let k = Kit::new();
    post1(&k, &[1, 2, 3]);
    post2(&k, &[1, 2, 3]);
    confirm(&k, &[1, 2]);
    // Progress resets the clock: the window counts from the last change.
    k.advance(DKG_STEP_WINDOW);
    assert_eq!(k.c.try_dkg_timeout(&1).unwrap_err(), err(Error::DkgActive));
    k.advance(1);
    assert_eq!(k.c.dkg_timeout(&1).len(), 0, "nobody is disqualified");
    // Two confirmations are enough: K over all three dealers, guardian 3 included.
    assert_eq!(k.c.dkg_status(&1).phase, DkgPhase::Confirmed);
    assert_eq!(k.c.group_key().key, mul_h(&k.e, &k.group_secret()));
    assert_eq!(k.reg.get_key(&0), k.c.group_key().key);

    // With a single confirmation the two silent guardians leave: fewer than two dealers, the epoch fails.
    let k = Kit::new();
    post1(&k, &[1, 2, 3]);
    post2(&k, &[1, 2, 3]);
    confirm(&k, &[1]);
    k.advance(DKG_STEP_WINDOW + 1);
    assert_eq!(k.c.dkg_timeout(&1), Vec::from_array(&k.e, [2u32, 3]));
    assert_eq!(k.c.dkg_status(&1).phase, DkgPhase::Failed);
    assert_eq!(k.c.epoch(), 2);
    assert_eq!(k.c.try_dkg_timeout(&1).unwrap_err(), err(Error::WrongEpoch));
}

#[test]
fn a_timeout_that_fails_the_epoch_reports_only_whom_it_disqualified() {
    // Audit C3: all three posted both rounds, nobody confirmed for a day.
    let k = Kit::new();
    let e = &k.e;
    post1(&k, &[1, 2, 3]);
    post2(&k, &[1, 2, 3]);
    k.advance(DKG_STEP_WINDOW + 1);
    let out = k.c.dkg_timeout(&1);
    let failed = k.event_u32s("dkg_failed", "disqualified");
    let silent = k.event_u32s("dkg_timeout", "silent");
    let st = k.c.dkg_status(&1);
    assert_eq!(st.phase, DkgPhase::Failed);
    assert_eq!(out, st.disqualified, "the call returns whom it disqualified");
    assert_eq!(out, Vec::from_array(e, [1u32, 2, 3]), "the same silence, the same record, whatever the index");
    assert_eq!((failed, silent), (std::vec![1u32, 2, 3], std::vec![1u32, 2, 3]));
    assert_eq!(k.c.epoch(), 2);
}

#[test]
fn a_timeout_waits_for_open_complaints_and_for_the_window_after_the_last_step() {
    let k = Kit::new();
    post1(&k, &[1, 2, 3]);
    post2(&k, &[1, 2, 3]);
    k.c.complain(&1, &k.g[1], &1);
    k.advance(DKG_STEP_WINDOW + 1);
    assert_eq!(k.c.try_dkg_timeout(&1).unwrap_err(), err(Error::ComplaintOpen), "the complaint has its own window");
    k.c.answer_complaint(&1, &k.g[0], &2, &BytesN::from_array(&k.e, &be32(&k.fshare(1, 2))));
    assert_eq!(k.c.try_dkg_timeout(&1).unwrap_err(), err(Error::DkgActive), "the answer restarts the clock");
    let st = k.c.dkg_status(&1);
    assert_eq!(st.updated_at, k.now());
}

// ------------------------------------------------------------------ C6 and the known defect: no blame on a matching answer

#[test]
fn a_complaint_answered_with_a_matching_share_blames_nobody() {
    let k = Kit::new();
    post1(&k, &[1, 2, 3]);
    post2(&k, &[1, 2, 3]);
    // Guardian 2 could not read dealer 1's box (or read a wrong value): the contract cannot see inside it.
    k.c.complain(&1, &k.g[1], &1);
    let right = BytesN::from_array(&k.e, &be32(&k.fshare(1, 2)));
    k.c.answer_complaint(&1, &k.g[0], &2, &right);
    let cp = k.c.dkg_status(&1).complaints.get(0).unwrap();
    assert_eq!((cp.outcome, cp.share), (ComplaintOutcome::ShareRevealed, Some(right)));
    assert_eq!(k.c.dkg_status(&1).disqualified.len(), 0);
}

// ------------------------------------------------------------------ C4, A2: proof of possession liveness

fn bound() -> Kit {
    let k = Kit::with(KitOptions { bound: true, ..KitOptions::default() });
    k.dkg();
    k
}

fn commit(k: &Kit, i: u32, label: &str) -> (BigUint, BigUint) {
    let (n, d, ee) = k.pop_nonces(&std::format!("{label}/{i}"));
    k.c.pop_commit(&1, &k.g[i as usize - 1], &d, &ee);
    n
}

fn respond(k: &Kit, i: u32, n: &(BigUint, BigUint)) -> bool {
    let s = k.pop_partial(1, i, n);
    k.c.pop_respond(&1, &k.g[i as usize - 1], &BytesN::from_array(&k.e, &be32(&s)))
}

#[test]
fn a_signer_that_commits_and_never_answers_is_blamed_when_the_session_restarts() {
    let k = bound();
    let e = &k.e;
    // Guardian 3 takes a slot first in every session, then stays silent; guardian 1 answers.
    k.advance(3_000);
    commit(&k, 3, "s1");
    k.advance(500);
    let n1 = commit(&k, 1, "s1");
    assert!(respond(&k, 1, &n1));
    // The timeout counts from the moment the signer set was fixed, not from the session's opening.
    k.advance(POP_SESSION_TIMEOUT);
    assert_eq!(k.c.try_pop_restart(&1).unwrap_err(), err(Error::PopSessionActive));
    k.advance(1);
    k.c.pop_restart(&1);
    let ps = k.c.pop_state(&1);
    assert_eq!((ps.session, ps.blamed.clone()), (2, Vec::from_array(e, [3u32])), "silence next to an answer is on record");
    let (_, d, ee) = k.pop_nonces("s2/3");
    assert_eq!(k.c.try_pop_commit(&1, &k.g[2], &d, &ee).unwrap_err(), err(Error::Blamed));
    let n1 = commit(&k, 1, "s2");
    let n2 = commit(&k, 2, "s2");
    assert!(respond(&k, 2, &n2));
    assert!(respond(&k, 1, &n1));
    assert_eq!(k.reg.get_key(&0), k.c.group_key().key);
}

#[test]
fn two_silent_signers_restart_without_blame() {
    let k = bound();
    commit(&k, 1, "q");
    commit(&k, 2, "q");
    k.advance(POP_SESSION_TIMEOUT + 1);
    k.c.pop_restart(&1);
    assert_eq!(k.c.pop_state(&1).blamed.len(), 0, "nothing tells the two apart from a network outage");
}

// ------------------------------------------------------------------ A3: votes of a suspended guardian

/// Guardian 2 is suspended by an out-of-scope item in warrant `id1`, published now.
fn suspend_guardian_2(k: &Kit, id1: u32) {
    let e = &k.e;
    k.c.approve(&id1, &k.g[0]);
    k.c.approve(&id1, &k.g[1]);
    let rogue = Vec::from_array(e, [filler_item(e, ev(e, 9), r_e(e, 9), 2)]);
    k.deliver(id1, 2, &rogue);
    k.advance(60);
    k.reveal(id1, &[1]);
    k.c.publish_delivery(&id1, &2, &rogue);
    assert!(k.c.guardians().get(1).unwrap().suspended);
}

#[test]
fn a_suspended_guardians_earlier_approval_does_not_decide_a_pending_warrant() {
    let k = Kit::ready();
    let id1 = k.open(&[1], 60, 30);
    let id2 = k.open(&[2], DAY, HOUR);
    k.c.approve(&id2, &k.g[1]);
    suspend_guardian_2(&k, id1);
    k.c.approve(&id2, &k.g[0]);
    assert_eq!(k.c.status(&id2).decision, Decision::Pending, "only guardian 1's approval counts");
    k.c.approve(&id2, &k.g[2]);
    assert_eq!(k.c.status(&id2).decision, Decision::Approved);
    for i in [1u32, 3] {
        k.deliver(id2, i, &honest_items(&k.e, &[2], i));
    }
    assert_eq!(k.c.status(&id2).state, WarrantState::Delivered);
}

#[test]
fn a_suspended_guardians_earlier_rejection_does_not_close_a_pending_warrant() {
    let k = Kit::ready();
    let id1 = k.open(&[1], 60, 30);
    let id2 = k.open(&[2], DAY, HOUR);
    k.c.reject(&id2, &k.g[1]);
    suspend_guardian_2(&k, id1);
    k.c.reject(&id2, &k.g[0]);
    assert_eq!(k.c.status(&id2).decision, Decision::Pending);
    k.c.approve(&id2, &k.g[2]);
    assert_eq!(k.c.status(&id2).decision, Decision::Pending, "one approval, one counted rejection");
}

#[test]
fn a_suspended_guardians_earlier_endorsement_does_not_activate_an_authority() {
    let k = Kit::ready();
    let e = &k.e;
    let other = Address::generate(e);
    let s2 = sc("other authority");
    let pop = prove_schnorr(e, AUTHORITY_POP_DOMAIN, &k.authority_ctx(&other), &s2, &sc("n2"));
    k.c.propose_authority(&other, &mul_h(e, &s2), &pop, &BytesN::from_array(e, &[4; 32]), &BytesN::from_array(e, &[1; 32]));
    k.c.approve_authority(&k.g[1], &other);
    let id1 = k.open(&[1], 60, 30);
    suspend_guardian_2(&k, id1);
    k.c.approve_authority(&k.g[0], &other);
    assert_eq!(k.c.authority(&other).state, AuthorityState::Pending);
    k.c.approve_authority(&k.g[2], &other);
    assert_eq!(k.c.authority(&other).state, AuthorityState::Active);
}

// ------------------------------------------------------------------ C7: low-order X25519 keys

/// u-coordinates of small order on Curve25519 (as libsodium lists them), little-endian.
fn low_order(e: &soroban_sdk::Env) -> std::vec::Vec<BytesN<32>> {
    let mut one = [0u8; 32];
    one[0] = 1;
    let mut p_minus_1 = [0xffu8; 32];
    p_minus_1[0] = 0xec;
    p_minus_1[31] = 0x7f;
    let order8 = hex::decode("e0eb7a7c3b41b8ae1656e3faf19fc46ada098deb9c32b1fd866205165f49b800").unwrap();
    let mut high_bit = one;
    high_bit[31] |= 0x80;
    [[0u8; 32], one, p_minus_1, order8.try_into().unwrap(), high_bit].iter().map(|b| BytesN::from_array(e, b)).collect()
}

#[test]
fn low_order_x25519_keys_are_refused_for_guardians_and_authorities() {
    let e = soroban_sdk::Env::default();
    let reg = Address::generate(&e);
    for bad in low_order(&e) {
        let cards = Vec::from_array(
            &e,
            [
                GuardianCard { address: Address::generate(&e), x25519: bad.clone() },
                GuardianCard { address: Address::generate(&e), x25519: BytesN::from_array(&e, &[2; 32]) },
                GuardianCard { address: Address::generate(&e), x25519: BytesN::from_array(&e, &[3; 32]) },
            ],
        );
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            e.register(WarrantContract, (reg.clone(), 0u32, cards, profile(&e, true), options(RegistryMode::V080)));
        }));
        assert!(r.is_err(), "guardian key {:?}", bad.to_array());
    }
    let k = Kit::new();
    k.dkg();
    let pop = prove_schnorr(&k.e, AUTHORITY_POP_DOMAIN, &k.authority_ctx(&k.authority), &k.auth_secret, &sc("p"));
    for bad in low_order(&k.e) {
        assert_eq!(
            k.c.try_propose_authority(&k.authority, &k.authority_key(), &pop, &bad, &BytesN::from_array(&k.e, &[7; 32])).unwrap_err(),
            err(Error::BadX25519)
        );
    }
}

// ------------------------------------------------------------------ audit C1: blame for silence is not forever

fn wrong(k: &Kit, i: u32, nonces: &(BigUint, BigUint)) -> bool {
    let s = (k.pop_partial(1, i, nonces) + 1u32) % n();
    k.c.pop_respond(&1, &k.g[i as usize - 1], &BytesN::from_array(&k.e, &be32(&s)))
}

#[test]
fn pop_survives_one_honest_blame_and_a_silent_saboteur() {
    let k = bound();
    let e = &k.e;
    // Session 1: guardian 1 commits and leaves; guardian 2 (the saboteur) fixes the set after that and answers.
    commit(&k, 1, "c1s1");
    k.advance(1_000);
    let n2 = commit(&k, 2, "c1s1");
    assert!(respond(&k, 2, &n2));
    k.advance(POP_SESSION_TIMEOUT + 1);
    k.c.pop_restart(&1);
    assert_eq!(k.c.pop_state(&1).blamed, Vec::from_array(e, [1u32]), "guardian 1 sits out the next session");
    // Session 2: guardians 3 and 2 commit, 3 answers, 2 stays silent.
    let n3 = commit(&k, 3, "c1s2");
    commit(&k, 2, "c1s2");
    assert!(respond(&k, 3, &n3));
    k.advance(POP_SESSION_TIMEOUT + 1);
    k.c.pop_restart(&1);
    let ps = k.c.pop_state(&1);
    assert_eq!((ps.session, ps.blamed.clone()), (3, Vec::from_array(e, [2u32])), "guardian 1 is back, guardian 2 sits out");
    // Session 3: the two honest guardians finish.
    let n1 = commit(&k, 1, "c1s3");
    let n3 = commit(&k, 3, "c1s3");
    assert!(respond(&k, 1, &n1));
    assert!(respond(&k, 3, &n3));
    assert_eq!(k.reg.get_key(&0), k.c.group_key().key);
}

#[test]
fn silence_never_leaves_fewer_than_two_guardians_who_may_commit() {
    let k = bound();
    let e = &k.e;
    // Session 1: guardian 2 answers wrong; the fault is on record for the epoch.
    let n1 = commit(&k, 1, "c1f1");
    let n2 = commit(&k, 2, "c1f1");
    assert!(respond(&k, 1, &n1));
    assert!(!wrong(&k, 2, &n2));
    let ps = k.c.pop_state(&1);
    assert_eq!((ps.blamed.clone(), ps.faulted.clone()), (Vec::from_array(e, [2u32]), Vec::from_array(e, [2u32])));
    // Session 2: guardian 3 answers, guardian 1 stays silent. Keeping 1 out too would leave guardian 3 alone.
    commit(&k, 1, "c1f2");
    let n3 = commit(&k, 3, "c1f2");
    assert!(respond(&k, 3, &n3));
    k.advance(POP_SESSION_TIMEOUT + 1);
    k.c.pop_restart(&1);
    assert!(k.topics_seen().contains(&"pop_silent".into()), "the silence is on record");
    let ps = k.c.pop_state(&1);
    assert_eq!((ps.session, ps.blamed.clone(), ps.faulted.clone()), (3, Vec::from_array(e, [2u32]), Vec::from_array(e, [2u32])));
    let (_, d, ee) = k.pop_nonces("c1f3/2");
    assert_eq!(k.c.try_pop_commit(&1, &k.g[1], &d, &ee).unwrap_err(), err(Error::Blamed), "a wrong partial keeps its guardian out");
    let n1 = commit(&k, 1, "c1f3");
    let n3 = commit(&k, 3, "c1f3");
    assert!(respond(&k, 1, &n1));
    assert!(respond(&k, 3, &n3));
    assert_eq!(k.reg.get_key(&0), k.c.group_key().key);
}

#[test]
fn two_wrong_partials_keep_nobody_out() {
    // Outside the threat model (one of the two is a faulty honest guardian): keeping both out would end the instance.
    let k = bound();
    let e = &k.e;
    let n1 = commit(&k, 1, "c1w1");
    let n2 = commit(&k, 2, "c1w1");
    assert!(!wrong(&k, 2, &n2));
    let _ = n1;
    let n1 = commit(&k, 1, "c1w2");
    commit(&k, 3, "c1w2");
    assert!(!wrong(&k, 1, &n1));
    let ps = k.c.pop_state(&1);
    assert_eq!((ps.session, ps.blamed.len(), ps.faulted.clone()), (3, 0, Vec::from_array(e, [2u32, 1])));
    let n2 = commit(&k, 2, "c1w3");
    let n3 = commit(&k, 3, "c1w3");
    assert!(respond(&k, 2, &n2));
    assert!(respond(&k, 3, &n3));
    assert_eq!(k.reg.get_key(&0), k.c.group_key().key);
    assert_eq!(k.c.pop_state(&1).faulted, Vec::from_array(e, [2u32, 1]), "the faults stay on record");
}

#[test]
fn a_saboteur_that_pairs_late_only_delays_the_proof_until_two_honest_guardians_commit_in_one_session() {
    // Verification of Dec 20, N4, declared and not fixed in the contract: with honest guardians that commit and leave,
    // the saboteur (guardian 2) closes the set after guardian 1 left and answers, so guardian 1 sits out the next
    // session; there guardian 3 commits alone and the saboteur does not, and the session after is like the first.
    // Nobody is kept out for good and nothing is forged: the cycle ends when the two honest guardians commit in the
    // same session before the saboteur, or when the one that commits waits for the set to close and answers.
    let k = bound();
    let e = &k.e;
    for round in 0..2u32 {
        let s0 = k.c.pop_state(&1).session;
        commit(&k, 1, &std::format!("n4 {round} a"));
        k.advance(1_000);
        let nm = commit(&k, 2, &std::format!("n4 {round} m"));
        assert!(respond(&k, 2, &nm));
        k.advance(POP_SESSION_TIMEOUT + 1);
        k.c.pop_restart(&1);
        assert_eq!(k.c.pop_state(&1).blamed, Vec::from_array(e, [1u32]));
        commit(&k, 3, &std::format!("n4 {round} b"));
        k.advance(POP_SESSION_TIMEOUT + 1);
        k.c.pop_restart(&1);
        let ps = k.c.pop_state(&1);
        assert_eq!((ps.session, ps.blamed.len(), ps.faulted.len()), (s0 + 2, 0, 0), "back to the start, nobody kept out");
    }
    assert_eq!(k.c.try_pop_proof(&1).unwrap_err(), err(Error::NoPopProof));
    // The two honest guardians commit in the same session, before the saboteur: they finish whenever they answer.
    let n1 = commit(&k, 1, "n4 end a");
    k.advance(1_000);
    let n3 = commit(&k, 3, "n4 end b");
    assert!(respond(&k, 3, &n3));
    k.advance(2_000);
    assert!(respond(&k, 1, &n1));
    assert_eq!(k.reg.get_key(&0), k.c.group_key().key);
}
