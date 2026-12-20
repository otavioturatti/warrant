//! The public trail: the scope revealed at the notice date, the published
//! bundles and their violations, the on-chain check of a delivery proof,
//! LATE, and their reads.

use super::*;
use crate::proofs;

#[contractimpl]
impl WarrantContract {
    /// Anyone, once a bundle is published: checks the delivery proof of item
    /// `slot` against K_i of the generation the warrant was opened in, the
    /// authority's key A and the item's own R_e and event
    /// (proofs::verify_delivery). A proof that does not verify is a BadProof
    /// violation and suspends the guardian that held index `guardian` in that
    /// generation, if it is still in the current set. Returns whether the
    /// proof verified.
    pub fn challenge_item(e: Env, id: u32, guardian: u32, slot: u32) -> bool {
        Self::require_public_trail(&e);
        let w = load_warrant(&e, id);
        let items: Vec<DeliveryItem> = or_fail(&e, pget(&e, &DataKey::Published(id, guardian)), Error::NoDelivery);
        let it = or_fail(&e, items.get(slot), Error::NoSuchItem);
        let mut violations: Vec<Violation> = list(&e, &DataKey::Violations(id));
        if violations.iter().any(|v| v.guardian == guardian && v.slot == slot && v.kind == ViolationKind::BadProof) {
            panic_with_error!(&e, Error::AlreadyChallenged);
        }
        // K_i of the generation the warrant was opened in (a later redistribution does not change it).
        let k_i = generation_verification(&e, w.generation).get(guardian - 1).unwrap();
        let a = load_authority(&e, &w.authority).key;
        let mut ctx = proofs::delivery_ctx(&e, id, &it.event, &it.r_e);
        ctx.extend_from_array(&guardian.to_be_bytes());
        let valid = proofs::verify_delivery(&e, &k_i, &it.r_e, &a, &it.u, &it.v, &ctx, &it.proof);
        if !valid {
            let kind = ViolationKind::BadProof;
            violations.push_back(Violation { guardian, kind, event: it.event.clone(), slot, recorded_at: now(&e) });
            pset(&e, &DataKey::Violations(id), &violations);
            ScopeViolation { id, guardian, kind, event: it.event.clone(), slot }.publish(&e);
            suspend_from(&e, w.generation, guardian, id);
        }
        bump_instance(&e);
        ItemChecked { id, guardian, slot, valid }.publish(&e);
        valid
    }

    /// Anyone holding the scope (the guardians or the authority) reveals it,
    /// from the effective notice date on.
    pub fn reveal_scope(e: Env, id: u32, scope: Vec<ScopeItem>, salt: BytesN<32>) {
        Self::require_public_trail(&e);
        let mut w = load_warrant(&e, id);
        if w.revealed_at.is_some() {
            panic_with_error!(&e, Error::AlreadyRevealed);
        }
        let t = now(&e);
        if t < w.notice_at {
            panic_with_error!(&e, Error::NoticeNotReached);
        }
        if scope.len() > MAX_ITEMS {
            panic_with_error!(&e, Error::TooManyItems);
        }
        if proofs::scope_hash(&e, &scope, &salt) != w.scope_hash {
            panic_with_error!(&e, Error::ScopeMismatch);
        }
        let n = scope.len();
        pset(&e, &DataKey::Scope(id), &RevealedScope { items: scope, salt, revealed_at: t });
        w.revealed_at = Some(t);
        save_warrant(&e, id, &w);
        bump_instance(&e);
        ScopeRevealed { id, items: n }.publish(&e);
    }

    /// Anyone holding a guardian's bundle publishes it after the scope is
    /// revealed. It must hash to the guardian's commitment. Items are never
    /// refused for their content: an item whose event is not in the scope
    /// (OutOfScope) or whose point differs from the scope's R_e for that event
    /// (WrongPoint) is recorded as a violation and suspends the guardian. Nor
    /// for their number, up to what an envelope can carry (MAX_BUNDLE_ITEMS):
    /// a bundle larger than any scope is checked item by item, so a guardian
    /// cannot make its own bundle unpublishable by committing to more items.
    pub fn publish_delivery(e: Env, id: u32, guardian: u32, items: Vec<DeliveryItem>) {
        Self::require_public_trail(&e);
        let mut w = load_warrant(&e, id);
        let scope: RevealedScope = or_fail(&e, pget(&e, &DataKey::Scope(id)), Error::ScopeNotRevealed);
        let d: Delivery = or_fail(&e, pget(&e, &DataKey::Delivery(id, guardian)), Error::NoDelivery);
        if w.published.contains(guardian) {
            panic_with_error!(&e, Error::AlreadyPublished);
        }
        if items.len() > MAX_BUNDLE_ITEMS {
            panic_with_error!(&e, Error::TooManyItems);
        }
        if proofs::bundle_hash(&e, id, guardian, &items) != d.bundle_hash {
            panic_with_error!(&e, Error::BundleMismatch);
        }
        let t = now(&e);
        let mut violations: Vec<Violation> = list(&e, &DataKey::Violations(id));
        let mut found = 0u32;
        for (slot, it) in items.iter().enumerate() {
            let kind = match scope.items.iter().find(|s| s.event == it.event) {
                None => Some(ViolationKind::OutOfScope),
                Some(s) if s.r_e != it.r_e => Some(ViolationKind::WrongPoint),
                Some(_) => None,
            };
            if let Some(kind) = kind {
                let slot = slot as u32;
                violations.push_back(Violation { guardian, kind, event: it.event.clone(), slot, recorded_at: t });
                ScopeViolation { id, guardian, kind, event: it.event.clone(), slot }.publish(&e);
                found += 1;
            }
        }
        if found > 0 {
            pset(&e, &DataKey::Violations(id), &violations);
            suspend_from(&e, w.generation, guardian, id);
        }
        let n = items.len();
        pset(&e, &DataKey::Published(id, guardian), &items);
        // The items are public now: the sealed copy is dropped and the
        // commitment joins the trail.
        pset(
            &e,
            &DataKey::Delivery(id, guardian),
            &Delivery { bundle_hash: d.bundle_hash, envelope: Bytes::new(&e), delivered_at: d.delivered_at },
        );
        w.published.push_back(guardian);
        save_warrant(&e, id, &w);
        bump_instance(&e);
        DeliveryPublished { id, guardian, items: n, violations: found }.publish(&e);
    }

    /// Anyone: records on chain, once, that the warrant is LATE (public trail,
    /// approved, notice + grace passed, scope not revealed). The event names
    /// the deliveries not published and the approvers that never delivered.
    pub fn flag_late(e: Env, id: u32) {
        Self::require_public_trail(&e);
        let mut w = load_warrant(&e, id);
        if w.late_flagged_at.is_some() {
            panic_with_error!(&e, Error::AlreadyFlagged);
        }
        let t = now(&e);
        if !is_late(&config(&e).profile, &w, t) {
            panic_with_error!(&e, Error::NotLate);
        }
        w.late_flagged_at = Some(t);
        let missing = unpublished(&e, &w);
        let mut undelivered: Vec<u32> = Vec::new(&e);
        for g in w.approvals.iter() {
            if !w.delivered.contains(g) {
                undelivered.push_back(g);
            }
        }
        save_warrant(&e, id, &w);
        bump_instance(&e);
        WarrantLate { id, notice_at: w.notice_at, unpublished: missing, undelivered }.publish(&e);
    }

    // -------------------------------------------------------------- reads

    pub fn delivery(e: Env, id: u32, guardian: u32) -> Delivery {
        or_fail(&e, pget(&e, &DataKey::Delivery(id, guardian)), Error::NoDelivery)
    }

    pub fn scope(e: Env, id: u32) -> RevealedScope {
        or_fail(&e, pget(&e, &DataKey::Scope(id)), Error::ScopeNotRevealed)
    }

    /// The items a guardian's bundle published (NoDelivery if none were).
    pub fn published(e: Env, id: u32, guardian: u32) -> Vec<DeliveryItem> {
        or_fail(&e, pget(&e, &DataKey::Published(id, guardian)), Error::NoDelivery)
    }

    pub fn violations(e: Env, id: u32) -> Vec<Violation> {
        load_warrant(&e, id);
        list(&e, &DataKey::Violations(id))
    }

    /// The scope commitment for `scope` and `salt` (for clients to check their encoding).
    pub fn scope_hash(e: Env, scope: Vec<ScopeItem>, salt: BytesN<32>) -> BytesN<32> {
        proofs::scope_hash(&e, &scope, &salt)
    }

    /// The bundle commitment of guardian `guardian` in warrant `id` (for clients to check their encoding).
    pub fn bundle_hash(e: Env, id: u32, guardian: u32, items: Vec<DeliveryItem>) -> BytesN<32> {
        proofs::bundle_hash(&e, id, guardian, &items)
    }
}

impl WarrantContract {
    fn require_public_trail(e: &Env) {
        if !config(e).profile.public_trail {
            panic_with_error!(e, Error::NoPublicTrail);
        }
    }
}
