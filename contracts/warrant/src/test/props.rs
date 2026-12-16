//! Property test: random sequences of calls by guardians, the authority and
//! anyone, with time passing, never break the invariants of section 3.4 of
//! the design (numbered I1 to I8 below).

extern crate std;

use std::vec::Vec as StdVec;

use proptest::prelude::*;
use soroban_sdk::{BytesN, Vec};

use super::kit::*;
use crate::types::*;

#[derive(Debug, Clone)]
enum Op {
    Approve(u32),
    Reject(u32),
    Deliver(u32),
    Request(u8),
    Extend(u32, u8),
    Advance(u64),
    Reveal(bool),
    Publish(u32),
    FlagLate,
}

fn op() -> impl Strategy<Value = Op> {
    prop_oneof![
        3 => (1u32..=3).prop_map(Op::Approve),
        1 => (1u32..=3).prop_map(Op::Reject),
        3 => (1u32..=3).prop_map(Op::Deliver),
        1 => (0u8..4).prop_map(Op::Request),
        2 => (1u32..=3, 0u8..4).prop_map(|(g, c)| Op::Extend(g, c)),
        3 => prop_oneof![Just(30u64), Just(HOUR), Just(DAY), Just(3 * DAY), Just(15 * DAY)].prop_map(Op::Advance),
        2 => any::<bool>().prop_map(Op::Reveal),
        3 => (1u32..=3).prop_map(Op::Publish),
        1 => Just(Op::FlagLate),
    ]
}

const SCOPE: [u8; 2] = [1, 2];

/// Guardian 2's bundle depends on the rogue mode: 0 honest, 1 WrongPoint (disguise), 2 OutOfScope.
fn bundle(k: &Kit, g: u32, rogue: u8) -> Vec<DeliveryItem> {
    let e = &k.e;
    match (g, rogue) {
        (2, 1) => Vec::from_array(e, [filler_item(e, ev(e, 1), r_e(e, 3), 2), filler_item(e, ev(e, 2), r_e(e, 2), 2)]),
        (2, 2) => Vec::from_array(e, [filler_item(e, ev(e, 1), r_e(e, 1), 2), filler_item(e, ev(e, 4), r_e(e, 4), 2)]),
        _ => honest_items(e, &SCOPE, g),
    }
}

fn expected_violations(k: &Kit, items: &Vec<DeliveryItem>) -> StdVec<(u32, ViolationKind)> {
    let sc = scope(&k.e, &SCOPE);
    let mut out = StdVec::new();
    for (slot, it) in items.iter().enumerate() {
        match sc.iter().find(|s| s.event == it.event) {
            None => out.push((slot as u32, ViolationKind::OutOfScope)),
            Some(s) if s.r_e != it.r_e => out.push((slot as u32, ViolationKind::WrongPoint)),
            Some(_) => {}
        }
    }
    out
}

fn suspended(k: &Kit, g: u32) -> bool {
    k.c.guardians().get(g - 1).unwrap().suspended
}

fn check_invariants(k: &Kit, id: u32, key: &BytesN<64>) {
    let e = &k.e;
    let w = k.c.warrant(&id);
    let p = profile(e, true);
    let now = k.now();

    // Votes are consistent with the decision.
    for g in w.approvals.iter() {
        assert!(!w.rejections.contains(g));
    }
    assert_eq!(w.decision == Decision::Approved, w.approvals.len() >= 2);
    assert_eq!(w.decision == Decision::Rejected, w.rejections.len() >= 2);
    // I1: deliveries only from approvers of an approved warrant.
    for g in w.delivered.iter() {
        assert!(w.approvals.contains(g), "I1: {g} delivered without approving");
    }
    if !w.delivered.is_empty() {
        assert_eq!(w.decision, Decision::Approved, "I1");
    }
    // I2: no reveal before the effective notice date.
    if let Some(t) = w.revealed_at {
        assert!(t >= w.notice_at, "I2");
    }
    // I3: extensions carry two distinct approvers, stay in the profile and before the sunset.
    let mut prev = w.original_notice_at;
    for x in k.c.extensions(&id).iter() {
        assert_eq!(x.approvers.len(), 2, "I3");
        assert_ne!(x.approvers.get(0), x.approvers.get(1), "I3");
        assert_eq!(x.previous_notice_at, prev, "I3");
        assert!(x.new_notice_at > prev, "I3");
        assert!(x.new_notice_at <= w.original_notice_at + p.max_extension, "I3");
        if let Some(s) = w.sunset_at {
            assert!(x.new_notice_at <= s, "I3");
        }
        prev = x.new_notice_at;
    }
    assert_eq!(prev, w.notice_at, "I3");
    // I4 and I5: published bundles match their commitments; every bad item is a violation and suspends.
    let violations = k.c.violations(&id);
    for g in w.published.iter() {
        let items = k.c.published(&id, &g);
        assert_eq!(k.bundle_hash(id, g, &items), k.c.delivery(&id, &g).bundle_hash, "I4");
        let want = expected_violations(k, &items);
        for (slot, kind) in want.iter() {
            assert!(violations.iter().any(|v| v.guardian == g && v.slot == *slot && v.kind == *kind), "I5: missing violation");
        }
        if !want.is_empty() {
            assert!(suspended(k, g), "I5: not suspended");
        }
        assert_eq!(violations.iter().filter(|v| v.guardian == g).count(), want.len(), "I5: spurious violation");
    }
    // I7: the registry key is the DKG output.
    assert_eq!(&k.reg.get_key(&0), key, "I7");
    // I8: LATE iff approved, public trail, notice + grace passed and no reveal.
    let late = w.decision == Decision::Approved && now > w.notice_at + p.grace && w.revealed_at.is_none();
    assert_eq!(k.c.status(&id).state == WarrantState::Late, late, "I8");
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 32, max_shrink_iters: 64, failure_persistence: None, ..ProptestConfig::default() })]

    #[test]
    fn random_call_sequences_keep_the_invariants(rogue in 0u8..3, ops in proptest::collection::vec(op(), 1..28)) {
        let k = Kit::ready();
        let e = &k.e;
        let key = k.c.group_key().key;
        let id = k.open(&SCOPE, DAY, 2 * HOUR, Some(20 * DAY));
        let order = |c: u8| BytesN::from_array(e, &[c % 2; 32]);
        let target = |w: &Warrant, c: u8| match c {
            0 => w.notice_at + DAY,
            1 => w.notice_at + 2 * DAY,
            2 => w.original_notice_at + 31 * DAY,
            _ => w.sunset_at.unwrap() + 1,
        };
        for op in ops {
            let before = k.c.warrant(&id);
            match op {
                Op::Approve(g) => {
                    let s = suspended(&k, g);
                    let r = k.c.try_approve(&id, &k.g[g as usize - 1]);
                    if s {
                        assert_eq!(r.unwrap_err(), err(Error::Suspended), "I6");
                    }
                }
                Op::Reject(g) => {
                    let s = suspended(&k, g);
                    let r = k.c.try_reject(&id, &k.g[g as usize - 1]);
                    if s {
                        assert_eq!(r.unwrap_err(), err(Error::Suspended), "I6");
                    }
                }
                Op::Deliver(g) => {
                    let s = suspended(&k, g);
                    let items = bundle(&k, g, rogue);
                    let bh = k.bundle_hash(id, g, &items);
                    let r = k.c.try_deliver(&id, &k.g[g as usize - 1], &bh, &envelope(e, 64));
                    if s {
                        assert_eq!(r.unwrap_err(), err(Error::Suspended), "I6");
                    } else if r.is_ok() {
                        assert_eq!(before.decision, Decision::Approved, "I1");
                        assert!(before.approvals.contains(g), "I1");
                        assert!(k.now() <= before.expires_at);
                    }
                }
                Op::Request(c) => {
                    let r = k.c.try_request_extension(&id, &target(&before, c), &order(c));
                    if c >= 2 {
                        assert!(r.is_err(), "I3: request beyond the profile or the sunset");
                    }
                    if r.is_ok() {
                        assert!(k.now() < before.notice_at, "I3: request after notice");
                    }
                }
                Op::Extend(g, c) => {
                    let s = suspended(&k, g);
                    let requested = k.c.extension_request(&id);
                    let r = k.c.try_extend(&id, &k.g[g as usize - 1], &target(&before, c), &order(c));
                    if s {
                        assert_eq!(r.as_ref().err(), Some(&err(Error::Suspended)), "I6");
                    }
                    if c >= 2 {
                        assert!(r.is_err(), "I3: extension beyond the profile or the sunset");
                    }
                    if r.is_ok() {
                        assert!(k.now() < before.notice_at, "I3: extension after notice");
                        let q = requested.expect("I3: a vote counts only under the authority's request");
                        assert_eq!((q.new_notice_at, q.order_hash), (target(&before, c), order(c)), "I3: the vote matches the request");
                    }
                }
                Op::Advance(dt) => k.advance(dt),
                Op::Reveal(good) => {
                    let r = if good {
                        k.c.try_reveal_scope(&id, &scope(e, &SCOPE), &salt(e, 2))
                    } else {
                        k.c.try_reveal_scope(&id, &scope(e, &SCOPE), &salt(e, 3))
                    };
                    if r.is_ok() {
                        assert!(good);
                        assert!(k.now() >= before.notice_at, "I2");
                    }
                }
                Op::Publish(g) => {
                    let items = bundle(&k, g, rogue);
                    let r = k.c.try_publish_delivery(&id, &g, &items);
                    let expect_ok = before.revealed_at.is_some() && before.delivered.contains(g) && !before.published.contains(g);
                    assert_eq!(r.is_ok(), expect_ok, "I4/I5: publication refused or accepted wrongly");
                }
                Op::FlagLate => {
                    let late = k.c.status(&id).state == WarrantState::Late;
                    let r = k.c.try_flag_late(&id);
                    if r.is_ok() {
                        assert!(late, "I8");
                    }
                }
            }
            check_invariants(&k, id, &key);
        }
    }
}
