//! Authorities: proof of possession checked on chain, endorsement by two guardians.

use soroban_sdk::testutils::Address as _;
use soroban_sdk::{Address, BytesN, Vec};

use super::kit::*;
use crate::proofs::AUTHORITY_POP_DOMAIN;
use crate::types::*;

#[test]
fn an_authority_needs_a_valid_proof_of_possession() {
    let k = Kit::new();
    k.dkg();
    let e = &k.e;
    let key = k.authority_key();
    let x = BytesN::from_array(e, &[9; 32]);
    let label = BytesN::from_array(e, &[7; 32]);

    // A proof made for another address cannot register this one.
    let other = Address::generate(e);
    let pop_other = prove_schnorr(e, AUTHORITY_POP_DOMAIN, &k.authority_ctx(&other), &k.auth_secret, &sc("p"));
    assert_eq!(k.c.try_propose_authority(&k.authority, &key, &pop_other, &x, &label).unwrap_err(), err(Error::BadProof));
    // Someone else's public key, with a proof of a different secret.
    let pop_wrong = prove_schnorr(e, AUTHORITY_POP_DOMAIN, &k.authority_ctx(&k.authority), &sc("not a"), &sc("p"));
    assert_eq!(k.c.try_propose_authority(&k.authority, &key, &pop_wrong, &x, &label).unwrap_err(), err(Error::BadProof));
    let pop = prove_schnorr(e, AUTHORITY_POP_DOMAIN, &k.authority_ctx(&k.authority), &k.auth_secret, &sc("p"));
    assert_eq!(
        k.c.try_propose_authority(&k.authority, &BytesN::from_array(e, &[3; 64]), &pop, &x, &label).unwrap_err(),
        err(Error::InvalidPoint)
    );

    k.c.propose_authority(&k.authority, &key, &pop, &x, &label);
    assert!(k.topics_seen().contains(&"authority_proposed".into()));
    let a = k.c.authority(&k.authority);
    assert_eq!(a.state, AuthorityState::Pending);
    assert_eq!(a.key, key);
    assert_eq!(k.c.try_propose_authority(&k.authority, &key, &pop, &x, &label).unwrap_err(), err(Error::AuthorityExists));
    assert_eq!(k.c.try_authority(&other).unwrap_err(), err(Error::UnknownAuthority));
}

#[test]
fn two_guardians_activate_an_authority() {
    let k = Kit::new();
    k.dkg();
    k.propose_authority();
    assert_eq!(k.c.try_approve_authority(&k.stranger, &k.authority).unwrap_err(), err(Error::NotGuardian));
    assert_eq!(k.c.try_approve_authority(&k.g[0], &k.stranger).unwrap_err(), err(Error::UnknownAuthority));
    k.c.approve_authority(&k.g[0], &k.authority);
    assert!(k.topics_seen().contains(&"authority_approval".into()));
    assert_eq!(k.c.authority(&k.authority).state, AuthorityState::Pending);
    assert_eq!(k.c.try_approve_authority(&k.g[0], &k.authority).unwrap_err(), err(Error::AlreadyVoted));
    k.c.approve_authority(&k.g[2], &k.authority);
    assert!(k.topics_seen().contains(&"authority_active".into()));
    let a = k.c.authority(&k.authority);
    assert_eq!(a.state, AuthorityState::Active);
    assert_eq!(a.approvals, Vec::from_array(&k.e, [1u32, 3]));
    assert_eq!(k.c.try_approve_authority(&k.g[1], &k.authority).unwrap_err(), err(Error::AuthorityActive));
}

#[test]
fn a_guardian_approves_warrants_only_from_an_authority_it_endorsed_or_an_active_one() {
    let k = Kit::new();
    k.dkg();
    k.propose_authority();
    // A pending authority may open a warrant (the guardians review both together).
    let id = k.open(&[1], DAY, HOUR, None);
    assert_eq!(k.c.try_approve(&id, &k.g[2]).unwrap_err(), err(Error::AuthorityNotApproved));
    // Rejecting does not require any endorsement.
    k.c.reject(&id, &k.g[2]);
    k.c.approve_authority(&k.g[0], &k.authority);
    k.c.approve(&id, &k.g[0]);
    k.c.approve_authority(&k.g[1], &k.authority);
    k.c.approve(&id, &k.g[1]);
    assert_eq!(k.c.status(&id).state, WarrantState::Approved);

    let unknown = Address::generate(&k.e);
    let sh = BytesN::from_array(&k.e, &[1; 32]);
    assert_eq!(
        k.c.try_open_warrant(&unknown, &sh, &sh, &envelope(&k.e, 10), &(k.now() + DAY), &None, &(k.now() + HOUR)).unwrap_err(),
        err(Error::UnknownAuthority)
    );
}
