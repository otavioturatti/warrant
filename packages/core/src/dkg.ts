/**
 * Feldman distributed key generation on Grumpkin, generator H, t-of-n.
 *
 * Every dealer j samples f_j(x) = a_j0 + a_j1·x + ... + a_j(t-1)·x^(t-1) mod n,
 * publishes the commitments C_jk = a_jk·H with a Schnorr proof of knowledge
 * of a_j0 (so no dealer can pick C_j0 as a function of the others' and bias
 * the group key), and sends f_j(i) privately to guardian i.
 *
 * Guardian i checks every share against the public commitments and keeps
 * k_i = Σ_j f_j(i). Anyone computes, from public data only:
 *   - the group key        K   = Σ_j C_j0                      (= k·H)
 *   - verification keys    K_i = Σ_j Σ_k C_jk·i^k              (= k_i·H)
 *
 * The group secret k = Σ_j a_j0 is never computed. This module has no
 * function that interpolates or sums the guardians' final shares k_i.
 */

import { H, IDENTITY, N, modN, mul, secureScalar, type Point, type ScalarSource } from "./group.js";
import { provePok, verifyPok, type SigmaProof } from "./proofs.js";

export interface DkgParams {
  /** Number of guardians; indices are 1..n. */
  n: number;
  /** Threshold: any t guardians can open, t-1 cannot. */
  t: number;
  /** Binds proofs to one DKG instance (contract id, epoch, network). */
  ctx: Uint8Array;
}

/** What a dealer publishes (on chain in Warrant). */
export interface PublicDealing {
  dealer: number;
  /** C_j0..C_j(t-1). */
  commitments: Point[];
  /** Schnorr proof of knowledge of a_j0, bound to ctx and the dealer index. */
  pok: SigmaProof;
}

/** A dealer's full output: the public part plus one private share per guardian. */
export interface Dealing extends PublicDealing {
  /** f_j(i) for i = 1..n. Sent to guardian i only, encrypted in transit. */
  shares: Map<number, bigint>;
}

export function checkParams(p: DkgParams): void {
  if (!Number.isInteger(p.n) || !Number.isInteger(p.t) || p.t < 2 || p.t > p.n || p.n > 255) {
    throw new Error(`bad DKG parameters t=${p.t} n=${p.n}`);
  }
}

function pokCtx(ctx: Uint8Array, dealer: number): Uint8Array {
  const out = new Uint8Array(ctx.length + 4);
  out.set(ctx, 0);
  new DataView(out.buffer).setUint32(ctx.length, dealer, false);
  return out;
}

function evalPoly(coeffs: readonly bigint[], x: bigint): bigint {
  let acc = 0n;
  for (let k = coeffs.length - 1; k >= 0; k -= 1) acc = modN(acc * x + coeffs[k]!);
  return acc;
}

/** Σ_k C_k·x^k: the public image of f(x). */
export function evalCommitments(commitments: readonly Point[], x: bigint): Point {
  let acc = IDENTITY;
  for (let k = commitments.length - 1; k >= 0; k -= 1) acc = mul(x, acc).add(commitments[k]!);
  return acc;
}

export function deal(dealer: number, params: DkgParams, rng: ScalarSource = secureScalar): Dealing {
  checkParams(params);
  if (!Number.isInteger(dealer) || dealer < 1 || dealer > params.n) throw new Error(`bad dealer index ${dealer}`);
  const coeffs = Array.from({ length: params.t }, () => rng());
  const commitments = coeffs.map((a) => mul(a, H));
  const pok = provePok(coeffs[0]!, commitments[0]!, pokCtx(params.ctx, dealer), rng);
  const shares = new Map<number, bigint>();
  for (let i = 1; i <= params.n; i += 1) shares.set(i, evalPoly(coeffs, BigInt(i)));
  return { dealer, commitments, pok, shares };
}

export function publicPart(d: Dealing): PublicDealing {
  return { dealer: d.dealer, commitments: d.commitments, pok: d.pok };
}

/** Structure, point validity and proof of knowledge of a public dealing. */
export function verifyDealing(pub: PublicDealing, params: DkgParams): boolean {
  if (pub.commitments.length !== params.t) return false;
  for (const c of pub.commitments) {
    try {
      c.assertValidity();
    } catch {
      return false;
    }
    if (c.is0()) return false;
  }
  return verifyPok(pub.pok, pub.commitments[0]!, pokCtx(params.ctx, pub.dealer));
}

/** Guardian i's check of the share it received from a dealer: f_j(i)·H == Σ_k C_jk·i^k. */
export function verifyShare(pub: PublicDealing, recipient: number, share: bigint): boolean {
  // Zero is a valid share (f_j(i) can be 0); the contract's check accepts it too.
  if (share < 0n || share >= N) return false;
  return mul(share, H).equals(evalCommitments(pub.commitments, BigInt(recipient)));
}

/**
 * Guardian i's final share k_i = Σ_j f_j(i) over the shares it received, one
 * per dealer. Throws unless every share verifies against its dealer's
 * commitments and there is exactly one share from each of the n dealers.
 */
export function finalShare(
  recipient: number,
  params: DkgParams,
  dealings: readonly PublicDealing[],
  received: ReadonlyMap<number, bigint>,
): bigint {
  checkParams(params);
  if (dealings.length !== params.n || received.size !== params.n) throw new Error("need one dealing and one share from every dealer");
  let k = 0n;
  for (const pub of dealings) {
    const share = received.get(pub.dealer);
    if (share === undefined) throw new Error(`no share from dealer ${pub.dealer}`);
    if (!verifyDealing(pub, params)) throw new Error(`dealing ${pub.dealer} is invalid`);
    if (!verifyShare(pub, recipient, share)) throw new Error(`share from dealer ${pub.dealer} to guardian ${recipient} does not match the commitments`);
    k = modN(k + share);
  }
  return k;
}

/**
 * The final share over the qualified dealers only (QUAL): dealers the
 * contract disqualified after a complaint are left out of K, K_i and k_i.
 * Needs at least t qualified dealers, distinct, and one verifying share from each.
 */
export function finalShareQualified(
  recipient: number,
  params: DkgParams,
  qualified: readonly PublicDealing[],
  received: ReadonlyMap<number, bigint>,
): bigint {
  checkParams(params);
  const dealers = qualified.map((d) => d.dealer);
  if (qualified.length < params.t || new Set(dealers).size !== dealers.length) throw new Error(`need at least ${params.t} distinct qualified dealers`);
  if (received.size !== qualified.length || dealers.some((j) => !received.has(j))) throw new Error("need exactly one share from each qualified dealer");
  return finalShare(recipient, { ...params, n: qualified.length }, qualified, received);
}

/** K = Σ_j C_j0, from public data. This is what goes into the auditor registry. */
export function groupKey(dealings: readonly PublicDealing[]): Point {
  return dealings.reduce((acc, d) => acc.add(d.commitments[0]!), IDENTITY);
}

/** K_i = Σ_j Σ_k C_jk·i^k = k_i·H, from public data. */
export function verificationKey(index: number, dealings: readonly PublicDealing[]): Point {
  return dealings.reduce((acc, d) => acc.add(evalCommitments(d.commitments, BigInt(index))), IDENTITY);
}
