/**
 * Shared by the two testnet runs of the proof of possession in the guardian
 * command (pop.e2e.ts and pop-silent.e2e.ts): each command as its own process
 * with its own WARRANT_HOME, a fresh stack with the #983 registry, and the
 * evidence file. Not a test file itself (no .e2e.ts suffix).
 *
 * Evidence goes to contracts/warrant/evidence/<name>.json and .log only with
 * WARRANT_WRITE_EVIDENCE=1; otherwise it stays in the run's folder under
 * .state/e2e, which is deleted at the end with the test keys.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { Asset, Keypair, Operation, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { TESTNET, addrVal, fundWithFriendbot, ledgerTime, rpcServer, submitOp, wasmInstalled } from "@warrant/chain";

import { DEFAULT_VERIFIER, REPO_ROOT, deployContract, deployVerifier, ensureWasm, sha256hex, verifierHealthy, wasmBytes } from "../../../tools/src/infra.js";

export const ROOT = REPO_ROOT;
export const REGISTRY_983 = "wasm/oz-983/auditor-registry-26551acc.wasm";
export const REGISTRY_983_SHA = "26551acce3d4dfcbe8273dcb8a00867d141e954ba14e21d461d64d6430af5185";
export const AUDITOR_ID = 0;

/** The file each npm script runs (package.json), started with tsx and without a shell. */
const ENTRY = { guardian: "packages/guardian/src/main.ts", operator: "packages/cli/src/operator.ts" } as const;

export interface TxSeen {
  who: string;
  what: string;
  hash: string;
}

export interface ProcRun {
  who: string;
  command: string;
  lang: "en" | "pt";
  started: string;
  seconds: number;
  exit: number | null;
  killed: boolean;
}

export class Run {
  readonly id: string;
  readonly dir: string;
  readonly instance: string;
  readonly logLines: string[] = [];
  readonly txs: TxSeen[] = [];
  readonly procs: ProcRun[] = [];

  /** `o.dir`: the run's folder (keys and instance files) when it must outlive the run, outside the repository. */
  constructor(
    readonly name: string,
    o: { dir?: string } = {},
  ) {
    this.id = new Date().toISOString().replace(/[:.]/g, "").slice(0, 15);
    this.dir = o.dir ?? join(ROOT, ".state", "e2e", `${name}-${this.id}`);
    this.instance = join(this.dir, "instance.json");
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
  }

  home(who: string): string {
    return join(this.dir, who);
  }

  /** Committed text: the home folder of whoever ran the test is written as ~. */
  private redact(s: string): string {
    return s.split(this.dir).join("<run>").split(homedir()).join("~");
  }

  log(line: string): void {
    const stamped = `${new Date().toISOString().replace(/\.\d{3}Z$/, "Z")}  ${line}`;
    console.log(stamped);
    this.logLines.push(this.redact(stamped));
  }

  tx(who: string, what: string, hash: string): void {
    this.txs.push({ who, what, hash });
    this.log(`  [${who}] ${what}: https://stellar.expert/explorer/testnet/tx/${hash}`);
  }

  /**
   * Starts `npm run <script> -- <args>` as its own process with its own WARRANT_HOME.
   * `onLine` sees every output line (to kill the process at a given point).
   */
  start(
    script: "guardian" | "operator",
    who: string,
    args: string[],
    o: { env?: Record<string, string>; onLine?: (line: string, child: ChildProcess) => void } = {},
  ): { child: ChildProcess; done: Promise<{ code: number | null; text: string }> } {
    const lang = (o.env?.WARRANT_LANG as "en" | "pt" | undefined) ?? "en";
    const shown = `npm run ${script}${args.length ? ` -- ${args.join(" ")}` : ""}`;
    this.log(`[${who}] ${shown}${lang === "pt" ? " (system in Portuguese: WARRANT_LANG=pt)" : ""}`);
    const t0 = Date.now();
    const child = spawn(process.execPath, ["--import", "tsx", ENTRY[script], ...args], {
      cwd: ROOT,
      env: { ...process.env, WARRANT_HOME: this.home(who), WARRANT_INSTANCE: this.instance, NO_COLOR: "1", WARRANT_LANG: "en", WARRANT_POLL_SECONDS: "5", ...o.env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const rec: ProcRun = { who, command: this.redact(shown), lang, started: new Date(t0).toISOString(), seconds: 0, exit: null, killed: false };
    this.procs.push(rec);
    let buf = "";
    let prev = "";
    const all: string[] = [];
    const onData = (d: Buffer) => {
      buf += d.toString();
      const lines = buf.split("\n");
      buf = lines.pop()!;
      for (const l of lines) {
        this.logLines.push(`    [${who}] ${this.redact(l)}`);
        const m = /stellar\.expert\/explorer\/testnet\/tx\/([0-9a-f]{64})/.exec(l);
        if (m && !this.txs.some((t) => t.hash === m[1])) this.txs.push({ who, what: prev.trim(), hash: m[1]! });
        if (!/^\s+https:/.test(l)) prev = l;
        all.push(l);
        o.onLine?.(l, child);
      }
    };
    child.stdout!.on("data", onData);
    child.stderr!.on("data", onData);
    const done = new Promise<{ code: number | null; text: string }>((resolve) => {
      child.on("close", (code, signal) => {
        if (buf) all.push(buf);
        rec.seconds = Math.round((Date.now() - t0) / 100) / 10;
        rec.exit = code;
        rec.killed = signal !== null;
        this.log(`[${who}] ${shown}: ${signal ? `killed (${signal})` : `exit ${code}`} after ${rec.seconds} s`);
        resolve({ code, text: all.join("\n") });
      });
    });
    return { child, done };
  }

  async run(script: "guardian" | "operator", who: string, args: string[], env: Record<string, string> = {}): Promise<string> {
    const r = await this.start(script, who, args, { env }).done;
    if (r.code !== 0) throw new Error(`[${who}] ${script} ${args.join(" ")} exited ${r.code}:\n${r.text}`);
    return r.text;
  }

  /** The operator's key, from the file `npm run operator -- init` wrote in its home (never printed). */
  operatorKey(): Keypair {
    const f = JSON.parse(readFileSync(join(this.home("operator"), "operator.json"), "utf8")) as { stellarSecret: string };
    return Keypair.fromSecret(f.stellarSecret);
  }

  /** Fee, rent and instructions of every transaction seen, read back from the testnet RPC. */
  async facts(): Promise<TxFacts[]> {
    const out: TxFacts[] = [];
    for (const t of this.txs) {
      try {
        const r = await rpcServer().getTransaction(t.hash);
        if (r.status !== "SUCCESS") {
          out.push({ ...t, ledger: null, feeCharged: null, rentFee: null, instructions: null, status: r.status });
          continue;
        }
        const meta = r.resultMetaXdr as unknown as { switch(): number; v3(): MetaV; v4(): MetaV };
        const m = meta.switch() === 4 ? meta.v4() : meta.v3();
        const ext = m.sorobanMeta()?.ext();
        const rent = ext && ext.switch() === 1 ? ext.v1().rentFeeCharged().toString() : null;
        const data = r.envelopeXdr.v1().tx().ext().value() as xdr.SorobanTransactionData | undefined;
        out.push({
          ...t,
          ledger: r.ledger,
          feeCharged: r.resultXdr.feeCharged().toString(),
          rentFee: rent,
          instructions: data && typeof data.resources === "function" ? data.resources().instructions() : null,
        });
      } catch {
        out.push({ ...t, ledger: null, feeCharged: null, rentFee: null, instructions: null });
      }
    }
    return out;
  }

  /** Writes <name>.json and .log: to contracts/warrant/evidence with `record` (default: WARRANT_WRITE_EVIDENCE=1), else to the run's folder. */
  writeEvidence(file: string, summary: unknown, record = process.env.WARRANT_WRITE_EVIDENCE === "1"): string {
    const where = record ? join(ROOT, "contracts/warrant/evidence") : this.dir;
    mkdirSync(where, { recursive: true });
    writeFileSync(join(where, `${file}.json`), `${JSON.stringify(summary, null, 2)}\n`);
    writeFileSync(join(where, `${file}.log`), `${this.logLines.join("\n")}\n`);
    this.log(`evidence written: ${where === this.dir ? "<run>" : "contracts/warrant/evidence"}/${file}.json and .log`);
    return where;
  }

  /** Removes the run's folder (test keys of the testnet) unless WARRANT_KEEP_RUN=1. */
  cleanup(): void {
    if (process.env.WARRANT_KEEP_RUN === "1") return;
    rmSync(this.dir, { recursive: true, force: true });
  }
}
export interface TxFacts extends TxSeen {
  ledger: number | null;
  feeCharged: string | null;
  rentFee: string | null;
  instructions: number | null;
  status?: string;
}
type MetaV = { sorobanMeta(): { ext(): { switch(): number; v1(): { rentFeeCharged(): { toString(): string } } } } | null };

/**
 * A fresh stack for the instance, signed by the operator: the #983 registry
 * (operator as its admin and manager), a v0.8.0 verifier with the five keys
 * and a v0.8.0 token pointing at both, as `npm run demo:pop` builds it.
 */
export async function deployStack(run: Run, kp: Keypair): Promise<{ registry: string; verifier: string; token: string }> {
  const me = kp.publicKey();
  const reg = readFileSync(join(ROOT, REGISTRY_983));
  if (sha256hex(reg) !== REGISTRY_983_SHA) throw new Error(`${REGISTRY_983} is not the #983 build`);
  if (!(await wasmInstalled(REGISTRY_983_SHA))) {
    const up = await submitOp(kp, Operation.uploadContractWasm({ wasm: reg }), "upload #983 registry wasm");
    run.tx("operator", "upload the #983 registry wasm", up.hash);
  }
  const registry = await deployContract(kp, REGISTRY_983_SHA, [addrVal(me), addrVal(me)], "deploy #983 registry");
  run.tx("operator", `#983 auditor registry deployed: ${registry.contractId} (admin and manager: the operator)`, registry.tx);
  const verifier = (await verifierHealthy(DEFAULT_VERIFIER)).ok ? DEFAULT_VERIFIER : await deployVerifier(kp, (l) => run.log(`  ${l}`));
  run.log(`  verifier ${verifier}${verifier === DEFAULT_VERIFIER ? " (the shared testnet verifier with the five v0.8.0 keys)" : ""}`);
  const tw = await ensureWasm(kp, "token");
  if (tw.tx) run.tx("operator", `token wasm ${tw.action}`, tw.tx);
  const compliance = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("policy"), val: xdr.ScVal.scvVoid() }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("sac_passthrough"), val: nativeToScVal(false) }),
  ]);
  const underlying = Asset.native().contractId(TESTNET.passphrase);
  const token = await deployContract(kp, wasmBytes("token").sha256, [addrVal(me), addrVal(underlying), addrVal(verifier), addrVal(registry.contractId), compliance], "deploy token");
  run.tx("operator", `v0.8.0 confidential token deployed: ${token.contractId} (registry ${registry.contractId})`, token.tx);
  const ww = await ensureWasm(kp, "warrant");
  if (ww.tx) run.tx("operator", `Warrant wasm ${ww.action}`, ww.tx);
  return { registry: registry.contractId, verifier, token: token.contractId };
}

export { fundWithFriendbot, ledgerTime };
