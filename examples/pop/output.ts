/**
 * Where npm run demo:pop writes its run: .warrant-demo/pop (or
 * WARRANT_DEMO_DIR/pop), which git ignores, so a run never overwrites the
 * versioned evidence. `--record` writes contracts/warrant/evidence instead,
 * for when the maintainers mean to replace that evidence.
 */

import { join } from "node:path";

import { REPO_ROOT, demoDir } from "../../packages/tools/src/infra.js";

export interface PopOutput {
  dir: string;
  json: string;
  log: string;
  /** True when the run replaces the versioned evidence (--record). */
  recorded: boolean;
}

export function popOutput(argv: string[], env: Record<string, string | undefined> = process.env): PopOutput {
  const recorded = argv.includes("--record");
  const dir = recorded ? join(REPO_ROOT, "contracts", "warrant", "evidence") : join(demoDir(env), "pop");
  return { dir, json: join(dir, "testnet-pop.json"), log: join(dir, "testnet-pop.log"), recorded };
}
