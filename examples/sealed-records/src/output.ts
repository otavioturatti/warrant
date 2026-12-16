/**
 * Where npm run example:records writes its run: .warrant-demo/records (or
 * WARRANT_DEMO_DIR/records), which git ignores, so a run never overwrites the
 * versioned evidence. `--record` writes examples/sealed-records/evidence
 * instead, for when the maintainers mean to replace that evidence.
 */

import { join } from "node:path";

import { REPO_ROOT, demoDir } from "../../../packages/tools/src/infra.js";

export interface RecordsOutput {
  dir: string;
  json: string;
  log: string;
  /** True when the run replaces the versioned evidence (--record). */
  recorded: boolean;
}

export function recordsOutput(argv: string[], env: Record<string, string | undefined> = process.env): RecordsOutput {
  const recorded = argv.includes("--record");
  const dir = recorded ? join(REPO_ROOT, "examples", "sealed-records", "evidence") : join(demoDir(env), "records");
  return { dir, json: join(dir, "testnet-records.json"), log: join(dir, "testnet-records.log"), recorded };
}
