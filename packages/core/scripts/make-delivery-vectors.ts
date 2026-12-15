/**
 * Writes test/vectors/delivery-v1.json: deterministic encrypted deliveries,
 * checked by the TypeScript tests and by contracts/warrant (check_delivery).
 *
 *   npx tsx packages/core/scripts/make-delivery-vectors.ts
 */
import { writeFileSync } from "node:fs";

import { H, N, deliverPartial, deliveryProofToBytes, eventContext, mul, pointHex, scalarHex, toHex } from "../src/index.js";
import { seededScalars } from "../test/helpers.js";

const rng = seededScalars("warrant/delivery-v1");
const share = rng();
const Ki = mul(share, H);
const rE = mul(rng(), H);
const A = mul(rng(), H);
const ctx = eventContext({ networkPassphrase: "Test SDF Network ; September 2015", token: "CVECTOR", eventId: "1-00-0-0" });
const index = 2;
const d = deliverPartial(index, share, rE, A, ctx, rng);
const proof = toHex(deliveryProofToBytes(d.proof));
const base = { index, Ki: pointHex(Ki), rE: pointHex(rE), A: pointHex(A), U: pointHex(d.U), V: pointHex(d.V), ctx: toHex(ctx), proof };
const flip = (h: string, at: number) => h.slice(0, at) + (parseInt(h[at]!, 16) ^ 1).toString(16) + h.slice(at + 1);
const cases = [
  { name: "valid", valid: true, ...base },
  { name: "V + H", valid: false, ...base, V: pointHex(d.V.add(H)) },
  { name: "other authority", valid: false, ...base, A: pointHex(A.add(H)) },
  { name: "other guardian index", valid: false, ...base, index: 3 },
  { name: "flipped z2 bit", valid: false, ...base, proof: flip(proof, 159) },
  { name: "z1 >= n", valid: false, ...base, proof: proof.slice(0, 32) + scalarHex(N + 1n) + proof.slice(96) },
];
const out = {
  note: "Deterministic vectors (seed warrant/delivery-v1). ctx is the 32-byte event context; the guardian index is appended as be32 by the verifier. proof = c (16) || z1 (32) || z2 (32).",
  cases,
};
writeFileSync(new URL("../test/vectors/delivery-v1.json", import.meta.url), `${JSON.stringify(out, null, 2)}\n`);
console.log(`wrote ${cases.length} delivery vectors`);
