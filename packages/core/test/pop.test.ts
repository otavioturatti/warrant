/**
 * Threshold proof of possession (FROST style, two rounds) for the #983
 * registry: the rounds, refusal of a wrong partial, refusal of a used nonce,
 * and the shared vectors with contracts/warrant.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  H,
  N,
  aggregatePop,
  bindingFactor,
  bytesToBigInt,
  groupCommitment,
  lagrangePair,
  modN,
  mul,
  pointFromHex,
  popNonces,
  popRespond,
  possessionChallenge,
  signerSet,
  verifyKeyPossession,
  verifyPopPartial,
  type PopCommitment,
  type PopSessionContext,
} from "../src/index.js";
import { dealerSplitTestOnly, seededScalars } from "./helpers.js";
import { VECTOR_REGISTRY, popVectors } from "./pop-vectors.js";

const rng = seededScalars("pop.test");
const instance = new Uint8Array(88).fill(7);

function setup() {
  const k = rng();
  const a1 = rng();
  const share = (i: number) => modN(k + a1 * BigInt(i));
  const K = mul(k, H);
  const ctx = (session = 1): PopSessionContext => ({ instance, epoch: 1, session, registry: VECTOR_REGISTRY, auditorId: 0, key: K });
  return { k, K, share, Ki: (i: number) => mul(share(i), H), ctx };
}

function round1(pair: readonly number[]) {
  const nonces = pair.map(() => popNonces(rng));
  const set = signerSet(pair.map((g, x): PopCommitment => ({ guardian: g, D: nonces[x]!.D, E: nonces[x]!.E })));
  return { nonces, set };
}

test("every signer pair produces a proof the registry's own check accepts, without anyone forming k", () => {
  const s0 = setup();
  for (const pair of [
    [1, 2],
    [1, 3],
    [2, 3],
    [3, 1],
  ]) {
    const ctx = s0.ctx();
    const { nonces, set } = round1(pair);
    const partials = pair.map((g, x) => popRespond(ctx, g, s0.share(g), nonces[x]!, set));
    pair.forEach((g, x) => assert.ok(verifyPopPartial(ctx, g, partials[x]!, s0.Ki(g), set), `partial of ${g}`));
    const s = aggregatePop(partials);
    const R = groupCommitment(ctx, set);
    const c = possessionChallenge(ctx.registry, ctx.auditorId, s0.K, R);
    assert.ok(verifyKeyPossession(ctx.registry, ctx.auditorId, s0.K, c, s), `pair ${pair}`);
    // The same proof a single holder of k would produce with nonce sum(d + rho*e).
    const nonce = set.reduce((acc, x) => {
      const n = nonces[pair.indexOf(x.guardian)]!;
      return modN(acc + n.d + bindingFactor(ctx, x.guardian, set) * n.e);
    }, 0n);
    assert.equal(s, modN(nonce + bytesToBigInt(c) * s0.k));
    // Bound to the registry, the id and the key.
    assert.ok(!verifyKeyPossession("CCZYXO4H2QNSSOHCOZ3PMCNP7HUJ7QAJMSE5PNGSZSFZGNJVCAINVVJC", 0, s0.K, c, s));
    assert.ok(!verifyKeyPossession(ctx.registry, 1, s0.K, c, s));
    assert.ok(!verifyKeyPossession(ctx.registry, 0, s0.K.add(H), c, s));
    assert.ok(!verifyKeyPossession(ctx.registry, 0, s0.K, c, s + N), "s must be canonical");
  }
});

test("round 1: binding factors are per signer, 128 bits, and depend on every commitment, the session and the key", () => {
  const s0 = setup();
  const ctx = s0.ctx();
  const { set } = round1([2, 3]);
  const r2 = bindingFactor(ctx, 2, set);
  const r3 = bindingFactor(ctx, 3, set);
  assert.notEqual(r2, r3);
  assert.ok(r2 < 1n << 128n && r3 < 1n << 128n);
  const moved: [PopCommitment, PopCommitment] = [set[0], { ...set[1], E: set[1].E.add(H) }];
  assert.notEqual(bindingFactor(ctx, 2, moved), r2, "another signer's commitment changes rho");
  assert.notEqual(bindingFactor(s0.ctx(2), 2, set), r2, "another session changes rho");
  assert.notEqual(bindingFactor({ ...ctx, key: ctx.key.add(H) }, 2, set), r2, "another key changes rho");
  assert.ok(groupCommitment(ctx, set).equals(set[0].D.add(mul(r2, set[0].E)).add(set[1].D).add(mul(r3, set[1].E))));
  assert.throws(() => signerSet([set[0]]), /exactly 2/);
  assert.throws(() => signerSet([set[0], set[0]]), /differ/);
  assert.equal(lagrangePair(1, 2), 2n);
  assert.equal(lagrangePair(2, 1), N - 1n);
  assert.equal(modN(lagrangePair(1, 3) + lagrangePair(3, 1)), 1n, "lambda_i + lambda_j = 1 for the constant term");
});

test("round 2: a wrong partial response is detected and pinned on its guardian", () => {
  const s0 = setup();
  const ctx = s0.ctx();
  const { nonces, set } = round1([1, 3]);
  const s1 = popRespond(ctx, 1, s0.share(1), nonces[0]!, set);
  const s3 = popRespond(ctx, 3, s0.share(3), nonces[1]!, set);
  assert.ok(verifyPopPartial(ctx, 1, s1, s0.Ki(1), set));
  assert.ok(!verifyPopPartial(ctx, 3, modN(s3 + 1n), s0.Ki(3), set), "s_3 + 1 is guardian 3's fault");
  assert.ok(!verifyPopPartial(ctx, 3, s3, s0.Ki(1), set), "checked against the signer's own K_i");
  assert.ok(!verifyPopPartial(ctx, 2, s3, s0.Ki(2), set), "a guardian outside the set");
  assert.ok(!verifyPopPartial(ctx, 3, s3 + N, s0.Ki(3), set), "non-canonical");
  // A wrong partial breaks the aggregate.
  const R = groupCommitment(ctx, set);
  const c = possessionChallenge(ctx.registry, ctx.auditorId, s0.K, R);
  assert.ok(!verifyKeyPossession(ctx.registry, 0, s0.K, c, aggregatePop([s1, modN(s3 + 1n)])));
  // With the share of another guardian, the response fails as well.
  const { nonces: n2, set: set2 } = round1([1, 2]);
  const wrongShare = popRespond(ctx, 2, s0.share(3), n2[1]!, set2);
  assert.ok(!verifyPopPartial(ctx, 2, wrongShare, s0.Ki(2), set2));
});

test("a nonce pair answers once: reuse is refused, and so are nonces that are not the signer's commitments", () => {
  const s0 = setup();
  const { nonces, set } = round1([1, 2]);
  popRespond(s0.ctx(), 1, s0.share(1), nonces[0]!, set);
  assert.ok(nonces[0]!.used);
  assert.throws(() => popRespond(s0.ctx(2), 1, s0.share(1), nonces[0]!, set), /already used/);
  assert.throws(() => popRespond(s0.ctx(), 1, s0.share(1), nonces[1]!, set), /not these nonces/, "guardian 2's nonces");
  assert.throws(() => popRespond(s0.ctx(), 3, s0.share(3), popNonces(rng), set), /not these nonces/);
  // Why: two responses with the same nonces and different challenges reveal the share.
  const n = popNonces(rng);
  const c1 = rng();
  const c2 = rng();
  const resp = (c: bigint) => modN(n.d + 5n * n.e + c * s0.share(1));
  assert.equal(modN((resp(c1) - resp(c2)) * mulInv(modN(c1 - c2))), s0.share(1));
});

function mulInv(x: bigint): bigint {
  let [a, b, u] = [x, N, 1n];
  let v = 0n;
  while (b !== 0n) {
    const q = a / b;
    [a, b] = [b, a - q * b];
    [u, v] = [v, u - q * v];
  }
  return modN(u);
}

test("pop-v1 vectors: TypeScript reproduces the committed file (contracts/warrant checks the same file)", () => {
  const committed = JSON.parse(readFileSync(new URL("./vectors/pop-v1.json", import.meta.url), "utf8"));
  assert.deepEqual(popVectors(), committed);
  for (const c of committed.cases) {
    assert.ok(verifyKeyPossession(committed.registry, committed.auditorId, pointFromHex(committed.K), Buffer.from(c.c, "hex"), BigInt(`0x${c.s}`)), `session ${c.session}`);
  }
});

test("helpers: a dealer split of k gives shares whose pairs prove possession of K", () => {
  const secret = rng();
  const shares = dealerSplitTestOnly(secret, 2, 3, rng);
  const K = mul(secret, H);
  const ctx: PopSessionContext = { instance, epoch: 4, session: 9, registry: VECTOR_REGISTRY, auditorId: 2, key: K };
  const { nonces, set } = round1([2, 3]);
  const s = aggregatePop([popRespond(ctx, 2, shares.get(2)!, nonces[0]!, set), popRespond(ctx, 3, shares.get(3)!, nonces[1]!, set)]);
  const c = possessionChallenge(ctx.registry, 2, K, groupCommitment(ctx, set));
  assert.ok(verifyKeyPossession(ctx.registry, 2, K, c, s));
});
