/**
 * The sealed register, without a network: a record sealed to the quorum's
 * group key opens only with two guardians' partials, one record at a time,
 * and a changed record is caught. The guardians' shares come from a 2-of-3
 * DKG run in this process (packages/core/test/helpers.ts).
 *
 * Run: npm run test:examples
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { mul, pointFromBytes, toHex, type Point } from "@warrant/core";

import { runDkg, seededScalars } from "../../../packages/core/test/helpers.js";
import { FICTITIOUS_BENEFICIARIES, RECORD_BYTES, assertFictitious, cpfCheckDigitsValid, decodeBeneficiary, encodeBeneficiary, type Beneficiary } from "../src/beneficiary.js";
import { NotEnoughPartialsError, RecordSealedError, combinePartialPoints, openRecord, registerDigest, sealRecord, sealRegister, type SealedRegister } from "../src/records.js";

const dkg = runDkg({ n: 3, t: 2, ctx: new TextEncoder().encode("sealed-records test") }, seededScalars("sealed-records"));

/** Guardian i's part of the opening of a record: D_i = k_i * R. On the network it arrives encrypted to the authority, with its proof. */
const partial = (i: number, R: Uint8Array): Point => mul(dkg.shares.get(i)!, pointFromBytes(R));

const register = (): SealedRegister => sealRegister(dkg.K, FICTITIOUS_BENEFICIARIES.map(encodeBeneficiary));

const openingPoint = (reg: SealedRegister, index: number, guardians: number[]): Point =>
  combinePartialPoints(new Map(guardians.map((i) => [i, partial(i, reg.records[index]!.R)]))).S;

test("a record sealed to the group key opens with the partials of any two of the three guardians", () => {
  const reg = register();
  for (const pair of [
    [1, 2],
    [1, 3],
    [2, 3],
  ]) {
    const { S, used } = combinePartialPoints(new Map(pair.map((i) => [i, partial(i, reg.records[1]!.R)])));
    assert.deepEqual(used, pair);
    assert.deepEqual(decodeBeneficiary(openRecord(S, reg, 1)), FICTITIOUS_BENEFICIARIES[1]);
  }
});

test("the opening point of one record opens only that record", () => {
  const reg = register();
  const S = openingPoint(reg, 1, [2, 3]);
  assert.doesNotThrow(() => openRecord(S, reg, 1));
  for (const j of [0, 2]) assert.throws(() => openRecord(S, reg, j), RecordSealedError, `record ${j} must stay sealed`);
});

test("one guardian alone cannot open a record", () => {
  const reg = register();
  const R = reg.records[0]!.R;
  assert.throws(() => combinePartialPoints(new Map([[2, partial(2, R)]])), NotEnoughPartialsError);
  assert.throws(() => combinePartialPoints(new Map()), NotEnoughPartialsError);
  // A single partial used as if it were the whole opening point does not open the record.
  for (const i of [1, 2, 3]) assert.throws(() => openRecord(partial(i, R), reg, 0), RecordSealedError);
});

test("a changed record is caught: by its seal, and by the register digest the organization anchors on chain", () => {
  const reg = register();
  const digest = toHex(registerDigest(reg));
  const S = openingPoint(reg, 2, [1, 3]);

  // One byte of the sealed bytes flipped: the seal fails and the digest changes.
  const flippedBytes = Uint8Array.from(reg.records[2]!.sealed);
  flippedBytes[10] = flippedBytes[10]! ^ 1;
  const flipped: SealedRegister = { ...reg, records: reg.records.map((r) => (r.index === 2 ? { ...r, sealed: flippedBytes } : r)) };
  assert.throws(() => openRecord(S, flipped, 2), RecordSealedError);
  assert.notEqual(toHex(registerDigest(flipped)), digest);

  // The record replaced by another one sealed to the same key at the same index:
  // anyone can seal to K, so it would open, but the digest no longer matches the anchor.
  const other: Beneficiary = { ...FICTITIOUS_BENEFICIARIES[2]!, benefit: "a larger benefit (fictitious)" };
  const forged: SealedRegister = { ...reg, records: reg.records.map((r) => (r.index === 2 ? sealRecord(dkg.K, reg.id, 2, encodeBeneficiary(other)) : r)) };
  assert.notEqual(toHex(registerDigest(forged)), digest);

  // A record moved to another index does not open there: the seal binds the index.
  const moved: SealedRegister = { ...reg, records: [reg.records[0]!, { ...reg.records[2]!, index: 1 }, { ...reg.records[1]!, index: 2 }] };
  assert.throws(() => openRecord(S, moved, 1), RecordSealedError);
  assert.notEqual(toHex(registerDigest(moved)), digest);

  // A record sealed to another key does not open with this quorum's point.
  const otherKey = runDkg({ n: 3, t: 2, ctx: new TextEncoder().encode("another quorum") }, seededScalars("another quorum")).K;
  const elsewhere = sealRegister(otherKey, FICTITIOUS_BENEFICIARIES.map(encodeBeneficiary), reg.id);
  assert.throws(() => openRecord(S, elsewhere, 2), RecordSealedError);
});

test("every record is padded to the same size, so the sealed register does not reveal the length of a name or an address", () => {
  const reg = register();
  assert.equal(new Set(reg.records.map((r) => r.sealed.length)).size, 1);
  assert.equal(reg.records[0]!.sealed.length, RECORD_BYTES + 16);
  assert.throws(() => encodeBeneficiary({ ...FICTITIOUS_BENEFICIARIES[0]!, address: "x".repeat(RECORD_BYTES) }), /too long/);
});

test("the demo's beneficiaries are fictitious: marked so, and every CPF fails the check digits", () => {
  assert.equal(FICTITIOUS_BENEFICIARIES.length, 3);
  for (const b of FICTITIOUS_BENEFICIARIES) {
    assert.equal(b.fictitious, true);
    assert.match(b.name, /fictitious/i);
    assert.match(b.cpf, /^\d{3}\.\d{3}\.\d{3}-\d{2}$/);
    assert.equal(cpfCheckDigitsValid(b.cpf), false, `${b.name}: the CPF must fail the check digits`);
    assert.doesNotThrow(() => assertFictitious(b));
  }
});

test("the CPF check tells numbers apart, and a record whose CPF passes it is refused", () => {
  // For one 9-digit base exactly one of the 100 check-digit pairs passes.
  // The passing number stays in memory: it is never printed or written.
  const base = "314159265";
  const passing = Array.from({ length: 100 }, (_, k) => `${base}${String(k).padStart(2, "0")}`).filter(cpfCheckDigitsValid);
  assert.equal(passing.length, 1);
  assert.throws(
    () => assertFictitious({ ...FICTITIOUS_BENEFICIARIES[0]!, cpf: passing[0]! }),
    (e: Error) => /check digits/.test(e.message) && !e.message.includes(passing[0]!),
  );
  assert.equal(cpfCheckDigitsValid("111.111.111-11"), false, "repeated digits are not a CPF");
  assert.equal(cpfCheckDigitsValid("123"), false);
  assert.throws(() => assertFictitious({ ...FICTITIOUS_BENEFICIARIES[0]!, fictitious: false as unknown as true }), /fictitious/);
});
