import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { H, N, deal, finalShare, mul, publicPart, secureScalar, verifyDealing, verifyShare, type DkgParams } from "../src/index.js";
import { pairs, reconstructSecretTestOnly, runDkg } from "./helpers.js";

const params: DkgParams = { n: 3, t: 2, ctx: new TextEncoder().encode("dkg.test") };

test("dkg: shares match commitments, K_i = k_i·H, any 2 shares interpolate to the group key", () => {
  for (let run = 0; run < 5; run += 1) {
    const r = runDkg(params, secureScalar);
    for (let i = 1; i <= 3; i += 1) assert.ok(mul(r.shares.get(i)!, H).equals(r.Ki.get(i)!), `K_${i}`);
    for (const [i, j] of pairs(3)) {
      const k = reconstructSecretTestOnly(new Map([[i, r.shares.get(i)!], [j, r.shares.get(j)!]]));
      assert.ok(mul(k, H).equals(r.K), `pair ${i},${j}`);
    }
    // One share alone is not the key.
    for (let i = 1; i <= 3; i += 1) assert.ok(!mul(r.shares.get(i)!, H).equals(r.K));
  }
});

test("dkg: a tampered share or dealing is caught", () => {
  const d = Array.from({ length: 3 }, (_, j) => deal(j + 1, params));
  const pubs = d.map(publicPart);
  const bad = (d[0]!.shares.get(2)! + 1n);
  assert.equal(verifyShare(pubs[0]!, 2, bad), false);
  const received = new Map(d.map((x) => [x.dealer, x.shares.get(2)!] as const));
  received.set(1, bad);
  assert.throws(() => finalShare(2, params, pubs, received), /does not match/);
  // Commitment swapped for another point: the proof of knowledge no longer verifies.
  const forged = { ...pubs[1]!, commitments: [pubs[1]!.commitments[0]!.add(H), pubs[1]!.commitments[1]!] };
  assert.equal(verifyDealing(forged, params), false);
  // A dealing replayed into another DKG instance fails its proof.
  assert.equal(verifyDealing(pubs[0]!, { ...params, ctx: new TextEncoder().encode("other instance") }), false);
});

test("dkg: no production module interpolates or sums the guardians' final shares", () => {
  for (const f of ["dkg.ts", "threshold.ts", "open.ts", "group.ts", "proofs.ts", "serialize.ts", "index.ts"]) {
    const src = readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
    assert.ok(!/reconstruct/i.test(src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")), `${f} mentions reconstruct in code`);
    assert.ok(!src.includes("TestOnly"), `${f} references a test-only helper`);
  }
});

test("finalShareQualified: the share over the dealers left after a disqualification matches K_i over the same dealers", async () => {
  const { finalShareQualified, groupKey, verificationKey } = await import("../src/index.js");
  const params: DkgParams = { n: 3, t: 2, ctx: new Uint8Array(32).fill(9) };
  const ds = [1, 2, 3].map((j) => deal(j, params));
  const qual = [ds[0]!, ds[2]!];
  const received = new Map(qual.map((d) => [d.dealer, d.shares.get(2)!]));
  const k2 = finalShareQualified(2, params, qual.map(publicPart), received);
  assert.ok(mul(k2, H).equals(verificationKey(2, qual.map(publicPart))));
  assert.ok(!groupKey(qual.map(publicPart)).equals(groupKey(ds.map(publicPart))));
  assert.throws(() => finalShareQualified(2, params, [publicPart(ds[0]!)], new Map([[1, ds[0]!.shares.get(2)!]])), /at least 2/);
  assert.throws(() => finalShareQualified(2, params, qual.map(publicPart), new Map([[1, ds[0]!.shares.get(2)!]])), /one share from each/);
  assert.throws(() => finalShareQualified(2, params, [publicPart(ds[0]!), publicPart(ds[0]!)], received), /distinct/);
});

test("dkg: a share of zero that matches the commitments verifies, as the contract's check accepts it (review C2)", () => {
  // f(x) = a0 + a1·x with a0 = -a1: f(1) = 0, and the proof of knowledge of a0 still holds.
  const a1 = secureScalar();
  const a0 = N - a1;
  let k = 0;
  const d = deal(3, params, () => (k++ === 0 ? a0 : k === 2 ? a1 : secureScalar()));
  assert.equal(d.shares.get(1), 0n);
  assert.ok(verifyDealing(publicPart(d), params));
  assert.equal(verifyShare(publicPart(d), 1, 0n), true);
  assert.equal(verifyShare(publicPart(d), 1, N), false, "n is not canonical");
  assert.equal(verifyShare(publicPart(d), 1, -1n), false);
});
