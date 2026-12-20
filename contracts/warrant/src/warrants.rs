//! Authorities and warrants: registration and endorsement of an authority,
//! a warrant's opening, votes, sealed deliveries and notice extensions, and
//! their reads.

use super::*;
use crate::grumpkin::Curve;
use crate::proofs::{self, AUTHORITY_POP_DOMAIN};

#[contractimpl]
impl WarrantContract {
    /// An authority registers its Grumpkin key A = a*H with a proof of
    /// possession over `proofs::authority_ctx(authority)`, checked here, and an
    /// X25519 key of large order for the sealed scope and bundles.
    pub fn propose_authority(e: Env, authority: Address, key: BytesN<64>, pop: BytesN<48>, x25519: BytesN<32>, label_hash: BytesN<32>) {
        authority.require_auth();
        let k = DataKey::Authority(authority.clone());
        if e.storage().persistent().has(&k) {
            panic_with_error!(&e, Error::AuthorityExists);
        }
        if Curve::new(&e).decode(&key).is_none() {
            panic_with_error!(&e, Error::InvalidPoint);
        }
        if low_order_x25519(&x25519) {
            panic_with_error!(&e, Error::BadX25519);
        }
        if !proofs::verify_schnorr(&e, AUTHORITY_POP_DOMAIN, &key, &proofs::authority_ctx(&e, &authority), &pop) {
            panic_with_error!(&e, Error::BadProof);
        }
        let a = Authority {
            key: key.clone(),
            x25519: x25519.clone(),
            label_hash: label_hash.clone(),
            state: AuthorityState::Pending,
            approvals: Vec::new(&e),
            generation: voting_generation(&e),
        };
        pset(&e, &k, &a);
        bump_instance(&e);
        AuthorityProposed { authority, key, x25519, label_hash }.publish(&e);
    }

    /// A guardian endorses an authority; two endorsements from guardians not
    /// suspended make it active. Endorsements given by an earlier set of
    /// guardians (before a redistribution) are dropped, not counted.
    pub fn approve_authority(e: Env, guardian: Address, authority: Address) {
        let i = acting_guardian(&e, &guardian);
        let mut a = load_authority(&e, &authority);
        if a.state == AuthorityState::Active {
            panic_with_error!(&e, Error::AuthorityActive);
        }
        let g = voting_generation(&e);
        if a.generation != g {
            a.approvals = Vec::new(&e);
            a.generation = g;
        }
        if a.approvals.contains(i) {
            panic_with_error!(&e, Error::AlreadyVoted);
        }
        a.approvals.push_back(i);
        AuthorityApproval { authority: authority.clone(), guardian: i }.publish(&e);
        if counted(&e, &a.approvals) >= THRESHOLD {
            a.state = AuthorityState::Active;
            AuthorityActive { authority: authority.clone(), approvers: a.approvals.clone() }.publish(&e);
        }
        pset(&e, &DataKey::Authority(authority), &a);
        bump_instance(&e);
    }

    // -------------------------------------------------------------- warrants

    /// A registered authority opens a warrant over a sealed scope. Dates are
    /// ledger timestamps: now < expires_at <= notice_at, notice within the
    /// profile. Returns the id. (No sunset date: not in this version.)
    pub fn open_warrant(
        e: Env,
        authority: Address,
        scope_hash: BytesN<32>,
        legal_basis_hash: BytesN<32>,
        envelope: Bytes,
        notice_at: u64,
        expires_at: u64,
    ) -> u32 {
        authority.require_auth();
        load_authority(&e, &authority);
        let key_epoch: u32 = or_fail(&e, iget(&e, &DataKey::KeyEpoch), Error::KeyNotSet);
        let gk: GroupKey = pget(&e, &DataKey::GroupKey(key_epoch)).unwrap();
        if !gk.in_registry {
            panic_with_error!(&e, Error::KeyNotSet);
        }
        // The guardian set may change at the end of an approved
        // redistribution: new warrants wait for it to complete or be cancelled.
        no_reshare(&e);
        if envelope.len() > MAX_ENVELOPE {
            panic_with_error!(&e, Error::EnvelopeTooLarge);
        }
        let cfg = config(&e);
        let p = &cfg.profile;
        let t = now(&e);
        if expires_at <= t || expires_at > notice_at {
            panic_with_error!(&e, Error::BadTimes);
        }
        let lead = notice_at - t;
        if lead < p.min_notice || lead > p.max_notice {
            panic_with_error!(&e, Error::BadTimes);
        }
        let id: u32 = iget(&e, &DataKey::NextId).unwrap();
        iset(&e, &DataKey::NextId, &(id + 1));
        let w = Warrant {
            authority: authority.clone(),
            epoch: key_epoch,
            generation: current_generation(&e),
            scope_hash: scope_hash.clone(),
            legal_basis_hash: legal_basis_hash.clone(),
            opened_at: t,
            expires_at,
            original_notice_at: notice_at,
            notice_at,
            approvals: Vec::new(&e),
            rejections: Vec::new(&e),
            decision: Decision::Pending,
            delivered: Vec::new(&e),
            published: Vec::new(&e),
            revealed_at: None,
            late_flagged_at: None,
        };
        save_warrant(&e, id, &w);
        wset(&e, &DataKey::Envelope(id), &envelope);
        bump_instance(&e);
        WarrantOpened { id, authority, scope_hash, legal_basis_hash, expires_at, notice_at }.publish(&e);
        id
    }

    /// A guardian approves. It must have endorsed the authority, unless the
    /// authority is already active. Two approvals from guardians not suspended
    /// approve the warrant (an approval cast before its guardian was suspended
    /// no longer counts). A guardian that has not voted may also join an
    /// approved warrant, until its expiry: it becomes an approver and may
    /// deliver, so an approver that never delivers, or delivers a bundle that
    /// opens nothing, cannot hold the warrant alone (the warrant was already
    /// authorized by two).
    pub fn approve(e: Env, id: u32, guardian: Address) {
        let i = acting_guardian(&e, &guardian);
        let mut w = Self::open_for_votes(&e, id, i, true);
        let a = load_authority(&e, &w.authority);
        if a.state != AuthorityState::Active && !(a.generation == voting_generation(&e) && a.approvals.contains(i)) {
            panic_with_error!(&e, Error::AuthorityNotApproved);
        }
        let joining = w.decision == Decision::Approved;
        w.approvals.push_back(i);
        touch(&e, &DataKey::Envelope(id));
        WarrantVote { id, guardian: i, approve: true }.publish(&e);
        if joining {
            // Its delivery is due now, unless two deliveries already serve the warrant: a redistribution waits for it again.
            if is_pending(&e, &w, now(&e)) {
                add_due(&e, id, w.expires_at);
            }
        } else if counted(&e, &w.approvals) >= THRESHOLD {
            w.decision = Decision::Approved;
            add_due(&e, id, w.expires_at);
            WarrantApproved { id, approvers: w.approvals.clone() }.publish(&e);
        }
        save_warrant(&e, id, &w);
        bump_instance(&e);
    }

    /// A guardian refuses. Two refusals from guardians not suspended close the warrant.
    pub fn reject(e: Env, id: u32, guardian: Address) {
        let i = acting_guardian(&e, &guardian);
        let mut w = Self::open_for_votes(&e, id, i, false);
        w.rejections.push_back(i);
        WarrantVote { id, guardian: i, approve: false }.publish(&e);
        if counted(&e, &w.rejections) >= THRESHOLD {
            w.decision = Decision::Rejected;
            WarrantRejected { id, rejecters: w.rejections.clone() }.publish(&e);
        }
        save_warrant(&e, id, &w);
        bump_instance(&e);
    }

    /// A guardian that approved (before or after the decision) commits to its
    /// sealed delivery: bundle_hash (see `bundle_hash`) and the envelope. Once
    /// per guardian, before expiry.
    pub fn deliver(e: Env, id: u32, guardian: Address, bundle_hash: BytesN<32>, envelope: Bytes) {
        let i = acting_guardian(&e, &guardian);
        let mut w = load_warrant(&e, id);
        if w.decision != Decision::Approved {
            panic_with_error!(&e, Error::NotApproved);
        }
        if w.generation != current_generation(&e) {
            panic_with_error!(&e, Error::EarlierGeneration);
        }
        if !w.approvals.contains(i) {
            panic_with_error!(&e, Error::NotApprover);
        }
        if w.delivered.contains(i) {
            panic_with_error!(&e, Error::AlreadyDelivered);
        }
        if now(&e) > w.expires_at {
            panic_with_error!(&e, Error::Expired);
        }
        if envelope.len() > MAX_ENVELOPE {
            panic_with_error!(&e, Error::EnvelopeTooLarge);
        }
        wset(&e, &DataKey::Delivery(id, i), &Delivery { bundle_hash: bundle_hash.clone(), envelope, delivered_at: now(&e) });
        touch(&e, &DataKey::Envelope(id));
        w.delivered.push_back(i);
        if !is_pending(&e, &w, now(&e)) {
            remove_due(&e, id);
        }
        save_warrant(&e, id, &w);
        bump_instance(&e);
        DeliveryCommitted { id, guardian: i, bundle_hash }.publish(&e);
    }

    /// A guardian votes for the authority's pending extension request, repeating
    /// its `new_notice_at` and `order_hash`. Two identical votes from guardians
    /// not suspended apply it. Only before the effective notice date, later
    /// than it, and at most `max_extension` past the original date.
    pub fn extend(e: Env, id: u32, guardian: Address, new_notice_at: u64, order_hash: BytesN<32>) {
        let i = acting_guardian(&e, &guardian);
        let mut w = load_warrant(&e, id);
        let t = now(&e);
        Self::check_extension(&e, &w, new_notice_at);
        match pget::<ExtensionRequest>(&e, &DataKey::ExtensionRequest(id)) {
            Some(r) if r.new_notice_at == new_notice_at && r.order_hash == order_hash => {}
            _ => panic_with_error!(&e, Error::ExtensionNotRequested),
        }
        let gs = guardians(&e);
        let g = current_generation(&e);
        let mut votes: Vec<ExtensionVote> = Vec::new(&e);
        let mut partner: Option<u32> = None;
        for v in list::<ExtensionVote>(&e, &DataKey::ExtensionVotes(id)).iter() {
            // A vote of an earlier generation does not count for the current set and is dropped.
            if v.guardian == i || v.generation != g {
                continue;
            }
            if v.new_notice_at == new_notice_at && v.order_hash == order_hash && !gs.get(v.guardian - 1).unwrap().suspended {
                partner = Some(v.guardian);
            }
            votes.push_back(v);
        }
        match partner {
            Some(other) => {
                let approvers = Vec::from_array(&e, [other.min(i), other.max(i)]);
                let x = Extension {
                    order_hash: order_hash.clone(),
                    previous_notice_at: w.notice_at,
                    new_notice_at,
                    approvers: approvers.clone(),
                    recorded_at: t,
                    generation: g,
                };
                let mut all: Vec<Extension> = list(&e, &DataKey::Extensions(id));
                all.push_back(x);
                pset(&e, &DataKey::Extensions(id), &all);
                wset(&e, &DataKey::ExtensionVotes(id), &Vec::<ExtensionVote>::new(&e));
                e.storage().persistent().remove(&DataKey::ExtensionRequest(id));
                Self::touch_sealed(&e, id, &w);
                let previous = w.notice_at;
                w.notice_at = new_notice_at;
                save_warrant(&e, id, &w);
                NoticeExtended { id, order_hash, previous_notice_at: previous, new_notice_at, approvers }.publish(&e);
            }
            None => {
                votes.push_back(ExtensionVote { guardian: i, new_notice_at, order_hash: order_hash.clone(), generation: g });
                wset(&e, &DataKey::ExtensionVotes(id), &votes);
                ExtensionVoted { id, guardian: i, new_notice_at, order_hash }.publish(&e);
            }
        }
        bump_instance(&e);
    }

    /// The warrant's authority asks to move the notice date to `new_notice_at`
    /// under a new court order (`order_hash`, SHA-256 of its text). The request
    /// is held to the same bounds as a vote. A different request replaces the
    /// pending one and clears its votes; the same request again keeps them.
    pub fn request_extension(e: Env, id: u32, new_notice_at: u64, order_hash: BytesN<32>) {
        let w = load_warrant(&e, id);
        w.authority.require_auth();
        Self::check_extension(&e, &w, new_notice_at);
        let k = DataKey::ExtensionRequest(id);
        let same = matches!(pget::<ExtensionRequest>(&e, &k), Some(r) if r.new_notice_at == new_notice_at && r.order_hash == order_hash);
        if !same {
            wset(&e, &k, &ExtensionRequest { new_notice_at, order_hash: order_hash.clone(), requested_at: now(&e) });
            wset(&e, &DataKey::ExtensionVotes(id), &Vec::<ExtensionVote>::new(&e));
        }
        Self::touch_sealed(&e, id, &w);
        bump_instance(&e);
        ExtensionRequested { id, new_notice_at, order_hash }.publish(&e);
    }

    // -------------------------------------------------------------- reads

    pub fn authority(e: Env, authority: Address) -> Authority {
        load_authority(&e, &authority)
    }

    pub fn warrant(e: Env, id: u32) -> Warrant {
        load_warrant(&e, id)
    }

    pub fn warrant_count(e: Env) -> u32 {
        iget::<u32>(&e, &DataKey::NextId).unwrap() - 1
    }

    pub fn envelope(e: Env, id: u32) -> Bytes {
        or_fail(&e, pget(&e, &DataKey::Envelope(id)), Error::UnknownWarrant)
    }

    /// The warrant's phase now, by the ledger clock (see WarrantState).
    pub fn status(e: Env, id: u32) -> WarrantStatus {
        let w = load_warrant(&e, id);
        let p = config(&e).profile;
        let t = now(&e);
        let missing = unpublished(&e, &w);
        let state = match w.decision {
            Decision::Rejected => WarrantState::Rejected,
            Decision::Pending if t > w.expires_at => WarrantState::Expired,
            Decision::Pending => WarrantState::Open,
            Decision::Approved if w.revealed_at.is_some() => {
                if !w.delivered.is_empty() && missing.is_empty() {
                    WarrantState::Published
                } else {
                    WarrantState::Revealed
                }
            }
            Decision::Approved if is_late(&p, &w, t) => WarrantState::Late,
            Decision::Approved if w.delivered.len() >= THRESHOLD => WarrantState::Delivered,
            Decision::Approved => WarrantState::Approved,
        };
        WarrantStatus {
            id,
            state,
            decision: w.decision,
            notice_at: w.notice_at,
            late_after: p.public_trail.then(|| w.notice_at.saturating_add(p.grace)),
            approvals: w.approvals,
            rejections: w.rejections,
            delivered: w.delivered,
            published: w.published,
            unpublished: missing,
            extensions: list::<Extension>(&e, &DataKey::Extensions(id)).len(),
            violations: list::<Violation>(&e, &DataKey::Violations(id)).len(),
        }
    }

    pub fn extensions(e: Env, id: u32) -> Vec<Extension> {
        load_warrant(&e, id);
        list(&e, &DataKey::Extensions(id))
    }

    pub fn extension_votes(e: Env, id: u32) -> Vec<ExtensionVote> {
        load_warrant(&e, id);
        list(&e, &DataKey::ExtensionVotes(id))
    }

    /// The authority's pending extension request, if any.
    pub fn extension_request(e: Env, id: u32) -> Option<ExtensionRequest> {
        load_warrant(&e, id);
        pget(&e, &DataKey::ExtensionRequest(id))
    }
}

impl WarrantContract {
    /// A pending warrant still within its expiry, on which guardian `i` has not
    /// voted; with `joining`, also an approved one (also after two deliveries:
    /// one of them may open nothing, and only the authority can tell).
    fn open_for_votes(e: &Env, id: u32, i: u32, joining: bool) -> Warrant {
        let w = load_warrant(e, id);
        no_reshare(e);
        // Votes are stored by index: they never cross a change of the set. A
        // warrant still undecided when its generation ended is not decided.
        if w.generation != current_generation(e) {
            panic_with_error!(e, Error::EarlierGeneration);
        }
        let open = w.decision == Decision::Pending || (joining && w.decision == Decision::Approved);
        if !open {
            panic_with_error!(e, Error::AlreadyDecided);
        }
        if now(e) > w.expires_at {
            panic_with_error!(e, Error::Expired);
        }
        if w.approvals.contains(i) || w.rejections.contains(i) {
            panic_with_error!(e, Error::AlreadyVoted);
        }
        w
    }

    /// Bounds shared by an extension request and a vote: the warrant is not
    /// rejected (nor pending past its expiry), the notice date is still ahead,
    /// and the new date is later and within the profile.
    fn check_extension(e: &Env, w: &Warrant, new_notice_at: u64) {
        let t = now(e);
        match w.decision {
            Decision::Rejected => panic_with_error!(e, Error::AlreadyDecided),
            Decision::Pending if t > w.expires_at => panic_with_error!(e, Error::Expired),
            _ => {}
        }
        let p = config(e).profile;
        if t >= w.notice_at || new_notice_at <= w.notice_at || new_notice_at > w.original_notice_at.saturating_add(p.max_extension) {
            panic_with_error!(e, Error::ExtensionNotAllowed);
        }
    }

    /// Renews the sealed scope and the unpublished deliveries of a warrant
    /// that is still moving (a vote, a delivery, an extension).
    fn touch_sealed(e: &Env, id: u32, w: &Warrant) {
        touch(e, &DataKey::Envelope(id));
        for g in w.delivered.iter() {
            if !w.published.contains(g) {
                touch(e, &DataKey::Delivery(id, g));
            }
        }
    }
}
