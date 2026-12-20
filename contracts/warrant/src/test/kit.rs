//! Test kit: a test-only prover (scalars mod n with num-bigint, points with
//! the contract's own curve code) and a fixture that deploys OpenZeppelin's
//! real v0.8.0 registry wasm next to the Warrant contract.
//!
//! Nothing here is production code: the group secret k is computed only to
//! check results, which the production path never does.

extern crate std;

use std::format;
use std::string::String;
use std::vec::Vec as StdVec;

use num_bigint::BigUint;
use sha2::{Digest, Sha256};
use soroban_sdk::testutils::{Address as _, Ledger};
use soroban_sdk::{Address, Bytes, BytesN, Env, Symbol, Vec};

use crate::grumpkin::Curve;
use crate::pop;
use crate::proofs::{self, AUTHORITY_POP_DOMAIN, DELIVERY_DOMAIN, H_BYTES, N_BE, POK_DOMAIN};
use crate::types::*;
use crate::{WarrantContract, WarrantContractClient};

pub mod registry {
    soroban_sdk::contractimport!(file = "../../wasm/oz-0.8.0-auditor-registry.wasm");
}

/// The registry with the fix for OpenZeppelin issue #983 (bind_auditor, proof of
/// possession), built from vendor/openzeppelin-983 (wasm/oz-983/README.md).
pub mod registry983 {
    soroban_sdk::contractimport!(file = "../../wasm/oz-983/auditor-registry-26551acc.wasm");
}

pub const T0: u64 = 1_800_000_000;
pub const HOUR: u64 = 3_600;
pub const DAY: u64 = 86_400;

pub fn err(e: Error) -> Result<soroban_sdk::Error, soroban_sdk::InvokeError> {
    Ok(soroban_sdk::Error::from_contract_error(e as u32))
}

// ---------------------------------------------------------------- scalars

pub fn n() -> BigUint {
    BigUint::from_bytes_be(&N_BE)
}

/// Deterministic non-zero scalar from a label.
pub fn sc(label: &str) -> BigUint {
    let d = Sha256::digest(label.as_bytes());
    let x = BigUint::from_bytes_be(&d) % n();
    if x == BigUint::from(0u32) {
        BigUint::from(1u32)
    } else {
        x
    }
}

pub fn be32(x: &BigUint) -> [u8; 32] {
    let b = x.to_bytes_be();
    let mut out = [0u8; 32];
    out[32 - b.len()..].copy_from_slice(&b);
    out
}

fn modn(x: BigUint) -> BigUint {
    x % n()
}

// ---------------------------------------------------------------- points

pub fn h(e: &Env) -> BytesN<64> {
    BytesN::from_array(e, &H_BYTES)
}

pub fn mul(e: &Env, k: &BigUint, p: &BytesN<64>) -> BytesN<64> {
    let c = Curve::new(e);
    let a = c.decode(p).expect("valid point");
    c.to_bytes(&c.mul(&a, &be32(&(k % n()))))
}

pub fn mul_h(e: &Env, k: &BigUint) -> BytesN<64> {
    mul(e, k, &h(e))
}

pub fn add(e: &Env, p: &BytesN<64>, q: &BytesN<64>) -> BytesN<64> {
    let c = Curve::new(e);
    if p.to_array() == [0u8; 64] {
        return q.clone();
    }
    if q.to_array() == [0u8; 64] {
        return p.clone();
    }
    let a = c.decode(p).expect("valid p");
    let b = c.decode(q).expect("valid q");
    c.to_bytes(&c.add_affine(&c.lift(&a), &b))
}

pub fn sub(e: &Env, p: &BytesN<64>, q: &BytesN<64>) -> BytesN<64> {
    let c = Curve::new(e);
    let b = c.decode(q).expect("valid q");
    add(e, p, &c.encode(&c.neg(&b)))
}

// ---------------------------------------------------------------- provers

/// Schnorr proof of knowledge of x (X = x*H), as packages/core `provePok` builds it.
pub fn prove_schnorr(e: &Env, domain: &[u8], ctx: &Bytes, x: &BigUint, nonce: &BigUint) -> BytesN<48> {
    let xp = mul_h(e, x);
    let t = mul_h(e, nonce);
    let c = proofs::challenge(e, domain, ctx, &[&h(e), &xp, &t]);
    let cb = BigUint::from_bytes_be(&c);
    let z = modn(nonce + cb * x);
    let mut out = [0u8; 48];
    out[..16].copy_from_slice(&c);
    out[16..].copy_from_slice(&be32(&z));
    BytesN::from_array(e, &out)
}

/// Encrypted delivery (U, V, proof) of guardian `index`, as packages/core `deliverPartial` builds it.
pub fn prove_delivery(
    e: &Env,
    index: u32,
    share: &BigUint,
    r_e: &BytesN<64>,
    a: &BytesN<64>,
    ctx: &Bytes,
    seed: &str,
) -> (BytesN<64>, BytesN<64>, BytesN<80>) {
    let t = sc(&format!("{seed}/t"));
    let w1 = sc(&format!("{seed}/w1"));
    let w2 = sc(&format!("{seed}/w2"));
    let ki = mul_h(e, share);
    let u = mul_h(e, &t);
    let v = add(e, &mul(e, share, r_e), &mul(e, &t, a));
    let t1 = mul_h(e, &w1);
    let t2 = mul_h(e, &w2);
    let t3 = add(e, &mul(e, &w1, r_e), &mul(e, &w2, a));
    let mut ictx = ctx.clone();
    ictx.extend_from_array(&index.to_be_bytes());
    let c = proofs::challenge(e, DELIVERY_DOMAIN, &ictx, &[&h(e), &ki, &u, &v, r_e, a, &t1, &t2, &t3]);
    let cb = BigUint::from_bytes_be(&c);
    let z1 = modn(&w1 + &cb * share);
    let z2 = modn(&w2 + &cb * &t);
    let mut p = [0u8; 80];
    p[..16].copy_from_slice(&c);
    p[16..48].copy_from_slice(&be32(&z1));
    p[48..].copy_from_slice(&be32(&z2));
    (u, v, BytesN::from_array(e, &p))
}

// ---------------------------------------------------------------- data

pub fn ev(e: &Env, n: u8) -> EventRef {
    EventRef { tx_hash: BytesN::from_array(e, &[n; 32]), event_index: n as u32 }
}

/// The ephemeral point of synthetic event n: r_n*H with r_n known to the test.
pub fn r_scalar(n: u8) -> BigUint {
    sc(&format!("event {n} r_e"))
}

pub fn r_e(e: &Env, n: u8) -> BytesN<64> {
    mul_h(e, &r_scalar(n))
}

pub fn scope(e: &Env, events: &[u8]) -> Vec<ScopeItem> {
    let mut v = Vec::new(e);
    for &n in events {
        v.push_back(ScopeItem { event: ev(e, n), r_e: r_e(e, n) });
    }
    v
}

pub fn salt(e: &Env, n: u8) -> BytesN<32> {
    BytesN::from_array(e, &[0x5a ^ n; 32])
}

/// A delivery item whose U, V and proof are filler bytes (the contract never checks them).
pub fn filler_item(e: &Env, event: EventRef, r_e: BytesN<64>, seed: u8) -> DeliveryItem {
    DeliveryItem {
        event,
        r_e,
        u: BytesN::from_array(e, &[seed; 64]),
        v: BytesN::from_array(e, &[seed.wrapping_add(1); 64]),
        proof: BytesN::from_array(e, &[seed.wrapping_add(2); 80]),
    }
}

/// An honest bundle with filler cryptography: one item per scope event, with the scope's R_e.
pub fn honest_items(e: &Env, events: &[u8], guardian: u32) -> Vec<DeliveryItem> {
    let mut v = Vec::new(e);
    for &n in events {
        v.push_back(filler_item(e, ev(e, n), r_e(e, n), guardian as u8));
    }
    v
}

pub fn envelope(e: &Env, len: u32) -> Bytes {
    let mut b = Bytes::new(e);
    for i in 0..len {
        b.push_back(i as u8);
    }
    b
}

/// v0.8.0 registry mode and the default lifetimes.
pub fn options(mode: RegistryMode) -> InstanceOptions {
    InstanceOptions { mode, ttl: TtlConfig { trail: DEFAULT_TRAIL_TTL, working: DEFAULT_WORKING_TTL } }
}

pub fn profile(e: &Env, public_trail: bool) -> Profile {
    Profile {
        name: Symbol::new(e, if public_trail { "transparency" } else { "br_judicial" }),
        min_notice: 60,
        max_notice: 90 * DAY,
        max_extension: 30 * DAY,
        grace: HOUR,
        public_trail,
    }
}

// ---------------------------------------------------------------- fixture

pub struct Kit {
    pub e: Env,
    pub c: WarrantContractClient<'static>,
    pub reg: registry::Client<'static>,
    pub admin: Address,
    pub g: [Address; 3],
    pub stranger: Address,
    pub authority: Address,
    /// coeffs[j] = (a_j0, a_j1) of dealer j + 1, for the current test epoch.
    pub coeffs: StdVec<(BigUint, BigUint)>,
    pub auth_secret: BigUint,
    /// The #983 registry client, in bound mode.
    pub reg983: Option<registry983::Client<'static>>,
}

pub struct KitOptions {
    pub public_trail: bool,
    pub grant_manager: bool,
    pub preexisting_key: bool,
    /// Run the contract compiled to wasm (metered as on chain) instead of natively.
    pub wasm: Option<StdVec<u8>>,
    /// Bound mode: the #983 registry, id 0 bound to the Warrant contract.
    pub bound: bool,
}

impl Default for KitOptions {
    fn default() -> Self {
        KitOptions { public_trail: true, grant_manager: true, preexisting_key: false, wasm: None, bound: false }
    }
}

impl Kit {
    pub fn new() -> Kit {
        Kit::with(KitOptions::default())
    }

    pub fn with(o: KitOptions) -> Kit {
        let e = Env::default();
        e.mock_all_auths();
        e.cost_estimate().budget().reset_unlimited();
        e.ledger().set_timestamp(T0);
        let admin = Address::generate(&e);
        let reg_id = if o.bound {
            e.register(registry983::WASM, (admin.clone(), admin.clone()))
        } else {
            e.register(registry::WASM, (admin.clone(), admin.clone()))
        };
        let reg = registry::Client::new(&e, &reg_id);
        if o.preexisting_key {
            reg.register_key(&0, &mul_h(&e, &sc("single compliance key")), &admin);
        }
        let g = [Address::generate(&e), Address::generate(&e), Address::generate(&e)];
        let cards = Vec::from_array(
            &e,
            [0u8, 1, 2].map(|i| GuardianCard { address: g[i as usize].clone(), x25519: BytesN::from_array(&e, &[i + 1; 32]) }),
        );
        let mode = if o.bound { RegistryMode::Bound } else { RegistryMode::V080 };
        let args = (reg_id.clone(), 0u32, cards, profile(&e, o.public_trail), options(mode));
        let id = match &o.wasm {
            Some(w) => e.register(w.as_slice(), args),
            None => e.register(WarrantContract, args),
        };
        let reg983 = o.bound.then(|| registry983::Client::new(&e, &reg_id));
        if let Some(r) = &reg983 {
            r.bind_auditor(&0, &id, &admin);
        } else if o.grant_manager {
            reg.grant_role(&id, &Symbol::new(&e, "manager"), &admin);
        }
        let c = WarrantContractClient::new(&e, &id);
        let coeffs = Kit::coefficients(1);
        Kit {
            stranger: Address::generate(&e),
            authority: Address::generate(&e),
            e,
            c,
            reg,
            admin,
            g,
            coeffs,
            auth_secret: sc("authority a"),
            reg983,
        }
    }

    pub fn coefficients(epoch: u32) -> StdVec<(BigUint, BigUint)> {
        (1..=3).map(|j| (sc(&format!("epoch {epoch} dealer {j} a0")), sc(&format!("epoch {epoch} dealer {j} a1")))).collect()
    }

    pub fn now(&self) -> u64 {
        self.e.ledger().timestamp()
    }

    pub fn at(&self, t: u64) {
        self.e.ledger().set_timestamp(t);
    }

    pub fn advance(&self, dt: u64) {
        self.at(self.now() + dt);
    }

    pub fn pok_ctx(&self, epoch: u32, dealer: u32) -> Bytes {
        self.e.as_contract(&self.c.address, || proofs::pok_ctx(&self.e, epoch, dealer))
    }

    pub fn authority_ctx(&self, who: &Address) -> Bytes {
        self.e.as_contract(&self.c.address, || proofs::authority_ctx(&self.e, who))
    }

    pub fn reshare_pok_ctx(&self, id: u32, generation: u32, index: u32, who: &Address) -> Bytes {
        self.e.as_contract(&self.c.address, || proofs::reshare_pok_ctx(&self.e, id, generation, index, who))
    }

    pub fn delivery_ctx(&self, id: u32, event: &EventRef, r_e: &BytesN<64>) -> Bytes {
        self.e.as_contract(&self.c.address, || proofs::delivery_ctx(&self.e, id, event, r_e))
    }

    /// (A_j0, A_j1, pok) of dealer j (1-based) in `epoch`.
    pub fn dealing(&self, epoch: u32, j: u32) -> (BytesN<64>, BytesN<64>, BytesN<48>) {
        let (a0, a1) = &self.coeffs[j as usize - 1];
        let pok = prove_schnorr(&self.e, POK_DOMAIN, &self.pok_ctx(epoch, j), a0, &sc(&format!("pok nonce {epoch} {j}")));
        (mul_h(&self.e, a0), mul_h(&self.e, a1), pok)
    }

    pub fn shares_for(&self, j: u32) -> Vec<EncryptedShare> {
        let mut v = Vec::new(&self.e);
        for i in 1..=3u32 {
            if i != j {
                v.push_back(EncryptedShare { to: i, ciphertext: Bytes::from_array(&self.e, &[(j * 16 + i) as u8; 92]) });
            }
        }
        v
    }

    pub fn post_round1(&self, epoch: u32) {
        for j in 1..=3u32 {
            let (a0, a1, pok) = self.dealing(epoch, j);
            self.c.post_dkg(&epoch, &self.g[j as usize - 1], &a0, &a1, &pok);
        }
    }

    pub fn post_round2(&self, epoch: u32) {
        for j in 1..=3u32 {
            self.c.post_dkg_shares(&epoch, &self.g[j as usize - 1], &self.shares_for(j));
        }
    }

    /// Full DKG in epoch 1, returns K from the contract.
    pub fn dkg(&self) -> BytesN<64> {
        self.post_round1(1);
        self.post_round2(1);
        for j in 0..3 {
            self.c.confirm_dkg(&1, &self.g[j]);
        }
        self.c.group_key().key
    }

    /// k_i = sum_j f_j(i): guardian i's final share (test only).
    pub fn share(&self, i: u32) -> BigUint {
        let x = BigUint::from(i);
        self.coeffs.iter().fold(BigUint::from(0u32), |acc, (a0, a1)| modn(acc + a0 + a1 * &x))
    }

    /// f_j(i) = a_j0 + a_j1 * i: the share dealer j sends guardian i.
    pub fn fshare(&self, j: u32, i: u32) -> BigUint {
        let (a0, a1) = &self.coeffs[j as usize - 1];
        modn(a0 + a1 * BigUint::from(i))
    }

    /// Test-only FROST nonces (d, e) and their commitments (D, E).
    pub fn pop_nonces(&self, label: &str) -> ((BigUint, BigUint), BytesN<64>, BytesN<64>) {
        let d = sc(&format!("{label}/d"));
        let ee = sc(&format!("{label}/e"));
        let dp = mul_h(&self.e, &d);
        let ep = mul_h(&self.e, &ee);
        ((d, ee), dp, ep)
    }

    /// The registry's challenge, recomputed here with the sha2 crate (not the contract's code).
    pub fn possession_challenge_independent(&self, r: &BytesN<64>) -> [u8; 32] {
        let reg = self.c.config().registry;
        let mut h = Sha256::new();
        h.update(pop::KEY_POSSESSION_TAG);
        h.update(proofs::strkey(&reg));
        h.update(self.c.config().auditor_id.to_be_bytes());
        h.update(self.c.group_key().key.to_array());
        h.update(r.to_array());
        h.finalize().into()
    }

    /// The signer set of the current session as the contract fixed it.
    pub fn pop_set(&self, epoch: u32) -> [(u32, BytesN<64>, BytesN<64>); 2] {
        let ps = self.c.pop_state(&epoch);
        let mut v: StdVec<_> = ps.commitments.iter().map(|c| (c.guardian, c.d, c.e)).collect();
        v.sort_by_key(|x| x.0);
        [v[0].clone(), v[1].clone()]
    }

    /// rho_i for the current session: RFC 9591 section 4.4 with the contract's code (checked against
    /// the RFC's vectors, TypeScript and a transcript rebuilt from the specification in rfc9591.rs).
    pub fn pop_rho(&self, epoch: u32, i: u32) -> BigUint {
        let set = self.pop_set(epoch);
        let cfg = self.c.config();
        let key = self.c.group_key().key;
        let msg = pop::signed_message(&self.e, &proofs::strkey(&cfg.registry), cfg.auditor_id);
        let r = pop::binding_factors(&self.e, &key, &set, &msg)[if set[0].0 == i { 0 } else { 1 }];
        BigUint::from_bytes_be(&r)
    }

    /// lambda_j at 0 for any set `d` of indices, mod n.
    pub fn lagrange_at_zero(j: u32, d: &[u32]) -> BigUint {
        let n = n();
        let (mut num, mut den) = (BigUint::from(1u32), BigUint::from(1u32));
        for &m in d.iter().filter(|&&m| m != j) {
            num = num * BigUint::from(m) % &n;
            den = den * ((BigUint::from(m) + &n - BigUint::from(j)) % &n) % &n;
        }
        num * den.modpow(&(&n - BigUint::from(2u32)), &n) % &n
    }

    /// lambda_i = j / (j - i) mod n for the signer set {i, j}.
    pub fn lagrange(i: u32, j: u32) -> BigUint {
        let n = n();
        let num = BigUint::from(j);
        let den = (BigUint::from(j) + &n - BigUint::from(i)) % &n;
        let inv = den.modpow(&(&n - BigUint::from(2u32)), &n);
        (num * inv) % n
    }

    /// Guardian i's partial response s_i = d + rho*e + lambda*c*k_i mod n (test-only prover).
    pub fn pop_partial(&self, epoch: u32, i: u32, nonces: &(BigUint, BigUint)) -> BigUint {
        let ps = self.c.pop_state(&epoch);
        let other = ps.signers.iter().find(|g| *g != i).unwrap();
        let c = BigUint::from_bytes_be(&ps.c.unwrap().to_array());
        let rho = self.pop_rho(epoch, i);
        modn(&nonces.0 + rho * &nonces.1 + Kit::lagrange(i, other) * c * self.share(i))
    }

    /// k = sum_j a_j0, computed ONLY in tests to check results.
    pub fn group_secret(&self) -> BigUint {
        self.coeffs.iter().fold(BigUint::from(0u32), |acc, (a0, _)| modn(acc + a0))
    }

    pub fn authority_key(&self) -> BytesN<64> {
        mul_h(&self.e, &self.auth_secret)
    }

    pub fn propose_authority(&self) {
        let pop = prove_schnorr(&self.e, AUTHORITY_POP_DOMAIN, &self.authority_ctx(&self.authority), &self.auth_secret, &sc("pop nonce"));
        self.c.propose_authority(
            &self.authority,
            &self.authority_key(),
            &pop,
            &BytesN::from_array(&self.e, &[9; 32]),
            &BytesN::from_array(&self.e, &[7; 32]),
        );
    }

    /// DKG plus an authority endorsed by guardians 1 and 2.
    pub fn ready() -> Kit {
        Kit::ready_with(KitOptions::default())
    }

    pub fn ready_with(o: KitOptions) -> Kit {
        let k = Kit::with(o);
        k.dkg();
        k.propose_authority();
        k.c.approve_authority(&k.g[0], &k.authority);
        k.c.approve_authority(&k.g[1], &k.authority);
        k
    }

    /// Opens a warrant over `events`, notice in `notice_in` seconds, expiry in `expires_in`.
    pub fn open(&self, events: &[u8], notice_in: u64, expires_in: u64) -> u32 {
        let sh = self
            .e
            .as_contract(&self.c.address, || proofs::scope_hash(&self.e, &scope(&self.e, events), &salt(&self.e, events.len() as u8)));
        self.c.open_warrant(
            &self.authority,
            &sh,
            &BytesN::from_array(&self.e, &[0x1b; 32]),
            &envelope(&self.e, 600),
            &(self.now() + notice_in),
            &(self.now() + expires_in),
        )
    }

    pub fn reveal(&self, id: u32, events: &[u8]) {
        self.c.reveal_scope(&id, &scope(&self.e, events), &salt(&self.e, events.len() as u8));
    }

    pub fn bundle_hash(&self, id: u32, guardian: u32, items: &Vec<DeliveryItem>) -> BytesN<32> {
        self.e.as_contract(&self.c.address, || proofs::bundle_hash(&self.e, id, guardian, items))
    }

    pub fn deliver(&self, id: u32, guardian: u32, items: &Vec<DeliveryItem>) {
        let bh = self.bundle_hash(id, guardian, items);
        self.c.deliver(&id, &self.g[guardian as usize - 1], &bh, &envelope(&self.e, 3000));
    }

    /// Approve by guardians 1 and 2 and deliver honest bundles for `events`.
    pub fn approve_and_deliver(&self, id: u32, events: &[u8]) {
        for i in [1u32, 2] {
            self.c.approve(&id, &self.g[i as usize - 1]);
        }
        for i in [1u32, 2] {
            self.deliver(id, i, &honest_items(&self.e, events, i));
        }
    }

    /// The data field `field` of the last event named `name` emitted by the
    /// last top-level call, as a list of u32.
    pub fn event_u32s(&self, name: &str, field: &str) -> StdVec<u32> {
        use soroban_sdk::testutils::Events as _;
        use soroban_sdk::xdr::{ContractEventBody, ScVal};
        let all = self.e.events().all();
        let ev = all
            .events()
            .iter()
            .rev()
            .find(|ev| match &ev.body {
                ContractEventBody::V0(b) => matches!(b.topics.first(), Some(ScVal::Symbol(s)) if s.0.as_slice() == name.as_bytes()),
            })
            .unwrap_or_else(|| panic!("no {name} event"))
            .clone();
        let ContractEventBody::V0(b) = ev.body;
        let ScVal::Map(Some(m)) = b.data else { panic!("{name}: data is not a map") };
        let v = m
            .iter()
            .find(|e| matches!(&e.key, ScVal::Symbol(s) if s.0.as_slice() == field.as_bytes()))
            .unwrap_or_else(|| panic!("{name} has no {field}"));
        let ScVal::Vec(Some(items)) = &v.val else { panic!("{name}.{field} is not a list") };
        items.iter().map(|x| if let ScVal::U32(n) = x { *n } else { panic!("{name}.{field}: not u32") }).collect()
    }

    /// Names (first topic) of the events emitted by the last top-level call.
    /// The hash a vote for redistribution `id` names: its cards on chain (zeros for an unknown id).
    pub fn cards_hash(&self, id: u32) -> BytesN<32> {
        match self.c.try_reshare_state(&id) {
            Ok(Ok(r)) => crate::proofs::reshare_cards_hash(&self.e, id, &r.new_guardians),
            _ => BytesN::from_array(&self.e, &[0; 32]),
        }
    }

    pub fn topics_seen(&self) -> StdVec<String> {
        use soroban_sdk::testutils::Events as _;
        use soroban_sdk::xdr::{ContractEventBody, ScVal};
        self.e
            .events()
            .all()
            .events()
            .iter()
            .filter_map(|ev| match &ev.body {
                ContractEventBody::V0(b) => match b.topics.first() {
                    Some(ScVal::Symbol(s)) => Some(String::from_utf8_lossy(s.0.as_slice()).into_owned()),
                    _ => None,
                },
            })
            .collect()
    }
}
