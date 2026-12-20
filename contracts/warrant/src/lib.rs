//! Warrant: a 2-of-3 guardian quorum holds the auditor key of OpenZeppelin's
//! Confidential Tokens (v0.8.0) and opens one transfer at a time, under a
//! warrant, with a public trail.
//!
//! - DKG (Joint-Feldman, 2-of-3, Grumpkin): each guardian posts A_j0, A_j1 and
//!   a Schnorr proof of knowledge of a_j0, checked here; then its shares,
//!   encrypted to the other guardians; then confirms. A guardian whose share
//!   does not verify complains once against that dealer; the dealer answers by
//!   revealing the share, checked here against its Feldman commitments: a
//!   bad share or no answer disqualifies the dealer; a matching share closes
//!   the complaint without blame (the contract cannot see inside the box).
//!   A guardian silent for DKG_STEP_WINDOW leaves the set of dealers, and two
//!   confirmations then suffice (dkg_timeout). The last confirmation computes
//!   K = sum A_j0 and K_i over the dealers not disqualified, on chain, unless
//!   the shares revealed in answer to complaints would let one guardian
//!   compute k alone: then the epoch fails and the next one starts.
//! - Registry, v080 mode: this contract holds `manager` in OpenZeppelin's
//!   unmodified registry and writes K. Bound mode (registry with the fix for
//!   OpenZeppelin issue #983): the id is bound to this contract and K needs a
//!   proof of possession, which two guardians produce as a threshold Schnorr
//!   signature (FROST style, pop.rs and pop/frost.rs) with this contract as
//!   the message board;
//!   a partial response that does not verify is pinned on its guardian.
//! - Authorities register a Grumpkin key A with a proof of possession checked
//!   here, and are endorsed by two guardians.
//! - A warrant commits to a sealed scope (scope_hash), a legal basis hash, an
//!   expiry and a notice date. Two approvals decide; each
//!   approving guardian commits to its sealed delivery (bundle_hash).
//! - The authority can ask to extend the notice date under a new court order;
//!   two guardian votes matching the request apply it. From the effective
//!   notice date anyone holding the keys reveals the scope and publishes the
//!   bundles; an item outside the scope (OutOfScope) or with another event's
//!   point (WrongPoint) becomes an on-chain violation and suspends its
//!   guardian, and so does a published delivery proof that does not verify
//!   (BadProof, found by challenge_item with a GLV check that fits the
//!   instruction limit). A trail nobody reveals shows as LATE.
//! - Generations of shares: the key's shares can be redistributed to a new
//!   set of three guardians (or refreshed for the same three) without changing
//!   K or touching the registry. Two current guardians approve; two or three
//!   of them deal their own share k_j with a degree-1 polynomial whose
//!   constant term must be K_j (b0 == K_j, checked here); the three new
//!   guardians confirm over the same dealer set D; the third confirmation sets
//!   K'_i = K + i * sum_{j in D} lambda_j b1_j. Each warrant stays bound to the
//!   generation it was opened in (reshare.rs).
//! - Storage lifetimes are set at deployment (TtlConfig): the trail lives long,
//!   working data (votes, sealed envelopes, DKG and proof-of-possession rounds)
//!   lives short and is renewed on use. Sunset dates (a drand time lock) are not
//!   in this version.
//!
//! The full public interface, with byte encodings, is in INTERFACE.md.
//!
//! Code: this file holds the contract type, its constructor, the storage
//! and the helpers the other modules share (guardians, registry writes, setup
//! reads); dkg.rs the key generation; pop.rs the proof of possession, with
//! its arithmetic in pop/frost.rs; warrants.rs authorities and warrants;
//! trail.rs the public trail; reshare.rs the generations of shares. Curve and proofs: grumpkin.rs, glv.rs, proofs.rs.
#![no_std]

use soroban_sdk::{
    contract, contractclient, contractimpl, contracttype, panic_with_error, Address, Bytes, BytesN, Env, IntoVal, TryFromVal, Val, Vec,
};

mod dkg;
mod events;
pub mod glv;
pub mod grumpkin;
pub mod pop;
pub mod proofs;
pub mod reshare;
mod trail;
pub mod types;
mod warrants;

use events::*;
use types::*;

/// The calls Warrant makes into OpenZeppelin's v0.8.0 auditor registry.
#[contractclient(name = "RegistryClient")]
pub trait AuditorRegistry {
    fn get_key(e: Env, auditor_id: u32) -> BytesN<64>;
    fn register_key(e: Env, auditor_id: u32, point: BytesN<64>, operator: Address);
    fn rotate_key(e: Env, auditor_id: u32, new_point: BytesN<64>, operator: Address);
}

/// The calls Warrant makes into the registry with the fix for OpenZeppelin
/// issue #983 (bound mode): the id is bound to this contract, and every key
/// carries a proof of possession.
#[contractclient(name = "BoundRegistryClient")]
pub trait BoundAuditorRegistry {
    fn get_key(e: Env, auditor_id: u32) -> BytesN<64>;
    fn register_key(e: Env, auditor_id: u32, point: BytesN<64>, proof: KeyPossessionProof);
    fn rotate_key(e: Env, auditor_id: u32, new_point: BytesN<64>, proof: KeyPossessionProof);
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
    Pop(u32),
    PopNonce(BytesN<32>),
    PopProof(u32),
    // generations of shares and redistribution (instance)
    CurrentGeneration,
    NextReshare,
    ActiveReshare,
    // generations of shares and redistribution (persistent)
    Generation(u32),
    Reshare(u32),
    ReshareDealing(u32, u32),
    Departed(Address),
    /// The warrant whose publication suspended this address: a suspension
    /// follows the address into every later generation.
    Suspension(Address),
    /// Approved warrants whose deliveries may still be due, as (id, expires_at):
    /// written when two guardians approve, so its size follows the guardians'
    /// approvals, never the warrants an authority opens.
    DueWarrants,
    /// Until when this guardian may not propose a redistribution again (its
    /// last proposal was cancelled with one approval).
    ReshareCooldown(Address),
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

/// Extends a persistent entry to `ledgers` (clamped to the network maximum)
/// when its TTL is below that; never shortens it.
fn extend(e: &Env, k: &DataKey, ledgers: u32) {
    let to = ledgers.min(e.storage().max_ttl());
    e.storage().persistent().extend_ttl(k, to, to);
}

/// Writes an entry of the accountability trail, kept for `ttl.trail`.
fn pset<V: IntoVal<Env, Val>>(e: &Env, k: &DataKey, v: &V) {
    e.storage().persistent().set(k, v);
    extend(e, k, config(e).ttl.trail);
}

/// Writes working data, kept for `ttl.working` and renewed on use (`touch`).
fn wset<V: IntoVal<Env, Val>>(e: &Env, k: &DataKey, v: &V) {
    e.storage().persistent().set(k, v);
    extend(e, k, config(e).ttl.working);
}

/// Renews working data the contract just used, if it exists.
fn touch(e: &Env, k: &DataKey) {
    if e.storage().persistent().has(k) {
        extend(e, k, config(e).ttl.working);
    }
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

/// How many of `votes` come from guardians not suspended: a vote cast before
/// its guardian was suspended no longer decides anything.
fn counted(e: &Env, votes: &Vec<u32>) -> u32 {
    let gs = guardians(e);
    votes.iter().filter(|g| !gs.get(*g - 1).unwrap().suspended).count() as u32
}

/// X25519 u-coordinates of small order (libsodium's list), compared with the
/// top bit cleared as X25519 does: a box sealed to one of them has a known
/// shared secret, or none at all.
const LOW_ORDER_X25519: [[u8; 32]; 7] = [
    [0; 32],
    [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [
        0xe0, 0xeb, 0x7a, 0x7c, 0x3b, 0x41, 0xb8, 0xae, 0x16, 0x56, 0xe3, 0xfa, 0xf1, 0x9f, 0xc4, 0x6a, 0xda, 0x09, 0x8d, 0xeb, 0x9c, 0x32,
        0xb1, 0xfd, 0x86, 0x62, 0x05, 0x16, 0x5f, 0x49, 0xb8, 0x00,
    ],
    [
        0x5f, 0x9c, 0x95, 0xbc, 0xa3, 0x50, 0x8c, 0x24, 0xb1, 0xd0, 0xb1, 0x55, 0x9c, 0x83, 0xef, 0x5b, 0x04, 0x44, 0x5c, 0xc4, 0x58, 0x1c,
        0x8e, 0x86, 0xd8, 0x22, 0x4e, 0xdd, 0xd0, 0x9f, 0x11, 0x57,
    ],
    [
        0xec, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
        0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x7f,
    ],
    [
        0xed, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
        0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x7f,
    ],
    [
        0xee, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
        0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x7f,
    ],
];

fn low_order_x25519(key: &BytesN<32>) -> bool {
    let mut b = key.to_array();
    b[31] &= 0x7f;
    LOW_ORDER_X25519.contains(&b)
}

/// Three guardian cards with distinct addresses and distinct X25519 keys of
/// large order (BadGuardians otherwise), as stored guardians not suspended.
fn guardians_from_cards(e: &Env, cards: &Vec<GuardianCard>) -> Vec<Guardian> {
    if cards.len() != GUARDIANS {
        panic_with_error!(e, Error::BadGuardians);
    }
    let mut stored: Vec<Guardian> = Vec::new(e);
    for card in cards.iter() {
        if low_order_x25519(&card.x25519) {
            panic_with_error!(e, Error::BadGuardians);
        }
        for prev in stored.iter() {
            if prev.address == card.address || prev.x25519 == card.x25519 {
                panic_with_error!(e, Error::BadGuardians);
            }
        }
        stored.push_back(Guardian { address: card.address, x25519: card.x25519, suspended: false, suspended_in: None });
    }
    stored
}

// ------------------------------------------------------------------ generations

/// The current generation of shares: 0 before the key is made, 1 from the
/// DKG's key on, one more after each completed redistribution.
fn current_generation(e: &Env) -> u32 {
    iget(e, &DataKey::CurrentGeneration).unwrap_or(0)
}

/// The guardians of generation `g`: the live set for the current one, the
/// final state of an earlier one.
fn generation_guardians(e: &Env, g: u32) -> Vec<Guardian> {
    if g >= 1 && g == current_generation(e) {
        return guardians(e);
    }
    let gen: Generation = or_fail(e, pget(e, &DataKey::Generation(g)), Error::UnknownGeneration);
    gen.guardians
}

/// K_1, K_2, K_3 of generation `g`.
fn generation_verification(e: &Env, g: u32) -> Vec<BytesN<64>> {
    let gen: Generation = or_fail(e, pget(e, &DataKey::Generation(g)), Error::UnknownGeneration);
    gen.verification
}

/// When `who` left the guardian set (a completed redistribution without it);
/// None while it is a guardian, or if it never was one.
fn departed_at(e: &Env, who: &Address) -> Option<u64> {
    pget(e, &DataKey::Departed(who.clone()))
}

/// Refuses while an approved redistribution is in progress (two guardians
/// voted for it): votes on warrants and new warrants wait for it to complete
/// or be cancelled, so that no warrant vote crosses a change of the set and
/// no approval leaves a delivery the old set can no longer make. A proposal
/// with one approval holds nothing.
fn no_reshare(e: &Env) {
    if let Some(id) = iget::<u32>(e, &DataKey::ActiveReshare) {
        let r: Reshare = pget(e, &DataKey::Reshare(id)).unwrap();
        if r.phase == ResharePhase::Dealing {
            panic_with_error!(e, Error::ReshareActive);
        }
    }
}

/// The generation whose guardians endorse authorities and vote: generation 0
/// (before the key) and generation 1 have the same three guardians.
fn voting_generation(e: &Env) -> u32 {
    current_generation(e).max(1)
}

/// Suspends the guardian that held index `guardian` in generation `g`, if
/// its address is still in the current set (at whatever index it has now).
fn suspend_from(e: &Env, g: u32, guardian: u32, warrant: u32) {
    let who = generation_guardians(e, g).get(guardian - 1).unwrap().address;
    if let Some(pos) = guardians(e).iter().position(|x| x.address == who) {
        suspend(e, pos as u32 + 1, warrant);
    } else if pget::<u32>(e, &DataKey::Suspension(who.clone())).is_none() {
        // It left the set: the suspension waits for it, should it come back.
        pset(e, &DataKey::Suspension(who.clone()), &warrant);
        GuardianSuspended { guardian: 0, address: who, warrant }.publish(e);
    }
}

fn suspend(e: &Env, guardian: u32, warrant: u32) {
    let mut gs = guardians(e);
    let mut g = gs.get(guardian - 1).unwrap();
    if g.suspended {
        return;
    }
    g.suspended = true;
    g.suspended_in = Some(warrant);
    pset(e, &DataKey::Suspension(g.address.clone()), &warrant);
    let address = g.address.clone();
    gs.set(guardian - 1, g);
    iset(e, &DataKey::Guardians, &gs);
    GuardianSuspended { guardian, address, warrant }.publish(e);
}

// ------------------------------------------------------------------ registry writes

/// Writes K for the configured auditor id: rotate_key if the id already has a
/// key, register_key otherwise. `strict` propagates registry errors; otherwise
/// a refusal returns None and leaves nothing changed in the registry.
fn write_key(e: &Env, key: &BytesN<64>, strict: bool) -> Option<bool> {
    let cfg = config(e);
    if cfg.mode == RegistryMode::Bound {
        let epoch: u32 = iget(e, &DataKey::KeyEpoch).unwrap();
        let p: KeyProof = or_fail(e, pget(e, &DataKey::PopProof(epoch)), Error::NoPopProof);
        return write_key_bound(e, &cfg, key, &KeyPossessionProof { c: p.c, s: p.s }, strict);
    }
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

/// Bound mode: the same, with the proof of possession the registry checks.
fn write_key_bound(e: &Env, cfg: &Config, key: &BytesN<64>, proof: &KeyPossessionProof, strict: bool) -> Option<bool> {
    let reg = BoundRegistryClient::new(e, &cfg.registry);
    let exists = matches!(reg.try_get_key(&cfg.auditor_id), Ok(Ok(_)));
    if strict {
        if exists {
            reg.rotate_key(&cfg.auditor_id, key, proof);
        } else {
            reg.register_key(&cfg.auditor_id, key, proof);
        }
        return Some(exists);
    }
    let ok = if exists {
        matches!(reg.try_rotate_key(&cfg.auditor_id, key, proof), Ok(Ok(())))
    } else {
        matches!(reg.try_register_key(&cfg.auditor_id, key, proof), Ok(Ok(())))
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

/// A warrant that still needs its guardians: approved, before its expiry,
/// delivered by fewer than two guardians, with a delivery still due from an
/// approver that is not suspended. Two deliveries serve it: an approver that
/// never delivers holds nothing then. A redistribution waits for it
/// (WarrantsPending).
fn is_pending(e: &Env, w: &Warrant, t: u64) -> bool {
    if t > w.expires_at {
        return false;
    }
    // An undecided warrant does not block: any account can open one, and its
    // votes cannot cross the change (approve and reject refuse it after).
    match w.decision {
        Decision::Pending | Decision::Rejected => false,
        Decision::Approved => {
            if w.delivered.len() >= THRESHOLD {
                return false;
            }
            let gs = generation_guardians(e, w.generation);
            w.approvals.iter().any(|g| !w.delivered.contains(g) && !gs.get(g - 1).unwrap().suspended)
        }
    }
}

/// Working data: an archived list is restored with the transaction that reads
/// it, never read as empty.
fn save_due(e: &Env, due: &Vec<(u32, u64)>) {
    if due.is_empty() {
        e.storage().persistent().remove(&DataKey::DueWarrants);
    } else {
        wset(e, &DataKey::DueWarrants, due);
    }
}

/// The approved warrants whose deliveries may still be due, without the
/// expired ones (cleaned on every write: an expired entry never counts).
fn due_warrants(e: &Env) -> Vec<(u32, u64)> {
    let t = now(e);
    let mut keep: Vec<(u32, u64)> = Vec::new(e);
    for (id, x) in pget::<Vec<(u32, u64)>>(e, &DataKey::DueWarrants).unwrap_or_else(|| Vec::new(e)).iter() {
        if x >= t {
            keep.push_back((id, x));
        }
    }
    keep
}

/// Two guardians approved warrant `id`, or a third joined it: its deliveries
/// are due until `expires_at`. Listed once.
fn add_due(e: &Env, id: u32, expires_at: u64) {
    let mut due = due_warrants(e);
    if !due.iter().any(|(w, _)| w == id) {
        due.push_back((id, expires_at));
    }
    save_due(e, &due);
}

/// Warrant `id` no longer waits for a delivery.
fn remove_due(e: &Env, id: u32) {
    let mut due = due_warrants(e);
    if let Some(x) = due.iter().position(|(w, _)| w == id) {
        due.remove(x as u32);
    }
    save_due(e, &due);
}

/// Whether a redistribution must wait (WarrantsPending): an approved warrant,
/// not expired, with a delivery due from an approver not suspended. Reads only
/// the warrants two guardians approved.
fn warrants_pending(e: &Env) -> bool {
    let t = now(e);
    due_warrants(e).iter().any(|(id, _)| is_pending(e, &load_warrant(e, id), t))
}

fn list<V: TryFromVal<Env, Val> + IntoVal<Env, Val>>(e: &Env, k: &DataKey) -> Vec<V> {
    pget(e, k).unwrap_or_else(|| Vec::new(e))
}

#[contract]
pub struct WarrantContract;

#[contractimpl]
impl WarrantContract {
    /// Fixed for the life of the instance: no admin, no upgrade.
    /// `options` sets the registry mode (v080 or bound) and the storage
    /// lifetimes (TtlConfig: working at least MIN_WORKING_TTL, trail at least working).
    pub fn __constructor(
        e: Env,
        registry: Address,
        auditor_id: u32,
        guardians: Vec<GuardianCard>,
        profile: Profile,
        options: InstanceOptions,
    ) {
        let stored = guardians_from_cards(&e, &guardians);
        if profile.min_notice > profile.max_notice {
            panic_with_error!(&e, Error::BadProfile);
        }
        let ttl = options.ttl;
        if ttl.working < MIN_WORKING_TTL || ttl.trail < ttl.working {
            panic_with_error!(&e, Error::BadTtl);
        }
        iset(&e, &DataKey::Config, &Config { registry, auditor_id, profile, mode: options.mode, ttl });
        iset(&e, &DataKey::Guardians, &stored);
        iset(&e, &DataKey::Epoch, &1u32);
        iset(&e, &DataKey::NextId, &1u32);
        pset(&e, &DataKey::Dkg(1), &dkg::new_dkg_status(&e, 1));
        bump_instance(&e);
    }

    // -------------------------------------------------------------- reads

    pub fn config(e: Env) -> Config {
        config(&e)
    }

    pub fn guardians(e: Env) -> Vec<Guardian> {
        guardians(&e)
    }

    /// The current DKG epoch (starts at 1; it moves on only when fewer than
    /// two dealers remain qualified).
    pub fn epoch(e: Env) -> u32 {
        current_epoch(&e)
    }
}

#[cfg(test)]
mod test;
