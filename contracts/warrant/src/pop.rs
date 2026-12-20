//! The threshold proof of possession of the group key (bound mode): the two
//! FROST rounds with this contract as coordinator, and their reads. The
//! arithmetic (binding factors, R, partial and aggregate checks) is in
//! `pop/frost.rs`, re-exported here.

pub mod frost;

pub use frost::*;

use super::*;
use crate::grumpkin::Curve;
use crate::proofs;

/// The two committed signers of a session, sorted by index: (i, D_i, E_i).
fn signer_set(ps: &PopState) -> [(u32, BytesN<64>, BytesN<64>); 2] {
    let x = ps.commitments.get(0).unwrap();
    let y = ps.commitments.get(1).unwrap();
    let (a, b) = if x.guardian < y.guardian { (x, y) } else { (y, x) };
    [(a.guardian, a.d, a.e), (b.guardian, b.d, b.e)]
}

#[contractimpl]
impl WarrantContract {
    /// FROST round 1: a guardian not suspended and not kept out of the open
    /// session (`blamed`, see `open_pop_session`) posts its nonce commitments
    /// D = d*H and E = e*H for that session.
    /// A point already used in any session is refused (NonceReused). The
    /// first two commitments fix the signer set; the contract then computes
    /// the binding factors, R and the registry's challenge c.
    pub fn pop_commit(e: Env, epoch: u32, guardian: Address, d: BytesN<64>, ee: BytesN<64>) {
        let i = acting_guardian(&e, &guardian);
        let mut ps = Self::pop_open(&e, epoch);
        if ps.blamed.contains(i) {
            panic_with_error!(&e, Error::Blamed);
        }
        if !ps.signers.is_empty() {
            panic_with_error!(&e, Error::PopNotOpen);
        }
        if ps.commitments.iter().any(|c| c.guardian == i) {
            panic_with_error!(&e, Error::NotSigner);
        }
        let c = Curve::new(&e);
        if c.decode(&d).is_none() || c.decode(&ee).is_none() || d == ee {
            panic_with_error!(&e, Error::InvalidPoint);
        }
        for p in [&d, &ee] {
            let k = DataKey::PopNonce(e.crypto().sha256(&Bytes::from_array(&e, &p.to_array())).into());
            if e.storage().persistent().has(&k) {
                panic_with_error!(&e, Error::NonceReused);
            }
            wset(&e, &k, &i);
        }
        ps.commitments.push_back(PopCommitment { guardian: i, d: d.clone(), e: ee.clone() });
        PopCommitted { epoch, session: ps.session, guardian: i, d, e: ee }.publish(&e);
        if ps.commitments.len() == THRESHOLD {
            let cfg = config(&e);
            let gk: GroupKey = pget(&e, &DataKey::GroupKey(epoch)).unwrap();
            let set = signer_set(&ps);
            let reg = proofs::strkey(&cfg.registry);
            let rhos = pop::binding_factors(&e, &gk.key, &set, &pop::signed_message(&e, &reg, cfg.auditor_id));
            let r = pop::group_commitment(&e, &set, &rhos);
            if r.to_array() == [0u8; 64] {
                // Negligible probability: a new session with fresh nonces.
                Self::open_pop_session(&e, epoch, ps.session + 1, ps.faulted.clone(), ps.blamed.clone());
                bump_instance(&e);
                return;
            }
            let ch = pop::possession_challenge(&e, &reg, cfg.auditor_id, &gk.key, &r);
            ps.signers = Vec::from_array(&e, [set[0].0, set[1].0]);
            ps.r = Some(r.clone());
            ps.c = Some(ch.clone());
            // The signers' time to answer counts from here.
            ps.opened_at = now(&e);
            PopChallenge { epoch, session: ps.session, signers: ps.signers.clone(), r, c: ch }.publish(&e);
        }
        wset(&e, &DataKey::Pop(epoch), &ps);
        bump_instance(&e);
    }

    /// FROST round 2: a signer posts s_i = d_i + rho_i*e_i + lambda_i*c*k_i mod n.
    /// The contract checks it against K_i. A response that does not verify
    /// blames the guardian (pop_fault): this session ends, the fault stays on
    /// record for the epoch (`faulted`), the next sessions open without that
    /// guardian, and the call returns false. The second valid
    /// response aggregates s = s_a + s_b mod n, checks s*H - c*K == R, keeps
    /// the proof and writes K to the registry (if the registry refuses,
    /// `finalize_key` retries). Returns true for a valid response.
    pub fn pop_respond(e: Env, epoch: u32, guardian: Address, s: BytesN<32>) -> bool {
        let i = acting_guardian(&e, &guardian);
        let mut ps = Self::pop_open(&e, epoch);
        if !ps.signers.contains(i) || ps.responses.iter().any(|r| r.guardian == i) {
            panic_with_error!(&e, Error::NotSigner);
        }
        let cfg = config(&e);
        let gk: GroupKey = pget(&e, &DataKey::GroupKey(epoch)).unwrap();
        let set = signer_set(&ps);
        let x = if set[0].0 == i { 0 } else { 1 };
        let (mine, other) = (&set[x], set[1 - x].0);
        let msg = pop::signed_message(&e, &proofs::strkey(&cfg.registry), cfg.auditor_id);
        let rho = pop::binding_factors(&e, &gk.key, &set, &msg)[x];
        let ch = ps.c.clone().unwrap();
        let c_red = pop::reduce(&e, &ch.to_array());
        let k_i = gk.verification.get(i - 1).unwrap();
        if !pop::verify_partial(&e, &k_i, &mine.1, &mine.2, &rho, &c_red, &s.to_array(), i, other) {
            PopFault { epoch, session: ps.session, guardian: i, s }.publish(&e);
            let mut faulted = ps.faulted.clone();
            if !faulted.contains(i) {
                faulted.push_back(i);
            }
            Self::open_pop_session(&e, epoch, ps.session + 1, faulted, Vec::new(&e));
            bump_instance(&e);
            return false;
        }
        ps.responses.push_back(PopResponse { guardian: i, s: s.clone() });
        PopResponded { epoch, session: ps.session, guardian: i, s }.publish(&e);
        if ps.responses.len() == THRESHOLD {
            let s0 = ps.responses.get(0).unwrap().s.to_array();
            let s1 = ps.responses.get(1).unwrap().s.to_array();
            let agg = pop::add_mod_n(&e, &s0, &s1);
            let r = ps.r.clone().unwrap();
            if !pop::verify_aggregate(&e, &gk.key, &r, &c_red, &agg) {
                // Unreachable when both partials verified; kept as a guard.
                panic_with_error!(&e, Error::BadProof);
            }
            let s_bytes = BytesN::from_array(&e, &agg);
            ps.done = true;
            pset(&e, &DataKey::PopProof(epoch), &KeyProof { c: ch.clone(), s: s_bytes.clone(), r });
            PopComplete { epoch, session: ps.session, c: ch.clone(), s: s_bytes.clone() }.publish(&e);
            wset(&e, &DataKey::Pop(epoch), &ps);
            match write_key_bound(&e, &cfg, &gk.key, &KeyPossessionProof { c: ch, s: s_bytes }, false) {
                Some(rotated) => {
                    key_written(&e, gk, rotated);
                }
                None => KeyPending { epoch, key: gk.key.clone() }.publish(&e),
            }
        } else {
            wset(&e, &DataKey::Pop(epoch), &ps);
        }
        bump_instance(&e);
        true
    }

    /// Anyone: a session nobody finished within POP_SESSION_TIMEOUT seconds
    /// (from its opening, or from the moment its signer set was fixed)
    /// restarts with fresh nonces. A signer that stayed silent while the other
    /// signer answered on chain is blamed (pop_silent) and sits out the next
    /// session only: silence proves nothing (it looks the same as an outage,
    /// and the second signer chose when the set closed), so it never keeps a
    /// guardian out for good. When neither answered nobody is blamed.
    pub fn pop_restart(e: Env, epoch: u32) {
        let ps = Self::pop_open(&e, epoch);
        if now(&e) <= ps.opened_at.saturating_add(POP_SESSION_TIMEOUT) {
            panic_with_error!(&e, Error::PopSessionActive);
        }
        let mut silent: Vec<u32> = Vec::new(&e);
        if !ps.responses.is_empty() {
            for g in ps.signers.iter() {
                if !ps.responses.iter().any(|r| r.guardian == g) {
                    silent.push_back(g);
                    PopSilent { epoch, session: ps.session, guardian: g }.publish(&e);
                }
            }
        }
        Self::open_pop_session(&e, epoch, ps.session + 1, ps.faulted.clone(), silent);
        bump_instance(&e);
    }

    /// The proof-of-possession session of `epoch` (bound mode).
    pub fn pop_state(e: Env, epoch: u32) -> PopState {
        or_fail(&e, pget(&e, &DataKey::Pop(epoch)), Error::PopNotOpen)
    }

    /// The aggregated proof of possession of the key of `epoch`.
    pub fn pop_proof(e: Env, epoch: u32) -> KeyProof {
        or_fail(&e, pget(&e, &DataKey::PopProof(epoch)), Error::NoPopProof)
    }
}

impl WarrantContract {
    /// The open proof-of-possession session of `epoch` (bound mode, key not yet proven).
    fn pop_open(e: &Env, epoch: u32) -> PopState {
        if config(e).mode != RegistryMode::Bound {
            panic_with_error!(e, Error::WrongMode);
        }
        let ps: PopState = or_fail(e, pget(e, &DataKey::Pop(epoch)), Error::PopNotOpen);
        if ps.done {
            panic_with_error!(e, Error::PopNotOpen);
        }
        ps
    }

    /// Opens session `session`. It keeps out (`blamed`) the guardians whose
    /// partial response failed in this epoch (`faulted`) and the signers that
    /// stayed silent in the session before (`silent`), but never so many that
    /// fewer than THRESHOLD guardians may commit: the silence is dropped
    /// first, and when the faults alone would leave fewer (two wrong partials,
    /// so at least one honest guardian at fault: outside the threat model)
    /// nobody is kept out. The faults stay on record either way.
    pub(crate) fn open_pop_session(e: &Env, epoch: u32, session: u32, faulted: Vec<u32>, silent: Vec<u32>) {
        let mut blamed = faulted.clone();
        for g in silent.iter() {
            if !blamed.contains(g) {
                blamed.push_back(g);
            }
        }
        if GUARDIANS - blamed.len() < THRESHOLD {
            blamed = faulted.clone();
        }
        if GUARDIANS - blamed.len() < THRESHOLD {
            blamed = Vec::new(e);
        }
        let gk: GroupKey = pget(e, &DataKey::GroupKey(epoch)).unwrap();
        let ps = PopState {
            epoch,
            session,
            opened_at: now(e),
            commitments: Vec::new(e),
            signers: Vec::new(e),
            r: None,
            c: None,
            responses: Vec::new(e),
            blamed,
            faulted,
            done: false,
        };
        wset(e, &DataKey::Pop(epoch), &ps);
        PopSession { epoch, session, key: gk.key }.publish(e);
    }
}
