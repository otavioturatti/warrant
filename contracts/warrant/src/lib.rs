//! Warrant: a 2-of-3 guardian quorum holds the auditor key of OpenZeppelin's
//! Confidential Tokens (v0.8.0) and opens one transfer at a time, under a
//! warrant, with a public trail.
//!
//! - DKG (Joint-Feldman, 2-of-3, Grumpkin): each guardian posts A_j0, A_j1 and
//!   a Schnorr proof of knowledge of a_j0, checked here; then its shares,
//!   encrypted to the other guardians; then confirms. The third confirmation
//!   computes K = sum A_j0 and K_i on chain and writes K to the unmodified
//!   OpenZeppelin registry, with this contract as `manager`.
//! - Authorities register a Grumpkin key A with a proof of possession checked
//!   here, and are endorsed by two guardians.
//! - A warrant commits to a sealed scope (scope_hash), a legal basis hash, an
//!   expiry, a notice date and an optional sunset. Two approvals decide; each
//!   approving guardian commits to its sealed delivery (bundle_hash).
//! - The authority can ask to extend the notice date under a new court order;
//!   two guardian votes matching the request apply it. From the effective
//!   notice date anyone holding the keys reveals the scope and publishes the
//!   bundles; an item outside the scope (OutOfScope) or with another event's
//!   point (WrongPoint) becomes an on-chain violation and suspends its
//!   guardian, and so does a published delivery proof that does not verify
//!   (BadProof, found by challenge_item with a GLV check that fits the
//!   instruction limit). A trail nobody reveals shows as LATE.
//!
//! The full public interface, with byte encodings, is in INTERFACE.md.
#![no_std]

use soroban_sdk::{
    contract, contractclient, contractimpl, contracttype, panic_with_error, Address, Bytes, BytesN, Env, IntoVal, TryFromVal, Val, Vec,
};

mod events;
pub mod glv;
pub mod grumpkin;
pub mod proofs;
pub mod types;

use events::*;
use grumpkin::Curve;
use proofs::{AUTHORITY_POP_DOMAIN, POK_DOMAIN};
use types::*;

/// The calls Warrant makes into OpenZeppelin's v0.8.0 auditor registry.
#[contractclient(name = "RegistryClient")]
pub trait AuditorRegistry {
    fn get_key(e: Env, auditor_id: u32) -> BytesN<64>;
    fn register_key(e: Env, auditor_id: u32, point: BytesN<64>, operator: Address);
    fn rotate_key(e: Env, auditor_id: u32, new_point: BytesN<64>, operator: Address);
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    // instance
    Config,
    Guardians,
    Epoch,
    KeyEpoch,
    NextId,
    // persistent
    Dkg(u32),
    Dealing(u32, u32),
    GroupKey(u32),
    Authority(Address),
    Warrant(u32),
    Envelope(u32),
    Delivery(u32, u32),
    Scope(u32),
    Published(u32, u32),
    Violations(u32),
    Extensions(u32),
    ExtensionVotes(u32),
    ExtensionRequest(u32),
}

// ------------------------------------------------------------------ storage

fn bump_instance(e: &Env) {
    let to = INSTANCE_TTL.min(e.storage().max_ttl());
    e.storage().instance().extend_ttl(INSTANCE_TTL_THRESHOLD.min(to), to);
}

fn iget<V: TryFromVal<Env, Val>>(e: &Env, k: &DataKey) -> Option<V> {
    e.storage().instance().get(k)
}

fn iset<V: IntoVal<Env, Val>>(e: &Env, k: &DataKey, v: &V) {
    e.storage().instance().set(k, v);
}

fn pget<V: TryFromVal<Env, Val>>(e: &Env, k: &DataKey) -> Option<V> {
    e.storage().persistent().get(k)
}

/// Every write extends the entry to the network's maximum TTL, so the trail
/// outlives the RPC event window.
fn pset<V: IntoVal<Env, Val>>(e: &Env, k: &DataKey, v: &V) {
    e.storage().persistent().set(k, v);
    let max = e.storage().max_ttl();
    e.storage().persistent().extend_ttl(k, max, max);
}

fn or_fail<T>(e: &Env, v: Option<T>, err: Error) -> T {
    v.unwrap_or_else(|| panic_with_error!(e, err))
}

fn config(e: &Env) -> Config {
    iget(e, &DataKey::Config).unwrap()
}

fn guardians(e: &Env) -> Vec<Guardian> {
    iget(e, &DataKey::Guardians).unwrap()
}

fn current_epoch(e: &Env) -> u32 {
    iget(e, &DataKey::Epoch).unwrap()
}

fn load_warrant(e: &Env, id: u32) -> Warrant {
    or_fail(e, pget(e, &DataKey::Warrant(id)), Error::UnknownWarrant)
}

fn save_warrant(e: &Env, id: u32, w: &Warrant) {
    pset(e, &DataKey::Warrant(id), w);
}

fn load_authority(e: &Env, who: &Address) -> Authority {
    or_fail(e, pget(e, &DataKey::Authority(who.clone())), Error::UnknownAuthority)
}

fn now(e: &Env) -> u64 {
    e.ledger().timestamp()
}

fn new_dkg_status(e: &Env, epoch: u32) -> DkgStatus {
    DkgStatus {
        epoch,
        phase: DkgPhase::Collecting,
        posted: Vec::new(e),
        shared: Vec::new(e),
        confirmed: Vec::new(e),
        complaints: Vec::new(e),
    }
}

// ------------------------------------------------------------------ guardians

/// 1-based index of a guardian address.
fn index_of(e: &Env, gs: &Vec<Guardian>, who: &Address) -> u32 {
    for (i, g) in gs.iter().enumerate() {
        if &g.address == who {
            return i as u32 + 1;
        }
    }
    panic_with_error!(e, Error::NotGuardian)
}

/// The signer's guardian index, for any guardian action.
fn signing_guardian(e: &Env, who: &Address) -> u32 {
    who.require_auth();
    index_of(e, &guardians(e), who)
}

/// The signer's guardian index, for votes, extensions and deliveries: a
/// suspended guardian is refused (invariant 6).
fn acting_guardian(e: &Env, who: &Address) -> u32 {
    who.require_auth();
    let gs = guardians(e);
    let i = index_of(e, &gs, who);
    if gs.get(i - 1).unwrap().suspended {
        panic_with_error!(e, Error::Suspended);
    }
    i
}

fn suspend(e: &Env, guardian: u32, warrant: u32) {
    let mut gs = guardians(e);
    let mut g = gs.get(guardian - 1).unwrap();
    if g.suspended {
        return;
    }
    g.suspended = true;
    g.suspended_in = Some(warrant);
    gs.set(guardian - 1, g);
    iset(e, &DataKey::Guardians, &gs);
    GuardianSuspended { guardian, warrant }.publish(e);
}

// ------------------------------------------------------------------ DKG helpers

fn dkg_status(e: &Env, epoch: u32) -> DkgStatus {
    or_fail(e, pget(e, &DataKey::Dkg(epoch)), Error::WrongEpoch)
}

/// The current epoch's status, still collecting.
fn collecting(e: &Env, epoch: u32) -> DkgStatus {
    if epoch != current_epoch(e) {
        panic_with_error!(e, Error::WrongEpoch);
    }
    let st = dkg_status(e, epoch);
    if st.phase != DkgPhase::Collecting {
        panic_with_error!(e, Error::DkgClosed);
    }
    st
}

/// K = sum_j A_j0 and K_i = K + i * sum_j A_j1, from the stored commitments.
fn compute_group_key(e: &Env, epoch: u32) -> GroupKey {
    let c = Curve::new(e);
    let mut k = c.infinity();
    let mut a1_sum = c.infinity();
    for j in 1..=GUARDIANS {
        let d: Dealing = pget(e, &DataKey::Dealing(epoch, j)).unwrap();
        k = c.add_affine(&k, &c.decode(&d.a0).unwrap());
        a1_sum = c.add_affine(&a1_sum, &c.decode(&d.a1).unwrap());
    }
    let key = c.to_bytes(&k);
    let a1 = c.to_affine(&a1_sum);
    let mut verification = Vec::new(e);
    let mut acc = k;
    for _ in 1..=GUARDIANS {
        if let Some(p) = &a1 {
            acc = c.add_affine(&acc, p);
        }
        verification.push_back(c.to_bytes(&acc));
    }
    GroupKey { epoch, key, verification, in_registry: false, rotated: false }
}

/// Writes K for the configured auditor id: rotate_key if the id already has a
/// key, register_key otherwise. `strict` propagates registry errors; otherwise
/// a refusal returns None and leaves nothing changed in the registry.
fn write_key(e: &Env, key: &BytesN<64>, strict: bool) -> Option<bool> {
    let cfg = config(e);
    let reg = RegistryClient::new(e, &cfg.registry);
    let me = e.current_contract_address();
    let exists = matches!(reg.try_get_key(&cfg.auditor_id), Ok(Ok(_)));
    if strict {
        if exists {
            reg.rotate_key(&cfg.auditor_id, key, &me);
        } else {
            reg.register_key(&cfg.auditor_id, key, &me);
        }
        return Some(exists);
    }
    let ok = if exists {
        matches!(reg.try_rotate_key(&cfg.auditor_id, key, &me), Ok(Ok(())))
    } else {
        matches!(reg.try_register_key(&cfg.auditor_id, key, &me), Ok(Ok(())))
    };
    ok.then_some(exists)
}

fn key_written(e: &Env, mut gk: GroupKey, rotated: bool) -> GroupKey {
    gk.in_registry = true;
    gk.rotated = rotated;
    pset(e, &DataKey::GroupKey(gk.epoch), &gk);
    KeySet { epoch: gk.epoch, auditor_id: config(e).auditor_id, key: gk.key.clone(), rotated }.publish(e);
    gk
}

// ------------------------------------------------------------------ warrant helpers

fn is_late(p: &Profile, w: &Warrant, t: u64) -> bool {
    p.public_trail && w.decision == Decision::Approved && w.revealed_at.is_none() && t > w.notice_at.saturating_add(p.grace)
}

fn unpublished(e: &Env, w: &Warrant) -> Vec<u32> {
    let mut out = Vec::new(e);
    for g in w.delivered.iter() {
        if !w.published.contains(g) {
            out.push_back(g);
        }
    }
    out
}

fn list<V: TryFromVal<Env, Val> + IntoVal<Env, Val>>(e: &Env, k: &DataKey) -> Vec<V> {
    pget(e, k).unwrap_or_else(|| Vec::new(e))
}

#[contract]
pub struct WarrantContract;

#[contractimpl]
impl WarrantContract {
    /// Fixed for the life of the instance: no admin, no upgrade.
    pub fn __constructor(e: Env, registry: Address, auditor_id: u32, guardians: Vec<GuardianCard>, profile: Profile, drand: Drand) {
        if guardians.len() != GUARDIANS {
            panic_with_error!(&e, Error::BadGuardians);
        }
        let mut stored: Vec<Guardian> = Vec::new(&e);
        for card in guardians.iter() {
            if card.x25519.to_array() == [0u8; 32] {
                panic_with_error!(&e, Error::BadGuardians);
            }
            for prev in stored.iter() {
                if prev.address == card.address || prev.x25519 == card.x25519 {
                    panic_with_error!(&e, Error::BadGuardians);
                }
            }
            stored.push_back(Guardian { address: card.address, x25519: card.x25519, suspended: false, suspended_in: None });
        }
        if profile.min_notice > profile.max_notice
            || drand.period == 0
            || (!profile.public_trail && profile.sunset != SunsetPolicy::Forbidden)
        {
            panic_with_error!(&e, Error::BadProfile);
        }
        iset(&e, &DataKey::Config, &Config { registry, auditor_id, profile, drand });
        iset(&e, &DataKey::Guardians, &stored);
        iset(&e, &DataKey::Epoch, &1u32);
        iset(&e, &DataKey::NextId, &1u32);
        pset(&e, &DataKey::Dkg(1), &new_dkg_status(&e, 1));
        bump_instance(&e);
    }

    // -------------------------------------------------------------- DKG

    /// Round 1: A_j0 = a_j0*H, A_j1 = a_j1*H and the proof of knowledge of a_j0
    /// over the context `proofs::pok_ctx(epoch, j)`, checked here.
    pub fn post_dkg(e: Env, epoch: u32, guardian: Address, a0: BytesN<64>, a1: BytesN<64>, pok: BytesN<48>) {
        let j = signing_guardian(&e, &guardian);
        let mut st = collecting(&e, epoch);
        if st.posted.contains(j) {
            panic_with_error!(&e, Error::AlreadyPosted);
        }
        let c = Curve::new(&e);
        if c.decode(&a0).is_none() || c.decode(&a1).is_none() {
            panic_with_error!(&e, Error::InvalidPoint);
        }
        if !proofs::verify_schnorr(&e, POK_DOMAIN, &a0, &proofs::pok_ctx(&e, epoch, j), &pok) {
            panic_with_error!(&e, Error::BadProof);
        }
        pset(&e, &DataKey::Dealing(epoch, j), &Dealing { a0: a0.clone(), a1: a1.clone(), pok: pok.clone(), shares: Vec::new(&e) });
        st.posted.push_back(j);
        pset(&e, &DataKey::Dkg(epoch), &st);
        bump_instance(&e);
        DkgRound1 { epoch, dealer: j, a0, a1, pok }.publish(&e);
    }

    /// Round 2: f_j(i) encrypted for each other guardian i (a copy for oneself is allowed).
    pub fn post_dkg_shares(e: Env, epoch: u32, guardian: Address, shares: Vec<EncryptedShare>) {
        let j = signing_guardian(&e, &guardian);
        let mut st = collecting(&e, epoch);
        let mut dealing: Dealing = or_fail(&e, pget(&e, &DataKey::Dealing(epoch, j)), Error::NotPosted);
        if !dealing.shares.is_empty() {
            panic_with_error!(&e, Error::AlreadyPosted);
        }
        if shares.len() < GUARDIANS - 1 || shares.len() > GUARDIANS {
            panic_with_error!(&e, Error::BadShares);
        }
        let mut seen: Vec<u32> = Vec::new(&e);
        for s in shares.iter() {
            let len = s.ciphertext.len();
            if s.to == 0 || s.to > GUARDIANS || seen.contains(s.to) || len == 0 || len > MAX_SHARE_CIPHERTEXT {
                panic_with_error!(&e, Error::BadShares);
            }
            seen.push_back(s.to);
        }
        for i in 1..=GUARDIANS {
            if i != j && !seen.contains(i) {
                panic_with_error!(&e, Error::BadShares);
            }
        }
        dealing.shares = shares.clone();
        pset(&e, &DataKey::Dealing(epoch, j), &dealing);
        st.shared.push_back(j);
        pset(&e, &DataKey::Dkg(epoch), &st);
        bump_instance(&e);
        DkgRound2 { epoch, dealer: j, shares }.publish(&e);
    }

    /// A guardian confirms that every share it received matches the dealer's
    /// commitments. The third confirmation computes K and K_i and tries to
    /// write K to the registry; if the registry refuses (no `manager` role
    /// yet), the epoch stays confirmed and `finalize_key` retries.
    pub fn confirm_dkg(e: Env, epoch: u32, guardian: Address) {
        let i = signing_guardian(&e, &guardian);
        let mut st = collecting(&e, epoch);
        if st.posted.len() < GUARDIANS || st.shared.len() < GUARDIANS {
            panic_with_error!(&e, Error::DkgIncomplete);
        }
        if st.confirmed.contains(i) {
            panic_with_error!(&e, Error::AlreadyConfirmed);
        }
        st.confirmed.push_back(i);
        DkgConfirmed { epoch, guardian: i }.publish(&e);
        if st.confirmed.len() == GUARDIANS {
            st.phase = DkgPhase::Confirmed;
            let gk = compute_group_key(&e, epoch);
            iset(&e, &DataKey::KeyEpoch, &epoch);
            match write_key(&e, &gk.key, false) {
                Some(rotated) => {
                    key_written(&e, gk, rotated);
                }
                None => {
                    KeyPending { epoch, key: gk.key.clone() }.publish(&e);
                    pset(&e, &DataKey::GroupKey(epoch), &gk);
                }
            }
        }
        pset(&e, &DataKey::Dkg(epoch), &st);
        bump_instance(&e);
    }

    /// A guardian reports a share from `against` that does not verify. The
    /// epoch fails and the next one starts from round 1 (no blame is assigned
    /// in this version).
    pub fn complain(e: Env, epoch: u32, guardian: Address, against: u32) {
        let by = signing_guardian(&e, &guardian);
        let mut st = collecting(&e, epoch);
        if against == 0 || against > GUARDIANS {
            panic_with_error!(&e, Error::NotGuardian);
        }
        st.complaints.push_back(Complaint { by, against });
        st.phase = DkgPhase::Failed;
        pset(&e, &DataKey::Dkg(epoch), &st);
        let next = epoch + 1;
        iset(&e, &DataKey::Epoch, &next);
        pset(&e, &DataKey::Dkg(next), &new_dkg_status(&e, next));
        bump_instance(&e);
        DkgComplaint { epoch, by, against, next_epoch: next }.publish(&e);
    }

    /// Anyone: writes the confirmed key of `epoch` to the registry when the
    /// third confirmation could not (registry errors propagate here).
    pub fn finalize_key(e: Env, epoch: u32) -> BytesN<64> {
        let gk: GroupKey = or_fail(&e, pget(&e, &DataKey::GroupKey(epoch)), Error::DkgIncomplete);
        if gk.in_registry {
            panic_with_error!(&e, Error::KeyAlreadySet);
        }
        let rotated = write_key(&e, &gk.key, true).unwrap();
        bump_instance(&e);
        key_written(&e, gk, rotated).key
    }

    // -------------------------------------------------------------- authorities

    /// An authority registers its Grumpkin key A = a*H with a proof of
    /// possession over `proofs::authority_ctx(authority)`, checked here.
    pub fn propose_authority(e: Env, authority: Address, key: BytesN<64>, pop: BytesN<48>, x25519: BytesN<32>, label_hash: BytesN<32>) {
        authority.require_auth();
        let k = DataKey::Authority(authority.clone());
        if e.storage().persistent().has(&k) {
            panic_with_error!(&e, Error::AuthorityExists);
        }
        if Curve::new(&e).decode(&key).is_none() {
            panic_with_error!(&e, Error::InvalidPoint);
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
        };
        pset(&e, &k, &a);
        bump_instance(&e);
        AuthorityProposed { authority, key, x25519, label_hash }.publish(&e);
    }

    /// A guardian endorses an authority; two endorsements make it active.
    pub fn approve_authority(e: Env, guardian: Address, authority: Address) {
        let i = acting_guardian(&e, &guardian);
        let mut a = load_authority(&e, &authority);
        if a.state == AuthorityState::Active {
            panic_with_error!(&e, Error::AuthorityActive);
        }
        if a.approvals.contains(i) {
            panic_with_error!(&e, Error::AlreadyVoted);
        }
        a.approvals.push_back(i);
        AuthorityApproval { authority: authority.clone(), guardian: i }.publish(&e);
        if a.approvals.len() >= THRESHOLD {
            a.state = AuthorityState::Active;
            AuthorityActive { authority: authority.clone(), approvers: a.approvals.clone() }.publish(&e);
        }
        pset(&e, &DataKey::Authority(authority), &a);
        bump_instance(&e);
    }

    // -------------------------------------------------------------- warrants

    /// A registered authority opens a warrant over a sealed scope. Dates are
    /// ledger timestamps: now < expires_at <= notice_at, notice within the
    /// profile, sunset (if the profile allows it) at or after notice. Returns the id.
    #[allow(clippy::too_many_arguments)]
    pub fn open_warrant(
        e: Env,
        authority: Address,
        scope_hash: BytesN<32>,
        legal_basis_hash: BytesN<32>,
        envelope: Bytes,
        notice_at: u64,
        sunset_at: Option<u64>,
        expires_at: u64,
    ) -> u32 {
        authority.require_auth();
        load_authority(&e, &authority);
        let key_epoch: u32 = or_fail(&e, iget(&e, &DataKey::KeyEpoch), Error::KeyNotSet);
        let gk: GroupKey = pget(&e, &DataKey::GroupKey(key_epoch)).unwrap();
        if !gk.in_registry {
            panic_with_error!(&e, Error::KeyNotSet);
        }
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
        let sunset_round = match (p.sunset, sunset_at) {
            (SunsetPolicy::Forbidden, Some(_)) | (SunsetPolicy::Required, None) => panic_with_error!(&e, Error::BadTimes),
            (_, None) => None,
            (_, Some(s)) => {
                if s < notice_at || s <= cfg.drand.genesis {
                    panic_with_error!(&e, Error::BadTimes);
                }
                // First round whose time genesis + (round - 1) * period is at or after s.
                Some((s - cfg.drand.genesis).div_ceil(cfg.drand.period) + 1)
            }
        };
        let id: u32 = iget(&e, &DataKey::NextId).unwrap();
        iset(&e, &DataKey::NextId, &(id + 1));
        let w = Warrant {
            authority: authority.clone(),
            epoch: key_epoch,
            scope_hash: scope_hash.clone(),
            legal_basis_hash: legal_basis_hash.clone(),
            opened_at: t,
            expires_at,
            original_notice_at: notice_at,
            notice_at,
            sunset_at,
            sunset_round,
            approvals: Vec::new(&e),
            rejections: Vec::new(&e),
            decision: Decision::Pending,
            delivered: Vec::new(&e),
            published: Vec::new(&e),
            revealed_at: None,
            late_flagged_at: None,
        };
        save_warrant(&e, id, &w);
        pset(&e, &DataKey::Envelope(id), &envelope);
        bump_instance(&e);
        WarrantOpened { id, authority, scope_hash, legal_basis_hash, expires_at, notice_at, sunset_at, sunset_round }.publish(&e);
        id
    }

    /// A guardian approves. It must have endorsed the authority, unless the
    /// authority is already active. Two approvals approve the warrant.
    pub fn approve(e: Env, id: u32, guardian: Address) {
        let i = acting_guardian(&e, &guardian);
        let mut w = Self::open_for_votes(&e, id, i);
        let a = load_authority(&e, &w.authority);
        if a.state != AuthorityState::Active && !a.approvals.contains(i) {
            panic_with_error!(&e, Error::AuthorityNotApproved);
        }
        w.approvals.push_back(i);
        WarrantVote { id, guardian: i, approve: true }.publish(&e);
        if w.approvals.len() >= THRESHOLD {
            w.decision = Decision::Approved;
            WarrantApproved { id, approvers: w.approvals.clone() }.publish(&e);
        }
        save_warrant(&e, id, &w);
        bump_instance(&e);
    }

    /// A guardian refuses. Two refusals close the warrant.
    pub fn reject(e: Env, id: u32, guardian: Address) {
        let i = acting_guardian(&e, &guardian);
        let mut w = Self::open_for_votes(&e, id, i);
        w.rejections.push_back(i);
        WarrantVote { id, guardian: i, approve: false }.publish(&e);
        if w.rejections.len() >= THRESHOLD {
            w.decision = Decision::Rejected;
            WarrantRejected { id, rejecters: w.rejections.clone() }.publish(&e);
        }
        save_warrant(&e, id, &w);
        bump_instance(&e);
    }

    /// A guardian that approved commits to its sealed delivery: bundle_hash
    /// (see `bundle_hash`) and the envelope. Once per guardian, before expiry.
    pub fn deliver(e: Env, id: u32, guardian: Address, bundle_hash: BytesN<32>, envelope: Bytes) {
        let i = acting_guardian(&e, &guardian);
        let mut w = load_warrant(&e, id);
        if w.decision != Decision::Approved {
            panic_with_error!(&e, Error::NotApproved);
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
        pset(&e, &DataKey::Delivery(id, i), &Delivery { bundle_hash: bundle_hash.clone(), envelope, delivered_at: now(&e) });
        w.delivered.push_back(i);
        save_warrant(&e, id, &w);
        bump_instance(&e);
        DeliveryCommitted { id, guardian: i, bundle_hash }.publish(&e);
    }

    /// A guardian votes for the authority's pending extension request, repeating
    /// its `new_notice_at` and `order_hash`. Two identical votes from guardians
    /// not suspended apply it. Only before the effective notice date, later
    /// than it, at most `max_extension` past the original date and never past
    /// the sunset.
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
        let mut votes: Vec<ExtensionVote> = Vec::new(&e);
        let mut partner: Option<u32> = None;
        for v in list::<ExtensionVote>(&e, &DataKey::ExtensionVotes(id)).iter() {
            if v.guardian == i {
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
                };
                let mut all: Vec<Extension> = list(&e, &DataKey::Extensions(id));
                all.push_back(x);
                pset(&e, &DataKey::Extensions(id), &all);
                pset(&e, &DataKey::ExtensionVotes(id), &Vec::<ExtensionVote>::new(&e));
                e.storage().persistent().remove(&DataKey::ExtensionRequest(id));
                let previous = w.notice_at;
                w.notice_at = new_notice_at;
                save_warrant(&e, id, &w);
                NoticeExtended { id, order_hash, previous_notice_at: previous, new_notice_at, approvers }.publish(&e);
            }
            None => {
                votes.push_back(ExtensionVote { guardian: i, new_notice_at, order_hash: order_hash.clone() });
                pset(&e, &DataKey::ExtensionVotes(id), &votes);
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
            pset(&e, &k, &ExtensionRequest { new_notice_at, order_hash: order_hash.clone(), requested_at: now(&e) });
            pset(&e, &DataKey::ExtensionVotes(id), &Vec::<ExtensionVote>::new(&e));
        }
        bump_instance(&e);
        ExtensionRequested { id, new_notice_at, order_hash }.publish(&e);
    }

    /// Anyone, once a bundle is published: checks the delivery proof of item
    /// `slot` against K_i of the warrant's key epoch, the authority's key A and
    /// the item's own R_e and event (proofs::verify_delivery). A proof that
    /// does not verify is a BadProof violation and suspends the guardian.
    /// Returns whether the proof verified.
    pub fn challenge_item(e: Env, id: u32, guardian: u32, slot: u32) -> bool {
        Self::require_public_trail(&e);
        let w = load_warrant(&e, id);
        let items: Vec<DeliveryItem> = or_fail(&e, pget(&e, &DataKey::Published(id, guardian)), Error::NoDelivery);
        let it = or_fail(&e, items.get(slot), Error::NoSuchItem);
        let mut violations: Vec<Violation> = list(&e, &DataKey::Violations(id));
        if violations.iter().any(|v| v.guardian == guardian && v.slot == slot && v.kind == ViolationKind::BadProof) {
            panic_with_error!(&e, Error::AlreadyChallenged);
        }
        let gk: GroupKey = pget(&e, &DataKey::GroupKey(w.epoch)).unwrap();
        let k_i = gk.verification.get(guardian - 1).unwrap();
        let a = load_authority(&e, &w.authority).key;
        let mut ctx = proofs::delivery_ctx(&e, id, &it.event, &it.r_e);
        ctx.extend_from_array(&guardian.to_be_bytes());
        let valid = proofs::verify_delivery(&e, &k_i, &it.r_e, &a, &it.u, &it.v, &ctx, &it.proof);
        if !valid {
            let kind = ViolationKind::BadProof;
            violations.push_back(Violation { guardian, kind, event: it.event.clone(), slot, recorded_at: now(&e) });
            pset(&e, &DataKey::Violations(id), &violations);
            ScopeViolation { id, guardian, kind, event: it.event.clone(), slot }.publish(&e);
            suspend(&e, guardian, id);
        }
        bump_instance(&e);
        ItemChecked { id, guardian, slot, valid }.publish(&e);
        valid
    }

    /// Anyone holding the scope (the guardians, the authority, or anyone after
    /// the sunset through drand) reveals it, from the effective notice date on.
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
    /// (WrongPoint) is recorded as a violation and suspends the guardian.
    pub fn publish_delivery(e: Env, id: u32, guardian: u32, items: Vec<DeliveryItem>) {
        Self::require_public_trail(&e);
        let mut w = load_warrant(&e, id);
        let scope: RevealedScope = or_fail(&e, pget(&e, &DataKey::Scope(id)), Error::ScopeNotRevealed);
        let d: Delivery = or_fail(&e, pget(&e, &DataKey::Delivery(id, guardian)), Error::NoDelivery);
        if w.published.contains(guardian) {
            panic_with_error!(&e, Error::AlreadyPublished);
        }
        if items.len() > MAX_ITEMS {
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
            suspend(&e, guardian, id);
        }
        let n = items.len();
        pset(&e, &DataKey::Published(id, guardian), &items);
        w.published.push_back(guardian);
        save_warrant(&e, id, &w);
        bump_instance(&e);
        DeliveryPublished { id, guardian, items: n, violations: found }.publish(&e);
    }

    /// Anyone: records on chain, once, that the warrant is LATE (public trail,
    /// approved, notice + grace passed, scope not revealed).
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
        save_warrant(&e, id, &w);
        bump_instance(&e);
        WarrantLate { id, notice_at: w.notice_at, unpublished: missing }.publish(&e);
    }

    // -------------------------------------------------------------- reads

    pub fn config(e: Env) -> Config {
        config(&e)
    }

    pub fn guardians(e: Env) -> Vec<Guardian> {
        guardians(&e)
    }

    /// The current DKG epoch (starts at 1; a complaint moves it on).
    pub fn epoch(e: Env) -> u32 {
        current_epoch(&e)
    }

    pub fn dkg_status(e: Env, epoch: u32) -> DkgStatus {
        dkg_status(&e, epoch)
    }

    pub fn dealing(e: Env, epoch: u32, dealer: u32) -> Dealing {
        or_fail(&e, pget(&e, &DataKey::Dealing(epoch, dealer)), Error::NotPosted)
    }

    /// The confirmed group key, K_1..K_3, and whether it is in the registry.
    pub fn group_key(e: Env) -> GroupKey {
        let epoch: u32 = or_fail(&e, iget(&e, &DataKey::KeyEpoch), Error::KeyNotSet);
        pget(&e, &DataKey::GroupKey(epoch)).unwrap()
    }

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
            sunset_at: w.sunset_at,
            approvals: w.approvals,
            rejections: w.rejections,
            delivered: w.delivered,
            published: w.published,
            unpublished: missing,
            extensions: list::<Extension>(&e, &DataKey::Extensions(id)).len(),
            violations: list::<Violation>(&e, &DataKey::Violations(id)).len(),
        }
    }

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
    /// A pending warrant still within its expiry, on which guardian `i` has not voted.
    fn open_for_votes(e: &Env, id: u32, i: u32) -> Warrant {
        let w = load_warrant(e, id);
        if w.decision != Decision::Pending {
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
    /// and the new date is later, within the profile and not past the sunset.
    fn check_extension(e: &Env, w: &Warrant, new_notice_at: u64) {
        let t = now(e);
        match w.decision {
            Decision::Rejected => panic_with_error!(e, Error::AlreadyDecided),
            Decision::Pending if t > w.expires_at => panic_with_error!(e, Error::Expired),
            _ => {}
        }
        let p = config(e).profile;
        let beyond_sunset = w.sunset_at.is_some_and(|s| new_notice_at > s);
        if t >= w.notice_at
            || new_notice_at <= w.notice_at
            || new_notice_at > w.original_notice_at.saturating_add(p.max_extension)
            || beyond_sunset
        {
            panic_with_error!(e, Error::ExtensionNotAllowed);
        }
    }

    fn require_public_trail(e: &Env) {
        if !config(e).profile.public_trail {
            panic_with_error!(e, Error::NoPublicTrail);
        }
    }
}

#[cfg(test)]
mod test;
