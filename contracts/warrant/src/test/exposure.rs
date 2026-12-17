//! DKG: a share revealed in answer to a complaint is public. Guardian m holds
//! its own polynomial and the share f_j(m) of every dealer j; a revealed
//! f_j(i) with i != m is a second point of the line f_j, so m learns a_j0.
//! When that holds for every dealer in the key other than m, guardian m alone
//! holds k, and one compromised guardian opens every transfer under K.
//!
//! The first test is the case of the review of Dec 17: guardian 3 complains
//! against dealers 1 and 2, both reveal the right share, guardian 3 is then
//! disqualified, and k_3 = f_1(3) + f_2(3) is public. The contract must not
//! make such a key: the epoch fails and the next one starts.
//!
//! Only confirm_dkg and dkg_timeout make the key; answer_complaint and
//! resolve_complaint only decide complaints and disqualify. The tests
//! disqualify through answer_complaint, resolve_complaint and dkg_timeout,
//! and complete through confirm_dkg and dkg_timeout.

extern crate std;

use std::vec::Vec as StdVec;

use num_bigint::BigUint;
use soroban_sdk::{BytesN, Env, Vec};

use super::kit::*;
use crate::types::*;

fn scalar32(e: &Env, x: &BigUint) -> BytesN<32> {
    BytesN::from_array(e, &be32(x))
}

fn qualified(st: &DkgStatus) -> StdVec<u32> {
    (1..=3u32).filter(|j| !st.disqualified.contains(j)).collect()
}

fn revealed_value(c: &Complaint) -> BigUint {
    BigUint::from_bytes_be(&c.share.clone().unwrap().to_array())
}

/// f_j(i) revealed on chain in answer to i's complaint against j, if any (public state only).
fn revealed(st: &DkgStatus, i: u32, j: u32) -> Option<BigUint> {
    st.complaints.iter().find(|c| c.by == i && c.against == j && c.outcome == ComplaintOutcome::ShareRevealed).map(|c| revealed_value(&c))
}

/// k_d = sum of f_j(d) over the qualified dealers j, when every one of them is on chain (public state only).
fn public_share(k: &Kit, epoch: u32, d: u32) -> Option<BigUint> {
    let st = k.c.dkg_status(&epoch);
    qualified(&st).iter().try_fold(BigUint::from(0u32), |acc, &j| revealed(&st, d, j).map(|s| (acc + s) % n()))
}

/// K and K_1..K_3 over the qualified dealers, from the commitments on chain: the key the contract would make.
fn key_from_chain(k: &Kit, epoch: u32) -> (BytesN<64>, StdVec<BytesN<64>>) {
    let e = &k.e;
    let st = k.c.dkg_status(&epoch);
    let zero = BytesN::from_array(e, &[0u8; 64]);
    let mut key = zero.clone();
    let mut ki = std::vec![zero.clone(), zero.clone(), zero];
    for j in qualified(&st) {
        let d = k.c.dealing(&epoch, &j);
        key = add(e, &key, &d.a0);
        for (idx, slot) in ki.iter_mut().enumerate() {
            let at_i = add(e, &d.a0, &mul(e, &BigUint::from(idx as u32 + 1), &d.a1));
            *slot = add(e, slot, &at_i);
        }
    }
    (key, ki)
}

/// What guardian m computes alone: its own a_m0 and, for every other qualified dealer j, a_j0 on the
/// line through the share f_j(m) it received and a share f_j(i), i != m, revealed on chain.
fn alone(k: &Kit, epoch: u32, m: u32) -> Option<BigUint> {
    let st = k.c.dkg_status(&epoch);
    let q = n();
    let mut sum = BigUint::from(0u32);
    for j in qualified(&st) {
        let a0 = if j == m {
            k.coeffs[m as usize - 1].0.clone()
        } else {
            let c = st.complaints.iter().find(|c| c.against == j && c.by != m && c.outcome == ComplaintOutcome::ShareRevealed)?;
            let (fi, fm) = (revealed_value(&c), k.fshare(j, m));
            let (i, mm) = (BigUint::from(c.by), BigUint::from(m));
            // f(0) = (i*f(m) - m*f(i)) / (i - m)
            let num = (&i * &fm + &q - (&mm * &fi) % &q) % &q;
            let den = (&i + &q - &mm) % &q;
            num * den.modpow(&(&q - 2u32), &q) % &q
        };
        sum = (sum + a0) % &q;
    }
    Some(sum)
}

/// The contract did not make the key of `epoch`: the epoch failed and the next one started. If it made
/// one, the panic names the guardians that compute its k alone.
fn assert_refused(k: &Kit, epoch: u32) {
    let seen = k.topics_seen();
    if let Ok(Ok(gk)) = k.c.try_group_key() {
        let lone: StdVec<u32> = (1..=3u32).filter(|&m| alone(k, epoch, m).map(|s| mul_h(&k.e, &s)) == Some(gk.key.clone())).collect();
        panic!(
            "the contract made the key of epoch {} (in the registry: {}), and guardian(s) {lone:?} compute its k alone from their own secrets and the shares revealed on chain",
            gk.epoch, gk.in_registry
        );
    }
    assert!(seen.contains(&"dkg_failed".into()), "{seen:?}");
    assert_eq!(k.c.dkg_status(&epoch).phase, DkgPhase::Failed);
    assert_eq!(k.c.epoch(), epoch + 1, "the next epoch starts");
    assert_eq!(k.c.try_group_key().unwrap_err(), err(Error::KeyNotSet));
}

/// Guardian 3 complains against dealers 1 and 2; both answer with the right share.
fn reveal_to_3(k: &Kit) {
    k.c.complain(&1, &k.g[2], &1);
    k.c.complain(&1, &k.g[2], &2);
    k.c.answer_complaint(&1, &k.g[0], &3, &scalar32(&k.e, &k.fshare(1, 3)));
    k.c.answer_complaint(&1, &k.g[1], &3, &scalar32(&k.e, &k.fshare(2, 3)));
}

/// Guardian 1 complains against dealer 3 (an unreadable box), and guardian 3 answers with a wrong share.
fn disqualify_3_by_a_wrong_answer(k: &Kit) {
    k.c.complain(&1, &k.g[0], &3);
    k.c.answer_complaint(&1, &k.g[2], &1, &scalar32(&k.e, &((k.fshare(3, 1) + 1u32) % n())));
    assert_eq!(k.c.dkg_status(&1).disqualified, Vec::from_array(&k.e, [3u32]));
}

#[test]
fn a_disqualified_guardian_whose_share_every_dealer_revealed_gets_no_key_made() {
    let mut k = Kit::new();
    let e = k.e.clone();
    k.post_round1(1);
    k.post_round2(1);
    reveal_to_3(&k);
    disqualify_3_by_a_wrong_answer(&k);

    // Public state alone gives k_3 = f_1(3) + f_2(3), and k_3*H is K_3 of the key over dealers 1 and 2.
    let (key, ki) = key_from_chain(&k, 1);
    let k3 = public_share(&k, 1, 3).expect("f_1(3) and f_2(3) are both on chain");
    assert_eq!(mul_h(&e, &k3), ki[2], "k_3*H = K_3: guardian 3's share is public");
    // Guardian 1 alone: its own k_1 and the public k_3, with Lagrange on {1, 3}, give k.
    let k1 = (k.fshare(1, 1) + k.fshare(2, 1)) % n();
    assert_eq!(mul_h(&e, &k1), ki[0]);
    let rebuilt = (Kit::lagrange(1, 3) * &k1 + Kit::lagrange(3, 1) * &k3) % n();
    assert_eq!(mul_h(&e, &rebuilt), key, "guardian 1 alone computes the k of that key");
    assert_eq!(alone(&k, 1, 2).map(|s| mul_h(&e, &s)), Some(key.clone()), "and so does guardian 2");

    k.c.confirm_dkg(&1, &k.g[0]);
    assert_eq!(k.c.dkg_status(&1).phase, DkgPhase::Collecting);
    k.c.confirm_dkg(&1, &k.g[1]);
    assert_refused(&k, 1);

    // The next epoch takes fresh polynomials and, without that pattern, makes its key.
    k.coeffs = Kit::coefficients(2);
    k.post_round1(2);
    k.post_round2(2);
    for j in 0..3 {
        k.c.confirm_dkg(&2, &k.g[j]);
    }
    assert_eq!(k.c.group_key().epoch, 2);
    assert_eq!(k.reg.get_key(&0), mul_h(&e, &k.group_secret()));
}

#[test]
fn the_same_when_the_guardian_is_disqualified_for_not_answering() {
    let k = Kit::new();
    k.post_round1(1);
    k.post_round2(1);
    reveal_to_3(&k);
    k.c.complain(&1, &k.g[1], &3);
    k.advance(DKG_ANSWER_WINDOW + 1);
    k.c.resolve_complaint(&1, &2, &3);
    let st = k.c.dkg_status(&1);
    assert_eq!(st.disqualified, Vec::from_array(&k.e, [3u32]));
    assert_eq!(st.phase, DkgPhase::Collecting, "resolve_complaint does not make the key");
    assert!(public_share(&k, 1, 3).is_some());
    k.c.confirm_dkg(&1, &k.g[0]);
    k.c.confirm_dkg(&1, &k.g[1]);
    assert_refused(&k, 1);
}

#[test]
fn the_same_when_the_guardian_is_disqualified_by_dkg_timeout() {
    let k = Kit::new();
    k.post_round1(1);
    // Dealers 1 and 2 send their shares; guardian 3 complains against both and never sends its own.
    k.c.post_dkg_shares(&1, &k.g[0], &k.shares_for(1));
    k.c.post_dkg_shares(&1, &k.g[1], &k.shares_for(2));
    reveal_to_3(&k);
    k.advance(DKG_STEP_WINDOW + 1);
    assert_eq!(k.c.dkg_timeout(&1), Vec::from_array(&k.e, [3u32]));
    assert_eq!(k.c.dkg_status(&1).phase, DkgPhase::Collecting);
    assert!(public_share(&k, 1, 3).is_some());
    k.c.confirm_dkg(&1, &k.g[0]);
    k.c.confirm_dkg(&1, &k.g[1]);
    assert_refused(&k, 1);
}

#[test]
fn dkg_timeout_does_not_make_such_a_key_either() {
    let k = Kit::new();
    k.post_round1(1);
    k.post_round2(1);
    reveal_to_3(&k);
    disqualify_3_by_a_wrong_answer(&k);
    // Guardian 1 and the disqualified guardian 3 confirm, guardian 2 stays silent, and a day later anyone calls dkg_timeout.
    k.c.confirm_dkg(&1, &k.g[0]);
    k.c.confirm_dkg(&1, &k.g[2]);
    assert_eq!(k.c.dkg_status(&1).phase, DkgPhase::Collecting);
    k.advance(DKG_STEP_WINDOW + 1);
    assert_eq!(k.c.dkg_timeout(&1).len(), 0, "two confirmations: dkg_timeout would make the key");
    assert_refused(&k, 1);
}

#[test]
fn one_revealed_share_of_a_disqualified_guardian_lets_the_other_dealer_open_alone() {
    let k = Kit::new();
    let e = &k.e;
    k.post_round1(1);
    k.post_round2(1);
    // Guardian 3 complains against dealer 1 only, then does not answer guardian 2's complaint.
    k.c.complain(&1, &k.g[2], &1);
    k.c.answer_complaint(&1, &k.g[0], &3, &scalar32(e, &k.fshare(1, 3)));
    k.c.complain(&1, &k.g[1], &3);
    k.advance(DKG_ANSWER_WINDOW + 1);
    k.c.resolve_complaint(&1, &2, &3);
    // f_2(3) is not on chain, so k_3 is not public; but guardian 2 knows f_2(3) itself, so with the
    // public f_1(3) it holds k_3, and k.
    assert!(public_share(&k, 1, 3).is_none());
    let (key, _) = key_from_chain(&k, 1);
    assert_eq!(alone(&k, 1, 2).map(|s| mul_h(e, &s)), Some(key));
    assert_eq!(alone(&k, 1, 1), None);
    k.c.confirm_dkg(&1, &k.g[0]);
    k.c.confirm_dkg(&1, &k.g[1]);
    assert_refused(&k, 1);
}

/// Guardians 2 and 3 complain against each other; both answer with the right share. Nobody is at fault.
fn mutual_2_3(k: &Kit) {
    k.c.complain(&1, &k.g[1], &3);
    k.c.complain(&1, &k.g[2], &2);
    k.c.answer_complaint(&1, &k.g[2], &2, &scalar32(&k.e, &k.fshare(3, 2)));
    k.c.answer_complaint(&1, &k.g[1], &3, &scalar32(&k.e, &k.fshare(2, 3)));
    assert_eq!(k.c.dkg_status(&1).disqualified.len(), 0);
    // Guardian 1 rebuilds f_2 from f_2(1) and the public f_2(3), and f_3 from f_3(1) and the public f_3(2).
    assert_eq!(alone(k, 1, 1).map(|s| mul_h(&k.e, &s)), Some(mul_h(&k.e, &k.group_secret())));
}

#[test]
fn two_guardians_that_complained_against_each_other_leave_the_key_to_the_third() {
    let k = Kit::new();
    k.post_round1(1);
    k.post_round2(1);
    mutual_2_3(&k);
    for j in 0..3 {
        k.c.confirm_dkg(&1, &k.g[j]);
    }
    assert_refused(&k, 1);
}

#[test]
fn the_same_through_dkg_timeout() {
    let k = Kit::new();
    k.post_round1(1);
    k.post_round2(1);
    mutual_2_3(&k);
    k.c.confirm_dkg(&1, &k.g[0]);
    k.c.confirm_dkg(&1, &k.g[1]);
    k.advance(DKG_STEP_WINDOW + 1);
    assert_eq!(k.c.dkg_timeout(&1).len(), 0);
    assert_refused(&k, 1);
}

#[test]
fn an_answered_complaint_whose_complainer_stays_qualified_still_makes_the_key() {
    // By confirm_dkg: f_1(3) is public, but guardian 3 stays a dealer, and k_3 also holds f_3(3), which nobody revealed.
    let k = Kit::new();
    k.post_round1(1);
    k.post_round2(1);
    k.c.complain(&1, &k.g[2], &1);
    k.c.answer_complaint(&1, &k.g[0], &3, &scalar32(&k.e, &k.fshare(1, 3)));
    for m in 1..=3 {
        assert_eq!(alone(&k, 1, m), None, "guardian {m}");
    }
    for j in 0..3 {
        k.c.confirm_dkg(&1, &k.g[j]);
    }
    let gk = k.c.group_key();
    assert_eq!(k.c.dkg_status(&1).phase, DkgPhase::Confirmed);
    assert_eq!(gk.key, mul_h(&k.e, &k.group_secret()));
    assert_eq!(k.reg.get_key(&0), gk.key);

    // By dkg_timeout: guardian 2's complaint against dealer 1 is answered, guardian 3 never confirms.
    let k = Kit::new();
    k.post_round1(1);
    k.post_round2(1);
    k.c.complain(&1, &k.g[1], &1);
    k.c.answer_complaint(&1, &k.g[0], &2, &scalar32(&k.e, &k.fshare(1, 2)));
    k.c.confirm_dkg(&1, &k.g[0]);
    k.c.confirm_dkg(&1, &k.g[1]);
    k.advance(DKG_STEP_WINDOW + 1);
    assert_eq!(k.c.dkg_timeout(&1).len(), 0);
    assert_eq!(k.c.dkg_status(&1).phase, DkgPhase::Confirmed);
    assert_eq!(k.c.group_key().key, mul_h(&k.e, &k.group_secret()));

    // Guardian 3 complains against both dealers and both reveal, but guardian 3 stays a dealer (the first test
    // without the disqualification): k_3 also holds f_3(3), which nobody revealed.
    let k = Kit::new();
    k.post_round1(1);
    k.post_round2(1);
    reveal_to_3(&k);
    for m in 1..=3 {
        assert_eq!(alone(&k, 1, m), None, "guardian {m}");
    }
    for j in 0..3 {
        k.c.confirm_dkg(&1, &k.g[j]);
    }
    assert_eq!(k.c.group_key().key, mul_h(&k.e, &k.group_secret()));

    // A disqualified dealer whose own share nobody revealed: the key over the two others is made.
    let k = Kit::new();
    k.post_round1(1);
    k.post_round2(1);
    k.c.complain(&1, &k.g[0], &2);
    k.c.answer_complaint(&1, &k.g[1], &1, &scalar32(&k.e, &k.fshare(2, 1)));
    disqualify_3_by_a_wrong_answer(&k);
    for m in 1..=3 {
        assert_eq!(alone(&k, 1, m), None, "guardian {m}");
    }
    k.c.confirm_dkg(&1, &k.g[0]);
    k.c.confirm_dkg(&1, &k.g[1]);
    assert_eq!(k.c.dkg_status(&1).phase, DkgPhase::Confirmed);
    assert_eq!(k.c.group_key().key, key_from_chain(&k, 1).0);
}
