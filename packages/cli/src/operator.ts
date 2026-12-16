/**
 * npm run operator -- <command>
 *
 *   init [--import-secret-env NAME]    the operator's testnet account (WARRANT_HOME/operator.json, mode 600);
 *                                      with --import-secret-env, the secret comes from that environment
 *                                      variable (for the registry admin key) and is never printed
 *   deploy --cards <file> [--cards <file> ...] --registry C... --auditor-id N --token C...
 *          [--wasm <path> | --local-build] [--out <instance file>] [--min-notice 60] [--grace 60]
 *          [--profile transparency|br_judicial]
 *                                      deploys a Warrant instance from 3 guardian cards, grants it the
 *                                      registry's manager role (when the operator is the registry admin)
 *                                      and writes the instance file (default reference/testnet.json)
 *                                      Without --wasm it deploys the pinned build (the last contracts/warrant
 *                                      pin of deployments/warrant-wasm.json); a local build of
 *                                      contracts/warrant that is not that build is refused unless
 *                                      --local-build is given
 *                                      --profile br_judicial deploys with no public trail (profile.ts);
 *                                      the default is transparency
 *   finalize-key                       writes the confirmed group key to the registry when the
 *                                      contract got the manager role only after the DKG
 *   flag-late <id>                     records on chain that a warrant is LATE
 *   challenge <id>                     checks every published delivery proof off chain and sends
 *                                      challenge_item for each one that does not verify
 *   status                             the instance, its DKG and warrants
 */

import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { Keypair, StrKey } from "@stellar/stellar-sdk";
import {
  QUICKNET,
  WarrantClient,
  deployWarrant,
  errorMessage,
  explorerContract,
  explorerTx,
  fundWithFriendbot,
  grantManager,
  instancePath,
  loadInstance,
  parseCards,
  saveInstance,
  uploadWasm,
  wasmInstalled,
  warrantPins,
  x25519ToText,
  type InstanceFile,
} from "@warrant/chain";

import { idArg, one, parseCommandLine, required } from "./args.js";
import { challengeInvalid, checkPublishedProofs } from "./challenge.js";
import { profileFromArgs } from "./profile.js";
import { readSecretJson, warrantHome, writeSecretJson } from "./store.js";
import { defaultWarrantWasm } from "./wasm.js";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const say = (s = "") => process.stdout.write(`${s}\n`);

const HELP = `Warrant operator (testnet only)
  npm run operator -- init [--import-secret-env NAME]
  npm run operator -- deploy --cards <file> [--cards <file> ...] --registry C... --auditor-id N --token C...
                     [--wasm <path> | --local-build] [--out <instance file>] [--min-notice 60] [--grace 60]
                     [--profile transparency|br_judicial]   br_judicial: no public trail (sealed orders)
  npm run operator -- finalize-key          after the registry admin grants the manager role late
  npm run operator -- flag-late <id>
  npm run operator -- challenge <id>       check the published proofs; challenge the invalid ones on chain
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
  const p = parseCommandLine(process.argv.slice(2), ["local-build"]);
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
      const kp = operator();
      const texts = (p.opts.cards ?? []).map((f) => readFileSync(f, "utf8"));
      const cards = parseCards(texts.join("\n"));
      if (cards.length !== 3) throw new Error(`need exactly 3 guardian cards, found ${cards.length}`);
      if (new Set(cards.map((c) => c.address)).size !== 3) throw new Error("two cards have the same address");
      const registry = required(p, "registry");
      const token = required(p, "token");
      const auditorId = Number(required(p, "auditor-id"));
      const wasmPath = one(p, "wasm");
      if (wasmPath !== undefined && !existsSync(wasmPath)) throw new Error(`no wasm at ${wasmPath}`);
      const chosen = wasmPath === undefined ? defaultWarrantWasm(REPO_ROOT, { localBuild: one(p, "local-build") !== undefined }) : undefined;
      const wasm = chosen ? chosen.bytes : readFileSync(wasmPath!);
      const wasmSha = createHash("sha256").update(wasm).digest("hex");
      const pinned = warrantPins(REPO_ROOT).find((x) => x.sha256 === wasmSha);
      say(`warrant wasm ${wasm.length} bytes, sha256 ${wasmSha} (${chosen ? chosen.source : pinned ? `pinned build ${pinned.name}` : "not a pinned build: guardians and verify refuse it until it is pinned"})`);
      if (await wasmInstalled(wasmSha)) say("  already installed on testnet");
      else {
        const up = await uploadWasm(kp, wasm);
        say(`  uploaded: ${explorerTx(up.hash)}`);
      }
      const profile = profileFromArgs(p);
      say(profile.publicTrail ? `profile ${profile.name}: public trail` : `profile ${profile.name}: no public trail (no scope reveal, published deliveries, challenges or LATE flags on chain)`);
      const d = await deployWarrant(kp, { wasmHash: wasmSha, registry, auditorId, cards, profile, drand: QUICKNET, salt: randomBytes(32) });
      say(`deployed ${d.contractId}\n  ${explorerTx(d.tx.hash)}\n  ${explorerContract(d.contractId)}`);
      let grantTx: string | undefined;
      try {
        grantTx = (await grantManager(kp, registry, d.contractId)).hash;
        say(`registry manager role granted to the contract\n  ${explorerTx(grantTx)}`);
      } catch (err) {
        say(`could not grant the manager role as ${kp.publicKey()} (${errorMessage(err)}).`);
        say(`The registry admin must call: grant_role(${d.contractId}, "manager", <admin>) on ${registry}; until then the third confirmation leaves the key pending and finalize_key writes it later.`);
      }
      const out = one(p, "out") ?? instancePath(process.env, REPO_ROOT);
      const file: InstanceFile = {
        network: "testnet",
        networkPassphrase: "Test SDF Network ; September 2015",
        contract: d.contractId,
        deployedLedger: d.tx.ledger,
        deployTx: d.tx.hash,
        ...(grantTx ? { grantTx } : {}),
        wasmSha256: wasmSha,
        registry,
        auditorId,
        token,
        guardians: cards.map((c, i) => ({ index: i + 1, address: c.address, x25519: x25519ToText(c.x25519), label: c.label })),
        labels: {},
        documents: {},
      };
      saveInstance(out, file);
      say(`instance file written: ${out}`);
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

main().catch((err: unknown) => {
  process.stderr.write(`error: ${errorMessage(err)}\n`);
  process.exitCode = 1;
});
