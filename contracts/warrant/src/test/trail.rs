//! The trail: reveal at the notice date, publication against the commitment,
//! OutOfScope and WrongPoint violations, LATE, profiles without a public
//! trail, and one full cycle with real cryptography.

extern crate std;

use num_bigint::BigUint;
use soroban_sdk::{BytesN, Vec};

use super::kit::*;
use crate::proofs;
use crate::types::*;

#[test]
fn an_oversized_bundle_is_recorded_as_a_violation() {
    // Audit C5: guardian 2 commits to 9 items, the 8 of the scope and one outside it.
    let k = Kit::ready();
    let e = &k.e;
    let all = [1u8, 2, 3, 4, 5, 6, 7, 8];
    // As Kit::open does, with the eight points made outside the contract (one call would exceed the test budget).
    let items = scope(e, &all);
    let sh = e.as_contract(&k.c.address, || proofs::scope_hash(e, &items, &salt(e, 8)));
    let id =
        k.c.open_warrant(&k.authority, &sh, &BytesN::from_array(e, &[0x1b; 32]), &envelope(e, 600), &(k.now() + DAY), &(k.now() + HOUR));
    k.c.approve(&id, &k.g[0]);
    k.c.approve(&id, &k.g[1]);
    let mine = honest_items(e, &all, 1);
    k.deliver(id, 1, &mine);
    let mut nine = honest_items(e, &all, 2);
    nine.push_back(filler_item(e, ev(e, 9), r_e(e, 9), 2));
    k.deliver(id, 2, &nine);
    k.advance(DAY);
    k.reveal(id, &all);
    k.c.publish_delivery(&id, &1, &mine);
    k.c.publish_delivery(&id, &2, &nine);
    let v = k.c.violations(&id);
    assert_eq!(v.len(), 1);
    let x = v.get(0).unwrap();
    assert_eq!((x.guardian, x.kind, x.slot, x.event), (2, ViolationKind::OutOfScope, 8, ev(e, 9)));
    assert!(k.c.guardians().get(1).unwrap().suspended);
    assert_eq!(k.c.published(&id, &2).len(), 9, "the whole bundle is on the trail");
    assert_eq!(k.c.status(&id).state, WarrantState::Published);
}

#[test]
fn the_largest_bundle_an_envelope_holds_is_published_within_the_test_limits() {
    // Every item out of scope: the most violations and events one publication can make.
    let k = Kit::ready();
    let e = &k.e;
    let id = k.open(&[1], DAY, HOUR);
    k.c.approve(&id, &k.g[0]);
    k.c.approve(&id, &k.g[1]);
    let mut big = Vec::new(e);
    for n in 0..MAX_BUNDLE_ITEMS {
        let b = 100 + n as u8;
        big.push_back(filler_item(e, ev(e, b), BytesN::from_array(e, &[b; 64]), 2));
    }
    k.deliver(id, 2, &big);
    k.advance(DAY);
    k.reveal(id, &[1]);
    k.c.publish_delivery(&id, &2, &big);
    assert_eq!(k.c.violations(&id).len(), MAX_BUNDLE_ITEMS);
    assert!(k.c.guardians().get(1).unwrap().suspended);
}

#[test]
fn no_reveal_before_the_notice_date() {
    let k = Kit::ready();
    let e = &k.e;
    let id = k.open(&[1, 2], DAY, HOUR);
    k.approve_and_deliver(id, &[1, 2]);
    assert_eq!(k.c.try_reveal_scope(&id, &scope(e, &[1, 2]), &salt(e, 2)).unwrap_err(), err(Error::NoticeNotReached), "invariant 2");
    k.advance(DAY - 1);
    assert_eq!(k.c.try_reveal_scope(&id, &scope(e, &[1, 2]), &salt(e, 2)).unwrap_err(), err(Error::NoticeNotReached));
    k.advance(1);
    assert_eq!(k.c.try_reveal_scope(&id, &scope(e, &[1, 2]), &salt(e, 9)).unwrap_err(), err(Error::ScopeMismatch));
    assert_eq!(k.c.try_reveal_scope(&id, &scope(e, &[2, 1]), &salt(e, 2)).unwrap_err(), err(Error::ScopeMismatch));
    assert_eq!(k.c.try_reveal_scope(&id, &scope(e, &[1, 2, 3, 4, 5, 6, 7, 8, 9]), &salt(e, 2)).unwrap_err(), err(Error::TooManyItems));
    assert_eq!(k.c.try_scope(&id).unwrap_err(), err(Error::ScopeNotRevealed));
    k.reveal(id, &[1, 2]);
    assert!(k.topics_seen().contains(&"scope_revealed".into()));
    assert_eq!(k.c.scope(&id).items, scope(e, &[1, 2]));
    assert_eq!(k.c.try_reveal_scope(&id, &scope(e, &[1, 2]), &salt(e, 2)).unwrap_err(), err(Error::AlreadyRevealed));
    assert_eq!(k.c.status(&id).state, WarrantState::Revealed);
}

#[test]
fn a_publication_must_match_its_commitment() {
    let k = Kit::ready();
    let e = &k.e;
    let id = k.open(&[1, 2], DAY, HOUR);
    k.approve_and_deliver(id, &[1, 2]);
    let items1 = honest_items(e, &[1, 2], 1);
    assert_eq!(k.c.try_publish_delivery(&id, &1, &items1).unwrap_err(), err(Error::ScopeNotRevealed));
    k.advance(DAY);
    k.reveal(id, &[1, 2]);
    assert_eq!(k.c.try_publish_delivery(&id, &1, &honest_items(e, &[1], 1)).unwrap_err(), err(Error::BundleMismatch), "invariant 4");
    assert_eq!(k.c.try_publish_delivery(&id, &2, &items1).unwrap_err(), err(Error::BundleMismatch), "bound to the guardian index");
    assert_eq!(k.c.try_publish_delivery(&id, &3, &items1).unwrap_err(), err(Error::NoDelivery));
    k.c.publish_delivery(&id, &1, &items1);
    assert!(k.topics_seen().contains(&"delivery_published".into()));
    assert_eq!(k.c.try_publish_delivery(&id, &1, &items1).unwrap_err(), err(Error::AlreadyPublished));
    assert_eq!(k.c.published(&id, &1), items1);
    let st = k.c.status(&id);
    assert_eq!(st.state, WarrantState::Revealed);
    assert_eq!(st.unpublished, Vec::from_array(e, [2u32]));
    k.c.publish_delivery(&id, &2, &honest_items(e, &[1, 2], 2));
    let st = k.c.status(&id);
    assert_eq!(st.state, WarrantState::Published);
    assert_eq!(st.violations, 0);
    assert!(!k.c.guardians().get(0).unwrap().suspended);
}

#[test]
fn out_of_scope_and_wrong_point_items_become_violations_and_suspend_the_guardian() {
    let k = Kit::ready();
    let e = &k.e;
    let id = k.open(&[1], DAY, HOUR);
    k.c.approve(&id, &k.g[0]);
    k.c.approve(&id, &k.g[1]);
    k.deliver(id, 1, &honest_items(e, &[1], 1));
    // The demo's rogue guardian: an item labelled with the scope's event but carrying
    // the point of event 2 (disguise), and an item for event 3, outside the scope.
    let rogue = Vec::from_array(e, [filler_item(e, ev(e, 1), r_e(e, 2), 2), filler_item(e, ev(e, 3), r_e(e, 3), 2)]);
    k.deliver(id, 2, &rogue);
    k.advance(DAY);
    k.reveal(id, &[1]);
    k.c.publish_delivery(&id, &1, &honest_items(e, &[1], 1));
    assert_eq!(k.c.violations(&id).len(), 0);
    // Invariant 5: never refused for its content, always recorded.
    k.c.publish_delivery(&id, &2, &rogue);
    let seen = k.topics_seen();
    assert_eq!(seen.iter().filter(|t| t.as_str() == "scope_violation").count(), 2);
    assert!(seen.contains(&"guardian_suspended".into()));
    let v = k.c.violations(&id);
    assert_eq!(v.len(), 2);
    let v0 = v.get(0).unwrap();
    assert_eq!((v0.guardian, v0.kind, v0.slot, v0.event.clone()), (2, ViolationKind::WrongPoint, 0, ev(e, 1)));
    let v1 = v.get(1).unwrap();
    assert_eq!((v1.guardian, v1.kind, v1.slot, v1.event.clone()), (2, ViolationKind::OutOfScope, 1, ev(e, 3)));
    let gs = k.c.guardians();
    assert!(gs.get(1).unwrap().suspended);
    assert!(!gs.get(0).unwrap().suspended);
    let st = k.c.status(&id);
    assert_eq!(st.state, WarrantState::Published);
    assert_eq!(st.violations, 2);
}

#[test]
fn late_exactly_when_notice_plus_grace_passes_without_a_reveal() {
    let k = Kit::ready();
    let e = &k.e;
    let id = k.open(&[1], DAY, HOUR);
    let notice = k.c.warrant(&id).notice_at;
    // Not approved yet: never LATE (nothing was delivered).
    k.at(notice + HOUR + 1);
    assert_eq!(k.c.status(&id).state, WarrantState::Expired);
    assert_eq!(k.c.try_flag_late(&id).unwrap_err(), err(Error::NotLate));

    let id = k.open(&[1], DAY, HOUR);
    k.approve_and_deliver(id, &[1]);
    let notice = k.c.warrant(&id).notice_at;
    k.at(notice + HOUR);
    assert_eq!(k.c.status(&id).state, WarrantState::Delivered, "invariant 8: not before notice + grace has passed");
    assert_eq!(k.c.try_flag_late(&id).unwrap_err(), err(Error::NotLate));
    k.at(notice + HOUR + 1);
    let st = k.c.status(&id);
    assert_eq!(st.state, WarrantState::Late);
    assert_eq!(st.late_after, Some(notice + HOUR));
    assert_eq!(st.unpublished, Vec::from_array(e, [1u32, 2]));
    k.c.flag_late(&id);
    assert!(k.topics_seen().contains(&"warrant_late".into()));
    assert_eq!(k.c.warrant(&id).late_flagged_at, Some(notice + HOUR + 1));
    assert_eq!(k.c.try_flag_late(&id).unwrap_err(), err(Error::AlreadyFlagged));
    // A late reveal ends LATE; the flag stays on record.
    k.reveal(id, &[1]);
    assert_eq!(k.c.status(&id).state, WarrantState::Revealed);
    for g in [1u32, 2] {
        k.c.publish_delivery(&id, &g, &honest_items(e, &[1], g));
    }
    assert_eq!(k.c.status(&id).state, WarrantState::Published);
    assert!(k.c.warrant(&id).late_flagged_at.is_some());
}

#[test]
fn a_profile_without_public_trail_keeps_everything_off_chain() {
    let k = Kit::with(KitOptions { public_trail: false, ..KitOptions::default() });
    k.dkg();
    k.propose_authority();
    k.c.approve_authority(&k.g[0], &k.authority);
    k.c.approve_authority(&k.g[1], &k.authority);
    let id = k.open(&[1], DAY, HOUR);
    k.approve_and_deliver(id, &[1]);
    k.advance(90 * DAY);
    assert_eq!(k.c.status(&id).state, WarrantState::Delivered);
    assert_eq!(k.c.status(&id).late_after, None);
    assert_eq!(k.c.try_flag_late(&id).unwrap_err(), err(Error::NoPublicTrail));
    assert_eq!(k.c.try_reveal_scope(&id, &scope(&k.e, &[1]), &salt(&k.e, 1)).unwrap_err(), err(Error::NoPublicTrail));
    assert_eq!(k.c.try_publish_delivery(&id, &1, &honest_items(&k.e, &[1], 1)).unwrap_err(), err(Error::NoPublicTrail));
}

/// One warrant end to end with real cryptography: the DKG shares open the
/// event through two encrypted deliveries, exactly as k*R_e, and the
/// published bundles raise no violation.
#[test]
fn full_cycle_opens_exactly_the_scoped_event() {
    let k = Kit::ready();
    let e = &k.e;
    let key = k.c.group_key();
    let id = k.open(&[1], DAY, HOUR);
    let a_pub = k.authority_key();
    let item = scope(e, &[1]).get(0).unwrap();
    let ctx = k.delivery_ctx(id, &item.event, &item.r_e);

    let mut bundles = std::vec::Vec::new();
    for i in [1u32, 2] {
        k.c.approve(&id, &k.g[i as usize - 1]);
    }
    for i in [1u32, 2] {
        let (u, v, proof) = prove_delivery(e, i, &k.share(i), &item.r_e, &a_pub, &ctx, &std::format!("delivery {i}"));
        let mut ictx = ctx.clone();
        ictx.extend_from_array(&i.to_be_bytes());
        let k_i = key.verification.get(i - 1).unwrap();
        assert!(e.as_contract(&k.c.address, || proofs::verify_delivery(e, &k_i, &item.r_e, &a_pub, &u, &v, &ictx, &proof)));
        // The same proof under guardian 3's index or another warrant fails.
        let mut wrong = ctx.clone();
        wrong.extend_from_array(&3u32.to_be_bytes());
        assert!(!e.as_contract(&k.c.address, || proofs::verify_delivery(e, &k_i, &item.r_e, &a_pub, &u, &v, &wrong, &proof)));
        let items = Vec::from_array(e, [DeliveryItem { event: item.event.clone(), r_e: item.r_e.clone(), u, v, proof }]);
        k.deliver(id, i, &items);
        bundles.push(items);
    }

    // The authority: D_i = V - a*U, then S = 2*D_1 - D_2 (Lagrange at 0 for {1, 2}).
    let d = |i: usize| {
        let it = bundles[i].get(0).unwrap();
        sub(e, &it.v, &mul(e, &k.auth_secret, &it.u))
    };
    let s = sub(e, &mul(e, &BigUint::from(2u32), &d(0)), &d(1));
    assert_eq!(s, mul(e, &r_scalar(1), &key.key), "S = k*R_e = r_e*K");
    assert_eq!(s, mul(e, &k.group_secret(), &item.r_e));
    // One partial alone is not k*R_e.
    assert_ne!(d(0), s);

    k.advance(DAY);
    k.reveal(id, &[1]);
    for (i, b) in bundles.iter().enumerate() {
        k.c.publish_delivery(&id, &(i as u32 + 1), b);
    }
    let st = k.c.status(&id);
    assert_eq!(st.state, WarrantState::Published);
    assert_eq!(st.violations, 0);
}

#[test]
fn a_bundle_of_more_items_than_publication_accepts_is_never_published_and_records_nothing() {
    // Verification of Dec 20, N3, declared and not fixed: the envelope is opaque, so a guardian can commit to more than
    // MAX_BUNDLE_ITEMS items (54 with 53 copies of one out-of-scope item fit in a compressed envelope of about 1.2 KB).
    // Publication refuses more than MAX_BUNDLE_ITEMS items and fewer do not match the commitment: the out-of-scope
    // item never becomes a violation, as for a bundle that opens nothing; status and warrant_late list it as unpublished.
    // Fixing it needs a commitment each item can be proven against alone (a Merkle tree), a format change.
    let k = Kit::ready();
    let e = &k.e;
    let id = k.open(&[1], DAY, HOUR);
    k.c.approve(&id, &k.g[0]);
    k.c.approve(&id, &k.g[1]);
    k.deliver(id, 1, &honest_items(e, &[1], 1));
    let mut big = honest_items(e, &[1], 2);
    for _ in 0..MAX_BUNDLE_ITEMS {
        big.push_back(filler_item(e, ev(e, 9), r_e(e, 9), 2));
    }
    let bh = k.bundle_hash(id, 2, &big);
    k.c.deliver(&id, &k.g[1], &bh, &envelope(e, 700));
    k.advance(DAY);
    k.reveal(id, &[1]);
    k.c.publish_delivery(&id, &1, &honest_items(e, &[1], 1));
    assert_eq!(k.c.try_publish_delivery(&id, &2, &big).unwrap_err(), err(Error::TooManyItems));
    let mut first = Vec::new(e);
    for i in 0..MAX_BUNDLE_ITEMS {
        first.push_back(big.get(i).unwrap());
    }
    assert_eq!(k.c.try_publish_delivery(&id, &2, &first).unwrap_err(), err(Error::BundleMismatch));
    assert_eq!(k.c.violations(&id).len(), 0);
    assert!(!k.c.guardians().get(1).unwrap().suspended);
    assert_eq!(k.c.status(&id).unpublished, Vec::from_array(e, [2u32]));
}
