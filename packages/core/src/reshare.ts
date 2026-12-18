/**
 * Redistribution of the shares of the group key K to a new set of guardians
 * (or to the same ones: a proactive refresh), with K unchanged.
 *
 * Current guardian j holds k_j with K_j = k_j·H on chain. It deals its own
 * share with a degree-1 polynomial s_j(x) = k_j + c_j·x: it publishes
 * b0 = k_j·H (the contract requires b0 == K_j, so the constant term is not
 * the dealer's choice), b1 = c_j·H, and sends s_j(i) sealed to each new
 * guardian i (label WARRANT_RESHARE_V1).
 *
 * New guardian i checks every subshare it uses, s_j(i)·H == b0_j + i·b1_j,
 * and keeps k'_i = Σ_{j∈D} λ_j^D·s_j(i) over a set D of at least two dealers
 * (λ^D the Lagrange coefficients at 0 over D). Since the k_j lie on the old
 * polynomial, Σ λ_j^D·k_j = k, so the new shares lie on
 * f'(x) = k + x·Σ λ_j^D·c_j and anyone computes, from public data only,
 *
 *   K'_i = K + i·B1,  B1 = Σ_{j∈D} λ_j^D·b1_j,
 *
 * which is what the contract computes at the first confirmation and stores
 * for the next generation. Each new guardian proves possession of k'_i
 * against K'_i when it confirms (a Schnorr proof, domain
 * WARRANT_RESHARE_POK_V1), so the generation starts only once all three hold
 * their shares. This module combines one guardian's received subshares into
 * its own new share; it has no function that interpolates the group secret k.
 */

import { H, IDENTITY, N, mul, modN, secureScalar, type Point, type ScalarSource } from "./group.js";
import { proveSchnorr, verifySchnorr, type SigmaProof } from "./proofs.js";
import { lagrangeAtZero } from "./threshold.js";
import { be32, concat } from "./wire.js";

export const RESHARE_LABEL = "WARRANT_RESHARE_V1";
export const RESHARE_POK_DOMAIN = "WARRANT_RESHARE_POK_V1";

/**
 * The seal info of the subshare dealer `dealer` sends new guardian `to` in
 * redistribution `id`, which makes generation `generation`:
 * "WARRANT_RESHARE_V1" || instance || be32(id) || be32(generation) ||
 * be32(dealer) || be32(to). A box moved to another redistribution,
 * generation, dealer or recipient does not open.
 */
export function reshareInfo(instance: Uint8Array, id: number, generation: number, dealer: number, to: number): Uint8Array {
  return concat(new TextEncoder().encode(RESHARE_LABEL), instance, be32(id), be32(generation), be32(dealer), be32(to));
}

/** New guardian i's proof of possession of k'_i (K'_i = k'_i·H), over `reshareCtx` (wire.ts). */
export function proveNewShare(share: bigint, ctx: Uint8Array, rng: ScalarSource = secureScalar): SigmaProof {
  return proveSchnorr(RESHARE_POK_DOMAIN, share, mul(share, H), ctx, rng);
}

/** The contract's check of a confirmation's proof against K'_i. */
export function verifyNewShare(proof: SigmaProof, Kp: Point, ctx: Uint8Array): boolean {
  return verifySchnorr(RESHARE_POK_DOMAIN, proof, Kp, ctx);
}

/** The public part of a dealing: b0 = k_j·H and b1 = c_j·H. */
export interface PublicReshareDealing {
  dealer: number;
  b0: Point;
  b1: Point;
}

/** A dealer's full output: the public part and s_j(i) for each new guardian i = 1..n. */
export interface ReshareDealing extends PublicReshareDealing {
  subshares: Map<number, bigint>;
}

/** Old guardian `dealer` deals its share k_j to `n` new guardians with a fresh c_j. */
export function dealReshare(dealer: number, share: bigint, n = 3, rng: ScalarSource = secureScalar): ReshareDealing {
  if (share < 0n || share >= N) throw new Error("the share must be a scalar below n");
  const c = rng();
  const subshares = new Map<number, bigint>();
  for (let i = 1; i <= n; i += 1) subshares.set(i, modN(share + c * BigInt(i)));
  return { dealer, b0: mul(share, H), b1: mul(c, H), subshares };
}

/** New guardian `recipient`'s check of a subshare: s·H == b0 + recipient·b1. */
export function verifySubshare(d: PublicReshareDealing, recipient: number, s: bigint): boolean {
  if (s < 0n || s >= N) return false;
  return mul(s, H).equals(d.b0.add(mul(BigInt(recipient), d.b1)));
}

/** Distinct dealer indices, at least two: the set D. */
function dealerSet(dealings: readonly PublicReshareDealing[]): number[] {
  const d = dealings.map((x) => x.dealer);
  if (d.length < 2 || new Set(d).size !== d.length) throw new Error("need at least two distinct dealers");
  return d;
}

/**
 * New guardian `recipient`'s share k'_i = Σ_{j∈D} λ_j^D·s_j(i) over the
 * dealers of `dealings` (D). Throws unless there is one verifying subshare
 * from every dealer of D.
 */
export function combineSubshares(recipient: number, dealings: readonly PublicReshareDealing[], received: ReadonlyMap<number, bigint>): bigint {
  const d = dealerSet(dealings);
  if (received.size !== d.length || d.some((j) => !received.has(j))) throw new Error("need exactly one subshare from each dealer of D");
  const lambda = lagrangeAtZero(d);
  let k = 0n;
  for (const x of dealings) {
    const s = received.get(x.dealer)!;
    if (!verifySubshare(x, recipient, s)) throw new Error(`the subshare from dealer ${x.dealer} to new guardian ${recipient} does not match b0 + ${recipient}·b1`);
    k = modN(k + lambda.get(x.dealer)! * s);
  }
  return k;
}

/**
 * K'_1..K'_n = K + i·B1 with B1 = Σ_{j∈D} λ_j^D·b1_j, from public data, as the
 * contract computes them at the first confirmation. Throws when the dealings
 * do not interpolate to K (Σ λ_j^D·b0_j != K), or when B1 or a K'_i is the
 * identity (every new share would be k, or one would be 0).
 */
export function reshareVerification(K: Point, dealings: readonly PublicReshareDealing[], n = 3): Point[] {
  const d = dealerSet(dealings);
  const lambda = lagrangeAtZero(d);
  let b0 = IDENTITY;
  let b1 = IDENTITY;
  for (const x of dealings) {
    b0 = b0.add(mul(lambda.get(x.dealer)!, x.b0));
    b1 = b1.add(mul(lambda.get(x.dealer)!, x.b1));
  }
  if (!b0.equals(K)) throw new Error("the dealings do not interpolate to the group key K");
  if (b1.equals(IDENTITY)) throw new Error("B1 is the identity: every new share would be k");
  const out = Array.from({ length: n }, (_, k) => K.add(mul(BigInt(k + 1), b1)));
  if (out.some((p) => p.equals(IDENTITY))) throw new Error("a new verification share is the identity");
  return out;
}
