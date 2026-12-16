/**
 * Partial decryptions and their combination.
 *
 * For an event with ephemeral point R_e, guardian i returns D_i = k_i·R_e and
 * a DLEQ proof that log_H(K_i) == log_{R_e}(D_i). Any t valid partials combine
 * by Lagrange interpolation in the exponent:
 *
 *   S = Σ_{i∈I} λ_i·D_i = (Σ λ_i·k_i)·R_e = k·R_e
 *
 * which is the ECDH point the OpenZeppelin auditor computes with the whole key.
 * S opens this one event: every operation draws a fresh r_e, so S for one event
 * says nothing about another.
 */

import { sha256 } from "@noble/hashes/sha2";

import { H, IDENTITY, ScalarField, mul, secureScalar, type Point, type ScalarSource } from "./group.js";
import { proveDleq, verifyDleq, type SigmaProof } from "./proofs.js";

export interface PartialDecryption {
  index: number;
  /** D_i = k_i·R_e. */
  D: Point;
  /** DLEQ: log_H(K_i) == log_{R_e}(D_i), bound to the event context and the index. */
  proof: SigmaProof;
}

export interface EventContext {
  networkPassphrase: string;
  /** Token contract id (C...). */
  token: string;
  /**
   * The SDK's source-independent event id (`naturalEventId`):
   * `<ledger>-<txHash>-<opIndex>-<eventIndex>`.
   */
  eventId: string;
}

/** 32-byte context binding a partial to one event of one token on one network. */
export function eventContext(e: EventContext): Uint8Array {
  const s = `warrant/event/v1|${e.networkPassphrase}|${e.token}|${e.eventId.toLowerCase()}`;
  return sha256(new TextEncoder().encode(s));
}

function partialCtx(ctx: Uint8Array, index: number): Uint8Array {
  const out = new Uint8Array(ctx.length + 4);
  out.set(ctx, 0);
  new DataView(out.buffer).setUint32(ctx.length, index, false);
  return out;
}

/** Guardian side: D_i = k_i·R_e with its proof. */
export function partialDecrypt(
  index: number,
  share: bigint,
  rE: Point,
  ctx: Uint8Array,
  rng: ScalarSource = secureScalar,
): PartialDecryption {
  if (rE.is0()) throw new Error("R_e is the identity");
  rE.assertValidity();
  const Ki = mul(share, H);
  const D = mul(share, rE);
  return { index, D, proof: proveDleq(share, H, Ki, rE, D, partialCtx(ctx, index), rng) };
}

/** Anyone: check a partial against the guardian's public verification key K_i. */
export function verifyPartial(p: PartialDecryption, Ki: Point, rE: Point, ctx: Uint8Array): boolean {
  return verifyDleq(p.proof, H, Ki, rE, p.D, partialCtx(ctx, p.index));
}

/** Lagrange coefficients at x = 0 for a set of distinct indices, mod n. */
export function lagrangeAtZero(indices: readonly number[]): Map<number, bigint> {
  const set = new Set(indices);
  if (set.size !== indices.length) throw new Error("indices must be distinct");
  const out = new Map<number, bigint>();
  for (const i of indices) {
    let num = 1n;
    let den = 1n;
    for (const j of indices) {
      if (j === i) continue;
      num = ScalarField.mul(num, BigInt(j));
      den = ScalarField.mul(den, ScalarField.sub(BigInt(j), BigInt(i)));
    }
    out.set(i, ScalarField.mul(num, ScalarField.inv(den)));
  }
  return out;
}

export interface CombineResult {
  /** S = k·R_e. */
  S: Point;
  /** Guardians whose partials were used. */
  used: number[];
  /** Guardians whose partials failed their proof (or were unknown or duplicated). */
  rejected: number[];
}

/**
 * Verify every partial, drop the invalid ones, and combine the first t valid
 * ones. Throws when fewer than t valid partials remain: one guardian alone
 * cannot open anything.
 */
export function combinePartials(
  partials: readonly PartialDecryption[],
  verificationKeys: ReadonlyMap<number, Point>,
  rE: Point,
  ctx: Uint8Array,
  threshold: number,
): CombineResult {
  if (!Number.isInteger(threshold) || threshold < 2) throw new Error("threshold must be at least 2");
  const valid: PartialDecryption[] = [];
  const rejected: number[] = [];
  const seen = new Set<number>();
  for (const p of partials) {
    const Ki = verificationKeys.get(p.index);
    if (Ki === undefined || seen.has(p.index) || !verifyPartial(p, Ki, rE, ctx)) {
      rejected.push(p.index);
      continue;
    }
    seen.add(p.index);
    valid.push(p);
  }
  if (valid.length < threshold) {
    throw new Error(`need ${threshold} valid partial decryptions, have ${valid.length} (rejected: ${rejected.join(", ") || "none"})`);
  }
  const chosen = valid.slice(0, threshold);
  const lambdas = lagrangeAtZero(chosen.map((p) => p.index));
  const S = chosen.reduce((acc, p) => acc.add(mul(lambdas.get(p.index)!, p.D)), IDENTITY);
  return { S, used: chosen.map((p) => p.index), rejected };
}
