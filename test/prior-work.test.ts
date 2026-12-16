/**
 * The prior-work comparison (scripts/prior-work-check.mjs), without network:
 * how it finds shared blocks, what it accepts as expected, and that the README
 * documents the command at the pinned commit. The comparison with Mandacaru
 * itself clones it: `npm run prior-work-check`.
 *
 * The prize the README declares for Mandacaru (scripts/prior-work-prize.mjs),
 * without network: the checks the script applies to a mainnet read, the
 * evidence it recorded, and the rule that the README says "won" only with the
 * escrow and the release transaction of that evidence. The read itself:
 * `npm run prior-work-prize`.
 *
 * Run: npm run test:repo
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");

type Run = { ours: string; theirs: string; oursFrom: number; oursTo: number; theirsFrom: number; theirsTo: number; text: string[] };
type PriorWork = {
  MANDACARU_COMMIT: string;
  BLOCK: number;
  SOROBAN_RELEASE_PROFILE: string[];
  sharedBlocks: (ours: { path: string; text: string }[], theirs: { path: string; text: string }[], n?: number) => Run[];
  expected: (run: Run) => string | null;
};
const load = async (): Promise<PriorWork> => (await import(pathToFileURL(join(ROOT, "scripts/prior-work-check.mjs")).href)) as PriorWork;

type Milestone = { amount: string; receiver: string; approved: boolean; released: boolean };
type Credit = { account: string; amount: string };
type PrizeEvidence = {
  network: string;
  takenAt: string;
  ledger: number;
  escrow: { contract: string; title: string; description: string; milestoneIndex: number; milestone: Milestone };
  release: { transaction: string; successful: boolean; contract: string; function: string; milestoneIndex: number; credited: Credit[] };
  links: { contract: string; transaction: string };
};
type Prize = {
  EVIDENCE: string;
  ESCROW_CONTRACT: string;
  RELEASE_TX: string;
  RECEIVER: string;
  TRACK_TITLE: string;
  TRACK_ID: string;
  problems: (doc: PrizeEvidence) => string[];
  comparable: (doc: PrizeEvidence) => unknown;
};
const loadPrize = async (): Promise<Prize> => (await import(pathToFileURL(join(ROOT, "scripts/prior-work-prize.mjs")).href)) as Prize;
const PRIZE = "contracts/warrant/evidence/prior-work-prize.json";
const recordedPrize = (): PrizeEvidence => JSON.parse(read(PRIZE)) as PrizeEvidence;
const copy = <T>(x: T): T => structuredClone(x);

const CLAIM = /\bwon\b|winner|winning/i;

/**
 * The README may claim a prize only in a paragraph that links the escrow
 * contract and the release transaction of the recorded evidence, names its
 * track and cites as the wallet only the receiver of the milestone; and only
 * when that evidence was read on mainnet and shows the milestone released.
 */
function prizeClaimProblems(readme: string, evidence: PrizeEvidence | undefined): string[] {
  const claims = readme.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, " ")).filter((p) => CLAIM.test(p));
  if (claims.length === 0) return [];
  if (!evidence) return [`the README claims a prize, but ${PRIZE} is missing`];
  const out: string[] = [];
  if (evidence.network !== "mainnet") out.push(`${PRIZE} was not read on mainnet`);
  const m = evidence.escrow.milestone;
  if (m.released !== true) out.push(`${PRIZE} does not show the milestone released`);
  if (!evidence.release.credited.some((c) => c.account === m.receiver)) out.push(`${PRIZE}: the release credits no USDC to the milestone's receiver`);
  for (const p of claims) {
    const at = `the paragraph "${p.slice(0, 60)}..."`;
    if (!p.includes(`(https://stellar.expert/explorer/public/contract/${evidence.escrow.contract})`)) out.push(`${at} does not link the escrow contract of the evidence`);
    if (!p.includes(`(https://stellar.expert/explorer/public/tx/${evidence.release.transaction})`)) out.push(`${at} does not link the release transaction of the evidence`);
    if (!p.includes(evidence.escrow.title)) out.push(`${at} does not name the track of the escrow, ${evidence.escrow.title}`);
    const wallets = [...p.matchAll(/\bG[A-Z2-7]{55}\b/g)].map((w) => w[0]);
    if (wallets.length === 0) out.push(`${at} cites no wallet`);
    for (const w of wallets) if (w !== m.receiver) out.push(`${at} cites ${w}, not the milestone's receiver`);
    if (!p.includes("npm run prior-work-prize")) out.push(`${at} does not give npm run prior-work-prize`);
  }
  return out;
}

const lines = (prefix: string, n: number): string => Array.from({ length: n }, (_, i) => `${prefix} line ${i + 1};`).join("\n");

test("prior work: a block counts from 6 shared lines, whitespace and blank lines aside, and a longer run is reported once", async () => {
  const pw = await load();
  assert.equal(pw.BLOCK, 6);
  const five = pw.sharedBlocks([{ path: "a.ts", text: lines("x", 5) }], [{ path: "b.ts", text: lines("x", 5) }]);
  assert.deepEqual(five, [], "5 shared lines are not a block");
  const theirs = `unrelated\n${lines("x", 9).replace(/;/g, ";   ").replace(/\n/g, "\n\n")}\nmore`;
  const runs = pw.sharedBlocks([{ path: "a.ts", text: `  ${lines("x", 9).replace(/ /g, "\t ")}\nours only` }], [{ path: "b.ts", text: theirs }]);
  assert.equal(runs.length, 1);
  assert.equal(runs[0]!.text.length, 9);
  assert.deepEqual([runs[0]!.oursFrom, runs[0]!.oursTo], [1, 9]);
  assert.deepEqual([runs[0]!.theirsFrom, runs[0]!.theirsTo], [2, 18]);
});

test("prior work: only the MIT license text and the Soroban release profile are expected; any other shared block is not", async () => {
  const pw = await load();
  const mit = read("LICENSE");
  const [license] = pw.sharedBlocks([{ path: "LICENSE", text: mit }], [{ path: "THIRD_PARTY.md", text: `# notices\n${mit.replace(/^Copyright.*$/m, "Copyright (c) someone else")}` }]);
  assert.ok(license && pw.expected(license), "the MIT text in a third-party notice is expected");
  const profile = pw.SOROBAN_RELEASE_PROFILE.join("\n");
  const [cargo] = pw.sharedBlocks([{ path: "contracts/x/Cargo.toml", text: `[package]\nname = "x"\n\n${profile}\n` }], [{ path: "contracts/y/Cargo.toml", text: `[package]\nname = "y"\n${profile}` }]);
  assert.ok(cargo && pw.expected(cargo), "the release profile in two Cargo.toml is expected");
  const [same] = pw.sharedBlocks([{ path: "src/a.ts", text: profile }], [{ path: "src/b.ts", text: profile }]);
  assert.equal(pw.expected(same!), null, "the same lines outside a Cargo.toml are not");
  const [code] = pw.sharedBlocks([{ path: "src/a.ts", text: lines("y", 6) }], [{ path: "src/b.ts", text: lines("y", 6) }]);
  assert.equal(pw.expected(code!), null, "shared code is never expected");
});

test("prior work: the README documents the comparison at the commit the script pins", async () => {
  const pw = await load();
  const readme = read("README.md").replace(/\s+/g, " ");
  const scripts = (JSON.parse(read("package.json")) as { scripts: Record<string, string> }).scripts;
  assert.equal(scripts["prior-work-check"], "node scripts/prior-work-check.mjs");
  assert.ok(readme.includes("npm run prior-work-check"), "README.md must give the command");
  assert.ok(readme.includes(`https://github.com/otavioturatti/mandacaru/tree/${pw.MANDACARU_COMMIT}`), "README.md must link Mandacaru at the pinned commit");
  assert.match(readme, /## Prior work and pre-existing code/);
});

test("prior work prize: the recorded evidence is a mainnet read that passes every check of the script", async () => {
  const pz = await loadPrize();
  assert.equal(pz.EVIDENCE, PRIZE);
  const doc = recordedPrize();
  assert.deepEqual(pz.problems(doc), []);
  assert.equal(doc.network, "mainnet");
  assert.equal(doc.escrow.contract, pz.ESCROW_CONTRACT);
  assert.equal(doc.escrow.title, pz.TRACK_TITLE);
  assert.equal(doc.escrow.description, pz.TRACK_ID);
  assert.deepEqual([doc.escrow.milestone.approved, doc.escrow.milestone.released, doc.escrow.milestone.receiver], [true, true, pz.RECEIVER]);
  assert.equal(doc.release.transaction, pz.RELEASE_TX);
  assert.equal(doc.links.contract, `https://stellar.expert/explorer/public/contract/${pz.ESCROW_CONTRACT}`);
  assert.equal(doc.links.transaction, `https://stellar.expert/explorer/public/tx/${pz.RELEASE_TX}`);
  const scripts = (JSON.parse(read("package.json")) as { scripts: Record<string, string> }).scripts;
  assert.equal(scripts["prior-work-prize"], "node scripts/prior-work-prize.mjs");
});

test("prior work prize: the script rejects another network, track, amount, receiver, transaction or a milestone not approved and released", async () => {
  const pz = await loadPrize();
  const base = recordedPrize();
  const broken: Array<[string, (d: PrizeEvidence) => void]> = [
    ["network", (d) => void (d.network = "testnet")],
    ["contract", (d) => void (d.escrow.contract = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75")],
    ["title", (d) => void (d.escrow.title = "Payments & RWA")],
    ["track id", (d) => void (d.escrow.description = "416b8847-8267-4aaf-b230-7c1817009fba")],
    ["amount", (d) => void (d.escrow.milestone.amount = "10000000")],
    ["approved", (d) => void (d.escrow.milestone.approved = false)],
    ["released", (d) => void (d.escrow.milestone.released = false)],
    ["receiver", (d) => void (d.escrow.milestone.receiver = "GC6T6GEPPAWOZXIOK6EMXLZ3DJDU4JBY4BV3ZWAWVSO57Q2Z2KN34RCZ")],
    ["transaction", (d) => void (d.release.transaction = "ab".repeat(32))],
    ["failed transaction", (d) => void (d.release.successful = false)],
    ["function", (d) => void (d.release.function = "fund_escrow")],
    ["milestone released", (d) => void (d.release.milestoneIndex = 0)],
    ["credit", (d) => void (d.release.credited = d.release.credited.filter((c) => c.account !== pz.RECEIVER))],
  ];
  for (const [what, edit] of broken) {
    const d = copy(base);
    edit(d);
    assert.ok(pz.problems(d).length > 0, `the script accepts a read with another ${what}`);
  }
});

test("prior work prize: between two reads only the time, the ledger and the entry's lifetime may change", async () => {
  const pz = await loadPrize();
  const base = recordedPrize();
  const later = copy(base);
  later.takenAt = "2027-01-01T00:00:00.000Z";
  later.ledger = base.ledger + 1000;
  assert.deepEqual(pz.comparable(later), pz.comparable(base));
  const changed = copy(base);
  changed.escrow.milestone.amount = "3500000001";
  assert.notDeepEqual(pz.comparable(changed), pz.comparable(base));
});

test("prior work prize: the README says won only with the escrow, the release transaction and the wallet of the mainnet evidence", () => {
  const ev = recordedPrize();
  const contract = `[contract](https://stellar.expert/explorer/public/contract/${ev.escrow.contract})`;
  const tx = `[released](https://stellar.expert/explorer/public/tx/${ev.release.transaction})`;
  const wallet = `\`${ev.escrow.milestone.receiver}\``;
  const ok = `Mandacaru won the ${ev.escrow.title} track: the escrow (${contract})\n${tx} the milestone to ${wallet}; \`npm run prior-work-prize\` reads it again.`;
  assert.deepEqual(prizeClaimProblems(ok, ev), []);
  assert.deepEqual(prizeClaimProblems("Mandacaru entered the track.", undefined), [], "no claim, no evidence needed");
  assert.equal(prizeClaimProblems(ok, undefined).length, 1, "a claim without the evidence");
  assert.ok(prizeClaimProblems(ok.replace(tx, "released"), ev).length > 0, "a claim without the release transaction");
  assert.ok(prizeClaimProblems(ok.replace(contract, "contract"), ev).length > 0, "a claim without the escrow");
  assert.ok(prizeClaimProblems(ok.replace(ev.escrow.milestone.receiver, "GC6T6GEPPAWOZXIOK6EMXLZ3DJDU4JBY4BV3ZWAWVSO57Q2Z2KN34RCZ"), ev).length > 0, "another wallet");
  assert.ok(prizeClaimProblems(`Mandacaru won.\n\n${ok.replace("won", "entered")}`, ev).length > 0, "a claim in a paragraph without the sources");
  const unreleased = copy(ev);
  unreleased.escrow.milestone.released = false;
  assert.ok(prizeClaimProblems(ok, unreleased).length > 0, "an evidence that shows no release");
  const testnet = copy(ev);
  testnet.network = "testnet";
  assert.ok(prizeClaimProblems(ok, testnet).length > 0, "an evidence not read on mainnet");
  assert.deepEqual(prizeClaimProblems(read("README.md"), ev), [], "README.md");
});
