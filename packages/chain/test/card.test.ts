import assert from "node:assert/strict";
import { test } from "node:test";

import { Keypair } from "@stellar/stellar-sdk";
import { toHex, x25519Keypair } from "@warrant/core";

import { formatCard, parseCard, parseCards, x25519FromText, x25519ToText } from "../src/index.js";

const address = Keypair.random().publicKey();
const box = x25519Keypair();

test("card: the printed block has the three lines the guides show", () => {
  const text = formatCard({ address, x25519: box.publicKey, label: "Ana" });
  const lines = text.split("\n");
  assert.equal(lines[0], "guardian card");
  assert.equal(lines[1], `  stellar: ${address}`);
  assert.equal(lines[2], `  x25519:  x25519:${toHex(box.publicKey)}`);
  assert.equal(lines[3], "  label:   Ana");
});

test("card: parse(format(card)) gives the card back", () => {
  const c = parseCard(formatCard({ address, x25519: box.publicKey, label: "Bia de Souza" }));
  assert.equal(c.address, address);
  assert.deepEqual(c.x25519, box.publicKey);
  assert.equal(c.label, "Bia de Souza");
});

test("card: parsing tolerates chat formatting (bullets, asterisks, CRLF, extra spaces)", () => {
  const text = `*guardian card*\r\n• stellar:   ${address}  \r\n• x25519: x25519:${toHex(box.publicKey).toUpperCase()}\r\n• label: Caio\r\n`;
  const c = parseCard(text);
  assert.equal(c.address, address);
  assert.deepEqual(c.x25519, box.publicKey);
  assert.equal(c.label, "Caio");
});

test("card: a card without label parses with an empty label", () => {
  const c = parseCard(`stellar: ${address}\nx25519: x25519:${toHex(box.publicKey)}`);
  assert.equal(c.label, "");
});

test("card: refuses a bad address, a secret key, or a bad x25519 key", () => {
  assert.throws(() => parseCard(`stellar: GABC\nx25519: x25519:${toHex(box.publicKey)}`), /stellar/);
  assert.throws(() => parseCard(`stellar: ${Keypair.random().secret()}\nx25519: x25519:${toHex(box.publicKey)}`), /stellar/);
  assert.throws(() => parseCard(`stellar: ${address}\nx25519: x25519:abcd`), /x25519/);
  assert.throws(() => parseCard(`stellar: ${address}`), /x25519/);
});

test("card: x25519 text form round-trips and refuses the zero key", () => {
  assert.deepEqual(x25519FromText(x25519ToText(box.publicKey)), box.publicKey);
  assert.throws(() => x25519FromText(`x25519:${"00".repeat(32)}`), /zero/);
});

test("cards: three cards from one text, in order", () => {
  const ks = [0, 1, 2].map(() => ({ address: Keypair.random().publicKey(), x25519: x25519Keypair().publicKey, label: "" }));
  const text = ks.map((k, i) => formatCard({ ...k, label: `g${i + 1}` })).join("\n\n");
  const parsed = parseCards(text);
  assert.equal(parsed.length, 3);
  assert.deepEqual(
    parsed.map((p) => p.address),
    ks.map((k) => k.address),
  );
  assert.deepEqual(
    parsed.map((p) => p.label),
    ["g1", "g2", "g3"],
  );
});
