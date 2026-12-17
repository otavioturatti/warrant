/**
 * Court order texts (the legal basis of a warrant, the order behind an
 * extension) stay sealed to the guardians until the notice date: on chain and
 * in the public instance file there is only a salted commitment and one
 * sealed box per recipient.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { sha256 } from "@noble/hashes/sha2";

import {
  AUTHORITY_RECIPIENT,
  MAX_ORDER_TEXT,
  decodeOrderText,
  encodeOrderText,
  instanceCtx,
  networkId,
  openOrderText,
  orderBoxInfo,
  orderCommitment,
  publishedOrderMatches,
  sealOrderText,
  sealTo,
  toHex,
  x25519Keypair,
} from "../src/index.js";

const utf8 = (s: string) => new TextEncoder().encode(s);
const INSTANCE = instanceCtx(networkId("Test SDF Network ; September 2015"), "CANLSU7QNENSVI3XRHEHPQOCLBGB4FWZXYX2WMZ2XOTRQHDZ2QLXZMPQ");
const AUTHORITY = "GAYE5AJ7Q5CR2KC2PEW6HV2EONKU4ZYPTX77KGI5FJ7O4GZOABU4I6RL";
const OTHER_AUTHORITY = "GCLQL24F55WG2AUXJEAYY76EQ5DLZTK2OUTHK367DTJL43C66AUOPVBZ";
const TEXT = "Example Court, testnet fiction: order 2026-12-22/1, open transfer d925ba72 of account G...";

function parties() {
  const g = [x25519Keypair(), x25519Keypair(), x25519Keypair()];
  const authority = x25519Keypair();
  const recipients = [...g.map((k, i) => ({ index: i + 1, x25519: k.publicKey })), { index: AUTHORITY_RECIPIENT, x25519: authority.publicKey }];
  return { g, authority, recipients };
}

test("the commitment to an order text is salted: it is not the SHA-256 of the text, and each sealing draws a new salt", () => {
  const { recipients } = parties();
  const a = sealOrderText(TEXT, INSTANCE, AUTHORITY, recipients);
  const b = sealOrderText(TEXT, INSTANCE, AUTHORITY, recipients);
  assert.notEqual(toHex(a.commitment), toHex(sha256(utf8(TEXT))), "a plain hash of a guessable order can be checked against guesses");
  assert.notEqual(toHex(a.salt), toHex(b.salt));
  assert.notEqual(toHex(a.commitment), toHex(b.commitment));
  assert.equal(toHex(a.commitment), toHex(orderCommitment(a.salt, TEXT)));
  assert.ok(publishedOrderMatches(a.commitment, TEXT, a.salt));
  assert.ok(!publishedOrderMatches(a.commitment, `${TEXT}.`, a.salt));
  assert.ok(!publishedOrderMatches(a.commitment, TEXT, b.salt));
});

test("an order text is padded: its sealed size reveals only a 256-byte bucket", () => {
  const salt = new Uint8Array(32).fill(1);
  const short = encodeOrderText(salt, "x");
  const longer = encodeOrderText(salt, "y".repeat(200));
  assert.equal(short.length, longer.length);
  assert.equal(short.length % 256, 0);
  assert.equal(encodeOrderText(salt, "z".repeat(300)).length, 512);
  const back = decodeOrderText(encodeOrderText(salt, "ação, ordem nº 7"));
  assert.equal(back.text, "ação, ordem nº 7");
  assert.equal(toHex(back.salt), toHex(salt));
  assert.throws(() => encodeOrderText(salt, "a".repeat(MAX_ORDER_TEXT + 1)), /at most/);
  assert.throws(() => encodeOrderText(salt, ""), /empty/);
});

test("each guardian opens only its own box, and the authority its own copy", () => {
  const { g, authority, recipients } = parties();
  const s = sealOrderText(TEXT, INSTANCE, AUTHORITY, recipients);
  assert.deepEqual([...s.boxes.keys()].sort(), [0, 1, 2, 3]);
  for (const [i, me] of g.entries()) {
    const own = openOrderText(me, i + 1, s.boxes.get(i + 1), INSTANCE, AUTHORITY, s.commitment);
    assert.deepEqual(own.ok && own.text, TEXT, `guardian ${i + 1} opens its box`);
    for (const j of [1, 2, 3].filter((x) => x !== i + 1)) {
      assert.deepEqual(openOrderText(me, i + 1, s.boxes.get(j), INSTANCE, AUTHORITY, s.commitment), { ok: false, reason: "unopenable" }, `guardian ${i + 1} cannot open the box of guardian ${j}`);
      assert.deepEqual(openOrderText(me, j, s.boxes.get(j), INSTANCE, AUTHORITY, s.commitment), { ok: false, reason: "unopenable" }, `nor by claiming to be guardian ${j}`);
    }
  }
  const mine = openOrderText(authority, AUTHORITY_RECIPIENT, s.boxes.get(AUTHORITY_RECIPIENT), INSTANCE, AUTHORITY, s.commitment);
  assert.ok(mine.ok && toHex(mine.salt) === toHex(s.salt));
  assert.deepEqual(openOrderText(g[0]!, 1, undefined, INSTANCE, AUTHORITY, s.commitment), { ok: false, reason: "missing" });
});

test("a text that starts with a byte order mark (U+FEFF) keeps it: it opens and matches its commitment", () => {
  const { g, recipients } = parties();
  const text = `\uFEFF${TEXT}`;
  const s = sealOrderText(text, INSTANCE, AUTHORITY, recipients);
  const own = openOrderText(g[0]!, 1, s.boxes.get(1), INSTANCE, AUTHORITY, s.commitment);
  assert.ok(own.ok, JSON.stringify(own));
  assert.equal(own.ok && own.text, text);
  assert.ok(publishedOrderMatches(s.commitment, text, s.salt));
});

test("a box tampered with, moved to another authority, or holding a text that does not match the commitment does not pass", () => {
  const { g, recipients } = parties();
  const s = sealOrderText(TEXT, INSTANCE, AUTHORITY, recipients);
  const box = s.boxes.get(1)!;
  const flipped = Uint8Array.from(box);
  flipped[flipped.length - 20]! ^= 1;
  assert.deepEqual(openOrderText(g[0]!, 1, flipped, INSTANCE, AUTHORITY, s.commitment), { ok: false, reason: "unopenable" });
  assert.deepEqual(openOrderText(g[0]!, 1, box, INSTANCE, OTHER_AUTHORITY, s.commitment), { ok: false, reason: "unopenable" }, "the box names its authority");
  const other = sealOrderText("another order", INSTANCE, AUTHORITY, recipients);
  assert.deepEqual(openOrderText(g[0]!, 1, box, INSTANCE, AUTHORITY, other.commitment), { ok: false, reason: "unopenable" }, "the box names its commitment");
  // A box that opens, sealed by someone who knows guardian 1's public key, but with a text that is not the committed one.
  const forged = sealTo(g[0]!.publicKey, encodeOrderText(s.salt, "not the order"), orderBoxInfo(INSTANCE, AUTHORITY, s.commitment, 1));
  assert.deepEqual(openOrderText(g[0]!, 1, forged, INSTANCE, AUTHORITY, s.commitment), { ok: false, reason: "mismatch" });
});
