/**
 * Writes test/vectors/reshare-v1.json: deterministic redistributions of a
 * 2-of-3 key over every dealer set D of {1, 2, 3}, with the new verification
 * shares K'_i = K + i·Σ λ_j b1_j that the contract must compute at the third
 * confirmation (contracts/warrant/src/test/vectors.rs checks the same file),
 * one case whose dealings do not interpolate to K, and the seal info bytes of
 * a subshare.
 *
 *   npx tsx packages/core/scripts/make-reshare-vectors.ts
 */
import { writeFileSync } from "node:fs";

import { dealReshare, instanceCtx, networkId, pointHex, reshareInfo, reshareVerification, toHex } from "../src/index.js";
import { runDkg, seededScalars } from "../test/helpers.js";

const rng = seededScalars("warrant/reshare-v1");
const dkg = runDkg({ n: 3, t: 2, ctx: new TextEncoder().encode("reshare-v1") }, rng);
const dealings = [1, 2, 3].map((j) => dealReshare(j, dkg.shares.get(j)!, 3, rng));
const cases: unknown[] = [];
for (const d of [[1, 2], [1, 3], [2, 3], [1, 2, 3]]) {
  const used = dealings.filter((x) => d.includes(x.dealer));
  cases.push({
    name: `D = {${d.join(", ")}}`,
    dealers: d,
    b0: used.map((x) => pointHex(x.b0)),
    b1: used.map((x) => pointHex(x.b1)),
    verification: reshareVerification(dkg.K, used).map(pointHex),
  });
}
// Dealer 2 posts K_3 as its b0: the dealings no longer interpolate to K.
cases.push({ name: "b0 of dealer 2 is K_3", dealers: [1, 2], b0: [pointHex(dealings[0]!.b0), pointHex(dealings[2]!.b0)], b1: [pointHex(dealings[0]!.b1), pointHex(dealings[1]!.b1)], verification: null });

const instance = instanceCtx(networkId("Test SDF Network ; September 2015"), "CAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQC526");
const out = {
  note: "Deterministic vectors (seed warrant/reshare-v1). Points are be(x)||be(y) hex, 64 bytes. b0[k] and b1[k] belong to dealers[k]. verification = K'_1, K'_2, K'_3, or null when sum lambda_j b0_j != K.",
  key: pointHex(dkg.K),
  oldVerification: [1, 2, 3].map((i) => pointHex(dkg.Ki.get(i)!)),
  cases,
  sealInfo: { instance: toHex(instance), id: 7, dealer: 2, to: 3, info: toHex(reshareInfo(instance, 7, 2, 3)) },
};
writeFileSync(new URL("../test/vectors/reshare-v1.json", import.meta.url), `${JSON.stringify(out, null, 2)}\n`);
console.log(`wrote ${cases.length} redistribution vectors`);
