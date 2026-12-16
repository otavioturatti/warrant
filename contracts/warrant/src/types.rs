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
/// long: about 30 days of 5-second ledgers. The instance is not extended to
/// the maximum because that also pays rent for the whole wasm (measured on
/// testnet: 286 XLM at deployment); operators extend it explicitly when needed.
pub const INSTANCE_TTL: u32 = 518_400;
/// The instance is extended only when its TTL falls below this (about 15 days).
pub const INSTANCE_TTL_THRESHOLD: u32 = 259_200;
/// Default TTL of the accountability trail: the network maximum (clamped by the host).
pub const DEFAULT_TRAIL_TTL: u32 = u32::MAX;
/// Default TTL of working data (votes, sealed envelopes before publication,
/// DKG rounds, proof-of-possession rounds): about 30 days, renewed on use.
pub const DEFAULT_WORKING_TTL: u32 = 518_400;
/// Shortest working TTL an instance accepts (about one day).
pub const MIN_WORKING_TTL: u32 = 17_280;
/// Seconds an accused dealer has to answer a DKG complaint before anyone may
/// resolve it against the dealer.
pub const DKG_ANSWER_WINDOW: u64 = 86_400;
/// Seconds after which a proof-of-possession session nobody finished can be
/// restarted with fresh nonces (counted from the opening of the session, then
/// from the moment its signer set is fixed).
pub const POP_SESSION_TIMEOUT: u64 = 3_600;
/// Seconds without any change to a DKG epoch after which anyone may call
/// `dkg_timeout`: the guardians that did not take their due step leave the
/// set of dealers, or two confirmations are enough to make the key.
pub const DKG_STEP_WINDOW: u64 = 86_400;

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
    /// Constructor: not three distinct guardians with distinct X25519 keys of large order.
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
    /// Dates outside the profile: notice or expiry.
    BadTimes = 23,
    /// The warrant expired before this call.
    Expired = 24,
    /// The warrant (or authority) was already decided.
    AlreadyDecided = 25,
    /// The effective notice date has not been reached.
    NoticeNotReached = 26,
    /// Extension refused: not later, beyond the profile limit, or after notice.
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
    /// Constructor: inconsistent profile.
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
    /// Constructor: the TTL configuration is out of range.
    BadTtl = 44,
    /// A complaint from this guardian against that dealer already exists in this epoch.
    AlreadyComplained = 45,
    /// No open complaint matches (or it was already resolved).
    NoComplaint = 46,
    /// The accused dealer still has time to answer the complaint.
    AnswerWindowOpen = 47,
    /// A complaint is still open: nobody can confirm the epoch yet.
    ComplaintOpen = 48,
    /// The instance is not in the mode this call needs (v080 or bound).
    WrongMode = 49,
    /// No proof-of-possession session is collecting or waiting for this step.
    PopNotOpen = 50,
    /// The guardian is not a signer of this session, or already acted in it.
    NotSigner = 51,
    /// A nonce commitment was already used in an earlier session.
    NonceReused = 52,
    /// The guardian was blamed for a wrong partial response in this epoch.
    Blamed = 53,
    /// The session is still within its timeout.
    PopSessionActive = 54,
    /// No complete proof of possession exists for this epoch.
    NoPopProof = 55,
    /// dkg_timeout: the epoch changed less than DKG_STEP_WINDOW seconds ago.
    DkgActive = 56,
    /// The guardian left the set of dealers of this epoch (dkg_timeout); it can no longer deal.
    Disqualified = 57,
    /// propose_authority: the X25519 key is zero or of small order.
    BadX25519 = 58,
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
    /// false: the trail goes to a court off chain (no reveal, no publication, no LATE).
    pub public_trail: bool,
}

/// How the auditor key reaches the registry.
#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum RegistryMode {
    /// OpenZeppelin v0.8.0: this contract holds the `manager` role and calls
    /// register_key / rotate_key without a proof.
    V080,
    /// Registry with the fix for OpenZeppelin issue #983: the id is bound to
    /// this contract and every key needs a proof of possession, which the
    /// guardians produce as a threshold Schnorr signature (pop_commit, pop_respond).
    Bound,
}

/// Storage lifetimes in ledgers (about 5 s each). `trail` covers the
/// accountability record (warrants, revealed scopes, published bundles,
/// violations, extensions, authorities, group keys, DKG status and blame, the
/// key proof); `working` covers data only needed until the next step (votes on
/// extensions, sealed envelopes before publication, DKG dealings and shares,
/// proof-of-possession rounds and nonces), renewed each time the contract uses
/// it. Persistent entries that run out are archived, not deleted: anyone can
/// restore them.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TtlConfig {
    pub trail: u32,
    pub working: u32,
}

/// Fixed at deployment, next to the profile.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct InstanceOptions {
    pub mode: RegistryMode,
    pub ttl: TtlConfig,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    /// The auditor registry: OpenZeppelin v0.8.0 (this contract holds `manager`)
    /// or the registry with the #983 fix (the id is bound to this contract).
    pub registry: Address,
    pub auditor_id: u32,
    pub profile: Profile,
    pub mode: RegistryMode,
    pub ttl: TtlConfig,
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
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum ComplaintOutcome {
    /// Waiting for the accused dealer to reveal the share.
    Open,
    /// The revealed share does not match the dealer's Feldman commitments, or
    /// the dealer did not answer in time: the dealer is at fault and leaves the
    /// set of dealers whose secrets form the key.
    DealerFault,
    /// The revealed share matches the dealer's commitments. The contract cannot
    /// see inside a sealed box, so it blames nobody: the box may have been
    /// unreadable or wrong, or the complaint false. The share is now public and
    /// the complainer uses it.
    ShareRevealed,
}

/// One complaint per (by, against) pair per epoch.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Complaint {
    pub by: u32,
    pub against: u32,
    pub filed_at: u64,
    pub outcome: ComplaintOutcome,
    /// f_against(by), revealed by the accused (32-byte big-endian scalar).
    pub share: Option<BytesN<32>>,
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
    /// Dealers found at fault (DealerFault) or silent past DKG_STEP_WINDOW
    /// (dkg_timeout): their commitments do not enter K.
    pub disqualified: Vec<u32>,
    /// Ledger time of the last change to this epoch (dkg_timeout counts from it).
    pub updated_at: u64,
}

/// K = sum of A_j0 and K_i = sum_j (A_j0 + i * A_j1) over the dealers not
/// disqualified, computed on chain.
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
    pub approvals: Vec<u32>,
    pub rejections: Vec<u32>,
    pub delivered: Vec<u32>,
    pub published: Vec<u32>,
    /// Guardians that delivered but whose bundle is not published.
    pub unpublished: Vec<u32>,
    pub extensions: u32,
    pub violations: u32,
}

/// A guardian's nonce commitment for one proof-of-possession session:
/// D = d*H and E = e*H (FROST round 1).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PopCommitment {
    pub guardian: u32,
    pub d: BytesN<64>,
    pub e: BytesN<64>,
}

/// A signer's partial response s_i = d_i + rho_i * e_i + lambda_i * c * k_i mod n.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PopResponse {
    pub guardian: u32,
    pub s: BytesN<32>,
}

/// The threshold proof-of-possession session of a key epoch (bound mode).
/// The contract is the message board: it fixes the signer set with the first
/// two commitments, computes every binding factor, R and the challenge c of
/// the #983 registry, checks each partial response against K_i and blames the
/// guardian whose response does not verify (that session ends and the next
/// one runs without it).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PopState {
    pub epoch: u32,
    pub session: u32,
    /// When the session opened, then when its signer set was fixed: the
    /// POP_SESSION_TIMEOUT of `pop_restart` counts from here.
    pub opened_at: u64,
    pub commitments: Vec<PopCommitment>,
    /// Sorted signer indices once two guardians committed.
    pub signers: Vec<u32>,
    /// R = sum_i (D_i + rho_i * E_i), once the signer set is fixed.
    pub r: Option<BytesN<64>>,
    /// SHA-256(tag || registry || be32(auditor_id) || K || R), as the #983 registry computes it.
    pub c: Option<BytesN<32>>,
    pub responses: Vec<PopResponse>,
    /// Guardians whose partial response failed in this epoch, or who were
    /// signers and stayed silent while the other signer answered.
    pub blamed: Vec<u32>,
    pub done: bool,
}

/// The aggregated proof of possession of K: (c, s) for the registry and R.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct KeyProof {
    pub c: BytesN<32>,
    pub s: BytesN<32>,
    pub r: BytesN<64>,
}

/// The proof type of the #983 registry, field for field.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct KeyPossessionProof {
    pub c: BytesN<32>,
    pub s: BytesN<32>,
}
