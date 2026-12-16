/**
 * Deterministic proof-of-possession vectors, shared with contracts/warrant:
 * pop-v2.json (seed warrant/pop-v2) with the binding factors of RFC 9591, the
 * current build; pop-v1.json (seed warrant/pop-v1) with the 128-bit binding
 * factors of warrant-phase3 and warrant-phase4. Test only: the polynomial
 * below is one dealer's, so the test knows k; the production path never does.
 */

import {
  H,
  N,
  aggregatePop,
  bindingFactor,
  bytesToBigInt,
  groupCommitment,
  mul,
  pointHex,
  popNoncesFromScalars,
  popRespond,
  possessionChallenge,
  scalarHex,
  signedMessage,
  signerSet,
  toHex,
  type PopBinding,
  type PopCommitment,
  type PopSessionContext,
} from "../src/index.js";
import { seededScalars } from "./helpers.js";

/** network id of testnet (SHA-256 of the passphrase) and a fixed Warrant contract strkey. */
export const VECTOR_NETWORK_ID = "cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd472";
export const VECTOR_CONTRACT = "CCZYXO4H2QNSSOHCOZ3PMCNP7HUJ7QAJMSE5PNGSZSFZGNJVCAINVVJC";
export const VECTOR_REGISTRY = "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU";

export function popVectors(binding: PopBinding = "rfc9591") {
  const v1 = binding === "v1";
  const rng = seededScalars(v1 ? "warrant/pop-v1" : "warrant/pop-v2");
  const k = rng();
  const a1 = rng();
  const share = (i: number) => (k + a1 * BigInt(i)) % N;
  const K = mul(k, H);
  const instance = new Uint8Array([...Buffer.from(VECTOR_NETWORK_ID, "hex"), ...new TextEncoder().encode(VECTOR_CONTRACT)]);
  const cases = [];
  for (const [session, pair] of [
    [1, [1, 2]],
    [2, [1, 3]],
    [3, [3, 2]],
  ] as const) {
    const ctx: PopSessionContext = { instance, epoch: 1, session, registry: VECTOR_REGISTRY, auditorId: 13, key: K, binding };
    const nonces = pair.map(() => popNoncesFromScalars(rng(), rng()));
    const commitments: PopCommitment[] = pair.map((g, x) => ({ guardian: g, D: nonces[x]!.D, E: nonces[x]!.E }));
    const set = signerSet(commitments);
    const R = groupCommitment(ctx, set);
    const c = possessionChallenge(ctx.registry, ctx.auditorId, K, R);
    const partials = pair.map((g, x) => ({ guardian: g, s: popRespond(ctx, g, share(g), nonces[x]!, set) }));
    const s = aggregatePop(partials.map((p) => p.s));
    cases.push({
      session,
      signers: set.map((x) => ({ guardian: x.guardian, D: pointHex(x.D), E: pointHex(x.E), Ki: pointHex(mul(share(x.guardian), H)) })),
      rho: set.map((x) => (v1 ? scalarHex(bindingFactor(ctx, x.guardian, set)).slice(32) : scalarHex(bindingFactor(ctx, x.guardian, set)))),
      R: pointHex(R),
      c: toHex(c),
      partials: partials.map((p) => ({ guardian: p.guardian, s: scalarHex(p.s), valid: true })).concat(
        partials.map((p) => ({ guardian: p.guardian, s: scalarHex((p.s + 1n) % N), valid: false })),
      ),
      s: scalarHex(s),
      cTimesKCheck: scalarHex((bytesToBigInt(c) * k) % N),
    });
  }
  if (!v1) {
    return {
      note: "Deterministic vectors (seed warrant/pop-v2), binding factors of RFC 9591 section 4.4 with contextString WARRANT-FROST-grumpkin-SHA256-v1: rho_i = hash_to_field(K || H4(msg) || H5(list) || be256(i)) with expand_message_xmd SHA-256, L = 48, DST = contextString || rho; msg = TAG || strkey(registry) || be32(auditorId); list = be256(a) || D_a || E_a || be256(b) || D_b || E_b. rho is 32 bytes; c is the #983 registry challenge; s = s_a + s_b mod n; partials with valid=false are the valid ones plus one.",
      registry: VECTOR_REGISTRY,
      auditorId: 13,
      K: pointHex(K),
      msg: toHex(signedMessage(VECTOR_REGISTRY, 13)),
      cases,
    };
  }
  return {
    note: "Deterministic vectors (seed warrant/pop-v1). instance = network id || strkey(contract); rho is 16 bytes; c is the #983 registry challenge; s = s_a + s_b mod n; partials with valid=false are the valid ones plus one.",
    instance: toHex(instance),
    registry: VECTOR_REGISTRY,
    auditorId: 13,
    epoch: 1,
    K: pointHex(K),
    cases,
  };
}
