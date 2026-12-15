import assert from "node:assert/strict";
import { test } from "node:test";

import {
  H,
  N,
  mul,
  proofFromBytes,
  proofToBytes,
  proveDleq,
  provePok,
  secureScalar,
  verifyDleq,
  verifyPok,
} from "../src/index.js";

const ctx = new TextEncoder().encode("proofs.test");

test("dleq: honest proof verifies and survives the 48-byte wire form", () => {
  for (let n = 0; n < 10; n += 1) {
    const x = secureScalar();
    const R = mul(secureScalar(), H);
    const pf = proveDleq(x, H, mul(x, H), R, mul(x, R), ctx);
    assert.equal(verifyDleq(pf, H, mul(x, H), R, mul(x, R), ctx), true);
    assert.deepEqual(proofFromBytes(proofToBytes(pf)), pf);
    assert.ok(pf.c < 1n << 128n);
  }
});

test("dleq: wrong statement, wrong context or tampered proof is refused", () => {
  const x = secureScalar();
  const R = mul(secureScalar(), H);
  const K = mul(x, H);
  const D = mul(x, R);
  const pf = proveDleq(x, H, K, R, D, ctx);
  const otherCtx = new TextEncoder().encode("another warrant");
  assert.equal(verifyDleq(pf, H, K, R, D.add(H), ctx), false, "D_i + H");
  assert.equal(verifyDleq(pf, H, K.add(H), R, D, ctx), false, "other K_i");
  assert.equal(verifyDleq(pf, H, K, R.add(H), D, ctx), false, "other R_e");
  assert.equal(verifyDleq(pf, H, K, R, D, otherCtx), false, "other context");
  assert.equal(verifyDleq({ c: pf.c ^ 1n, z: pf.z }, H, K, R, D, ctx), false, "flipped challenge bit");
  assert.equal(verifyDleq({ c: pf.c, z: (pf.z + 1n) % N }, H, K, R, D, ctx), false, "z + 1");
  assert.equal(verifyDleq({ c: pf.c, z: pf.z + N }, H, K, R, D, ctx), false, "non-canonical z");
  // A partial computed with a different scalar, proven with the right one, still fails.
  const y = secureScalar();
  assert.equal(verifyDleq(proveDleq(x, H, K, R, mul(y, R), ctx), H, K, R, mul(y, R), ctx), false, "D_i from another share");
});

test("pok: honest proof verifies; other key or context does not", () => {
  const x = secureScalar();
  const X = mul(x, H);
  const pf = provePok(x, X, ctx);
  assert.equal(verifyPok(pf, X, ctx), true);
  assert.equal(verifyPok(pf, X.add(H), ctx), false);
  assert.equal(verifyPok(pf, X, new TextEncoder().encode("other")), false);
});
