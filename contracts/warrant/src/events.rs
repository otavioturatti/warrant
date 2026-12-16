//! Events for indexers. The first topic is the event name; fields marked
//! `#[topic]` follow it; the remaining fields form the data map.

use soroban_sdk::{contractevent, Address, BytesN, Vec};

use crate::types::{EncryptedShare, EventRef, ViolationKind};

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
    pub sunset_at: Option<u64>,
    pub sunset_round: Option<u64>,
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

#[contractevent(topics = ["warrant_late"])]
pub struct WarrantLate {
    #[topic]
    pub id: u32,
    pub notice_at: u64,
    pub unpublished: Vec<u32>,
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

#[contractevent(topics = ["guardian_suspended"])]
pub struct GuardianSuspended {
    #[topic]
    pub guardian: u32,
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
