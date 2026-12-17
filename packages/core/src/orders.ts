/**
 * Court order texts: the legal basis of a warrant and the order behind an
 * extension of its notice date. Before the notice date nobody outside the
 * guardians and the authority may read them, or the target would be tipped
 * off. So the chain (legal_basis_hash, order_hash) and the public instance
 * file hold only a salted commitment and one sealed box per recipient:
 *
 *   commitment = SHA-256("WARRANT_ORDER_TEXT_V1" || salt (32) || utf8(text))
 *   payload    = salt (32) || be32(len) || utf8(text) || zeros up to a multiple of 256 bytes
 *   box_r      = sealTo(x25519_r, payload, info_r)                         (sealing.ts)
 *   info_r     = "WARRANT_ORDER_TEXT_BOX_V1" || instance || authority strkey (56 ASCII)
 *                || commitment || be32(r)
 *
 * r is the guardian's index (1, 2, 3), or 0 for the authority's own copy. The
 * salt is fresh for every text, so the commitment cannot be checked against
 * guesses of a formulaic order; the padding leaves only the 256-byte bucket
 * of the text visible. At the notice date the authority publishes the text
 * and the salt, and anyone recomputes the commitment.
 */

import { randomBytes } from "node:crypto";

import { sha256 } from "@noble/hashes/sha2";

import { openSealed, sealTo, type X25519Keypair } from "./sealing.js";
import { be32, concat } from "./wire.js";

export const ORDER_TEXT_TAG = "WARRANT_ORDER_TEXT_V1";
export const ORDER_BOX_TAG = "WARRANT_ORDER_TEXT_BOX_V1";
/** Most bytes of UTF-8 an order text may have. */
export const MAX_ORDER_TEXT = 4096;
const PAD = 256;
/** The recipient number of the authority's own copy (guardians are 1, 2, 3). */
export const AUTHORITY_RECIPIENT = 0;

const utf8 = (s: string) => new TextEncoder().encode(s);
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

function salt32(salt: Uint8Array): Uint8Array {
  if (salt.length !== 32) throw new Error(`salt: expected 32 bytes, got ${salt.length}`);
  return salt;
}

function textBytes(text: string): Uint8Array {
  const b = utf8(text);
  if (b.length === 0) throw new Error("an order text cannot be empty");
  if (b.length > MAX_ORDER_TEXT) throw new Error(`an order text has at most ${MAX_ORDER_TEXT} bytes of UTF-8, this one has ${b.length}`);
  return b;
}

/** The salted commitment that goes on chain as legal_basis_hash or order_hash. */
export function orderCommitment(salt: Uint8Array, text: string): Uint8Array {
  return sha256(concat(utf8(ORDER_TEXT_TAG), salt32(salt), utf8(text)));
}

/** Whether a published text and salt open the commitment on chain. */
export function publishedOrderMatches(commitment: Uint8Array, text: string, salt: Uint8Array): boolean {
  return salt.length === 32 && sameBytes(orderCommitment(salt, text), commitment);
}

/** HKDF info of the box for recipient `recipient` (0 for the authority, 1 to 3 for the guardians). */
export function orderBoxInfo(instance: Uint8Array, authority: string, commitment: Uint8Array, recipient: number): Uint8Array {
  if (!/^G[A-Z2-7]{55}$/.test(authority)) throw new Error(`not a G strkey: ${authority}`);
  if (commitment.length !== 32) throw new Error(`commitment: expected 32 bytes, got ${commitment.length}`);
  return concat(utf8(ORDER_BOX_TAG), instance, utf8(authority), commitment, be32(recipient));
}

export function encodeOrderText(salt: Uint8Array, text: string): Uint8Array {
  const b = textBytes(text);
  const body = concat(salt32(salt), be32(b.length), b);
  const out = new Uint8Array(Math.ceil(body.length / PAD) * PAD);
  out.set(body);
  return out;
}

export function decodeOrderText(payload: Uint8Array): { salt: Uint8Array; text: string } {
  if (payload.length < 36 || payload.length % PAD !== 0) throw new Error("malformed order text");
  const n = new DataView(payload.buffer, payload.byteOffset + 32, 4).getUint32(0, false);
  if (n === 0 || n > MAX_ORDER_TEXT || 36 + n > payload.length || payload.subarray(36 + n).some((x) => x !== 0)) throw new Error("malformed order text");
  return { salt: payload.slice(0, 32), text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(payload.subarray(36, 36 + n)) };
}

export interface OrderRecipient {
  /** 1 to 3 for a guardian, AUTHORITY_RECIPIENT (0) for the authority. */
  index: number;
  x25519: Uint8Array;
}

export interface SealedOrder {
  commitment: Uint8Array;
  /** Stays with the authority until the notice date, inside its own box. */
  salt: Uint8Array;
  /** One box per recipient, by recipient number. */
  boxes: Map<number, Uint8Array>;
}

/** Seals `text` to each recipient under a fresh salt; the commitment is what goes on chain. */
export function sealOrderText(text: string, instance: Uint8Array, authority: string, recipients: readonly OrderRecipient[]): SealedOrder {
  const salt = new Uint8Array(randomBytes(32));
  const payload = encodeOrderText(salt, text);
  const commitment = orderCommitment(salt, text);
  const boxes = new Map<number, Uint8Array>();
  for (const r of recipients) {
    if (boxes.has(r.index)) throw new Error(`recipient ${r.index} given twice`);
    boxes.set(r.index, sealTo(r.x25519, payload, orderBoxInfo(instance, authority, commitment, r.index)));
  }
  return { commitment, salt, boxes };
}

/**
 * Opens this recipient's box. `missing`: there is no box for it; `unopenable`:
 * the box was not sealed to this key for this authority, commitment and
 * recipient, or it was altered; `mismatch`: it opens, but its text and salt
 * do not give the commitment on chain.
 */
export type OpenedOrder = { ok: true; text: string; salt: Uint8Array } | { ok: false; reason: "missing" | "unopenable" | "mismatch" };

export function openOrderText(me: X25519Keypair, recipient: number, box: Uint8Array | undefined, instance: Uint8Array, authority: string, commitment: Uint8Array): OpenedOrder {
  if (!box || box.length === 0) return { ok: false, reason: "missing" };
  let opened: { salt: Uint8Array; text: string };
  try {
    opened = decodeOrderText(openSealed(me, box, orderBoxInfo(instance, authority, commitment, recipient)));
  } catch {
    return { ok: false, reason: "unopenable" };
  }
  return publishedOrderMatches(commitment, opened.text, opened.salt) ? { ok: true, ...opened } : { ok: false, reason: "mismatch" };
}
