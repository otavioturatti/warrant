/**
 * Deterministic vectors for the SEP draft
 * (docs/sep/sep-draft-quorum-auditor-key.md), seed warrant/sep-v1: every byte
 * string the draft specifies, produced by this package from one public seed.
 * Test only. The seed is public, so every secret below is public too, and the
 * file lives in test-vectors/INSECURE; a real guardian never writes its share
 * or its coefficients like this.
 *
 *   npx tsx packages/core/scripts/make-sep-vectors.ts
 */

import { sha256 } from "@noble/hashes/sha2";

import {
  AUTHORITY_POP_DOMAIN,
  DELIVERY_DOMAIN,
  DLEQ_DOMAIN,
  H,
  IDENTITY,
  POK_DOMAIN,
  POP_BINDING_DOMAIN,
  aggregatePop,
  authorityCtx,
  be32,
  bindingFactor,
  bundleHash,
  bytesToBigInt,
  challenge,
  concat,
  deal,
  deliverPartial,
  deliveryCtx,
  deliveryProofToBytes,
  dkgCtx,
  encodeBundle,
  encodeScope,
  eventContext,
  finalShare,
  groupCommitment,
  groupKey,
  instanceCtx,
  lagrangeAtZero,
  modN,
  mul,
  networkId,
  partialDecrypt,
  pointHex,
  pointToBytes,
  popNonces,
  popRespond,
  possessionChallenge,
  proofToBytes,
  proveSchnorr,
  publicPart,
  scalarHex,
  scalarToBytes,
  scopeEnvelopeInfo,
  scopeHash,
  signerSet,
  toHex,
  verificationKey,
  x25519Keypair,
  type DeliveryItem,
  type EventRef,
  type Point,
  type PopCommitment,
  type PopSessionContext,
  type ScopeItem,
  type SigmaProof,
} from "../src/index.js";
import { FIXED_RANDOMNESS_FOR_VECTORS_ONLY as fixed, type BoxRandomness } from "../src/sealing.js";
import { seededScalars } from "./helpers.js";
import { VECTOR_CONTRACT, VECTOR_REGISTRY } from "./pop-vectors.js";

export const SEP_SEED = "warrant/sep-v1";
const PASSPHRASE = "Test SDF Network ; September 2015";
/** A fixed authority address (a contract strkey of the Rust test kit). */
const AUTHORITY = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAARQG5";
/** The testnet token of test-vectors/INSECURE/testnet-quorum-key-id0.json, for the event context. */
const TOKEN = "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO";
const WARRANT = 1;

const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);

/** be32(len(domain)) || domain || be32(len(ctx)) || ctx || points: what challenge() hashes. */
function preimage(domain: string, ctx: Uint8Array, points: readonly Point[]): Uint8Array {
  return concat(be32(utf8(domain).length), utf8(domain), be32(ctx.length), ctx, ...points.map((p) => pointToBytes(p)));
}

function transcript(domain: string, ctx: Uint8Array, points: readonly Point[]) {
  return {
    domain,
    ctx: toHex(ctx),
    points: points.map(pointHex),
    preimage: toHex(preimage(domain, ctx, points)),
    challenge: toHex(scalarToBytes(challenge(domain, ctx, points)).subarray(16)),
  };
}

/** The commitment a verifier recomputes from a Schnorr proof: z·H - c·X. */
const schnorrT = (p: SigmaProof, X: Point): Point => mul(p.z, H).subtract(mul(p.c, X));

export function sepVectors() {
  const rng = seededScalars(SEP_SEED);
  const bytes = (label: string, n: number): Uint8Array => sha256(utf8(`${SEP_SEED}|${label}`)).slice(0, n);
  const boxRand = (label: string): BoxRandomness => ({ ephemeralSecret: bytes(`${label}|ephemeral`, 32), nonce: bytes(`${label}|nonce`, 12) });

  // Instance, epoch and the guardians' X25519 keys.
  const netId = networkId(PASSPHRASE);
  const instance = instanceCtx(netId, VECTOR_CONTRACT);
  const epoch = 1;
  const dkg = dkgCtx(instance, epoch);
  const params = { n: 3, t: 2, ctx: dkg };
  const guardians = [1, 2, 3].map((index) => ({ index, box: x25519Keypair(bytes(`guardian ${index}|x25519`, 32)) }));

  // DKG: each dealer's polynomial, commitments, proof of knowledge and sealed shares.
  const dealings = [1, 2, 3].map((j) => deal(j, params, rng));
  const pubs = dealings.map(publicPart);
  const shareInfo = (j: number, i: number): Uint8Array => concat(utf8("WARRANT_DKG_SHARE_V1"), dkg, be32(j), be32(i));
  const dealers = dealings.map((d) => {
    const f1 = d.shares.get(1)!;
    const f2 = d.shares.get(2)!;
    const a1 = modN(f2 - f1);
    const a0 = modN(f1 - a1);
    const shares = guardians
      .filter((g) => g.index !== d.dealer)
      .map((g) => {
        const rand = boxRand(`share ${d.dealer} to ${g.index}`);
        const info = shareInfo(d.dealer, g.index);
        const share = scalarToBytes(d.shares.get(g.index)!);
        return { to: g.index, shareTestOnly: toHex(share), info: toHex(info), ephemeralSecretTestOnly: toHex(rand.ephemeralSecret), nonce: toHex(rand.nonce), box: toHex(fixed.sealTo(g.box.publicKey, share, info, rand)) };
      });
    return { dealer: d.dealer, coefficientsTestOnly: [scalarHex(a0), scalarHex(a1)], A0: pointHex(d.commitments[0]!), A1: pointHex(d.commitments[1]!), pok: toHex(proofToBytes(d.pok)), shares };
  });
  const finalShares = [1, 2, 3].map((i) => finalShare(i, params, pubs, new Map(dealings.map((d) => [d.dealer, d.shares.get(i)!]))));
  const K = groupKey(pubs);
  const Ks = [1, 2, 3].map((i) => verificationKey(i, pubs));
  const pairs = [
    [1, 2],
    [1, 3],
    [2, 3],
  ];

  // The authority: Grumpkin key with its proof of possession, and its X25519 key.
  const a = rng();
  const A = mul(a, H);
  const authCtx = authorityCtx(instance, AUTHORITY);
  const pop = proveSchnorr(AUTHORITY_POP_DOMAIN, a, A, authCtx, rng);
  const authorityBox = x25519Keypair(bytes("authority|x25519", 32));

  // One transfer event, its partials and their combination.
  const event: EventRef = { txHash: bytes("event 1|tx hash", 32), eventIndex: 1 };
  const rE = mul(rng(), H);
  const partials = finalShares.map((k, n) => ({ index: n + 1, D: mul(k, rE) }));
  const combined = pairs.map((set) => {
    const lambdas = lagrangeAtZero(set);
    const S = set.reduce((acc, i) => acc.add(mul(lambdas.get(i)!, partials[i - 1]!.D)), IDENTITY as Point);
    return { set, S: pointHex(S) };
  });

  // The optional DLEQ form of guardian 1's partial (never published by a guardian; see the draft).
  const eventId = `1000-${toHex(event.txHash)}-0-${event.eventIndex}`;
  const evCtx = eventContext({ networkPassphrase: PASSPHRASE, token: TOKEN, eventId });
  const dleq = partialDecrypt(1, finalShares[0]!, rE, evCtx, rng);
  const dleqCtx = concat(evCtx, be32(1));
  const dleqA1 = mul(dleq.proof.z, H).subtract(mul(dleq.proof.c, Ks[0]!));
  const dleqA2 = mul(dleq.proof.z, rE).subtract(mul(dleq.proof.c, dleq.D));

  // Encrypted deliveries of guardians 1 and 2, the approvers.
  const dCtx = deliveryCtx(instance, WARRANT, event, pointToBytes(rE));
  const deliveries = [1, 2].map((i) => ({ i, d: deliverPartial(i, finalShares[i - 1]!, rE, A, dCtx, rng) }));
  const d1 = deliveries[0]!.d;
  const t1 = mul(d1.proof.z1, H).subtract(mul(d1.proof.c, Ks[0]!));
  const t2 = mul(d1.proof.z2, H).subtract(mul(d1.proof.c, d1.U));
  const t3 = mul(d1.proof.z1, rE).add(mul(d1.proof.z2, A)).subtract(mul(d1.proof.c, d1.V));

  // The sealed scope: two events, a salt, the legal basis hash and the envelope.
  const event2: EventRef = { txHash: bytes("event 2|tx hash", 32), eventIndex: 3 };
  const rE2 = mul(rng(), H);
  const scope: ScopeItem[] = [
    { event, rE: pointToBytes(rE) },
    { event: event2, rE: pointToBytes(rE2) },
  ];
  const salt = bytes("scope|salt", 32);
  const sHash = scopeHash(scope, salt);
  const legalBasisHash = sha256(utf8("Example legal basis: test vectors only."));
  const scopeInfo = scopeEnvelopeInfo(instance, AUTHORITY, legalBasisHash, sHash);
  const scopePayload = encodeScope(scope, salt);
  const scopeReaders = [...guardians.map((g) => g.box.publicKey), authorityBox.publicKey];
  const scopeEnvelope = fixed.sealEnvelope(scopeReaders, scopePayload, scopeInfo, {
    dataKey: bytes("scope envelope|data key", 32),
    boxes: scopeReaders.map((_, k) => boxRand(`scope envelope|slot ${k}`)),
    nonce: bytes("scope envelope|nonce", 12),
  });

  // Guardian 1's bundle: its items for both events, the hash and the envelope.
  const g1Items: DeliveryItem[] = scope.map((it, k) => {
    const d = deliverPartial(1, finalShares[0]!, [rE, rE2][k]!, A, deliveryCtx(instance, WARRANT, it.event, it.rE), rng);
    return { event: it.event, rE: it.rE, u: pointToBytes(d.U), v: pointToBytes(d.V), proof: deliveryProofToBytes(d.proof) };
  });
  const bHash = bundleHash(WARRANT, 1, g1Items);
  const bundleInfo = concat(utf8("WARRANT_BUNDLE_ENVELOPE_V1"), instance, be32(WARRANT), be32(1));
  const bundlePayload = encodeBundle(g1Items);
  const bundleReaders = [authorityBox.publicKey, ...guardians.map((g) => g.box.publicKey)];
  const bundleEnvelope = fixed.sealEnvelope(bundleReaders, bundlePayload, bundleInfo, {
    dataKey: bytes("bundle envelope|data key", 32),
    boxes: bundleReaders.map((_, k) => boxRand(`bundle envelope|slot ${k}`)),
    nonce: bytes("bundle envelope|nonce", 12),
  });

  // Threshold proof of possession of K by guardians 1 and 3, for the #983 registry.
  const auditorId = 0;
  const popCtx: PopSessionContext = { instance, epoch, session: 1, registry: VECTOR_REGISTRY, auditorId, key: K };
  const n1 = popNonces(rng);
  const n3 = popNonces(rng);
  const set = signerSet([
    { guardian: 1, D: n1.D, E: n1.E },
    { guardian: 3, D: n3.D, E: n3.E },
  ] satisfies PopCommitment[]);
  const R = groupCommitment(popCtx, set);
  const c = possessionChallenge(VECTOR_REGISTRY, auditorId, K, R);
  const rho1 = bindingFactor(popCtx, 1, set);
  const rho3 = bindingFactor(popCtx, 3, set);
  const s1 = popRespond(popCtx, 1, finalShares[0]!, n1, set);
  const s3 = popRespond(popCtx, 3, finalShares[2]!, n3, set);
  const bindingCtx = concat(instance, be32(epoch), be32(1), utf8(VECTOR_REGISTRY), be32(auditorId), be32(1), be32(1), be32(3));

  return {
    what: "Deterministic vectors of the SEP draft docs/sep/sep-draft-quorum-auditor-key.md, written by packages/core/scripts/make-sep-vectors.ts from the public seed below. INSECURE: every *TestOnly value is a secret derived from that seed and protects nothing.",
    seed: SEP_SEED,
    contexts: {
      networkPassphrase: PASSPHRASE,
      networkId: toHex(netId),
      contract: VECTOR_CONTRACT,
      instance: toHex(instance),
      epoch,
      dkgCtx: toHex(dkg),
      authority: AUTHORITY,
      authorityCtx: toHex(authCtx),
    },
    transcripts: [
      transcript(POK_DOMAIN, concat(dkg, be32(1)), [H, dealings[0]!.commitments[0]!, schnorrT(dealings[0]!.pok, dealings[0]!.commitments[0]!)]),
      transcript(AUTHORITY_POP_DOMAIN, authCtx, [H, A, schnorrT(pop, A)]),
      transcript(DELIVERY_DOMAIN, concat(dCtx, be32(1)), [H, Ks[0]!, d1.U, d1.V, rE, A, t1, t2, t3]),
      transcript(POP_BINDING_DOMAIN, bindingCtx, [K, set[0].D, set[0].E, set[1].D, set[1].E]),
      transcript(DLEQ_DOMAIN, dleqCtx, [H, Ks[0]!, rE, dleq.D, dleqA1, dleqA2]),
    ],
    guardians: guardians.map((g) => ({ index: g.index, x25519SecretTestOnly: toHex(g.box.secret), x25519Public: toHex(g.box.publicKey) })),
    dkg: {
      t: 2,
      n: 3,
      dealers,
      groupKey: pointHex(K),
      verificationKeys: Ks.map(pointHex),
      finalSharesTestOnly: finalShares.map(scalarHex),
    },
    lagrange: pairs.map((s) => {
      const l = lagrangeAtZero(s);
      return { set: s, lambdas: s.map((i) => scalarHex(l.get(i)!)) };
    }),
    authority: { aTestOnly: scalarHex(a), A: pointHex(A), pop: toHex(proofToBytes(pop)), x25519SecretTestOnly: toHex(authorityBox.secret), x25519Public: toHex(authorityBox.publicKey) },
    event: { txHash: toHex(event.txHash), eventIndex: event.eventIndex, rE: pointHex(rE), eventId, token: TOKEN, eventContext: toHex(evCtx) },
    opening: {
      partials: partials.map((p) => ({ index: p.index, D: pointHex(p.D) })),
      pairs: combined,
      dleq: { index: 1, ctx: toHex(dleqCtx), D: pointHex(dleq.D), proof: toHex(proofToBytes(dleq.proof)) },
    },
    delivery: {
      warrant: WARRANT,
      ctx: toHex(dCtx),
      items: deliveries.map(({ i, d }) => ({ guardian: i, U: pointHex(d.U), V: pointHex(d.V), proof: toHex(deliveryProofToBytes(d.proof)) })),
    },
    scope: {
      items: scope.map((it) => ({ txHash: toHex(it.event.txHash), eventIndex: it.event.eventIndex, rE: toHex(it.rE) })),
      salt: toHex(salt),
      hash: toHex(sHash),
      payload: toHex(scopePayload),
      legalBasisHash: toHex(legalBasisHash),
      info: toHex(scopeInfo),
      slots: ["guardian 1", "guardian 2", "guardian 3", "authority"],
      envelope: toHex(scopeEnvelope),
    },
    bundle: {
      warrant: WARRANT,
      guardian: 1,
      hash: toHex(bHash),
      payload: toHex(bundlePayload),
      info: toHex(bundleInfo),
      slots: ["authority", "guardian 1", "guardian 2", "guardian 3"],
      envelope: toHex(bundleEnvelope),
    },
    pop: {
      registry: VECTOR_REGISTRY,
      auditorId,
      session: 1,
      signers: [1, 3],
      D: [pointHex(set[0].D), pointHex(set[1].D)],
      E: [pointHex(set[0].E), pointHex(set[1].E)],
      rho: [toHex(scalarToBytes(rho1).subarray(16)), toHex(scalarToBytes(rho3).subarray(16))],
      R: pointHex(R),
      c: toHex(c),
      partials: [scalarHex(s1), scalarHex(s3)],
      s: scalarHex(aggregatePop([s1, s3])),
      cModN: scalarHex(modN(bytesToBigInt(c))),
    },
  };
}
