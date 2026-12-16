/**
 * Writes test-vectors/INSECURE/sep-v1.json: the deterministic vectors of the
 * SEP draft (docs/sep/sep-draft-quorum-auditor-key.md), from the public seed
 * warrant/sep-v1. Running it twice writes the same bytes; test/sep checks that
 * the committed file is what it writes.
 *
 *   npx tsx packages/core/scripts/make-sep-vectors.ts
 */
import { writeFileSync } from "node:fs";

import { sepVectors } from "../test/sep-vectors.js";

const out = sepVectors();
writeFileSync(new URL("../../../test-vectors/INSECURE/sep-v1.json", import.meta.url), `${JSON.stringify(out, null, 2)}\n`);
console.log(`wrote ${out.transcripts.length} transcripts, ${out.dkg.dealers.length} dealings and the scope, bundle and proof-of-possession vectors`);
