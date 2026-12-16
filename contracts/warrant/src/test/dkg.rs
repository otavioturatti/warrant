//! DKG: proofs of knowledge checked on chain, round 2, confirmations,
//! complaints, and the key written to OpenZeppelin's real registry wasm.

extern crate std;

use soroban_sdk::{Bytes, BytesN, Symbol, Vec};

use super::kit::*;
use crate::proofs::POK_DOMAIN;
use crate::types::*;

#[test]
fn dkg_writes_the_group_key_to_the_registry_as_manager() {
    let k = Kit::new();
    k.post_round1(1);
    k.post_round2(1);
    k.c.confirm_dkg(&1, &k.g[0]);
    k.c.confirm_dkg(&1, &k.g[1]);
    assert_eq!(k.c.try_group_key().unwrap_err(), err(Error::KeyNotSet));
    k.c.confirm_dkg(&1, &k.g[2]);
    let seen = k.topics_seen();
    assert!(seen.contains(&"dkg_confirmed".into()) && seen.contains(&"key_set".into()), "{seen:?}");
    let key = k.c.group_key().key;
    let e = &k.e;

    // K is the sum of the posted A_j0, and equals k*H for the test-only group secret.
    let mut sum = BytesN::from_array(e, &[0u8; 64]);
    for j in 1..=3 {
        sum = add(e, &sum, &k.dealing(1, j).0);
    }
    assert_eq!(key, sum);
    assert_eq!(key, mul_h(e, &k.group_secret()));
    assert_eq!(k.reg.get_key(&0), key, "invariant 7: the registry key is the sum of A_j0");

    let gk = k.c.group_key();
    assert_eq!(gk.epoch, 1);
    assert!(gk.in_registry);
    assert!(!gk.rotated);
    for i in 1..=3u32 {
        assert_eq!(gk.verification.get(i - 1).unwrap(), mul_h(e, &k.share(i)), "K_{i} = k_i*H");
    }
    let st = k.c.dkg_status(&1);
    assert_eq!(st.phase, DkgPhase::Confirmed);
    assert_eq!(st.confirmed, Vec::from_array(e, [1u32, 2, 3]));
    let d2 = k.c.dealing(&1, &2);
    assert_eq!(d2.shares, k.shares_for(2));
}

#[test]
fn post_dkg_checks_the_proof_of_knowledge_on_chain() {
    let k = Kit::new();
    let e = &k.e;
    let (a0, a1, pok) = k.dealing(1, 1);
    let (b0, b1, pok2) = k.dealing(1, 2);

    // Dealer 1's proof presented by dealer 2: the context binds the index.
    assert_eq!(k.c.try_post_dkg(&1, &k.g[1], &a0, &a1, &pok).unwrap_err(), err(Error::BadProof));
    // A proof for another epoch.
    let other_epoch = prove_schnorr(e, POK_DOMAIN, &k.pok_ctx(2, 1), &k.coeffs[0].0, &sc("n"));
    assert_eq!(k.c.try_post_dkg(&1, &k.g[0], &a0, &a1, &other_epoch).unwrap_err(), err(Error::BadProof));
    // A proof of knowledge of a1 presented for A_j0 (the rogue-key attack needs this).
    let wrong_secret = prove_schnorr(e, POK_DOMAIN, &k.pok_ctx(1, 1), &k.coeffs[0].1, &sc("n"));
    assert_eq!(k.c.try_post_dkg(&1, &k.g[0], &a0, &a1, &wrong_secret).unwrap_err(), err(Error::BadProof));
    // One flipped bit.
    let mut bad = pok.to_array();
    bad[20] ^= 1;
    assert_eq!(k.c.try_post_dkg(&1, &k.g[0], &a0, &a1, &BytesN::from_array(e, &bad)).unwrap_err(), err(Error::BadProof));
    // Invalid points.
    let off_curve = BytesN::from_array(e, &[1u8; 64]);
    let identity = BytesN::from_array(e, &[0u8; 64]);
    assert_eq!(k.c.try_post_dkg(&1, &k.g[0], &off_curve, &a1, &pok).unwrap_err(), err(Error::InvalidPoint));
    assert_eq!(k.c.try_post_dkg(&1, &k.g[0], &a0, &identity, &pok).unwrap_err(), err(Error::InvalidPoint));
    // Strangers and wrong epochs.
    assert_eq!(k.c.try_post_dkg(&1, &k.stranger, &a0, &a1, &pok).unwrap_err(), err(Error::NotGuardian));
    assert_eq!(k.c.try_post_dkg(&2, &k.g[0], &a0, &a1, &pok).unwrap_err(), err(Error::WrongEpoch));

    k.c.post_dkg(&1, &k.g[0], &a0, &a1, &pok);
    assert!(k.topics_seen().contains(&"dkg_round1".into()));
    assert_eq!(k.c.try_post_dkg(&1, &k.g[0], &a0, &a1, &pok).unwrap_err(), err(Error::AlreadyPosted));
    k.c.post_dkg(&1, &k.g[1], &b0, &b1, &pok2);
    assert_eq!(k.c.dkg_status(&1).posted, Vec::from_array(e, [1u32, 2]));
}

#[test]
fn round_two_and_confirmation_rules() {
    let k = Kit::new();
    let e = &k.e;
    assert_eq!(k.c.try_post_dkg_shares(&1, &k.g[0], &k.shares_for(1)).unwrap_err(), err(Error::NotPosted));
    k.post_round1(1);

    let share = |to: u32, len: u32| EncryptedShare { to, ciphertext: Bytes::from_slice(e, &std::vec![7u8; len as usize]) };
    let bad_sets = [
        Vec::from_array(e, [share(2, 92)]),                // guardian 3 missing
        Vec::from_array(e, [share(2, 92), share(2, 92)]),  // duplicate recipient
        Vec::from_array(e, [share(2, 92), share(4, 92)]),  // no guardian 4
        Vec::from_array(e, [share(2, 92), share(3, 0)]),   // empty ciphertext
        Vec::from_array(e, [share(2, 92), share(3, 257)]), // too long
        Vec::from_array(e, [share(1, 92), share(2, 92), share(3, 92), share(3, 92)]),
    ];
    for s in bad_sets.iter() {
        assert_eq!(k.c.try_post_dkg_shares(&1, &k.g[0], s).unwrap_err(), err(Error::BadShares));
    }
    // A copy for oneself is allowed (recovery of one's own polynomial value).
    k.c.post_dkg_shares(&1, &k.g[0], &Vec::from_array(e, [share(1, 92), share(2, 92), share(3, 92)]));
    assert!(k.topics_seen().contains(&"dkg_round2".into()));
    assert_eq!(k.c.try_post_dkg_shares(&1, &k.g[0], &k.shares_for(1)).unwrap_err(), err(Error::AlreadyPosted));

    assert_eq!(k.c.try_confirm_dkg(&1, &k.g[0]).unwrap_err(), err(Error::DkgIncomplete));
    k.c.post_dkg_shares(&1, &k.g[1], &k.shares_for(2));
    k.c.post_dkg_shares(&1, &k.g[2], &k.shares_for(3));
    k.c.confirm_dkg(&1, &k.g[0]);
    assert_eq!(k.c.try_confirm_dkg(&1, &k.g[0]).unwrap_err(), err(Error::AlreadyConfirmed));
    assert_eq!(k.c.try_confirm_dkg(&1, &k.stranger).unwrap_err(), err(Error::NotGuardian));
    assert_eq!(k.c.try_group_key().unwrap_err(), err(Error::KeyNotSet));
    k.c.confirm_dkg(&1, &k.g[1]);
    k.c.confirm_dkg(&1, &k.g[2]);
    assert!(k.c.group_key().in_registry);

    // Closed after confirmation: no more rounds, no complaints.
    let (a0, a1, pok) = k.dealing(1, 1);
    assert_eq!(k.c.try_post_dkg(&1, &k.g[0], &a0, &a1, &pok).unwrap_err(), err(Error::DkgClosed));
    assert_eq!(k.c.try_complain(&1, &k.g[0], &2).unwrap_err(), err(Error::DkgClosed));
    assert_eq!(k.c.try_finalize_key(&1).unwrap_err(), err(Error::KeyAlreadySet));
}

fn scalar32(e: &soroban_sdk::Env, x: &num_bigint::BigUint) -> BytesN<32> {
    BytesN::from_array(e, &be32(x))
}

#[test]
fn a_complaint_answered_with_the_right_share_blames_nobody_and_the_epoch_goes_on() {
    let k = Kit::new();
    k.post_round1(1);
    assert_eq!(k.c.try_complain(&1, &k.g[1], &1).unwrap_err(), err(Error::DkgIncomplete), "no complaint before the dealer's round 2");
    k.post_round2(1);
    assert_eq!(k.c.try_complain(&1, &k.g[1], &4).unwrap_err(), err(Error::NotGuardian));
    assert_eq!(k.c.try_complain(&1, &k.g[1], &2).unwrap_err(), err(Error::NotGuardian), "no complaint against oneself");
    k.c.complain(&1, &k.g[1], &1);
    assert!(k.topics_seen().contains(&"dkg_complaint".into()));
    assert_eq!(k.c.epoch(), 1, "a complaint no longer restarts the epoch");
    assert_eq!(k.c.try_complain(&1, &k.g[1], &1).unwrap_err(), err(Error::AlreadyComplained), "one complaint per pair");
    assert_eq!(k.c.try_confirm_dkg(&1, &k.g[0]).unwrap_err(), err(Error::ComplaintOpen));
    assert_eq!(k.c.try_resolve_complaint(&1, &2, &1).unwrap_err(), err(Error::AnswerWindowOpen));
    // Only the accused answers, and only an open complaint.
    let right = scalar32(&k.e, &k.fshare(1, 2));
    assert_eq!(k.c.try_answer_complaint(&1, &k.g[2], &2, &right).unwrap_err(), err(Error::NoComplaint));
    assert_eq!(k.c.try_answer_complaint(&1, &k.g[0], &3, &right).unwrap_err(), err(Error::NoComplaint));

    // The dealer reveals f_1(2); it matches A_10 + 2*A_11: the complainer uses it and nobody is blamed.
    k.c.answer_complaint(&1, &k.g[0], &2, &right);
    assert!(k.topics_seen().contains(&"dkg_blame".into()));
    let st = k.c.dkg_status(&1);
    let cp = st.complaints.get(0).unwrap();
    assert_eq!((cp.by, cp.against, cp.outcome), (2, 1, ComplaintOutcome::ShareRevealed));
    assert_eq!(cp.share, Some(right.clone()), "the revealed share is public");
    assert_eq!(st.disqualified.len(), 0);
    assert_eq!(k.c.try_answer_complaint(&1, &k.g[0], &2, &right).unwrap_err(), err(Error::NoComplaint), "decided once");
    assert_eq!(k.c.try_complain(&1, &k.g[1], &1).unwrap_err(), err(Error::AlreadyComplained), "no second round of the same complaint");

    // Every dealer stays in the key.
    for j in 0..3 {
        k.c.confirm_dkg(&1, &k.g[j]);
    }
    assert_eq!(k.c.group_key().key, mul_h(&k.e, &k.group_secret()));
    assert_eq!(k.reg.get_key(&0), k.c.group_key().key);
}

#[test]
fn a_bad_share_blames_the_dealer_whose_commitments_leave_the_key() {
    let k = Kit::new();
    k.post_round1(1);
    k.post_round2(1);
    k.c.complain(&1, &k.g[1], &1);
    // The dealer reveals something that is not f_1(2).
    let wrong = scalar32(&k.e, &(k.fshare(1, 2) + 1u32));
    k.c.answer_complaint(&1, &k.g[0], &2, &wrong);
    let st = k.c.dkg_status(&1);
    assert_eq!(st.complaints.get(0).unwrap().outcome, ComplaintOutcome::DealerFault);
    assert_eq!(st.disqualified, Vec::from_array(&k.e, [1u32]));
    assert_eq!(k.c.epoch(), 1, "two dealers remain: the epoch goes on");
    // Only the qualified guardians must confirm: the disqualified dealer may stay silent.
    k.c.confirm_dkg(&1, &k.g[1]);
    assert_eq!(k.c.dkg_status(&1).phase, DkgPhase::Collecting);
    k.c.confirm_dkg(&1, &k.g[2]);
    assert_eq!(k.c.dkg_status(&1).phase, DkgPhase::Confirmed);
    // K and K_i come from dealers 2 and 3 only; dealer 1 still holds a share of that key.
    let e = &k.e;
    let qual = |i: u32| k.fshare(2, i) + k.fshare(3, i);
    let gk = k.c.group_key();
    let (a20, _, _) = k.dealing(1, 2);
    let (a30, _, _) = k.dealing(1, 3);
    assert_eq!(gk.key, add(e, &a20, &a30));
    for i in 1..=3u32 {
        assert_eq!(gk.verification.get(i - 1).unwrap(), mul_h(e, &qual(i)), "K_{i} over the qualified dealers");
    }
    assert_eq!(k.reg.get_key(&0), gk.key);
}

#[test]
fn a_dealer_that_does_not_answer_is_blamed_after_the_window_and_a_non_canonical_share_counts_as_wrong() {
    let k = Kit::new();
    k.post_round1(1);
    k.post_round2(1);
    k.c.complain(&1, &k.g[2], &2);
    k.advance(DKG_ANSWER_WINDOW);
    assert_eq!(k.c.try_resolve_complaint(&1, &3, &2).unwrap_err(), err(Error::AnswerWindowOpen));
    k.advance(1);
    assert_eq!(k.c.try_resolve_complaint(&1, &3, &1).unwrap_err(), err(Error::NoComplaint));
    k.c.resolve_complaint(&1, &3, &2);
    let st = k.c.dkg_status(&1);
    let cp = st.complaints.get(0).unwrap();
    assert_eq!((cp.outcome, cp.share), (ComplaintOutcome::DealerFault, None));
    assert_eq!(st.disqualified, Vec::from_array(&k.e, [2u32]));

    // A second complaint (another pair) answered with a share >= n is the dealer's fault.
    k.c.complain(&1, &k.g[0], &3);
    let big = BytesN::from_array(&k.e, &[0xff; 32]);
    k.c.answer_complaint(&1, &k.g[2], &1, &big);
    // Two dealers at fault leave fewer than two: this epoch fails and the next starts.
    assert!(k.topics_seen().contains(&"dkg_failed".into()));
    let st = k.c.dkg_status(&1);
    assert_eq!(st.complaints.get(1).unwrap().outcome, ComplaintOutcome::DealerFault);
    assert_eq!(st.phase, DkgPhase::Failed);
    assert_eq!(k.c.epoch(), 2);
}

#[test]
fn a_disqualification_resets_earlier_confirmations() {
    let k = Kit::new();
    k.post_round1(1);
    k.post_round2(1);
    // Guardian 1 confirms over all three dealers; then 2 complains about dealer 3, who does not answer.
    k.c.confirm_dkg(&1, &k.g[0]);
    k.c.complain(&1, &k.g[1], &3);
    k.advance(DKG_ANSWER_WINDOW + 1);
    k.c.resolve_complaint(&1, &2, &3);
    let st = k.c.dkg_status(&1);
    assert_eq!(st.disqualified, Vec::from_array(&k.e, [3u32]));
    assert_eq!(st.confirmed.len(), 0, "a share computed over the old dealer set is void: confirm again");
    k.c.confirm_dkg(&1, &k.g[0]);
    k.c.confirm_dkg(&1, &k.g[1]);
    let gk = k.c.group_key();
    let (a10, _, _) = k.dealing(1, 1);
    let (a20, _, _) = k.dealing(1, 2);
    assert_eq!(gk.key, add(&k.e, &a10, &a20));
}

#[test]
fn complaints_are_bounded_one_per_pair_and_only_before_confirming() {
    let k = Kit::new();
    k.post_round1(1);
    k.post_round2(1);
    k.c.confirm_dkg(&1, &k.g[0]);
    assert_eq!(k.c.try_complain(&1, &k.g[0], &2).unwrap_err(), err(Error::AlreadyConfirmed), "a guardian that confirmed cannot complain");
    // At most six complaints exist in an epoch (one per ordered pair); each is decided once.
    k.c.complain(&1, &k.g[1], &3);
    k.c.complain(&1, &k.g[1], &1);
    assert_eq!(k.c.try_complain(&1, &k.g[1], &3).unwrap_err(), err(Error::AlreadyComplained));
    assert_eq!(k.c.dkg_status(&1).complaints.len(), 2);
    k.c.answer_complaint(&1, &k.g[2], &2, &scalar32(&k.e, &k.fshare(3, 2)));
    k.c.answer_complaint(&1, &k.g[0], &2, &scalar32(&k.e, &k.fshare(1, 2)));
    let st = k.c.dkg_status(&1);
    assert!(st.complaints.iter().all(|c| c.outcome == ComplaintOutcome::ShareRevealed));
    k.c.confirm_dkg(&1, &k.g[1]);
    k.c.confirm_dkg(&1, &k.g[2]);
    assert_eq!(k.c.group_key().key, mul_h(&k.e, &k.group_secret()));

    // Epoch 2 (after a failed epoch) takes fresh polynomials; a proof made for epoch 1 is refused there.
    let mut k2 = Kit::new();
    k2.post_round1(1);
    k2.post_round2(1);
    k2.c.complain(&1, &k2.g[0], &2);
    k2.c.complain(&1, &k2.g[0], &3);
    k2.advance(DKG_ANSWER_WINDOW + 1);
    k2.c.resolve_complaint(&1, &1, &2);
    k2.c.resolve_complaint(&1, &1, &3);
    assert_eq!(k2.c.epoch(), 2);
    assert_eq!(k2.c.try_post_dkg_shares(&1, &k2.g[0], &k2.shares_for(1)).unwrap_err(), err(Error::WrongEpoch));
    k2.coeffs = Kit::coefficients(2);
    let (a0, a1, _) = k2.dealing(2, 1);
    let (_, _, pok_epoch1) = k2.dealing(1, 1);
    assert_eq!(k2.c.try_post_dkg(&2, &k2.g[0], &a0, &a1, &pok_epoch1).unwrap_err(), err(Error::BadProof));
    k2.post_round1(2);
    k2.post_round2(2);
    for j in 0..3 {
        k2.c.confirm_dkg(&2, &k2.g[j]);
    }
    assert_eq!(k2.c.group_key().epoch, 2);
    assert_eq!(k2.reg.get_key(&0), mul_h(&k2.e, &k2.group_secret()));
}

#[test]
fn an_existing_registry_key_is_rotated() {
    let k = Kit::with(KitOptions { preexisting_key: true, ..KitOptions::default() });
    let before = k.reg.get_key(&0);
    let key = k.dkg();
    assert_ne!(before, key);
    assert_eq!(k.reg.get_key(&0), key);
    assert!(k.c.group_key().rotated);
}

#[test]
fn without_the_manager_role_the_key_waits_for_finalize_key() {
    let k = Kit::with(KitOptions { grant_manager: false, ..KitOptions::default() });
    k.post_round1(1);
    k.post_round2(1);
    k.c.confirm_dkg(&1, &k.g[0]);
    k.c.confirm_dkg(&1, &k.g[1]);
    // The third confirmation stands even though the registry refuses the write.
    k.c.confirm_dkg(&1, &k.g[2]);
    assert!(k.topics_seen().contains(&"key_pending".into()));
    let gk = k.c.group_key();
    assert!(!gk.in_registry);
    assert_eq!(k.c.dkg_status(&1).phase, DkgPhase::Confirmed);

    k.propose_authority();
    let sh = BytesN::from_array(&k.e, &[1; 32]);
    let notice = k.now() + DAY;
    assert_eq!(
        k.c.try_open_warrant(&k.authority, &sh, &sh, &envelope(&k.e, 10), &notice, &(k.now() + HOUR)).unwrap_err(),
        err(Error::KeyNotSet)
    );
    // Without the role, finalize_key surfaces the registry's own error.
    assert!(k.c.try_finalize_key(&1).is_err());
    k.reg.grant_role(&k.c.address, &Symbol::new(&k.e, "manager"), &k.admin);
    assert_eq!(k.c.finalize_key(&1), gk.key);
    assert!(k.topics_seen().contains(&"key_set".into()));
    assert!(k.c.group_key().in_registry);
    assert_eq!(k.reg.get_key(&0), gk.key);
    assert_eq!(k.c.try_finalize_key(&1).unwrap_err(), err(Error::KeyAlreadySet));
    assert_eq!(k.c.try_finalize_key(&2).unwrap_err(), err(Error::DkgIncomplete));
}
