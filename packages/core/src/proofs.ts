/**
 * Sigma protocols over Grumpkin, made non-interactive with Fiat-Shamir:
 *
 *   - Schnorr proof of knowledge of a discrete log (used for DKG commitments).
 *   - Chaum-Pedersen DLEQ: log_g1(h1) == log_g2(h2) (used for partial
 *     decryptions: log_H(K_i) == log_{R_e}(D_i)).
 *
 * Challenges are 128 bits: the first 16 bytes of a SHA-256 transcript. In the
 * random oracle model a cheating prover passes with probability about
 * Q·2^-128 after Q hash queries, and a 128-bit challenge halves the cost of
 * the two `c·X` multiplications when the proof is checked on chain. The
 * transcript is byte-for-byte reproducible in Rust (see docs/PROTOCOL.md,
 * section 2, and the shared vectors in packages/core/test/vectors).
 *
 * Transcript = SHA-256( be32(len(domain)) || domain
 *                      || be32(len(ctx)) || ctx
 *                      || point_1 || ... || point_k )      (points: 64 bytes each)
 */

import { sha256 } from "@noble/hashes/sha2";

import { H, N, modN, mul, pointToBytes, scalarToBytes, secureScalar, type Point, type ScalarSource } from "./group.js";

export const DLEQ_DOMAIN = "WARRANT_DLEQ_V1";
/** Binding factors of the threshold proof of possession (pop.ts; contracts/warrant/src/pop/frost.rs). */
export const POP_BINDING_DOMAIN = "WARRANT_POP_BINDING_V1";
export const POK_DOMAIN = "WARRANT_DKG_POK_V1";
/** Domain of an authority's proof of possession of its key A (contracts/warrant, propose_authority). */
export const AUTHORITY_POP_DOMAIN = "WARRANT_AUTHORITY_POP_V1";

const TWO_128 = 1n << 128n;

export interface SigmaProof {
  /** 128-bit challenge. */
  c: bigint;
  /** Response mod n. */
  z: bigint;
}

function be32(n: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, n, false);
  return out;
}

/** The 128-bit Fiat-Shamir challenge over a domain, a context and a list of points. */
export function challenge(domain: string, ctx: Uint8Array, points: readonly Point[]): bigint {
  const d = new TextEncoder().encode(domain);
  const parts: Uint8Array[] = [be32(d.length), d, be32(ctx.length), ctx, ...points.map((p) => pointToBytes(p))];
  const total = parts.reduce((s, p) => s + p.length, 0);
  const buf = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    buf.set(p, off);
    off += p.length;
  }
  const digest = sha256(buf);
  let c = 0n;
  for (let i = 0; i < 16; i += 1) c = (c << 8n) | BigInt(digest[i]!);
  return c;
}

/** 48-byte wire form: c (16 bytes, big-endian) || z (32 bytes, big-endian). */
export function proofToBytes(p: SigmaProof): Uint8Array {
  if (p.c < 0n || p.c >= TWO_128) throw new Error("challenge out of range");
  const out = new Uint8Array(48);
  out.set(scalarToBytes(p.c).subarray(16), 0);
  out.set(scalarToBytes(p.z), 16);
  return out;
}

export function proofFromBytes(b: Uint8Array): SigmaProof {
  if (b.length !== 48) throw new Error(`expected 48 bytes, got ${b.length}`);
  let c = 0n;
  for (let i = 0; i < 16; i += 1) c = (c << 8n) | BigInt(b[i]!);
  let z = 0n;
  for (let i = 16; i < 48; i += 1) z = (z << 8n) | BigInt(b[i]!);
  return { c, z };
}

function wellFormed(p: SigmaProof): boolean {
  return p.c >= 0n && p.c < TWO_128 && p.z >= 0n && p.z < N;
}

/** On the curve, canonical and not the identity. */
export function isUsablePoint(p: Point): boolean {
  try {
    p.assertValidity();
  } catch {
    return false;
  }
  return !p.is0();
}

/** Prove log_g1(h1) == log_g2(h2) == x. */
export function proveDleq(
  x: bigint,
  g1: Point,
  h1: Point,
  g2: Point,
  h2: Point,
  ctx: Uint8Array,
  rng: ScalarSource = secureScalar,
): SigmaProof {
  const w = rng();
  const a1 = mul(w, g1);
  const a2 = mul(w, g2);
  const c = challenge(DLEQ_DOMAIN, ctx, [g1, h1, g2, h2, a1, a2]);
  return { c, z: modN(w + c * x) };
}

/** Check a DLEQ proof. Never throws on bad input: returns false. */
export function verifyDleq(proof: SigmaProof, g1: Point, h1: Point, g2: Point, h2: Point, ctx: Uint8Array): boolean {
  if (!wellFormed(proof)) return false;
  if (![g1, h1, g2, h2].every(isUsablePoint)) return false;
  const a1 = mul(proof.z, g1).subtract(mul(proof.c, h1));
  const a2 = mul(proof.z, g2).subtract(mul(proof.c, h2));
  return challenge(DLEQ_DOMAIN, ctx, [g1, h1, g2, h2, a1, a2]) === proof.c;
}

/** Schnorr proof of knowledge of x with X = x·H, under any domain. */
export function proveSchnorr(domain: string, x: bigint, X: Point, ctx: Uint8Array, rng: ScalarSource = secureScalar): SigmaProof {
  const t = rng();
  const T = mul(t, H);
  const c = challenge(domain, ctx, [H, X, T]);
  return { c, z: modN(t + c * x) };
}

/** Never throws on bad input: returns false. */
export function verifySchnorr(domain: string, proof: SigmaProof, X: Point, ctx: Uint8Array): boolean {
  if (!wellFormed(proof) || !isUsablePoint(X)) return false;
  const T = mul(proof.z, H).subtract(mul(proof.c, X));
  return challenge(domain, ctx, [H, X, T]) === proof.c;
}

/** Schnorr proof of knowledge of x with X = x·H (DKG commitments). */
export function provePok(x: bigint, X: Point, ctx: Uint8Array, rng: ScalarSource = secureScalar): SigmaProof {
  return proveSchnorr(POK_DOMAIN, x, X, ctx, rng);
}

export function verifyPok(proof: SigmaProof, X: Point, ctx: Uint8Array): boolean {
  return verifySchnorr(POK_DOMAIN, proof, X, ctx);
}
