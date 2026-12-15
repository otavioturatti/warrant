/**
 * Encrypted, publicly verifiable delivery of a partial decryption.
 *
 * A guardian with share k_i (K_i = k_i·H) delivers D_i = k_i·R_e to an
 * authority with key A = a·H without putting D_i on chain in the clear (two
 * clear partials would let anyone open the event):
 *
 *   U = t·H,   V = D_i + t·A          (ElGamal on Grumpkin; the authority gets D_i = V − a·U)
 *
 * with a proof (c, z1, z2) that some k_i and t satisfy
 *
 *   K_i = k_i·H,   U = t·H,   V = k_i·R_e + t·A.
 *
 *   T1 = w1·H,  T2 = w2·H,  T3 = w1·R_e + w2·A
 *   c  = challenge(WARRANT_DELIVERY_V1, ctx || be32(i), [H, K_i, U, V, R_e, A, T1, T2, T3])   (128 bits)
 *   z1 = w1 + c·k_i,  z2 = w2 + c·t   (mod n)
 *
 * Anyone who sees (U, V, proof) can check that it is guardian i's correct
 * partial for that R_e and that authority, without learning D_i.
 * Wire form: c (16 bytes) || z1 (32) || z2 (32) = 80 bytes.
 */

import { H, N, modN, mul, scalarToBytes, secureScalar, type Point, type ScalarSource } from "./group.js";
import { challenge, isUsablePoint } from "./proofs.js";

export const DELIVERY_DOMAIN = "WARRANT_DELIVERY_V1";

const TWO_128 = 1n << 128n;

export interface DeliveryProof {
  c: bigint;
  z1: bigint;
  z2: bigint;
}

export interface Delivery {
  index: number;
  U: Point;
  V: Point;
  proof: DeliveryProof;
}

function indexedCtx(ctx: Uint8Array, index: number): Uint8Array {
  const out = new Uint8Array(ctx.length + 4);
  out.set(ctx, 0);
  new DataView(out.buffer).setUint32(ctx.length, index, false);
  return out;
}

/** Guardian side: encrypt k_i·R_e to the authority key A and prove it. */
export function deliverPartial(
  index: number,
  share: bigint,
  rE: Point,
  A: Point,
  ctx: Uint8Array,
  rng: ScalarSource = secureScalar,
): Delivery {
  if (!isUsablePoint(rE) || !isUsablePoint(A)) throw new Error("R_e and A must be valid, non-identity points");
  const Ki = mul(share, H);
  const t = rng();
  const U = mul(t, H);
  const V = mul(share, rE).add(mul(t, A));
  const w1 = rng();
  const w2 = rng();
  const T1 = mul(w1, H);
  const T2 = mul(w2, H);
  const T3 = mul(w1, rE).add(mul(w2, A));
  const c = challenge(DELIVERY_DOMAIN, indexedCtx(ctx, index), [H, Ki, U, V, rE, A, T1, T2, T3]);
  return { index, U, V, proof: { c, z1: modN(w1 + c * share), z2: modN(w2 + c * t) } };
}

/** Anyone: is (U, V) guardian `index`'s correct partial for R_e, encrypted to A? Never throws. */
export function verifyDelivery(d: Delivery, Ki: Point, rE: Point, A: Point, ctx: Uint8Array): boolean {
  const { c, z1, z2 } = d.proof;
  if (c < 0n || c >= TWO_128 || z1 < 0n || z1 >= N || z2 < 0n || z2 >= N) return false;
  if (![Ki, rE, A, d.U, d.V].every(isUsablePoint)) return false;
  const T1 = mul(z1, H).subtract(mul(c, Ki));
  const T2 = mul(z2, H).subtract(mul(c, d.U));
  const T3 = mul(z1, rE).add(mul(z2, A)).subtract(mul(c, d.V));
  return challenge(DELIVERY_DOMAIN, indexedCtx(ctx, d.index), [H, Ki, d.U, d.V, rE, A, T1, T2, T3]) === c;
}

/** Authority side: D_i = V − a·U. */
export function openDelivery(a: bigint, d: Delivery): Point {
  return d.V.subtract(mul(a, d.U));
}

export function deliveryProofToBytes(p: DeliveryProof): Uint8Array {
  if (p.c < 0n || p.c >= TWO_128) throw new Error("challenge out of range");
  const out = new Uint8Array(80);
  out.set(scalarToBytes(p.c).subarray(16), 0);
  out.set(scalarToBytes(p.z1), 16);
  out.set(scalarToBytes(p.z2), 48);
  return out;
}

export function deliveryProofFromBytes(b: Uint8Array): DeliveryProof {
  if (b.length !== 80) throw new Error(`expected 80 bytes, got ${b.length}`);
  const read = (from: number, to: number) => {
    let x = 0n;
    for (let i = from; i < to; i += 1) x = (x << 8n) | BigInt(b[i]!);
    return x;
  };
  return { c: read(0, 16), z1: read(16, 48), z2: read(48, 80) };
}
