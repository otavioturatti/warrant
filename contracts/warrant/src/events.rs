//! Events for indexers. The first topic is the event name; fields marked
//! `#[topic]` follow it; the remaining fields form the data map.

use soroban_sdk::{contractevent, Address, BytesN, Vec};

use crate::types::{ComplaintOutcome, EncryptedShare, EventRef, ViolationKind};

#[contractevent(topics = ["dkg_round1"])]
pub struct DkgRound1 {
    #[topic]
    pub epoch: u32,
    #[topic]
    pub dealer: u32,
    pub a0: BytesN<64>,
    pub a1: BytesN<64>,
    pub pok: BytesN<48>,
}

#[contractevent(topics = ["dkg_round2"])]
pub struct DkgRound2 {
    #[topic]
    pub epoch: u32,
    #[topic]
    pub dealer: u32,
    pub shares: Vec<EncryptedShare>,
}

#[contractevent(topics = ["dkg_confirmed"])]
pub struct DkgConfirmed {
    #[topic]
    pub epoch: u32,
    #[topic]
    pub guardian: u32,
}

#[contractevent(topics = ["dkg_complaint"])]
pub struct DkgComplaint {
    #[topic]
    pub epoch: u32,
    pub by: u32,
    pub against: u32,
}

/// A complaint was decided: the dealer revealed a share that matches its
/// commitments (ShareRevealed, share public, nobody blamed) or did not
/// (DealerFault), or did not answer in time (DealerFault, no share).
#[contractevent(topics = ["dkg_blame"])]
pub struct DkgBlame {
    #[topic]
    pub epoch: u32,
    pub by: u32,
    pub against: u32,
    pub outcome: ComplaintOutcome,
    pub share: Option<soroban_sdk::BytesN<32>>,
}

/// dkg_timeout: the DKG stood still for DKG_STEP_WINDOW seconds. `silent` left
/// the set of dealers; `key_made` says the key was made with the confirmations
/// at hand.
#[contractevent(topics = ["dkg_timeout"])]
pub struct DkgTimeout {
    #[topic]
    pub epoch: u32,
    pub silent: Vec<u32>,
    pub key_made: bool,
}

/// Fewer than two dealers remain qualified, or the shares revealed in answer
/// to complaints would let one guardian compute k alone: the epoch fails and
/// the next starts.
#[contractevent(topics = ["dkg_failed"])]
pub struct DkgFailed {
    #[topic]
    pub epoch: u32,
    pub disqualified: Vec<u32>,
    pub next_epoch: u32,
}

#[contractevent(topics = ["key_set"])]
pub struct KeySet {
    #[topic]
    pub epoch: u32,
    pub auditor_id: u32,
    pub key: BytesN<64>,
    pub rotated: bool,
}

/// The third confirmation computed K but the registry refused the write
/// (typically: the `manager` role was not granted yet). Anyone can retry with
/// `finalize_key` once the role is in place.
#[contractevent(topics = ["key_pending"])]
pub struct KeyPending {
    #[topic]
    pub epoch: u32,
    pub key: BytesN<64>,
}

#[contractevent(topics = ["authority_proposed"])]
pub struct AuthorityProposed {
    #[topic]
    pub authority: Address,
    pub key: BytesN<64>,
    pub x25519: BytesN<32>,
    pub label_hash: BytesN<32>,
}

#[contractevent(topics = ["authority_approval"])]
pub struct AuthorityApproval {
    #[topic]
    pub authority: Address,
    pub guardian: u32,
}

#[contractevent(topics = ["authority_active"])]
pub struct AuthorityActive {
    #[topic]
    pub authority: Address,
    pub approvers: Vec<u32>,
}

#[contractevent(topics = ["warrant_opened"])]
pub struct WarrantOpened {
    #[topic]
    pub id: u32,
    pub authority: Address,
    pub scope_hash: BytesN<32>,
    pub legal_basis_hash: BytesN<32>,
    pub expires_at: u64,
    pub notice_at: u64,
}

#[contractevent(topics = ["warrant_vote"])]
pub struct WarrantVote {
    #[topic]
    pub id: u32,
    pub guardian: u32,
    pub approve: bool,
}

#[contractevent(topics = ["warrant_approved"])]
pub struct WarrantApproved {
    #[topic]
    pub id: u32,
    pub approvers: Vec<u32>,
}

#[contractevent(topics = ["warrant_rejected"])]
pub struct WarrantRejected {
    #[topic]
    pub id: u32,
    pub rejecters: Vec<u32>,
}

#[contractevent(topics = ["delivery_committed"])]
pub struct DeliveryCommitted {
    #[topic]
    pub id: u32,
    pub guardian: u32,
    pub bundle_hash: BytesN<32>,
}

#[contractevent(topics = ["extension_requested"])]
pub struct ExtensionRequested {
    #[topic]
    pub id: u32,
    pub new_notice_at: u64,
    pub order_hash: BytesN<32>,
}

#[contractevent(topics = ["extension_vote"])]
pub struct ExtensionVoted {
    #[topic]
    pub id: u32,
    pub guardian: u32,
    pub new_notice_at: u64,
    pub order_hash: BytesN<32>,
}

#[contractevent(topics = ["notice_extended"])]
pub struct NoticeExtended {
    #[topic]
    pub id: u32,
    pub order_hash: BytesN<32>,
    pub previous_notice_at: u64,
    pub new_notice_at: u64,
    pub approvers: Vec<u32>,
}

/// flag_late: nobody revealed the scope by notice + grace. `unpublished`: the
/// guardians whose delivery is not public; `undelivered`: the approvers that
/// never delivered.
#[contractevent(topics = ["warrant_late"])]
pub struct WarrantLate {
    #[topic]
    pub id: u32,
    pub notice_at: u64,
    pub unpublished: Vec<u32>,
    pub undelivered: Vec<u32>,
}

#[contractevent(topics = ["scope_revealed"])]
pub struct ScopeRevealed {
    #[topic]
    pub id: u32,
    pub items: u32,
}

#[contractevent(topics = ["delivery_published"])]
pub struct DeliveryPublished {
    #[topic]
    pub id: u32,
    pub guardian: u32,
    pub items: u32,
    pub violations: u32,
}

#[contractevent(topics = ["scope_violation"])]
pub struct ScopeViolation {
    #[topic]
    pub id: u32,
    pub guardian: u32,
    pub kind: ViolationKind,
    pub event: EventRef,
    pub slot: u32,
}

/// guardian_suspended: a published violation suspended this guardian. `guardian` is
/// its index in the current set, or 0 when it has left the set (the suspension then
/// waits for `address`, should it come back).
#[contractevent(topics = ["guardian_suspended"])]
pub struct GuardianSuspended {
    #[topic]
    pub guardian: u32,
    pub address: Address,
    pub warrant: u32,
}

#[contractevent(topics = ["item_checked"])]
pub struct ItemChecked {
    #[topic]
    pub id: u32,
    pub guardian: u32,
    pub slot: u32,
    pub valid: bool,
}

/// A proof-of-possession session opened (bound mode).
#[contractevent(topics = ["pop_session"])]
pub struct PopSession {
    #[topic]
    pub epoch: u32,
    pub session: u32,
    pub key: BytesN<64>,
}

#[contractevent(topics = ["pop_commit"])]
pub struct PopCommitted {
    #[topic]
    pub epoch: u32,
    pub session: u32,
    pub guardian: u32,
    pub d: BytesN<64>,
    pub e: BytesN<64>,
}

/// The signer set is fixed: R and the registry's challenge c.
#[contractevent(topics = ["pop_challenge"])]
pub struct PopChallenge {
    #[topic]
    pub epoch: u32,
    pub session: u32,
    pub signers: Vec<u32>,
    pub r: BytesN<64>,
    pub c: BytesN<32>,
}

#[contractevent(topics = ["pop_response"])]
pub struct PopResponded {
    #[topic]
    pub epoch: u32,
    pub session: u32,
    pub guardian: u32,
    pub s: BytesN<32>,
}

/// A partial response that does not verify against K_i: the guardian is blamed.
#[contractevent(topics = ["pop_fault"])]
pub struct PopFault {
    #[topic]
    pub epoch: u32,
    pub session: u32,
    pub guardian: u32,
    pub s: BytesN<32>,
}

/// pop_restart: a signer stayed silent while the other signer answered; it is blamed.
#[contractevent(topics = ["pop_silent"])]
pub struct PopSilent {
    #[topic]
    pub epoch: u32,
    pub session: u32,
    pub guardian: u32,
}

/// The aggregated proof (c, s) verified against K and R.
#[contractevent(topics = ["pop_complete"])]
pub struct PopComplete {
    #[topic]
    pub epoch: u32,
    pub session: u32,
    pub c: BytesN<32>,
    pub s: BytesN<32>,
}

/// A current guardian proposed to redistribute the shares of K to `new_guardians`.
#[contractevent(topics = ["reshare_proposed"])]
pub struct ReshareProposed {
    #[topic]
    pub id: u32,
    pub generation: u32,
    pub proposer: u32,
    pub new_guardians: Vec<Address>,
}

/// A second approval of redistribution `id`, by current guardian `guardian`,
/// refused while an approved warrant has a delivery due: not counted, but the
/// proposal records it (`held`), so its proposer gets no cooldown.
#[contractevent(topics = ["reshare_held"])]
pub struct ReshareHeld {
    #[topic]
    pub id: u32,
    pub guardian: u32,
}

/// Current guardian `guardian` approved redistribution `id` (every vote; the
/// one that makes two counted approvals is followed by `reshare_approved`).
#[contractevent(topics = ["reshare_vote"])]
pub struct ReshareVote {
    #[topic]
    pub id: u32,
    pub guardian: u32,
}

/// A second current guardian approved: the current guardians deal now.
#[contractevent(topics = ["reshare_approved"])]
pub struct ReshareApproved {
    #[topic]
    pub id: u32,
    pub approvers: Vec<u32>,
}

/// Current guardian `dealer` posted b0 (= its K_j), b1 and the sealed subshares.
#[contractevent(topics = ["reshare_dealing"])]
pub struct ReshareDealt {
    #[topic]
    pub id: u32,
    pub dealer: u32,
    pub b0: BytesN<64>,
    pub b1: BytesN<64>,
    pub shares: Vec<EncryptedShare>,
}

/// New guardian `guardian` checked its subshares and confirmed over the dealer set `dealers`.
#[contractevent(topics = ["reshare_confirmed"])]
pub struct ReshareConfirmed {
    #[topic]
    pub id: u32,
    pub guardian: u32,
    pub dealers: Vec<u32>,
}

/// The third confirmation: generation `generation` starts with the new
/// guardians and K'_i = K + i*B1; K and the registry are unchanged.
#[contractevent(topics = ["reshare_completed"])]
pub struct ReshareCompleted {
    #[topic]
    pub id: u32,
    pub generation: u32,
    pub dealers: Vec<u32>,
    pub verification: Vec<BytesN<64>>,
    pub departed: Vec<Address>,
}

/// reshare_timeout: the redistribution stood still for DKG_STEP_WINDOW and ends; nothing changed.
#[contractevent(topics = ["reshare_cancelled"])]
pub struct ReshareCancelled {
    #[topic]
    pub id: u32,
    pub generation: u32,
}
