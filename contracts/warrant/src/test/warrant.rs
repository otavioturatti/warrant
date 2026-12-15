//! Warrants: dates, votes, deliveries, expiry, extensions and suspension.

use soroban_sdk::testutils::Address as _;
use soroban_sdk::{Address, BytesN, Vec};

use super::kit::*;
use crate::proofs::AUTHORITY_POP_DOMAIN;
use crate::types::*;

#[test]
fn open_warrant_checks_dates_against_the_profile() {
    let k = Kit::ready();
    let e = &k.e;
    let now = k.now();
    let sh = BytesN::from_array(e, &[1; 32]);
    let env = envelope(e, 100);
    let open =
        |notice: u64, sunset: Option<u64>, expires: u64| k.c.try_open_warrant(&k.authority, &sh, &sh, &env, &notice, &sunset, &expires);

    assert_eq!(open(now + 59, None, now + 30).unwrap_err(), err(Error::BadTimes), "notice below min_notice");
    assert_eq!(open(now + 91 * DAY, None, now + HOUR).unwrap_err(), err(Error::BadTimes), "notice above max_notice");
    assert_eq!(open(now + DAY, None, now + DAY + 1).unwrap_err(), err(Error::BadTimes), "expiry after notice");
    assert_eq!(open(now + DAY, None, now).unwrap_err(), err(Error::BadTimes), "expiry not in the future");
    assert_eq!(open(now + DAY, Some(now + DAY - 1), now + HOUR).unwrap_err(), err(Error::BadTimes), "sunset before notice");
    assert_eq!(
        k.c.try_open_warrant(&k.authority, &sh, &sh, &envelope(e, MAX_ENVELOPE + 1), &(now + DAY), &None, &(now + HOUR)).unwrap_err(),
        err(Error::EnvelopeTooLarge)
    );
    assert_eq!(
        k.c.try_open_warrant(&k.stranger, &sh, &sh, &env, &(now + DAY), &None, &(now + HOUR)).unwrap_err(),
        err(Error::UnknownAuthority)
    );

    let id = open(now + DAY, Some(now + 2 * DAY + 1), now + HOUR).unwrap().unwrap();
    assert_eq!(id, 1);
    assert!(k.topics_seen().contains(&"warrant_opened".into()));
    let w = k.c.warrant(&id);
    assert_eq!(w.notice_at, now + DAY);
    assert_eq!(w.original_notice_at, now + DAY);
    assert_eq!(w.epoch, 1);
    // First quicknet round at or after the sunset: genesis + (round - 1) * 3 >= sunset_at.
    let s = now + 2 * DAY + 1;
    let round = w.sunset_round.unwrap();
    let round_time = QUICKNET_GENESIS + (round - 1) * 3;
    assert!(round_time >= s && round_time < s + 3);
    assert_eq!(k.c.envelope(&id), env);
    assert_eq!(k.c.warrant_count(), 1);
    assert_eq!(k.c.status(&id).state, WarrantState::Open);
}

#[test]
fn double_approval_is_refused_and_two_approvals_decide() {
    let k = Kit::ready();
    let id = k.open(&[1, 2], DAY, HOUR, None);
    k.c.approve(&id, &k.g[0]);
    assert!(k.topics_seen().contains(&"warrant_vote".into()));
    assert_eq!(k.c.try_approve(&id, &k.g[0]).unwrap_err(), err(Error::AlreadyVoted));
    assert_eq!(k.c.try_reject(&id, &k.g[0]).unwrap_err(), err(Error::AlreadyVoted));
    assert_eq!(k.c.status(&id).state, WarrantState::Open);
    k.c.approve(&id, &k.g[1]);
    assert!(k.topics_seen().contains(&"warrant_approved".into()));
    let st = k.c.status(&id);
    assert_eq!(st.decision, Decision::Approved);
    assert_eq!(st.approvals, Vec::from_array(&k.e, [1u32, 2]));
    assert_eq!(k.c.try_approve(&id, &k.g[2]).unwrap_err(), err(Error::AlreadyDecided));
    assert_eq!(k.c.try_reject(&id, &k.g[2]).unwrap_err(), err(Error::AlreadyDecided));
    assert_eq!(k.c.try_approve(&99, &k.g[2]).unwrap_err(), err(Error::UnknownWarrant));
}

#[test]
fn two_rejections_close_the_warrant() {
    let k = Kit::ready();
    let id = k.open(&[1], DAY, HOUR, None);
    k.c.approve(&id, &k.g[0]);
    k.c.reject(&id, &k.g[1]);
    k.c.reject(&id, &k.g[2]);
    assert!(k.topics_seen().contains(&"warrant_rejected".into()));
    assert_eq!(k.c.status(&id).state, WarrantState::Rejected);
    let items = honest_items(&k.e, &[1], 1);
    let bh = k.bundle_hash(id, 1, &items);
    assert_eq!(k.c.try_deliver(&id, &k.g[0], &bh, &envelope(&k.e, 10)).unwrap_err(), err(Error::NotApproved));
}

#[test]
fn a_stranger_is_refused_everywhere() {
    let k = Kit::ready();
    let id = k.open(&[1], DAY, HOUR, None);
    let s = &k.stranger;
    let h32 = BytesN::from_array(&k.e, &[1; 32]);
    assert_eq!(k.c.try_approve(&id, s).unwrap_err(), err(Error::NotGuardian));
    assert_eq!(k.c.try_reject(&id, s).unwrap_err(), err(Error::NotGuardian));
    assert_eq!(k.c.try_deliver(&id, s, &h32, &envelope(&k.e, 10)).unwrap_err(), err(Error::NotGuardian));
    assert_eq!(k.c.try_extend(&id, s, &(k.now() + 2 * DAY), &h32).unwrap_err(), err(Error::NotGuardian));
    assert_eq!(k.c.try_approve_authority(s, &k.authority).unwrap_err(), err(Error::NotGuardian));
}

#[test]
fn only_approvers_deliver_and_only_after_two_approvals() {
    let k = Kit::ready();
    let e = &k.e;
    let id = k.open(&[1], DAY, HOUR, None);
    let items = honest_items(e, &[1], 1);
    let bh = k.bundle_hash(id, 1, &items);
    k.c.approve(&id, &k.g[0]);
    assert_eq!(k.c.try_deliver(&id, &k.g[0], &bh, &envelope(e, 10)).unwrap_err(), err(Error::NotApproved), "invariant 1");
    k.c.approve(&id, &k.g[1]);
    assert_eq!(k.c.try_deliver(&id, &k.g[2], &bh, &envelope(e, 10)).unwrap_err(), err(Error::NotApprover), "invariant 1");
    assert_eq!(k.c.try_deliver(&id, &k.g[0], &bh, &envelope(e, MAX_ENVELOPE + 1)).unwrap_err(), err(Error::EnvelopeTooLarge));
    k.c.deliver(&id, &k.g[0], &bh, &envelope(e, 10));
    assert!(k.topics_seen().contains(&"delivery_committed".into()));
    assert_eq!(k.c.try_deliver(&id, &k.g[0], &bh, &envelope(e, 10)).unwrap_err(), err(Error::AlreadyDelivered));
    assert_eq!(k.c.status(&id).state, WarrantState::Approved);
    k.deliver(id, 2, &honest_items(e, &[1], 2));
    let st = k.c.status(&id);
    assert_eq!(st.state, WarrantState::Delivered);
    assert_eq!(st.delivered, Vec::from_array(e, [1u32, 2]));
    assert_eq!(k.c.delivery(&id, &1).bundle_hash, bh);
    assert_eq!(k.c.try_delivery(&id, &3).unwrap_err(), err(Error::NoDelivery));
}

#[test]
fn an_expired_warrant_takes_no_votes_and_no_deliveries() {
    let k = Kit::ready();
    let id = k.open(&[1], DAY, HOUR, None);
    k.c.approve(&id, &k.g[0]);
    k.advance(HOUR);
    // The last second of validity still counts.
    k.c.approve(&id, &k.g[1]);
    k.advance(1);
    let items = honest_items(&k.e, &[1], 1);
    let bh = k.bundle_hash(id, 1, &items);
    assert_eq!(k.c.try_deliver(&id, &k.g[0], &bh, &envelope(&k.e, 10)).unwrap_err(), err(Error::Expired));

    let id2 = k.open(&[2], DAY, HOUR, None);
    k.c.approve(&id2, &k.g[0]);
    k.advance(HOUR + 1);
    assert_eq!(k.c.try_approve(&id2, &k.g[1]).unwrap_err(), err(Error::Expired));
    assert_eq!(k.c.try_reject(&id2, &k.g[1]).unwrap_err(), err(Error::Expired));
    assert_eq!(k.c.status(&id2).state, WarrantState::Expired);
    assert_eq!(k.c.try_extend(&id2, &k.g[0], &(k.now() + 2 * DAY), &BytesN::from_array(&k.e, &[1; 32])).unwrap_err(), err(Error::Expired));
}

#[test]
fn an_extension_needs_two_identical_votes_within_the_profile_and_the_sunset() {
    let k = Kit::ready();
    let e = &k.e;
    let t0 = k.now();
    let id = k.open(&[1], DAY, HOUR, Some(20 * DAY));
    k.approve_and_deliver(id, &[1]);
    let order_a = BytesN::from_array(e, &[0xa1; 32]);
    let order_b = BytesN::from_array(e, &[0xb2; 32]);

    // Out of bounds: not later, beyond the sunset, beyond the profile limit (checked with no sunset below).
    assert_eq!(k.c.try_extend(&id, &k.g[0], &(t0 + DAY), &order_a).unwrap_err(), err(Error::ExtensionNotAllowed));
    assert_eq!(k.c.try_extend(&id, &k.g[0], &(t0 + 20 * DAY + 1), &order_a).unwrap_err(), err(Error::ExtensionNotAllowed));

    // Same date, different orders: nothing applies. Same order, different dates: nothing applies.
    k.c.extend(&id, &k.g[0], &(t0 + 5 * DAY), &order_a);
    assert!(k.topics_seen().contains(&"extension_vote".into()));
    k.c.extend(&id, &k.g[1], &(t0 + 5 * DAY), &order_b);
    k.c.extend(&id, &k.g[2], &(t0 + 6 * DAY), &order_a);
    assert_eq!(k.c.warrant(&id).notice_at, t0 + DAY);
    assert_eq!(k.c.extensions(&id).len(), 0);
    assert_eq!(k.c.extension_votes(&id).len(), 3);
    // Guardian 2 changes its vote to match guardian 1: applied and recorded.
    k.c.extend(&id, &k.g[1], &(t0 + 5 * DAY), &order_a);
    assert!(k.topics_seen().contains(&"notice_extended".into()));
    let w = k.c.warrant(&id);
    assert_eq!(w.notice_at, t0 + 5 * DAY);
    assert_eq!(w.original_notice_at, t0 + DAY);
    let x = k.c.extensions(&id);
    assert_eq!(x.len(), 1);
    let ext = x.get(0).unwrap();
    assert_eq!(ext.order_hash, order_a);
    assert_eq!(ext.previous_notice_at, t0 + DAY);
    assert_eq!(ext.approvers, Vec::from_array(e, [1u32, 2]));
    assert_eq!(k.c.extension_votes(&id).len(), 0, "pending votes are cleared");
    assert_eq!(k.c.status(&id).extensions, 1);

    // Invariant 2 with extensions: the old notice date no longer opens the trail.
    k.at(t0 + DAY + 1);
    assert_eq!(k.c.try_reveal_scope(&id, &scope(e, &[1]), &salt(e, 1)).unwrap_err(), err(Error::NoticeNotReached));
    // After the effective notice date, no more extensions.
    k.at(t0 + 5 * DAY);
    assert_eq!(k.c.try_extend(&id, &k.g[0], &(t0 + 6 * DAY), &order_a).unwrap_err(), err(Error::ExtensionNotAllowed));
    k.reveal(id, &[1]);

    // Profile limit: original notice + max_extension (30 days).
    let t1 = k.now();
    let id2 = k.open(&[2], DAY, HOUR, None);
    assert_eq!(k.c.try_extend(&id2, &k.g[0], &(t1 + 31 * DAY + 1), &order_a).unwrap_err(), err(Error::ExtensionNotAllowed));
    k.c.extend(&id2, &k.g[0], &(t1 + 31 * DAY), &order_a);
    k.c.extend(&id2, &k.g[2], &(t1 + 31 * DAY), &order_a);
    assert_eq!(k.c.warrant(&id2).notice_at, t1 + 31 * DAY);
}

#[test]
fn a_suspended_guardian_cannot_vote_extend_endorse_or_deliver() {
    let k = Kit::ready();
    let e = &k.e;
    // Warrant 2 is approved by guardians 1 and 2 before the suspension.
    let id1 = k.open(&[1], 60, 30, None);
    let id2 = k.open(&[2], DAY, HOUR, None);
    k.c.approve(&id2, &k.g[0]);
    k.c.approve(&id2, &k.g[1]);
    // Warrant 1: guardian 2 commits an out-of-scope item; publication suspends it.
    k.c.approve(&id1, &k.g[0]);
    k.c.approve(&id1, &k.g[1]);
    let rogue = Vec::from_array(e, [filler_item(e, ev(e, 9), r_e(e, 9), 2)]);
    k.deliver(id1, 2, &rogue);
    k.advance(60);
    k.reveal(id1, &[1]);
    k.c.publish_delivery(&id1, &2, &rogue);
    let g2 = k.c.guardians().get(1).unwrap();
    assert!(g2.suspended);
    assert_eq!(g2.suspended_in, Some(id1));

    let h32 = BytesN::from_array(e, &[1; 32]);
    assert_eq!(k.c.try_deliver(&id2, &k.g[1], &h32, &envelope(e, 10)).unwrap_err(), err(Error::Suspended), "invariant 6");
    assert_eq!(k.c.try_extend(&id2, &k.g[1], &(k.now() + 2 * DAY), &h32).unwrap_err(), err(Error::Suspended));
    let id3 = k.open(&[3], DAY, HOUR, None);
    assert_eq!(k.c.try_approve(&id3, &k.g[1]).unwrap_err(), err(Error::Suspended));
    assert_eq!(k.c.try_reject(&id3, &k.g[1]).unwrap_err(), err(Error::Suspended));
    // Nor endorse a new authority.
    let other = Address::generate(e);
    let s2 = sc("other authority");
    let pop = prove_schnorr(e, AUTHORITY_POP_DOMAIN, &k.authority_ctx(&other), &s2, &sc("n2"));
    k.c.propose_authority(&other, &mul_h(e, &s2), &pop, &BytesN::from_array(e, &[4; 32]), &h32);
    assert_eq!(k.c.try_approve_authority(&k.g[1], &other).unwrap_err(), err(Error::Suspended));
    // Guardians 1 and 3 still decide.
    k.c.approve(&id3, &k.g[0]);
    k.c.approve(&id3, &k.g[2]);
    assert_eq!(k.c.status(&id3).decision, Decision::Approved);
}
