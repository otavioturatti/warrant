//! Warrant, contract skeleton (gate, 15/12/2026).
//!
//! What this proves on testnet, and nothing more:
//!   1. The contract can hold the `manager` role of OpenZeppelin's unmodified
//!      v0.8.0 auditor registry and set the auditor key itself, computed on
//!      chain as K = Σ_j A_j0 from the guardians' DKG commitments.
//!   2. A warrant can be opened, approved by guardians, and fed with partial
//!      decryptions whose DLEQ proofs (packages/core/src/proofs.ts) are checked
//!      on chain against K_i = Σ_j (A_j0 + i·A_j1), also computed on chain.
//!   3. The instruction cost of each call.
//!
//! Not here yet (see docs/desenho): proofs of knowledge for the DKG checked on
//! chain, sealed scope, encrypted deliveries, time-locked reveal, violations.
#![no_std]

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype, panic_with_error, Address, Bytes,
    BytesN, Env, Vec,
};

mod grumpkin;
use grumpkin::{Affine, Curve};

/// The confidential-token SDK's generator H: auditor keys are k·H.
pub const H_BYTES: [u8; 64] = [
    0x05, 0x4a, 0xa8, 0x6a, 0x73, 0xcb, 0x8a, 0x34, 0x52, 0x5e, 0x5b, 0xbe, 0xd6, 0xe4, 0x3b, 0xa1,
    0x19, 0x8e, 0x86, 0x0f, 0x5f, 0x39, 0x50, 0x26, 0x8f, 0x71, 0xdf, 0x45, 0x91, 0xbd, 0xe4, 0x02,
    0x20, 0x9d, 0xcf, 0xbf, 0x2c, 0xfb, 0x57, 0xf9, 0xf6, 0x04, 0x6f, 0x44, 0xd7, 0x1a, 0xc6, 0xfa,
    0xf8, 0x72, 0x54, 0xaf, 0xc7, 0x40, 0x7c, 0x04, 0xeb, 0x62, 0x1a, 0x62, 0x87, 0xca, 0xc1, 0x26,
];

/// Grumpkin group order n, big-endian.
const N_BE: [u8; 32] = [
    0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58, 0x5d,
    0x97, 0x81, 0x6a, 0x91, 0x68, 0x71, 0xca, 0x8d, 0x3c, 0x20, 0x8c, 0x16, 0xd8, 0x7c, 0xfd, 0x47,
];

pub const DLEQ_DOMAIN: &[u8] = b"WARRANT_DLEQ_V1";
pub const DELIVERY_DOMAIN: &[u8] = b"WARRANT_DELIVERY_V1";
const THRESHOLD: u32 = 2;
const TTL_THRESHOLD: u32 = 100_000;
const TTL_EXTEND: u32 = 500_000;

/// The two calls Warrant makes into OpenZeppelin's registry (v0.8.0 example).
#[contractclient(name = "RegistryClient")]
pub trait AuditorRegistry {
    fn register_key(e: Env, auditor_id: u32, point: BytesN<64>, operator: Address);
    fn rotate_key(e: Env, auditor_id: u32, new_point: BytesN<64>, operator: Address);
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    NotGuardian = 1,
    AlreadyPosted = 2,
    DkgIncomplete = 3,
    InvalidPoint = 4,
    KeyNotSet = 5,
    UnknownWarrant = 6,
    AlreadyVoted = 7,
    NotApproved = 8,
    NotApprover = 9,
    AlreadyDelivered = 10,
    BadProof = 11,
    KeyAlreadySet = 12,
    BadGuardians = 13,
}

#[contracttype]
#[derive(Clone)]
pub struct Config {
    pub registry: Address,
    pub auditor_id: u32,
    pub guardians: Vec<Address>,
}

#[contracttype]
#[derive(Clone)]
pub struct Commitments {
    pub a0: BytesN<64>,
    pub a1: BytesN<64>,
}

#[contracttype]
#[derive(Clone)]
pub struct Keys {
    pub group: BytesN<64>,
    /// K_1..K_n, in guardian order.
    pub verification: Vec<BytesN<64>>,
}

#[contracttype]
#[derive(Clone)]
pub struct Warrant {
    pub authority: Address,
    pub scope_hash: BytesN<32>,
    pub legal_basis_hash: BytesN<32>,
    pub opened_at: u64,
    /// Guardian indices (1-based) that approved.
    pub approvals: Vec<u32>,
    /// Guardian indices that delivered.
    pub delivered: Vec<u32>,
}

#[contracttype]
enum DataKey {
    Config,
    Dkg(u32),
    Keys,
    NextId,
    Warrant(u32),
}

#[contractevent(topics = ["key_set"])]
pub struct KeySet {
    pub auditor_id: u32,
    pub key: BytesN<64>,
    pub rotated: bool,
}

#[contractevent(topics = ["warrant_opened"])]
pub struct WarrantOpened {
    #[topic]
    pub id: u32,
    pub authority: Address,
    pub scope_hash: BytesN<32>,
}

#[contractevent(topics = ["warrant_approved"])]
pub struct WarrantApproved {
    #[topic]
    pub id: u32,
    pub guardian: u32,
}

#[contractevent(topics = ["delivered"])]
pub struct Delivered {
    #[topic]
    pub id: u32,
    pub guardian: u32,
    pub event_ctx: BytesN<32>,
    pub r_e: BytesN<64>,
    pub d: BytesN<64>,
    pub proof: BytesN<48>,
}

fn config(e: &Env) -> Config {
    e.storage().instance().get(&DataKey::Config).unwrap()
}

fn guardian_index(e: &Env, cfg: &Config, who: &Address) -> u32 {
    for (i, g) in cfg.guardians.iter().enumerate() {
        if &g == who {
            return i as u32 + 1;
        }
    }
    panic_with_error!(e, Error::NotGuardian)
}

fn bump(e: &Env, key: &DataKey) {
    e.storage().persistent().extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND);
}

fn point(e: &Env, c: &Curve, p: &BytesN<64>) -> Affine {
    c.decode(p).unwrap_or_else(|| panic_with_error!(e, Error::InvalidPoint))
}

/// 128-bit Fiat-Shamir challenge, byte-compatible with `challenge` in packages/core/src/proofs.ts.
fn challenge(e: &Env, domain: &[u8], ctx: &Bytes, points: &[&BytesN<64>]) -> [u8; 16] {
    let mut t = Bytes::new(e);
    t.extend_from_array(&(domain.len() as u32).to_be_bytes());
    t.extend_from_slice(domain);
    t.extend_from_array(&ctx.len().to_be_bytes());
    t.append(ctx);
    for p in points {
        t.extend_from_array(&p.to_array());
    }
    let digest = e.crypto().sha256(&t).to_array();
    let mut c = [0u8; 16];
    c.copy_from_slice(&digest[..16]);
    c
}

fn split<const L: usize>(b: &[u8], from: usize) -> [u8; L] {
    let mut out = [0u8; L];
    out.copy_from_slice(&b[from..from + L]);
    out
}

/// Chaum-Pedersen check, byte-compatible with `verifyDleq` in packages/core:
/// log_H(K_i) == log_{R_e}(D), proof = c (16 bytes) || z (32 bytes).
pub fn verify_dleq(e: &Env, k_i: &BytesN<64>, r_e: &BytesN<64>, d: &BytesN<64>, ctx: &Bytes, proof: &BytesN<48>) -> bool {
    let c = Curve::new(e);
    let pb = proof.to_array();
    let c_bytes: [u8; 16] = split(&pb, 0);
    let z: [u8; 32] = split(&pb, 16);
    if z >= N_BE {
        return false;
    }
    let (Some(ki), Some(re), Some(dp)) = (c.decode(k_i), c.decode(r_e), c.decode(d)) else {
        return false;
    };
    let h_bytes = BytesN::from_array(e, &H_BYTES);
    let h = c.decode(&h_bytes).unwrap();
    let ch = u128::from_be_bytes(c_bytes);
    let a1 = c.to_bytes(&c.lin_comb(&z, &h, ch, &ki));
    let a2 = c.to_bytes(&c.lin_comb(&z, &re, ch, &dp));
    challenge(e, DLEQ_DOMAIN, ctx, &[&h_bytes, k_i, r_e, d, &a1, &a2]) == c_bytes
}

/// Encrypted-delivery check, byte-compatible with `verifyDelivery` in
/// packages/core/src/delivery.ts: U = t·H, V = k_i·R_e + t·A, K_i = k_i·H.
/// `ctx` already ends with be32(guardian index). proof = c (16) || z1 (32) || z2 (32).
#[allow(clippy::too_many_arguments)]
pub fn verify_delivery(
    e: &Env,
    k_i: &BytesN<64>,
    r_e: &BytesN<64>,
    a: &BytesN<64>,
    u: &BytesN<64>,
    v: &BytesN<64>,
    ctx: &Bytes,
    proof: &BytesN<80>,
) -> bool {
    let c = Curve::new(e);
    let pb = proof.to_array();
    let c_bytes: [u8; 16] = split(&pb, 0);
    let z1: [u8; 32] = split(&pb, 16);
    let z2: [u8; 32] = split(&pb, 48);
    if z1 >= N_BE || z2 >= N_BE {
        return false;
    }
    let (Some(ki), Some(re), Some(ap), Some(up), Some(vp)) = (c.decode(k_i), c.decode(r_e), c.decode(a), c.decode(u), c.decode(v)) else {
        return false;
    };
    let h_bytes = BytesN::from_array(e, &H_BYTES);
    let h = c.decode(&h_bytes).unwrap();
    let ch = u128::from_be_bytes(c_bytes);
    let t1 = c.to_bytes(&c.lin_comb(&z1, &h, ch, &ki));
    let t2 = c.to_bytes(&c.lin_comb(&z2, &h, ch, &up));
    let t3 = c.to_bytes(&c.lin_comb3(&z1, &re, &z2, &ap, ch, &vp));
    challenge(e, DELIVERY_DOMAIN, ctx, &[&h_bytes, k_i, u, v, r_e, a, &t1, &t2, &t3]) == c_bytes
}

#[contract]
pub struct WarrantContract;

#[contractimpl]
impl WarrantContract {
    pub fn __constructor(e: Env, registry: Address, auditor_id: u32, guardians: Vec<Address>) {
        if guardians.len() != 3 {
            panic_with_error!(&e, Error::BadGuardians);
        }
        e.storage().instance().set(&DataKey::Config, &Config { registry, auditor_id, guardians });
    }

    /// A guardian publishes its DKG commitments A_j0 = a_j0·H and A_j1 = a_j1·H.
    pub fn post_dkg(e: Env, guardian: Address, a0: BytesN<64>, a1: BytesN<64>) {
        guardian.require_auth();
        let cfg = config(&e);
        let j = guardian_index(&e, &cfg, &guardian);
        if e.storage().instance().has(&DataKey::Keys) {
            panic_with_error!(&e, Error::KeyAlreadySet);
        }
        let key = DataKey::Dkg(j);
        if e.storage().persistent().has(&key) {
            panic_with_error!(&e, Error::AlreadyPosted);
        }
        let c = Curve::new(&e);
        point(&e, &c, &a0);
        point(&e, &c, &a1);
        e.storage().persistent().set(&key, &Commitments { a0, a1 });
        bump(&e, &key);
    }

    /// Anyone, once all three guardians posted: K = Σ A_j0 and K_i = Σ_j (A_j0 + i·A_j1)
    /// are computed here, and K is written to the registry by this contract as `manager`.
    pub fn finalize_key(e: Env, rotate: bool) -> BytesN<64> {
        let cfg = config(&e);
        if e.storage().instance().has(&DataKey::Keys) {
            panic_with_error!(&e, Error::KeyAlreadySet);
        }
        let c = Curve::new(&e);
        let mut a0s: Vec<BytesN<64>> = Vec::new(&e);
        let mut a1s: Vec<BytesN<64>> = Vec::new(&e);
        for j in 1..=cfg.guardians.len() {
            let com: Commitments = e
                .storage()
                .persistent()
                .get(&DataKey::Dkg(j))
                .unwrap_or_else(|| panic_with_error!(&e, Error::DkgIncomplete));
            a0s.push_back(com.a0);
            a1s.push_back(com.a1);
        }
        let mut group = c.infinity();
        for a0 in a0s.iter() {
            group = c.add_affine(&group, &point(&e, &c, &a0));
        }
        let group = c.to_bytes(&group);
        let mut verification = Vec::new(&e);
        for i in 1..=cfg.guardians.len() {
            let mut acc = c.infinity();
            for idx in 0..a0s.len() {
                acc = c.add_affine(&acc, &point(&e, &c, &a0s.get(idx).unwrap()));
                let a1 = point(&e, &c, &a1s.get(idx).unwrap());
                for _ in 0..i {
                    acc = c.add_affine(&acc, &a1);
                }
            }
            verification.push_back(c.to_bytes(&acc));
        }
        e.storage().instance().set(&DataKey::Keys, &Keys { group: group.clone(), verification });

        let registry = RegistryClient::new(&e, &cfg.registry);
        let me = e.current_contract_address();
        if rotate {
            registry.rotate_key(&cfg.auditor_id, &group, &me);
        } else {
            registry.register_key(&cfg.auditor_id, &group, &me);
        }
        KeySet { auditor_id: cfg.auditor_id, key: group.clone(), rotated: rotate }.publish(&e);
        group
    }

    pub fn open_warrant(e: Env, authority: Address, scope_hash: BytesN<32>, legal_basis_hash: BytesN<32>) -> u32 {
        authority.require_auth();
        if !e.storage().instance().has(&DataKey::Keys) {
            panic_with_error!(&e, Error::KeyNotSet);
        }
        let id: u32 = e.storage().instance().get(&DataKey::NextId).unwrap_or(1);
        e.storage().instance().set(&DataKey::NextId, &(id + 1));
        let w = Warrant {
            authority: authority.clone(),
            scope_hash: scope_hash.clone(),
            legal_basis_hash,
            opened_at: e.ledger().timestamp(),
            approvals: Vec::new(&e),
            delivered: Vec::new(&e),
        };
        let key = DataKey::Warrant(id);
        e.storage().persistent().set(&key, &w);
        bump(&e, &key);
        WarrantOpened { id, authority, scope_hash }.publish(&e);
        id
    }

    pub fn approve(e: Env, id: u32, guardian: Address) {
        guardian.require_auth();
        let cfg = config(&e);
        let i = guardian_index(&e, &cfg, &guardian);
        let key = DataKey::Warrant(id);
        let mut w: Warrant = e.storage().persistent().get(&key).unwrap_or_else(|| panic_with_error!(&e, Error::UnknownWarrant));
        if w.approvals.contains(i) {
            panic_with_error!(&e, Error::AlreadyVoted);
        }
        w.approvals.push_back(i);
        e.storage().persistent().set(&key, &w);
        bump(&e, &key);
        WarrantApproved { id, guardian: i }.publish(&e);
    }

    /// A guardian that approved delivers D_i = k_i·R_e for one event, with its
    /// DLEQ proof checked here against K_i. The context binds the proof to the
    /// event and to this guardian: ctx = event_ctx || be32(i).
    ///
    /// GATE SKELETON ONLY: D_i is public here, so any two deliveries let anyone
    /// open that event. The design delivers (U, V) encrypted to the authority
    /// (`verify_delivery`), whose on-chain check measured 412.7M instructions
    /// on testnet, above the 400M per-transaction limit (gate/logs/5c-*).
    pub fn deliver(e: Env, id: u32, guardian: Address, event_ctx: BytesN<32>, r_e: BytesN<64>, d: BytesN<64>, proof: BytesN<48>) {
        guardian.require_auth();
        let cfg = config(&e);
        let i = guardian_index(&e, &cfg, &guardian);
        let key = DataKey::Warrant(id);
        let mut w: Warrant = e.storage().persistent().get(&key).unwrap_or_else(|| panic_with_error!(&e, Error::UnknownWarrant));
        if w.approvals.len() < THRESHOLD {
            panic_with_error!(&e, Error::NotApproved);
        }
        if !w.approvals.contains(i) {
            panic_with_error!(&e, Error::NotApprover);
        }
        if w.delivered.contains(i) {
            panic_with_error!(&e, Error::AlreadyDelivered);
        }
        let keys: Keys = e.storage().instance().get(&DataKey::Keys).unwrap_or_else(|| panic_with_error!(&e, Error::KeyNotSet));
        let k_i = keys.verification.get(i - 1).unwrap();
        let mut ctx = Bytes::from_array(&e, &event_ctx.to_array());
        ctx.extend_from_array(&i.to_be_bytes());
        if !verify_dleq(&e, &k_i, &r_e, &d, &ctx, &proof) {
            panic_with_error!(&e, Error::BadProof);
        }
        w.delivered.push_back(i);
        e.storage().persistent().set(&key, &w);
        bump(&e, &key);
        Delivered { id, guardian: i, event_ctx, r_e, d, proof }.publish(&e);
    }

    pub fn keys(e: Env) -> Keys {
        e.storage().instance().get(&DataKey::Keys).unwrap_or_else(|| panic_with_error!(&e, Error::KeyNotSet))
    }

    pub fn warrant(e: Env, id: u32) -> Warrant {
        e.storage().persistent().get(&DataKey::Warrant(id)).unwrap_or_else(|| panic_with_error!(&e, Error::UnknownWarrant))
    }

    /// Bench entry point: check a DLEQ proof without any state.
    pub fn check_dleq(e: Env, k_i: BytesN<64>, r_e: BytesN<64>, d: BytesN<64>, ctx: Bytes, proof: BytesN<48>) -> bool {
        verify_dleq(&e, &k_i, &r_e, &d, &ctx, &proof)
    }

    /// Check an encrypted delivery proof without any state (cost measurement and
    /// the building block for an on-chain `deliver` that never sees D_i in the clear).
    #[allow(clippy::too_many_arguments)]
    pub fn check_delivery(e: Env, k_i: BytesN<64>, r_e: BytesN<64>, a: BytesN<64>, u: BytesN<64>, v: BytesN<64>, ctx: Bytes, proof: BytesN<80>) -> bool {
        verify_delivery(&e, &k_i, &r_e, &a, &u, &v, &ctx, &proof)
    }

    /// Bench entry point: 256-bit k·P with the Jacobian arithmetic.
    pub fn mul_256(e: Env, p: BytesN<64>, k: BytesN<32>) -> BytesN<64> {
        let c = Curve::new(&e);
        let a = point(&e, &c, &p);
        c.to_bytes(&c.mul(&a, &k.to_array()))
    }
}

#[cfg(test)]
mod test;
