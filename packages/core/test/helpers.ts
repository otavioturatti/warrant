/**
 * Test-only helpers. Nothing in packages/core/src imports this file.
 *
 * `reconstructSecretTestOnly` and `dealerSplitTestOnly` exist so the tests can
 * compare threshold openings with the SDK's single-key `auditTransfer`. The
 * production path never interpolates scalar shares: guardians only ever
 * publish points (D_i = k_i·R_e).
 */

import { sha256 } from "@noble/hashes/sha2";

import {
  ScalarField,
  deal,
  finalShare,
  groupKey,
  lagrangeAtZero,
  modN,
  publicPart,
  verificationKey,
  type DkgParams,
  type Point,
  type PublicDealing,
  type ScalarSource,
} from "../src/index.js";

/** Deterministic scalars for reproducible vectors: SHA-256(seed || counter), 64 bytes, mod n. */
export function seededScalars(seed: string): ScalarSource {
  let counter = 0;
  return () => {
    for (;;) {
      const a = sha256(new TextEncoder().encode(`${seed}|${counter}|a`));
      const b = sha256(new TextEncoder().encode(`${seed}|${counter}|b`));
      counter += 1;
      let x = 0n;
      for (const byte of [...a, ...b]) x = (x << 8n) | BigInt(byte);
      const s = modN(x);
      if (s !== 0n) return s;
    }
  };
}

export interface DkgRun {
  params: DkgParams;
  dealings: PublicDealing[];
  shares: Map<number, bigint>;
  K: Point;
  Ki: Map<number, Point>;
}

/** All n guardians run the DKG in one process (tests and the gate's local guardians). */
export function runDkg(params: DkgParams, rng: ScalarSource): DkgRun {
  const full = Array.from({ length: params.n }, (_, j) => deal(j + 1, params, rng));
  const dealings = full.map(publicPart);
  const shares = new Map<number, bigint>();
  for (let i = 1; i <= params.n; i += 1) {
    const received = new Map(full.map((d) => [d.dealer, d.shares.get(i)!] as const));
    shares.set(i, finalShare(i, params, dealings, received));
  }
  const Ki = new Map<number, Point>();
  for (let i = 1; i <= params.n; i += 1) Ki.set(i, verificationKey(i, dealings));
  return { params, dealings, shares, K: groupKey(dealings), Ki };
}

/** TEST ONLY: k = Σ λ_i·k_i over the given shares. */
export function reconstructSecretTestOnly(shares: ReadonlyMap<number, bigint>): bigint {
  const idx = [...shares.keys()];
  const lambdas = lagrangeAtZero(idx);
  let k = 0n;
  for (const i of idx) k = ScalarField.add(k, ScalarField.mul(lambdas.get(i)!, shares.get(i)!));
  return k;
}

/** TEST ONLY: Shamir split of a KNOWN secret by a trusted dealer (for third-party keys published on purpose). */
export function dealerSplitTestOnly(secret: bigint, t: number, n: number, rng: ScalarSource): Map<number, bigint> {
  const coeffs = [modN(secret), ...Array.from({ length: t - 1 }, () => rng())];
  const out = new Map<number, bigint>();
  for (let i = 1; i <= n; i += 1) {
    let acc = 0n;
    for (let k = coeffs.length - 1; k >= 0; k -= 1) acc = modN(acc * BigInt(i) + coeffs[k]!);
    out.set(i, acc);
  }
  return out;
}

export function pairs(n: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 1; i <= n; i += 1) for (let j = i + 1; j <= n; j += 1) out.push([i, j]);
  return out;
}
