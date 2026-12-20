//! The distributed key generation (Joint-Feldman, 2-of-3) and the writing
//! of its key to the registry: the entry points, their helpers and reads.

use super::*;
use crate::grumpkin::Curve;
use crate::proofs::{self, POK_DOMAIN};

pub(crate) fn new_dkg_status(e: &Env, epoch: u32) -> DkgStatus {
    DkgStatus {
        epoch,
        phase: DkgPhase::Collecting,
        posted: Vec::new(e),
        shared: Vec::new(e),
        confirmed: Vec::new(e),
        complaints: Vec::new(e),
        disqualified: Vec::new(e),
        updated_at: now(e),
    }
}

fn dkg_status(e: &Env, epoch: u32) -> DkgStatus {
    or_fail(e, pget(e, &DataKey::Dkg(epoch)), Error::WrongEpoch)
}

/// The current epoch's status, still collecting.
fn collecting(e: &Env, epoch: u32) -> DkgStatus {
    if epoch != current_epoch(e) {
        panic_with_error!(e, Error::WrongEpoch);
    }
    let st = dkg_status(e, epoch);
    if st.phase != DkgPhase::Collecting {
        panic_with_error!(e, Error::DkgClosed);
    }
    st
}

/// K = sum_j A_j0 and K_i = K + i * sum_j A_j1, from the stored commitments
/// of the dealers not disqualified.
fn compute_group_key(e: &Env, epoch: u32, disqualified: &Vec<u32>) -> GroupKey {
    let c = Curve::new(e);
    let mut k = c.infinity();
    let mut a1_sum = c.infinity();
    for j in 1..=GUARDIANS {
        if disqualified.contains(j) {
            continue;
        }
        let d: Dealing = pget(e, &DataKey::Dealing(epoch, j)).unwrap();
        k = c.add_affine(&k, &c.decode(&d.a0).unwrap());
        a1_sum = c.add_affine(&a1_sum, &c.decode(&d.a1).unwrap());
    }
    let key = c.to_bytes(&k);
    let a1 = c.to_affine(&a1_sum);
    let mut verification = Vec::new(e);
    let mut acc = k;
    for _ in 1..=GUARDIANS {
        if let Some(p) = &a1 {
            acc = c.add_affine(&acc, p);
        }
        verification.push_back(c.to_bytes(&acc));
    }
    GroupKey { epoch, key, verification, in_registry: false, rotated: false }
}

/// Starts DKG epoch `next` (after a failed one).
fn start_epoch(e: &Env, next: u32) {
    iset(e, &DataKey::Epoch, &next);
    pset(e, &DataKey::Dkg(next), &new_dkg_status(e, next));
}

/// Records the outcome of complaint `idx`. A dealer at fault leaves the set
/// of dealers; with fewer than two dealers left the epoch fails.
fn decide_complaint(e: &Env, st: &mut DkgStatus, idx: u32, outcome: ComplaintOutcome, share: Option<BytesN<32>>) {
    let mut cp = st.complaints.get(idx).unwrap();
    cp.outcome = outcome;
    cp.share = share.clone();
    st.complaints.set(idx, cp.clone());
    DkgBlame { epoch: st.epoch, by: cp.by, against: cp.against, outcome, share }.publish(e);
    if outcome == ComplaintOutcome::DealerFault {
        disqualify(e, st, cp.against);
    }
}

/// Takes dealer `j` out of the key of this epoch. A share confirmed over the
/// old dealer set is void, so everyone confirms again; with fewer than two
/// dealers left the epoch fails and the next starts.
fn disqualify(e: &Env, st: &mut DkgStatus, j: u32) {
    if st.phase != DkgPhase::Collecting || st.disqualified.contains(j) {
        return;
    }
    st.disqualified.push_back(j);
    st.confirmed = Vec::new(e);
    if GUARDIANS - st.disqualified.len() < THRESHOLD {
        fail_epoch(e, st);
    }
}

/// Takes the dealers `js` out of the key of this epoch at once, as
/// `disqualify` does one by one, so that the record does not depend on their
/// order: when the epoch fails, every one of them is on it.
fn disqualify_all(e: &Env, st: &mut DkgStatus, js: &Vec<u32>) {
    if st.phase != DkgPhase::Collecting || js.is_empty() {
        return;
    }
    for j in js.iter() {
        if !st.disqualified.contains(j) {
            st.disqualified.push_back(j);
        }
    }
    st.confirmed = Vec::new(e);
    if GUARDIANS - st.disqualified.len() < THRESHOLD {
        fail_epoch(e, st);
    }
}

/// The epoch fails without a key and the next one starts from round 1.
fn fail_epoch(e: &Env, st: &mut DkgStatus) {
    st.phase = DkgPhase::Failed;
    let next = st.epoch + 1;
    DkgFailed { epoch: st.epoch, disqualified: st.disqualified.clone(), next_epoch: next }.publish(e);
    start_epoch(e, next);
}

/// Whether one guardian could compute k alone. A share revealed by
/// `answer_complaint` is public, and guardian m holds its own polynomial and
/// the share f_j(m) of every dealer j: a revealed f_j(i) with i != m is a
/// second point of the line f_j, so m learns a_j0. If that holds for every
/// qualified dealer j != m, m holds k = sum a_j0 and one compromised guardian
/// opens everything. Two shapes reach it: a disqualified guardian d whose
/// complaints made a qualified dealer reveal f_j(d) (the other dealer then
/// holds k_d; with every f_j(d) revealed, k_d is public), and two guardians
/// that complained against each other and were both answered (the third one
/// holds k).
fn one_guardian_holds_k(st: &DkgStatus) -> bool {
    (1..=GUARDIANS).any(|m| {
        (1..=GUARDIANS)
            .filter(|&j| j != m && !st.disqualified.contains(j))
            .all(|j| st.complaints.iter().any(|c| c.against == j && c.by != m && c.outcome == ComplaintOutcome::ShareRevealed))
    })
}

/// Saves the status of a DKG epoch and records the time of this change.
fn save_dkg(e: &Env, st: &mut DkgStatus) {
    st.updated_at = now(e);
    pset(e, &DataKey::Dkg(st.epoch), st);
}

/// Guardians not disqualified and not in `done`.
fn missing(e: &Env, st: &DkgStatus, done: &Vec<u32>) -> Vec<u32> {
    let mut out = Vec::new(e);
    for j in 1..=GUARDIANS {
        if !st.disqualified.contains(j) && !done.contains(j) {
            out.push_back(j);
        }
    }
    out
}

/// K and K_i over the dealers not disqualified; in v080 mode K goes to the
/// registry (if the registry refuses, `finalize_key` retries); in bound mode
/// the first proof-of-possession session opens. `confirm_dkg` and
/// `dkg_timeout` are the only callers (answering or resolving a complaint
/// never makes the key). A key that one guardian could compute alone
/// (`one_guardian_holds_k`) is not made: the epoch fails and the next one
/// starts. Liveness cost: a malicious guardian can bring this about on
/// purpose (complaints it files, a box it seals unreadable, an answer it
/// withholds) and so delay the key one epoch at a time; every step is a
/// public complaint, so the delay is visible on chain.
fn complete_dkg(e: &Env, st: &mut DkgStatus) {
    if one_guardian_holds_k(st) {
        fail_epoch(e, st);
        return;
    }
    let epoch = st.epoch;
    st.phase = DkgPhase::Confirmed;
    let gk = compute_group_key(e, epoch, &st.disqualified);
    iset(e, &DataKey::KeyEpoch, &epoch);
    // Generation 1 of the shares: the DKG's guardians and K_i.
    let first = Generation {
        generation: 1,
        guardians: guardians(e),
        verification: gk.verification.clone(),
        started_at: now(e),
        ended_at: None,
        reshare: None,
        dealers: Vec::new(e),
    };
    pset(e, &DataKey::Generation(1), &first);
    iset(e, &DataKey::CurrentGeneration, &1u32);
    if config(e).mode == RegistryMode::Bound {
        pset(e, &DataKey::GroupKey(epoch), &gk);
        WarrantContract::open_pop_session(e, epoch, 1, Vec::new(e), Vec::new(e));
    } else {
        match write_key(e, &gk.key, false) {
            Some(rotated) => {
                key_written(e, gk, rotated);
            }
            None => {
                KeyPending { epoch, key: gk.key.clone() }.publish(e);
                pset(e, &DataKey::GroupKey(epoch), &gk);
            }
        }
    }
}

fn find_complaint(st: &DkgStatus, by: u32, against: u32) -> Option<u32> {
    st.complaints.iter().position(|c| c.by == by && c.against == against).map(|i| i as u32)
}

#[contractimpl]
impl WarrantContract {
    /// Round 1: A_j0 = a_j0*H, A_j1 = a_j1*H and the proof of knowledge of a_j0
    /// over the context `proofs::pok_ctx(epoch, j)`, checked here.
    pub fn post_dkg(e: Env, epoch: u32, guardian: Address, a0: BytesN<64>, a1: BytesN<64>, pok: BytesN<48>) {
        let j = signing_guardian(&e, &guardian);
        let mut st = collecting(&e, epoch);
        if st.posted.contains(j) {
            panic_with_error!(&e, Error::AlreadyPosted);
        }
        if st.disqualified.contains(j) {
            panic_with_error!(&e, Error::Disqualified);
        }
        let c = Curve::new(&e);
        if c.decode(&a0).is_none() || c.decode(&a1).is_none() {
            panic_with_error!(&e, Error::InvalidPoint);
        }
        if !proofs::verify_schnorr(&e, POK_DOMAIN, &a0, &proofs::pok_ctx(&e, epoch, j), &pok) {
            panic_with_error!(&e, Error::BadProof);
        }
        wset(&e, &DataKey::Dealing(epoch, j), &Dealing { a0: a0.clone(), a1: a1.clone(), pok: pok.clone(), shares: Vec::new(&e) });
        st.posted.push_back(j);
        save_dkg(&e, &mut st);
        bump_instance(&e);
        DkgRound1 { epoch, dealer: j, a0, a1, pok }.publish(&e);
    }

    /// Round 2: f_j(i) encrypted for each other guardian i (a copy for oneself is allowed).
    pub fn post_dkg_shares(e: Env, epoch: u32, guardian: Address, shares: Vec<EncryptedShare>) {
        let j = signing_guardian(&e, &guardian);
        let mut st = collecting(&e, epoch);
        if st.disqualified.contains(j) {
            panic_with_error!(&e, Error::Disqualified);
        }
        let mut dealing: Dealing = or_fail(&e, pget(&e, &DataKey::Dealing(epoch, j)), Error::NotPosted);
        if !dealing.shares.is_empty() {
            panic_with_error!(&e, Error::AlreadyPosted);
        }
        if shares.len() < GUARDIANS - 1 || shares.len() > GUARDIANS {
            panic_with_error!(&e, Error::BadShares);
        }
        let mut seen: Vec<u32> = Vec::new(&e);
        for s in shares.iter() {
            let len = s.ciphertext.len();
            if s.to == 0 || s.to > GUARDIANS || seen.contains(s.to) || len == 0 || len > MAX_SHARE_CIPHERTEXT {
                panic_with_error!(&e, Error::BadShares);
            }
            seen.push_back(s.to);
        }
        for i in 1..=GUARDIANS {
            if i != j && !seen.contains(i) {
                panic_with_error!(&e, Error::BadShares);
            }
        }
        dealing.shares = shares.clone();
        wset(&e, &DataKey::Dealing(epoch, j), &dealing);
        st.shared.push_back(j);
        save_dkg(&e, &mut st);
        bump_instance(&e);
        DkgRound2 { epoch, dealer: j, shares }.publish(&e);
    }

    /// A guardian confirms that every share it received from the dealers
    /// still qualified matches their commitments (using a share revealed in
    /// answer to its complaint, if any). Nobody confirms while a complaint is
    /// open, and a disqualification voids earlier confirmations. Once every
    /// guardian that is not a disqualified dealer confirmed, the contract
    /// computes K and K_i; in v080 mode it tries
    /// to write K to the registry (if the registry refuses, for instance
    /// because the `manager` role is not granted yet, `finalize_key` retries);
    /// in bound mode it opens the first proof-of-possession session. A dealer
    /// disqualified by `dkg_timeout` before posting both rounds is not waited for.
    /// If the shares revealed in answer to complaints would let one guardian
    /// compute k alone, no key is made: the epoch fails and the next starts.
    pub fn confirm_dkg(e: Env, epoch: u32, guardian: Address) {
        let i = signing_guardian(&e, &guardian);
        let mut st = collecting(&e, epoch);
        if !missing(&e, &st, &st.posted).is_empty() || !missing(&e, &st, &st.shared).is_empty() {
            panic_with_error!(&e, Error::DkgIncomplete);
        }
        if st.confirmed.contains(i) {
            panic_with_error!(&e, Error::AlreadyConfirmed);
        }
        if st.complaints.iter().any(|c| c.outcome == ComplaintOutcome::Open) {
            panic_with_error!(&e, Error::ComplaintOpen);
        }
        st.confirmed.push_back(i);
        DkgConfirmed { epoch, guardian: i }.publish(&e);
        // Every guardian that is still a qualified dealer must confirm; a
        // disqualified dealer may stay silent (it still holds a share of K).
        if missing(&e, &st, &st.confirmed).is_empty() {
            complete_dkg(&e, &mut st);
        }
        save_dkg(&e, &mut st);
        bump_instance(&e);
    }

    /// A guardian reports that the share dealer `against` sent it does not
    /// verify (or does not decrypt). One complaint per pair per epoch, and
    /// only before the complainer confirms. The epoch goes on: the dealer
    /// answers with `answer_complaint`, or anyone resolves it against the
    /// dealer after DKG_ANSWER_WINDOW seconds (`resolve_complaint`).
    pub fn complain(e: Env, epoch: u32, guardian: Address, against: u32) {
        let by = signing_guardian(&e, &guardian);
        let mut st = collecting(&e, epoch);
        if against == 0 || against > GUARDIANS || against == by {
            panic_with_error!(&e, Error::NotGuardian);
        }
        if !st.shared.contains(against) {
            panic_with_error!(&e, Error::DkgIncomplete);
        }
        if st.confirmed.contains(by) {
            panic_with_error!(&e, Error::AlreadyConfirmed);
        }
        if find_complaint(&st, by, against).is_some() {
            panic_with_error!(&e, Error::AlreadyComplained);
        }
        st.complaints.push_back(Complaint { by, against, filed_at: now(&e), outcome: ComplaintOutcome::Open, share: None });
        touch(&e, &DataKey::Dealing(epoch, against));
        save_dkg(&e, &mut st);
        bump_instance(&e);
        DkgComplaint { epoch, by, against }.publish(&e);
    }

    /// The accused dealer answers a complaint by revealing f_dealer(by) in
    /// clear (32-byte big-endian scalar). The contract checks
    /// share*H == A_0 + by*A_1 against the dealer's round-1 commitments: if it
    /// holds (ShareRevealed), the complainer uses the revealed share and nobody
    /// is blamed, since the contract cannot see what the sealed box held; if
    /// not, the dealer is at fault (DealerFault) and its commitments leave the key.
    pub fn answer_complaint(e: Env, epoch: u32, guardian: Address, by: u32, share: BytesN<32>) {
        let against = signing_guardian(&e, &guardian);
        let mut st = collecting(&e, epoch);
        let idx = or_fail(&e, find_complaint(&st, by, against), Error::NoComplaint);
        if st.complaints.get(idx).unwrap().outcome != ComplaintOutcome::Open {
            panic_with_error!(&e, Error::NoComplaint);
        }
        let d: Dealing = or_fail(&e, pget(&e, &DataKey::Dealing(epoch, against)), Error::NotPosted);
        let outcome = if proofs::share_matches(&e, &d.a0, &d.a1, by, &share) {
            ComplaintOutcome::ShareRevealed
        } else {
            ComplaintOutcome::DealerFault
        };
        decide_complaint(&e, &mut st, idx, outcome, Some(share));
        save_dkg(&e, &mut st);
        bump_instance(&e);
    }

    /// Anyone, after DKG_ANSWER_WINDOW seconds without an answer: the
    /// complaint is decided against the dealer (DealerFault).
    pub fn resolve_complaint(e: Env, epoch: u32, by: u32, against: u32) {
        let mut st = collecting(&e, epoch);
        let idx = or_fail(&e, find_complaint(&st, by, against), Error::NoComplaint);
        let cp = st.complaints.get(idx).unwrap();
        if cp.outcome != ComplaintOutcome::Open {
            panic_with_error!(&e, Error::NoComplaint);
        }
        if now(&e) <= cp.filed_at.saturating_add(DKG_ANSWER_WINDOW) {
            panic_with_error!(&e, Error::AnswerWindowOpen);
        }
        decide_complaint(&e, &mut st, idx, ComplaintOutcome::DealerFault, None);
        save_dkg(&e, &mut st);
        bump_instance(&e);
    }

    /// Anyone, once the DKG of `epoch` has not changed for DKG_STEP_WINDOW
    /// seconds and no complaint is open. The guardians that did not take their
    /// due step leave the set of dealers: first those without round 1, else
    /// those without round 2. When every dealer posted both rounds, two
    /// confirmations are enough: the key is made over the dealers still
    /// qualified, without waiting for the silent one; with fewer than two
    /// confirmations the guardians that did not confirm leave (and with fewer
    /// than two dealers left the epoch fails and the next starts). A key that
    /// one guardian could compute alone from the revealed shares is refused
    /// here too, as in `confirm_dkg`. Returns the guardians this call
    /// disqualified: all the silent ones at once, so that when the epoch
    /// fails every one of them is on record, whatever its index.
    pub fn dkg_timeout(e: Env, epoch: u32) -> Vec<u32> {
        let mut st = collecting(&e, epoch);
        if now(&e) <= st.updated_at.saturating_add(DKG_STEP_WINDOW) {
            panic_with_error!(&e, Error::DkgActive);
        }
        if st.complaints.iter().any(|c| c.outcome == ComplaintOutcome::Open) {
            panic_with_error!(&e, Error::ComplaintOpen);
        }
        let mut silent = missing(&e, &st, &st.posted);
        if silent.is_empty() {
            silent = missing(&e, &st, &st.shared);
        }
        if silent.is_empty() {
            if st.confirmed.len() >= THRESHOLD {
                complete_dkg(&e, &mut st);
            } else {
                silent = missing(&e, &st, &st.confirmed);
            }
        }
        disqualify_all(&e, &mut st, &silent);
        DkgTimeout { epoch, silent: silent.clone(), key_made: st.phase == DkgPhase::Confirmed }.publish(&e);
        save_dkg(&e, &mut st);
        bump_instance(&e);
        silent
    }

    /// Anyone: writes the confirmed key of `epoch` to the registry when the
    /// third confirmation (v080) or the last partial response (bound) could
    /// not; registry errors propagate here. In bound mode the complete proof
    /// of possession must exist.
    pub fn finalize_key(e: Env, epoch: u32) -> BytesN<64> {
        let gk: GroupKey = or_fail(&e, pget(&e, &DataKey::GroupKey(epoch)), Error::DkgIncomplete);
        if gk.in_registry {
            panic_with_error!(&e, Error::KeyAlreadySet);
        }
        let rotated = write_key(&e, &gk.key, true).unwrap();
        bump_instance(&e);
        key_written(&e, gk, rotated).key
    }

    // -------------------------------------------------------------- reads

    pub fn dkg_status(e: Env, epoch: u32) -> DkgStatus {
        dkg_status(&e, epoch)
    }

    pub fn dealing(e: Env, epoch: u32, dealer: u32) -> Dealing {
        or_fail(&e, pget(&e, &DataKey::Dealing(epoch, dealer)), Error::NotPosted)
    }

    /// The confirmed group key, and whether it is in the registry, with
    /// K_1..K_3 of the current generation of shares (a redistribution
    /// changes them, never K).
    pub fn group_key(e: Env) -> GroupKey {
        let epoch: u32 = or_fail(&e, iget(&e, &DataKey::KeyEpoch), Error::KeyNotSet);
        let mut gk: GroupKey = pget(&e, &DataKey::GroupKey(epoch)).unwrap();
        let g = current_generation(&e);
        if g > 1 {
            gk.verification = generation_verification(&e, g);
        }
        gk
    }
}
