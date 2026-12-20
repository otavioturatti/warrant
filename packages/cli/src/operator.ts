/**
 * npm run operator -- <command>
 *
 *   init [--import-secret-env NAME]    the operator's testnet account (WARRANT_HOME/operator.json, mode 600);
 *                                      with --import-secret-env, the secret comes from that environment
 *                                      variable (for the registry admin key) and is never printed
 *   deploy --cards <file> [--cards <file> ...] --registry C... --auditor-id N --token C...
 *          [--mode v080|bound] [--wasm <path> | --local-build] [--out <instance file>]
 *          [--min-notice 60] [--grace 60] [--profile transparency|br_judicial]
 *          [--force] [--grant-unpinned] [--yes]
 *                                      deploys a Warrant instance from 3 guardian cards and writes the
 *                                      instance file (default reference/testnet.json). It shows what it
 *                                      will do and asks first (--yes: no question; without a terminal
 *                                      --yes is required). An instance file that already names a
 *                                      deployed contract is replaced only with --force. v080 (default):
 *                                      grants it the registry's manager role (when the operator is the
 *                                      registry admin). bound (the #983 registry): binds the auditor id
 *                                      to it with bind_auditor (when the operator is the registry's
 *                                      manager); the guardians' proof of possession then opens by itself
 *                                      when the DKG confirms, inside their usual commands
 *                                      Without --wasm it deploys the pinned build (the last contracts/warrant
 *                                      pin of deployments/warrant-wasm.json); a local build of
 *                                      contracts/warrant that is not that build is refused unless
 *                                      --local-build is given
 *                                      --profile br_judicial deploys with no public trail (profile.ts);
 *                                      the default is transparency. A wasm that is not the current
 *                                      pinned build gets no registry role unless --grant-unpinned
 *   bind                               bound mode: bind_auditor(auditor id, this instance, operator) on
 *                                      the #983 registry, for an operator that holds its manager role
 *   finalize-key                       writes the confirmed group key to the registry when the
 *                                      contract got the manager role (v080) or its binding (bound)
 *                                      only after the DKG or the proof of possession
 *   flag-late <id>                     records on chain that a warrant is LATE
 *   challenge <id>                     checks every published delivery proof off chain and sends
 *                                      challenge_item for each one that does not verify
 *   update-guardians [--cards <file> ...] [--out <instance file>]
 *                                      writes the guardians of the instance file from the chain: the
 *                                      new guardians of the redistribution in progress, or else the
 *                                      current ones (labels from the cards given, else from the file)
 *   status                             the instance, its DKG and warrants
 */

import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

import { Keypair, StrKey } from "@stellar/stellar-sdk";
import {
  WarrantClient,
  deployWarrant,
  errorMessage,
  explorerContract,
  explorerTx,
  bindAuditor,
  boundAuditor,
  fundWithFriendbot,
  grantManager,
  instancePath,
  loadInstance,
  parseCards,
  saveInstance,
  uploadWasm,
  wasmInstalled,
  x25519FromText,
  x25519ToText,
  type InstanceFile,
  type InstanceGuardian,
} from "@warrant/chain";

import { idArg, one, parseCommandLine } from "./args.js";
import { challengeInvalid, checkPublishedProofs } from "./challenge.js";
import { DEPLOY_FLAGS, deploySummary, planDeploy } from "./deploy-plan.js";
import { readSecretJson, warrantHome, writeSecretJson } from "./store.js";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const say = (s = "") => process.stdout.write(`${s}\n`);

const HELP = `Warrant operator (testnet only)
  npm run operator -- init [--import-secret-env NAME]
  npm run operator -- deploy --cards <file> [--cards <file> ...] --registry C... --auditor-id N --token C...
                     [--mode v080|bound] [--wasm <path> | --local-build] [--out <instance file>]
                     [--min-notice 60] [--grace 60] [--profile transparency|br_judicial]
                     [--force] [--grant-unpinned] [--yes]
                     shows what it will do and asks first (--yes: no question).
                     --force: replace an instance file that already names a deployed contract.
                     --grant-unpinned: give the registry role to a wasm that is not the current pin.
                     v080 (default): grants the instance the registry's manager role.
                     bound (#983 registry): bind_auditor(auditor id, instance, operator); the guardians
                     then prove possession of the key with their usual commands, right after the DKG.
                     br_judicial: no public trail (sealed orders).
  npm run operator -- bind                  bound mode, later: bind_auditor as the registry's manager
  npm run operator -- finalize-key          after the registry admin grants the manager role (or binds) late
  npm run operator -- flag-late <id>
  npm run operator -- challenge <id>       check the published proofs; challenge the invalid ones on chain
  npm run operator -- update-guardians [--cards <file> ...] [--out <instance file>]
                     after a guardian proposes replacing the guardians (npm run guardian -- reshare):
                     the instance file then lists the new guardians, so a new guardian finds its place
  npm run operator -- status`;

interface OperatorFile {
  version: 1;
  stellarSecret: string;
  createdAt: string;
}

const operatorPath = () => join(warrantHome(), "operator.json");

function operator(): Keypair {
  const f = readSecretJson<OperatorFile>(operatorPath());
  if (!f) throw new Error(`no operator identity in ${warrantHome()}: run npm run operator -- init`);
  return Keypair.fromSecret(f.stellarSecret);
}

async function main(): Promise<void> {
  const p = parseCommandLine(process.argv.slice(2), [...DEPLOY_FLAGS]);
  switch (p.command) {
    case "help":
      say(HELP);
      return;
    case "init": {
      const have = readSecretJson<OperatorFile>(operatorPath());
      const envName = one(p, "import-secret-env");
      let secret = have?.stellarSecret;
      if (!secret) {
        secret = envName ? process.env[envName] : Keypair.random().secret();
        if (!secret || !StrKey.isValidEd25519SecretSeed(secret)) throw new Error(`${envName} does not hold a Stellar secret key`);
        writeSecretJson(operatorPath(), { version: 1, stellarSecret: secret, createdAt: new Date().toISOString() } satisfies OperatorFile);
      }
      const kp = Keypair.fromSecret(secret);
      say(`operator ${kp.publicKey()}: testnet account ${await fundWithFriendbot(kp.publicKey())}`);
      return;
    }
    case "deploy": {
      // Everything is checked and shown before the network is touched (audit of Dec 18, F12).
      const plan = planDeploy(p, { root: REPO_ROOT, env: process.env });
      const kp = operator();
      for (const line of deploySummary(plan)) say(line);
      if (!(await confirmed(plan.yes))) {
        say("nothing deployed");
        return;
      }
      const { cards, registry, token, auditorId, mode, wasm, wasmSha, profile, out } = plan;
      if (await wasmInstalled(wasmSha)) say("wasm already installed on testnet");
      else {
        const up = await uploadWasm(kp, wasm);
        say(`wasm uploaded: ${explorerTx(up.hash)}`);
      }
      say(profile.publicTrail ? `profile ${profile.name}: public trail` : `profile ${profile.name}: no public trail (no scope reveal, published deliveries, challenges or LATE flags on chain)`);
      const d = await deployWarrant(kp, { wasmHash: wasmSha, registry, auditorId, cards, profile, mode, salt: randomBytes(32) });
      say(`deployed ${d.contractId} (mode ${mode})\n  ${explorerTx(d.tx.hash)}\n  ${explorerContract(d.contractId)}`);
      let grantTx: string | undefined;
      let bindTx: string | undefined;
      if (!plan.registryRole) {
        say(`no registry role given: the wasm is not the current pinned build (${plan.source}). Guardians and verify refuse this instance until its build is pinned.`);
      } else if (mode === "Bound") {
        bindTx = await bindInstance(kp, registry, auditorId, d.contractId);
      } else {
        try {
          grantTx = (await grantManager(kp, registry, d.contractId)).hash;
          say(`registry manager role granted to the contract\n  ${explorerTx(grantTx)}`);
        } catch (err) {
          say(`could not grant the manager role as ${kp.publicKey()} (${errorMessage(err)}).`);
          say(`The registry admin must call: grant_role(${d.contractId}, "manager", <admin>) on ${registry}; until then the third confirmation leaves the key pending and finalize_key writes it later.`);
        }
      }
      const file: InstanceFile = {
        network: "testnet",
        networkPassphrase: "Test SDF Network ; September 2015",
        contract: d.contractId,
        deployedLedger: d.tx.ledger,
        deployTx: d.tx.hash,
        ...(grantTx ? { grantTx } : {}),
        ...(mode === "Bound" ? { mode, ...(bindTx ? { bindTx } : {}) } : {}),
        wasmSha256: wasmSha,
        registry,
        auditorId,
        token,
        guardians: cards.map((c, i) => ({ index: i + 1, address: c.address, x25519: x25519ToText(c.x25519), label: c.label })),
        labels: {},
      };
      saveInstance(out, file);
      say(`instance file written: ${out}`);
      return;
    }
    case "bind": {
      const inst = loadInstance(instancePath(process.env, REPO_ROOT));
      if (!inst.deployed) throw new Error("no deployed instance");
      const cfg = await new WarrantClient(inst.contract, inst.deployedLedger).config();
      if (cfg.mode !== "Bound") throw new Error(`the instance ${inst.contract} runs in ${cfg.mode} mode: bind is for an instance bound to the #983 registry`);
      if (!(await bindInstance(operator(), cfg.registry, cfg.auditorId, inst.contract))) process.exitCode = 1;
      return;
    }
    case "finalize-key": {
      const inst = loadInstance(instancePath(process.env, REPO_ROOT));
      if (!inst.deployed) throw new Error("no deployed instance");
      const chain = new WarrantClient(inst.contract, inst.deployedLedger);
      const gk = await chain.groupKey();
      if (!gk) throw new Error("the DKG has not confirmed a group key yet");
      if (gk.inRegistry) {
        say(`the group key of epoch ${gk.epoch} is already in the registry`);
        return;
      }
      const tx = await chain.finalizeKey(operator(), gk.epoch);
      say(`group key of epoch ${gk.epoch} written to the registry (auditor id ${inst.auditorId})\n  ${explorerTx(tx.hash)}`);
      return;
    }
    case "flag-late": {
      const inst = loadInstance(instancePath(process.env, REPO_ROOT));
      if (!inst.deployed) throw new Error("no deployed instance");
      const id = idArg(p, "flag-late");
      const tx = await new WarrantClient(inst.contract, inst.deployedLedger).flagLate(operator(), id);
      say(`warrant ${id} flagged LATE on chain\n  ${explorerTx(tx.hash)}`);
      return;
    }
    case "challenge": {
      const inst = loadInstance(instancePath(process.env, REPO_ROOT));
      if (!inst.deployed) throw new Error("no deployed instance");
      const id = idArg(p, "challenge");
      const chain = new WarrantClient(inst.contract, inst.deployedLedger);
      const checked = await checkPublishedProofs(chain, id);
      for (const c of checked) say(`guardian ${c.guardian} item ${c.slot}: proof ${c.valid ? "valid" : "INVALID"} (checked off chain)`);
      if (checked.length === 0) say(`warrant ${id}: no published bundle yet`);
      for (const s of await challengeInvalid(chain, operator(), id)) {
        say(`challenge_item guardian ${s.guardian} item ${s.slot}: ${s.valid ? "valid on chain" : "BadProof recorded, guardian suspended"}, ${s.tx.instructions ?? "?"} instructions\n  ${explorerTx(s.tx.hash)}`);
      }
      return;
    }
    case "update-guardians": {
      const path = instancePath(process.env, REPO_ROOT);
      const inst = loadInstance(path);
      if (!inst.deployed) throw new Error("no deployed instance");
      const chain = new WarrantClient(inst.contract, inst.deployedLedger);
      const active = await chain.activeReshare();
      const set = active ? active.newGuardians : (await chain.guardians()).map((g) => ({ address: g.address, x25519: g.x25519 }));
      const cards = parseCards((p.opts.cards ?? []).map((f) => readFileSync(f, "utf8")).join("\n"));
      const labelOf = (address: string) => cards.find((c) => c.address === address)?.label || inst.guardians.find((g) => g.address === address)?.label;
      const raw = JSON.parse(readFileSync(path, "utf8")) as InstanceFile;
      const listed = (cs: { address: string; x25519: Uint8Array }[]) =>
        cs.map((c, i) => {
          const label = labelOf(c.address);
          return { index: i + 1, address: c.address, x25519: x25519ToText(c.x25519), ...(label ? { label } : {}) };
        });
      // During a redistribution the file also keeps the current guardians: the guardian command takes a file that
      // already lists the new ones only when the network's current guardians are these (an RPC could show others).
      // They come from the file as it was published (its guardians, or its previousGuardians on a second run), not
      // from this RPC, and must be the network's current ones.
      const rest: InstanceFile = { ...raw };
      delete rest.previousGuardians;
      let previous: InstanceGuardian[] | null = null;
      if (active) {
        const current = await chain.guardians();
        const norm = (x: string) => x25519ToText(x25519FromText(x));
        const isCurrent = (f?: InstanceGuardian[]) => !!f && f.length === current.length && current.every((c, k) => f[k]?.address === c.address && norm(f[k]!.x25519) === x25519ToText(c.x25519));
        previous = isCurrent(raw.guardians) ? raw.guardians! : isCurrent(raw.previousGuardians) ? raw.previousGuardians! : null;
        if (!previous) {
          throw new Error(`${path} lists neither the network's current guardians nor them in previousGuardians: the file or the RPC is wrong. Compare the file's git history with the contract on the explorer before writing it`);
        }
      }
      const file: InstanceFile = { ...rest, guardians: listed(set), ...(previous ? { previousGuardians: previous } : {}) };
      const out = one(p, "out") ?? path;
      saveInstance(out, file);
      say(`instance file written: ${out} (${active ? `the new guardians of redistribution ${active.id}, phase ${active.phase}` : `the current guardians, generation ${await chain.generation()}`})`);
      for (const g of file.guardians!) say(`  guardian ${g.index} ${g.address}${g.label ? ` (${g.label})` : ""}`);
      return;
    }
    case "status": {
      const inst = loadInstance(instancePath(process.env, REPO_ROOT));
      if (!inst.deployed) {
        say(`not deployed: ${inst.note}`);
        return;
      }
      const chain = new WarrantClient(inst.contract, inst.deployedLedger);
      const e = await chain.epoch();
      const d = await chain.dkgStatus(e);
      const gk = await chain.groupKey();
      say(`instance ${inst.contract} (auditor id ${inst.auditorId}, registry ${inst.registry})`);
      say(`dkg epoch ${e} ${d.phase}: posted [${d.posted}] shared [${d.shared}] confirmed [${d.confirmed}]`);
      say(`group key: ${gk ? `${Buffer.from(gk.key).toString("hex")} in registry ${gk.inRegistry}` : "not yet"}`);
      const gen = await chain.generation();
      if (gen > 1) say(`generation of shares ${gen}: guardians replaced, same key`);
      const r = await chain.activeReshare();
      if (r) say(`redistribution ${r.id} ${r.phase}: approvals [${r.approvals}] dealt [${r.dealt}] dealers [${r.dealers}] confirmed [${r.confirmed}]`);
      const cfg = await chain.config();
      if (cfg.mode === "Bound") {
        const bound = await boundAuditor(cfg.registry, cfg.auditorId);
        say(`mode Bound: registry ${cfg.registry} auditor id ${cfg.auditorId} bound to ${bound ?? "nobody yet"}${bound === inst.contract ? " (this instance)" : bound ? " (NOT this instance)" : " (run npm run operator -- bind as the registry's manager)"}`);
        const ps = gk ? await chain.popState(gk.epoch) : null;
        const proof = gk ? await chain.popProof(gk.epoch) : null;
        if (proof) say(`proof of possession: complete (session ${ps?.session ?? "?"}), c ${Buffer.from(proof.c).toString("hex")}`);
        else if (ps) say(`proof of possession: session ${ps.session}, commitments [${ps.commitments.map((c) => c.guardian)}] signers [${ps.signers}] responses [${ps.responses.map((r) => r.guardian)}] left out [${ps.blamed}]; the guardians run it with npm run guardian -- next`);
        else say("proof of possession: opens when the DKG confirms");
      }
      for (const g of await chain.guardians()) say(`guardian ${g.index} ${g.address}${g.suspended ? ` SUSPENDED (warrant ${g.suspendedIn})` : ""}`);
      const n = await chain.warrantCount();
      for (let id = 1; id <= n; id += 1) {
        const s = await chain.status(id);
        say(`#${id} ${s.state} approvals [${s.approvals}] rejections [${s.rejections}] delivered [${s.delivered}] published [${s.published}] violations ${s.violations}`);
      }
      return;
    }
    default:
      throw new Error(`unknown command ${p.command} (npm run operator -- --help)`);
  }
}

/** The operator's answer to the deploy summary: --yes, or "yes" typed in a terminal. Without a terminal, --yes is required. */
async function confirmed(yes: boolean): Promise<boolean> {
  if (yes) return true;
  if (!process.stdin.isTTY) throw new Error("deploy asks before it deploys: run it in a terminal, or give --yes once the summary above is right");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return /^(y|yes)$/i.test((await rl.question("Deploy? Type yes to continue: ")).trim());
  } finally {
    rl.close();
  }
}

/** bind_auditor as the operator (the registry's manager); says what to do when the operator is not the manager. */
async function bindInstance(kp: Keypair, registry: string, auditorId: number, warrant: string): Promise<string | undefined> {
  const already = await boundAuditor(registry, auditorId);
  if (already === warrant) {
    say(`auditor id ${auditorId} of ${registry} is already bound to ${warrant}`);
    return undefined;
  }
  try {
    const tx = (await bindAuditor(kp, registry, auditorId, warrant)).hash;
    say(`registry bind_auditor(${auditorId}, ${warrant}, ${kp.publicKey()}): only this contract can now register or rotate the key of id ${auditorId}, and only with a proof of possession\n  ${explorerTx(tx)}`);
    return tx;
  } catch (err) {
    say(`could not bind auditor id ${auditorId} as ${kp.publicKey()} (${errorMessage(err)}).`);
    say(`The registry's manager must call: bind_auditor(${auditorId}, ${warrant}, <manager>) on ${registry}. The guardians' proof of possession completes anyway; then npm run operator -- finalize-key writes the key.`);
    return undefined;
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`error: ${errorMessage(err)}\n`);
  process.exitCode = 1;
});
