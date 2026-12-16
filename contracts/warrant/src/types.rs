//! Public types of the Warrant contract: configuration, DKG, authorities,
//! warrants, deliveries, violations and the error codes. Every type here is
//! part of the contract spec (INTERFACE.md lists them with their encodings).

use soroban_sdk::{contracterror, contracttype, Address, Bytes, BytesN, Symbol, Vec};

/// Number of guardians and the threshold. Fixed in this version.
pub const GUARDIANS: u32 = 3;
pub const THRESHOLD: u32 = 2;
/// Most items a scope or a delivery bundle may hold.
pub const MAX_ITEMS: u32 = 8;
/// Largest sealed envelope (scope or delivery) accepted, in bytes.
pub const MAX_ENVELOPE: u32 = 16_384;
/// Largest encrypted DKG share accepted, in bytes.
pub const MAX_SHARE_CIPHERTEXT: u32 = 256;
/// Every write keeps the contract instance (and its wasm) alive at least this
/// long: about 30 days of 5-second ledgers. Trail entries (persistent storage)
/// are extended to the network maximum instead. The instance is not extended to
/// the maximum because that also pays rent for the whole wasm (measured on
/// testnet: 286 XLM at deployment); operators extend it explicitly when needed.
pub const INSTANCE_TTL: u32 = 518_400;
/// The instance is extended only when its TTL falls below this (about 15 days).
pub const INSTANCE_TTL_THRESHOLD: u32 = 259_200;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The address is not one of the three guardians.
    NotGuardian = 1,
    /// This guardian already posted this item (DKG round or shares).
    AlreadyPosted = 2,
    /// Not every guardian has posted both DKG rounds, or no confirmed epoch.
    DkgIncomplete = 3,
    /// A point is not canonical, not on Grumpkin, or is the identity.
    InvalidPoint = 4,
    /// No group key has been written to the registry yet.
    KeyNotSet = 5,
    UnknownWarrant = 6,
    /// This guardian already voted on this item.
    AlreadyVoted = 7,
    /// The warrant does not have two approvals.
    NotApproved = 8,
    /// Only a guardian that approved the warrant may deliver.
    NotApprover = 9,
    AlreadyDelivered = 10,
    /// A proof of knowledge or of possession does not verify.
    BadProof = 11,
    /// The group key of this epoch is already in the registry.
    KeyAlreadySet = 12,
    /// Constructor: not three distinct guardians with distinct, non-zero X25519 keys.
    BadGuardians = 13,
    /// The epoch is not the current DKG epoch.
    WrongEpoch = 14,
    /// The current DKG epoch is no longer collecting (confirmed or failed).
    DkgClosed = 15,
    /// The guardian has not posted round 1 yet.
    NotPosted = 16,
    AlreadyConfirmed = 17,
    /// Round 2: recipients or ciphertext sizes are wrong.
    BadShares = 18,
    UnknownAuthority = 19,
    AuthorityExists = 20,
    /// A guardian may approve a warrant only from an active authority or one it endorsed.
    AuthorityNotApproved = 21,
    /// A suspended guardian cannot vote, extend or deliver.
    Suspended = 22,
    /// Dates outside the profile: notice, expiry or sunset.
    BadTimes = 23,
    /// The warrant expired before this call.
    Expired = 24,
    /// The warrant (or authority) was already decided.
    AlreadyDecided = 25,
    /// The effective notice date has not been reached.
    NoticeNotReached = 26,
    /// Extension refused: not later, beyond the profile limit or the sunset, or after notice.
    ExtensionNotAllowed = 27,
    AlreadyRevealed = 28,
    /// The revealed scope does not hash to the committed scope_hash.
    ScopeMismatch = 29,
    /// More than MAX_ITEMS items.
    TooManyItems = 30,
    ScopeNotRevealed = 31,
    /// This guardian has no delivery for this warrant.
    NoDelivery = 32,
    AlreadyPublished = 33,
    /// The published items do not hash to the committed bundle_hash.
    BundleMismatch = 34,
    /// The profile keeps the trail off chain: no reveal, no publication, no LATE.
    NoPublicTrail = 35,
    EnvelopeTooLarge = 36,
    /// flag_late called while the warrant is not LATE.
    NotLate = 37,
    /// Constructor: inconsistent profile or drand parameters.
    BadProfile = 38,
    /// The authority is already active.
    AuthorityActive = 39,
    /// LATE was already flagged for this warrant.
    AlreadyFlagged = 40,
    /// An extension vote that does not match the authority's pending request (or there is none).
    ExtensionNotRequested = 41,
    /// challenge_item: the published bundle has no item at that slot.
    NoSuchItem = 42,
    /// challenge_item: that item was already found invalid.
    AlreadyChallenged = 43,
}

/// A guardian as given to the constructor: its account and its X25519 public key
/// (the "guardian card" printed by `npm run guardian -- init`).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GuardianCard {
    pub address: Address,
    pub x25519: BytesN<32>,
}

/// A guardian as stored. `suspended_in` is the warrant whose publication recorded a violation.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Guardian {
    pub address: Address,
    pub x25519: BytesN<32>,
    pub suspended: bool,
    pub suspended_in: Option<u32>,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum SunsetPolicy {
    Forbidden,
    Optional,
    Required,
}

/// Legal profile of the instance. All durations are in seconds.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Profile {
    pub name: Symbol,
    /// notice_at - opening time must lie in [min_notice, max_notice].
    pub min_notice: u64,
    pub max_notice: u64,
    /// The effective notice date can move at most this far past the original one.
    pub max_extension: u64,
    /// Tolerance after the effective notice date before the warrant shows LATE.
    pub grace: u64,
    pub sunset: SunsetPolicy,
    /// false: the trail goes to a court off chain (no reveal, no publication, no LATE, no sunset).
    pub public_trail: bool,
}

/// drand chain used for sunset seals (quicknet: period 3 s, genesis 1692803367).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Drand {
    pub chain_hash: BytesN<32>,
    pub genesis: u64,
    pub period: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    /// OpenZeppelin v0.8.0 auditor registry; this contract must hold its `manager` role.
    pub registry: Address,
    pub auditor_id: u32,
    pub profile: Profile,
    pub drand: Drand,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum DkgPhase {
    Collecting,
    Confirmed,
    Failed,
}

/// f_j(i) encrypted by dealer j for guardian `to` (X25519 + ChaCha20-Poly1305, format in INTERFACE.md).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EncryptedShare {
    pub to: u32,
    pub ciphertext: Bytes,
}

/// What dealer j posted in an epoch: A_j0, A_j1, the proof of knowledge of a_j0
/// (checked on chain) and, after round 2, its encrypted shares.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Dealing {
    pub a0: BytesN<64>,
    pub a1: BytesN<64>,
    pub pok: BytesN<48>,
    pub shares: Vec<EncryptedShare>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Complaint {
    pub by: u32,
    pub against: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DkgStatus {
    pub epoch: u32,
    pub phase: DkgPhase,
    /// Guardian indices (1-based) that posted round 1, round 2, and confirmed.
    pub posted: Vec<u32>,
    pub shared: Vec<u32>,
    pub confirmed: Vec<u32>,
    pub complaints: Vec<Complaint>,
}

/// K = sum of A_j0 and K_i = sum_j (A_j0 + i * A_j1), computed on chain.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GroupKey {
    pub epoch: u32,
    pub key: BytesN<64>,
    /// K_1, K_2, K_3 in guardian order.
    pub verification: Vec<BytesN<64>>,
    /// The key was written to the registry (register_key or rotate_key).
    pub in_registry: bool,
    /// It replaced an existing key (rotate_key) rather than registering a new id.
    pub rotated: bool,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum AuthorityState {
    Pending,
    Active,
}

/// An authority: Grumpkin key A = a*H with proof of possession checked on chain.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Authority {
    pub key: BytesN<64>,
    pub x25519: BytesN<32>,
    pub label_hash: BytesN<32>,
    pub state: AuthorityState,
    /// Guardians that endorsed this authority.
    pub approvals: Vec<u32>,
}

/// A contract event on the ledger: transaction hash and index of the event in it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EventRef {
    pub tx_hash: BytesN<32>,
    pub event_index: u32,
}

/// One sealed scope entry: the event and its ephemeral point R_e (64 bytes).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ScopeItem {
    pub event: EventRef,
    pub r_e: BytesN<64>,
}

/// One delivered partial: U = t*H, V = k_i*R_e + t*A and the 80-byte proof.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DeliveryItem {
    pub event: EventRef,
    pub r_e: BytesN<64>,
    pub u: BytesN<64>,
    pub v: BytesN<64>,
    pub proof: BytesN<80>,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Decision {
    Pending,
    Approved,
    Rejected,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Warrant {
    pub authority: Address,
    /// DKG epoch whose key was in the registry at opening.
    pub epoch: u32,
    pub scope_hash: BytesN<32>,
    pub legal_basis_hash: BytesN<32>,
    pub opened_at: u64,
    /// Last moment for votes and deliveries.
    pub expires_at: u64,
    pub original_notice_at: u64,
    /// Effective notice date, after extensions.
    pub notice_at: u64,
    pub sunset_at: Option<u64>,
    /// First drand round at or after sunset_at.
    pub sunset_round: Option<u64>,
    pub approvals: Vec<u32>,
    pub rejections: Vec<u32>,
    pub decision: Decision,
    pub delivered: Vec<u32>,
    pub published: Vec<u32>,
    pub revealed_at: Option<u64>,
    pub late_flagged_at: Option<u64>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Delivery {
    pub bundle_hash: BytesN<32>,
    pub envelope: Bytes,
    pub delivered_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RevealedScope {
    pub items: Vec<ScopeItem>,
    pub salt: BytesN<32>,
    pub revealed_at: u64,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum ViolationKind {
    /// The item's event is not in the scope.
    OutOfScope,
    /// The event is in the scope, but the item carries another point than the scope's R_e.
    WrongPoint,
    /// The item's delivery proof does not verify (found by challenge_item).
    BadProof,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Violation {
    pub guardian: u32,
    pub kind: ViolationKind,
    pub event: EventRef,
    /// Position of the item in the published bundle.
    pub slot: u32,
    pub recorded_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Extension {
    pub order_hash: BytesN<32>,
    pub previous_notice_at: u64,
    pub new_notice_at: u64,
    pub approvers: Vec<u32>,
    pub recorded_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ExtensionVote {
    pub guardian: u32,
    pub new_notice_at: u64,
    pub order_hash: BytesN<32>,
}

/// The authority's pending request to move the notice date under a new court
/// order. Guardian votes count only when they match it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ExtensionRequest {
    pub new_notice_at: u64,
    pub order_hash: BytesN<32>,
    pub requested_at: u64,
}

/// Phase of a warrant, computed from storage and the ledger clock.
#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum WarrantState {
    /// Waiting for votes, before expiry.
    Open,
    /// Two approvals, fewer than two deliveries.
    Approved,
    /// Two approvals and at least two deliveries.
    Delivered,
    Rejected,
    /// No decision before expires_at.
    Expired,
    /// Public trail, notice_at + grace passed, scope not revealed.
    Late,
    /// Scope revealed, some delivery not yet published.
    Revealed,
    /// Scope revealed and every delivery published.
    Published,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WarrantStatus {
    pub id: u32,
    pub state: WarrantState,
    pub decision: Decision,
    pub notice_at: u64,
    /// notice_at + grace when the profile has a public trail.
    pub late_after: Option<u64>,
    pub sunset_at: Option<u64>,
    pub approvals: Vec<u32>,
    pub rejections: Vec<u32>,
    pub delivered: Vec<u32>,
    pub published: Vec<u32>,
    /// Guardians that delivered but whose bundle is not published.
    pub unpublished: Vec<u32>,
    pub extensions: u32,
    pub violations: u32,
}
