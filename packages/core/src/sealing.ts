/**
 * Sealed boxes for guardians and authorities (X25519, HKDF-SHA256,
 * ChaCha20-Poly1305), used for the DKG round-2 shares and for the scope and
 * delivery envelopes that the Warrant contract stores as opaque bytes.
 *
 *   box = ephemeral public key (32) || nonce (12) || ciphertext || tag (16)
 *   key = HKDF-SHA256(ikm = X25519(ephemeral, recipient), salt = eph_pub || recipient_pub, info)
 *   AAD = info
 *
 * `info` binds a box to where it belongs (contract, epoch, dealer, recipient,
 * warrant): a box moved elsewhere does not open.
 *
 * Envelope (one payload, several recipients):
 *   u8(version = 1) || u8(count) || count x box(data key, 92 bytes) || nonce (12) || payload ciphertext || tag (16)
 * The data key is fresh per envelope; slot k is the k-th recipient given to `sealEnvelope`.
 *
 * Every envelope is sealed only to the parties named when it is made; there
 * is no time-locked copy that opens by itself at a date (sunsets, which
 * needed one, were cut from this version).
 */

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

import { x25519 } from "@noble/curves/ed25519";

import { concat } from "./wire.js";

const TAG = 16;
const NONCE = 12;
const BOX_OVERHEAD = 32 + NONCE + TAG;
export const ENVELOPE_VERSION = 1;

export interface X25519Keypair {
  secret: Uint8Array;
  publicKey: Uint8Array;
}

export function x25519Keypair(secret: Uint8Array = x25519.utils.randomPrivateKey()): X25519Keypair {
  return { secret, publicKey: x25519.getPublicKey(secret) };
}

function aead(key: Uint8Array, nonce: Uint8Array, plaintext: Uint8Array, aad: Uint8Array): Uint8Array {
  const c = createCipheriv("chacha20-poly1305", key, nonce, { authTagLength: TAG });
  c.setAAD(aad, { plaintextLength: plaintext.length });
  return concat(c.update(plaintext), c.final(), c.getAuthTag());
}

function unaead(key: Uint8Array, nonce: Uint8Array, sealed: Uint8Array, aad: Uint8Array): Uint8Array {
  if (sealed.length < TAG) throw new Error("sealed data too short");
  const d = createDecipheriv("chacha20-poly1305", key, nonce, { authTagLength: TAG });
  d.setAAD(aad, { plaintextLength: sealed.length - TAG });
  d.setAuthTag(sealed.subarray(sealed.length - TAG));
  return concat(d.update(sealed.subarray(0, sealed.length - TAG)), d.final());
}

function boxKey(shared: Uint8Array, ephPub: Uint8Array, recipientPub: Uint8Array, info: Uint8Array): Uint8Array {
  return new Uint8Array(hkdfSync("sha256", shared, concat(ephPub, recipientPub), info, 32));
}

/**
 * The random values of one box. `sealTo` always draws fresh ones from the OS
 * CSPRNG. Only the vector writer passes fixed ones, through
 * FIXED_RANDOMNESS_FOR_VECTORS_ONLY below. A box sealed twice with the same
 * values reuses its key and nonce.
 */
export interface BoxRandomness {
  /** X25519 secret of the ephemeral key, 32 bytes. */
  ephemeralSecret: Uint8Array;
  /** ChaCha20-Poly1305 nonce, 12 bytes. */
  nonce: Uint8Array;
}

/** The random values of one envelope: its data key, one BoxRandomness per recipient, in slot order, and the payload nonce. */
export interface EnvelopeRandomness {
  dataKey: Uint8Array;
  boxes: readonly BoxRandomness[];
  nonce: Uint8Array;
}

const freshBox = (): BoxRandomness => ({ ephemeralSecret: x25519.utils.randomPrivateKey(), nonce: new Uint8Array(randomBytes(NONCE)) });

function freshEnvelope(count: number): EnvelopeRandomness {
  return { dataKey: new Uint8Array(randomBytes(32)), boxes: Array.from({ length: count }, freshBox), nonce: new Uint8Array(randomBytes(NONCE)) };
}

function sealBox(recipientPub: Uint8Array, plaintext: Uint8Array, info: Uint8Array, rand: BoxRandomness): Uint8Array {
  const eph = x25519Keypair(rand.ephemeralSecret);
  const key = boxKey(x25519.getSharedSecret(eph.secret, recipientPub), eph.publicKey, recipientPub, info);
  return concat(eph.publicKey, rand.nonce, aead(key, rand.nonce, plaintext, info));
}

/** Seal `plaintext` so that only the holder of `recipientPub`'s secret opens it, with a fresh ephemeral key and nonce. */
export function sealTo(recipientPub: Uint8Array, plaintext: Uint8Array, info: Uint8Array): Uint8Array {
  return sealBox(recipientPub, plaintext, info, freshBox());
}

/** Throws if the box was not sealed to this key or with this info. */
export function openSealed(me: X25519Keypair, box: Uint8Array, info: Uint8Array): Uint8Array {
  if (box.length < BOX_OVERHEAD) throw new Error("box too short");
  const ephPub = box.subarray(0, 32);
  const nonce = box.subarray(32, 32 + NONCE);
  const key = boxKey(x25519.getSharedSecret(me.secret, ephPub), ephPub, me.publicKey, info);
  return unaead(key, nonce, box.subarray(32 + NONCE), info);
}

function sealEnvelopeWith(recipients: readonly Uint8Array[], payload: Uint8Array, info: Uint8Array, rand: EnvelopeRandomness): Uint8Array {
  if (recipients.length === 0 || recipients.length > 255) throw new Error("1 to 255 recipients");
  if (rand.boxes.length !== recipients.length) throw new Error("one box randomness per recipient");
  const boxes = recipients.map((r, k) => sealBox(r, rand.dataKey, info, rand.boxes[k]!));
  return concat(Uint8Array.of(ENVELOPE_VERSION, recipients.length), ...boxes, rand.nonce, aead(rand.dataKey, rand.nonce, payload, info));
}

/** One payload for several recipients (at most 255), with a fresh data key, ephemeral keys and nonces. */
export function sealEnvelope(recipients: readonly Uint8Array[], payload: Uint8Array, info: Uint8Array): Uint8Array {
  return sealEnvelopeWith(recipients, payload, info, freshEnvelope(recipients.length));
}

/**
 * FOR TEST VECTORS ONLY: the same boxes and envelopes, byte for byte, from
 * given random values, so that packages/core/test/sep-vectors.ts writes
 * reproducible vectors. Values used twice reuse a key and a nonce. Not
 * exported by @warrant/core (src/index.ts), and test/code-hygiene.test.ts
 * fails if a file outside packages/core/test and packages/core/scripts names it.
 */
export const FIXED_RANDOMNESS_FOR_VECTORS_ONLY = { sealTo: sealBox, sealEnvelope: sealEnvelopeWith } as const;

/** Opens slot `slot` of an envelope with this recipient's key. */
export function openEnvelope(me: X25519Keypair, slot: number, envelope: Uint8Array, info: Uint8Array): Uint8Array {
  if (envelope[0] !== ENVELOPE_VERSION) throw new Error(`unknown envelope version ${envelope[0]}`);
  const count = envelope[1]!;
  if (!Number.isInteger(slot) || slot < 0 || slot >= count) throw new Error(`no slot ${slot} in an envelope of ${count}`);
  const boxLen = BOX_OVERHEAD + 32;
  const at = 2 + slot * boxLen;
  const dataKey = openSealed(me, envelope.subarray(at, at + boxLen), info);
  const body = 2 + count * boxLen;
  return unaead(dataKey, envelope.subarray(body, body + NONCE), envelope.subarray(body + NONCE), info);
}
