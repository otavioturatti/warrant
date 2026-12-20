//! Generations of shares: redistribution to a new set of guardians (or the
//! same ones) with the same group key K, the checks on b0 and on the dealer
//! set, the timeout, the WarrantsPending rule, and warrants bound to the
//! generation they were opened in.

extern crate std;

use std::format;
use std::vec::Vec as StdVec;

use num_bigint::BigUint;
use soroban_sdk::testutils::Address as _;
use soroban_sdk::{Address, Bytes, BytesN, Vec};

use super::kit::*;
use crate::proofs::RESHARE_POK_DOMAIN;
use crate::reshare;
use crate::types::*;

fn modn(x: BigUint) -> BigUint {
    x % n()
}

fn inv(x: &BigUint) -> BigUint {
    x.modpow(&(n() - BigUint::from(2u32)), &n())
}

/// lambda_j^D at 0 for the dealer set `d`, mod n (test-only, with num-bigint).
fn lambda(j: u32, d: &[u32]) -> BigUint {
    let mut num = BigUint::from(1u32);
    let mut den = BigUint::from(1u32);
    for &m in d {
        if m == j {
            continue;
        }
        num = modn(num * BigUint::from(m));
        den = modn(den * ((BigUint::from(m) + n() - BigUint::from(j)) % n()));
    }
    modn(num * inv(&den))
}

/// A redistribution under test: the new guardians and the test-only
/// polynomials s_j(x) = k_j + c_j*x of the old guardians (k_j from `shares`).
struct Re {
    new: [Address; 3],
    cards: Vec<GuardianCard>,
    /// k_j of the generation being redistributed, j = 1..3.
    shares: [BigUint; 3],
    label: &'static str,
}

impl Re {
    fn c(&self, j: u32) -> BigUint {
        sc(&format!("{} reshare c {j}", self.label))
    }

    /// s_j(i) = k_j + c_j * i.
    fn sub(&self, j: u32, i: u32) -> BigUint {
        modn(&self.shares[j as usize - 1] + self.c(j) * BigUint::from(i))
    }

    fn dealing(&self, k: &Kit, j: u32) -> (BytesN<64>, BytesN<64>, Vec<EncryptedShare>) {
        let e = &k.e;
        let mut boxes = Vec::new(e);
        for i in 1..=3u32 {
            boxes.push_back(EncryptedShare { to: i, ciphertext: Bytes::from_array(e, &[(j * 16 + i) as u8; 92]) });
        }
        (mul_h(e, &self.shares[j as usize - 1]), mul_h(e, &self.c(j)), boxes)
    }

    fn deal(&self, k: &Kit, id: u32, dealer: &Address, j: u32) {
        let (b0, b1, boxes) = self.dealing(k, j);
        k.c.post_reshare_dealing(&id, dealer, &b0, &b1, &boxes);
    }

    /// k'_i = sum_{j in D} lambda_j^D s_j(i).
    fn new_share(&self, i: u32, d: &[u32]) -> BigUint {
        d.iter().fold(BigUint::from(0u32), |acc, &j| modn(acc + lambda(j, d) * self.sub(j, i)))
    }

    /// New guardian i's proof of possession of k'_i over D in redistribution `id`.
    fn pok(&self, k: &Kit, id: u32, i: u32, d: &[u32]) -> BytesN<48> {
        let ctx = k.reshare_pok_ctx(id, k.c.generation() + 1, i, &self.new[i as usize - 1]);
        prove_schnorr(&k.e, RESHARE_POK_DOMAIN, &ctx, &self.new_share(i, d), &sc(&format!("{} pok {id} {i}", self.label)))
    }

    /// New guardian i confirms over D (any order), with its proof of possession.
    fn confirm(&self, k: &Kit, id: u32, i: u32, d: &[u32]) {
        k.c.confirm_reshare(&id, &self.new[i as usize - 1], &Vec::from_slice(&k.e, d), &self.pok(k, id, i, d));
    }
}

/// A proof for confirmations refused before the proof is read.
fn no_pok(e: &soroban_sdk::Env) -> BytesN<48> {
    BytesN::from_array(e, &[0u8; 48])
}

fn card(e: &soroban_sdk::Env, a: &Address, x: u8) -> GuardianCard {
    GuardianCard { address: a.clone(), x25519: BytesN::from_array(e, &[x; 32]) }
}

/// Guardian 3 replaced by a new guardian (index 3), guardians 1 and 2 kept.
fn replace_third(k: &Kit, label: &'static str) -> Re {
    let e = &k.e;
    let g4 = Address::generate(e);
    let cards = Vec::from_array(e, [card(e, &k.g[0], 1), card(e, &k.g[1], 2), card(e, &g4, 40)]);
    Re { new: [k.g[0].clone(), k.g[1].clone(), g4], cards, shares: [k.share(1), k.share(2), k.share(3)], label }
}

/// Proposed by guardian 1, approved by guardian 2.
fn approved(k: &Kit, re: &Re) -> u32 {
    let id = k.c.propose_reshare(&k.g[0], &re.cards);
    k.c.vote_reshare(&k.g[1], &id, &k.cards_hash(id));
    id
}

/// Old guardians in `dealers` deal; the three new guardians confirm over them.
fn finish(k: &Kit, re: &Re, id: u32, dealers: &[u32]) {
    for &j in dealers {
        re.deal(k, id, &k.g[j as usize - 1], j);
    }
    for i in 1..=3u32 {
        re.confirm(k, id, i, dealers);
    }
}

/// Guardian `index` of the warrant's generation delivers a real bundle with `share`.
fn real_items(k: &Kit, id: u32, index: u32, share: &BigUint, events: &[u8]) -> Vec<DeliveryItem> {
    let e = &k.e;
    let mut v = Vec::new(e);
    for &n in events {
        let r = r_e(e, n);
        let ctx = k.delivery_ctx(id, &ev(e, n), &r);
        let (u, vv, proof) = prove_delivery(e, index, share, &r, &k.authority_key(), &ctx, &format!("reshare {id} {index} {n}"));
        v.push_back(DeliveryItem { event: ev(e, n), r_e: r, u, v: vv, proof });
    }
    v
}

fn deliver_as(k: &Kit, id: u32, signer: &Address, index: u32, items: &Vec<DeliveryItem>) {
    let bh = k.bundle_hash(id, index, items);
    k.c.deliver(&id, signer, &bh, &envelope(&k.e, 3000));
}

#[test]
fn a_reshare_replaces_a_guardian_and_the_new_set_opens_a_transfer_from_before() {
    let k = Kit::ready();
    let e = &k.e;
    let key = k.c.group_key().key;
    let registry_before = k.reg.get_key(&0);
    assert_eq!(k.c.generation(), 1);
    let first = k.c.generation_info(&1);
    assert_eq!(first.verification, k.c.group_key().verification);
    assert_eq!(first.reshare, None);

    let re = replace_third(&k, "replace");
    let id = k.c.propose_reshare(&k.g[0], &re.cards);
    assert_eq!(id, 1);
    assert!(k.topics_seen().contains(&"reshare_proposed".into()));
    assert_eq!(k.c.active_reshare().unwrap().phase, ResharePhase::Voting);
    k.c.vote_reshare(&k.g[1], &id, &k.cards_hash(id));
    assert!(k.topics_seen().contains(&"reshare_approved".into()));
    assert_eq!(k.c.reshare_state(&id).phase, ResharePhase::Dealing);
    re.deal(&k, id, &k.g[0], 1);
    assert!(k.topics_seen().contains(&"reshare_dealing".into()));
    re.deal(&k, id, &k.g[1], 2);
    let d = Vec::from_array(e, [1u32, 2]);
    re.confirm(&k, id, 1, &[1, 2]);
    re.confirm(&k, id, 3, &[1, 2]);
    assert_eq!(k.c.generation(), 1, "two confirmations are not enough");
    k.at(k.now() + 10);
    re.confirm(&k, id, 2, &[1, 2]);
    let seen = k.topics_seen();
    assert!(seen.contains(&"reshare_completed".into()), "{seen:?}");
    assert!(!seen.contains(&"key_set".into()), "the registry is not written");

    // Same K, same registry key; new K_i for the new shares.
    assert_eq!(k.c.generation(), 2);
    let gk = k.c.group_key();
    assert_eq!(gk.key, key);
    assert_eq!(k.reg.get_key(&0), registry_before);
    for i in 1..=3u32 {
        assert_eq!(gk.verification.get(i - 1).unwrap(), mul_h(e, &re.new_share(i, &[1, 2])), "K'_{i} = k'_i*H");
        assert_ne!(gk.verification.get(i - 1).unwrap(), first.verification.get(i - 1).unwrap(), "every share changed");
    }
    let gs = k.c.guardians();
    for (i, g) in re.new.iter().enumerate() {
        assert_eq!(&gs.get(i as u32).unwrap().address, g);
    }
    let second = k.c.generation_info(&2);
    assert_eq!(second.reshare, Some(id));
    assert_eq!(second.dealers, d);
    assert_eq!(k.c.generation_info(&1).ended_at, Some(k.now()));
    assert_eq!(k.c.generation_info(&1).guardians.get(2).unwrap().address, k.g[2]);
    assert_eq!(k.c.departed_at(&k.g[2]), Some(k.now()));
    assert_eq!(k.c.departed_at(&k.g[0]), None);
    assert_eq!(k.c.departed_at(&re.new[2]), None);
    assert_eq!(k.c.active_reshare(), None);
    assert_eq!(k.c.reshare_state(&id).phase, ResharePhase::Completed);
    // The old guardian 3 is no guardian any more.
    assert_eq!(k.c.try_approve_authority(&k.g[2], &k.authority).unwrap_err(), err(Error::NotGuardian));

    // A transfer encrypted to K before the change (event 7, R_e = r*H) is opened by
    // new guardians 1 and 3 (the new guardian): their proofs check on chain against
    // K'_1 and K'_3, and their partials combine to k*R_e, the transfer's ECDH secret.
    let wid = k.open(&[7], DAY, HOUR);
    assert_eq!(k.c.warrant(&wid).generation, 2);
    k.c.approve(&wid, &re.new[0]);
    k.c.approve(&wid, &re.new[2]);
    let s1 = re.new_share(1, &[1, 2]);
    let s3 = re.new_share(3, &[1, 2]);
    let i1 = real_items(&k, wid, 1, &s1, &[7]);
    let i3 = real_items(&k, wid, 3, &s3, &[7]);
    deliver_as(&k, wid, &re.new[0], 1, &i1);
    deliver_as(&k, wid, &re.new[2], 3, &i3);
    k.advance(DAY);
    k.reveal(wid, &[7]);
    k.c.publish_delivery(&wid, &1, &i1);
    k.c.publish_delivery(&wid, &3, &i3);
    assert!(k.c.challenge_item(&wid, &1, &0));
    assert!(k.c.challenge_item(&wid, &3, &0));
    let r = r_e(e, 7);
    let combined = add(e, &mul(e, &lambda(1, &[1, 3]), &mul(e, &s1, &r)), &mul(e, &lambda(3, &[1, 3]), &mul(e, &s3, &r)));
    assert_eq!(combined, mul(e, &k.group_secret(), &r), "the new set opens what was sealed to K before");
    assert_eq!(k.c.violations(&wid).len(), 0);
}

#[test]
fn a_proactive_refresh_keeps_the_cards_and_changes_every_share() {
    let k = Kit::ready();
    let e = &k.e;
    let key = k.c.group_key().key;
    let old = k.c.group_key().verification;
    let cards = Vec::from_array(e, [card(e, &k.g[0], 1), card(e, &k.g[1], 2), card(e, &k.g[2], 3)]);
    let re = Re { new: k.g.clone(), cards, shares: [k.share(1), k.share(2), k.share(3)], label: "refresh" };
    let id = approved(&k, &re);
    finish(&k, &re, id, &[1, 2, 3]);
    assert_eq!(k.c.generation(), 2);
    let gk = k.c.group_key();
    assert_eq!(gk.key, key);
    for i in 1..=3u32 {
        assert_eq!(gk.verification.get(i - 1).unwrap(), mul_h(e, &re.new_share(i, &[1, 2, 3])));
        assert_ne!(gk.verification.get(i - 1).unwrap(), old.get(i - 1).unwrap());
    }
    for g in k.g.iter() {
        assert_eq!(k.c.departed_at(g), None, "nobody left");
    }
    // Refreshed again over {1, 3} (lambda = 3/2 and -1/2: the set with a halving), then over {2, 3}.
    let mut shares = [1u32, 2, 3].map(|i| re.new_share(i, &[1, 2, 3]));
    for (label, d) in [("refresh 13", [1u32, 3]), ("refresh 23", [2, 3])] {
        let next = Re { new: k.g.clone(), cards: re.cards.clone(), shares: shares.clone(), label };
        let id = approved(&k, &next);
        finish(&k, &next, id, &d);
        let gk = k.c.group_key();
        assert_eq!(gk.key, key);
        for i in 1..=3u32 {
            assert_eq!(gk.verification.get(i - 1).unwrap(), mul_h(e, &next.new_share(i, &d)), "{label}: K'_{i}");
        }
        shares = [1u32, 2, 3].map(|i| next.new_share(i, &d));
    }
    assert_eq!(k.c.generation(), 4);
    assert_eq!(k.c.generation_info(&3).dealers, Vec::from_array(e, [1u32, 3]));
}

#[test]
fn the_halving_dealer_set_matches_lagrange() {
    let k = Kit::ready();
    let e = &k.e;
    let key = k.c.group_key().key;
    let re = replace_third(&k, "halving");
    let id = approved(&k, &re);
    re.deal(&k, id, &k.g[0], 1);
    re.deal(&k, id, &k.g[2], 3);
    re.deal(&k, id, &k.g[1], 2);
    for i in 1..=3u32 {
        re.confirm(&k, id, i, &[3, 1]);
    }
    assert_eq!(k.c.generation_info(&2).dealers, Vec::from_array(e, [1u32, 3]), "D is stored sorted");
    let gk = k.c.group_key();
    assert_eq!(gk.key, key);
    for i in 1..=3u32 {
        assert_eq!(gk.verification.get(i - 1).unwrap(), mul_h(e, &re.new_share(i, &[1, 3])));
    }
    let two = BigUint::from(2u32);
    assert_eq!(modn(BigUint::from_bytes_be(&reshare::INV2_BE) * two), BigUint::from(1u32));
}

#[test]
fn a_dealer_whose_b0_is_not_its_k_j_is_refused() {
    let k = Kit::ready();
    let e = &k.e;
    let re = replace_third(&k, "bad b0");
    let id = approved(&k, &re);
    let (b0_1, b1, boxes) = re.dealing(&k, 1);
    let (b0_2, _, _) = re.dealing(&k, 2);
    // Guardian 1 posting guardian 2's K_2, or a constant term of its own choosing.
    assert_eq!(k.c.try_post_reshare_dealing(&id, &k.g[0], &b0_2, &b1, &boxes).unwrap_err(), err(Error::BadDealing));
    let chosen = mul_h(e, &sc("a constant term of the dealer's choosing"));
    assert_eq!(k.c.try_post_reshare_dealing(&id, &k.g[0], &chosen, &b1, &boxes).unwrap_err(), err(Error::BadDealing));
    // Invalid points.
    let off = BytesN::from_array(e, &[1u8; 64]);
    let identity = BytesN::from_array(e, &[0u8; 64]);
    assert_eq!(k.c.try_post_reshare_dealing(&id, &k.g[0], &b0_1, &off, &boxes).unwrap_err(), err(Error::InvalidPoint));
    assert_eq!(k.c.try_post_reshare_dealing(&id, &k.g[0], &identity, &b1, &boxes).unwrap_err(), err(Error::InvalidPoint));
    // One box per new guardian, no more, no fewer, no empty one.
    let mut two = boxes.clone();
    two.pop_back();
    assert_eq!(k.c.try_post_reshare_dealing(&id, &k.g[0], &b0_1, &b1, &two).unwrap_err(), err(Error::BadShares));
    let mut dup = two.clone();
    dup.push_back(boxes.get(0).unwrap());
    assert_eq!(k.c.try_post_reshare_dealing(&id, &k.g[0], &b0_1, &b1, &dup).unwrap_err(), err(Error::BadShares));
    let mut empty = two.clone();
    empty.push_back(EncryptedShare { to: 3, ciphertext: Bytes::new(e) });
    assert_eq!(k.c.try_post_reshare_dealing(&id, &k.g[0], &b0_1, &b1, &empty).unwrap_err(), err(Error::BadShares));
    // The right one is accepted, once.
    k.c.post_reshare_dealing(&id, &k.g[0], &b0_1, &b1, &boxes);
    assert_eq!(k.c.try_post_reshare_dealing(&id, &k.g[0], &b0_1, &b1, &boxes).unwrap_err(), err(Error::AlreadyPosted));
    assert_eq!(k.c.reshare_dealing(&id, &1).b0, k.c.group_key().verification.get(0).unwrap());
    assert_eq!(k.c.try_reshare_dealing(&id, &2).unwrap_err(), err(Error::NotPosted));
    // Strangers do not deal.
    assert_eq!(k.c.try_post_reshare_dealing(&id, &k.stranger, &b0_1, &b1, &boxes).unwrap_err(), err(Error::NotGuardian));
}

#[test]
fn confirmations_must_name_the_same_dealer_set() {
    let k = Kit::ready();
    let e = &k.e;
    let re = replace_third(&k, "dealer set");
    let id = approved(&k, &re);
    re.deal(&k, id, &k.g[0], 1);
    re.deal(&k, id, &k.g[1], 2);
    let set = |xs: &[u32]| Vec::from_slice(e, xs);
    // Too few dealers, a dealer without a dealing, a dealer twice, an index out of range.
    for bad in [set(&[1]), set(&[1, 3]), set(&[1, 1]), set(&[0, 1, 2]), set(&[1, 2, 4])] {
        assert_eq!(k.c.try_confirm_reshare(&id, &re.new[0], &bad, &no_pok(e)).unwrap_err(), err(Error::BadDealerSet), "{bad:?}");
    }
    re.confirm(&k, id, 1, &[2, 1]);
    assert!(k.topics_seen().contains(&"reshare_confirmed".into()));
    assert_eq!(k.c.reshare_state(&id).dealers, set(&[1, 2]), "the first confirmation fixes D");
    // Guardian 3 deals late; a confirmation over {1, 2, 3} no longer matches D.
    re.deal(&k, id, &k.g[2], 3);
    assert_eq!(k.c.try_confirm_reshare(&id, &re.new[1], &set(&[1, 2, 3]), &no_pok(e)).unwrap_err(), err(Error::BadDealerSet));
    assert_eq!(k.c.try_confirm_reshare(&id, &re.new[1], &set(&[1, 3]), &no_pok(e)).unwrap_err(), err(Error::BadDealerSet));
    assert_eq!(k.c.try_confirm_reshare(&id, &re.new[0], &set(&[1, 2]), &no_pok(e)).unwrap_err(), err(Error::AlreadyConfirmed));
    assert_eq!(
        k.c.try_confirm_reshare(&id, &k.g[2], &set(&[1, 2]), &no_pok(e)).unwrap_err(),
        err(Error::NotNewGuardian),
        "the old guardian 3 is not in the new set"
    );
    re.confirm(&k, id, 2, &[1, 2]);
    re.confirm(&k, id, 3, &[1, 2]);
    assert_eq!(k.c.generation(), 2);
    assert_eq!(k.c.try_confirm_reshare(&id, &re.new[2], &set(&[1, 2]), &no_pok(e)).unwrap_err(), err(Error::ReshareClosed));
}

#[test]
fn a_stalled_reshare_times_out_and_the_old_generation_keeps_working() {
    let k = Kit::ready();
    let e = &k.e;
    let old = k.c.group_key().verification;
    let re = replace_third(&k, "stall");
    let id = approved(&k, &re);
    re.deal(&k, id, &k.g[0], 1);
    // New warrants wait while a redistribution is in progress.
    let sh = BytesN::from_array(e, &[3u8; 32]);
    assert_eq!(
        k.c.try_open_warrant(&k.authority, &sh, &sh, &envelope(e, 10), &(k.now() + DAY), &(k.now() + HOUR)).unwrap_err(),
        err(Error::ReshareActive)
    );
    assert_eq!(k.c.try_propose_reshare(&k.g[1], &re.cards).unwrap_err(), err(Error::ReshareActive));
    k.advance(DKG_STEP_WINDOW);
    assert_eq!(k.c.try_reshare_timeout(&id).unwrap_err(), err(Error::ReshareWindowOpen));
    k.advance(1);
    k.c.reshare_timeout(&id);
    assert!(k.topics_seen().contains(&"reshare_cancelled".into()));
    assert_eq!(k.c.reshare_state(&id).phase, ResharePhase::Cancelled);
    assert_eq!(k.c.active_reshare(), None);
    assert_eq!(k.c.try_reshare_timeout(&id).unwrap_err(), err(Error::ReshareClosed));
    assert_eq!(
        k.c.try_post_reshare_dealing(&id, &k.g[1], &old.get(1).unwrap(), &old.get(0).unwrap(), &re.dealing(&k, 2).2).unwrap_err(),
        err(Error::ReshareClosed)
    );
    assert_eq!(k.c.generation(), 1);
    assert_eq!(k.c.group_key().verification, old);
    assert_eq!(k.c.guardians().get(2).unwrap().address, k.g[2]);
    assert_eq!(k.c.departed_at(&k.g[2]), None);

    // The old shares still open: guardians 1 and 3 deliver proofs that check against K_1 and K_3.
    let wid = k.open(&[5], DAY, HOUR);
    k.c.approve(&wid, &k.g[0]);
    k.c.approve(&wid, &k.g[2]);
    let i1 = real_items(&k, wid, 1, &k.share(1), &[5]);
    let i3 = real_items(&k, wid, 3, &k.share(3), &[5]);
    deliver_as(&k, wid, &k.g[0], 1, &i1);
    deliver_as(&k, wid, &k.g[2], 3, &i3);
    k.advance(DAY);
    k.reveal(wid, &[5]);
    k.c.publish_delivery(&wid, &1, &i1);
    k.c.publish_delivery(&wid, &3, &i3);
    assert!(k.c.challenge_item(&wid, &1, &0) && k.c.challenge_item(&wid, &3, &0));
    // And a new proposal can follow.
    assert_eq!(k.c.propose_reshare(&k.g[1], &re.cards), 2);
}

#[test]
fn only_approved_warrants_with_a_delivery_due_block_a_reshare() {
    let k = Kit::ready();
    let re = replace_third(&k, "pending");
    // Undecided: any account can open one, so it does not block (B-G3).
    let undecided = k.open(&[4], 3 * DAY, 3 * DAY);
    // Approved, one delivery still due.
    let a = k.open(&[1], DAY, HOUR);
    k.c.approve(&a, &k.g[0]);
    k.c.approve(&a, &k.g[1]);
    k.deliver(a, 1, &honest_items(&k.e, &[1], 1));
    assert_eq!(k.c.try_propose_reshare(&k.g[0], &re.cards).unwrap_err(), err(Error::WarrantsPending));
    k.deliver(a, 2, &honest_items(&k.e, &[1], 2));
    // Every approver delivered: no longer pending. A rejected one never is.
    let b = k.open(&[2], DAY, HOUR);
    k.c.reject(&b, &k.g[0]);
    k.c.reject(&b, &k.g[2]);
    // Approved with a delivery due, but past its expiry: no delivery can come any more.
    let c = k.open(&[3], DAY, HOUR);
    k.c.approve(&c, &k.g[0]);
    k.c.approve(&c, &k.g[2]);
    assert_eq!(k.c.try_propose_reshare(&k.g[0], &re.cards).unwrap_err(), err(Error::WarrantsPending));
    k.advance(HOUR + 1);
    let id = k.c.propose_reshare(&k.g[0], &re.cards);
    assert_eq!(k.c.reshare_state(&id).phase, ResharePhase::Voting);
    assert_eq!(k.c.warrant(&undecided).decision, Decision::Pending);
}

#[test]
fn an_approver_that_never_delivers_does_not_block_a_reshare_once_two_guardians_delivered() {
    let k = Kit::ready();
    let re = replace_third(&k, "late approver");
    // Guardian 2 approves first and never delivers; guardian 1 delivers.
    let w = k.open(&[1], DAY, HOUR);
    k.c.approve(&w, &k.g[1]);
    k.c.approve(&w, &k.g[0]);
    k.deliver(w, 1, &honest_items(&k.e, &[1], 1));
    assert_eq!(k.c.try_propose_reshare(&k.g[0], &re.cards).unwrap_err(), err(Error::WarrantsPending));
    // Guardian 3 joins: its delivery is due now.
    k.c.approve(&w, &k.g[2]);
    assert_eq!(k.c.try_propose_reshare(&k.g[0], &re.cards).unwrap_err(), err(Error::WarrantsPending));
    k.deliver(w, 3, &honest_items(&k.e, &[1], 3));
    // Two deliveries serve the warrant: guardian 2 holds nothing, and 1 and 3 can replace it.
    let id = k.c.propose_reshare(&k.g[0], &re.cards);
    k.c.vote_reshare(&k.g[2], &id, &k.cards_hash(id));
    assert_eq!(k.c.reshare_state(&id).phase, ResharePhase::Dealing);
}

#[test]
fn joining_a_warrant_that_no_longer_blocked_makes_it_block_again_until_the_delivery() {
    let k = Kit::ready();
    let re = replace_third(&k, "rejoin");
    // Warrant 1 suspends guardian 3 (an out-of-scope item); warrant 2, approved by 1 and 3, has only the delivery of 1.
    let w1 = k.open(&[1], DAY, HOUR);
    k.c.approve(&w1, &k.g[0]);
    k.c.approve(&w1, &k.g[2]);
    let bad = honest_items(&k.e, &[9], 3);
    k.deliver(w1, 3, &bad);
    let w2 = k.open(&[2], 2 * DAY, 2 * DAY);
    k.c.approve(&w2, &k.g[0]);
    k.c.approve(&w2, &k.g[2]);
    k.deliver(w2, 1, &honest_items(&k.e, &[2], 1));
    k.advance(DAY);
    k.reveal(w1, &[1]);
    k.c.publish_delivery(&w1, &3, &bad);
    assert!(k.c.guardians().get(2).unwrap().suspended);
    // Nothing is due from a guardian that may deliver, so nothing blocks; then guardian 2 joins warrant 2.
    k.c.approve(&w2, &k.g[1]);
    assert_eq!(k.c.try_propose_reshare(&k.g[0], &re.cards).unwrap_err(), err(Error::WarrantsPending), "guardian 2 owes its delivery");
    k.deliver(w2, 2, &honest_items(&k.e, &[2], 2));
    assert_eq!(k.c.status(&w2).state, WarrantState::Delivered);
    let id = k.c.propose_reshare(&k.g[0], &re.cards);
    assert_eq!(k.c.reshare_state(&id).phase, ResharePhase::Voting);
}

#[test]
fn a_confirmation_proves_possession_of_the_new_share() {
    let k = Kit::ready();
    let e = &k.e;
    let re = replace_third(&k, "possession");
    let id = approved(&k, &re);
    re.deal(&k, id, &k.g[0], 1);
    re.deal(&k, id, &k.g[1], 2);
    let d = Vec::from_array(e, [1u32, 2]);
    let next = k.c.generation() + 1;
    let nonce = sc("possession nonce");
    let prove = |x: &BigUint, generation: u32, rid: u32| {
        prove_schnorr(e, RESHARE_POK_DOMAIN, &k.reshare_pok_ctx(rid, generation, 1, &re.new[0]), x, &nonce)
    };
    let s1 = re.new_share(1, &[1, 2]);
    // No proof; the old share k_1; new guardian 2's share; another generation or
    // redistribution in the context; new guardian 2's own valid proof.
    let refused = [
        no_pok(e),
        prove(&k.share(1), next, id),
        prove(&re.new_share(2, &[1, 2]), next, id),
        prove(&s1, next + 1, id),
        prove(&s1, next, id + 1),
        re.pok(&k, id, 2, &[1, 2]),
    ];
    for (x, bad) in refused.iter().enumerate() {
        assert_eq!(k.c.try_confirm_reshare(&id, &re.new[0], &d, bad).unwrap_err(), err(Error::BadProof), "proof {x}");
    }
    assert_eq!(k.c.reshare_state(&id).dealers.len(), 0, "a refused confirmation fixes nothing");
    re.confirm(&k, id, 1, &[1, 2]);
    let st = k.c.reshare_state(&id);
    assert_eq!(st.dealers, d);
    for i in 1..=3u32 {
        assert_eq!(st.verification.get(i - 1).unwrap(), mul_h(e, &re.new_share(i, &[1, 2])), "K'_{i} fixed by the first confirmation");
    }
    re.confirm(&k, id, 2, &[1, 2]);
    assert_eq!(k.c.generation(), 1);
    re.confirm(&k, id, 3, &[1, 2]);
    assert_eq!(k.c.group_key().verification, st.verification);
}

#[test]
fn a_flat_redistribution_is_refused() {
    let k = Kit::ready();
    let e = &k.e;
    let re = replace_third(&k, "flat");
    let id = approved(&k, &re);
    re.deal(&k, id, &k.g[0], 1);
    // Dealer 2 posts b1_2 = 2*b1_1: over D = {1, 2}, B1 = 2*b1_1 - b1_2 is the point
    // at infinity, and every new share would be k itself.
    let (b0, _, boxes) = re.dealing(&k, 2);
    let b1 = mul_h(e, &modn(BigUint::from(2u32) * re.c(1)));
    k.c.post_reshare_dealing(&id, &k.g[1], &b0, &b1, &boxes);
    let d = Vec::from_array(e, [1u32, 2]);
    assert_eq!(k.c.try_confirm_reshare(&id, &re.new[0], &d, &re.pok(&k, id, 1, &[1, 2])).unwrap_err(), err(Error::KeyMismatch));
}

#[test]
fn nothing_stored_by_guardian_index_crosses_a_change_of_the_set() {
    let k = Kit::ready();
    let e = &k.e;
    // Before the proposal: an undecided warrant with old guardian 3's approval; an
    // approved and delivered warrant whose notice date is ahead; a pending authority.
    let u = k.open(&[4], 3 * DAY, 3 * DAY);
    k.c.approve(&u, &k.g[2]);
    let w = k.open(&[1], 10 * DAY, HOUR);
    k.c.approve(&w, &k.g[0]);
    k.c.approve(&w, &k.g[1]);
    k.deliver(w, 1, &honest_items(e, &[1], 1));
    k.deliver(w, 2, &honest_items(e, &[1], 2));
    let order = BytesN::from_array(e, &[0x0f; 32]);
    let later = k.c.warrant(&w).notice_at + DAY;
    let other = Address::generate(e);
    let pop = prove_schnorr(e, crate::proofs::AUTHORITY_POP_DOMAIN, &k.authority_ctx(&other), &k.auth_secret, &sc("pop nonce 3"));
    k.c.propose_authority(&other, &k.authority_key(), &pop, &BytesN::from_array(e, &[9; 32]), &BytesN::from_array(e, &[8; 32]));

    let re = replace_third(&k, "crossing");
    let id = approved(&k, &re);
    // Once approved: no warrant vote or refusal. An endorsement, an extension request
    // and an extension vote go through, each tied to generation 1.
    assert_eq!(k.c.try_approve(&u, &k.g[0]).unwrap_err(), err(Error::ReshareActive));
    assert_eq!(k.c.try_reject(&u, &k.g[1]).unwrap_err(), err(Error::ReshareActive));
    k.c.approve_authority(&k.g[0], &other);
    k.c.request_extension(&w, &later, &order);
    k.c.extend(&w, &k.g[0], &later, &order);
    finish(&k, &re, id, &[1, 2]);

    // After: the new guardian 3 holds the index of old guardian 3's approval, and the
    // warrant of generation 1 can no longer be decided by anyone.
    assert_eq!(k.c.try_approve(&u, &re.new[2]).unwrap_err(), err(Error::EarlierGeneration));
    assert_eq!(k.c.try_approve(&u, &k.g[0]).unwrap_err(), err(Error::EarlierGeneration));
    assert_eq!(k.c.try_reject(&u, &k.g[1]).unwrap_err(), err(Error::EarlierGeneration));
    assert_eq!(k.c.warrant(&u).decision, Decision::Pending);
    // The authority opens it again for the new set.
    let again = k.open(&[4], DAY, HOUR);
    k.c.approve(&again, &k.g[0]);
    k.c.approve(&again, &re.new[2]);
    assert_eq!(k.c.warrant(&again).decision, Decision::Approved);
    assert_eq!(k.c.warrant(&again).generation, 2);
    // The extension vote and the endorsement of generation 1 do not count for the new
    // set: the old vote is dropped, and guardian 1 votes and endorses again.
    k.c.extend(&w, &re.new[2], &later, &order);
    assert!(k.c.warrant(&w).notice_at < later);
    assert_eq!(k.c.extension_votes(&w).len(), 1);
    assert_eq!(k.c.extension_votes(&w).get(0).unwrap().generation, 2);
    k.c.extend(&w, &k.g[0], &later, &order);
    assert_eq!(k.c.warrant(&w).notice_at, later);
    // Its approvers are indices of generation 2, and the record says so.
    let x = k.c.extensions(&w).get(0).unwrap();
    assert_eq!((x.approvers, x.generation), (Vec::from_array(e, [1u32, 3]), 2));
    k.c.approve_authority(&re.new[2], &other);
    assert_eq!(k.c.authority(&other).state, AuthorityState::Pending);
    k.c.approve_authority(&k.g[0], &other);
    assert_eq!(k.c.authority(&other).state, AuthorityState::Active);
}

#[test]
fn a_suspended_guardian_that_leaves_and_comes_back_is_still_suspended() {
    let k = Kit::ready();
    let e = &k.e;
    // Guardian 3 delivers an out-of-scope item and is replaced before the trail is published.
    let w = k.open(&[1], DAY, HOUR);
    k.c.approve(&w, &k.g[0]);
    k.c.approve(&w, &k.g[2]);
    k.deliver(w, 1, &honest_items(e, &[1], 1));
    let bad = honest_items(e, &[9], 3);
    k.deliver(w, 3, &bad);
    let re = replace_third(&k, "leaves");
    let id = approved(&k, &re);
    finish(&k, &re, id, &[1, 2]);
    // Published in generation 2: guardian 3 has left, so no index is suspended, but its address is.
    k.advance(DAY);
    k.reveal(w, &[1]);
    k.c.publish_delivery(&w, &3, &bad);
    assert!(k.topics_seen().contains(&"guardian_suspended".into()), "the suspension of an address that left is an event too");
    assert_eq!(k.c.violations(&w).len(), 1);
    assert!(k.c.guardians().iter().all(|g| !g.suspended));
    // Generation 3 brings guardian 3 back in place of the new guardian: still suspended (B-G4).
    let cards = Vec::from_array(e, [card(e, &k.g[0], 1), card(e, &k.g[1], 2), card(e, &k.g[2], 3)]);
    let back = Re { new: k.g.clone(), cards, shares: [1u32, 2, 3].map(|i| re.new_share(i, &[1, 2])), label: "comes back" };
    let id2 = approved(&k, &back);
    finish(&k, &back, id2, &[1, 2]);
    let g3 = k.c.guardians().get(2).unwrap();
    assert_eq!(g3.address, k.g[2]);
    assert!(g3.suspended);
    assert_eq!(g3.suspended_in, Some(w));
    assert_eq!(k.c.departed_at(&k.g[2]), None);
    assert_eq!(k.c.departed_at(&re.new[2]), Some(k.now()));
}

#[test]
fn an_approved_warrant_with_a_suspended_approver_does_not_block() {
    let k = Kit::ready();
    let re = replace_third(&k, "suspended approver");
    // Warrant 1: guardians 1 and 3 approve and deliver; guardian 3 publishes an out-of-scope item and is suspended.
    let w1 = k.open(&[1], DAY, HOUR);
    k.c.approve(&w1, &k.g[0]);
    k.c.approve(&w1, &k.g[2]);
    k.deliver(w1, 1, &honest_items(&k.e, &[1], 1));
    let bad = honest_items(&k.e, &[9], 3);
    k.deliver(w1, 3, &bad);
    // Warrant 2: guardians 2 and 3 approve; only 2 delivers before 3 is suspended.
    let w2 = k.open(&[2], 2 * DAY, 2 * DAY);
    k.c.approve(&w2, &k.g[1]);
    k.c.approve(&w2, &k.g[2]);
    k.deliver(w2, 2, &honest_items(&k.e, &[2], 2));
    assert_eq!(k.c.try_propose_reshare(&k.g[0], &re.cards).unwrap_err(), err(Error::WarrantsPending));
    k.advance(DAY);
    k.reveal(w1, &[1]);
    k.c.publish_delivery(&w1, &3, &bad);
    assert!(k.c.guardians().get(2).unwrap().suspended);
    // Guardian 3 can no longer deliver for warrant 2, so it does not block.
    let id = k.c.propose_reshare(&k.g[0], &re.cards);
    k.c.vote_reshare(&k.g[1], &id, &k.cards_hash(id));
    finish(&k, &re, id, &[1, 2]);
    // The new guardian 3 holds index 3 now, but cannot deliver in old guardian 3's place.
    let bh = BytesN::from_array(&k.e, &[5u8; 32]);
    assert_eq!(k.c.try_deliver(&w2, &re.new[2], &bh, &envelope(&k.e, 10)).unwrap_err(), err(Error::EarlierGeneration));
}

#[test]
fn only_current_guardians_propose_and_approve_and_proposals_are_checked() {
    let k = Kit::new();
    let e = &k.e;
    let re = replace_third(&k, "roles");
    // Before the key exists.
    assert_eq!(k.c.try_propose_reshare(&k.g[0], &re.cards).unwrap_err(), err(Error::KeyNotSet));
    assert_eq!(k.c.generation(), 0);
    assert_eq!(k.c.try_generation_info(&1).unwrap_err(), err(Error::UnknownGeneration));
    k.dkg();
    k.propose_authority();
    assert_eq!(k.c.try_generation_info(&2).unwrap_err(), err(Error::UnknownGeneration));
    assert_eq!(k.c.try_propose_reshare(&k.stranger, &re.cards).unwrap_err(), err(Error::NotGuardian));
    // Bad cards: two cards, a repeated address, a repeated or small-order X25519 key.
    let g4 = re.new[2].clone();
    let bad_cards = [
        Vec::from_array(e, [card(e, &k.g[0], 1), card(e, &g4, 2)]),
        Vec::from_array(e, [card(e, &k.g[0], 1), card(e, &k.g[0], 2), card(e, &g4, 3)]),
        Vec::from_array(e, [card(e, &k.g[0], 1), card(e, &k.g[1], 1), card(e, &g4, 3)]),
        Vec::from_array(e, [card(e, &k.g[0], 1), card(e, &k.g[1], 2), card(e, &g4, 0)]),
    ];
    for cards in bad_cards.iter() {
        assert_eq!(k.c.try_propose_reshare(&k.g[0], cards).unwrap_err(), err(Error::BadGuardians));
    }
    assert_eq!(k.c.try_vote_reshare(&k.g[1], &1, &k.cards_hash(1)).unwrap_err(), err(Error::UnknownReshare));
    let id = k.c.propose_reshare(&k.g[0], &re.cards);
    assert_eq!(
        k.c.try_vote_reshare(&k.g[0], &id, &k.cards_hash(id)).unwrap_err(),
        err(Error::AlreadyVoted),
        "the proposal is the proposer's approval"
    );
    assert_eq!(k.c.try_vote_reshare(&k.stranger, &id, &k.cards_hash(id)).unwrap_err(), err(Error::NotGuardian));
    // Nobody deals or confirms before the second approval.
    let (b0, b1, boxes) = re.dealing(&k, 1);
    assert_eq!(k.c.try_post_reshare_dealing(&id, &k.g[0], &b0, &b1, &boxes).unwrap_err(), err(Error::ReshareNotApproved));
    assert_eq!(
        k.c.try_confirm_reshare(&id, &re.new[0], &Vec::from_array(e, [1u32, 2]), &no_pok(e)).unwrap_err(),
        err(Error::ReshareNotApproved)
    );
    k.c.vote_reshare(&k.g[2], &id, &k.cards_hash(id));
    assert_eq!(k.c.try_vote_reshare(&k.g[1], &id, &k.cards_hash(id)).unwrap_err(), err(Error::AlreadyDecided));
    assert_eq!(k.c.try_reshare_state(&9).unwrap_err(), err(Error::UnknownReshare));
}

#[test]
fn a_suspended_guardian_neither_proposes_nor_approves_nor_deals() {
    let k = Kit::ready();
    let re = replace_third(&k, "suspended");
    let w = k.open(&[1], DAY, HOUR);
    k.c.approve(&w, &k.g[0]);
    k.c.approve(&w, &k.g[2]);
    k.deliver(w, 1, &honest_items(&k.e, &[1], 1));
    let bad = honest_items(&k.e, &[9], 3);
    k.deliver(w, 3, &bad);
    k.advance(DAY);
    k.reveal(w, &[1]);
    k.c.publish_delivery(&w, &3, &bad);
    assert!(k.c.guardians().get(2).unwrap().suspended);
    assert_eq!(k.c.try_propose_reshare(&k.g[2], &re.cards).unwrap_err(), err(Error::Suspended));
    let id = k.c.propose_reshare(&k.g[0], &re.cards);
    assert_eq!(k.c.try_vote_reshare(&k.g[2], &id, &k.cards_hash(id)).unwrap_err(), err(Error::Suspended));
    k.c.vote_reshare(&k.g[1], &id, &k.cards_hash(id));
    let (b0, b1, boxes) = re.dealing(&k, 3);
    assert_eq!(k.c.try_post_reshare_dealing(&id, &k.g[2], &b0, &b1, &boxes).unwrap_err(), err(Error::Suspended));
    // Guardians 1 and 2 replace the suspended guardian 3.
    finish(&k, &re, id, &[1, 2]);
    assert!(k.c.guardians().iter().all(|g| !g.suspended));
    assert_eq!(k.c.departed_at(&k.g[2]), Some(k.now()));
    assert!(k.c.generation_info(&1).guardians.get(2).unwrap().suspended, "the old generation keeps the suspension");
}

#[test]
fn a_suspension_follows_its_address_into_the_next_generation() {
    let k = Kit::ready();
    let e = &k.e;
    let w = k.open(&[1], DAY, HOUR);
    k.c.approve(&w, &k.g[0]);
    k.c.approve(&w, &k.g[2]);
    k.deliver(w, 1, &honest_items(e, &[1], 1));
    let bad = honest_items(e, &[9], 3);
    k.deliver(w, 3, &bad);
    k.advance(DAY);
    k.reveal(w, &[1]);
    k.c.publish_delivery(&w, &3, &bad);
    // A refresh that keeps the suspended guardian 3, moved to index 1.
    let cards = Vec::from_array(e, [card(e, &k.g[2], 3), card(e, &k.g[1], 2), card(e, &k.g[0], 1)]);
    let re =
        Re { new: [k.g[2].clone(), k.g[1].clone(), k.g[0].clone()], cards, shares: [k.share(1), k.share(2), k.share(3)], label: "moved" };
    let id = k.c.propose_reshare(&k.g[0], &re.cards);
    k.c.vote_reshare(&k.g[1], &id, &k.cards_hash(id));
    finish(&k, &re, id, &[1, 2]);
    let gs = k.c.guardians();
    assert!(gs.get(0).unwrap().suspended && gs.get(0).unwrap().address == k.g[2]);
    assert_eq!(gs.get(0).unwrap().suspended_in, Some(w));
    assert!(!gs.get(2).unwrap().suspended);
}

#[test]
fn an_old_generation_warrant_still_checks_against_the_old_k_i_and_suspends_by_address() {
    let k = Kit::ready();
    let e = &k.e;
    // Warrant 1 in generation 1: guardians 1 and 3 approve and deliver, guardian 1 honestly,
    // guardian 3 with a proof made with a wrong share.
    let w = k.open(&[1], DAY, HOUR);
    k.c.approve(&w, &k.g[0]);
    k.c.approve(&w, &k.g[2]);
    let i1 = real_items(&k, w, 1, &k.share(1), &[1]);
    let i3 = real_items(&k, w, 3, &sc("not guardian 3's share"), &[1]);
    deliver_as(&k, w, &k.g[0], 1, &i1);
    deliver_as(&k, w, &k.g[2], 3, &i3);
    // Generation 2: guardian 3 leaves, guardian 1 moves to index 2.
    let g4 = Address::generate(e);
    let cards = Vec::from_array(e, [card(e, &k.g[1], 2), card(e, &k.g[0], 1), card(e, &g4, 40)]);
    let re = Re { new: [k.g[1].clone(), k.g[0].clone(), g4], cards, shares: [k.share(1), k.share(2), k.share(3)], label: "old warrant" };
    let id = approved(&k, &re);
    finish(&k, &re, id, &[1, 2]);
    assert_eq!(k.c.generation(), 2);
    assert_eq!(k.c.warrant(&w).generation, 1);

    k.advance(DAY);
    k.reveal(w, &[1]);
    k.c.publish_delivery(&w, &1, &i1);
    k.c.publish_delivery(&w, &3, &i3);
    // Guardian 1's proof checks against generation 1's K_1, not K'_1.
    assert!(k.c.challenge_item(&w, &1, &0));
    // Guardian 3's bad proof is a violation on the trail; guardian 3 left, so nobody is suspended.
    assert!(!k.c.challenge_item(&w, &3, &0));
    assert_eq!(k.c.violations(&w).len(), 1);
    assert!(k.c.guardians().iter().all(|g| !g.suspended));

    // Warrant 2 in generation 1 with a bad proof from guardian 1, which is now guardian 2.
    // (Opened before the change: the kit's clock runs on, so open it in a fresh kit.)
    let k2 = Kit::ready();
    let e2 = &k2.e;
    let w2 = k2.open(&[1], DAY, HOUR);
    k2.c.approve(&w2, &k2.g[0]);
    k2.c.approve(&w2, &k2.g[1]);
    let j1 = real_items(&k2, w2, 1, &sc("not guardian 1's share"), &[1]);
    let j2 = real_items(&k2, w2, 2, &k2.share(2), &[1]);
    deliver_as(&k2, w2, &k2.g[0], 1, &j1);
    deliver_as(&k2, w2, &k2.g[1], 2, &j2);
    let g5 = Address::generate(e2);
    let cards = Vec::from_array(e2, [card(e2, &k2.g[1], 2), card(e2, &k2.g[0], 1), card(e2, &g5, 50)]);
    let re2 =
        Re { new: [k2.g[1].clone(), k2.g[0].clone(), g5], cards, shares: [k2.share(1), k2.share(2), k2.share(3)], label: "moved index" };
    let id2 = approved(&k2, &re2);
    finish(&k2, &re2, id2, &[2, 3]);
    k2.advance(DAY);
    k2.reveal(w2, &[1]);
    k2.c.publish_delivery(&w2, &1, &j1);
    k2.c.publish_delivery(&w2, &2, &j2);
    assert!(k2.c.challenge_item(&w2, &2, &0));
    assert!(!k2.c.challenge_item(&w2, &1, &0));
    let gs = k2.c.guardians();
    assert!(gs.get(1).unwrap().suspended, "old guardian 1 is guardian 2 now, and is the one suspended");
    assert!(!gs.get(0).unwrap().suspended && !gs.get(2).unwrap().suspended);
}

#[test]
fn a_departed_guardians_extension_vote_and_endorsement_do_not_count() {
    let k = Kit::ready();
    let e = &k.e;
    // An approved and delivered warrant whose notice date is ahead, with an extension request.
    let w = k.open(&[1], 10 * DAY, HOUR);
    k.c.approve(&w, &k.g[0]);
    k.c.approve(&w, &k.g[2]);
    k.deliver(w, 1, &honest_items(e, &[1], 1));
    k.deliver(w, 3, &honest_items(e, &[1], 3));
    let order = BytesN::from_array(e, &[0x0e; 32]);
    let later = k.c.warrant(&w).notice_at + DAY;
    k.c.request_extension(&w, &later, &order);
    k.c.extend(&w, &k.g[2], &later, &order);
    // A second authority, endorsed only by guardian 3.
    let other = Address::generate(e);
    let pop = prove_schnorr(e, crate::proofs::AUTHORITY_POP_DOMAIN, &k.authority_ctx(&other), &k.auth_secret, &sc("pop nonce 2"));
    k.c.propose_authority(&other, &k.authority_key(), &pop, &BytesN::from_array(e, &[9; 32]), &BytesN::from_array(e, &[8; 32]));
    k.c.approve_authority(&k.g[2], &other);

    let re = replace_third(&k, "stale votes");
    let id = approved(&k, &re);
    finish(&k, &re, id, &[1, 2]);

    // Old guardian 3's vote does not pair with guardian 1's: no extension yet.
    k.c.extend(&w, &k.g[0], &later, &order);
    assert_eq!(k.c.extensions(&w).len(), 0);
    assert_ne!(k.c.warrant(&w).notice_at, later);
    // The new guardian 3 votes: applied, with guardians 1 and 3 of generation 2.
    k.c.extend(&w, &re.new[2], &later, &order);
    assert_eq!(k.c.warrant(&w).notice_at, later);
    assert_eq!(k.c.extensions(&w).get(0).unwrap().approvers, Vec::from_array(e, [1u32, 3]));

    // The departed guardian's endorsement does not let the new guardian 3 approve for that authority.
    let sh = BytesN::from_array(e, &[4u8; 32]);
    let w2 = k.c.open_warrant(&other, &sh, &sh, &envelope(e, 10), &(k.now() + DAY), &(k.now() + HOUR));
    assert_eq!(k.c.try_approve(&w2, &re.new[2]).unwrap_err(), err(Error::AuthorityNotApproved));
    // Endorsements start over for the new set: guardian 1 endorses, the authority is still pending.
    k.c.approve_authority(&k.g[0], &other);
    let a = k.c.authority(&other);
    assert_eq!(a.state, AuthorityState::Pending);
    assert_eq!(a.approvals, Vec::from_array(e, [1u32]));
    assert_eq!(a.generation, 2);
}

#[test]
fn a_reshare_never_writes_the_registry_in_bound_mode() {
    let k = Kit::with(KitOptions { bound: true, ..KitOptions::default() });
    let e = &k.e;
    k.dkg();
    // The proof of possession of K (generation 1's K_i) writes K to the #983 registry.
    let reg = k.reg983.as_ref().unwrap();
    let mut nonces = StdVec::new();
    for i in [1u32, 2] {
        let (n, d, ee) = k.pop_nonces(&format!("bound reshare {i}"));
        k.c.pop_commit(&1, &k.g[i as usize - 1], &d, &ee);
        nonces.push(n);
    }
    for (x, i) in [1u32, 2].iter().enumerate() {
        let s = k.pop_partial(1, *i, &nonces[x]);
        assert!(k.c.pop_respond(&1, &k.g[*i as usize - 1], &BytesN::from_array(e, &be32(&s))));
    }
    let key = k.c.group_key().key;
    assert_eq!(reg.get_key(&0), key);
    let re = replace_third(&k, "bound");
    let id = approved(&k, &re);
    finish(&k, &re, id, &[1, 2]);
    assert!(!k.topics_seen().contains(&"key_set".into()));
    assert_eq!(reg.get_key(&0), key);
    let gk = k.c.group_key();
    assert_eq!(gk.key, key);
    assert!(gk.in_registry);
    assert_eq!(gk.verification.get(2).unwrap(), mul_h(e, &re.new_share(3, &[1, 2])));
    // The proof of possession stays the one made with generation 1.
    assert!(k.c.pop_state(&1).done);
}

#[test]
fn the_new_verification_shares_need_the_dealings_to_interpolate_to_k() {
    let k = Kit::ready();
    let e = &k.e;
    let key = k.c.group_key().key;
    let v = k.c.group_key().verification;
    let b1 = |l: &str| mul_h(e, &sc(l));
    let d12 = Vec::from_array(e, [1u32, 2]);
    let ok = reshare::reshared_verification(
        e,
        &key,
        &d12,
        &Vec::from_array(e, [v.get(0).unwrap(), v.get(1).unwrap()]),
        &Vec::from_array(e, [b1("x"), b1("y")]),
    );
    assert!(ok.is_some());
    // b0 of dealer 2 swapped for K_3: the dealings no longer interpolate to K.
    let bad = reshare::reshared_verification(
        e,
        &key,
        &d12,
        &Vec::from_array(e, [v.get(0).unwrap(), v.get(2).unwrap()]),
        &Vec::from_array(e, [b1("x"), b1("y")]),
    );
    assert!(bad.is_none());
    // Fewer than two dealers, or a dealer twice.
    let one = Vec::from_array(e, [1u32]);
    assert!(
        reshare::reshared_verification(e, &key, &one, &Vec::from_array(e, [v.get(0).unwrap()]), &Vec::from_array(e, [b1("x")])).is_none()
    );
    let twice = Vec::from_array(e, [1u32, 1]);
    assert!(reshare::reshared_verification(
        e,
        &key,
        &twice,
        &Vec::from_array(e, [v.get(0).unwrap(), v.get(0).unwrap()]),
        &Vec::from_array(e, [b1("x"), b1("y")])
    )
    .is_none());
    // Lagrange constants: sum lambda_j == 1 and sum lambda_j * j == 0 for every D.
    for d in [[1u32, 2].as_slice(), &[1, 3], &[2, 3], &[1, 2, 3]] {
        let (c, m) = reshare::lagrange_ints(&Vec::from_slice(e, d)).unwrap();
        assert_eq!(c.iter().sum::<i32>(), m as i32, "{d:?}");
        assert_eq!(c.iter().enumerate().map(|(x, cj)| (x as i32 + 1) * cj).sum::<i32>(), 0, "{d:?}");
        for &j in d {
            let lj = modn(BigUint::from(c[j as usize - 1].unsigned_abs()) * inv(&BigUint::from(m)));
            let lj = if c[j as usize - 1] < 0 { modn(n() - lj) } else { lj };
            assert_eq!(lj, lambda(j, d), "{d:?} lambda_{j}");
        }
    }
}

#[test]
fn warrants_an_unendorsed_authority_opens_neither_block_a_reshare_nor_grow_the_instance() {
    let k = Kit::ready();
    let e = &k.e;
    // A registered authority nobody endorsed opens 500 warrants (code review C1).
    let other = Address::generate(e);
    let pop = prove_schnorr(e, crate::proofs::AUTHORITY_POP_DOMAIN, &k.authority_ctx(&other), &k.auth_secret, &sc("pop nonce flood"));
    k.c.propose_authority(&other, &k.authority_key(), &pop, &BytesN::from_array(e, &[9; 32]), &BytesN::from_array(e, &[8; 32]));
    let sh = BytesN::from_array(e, &[3u8; 32]);
    let mut first = 0;
    for n in 0..500u32 {
        k.c.open_warrant(&other, &sh, &sh, &Bytes::new(e), &(k.now() + DAY), &(k.now() + DAY));
        let w = e.cost_estimate().resources().write_bytes;
        if n == 0 {
            first = w;
        } else {
            assert_eq!(w, first, "warrant {n} writes as much as the first: nothing grows with the number of warrants");
        }
    }
    // Two guardians still replace the third within the network's limits, which the test Env applies.
    let re = replace_third(&k, "flood");
    let id = approved(&k, &re);
    finish(&k, &re, id, &[1, 2]);
    assert_eq!(k.c.generation(), 2);
}

#[test]
fn one_guardian_alone_freezes_nothing() {
    let k = Kit::ready();
    let e = &k.e;
    // An approved and delivered warrant whose notice date is 12 hours away.
    let w = k.open(&[1], 12 * HOUR, HOUR);
    k.c.approve(&w, &k.g[0]);
    k.c.approve(&w, &k.g[1]);
    k.deliver(w, 1, &honest_items(e, &[1], 1));
    k.deliver(w, 2, &honest_items(e, &[1], 2));
    let re = replace_third(&k, "alone");
    // Guardian 3 proposes on its own (code review C2): with one approval the proposal blocks nothing.
    let id = k.c.propose_reshare(&k.g[2], &re.cards);
    let order = BytesN::from_array(e, &[0x0e; 32]);
    let later = k.c.warrant(&w).notice_at + DAY;
    k.c.request_extension(&w, &later, &order);
    k.c.extend(&w, &k.g[0], &later, &order);
    k.c.extend(&w, &k.g[1], &later, &order);
    assert_eq!(k.c.warrant(&w).notice_at, later);
    let u = k.open(&[2], DAY, HOUR);
    k.c.approve(&u, &k.g[0]);
    k.c.reject(&u, &k.g[2]);
    // Once cancelled, guardian 3 cannot propose again at once; the other two can.
    k.advance(DKG_STEP_WINDOW + 1);
    k.c.reshare_timeout(&id);
    assert_eq!(k.c.try_propose_reshare(&k.g[2], &re.cards).unwrap_err(), err(Error::ReshareCooldown));
    let id2 = k.c.propose_reshare(&k.g[0], &re.cards);
    // A warrant approved while the proposal waits holds the second approval until it is delivered.
    let v = k.open(&[3], DAY, HOUR);
    k.c.approve(&v, &k.g[0]);
    k.c.approve(&v, &k.g[1]);
    // (Not counted, and the proposal records it: `held`, event `reshare_held`.)
    assert!(!k.c.vote_reshare(&k.g[1], &id2, &k.cards_hash(id2)));
    assert!(k.topics_seen().contains(&"reshare_held".into()));
    let held = k.c.reshare_state(&id2);
    assert!(held.held);
    assert_eq!((held.phase, held.approvals), (ResharePhase::Voting, Vec::from_array(e, [1u32])));
    k.deliver(v, 1, &honest_items(e, &[3], 1));
    k.deliver(v, 2, &honest_items(e, &[3], 2));
    assert!(k.c.vote_reshare(&k.g[1], &id2, &k.cards_hash(id2)));
    // Two approvals: new warrants and votes wait, but an extension still goes through.
    let sh = BytesN::from_array(e, &[3u8; 32]);
    assert_eq!(
        k.c.try_open_warrant(&k.authority, &sh, &sh, &envelope(e, 10), &(k.now() + DAY), &(k.now() + HOUR)).unwrap_err(),
        err(Error::ReshareActive)
    );
    let further = later + DAY;
    let order2 = BytesN::from_array(e, &[0x0d; 32]);
    k.c.request_extension(&w, &further, &order2);
    k.c.extend(&w, &k.g[0], &further, &order2);
    k.c.extend(&w, &k.g[1], &further, &order2);
    assert_eq!(k.c.warrant(&w).notice_at, further);
    finish(&k, &re, id2, &[1, 2]);
    assert_eq!(k.c.generation(), 2);
}

#[test]
fn a_cancelled_lone_proposal_keeps_its_proposer_out_for_the_cooldown() {
    let k = Kit::ready();
    let re = replace_third(&k, "cooldown");
    let id = k.c.propose_reshare(&k.g[2], &re.cards);
    k.advance(DKG_STEP_WINDOW + 1);
    k.c.reshare_timeout(&id);
    k.advance(RESHARE_COOLDOWN - 1);
    assert_eq!(k.c.try_propose_reshare(&k.g[2], &re.cards).unwrap_err(), err(Error::ReshareCooldown));
    k.advance(1);
    let again = k.c.propose_reshare(&k.g[2], &re.cards);
    // A proposal that reached two approvals and was then cancelled costs its proposer nothing.
    k.c.vote_reshare(&k.g[0], &again, &k.cards_hash(again));
    k.advance(DKG_STEP_WINDOW + 1);
    k.c.reshare_timeout(&again);
    assert_eq!(k.c.propose_reshare(&k.g[2], &re.cards), again + 1);
}

#[test]
fn a_proposal_whose_second_approval_waits_for_a_warrant_does_not_put_its_proposer_in_cooldown() {
    // Audit of Dec 18, P6: guardian 1 proposes to replace guardian 3; guardian 3 approves a warrant and never
    // delivers, so guardian 2's approval of the redistribution is refused until the warrant expires.
    let k = Kit::ready();
    let e = &k.e;
    let re = replace_third(&k, "p6");
    let id = k.c.propose_reshare(&k.g[0], &re.cards);
    let w = k.open(&[1], 3 * DAY, 2 * DAY);
    k.c.approve(&w, &k.g[1]);
    k.c.approve(&w, &k.g[2]);
    k.deliver(w, 2, &honest_items(e, &[1], 2));
    assert!(!k.c.vote_reshare(&k.g[1], &id, &k.cards_hash(id)), "held by the warrant: not counted");
    assert!(k.c.reshare_state(&id).held);
    k.advance(DKG_STEP_WINDOW + 1);
    k.c.reshare_timeout(&id);
    // The warrant still holds every proposal; once it expires, guardian 1 proposes again at once.
    assert_eq!(k.c.try_propose_reshare(&k.g[0], &re.cards).unwrap_err(), err(Error::WarrantsPending));
    k.advance(DAY);
    let again = k.c.propose_reshare(&k.g[0], &re.cards);
    k.c.vote_reshare(&k.g[1], &again, &k.cards_hash(again));
    finish(&k, &re, again, &[1, 2]);
    assert_eq!(k.c.generation(), 2);
    // A lone proposal that nothing held still costs its proposer the cooldown.
    let id3 = k.c.propose_reshare(&k.g[0], &re.cards);
    k.advance(DKG_STEP_WINDOW + 1);
    k.c.reshare_timeout(&id3);
    assert_eq!(k.c.try_propose_reshare(&k.g[0], &re.cards).unwrap_err(), err(Error::ReshareCooldown));
}

#[test]
fn every_reshare_vote_is_an_event() {
    // Audit of Dec 18, C4: an approval that does not reach two counted ones (the proposer was suspended since)
    // changed the state without an event.
    let k = Kit::ready();
    let e = &k.e;
    let re = replace_third(&k, "c4");
    let id = k.c.propose_reshare(&k.g[2], &re.cards);
    let w = k.open(&[1], DAY, HOUR);
    k.c.approve(&w, &k.g[0]);
    k.c.approve(&w, &k.g[2]);
    k.deliver(w, 1, &honest_items(e, &[1], 1));
    let bad = honest_items(e, &[9], 3);
    k.deliver(w, 3, &bad);
    k.advance(DAY);
    k.reveal(w, &[1]);
    k.c.publish_delivery(&w, &3, &bad);
    assert!(k.c.guardians().get(2).unwrap().suspended);
    let votes = |k: &Kit| k.topics_seen().iter().filter(|t| t.as_str() == "reshare_vote").count();
    k.c.vote_reshare(&k.g[1], &id, &k.cards_hash(id));
    assert_eq!(votes(&k), 1, "the vote that changed nothing but the approvals is an event");
    assert_eq!(k.c.reshare_state(&id).phase, ResharePhase::Voting, "one counted approval besides the suspended proposer");
    k.c.vote_reshare(&k.g[0], &id, &k.cards_hash(id));
    let seen = k.topics_seen();
    assert_eq!(seen.iter().filter(|t| t.as_str() == "reshare_vote").count(), 1, "the approving vote is an event too");
    assert!(seen.contains(&"reshare_approved".into()), "{seen:?}");
}

#[test]
fn a_junk_delivery_from_the_first_voter_does_not_keep_the_third_guardian_out() {
    // Verification of Dec 20, N1: guardian 2 votes first and delivers a bundle that opens nothing (any commitment,
    // a 10-byte envelope); guardian 1's honest delivery made two deliveries, which closed the warrant to guardian 3,
    // so guardian 2 vetoed the opening of every warrant it voted on first, with no violation on record.
    let k = Kit::ready();
    let e = &k.e;
    let id = k.open(&[1], DAY, HOUR);
    k.c.approve(&id, &k.g[1]);
    k.c.approve(&id, &k.g[0]);
    k.c.deliver(&id, &k.g[1], &BytesN::from_array(e, &[0xee; 32]), &envelope(e, 10));
    k.deliver(id, 1, &honest_items(e, &[1], 1));
    // The authority finds guardian 2's partial useless: guardian 3 joins and delivers in its place.
    k.c.approve(&id, &k.g[2]);
    // Two deliveries already serve the warrant, so the delivery now due from guardian 3 holds no redistribution.
    let re = replace_third(&k, "n1");
    let rid = k.c.propose_reshare(&k.g[0], &re.cards);
    assert_eq!(k.c.reshare_state(&rid).phase, ResharePhase::Voting);
    k.deliver(id, 3, &honest_items(e, &[1], 3));
    let st = k.c.status(&id);
    assert_eq!(st.approvals, Vec::from_array(e, [2u32, 1, 3]));
    assert_eq!(st.delivered, Vec::from_array(e, [2u32, 1, 3]));
    assert_eq!(st.state, WarrantState::Delivered);
    // Until the expiry only: then nobody joins.
    let late = k.open(&[2], DAY, HOUR);
    k.c.approve(&late, &k.g[1]);
    k.c.approve(&late, &k.g[0]);
    k.c.deliver(&late, &k.g[1], &BytesN::from_array(e, &[0xee; 32]), &envelope(e, 10));
    k.deliver(late, 1, &honest_items(e, &[2], 1));
    k.advance(HOUR + 1);
    assert_eq!(k.c.try_approve(&late, &k.g[2]).unwrap_err(), err(Error::Expired));
}

// Verification of Dec 20 (contract N2, protocol N3 and N4): the cooldown exemption of a proposal cancelled with one
// approval was judged at the cancellation, a moment its caller chooses. It now rests on a record the proposer cannot
// make: a second approval, by another guardian, held by a warrant with a delivery due.

#[test]
fn a_held_second_approval_spares_the_proposer_the_cooldown_when_the_warrant_expires_before_the_window() {
    // Protocol V-P6a: the audit's own script; the warrant expires within the proposal's one-day window.
    let k = Kit::ready();
    let re = replace_third(&k, "v6a");
    let w = k.open(&[1], DAY, 30_000);
    k.c.approve(&w, &k.g[1]);
    let id = k.c.propose_reshare(&k.g[0], &re.cards);
    k.c.approve(&w, &k.g[2]);
    let _ = k.c.try_vote_reshare(&k.g[1], &id, &k.cards_hash(id));
    k.advance(DKG_STEP_WINDOW + 1);
    k.c.reshare_timeout(&id);
    assert_eq!(k.c.propose_reshare(&k.g[0], &re.cards), id + 1, "the honest proposer proposes again at once");
}

#[test]
fn a_held_second_approval_spares_the_proposer_the_cooldown_when_the_last_delivery_comes_before_the_cancellation() {
    // Protocol V-P6b: guardian 3 (M) holds its delivery past the window, then delivers and cancels at once.
    let k = Kit::ready();
    let e = &k.e;
    let re = replace_third(&k, "v6b");
    let w = k.open(&[1], 3 * DAY, 2 * DAY);
    k.c.approve(&w, &k.g[1]);
    let id = k.c.propose_reshare(&k.g[0], &re.cards);
    k.c.approve(&w, &k.g[2]);
    k.deliver(w, 2, &honest_items(e, &[1], 2));
    let _ = k.c.try_vote_reshare(&k.g[1], &id, &k.cards_hash(id));
    k.advance(DKG_STEP_WINDOW + 1);
    k.deliver(w, 3, &honest_items(e, &[1], 3));
    k.c.reshare_timeout(&id);
    assert_eq!(k.c.propose_reshare(&k.g[0], &re.cards), id + 1, "the honest proposer proposes again at once");
}

#[test]
fn a_proposer_that_cancels_its_lone_proposal_while_a_warrant_is_pending_still_waits_the_cooldown() {
    // Contract N2 (proof zz_p6) and protocol V-P6c: guardian 3 (M) proposes what nobody approves, approves a warrant
    // that guardian 1 approved at the end of the window, cancels its own proposal while the deliveries are due, and
    // proposed again as soon as they came, holding the only redistribution slot.
    let k = Kit::ready();
    let e = &k.e;
    let g5 = Address::generate(e);
    let mine = Vec::from_array(e, [card(e, &k.g[2], 3), card(e, &g5, 50), card(e, &k.g[1], 2)]);
    let p1 = k.c.propose_reshare(&k.g[2], &mine);
    k.advance(DKG_STEP_WINDOW + 1);
    let w = k.open(&[1], 3 * DAY, 2 * DAY);
    k.c.approve(&w, &k.g[0]);
    k.c.approve(&w, &k.g[2]);
    k.c.reshare_timeout(&p1);
    k.deliver(w, 1, &honest_items(e, &[1], 1));
    k.deliver(w, 3, &honest_items(e, &[1], 3));
    assert_eq!(k.c.try_propose_reshare(&k.g[2], &mine).unwrap_err(), err(Error::ReshareCooldown));
    // The slot is free for guardian 1's proposal to replace M.
    let re = replace_third(&k, "v6c");
    assert_eq!(k.c.propose_reshare(&k.g[0], &re.cards), p1 + 1);
}

#[test]
fn a_vote_names_the_cards_it_approves() {
    // Verification of Dec 20 (protocol N5): the vote carried only the id, so an RPC that showed guardian 2 harmless
    // cards for a real proposal of guardian 3 (M) made guardian 2's approval count, on chain, for M's cards.
    let k = Kit::ready();
    let e = &k.e;
    let g5 = Address::generate(e);
    let real = Vec::from_array(e, [card(e, &g5, 50), card(e, &k.g[1], 2), card(e, &k.g[2], 3)]);
    let id = k.c.propose_reshare(&k.g[2], &real);
    let shown = replace_third(&k, "n5").cards;
    let wrong = crate::proofs::reshare_cards_hash(e, id, &shown);
    assert_eq!(k.c.try_vote_reshare(&k.g[1], &id, &wrong).unwrap_err(), err(Error::CardsMismatch));
    // The same cards under another id, or in another order, are not these either.
    let other_id = crate::proofs::reshare_cards_hash(e, id + 1, &real);
    assert_eq!(k.c.try_vote_reshare(&k.g[1], &id, &other_id).unwrap_err(), err(Error::CardsMismatch));
    let swapped = Vec::from_array(e, [real.get(1).unwrap(), real.get(0).unwrap(), real.get(2).unwrap()]);
    let reordered = crate::proofs::reshare_cards_hash(e, id, &swapped);
    assert_eq!(k.c.try_vote_reshare(&k.g[1], &id, &reordered).unwrap_err(), err(Error::CardsMismatch));
    let r = k.c.reshare_state(&id);
    assert_eq!((r.phase, r.approvals), (ResharePhase::Voting, Vec::from_array(e, [3u32])));
    // Naming the real cards is an approval of them.
    assert!(k.c.vote_reshare(&k.g[1], &id, &k.cards_hash(id)));
    assert_eq!(k.c.reshare_state(&id).phase, ResharePhase::Dealing);
}

#[test]
fn the_cards_hash_is_the_one_packages_core_computes() {
    // The same vector as packages/core/test/wire.test.ts (reshareCardsHash), checked there and here.
    let e = soroban_sdk::Env::default();
    let addrs = [
        "GAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQDZ7H",
        "GABAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEJXA",
        "GABQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQHGPC",
    ];
    let mut cards = Vec::new(&e);
    for (k, a) in addrs.iter().enumerate() {
        cards.push_back(GuardianCard { address: Address::from_str(&e, a), x25519: BytesN::from_array(&e, &[0x11 + k as u8; 32]) });
    }
    let h = crate::proofs::reshare_cards_hash(&e, 7, &cards);
    assert_eq!(hex::encode(h.to_array()), "106166818cabc97cded7b5b5dfdd2f26c8eb9ac749af70e095fcfa2da7563584");
}

#[test]
fn joining_a_warrant_that_left_the_list_of_deliveries_due_puts_it_back() {
    // Verification of Dec 20, N5 (the reviewer's proof): the joining approval puts the warrant back in the list a
    // redistribution reads. Here guardian 1 delivers after guardian 3 was suspended, so that delivery took the warrant
    // out of the list (nothing more was due from a guardian that may deliver); guardian 2 then joins, and its
    // delivery is due. Without the list entry the redistribution would go ahead, and completing it would make that
    // delivery impossible (EarlierGeneration).
    let k = Kit::ready();
    let e = &k.e;
    let w1 = k.open(&[1], DAY, HOUR);
    k.c.approve(&w1, &k.g[0]);
    k.c.approve(&w1, &k.g[2]);
    let bad = honest_items(e, &[9], 3);
    k.deliver(w1, 3, &bad);
    let w2 = k.open(&[2], 2 * DAY, 2 * DAY);
    k.c.approve(&w2, &k.g[0]);
    k.c.approve(&w2, &k.g[2]);
    k.advance(DAY);
    k.reveal(w1, &[1]);
    k.c.publish_delivery(&w1, &3, &bad);
    assert!(k.c.guardians().get(2).unwrap().suspended);
    k.deliver(w2, 1, &honest_items(e, &[2], 1));
    let re = replace_third(&k, "n5c");
    k.c.approve(&w2, &k.g[1]);
    assert_eq!(k.c.try_propose_reshare(&k.g[0], &re.cards).unwrap_err(), err(Error::WarrantsPending));
    // Its delivery lets the redistribution go.
    k.deliver(w2, 2, &honest_items(e, &[2], 2));
    k.c.propose_reshare(&k.g[0], &re.cards);
}
