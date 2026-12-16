/**
 * The scalar field: integers modulo n, the order of Grumpkin. Grumpkin's
 * coordinates live in BN254's scalar field r, and its group order is BN254's
 * base-field prime p, so the SDK names this field Fp (BN254's F_p). Here it
 * is ScalarField, for its role; Fn is kept as a deprecated alias.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { Fr } from "@warrant/confidential-token-sdk";

import { Fn, H, N, ScalarField, mul } from "../src/group.js";

const BN254_P = 21888242871839275222246405745257275088696311157297823662689037894645226208583n;
const BN254_R = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;

test("ScalarField is arithmetic modulo n, the order of Grumpkin: BN254's base-field prime p, not the coordinate field r", () => {
  assert.equal(ScalarField.ORDER, N);
  assert.equal(N, BN254_P);
  assert.equal(Fr.ORDER, BN254_R, "the SDK's Fr is the coordinate field");
  assert.ok(mul(N - 1n, H).add(H).is0(), "(n - 1)·H + H = O: n is the order of H");
  assert.ok(!mul(2n, H).is0());
  assert.equal(ScalarField.mul(N - 1n, N - 1n), 1n);
});

test("Fn stays as a deprecated alias of ScalarField, so older imports still compile", () => {
  assert.equal(Fn, ScalarField);
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../src/group.ts"), "utf8");
  assert.doesNotMatch(src, /export const Fn = Fp;/);
  assert.match(src, /@deprecated[^\n]*ScalarField/);
});
