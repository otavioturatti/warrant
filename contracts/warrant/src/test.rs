extern crate std;

use std::println;
use std::string::ToString;

use soroban_sdk::{
    testutils::Address as _,
    Address, Bytes, BytesN, Env, Symbol, Vec,
};

use crate::{Error, WarrantContract, WarrantContractClient};

mod registry {
    soroban_sdk::contractimport!(file = "../../wasm/oz-0.8.0-auditor-registry.wasm");
}

const DLEQ: &str = include_str!("../../../packages/core/test/vectors/dleq-v1.json");
const DELIVERY: &str = include_str!("../../../packages/core/test/vectors/delivery-v1.json");
const QUORUM: &str = include_str!("../../../packages/core/test/vectors/testnet-quorum-key-id0.json");

fn hx<const L: usize>(e: &Env, s: &str) -> BytesN<L> {
    let v = hex::decode(s).unwrap();
    BytesN::from_array(e, &v.try_into().unwrap())
}

fn ce(err: Error) -> Result<soroban_sdk::Error, soroban_sdk::InvokeError> {
    Ok(soroban_sdk::Error::from_contract_error(err as u32))
}

fn cpu(e: &Env) -> u64 {
    e.cost_estimate().budget().cpu_instruction_cost()
}

fn reset(e: &Env) {
    e.cost_estimate().budget().reset_unlimited();
}

#[test]
fn dleq_and_mul_agree_with_the_typescript_vectors() {
    let v: serde_json::Value = serde_json::from_str(DLEQ).unwrap();
    let e = Env::default();
    let reg = Address::generate(&e);
    let gs = Vec::from_array(&e, [Address::generate(&e), Address::generate(&e), Address::generate(&e)]);
    let id = e.register(WarrantContract, (reg, 0u32, gs));
    let c = WarrantContractClient::new(&e, &id);
    for m in v["mul"].as_array().unwrap() {
        reset(&e);
        let got = c.mul_256(&hx::<64>(&e, m["p"].as_str().unwrap()), &hx::<32>(&e, m["k"].as_str().unwrap()));
        assert_eq!(got, hx::<64>(&e, m["kp"].as_str().unwrap()));
        println!("mul_256 (Jacobian): {} instructions (native test build)", cpu(&e));
    }
    for case in v["dleq"].as_array().unwrap() {
        reset(&e);
        let ok = c.check_dleq(
            &hx::<64>(&e, case["Ki"].as_str().unwrap()),
            &hx::<64>(&e, case["rE"].as_str().unwrap()),
            &hx::<64>(&e, case["D"].as_str().unwrap()),
            &Bytes::from_slice(&e, &hex::decode(case["ctx"].as_str().unwrap()).unwrap()),
            &hx::<48>(&e, case["proof"].as_str().unwrap()),
        );
        assert_eq!(ok, case["valid"].as_bool().unwrap(), "{}", case["name"]);
        println!("check_dleq [{}]: {} instructions (native test build)", case["name"], cpu(&e));
    }
}

/// The recorded testnet DKG and partials, replayed against OpenZeppelin's real registry wasm.
#[test]
fn warrant_sets_the_registry_key_and_checks_real_partials() {
    let q: serde_json::Value = serde_json::from_str(QUORUM).unwrap();
    let e = Env::default();
    e.mock_all_auths();
    reset(&e);

    let admin = Address::generate(&e);
    let reg_id = e.register(registry::WASM, (admin.clone(), admin.clone()));
    let reg = registry::Client::new(&e, &reg_id);
    let g = [Address::generate(&e), Address::generate(&e), Address::generate(&e)];
    let id = e.register(WarrantContract, (reg_id.clone(), 0u32, Vec::from_array(&e, g.clone())));
    let c = WarrantContractClient::new(&e, &id);
    reg.grant_role(&id, &Symbol::new(&e, "manager"), &admin);

    let dealings = q["dkg"]["dealings"].as_array().unwrap();
    for (j, d) in dealings.iter().enumerate() {
        let com = d["commitments"].as_array().unwrap();
        reset(&e);
        c.post_dkg(&g[j], &hx::<64>(&e, com[0].as_str().unwrap()), &hx::<64>(&e, com[1].as_str().unwrap()));
        println!("post_dkg: {} instructions", cpu(&e));
    }
    assert_eq!(c.try_post_dkg(&g[0], &hx::<64>(&e, dealings[0]["commitments"][0].as_str().unwrap()), &hx::<64>(&e, dealings[0]["commitments"][1].as_str().unwrap())).unwrap_err(), ce(Error::AlreadyPosted));
    reset(&e);
    let k = c.finalize_key(&false);
    println!("finalize_key (K, K_1..K_3, register_key in the OZ registry): {} instructions", cpu(&e));
    let want = hx::<64>(&e, q["groupKey"].as_str().unwrap());
    assert_eq!(k, want);
    assert_eq!(reg.get_key(&0), want, "the registry holds the quorum key, set by the Warrant contract as manager");
    let keys = c.keys();
    for i in 1..=3u32 {
        assert_eq!(keys.verification.get(i - 1).unwrap(), hx::<64>(&e, q["verificationKeys"][i.to_string()].as_str().unwrap()));
    }

    let authority = Address::generate(&e);
    reset(&e);
    let w = c.open_warrant(&authority, &BytesN::from_array(&e, &[1; 32]), &BytesN::from_array(&e, &[2; 32]));
    println!("open_warrant: {} instructions", cpu(&e));
    let ev_ctx: BytesN<32> = {
        let s = std::format!(
            "warrant/event/v1|{}|{}|{}",
            q["network"].as_str().unwrap(),
            q["token"].as_str().unwrap(),
            q["eventId"].as_str().unwrap().to_lowercase()
        );
        e.crypto().sha256(&Bytes::from_slice(&e, s.as_bytes())).into()
    };
    let r_e = hx::<64>(&e, q["event"]["rE"].as_str().unwrap());
    let part = |i: usize| {
        let p = &q["partials"][i - 1];
        assert_eq!(p["index"].as_u64().unwrap() as usize, i);
        (hx::<64>(&e, p["D"].as_str().unwrap()), hx::<48>(&e, p["proof"].as_str().unwrap()))
    };

    let (d1, p1) = part(1);
    assert_eq!(c.try_deliver(&w, &g[0], &ev_ctx, &r_e, &d1, &p1).unwrap_err(), ce(Error::NotApproved));
    for gi in [0usize, 1] {
        reset(&e);
        c.approve(&w, &g[gi]);
        println!("approve: {} instructions", cpu(&e));
    }
    assert_eq!(c.try_approve(&w, &g[0]).unwrap_err(), ce(Error::AlreadyVoted));
    let (d3, p3) = part(3);
    assert_eq!(c.try_deliver(&w, &g[2], &ev_ctx, &r_e, &d3, &p3).unwrap_err(), ce(Error::NotApprover));
    // guardian 2's partial submitted as guardian 1's: wrong K_i and wrong context.
    let (d2, p2) = part(2);
    assert_eq!(c.try_deliver(&w, &g[0], &ev_ctx, &r_e, &d2, &p2).unwrap_err(), ce(Error::BadProof));
    reset(&e);
    c.deliver(&w, &g[0], &ev_ctx, &r_e, &d1, &p1);
    println!("deliver (on-chain DLEQ check against K_1): {} instructions", cpu(&e));
    c.deliver(&w, &g[1], &ev_ctx, &r_e, &d2, &p2);
    assert_eq!(c.try_deliver(&w, &g[1], &ev_ctx, &r_e, &d2, &p2).unwrap_err(), ce(Error::AlreadyDelivered));
    assert_eq!(c.warrant(&w).delivered, Vec::from_array(&e, [1u32, 2]));
}

#[test]
fn encrypted_delivery_agrees_with_the_typescript_vectors() {
    let v: serde_json::Value = serde_json::from_str(DELIVERY).unwrap();
    let e = Env::default();
    let reg = Address::generate(&e);
    let gs = Vec::from_array(&e, [Address::generate(&e), Address::generate(&e), Address::generate(&e)]);
    let id = e.register(WarrantContract, (reg, 0u32, gs));
    let c = WarrantContractClient::new(&e, &id);
    for case in v["cases"].as_array().unwrap() {
        let mut ctx = Bytes::from_slice(&e, &hex::decode(case["ctx"].as_str().unwrap()).unwrap());
        ctx.extend_from_array(&(case["index"].as_u64().unwrap() as u32).to_be_bytes());
        reset(&e);
        let ok = c.check_delivery(
            &hx::<64>(&e, case["Ki"].as_str().unwrap()),
            &hx::<64>(&e, case["rE"].as_str().unwrap()),
            &hx::<64>(&e, case["A"].as_str().unwrap()),
            &hx::<64>(&e, case["U"].as_str().unwrap()),
            &hx::<64>(&e, case["V"].as_str().unwrap()),
            &ctx,
            &hx::<80>(&e, case["proof"].as_str().unwrap()),
        );
        assert_eq!(ok, case["valid"].as_bool().unwrap(), "{}", case["name"]);
        println!("check_delivery [{}]: {} instructions (native test build)", case["name"], cpu(&e));
    }
}
