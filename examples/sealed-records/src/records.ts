/**
 * A sealed register: each record is encrypted to the Warrant quorum's group
 * key K, so whoever keeps the register cannot read it, and a warrant opens
 * one record with the partials of two guardians.
 *
 * Sealing is hashed ElGamal on Grumpkin, the group of the Warrant key:
 *
 *   r random,  R = r*H,  S = r*K
 *   info   = "WARRANT_RECORD_V1" || register id (32) || K (64) || be32(index) || R (64)
 *   key    = HKDF-SHA256(ikm = S (64 bytes), salt = R, info)
 *   sealed = ChaCha20-Poly1305(key, nonce (12), record, AAD = info)
 *
 * Opening needs S = k*R. Guardian i holds a share k_i of k and contributes
 * D_i = k_i*R; two of them combine to S by Lagrange interpolation in the
 * exponent, the same computation that opens a confidential transfer from its
 * R_e (packages/core/src/threshold.ts). Every record draws a fresh r, so the
 * S of one record opens no other.
 *
 * The organization anchors a digest of the sealed register on chain
 * (anchor.ts), so a record replaced later, even by one sealed to the same key,
 * no longer matches:
 *
 *   commit_i = SHA-256("WARRANT_RECORD_COMMIT_V1" || register id || be32(i) || R || nonce || be32(len) || sealed)
 *   digest   = SHA-256("WARRANT_REGISTER_V1" || register id || K || be32(n) || commit_0 || ... || commit_{n-1})
 */

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

import { sha256 } from "@noble/hashes/sha2";
import {
  H,
  IDENTITY,
  be32,
  concat,
  fromHex,
  isUsablePoint,
  lagrangeAtZero,
  mul,
  pointFromBytes,
  pointToBytes,
  secureScalar,
  toHex,
  type Point,
  type ScalarSource,
} from "@warrant/core";

export const RECORD_TAG = "WARRANT_RECORD_V1";
export const RECORD_COMMIT_TAG = "WARRANT_RECORD_COMMIT_V1";
export const REGISTER_TAG = "WARRANT_REGISTER_V1";

const NONCE = 12;
const TAG = 16;
const utf8 = (s: string) => new TextEncoder().encode(s);

export interface SealedRecord {
  /** Position in the register: the event_index of a scope item that names it. */
  index: number;
  /** R = r*H, 64 bytes: the r_e of a scope item that names it. */
  R: Uint8Array;
  nonce: Uint8Array;
  /** Ciphertext and tag. */
  sealed: Uint8Array;
}

export interface SealedRegister {
  /** 32 random bytes chosen by the organization. */
  id: Uint8Array;
  /** The group key the records are sealed to, 64 bytes. */
  K: Uint8Array;
  records: SealedRecord[];
}

/** The point given does not open this record (wrong point, or the record was changed). */
export class RecordSealedError extends Error {
  constructor(readonly index: number) {
    super(`record ${index} does not open with this point: it stays sealed`);
    this.name = "RecordSealedError";
  }
}

/** Fewer partials than the threshold: one guardian alone opens nothing. */
export class NotEnoughPartialsError extends Error {
  constructor(
    readonly threshold: number,
    readonly have: number[],
  ) {
    super(`an opening needs the partials of ${threshold} guardians; have ${have.length}${have.length ? ` (guardian ${have.join(", ")})` : ""}`);
    this.name = "NotEnoughPartialsError";
  }
}

function recordInfo(registerId: Uint8Array, K: Uint8Array, index: number, R: Uint8Array): Uint8Array {
  return concat(utf8(RECORD_TAG), registerId, K, be32(index), R);
}

function recordKey(S: Point, R: Uint8Array, info: Uint8Array): Uint8Array {
  return new Uint8Array(hkdfSync("sha256", pointToBytes(S), R, info, 32));
}

/** Seals `payload` as record `index` of register `registerId`, to the group key K. */
export function sealRecord(K: Point, registerId: Uint8Array, index: number, payload: Uint8Array, rng: ScalarSource = secureScalar): SealedRecord {
  if (!isUsablePoint(K)) throw new Error("the group key must be a valid point other than the identity");
  if (registerId.length !== 32) throw new Error("a register id has 32 bytes");
  const r = rng();
  const R = pointToBytes(mul(r, H));
  const info = recordInfo(registerId, pointToBytes(K), index, R);
  const nonce = new Uint8Array(randomBytes(NONCE));
  const c = createCipheriv("chacha20-poly1305", recordKey(mul(r, K), R, info), nonce, { authTagLength: TAG });
  c.setAAD(info, { plaintextLength: payload.length });
  return { index, R, nonce, sealed: concat(c.update(payload), c.final(), c.getAuthTag()) };
}

/** Seals every payload to K, record i at index i, under a fresh register id unless one is given. */
export function sealRegister(K: Point, payloads: readonly Uint8Array[], id: Uint8Array = new Uint8Array(randomBytes(32))): SealedRegister {
  return { id, K: pointToBytes(K), records: payloads.map((p, i) => sealRecord(K, id, i, p)) };
}

/**
 * Opens record `index` with its opening point S = k*R. Throws
 * RecordSealedError when S is not that record's point, or when the record,
 * its index, its R or the register's key or id were changed.
 */
export function openRecord(S: Point, register: SealedRegister, index: number): Uint8Array {
  const rec = register.records[index];
  if (!rec || rec.index !== index) throw new Error(`the register has no record at index ${index}`);
  if (!isUsablePoint(S) || rec.sealed.length < TAG || rec.nonce.length !== NONCE) throw new RecordSealedError(index);
  const info = recordInfo(register.id, register.K, index, rec.R);
  try {
    const d = createDecipheriv("chacha20-poly1305", recordKey(S, rec.R, info), rec.nonce, { authTagLength: TAG });
    d.setAAD(info, { plaintextLength: rec.sealed.length - TAG });
    d.setAuthTag(rec.sealed.subarray(rec.sealed.length - TAG));
    return concat(d.update(rec.sealed.subarray(0, rec.sealed.length - TAG)), d.final());
  } catch {
    throw new RecordSealedError(index);
  }
}

/**
 * S = sum of lambda_i * D_i over the first `threshold` guardians (lowest
 * indices first), where D_i = k_i*R is guardian i's partial for one record.
 * Throws NotEnoughPartialsError with fewer partials than the threshold.
 */
export function combinePartialPoints(partials: ReadonlyMap<number, Point>, threshold = 2): { S: Point; used: number[] } {
  const have = [...partials.keys()].sort((a, b) => a - b);
  if (have.length < threshold) throw new NotEnoughPartialsError(threshold, have);
  const used = have.slice(0, threshold);
  const lambda = lagrangeAtZero(used);
  const S = used.reduce((acc, i) => acc.add(mul(lambda.get(i)!, partials.get(i)!)), IDENTITY);
  return { S, used };
}

export function recordCommitment(registerId: Uint8Array, rec: SealedRecord): Uint8Array {
  return sha256(concat(utf8(RECORD_COMMIT_TAG), registerId, be32(rec.index), rec.R, rec.nonce, be32(rec.sealed.length), rec.sealed));
}

/** The 32 bytes the organization anchors on chain for the whole register. */
export function registerDigest(register: SealedRegister): Uint8Array {
  return sha256(concat(utf8(REGISTER_TAG), register.id, register.K, be32(register.records.length), ...register.records.map((r) => recordCommitment(register.id, r))));
}

// ---------------------------------------------------------------- JSON form

/** The sealed register as JSON: it holds no secret, so the organization may publish it. */
export interface SealedRegisterJson {
  id: string;
  groupKey: string;
  records: { index: number; R: string; nonce: string; sealed: string }[];
}

export function registerToJson(r: SealedRegister): SealedRegisterJson {
  return { id: toHex(r.id), groupKey: toHex(r.K), records: r.records.map((x) => ({ index: x.index, R: toHex(x.R), nonce: toHex(x.nonce), sealed: toHex(x.sealed) })) };
}

export function registerFromJson(j: SealedRegisterJson): SealedRegister {
  const reg: SealedRegister = {
    id: fromHex(j.id),
    K: fromHex(j.groupKey),
    records: j.records.map((x) => ({ index: x.index, R: fromHex(x.R), nonce: fromHex(x.nonce), sealed: fromHex(x.sealed) })),
  };
  pointFromBytes(reg.K);
  for (const x of reg.records) pointFromBytes(x.R);
  return reg;
}
