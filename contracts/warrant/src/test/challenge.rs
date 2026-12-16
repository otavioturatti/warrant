//! challenge_item: anyone checks one published delivery proof on chain. A
//! proof that does not verify becomes a BadProof violation and suspends the
//! guardian, like OutOfScope and WrongPoint.

extern crate std;

use std::format;

use soroban_sdk::{BytesN, Vec};

use super::kit::*;
use crate::types::*;

/// Guardian `g`'s bundle for `events` with real encrypted partials and proofs.
fn real_items(k: &Kit, id: u32, g: u32, events: &[u8]) -> Vec<DeliveryItem> {
    let e = &k.e;
    let mut v = Vec::new(e);
    for &n in events {
        let r = r_e(e, n);
        let ctx = k.delivery_ctx(id, &ev(e, n), &r);
        let (u, vv, proof) = prove_delivery(e, g, &k.share(g), &r, &k.authority_key(), &ctx, &format!("challenge {id} {g} {n}"));
        v.push_back(DeliveryItem { event: ev(e, n), r_e: r, u, v: vv, proof });
    }
    v
}

/// Warrant over events 1 and 2, approved by guardians 1 and 2, delivered with
/// `b1` and `b2`, revealed and published.
fn published(k: &Kit, b1: impl Fn(u32) -> Vec<DeliveryItem>, b2: impl Fn(u32) -> Vec<DeliveryItem>) -> u32 {
    let id = k.open(&[1, 2], DAY, HOUR, None);
    k.c.approve(&id, &k.g[0]);
    k.c.approve(&id, &k.g[1]);
    let (i1, i2) = (b1(id), b2(id));
    k.deliver(id, 1, &i1);
    k.deliver(id, 2, &i2);
    k.advance(DAY);
    k.reveal(id, &[1, 2]);
    k.c.publish_delivery(&id, &1, &i1);
    k.c.publish_delivery(&id, &2, &i2);
    id
}

#[test]
fn a_valid_delivery_proof_survives_a_challenge() {
    let k = Kit::ready();
    let id = published(&k, |id| real_items(&k, id, 1, &[1, 2]), |id| real_items(&k, id, 2, &[1, 2]));
    for (g, slot) in [(1u32, 0u32), (1, 1), (2, 0), (2, 1)] {
        assert!(k.c.challenge_item(&id, &g, &slot), "guardian {g} slot {slot}");
        assert!(k.topics_seen().contains(&"item_checked".into()));
    }
    assert_eq!(k.c.violations(&id).len(), 0);
    assert!(k.c.guardians().iter().all(|g| !g.suspended));
    assert_eq!(k.c.status(&id).state, WarrantState::Published);
}

#[test]
fn an_invalid_delivery_proof_is_a_bad_proof_violation_and_suspends_the_guardian() {
    let k = Kit::ready();
    let e = &k.e;
    // Guardian 2 commits to an item whose V is not k_2 * R_e + t * A: the point
    // and the label are right, so publication alone sees nothing wrong.
    let rogue = |id: u32| {
        let mut items = real_items(&k, id, 2, &[1, 2]);
        let mut it = items.get(0).unwrap();
        it.v = add(e, &it.v, &h(e));
        items.set(0, it);
        items
    };
    let id = published(&k, |id| real_items(&k, id, 1, &[1, 2]), rogue);
    assert_eq!(k.c.violations(&id).len(), 0, "publication does not check proofs");

    assert!(!k.c.challenge_item(&id, &2, &0));
    let topics = k.topics_seen();
    assert!(topics.contains(&"scope_violation".into()) && topics.contains(&"guardian_suspended".into()));
    let v = k.c.violations(&id);
    assert_eq!(v.len(), 1);
    let bad = v.get(0).unwrap();
    assert_eq!((bad.guardian, bad.kind, bad.slot, bad.event.clone()), (2, ViolationKind::BadProof, 0, ev(e, 1)));
    let g2 = k.c.guardians().get(1).unwrap();
    assert!(g2.suspended);
    assert_eq!(g2.suspended_in, Some(id));
    assert_eq!(k.c.status(&id).violations, 1);

    assert_eq!(k.c.try_challenge_item(&id, &2, &0).unwrap_err(), err(Error::AlreadyChallenged));
    assert!(k.c.challenge_item(&id, &2, &1), "the other item of guardian 2 is fine");
    assert!(k.c.challenge_item(&id, &1, &0));
    assert_eq!(k.c.violations(&id).len(), 1);

    // Suspended: guardian 2 no longer votes.
    let id2 = k.open(&[3], DAY, HOUR, None);
    assert_eq!(k.c.try_approve(&id2, &k.g[1]).unwrap_err(), err(Error::Suspended));
}

#[test]
fn a_wrong_proof_byte_or_another_warrants_proof_is_caught() {
    let k = Kit::ready();
    let e = &k.e;
    // Guardian 1 reuses for warrant `id` a proof made for another warrant id
    // (its context differs); guardian 2 flips one byte of a response.
    let reused = |id: u32| real_items(&k, id + 100, 1, &[1, 2]);
    let flipped = |id: u32| {
        let mut items = real_items(&k, id, 2, &[1, 2]);
        let mut it = items.get(1).unwrap();
        let mut p = it.proof.to_array();
        p[40] ^= 0x01;
        it.proof = BytesN::from_array(e, &p);
        items.set(1, it);
        items
    };
    let id = published(&k, reused, flipped);
    assert!(!k.c.challenge_item(&id, &1, &0));
    assert!(!k.c.challenge_item(&id, &2, &1));
    let kinds: std::vec::Vec<(u32, ViolationKind, u32)> = k.c.violations(&id).iter().map(|v| (v.guardian, v.kind, v.slot)).collect();
    assert_eq!(kinds, std::vec![(1, ViolationKind::BadProof, 0), (2, ViolationKind::BadProof, 1)]);
}

#[test]
fn an_out_of_scope_item_with_a_valid_proof_is_only_out_of_scope() {
    let k = Kit::ready();
    let id = published(&k, |id| real_items(&k, id, 1, &[1, 2]), |id| real_items(&k, id, 2, &[1, 5]));
    let v = k.c.violations(&id);
    assert_eq!(v.len(), 1);
    assert_eq!(v.get(0).unwrap().kind, ViolationKind::OutOfScope);
    assert!(k.c.challenge_item(&id, &2, &1), "the proof itself is valid for its own R_e");
    assert_eq!(k.c.violations(&id).len(), 1);
}

#[test]
fn challenge_errors_follow_the_documented_order() {
    let k = Kit::ready();
    let id = k.open(&[1, 2], DAY, HOUR, None);
    assert_eq!(k.c.try_challenge_item(&99, &1, &0).unwrap_err(), err(Error::UnknownWarrant));
    k.c.approve(&id, &k.g[0]);
    k.c.approve(&id, &k.g[1]);
    let items = real_items(&k, id, 1, &[1, 2]);
    k.deliver(id, 1, &items);
    assert_eq!(k.c.try_challenge_item(&id, &1, &0).unwrap_err(), err(Error::NoDelivery), "nothing published yet");
    k.advance(DAY);
    k.reveal(id, &[1, 2]);
    k.c.publish_delivery(&id, &1, &items);
    assert_eq!(k.c.try_challenge_item(&id, &2, &0).unwrap_err(), err(Error::NoDelivery));
    assert_eq!(k.c.try_challenge_item(&id, &1, &2).unwrap_err(), err(Error::NoSuchItem));
    assert_eq!(k.c.try_challenge_item(&id, &0, &0).unwrap_err(), err(Error::NoDelivery));

    let private = Kit::with(KitOptions { public_trail: false, ..KitOptions::default() });
    private.dkg();
    assert_eq!(private.c.try_challenge_item(&1, &1, &0).unwrap_err(), err(Error::NoPublicTrail));
}
