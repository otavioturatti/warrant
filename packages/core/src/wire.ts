/**
 * Byte encodings of the Warrant contract, identical to
 * contracts/warrant/src/proofs.rs (see contracts/warrant/INTERFACE.md).
 *
 *   instance  = networkId (32, SHA-256 of the passphrase) || contract strkey (56 ASCII)
 *   dkg ctx   = instance || be32(epoch)            (DkgParams.ctx; `deal` appends be32(dealer))
 *   authority = instance || authority strkey (56 ASCII)
 *   reshare   = instance || be32(redistribution id) || be32(new generation) || be32(new index)
 *               || new guardian strkey (56 ASCII)   (proof of possession of the new share)
 *   delivery  = instance || be32(warrant) || tx_hash || be32(event_index) || R_e
 *               (`deliverPartial` and `verifyDelivery` append be32(guardian))
 *   scope_hash  = SHA-256("WARRANT_SCOPE_V1" || salt || be32(n) || n x (tx_hash || be32(idx) || R_e))
 *   bundle_hash = SHA-256("WARRANT_BUNDLE_V1" || be32(warrant) || be32(guardian) || be32(n)
 *                         || n x (tx_hash || be32(idx) || R_e || U || V || proof))
 *   scope envelope info = "WARRANT_SCOPE_ENVELOPE_V2" || instance || authority strkey (56 ASCII)
 *                         || legal_basis_hash || scope_hash  (off chain: the sealed scope is bound to
 *                         the warrant that carries it, so another account cannot reuse it)
 */

import { sha256 } from "@noble/hashes/sha2";

export interface EventRef {
  /** 32-byte transaction hash. */
  txHash: Uint8Array;
  /** Index of the event among the transaction's contract events. */
  eventIndex: number;
}

export interface ScopeItem {
  event: EventRef;
  /** 64-byte R_e of that event. */
  rE: Uint8Array;
}

export interface DeliveryItem {
  event: EventRef;
  rE: Uint8Array;
  u: Uint8Array;
  v: Uint8Array;
  /** 80-byte delivery proof. */
  proof: Uint8Array;
}

/** Most items a scope or bundle holds (contract constant MAX_ITEMS). */
export const MAX_ITEMS = 8;
export const SCOPE_TAG = "WARRANT_SCOPE_V1";
export const BUNDLE_TAG = "WARRANT_BUNDLE_V1";
export const RESHARE_CARDS_TAG = "WARRANT_RESHARE_CARDS_V1";

const utf8 = (s: string) => new TextEncoder().encode(s);

export function be32(n: number): Uint8Array {
  if (!Number.isInteger(n) || n < 0 || n > 0xffffffff) throw new Error(`not a u32: ${n}`);
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, n, false);
  return out;
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function fixed(b: Uint8Array, len: number, what: string): Uint8Array {
  if (b.length !== len) throw new Error(`${what}: expected ${len} bytes, got ${b.length}`);
  return b;
}

function strkey(address: string): Uint8Array {
  if (!/^[GC][A-Z2-7]{55}$/.test(address)) throw new Error(`not a G or C strkey: ${address}`);
  return utf8(address);
}

/** SHA-256 of the network passphrase: what `env.ledger().network_id()` returns on chain. */
export function networkId(passphrase: string): Uint8Array {
  return sha256(utf8(passphrase));
}

export function instanceCtx(netId: Uint8Array, contractId: string): Uint8Array {
  return concat(fixed(netId, 32, "network id"), strkey(contractId));
}

/** `DkgParams.ctx` for an epoch of a Warrant instance. */
export function dkgCtx(instance: Uint8Array, epoch: number): Uint8Array {
  return concat(instance, be32(epoch));
}

export function authorityCtx(instance: Uint8Array, authority: string): Uint8Array {
  return concat(instance, strkey(authority));
}

/** Context of new guardian `index`'s proof of possession of its share of `generation`, made by redistribution `id`. */
export function reshareCtx(instance: Uint8Array, id: number, generation: number, index: number, guardian: string): Uint8Array {
  return concat(instance, be32(id), be32(generation), be32(index), strkey(guardian));
}

/** HKDF info of the sealed scope of a warrant: bound to its authority, its legal basis and its scope_hash. */
export function scopeEnvelopeInfo(instance: Uint8Array, authority: string, legalBasisHash: Uint8Array, scopeHash: Uint8Array): Uint8Array {
  return concat(utf8("WARRANT_SCOPE_ENVELOPE_V2"), instance, strkey(authority), fixed(legalBasisHash, 32, "legal basis hash"), fixed(scopeHash, 32, "scope hash"));
}

/** Context of a delivery proof, before the guardian index is appended. */
export function deliveryCtx(instance: Uint8Array, warrant: number, event: EventRef, rE: Uint8Array): Uint8Array {
  return concat(instance, be32(warrant), fixed(event.txHash, 32, "tx hash"), be32(event.eventIndex), fixed(rE, 64, "R_e"));
}

function scopeItemBytes(it: ScopeItem): Uint8Array {
  return concat(fixed(it.event.txHash, 32, "tx hash"), be32(it.event.eventIndex), fixed(it.rE, 64, "R_e"));
}

function deliveryItemBytes(it: DeliveryItem): Uint8Array {
  return concat(scopeItemBytes(it), fixed(it.u, 64, "U"), fixed(it.v, 64, "V"), fixed(it.proof, 80, "proof"));
}

export function scopeHash(items: readonly ScopeItem[], salt: Uint8Array): Uint8Array {
  return sha256(concat(utf8(SCOPE_TAG), fixed(salt, 32, "salt"), be32(items.length), ...items.map(scopeItemBytes)));
}

export function bundleHash(warrant: number, guardian: number, items: readonly DeliveryItem[]): Uint8Array {
  return sha256(concat(utf8(BUNDLE_TAG), be32(warrant), be32(guardian), be32(items.length), ...items.map(deliveryItemBytes)));
}

/** What a vote for redistribution `id` approves (`vote_reshare`): its cards, in order. Byte-compatible with `reshare_cards_hash` in contracts/warrant/src/proofs.rs. */
export function reshareCardsHash(id: number, cards: readonly { address: string; x25519: Uint8Array }[]): Uint8Array {
  return sha256(concat(utf8(RESHARE_CARDS_TAG), be32(id), be32(cards.length), ...cards.map((c) => concat(strkey(c.address), fixed(c.x25519, 32, "x25519")))));
}

// ---------------------------------------------------------------- sealed payloads
//
// What goes inside the envelopes (sealing.ts). Both are padded to MAX_ITEMS
// slots so the envelope length does not reveal how many events a warrant covers.
//   scope payload  = be32(n) || 8 x 100-byte slots (zeros when empty) || salt (32)
//   bundle payload = be32(n) || 8 x 308-byte slots (zeros when empty)

const SCOPE_SLOT = 100;
const BUNDLE_SLOT = 308;

function padded(n: number, slot: number, items: Uint8Array[]): Uint8Array {
  if (n > MAX_ITEMS) throw new Error(`more than ${MAX_ITEMS} items`);
  const body = new Uint8Array(MAX_ITEMS * slot);
  items.forEach((b, i) => body.set(b, i * slot));
  return concat(be32(n), body);
}

function slots(payload: Uint8Array, slot: number): Uint8Array[] {
  const n = new DataView(payload.buffer, payload.byteOffset, 4).getUint32(0, false);
  if (n > MAX_ITEMS || payload.length < 4 + MAX_ITEMS * slot) throw new Error("malformed payload");
  return Array.from({ length: n }, (_, i) => payload.subarray(4 + i * slot, 4 + (i + 1) * slot));
}

function eventAt(b: Uint8Array): EventRef {
  return { txHash: b.slice(0, 32), eventIndex: new DataView(b.buffer, b.byteOffset + 32, 4).getUint32(0, false) };
}

export function encodeScope(items: readonly ScopeItem[], salt: Uint8Array): Uint8Array {
  return concat(padded(items.length, SCOPE_SLOT, items.map(scopeItemBytes)), fixed(salt, 32, "salt"));
}

export function decodeScope(payload: Uint8Array): { items: ScopeItem[]; salt: Uint8Array } {
  const items = slots(payload, SCOPE_SLOT).map((b) => ({ event: eventAt(b), rE: b.slice(36, 100) }));
  const off = 4 + MAX_ITEMS * SCOPE_SLOT;
  return { items, salt: fixed(payload.slice(off, off + 32), 32, "salt") };
}

export function encodeBundle(items: readonly DeliveryItem[]): Uint8Array {
  return padded(items.length, BUNDLE_SLOT, items.map(deliveryItemBytes));
}

export function decodeBundle(payload: Uint8Array): DeliveryItem[] {
  return slots(payload, BUNDLE_SLOT).map((b) => ({
    event: eventAt(b),
    rE: b.slice(36, 100),
    u: b.slice(100, 164),
    v: b.slice(164, 228),
    proof: b.slice(228, 308),
  }));
}
