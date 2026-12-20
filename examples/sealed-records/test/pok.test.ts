/**
 * Each record carries a proof that whoever sealed it knew its r (a Schnorr
 * proof of knowledge of log_H R), and the guardians refuse a record whose R
 * repeats another record's, is not a usable point, is H or the group key, or
 * has no valid proof bound to the register id, K and its index.
 *
 * Why: a guardian multiplies by k_i whatever point a record carries. An
 * organization that sealed carefully and deleted every r could later anchor
 * a new version of the register with an extra record R' = R_j + t*H (t its
 * own): a warrant for the extra record gives it S' = k*R', and
 * S' - t*K = k*R_j opens record j, while the trail says the extra record was
 * opened. It cannot prove it knows log_H R' = r_j + t without r_j.
 *
 * Run: npm run test:examples
 */

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";

import { Keypair } from "@stellar/stellar-sdk";
import { H, be32, concat, mul, pointFromBytes, pointToBytes, proofFromBytes, proofToBytes, proveSchnorr, secureScalar, toHex, verifySchnorr, type Point } from "@warrant/core";

import { runDkg, seededScalars } from "../../../packages/core/test/helpers.js";
import { anchorName, checkRecordItem, scopeItemFor, type RegisterView } from "../src/anchor.js";
import { FICTITIOUS_BENEFICIARIES, decodeBeneficiary, encodeBeneficiary } from "../src/beneficiary.js";
import { combinePartialPoints, openRecord, registerDigest, registerFromJson, registerToJson, sealRecord, sealRegister, type SealedRecord, type SealedRegister } from "../src/records.js";
import { MemoryAnchors } from "./helpers.js";

/** The proof's domain and context, written out here so the wire format is pinned by the test. */
const DOMAIN = "WARRANT_RECORD_POK_V1";
const pokCtx = (registerId: Uint8Array, K: Uint8Array, index: number) => concat(registerId, K, be32(index));

const dkg = runDkg({ n: 3, t: 2, ctx: new TextEncoder().encode("sealed-records pok test") }, seededScalars("sealed-records pok"));
const Kb = pointToBytes(dkg.K);
const openingOf = (R: Uint8Array): Point => combinePartialPoints(new Map([2, 3].map((i) => [i, mul(dkg.shares.get(i)!, pointFromBytes(R))]))).S;

const register = (): SealedRegister => sealRegister(dkg.K, FICTITIOUS_BENEFICIARIES.map(encodeBeneficiary));

/** The register anchored by its organization, as a guardian is shown it. */
function shown(reg: SealedRegister): { view: RegisterView; anchorTx: Uint8Array } {
  const organization = Keypair.random().publicKey();
  const anchors = new MemoryAnchors();
  const anchorTx = anchors.add(organization, anchorName(reg.id), registerDigest(reg));
  return { view: { register: reg, organization, anchors }, anchorTx };
}

const review = (reg: SealedRegister, index: number) => {
  const { view, anchorTx } = shown(reg);
  return checkRecordItem(view, scopeItemFor(reg, anchorTx, index));
};

/** A later version of the register: the same id and key, one more record at the end. */
const withExtra = (reg: SealedRegister, rec: SealedRecord): SealedRegister => ({ ...reg, records: [...reg.records, rec] });

test("every sealed record carries a proof that its sealer knows r, bound to the register id, K and its index", () => {
  const reg = register();
  for (const rec of reg.records) {
    const pok = (rec as SealedRecord & { pok?: Uint8Array }).pok;
    assert.ok(pok instanceof Uint8Array && pok.length === 48, `record ${rec.index} has no 48-byte proof (pok: ${String(pok)})`);
    assert.ok(verifySchnorr(DOMAIN, proofFromBytes(pok), pointFromBytes(rec.R), pokCtx(reg.id, reg.K, rec.index)), `record ${rec.index}`);
  }
});

test("the register digest covers each record's proof, and the JSON form keeps it", () => {
  const reg = register();
  const pok = (reg.records[1] as SealedRecord & { pok?: Uint8Array }).pok;
  assert.ok(pok, "record 1 has no proof");
  const changed = Uint8Array.from(pok);
  changed[20] = changed[20]! ^ 1;
  const other: SealedRegister = { ...reg, records: reg.records.map((r) => (r.index === 1 ? { ...r, pok: changed } : r)) };
  assert.notEqual(toHex(registerDigest(other)), toHex(registerDigest(reg)));
  const back = registerFromJson(registerToJson(reg));
  assert.equal(toHex(registerDigest(back)), toHex(registerDigest(reg)));
  const j = registerToJson(reg) as unknown as { records: Record<string, unknown>[] };
  delete j.records[0]!.pok;
  assert.throws(() => registerFromJson(j as never), /proof|pok/);
});

test("an honest register passes the guardians' check for every record", async () => {
  const reg = register();
  for (const i of [0, 1, 2]) {
    const r = await review(reg, i);
    assert.equal(r.ok, true, `record ${i}: ${r.en}`);
  }
});

test("a record whose R is another record's plus t*H, added in a later version of the register, is refused: its sealer cannot prove it knows r", async () => {
  const reg = register();
  const t = secureScalar();
  const R1 = pointFromBytes(reg.records[1]!.R);
  const related = pointToBytes(R1.add(mul(t, H)));
  // The best the organization can do without r_1: reuse record 1's bytes and proof, or make up a proof.
  const extra: SealedRecord = { ...reg.records[1]!, index: 3, R: related };
  const later = withExtra(reg, extra);
  // The attack works when the guardians multiply by the related point: S' - t*K opens record 1.
  const S1 = openingOf(related).subtract(mul(t, dkg.K));
  assert.deepEqual(decodeBeneficiary(openRecord(S1, reg, 1)), FICTITIOUS_BENEFICIARIES[1]);
  const r = await review(later, 3);
  assert.equal(r.ok, false, `the related record passed: ${r.en}`);
  assert.match(r.en, /proof/);
  const made = withExtra(reg, { ...extra, pok: new Uint8Array(randomBytes(48)) } as SealedRecord);
  const r2 = await review(made, 3);
  assert.equal(r2.ok, false, `a made-up proof passed: ${r2.en}`);
});

test("a record that repeats another record's R is refused", async () => {
  const reg = register();
  const later = withExtra(reg, { ...reg.records[2]!, index: 3 });
  const r = await review(later, 3);
  assert.equal(r.ok, false, `the repeated R passed: ${r.en}`);
  assert.match(r.en, /repeats the R of record 2/);
  // Also when the copy is named instead of the first one.
  const r2 = await review(later, 2);
  assert.equal(r2.ok, false, `record 2 with its R repeated passed: ${r2.en}`);
});

test("a record whose R is the identity, H or the group key is refused, even with a valid proof", async () => {
  const reg = register();
  const payload = encodeBeneficiary(FICTITIOUS_BENEFICIARIES[0]!);
  // r = 1: R = H, and the sealer knows r, so it can prove it; its opening point S = K is public.
  const atH = sealRecord(dkg.K, reg.id, 3, payload, () => 1n);
  assert.equal(toHex(atH.R), toHex(pointToBytes(H)));
  const cases: [string, SealedRecord, RegExp][] = [
    ["H", atH, /is H/],
    ["K", { ...reg.records[0]!, index: 3, R: Kb }, /group key/],
    ["the identity", { ...reg.records[0]!, index: 3, R: new Uint8Array(64) }, /not a usable point/],
  ];
  for (const [name, rec, why] of cases) {
    const r = await review(withExtra(reg, rec), 3);
    assert.equal(r.ok, false, `R = ${name} passed: ${r.en}`);
    assert.match(r.en, why, name);
  }
});

test("a proof made for another index, register, group key or domain does not count", async () => {
  const reg = register();
  const r = secureScalar();
  const payload = encodeBeneficiary(FICTITIOUS_BENEFICIARIES[2]!);
  const rec = sealRecord(dkg.K, reg.id, 3, payload, () => r);
  const R = pointFromBytes(rec.R);
  const otherK = pointToBytes(runDkg({ n: 3, t: 2, ctx: new TextEncoder().encode("another quorum") }, seededScalars("another quorum")).K);
  const proof = (domain: string, ctx: Uint8Array) => proofToBytes(proveSchnorr(domain, r, R, ctx));
  const good = proof(DOMAIN, pokCtx(reg.id, Kb, 3));
  assert.equal((await review(withExtra(reg, { ...rec, pok: good } as SealedRecord), 3)).ok, true, "the right proof must pass");
  const wrong: [string, Uint8Array][] = [
    ["another index", proof(DOMAIN, pokCtx(reg.id, Kb, 0))],
    ["another register id", proof(DOMAIN, pokCtx(new Uint8Array(randomBytes(32)), Kb, 3))],
    ["another group key", proof(DOMAIN, pokCtx(reg.id, otherK, 3))],
    ["the DKG's domain", proof("WARRANT_DKG_POK_V1", pokCtx(reg.id, Kb, 3))],
  ];
  for (const [name, pok] of wrong) {
    const res = await review(withExtra(reg, { ...rec, pok } as SealedRecord), 3);
    assert.equal(res.ok, false, `a proof for ${name} passed: ${res.en}`);
    assert.match(res.en, /proof/, name);
  }
});
