/**
 * Writes test/vectors/pop-v2.json (the binding factors of RFC 9591, the
 * current build) and pop-v1.json (the 128-bit binding factors of
 * warrant-phase3 and warrant-phase4): deterministic threshold proofs of
 * possession (binding factors, R, the #983 challenge, partial responses and
 * the aggregate), checked by the TypeScript tests and by contracts/warrant
 * (pop_vectors_from_typescript, pop_v1_vectors_still_verify_with_their_binding_factors).
 *
 *   npx tsx packages/core/scripts/make-pop-vectors.ts
 */
import { writeFileSync } from "node:fs";

import { popVectors } from "../test/pop-vectors.js";

for (const [file, binding] of [
  ["pop-v2.json", "rfc9591"],
  ["pop-v1.json", "v1"],
] as const) {
  const out = popVectors(binding);
  writeFileSync(new URL(`../test/vectors/${file}`, import.meta.url), `${JSON.stringify(out, null, 2)}\n`);
  console.log(`wrote ${out.cases.length} proof-of-possession vectors to ${file}`);
}
