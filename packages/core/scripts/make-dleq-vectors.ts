/**
 * Writes test/vectors/dleq-v1.json: deterministic DLEQ proofs and 256-bit
 * multiplications, checked by the TypeScript tests and by the Rust contracts
 * (contracts/grumpkin-bench, contracts/warrant), so both sides agree byte for byte.
 *
 *   npx tsx packages/core/scripts/make-dleq-vectors.ts
 */
import { writeFileSync } from "node:fs";

import { H, N, eventContext, mul, partialDecrypt, pointHex, proofToBytes, scalarHex, toHex } from "../src/index.js";
import { seededScalars } from "../test/helpers.js";

const rng = seededScalars("warrant/dleq-v1");
const out: { note: string; mul: unknown[]; dleq: unknown[] } = {
  note: "Deterministic vectors (seed warrant/dleq-v1). Scalars and points are big-endian hex; points are be(x)||be(y), 64 bytes; proof = c (16 bytes) || z (32 bytes).",
  mul: [],
  dleq: [],
};

for (const k of [rng(), N - 1n, 1n << 200n, rng()]) {
  const P = mul(rng(), H);
  out.mul.push({ p: pointHex(P), k: scalarHex(k), kp: pointHex(mul(k, P)) });
}

const share = rng();
const Ki = mul(share, H);
const rE = mul(rng(), H);
const ctx = eventContext({ networkPassphrase: "Test SDF Network ; September 2015", token: "CVECTOR", eventId: "1-00-0-0" });
const index = 2;
const part = partialDecrypt(index, share, rE, ctx, rng);
const fullCtx = new Uint8Array([...ctx, 0, 0, 0, index]);
const proof = proofToBytes(part.proof);
const base = { Ki: pointHex(Ki), rE: pointHex(rE), D: pointHex(part.D), ctx: toHex(fullCtx), proof: toHex(proof) };
const flip = (h: string, at: number) => h.slice(0, at) + ((parseInt(h[at]!, 16) ^ 1).toString(16)) + h.slice(at + 1);
out.dleq.push({ name: "valid", valid: true, ...base });
out.dleq.push({ name: "D + H", valid: false, ...base, D: pointHex(part.D.add(H)) });
out.dleq.push({ name: "other K_i", valid: false, ...base, Ki: pointHex(Ki.add(H)) });
out.dleq.push({ name: "other ctx (guardian 3)", valid: false, ...base, ctx: toHex(new Uint8Array([...ctx, 0, 0, 0, 3])) });
out.dleq.push({ name: "flipped challenge bit", valid: false, ...base, proof: flip(base.proof, 31) });
out.dleq.push({ name: "flipped response bit", valid: false, ...base, proof: flip(base.proof, 95) });
out.dleq.push({ name: "z >= n", valid: false, ...base, proof: base.proof.slice(0, 32) + scalarHex(N + 5n) });

writeFileSync(new URL("../test/vectors/dleq-v1.json", import.meta.url), `${JSON.stringify(out, null, 2)}\n`);
console.log(`wrote ${out.mul.length} mul and ${out.dleq.length} dleq vectors`);
