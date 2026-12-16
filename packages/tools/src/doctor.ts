/**
 * npm run doctor: is this machine and the testnet ready for the demo?
 *
 *   npm run doctor                    checks only: reads the testnet, signs nothing
 *   npm run doctor -- --fix           also repairs, after saying what it will sign
 *   npm run doctor -- --fix --no-redeploy   repairs, but never starts a new demo by itself
 *
 * Checks Node, the testnet RPC, Friendbot, our verifier (v0.8.0, five keys,
 * no admin), the time to live (TTL) of the wasm and contract instances the demo
 * uses, the demo's contracts and the reference instance. With --fix it
 * renews entries with less than 14 days left to 30 days, restores or uploads
 * a wasm that is gone, deploys a new verifier if ours is unusable, and if the
 * testnet was reset or the demo expired, moves the old demo folder aside and
 * runs the demo again. Testnet only; fees are paid by the demo's issuer.
 * (--check, the old name of the default, is still accepted.)
 */

import { spawn } from "node:child_process";
import { existsSync, readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { FETCH_HOSTS, QUICKNET, TESTNET, accountExists, explorerTx, fundWithFriendbot, loadInstance, rpcServer } from "@warrant/chain";
import { toHex } from "@warrant/core";
import type { xdr } from "@stellar/stellar-sdk";

import type { CheckLine } from "./checks.js";
import { REPO_ROOT, codeKey, currentVerifier, demoDir, deployVerifier, ensureWasm, entryLives, extendTtl, instanceKey, saveVerifier, verifierHealthy, wasmBytes, type OzRole } from "./infra.js";
import { demoKeys, type DemoState } from "./demo/state.js";
import { bold, checkLine, dim, xlm, type Sink } from "./ui.js";

/** Testnet ledgers close about every 5 seconds. */
export const LEDGERS_PER_DAY = 17_280;
export const MIN_DAYS = 14;
export const TARGET_DAYS = 30;

export interface EntryFact {
  name: string;
  kind: "instance" | "code";
  /** Contract id (instance) or wasm hash (code). */
  id: string;
  live: boolean;
  left: number | null;
  role?: OzRole | "warrant";
  /** Only reported: the reference instance belongs to its operator. */
  reportOnly?: boolean;
}

export interface Facts {
  node: string;
  rpc: { ok: boolean; passphrase?: string; latest?: number; error?: string };
  friendbot: { ok: boolean; status?: number; error?: string };
  /** drand quicknet, needed only by sunsets (not in this version). */
  drand?: { ok: boolean; error?: string };
  verifier: { id: string; ok: boolean; why?: string };
  entries: EntryFact[];
  demo: { exists: boolean; contract?: string; token?: string; contractLive?: boolean; tokenLive?: boolean };
}

export type Action =
  | { kind: "redeploy-demo"; why: string }
  | { kind: "verifier"; why: string }
  | { kind: "wasm"; role: OzRole | "warrant" }
  | { kind: "extend"; names: string[]; ids: { kind: "instance" | "code"; id: string }[]; to: number };

const days = (ledgers: number) => Math.round(ledgers / LEDGERS_PER_DAY);

export function plan(f: Facts): { lines: CheckLine[]; actions: Action[] } {
  const lines: CheckLine[] = [];
  const actions: Action[] = [];
  const [maj = 0, min = 0] = f.node.split(".").map(Number);
  lines.push(maj > 22 || (maj === 22 && min >= 12) ? { verdict: "ok", text: `Node ${f.node}` } : { verdict: "fail", text: `Node ${f.node}: Node 22.12 or newer is needed (nodejs.org, LTS)` });

  if (!f.rpc.ok) {
    lines.push({ verdict: "fail", text: `testnet RPC not reachable: ${f.rpc.error ?? "no answer"}` });
    lines.push({ verdict: "info", text: "without network, npm run demo -- --offline replays a recorded run and recomputes every check" });
    return { lines, actions };
  }
  if (f.rpc.passphrase !== TESTNET.passphrase) {
    lines.push({ verdict: "fail", text: `the RPC answers for "${f.rpc.passphrase}", not the testnet` });
    return { lines, actions };
  }
  lines.push({ verdict: "ok", text: `testnet RPC healthy, ledger ${f.rpc.latest}` });
  if (f.friendbot.ok) lines.push({ verdict: "ok", text: "Friendbot reachable (new demo accounts can be funded)" });
  else lines.push({ verdict: "warn", text: `Friendbot not reachable (${f.friendbot.error ?? f.friendbot.status}): a new demo cannot fund its accounts now; npm run demo -- --offline shows a recorded run` });

  if (f.drand) {
    if (f.drand.ok) lines.push({ verdict: "ok", text: "drand quicknet relay reachable (only sunsets need it; they are not in this version)" });
    else lines.push({ verdict: "info", text: `drand relays not reachable (${f.drand.error}): not needed by the demo; only sunsets need them, and they are not in this version` });
  }
  if (f.verifier.ok) lines.push({ verdict: "ok", text: `verifier ${f.verifier.id}: OpenZeppelin v0.8.0, the five keys of the SDK, no admin` });
  else {
    lines.push({ verdict: "warn", text: `verifier ${f.verifier.id} not usable (${f.verifier.why}): npm run doctor -- --fix deploys a new one with the same five keys` });
    actions.push({ kind: "verifier", why: f.verifier.why ?? "unusable" });
  }

  const demoGone = f.demo.exists && f.demo.contract !== undefined && (!f.demo.contractLive || !f.demo.tokenLive);
  if (demoGone) {
    const why = "the testnet was reset or the demo expired";
    lines.push({ verdict: "warn", text: `the demo's contracts are gone (${f.demo.contractLive ? "" : `Warrant ${f.demo.contract}`}${!f.demo.contractLive && !f.demo.tokenLive ? ", " : ""}${f.demo.tokenLive ? "" : `token ${f.demo.token}`}): ${why}; npm run doctor -- --fix deploys a new demo (about 5 minutes)` });
    actions.push({ kind: "redeploy-demo", why });
  } else if (f.demo.exists && f.demo.contract) lines.push({ verdict: "ok", text: `demo contracts are live (Warrant ${f.demo.contract}, token ${f.demo.token})` });

  const low: EntryFact[] = [];
  for (const e of f.entries) {
    if (demoGone && e.name.startsWith("demo ")) continue;
    if (e.live && e.left !== null) {
      if (e.left >= MIN_DAYS * LEDGERS_PER_DAY) lines.push({ verdict: "ok", text: `${e.name}: live, about ${days(e.left)} days left` });
      else if (e.reportOnly) lines.push({ verdict: "warn", text: `${e.name}: about ${days(e.left)} days left; its operator should renew it` });
      else {
        lines.push({ verdict: "warn", text: `${e.name}: about ${days(e.left)} days left; npm run doctor -- --fix renews it to ${TARGET_DAYS} days` });
        low.push(e);
      }
      continue;
    }
    if (e.kind === "code" && e.role) {
      lines.push({ verdict: "warn", text: `${e.name}: not live (archived, or gone after a reset): npm run doctor -- --fix restores it, or uploads the same bytes again` });
      actions.push({ kind: "wasm", role: e.role });
    } else if (e.name.startsWith("verifier")) {
      /* covered by the verifier action */
    } else lines.push({ verdict: "warn", text: `${e.name}: not live${e.reportOnly ? "; its operator must restore it" : ""}` });
  }
  if (low.length) actions.push({ kind: "extend", names: low.map((e) => e.name), ids: low.map((e) => ({ kind: e.kind, id: e.id })), to: TARGET_DAYS * LEDGERS_PER_DAY });
  return { lines, actions };
}

// ---------------------------------------------------------------- live probes

async function probe(dir: string): Promise<Facts> {
  const facts: Facts = { node: process.versions.node, rpc: { ok: false }, friendbot: { ok: false }, verifier: { id: currentVerifier(dir), ok: false }, entries: [], demo: { exists: false } };
  try {
    const server = rpcServer();
    const [health, net, latest] = await Promise.all([server.getHealth(), server.getNetwork(), server.getLatestLedger()]);
    facts.rpc = { ok: health.status === "healthy", passphrase: net.passphrase, latest: latest.sequence, ...(health.status === "healthy" ? {} : { error: `status ${health.status}` }) };
  } catch (err) {
    facts.rpc = { ok: false, error: (err as Error).message };
    return facts;
  }
  try {
    const r = await fetch(TESTNET.friendbotUrl, { signal: AbortSignal.timeout(15_000) });
    facts.friendbot = r.status < 500 ? { ok: true, status: r.status } : { ok: false, status: r.status, error: `HTTP ${r.status}` };
  } catch (err) {
    facts.friendbot = { ok: false, error: (err as Error).message };
  }
  facts.drand = { ok: false, error: "no relay answered" };
  for (const host of FETCH_HOSTS.filter((x) => x.includes("drand"))) {
    try {
      const r = await fetch(`https://${host}/${toHex(QUICKNET.chainHash)}/public/latest`, { signal: AbortSignal.timeout(10_000) });
      if (r.ok) {
        facts.drand = { ok: true };
        break;
      }
      facts.drand = { ok: false, error: `HTTP ${r.status}` };
    } catch (err) {
      facts.drand = { ok: false, error: (err as Error).message };
    }
  }
  const h = await verifierHealthy(facts.verifier.id);
  facts.verifier = { id: facts.verifier.id, ok: h.ok, ...(h.why ? { why: h.why } : {}) };

  const want: EntryFact[] = [
    { name: "verifier instance", kind: "instance", id: facts.verifier.id, live: false, left: null },
    { name: "verifier wasm", kind: "code", id: wasmBytes("verifier").sha256, live: false, left: null, role: "verifier" },
    { name: "auditor registry wasm", kind: "code", id: wasmBytes("registry").sha256, live: false, left: null, role: "registry" },
    { name: "token wasm", kind: "code", id: wasmBytes("token").sha256, live: false, left: null, role: "token" },
    { name: "Warrant wasm", kind: "code", id: wasmBytes("warrant").sha256, live: false, left: null, role: "warrant" },
  ];
  const statePath = join(dir, "state.json");
  if (existsSync(statePath)) {
    const st = JSON.parse(readFileSync(statePath, "utf8")) as DemoState;
    if (st.contract && st.token) {
      facts.demo = { exists: true, contract: st.contract, token: st.token };
      want.push({ name: "demo Warrant instance", kind: "instance", id: st.contract, live: false, left: null });
      want.push({ name: "demo token instance", kind: "instance", id: st.token, live: false, left: null });
      if (st.registry) want.push({ name: "demo registry instance", kind: "instance", id: st.registry, live: false, left: null });
    } else facts.demo = { exists: true };
  }
  const ref = loadInstance(join(REPO_ROOT, "reference", "testnet.json"));
  if (ref.deployed) want.push({ name: "reference Warrant instance", kind: "instance", id: ref.contract, live: false, left: null, reportOnly: true });
  const keys: xdr.LedgerKey[] = want.map((e) => (e.kind === "instance" ? instanceKey(e.id) : codeKey(e.id)));
  const { lives } = await entryLives(keys);
  facts.entries = want.map((e, i) => ({ ...e, live: lives[i]!.live, left: lives[i]!.left }));
  if (facts.demo.contract) {
    facts.demo.contractLive = facts.entries.find((e) => e.name === "demo Warrant instance")!.live;
    facts.demo.tokenLive = facts.entries.find((e) => e.name === "demo token instance")!.live;
  }
  return facts;
}

// ---------------------------------------------------------------- repairs

async function payer(dir: string, out: Sink) {
  const k = demoKeys(dir).issuer;
  if (!(await accountExists(k.publicKey()))) {
    await fundWithFriendbot(k.publicKey());
    out(dim(`  funded the demo issuer ${k.publicKey()} with Friendbot to pay the fees`));
  }
  return k;
}

function runDemo(): Promise<number> {
  return new Promise((res) => {
    const c = spawn(process.execPath, ["--import", "tsx", "packages/tools/src/demo/main.ts"], { cwd: REPO_ROOT, stdio: "inherit", env: process.env });
    c.on("close", (code) => res(code ?? 1));
  });
}

/** What an action signs, in one line. */
export function describeAction(a: Action): string {
  if (a.kind === "extend") return `renew ${a.names.join(", ")} to ${TARGET_DAYS} days (extend_footprint_ttl)`;
  if (a.kind === "wasm") return `restore or upload the ${a.role} wasm`;
  if (a.kind === "verifier") return "deploy a new verifier with the same five keys";
  return "deploy a new demo (npm run demo, about 5 minutes, many transactions)";
}

async function repair(actions: Action[], o: { noRedeploy: boolean }, out: Sink): Promise<number> {
  let dir = demoDir();
  let redeploy = false;
  for (const a of actions.filter((x) => x.kind === "redeploy-demo")) {
    if (o.noRedeploy) {
      out(`the demo needs a new deployment (${a.why}); run npm run demo -- --fresh`);
      continue;
    }
    const old = `${dir}-expired-${new Date().toISOString().replace(/[:.]/g, "")}`;
    renameSync(dir, old);
    out(`${a.why}: the old demo folder was moved to ${old}; deploying a new demo after the repairs`);
    redeploy = true;
    dir = demoDir();
  }
  const signer = await payer(dir, out);
  for (const a of actions) {
    if (a.kind === "verifier") {
      const id = await deployVerifier(signer, (l) => out(`  ${l}`));
      saveVerifier(dir, id, `deployed by npm run doctor on ${new Date().toISOString()}: ${a.why}`);
      out(`new verifier ${id} written to ${join(dir, "infra.json")}; the demo uses it from now on`);
    } else if (a.kind === "wasm") {
      const w = await ensureWasm(signer, a.role);
      out(`${a.role} wasm ${w.action}${w.tx ? `: ${explorerTx(w.tx)}` : ""}`);
    } else if (a.kind === "extend") {
      const keys = a.ids.map((x) => (x.kind === "instance" ? instanceKey(x.id) : codeKey(x.id)));
      const t = await extendTtl(signer, keys, a.to);
      out(`renewed ${a.names.join(", ")} to ${TARGET_DAYS} days for ${xlm(t.feeCharged)} XLM: ${explorerTx(t.hash)}`);
    }
  }
  if (redeploy) {
    out("");
    out(bold("deploying a new demo (npm run demo)"));
    return runDemo();
  }
  return 0;
}

export interface DoctorDeps {
  probe: () => Promise<Facts>;
  repair: (actions: Action[], o: { noRedeploy: boolean }, out: Sink) => Promise<number>;
  /** The account that signs and pays the repairs (the demo's issuer). */
  payerAddress: () => string;
}

const liveDeps = (): DoctorDeps => ({
  probe: () => probe(demoDir()),
  repair,
  payerAddress: () => demoKeys(demoDir()).issuer.publicKey(),
});

export async function doctor(argv: string[], out: Sink, deps: DoctorDeps = liveDeps()): Promise<number> {
  const fix = argv.includes("--fix");
  const noRedeploy = argv.includes("--no-redeploy");
  out(bold("Warrant doctor") + dim(fix ? " (--fix: repairs after saying what it signs; testnet only)" : " (read only: reads the testnet, signs nothing)"));
  const facts = await deps.probe();
  const p = plan(facts);
  for (const l of p.lines) out(checkLine(l));
  const failed = p.lines.some((l) => l.verdict === "fail");
  if (p.actions.length === 0) {
    out(failed ? "fix the FAIL lines above, then run npm run doctor again" : "all good: npm run demo is ready");
    return failed ? 1 : 0;
  }
  if (!fix) {
    out(`to repair, run npm run doctor -- --fix; it would sign: ${p.actions.map(describeAction).join("; ")}`);
    return failed ? 1 : 0;
  }
  const signing = p.actions.filter((a) => !(noRedeploy && a.kind === "redeploy-demo"));
  out("");
  if (signing.length) out(`--fix will sign now, with the demo's issuer ${deps.payerAddress()} (testnet XLM from Friendbot): ${signing.map(describeAction).join("; ")}`);
  const code = await deps.repair(p.actions, { noRedeploy }, out);
  return failed ? 1 : code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  if (argv.includes("--help")) process.stdout.write(`${readFileSync(new URL(import.meta.url), "utf8").split("*/")[0]!.replace(/^\/\*\*?|^ \* ?/gm, "")}\n`);
  else
    doctor(argv, (l) => process.stdout.write(`${l}\n`))
      .then((c) => (process.exitCode = c))
      .catch((err: unknown) => {
        process.stderr.write(`error: ${err instanceof Error ? err.message : String(err)}\n`);
        process.exitCode = 1;
      });
}
