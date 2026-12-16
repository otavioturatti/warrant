/**
 * Threshold proof of possession (FROST style, two rounds) for the #983
 * registry: the rounds, refusal of a wrong partial, refusal of a used nonce,
 * and the shared vectors with contracts/warrant.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { secp256k1 } from "@noble/curves/secp256k1";
import { sha256 } from "@noble/hashes/sha2";

import {
  FROST_CONTEXT,
  H,
  N,
  aggregatePop,
  bindingFactor,
  bindingFactors,
  bytesToBigInt,
  groupCommitment,
  lagrangePair,
  modN,
  mul,
  pointFromHex,
  popNonces,
  popRespond,
  pointToBytes,
  possessionChallenge,
  frostBindingFactorInputs,
  frostBindingFactors,
  frostNonceGenerate,
  scalarToBytes,
  signedMessage,
  signerSet,
  verifyKeyPossession,
  verifyPopPartial,
  type PopBinding,
  type PopCommitment,
  type PopSessionContext,
} from "../src/index.js";
import { dealerSplitTestOnly, seededScalars } from "./helpers.js";
import { VECTOR_REGISTRY, popVectors } from "./pop-vectors.js";

const rng = seededScalars("pop.test");
/** Fresh bytes for nonce_generate, from the seeded source (tests only). */
const fresh = (n: number): Uint8Array => {
  assert.equal(n, 32, "nonce_generate asks for 32 bytes");
  return scalarToBytes(rng());
};
const instance = new Uint8Array(88).fill(7);

function setup(binding?: PopBinding) {
  const k = rng();
  const a1 = rng();
  const share = (i: number) => modN(k + a1 * BigInt(i));
  const K = mul(k, H);
  const ctx = (session = 1): PopSessionContext => ({ instance, epoch: 1, session, registry: VECTOR_REGISTRY, auditorId: 0, key: K, ...(binding ? { binding } : {}) });
  return { k, K, share, Ki: (i: number) => mul(share(i), H), ctx };
}

function round1(pair: readonly number[], share: (g: number) => bigint = () => rng()) {
  const nonces = pair.map((g) => popNonces(share(g), fresh));
  const set = signerSet(pair.map((g, x): PopCommitment => ({ guardian: g, D: nonces[x]!.D, E: nonces[x]!.E })));
  return { nonces, set };
}

for (const binding of [undefined, "rfc9591", "v1"] as const)
test(`every signer pair produces a proof the registry's own check accepts, without anyone forming k (binding factors: ${binding ?? "default"})`, () => {
  const s0 = setup(binding);
  for (const pair of [
    [1, 2],
    [1, 3],
    [2, 3],
    [3, 1],
  ]) {
    const ctx = s0.ctx();
    const { nonces, set } = round1(pair, s0.share);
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

/** expand_message_xmd with SHA-256 and 48 output bytes, written here from RFC 9380 section 5.3.1. */
function specExpand(msg: Uint8Array, dst: Uint8Array): Uint8Array {
  const dstPrime = new Uint8Array([...dst, dst.length]);
  const b0 = sha256(new Uint8Array([...new Uint8Array(64), ...msg, 0, 48, 0, ...dstPrime]));
  const b1 = sha256(new Uint8Array([...b0, 1, ...dstPrime]));
  const b2 = sha256(new Uint8Array([...b0.map((v, k) => v ^ b1[k]!), 2, ...dstPrime]));
  return new Uint8Array([...b1, ...b2.slice(0, 16)]);
}

const enc = (s: string) => new TextEncoder().encode(s);
const be256 = (i: number) => {
  const out = new Uint8Array(32);
  new DataView(out.buffer).setUint32(28, i, false);
  return out;
};

test("RFC 9591 Appendix E.5, FROST(secp256k1, SHA-256): the same code gives the RFC's binding factor inputs and binding factors", () => {
  const v = JSON.parse(readFileSync(new URL("./vectors/rfc9591-e5.json", import.meta.url), "utf8"));
  const list = v.participants.map((p: { identifier: number; hidingNonceCommitment: string; bindingNonceCommitment: string }) => ({
    identifier: p.identifier,
    hiding: Buffer.from(p.hidingNonceCommitment, "hex"),
    binding: Buffer.from(p.bindingNonceCommitment, "hex"),
  }));
  const key = Buffer.from(v.groupPublicKey, "hex");
  const msg = Buffer.from(v.message, "hex");
  const inputs = frostBindingFactorInputs(v.contextString, key, msg, list);
  const rhos = frostBindingFactors(v.contextString, key, msg, list, BigInt(`0x${v.order}`));
  v.participants.forEach((p: { bindingFactorInput: string; bindingFactor: string }, x: number) => {
    assert.equal(Buffer.from(inputs[x]!).toString("hex"), p.bindingFactorInput);
    assert.equal(rhos[x], BigInt(`0x${p.bindingFactor}`));
  });
});

test("RFC 9591 Appendix E.5, FROST(secp256k1, SHA-256): nonce_generate (section 4.1) gives the RFC's hiding and binding nonces, whose commitments are the RFC's", () => {
  const v = JSON.parse(readFileSync(new URL("./vectors/rfc9591-e5.json", import.meta.url), "utf8"));
  const order = BigInt(`0x${v.order}`);
  const hex = (s: string) => Buffer.from(s, "hex");
  const commit = (x: bigint) => Buffer.from(secp256k1.ProjectivePoint.BASE.multiply(x).toRawBytes(true)).toString("hex");
  for (const p of v.participants) {
    const share = BigInt(`0x${p.participantShare}`);
    const hiding = frostNonceGenerate(v.contextString, share, hex(p.hidingNonceRandomness), order);
    const binding = frostNonceGenerate(v.contextString, share, hex(p.bindingNonceRandomness), order);
    assert.equal(hiding, BigInt(`0x${p.hidingNonce}`), `hiding_nonce of participant ${p.identifier}`);
    assert.equal(binding, BigInt(`0x${p.bindingNonce}`), `binding_nonce of participant ${p.identifier}`);
    assert.equal(commit(hiding), p.hidingNonceCommitment);
    assert.equal(commit(binding), p.bindingNonceCommitment);
  }
  assert.throws(() => frostNonceGenerate(v.contextString, 1n, new Uint8Array(31), order), /32/);
});

test("a signer's nonces follow RFC 9591, sections 4.1 and 5.1: d, then e, each H3(32 fresh bytes || SerializeScalar(share))", () => {
  const share = rng();
  const r = [new Uint8Array(32).fill(0xa1), new Uint8Array(32).fill(0xb2)];
  const asked: number[] = [];
  const n = popNonces(share, (len) => (asked.push(len), r[asked.length - 1]!));
  assert.deepEqual(asked, [32, 32]);
  // H3 rebuilt here from the specification: hash_to_field with DST = contextString || "nonce", reduced mod n.
  const h3 = (rand: Uint8Array) => modN(bytesToBigInt(specExpand(Buffer.concat([rand, scalarToBytes(share)]), enc(`${FROST_CONTEXT}nonce`))));
  assert.equal(n.d, h3(r[0]!));
  assert.equal(n.e, h3(r[1]!));
  assert.ok(n.D.equals(mul(n.d, H)) && n.E.equals(mul(n.e, H)));
  assert.equal(n.used, false);
  // The hedge: a generator stuck on the same bytes still gives two signers different nonces.
  assert.notEqual(popNonces(modN(share + 1n), () => r[0]!).d, n.d);
  // By default the bytes come from the system's generator: two calls never repeat.
  assert.notEqual(popNonces(share).d, popNonces(share).d);
  assert.throws(() => popNonces(0n), /share/);
  assert.throws(() => popNonces(N), /share/);
});

test("round 1 (RFC 9591, the default): binding factors are full-size scalars of section 4.4, per signer, over K, the registry's message and every commitment", () => {
  const s0 = setup();
  const ctx = s0.ctx();
  const { set } = round1([2, 3]);
  const [r2, r3] = bindingFactors(ctx, set);
  assert.equal(bindingFactor(ctx, 2, set), r2);
  assert.equal(bindingFactor(ctx, 3, set), r3);
  assert.notEqual(r2, r3);
  assert.ok(r2 < N && r3 < N);
  assert.ok(r2 >= 1n << 128n || r3 >= 1n << 128n, "not truncated to 128 bits");
  // Rebuilt here from the specification: msg = TAG || registry || be32(id); list = be256(a) || D_a || E_a || be256(b) || D_b || E_b.
  const msg = signedMessage(ctx.registry, ctx.auditorId);
  assert.deepEqual(Buffer.from(msg), Buffer.concat([enc("openzeppelin/confidential-token/v1:auditor-key-possession"), enc(ctx.registry), Buffer.from([0, 0, 0, 0])]));
  const list = Buffer.concat(set.flatMap((c) => [be256(c.guardian), pointToBytes(c.D), pointToBytes(c.E)]));
  const prefix = Buffer.concat([pointToBytes(ctx.key), sha256(Buffer.concat([enc(FROST_CONTEXT), enc("msg"), msg])), sha256(Buffer.concat([enc(FROST_CONTEXT), enc("com"), list]))]);
  set.forEach((c, x) => {
    const uniform = specExpand(Buffer.concat([prefix, be256(c.guardian)]), enc(`${FROST_CONTEXT}rho`));
    assert.equal([r2, r3][x], BigInt(`0x${Buffer.from(uniform).toString("hex")}`) % N, `rho of ${c.guardian}`);
  });
  const moved: [PopCommitment, PopCommitment] = [set[0], { ...set[1], E: set[1].E.add(H) }];
  assert.notEqual(bindingFactor(ctx, 2, moved), r2, "another signer's commitment changes rho");
  assert.notEqual(bindingFactor({ ...ctx, key: ctx.key.add(H) }, 2, set), r2, "another key changes rho");
  assert.notEqual(bindingFactor({ ...ctx, auditorId: 1 }, 2, set), r2, "another auditor id changes rho");
  assert.notEqual(bindingFactor({ ...ctx, registry: "CCZYXO4H2QNSSOHCOZ3PMCNP7HUJ7QAJMSE5PNGSZSFZGNJVCAINVVJC" }, 2, set), r2, "another registry changes rho");
  // Like RFC 9591, the transcript has no session number: fresh nonces make each session's commitments new.
  assert.equal(bindingFactor(s0.ctx(2), 2, set), r2);
  assert.ok(groupCommitment(ctx, set).equals(set[0].D.add(mul(r2, set[0].E)).add(set[1].D).add(mul(r3, set[1].E))));
  assert.throws(() => signerSet([set[0]]), /exactly 2/);
  assert.throws(() => signerSet([set[0], set[0]]), /differ/);
  assert.throws(() => bindingFactor(ctx, 1, set), /not a signer/);
  assert.equal(lagrangePair(1, 2), 2n);
  assert.equal(lagrangePair(2, 1), N - 1n);
  assert.equal(modN(lagrangePair(1, 3) + lagrangePair(3, 1)), 1n, "lambda_i + lambda_j = 1 for the constant term");
});

test("round 1 (v1, the warrant-phase3 and warrant-phase4 builds): binding factors are 128 bits and depend on the session as well", () => {
  const s0 = setup("v1");
  const ctx = s0.ctx();
  const { set } = round1([2, 3]);
  const r2 = bindingFactor(ctx, 2, set);
  const r3 = bindingFactor(ctx, 3, set);
  assert.notEqual(r2, r3);
  assert.ok(r2 < 1n << 128n && r3 < 1n << 128n);
  assert.deepEqual(bindingFactors(ctx, set), [r2, r3]);
  assert.notEqual(r2, bindingFactor({ ...ctx, binding: "rfc9591" }, 2, set), "the two variants differ");
  const moved: [PopCommitment, PopCommitment] = [set[0], { ...set[1], E: set[1].E.add(H) }];
  assert.notEqual(bindingFactor(ctx, 2, moved), r2, "another signer's commitment changes rho");
  assert.notEqual(bindingFactor(s0.ctx(2), 2, set), r2, "another session changes rho");
  assert.notEqual(bindingFactor({ ...ctx, key: ctx.key.add(H) }, 2, set), r2, "another key changes rho");
  assert.throws(() => bindingFactor({ ...ctx, binding: "v2" as PopBinding }, 2, set), /binding factors/);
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
  assert.throws(() => popRespond(s0.ctx(), 3, s0.share(3), popNonces(s0.share(3), fresh), set), /not these nonces/);
  // Why: two responses with the same nonces and different challenges reveal the share.
  const n = popNonces(s0.share(1), fresh);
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

for (const [file, binding] of [
  ["pop-v2.json", "rfc9591"],
  ["pop-v1.json", "v1"],
] as const)
test(`${file} vectors (${binding}): TypeScript reproduces the committed file (contracts/warrant checks the same file)`, () => {
  const committed = JSON.parse(readFileSync(new URL(`./vectors/${file}`, import.meta.url), "utf8"));
  assert.deepEqual(popVectors(binding), committed);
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
