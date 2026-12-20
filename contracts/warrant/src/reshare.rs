//! Generations of shares: the redistribution of the shares of the group key
//! K to a new set of three guardians (or to the same three, a proactive
//! refresh), with K unchanged and no call to the registry.
//!
//! Current guardian j holds k_j with K_j = k_j*H. It deals its own share with
//! a degree-1 polynomial s_j(x) = k_j + c_j*x: it posts b0 = k_j*H, b1 = c_j*H
//! and s_j(i) sealed for each new guardian i. The contract requires
//! b0 == K_j of the current generation, so the constant term is pinned: the
//! dealer cannot choose it. New guardian i checks s_j(i)*H == b0_j + i*b1_j
//! for every dealer j of a set D (at least two dealers) and keeps
//! k'_i = sum_{j in D} lambda_j^D s_j(i), with lambda_j^D the Lagrange
//! coefficients at 0 over D. Because the k_j lie on the old polynomial,
//! sum_{j in D} lambda_j^D k_j = k, so the new shares lie on
//! f'(x) = k + x*sum_{j in D} lambda_j^D c_j and the contract computes
//! K'_i = K + i*B1 with B1 = sum_{j in D} lambda_j^D b1_j.
//!
//! For D a subset of {1, 2, 3} each lambda is a small fraction c_j/m with
//! m in {1, 2}: the sums are small integer multiples of points, and one
//! multiplication by 2^-1 mod n when D = {1, 3}. The contract also checks
//! sum_{j in D} c_j*b0_j == m*K (it holds whenever b0_j == K_j: a sanity
//! check, not a security one), and refuses B1 or any K'_i at infinity.
//!
//! Each confirmation carries a Schnorr proof of possession of k'_i, checked
//! against the K'_i the contract computed (domain WARRANT_RESHARE_POK_V1):
//! the next generation starts only when all three new guardians showed that
//! they hold a share of it, so the old shares are never erased for a
//! generation that cannot open anything.
//!
//! What the contract cannot see: the sealed subshares. A dealer that sends a
//! wrong one stalls the redistribution (its new guardian does not confirm,
//! and reshare_timeout cancels it) but cannot change K or anyone's share in
//! the current generation. There is no complaint round in this version.

use super::*;
use crate::glv;
use crate::grumpkin::{Affine, Curve, Jacobian};

/// (n + 1) / 2: the inverse of 2 modulo the Grumpkin group order n, big-endian.
pub const INV2_BE: [u8; 32] = [
    0x18, 0x32, 0x27, 0x39, 0x70, 0x98, 0xd0, 0x14, 0xdc, 0x28, 0x22, 0xdb, 0x40, 0xc0, 0xac, 0x2e, 0xcb, 0xc0, 0xb5, 0x48, 0xb4, 0x38,
    0xe5, 0x46, 0x9e, 0x10, 0x46, 0x0b, 0x6c, 0x3e, 0x7e, 0xa4,
];

/// lambda_j^D = c_j / m for a dealer set D of {1, 2, 3} with at least two
/// members: ([c_1, c_2, c_3], m), with c_j = 0 for j outside D. None otherwise.
pub fn lagrange_ints(d: &Vec<u32>) -> Option<([i32; 3], u32)> {
    match (d.contains(1), d.contains(2), d.contains(3)) {
        (true, true, false) => Some(([2, -1, 0], 1)),
        (true, false, true) => Some(([3, 0, -1], 2)),
        (false, true, true) => Some(([0, 3, -2], 1)),
        (true, true, true) => Some(([3, -3, 1], 1)),
        _ => None,
    }
}

/// sum_j c_j * P_j for small integers c_j (|c_j| <= 3), by additions.
fn small_sum(c: &Curve, coeffs: &[i32; 3], pts: &[Option<Affine>; 3]) -> Jacobian {
    let mut acc = c.infinity();
    for j in 0..3 {
        let k = coeffs[j];
        if k == 0 {
            continue;
        }
        let p = pts[j].as_ref().unwrap();
        let q = if k < 0 { c.neg(p) } else { p.clone() };
        for _ in 0..k.unsigned_abs() {
            acc = c.add_affine(&acc, &q);
        }
    }
    acc
}

/// K'_1, K'_2, K'_3 = K + i*B1 with B1 = sum_{j in D} lambda_j^D b1_j, from
/// the dealers in `dealers` (D, any order) and their b0, b1 in the same
/// order. None when D is not a set of two or three of {1, 2, 3}, a point is
/// not valid, sum_{j in D} lambda_j^D b0_j != K, or B1 or a K'_i is the point
/// at infinity.
pub fn reshared_verification(
    e: &Env,
    key: &BytesN<64>,
    dealers: &Vec<u32>,
    b0: &Vec<BytesN<64>>,
    b1: &Vec<BytesN<64>>,
) -> Option<Vec<BytesN<64>>> {
    let (coeffs, m) = lagrange_ints(dealers)?;
    if dealers.len() != b0.len() || dealers.len() != b1.len() {
        return None;
    }
    let c = Curve::new(e);
    let k = c.decode(key)?;
    let mut p0: [Option<Affine>; 3] = [None, None, None];
    let mut p1: [Option<Affine>; 3] = [None, None, None];
    for (x, j) in dealers.iter().enumerate() {
        let slot = (j - 1) as usize;
        if p0[slot].is_some() {
            return None;
        }
        p0[slot] = Some(c.decode(&b0.get(x as u32).unwrap())?);
        p1[slot] = Some(c.decode(&b1.get(x as u32).unwrap())?);
    }
    // m * K == sum_j c_j * b0_j: the dealings interpolate to K.
    let mut mk = c.infinity();
    for _ in 0..m {
        mk = c.add_affine(&mk, &k);
    }
    if c.to_bytes(&small_sum(&c, &coeffs, &p0)) != c.to_bytes(&mk) {
        return None;
    }
    // B1 = (sum_j c_j * b1_j) / m.
    let mb1 = small_sum(&c, &coeffs, &p1);
    let b1_sum = match (c.to_affine(&mb1), m) {
        (None, _) => None,
        (Some(p), 1) => Some(p),
        (Some(p), _) => {
            let (lo, hi) = glv::split(&INV2_BE);
            let signed = |q: &Affine, half: &glv::Half| (if half.neg { c.neg(q) } else { q.clone() }, half.mag);
            c.to_affine(&c.msm(&[signed(&p, &lo), signed(&c.endo(&p), &hi)]))
        }
    };
    // B1 at infinity would give every new guardian k itself.
    let b = b1_sum?;
    let mut out = Vec::new(e);
    let mut acc = c.lift(&k);
    for _ in 1..=GUARDIANS {
        acc = c.add_affine(&acc, &b);
        out.push_back(c.encode(&c.to_affine(&acc)?));
    }
    Some(out)
}

#[contractimpl]
impl WarrantContract {
    /// A current guardian, not suspended, proposes to redistribute the shares
    /// of K to `new_cards` (three valid, distinct cards, as for the
    /// constructor; the same three cards make a proactive refresh). Refused
    /// before the key is in the registry (KeyNotSet), while another
    /// redistribution is in progress (ReshareActive), within RESHARE_COOLDOWN
    /// of this guardian's last proposal cancelled with one approval
    /// (ReshareCooldown), or while a warrant is pending (WarrantsPending:
    /// approved by two guardians, not expired, with a delivery still due from
    /// an approver not suspended; an undecided warrant does not block, and the
    /// contract reads only approved warrants). The proposal counts as the
    /// proposer's approval and holds nothing until a second guardian approves.
    /// Returns the redistribution id.
    pub fn propose_reshare(e: Env, guardian: Address, new_cards: Vec<GuardianCard>) -> u32 {
        let i = acting_guardian(&e, &guardian);
        let epoch: u32 = or_fail(&e, iget(&e, &DataKey::KeyEpoch), Error::KeyNotSet);
        let gk: GroupKey = pget(&e, &DataKey::GroupKey(epoch)).unwrap();
        if !gk.in_registry {
            panic_with_error!(&e, Error::KeyNotSet);
        }
        if iget::<u32>(&e, &DataKey::ActiveReshare).is_some() {
            panic_with_error!(&e, Error::ReshareActive);
        }
        let t = now(&e);
        if pget::<u64>(&e, &DataKey::ReshareCooldown(guardian.clone())).is_some_and(|until| t < until) {
            panic_with_error!(&e, Error::ReshareCooldown);
        }
        guardians_from_cards(&e, &new_cards);
        if warrants_pending(&e) {
            panic_with_error!(&e, Error::WarrantsPending);
        }
        let id: u32 = iget(&e, &DataKey::NextReshare).unwrap_or(1);
        iset(&e, &DataKey::NextReshare, &(id + 1));
        let g = current_generation(&e);
        let mut addresses = Vec::new(&e);
        for c in new_cards.iter() {
            addresses.push_back(c.address);
        }
        let r = Reshare {
            id,
            generation: g,
            new_guardians: new_cards,
            phase: ResharePhase::Voting,
            approvals: Vec::from_array(&e, [i]),
            held: false,
            dealt: Vec::new(&e),
            dealers: Vec::new(&e),
            confirmed: Vec::new(&e),
            proposed_at: t,
            updated_at: t,
            verification: Vec::new(&e),
        };
        pset(&e, &DataKey::Reshare(id), &r);
        iset(&e, &DataKey::ActiveReshare, &id);
        bump_instance(&e);
        ReshareProposed { id, generation: g, proposer: i, new_guardians: addresses }.publish(&e);
        id
    }

    /// A second current guardian, not suspended, approves: the current
    /// guardians deal from now on, and new warrants and warrant votes wait.
    /// The proposer's approval counts only if it is not suspended now; once
    /// dealing has started, a later suspension does not undo it. The vote
    /// names the cards it approves: `cards_hash` must be
    /// `proofs::reshare_cards_hash` of the proposal's cards (CardsMismatch), so
    /// an approval given for the cards an RPC showed counts for no others.
    /// Returns true
    /// when the approval is recorded. While an approved warrant has a delivery
    /// due, the approval that would start the dealing is not recorded and the
    /// call returns false: the proposal records only that it was held (`held`,
    /// event `reshare_held`), so its proposer gets no cooldown if it is
    /// cancelled; the guardian approves again once no warrant holds.
    pub fn vote_reshare(e: Env, guardian: Address, id: u32, cards_hash: BytesN<32>) -> bool {
        let i = acting_guardian(&e, &guardian);
        let mut r = Self::load_reshare(&e, id);
        match r.phase {
            ResharePhase::Voting => {}
            ResharePhase::Dealing => panic_with_error!(&e, Error::AlreadyDecided),
            _ => panic_with_error!(&e, Error::ReshareClosed),
        }
        if cards_hash != proofs::reshare_cards_hash(&e, id, &r.new_guardians) {
            panic_with_error!(&e, Error::CardsMismatch);
        }
        if r.approvals.contains(i) {
            panic_with_error!(&e, Error::AlreadyVoted);
        }
        let mut approvals = r.approvals.clone();
        approvals.push_back(i);
        // From the dealing on, new warrants and warrant votes wait: none may leave a delivery due.
        if counted(&e, &approvals) >= THRESHOLD && warrants_pending(&e) {
            // Not counted, and the window does not move; the record is what spares the proposer the cooldown (a
            // vote of another guardian: the proposer's own approval is already in `approvals`).
            r.held = true;
            pset(&e, &DataKey::Reshare(id), &r);
            bump_instance(&e);
            ReshareHeld { id, guardian: i }.publish(&e);
            return false;
        }
        r.approvals = approvals;
        // Every vote is an event, also one that does not reach two counted approvals (the proposer suspended since).
        ReshareVote { id, guardian: i }.publish(&e);
        if counted(&e, &r.approvals) >= THRESHOLD {
            r.phase = ResharePhase::Dealing;
            ReshareApproved { id, approvers: r.approvals.clone() }.publish(&e);
        }
        r.updated_at = now(&e);
        pset(&e, &DataKey::Reshare(id), &r);
        bump_instance(&e);
        true
    }

    /// Current guardian j, not suspended, deals its share: b0 = k_j*H, which
    /// must be K_j of the current generation (BadDealing otherwise), b1 = c_j*H
    /// and s_j(i) = k_j + c_j*i sealed for each of the three new guardians
    /// (one box per new guardian, `to` in 1..=3; format in INTERFACE.md).
    pub fn post_reshare_dealing(e: Env, id: u32, guardian: Address, b0: BytesN<64>, b1: BytesN<64>, shares: Vec<EncryptedShare>) {
        let j = acting_guardian(&e, &guardian);
        let mut r = Self::dealing_phase(&e, id);
        if r.dealt.contains(j) {
            panic_with_error!(&e, Error::AlreadyPosted);
        }
        let c = Curve::new(&e);
        if c.decode(&b0).is_none() || c.decode(&b1).is_none() {
            panic_with_error!(&e, Error::InvalidPoint);
        }
        if b0 != generation_verification(&e, r.generation).get(j - 1).unwrap() {
            panic_with_error!(&e, Error::BadDealing);
        }
        if shares.len() != GUARDIANS {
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
        // Kept with the trail: anyone recomputes each generation's K'_i from b0 and b1.
        pset(&e, &DataKey::ReshareDealing(id, j), &ReshareDealing { b0: b0.clone(), b1: b1.clone(), shares: shares.clone() });
        r.dealt.push_back(j);
        r.updated_at = now(&e);
        pset(&e, &DataKey::Reshare(id), &r);
        bump_instance(&e);
        ReshareDealt { id, dealer: j, b0, b1, shares }.publish(&e);
    }

    /// New guardian i opened its subshares, checked each against b0_j + i*b1_j
    /// and confirms over the dealer set `dealers` it used (two or three
    /// current guardians that dealt; any order). The first confirmation fixes
    /// D and computes K'_1, K'_2, K'_3 = K + i*B1 (KeyMismatch if they cannot
    /// be made); the others must name the same set (BadDealerSet). `pok` is a
    /// Schnorr proof of possession of k'_i against K'_i over
    /// `proofs::reshare_pok_ctx(id, generation + 1, i, new_guardian)`
    /// (BadProof). The third confirmation starts the next generation: the new
    /// guardians replace the old, a guardian that left gets `departed_at`, a
    /// suspension follows its address, and K and the registry stay as they were.
    pub fn confirm_reshare(e: Env, id: u32, new_guardian: Address, dealers: Vec<u32>, pok: BytesN<48>) {
        new_guardian.require_auth();
        let mut r = Self::dealing_phase(&e, id);
        let pos = or_fail(&e, r.new_guardians.iter().position(|c| c.address == new_guardian), Error::NotNewGuardian);
        let i = pos as u32 + 1;
        if r.confirmed.contains(i) {
            panic_with_error!(&e, Error::AlreadyConfirmed);
        }
        let mut set: Vec<u32> = Vec::new(&e);
        for j in 1..=GUARDIANS {
            if dealers.contains(j) {
                if !r.dealt.contains(j) {
                    panic_with_error!(&e, Error::BadDealerSet);
                }
                set.push_back(j);
            }
        }
        if set.len() != dealers.len() || set.len() < THRESHOLD {
            panic_with_error!(&e, Error::BadDealerSet);
        }
        if r.dealers.is_empty() {
            r.verification = or_fail(&e, Self::verification_over(&e, &r, &set), Error::KeyMismatch);
            r.dealers = set.clone();
        } else if r.dealers != set {
            panic_with_error!(&e, Error::BadDealerSet);
        }
        let ctx = proofs::reshare_pok_ctx(&e, id, r.generation + 1, i, &new_guardian);
        if !proofs::verify_schnorr(&e, proofs::RESHARE_POK_DOMAIN, &r.verification.get(i - 1).unwrap(), &ctx, &pok) {
            panic_with_error!(&e, Error::BadProof);
        }
        r.confirmed.push_back(i);
        r.updated_at = now(&e);
        ReshareConfirmed { id, guardian: i, dealers: set }.publish(&e);
        if r.confirmed.len() == GUARDIANS {
            Self::complete_reshare(&e, &mut r);
        }
        pset(&e, &DataKey::Reshare(id), &r);
        bump_instance(&e);
    }

    /// Anyone, once the redistribution has not changed for DKG_STEP_WINDOW
    /// seconds: it is cancelled and the current generation stays as it is. A
    /// proposal cancelled with one approval keeps its proposer from proposing
    /// again for RESHARE_COOLDOWN seconds, unless another guardian's approval
    /// of it was held by a warrant with a delivery due (`held`).
    pub fn reshare_timeout(e: Env, id: u32) {
        let mut r = Self::load_reshare(&e, id);
        if !matches!(r.phase, ResharePhase::Voting | ResharePhase::Dealing) {
            panic_with_error!(&e, Error::ReshareClosed);
        }
        if now(&e) <= r.updated_at.saturating_add(DKG_STEP_WINDOW) {
            panic_with_error!(&e, Error::ReshareWindowOpen);
        }
        if r.phase == ResharePhase::Voting && !r.held {
            // Nobody seconded it: its proposer waits before proposing again. Not when another guardian's approval
            // was held by a warrant (WarrantsPending): the proposer is not the one keeping it open. Judged on that
            // record, never on the moment of the cancellation, which whoever calls this chooses.
            let proposer = generation_guardians(&e, r.generation).get(r.approvals.get(0).unwrap() - 1).unwrap().address;
            pset(&e, &DataKey::ReshareCooldown(proposer), &now(&e).saturating_add(RESHARE_COOLDOWN));
        }
        r.phase = ResharePhase::Cancelled;
        r.updated_at = now(&e);
        pset(&e, &DataKey::Reshare(id), &r);
        e.storage().instance().remove(&DataKey::ActiveReshare);
        bump_instance(&e);
        ReshareCancelled { id, generation: r.generation }.publish(&e);
    }

    // -------------------------------------------------------------- reads

    /// The current generation of shares (0 before the key is made).
    pub fn generation(e: Env) -> u32 {
        current_generation(&e)
    }

    /// Generation `generation`: its guardians (live for the current one), K_i,
    /// dates, and the redistribution and dealers that made it.
    pub fn generation_info(e: Env, generation: u32) -> Generation {
        let mut g: Generation = or_fail(&e, pget(&e, &DataKey::Generation(generation)), Error::UnknownGeneration);
        if generation == current_generation(&e) {
            g.guardians = guardians(&e);
        }
        g
    }

    pub fn reshare_state(e: Env, id: u32) -> Reshare {
        Self::load_reshare(&e, id)
    }

    /// The redistribution in progress (voting or dealing), if any.
    pub fn active_reshare(e: Env) -> Option<Reshare> {
        iget::<u32>(&e, &DataKey::ActiveReshare).map(|id| Self::load_reshare(&e, id))
    }

    pub fn reshare_dealing(e: Env, id: u32, dealer: u32) -> ReshareDealing {
        or_fail(&e, pget(&e, &DataKey::ReshareDealing(id, dealer)), Error::NotPosted)
    }

    /// When `who` left the guardian set, if it did.
    pub fn departed_at(e: Env, who: Address) -> Option<u64> {
        departed_at(&e, &who)
    }
}

impl WarrantContract {
    fn load_reshare(e: &Env, id: u32) -> Reshare {
        or_fail(e, pget(e, &DataKey::Reshare(id)), Error::UnknownReshare)
    }

    /// A redistribution approved and still open for dealings and confirmations.
    fn dealing_phase(e: &Env, id: u32) -> Reshare {
        let r = Self::load_reshare(e, id);
        match r.phase {
            ResharePhase::Dealing => r,
            ResharePhase::Voting => panic_with_error!(e, Error::ReshareNotApproved),
            _ => panic_with_error!(e, Error::ReshareClosed),
        }
    }

    /// K'_1, K'_2, K'_3 over the dealer set `d` from the posted dealings.
    fn verification_over(e: &Env, r: &Reshare, d: &Vec<u32>) -> Option<Vec<BytesN<64>>> {
        let epoch: u32 = iget(e, &DataKey::KeyEpoch).unwrap();
        let key = pget::<GroupKey>(e, &DataKey::GroupKey(epoch)).unwrap().key;
        let mut b0 = Vec::new(e);
        let mut b1 = Vec::new(e);
        for j in d.iter() {
            let x: ReshareDealing = pget(e, &DataKey::ReshareDealing(r.id, j)).unwrap();
            b0.push_back(x.b0);
            b1.push_back(x.b1);
        }
        reshared_verification(e, &key, d, &b0, &b1)
    }

    /// The third confirmation: the next generation with the K'_i of the first
    /// confirmation and the new guardians (a suspension follows its address),
    /// departures recorded.
    fn complete_reshare(e: &Env, r: &mut Reshare) {
        let verification = r.verification.clone();
        let t = now(e);
        let g = r.generation;
        let old_gs = guardians(e);
        let mut old: Generation = pget(e, &DataKey::Generation(g)).unwrap();
        old.guardians = old_gs.clone();
        old.ended_at = Some(t);
        pset(e, &DataKey::Generation(g), &old);
        let mut new_gs = guardians_from_cards(e, &r.new_guardians);
        for k in 0..GUARDIANS {
            let mut ng = new_gs.get(k).unwrap();
            if let Some(w) = pget::<u32>(e, &DataKey::Suspension(ng.address.clone())) {
                ng.suspended = true;
                ng.suspended_in = Some(w);
                new_gs.set(k, ng);
            }
        }
        let next = Generation {
            generation: g + 1,
            guardians: new_gs.clone(),
            verification: verification.clone(),
            started_at: t,
            ended_at: None,
            reshare: Some(r.id),
            dealers: r.dealers.clone(),
        };
        pset(e, &DataKey::Generation(g + 1), &next);
        iset(e, &DataKey::Guardians, &new_gs);
        iset(e, &DataKey::CurrentGeneration, &(g + 1));
        let mut departed = Vec::new(e);
        for o in old_gs.iter() {
            if !new_gs.iter().any(|n| n.address == o.address) {
                pset(e, &DataKey::Departed(o.address.clone()), &t);
                departed.push_back(o.address);
            }
        }
        for n in new_gs.iter() {
            e.storage().persistent().remove(&DataKey::Departed(n.address));
        }
        r.phase = ResharePhase::Completed;
        e.storage().instance().remove(&DataKey::ActiveReshare);
        ReshareCompleted { id: r.id, generation: g + 1, dealers: r.dealers.clone(), verification, departed }.publish(e);
    }
}
