/**
 * What `npm run operator -- deploy` will do, decided from the command line and
 * local files before anything touches the network (audit of Dec 18, F12):
 *
 *   - unknown options and stray arguments are refused (a mistyped --out was
 *     ignored, and the deploy then replaced reference/testnet.json);
 *   - --auditor-id is a whole number from 0 to 4294967295 (an empty value was
 *     read as 0);
 *   - an instance file that already names a deployed contract is replaced
 *     only with --force (it holds the sealed copies of the orders and the
 *     published texts);
 *   - a wasm that is not the current pinned build gets no registry role (the
 *     manager role of v080 holds for every auditor id of the registry) unless
 *     --grant-unpinned is given;
 *   - the summary is shown before the deploy, which then asks for
 *     confirmation (or takes --yes).
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

import { StrKey } from "@stellar/stellar-sdk";
import { instancePath, loadInstance, parseCards, warrantPins, type GuardianCard, type ProfileInput, type RegistryMode } from "@warrant/chain";

import { one, required, type Parsed } from "./args.js";
import { registryModeArg } from "./mode.js";
import { profileFromArgs } from "./profile.js";
import { defaultWarrantWasm } from "./wasm.js";

/** The options deploy knows; the flags among them take no value. */
export const DEPLOY_OPTIONS = ["cards", "registry", "auditor-id", "token", "mode", "wasm", "local-build", "out", "min-notice", "grace", "profile", "force", "yes", "grant-unpinned"] as const;
export const DEPLOY_FLAGS = ["local-build", "force", "yes", "grant-unpinned"] as const;

export interface DeployPlan {
  cards: GuardianCard[];
  registry: string;
  token: string;
  auditorId: number;
  mode: RegistryMode;
  wasm: Buffer;
  wasmSha: string;
  /** Where the wasm comes from, as the operator reads it. */
  source: string;
  /** The pin's name when the wasm is the current pinned build of contracts/warrant, else null. */
  pinned: string | null;
  /** Whether the deploy grants the instance the registry's manager role (v080) or binds the auditor id to it (bound). */
  registryRole: boolean;
  profile: ProfileInput;
  out: string;
  /** The deployed contract the instance file named before, when --force replaces it. */
  replaces: string | null;
  /** --yes: no question before the deploy. */
  yes: boolean;
}

const has = (p: Parsed, name: string) => one(p, name) !== undefined;

/** The auditor id as the contract stores it (u32). */
export function auditorIdArg(text: string): number {
  if (!/^\d+$/.test(text) || Number(text) > 0xffff_ffff) throw new Error(`--auditor-id needs a whole number from 0 to 4294967295, not "${text}"`);
  return Number(text);
}

export function planDeploy(p: Parsed, o: { root: string; env: Record<string, string | undefined> }): DeployPlan {
  for (const name of Object.keys(p.opts)) if (!(DEPLOY_OPTIONS as readonly string[]).includes(name)) throw new Error(`unknown option --${name} for deploy (npm run operator -- --help)`);
  if (p.pos.length > 0) throw new Error(`unexpected argument ${p.pos[0]} for deploy (npm run operator -- --help)`);
  const cards = parseCards((p.opts.cards ?? []).map((f) => readFileSync(f, "utf8")).join("\n"));
  if (cards.length !== 3) throw new Error(`need exactly 3 guardian cards, found ${cards.length}`);
  if (new Set(cards.map((c) => c.address)).size !== 3) throw new Error("two cards have the same address");
  const registry = required(p, "registry");
  const token = required(p, "token");
  if (!StrKey.isValidContract(registry)) throw new Error(`--registry ${registry} is not a contract address (C...)`);
  if (!StrKey.isValidContract(token)) throw new Error(`--token ${token} is not a contract address (C...)`);
  const auditorId = auditorIdArg(required(p, "auditor-id"));
  const mode = registryModeArg(p);
  const profile = profileFromArgs(p);

  const wasmPath = one(p, "wasm");
  if (wasmPath !== undefined && has(p, "local-build")) throw new Error("give either --wasm or --local-build, not both");
  if (wasmPath !== undefined && !existsSync(wasmPath)) throw new Error(`no wasm at ${wasmPath}`);
  const chosen = wasmPath === undefined ? defaultWarrantWasm(o.root, { localBuild: has(p, "local-build") }) : undefined;
  const wasm = chosen ? chosen.bytes : readFileSync(wasmPath!);
  const wasmSha = createHash("sha256").update(wasm).digest("hex");
  const pins = warrantPins(o.root);
  const pin = pins.find((x) => x.sha256 === wasmSha);
  const current = pin && (pin.role ?? "instance") === "instance" && !pin.supersededBy ? pin : undefined;
  const source = chosen
    ? chosen.source
    : pin
      ? current
        ? `pinned build ${pin.name}`
        : `pinned build ${pin.name}, ${pin.supersededBy ? `superseded by ${pin.supersededBy}` : `a ${pin.role} build, not one for an instance`}`
      : "NOT a pinned build: guardians and verify refuse an instance running it until it is pinned";

  const out = one(p, "out") ?? instancePath(o.env, o.root);
  let replaces: string | null = null;
  if (existsSync(out)) {
    const before = loadInstance(out);
    if (before.deployed) {
      if (!has(p, "force")) {
        throw new Error(
          `${out} already names the deployed instance ${before.contract}: deploy would replace it, and its sealed copies of the orders and published texts with it. ` +
            "Give --out <file> for the new instance, or --force to replace that file on purpose",
        );
      }
      replaces = before.contract;
    }
  }
  return {
    cards,
    registry,
    token,
    auditorId,
    mode,
    wasm,
    wasmSha,
    source,
    pinned: current ? current.name : null,
    registryRole: current !== undefined || has(p, "grant-unpinned"),
    profile,
    out,
    replaces,
    yes: has(p, "yes"),
  };
}

/** What the deploy does, shown before it asks. */
export function deploySummary(d: DeployPlan): string[] {
  const role = !d.registryRole
    ? `none: no registry role (the wasm is not the current pinned build; --grant-unpinned grants it anyway)`
    : d.mode === "Bound"
      ? `binds auditor id ${d.auditorId} of the registry to the instance (bind_auditor), when the operator is the registry's manager`
      : "grants the instance the registry's manager role (it holds for every auditor id of this registry), when the operator is the registry admin";
  return [
    "deploy on testnet:",
    `  wasm       ${d.wasm.length} bytes, sha256 ${d.wasmSha} (${d.source})`,
    `  registry   ${d.registry}, auditor id ${d.auditorId}, mode ${d.mode}`,
    `  token      ${d.token}`,
    ...d.cards.map((c, i) => `  guardian ${i + 1} ${c.address}${c.label ? ` (${c.label})` : ""}`),
    `  profile    ${d.profile.name}${d.profile.publicTrail ? ", public trail" : ", no public trail"}, min notice ${d.profile.minNotice} s, grace ${d.profile.grace} s`,
    `  role       ${role}`,
    `  writes     ${d.out}${d.replaces ? ` (REPLACES the instance file of ${d.replaces}, --force)` : ""}`,
  ];
}
