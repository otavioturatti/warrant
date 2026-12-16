//! Tests run against OpenZeppelin's real v0.8.0 auditor registry wasm
//! (wasm/oz-0.8.0-auditor-registry.wasm, bytes fetched from mainnet).

extern crate std;

mod authority;
mod challenge;
mod cost;
mod dkg;
mod glv;
mod kit;
mod props;
mod reads;
mod trail;
mod vectors;
mod warrant;

use soroban_sdk::testutils::Address as _;
use soroban_sdk::{Address, BytesN, Vec};

use crate::types::*;
use crate::WarrantContract;
use kit::*;

#[test]
fn the_constructor_refuses_bad_guardians_and_profiles() {
    let e = soroban_sdk::Env::default();
    let reg = Address::generate(&e);
    let a = Address::generate(&e);
    let b = Address::generate(&e);
    let card = |addr: &Address, x: u8| GuardianCard { address: addr.clone(), x25519: BytesN::from_array(&e, &[x; 32]) };
    let ok_cards = Vec::from_array(&e, [card(&a, 1), card(&b, 2), card(&Address::generate(&e), 3)]);
    let bad_guardians = [
        Vec::from_array(&e, [card(&a, 1), card(&b, 2)]),
        Vec::from_array(&e, [card(&a, 1), card(&a, 2), card(&b, 3)]),
        Vec::from_array(&e, [card(&a, 1), card(&b, 1), card(&Address::generate(&e), 3)]),
        Vec::from_array(&e, [card(&a, 0), card(&b, 2), card(&Address::generate(&e), 3)]),
    ];
    for cards in bad_guardians {
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            e.register(WarrantContract, (reg.clone(), 0u32, cards, profile(&e, true), quicknet(&e)));
        }));
        assert!(r.is_err());
    }
    let mut p = profile(&e, true);
    p.min_notice = p.max_notice + 1;
    let mut q = profile(&e, false);
    q.sunset = SunsetPolicy::Optional;
    let mut d = quicknet(&e);
    d.period = 0;
    for (prof, drand) in [(p, quicknet(&e)), (q, quicknet(&e)), (profile(&e, true), d)] {
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            e.register(WarrantContract, (reg.clone(), 0u32, ok_cards.clone(), prof, drand));
        }));
        assert!(r.is_err());
    }
    let id = e.register(WarrantContract, (reg.clone(), 7u32, ok_cards.clone(), profile(&e, true), quicknet(&e)));
    let c = crate::WarrantContractClient::new(&e, &id);
    assert_eq!(c.config().auditor_id, 7);
    assert_eq!(c.epoch(), 1);
    let gs = c.guardians();
    assert_eq!(gs.len(), 3);
    assert!(gs.iter().all(|g| !g.suspended));
    assert_eq!(c.dkg_status(&1).phase, DkgPhase::Collecting);
    assert_eq!(c.warrant_count(), 0);
}

#[test]
fn every_call_requires_the_right_signature() {
    use soroban_sdk::testutils::AuthorizedFunction;
    let k = Kit::ready();
    let id = k.open(&[1], DAY, HOUR, None);
    let auths = k.e.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, k.authority, "open_warrant is signed by the authority");
    k.c.approve(&id, &k.g[0]);
    let auths = k.e.auths();
    assert_eq!(auths[0].0, k.g[0], "approve is signed by the guardian");
    assert!(matches!(auths[0].1.function, AuthorizedFunction::Contract(_)));
}

#[test]
fn storage_ttls_follow_the_policy() {
    use soroban_sdk::testutils::storage::{Instance as _, Persistent as _};
    let k = Kit::ready();
    let id = k.open(&[1], DAY, HOUR, None);
    let max = k.e.storage().max_ttl();
    let (instance, warrant) = k.e.as_contract(&k.c.address, || {
        (k.e.storage().instance().get_ttl(), k.e.storage().persistent().get_ttl(&crate::DataKey::Warrant(id)))
    });
    assert_eq!(warrant, max, "trail entries live as long as the network allows");
    assert_eq!(instance, INSTANCE_TTL.min(max), "the instance and its code stay alive about 30 days past the last write");
}
