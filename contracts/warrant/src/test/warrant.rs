//! Warrants: dates, votes, deliveries, expiry, extensions and suspension.

extern crate std;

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
    let open = |notice: u64, expires: u64| k.c.try_open_warrant(&k.authority, &sh, &sh, &env, &notice, &expires);

    assert_eq!(open(now + 59, now + 30).unwrap_err(), err(Error::BadTimes), "notice below min_notice");
    assert_eq!(open(now + 91 * DAY, now + HOUR).unwrap_err(), err(Error::BadTimes), "notice above max_notice");
    assert_eq!(open(now + DAY, now + DAY + 1).unwrap_err(), err(Error::BadTimes), "expiry after notice");
    assert_eq!(open(now + DAY, now).unwrap_err(), err(Error::BadTimes), "expiry not in the future");
    assert_eq!(
        k.c.try_open_warrant(&k.authority, &sh, &sh, &envelope(e, MAX_ENVELOPE + 1), &(now + DAY), &(now + HOUR)).unwrap_err(),
        err(Error::EnvelopeTooLarge)
    );
    assert_eq!(k.c.try_open_warrant(&k.stranger, &sh, &sh, &env, &(now + DAY), &(now + HOUR)).unwrap_err(), err(Error::UnknownAuthority));

    let id = open(now + DAY, now + HOUR).unwrap().unwrap();
    assert_eq!(id, 1);
    assert!(k.topics_seen().contains(&"warrant_opened".into()));
    let w = k.c.warrant(&id);
    assert_eq!(w.notice_at, now + DAY);
    assert_eq!(w.original_notice_at, now + DAY);
    assert_eq!(w.epoch, 1);
    assert_eq!(k.c.envelope(&id), env);
    assert_eq!(k.c.warrant_count(), 1);
    assert_eq!(k.c.status(&id).state, WarrantState::Open);
}

#[test]
fn double_approval_is_refused_and_two_approvals_decide() {
    let k = Kit::ready();
    let id = k.open(&[1, 2], DAY, HOUR);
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
    // Guardian 3 may still join the approvers (to deliver: audit C2, below), but not refuse a decided warrant.
    assert_eq!(k.c.try_reject(&id, &k.g[2]).unwrap_err(), err(Error::AlreadyDecided));
    assert_eq!(k.c.try_approve(&99, &k.g[2]).unwrap_err(), err(Error::UnknownWarrant));
}

#[test]
fn two_rejections_close_the_warrant() {
    let k = Kit::ready();
    let id = k.open(&[1], DAY, HOUR);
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
    let id = k.open(&[1], DAY, HOUR);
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
    let id = k.open(&[1], DAY, HOUR);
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
    // Two deliveries serve the warrant: nobody joins the approvers any more.
    assert_eq!(k.c.try_approve(&id, &k.g[2]).unwrap_err(), err(Error::AlreadyDecided));
}

/// The data field `field` of the last event named `name`, as a list of u32.
fn event_u32s(k: &Kit, name: &str, field: &str) -> std::vec::Vec<u32> {
    use soroban_sdk::testutils::Events as _;
    use soroban_sdk::xdr::{ContractEventBody, ScVal};
    let all = k.e.events().all();
    let ev = all
        .events()
        .iter()
        .rev()
        .find(|ev| match &ev.body {
            ContractEventBody::V0(b) => matches!(b.topics.first(), Some(ScVal::Symbol(s)) if s.0.as_slice() == name.as_bytes()),
        })
        .unwrap_or_else(|| panic!("no {name} event"))
        .clone();
    let ContractEventBody::V0(b) = ev.body;
    let ScVal::Map(Some(m)) = b.data else { panic!("{name}: data is not a map") };
    let v = m
        .iter()
        .find(|e| matches!(&e.key, ScVal::Symbol(s) if s.0.as_slice() == field.as_bytes()))
        .unwrap_or_else(|| panic!("{name} has no {field}"));
    let ScVal::Vec(Some(items)) = &v.val else { panic!("{name}.{field} is not a list") };
    items.iter().map(|x| if let ScVal::U32(n) = x { *n } else { panic!("{name}.{field}: not u32") }).collect()
}

#[test]
fn a_guardian_that_votes_first_and_never_delivers_cannot_hold_a_warrant() {
    let k = Kit::ready();
    let e = &k.e;
    let id = k.open(&[1], DAY, HOUR);
    // Guardian 2 votes first, guardian 1 second: the warrant is approved by [2, 1]. Guardian 2 never delivers.
    k.c.approve(&id, &k.g[1]);
    k.c.approve(&id, &k.g[0]);
    assert_eq!(k.c.status(&id).decision, Decision::Approved);
    k.deliver(id, 1, &honest_items(e, &[1], 1));
    // Guardian 3 joins the approved warrant and delivers in place of guardian 2.
    k.c.approve(&id, &k.g[2]);
    assert!(k.topics_seen().contains(&"warrant_vote".into()));
    assert!(!k.topics_seen().contains(&"warrant_approved".into()), "the decision was already made");
    k.deliver(id, 3, &honest_items(e, &[1], 3));
    let st = k.c.status(&id);
    assert_eq!(st.state, WarrantState::Delivered);
    assert_eq!(st.approvals, Vec::from_array(e, [2u32, 1, 3]));
    assert_eq!(st.delivered, Vec::from_array(e, [1u32, 3]));
    // Nobody reveals by notice + grace: LATE names the approver that never delivered.
    k.advance(DAY + HOUR + 1);
    k.c.flag_late(&id);
    assert_eq!(event_u32s(&k, "warrant_late", "undelivered"), std::vec![2u32], "the approver that never delivered");
    assert_eq!(event_u32s(&k, "warrant_late", "unpublished"), std::vec![1u32, 3]);
}

#[test]
fn joining_an_approved_warrant_keeps_the_rules_of_a_vote() {
    let k = Kit::ready();
    let e = &k.e;
    // A guardian that refused the warrant does not join it later.
    let id = k.open(&[1], DAY, HOUR);
    k.c.reject(&id, &k.g[2]);
    k.c.approve(&id, &k.g[0]);
    k.c.approve(&id, &k.g[1]);
    assert_eq!(k.c.try_approve(&id, &k.g[2]).unwrap_err(), err(Error::AlreadyVoted));
    assert_eq!(k.c.try_approve(&id, &k.g[0]).unwrap_err(), err(Error::AlreadyVoted));
    // Nor after the expiry.
    let id2 = k.open(&[2], DAY, HOUR);
    k.c.approve(&id2, &k.g[0]);
    k.c.approve(&id2, &k.g[1]);
    k.advance(HOUR + 1);
    assert_eq!(k.c.try_approve(&id2, &k.g[2]).unwrap_err(), err(Error::Expired));
    let bh = k.bundle_hash(id2, 3, &honest_items(e, &[2], 3));
    assert_eq!(k.c.try_deliver(&id2, &k.g[2], &bh, &envelope(e, 10)).unwrap_err(), err(Error::NotApprover));
}

#[test]
fn an_expired_warrant_takes_no_votes_and_no_deliveries() {
    let k = Kit::ready();
    let id = k.open(&[1], DAY, HOUR);
    k.c.approve(&id, &k.g[0]);
    k.advance(HOUR);
    // The last second of validity still counts.
    k.c.approve(&id, &k.g[1]);
    k.advance(1);
    let items = honest_items(&k.e, &[1], 1);
    let bh = k.bundle_hash(id, 1, &items);
    assert_eq!(k.c.try_deliver(&id, &k.g[0], &bh, &envelope(&k.e, 10)).unwrap_err(), err(Error::Expired));

    let id2 = k.open(&[2], DAY, HOUR);
    k.c.approve(&id2, &k.g[0]);
    k.advance(HOUR + 1);
    assert_eq!(k.c.try_approve(&id2, &k.g[1]).unwrap_err(), err(Error::Expired));
    assert_eq!(k.c.try_reject(&id2, &k.g[1]).unwrap_err(), err(Error::Expired));
    assert_eq!(k.c.status(&id2).state, WarrantState::Expired);
    assert_eq!(k.c.try_extend(&id2, &k.g[0], &(k.now() + 2 * DAY), &BytesN::from_array(&k.e, &[1; 32])).unwrap_err(), err(Error::Expired));
}

#[test]
fn an_extension_needs_the_authoritys_request_and_two_matching_votes_within_the_profile() {
    let k = Kit::ready();
    let e = &k.e;
    let t0 = k.now();
    let id = k.open(&[1], DAY, HOUR);
    k.approve_and_deliver(id, &[1]);
    let order_a = BytesN::from_array(e, &[0xa1; 32]);
    let order_b = BytesN::from_array(e, &[0xb2; 32]);

    // Without a request from the authority, no vote counts.
    assert_eq!(k.c.try_extend(&id, &k.g[0], &(t0 + 5 * DAY), &order_a).unwrap_err(), err(Error::ExtensionNotRequested));
    assert_eq!(k.c.extension_request(&id), None);

    // The request is held to the same bounds: later, and within the profile limit.
    assert_eq!(k.c.try_request_extension(&id, &(t0 + DAY), &order_a).unwrap_err(), err(Error::ExtensionNotAllowed));
    assert_eq!(k.c.try_request_extension(&id, &(t0 + 31 * DAY + 1), &order_a).unwrap_err(), err(Error::ExtensionNotAllowed));
    k.c.request_extension(&id, &(t0 + 5 * DAY), &order_a);
    assert_eq!(k.e.auths()[0].0, k.authority, "request_extension is signed by the warrant's authority");
    assert!(k.topics_seen().contains(&"extension_requested".into()));
    let req = k.c.extension_request(&id).unwrap();
    assert_eq!((req.new_notice_at, req.order_hash.clone(), req.requested_at), (t0 + 5 * DAY, order_a.clone(), t0));

    // Votes for anything other than the request do not count.
    assert_eq!(k.c.try_extend(&id, &k.g[1], &(t0 + 5 * DAY), &order_b).unwrap_err(), err(Error::ExtensionNotRequested));
    assert_eq!(k.c.try_extend(&id, &k.g[2], &(t0 + 6 * DAY), &order_a).unwrap_err(), err(Error::ExtensionNotRequested));
    // One matching vote is not enough.
    k.c.extend(&id, &k.g[0], &(t0 + 5 * DAY), &order_a);
    assert!(k.topics_seen().contains(&"extension_vote".into()));
    assert_eq!(k.c.warrant(&id).notice_at, t0 + DAY);
    assert_eq!(k.c.extension_votes(&id).len(), 1);
    // The same request again keeps the vote; a different request replaces it and clears the votes.
    k.c.request_extension(&id, &(t0 + 5 * DAY), &order_a);
    assert_eq!(k.c.extension_votes(&id).len(), 1);
    k.c.request_extension(&id, &(t0 + 6 * DAY), &order_b);
    assert_eq!(k.c.extension_votes(&id).len(), 0);
    assert_eq!(k.c.try_extend(&id, &k.g[1], &(t0 + 5 * DAY), &order_a).unwrap_err(), err(Error::ExtensionNotRequested));
    // Two matching votes apply it at once.
    k.c.extend(&id, &k.g[2], &(t0 + 6 * DAY), &order_b);
    k.c.extend(&id, &k.g[0], &(t0 + 6 * DAY), &order_b);
    assert!(k.topics_seen().contains(&"notice_extended".into()));
    let w = k.c.warrant(&id);
    assert_eq!(w.notice_at, t0 + 6 * DAY);
    assert_eq!(w.original_notice_at, t0 + DAY);
    let x = k.c.extensions(&id);
    assert_eq!(x.len(), 1);
    let ext = x.get(0).unwrap();
    assert_eq!(ext.order_hash, order_b);
    assert_eq!(ext.previous_notice_at, t0 + DAY);
    assert_eq!(ext.approvers, Vec::from_array(e, [1u32, 3]));
    assert_eq!(k.c.extension_votes(&id).len(), 0, "pending votes are cleared");
    assert_eq!(k.c.extension_request(&id), None, "the request is used up");
    assert_eq!(k.c.status(&id).extensions, 1);
    // A used request does not apply again.
    assert_eq!(k.c.try_extend(&id, &k.g[1], &(t0 + 6 * DAY), &order_b).unwrap_err(), err(Error::ExtensionNotAllowed));

    // Invariant 2 with extensions: the old notice date no longer opens the trail.
    k.at(t0 + DAY + 1);
    assert_eq!(k.c.try_reveal_scope(&id, &scope(e, &[1]), &salt(e, 1)).unwrap_err(), err(Error::NoticeNotReached));
    // After the effective notice date, no more requests or votes.
    k.at(t0 + 6 * DAY);
    assert_eq!(k.c.try_request_extension(&id, &(t0 + 7 * DAY), &order_a).unwrap_err(), err(Error::ExtensionNotAllowed));
    assert_eq!(k.c.try_extend(&id, &k.g[0], &(t0 + 7 * DAY), &order_a).unwrap_err(), err(Error::ExtensionNotAllowed));
    k.reveal(id, &[1]);

    // Profile limit: original notice + max_extension (30 days).
    let t1 = k.now();
    let id2 = k.open(&[2], DAY, HOUR);
    assert_eq!(k.c.try_request_extension(&id2, &(t1 + 31 * DAY + 1), &order_a).unwrap_err(), err(Error::ExtensionNotAllowed));
    k.c.request_extension(&id2, &(t1 + 31 * DAY), &order_a);
    k.c.extend(&id2, &k.g[0], &(t1 + 31 * DAY), &order_a);
    k.c.extend(&id2, &k.g[2], &(t1 + 31 * DAY), &order_a);
    assert_eq!(k.c.warrant(&id2).notice_at, t1 + 31 * DAY);
}

#[test]
fn no_extension_request_on_a_closed_warrant_and_votes_wait_for_the_request_window() {
    let k = Kit::ready();
    let e = &k.e;
    let order = BytesN::from_array(e, &[0xc3; 32]);
    assert_eq!(k.c.try_request_extension(&99, &(k.now() + 2 * DAY), &order).unwrap_err(), err(Error::UnknownWarrant));
    assert_eq!(k.c.try_extension_request(&99).unwrap_err(), err(Error::UnknownWarrant));
    let rejected = k.open(&[1], DAY, HOUR);
    k.c.reject(&rejected, &k.g[0]);
    k.c.reject(&rejected, &k.g[1]);
    assert_eq!(k.c.try_request_extension(&rejected, &(k.now() + 2 * DAY), &order).unwrap_err(), err(Error::AlreadyDecided));
    let pending = k.open(&[2], DAY, HOUR);
    k.c.request_extension(&pending, &(k.now() + 2 * DAY), &order);
    k.advance(HOUR + 1);
    assert_eq!(k.c.try_request_extension(&pending, &(k.now() + 2 * DAY), &order).unwrap_err(), err(Error::Expired));
    assert_eq!(k.c.try_extend(&pending, &k.g[0], &(k.now() + 2 * DAY), &order).unwrap_err(), err(Error::Expired));
    // An approved warrant can be extended while its notice date is ahead, even after the request expiry.
    let t = k.now();
    let approved = k.open(&[3], 2 * DAY, HOUR);
    k.approve_and_deliver(approved, &[3]);
    k.advance(HOUR + 1);
    k.c.request_extension(&approved, &(t + 3 * DAY), &order);
    k.c.extend(&approved, &k.g[0], &(t + 3 * DAY), &order);
    k.c.extend(&approved, &k.g[1], &(t + 3 * DAY), &order);
    assert_eq!(k.c.warrant(&approved).notice_at, t + 3 * DAY);
}

#[test]
fn a_suspended_guardian_cannot_vote_extend_endorse_or_deliver() {
    let k = Kit::ready();
    let e = &k.e;
    // Warrant 2 is approved by guardians 1 and 2 before the suspension.
    let id1 = k.open(&[1], 60, 30);
    let id2 = k.open(&[2], DAY, HOUR);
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
    let id3 = k.open(&[3], DAY, HOUR);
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
