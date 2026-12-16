//! Grumpkin (y² = x³ − 17 over BN254's F_r) in Jacobian coordinates on the
//! Soroban host's BN254 field arithmetic (CAP-80).
//!
//! Why not OpenZeppelin's `Grumpkin` (stellar-contract-utils 0.8.0)? Its
//! arithmetic is affine, so every addition and doubling pays a field
//! inversion. Measured on testnet (contracts/grumpkin-bench), a 256-bit
//! multiplication composed from it costs about 144M instructions and a DLEQ
//! check about 397M, at the edge of the 400M per-transaction limit. Jacobian
//! coordinates need one inversion per result instead of one per step.
//!
//! The 64-byte encoding is OpenZeppelin's and the SDK's: be(x) || be(y), with
//! the identity as 64 zero bytes. Inputs are checked to be canonical and on
//! the curve before use.

use soroban_sdk::{
    crypto::bn254::{Bn254, Bn254Fr},
    BytesN, Env, U256,
};

use crate::glv;

/// BN254 scalar field order r (Grumpkin's base field), big-endian.
const R_BE: [u8; 32] = [
    0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58, 0x5d, 0x28, 0x33, 0xe8, 0x48, 0x79, 0xb9,
    0x70, 0x91, 0x43, 0xe1, 0xf5, 0x93, 0xf0, 0x00, 0x00, 0x01,
];

#[derive(Clone)]
pub struct Affine {
    pub x: Bn254Fr,
    pub y: Bn254Fr,
}

#[derive(Clone)]
pub struct Jacobian {
    x: Bn254Fr,
    y: Bn254Fr,
    z: Bn254Fr,
    infinity: bool,
}

pub struct Curve<'a> {
    e: &'a Env,
    f: Bn254,
}

impl<'a> Curve<'a> {
    pub fn new(e: &'a Env) -> Self {
        Curve { e, f: e.crypto().bn254() }
    }

    fn c(&self, v: u32) -> Bn254Fr {
        Bn254Fr::from_u256(U256::from_u32(self.e, v))
    }
    fn add(&self, a: &Bn254Fr, b: &Bn254Fr) -> Bn254Fr {
        self.f.fr_add(a, b)
    }
    fn sub(&self, a: &Bn254Fr, b: &Bn254Fr) -> Bn254Fr {
        self.f.fr_sub(a, b)
    }
    fn fm(&self, a: &Bn254Fr, b: &Bn254Fr) -> Bn254Fr {
        self.f.fr_mul(a, b)
    }
    fn sq(&self, a: &Bn254Fr) -> Bn254Fr {
        self.f.fr_mul(a, a)
    }
    fn dbl_f(&self, a: &Bn254Fr) -> Bn254Fr {
        self.f.fr_add(a, a)
    }

    /// Decode a canonical, on-curve, non-identity point.
    pub fn decode(&self, p: &BytesN<64>) -> Option<Affine> {
        let b = p.to_array();
        if b == [0u8; 64] {
            return None;
        }
        let mut xb = [0u8; 32];
        let mut yb = [0u8; 32];
        xb.copy_from_slice(&b[..32]);
        yb.copy_from_slice(&b[32..]);
        if xb >= R_BE || yb >= R_BE {
            return None;
        }
        let x = Bn254Fr::from_bytes(BytesN::from_array(self.e, &xb));
        let y = Bn254Fr::from_bytes(BytesN::from_array(self.e, &yb));
        // y² == x³ − 17
        let lhs = self.sq(&y);
        let rhs = self.sub(&self.fm(&self.sq(&x), &x), &self.c(17));
        if lhs != rhs {
            return None;
        }
        Some(Affine { x, y })
    }

    pub fn encode(&self, p: &Affine) -> BytesN<64> {
        let mut out = [0u8; 64];
        out[..32].copy_from_slice(&p.x.to_bytes().to_array());
        out[32..].copy_from_slice(&p.y.to_bytes().to_array());
        BytesN::from_array(self.e, &out)
    }

    pub fn neg(&self, p: &Affine) -> Affine {
        Affine { x: p.x.clone(), y: self.sub(&self.c(0), &p.y) }
    }

    pub fn infinity(&self) -> Jacobian {
        Jacobian { x: self.c(1), y: self.c(1), z: self.c(0), infinity: true }
    }

    pub fn lift(&self, p: &Affine) -> Jacobian {
        Jacobian { x: p.x.clone(), y: p.y.clone(), z: self.c(1), infinity: false }
    }

    /// `None` for the identity.
    pub fn to_affine(&self, p: &Jacobian) -> Option<Affine> {
        if p.infinity {
            return None;
        }
        let zi = self.f.fr_inv(&p.z);
        let zi2 = self.sq(&zi);
        Some(Affine { x: self.fm(&p.x, &zi2), y: self.fm(&self.fm(&p.y, &zi2), &zi) })
    }

    pub fn to_bytes(&self, p: &Jacobian) -> BytesN<64> {
        match self.to_affine(p) {
            Some(a) => self.encode(&a),
            None => BytesN::from_array(self.e, &[0u8; 64]),
        }
    }

    /// dbl-2009-l (a = 0). Grumpkin has prime order, so y = 0 never occurs.
    pub fn double(&self, p: &Jacobian) -> Jacobian {
        if p.infinity {
            return p.clone();
        }
        let a = self.sq(&p.x);
        let b = self.sq(&p.y);
        let c = self.sq(&b);
        let t = self.sub(&self.sub(&self.sq(&self.add(&p.x, &b)), &a), &c);
        let d = self.dbl_f(&t);
        let e3 = self.add(&self.dbl_f(&a), &a);
        let f = self.sq(&e3);
        let x3 = self.sub(&f, &self.dbl_f(&d));
        let c8 = self.dbl_f(&self.dbl_f(&self.dbl_f(&c)));
        let y3 = self.sub(&self.fm(&e3, &self.sub(&d, &x3)), &c8);
        let z3 = self.dbl_f(&self.fm(&p.y, &p.z));
        Jacobian { x: x3, y: y3, z: z3, infinity: false }
    }

    /// madd-2007-bl: Jacobian + affine.
    pub fn add_affine(&self, p: &Jacobian, q: &Affine) -> Jacobian {
        if p.infinity {
            return self.lift(q);
        }
        let z1z1 = self.sq(&p.z);
        let u2 = self.fm(&q.x, &z1z1);
        let s2 = self.fm(&self.fm(&q.y, &p.z), &z1z1);
        let h = self.sub(&u2, &p.x);
        let r = self.dbl_f(&self.sub(&s2, &p.y));
        let zero = self.c(0);
        if h == zero {
            return if r == zero { self.double(p) } else { self.infinity() };
        }
        let hh = self.sq(&h);
        let i = self.dbl_f(&self.dbl_f(&hh));
        let j = self.fm(&h, &i);
        let v = self.fm(&p.x, &i);
        let x3 = self.sub(&self.sub(&self.sq(&r), &j), &self.dbl_f(&v));
        let y3 = self.sub(&self.fm(&r, &self.sub(&v, &x3)), &self.dbl_f(&self.fm(&p.y, &j)));
        let z3 = self.sub(&self.sub(&self.sq(&self.add(&p.z, &h)), &z1z1), &hh);
        Jacobian { x: x3, y: y3, z: z3, infinity: false }
    }

    /// k·P for a 256-bit big-endian k (MSB first, mixed additions).
    pub fn mul(&self, p: &Affine, k: &[u8; 32]) -> Jacobian {
        let mut acc = self.infinity();
        for byte in k.iter() {
            for bit in (0..8).rev() {
                acc = self.double(&acc);
                if (byte >> bit) & 1 == 1 {
                    acc = self.add_affine(&acc, p);
                }
            }
        }
        acc
    }

    /// z·P − c·Q in one pass (Shamir's trick), z 256-bit, c 128-bit.
    pub fn lin_comb(&self, z: &[u8; 32], p: &Affine, c: u128, q: &Affine) -> Jacobian {
        let neg_q = self.neg(q);
        let p_minus_q = self.to_affine(&self.add_affine(&self.lift(p), &neg_q));
        let cb = c.to_be_bytes();
        let mut acc = self.infinity();
        for (i, byte) in z.iter().enumerate() {
            let cbyte = if i >= 16 { cb[i - 16] } else { 0 };
            for bit in (0..8).rev() {
                acc = self.double(&acc);
                let zb = (byte >> bit) & 1 == 1;
                let qb = (cbyte >> bit) & 1 == 1;
                acc = match (zb, qb) {
                    (true, false) => self.add_affine(&acc, p),
                    (false, true) => self.add_affine(&acc, &neg_q),
                    (true, true) => match &p_minus_q {
                        Some(pq) => self.add_affine(&acc, pq),
                        None => acc,
                    },
                    (false, false) => acc,
                };
            }
        }
        acc
    }

    /// z1·P1 + z2·P2 − c·Q in one pass (Shamir's trick over a table of the 7 combinations).
    pub fn lin_comb3(&self, z1: &[u8; 32], p1: &Affine, z2: &[u8; 32], p2: &Affine, c: u128, q: &Affine) -> Jacobian {
        let nq = self.neg(q);
        let j1 = self.lift(p1);
        let p12 = self.add_affine(&j1, p2);
        // index = (bit of z1) << 2 | (bit of z2) << 1 | (bit of c)
        let table: [Option<Affine>; 8] = [
            None,
            Some(nq.clone()),
            Some(p2.clone()),
            self.to_affine(&self.add_affine(&self.lift(p2), &nq)),
            Some(p1.clone()),
            self.to_affine(&self.add_affine(&j1, &nq)),
            self.to_affine(&p12),
            self.to_affine(&self.add_affine(&p12, &nq)),
        ];
        let cb = c.to_be_bytes();
        let mut acc = self.infinity();
        for i in 0..32 {
            let cbyte = if i >= 16 { cb[i - 16] } else { 0 };
            for bit in (0..8).rev() {
                acc = self.double(&acc);
                let idx = (((z1[i] >> bit) & 1) << 2) | (((z2[i] >> bit) & 1) << 1) | ((cbyte >> bit) & 1);
                if let Some(t) = &table[idx as usize] {
                    acc = self.add_affine(&acc, t);
                }
            }
        }
        acc
    }

    /// phi(P) = (BETA * x, y), which is LAMBDA * P (see glv.rs): one field multiplication.
    pub fn endo(&self, p: &Affine) -> Affine {
        let beta = Bn254Fr::from_bytes(BytesN::from_array(self.e, &glv::BETA_BE));
        Affine { x: self.fm(&p.x, &beta), y: p.y.clone() }
    }

    /// sum_i s_i * P_i for up to MSM_MAX terms, each scalar a 32-byte
    /// big-endian magnitude (any value: s and s + n give the same point).
    ///
    /// Straus: the 2^m - 1 subset sums of the points go into one table, made
    /// affine with a single field inversion (Montgomery's trick); then one pass
    /// of doublings over the longest scalar adds, at each bit position, the
    /// table entry for the scalars whose bit is set. With GLV halves (128 bits)
    /// that is 128 doublings for the whole sum.
    pub fn msm(&self, terms: &[(Affine, [u8; 32])]) -> Jacobian {
        let m = terms.len();
        assert!(m <= MSM_MAX, "msm takes at most MSM_MAX terms");
        let size = 1usize << m;
        let mut jac: [Option<Jacobian>; 1 << MSM_MAX] = core::array::from_fn(|_| None);
        for idx in 1..size {
            let top = (usize::BITS - 1 - idx.leading_zeros()) as usize;
            let rest = idx ^ (1 << top);
            let base = if rest == 0 { self.infinity() } else { jac[rest].clone().unwrap() };
            jac[idx] = Some(self.add_affine(&base, &terms[top].0));
        }
        let table = self.normalize(&jac[..size]);
        let bits = terms.iter().map(|(_, s)| bit_len(s)).max().unwrap_or(0);
        let mut acc = self.infinity();
        for b in (0..bits).rev() {
            acc = self.double(&acc);
            let mut idx = 0usize;
            for (i, (_, s)) in terms.iter().enumerate() {
                if (s[31 - b / 8] >> (b % 8)) & 1 == 1 {
                    idx |= 1 << i;
                }
            }
            if let Some(t) = &table[idx] {
                acc = self.add_affine(&acc, t);
            }
        }
        acc
    }

    /// Affine forms of Jacobian points with one inversion for all of them
    /// (Montgomery's trick); `None` for absent entries and the identity.
    fn normalize(&self, ps: &[Option<Jacobian>]) -> [Option<Affine>; 1 << MSM_MAX] {
        let mut out: [Option<Affine>; 1 << MSM_MAX] = core::array::from_fn(|_| None);
        // prefix[i] = product of the z of every finite point up to i; prev[i] = the finite point before i.
        let mut prefix: [Option<Bn254Fr>; 1 << MSM_MAX] = core::array::from_fn(|_| None);
        let mut prev: [Option<usize>; 1 << MSM_MAX] = [None; 1 << MSM_MAX];
        let mut last: Option<usize> = None;
        for (i, p) in ps.iter().enumerate() {
            let Some(j) = p else { continue };
            if j.infinity {
                continue;
            }
            prefix[i] = Some(match last {
                None => j.z.clone(),
                Some(l) => self.fm(prefix[l].as_ref().unwrap(), &j.z),
            });
            prev[i] = last;
            last = Some(i);
        }
        let Some(mut i) = last else { return out };
        let mut inv = self.f.fr_inv(prefix[i].as_ref().unwrap());
        loop {
            let j = ps[i].as_ref().unwrap();
            let zi = match prev[i] {
                Some(p) => self.fm(&inv, prefix[p].as_ref().unwrap()),
                None => inv.clone(),
            };
            let zi2 = self.sq(&zi);
            out[i] = Some(Affine { x: self.fm(&j.x, &zi2), y: self.fm(&self.fm(&j.y, &zi2), &zi) });
            match prev[i] {
                Some(p) => {
                    inv = self.fm(&inv, &j.z);
                    i = p;
                }
                None => return out,
            }
        }
    }
}

/// Terms an msm takes at most (a table of 2^5 - 1 = 31 points).
pub const MSM_MAX: usize = 5;

fn bit_len(s: &[u8; 32]) -> usize {
    for (i, &b) in s.iter().enumerate() {
        if b != 0 {
            return 256 - 8 * i - b.leading_zeros() as usize;
        }
    }
    0
}
