/**
 * The registry mode of a new instance (`npm run operator -- deploy --mode`):
 *
 *   v080   the OpenZeppelin v0.8.0 registry: the issuer grants the contract
 *          the manager role, and the third DKG confirmation writes K
 *   bound  the registry with the fix for OpenZeppelin issue #983: the
 *          registry\x27s manager binds the auditor id to the contract
 *          (bind_auditor), and K goes in only with the guardians\x27 threshold
 *          proof of possession, which they run with the same commands
 */

import type { RegistryMode } from "@warrant/chain";

import { one, type Parsed } from "./args.js";

export function registryModeArg(p: Parsed): RegistryMode {
  const v = (one(p, "mode") ?? "v080").toLowerCase();
  if (v === "v080") return "V080";
  if (v === "bound") return "Bound";
  throw new Error(`--mode must be v080 or bound, not "${one(p, "mode")}"`);
}
