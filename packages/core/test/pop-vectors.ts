/**
 * Deterministic proof-of-possession vectors (seed warrant/pop-v1), shared with
 * contracts/warrant. Test only: the polynomial below is one dealer's, so the
 * test knows k; the production path never does.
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
  popNonces,
  popRespond,
  possessionChallenge,
  scalarHex,
  signerSet,
  toHex,
  type PopCommitment,
  type PopSessionContext,
} from "../src/index.js";
import { seededScalars } from "./helpers.js";

/** network id of testnet (SHA-256 of the passphrase) and a fixed Warrant contract strkey. */
export const VECTOR_NETWORK_ID = "cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd472";
export const VECTOR_CONTRACT = "CCZYXO4H2QNSSOHCOZ3PMCNP7HUJ7QAJMSE5PNGSZSFZGNJVCAINVVJC";
export const VECTOR_REGISTRY = "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU";

export function popVectors() {
  const rng = seededScalars("warrant/pop-v1");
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
    const ctx: PopSessionContext = { instance, epoch: 1, session, registry: VECTOR_REGISTRY, auditorId: 13, key: K };
    const nonces = pair.map(() => popNonces(rng));
    const commitments: PopCommitment[] = pair.map((g, x) => ({ guardian: g, D: nonces[x]!.D, E: nonces[x]!.E }));
    const set = signerSet(commitments);
    const R = groupCommitment(ctx, set);
    const c = possessionChallenge(ctx.registry, ctx.auditorId, K, R);
    const partials = pair.map((g, x) => ({ guardian: g, s: popRespond(ctx, g, share(g), nonces[x]!, set) }));
    const s = aggregatePop(partials.map((p) => p.s));
    cases.push({
      session,
      signers: set.map((x) => ({ guardian: x.guardian, D: pointHex(x.D), E: pointHex(x.E), Ki: pointHex(mul(share(x.guardian), H)) })),
      rho: set.map((x) => scalarHex(bindingFactor(ctx, x.guardian, set)).slice(32)),
      R: pointHex(R),
      c: toHex(c),
      partials: partials.map((p) => ({ guardian: p.guardian, s: scalarHex(p.s), valid: true })).concat(
        partials.map((p) => ({ guardian: p.guardian, s: scalarHex((p.s + 1n) % N), valid: false })),
      ),
      s: scalarHex(s),
      cTimesKCheck: scalarHex((bytesToBigInt(c) * k) % N),
    });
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
