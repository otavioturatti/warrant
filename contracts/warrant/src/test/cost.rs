//! Instruction costs with the contract compiled to wasm and metered as on
//! chain (the native test build is not metered for its own code). Needs the
//! release wasm: run `stellar contract build` first, then
//! `cargo test --release cost -- --ignored --nocapture`.
//!
//! Calibration: post_dkg measures here within a few percent of what testnet
//! charged for the same code (125.7M to 133M instructions, fase 1).

extern crate std;

use std::format;
use std::println;
use std::string::String;
use std::vec::Vec as StdVec;

use num_bigint::BigUint;
use soroban_sdk::{BytesN, Vec};

use super::kit::*;
use crate::types::*;

const LIMIT: u64 = 400_000_000;
/// challenge_item must leave at least 10% of the limit unused.
const TARGET: u64 = 360_000_000;

fn wasm() -> StdVec<u8> {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/target/wasm32v1-none/release/warrant.wasm");
    std::fs::read(path).unwrap_or_else(|_| panic!("{path} is missing: run stellar contract build first"))
}

struct Costs<'a> {
    k: &'a Kit,
    rows: StdVec<(String, u64)>,
}

impl Costs<'_> {
    /// Runs one top-level call and records its instructions (the budget resets before each call).
    fn run<T>(&mut self, name: &str, f: impl FnOnce() -> T) -> T {
        let out = f();
        let cpu = self.k.e.cost_estimate().budget().cpu_instruction_cost();
        self.rows.push((String::from(name), cpu));
        out
    }
}

fn real_items(k: &Kit, id: u32, g: u32, events: &[u8]) -> Vec<DeliveryItem> {
    let e = &k.e;
    let mut v = Vec::new(e);
    for &n in events {
        let r = r_e(e, n);
        let ctx = k.delivery_ctx(id, &ev(e, n), &r);
        let (u, vv, proof) = prove_delivery(e, g, &k.share(g), &r, &k.authority_key(), &ctx, &format!("cost {id} {g} {n}"));
        v.push_back(DeliveryItem { event: ev(e, n), r_e: r, u, v: vv, proof });
    }
    v
}

#[test]
#[ignore = "needs target/wasm32v1-none/release/warrant.wasm (stellar contract build)"]
fn challenge_item_fits_the_transaction_limit_in_wasm() {
    let k = Kit::with(KitOptions { wasm: Some(wasm()), ..KitOptions::default() });
    // Measured and compared below, instead of the test environment stopping at the first call above the limit.
    k.e.cost_estimate().disable_resource_limits();
    let e = &k.e;
    let mut c = Costs { k: &k, rows: StdVec::new() };
    for j in 1..=3u32 {
        let (a0, a1, pok) = k.dealing(1, j);
        c.run("post_dkg", || k.c.post_dkg(&1, &k.g[j as usize - 1], &a0, &a1, &pok));
    }
    for j in 1..=3u32 {
        c.run("post_dkg_shares", || k.c.post_dkg_shares(&1, &k.g[j as usize - 1], &k.shares_for(j)));
    }
    for j in 0..3 {
        c.run(if j < 2 { "confirm_dkg" } else { "confirm_dkg (third: K to the registry)" }, || k.c.confirm_dkg(&1, &k.g[j]));
    }
    c.run("propose_authority", || k.propose_authority());
    c.run("approve_authority", || k.c.approve_authority(&k.g[0], &k.authority));
    k.c.approve_authority(&k.g[1], &k.authority);
    let all = [1u8, 2, 3, 4, 5, 6, 7, 8];
    let id = c.run("open_warrant (8 events)", || k.open(&all, DAY, HOUR));
    c.run("approve", || k.c.approve(&id, &k.g[0]));
    k.c.approve(&id, &k.g[1]);
    let good = real_items(&k, id, 1, &all);
    let mut bad = real_items(&k, id, 2, &all);
    let mut it = bad.get(7).unwrap();
    it.v = add(e, &it.v, &h(e));
    bad.set(7, it);
    c.run("deliver", || k.deliver(id, 1, &good));
    k.deliver(id, 2, &bad);
    let order = BytesN::from_array(e, &[0xab; 32]);
    let later = k.now() + 2 * DAY;
    c.run("request_extension", || k.c.request_extension(&id, &later, &order));
    c.run("extend (first vote)", || k.c.extend(&id, &k.g[0], &later, &order));
    c.run("extend (second vote applies)", || k.c.extend(&id, &k.g[1], &later, &order));
    k.advance(2 * DAY);
    c.run("reveal_scope (8 events)", || k.reveal(id, &all));
    c.run("publish_delivery (8 items)", || k.c.publish_delivery(&id, &1, &good));
    k.c.publish_delivery(&id, &2, &bad);

    let mut worst = 0u64;
    for slot in 0..8u32 {
        let ok = c.run("challenge_item (valid proof)", || k.c.challenge_item(&id, &1, &slot));
        assert!(ok);
    }
    let ok = c.run("challenge_item (invalid proof: violation and suspension)", || k.c.challenge_item(&id, &2, &7));
    assert!(!ok);
    for (name, cpu) in c.rows.iter() {
        println!("{name}: {cpu} instructions");
        assert!(*cpu <= LIMIT, "{name} costs {cpu}, above the {LIMIT} limit");
        if name.starts_with("challenge_item") {
            worst = worst.max(*cpu);
        }
    }
    println!("worst challenge_item: {worst} instructions ({}% of the {LIMIT} limit)", worst * 100 / LIMIT);
    assert!(worst <= TARGET, "challenge_item costs {worst}, above the {TARGET} target");
}

#[test]
#[ignore = "needs target/wasm32v1-none/release/warrant.wasm (stellar contract build)"]
fn proof_of_possession_and_dkg_blame_fit_the_transaction_limit_in_wasm() {
    let k = Kit::with(KitOptions { wasm: Some(wasm()), bound: true, ..KitOptions::default() });
    k.e.cost_estimate().disable_resource_limits();
    let e = &k.e;
    let mut c = Costs { k: &k, rows: StdVec::new() };
    k.post_round1(1);
    k.post_round2(1);
    c.run("complain", || k.c.complain(&1, &k.g[1], &1));
    let share = BytesN::from_array(e, &be32(&k.fshare(1, 2)));
    c.run("answer_complaint (Feldman check)", || k.c.answer_complaint(&1, &k.g[0], &2, &share));
    k.c.confirm_dkg(&1, &k.g[0]);
    k.c.confirm_dkg(&1, &k.g[1]);
    c.run("confirm_dkg (third: K, K_i, opens the proof session)", || k.c.confirm_dkg(&1, &k.g[2]));
    let mut nonces = StdVec::new();
    for i in [2u32, 3] {
        let (n, d, ee) = k.pop_nonces(&format!("cost/{i}"));
        c.run(if i == 2 { "pop_commit" } else { "pop_commit (second: binding factors, R, c)" }, || {
            k.c.pop_commit(&1, &k.g[i as usize - 1], &d, &ee)
        });
        nonces.push((i, n));
    }
    for (idx, (i, n)) in nonces.iter().enumerate() {
        let s = BytesN::from_array(e, &be32(&k.pop_partial(1, *i, n)));
        let name = if idx == 0 {
            "pop_respond (partial check)"
        } else {
            "pop_respond (partial check, aggregate check, register_key in the #983 registry)"
        };
        assert!(c.run(name, || k.c.pop_respond(&1, &k.g[*i as usize - 1], &s)));
    }
    assert_eq!(k.reg.get_key(&0), k.c.group_key().key);
    for (name, cpu) in c.rows.iter() {
        println!("{name}: {cpu} instructions");
        assert!(*cpu <= TARGET, "{name} costs {cpu}, above the {TARGET} target");
    }
}

/// The proof of possession over many sessions, each on a fresh instance:
/// nonces from a different label every time, every signer pair in both
/// orders, and in one session out of three a wrong first partial (blame and a
/// new session). Prints the lowest, highest and mean instruction count of each
/// kind of call; every one must stay under TARGET. WARRANT_COST_SAMPLES sets
/// the number of sessions (default 36).
#[test]
#[ignore = "needs target/wasm32v1-none/release/warrant.wasm (stellar contract build)"]
fn proof_of_possession_costs_over_many_sessions() {
    let samples: usize = std::env::var("WARRANT_COST_SAMPLES").ok().and_then(|s| s.parse().ok()).unwrap_or(36);
    let bytes = wasm();
    let pairs = [(1u32, 2u32), (2, 1), (1, 3), (3, 1), (2, 3), (3, 2)];
    let kinds = [
        "pop_commit (second: binding factors, R, c)",
        "pop_respond (partial check)",
        "pop_respond (partial check, aggregate check, register_key in the #983 registry)",
        "pop_respond (wrong partial: blame, new session)",
    ];
    let mut seen: StdVec<StdVec<u64>> = kinds.iter().map(|_| StdVec::new()).collect();
    for t in 0..samples {
        let k = Kit::with(KitOptions { wasm: Some(bytes.clone()), bound: true, ..KitOptions::default() });
        k.e.cost_estimate().disable_resource_limits();
        k.dkg();
        let e = &k.e;
        let (a, b) = pairs[t % pairs.len()];
        let cpu = || k.e.cost_estimate().budget().cpu_instruction_cost();
        let (na, da, ea) = k.pop_nonces(&format!("sweep {t}/{a}"));
        k.c.pop_commit(&1, &k.g[a as usize - 1], &da, &ea);
        let (nb, db, eb) = k.pop_nonces(&format!("sweep {t}/{b}"));
        k.c.pop_commit(&1, &k.g[b as usize - 1], &db, &eb);
        seen[0].push(cpu());
        if t % 3 == 2 {
            let wrong = (k.pop_partial(1, a, &na) + num_bigint::BigUint::from(1u32)) % n();
            assert!(!k.c.pop_respond(&1, &k.g[a as usize - 1], &BytesN::from_array(e, &be32(&wrong))));
            seen[3].push(cpu());
            continue;
        }
        let sa = k.pop_partial(1, a, &na);
        assert!(k.c.pop_respond(&1, &k.g[a as usize - 1], &BytesN::from_array(e, &be32(&sa))));
        seen[1].push(cpu());
        let sb = k.pop_partial(1, b, &nb);
        assert!(k.c.pop_respond(&1, &k.g[b as usize - 1], &BytesN::from_array(e, &be32(&sb))));
        seen[2].push(cpu());
        assert_eq!(k.reg.get_key(&0), k.c.group_key().key);
    }
    for (name, v) in kinds.iter().zip(seen.iter()) {
        let (lo, hi) = (*v.iter().min().unwrap(), *v.iter().max().unwrap());
        let mean = v.iter().sum::<u64>() / v.len() as u64;
        println!("{name}: {} sessions, lowest {lo}, highest {hi}, mean {mean} instructions", v.len());
        assert!(hi <= TARGET, "{name} costs {hi}, above the {TARGET} target");
    }
}

/// The largest bundle publish_delivery takes (audit of Dec 18, C5): MAX_BUNDLE_ITEMS
/// items, all out of scope, the most violations and events one publication can
/// make (as in test/trail.rs), here in wasm and measured against the network's
/// limits for one transaction: the SDK's snapshot of Mainnet's settings, equal
/// to testnet's (`stellar network settings`, read on Dec 20, 2026). The
/// arguments' size is printed next to the transaction size limit, which the
/// host does not meter.
#[test]
#[ignore = "needs target/wasm32v1-none/release/warrant.wasm (stellar contract build)"]
fn the_largest_bundle_fits_the_network_limits_in_wasm() {
    use soroban_sdk::testutils::cost_estimate::{InvocationResourceLimits, NetworkInvocationResourceLimits};
    use soroban_sdk::xdr::ToXdr;
    let k = Kit::with(KitOptions { wasm: Some(wasm()), ..KitOptions::default() });
    k.e.cost_estimate().disable_resource_limits();
    k.dkg();
    k.propose_authority();
    k.c.approve_authority(&k.g[0], &k.authority);
    k.c.approve_authority(&k.g[1], &k.authority);
    let e = &k.e;
    let id = k.open(&[1], DAY, HOUR);
    k.c.approve(&id, &k.g[0]);
    k.c.approve(&id, &k.g[1]);
    let mut big = Vec::new(e);
    for n in 0..MAX_BUNDLE_ITEMS {
        let b = 100 + n as u8;
        big.push_back(filler_item(e, ev(e, b), BytesN::from_array(e, &[b; 64]), 2));
    }
    k.deliver(id, 2, &big);
    k.advance(DAY);
    k.reveal(id, &[1]);
    k.c.publish_delivery(&id, &2, &big);
    let r = k.e.cost_estimate().resources();
    assert_eq!(k.c.violations(&id).len(), MAX_BUNDLE_ITEMS);
    assert!(k.c.guardians().get(1).unwrap().suspended);
    let l = InvocationResourceLimits::mainnet();
    let args = (id, 2u32, big.clone()).to_xdr(e).len() as u64;
    let rows: [(&str, u64, u64); 7] = [
        ("instructions", r.instructions as u64, l.instructions as u64),
        ("memory bytes", r.mem_bytes as u64, l.mem_bytes as u64),
        ("disk read entries", r.disk_read_entries as u64, l.disk_read_entries as u64),
        ("write entries", r.write_entries as u64, l.write_entries as u64),
        ("disk read bytes", r.disk_read_bytes as u64, l.disk_read_bytes as u64),
        ("write bytes", r.write_bytes as u64, l.write_bytes as u64),
        ("contract events bytes", r.contract_events_size_bytes as u64, l.contract_events_size_bytes as u64),
    ];
    println!("publish_delivery, {MAX_BUNDLE_ITEMS} items out of scope:");
    for (name, used, limit) in rows {
        println!("  {name}: {used} of {limit} ({}%)", used * 100 / limit);
        assert!(used <= limit, "{name}: {used}, above the network's {limit}");
    }
    // The transaction carries the arguments plus the envelope, the footprint and the signatures (a few hundred bytes).
    println!("  arguments (XDR): {args} bytes; a transaction may have {} bytes (tx_max_size_bytes)", 132_096);
    assert!(args + 4_096 <= 132_096, "the arguments alone take {args} bytes");
}

/// A redistribution in wasm, for each dealer set: propose, approve, deal,
/// and the three confirmations (the third computes K'_i over D and starts the
/// next generation). D = {1, 3} is the set with a multiplication by 2^-1 mod n;
/// D = {2, 3} has the largest small coefficients (3 and -2).
#[test]
#[ignore = "needs target/wasm32v1-none/release/warrant.wasm (stellar contract build)"]
fn redistribution_fits_the_transaction_limit_in_wasm() {
    use soroban_sdk::testutils::Address as _;
    let bytes = wasm();
    for d in [[1u32, 2].as_slice(), &[1, 3], &[2, 3], &[1, 2, 3]] {
        let k = Kit::with(KitOptions { wasm: Some(bytes.clone()), ..KitOptions::default() });
        k.e.cost_estimate().disable_resource_limits();
        k.dkg();
        let e = &k.e;
        let mut c = Costs { k: &k, rows: StdVec::new() };
        let g4 = soroban_sdk::Address::generate(e);
        let cards = Vec::from_array(
            e,
            [
                GuardianCard { address: k.g[0].clone(), x25519: BytesN::from_array(e, &[1; 32]) },
                GuardianCard { address: k.g[1].clone(), x25519: BytesN::from_array(e, &[2; 32]) },
                GuardianCard { address: g4.clone(), x25519: BytesN::from_array(e, &[40; 32]) },
            ],
        );
        let id = c.run("propose_reshare", || k.c.propose_reshare(&k.g[0], &cards));
        let h = k.cards_hash(id);
        c.run("vote_reshare (second approval)", || k.c.vote_reshare(&k.g[1], &id, &h));
        for &j in d {
            let b0 = mul_h(e, &k.share(j));
            let b1 = mul_h(e, &sc(&format!("cost reshare c {j}")));
            let mut boxes = Vec::new(e);
            for i in 1..=3u32 {
                boxes.push_back(EncryptedShare { to: i, ciphertext: soroban_sdk::Bytes::from_array(e, &[(j * 16 + i) as u8; 92]) });
            }
            c.run("post_reshare_dealing", || k.c.post_reshare_dealing(&id, &k.g[j as usize - 1], &b0, &b1, &boxes));
        }
        let set = Vec::from_slice(e, d);
        let new = [k.g[0].clone(), k.g[1].clone(), g4];
        for (x, g) in new.iter().enumerate() {
            let i = x as u32 + 1;
            // k'_i = sum_{j in D} lambda_j (k_j + c_j * i), and its proof of possession.
            let mut s = BigUint::from(0u32);
            for &j in d {
                let sub = (k.share(j) + sc(&format!("cost reshare c {j}")) * BigUint::from(i)) % n();
                s = (s + Kit::lagrange_at_zero(j, d) * sub) % n();
            }
            let ctx = k.reshare_pok_ctx(id, 2, i, g);
            let pok = prove_schnorr(e, crate::proofs::RESHARE_POK_DOMAIN, &ctx, &s, &sc(&format!("cost pok {i}")));
            let name = match x {
                0 => format!("confirm_reshare (first: fixes D = {d:?}, K'_i, proof of possession)"),
                1 => String::from("confirm_reshare (proof of possession)"),
                _ => String::from("confirm_reshare (third: proof of possession, next generation)"),
            };
            c.run(&name, || k.c.confirm_reshare(&id, g, &set, &pok));
        }
        assert_eq!(k.c.generation(), 2);
        for (name, cpu) in c.rows.iter() {
            println!("D = {d:?}: {name}: {cpu} instructions");
            assert!(*cpu <= TARGET, "{name} costs {cpu}, above the {TARGET} target");
        }
    }
}

/// The calls the verification of Dec 20 changed, in wasm: an approval that joins a warrant after two deliveries,
/// a second redistribution approval held by a warrant (it records `held`), the cancellation of that proposal, and
/// the largest bundle a publication accepts: 53 items with real proofs, all outside an 8-event scope, the most
/// violations and events one call can record (the network limits contract events to 16,384 bytes a transaction).
#[test]
#[ignore = "needs target/wasm32v1-none/release/warrant.wasm (stellar contract build)"]
fn joining_held_approvals_and_the_largest_bundle_fit_the_limits_in_wasm() {
    use soroban_sdk::testutils::Address as _;
    let k = Kit::ready_with(KitOptions { wasm: Some(wasm()), ..KitOptions::default() });
    k.e.cost_estimate().disable_resource_limits();
    let e = &k.e;
    let mut c = Costs { k: &k, rows: StdVec::new() };
    // A warrant served by guardian 2 (a commitment that opens nothing) and guardian 1; guardian 3 joins it.
    let w = k.open(&[1], DAY, HOUR);
    c.run("approve (first vote)", || k.c.approve(&w, &k.g[1]));
    c.run("approve (second vote: the decision)", || k.c.approve(&w, &k.g[0]));
    k.c.deliver(&w, &k.g[1], &BytesN::from_array(e, &[0xee; 32]), &envelope(e, 10));
    k.deliver(w, 1, &real_items(&k, w, 1, &[1]));
    c.run("approve (joining after two deliveries)", || k.c.approve(&w, &k.g[2]));
    // A proposal whose second approval a warrant holds, then its cancellation.
    let g4 = soroban_sdk::Address::generate(e);
    let cards = Vec::from_array(
        e,
        [
            GuardianCard { address: k.g[0].clone(), x25519: BytesN::from_array(e, &[1; 32]) },
            GuardianCard { address: k.g[1].clone(), x25519: BytesN::from_array(e, &[2; 32]) },
            GuardianCard { address: g4, x25519: BytesN::from_array(e, &[40; 32]) },
        ],
    );
    let id = c.run("propose_reshare", || k.c.propose_reshare(&k.g[0], &cards));
    let held = k.open(&[2], 3 * DAY, 2 * DAY);
    k.c.approve(&held, &k.g[1]);
    k.c.approve(&held, &k.g[2]);
    let h = k.cards_hash(id);
    let counted = c.run("vote_reshare (held by a warrant: records held)", || k.c.vote_reshare(&k.g[1], &id, &h));
    assert!(!counted);
    k.advance(DKG_STEP_WINDOW + 1);
    c.run("reshare_timeout (held: no cooldown)", || k.c.reshare_timeout(&id));
    for (name, cpu) in c.rows.iter() {
        println!("{name}: {cpu} instructions");
        assert!(*cpu <= TARGET, "{name} costs {cpu}, above the {TARGET} target");
    }
    // The largest bundle publication accepts.
    let all = [1u8, 2, 3, 4, 5, 6, 7, 8];
    let big = k.open(&all, 4 * DAY, 3 * DAY);
    k.c.approve(&big, &k.g[0]);
    k.c.approve(&big, &k.g[1]);
    let events: StdVec<u8> = (0..MAX_BUNDLE_ITEMS as u8).map(|n| 100 + n).collect();
    let items = real_items(&k, big, 2, &events);
    k.deliver(big, 2, &items);
    k.advance(4 * DAY);
    k.reveal(big, &all);
    k.c.publish_delivery(&big, &2, &items);
    let r = k.e.cost_estimate().resources();
    println!(
        "publish_delivery ({} items outside an 8-event scope): {} instructions, {} bytes written, {} bytes of events (limit 16384, margin {})",
        MAX_BUNDLE_ITEMS,
        r.instructions,
        r.write_bytes,
        r.contract_events_size_bytes,
        16_384 - r.contract_events_size_bytes as i64
    );
    assert_eq!(k.c.violations(&big).len(), MAX_BUNDLE_ITEMS);
    assert!(r.contract_events_size_bytes <= 16_384);
}
