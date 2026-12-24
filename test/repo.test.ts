/**
 * Repository hygiene. These tests read files, not the network:
 *
 *   - the testnet scripts of the Dec 15 gate live in examples/gate;
 *   - JSON vectors that carry test secrets live only in test-vectors/INSECURE;
 *   - no project text uses the em dash or the en dash;
 *   - the OpenZeppelin wasm files still match their SHA256SUMS;
 *   - the end-to-end tests start each command without a shell and in English.
 *
 * Run: npm run test:repo
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");
const exists = (path: string): boolean => existsSync(join(ROOT, path));

/** Tracked files plus new files git does not ignore, without deleted ones. */
function projectFiles(): string[] {
  const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: ROOT });
  return out
    .toString("utf8")
    .split("\0")
    .filter((p) => p.length > 0 && exists(p));
}

const BINARY = /\.(wasm|png|jpe?g|gif|ico|gz|tgz|zip|pdf)$/i;
/**
 * Text kept byte for byte: third-party code, and the #983 patches as offered
 * upstream (their context lines are OpenZeppelin's text, with its punctuation).
 */
const THIRD_PARTY = /^vendor\/|^upstream\/openzeppelin-983\/[^/]+\.patch$/;

function ownTextFiles(): string[] {
  return projectFiles().filter((p) => !BINARY.test(p) && !THIRD_PARTY.test(p));
}

const SECRET_KEYS = ["singleKeySecret", "sharesTestOnly", "complianceKeySecret"];
const INSECURE = "test-vectors/INSECURE";
const INSECURE_VECTORS = ["testnet-single-key.json", "testnet-quorum-key-id0.json", "testnet-mixed.json"];

/** Everything the runs wrote down: deployments, transaction lists, logs, wasm sums, the evidence (testnet, and the mainnet reads), the sealed-records run and the recorded demo. */
function recordedText(): string {
  return projectFiles()
    .filter((p) => /^gate\/(deployments|logs)\//.test(p) || /^contracts\/warrant\/evidence\//.test(p) || /^examples\/sealed-records\/evidence\//.test(p) || /^fixtures\/demo\//.test(p) || p === "wasm/SHA256SUMS" || p === "wasm/README.md" || p.startsWith("examples/gate/src/"))
    .map(read)
    .join("\n");
}

const TX_LINK = /https:\/\/stellar\.expert\/explorer\/(\w+)\/tx\/([0-9a-f]+)/g;

/** The mainnet evidence of the prior-work prize, written by `npm run prior-work-prize -- --write`. */
const PRIZE = "contracts/warrant/evidence/prior-work-prize.json";

/** The mainnet transactions a prize evidence vouches for: its release transaction, only when it was read on mainnet. */
function mainnetTransactionsOf(doc: { network?: unknown; release?: { transaction?: unknown } }): Set<string> {
  const tx = doc.release?.transaction;
  return doc.network === "mainnet" && typeof tx === "string" && /^[0-9a-f]{64}$/.test(tx) ? new Set([tx]) : new Set();
}

/** The mainnet reads behind the README's "Why now", written by `npm run market-reads -- --write`. */
const MARKET = "contracts/warrant/evidence/market-mainnet-dec22.json";

/** The mainnet transactions the market reads vouch for: the signing transaction they read, only when they were read on mainnet. */
function marketTransactionsOf(doc: { network?: unknown; signing?: { transaction?: unknown } }): Set<string> {
  const tx = doc.signing?.transaction;
  return doc.network === "mainnet" && typeof tx === "string" && /^[0-9a-f]{64}$/.test(tx) ? new Set([tx]) : new Set();
}

const recordedMainnetTransactions = (): Set<string> =>
  new Set([
    ...(exists(PRIZE) ? mainnetTransactionsOf(JSON.parse(read(PRIZE)) as Parameters<typeof mainnetTransactionsOf>[0]) : []),
    ...(exists(MARKET) ? marketTransactionsOf(JSON.parse(read(MARKET)) as Parameters<typeof marketTransactionsOf>[0]) : []),
  ]);

/**
 * Every explorer link in `body` points at testnet, or at a mainnet transaction
 * the prize evidence or the market reads recorded on mainnet, and at a full
 * transaction hash; every
 * 64-hex hash and every G or C strkey it cites is in `rec`, the recorded text.
 */
function citationProblems(body: string, rec: string, mainnet: Set<string>): { problems: string[]; links: number } {
  const problems: string[] = [];
  let links = 0;
  for (const m of body.matchAll(TX_LINK)) {
    links += 1;
    if (m[1] === "public") {
      if (!mainnet.has(m[2]!)) problems.push(`${m[0]}: a mainnet transaction that neither ${PRIZE} nor ${MARKET} records on mainnet`);
    } else if (m[1] !== "testnet") problems.push(`${m[0]}: not a testnet link`);
    if (m[2]!.length !== 64) problems.push(`${m[0]}: not a full transaction hash`);
  }
  for (const m of body.matchAll(/\b[0-9a-f]{64}\b/g)) {
    if (!rec.includes(m[0])) problems.push(`${m[0]}: not in the recorded runs (gate/, contracts/warrant/evidence/, fixtures/demo/, wasm/)`);
  }
  for (const m of body.matchAll(/\b[CG][A-Z2-7]{55}\b/g)) {
    if (!rec.includes(m[0])) problems.push(`${m[0]}: strkey not in the recorded runs`);
  }
  return { problems, links };
}

/** citationProblems for the file at `path`, against everything recorded. Returns the number of transaction links. */
function assertCitesOnlyRecordedData(path: string): number {
  const { problems, links } = citationProblems(read(path), recordedText(), recordedMainnetTransactions());
  assert.deepEqual(problems, [], path);
  return links;
}

test("a mainnet transaction link is accepted only when the prize evidence records it on mainnet", () => {
  const tx = "ab".repeat(32);
  const other = "cd".repeat(32);
  const link = (net: string, hash: string): string => `[tx](https://stellar.expert/explorer/${net}/tx/${hash})`;
  assert.deepEqual(citationProblems(link("testnet", tx), tx, new Set()).problems, [], "a recorded testnet transaction");
  assert.deepEqual(citationProblems(link("public", tx), tx, new Set([tx])).problems, [], "the release transaction of the evidence");
  assert.equal(citationProblems(link("public", other), `${tx} ${other}`, new Set([tx])).problems.length, 1, "another mainnet transaction, even one recorded elsewhere");
  assert.equal(citationProblems(link("futurenet", tx), tx, new Set([tx])).problems.length, 1, "neither testnet nor mainnet");
  assert.equal(mainnetTransactionsOf({ network: "testnet", release: { transaction: tx } }).size, 0, "an evidence read on another network vouches for nothing");
  assert.equal(mainnetTransactionsOf({ network: "mainnet", release: { transaction: "ab" } }).size, 0, "nor one with a partial hash");
  const prize = JSON.parse(read(PRIZE)) as { network: string; release: { transaction: string } };
  assert.equal(prize.network, "mainnet");
  assert.ok(recordedMainnetTransactions().has(prize.release.transaction));
});

test("a mainnet transaction link is accepted when the market reads record it on mainnet, and still rejected when nothing records it", () => {
  const tx = "ef".repeat(32);
  const other = "cd".repeat(32);
  const link = (hash: string): string => `[tx](https://stellar.expert/explorer/public/tx/${hash})`;
  const vouched = marketTransactionsOf({ network: "mainnet", signing: { transaction: tx } });
  assert.deepEqual(citationProblems(link(tx), tx, vouched).problems, [], "the signing transaction of the market reads");
  assert.equal(citationProblems(link(other), `${tx} ${other}`, vouched).problems.length, 1, "a mainnet transaction recorded nowhere as mainnet");
  assert.equal(citationProblems(link(other), `${tx} ${other}`, new Set()).problems.length, 1, "with no mainnet record at all");
  assert.equal(marketTransactionsOf({ network: "testnet", signing: { transaction: tx } }).size, 0, "market reads taken on another network vouch for nothing");
  assert.equal(marketTransactionsOf({ network: "mainnet", signing: { transaction: "ef" } }).size, 0, "nor ones with a partial hash");
  const market = JSON.parse(read(MARKET)) as { network: string; signing: { transaction: string } };
  assert.equal(market.network, "mainnet");
  const prize = JSON.parse(read(PRIZE)) as { release: { transaction: string } };
  assert.deepEqual([...recordedMainnetTransactions()].sort(), [prize.release.transaction, market.signing.transaction].sort());
});

test("gate_readme_cites_only_recorded_transactions", () => {
  assert.ok(assertCitesOnlyRecordedData("examples/gate/README.md") >= 30);
});

test("evidence_page_cites_only_recorded_transactions", () => {
  // The history of the testnet runs moved from the README to docs/EVIDENCE.md.
  assert.ok(exists("docs/EVIDENCE.md"), "docs/EVIDENCE.md is missing");
  assert.ok(assertCitesOnlyRecordedData("docs/EVIDENCE.md") >= 40);
  // The pages for an issuer and on the key's lifecycle cite only recorded runs too.
  for (const doc of ["docs/ISSUERS.md", "docs/KEY_LIFECYCLE.md"]) assert.ok(assertCitesOnlyRecordedData(doc) >= 3, doc);
});

test("gate_scripts_live_in_examples", () => {
  assert.equal(exists("packages/gate"), false, "packages/gate should have moved to examples/gate");
  for (const f of ["package.json", "tsconfig.json", "README.md", "src/net.ts", "src/cycle.ts", "src/check-mainnet.ts"]) {
    assert.ok(exists(`examples/gate/${f}`), `examples/gate/${f} is missing`);
  }
  const pkg = JSON.parse(read("package.json")) as { workspaces: string[]; scripts: Record<string, string> };
  assert.ok(pkg.workspaces.includes("examples/gate"), "examples/gate must be an npm workspace");
  assert.ok(!pkg.workspaces.includes("packages/gate"), "packages/gate is no longer a workspace");
  for (const [name, cmd] of Object.entries(pkg.scripts)) {
    for (const m of cmd.matchAll(/(?:^|\s)((?:packages|examples)\/[\w./-]+\.ts)\b/g)) {
      assert.ok(exists(m[1]!), `script ${name} points at a missing file: ${m[1]}`);
    }
  }
});

test("gate_readme_lists_what_each_script_proves", () => {
  const readme = read("examples/gate/README.md");
  const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
  for (const name of Object.keys(pkg.scripts).filter((s) => s.startsWith("gate:"))) {
    assert.ok(readme.includes(`npm run ${name}`), `examples/gate/README.md does not explain npm run ${name}`);
  }
});

test("secret_test_vectors_are_quarantined", () => {
  const warning = read(`${INSECURE}/README.md`);
  assert.match(warning, /INSECURE/);
  assert.match(warning, /never/i);
  for (const f of INSECURE_VECTORS) {
    const body = read(`${INSECURE}/${f}`);
    assert.ok(SECRET_KEYS.some((k) => body.includes(`"${k}"`)), `${f} should be the secret-bearing vector`);
  }
  for (const p of projectFiles().filter((f) => f.endsWith(".json") && !f.startsWith(`${INSECURE}/`))) {
    const body = read(p);
    for (const k of SECRET_KEYS) assert.ok(!body.includes(`"${k}"`), `${p} carries ${k} outside ${INSECURE}`);
  }
});

test("no_em_or_en_dash_in_project_text", () => {
  // Built from code points so this file does not contain the characters it bans.
  const dashes = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`);
  const offenders: string[] = [];
  for (const p of ownTextFiles()) {
    const body = read(p);
    body.split("\n").forEach((line, i) => {
      if (dashes.test(line)) offenders.push(`${p}:${i + 1}`);
    });
  }
  assert.deepEqual(offenders, []);
});

test("oz_wasm_files_match_their_sha256sums", () => {
  const sums = read("wasm/SHA256SUMS").trim().split("\n");
  assert.equal(sums.length, 3);
  for (const line of sums) {
    const [hash, file] = line.split(/\s+/);
    const actual = createHash("sha256").update(readFileSync(join(ROOT, "wasm", file!))).digest("hex");
    assert.equal(actual, hash, `wasm/${file}`);
  }
});

test("license_reuse_and_security_policy", () => {
  const license = read("LICENSE");
  assert.match(license, /^MIT License/);
  assert.match(license, /Permission is hereby granted, free of charge/);
  const reuse = read("REUSE.md");
  for (const s of ["v0.8.0", "stellar contract fetch", "mainnet", "aad1706", "MIT", "Mandacaru", "Drand-Relay"]) {
    assert.ok(reuse.includes(s), `REUSE.md must mention ${s}`);
  }
  const security = read("SECURITY.md");
  assert.match(security, /Report a vulnerability/);
  assert.match(security, /testnet \*\*only\*\*|testnet only/i);
  assert.match(security, /INSECURE/);
  const editorconfig = read(".editorconfig");
  assert.match(editorconfig, /^root = true$/m);
  assert.match(editorconfig, /^end_of_line = lf$/m);
});

test("gitattributes_checks_text_out_with_lf_everywhere", () => {
  // .editorconfig says lf; without this, Git for Windows checks text out with CRLF
  // and the checks that read files line by line see a different text.
  assert.match(read(".gitattributes"), /^\* text=auto eol=lf$/m);
  assert.match(read(".gitattributes"), /^\*\.wasm binary$/m);
});

test("gitignore_keeps_state_and_secrets_out", () => {
  const ignored = read(".gitignore").split("\n").map((l) => l.trim());
  for (const p of [".state/", "node_modules/", "target/", ".env", ".env.*", ".warrant/", ".warrant-demo/", "warrant-report.html"]) {
    assert.ok(ignored.includes(p), `.gitignore must list ${p}`);
  }
  const leaked = projectFiles().filter((f) => /(^|\/)\.state\//.test(f) || /(^|\/)\.env(\.|$)/.test(f));
  assert.deepEqual(leaked, []);
});

test("no_stellar_secret_seed_in_project_files", () => {
  const offenders = ownTextFiles().filter((p) => /\bS[A-Z2-7]{55}\b/.test(read(p)));
  assert.deepEqual(offenders, []);
});

const DOCS = ["README.md", "docs/REFERENCE.md", "REUSE.md", "SECURITY.md", "docs/PROTOCOL.md", "docs/THREAT_MODEL.md", "docs/INTERNAL_REVIEW.md", "docs/COSTS.md", "docs/EVIDENCE.md", "packages/guardian/README.md", "wasm/README.md", "examples/gate/README.md", "fixtures/demo/README.md", "test-vectors/INSECURE/README.md", "wasm/warrant/README.md", "docs/ADOPTION.md", "wasm/oz-983/README.md", "upstream/openzeppelin-983/README.md", "examples/sealed-records/README.md"];

test("relative_markdown_links_resolve", () => {
  const broken: string[] = [];
  for (const doc of [...DOCS, "docs/ISSUERS.md", "docs/KEY_LIFECYCLE.md", "docs/MARKET.md", "docs/PRIOR_ART.md", "docs/GUARDIAN-TERMS.md"].filter(exists)) {
    for (const m of read(doc).matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = m[1]!;
      if (/^(https?:|mailto:|#)/.test(target)) continue;
      const path = join(dirname(doc), target.split("#")[0]!);
      if (!exists(path)) broken.push(`${doc}: ${target}`);
    }
  }
  assert.deepEqual(broken, []);
});

test("protocol_doc_matches_the_code", () => {
  const protocol = read("docs/PROTOCOL.md");
  const code = ["packages/core/src/proofs.ts", "packages/core/src/delivery.ts", "packages/core/src/wire.ts", "packages/core/src/orders.ts", "packages/core/src/reshare.ts", "contracts/warrant/src/proofs.rs"]
    .map(read)
    .join("\n");
  const inDoc = new Set(protocol.match(/WARRANT_[A-Z0-9_]+_V1/g) ?? []);
  const inCode = new Set(code.match(/"WARRANT_[A-Z0-9_]+_V1"/g)?.map((s) => s.slice(1, -1)) ?? []);
  for (const d of inDoc) assert.ok(inCode.has(d) || /ENVELOPE|DKG_SHARE/.test(d), `docs/PROTOCOL.md names ${d}, the code does not`);
  for (const d of ["WARRANT_DKG_POK_V1", "WARRANT_AUTHORITY_POP_V1", "WARRANT_DLEQ_V1", "WARRANT_DELIVERY_V1"]) {
    assert.ok(inCode.has(d), `${d} is no longer in the code`);
    assert.ok(inDoc.has(d), `docs/PROTOCOL.md must document ${d}`);
  }
  // Reviewer B: the blocker for D-auditor and clawback is that nobody has k, not k mod q.
  assert.match(protocol, /nobody has `k`/);
  assert.match(protocol, /2\^-127/);
  assert.match(protocol, /412,693,039/);
  const threat = read("docs/THREAT_MODEL.md");
  for (const s of ["collude", "LATE", "WrongPoint", "OutOfScope", "Out of scope"]) assert.ok(threat.includes(s), `THREAT_MODEL.md must cover ${s}`);
});

type Pin = { name: string; commit: string; crate: string; artifact: string; sha256: string; stellarCli: string; network: string; contracts: string[] };

test("every_deployed_wasm_is_pinned_to_a_commit", () => {
  const pins = (JSON.parse(read("deployments/warrant-wasm.json")) as { pins: Pin[] }).pins;
  assert.ok(pins.length >= 5);
  const recorded = recordedText();
  const names = new Set<string>();
  for (const p of pins) {
    assert.ok(!names.has(p.name), `duplicate pin ${p.name}`);
    names.add(p.name);
    assert.match(p.commit, /^[0-9a-f]{40}$/, `${p.name}: full commit hash`);
    assert.match(p.sha256, /^[0-9a-f]{64}$/, `${p.name}: sha256`);
    assert.equal(p.network, "testnet", `${p.name}: testnet only`);
    assert.match(p.stellarCli, /^\d+\.\d+\.\d+$/);
    // The commit is in this history and has the crate (CI checks out with full history).
    execFileSync("git", ["cat-file", "-e", `${p.commit}:${p.crate}/Cargo.toml`], { cwd: ROOT });
    assert.ok(recorded.includes(p.sha256), `${p.name}: ${p.sha256} is not in the recorded deployment logs`);
    for (const c of p.contracts) {
      assert.match(c, /^C[A-Z2-7]{55}$/);
      assert.ok(recorded.includes(c), `${p.name}: contract ${c} is not in the recorded deployment logs`);
    }
  }
});

test("ci_runs_every_check", () => {
  const ci = read(".github/workflows/ci.yml");
  for (const step of [
    "cargo fmt --check",
    "cargo clippy --all-targets -- -D warnings",
    "cargo test --release",
    "contracts/warrant",
    "contracts/grumpkin-bench",
    "npm ci",
    "npm run typecheck",
    "npm test",
    "npm run test:repo",
    "npm run coverage",
    "node scripts/check-wasm-pins.mjs",
    "sha256sum -c SHA256SUMS",
    "fetch-depth: 0",
    "npm run demo -- --offline",
    "npm run verify -- --snapshot fixtures/demo/snapshot.json",
  ]) {
    assert.ok(ci.includes(step), `ci.yml must run: ${step}`);
  }
  // Same toolchain that produced the deployed wasm.
  assert.ok(ci.includes("1.100.1"), "Rust 1.100.1");
  const cli = [...new Set((JSON.parse(read("deployments/warrant-wasm.json")) as { pins: Pin[] }).pins.map((p) => p.stellarCli))];
  for (const v of cli) assert.ok(ci.includes(`v${v}/stellar-cli-${v}-x86_64-unknown-linux-gnu.tar.gz`), `ci.yml must install stellar-cli ${v}`);
  assert.match(ci, /sha256sum -c/);
  assert.match(ci, /^permissions:\n  contents: read$/m);
  assert.ok(!/secrets\./.test(ci), "CI needs no secrets");
  // The coverage gate lives in package.json and covers packages/core.
  const coverage = (JSON.parse(read("package.json")) as { scripts: Record<string, string> }).scripts.coverage!;
  assert.match(coverage, /--test-coverage-include=packages\/core\/src/);
  assert.match(coverage, /--test-coverage-lines=\d+/);
});

/**
 * The guides sent to the guardians (guardioes/*.md, *.txt) use exactly these commands. The assistant guide also
 * says that without a terminal approve, extend and reshare act only with `--confirm <code>`, and to run the line
 * the command prints (packages/guardian/test/cli.test.ts checks that line).
 */
const GUIDE_REPO = "https://github.com/otavioturatti/warrant.git";
const GUIDE_COMMANDS = [
  `git clone ${GUIDE_REPO}`,
  "cd warrant",
  "cd ~/warrant",
  "git pull",
  "npm ci",
  "npm run guardian -- init --label",
  "npm run guardian -- init",
  "npm run guardian -- status",
  "npm run guardian -- next --wait 15m",
  "npm run guardian -- review <warrantId>",
  "npm run guardian -- approve <warrantId>",
  "npm run guardian -- reject <warrantId>",
  "npm run guardian -- next",
  "npm run guardian -- --help",
  "--confirm <code>",
  "npm.cmd",
];

test("readme_guardian_commands_match_the_guides", () => {
  const readme = read("README.md");
  const reference = read("docs/REFERENCE.md");
  for (const c of GUIDE_COMMANDS) assert.ok(reference.includes(c), `docs/REFERENCE.md must show: ${c}`);
  assert.match(reference, /^npm run guardian$/m, "docs/REFERENCE.md must show the bare `npm run guardian`");
  for (const m of `${readme}\n${reference}`.matchAll(/git clone (\S+)/g)) assert.equal(m[1], GUIDE_REPO, "every clone line must use the guides' URL");
  assert.match(readme, /^## Guardians$/m);
  // The reference instance's guardians, as the event asks: three different people on their own
  // computers, the two besides the author not on the team; no placeholder rows before the ceremony.
  const guardians = readme.slice(readme.indexOf("\n## Guardians\n")).split(/\n## /)[1]!.replace(/\s+/g, " ");
  for (const s of ["three different people", "their own computer", "their own testnet account", "wrote no code", "not team members", "solo entry"]) {
    assert.ok(guardians.includes(s), `README.md, Guardians, must say: ${s}`);
  }
  assert.doesNotMatch(readme, /to be filled/i, "README.md must not show placeholder rows");
});

test("readme_claims_stay_within_the_evidence", () => {
  // Markdown wraps lines: compare phrases with whitespace collapsed.
  const readme = read("README.md").replace(/\s+/g, " ");
  for (const s of [
    "SDF's meeting notes summarize Alex Voto's view",
    "the only public mainnet deployment we found",
  ]) {
    assert.ok(readme.includes(s), `README.md must say: ${s}`);
  }
  const reference = read("docs/REFERENCE.md").replace(/\s+/g, " ");
  for (const s of ["Not in this version", "Not provable from outside"]) assert.ok(reference.includes(s), `docs/REFERENCE.md must say: ${s}`);
  for (const s of [
    "the only confidential token on stellar mainnet",
    "first threshold decryption on stellar",
    "custodians do not decrypt",
    "nobody can hold back the trail",
    "every delivery is proved on chain",
  ]) {
    for (const body of [readme, reference]) assert.ok(!body.toLowerCase().includes(s), `README.md and docs/REFERENCE.md must not say: ${s}`);
  }
  for (const name of ["CipherProtocol", "IPTF", "Fairblock", "Sealmarket", "Obiba Confidential"]) {
    assert.ok(read("docs/PRIOR_ART.md").includes(name), `prior art must name ${name}`);
  }
  assert.ok(assertCitesOnlyRecordedData("README.md") >= 8);
  assert.ok(assertCitesOnlyRecordedData("docs/REFERENCE.md") >= 10);
});

test("the end-to-end tests start each command without a shell, in English, from the file its npm script runs", () => {
  // Through a shell, cmd.exe on Windows splits an argument with spaces (--label "e2e guardian 1") into
  // words; and on a system in Portuguese the guardian would answer in Portuguese, while these tests read
  // its English output.
  const scripts = (JSON.parse(read("package.json")) as { scripts: Record<string, string> }).scripts;
  const files = projectFiles().filter((p) => /^packages\/[^/]+\/test\/e2e\/[^/]+\.e2e\.ts$/.test(p));
  assert.ok(files.length >= 3, files.join(", "));
  for (const f of files) {
    const src = read(f);
    if (!/\bspawn\(/.test(src)) continue;
    assert.doesNotMatch(src, /[{,]\s*shell\s*:/, `${f} starts a command through a shell`);
    assert.doesNotMatch(src, /spawn\(npm\b/, `${f} starts npm (npm.cmd needs a shell on Windows)`);
    if (/"guardian"/.test(src)) assert.match(src, /WARRANT_LANG: "en"/, `${f} runs the guardian without WARRANT_LANG: "en"`);
    for (const [, name, entry] of src.matchAll(/\b(guardian|authority|operator): "(packages\/[^"]+\.ts)"/g)) {
      assert.equal(scripts[name!], `tsx ${entry}`, `${f}: ${name} is not the file npm run ${name} runs`);
    }
  }
});
