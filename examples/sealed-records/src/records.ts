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
 * Each record also carries a Schnorr proof that its sealer knew r:
 *
 *   pok = proof of knowledge of r with R = r*H, domain "WARRANT_RECORD_POK_V1",
 *         context register id (32) || K (64) || be32(index)
 *
 * A guardian multiplies by k_i whatever point a record carries. Without the
 * proof, an organization that sealed carefully and deleted every r could
 * still anchor, later, a new version of the register with an extra record
 * R' = R_j + t*H: a warrant for it gives S' = k*R', and S' - t*K opens record
 * j while the trail names the extra one. The proof needs log_H R' = r_j + t,
 * which it no longer knows. The guardians also refuse an R that repeats
 * another record's, the identity, H (its S is K, public) and K
 * (`recordProblem`, called by anchor.ts). What the proof cannot stop: a
 * sealer that relates two points while it still knows both r (README, "The
 * sealer's choices").
 *
 * The organization anchors a digest of the sealed register on chain
 * (anchor.ts), so a record replaced later, even by one sealed to the same key,
 * no longer matches:
 *
 *   commit_i = SHA-256("WARRANT_RECORD_COMMIT_V2" || register id || be32(i) || R || pok || nonce || be32(len) || sealed)
 *   digest   = SHA-256("WARRANT_REGISTER_V2" || register id || K || be32(n) || commit_0 || ... || commit_{n-1})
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
  proofFromBytes,
  proofToBytes,
  proveSchnorr,
  secureScalar,
  toHex,
  verifySchnorr,
  type Point,
  type ScalarSource,
} from "@warrant/core";

export const RECORD_TAG = "WARRANT_RECORD_V1";
export const RECORD_POK_TAG = "WARRANT_RECORD_POK_V1";
export const RECORD_COMMIT_TAG = "WARRANT_RECORD_COMMIT_V2";
export const REGISTER_TAG = "WARRANT_REGISTER_V2";

const NONCE = 12;
const TAG = 16;
const utf8 = (s: string) => new TextEncoder().encode(s);

export interface SealedRecord {
  /** Position in the register: the event_index of a scope item that names it. */
  index: number;
  /** R = r*H, 64 bytes: the r_e of a scope item that names it. */
  R: Uint8Array;
  /** Proof of knowledge of r (48 bytes, c || z), bound to the register id, K and the index. */
  pok: Uint8Array;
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

/** The context of a record's proof of knowledge of r: register id || K || be32(index). */
export function recordPokCtx(registerId: Uint8Array, K: Uint8Array, index: number): Uint8Array {
  return concat(registerId, K, be32(index));
}

/** Whether record `rec`'s proof shows its sealer knew log_H R, for this register id, key and index. Never throws. */
export function verifyRecordPok(registerId: Uint8Array, K: Uint8Array, rec: SealedRecord): boolean {
  try {
    return rec.pok instanceof Uint8Array && rec.pok.length === 48 && verifySchnorr(RECORD_POK_TAG, proofFromBytes(rec.pok), pointFromBytes(rec.R), recordPokCtx(registerId, K, rec.index));
  } catch {
    return false;
  }
}

/**
 * Why record `index` of the register must not be opened, or null if it may:
 * its R is not a usable point, is H or the group key, repeats the R of
 * another record, or has no valid proof that the sealer knew its r.
 */
export function recordProblem(register: SealedRegister, index: number): string | null {
  const rec = register.records[index];
  if (!rec || rec.index !== index) return `the register has no record ${index}`;
  const hex = toHex(rec.R);
  let R: Point;
  try {
    R = pointFromBytes(rec.R);
  } catch {
    return "the record's R is not a usable point";
  }
  if (!isUsablePoint(R)) return "the record's R is not a usable point";
  if (hex === toHex(pointToBytes(H))) return "the record's R is H: its opening point would be the group key itself, which is public";
  if (hex === toHex(register.K)) return "the record's R is the group key K";
  const twin = register.records.find((x) => x !== rec && toHex(x.R) === hex);
  if (twin) return `the record's R repeats the R of record ${twin.index}: one opening would open both`;
  if (!verifyRecordPok(register.id, register.K, rec)) {
    return `the record has no valid proof that its sealer knew r (${RECORD_POK_TAG}, bound to the register, K and index ${index}): its point could be related to another record's, and the opening could open that record instead`;
  }
  return null;
}

function recordKey(S: Point, R: Uint8Array, info: Uint8Array): Uint8Array {
  return new Uint8Array(hkdfSync("sha256", pointToBytes(S), R, info, 32));
}

/** Seals `payload` as record `index` of register `registerId`, to the group key K. */
export function sealRecord(K: Point, registerId: Uint8Array, index: number, payload: Uint8Array, rng: ScalarSource = secureScalar): SealedRecord {
  if (!isUsablePoint(K)) throw new Error("the group key must be a valid point other than the identity");
  if (registerId.length !== 32) throw new Error("a register id has 32 bytes");
  const r = rng();
  const Rp = mul(r, H);
  const R = pointToBytes(Rp);
  const Kb = pointToBytes(K);
  const pok = proofToBytes(proveSchnorr(RECORD_POK_TAG, r, Rp, recordPokCtx(registerId, Kb, index)));
  const info = recordInfo(registerId, Kb, index, R);
  const nonce = new Uint8Array(randomBytes(NONCE));
  const c = createCipheriv("chacha20-poly1305", recordKey(mul(r, K), R, info), nonce, { authTagLength: TAG });
  c.setAAD(info, { plaintextLength: payload.length });
  return { index, R, pok, nonce, sealed: concat(c.update(payload), c.final(), c.getAuthTag()) };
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
  return sha256(concat(utf8(RECORD_COMMIT_TAG), registerId, be32(rec.index), rec.R, rec.pok, rec.nonce, be32(rec.sealed.length), rec.sealed));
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
  records: { index: number; R: string; pok: string; nonce: string; sealed: string }[];
}

export function registerToJson(r: SealedRegister): SealedRegisterJson {
  return { id: toHex(r.id), groupKey: toHex(r.K), records: r.records.map((x) => ({ index: x.index, R: toHex(x.R), pok: toHex(x.pok), nonce: toHex(x.nonce), sealed: toHex(x.sealed) })) };
}

export function registerFromJson(j: SealedRegisterJson): SealedRegister {
  const reg: SealedRegister = {
    id: fromHex(j.id),
    K: fromHex(j.groupKey),
    records: j.records.map((x) => {
      if (typeof x.pok !== "string") throw new Error(`record ${x.index} has no proof of knowledge of r (pok): a register sealed before ${RECORD_COMMIT_TAG}`);
      return { index: x.index, R: fromHex(x.R), pok: fromHex(x.pok), nonce: fromHex(x.nonce), sealed: fromHex(x.sealed) };
    }),
  };
  pointFromBytes(reg.K);
  for (const x of reg.records) pointFromBytes(x.R);
  return reg;
}
