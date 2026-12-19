/**
 * The group Warrant works in: Grumpkin, exactly as the OpenZeppelin
 * confidential-token SDK defines it. Nothing here reimplements the curve; the
 * points, generators and the 64-byte on-chain encoding come from the SDK.
 *
 * Grumpkin has prime order n = BN254's base-field prime (the SDK's
 * FP_MODULUS). Every secret share, polynomial coefficient, Lagrange
 * coefficient and proof response lives modulo n.
 */

import { randomBytes } from "node:crypto";
import {
  FP_MODULUS,
  Fp,
  H,
  IDENTITY,
  pointFromBytes,
  pointToBytes,
  scalarMul,
  type Point,
} from "@warrant/confidential-token-sdk";

export { H, IDENTITY, pointFromBytes, pointToBytes, type Point };

/** Group order n (Grumpkin scalar field). */
export const N: bigint = FP_MODULUS;

/**
 * Arithmetic modulo n, the group order: inverses and Lagrange coefficients
 * of the shares. Grumpkin's coordinates live in BN254's scalar field r, and
 * its group order is BN254's base-field prime p; so the field of Grumpkin
 * scalars is the SDK's `Fp` (named after BN254's F_p), not its `Fr`.
 */
export const ScalarField = Fp;

/** @deprecated The same object under its old name; use ScalarField. */
export const Fn = ScalarField;

/** A source of uniformly random scalars in [1, n). */
export type ScalarSource = () => bigint;

/** x mod n, in [0, n). */
export function modN(x: bigint): bigint {
  const r = x % N;
  return r < 0n ? r + N : r;
}

/**
 * A uniformly random non-zero scalar mod n from the OS CSPRNG. 64 random bytes
 * reduced mod a 254-bit n leave a statistical bias below 2^-256.
 */
export const secureScalar: ScalarSource = () => {
  for (;;) {
    const s = modN(bytesToBigInt(randomBytes(64)));
    if (s !== 0n) return s;
  }
};

/** scalar · P, with the scalar reduced mod n (the SDK's own multiplication). */
export function mul(scalar: bigint, p: Point): Point {
  if (p.is0()) return IDENTITY;
  return scalarMul(modN(scalar), p);
}

export function bytesToBigInt(b: Uint8Array): bigint {
  let x = 0n;
  for (const byte of b) x = (x << 8n) | BigInt(byte);
  return x;
}

/** 32-byte big-endian encoding of a scalar in [0, 2^256). */
export function scalarToBytes(x: bigint): Uint8Array {
  if (x < 0n || x >= 1n << 256n) throw new Error("scalar out of range for 32 bytes");
  const out = new Uint8Array(32);
  let v = x;
  for (let i = 31; i >= 0; i -= 1) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

export function toHex(b: Uint8Array): string {
  return Buffer.from(b).toString("hex");
}

/**
 * Hex to bytes. The error never quotes the input: it often decodes a secret
 * read from a file (a share, a nonce, a key), and a message goes to the
 * terminal and to logs. It says only where the input is wrong.
 */
export function fromHex(h: string): Uint8Array {
  const clean = h.startsWith("0x") ? h.slice(2) : h;
  const bad = clean.search(/[^0-9a-fA-F]/);
  if (bad !== -1) throw new Error(`bad hex: a character that is not hex at position ${bad} of ${clean.length}`);
  if (clean.length % 2 !== 0) throw new Error(`bad hex: an odd number of characters (${clean.length})`);
  return new Uint8Array(Buffer.from(clean, "hex"));
}

export function pointHex(p: Point): string {
  return toHex(pointToBytes(p));
}

export function pointFromHex(h: string): Point {
  const p = pointFromBytes(fromHex(h));
  p.assertValidity();
  return p;
}

export function scalarHex(x: bigint): string {
  return toHex(scalarToBytes(x));
}
