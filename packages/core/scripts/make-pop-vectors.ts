/**
 * Writes test/vectors/pop-v1.json: deterministic threshold proofs of
 * possession (binding factors, R, the #983 challenge, partial responses and
 * the aggregate), checked by the TypeScript tests and by contracts/warrant
 * (pop_vectors_from_typescript).
 *
 *   npx tsx packages/core/scripts/make-pop-vectors.ts
 */
import { writeFileSync } from "node:fs";

import { popVectors } from "../test/pop-vectors.js";

const out = popVectors();
writeFileSync(new URL("../test/vectors/pop-v1.json", import.meta.url), `${JSON.stringify(out, null, 2)}\n`);
console.log(`wrote ${out.cases.length} proof-of-possession vectors`);
