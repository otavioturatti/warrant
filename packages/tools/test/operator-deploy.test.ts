/**
 * npm run operator -- deploy, before it touches the network (audit of Dec 18,
 * F12): the options are checked, an instance file that already names a
 * deployed contract is not replaced without --force, an unpinned wasm gets no
 * registry role without asking for it, and the operator sees a summary of
 * what the deploy does before confirming it. planDeploy reads only local
 * files; nothing here calls the network. It reads them in a repository root
 * of the test's own, with this repository's pins and pinned copies: a local
 * build in contracts/warrant/target (an old one, or one of a change not
 * pinned yet) does not change what these tests see.
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { Keypair } from "@stellar/stellar-sdk";
import { x25519Keypair } from "@warrant/core";
import { formatCard, warrantPins } from "@warrant/chain";

import { parseCommandLine } from "../../cli/src/args.js";
import { deploySummary, planDeploy } from "../../cli/src/deploy-plan.js";
import { defaultWarrantWasm } from "../../cli/src/wasm.js";
import { REPO_ROOT } from "../src/infra.js";

const REGISTRY = "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU";
const TOKEN = "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO";

interface Setup {
  dir: string;
  /** The root planDeploy reads: deployments/warrant-wasm.json and wasm/warrant/ of this repository, and no contracts/warrant/target. */
  root: string;
  cards: string[];
  deployed: string;
}

function setup(): Setup {
  const dir = mkdtempSync(join(tmpdir(), "warrant-deploy-plan-"));
  const root = join(dir, "repo");
  mkdirSync(join(root, "deployments"), { recursive: true });
  copyFileSync(join(REPO_ROOT, "deployments", "warrant-wasm.json"), join(root, "deployments", "warrant-wasm.json"));
  cpSync(join(REPO_ROOT, "wasm", "warrant"), join(root, "wasm", "warrant"), { recursive: true });
  const cards = ["Ana", "Bia", "Caio"].map((label, i) => {
    const f = join(dir, `card-${i + 1}.txt`);
    writeFileSync(f, `${formatCard({ address: Keypair.random().publicKey(), x25519: x25519Keypair().publicKey, label })}\n`);
    return f;
  });
  // An instance file that names a deployed contract, as reference/testnet.json does.
  const deployed = join(dir, "testnet.json");
  copyFileSync(join(REPO_ROOT, "reference", "testnet.json"), deployed);
  return { dir, root, cards, deployed };
}

const argv = (cards: string[], ...more: string[]) => ["deploy", ...cards.flatMap((c) => ["--cards", c]), "--registry", REGISTRY, "--auditor-id", "7", "--token", TOKEN, ...more];
const plan = (s: Setup, args: string[], env: Record<string, string> = {}) => planDeploy(parseCommandLine(args, ["local-build", "force", "yes", "grant-unpinned"]), { root: s.root, env });

test("operator deploy refuses to replace an instance file that names a deployed contract, unless --out names another file or --force is given", () => {
  const s = setup();
  // The contract the copied reference file names (it changes with each reference deploy).
  const named = String((JSON.parse(readFileSync(s.deployed, "utf8")) as { contract: unknown }).contract);
  try {
    assert.throws(() => plan(s, argv(s.cards), { WARRANT_INSTANCE: s.deployed }), new RegExp(`already names the deployed instance ${named.slice(0, 8)}.*--out <file>.*--force`, "s"));
    const other = join(s.dir, "new.json");
    assert.equal(plan(s, argv(s.cards, "--out", other), { WARRANT_INSTANCE: s.deployed }).out, other);
    const forced = plan(s, argv(s.cards, "--force"), { WARRANT_INSTANCE: s.deployed });
    assert.equal(forced.out, s.deployed);
    assert.equal(forced.replaces, named);
    assert.match(deploySummary(forced).join("\n"), new RegExp(`REPLACES the instance file of ${named.slice(0, 8)}`));
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("operator deploy refuses unknown options, extra arguments and an auditor id that is not a u32", () => {
  const s = setup();
  const out = ["--out", join(s.dir, "new.json")];
  try {
    assert.throws(() => plan(s, argv(s.cards, "--outt", "x", ...out)), /unknown option --outt/);
    assert.throws(() => plan(s, [...argv(s.cards, ...out), "stray"]), /unexpected argument stray/);
    for (const bad of ["", " 7", "-1", "7.5", "0x10", "4294967296"]) {
      const args = argv(s.cards, ...out);
      args[args.indexOf("--auditor-id") + 1] = bad;
      assert.throws(() => plan(s, args), /--auditor-id needs a whole number from 0 to 4294967295/, JSON.stringify(bad));
    }
    assert.equal(plan(s, argv(s.cards, ...out)).auditorId, 7);
    assert.equal(plan(s, argv(s.cards, "--profile", "br_judicial", ...out)).profile.publicTrail, false);
    assert.throws(() => plan(s, argv(s.cards, "--profile", "secret", ...out)), /unknown profile secret/);
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

// Verification of Dec 20, N3: --force=no replaced a deployed instance file and --yes=no skipped the confirmation.
test("a flag takes no value: --force=no, --yes=false and the like are refused, not read as yes", () => {
  const flags = ["local-build", "force", "yes", "grant-unpinned"];
  for (const f of flags) {
    for (const v of ["no", "false", "0", "", "true"]) assert.throws(() => parseCommandLine(["deploy", `--${f}=${v}`], flags), new RegExp(`--${f} is a flag and takes no value`), `--${f}=${v}`);
  }
  assert.deepEqual(parseCommandLine(["deploy", "--force", "--out=x.json"], flags).opts, { force: ["true"], out: ["x.json"] }, "an option with a value still takes --name=value");
  const s = setup();
  try {
    assert.throws(() => plan(s, argv(s.cards, "--force=no"), { WARRANT_INSTANCE: s.deployed }), /--force is a flag and takes no value/);
    assert.throws(() => plan(s, argv(s.cards, "--yes=no", "--out", join(s.dir, "new.json"))), /--yes is a flag and takes no value/);
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("operator deploy of a wasm that is not pinned gets no registry role unless --grant-unpinned, and the summary says so", () => {
  const s = setup();
  const out = ["--out", join(s.dir, "new.json")];
  const wasm = join(s.dir, "other.wasm");
  writeFileSync(wasm, Buffer.from("\0asm\x01\0\0\0not a pinned build", "binary"));
  try {
    const p = plan(s, argv(s.cards, "--wasm", wasm, ...out));
    assert.equal(p.pinned, null);
    assert.equal(p.registryRole, false);
    assert.match(deploySummary(p).join("\n"), /NOT a pinned build.*no registry role/s);
    const asked = plan(s, argv(s.cards, "--wasm", wasm, "--grant-unpinned", ...out));
    assert.equal(asked.registryRole, true);
    const pinned = plan(s, argv(s.cards, ...out));
    assert.notEqual(pinned.pinned, null);
    assert.equal(pinned.registryRole, true);
    const text = deploySummary(pinned).join("\n");
    for (const part of [REGISTRY, TOKEN, "auditor id 7", "grants the instance the registry's manager role", join(s.dir, "new.json")]) assert.ok(text.includes(part), `${part} missing from:\n${text}`);
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

// Verification of Dec 20, N11 (c): deploy took the last contracts/warrant pin whatever it was for.
test("deploy with no --wasm uploads the last current instance build, not a later gate, bench or superseded pin", () => {
  const root = mkdtempSync(join(tmpdir(), "warrant-opwasm-role-"));
  try {
    const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
    const builds = { instance: Buffer.from("\0asm instance"), bench: Buffer.from("\0asm bench"), gate: Buffer.from("\0asm gate"), old: Buffer.from("\0asm old") };
    mkdirSync(join(root, "deployments"));
    mkdirSync(join(root, "wasm/warrant"), { recursive: true });
    for (const b of Object.values(builds)) writeFileSync(join(root, "wasm/warrant", `warrant-${sha(b).slice(0, 8)}.wasm`), b);
    const pin = (name: keyof typeof builds, more: object) => ({ name, crate: "contracts/warrant", sha256: sha(builds[name]), commit: "0".repeat(40), ...more });
    const pins = [pin("instance", { role: "instance" }), pin("bench", { role: "bench" }), pin("gate", { role: "gate" }), pin("old", { role: "instance", supersededBy: "instance" })];
    writeFileSync(join(root, "deployments/warrant-wasm.json"), JSON.stringify({ pins }));
    const w = defaultWarrantWasm(root);
    assert.equal(w.sha256, sha(builds.instance), w.source);
    assert.equal(w.source, "pinned build instance");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// Verification of Dec 20, N11 (c): a new pin with no role would count as a current instance build. A guard on the data,
// green today: whoever adds a pin must say what it is for.
test("every contracts/warrant pin of the repository says what it is for", () => {
  const pins = warrantPins(REPO_ROOT);
  assert.ok(pins.length > 0);
  for (const p of pins) assert.ok(p.role === "instance" || p.role === "gate" || p.role === "bench", `${p.name}: no role in deployments/warrant-wasm.json`);
});
