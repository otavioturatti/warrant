import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { fromHex, mul, pointFromHex, proofFromBytes, verifyDleq, H, bytesToBigInt } from "../src/index.js";

const v = JSON.parse(readFileSync(new URL("./vectors/dleq-v1.json", import.meta.url), "utf8"));

test("dleq-v1 vectors: TypeScript agrees with the committed file (the Rust contracts check the same file)", () => {
  for (const m of v.mul) assert.ok(mul(bytesToBigInt(fromHex(m.k)), pointFromHex(m.p)).equals(pointFromHex(m.kp)));
  for (const c of v.dleq) {
    let ok: boolean;
    try {
      ok = verifyDleq(proofFromBytes(fromHex(c.proof)), H, pointFromHex(c.Ki), pointFromHex(c.rE), pointFromHex(c.D), fromHex(c.ctx));
    } catch {
      ok = false;
    }
    assert.equal(ok, c.valid, c.name);
  }
});
