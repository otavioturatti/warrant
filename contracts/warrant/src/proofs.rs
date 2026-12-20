//! Proofs and byte encodings shared with packages/core (TypeScript).
//!
//! Every challenge is the first 16 bytes of
//!   SHA-256( be32(len(domain)) || domain || be32(len(ctx)) || ctx || P_1 || ... || P_k )
//! with points in the 64-byte encoding be(x) || be(y). Responses are 32-byte
//! big-endian scalars below the Grumpkin group order n.
//!
//! Contexts (all byte strings, no separators):
//!   instance  = network_id (32, SHA-256 of the passphrase) || strkey(this contract) (56 ASCII)
//!   dkg pok   = instance || be32(epoch) || be32(dealer)
//!   authority = instance || strkey(authority address) (56 ASCII)
//!   reshare   = instance || be32(redistribution id) || be32(new generation) || be32(new index)
//!               || strkey(new guardian address) (56 ASCII)
//!   delivery  = instance || be32(warrant id) || tx_hash (32) || be32(event_index) || R_e (64)
//!               (the verifier appends be32(guardian index), as packages/core/src/delivery.ts does)

use soroban_sdk::{Address, Bytes, BytesN, Env, Vec};

use crate::glv;
use crate::grumpkin::{Affine, Curve};
use crate::types::{DeliveryItem, EventRef, GuardianCard, ScopeItem};

/// The confidential-token SDK's generator H: auditor keys are k*H.
pub const H_BYTES: [u8; 64] = [
    0x05, 0x4a, 0xa8, 0x6a, 0x73, 0xcb, 0x8a, 0x34, 0x52, 0x5e, 0x5b, 0xbe, 0xd6, 0xe4, 0x3b, 0xa1, 0x19, 0x8e, 0x86, 0x0f, 0x5f, 0x39,
    0x50, 0x26, 0x8f, 0x71, 0xdf, 0x45, 0x91, 0xbd, 0xe4, 0x02, 0x20, 0x9d, 0xcf, 0xbf, 0x2c, 0xfb, 0x57, 0xf9, 0xf6, 0x04, 0x6f, 0x44,
    0xd7, 0x1a, 0xc6, 0xfa, 0xf8, 0x72, 0x54, 0xaf, 0xc7, 0x40, 0x7c, 0x04, 0xeb, 0x62, 0x1a, 0x62, 0x87, 0xca, 0xc1, 0x26,
];

/// Grumpkin group order n, big-endian.
pub const N_BE: [u8; 32] = [
    0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58, 0x5d, 0x97, 0x81, 0x6a, 0x91, 0x68, 0x71,
    0xca, 0x8d, 0x3c, 0x20, 0x8c, 0x16, 0xd8, 0x7c, 0xfd, 0x47,
];

pub const POK_DOMAIN: &[u8] = b"WARRANT_DKG_POK_V1";
pub const AUTHORITY_POP_DOMAIN: &[u8] = b"WARRANT_AUTHORITY_POP_V1";
pub const RESHARE_POK_DOMAIN: &[u8] = b"WARRANT_RESHARE_POK_V1";
pub const DLEQ_DOMAIN: &[u8] = b"WARRANT_DLEQ_V1";
pub const DELIVERY_DOMAIN: &[u8] = b"WARRANT_DELIVERY_V1";
pub const SCOPE_TAG: &[u8] = b"WARRANT_SCOPE_V1";
pub const BUNDLE_TAG: &[u8] = b"WARRANT_BUNDLE_V1";
pub const RESHARE_CARDS_TAG: &[u8] = b"WARRANT_RESHARE_CARDS_V1";

/// 128-bit Fiat-Shamir challenge, byte-compatible with `challenge` in packages/core/src/proofs.ts.
pub fn challenge(e: &Env, domain: &[u8], ctx: &Bytes, points: &[&BytesN<64>]) -> [u8; 16] {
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

/// Schnorr proof of knowledge of x with X = x*H: proof = c (16) || z (32),
/// accepted iff c == challenge(domain, ctx, [H, X, z*H - c*X]). Byte-compatible
/// with `provePok`/`verifyPok` in packages/core/src/proofs.ts (for POK_DOMAIN).
pub fn verify_schnorr(e: &Env, domain: &[u8], x: &BytesN<64>, ctx: &Bytes, proof: &BytesN<48>) -> bool {
    let c = Curve::new(e);
    let pb = proof.to_array();
    let c_bytes: [u8; 16] = split(&pb, 0);
    let z: [u8; 32] = split(&pb, 16);
    if z >= N_BE {
        return false;
    }
    let Some(xp) = c.decode(x) else {
        return false;
    };
    let h_bytes = BytesN::from_array(e, &H_BYTES);
    let h = c.decode(&h_bytes).unwrap();
    let t = c.to_bytes(&c.lin_comb(&z, &h, u128::from_be_bytes(c_bytes), &xp));
    challenge(e, domain, ctx, &[&h_bytes, x, &t]) == c_bytes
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
/// packages/core/src/delivery.ts: U = t*H, V = k_i*R_e + t*A, K_i = k_i*H.
/// `ctx` must already end with be32(guardian index). proof = c (16) || z1 (32) || z2 (32).
///
/// The verifier recomputes T1 = z1*H - c*K_i, T2 = z2*H - c*U and
/// T3 = z1*R_e + z2*A - c*V and checks the challenge. Each response is split
/// with GLV (z = z' + LAMBDA*z'', both halves below 2^127, glv.rs), so each T
/// is one multi-scalar multiplication over 128-bit scalars: 3 x 128 doublings
/// instead of 3 x 256 with Straus on the full scalars, which measured 412.7M
/// instructions on testnet, above the 400M limit. Used by `challenge_item`.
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
    let phi_h = c.decode(&BytesN::from_array(e, &glv::PHI_H_BYTES)).unwrap();
    let mut cc = [0u8; 32];
    cc[16..].copy_from_slice(&c_bytes);
    let (z1a, z1b) = glv::split(&z1);
    let (z2a, z2b) = glv::split(&z2);
    let signed = |p: &Affine, half: &glv::Half| (if half.neg { c.neg(p) } else { p.clone() }, half.mag);
    let t1 = c.to_bytes(&c.msm(&[signed(&h, &z1a), signed(&phi_h, &z1b), (c.neg(&ki), cc)]));
    let t2 = c.to_bytes(&c.msm(&[signed(&h, &z2a), signed(&phi_h, &z2b), (c.neg(&up), cc)]));
    let t3 = c.to_bytes(&c.msm(&[
        signed(&re, &z1a),
        signed(&c.endo(&re), &z1b),
        signed(&ap, &z2a),
        signed(&c.endo(&ap), &z2b),
        (c.neg(&vp), cc),
    ]));
    challenge(e, DELIVERY_DOMAIN, ctx, &[&h_bytes, k_i, u, v, r_e, a, &t1, &t2, &t3]) == c_bytes
}

/// Feldman check of a revealed DKG share: share*H == A_0 + index*A_1, with
/// the share a canonical 32-byte big-endian scalar.
pub fn share_matches(e: &Env, a0: &BytesN<64>, a1: &BytesN<64>, index: u32, share: &BytesN<32>) -> bool {
    let sb = share.to_array();
    if sb >= N_BE {
        return false;
    }
    let c = Curve::new(e);
    let (Some(_), Some(p1)) = (c.decode(a0), c.decode(a1)) else {
        return false;
    };
    let h = c.decode(&BytesN::from_array(e, &H_BYTES)).unwrap();
    let mut idx = [0u8; 32];
    idx[28..].copy_from_slice(&index.to_be_bytes());
    // share*H - index*A_1 == A_0, in one pass.
    let lhs = c.msm(&[(h, sb), (c.neg(&p1), idx)]);
    c.to_bytes(&lhs) == *a0
}

/// The 56-character strkey of an account (G...) or contract (C...) address.
pub fn strkey(addr: &Address) -> [u8; 56] {
    let s = addr.to_string();
    let mut out = [0u8; 56];
    s.copy_into_slice(&mut out);
    out
}

/// network_id || strkey(this contract).
pub fn instance_ctx(e: &Env) -> Bytes {
    let mut b = Bytes::from_array(e, &e.ledger().network_id().to_array());
    b.extend_from_array(&strkey(&e.current_contract_address()));
    b
}

/// Context of dealer `dealer`'s proof of knowledge in `epoch`. In TypeScript:
/// `DkgParams.ctx = instance || be32(epoch)`, and `deal` appends be32(dealer).
pub fn pok_ctx(e: &Env, epoch: u32, dealer: u32) -> Bytes {
    let mut b = instance_ctx(e);
    b.extend_from_array(&epoch.to_be_bytes());
    b.extend_from_array(&dealer.to_be_bytes());
    b
}

/// Context of an authority's proof of possession of A: binds it to this
/// contract and to the authority's Stellar address.
pub fn authority_ctx(e: &Env, authority: &Address) -> Bytes {
    let mut b = instance_ctx(e);
    b.extend_from_array(&strkey(authority));
    b
}

/// Context of a new guardian's proof of possession of k'_i in a
/// redistribution, after the instance bytes (shared with packages/core).
pub fn reshare_pok_ctx_from(mut b: Bytes, id: u32, generation: u32, index: u32, who: &Address) -> Bytes {
    b.extend_from_array(&id.to_be_bytes());
    b.extend_from_array(&generation.to_be_bytes());
    b.extend_from_array(&index.to_be_bytes());
    b.extend_from_array(&strkey(who));
    b
}

/// Context of new guardian `index`'s proof of possession of its share of
/// generation `generation`, made by redistribution `id`.
pub fn reshare_pok_ctx(e: &Env, id: u32, generation: u32, index: u32, who: &Address) -> Bytes {
    reshare_pok_ctx_from(instance_ctx(e), id, generation, index, who)
}

/// Context of a delivery proof, before the guardian index is appended.
pub fn delivery_ctx(e: &Env, warrant: u32, event: &EventRef, r_e: &BytesN<64>) -> Bytes {
    let mut b = instance_ctx(e);
    b.extend_from_array(&warrant.to_be_bytes());
    b.extend_from_array(&event.tx_hash.to_array());
    b.extend_from_array(&event.event_index.to_be_bytes());
    b.extend_from_array(&r_e.to_array());
    b
}

/// SHA-256( "WARRANT_SCOPE_V1" || salt (32) || be32(count) || per item: tx_hash (32) || be32(event_index) || R_e (64) ).
pub fn scope_hash(e: &Env, items: &Vec<ScopeItem>, salt: &BytesN<32>) -> BytesN<32> {
    let mut b = Bytes::from_slice(e, SCOPE_TAG);
    b.extend_from_array(&salt.to_array());
    b.extend_from_array(&items.len().to_be_bytes());
    for it in items.iter() {
        b.extend_from_array(&it.event.tx_hash.to_array());
        b.extend_from_array(&it.event.event_index.to_be_bytes());
        b.extend_from_array(&it.r_e.to_array());
    }
    e.crypto().sha256(&b).into()
}

/// SHA-256( "WARRANT_BUNDLE_V1" || be32(warrant id) || be32(guardian) || be32(count)
///          || per item: tx_hash (32) || be32(event_index) || R_e (64) || U (64) || V (64) || proof (80) ).
/// The count is the number of real items; padding to MAX_ITEMS happens inside the sealed envelope only.
pub fn bundle_hash(e: &Env, warrant: u32, guardian: u32, items: &Vec<DeliveryItem>) -> BytesN<32> {
    let mut b = Bytes::from_slice(e, BUNDLE_TAG);
    b.extend_from_array(&warrant.to_be_bytes());
    b.extend_from_array(&guardian.to_be_bytes());
    b.extend_from_array(&items.len().to_be_bytes());
    for it in items.iter() {
        b.extend_from_array(&it.event.tx_hash.to_array());
        b.extend_from_array(&it.event.event_index.to_be_bytes());
        b.extend_from_array(&it.r_e.to_array());
        b.extend_from_array(&it.u.to_array());
        b.extend_from_array(&it.v.to_array());
        b.extend_from_array(&it.proof.to_array());
    }
    e.crypto().sha256(&b).into()
}

/// What a vote for redistribution `id` approves: its cards, in order.
/// SHA-256(RESHARE_CARDS_TAG || be32(id) || be32(n) || n x (strkey(address) || x25519)),
/// byte-compatible with `reshareCardsHash` in packages/core/src/wire.ts.
pub fn reshare_cards_hash(e: &Env, id: u32, cards: &Vec<GuardianCard>) -> BytesN<32> {
    let mut b = Bytes::from_slice(e, RESHARE_CARDS_TAG);
    b.extend_from_array(&id.to_be_bytes());
    b.extend_from_array(&cards.len().to_be_bytes());
    for c in cards.iter() {
        b.extend_from_array(&strkey(&c.address));
        b.extend_from_array(&c.x25519.to_array());
    }
    e.crypto().sha256(&b).into()
}
