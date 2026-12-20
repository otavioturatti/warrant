/**
 * npm run verify: an independent verifier that only reads the network.
 *
 *   npm run verify                          the demo instance (.warrant-demo/instance.json) if there is one,
 *                                           else reference/testnet.json: setup and every warrant
 *   npm run verify -- --setup               DKG proofs, K = sum of A_j0, K_i, registry key == K
 *   npm run verify -- --warrant <id>        votes, deliveries, scope, publication, violations
 *   npm run verify -- --evidence <file>     an authority's evidence package against the chain
 *   npm run verify -- --reference           the reference instance with the three real guardians
 *   npm run verify -- --watch [seconds]     keep reading and print what changes (Ctrl+C stops)
 *   npm run verify -- --snapshot <file>     verify a recorded snapshot, no network (fixtures/demo)
 *   npm run verify -- --archive <file>      transfers older than the RPC's 7 days from npm run archive's file
 *
 * Instance: one of --instance <file>, --contract C... [--token C...], --reference or --snapshot. Exit code 0
 * when every fact was checked and the records are consistent (misbehaviour that
 * the contract recorded is a warning, not a failure), 1 when something does not
 * check, 2 on bad usage or an unreadable instance file, 3 when nothing failed
 * but some fact could not be checked (a SKIP line says which and what to run):
 * the run is incomplete, never a success. With --evidence: 0 only for
 * ACCEPTED, 1 for REJECTED, 3 for PENDING (a fact not checkable yet, such as
 * a scope still sealed).
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { errorMessage, explorerContract, loadInstance, tokenPins, type Instance, type TokenPins } from "@warrant/chain";

import { ArchiveTransferLookup, loadArchive } from "../../guardian/src/archive.js";
import { evidenceChecks, setupChecks, warrantChecks, type CheckLine, type Evidence, type Pinned } from "./checks.js";
import { collect, type CollectOptions, type InstanceInfo, type InstanceReader } from "./collect.js";
import { readEvidence } from "./evidence.js";
import { pinnedBuilds } from "./facts.js";
import { REPO_ROOT, demoDir } from "./infra.js";
import { LiveReader, infoOf } from "./live.js";
import { parseSnapshot, type Snapshot } from "./snapshot.js";
import { bold, checkLine, dim, green, red, tally, yellow, type Sink } from "./ui.js";

export interface VerifyArgs {
  setup: boolean;
  warrants: number[];
  evidence?: string;
  reference: boolean;
  /** Seconds between reads. */
  watch?: number;
  /** Stop watching after this many reads (tests). */
  rounds?: number;
  contract?: string;
  token?: string;
  instance?: string;
  snapshot?: string;
  /** The token's event archive (npm run archive), for transfers the RPC no longer has. */
  archive?: string;
}

export interface VerifyDeps {
  out: Sink;
  root: string;
  env: Record<string, string | undefined>;
  /** A reader for an instance (live: the testnet RPC). */
  reader: (info: InstanceInfo) => { reader: InstanceReader; info: InstanceInfo };
  sleep: (ms: number) => Promise<void>;
  /** The token of the event archive given with --archive: it is used only for that token's transfers. */
  archiveToken?: string;
}

export function parseVerifyArgs(argv: string[]): VerifyArgs {
  const a: VerifyArgs = { setup: false, warrants: [], reference: false };
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i]!;
    const value = (name: string) => {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new Error(`${name} needs a value`);
      return v;
    };
    switch (k) {
      case "--setup":
        a.setup = true;
        break;
      case "--warrant": {
        const id = Number(value("--warrant"));
        if (!Number.isInteger(id) || id < 1) throw new Error("--warrant needs a warrant id (1, 2, ...)");
        a.warrants.push(id);
        break;
      }
      case "--evidence":
        a.evidence = value("--evidence");
        break;
      case "--reference":
        a.reference = true;
        break;
      case "--watch": {
        const next = argv[i + 1];
        a.watch = next !== undefined && /^\d+$/.test(next) ? Number(argv[++i]) : 30;
        break;
      }
      case "--contract":
        a.contract = value("--contract");
        break;
      case "--token":
        a.token = value("--token");
        break;
      case "--instance":
        a.instance = value("--instance");
        break;
      case "--snapshot":
        a.snapshot = value("--snapshot");
        break;
      case "--archive":
        a.archive = value("--archive");
        break;
      default:
        throw new Error(`unknown option ${k} (npm run verify -- --help)`);
    }
  }
  // Combinations that would check less than they seem to are refused (verification of Dec 20, N5).
  const sources = (["contract", "instance", "reference", "snapshot"] as const).filter((n) => (n === "reference" ? a.reference : a[n] !== undefined));
  if (sources.length > 1) throw new Error(`give one instance: ${sources.map((n) => `--${n}`).join(" and ")} name different things`);
  if (a.token !== undefined && a.contract === undefined) throw new Error("--token goes with --contract: an instance file or a snapshot names its own token");
  if (a.watch !== undefined && a.evidence !== undefined) throw new Error("--watch gives no verdict: check --evidence without --watch");
  if (a.watch !== undefined && a.snapshot !== undefined) throw new Error("--watch reads the network again and again: a --snapshot does not change");
  return a;
}

const sectionHead = (out: Sink, text: string) => {
  out("");
  out(bold(text));
};

function printLines(out: Sink, lines: CheckLine[]): void {
  for (const l of lines) out(checkLine(l));
}

/** Exit code of a run whose lines failed nowhere but left some fact unchecked. */
export const INCOMPLETE = 3;

function summary(out: Sink, lines: CheckLine[]): number {
  const t = tally(lines);
  out("");
  out(
    `${t.ok + t.warn + t.fail} facts checked: ${green(`${t.ok} ok`)}, ${t.warn ? yellow(`${t.warn} warnings`) : "0 warnings"} (misbehaviour or lateness the contract recorded, or a superseded build), ${t.fail ? red(`${t.fail} failed`) : "0 failed"}${
      t.unchecked ? `; ${bold(yellow(`${t.unchecked} NOT checked`))} (the SKIP lines: the run is incomplete, not a success)` : ""
    }`,
  );
  return t.fail > 0 ? 1 : t.unchecked > 0 ? INCOMPLETE : 0;
}

/** The instance to read: --instance, --contract, --reference, the demo's, or the reference file. */
/**
 * `missing` with `notYet`: the instance file says contract null (the reference instance before its guardians
 * run it), the one case --reference exits 0 for. Without it: no file, or a file that is unreadable, of another
 * network or malformed, an error.
 */
export async function resolveInstance(a: Pick<VerifyArgs, "contract" | "token" | "instance" | "reference">, d: VerifyDeps): Promise<{ info: InstanceInfo; source: string } | { missing: string; notYet?: true }> {
  if (a.contract) {
    return { info: { contract: a.contract, registry: "", auditorId: -1, token: a.token ?? "" }, source: "--contract" };
  }
  const demo = join(d.env.WARRANT_DEMO_DIR ? demoDir(d.env) : join(d.root, ".warrant-demo"), "instance.json");
  const reference = join(d.root, "reference", "testnet.json");
  const path = a.instance ?? (a.reference ? reference : existsSync(demo) ? demo : reference);
  if (!existsSync(path)) return { missing: `no instance file at ${path}` };
  let inst: Instance;
  try {
    inst = loadInstance(path);
  } catch (err) {
    return { missing: errorMessage(err) };
  }
  if (!inst.deployed) {
    const what = path === reference ? "The reference instance with the three real guardians" : `The instance in ${path}`;
    return { missing: `${what} does not exist yet (contract is null${inst.note ? `: ${inst.note}` : ""}). Run npm run demo to see a full instance on the testnet, or npm run verify -- --snapshot fixtures/demo/snapshot.json offline.`, notYet: true };
  }
  return { info: infoOf(inst), source: path === reference ? "reference/testnet.json" : path === demo ? "the demo (.warrant-demo/instance.json)" : path };
}

/** The instance read live. The registry and the auditor id are always the contract's config(); what the instance file names is compared with them. */
export async function liveSnapshot(info: InstanceInfo, d: VerifyDeps, opts: CollectOptions = {}): Promise<Snapshot> {
  const { reader, info: full } = d.reader(info);
  return collect(reader, full, opts);
}

/**
 * The setup and the warrants asked for. An evidence package stands on the
 * instance it names: with --evidence the setup (the code the instance runs,
 * K, every K_i, the registry key) and the evidence's warrant are always
 * checked too, and the verdict counts them.
 */
function verifySnapshot(s: Snapshot, a: VerifyArgs, out: Sink, pinned: readonly Pinned[], token: TokenPins, evidenceWarrant?: number): CheckLine[] {
  const all: CheckLine[] = [];
  const everything = !a.setup && a.warrants.length === 0 && !a.evidence;
  if (a.setup || everything || a.evidence !== undefined) {
    sectionHead(out, "Setup: guardians, key creation, registry");
    const l = setupChecks(s, pinned, token);
    printLines(out, l);
    all.push(...l);
  }
  const asked = a.warrants.length ? a.warrants : everything ? s.warrants.map((w) => w.id) : [];
  const ids = evidenceWarrant !== undefined && !asked.includes(evidenceWarrant) && s.warrants.some((w) => w.id === evidenceWarrant) ? [...asked, evidenceWarrant] : asked;
  for (const id of ids) {
    sectionHead(out, `Warrant ${id}`);
    const l = warrantChecks(s, id, token);
    printLines(out, l);
    all.push(...l);
  }
  if (everything && s.warrants.length === 0) out(dim("\nno warrant yet"));
  for (const g of s.gaps) out(dim(`  not available: ${g}`));
  return all;
}

/** The contract reference/testnet.json names under `root`, or null (no file, not deployed yet, unreadable). */
function referenceContract(root: string): string | null {
  try {
    const f = JSON.parse(readFileSync(join(root, "reference", "testnet.json"), "utf8")) as { contract?: unknown };
    return typeof f.contract === "string" ? f.contract : null;
  } catch {
    return null;
  }
}

/**
 * The evidence package against the chain. `instance`: the lines of the setup
 * and of the evidence's warrant, printed above. ACCEPTED only when none of
 * them failed and none was left unchecked: an opening is worth what the
 * instance it stands on is worth (its code, its key, its registry).
 */
/** `recorded`: the snapshot file the verdict was reached against, when it was not the chain (--snapshot). */
function evidenceSection(s: Snapshot, e: Evidence, path: string, out: Sink, instance: CheckLine[], reference: string | null, token: TokenPins, recorded?: string): { lines: CheckLine[]; code: number } {
  sectionHead(out, `Evidence ${path}`);
  out(`  instance ${s.contract}${reference === s.contract ? " (the reference instance of reference/testnet.json)" : ""}`);
  if (reference !== null && reference !== s.contract) out(yellow(`  this is not the reference instance named in reference/testnet.json (${reference}): make sure it is the instance the court relied on`));
  if (e.contract !== s.contract) {
    out(red(`  the evidence is for contract ${e.contract}, not ${s.contract}`));
    return { lines: [], code: 1 };
  }
  const r = evidenceChecks(s, e, token);
  printLines(out, r.lines);
  const failed = instance.filter((l) => l.verdict === "fail").length;
  const skipped = instance.filter((l) => l.verdict === "unchecked").length;
  const skippedHere = r.lines.filter((l) => l.verdict === "unchecked").length;
  const verdict = r.verdict === "REJECTED" || failed > 0 ? "REJECTED" : r.verdict === "PENDING" || skipped > 0 ? "PENDING" : "ACCEPTED";
  const why: string[] = [];
  if (failed > 0 && r.verdict !== "REJECTED") why.push(`the instance it stands on fails ${failed} check(s) above (its code, key, registry or warrant)`);
  if (verdict === "PENDING" && skipped > 0) why.push(`${skipped} fact(s) about the instance could not be checked (the SKIP lines above)`);
  if (verdict === "PENDING" && skippedHere > 0) why.push(`${skippedHere} fact(s) of the evidence could not be checked (the SKIP lines above)`);
  if (verdict === "PENDING" && r.sealed) why.push("consistent so far; the scope is still sealed, run again after the notice date");
  // A superseded build is a warning, not a failure: the verdict names it too (verification of Dec 20, N10).
  const superseded = instance.map((l) => (l.verdict === "warn" ? /^the instance runs wasm .*, the pinned build (\S+), superseded \(the current build is (\S+)\):/.exec(l.text) : null)).find((m) => m);
  if (superseded) why.push(`the instance runs a superseded build, ${superseded[1]}; the current build is ${superseded[2]}: the WARN above`);
  // Offline, every fact is the file's word: the verdict says so, not only the header (verification of Dec 20, N9).
  if (recorded !== undefined) why.push(`against the recorded snapshot ${recorded}, not the chain: worth what that file is worth`);
  const colour = verdict === "ACCEPTED" ? green : verdict === "PENDING" ? yellow : red;
  out(`  verdict: ${colour(verdict)}${why.length ? ` (${why.join("; ")})` : ""}`);
  // PENDING is not a success: a script that runs verify --evidence must not take it for ACCEPTED (verification of Dec 20, N14).
  return { lines: r.lines, code: verdict === "REJECTED" ? 1 : verdict === "PENDING" ? INCOMPLETE : 0 };
}

/** The exit code of several results: a failure (1) first, then an incomplete run (3), then bad usage (2). */
const worst = (...codes: number[]): number => (codes.includes(1) ? 1 : codes.includes(INCOMPLETE) ? INCOMPLETE : codes.includes(2) ? 2 : 0);

// ---------------------------------------------------------------- watch

function changes(prev: Snapshot | null, s: Snapshot): string[] {
  const out: string[] = [];
  if (!prev) {
    out.push(`${s.guardians.length} guardians, key epoch ${s.epoch}${s.groupKey ? ", group key set" : ", no group key yet"}, ${s.warrants.length} warrant(s)`);
    for (const w of s.warrants) out.push(`warrant ${w.id}: ${w.status.state}`);
    return out;
  }
  if (!prev.groupKey && s.groupKey) out.push(`group key set (epoch ${s.groupKey.epoch})`);
  if (prev.groupKey && s.groupKey && prev.groupKey.key !== s.groupKey.key) out.push(`group key changed (epoch ${s.groupKey.epoch})`);
  if (prev.registryKey !== s.registryKey) out.push(`registry key of auditor id ${s.auditorId} changed${s.registryKey === s.groupKey?.key ? " (now the group key)" : ""}`);
  for (const w of s.warrants) {
    const p = prev.warrants.find((x) => x.id === w.id);
    if (!p) {
      out.push(`warrant ${w.id} opened: ${w.status.state}`);
      continue;
    }
    if (p.status.state !== w.status.state) out.push(`warrant ${w.id}: ${p.status.state} -> ${w.status.state}`);
    for (const g of w.warrant.approvals) if (!p.warrant.approvals.includes(g)) out.push(`warrant ${w.id}: guardian ${g} voted yes`);
    for (const g of w.warrant.rejections) if (!p.warrant.rejections.includes(g)) out.push(`warrant ${w.id}: guardian ${g} voted no`);
    for (const d of w.deliveries) if (!p.deliveries.some((x) => x.guardian === d.guardian)) out.push(`warrant ${w.id}: guardian ${d.guardian} delivered`);
    if (!p.scope && w.scope) out.push(`warrant ${w.id}: scope revealed (${w.scope.items.length} event(s))`);
    for (const x of w.published) if (!p.published.some((y) => y.guardian === x.guardian)) out.push(`warrant ${w.id}: guardian ${x.guardian}'s delivery published`);
    for (const v of w.violations.slice(p.violations.length)) out.push(`warrant ${w.id}: violation: ${v.kind} by guardian ${v.guardian} (item ${v.slot})`);
    if (w.extensions.length > p.extensions.length) out.push(`warrant ${w.id}: notice date extended`);
  }
  for (const g of s.guardians) if (g.suspended && !prev.guardians.find((x) => x.index === g.index)?.suspended) out.push(`guardian ${g.index} suspended (warrant ${g.suspendedIn})`);
  return out;
}

/** Prints what changes, and every new failure or fact it could not check (the code against the pinned builds included). Exit 1 on a failure, 3 when only some fact was left unchecked. */
async function watch(info: InstanceInfo, a: VerifyArgs, d: VerifyDeps): Promise<number> {
  d.out(`watching ${info.contract} every ${a.watch} s (Ctrl+C stops)`);
  const pinned = pinnedBuilds(d.root);
  const token = tokenPins(d.root);
  const linesOf = (s: Snapshot) => [...setupChecks(s, pinned, token), ...s.warrants.flatMap((w) => warrantChecks(s, w.id, token))];
  let prev: Snapshot | null = null;
  let worst = 0;
  for (let round = 1; a.rounds === undefined || round <= a.rounds; round += 1) {
    const s = await liveSnapshot(info, d);
    const at = new Date(s.ledgerTime * 1000).toISOString().slice(11, 19);
    for (const c of changes(prev, s)) d.out(`${dim(`${at} ledger ${s.ledger}`)}  ${c}`);
    const bad = linesOf(s).filter((l) => l.verdict === "fail" || l.verdict === "unchecked");
    const known = new Set(prev ? linesOf(prev).filter((l) => l.verdict === "fail" || l.verdict === "unchecked").map((l) => l.text) : []);
    for (const l of bad) if (!known.has(l.text)) d.out(checkLine(l));
    if (bad.some((l) => l.verdict === "fail")) worst = 1;
    else if (bad.length && worst === 0) worst = INCOMPLETE;
    prev = s;
    if (a.rounds !== undefined && round === a.rounds) break;
    await d.sleep((a.watch ?? 30) * 1000);
  }
  return worst;
}

// ---------------------------------------------------------------- main

export async function runVerify(a: VerifyArgs, d: VerifyDeps): Promise<number> {
  const out = d.out;
  out(bold("Warrant verifier") + dim(a.snapshot ? " (recorded snapshot, no network)" : " (read-only: testnet RPC, signs nothing)"));
  let ev: Evidence | undefined;
  if (a.evidence) {
    try {
      ev = readEvidence(a.evidence);
    } catch (err) {
      out(red(`evidence ${a.evidence}: ${errorMessage(err)}`));
      return 1;
    }
  }
  let s: Snapshot;
  if (a.snapshot) {
    s = parseSnapshot(readFileSync(a.snapshot, "utf8"), a.snapshot);
    out(`instance ${s.contract} as recorded at ledger ${s.ledger} (${s.takenAt})`);
  } else {
    const r = await resolveInstance(a, d);
    if ("missing" in r) {
      out(r.missing);
      // The reference instance not deployed yet is a fact, exit 0; an evidence package with no instance to stand on was not checked.
      if (ev) out(red(`the evidence package was NOT checked: it names contract ${ev.contract}; run npm run verify -- --evidence ${a.evidence} --contract ${ev.contract}`));
      return a.reference && r.notYet && !ev ? 0 : 2;
    }
    if (d.archiveToken !== undefined && r.info.token && d.archiveToken !== r.info.token) {
      out(yellow(`--archive holds the events of token ${d.archiveToken}, not of this instance's token ${r.info.token}: it is not used`));
    }
    if (a.watch !== undefined) return watch(r.info, a, d);
    // The evidence's transfer is read even while the scope is sealed (before the notice date nothing else names it).
    s = await liveSnapshot(r.info, d, ev ? { transfers: [{ event: ev.event }] } : {});
    out(`instance ${s.contract} (${r.source}), ledger ${s.ledger} at ${s.takenAt}`);
    out(dim(`  ${explorerContract(s.contract)}`));
  }
  // The builds this repository pins: none outside a checkout of it, and then the code the instance runs is not checked (a SKIP line).
  const token = tokenPins(d.root);
  const lines = verifySnapshot(s, a, out, pinnedBuilds(d.root), token, ev?.warrant);
  let code = 0;
  if (ev && a.evidence) {
    const e = evidenceSection(s, ev, a.evidence, out, [...lines], referenceContract(d.root), token, a.snapshot);
    lines.push(...e.lines);
    code = e.code;
  }
  return worst(code, summary(out, lines));
}

export function liveDeps(archivePath?: string): VerifyDeps {
  const archive = archivePath ? new ArchiveTransferLookup(loadArchive(archivePath)) : null;
  return {
    out: (l) => process.stdout.write(`${l}\n`),
    root: REPO_ROOT,
    env: process.env,
    reader: (info) => {
      const r = new LiveReader(info, archive);
      return { reader: r, info: r.info };
    },
    sleep: (ms) => new Promise((res) => setTimeout(res, ms)),
    ...(archive ? { archiveToken: archive.file.token } : {}),
  };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(`${readFileSync(new URL(import.meta.url), "utf8").split("*/")[0]!.replace(/^\/\*\*?|^ \* ?/gm, "")}\n`);
    return;
  }
  let a: VerifyArgs;
  try {
    a = parseVerifyArgs(argv);
  } catch (err) {
    process.stderr.write(`${errorMessage(err)}\n`);
    process.exitCode = 2;
    return;
  }
  process.exitCode = await runVerify(a, liveDeps(a.archive));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    process.stderr.write(`error: ${errorMessage(err)}\n`);
    process.exitCode = 1;
  });
}
