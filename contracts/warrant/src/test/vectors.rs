//! Cross-language checks: the Rust verifiers accept exactly what the
//! TypeScript provers in packages/core produce (shared JSON vectors).

extern crate std;

use soroban_sdk::{Bytes, BytesN, Env};

use crate::proofs::{self, POK_DOMAIN};

const DLEQ: &str = include_str!("../../../../packages/core/test/vectors/dleq-v1.json");
const DELIVERY: &str = include_str!("../../../../packages/core/test/vectors/delivery-v1.json");
const QUORUM: &str = include_str!("../../../../packages/core/test/vectors/testnet-quorum-key-id0.json");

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
