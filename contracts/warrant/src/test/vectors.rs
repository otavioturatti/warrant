//! Cross-language checks: the Rust verifiers accept exactly what the
//! TypeScript provers in packages/core produce (shared JSON vectors).

extern crate std;

use soroban_sdk::{Bytes, BytesN, Env};

use crate::pop;
use crate::proofs::{self, POK_DOMAIN};

const DLEQ: &str = include_str!("../../../../packages/core/test/vectors/dleq-v1.json");
const DELIVERY: &str = include_str!("../../../../packages/core/test/vectors/delivery-v1.json");
const POP: &str = include_str!("../../../../packages/core/test/vectors/pop-v1.json");
const POP2: &str = include_str!("../../../../packages/core/test/vectors/pop-v2.json");
const RESHARE: &str = include_str!("../../../../packages/core/test/vectors/reshare-v1.json");
const QUORUM: &str = include_str!("../../../../test-vectors/INSECURE/testnet-quorum-key-id0.json");

fn hx<const L: usize>(e: &Env, s: &str) -> BytesN<L> {
    let v = hex::decode(s).unwrap();
    BytesN::from_array(e, &v.try_into().unwrap())
}

fn bytes(e: &Env, s: &str) -> Bytes {
    Bytes::from_slice(e, &hex::decode(s).unwrap())
}

#[test]
fn dleq_vectors_from_typescript() {
    let v: serde_json::Value = serde_json::from_str(DLEQ).unwrap();
    let e = Env::default();
    e.cost_estimate().budget().reset_unlimited();
    for case in v["dleq"].as_array().unwrap() {
        let ok = proofs::verify_dleq(
            &e,
            &hx::<64>(&e, case["Ki"].as_str().unwrap()),
            &hx::<64>(&e, case["rE"].as_str().unwrap()),
            &hx::<64>(&e, case["D"].as_str().unwrap()),
            &bytes(&e, case["ctx"].as_str().unwrap()),
            &hx::<48>(&e, case["proof"].as_str().unwrap()),
        );
        assert_eq!(ok, case["valid"].as_bool().unwrap(), "{}", case["name"]);
    }
    let c = crate::grumpkin::Curve::new(&e);
    for m in v["mul"].as_array().unwrap() {
        let p = c.decode(&hx::<64>(&e, m["p"].as_str().unwrap())).unwrap();
        let k: BytesN<32> = hx(&e, m["k"].as_str().unwrap());
        assert_eq!(c.to_bytes(&c.mul(&p, &k.to_array())), hx::<64>(&e, m["kp"].as_str().unwrap()));
    }
}

/// Threshold proofs of possession made by packages/core/src/pop.ts with the
/// binding factors of RFC 9591, section 4.4 (pop-v2.json, the current build):
/// the contract derives the same message, binding factors, R and #983
/// challenge, accepts exactly the valid partials, and accepts the aggregate.
#[test]
fn pop_vectors_from_typescript() {
    let v: serde_json::Value = serde_json::from_str(POP2).unwrap();
    let e = Env::default();
    e.cost_estimate().budget().reset_unlimited();
    let reg: [u8; 56] = v["registry"].as_str().unwrap().as_bytes().try_into().unwrap();
    let id = v["auditorId"].as_u64().unwrap() as u32;
    let key = hx::<64>(&e, v["K"].as_str().unwrap());
    let msg = pop::signed_message(&e, &reg, id);
    assert_eq!(msg, bytes(&e, v["msg"].as_str().unwrap()), "msg");
    for case in v["cases"].as_array().unwrap() {
        let session = case["session"].as_u64().unwrap() as u32;
        let (set, ki) = signers(&e, case);
        let rhos = pop::binding_factors(&e, &key, &set, &msg);
        for (x, rho) in rhos.iter().enumerate() {
            assert_eq!(hex::encode(rho), case["rho"][x].as_str().unwrap(), "rho, session {session}");
        }
        check_session(&e, &reg, id, &key, case, &set, &ki, &rhos);
    }
}

/// The proofs of possession of the warrant-phase3 and warrant-phase4 builds
/// (pop-v1.json: 128-bit binding factors, given in the file). This build no
/// longer derives them, but its arithmetic still recomputes their R, accepts
/// exactly their valid partials and accepts their aggregate.
#[test]
fn pop_v1_vectors_still_verify_with_their_binding_factors() {
    let v: serde_json::Value = serde_json::from_str(POP).unwrap();
    let e = Env::default();
    e.cost_estimate().budget().reset_unlimited();
    let reg: [u8; 56] = v["registry"].as_str().unwrap().as_bytes().try_into().unwrap();
    let id = v["auditorId"].as_u64().unwrap() as u32;
    let key = hx::<64>(&e, v["K"].as_str().unwrap());
    for case in v["cases"].as_array().unwrap() {
        let (set, ki) = signers(&e, case);
        let rhos = [0usize, 1].map(|x| {
            let mut r = [0u8; 32];
            r[16..].copy_from_slice(&hex::decode(case["rho"][x].as_str().unwrap()).unwrap());
            r
        });
        check_session(&e, &reg, id, &key, case, &set, &ki, &rhos);
    }
}

type SignerSet = [(u32, BytesN<64>, BytesN<64>); 2];

fn signers(e: &Env, case: &serde_json::Value) -> (SignerSet, [BytesN<64>; 2]) {
    let sg = case["signers"].as_array().unwrap();
    let entry = |x: usize| {
        (sg[x]["guardian"].as_u64().unwrap() as u32, hx::<64>(e, sg[x]["D"].as_str().unwrap()), hx::<64>(e, sg[x]["E"].as_str().unwrap()))
    };
    ([entry(0), entry(1)], [0usize, 1].map(|x| hx::<64>(e, sg[x]["Ki"].as_str().unwrap())))
}

/// R from the binding factors, the #983 challenge, every partial and the aggregate of one vector session.
#[allow(clippy::too_many_arguments)]
fn check_session(
    e: &Env,
    reg: &[u8; 56],
    id: u32,
    key: &BytesN<64>,
    case: &serde_json::Value,
    set: &SignerSet,
    ki: &[BytesN<64>; 2],
    rhos: &[[u8; 32]; 2],
) {
    let session = case["session"].as_u64().unwrap();
    let r = pop::group_commitment(e, set, rhos);
    assert_eq!(r, hx::<64>(e, case["R"].as_str().unwrap()), "R, session {session}");
    let c = pop::possession_challenge(e, reg, id, key, &r);
    assert_eq!(c, hx::<32>(e, case["c"].as_str().unwrap()), "c, session {session}");
    let c_red = pop::reduce(e, &c.to_array());
    for p in case["partials"].as_array().unwrap() {
        let g = p["guardian"].as_u64().unwrap() as u32;
        let x = if set[0].0 == g { 0 } else { 1 };
        let s = hx::<32>(e, p["s"].as_str().unwrap()).to_array();
        let ok = pop::verify_partial(e, &ki[x], &set[x].1, &set[x].2, &rhos[x], &c_red, &s, g, set[1 - x].0);
        assert_eq!(ok, p["valid"].as_bool().unwrap(), "partial of {g}, session {session}");
    }
    let s = hx::<32>(e, case["s"].as_str().unwrap()).to_array();
    assert!(pop::verify_aggregate(e, key, &r, &c_red, &s), "aggregate, session {session}");
}

#[test]
fn delivery_vectors_from_typescript() {
    let v: serde_json::Value = serde_json::from_str(DELIVERY).unwrap();
    let e = Env::default();
    e.cost_estimate().budget().reset_unlimited();
    for case in v["cases"].as_array().unwrap() {
        let mut ctx = bytes(&e, case["ctx"].as_str().unwrap());
        ctx.extend_from_array(&(case["index"].as_u64().unwrap() as u32).to_be_bytes());
        let ok = proofs::verify_delivery(
            &e,
            &hx::<64>(&e, case["Ki"].as_str().unwrap()),
            &hx::<64>(&e, case["rE"].as_str().unwrap()),
            &hx::<64>(&e, case["A"].as_str().unwrap()),
            &hx::<64>(&e, case["U"].as_str().unwrap()),
            &hx::<64>(&e, case["V"].as_str().unwrap()),
            &ctx,
            &hx::<80>(&e, case["proof"].as_str().unwrap()),
        );
        assert_eq!(ok, case["valid"].as_bool().unwrap(), "{}", case["name"]);
    }
}

/// The proofs of knowledge of the real testnet DKG (made by `deal` in
/// packages/core) pass the on-chain verifier; tampered ones do not.
#[test]
fn dkg_proofs_of_knowledge_from_typescript() {
    let q: serde_json::Value = serde_json::from_str(QUORUM).unwrap();
    let e = Env::default();
    e.cost_estimate().budget().reset_unlimited();
    let ctx = q["dkg"]["ctx"].as_str().unwrap();
    for d in q["dkg"]["dealings"].as_array().unwrap() {
        let dealer = d["dealer"].as_u64().unwrap() as u32;
        let mut c = bytes(&e, ctx);
        c.extend_from_array(&dealer.to_be_bytes());
        let a0 = hx::<64>(&e, d["commitments"][0].as_str().unwrap());
        let pok = hx::<48>(&e, d["pok"].as_str().unwrap());
        assert!(proofs::verify_schnorr(&e, POK_DOMAIN, &a0, &c, &pok), "dealer {dealer}");
        let mut other = bytes(&e, ctx);
        other.extend_from_array(&(dealer % 3 + 1).to_be_bytes());
        assert!(!proofs::verify_schnorr(&e, POK_DOMAIN, &a0, &other, &pok));
        let a1 = hx::<64>(&e, d["commitments"][1].as_str().unwrap());
        assert!(!proofs::verify_schnorr(&e, POK_DOMAIN, &a1, &c, &pok));
    }
}

/// Writes packages/core/test/vectors/contract-v1.json: the contract's contexts
/// and hashes for fixed inputs, plus a proof of knowledge and a proof of
/// possession made by the Rust test prover. packages/core/test/wire.test.ts
/// recomputes everything in TypeScript. Run with `cargo test -- --ignored`.
#[test]
#[ignore]
fn write_contract_vectors() {
    use super::kit::*;
    use crate::proofs::AUTHORITY_POP_DOMAIN;
    use crate::types::*;
    use soroban_sdk::Vec;

    let k = Kit::new();
    let e = &k.e;
    let h = |b: &[u8]| hex::encode(b);
    let id = k.c.address.clone();
    let instance = e.as_contract(&id, || proofs::instance_ctx(e));
    let (a0, _, pok) = k.dealing(1, 2);
    let pop = prove_schnorr(e, AUTHORITY_POP_DOMAIN, &k.authority_ctx(&k.authority), &k.auth_secret, &sc("pop nonce"));
    let event = ev(e, 7);
    let re = r_e(e, 7);
    let scope_items = scope(e, &[3, 7]);
    let salt = salt(e, 2);
    let bundle = Vec::from_array(e, [filler_item(e, ev(e, 3), r_e(e, 3), 1), filler_item(e, ev(e, 9), r_e(e, 9), 4)]);
    let item_json = |it: &ScopeItem| serde_json::json!({"txHash": h(&it.event.tx_hash.to_array()), "eventIndex": it.event.event_index, "rE": h(&it.r_e.to_array())});
    let ditem_json = |it: &DeliveryItem| {
        serde_json::json!({
            "txHash": h(&it.event.tx_hash.to_array()), "eventIndex": it.event.event_index, "rE": h(&it.r_e.to_array()),
            "U": h(&it.u.to_array()), "V": h(&it.v.to_array()), "proof": h(&it.proof.to_array())
        })
    };
    let mut ibytes = std::vec![0u8; instance.len() as usize];
    instance.copy_into_slice(&mut ibytes);
    let bytes_hex = |b: &soroban_sdk::Bytes| {
        let mut v = std::vec![0u8; b.len() as usize];
        b.copy_into_slice(&mut v);
        hex::encode(v)
    };
    let v = serde_json::json!({
        "what": "Byte encodings of contracts/warrant (proofs.rs), produced by the Rust test kit",
        "networkId": h(&e.ledger().network_id().to_array()),
        "contract": std::string::String::from_utf8(proofs::strkey(&id).to_vec()).unwrap(),
        "instanceCtx": hex::encode(&ibytes),
        "pok": {"epoch": 1, "dealer": 2, "ctx": bytes_hex(&k.pok_ctx(1, 2)), "A0": h(&a0.to_array()), "proof": h(&pok.to_array())},
        "authority": {
            "address": std::string::String::from_utf8(proofs::strkey(&k.authority).to_vec()).unwrap(),
            "ctx": bytes_hex(&k.authority_ctx(&k.authority)),
            "A": h(&k.authority_key().to_array()),
            "proof": h(&pop.to_array())
        },
        "delivery": {"warrant": 5, "event": {"txHash": h(&event.tx_hash.to_array()), "eventIndex": event.event_index}, "rE": h(&re.to_array()), "ctx": bytes_hex(&k.delivery_ctx(5, &event, &re))},
        "scope": {
            "items": scope_items.iter().map(|i| item_json(&i)).collect::<std::vec::Vec<_>>(),
            "salt": h(&salt.to_array()),
            "hash": h(&e.as_contract(&id, || proofs::scope_hash(e, &scope_items, &salt)).to_array())
        },
        "bundle": {
            "warrant": 5, "guardian": 2,
            "items": bundle.iter().map(|i| ditem_json(&i)).collect::<std::vec::Vec<_>>(),
            "hash": h(&k.bundle_hash(5, 2, &bundle).to_array())
        }
    });
    std::fs::write("../../packages/core/test/vectors/contract-v1.json", serde_json::to_string_pretty(&v).unwrap() + "\n").unwrap();
}

/// The committed contract-v1.json still matches the Rust encodings.
#[test]
fn contract_vectors_match_the_committed_file() {
    use crate::types::*;
    use soroban_sdk::Vec;
    const CONTRACT: &str = include_str!("../../../../packages/core/test/vectors/contract-v1.json");
    let v: serde_json::Value = serde_json::from_str(CONTRACT).unwrap();
    let e = Env::default();
    let ev = |j: &serde_json::Value| EventRef {
        tx_hash: hx(&e, j["txHash"].as_str().unwrap()),
        event_index: j["eventIndex"].as_u64().unwrap() as u32,
    };
    let mut scope = Vec::new(&e);
    for it in v["scope"]["items"].as_array().unwrap() {
        scope.push_back(ScopeItem { event: ev(it), r_e: hx(&e, it["rE"].as_str().unwrap()) });
    }
    assert_eq!(
        proofs::scope_hash(&e, &scope, &hx(&e, v["scope"]["salt"].as_str().unwrap())),
        hx::<32>(&e, v["scope"]["hash"].as_str().unwrap())
    );
    let mut bundle = Vec::new(&e);
    for it in v["bundle"]["items"].as_array().unwrap() {
        bundle.push_back(DeliveryItem {
            event: ev(it),
            r_e: hx(&e, it["rE"].as_str().unwrap()),
            u: hx(&e, it["U"].as_str().unwrap()),
            v: hx(&e, it["V"].as_str().unwrap()),
            proof: hx(&e, it["proof"].as_str().unwrap()),
        });
    }
    let (w, g) = (v["bundle"]["warrant"].as_u64().unwrap() as u32, v["bundle"]["guardian"].as_u64().unwrap() as u32);
    assert_eq!(proofs::bundle_hash(&e, w, g, &bundle), hx::<32>(&e, v["bundle"]["hash"].as_str().unwrap()));
}

/// Redistributions made by packages/core/src/reshare.ts (reshare-v1.json):
/// the contract computes the same K'_i = K + i * sum lambda_j b1_j for every
/// dealer set of {1, 2, 3}, and refuses dealings that do not interpolate to K.
#[test]
fn reshare_vectors_from_typescript() {
    let v: serde_json::Value = serde_json::from_str(RESHARE).unwrap();
    let e = Env::default();
    e.cost_estimate().budget().reset_unlimited();
    let key = hx::<64>(&e, v["key"].as_str().unwrap());
    let points = |a: &serde_json::Value| {
        let mut out = soroban_sdk::Vec::new(&e);
        for p in a.as_array().unwrap() {
            out.push_back(hx::<64>(&e, p.as_str().unwrap()));
        }
        out
    };
    for case in v["cases"].as_array().unwrap() {
        let mut dealers = soroban_sdk::Vec::new(&e);
        for d in case["dealers"].as_array().unwrap() {
            dealers.push_back(d.as_u64().unwrap() as u32);
        }
        let got = crate::reshare::reshared_verification(&e, &key, &dealers, &points(&case["b0"]), &points(&case["b1"]));
        if case["verification"].is_null() {
            assert!(got.is_none(), "{}", case["name"]);
        } else {
            assert_eq!(got.unwrap(), points(&case["verification"]), "{}", case["name"]);
        }
    }
    // A new guardian's proof of possession of its share, made in TypeScript.
    let p = &v["possession"];
    let who = soroban_sdk::Address::from_str(&e, p["guardian"].as_str().unwrap());
    let instance = soroban_sdk::Bytes::from_slice(&e, &hex::decode(p["instance"].as_str().unwrap()).unwrap());
    let u = |k: &str| p[k].as_u64().unwrap() as u32;
    let ctx = proofs::reshare_pok_ctx_from(instance, u("id"), u("generation"), u("index"), &who);
    assert_eq!(ctx, soroban_sdk::Bytes::from_slice(&e, &hex::decode(p["ctx"].as_str().unwrap()).unwrap()));
    let key = hx::<64>(&e, p["key"].as_str().unwrap());
    let proof = hx::<48>(&e, p["proof"].as_str().unwrap());
    assert!(proofs::verify_schnorr(&e, proofs::RESHARE_POK_DOMAIN, &key, &ctx, &proof));
    assert!(!proofs::verify_schnorr(&e, proofs::POK_DOMAIN, &key, &ctx, &proof), "bound to its domain");
}
