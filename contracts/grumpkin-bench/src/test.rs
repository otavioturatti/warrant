extern crate std;

use std::println;
use std::string::String;
use std::vec::Vec;

use soroban_sdk::{Bytes, BytesN, Env};

use crate::{GrumpkinBench, GrumpkinBenchClient};

const VECTORS: &str = include_str!("../../../packages/core/test/vectors/dleq-v1.json");

fn hx<const L: usize>(e: &Env, s: &str) -> BytesN<L> {
    let v = hex::decode(s).unwrap();
    BytesN::from_array(e, &v.try_into().unwrap())
}

fn bytes(e: &Env, s: &str) -> Bytes {
    Bytes::from_slice(e, &hex::decode(s).unwrap())
}

fn setup() -> (Env, GrumpkinBenchClient<'static>) {
    let e = Env::default();
    e.cost_estimate().budget().reset_unlimited();
    let id = e.register(GrumpkinBench, ());
    let client = GrumpkinBenchClient::new(&e, &id);
    (e, client)
}

fn cpu(e: &Env) -> u64 {
    e.cost_estimate().budget().cpu_instruction_cost()
}

#[test]
fn mul_256_matches_the_typescript_vectors() {
    let v: serde_json::Value = serde_json::from_str(VECTORS).unwrap();
    for m in v["mul"].as_array().unwrap() {
        let (e, c) = setup();
        let p = hx::<64>(&e, m["p"].as_str().unwrap());
        let k = hx::<32>(&e, m["k"].as_str().unwrap());
        let want = hx::<64>(&e, m["kp"].as_str().unwrap());
        e.cost_estimate().budget().reset_unlimited();
        assert_eq!(c.mul_256_via_mul(&p, &k), want);
        let a = cpu(&e);
        e.cost_estimate().budget().reset_unlimited();
        assert_eq!(c.mul_256_double_add(&p, &k), want);
        let b = cpu(&e);
        println!("mul256 via 4x mul(u128): {a} instructions; via double-and-add: {b}");
    }
}

#[test]
fn verify_dleq_accepts_the_typescript_proofs_and_refuses_tampering() {
    let v: serde_json::Value = serde_json::from_str(VECTORS).unwrap();
    let mut costs: Vec<(String, u64)> = Vec::new();
    for case in v["dleq"].as_array().unwrap() {
        let (e, c) = setup();
        let ki = hx::<64>(&e, case["Ki"].as_str().unwrap());
        let re = hx::<64>(&e, case["rE"].as_str().unwrap());
        let d = hx::<64>(&e, case["D"].as_str().unwrap());
        let ctx = bytes(&e, case["ctx"].as_str().unwrap());
        let proof = hx::<48>(&e, case["proof"].as_str().unwrap());
        let expect = case["valid"].as_bool().unwrap();
        e.cost_estimate().budget().reset_unlimited();
        assert_eq!(
            c.verify_dleq(&ki, &re, &d, &ctx, &proof),
            expect,
            "{}",
            case["name"]
        );
        costs.push((String::from(case["name"].as_str().unwrap()), cpu(&e)));
    }
    for (n, i) in costs {
        println!("verify_dleq [{n}]: {i} instructions");
    }
}

#[test]
fn mul_u128_and_add_costs() {
    let v: serde_json::Value = serde_json::from_str(VECTORS).unwrap();
    let (e, c) = setup();
    let p = hx::<64>(&e, v["mul"][0]["p"].as_str().unwrap());
    e.cost_estimate().budget().reset_unlimited();
    c.mul_u128(&p, &u128::MAX);
    println!("mul(u128::MAX): {} instructions", cpu(&e));
    let pts = soroban_sdk::vec![&e, p.clone(), p.clone(), p.clone()];
    e.cost_estimate().budget().reset_unlimited();
    c.add_n(&pts);
    println!("add of 3 points: {} instructions", cpu(&e));
}
