//! The hash reads clients use to check their own encoding against the
//! contract's, and refusals no other file reaches: a bundle of more than 8
//! items at publication, and round 2 shares that leave a guardian out.

extern crate std;

use soroban_sdk::{Bytes, Vec};

use super::kit::*;
use crate::types::*;

#[test]
fn the_hash_reads_return_the_commitments_the_contract_stores() {
    let k = Kit::ready();
    let e = &k.e;
    let id = k.open(&[1, 2, 3], DAY, HOUR);
    let stored = k.c.warrant(&id).scope_hash;
    assert_eq!(k.c.scope_hash(&scope(e, &[1, 2, 3]), &salt(e, 3)), stored);
    assert_ne!(k.c.scope_hash(&scope(e, &[1, 3, 2]), &salt(e, 3)), stored, "order is part of the commitment");
    assert_ne!(k.c.scope_hash(&scope(e, &[1, 2, 3]), &salt(e, 4)), stored, "so is the salt");
    k.approve_and_deliver(id, &[1, 2, 3]);
    let items = honest_items(e, &[1, 2, 3], 1);
    let committed = k.c.delivery(&id, &1).bundle_hash;
    assert_eq!(k.c.bundle_hash(&id, &1, &items), committed);
    assert_ne!(k.c.bundle_hash(&id, &2, &items), committed, "the guardian index is bound");
    assert_ne!(k.c.bundle_hash(&(id + 1), &1, &items), committed, "and the warrant id");
}

#[test]
fn publication_refuses_more_items_than_an_envelope_holds_before_hashing_them() {
    let k = Kit::ready();
    let e = &k.e;
    let id = k.open(&[1, 2], DAY, HOUR);
    k.approve_and_deliver(id, &[1, 2]);
    k.advance(DAY);
    k.reveal(id, &[1, 2]);
    let events: std::vec::Vec<u8> = (1..=MAX_BUNDLE_ITEMS as u8 + 1).collect();
    let too_many = honest_items(e, &events, 1);
    assert_eq!(k.c.try_publish_delivery(&id, &1, &too_many).unwrap_err(), err(Error::TooManyItems));
    // Nine items fit an envelope: they are hashed, and do not match this commitment.
    let nine = honest_items(e, &[1, 2, 3, 4, 5, 6, 7, 8, 9], 1);
    assert_eq!(k.c.try_publish_delivery(&id, &1, &nine).unwrap_err(), err(Error::BundleMismatch));
    k.c.publish_delivery(&id, &1, &honest_items(e, &[1, 2], 1));
}

#[test]
fn a_copy_for_oneself_does_not_replace_another_guardians_share() {
    let k = Kit::new();
    let e = &k.e;
    k.post_round1(1);
    let share = |to: u32| EncryptedShare { to, ciphertext: Bytes::from_slice(e, &std::vec![7u8; 92]) };
    // Dealer 1 sends to itself and to guardian 2, leaving guardian 3 without a share.
    let missing_three = Vec::from_array(e, [share(1), share(2)]);
    assert_eq!(k.c.try_post_dkg_shares(&1, &k.g[0], &missing_three).unwrap_err(), err(Error::BadShares));
    k.c.post_dkg_shares(&1, &k.g[0], &k.shares_for(1));
}
