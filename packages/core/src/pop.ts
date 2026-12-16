/**
 * Threshold proof of possession of the group key, for the auditor registry
 * with the fix for OpenZeppelin issue #983 (bound mode). Byte-compatible with
 * contracts/warrant/src/pop/frost.rs.
 *
 * The registry accepts K = k·H only with a Schnorr proof (c, s):
 *   c = SHA-256(TAG || strkey(registry) || be32(auditor_id) || K || R)
 *   s = n + c·k mod n            (c read as a 256-bit big-endian integer)
 * The protocol never assembles k; guardian i holds a share k_i with K_i = k_i·H on chain. Two
 * guardians sign together, FROST style (two rounds), with the Warrant
 * contract as the message board:
 *   round 1  each signer i posts D_i = d_i·H and E_i = e_i·H, its nonces drawn
 *            with nonce_generate of RFC 9591, section 4.1 (H3 over 32 fresh
 *            bytes and its share); the binding
 *            factors are those of RFC 9591, section 4.4, with H1, H4 and H5
 *            of FROST(secp256k1, SHA-256) and contextString FROST_CONTEXT:
 *              msg    = TAG || strkey(registry) || be32(auditor_id)
 *              prefix = K || H4(msg) || H5(be256(a) || D_a || E_a || be256(b) || D_b || E_b)   (a < b)
 *              rho_i  = H1(prefix || be256(i)), hash_to_field with expand_message_xmd SHA-256, L = 48
 *            R = sum_i (D_i + rho_i·E_i)
 *   round 2  s_i = d_i + rho_i·e_i + lambda_i·c·k_i mod n,  s = s_a + s_b mod n.
 * A partial is checked as s_i·H == D_i + rho_i·E_i + c·lambda_i·K_i. Nonces are
 * used once: popRespond refuses a nonce pair it already answered with.
 *
 * The builds pinned as warrant-phase3 and warrant-phase4 used 128-bit binding
 * factors instead ("v1", PopSessionContext.binding):
 *   rho_i = challenge(POP_BINDING_DOMAIN, ctx_i, [K, D_a, E_a, D_b, E_b])
 *   ctx_i = instance || be32(epoch) || be32(session) || strkey(registry)
 *           || be32(auditor_id) || be32(i) || be32(a) || be32(b)
 * Guardians of those instances still sign with them (deployments/warrant-wasm.json
 * says which build uses which).
 */

import { randomBytes } from "node:crypto";

import { hash_to_field } from "@noble/curves/abstract/hash-to-curve";
import { sha256 } from "@noble/hashes/sha2";

import { H, IDENTITY, N, ScalarField, bytesToBigInt, modN, mul, pointToBytes, scalarToBytes, type Point } from "./group.js";
import { POP_BINDING_DOMAIN, challenge, isUsablePoint } from "./proofs.js";

/** The #983 registry's challenge tag. */
export const KEY_POSSESSION_TAG = "openzeppelin/confidential-token/v1:auditor-key-possession";

/** RFC 9591 contextString of this adaptation of FROST(secp256k1, SHA-256) to Grumpkin. */
export const FROST_CONTEXT = "WARRANT-FROST-grumpkin-SHA256-v1";

/**
 * Which binding factors an instance's build uses: "rfc9591" (RFC 9591, section
 * 4.4, full size; the current build) or "v1" (128 bits; the warrant-phase3 and
 * warrant-phase4 builds).
 */
export type PopBinding = "rfc9591" | "v1";

/** What every signer of a session agrees on. */
export interface PopSessionContext {
  /** network id (32) || strkey of the Warrant contract (56 ASCII): the contract's instance context. */
  instance: Uint8Array;
  epoch: number;
  session: number;
  /** Strkey (C...) of the registry. */
  registry: string;
  auditorId: number;
  /** The group key K. */
  key: Point;
  /** The binding factors of the instance's build; RFC 9591 when absent. */
  binding?: PopBinding;
}

export interface PopCommitment {
  guardian: number;
  D: Point;
  E: Point;
}

/** A signer's secret nonces for one session, and their commitments. Use once. */
export interface PopNonces {
  d: bigint;
  e: bigint;
  D: Point;
  E: Point;
  /** Set by popRespond; a used pair is refused. */
  used: boolean;
}

function be32(n: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, n, false);
  return out;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

const ascii = (s: string): Uint8Array => new TextEncoder().encode(s);

function strkeyBytes(s: string): Uint8Array {
  if (!/^[GC][A-Z2-7]{55}$/.test(s)) throw new Error(`not a strkey: ${s}`);
  return ascii(s);
}

/** `n` fresh random bytes. */
export type ByteSource = (n: number) => Uint8Array;

/**
 * nonce_generate of RFC 9591, section 4.1: H3(random || SerializeScalar(secret)),
 * where H3(m) = hash_to_field(m, 1) of RFC 9380 (section 5.2) with
 * expand_message_xmd SHA-256, DST = context || "nonce", modulus `order` and
 * k = 128, as in FROST(secp256k1, SHA-256) (section 6.5). `random` is 32
 * fresh bytes; scalars serialize as 32 bytes big-endian. Mixing the secret in
 * hedges against a weak random generator.
 */
export function frostNonceGenerate(context: string, secret: bigint, random: Uint8Array, order: bigint): bigint {
  if (random.length !== 32) throw new Error(`nonce_generate takes 32 fresh random bytes, got ${random.length}`);
  if (secret <= 0n || secret >= order) throw new Error("nonce_generate: the secret must be a nonzero scalar below the group order");
  const secretEnc = Uint8Array.from(Buffer.from(secret.toString(16).padStart(64, "0"), "hex"));
  return hash_to_field(concat([random, secretEnc]), 1, { DST: `${context}nonce`, p: order, m: 1, k: 128, expand: "xmd", hash: sha256 })[0]![0]!;
}

/**
 * A signer's nonces for one session, drawn as RFC 9591 commits (section 5.1):
 * the hiding nonce d, then the binding nonce e, each nonce_generate(share)
 * (section 4.1), so a weak generator alone neither repeats nor exposes them.
 * `random` gives the fresh bytes: the system's CSPRNG; fixed bytes only in tests.
 */
export function popNonces(share: bigint, random: ByteSource = randomBytes): PopNonces {
  if (share <= 0n || share >= N) throw new Error("popNonces: the share must be a nonzero scalar below the group order");
  const d = frostNonceGenerate(FROST_CONTEXT, share, random(32), N);
  const e = frostNonceGenerate(FROST_CONTEXT, share, random(32), N);
  if (d === 0n || e === 0n) throw new Error("nonce_generate gave 0; draw again");
  return popNoncesFromScalars(d, e);
}

/** Nonces given as scalars: for deterministic test vectors only. A signer uses popNonces. */
export function popNoncesFromScalars(d: bigint, e: bigint): PopNonces {
  return { d, e, D: mul(d, H), E: mul(e, H), used: false };
}

/** The two commitments of a session, sorted by guardian index; exactly two distinct signers. */
export function signerSet(commitments: readonly PopCommitment[]): [PopCommitment, PopCommitment] {
  if (commitments.length !== 2) throw new Error(`a proof-of-possession session has exactly 2 signers, got ${commitments.length}`);
  const [x, y] = commitments as [PopCommitment, PopCommitment];
  if (x.guardian === y.guardian) throw new Error("the two signers must differ");
  return x.guardian < y.guardian ? [x, y] : [y, x];
}

/** One entry of RFC 9591's commitment list (section 4.3), already serialized. */
export interface FrostListEntry {
  identifier: number;
  hiding: Uint8Array;
  binding: Uint8Array;
}

/** G.SerializeScalar of an identifier: 32 bytes, big-endian. */
function be256(i: number): Uint8Array {
  const out = new Uint8Array(32);
  new DataView(out.buffer).setUint32(28, i, false);
  return out;
}

const taggedHash = (context: string, tag: string, m: Uint8Array) => sha256(concat([ascii(context), ascii(tag), m]));

/**
 * The binding_factor_input of each participant (RFC 9591, section 4.4) for a
 * ciphersuite with H4 and H5 = SHA-256(contextString || "msg" / "com" || m),
 * as FROST(secp256k1, SHA-256): SerializeElement(K) || H4(msg) ||
 * H5(encode_group_commitment_list) || SerializeScalar(i).
 */
export function frostBindingFactorInputs(context: string, key: Uint8Array, msg: Uint8Array, list: readonly FrostListEntry[]): Uint8Array[] {
  const encoded = concat(list.flatMap((e) => [be256(e.identifier), e.hiding, e.binding]));
  const prefix = concat([key, taggedHash(context, "msg", msg), taggedHash(context, "com", encoded)]);
  return list.map((e) => concat([prefix, be256(e.identifier)]));
}

/**
 * compute_binding_factors of RFC 9591, section 4.4, with H1 = hash_to_field
 * (RFC 9380, section 5.2) over expand_message_xmd SHA-256, DST = context ||
 * "rho", modulus `order` and k = 128 (L = 48 for 254- to 256-bit orders).
 */
export function frostBindingFactors(context: string, key: Uint8Array, msg: Uint8Array, list: readonly FrostListEntry[], order: bigint): bigint[] {
  const dst = `${context}rho`;
  return frostBindingFactorInputs(context, key, msg, list).map((input) => hash_to_field(input, 1, { DST: dst, p: order, m: 1, k: 128, expand: "xmd", hash: sha256 })[0]![0]!);
}

/** The message the registry's challenge signs besides K and R: TAG || strkey(registry) || be32(auditor_id). */
export function signedMessage(registry: string, auditorId: number): Uint8Array {
  return concat([ascii(KEY_POSSESSION_TAG), strkeyBytes(registry), be32(auditorId)]);
}

/** v1 (warrant-phase3, warrant-phase4): rho_i, 128 bits. */
function bindingFactorV1(ctx: PopSessionContext, i: number, set: readonly [PopCommitment, PopCommitment]): bigint {
  const [a, b] = set;
  const t = concat([ctx.instance, be32(ctx.epoch), be32(ctx.session), strkeyBytes(ctx.registry), be32(ctx.auditorId), be32(i), be32(a.guardian), be32(b.guardian)]);
  return challenge(POP_BINDING_DOMAIN, t, [ctx.key, a.D, a.E, b.D, b.E]);
}

/** [rho_a, rho_b] for the signer set (a < b), with the binding factors of ctx.binding. */
export function bindingFactors(ctx: PopSessionContext, set: readonly [PopCommitment, PopCommitment]): [bigint, bigint] {
  const binding = ctx.binding ?? "rfc9591";
  if (binding === "v1") return [bindingFactorV1(ctx, set[0].guardian, set), bindingFactorV1(ctx, set[1].guardian, set)];
  if (binding !== "rfc9591") throw new Error(`unknown binding factors: ${String(binding)}`);
  const list = set.map((c) => ({ identifier: c.guardian, hiding: pointToBytes(c.D), binding: pointToBytes(c.E) }));
  const [ra, rb] = frostBindingFactors(FROST_CONTEXT, pointToBytes(ctx.key), signedMessage(ctx.registry, ctx.auditorId), list, N);
  return [ra!, rb!];
}

/** rho_i of signer i in the set. */
export function bindingFactor(ctx: PopSessionContext, i: number, set: readonly [PopCommitment, PopCommitment]): bigint {
  const x = set.findIndex((c) => c.guardian === i);
  if (x < 0) throw new Error(`guardian ${i} is not a signer of this session`);
  return bindingFactors(ctx, set)[x]!;
}

/** R = sum_i (D_i + rho_i·E_i). */
export function groupCommitment(ctx: PopSessionContext, set: readonly [PopCommitment, PopCommitment]): Point {
  const rhos = bindingFactors(ctx, set);
  let r: Point = IDENTITY;
  set.forEach((c, x) => {
    r = r.add(c.D).add(mul(rhos[x]!, c.E));
  });
  return r;
}

/** The #983 registry's 32-byte challenge for K and R. */
export function possessionChallenge(registry: string, auditorId: number, key: Point, r: Point): Uint8Array {
  return sha256(concat([signedMessage(registry, auditorId), pointToBytes(key), pointToBytes(r)]));
}

/** lambda_i = j / (j - i) mod n for the signer set {i, j}. */
export function lagrangePair(i: number, j: number): bigint {
  if (i === j) throw new Error("two distinct signers");
  return modN(BigInt(j) * ScalarField.inv(modN(BigInt(j - i))));
}

const other = (set: readonly [PopCommitment, PopCommitment], i: number): number => {
  const o = set.find((c) => c.guardian !== i);
  if (!o || !set.some((c) => c.guardian === i)) throw new Error(`guardian ${i} is not a signer of this session`);
  return o.guardian;
};

/**
 * Round 2 for signer i: s_i = d + rho_i·e + lambda_i·c·k_i mod n. Refuses a
 * nonce pair already used, and nonces whose commitments are not i's in the set.
 */
export function popRespond(ctx: PopSessionContext, i: number, share: bigint, nonces: PopNonces, set: readonly [PopCommitment, PopCommitment]): bigint {
  if (nonces.used) throw new Error("these nonces were already used: a second response with them would reveal the share");
  const mine = set.find((c) => c.guardian === i);
  if (!mine || !mine.D.equals(nonces.D) || !mine.E.equals(nonces.E)) throw new Error(`the session's commitments for guardian ${i} are not these nonces`);
  const r = groupCommitment(ctx, set);
  const c = bytesToBigInt(possessionChallenge(ctx.registry, ctx.auditorId, ctx.key, r));
  const rho = bindingFactor(ctx, i, set);
  nonces.used = true;
  return modN(nonces.d + rho * nonces.e + lagrangePair(i, other(set, i)) * c * share);
}

/** s_i·H == D_i + rho_i·E_i + c·lambda_i·K_i. Never throws on bad input. */
export function verifyPopPartial(ctx: PopSessionContext, i: number, s: bigint, Ki: Point, set: readonly [PopCommitment, PopCommitment]): boolean {
  try {
    if (s < 0n || s >= N || !isUsablePoint(Ki)) return false;
    const mine = set.find((c) => c.guardian === i)!;
    const r = groupCommitment(ctx, set);
    const c = bytesToBigInt(possessionChallenge(ctx.registry, ctx.auditorId, ctx.key, r));
    const want = mine.D.add(mul(bindingFactor(ctx, i, set), mine.E)).add(mul(modN(c * lagrangePair(i, other(set, i))), Ki));
    return mul(s, H).equals(want);
  } catch {
    return false;
  }
}

/** s = sum of the partial responses mod n. */
export function aggregatePop(partials: readonly bigint[]): bigint {
  return partials.reduce((acc, s) => modN(acc + s), 0n);
}

/** The registry's own check: c == SHA-256(... || s·H - c·K) and s < n. */
export function verifyKeyPossession(registry: string, auditorId: number, key: Point, c: Uint8Array, s: bigint): boolean {
  try {
    if (s < 0n || s >= N || c.length !== 32 || !isUsablePoint(key)) return false;
    const r = mul(s, H).subtract(mul(bytesToBigInt(c), key));
    if (r.is0()) return false;
    const want = possessionChallenge(registry, auditorId, key, r);
    return want.every((b, k) => b === c[k]);
  } catch {
    return false;
  }
}

/** 32-byte wire form of a response. */
export const popScalarToBytes = (s: bigint): Uint8Array => scalarToBytes(s);
