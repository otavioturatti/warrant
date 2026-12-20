/**
 * The TypeScript encodings match the contract's (vectors written by
 * `cargo test write_contract_vectors -- --ignored` in contracts/warrant), and
 * the sealed boxes and envelopes open only where they belong.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  AUTHORITY_POP_DOMAIN,
  POK_DOMAIN,
  authorityCtx,
  bundleHash,
  reshareCardsHash,
  decodeBundle,
  decodeScope,
  deliveryCtx,
  dkgCtx,
  encodeBundle,
  encodeScope,
  fromHex,
  instanceCtx,
  networkId,
  scopeEnvelopeInfo,
  openEnvelope,
  openSealed,
  pointFromHex,
  proofFromBytes,
  proveSchnorr,
  scopeHash,
  sealEnvelope,
  sealTo,
  secureScalar,
  toHex,
  verifySchnorr,
  x25519Keypair,
  H,
  mul,
  be32,
  concat,
  type DeliveryItem,
  type ScopeItem,
} from "../src/index.js";

const V = JSON.parse(readFileSync(new URL("./vectors/contract-v1.json", import.meta.url), "utf8"));

const scopeItem = (j: { txHash: string; eventIndex: number; rE: string }): ScopeItem => ({
  event: { txHash: fromHex(j.txHash), eventIndex: j.eventIndex },
  rE: fromHex(j.rE),
});

const deliveryItem = (j: { txHash: string; eventIndex: number; rE: string; U: string; V: string; proof: string }): DeliveryItem => ({
  ...scopeItem(j),
  u: fromHex(j.U),
  v: fromHex(j.V),
  proof: fromHex(j.proof),
});

test("contract_contexts_match_rust", () => {
  const instance = instanceCtx(fromHex(V.networkId), V.contract);
  assert.equal(toHex(instance), V.instanceCtx);
  assert.equal(toHex(concat(dkgCtx(instance, V.pok.epoch), be32(V.pok.dealer))), V.pok.ctx);
  assert.equal(toHex(authorityCtx(instance, V.authority.address)), V.authority.ctx);
  const d = V.delivery;
  assert.equal(toHex(deliveryCtx(instance, d.warrant, { txHash: fromHex(d.event.txHash), eventIndex: d.event.eventIndex }, fromHex(d.rE))), d.ctx);
  assert.equal(toHex(networkId("Test SDF Network ; September 2015")), "cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd472");
});

test("scope_hash_vectors", () => {
  assert.equal(toHex(scopeHash(V.scope.items.map(scopeItem), fromHex(V.scope.salt))), V.scope.hash);
  assert.notEqual(toHex(scopeHash([...V.scope.items].reverse().map(scopeItem), fromHex(V.scope.salt))), V.scope.hash);
});

test("bundle_hash_vectors", () => {
  const items = V.bundle.items.map(deliveryItem);
  assert.equal(toHex(bundleHash(V.bundle.warrant, V.bundle.guardian, items)), V.bundle.hash);
  assert.notEqual(toHex(bundleHash(V.bundle.warrant, V.bundle.guardian + 1, items)), V.bundle.hash);
});

test("rust_proofs_verify_in_typescript", () => {
  const instance = instanceCtx(fromHex(V.networkId), V.contract);
  const pokCtx = concat(dkgCtx(instance, V.pok.epoch), be32(V.pok.dealer));
  assert.ok(verifySchnorr(POK_DOMAIN, proofFromBytes(fromHex(V.pok.proof)), pointFromHex(V.pok.A0), pokCtx));
  const popCtx = authorityCtx(instance, V.authority.address);
  const pop = proofFromBytes(fromHex(V.authority.proof));
  assert.ok(verifySchnorr(AUTHORITY_POP_DOMAIN, pop, pointFromHex(V.authority.A), popCtx));
  assert.ok(!verifySchnorr(POK_DOMAIN, pop, pointFromHex(V.authority.A), popCtx), "domains are separated");
  const a = secureScalar();
  const A = mul(a, H);
  const mine = proveSchnorr(AUTHORITY_POP_DOMAIN, a, A, popCtx);
  assert.ok(verifySchnorr(AUTHORITY_POP_DOMAIN, mine, A, popCtx));
  assert.ok(!verifySchnorr(AUTHORITY_POP_DOMAIN, mine, A, authorityCtx(instance, V.contract)));
});

test("payloads_round_trip_with_padding", () => {
  const items = V.scope.items.map(scopeItem);
  const salt = fromHex(V.scope.salt);
  const p = encodeScope(items, salt);
  assert.equal(p.length, 4 + 8 * 100 + 32, "always padded to 8 items");
  const back = decodeScope(p);
  assert.equal(toHex(scopeHash(back.items, back.salt)), V.scope.hash);
  const bundle = V.bundle.items.map(deliveryItem);
  const bp = encodeBundle(bundle);
  assert.equal(bp.length, 4 + 8 * 308);
  assert.equal(toHex(bundleHash(5, 2, decodeBundle(bp))), V.bundle.hash);
  assert.throws(() => encodeScope(Array(9).fill(items[0]), salt));
});

test("sealed_boxes_open_only_for_their_recipient_and_context", () => {
  const alice = x25519Keypair();
  const bob = x25519Keypair();
  const info = new TextEncoder().encode("WARRANT_DKG_SHARE_V1 test");
  const share = new Uint8Array(32).fill(7);
  const box = sealTo(alice.publicKey, share, info);
  assert.equal(box.length, 92, "a 32-byte share seals to 92 bytes");
  assert.deepEqual(openSealed(alice, box, info), share);
  assert.throws(() => openSealed(bob, box, info));
  assert.throws(() => openSealed(alice, box, new TextEncoder().encode("another context")));
  const tampered = box.slice();
  tampered[50]! ^= 1;
  assert.throws(() => openSealed(alice, tampered, info));
});

test("envelopes_open_for_every_listed_recipient_only", () => {
  const rs = [x25519Keypair(), x25519Keypair(), x25519Keypair()];
  const outsider = x25519Keypair();
  const info = new TextEncoder().encode("WARRANT_SCOPE_ENVELOPE_V1 test");
  const payload = encodeScope(V.scope.items.map(scopeItem), fromHex(V.scope.salt));
  const env = sealEnvelope(rs.map((r) => r.publicKey), payload, info);
  rs.forEach((r, k) => assert.deepEqual(openEnvelope(r, k, env, info), payload));
  assert.throws(() => openEnvelope(rs[0]!, 1, env, info));
  assert.throws(() => openEnvelope(outsider, 0, env, info));
  assert.throws(() => openEnvelope(rs[0]!, 3, env, info));
});

test("scopeEnvelopeInfo: the sealed scope is bound to the warrant's authority, legal basis and scope_hash (review C1)", () => {
  const inst = instanceCtx(networkId("Test SDF Network ; September 2015"), "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO");
  const a = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";
  const b = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";
  const legal = new Uint8Array(32).fill(1);
  const sh = new Uint8Array(32).fill(2);
  const info = scopeEnvelopeInfo(inst, a, legal, sh);
  assert.equal(new TextDecoder().decode(info.slice(0, 25)), "WARRANT_SCOPE_ENVELOPE_V2");
  assert.equal(info.length, 25 + 88 + 56 + 32 + 32);
  assert.notDeepEqual(scopeEnvelopeInfo(inst, b, legal, sh), info, "another authority");
  assert.notDeepEqual(scopeEnvelopeInfo(inst, a, new Uint8Array(32).fill(3), sh), info, "another legal basis");
  assert.throws(() => scopeEnvelopeInfo(inst, a, legal, new Uint8Array(31)));
  assert.throws(() => scopeEnvelopeInfo(inst, "not an address", legal, sh));
});

test("reshareCardsHash: what a redistribution vote approves, byte for byte with the contract (verification of Dec 20, N5)", () => {
  const cards = [
    "GAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQDZ7H",
    "GABAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEJXA",
    "GABQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQHGPC",
  ].map((address, k) => ({ address, x25519: new Uint8Array(32).fill(0x11 + k) }));
  // The same vector as contracts/warrant/src/test/reshare.rs (the_cards_hash_is_the_one_packages_core_computes).
  assert.equal(toHex(reshareCardsHash(7, cards)), "106166818cabc97cded7b5b5dfdd2f26c8eb9ac749af70e095fcfa2da7563584");
  // Another id, another order or another key is another hash.
  assert.notEqual(toHex(reshareCardsHash(8, cards)), toHex(reshareCardsHash(7, cards)));
  assert.notEqual(toHex(reshareCardsHash(7, [cards[1]!, cards[0]!, cards[2]!])), toHex(reshareCardsHash(7, cards)));
  assert.throws(() => reshareCardsHash(7, [{ address: "not a strkey", x25519: new Uint8Array(32) }]));
});
