/**
 * Sealed boxes and envelopes always draw fresh randomness in the API every
 * package uses. Fixed randomness exists only for the SEP vectors, under a
 * name @warrant/core does not export (test/code-hygiene.test.ts keeps it
 * inside packages/core/test and packages/core/scripts).
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import * as core from "../src/index.js";
import { openEnvelope, openSealed, sealEnvelope, sealTo, x25519Keypair } from "../src/index.js";

const info = new TextEncoder().encode("warrant/test/sealing");
const fixedBox = { ephemeralSecret: new Uint8Array(32).fill(7), nonce: new Uint8Array(12).fill(9) };

test("sealTo and sealEnvelope draw a fresh key and nonce on every call, even when a caller passes fixed values", () => {
  const me = x25519Keypair();
  const plain = new Uint8Array([1, 2, 3, 4]);
  // A caller that still passes randomness, as the previous signature allowed, gets fresh values anyway.
  const seal = sealTo as unknown as (...a: unknown[]) => Uint8Array;
  const a = seal(me.publicKey, plain, info, fixedBox);
  const b = seal(me.publicKey, plain, info, fixedBox);
  assert.notDeepEqual(a, b, "two boxes of the same plaintext must differ");
  assert.notDeepEqual(a.subarray(32, 44), b.subarray(32, 44), "two boxes must not share a nonce");
  assert.deepEqual(openSealed(me, a, info), plain);
  assert.deepEqual(openSealed(me, b, info), plain);

  const other = x25519Keypair();
  const env = sealEnvelope as unknown as (...a: unknown[]) => Uint8Array;
  const fixedEnvelope = { dataKey: new Uint8Array(32).fill(5), boxes: [fixedBox, fixedBox], nonce: new Uint8Array(12).fill(3) };
  const e1 = env([me.publicKey, other.publicKey], plain, info, fixedEnvelope);
  const e2 = env([me.publicKey, other.publicKey], plain, info, fixedEnvelope);
  assert.notDeepEqual(e1, e2, "two envelopes of the same payload must differ");
  assert.deepEqual(openEnvelope(me, 0, e1, info), plain);
  assert.deepEqual(openEnvelope(other, 1, e2, info), plain);
});

test("@warrant/core exports no way to seal with fixed randomness", () => {
  const names = Object.keys(core);
  assert.ok(names.includes("sealTo") && names.includes("sealEnvelope"));
  for (const n of names) assert.doesNotMatch(n, /fixed|vector|randomness/i, `@warrant/core exports ${n}`);
  assert.equal(sealTo.length, 3);
  assert.equal(sealEnvelope.length, 3);
});
