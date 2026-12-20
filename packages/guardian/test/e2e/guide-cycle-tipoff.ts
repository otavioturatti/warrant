/**
 * The guardian guides in Portuguese, on the testnet, with the court order
 * texts sealed to each guardian (tipping off). Each guardian has its own
 * WARRANT_HOME, each command is its own process typed as in the guides
 * (npm run guardian ...) inside a pseudoterminal (script -qfec, util-linux),
 * LANG=pt_BR.UTF-8 without WARRANT_LANG, WARRANT_KEYSTORE=off, NO_COLOR=1.
 * It deploys a fresh #983 registry, token and instance of the last pinned
 * Warrant build in bound mode (as pop-stack.ts does), makes a confidential
 * transfer, opens three warrants and runs steps 1 to 4 of the guides; about
 * 17 minutes and some testnet XLM from friendbot.
 *
 *   node --import tsx packages/guardian/test/e2e/guide-cycle-tipoff.ts    (from the repository root)
 *
 * WARRANT_WRITE_EVIDENCE=1 writes contracts/warrant/evidence/testnet-guide-cycle-tipoff.json
 * and .log when every check passes. The run folder under .state (test keys) is
 * deleted at the end; no secret is printed or recorded, and the logs write the
 * home folder as ~.
 *
 * The leak copy holds the text with the authority's real salt (it opens the
 * commitment: the review exits 2 and approve refuses); a copy with a zero salt
 * is an entry that does not open it, set aside with a note. Warrant 2, refused,
 * stays sealed after its notice date: publish 2 --record leaves it sealed, and
 * --unapproved is tried on a copy of the instance file only. At the end the
 * TTL of the warrant and registry instances and wasm is extended past
 * 2027-01-31.
 */

import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { sha256 } from "@noble/hashes/sha2";
import { WarrantClient, registryKey, wasmOf } from "@warrant/chain";
import { fromHex, publishedOrderMatches, toHex } from "@warrant/core";

import { chainClient, closeProvers, confidentialTransfer, engine, ensureRegistered, participant } from "../../../../examples/gate/src/confidential.js";
import { codeKey, contractWasmHash, entryLives, extendTtl, instanceKey } from "../../../tools/src/infra.js";
import { AUDITOR_ID, ROOT, Run, deployStack, ledgerTime } from "./pop-stack.js";

const EVIDENCE = "testnet-guide-cycle-tipoff";
const AMOUNT = 55_000_000n;
const DAY = "2026-12-17";
const LEGAL1 = `Example Court, testnet fiction: order ${DAY}/tipoff-1`;
const LEGAL2 = `Example Court, testnet fiction: order ${DAY}/tipoff-2`;
const LEGAL3 = `Example Court, testnet fiction: order ${DAY}/tipoff-3`;
const ORDER1X = `Example Court, testnet fiction: order ${DAY}/tipoff-1, extension of the notice date`;
const SEALED3 = "<text of warrant 3: sealed, never published; destroyed with the run's folder>";
/** The contract and the registry must live at least until then (the page reads them). */
const KEEP_UNTIL = Date.parse("2027-01-31T23:59:59Z") / 1000;

const run = new Run(EVIDENCE);
const t0 = Date.now();
const outputs: string[] = [];
const checks: { name: string; ok: boolean; detail?: string }[] = [];

const redact = (s: string) => s.split(LEGAL3).join(SEALED3).split(run.dir).join("<run>").split(homedir()).join("~");
const say = (line: string) => {
  const stamped = `${new Date().toISOString().replace(/\.\d{3}Z$/, "Z")}  ${redact(line)}`;
  console.log(stamped);
  run.logLines.push(stamped);
};
function check(name: string, ok: boolean, detail = ""): boolean {
  checks.push({ name, ok, ...(detail ? { detail: redact(detail) } : {}) });
  say(`  ${ok ? "ok" : "FAIL"}: ${name}${!ok && detail ? ` (${detail})` : ""}`);
  return ok;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const quote = (a: string) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, "'\\''")}'`);
const shown = (a: string) => (/^[\w@%+=:,./<>-]+$/.test(a) ? a : `"${a}"`);

type Policy = (prompt: string, since: string) => string | null;
const PROMPTS = [/Aprovar esta ordem\? \(s\/n\)\s*$/, /Registrar a RECUSA desta ordem na rede\? \(s\/n\)\s*$/, /Aprovar esta prorrogação\? \(s\/n\)\s*$/, /\((s\/n|y\/n)\)\s*$/];

interface CmdOpts {
  home?: string;
  pt?: boolean;
  env?: Record<string, string>;
  policy?: Policy;
  expect?: "ok" | "fail";
}

/** One command, typed as in the guides, in its own pseudoterminal. */
async function cmd(who: string, argv: string[], o: CmdOpts = {}): Promise<{ code: number; text: string }> {
  const line = argv.map(shown).join(" ");
  say(`[${who}] ${line}`);
  const env: Record<string, string | undefined> = {
    ...process.env,
    WARRANT_HOME: run.home(o.home ?? who),
    WARRANT_INSTANCE: run.instance,
    WARRANT_KEYSTORE: "off",
    WARRANT_POLL_SECONDS: "5",
    NO_COLOR: "1",
    TERM: "dumb",
    LANG: o.pt === false ? "C.UTF-8" : "pt_BR.UTF-8",
    ...o.env,
  };
  delete env.WARRANT_LANG;
  delete env.LC_ALL;
  const started = Date.now();
  const child = spawn("script", ["-qfec", argv.map(quote).join(" "), "/dev/null"], { cwd: ROOT, env, stdio: ["pipe", "pipe", "pipe"] });
  const rec = { who, command: redact(line), lang: o.pt === false ? "en" : "pt", started: new Date(started).toISOString(), seconds: 0, exit: null as number | null, killed: false };
  run.procs.push(rec as never);
  let raw = "";
  let since = "";
  let buf = "";
  let prev = "";
  const onData = (d: Buffer) => {
    const s = d.toString();
    raw += s;
    since += s;
    buf += s;
    const parts = buf.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").split(/\r?\n|\r/);
    buf = parts.pop() ?? "";
    for (const l0 of parts) {
      const l = l0.replace(/\s+$/, "");
      if (/^[⠀-⣿\s]+$/.test(l) && l.trim()) continue;
      run.logLines.push(`    [${who}] ${redact(l)}`);
      const m = /stellar\.expert\/explorer\/testnet\/tx\/([0-9a-f]{64})/.exec(l);
      if (m && !run.txs.some((t) => t.hash === m[1])) run.txs.push({ who, what: redact(prev.trim()), hash: m[1]! });
      if (!/^\s+https:/.test(l) && l.trim()) prev = l;
    }
    const tail = since.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r/g, "");
    if (PROMPTS.some((p) => p.test(tail))) {
      const prompt = tail.slice(tail.lastIndexOf("\n") + 1).trim();
      const reply = o.policy?.(prompt, tail) ?? "n";
      say(`  [${who}] answers "${reply}" to "${prompt}"`);
      since = "";
      child.stdin.write(`${reply}\r`);
    }
  };
  child.stdout.on("data", onData);
  child.stderr.on("data", onData);
  const code = await new Promise<number>((resolve) => child.on("close", (c) => resolve(c ?? -1)));
  if (buf.trim()) run.logLines.push(`    [${who}] ${redact(buf.trim())}`);
  rec.seconds = Math.round((Date.now() - started) / 100) / 10;
  rec.exit = code;
  const text = raw.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r/g, "");
  outputs.push(text);
  say(`[${who}] ${line}: exit ${code} after ${rec.seconds} s`);
  if ((o.expect ?? "ok") === "ok" && code !== 0) throw new Error(`[${who}] ${line} exited ${code}`);
  if (o.expect === "fail" && code === 0) throw new Error(`[${who}] ${line} should have failed`);
  return { code, text };
}

const guardian = (who: string, args: string[], o: CmdOpts = {}) => cmd(who, ["npm", "run", "guardian", ...(args.length ? ["--", ...args] : [])], o);
const authority = (args: string[], o: CmdOpts = {}) => cmd("authority", ["npm", "run", "authority", "--", ...args], { pt: false, ...o });
const instanceFile = () => JSON.parse(readFileSync(run.instance, "utf8")) as Record<string, unknown> & {
  sealedDocuments?: Record<string, { kind: string; authority: string; boxes: Record<string, string> }>;
  publishedDocuments?: Record<string, { text: string; salt: string }>;
  documents?: Record<string, string>;
};
const plainSha = (s: string) => toHex(sha256(new TextEncoder().encode(s)));

/** An order text in a file of the run's folder: --legal-file and --order-file keep it out of the command line. */
function textFile(name: string, text: string): string {
  const path = join(run.dir, name);
  writeFileSync(path, `${text}\n`);
  return path;
}

/** A copy of the instance file, changed, for one command (never the run's own file). */
function tamperedCopy(name: string, edit: (f: ReturnType<typeof instanceFile>) => void): string {
  const f = instanceFile();
  edit(f);
  const path = join(run.dir, name);
  writeFileSync(path, `${JSON.stringify(f, null, 2)}\n`);
  return path;
}

async function waitUntil(at: number, what: string): Promise<void> {
  for (;;) {
    const now = await ledgerTime();
    if (now >= at + 5) return;
    say(`waiting ${at + 5 - now} s for ${what}`);
    await sleep(Math.min(30, at + 5 - now) * 1000);
  }
}

/** Every secret the run's folders hold: Stellar secret keys, X25519 and Grumpkin secrets, shares. */
function secretsOnDisk(): string[] {
  const out = new Set<string>();
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const n of readdirSync(dir)) {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (n.endsWith(".json")) {
        const visit = (v: unknown, key: string) => {
          if (typeof v === "string") {
            if (/^S[A-Z2-7]{55}$/.test(v)) out.add(v);
            else if (/secret|share|nonce/i.test(key) && /^[0-9a-f]{32,}$/i.test(v)) out.add(v.toLowerCase());
          } else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) visit(x, k);
        };
        try {
          visit(JSON.parse(readFileSync(p, "utf8")), "");
        } catch {
          /* not JSON */
        }
      }
    }
  };
  walk(run.dir);
  walk(join(ROOT, ".state"));
  return [...out];
}

async function main(): Promise<void> {
  say(`# guide cycle in Portuguese with the order texts sealed to each guardian, run ${run.id}`);
  const pins = JSON.parse(readFileSync(join(ROOT, "deployments/warrant-wasm.json"), "utf8")) as { pins: { name: string; sha256: string; commit: string }[] };
  const last = pins.pins.filter((x) => x.name.startsWith("warrant-")).pop()!;
  say(`last pin: ${last.name} (${last.sha256})`);
  const head = (await new Promise<string>((r) => {
    const c = spawn("git", ["rev-parse", "HEAD"], { cwd: ROOT });
    let s = "";
    c.stdout.on("data", (d: Buffer) => (s += d.toString()));
    c.on("close", () => r(s.trim()));
  }));
  const script = toHex(sha256(readFileSync(join(ROOT, "packages/guardian/test/e2e/guide-cycle-tipoff.ts"))));
  say(`code: commit ${head}; this script's SHA-256 ${script}`);

  // Step 1 of the guides: each guardian makes its card.
  const inits = await Promise.all([
    guardian("g1", ["init", "--label", "Guardião 1 (teste)"]),
    guardian("g2", ["init"]),
    guardian("g3", ["init"]),
  ]);
  const cards: string[] = [];
  for (const [i, r] of inits.entries()) {
    const m = /guardian card\n\s*stellar: (G[A-Z2-7]{55})\n\s*x25519:\s+(x25519:[0-9a-f]{64})\n\s*label:[^\n]*/.exec(r.text);
    check(`guardian ${i + 1}: the guardian card`, m !== null);
    const path = join(run.dir, `g${i + 1}`, "card.txt");
    writeFileSync(path, `guardian card\n  stellar: ${m![1]}\n  x25519:  ${m![2]}\n`);
    cards.push(path);
  }

  // The operator deploys the stack and the instance in bound mode (#983 registry).
  await cmd("operator", ["npm", "run", "operator", "--", "init"], { pt: false });
  const stack = await deployStack(run, run.operatorKey());
  const dep = await cmd("operator", ["npm", "run", "operator", "--", "deploy", "--yes", ...cards.flatMap((c) => ["--cards", c]), "--registry", stack.registry, "--auditor-id", String(AUDITOR_ID), "--token", stack.token, "--mode", "bound", "--out", run.instance, "--min-notice", "60", "--grace", "60"], { pt: false });
  const contract = /deployed (C[A-Z2-7]{55}) \(mode Bound\)/.exec(dep.text)![1]!;
  const deployTx = run.txs.find((t) => t.what.includes(`deployed ${contract}`))?.hash ?? "";
  const chain = new WarrantClient(contract);
  check(`the instance runs the last pin ${last.name}`, wasmOf(await chain.executable()) === last.sha256);

  // Step 2: status, then the key ceremony with the commands of the guides.
  const st = await guardian("g1", ["status"]);
  check("status shows guardian 1 of 3, the stage and the dkg", /guardião 1 de 3/.test(st.text) && /etapa/.test(st.text) && /dkg/.test(st.text));
  const dkg = await Promise.all([guardian("g1", ["next", "--wait", "15m"]), guardian("g2", []), guardian("g3", [])]);
  for (const [i, r] of dkg.entries()) check(`guardian ${i + 1}: chave do grupo criada (group key created)`, /chave do grupo criada/.test(r.text) && /group key created/.test(r.text));
  const gk = (await chain.groupKey())!;
  check("registry get_key(0) == K", toHex((await registryKey(stack.registry, AUDITOR_ID))!) === toHex(gk.key));

  // A real confidential transfer under the quorum key.
  const client = chainClient({ network: "testnet", registry: stack.registry, token: stack.token, verifier: stack.verifier });
  const frank = participant(`tipoff-frank-${run.id}`, stack.token);
  const grace = participant(`tipoff-grace-${run.id}`, stack.token);
  let sent: Awaited<ReturnType<typeof confidentialTransfer>> | null = null;
  for (let attempt = 1; attempt <= 3 && !sent; attempt += 1) {
    try {
      const depl = { network: "testnet", registry: stack.registry, token: stack.token, verifier: stack.verifier };
      const from = await ensureRegistered(client, depl, frank, AUDITOR_ID);
      await ensureRegistered(client, depl, grace, AUDITOR_ID);
      sent = await confidentialTransfer(client, frank, engine(client, frank, from), grace, AMOUNT, "phase 9 transfer under the guardians' key");
    } catch (err) {
      say(`transfer attempt ${attempt} failed: ${(err as Error).message}`);
      await sleep(10_000);
    }
  }
  await closeProvers();
  if (!sent) throw new Error("no confidential transfer");
  run.tx("frank", `confidential transfer ${AMOUNT} stroops under auditor id ${AUDITOR_ID}`, sent.tx.hash);
  const transferTx = sent.tx.hash;

  // The authority: identity, registration, two warrants with the legal basis sealed to each guardian.
  await authority(["init", "--label", "Example Court, testnet fiction"]);
  await authority(["register", "--record"]);
  const o1 = await authority(["open", "--tx", transferTx, "--legal-file", textFile("legal-1.txt", LEGAL1), "--notice", "600s", "--expires", "570s", "--record"]);
  const o2 = await authority(["open", "--tx", transferTx, "--legal-file", textFile("legal-2.txt", LEGAL2), "--notice", "660s", "--expires", "630s", "--record"]);
  check("--legal-file: the order texts are not on the authority's command line", !run.procs.some((p) => (p as { command: string }).command.includes("tipoff-1") || (p as { command: string }).command.includes("tipoff-2")));
  for (const o of [o1, o2]) check("the authority files the commitment and the sealed copies, not the text", /legal basis sealed to each guardian and filed in/.test(o.text));
  const c1 = /warrant 1 opened: .*legal basis commitment ([0-9a-f]{64})/.exec(o1.text)![1]!;
  const c2 = /warrant 2 opened: .*legal basis commitment ([0-9a-f]{64})/.exec(o2.text)![1]!;

  // What is public before the notice date: the instance file and the chain.
  const pub = readFileSync(run.instance, "utf8");
  check("the public instance file has no legal basis text in the clear", !pub.includes(LEGAL1) && !pub.includes(LEGAL2) && !pub.includes("tipoff-1") && !pub.includes("tipoff-2"));
  const f0 = instanceFile();
  check("the instance file has no clear-text documents", Object.keys(f0.documents ?? {}).length === 0);
  for (const [n, c, legal] of [[1, c1, LEGAL1], [2, c2, LEGAL2]] as const) {
    const doc = f0.sealedDocuments?.[c];
    check(`warrant ${n}: one sealed copy for each guardian and the authority (boxes 0 to 3)`, !!doc && JSON.stringify(Object.keys(doc.boxes).sort()) === JSON.stringify(["0", "1", "2", "3"]) && doc.kind === "legal-basis");
    const w = (await chain.warrant(n))!;
    check(`warrant ${n}: legal_basis_hash on chain is the commitment, not the plain SHA-256 of the text`, toHex(w.legalBasisHash) === c && c !== plainSha(legal));
  }
  const v0 = await cmd("verifier", ["npm", "run", "verify", "--", "--instance", run.instance], { pt: false });
  check("npm run verify, before the notice date: the legal basis is sealed, only its commitment is public", (v0.text.match(/legal basis: sealed until the notice date [^\n]*only its salted commitment [0-9a-f.]+ is public, with one sealed copy for each of guardians 1, 2, 3/g) ?? []).length === 2);
  check("npm run verify, before the notice date: 0 failed", /0 failed/.test(v0.text));

  // Step 3 of the guides: guardian 1 reviews and approves; guardians 2 and 3 use the plain command.
  await guardian("g1", ["status"]);
  const r1 = await guardian("g1", ["review", "1"]);
  check("review shows the authority, the hash of the legal basis and its text opened from the sealed copy", /Example Court, testnet fiction/.test(r1.text) && new RegExp(`base legal:\\s+sha256 ${c1}`).test(r1.text) && r1.text.includes(`"${LEGAL1}"`) && /lacrado: aberto com a sua chave; só fica público na data de aviso/.test(r1.text));
  check("review: the sealed copy opens with guardian 1's key and matches the commitment; no failed check", /ok\s+o texto da base legal abre com a sua chave e confere com o compromisso na rede/.test(r1.text) && !/FALHOU/.test(r1.text));

  // The same review on copies of the instance file, changed: a copy sealed for guardian 2, and the text in the clear.
  const swapped = tamperedCopy("instance-swapped-box.json", (f) => {
    const d = f.sealedDocuments![c1]!;
    d.boxes["1"] = d.boxes["2"]!;
  });
  const rs = await guardian("g1", ["review", "1"], { env: { WARRANT_INSTANCE: swapped }, expect: "fail" });
  check("a copy sealed for another guardian does not open: the review fails (exit 2)", rs.code === 2 && /FALHOU\s+o texto da base legal lacrado para você não abre com a sua chave/.test(rs.text));
  const as = await guardian("g1", ["approve", "1"], { env: { WARRANT_INSTANCE: swapped }, expect: "fail" });
  check("approve refuses with that copy", /não aprovo a ordem 1/.test(as.text));
  check("and no vote reached the chain", (await chain.warrant(1))!.approvals.length === 0);
  // A leak is a text that opens the commitment: the real text with the real salt, from the authority's own record of warrant 1.
  const salt1 = (JSON.parse(readFileSync(join(run.home("authority"), "warrants", `${contract}-1.json`), "utf8")) as { legalSalt: string }).legalSalt;
  const clear = tamperedCopy("instance-clear-text.json", (f) => {
    f.publishedDocuments = { [c1]: { text: LEGAL1, salt: salt1 } };
  });
  const rc = await guardian("g1", ["review", "1"], { env: { WARRANT_INSTANCE: clear }, expect: "fail" });
  check("a text in the clear that opens the commitment before the notice date fails the review (it would tip off the target; exit 2)", rc.code === 2 && /FALHOU\s+O texto da base legal já está em claro no arquivo público da instância antes da data de aviso/.test(rc.text));
  const ac = await guardian("g1", ["approve", "1"], { env: { WARRANT_INSTANCE: clear }, expect: "fail" });
  check("approve refuses with the leaked text too, and no vote reaches the chain", /não aprovo a ordem 1/.test(ac.text) && (await chain.warrant(1))!.approvals.length === 0);
  // An entry that does not open the commitment (a zero salt) is not the order: set aside with a note, and the review passes on the own box.
  const junk = tamperedCopy("instance-junk-entry.json", (f) => {
    f.publishedDocuments = { [c1]: { text: LEGAL1, salt: "00".repeat(32) } };
  });
  const rj = await guardian("g1", ["review", "1"], { env: { WARRANT_INSTANCE: junk } });
  check("an entry that does not open the commitment is set aside with a note; the review reads the own box (exit 0)", rj.code === 0 && /aviso\s+uma entrada sob [0-9a-f.]+ no arquivo da instância não abre o compromisso/.test(rj.text) && !/FALHOU/.test(rj.text));

  // approve shows the review and asks (audit G7): guardian 1 answers yes in its terminal.
  const approver = guardian("g1", ["approve", "1"], { policy: () => "s" });
  await sleep(12_000);
  const g2policy: Policy = (prompt, since) => {
    if (/RECUSA/.test(prompt)) return "s";
    const ids = [...since.matchAll(/Ordem (\d+) \(estado/g)].map((m) => m[1]);
    return ids[ids.length - 1] === "1" ? "s" : "n";
  };
  const p2 = await guardian("g2", [], { policy: g2policy });
  const a1 = await approver;
  const p3 = await guardian("g3", [], { policy: g2policy });
  check("guardian 2's plain command shows the legal basis opened from its own sealed copy", p2.text.includes(`"${LEGAL1}"`) && p2.text.includes(`"${LEGAL2}"`) && !/FALHOU/.test(p2.text));
  check("guardian 3's plain command shows warrant 2's legal basis from its own sealed copy", p3.text.includes(`"${LEGAL2}"`) && !/FALHOU/.test(p3.text));
  check("entrega gravada (delivery recorded), guardians 1 and 2", /entrega gravada/.test(a1.text) && /entrega gravada/.test(p2.text));
  const w1 = (await chain.warrant(1))!;
  const w2 = (await chain.warrant(2))!;
  check("warrant 1 approved by guardians 1 and 2 and delivered", w1.decision === "Approved" && w1.delivered.length === 2);
  check("warrant 2 rejected by guardians 2 and 3", w2.decision === "Rejected");

  const res = await authority(["result", "1"]);
  check("the authority opens warrant 1: amount and C_transfer check OK", new RegExp(`amount ${AMOUNT} stroops`).test(res.text) && /C_transfer check OK/.test(res.text));

  // An extension of warrant 1 under a new order, sealed the same way.
  const newNotice = w1.noticeAt + 120;
  const ex = await authority(["extend", "1", "--notice", new Date(newNotice * 1000).toISOString().replace(/\.000Z$/, "Z"), "--order-file", textFile("order-1x.txt", ORDER1X), "--record"]);
  const cx = /order commitment ([0-9a-f]{64})/.exec(ex.text)![1]!;
  const f1 = instanceFile();
  check("--order-file: the extension order is not on the command line", !run.procs.some((p) => (p as { command: string }).command.includes("extension of the notice date")));
  check("the extension order is filed sealed (boxes 0 to 3), not in the clear", f1.sealedDocuments?.[cx]?.kind === "extension-order" && Object.keys(f1.sealedDocuments[cx]!.boxes).length === 4 && !readFileSync(run.instance, "utf8").includes(ORDER1X));
  const e1 = await guardian("g1", ["extend", "1"], { policy: () => "s" });
  const e2 = await guardian("g2", [], { policy: () => "s" });
  check("guardians 1 and 2 read the new order from their sealed copies", e1.text.includes(`"${ORDER1X}"`) && e2.text.includes(`"${ORDER1X}"`));
  check("the extension applied: notice date moved by 120 s", (await chain.warrant(1))!.noticeAt === newNotice && (await chain.extensions(1)).some((e) => toHex(e.orderHash) === cx));

  // Before the notice date the authority cannot publish the texts.
  const early = await authority(["publish", "1"], { expect: "fail" });
  check("publish before the notice date is refused: the order texts stay sealed", /has not passed/.test(early.text) && (await chain.warrant(1))!.revealedAt === null);

  // Step 4: at the notice date, the trail, then the order texts with their salts.
  await waitUntil(newNotice, "the notice date of warrant 1");
  const n1 = await guardian("g1", ["next"]);
  const n2 = await guardian("g2", []);
  const n3 = await guardian("g3", []);
  check("trilha publicada (trail published)", /trilha publicada/.test(n1.text) || /trilha publicada/.test(n2.text));
  check("guardian 3: Nada pendente agora. Rode o mesmo comando quando o operador avisar.", n3.text.includes("Nada pendente agora. Rode o mesmo comando quando o operador avisar."));
  await waitUntil(w2.noticeAt, "the notice date of warrant 2");
  const pb1 = await authority(["publish", "1", "--record"]);
  const pb2 = await authority(["publish", "2", "--record"]);
  check("the authority publishes the legal basis and the extension order of warrant 1", pb1.text.includes(`"${LEGAL1}"`) && pb1.text.includes(`"${ORDER1X}"`) && /order text\(s\) published in/.test(pb1.text));
  check("warrant 2 (rejected): no trail, and its legal basis stays sealed after its notice date", /warrant 2 is rejected: no trail to publish/.test(pb2.text) && /stays sealed, because warrant 2 was never approved/.test(pb2.text) && !pb2.text.includes(`"${LEGAL2}"`) && !instanceFile().publishedDocuments?.[c2]);
  const vk = await cmd("verifier", ["npm", "run", "verify", "--", "--instance", run.instance, "--warrant", "2"], { pt: false });
  check("npm run verify: warrant 2's legal basis stays sealed, a normal state (no warning)", /ok +legal basis: stays sealed, as it should: warrant 2 was rejected/.test(vk.text) && /0 warnings/.test(vk.text));
  // --unapproved, on a copy of the instance file: the run's own file keeps warrant 2's text sealed.
  const forced = tamperedCopy("instance-unapproved.json", () => {});
  const pb2u = await authority(["publish", "2", "--record", "--unapproved"], { env: { WARRANT_INSTANCE: forced } });
  const fc = JSON.parse(readFileSync(forced, "utf8")) as { publishedDocuments?: Record<string, { text: string; salt: string }> };
  check("with --unapproved (on a copy of the instance file) the authority publishes warrant 2's legal basis on purpose, and it opens the commitment", pb2u.text.includes(`"${LEGAL2}"`) && /order text\(s\) published in/.test(pb2u.text) && fc.publishedDocuments?.[c2]?.text === LEGAL2 && publishedOrderMatches(fromHex(c2), LEGAL2, fromHex(fc.publishedDocuments[c2]!.salt)));
  check("the run's own instance file keeps warrant 2's text sealed", !instanceFile().publishedDocuments?.[c2] && !readFileSync(run.instance, "utf8").includes(LEGAL2));
  const f2 = instanceFile();
  for (const [what, c, text] of [["warrant 1, legal basis", c1, LEGAL1], ["warrant 1, extension order", cx, ORDER1X]] as const) {
    const d = f2.publishedDocuments?.[c];
    check(`${what}: the published text and salt open the commitment on chain`, !!d && d.text === text && publishedOrderMatches(fromHex(c), d.text, fromHex(d.salt)));
  }
  const v1 = await cmd("verifier", ["npm", "run", "verify", "--", "--instance", run.instance], { pt: false });
  check("npm run verify, after the notice date: warrant 1's published legal basis opens its commitment", (v1.text.match(/ok +legal basis: the text published at the notice date, with its salt, opens the commitment/g) ?? []).length === 1);
  check("npm run verify, after the notice date: warrant 2's legal basis stays sealed, as it should", /ok +legal basis: stays sealed, as it should: warrant 2 was rejected/.test(v1.text));
  check("npm run verify, after the notice date: the extension order too", /ok +extension order [0-9a-f.]+: the text published at the notice date, with its salt, opens the commitment/.test(v1.text));
  check("npm run verify, after the notice date: 0 failed", /0 failed/.test(v1.text));
  const forged = tamperedCopy("instance-forged-text.json", (f) => {
    f.publishedDocuments![c1]!.text = LEGAL1.replace("tipoff-1", "tipoff-9");
  });
  const vf = await cmd("verifier", ["npm", "run", "verify", "--", "--instance", forged, "--warrant", "1"], { pt: false, expect: "fail" });
  check("npm run verify rejects a published text that does not match its commitment (exit 1)", vf.code === 1 && /FAIL +legal basis: the published text does NOT match the commitment on chain/.test(vf.text));
  const ra = await guardian("g1", ["review", "1"]);
  check("review after the notice date: the published text matches its commitment", /publicado na data de aviso/.test(ra.text) && /ok\s+o texto da base legal, publicado na data de aviso, confere com o compromisso na rede/.test(ra.text));

  // A third warrant whose notice date is 30 days away: its text is sealed and stays so (nobody reviews it in this run).
  const o3 = await authority(["open", "--tx", transferTx, "--legal-file", textFile("legal-3.txt", LEGAL3), "--notice", "30d", "--expires", "29d", "--record"]);
  const c3 = /warrant 3 opened: .*legal basis commitment ([0-9a-f]{64})/.exec(o3.text)![1]!;
  check("warrant 3: the instance file holds its commitment and sealed copies, not its text", !readFileSync(run.instance, "utf8").includes(LEGAL3) && !!instanceFile().sealedDocuments?.[c3]);
  const v3 = await cmd("verifier", ["npm", "run", "verify", "--", "--instance", run.instance, "--warrant", "3"], { pt: false });
  check("npm run verify: warrant 3's legal basis is sealed until its notice date", /legal basis: sealed until the notice date [^\n]*one sealed copy for each of guardians 1, 2, 3/.test(v3.text));

  // The contract and the registry live at least until KEEP_UNTIL: instance and wasm of each, extended.
  const registryWasm = (await contractWasmHash(stack.registry))!;
  const keys = [instanceKey(contract), codeKey(last.sha256), instanceKey(stack.registry), codeKey(registryWasm)];
  const names = ["warrant instance", "warrant wasm", "registry instance", "registry wasm"];
  const before = await entryLives(keys);
  const needed = before.latest + Math.ceil((KEEP_UNTIL - (await ledgerTime())) / 5);
  const extendTo = needed - before.latest + 60_000;
  const ext = await extendTtl(run.operatorKey(), keys, extendTo);
  run.tx("operator", `extend the TTL of the warrant and registry instances and wasm to ${extendTo} ledgers (until about ledger ${before.latest + extendTo})`, ext.hash);
  const after = await entryLives(keys);
  const ttl = names.map((name, i) => ({ entry: name, liveUntilLedger: after.lives[i]!.liveUntil }));
  say(`TTL: ${ttl.map((t) => `${t.entry} until ledger ${t.liveUntilLedger}`).join(", ")}; 2027-01-31T23:59:59Z is about ledger ${needed} at 5 s a ledger`);
  check("the warrant contract and the registry live past 2027-01-31 (instance and wasm, at 5 s a ledger)", ttl.every((t) => t.liveUntilLedger !== null && t.liveUntilLedger >= needed));

  // Phrases of the guides, and secrets.
  const all = outputs.join("\n");
  const phrases = [
    "guardian card", "stellar: G", "x25519:", "label:", "guardião 1 de 3", "etapa", "dkg",
    "aguardando os outros guardiões", "waiting for other guardians", "chave do grupo criada", "group key created",
    "stellar.expert/explorer/testnet/tx/", "Example Court, testnet fiction", "base legal:", "sha256",
    "Aprovar esta ordem? (s/n)", "aguardando a aprovação de outro guardião para entregar", "aguardando a aprovação de outro guardião",
    "entrega gravada", "delivery recorded", "Registrar a RECUSA desta ordem na rede? (s/n)", "Aprovar esta prorrogação? (s/n)",
    "trilha publicada", "trail published", "Nada pendente agora", "Nada pendente agora. Rode o mesmo comando quando o operador avisar.",
  ].map((p) => ({ phrase: p, seen: all.includes(p) }));
  for (const p of phrases) say(`  phrase ${p.seen ? "seen" : "MISSING"}: ${p.phrase}`);
  const secrets = secretsOnDisk();
  const leaks = outputs.filter((t) => /\bS[A-Z2-7]{55}\b/.test(t) || secrets.some((s) => t.toLowerCase().includes(s))).length;
  check(`no output shows a secret key (${secrets.length} secrets checked: Stellar, X25519, Grumpkin, shares)`, leaks === 0 && secrets.length >= 10);
  check("warrant 3's text appears in no output of a guardian or the verifier", !outputs.filter((t) => !/npm run authority|authority\.ts/.test(t)).some((t) => t.includes(LEGAL3)));

  const final = instanceFile();
  const txs = await run.facts();
  const ok = checks.every((c) => c.ok) && phrases.every((p) => p.seen);
  const summary = {
    run: run.id,
    what:
      "The guardian guides in Portuguese, steps 1 to 4, on the testnet in bound mode with the #983 registry, with the court order texts sealed to each guardian: each guardian with its own WARRANT_HOME, each command its own process, typed as in the guides (npm run guardian ...) in a pseudoterminal; LANG=pt_BR.UTF-8 without WARRANT_LANG; WARRANT_KEYSTORE=off; NO_COLOR=1. The authority seals each legal basis (and the extension order) to the three guardians and itself and files only the salted commitment and the sealed copies in the instance file; the authority passes each text in a file (--legal-file, --order-file); at the notice date it publishes the texts and salts of warrant 1, and the text of warrant 2 (refused) stays sealed (--unapproved publishes it only on a copy of the instance file); npm run verify checks them. The TTL of the warrant and registry instances and wasm is extended past 2027-01-31. Changed copies of the instance file are refused (a copy sealed for another guardian, the text with its real salt in the clear before the notice date, a forged published text), and an entry that does not open its commitment is set aside with a note. Warrant 3 is opened at the end with a notice date 30 days away and nobody reviews it: its text, testnet fiction written in this script, is replaced by a placeholder in this log, and its salt was deleted with the run's folder, so nobody can confirm its commitment. No secret is recorded.",
    code: head,
    scriptSha256: script,
    pin: { name: last.name, sha256: last.sha256, commit: last.commit },
    contract,
    deployTx,
    registry983: stack.registry,
    token: stack.token,
    verifier: stack.verifier,
    auditorId: AUDITOR_ID,
    guardians: (await chain.guardians()).map((g) => ({ index: g.index, address: g.address })),
    groupKey: toHex(gk.key),
    transfer: { tx: transferTx, amount: AMOUNT.toString() },
    warrants: {
      "1": `${(await chain.status(1)).state}, ${(await chain.violations(1)).length} violations, notice date extended once`,
      "2": (await chain.status(2)).state,
      "3": `${(await chain.status(3)).state}, notice date ${new Date((await chain.warrant(3))!.noticeAt * 1000).toISOString()}`,
    },
    orders: [
      { warrant: 1, kind: "legal-basis", commitment: c1, plainSha256OfText: plainSha(LEGAL1), published: true },
      { warrant: 1, kind: "extension-order", commitment: cx, plainSha256OfText: plainSha(ORDER1X), published: true },
      { warrant: 2, kind: "legal-basis", commitment: c2, plainSha256OfText: plainSha(LEGAL2), published: false, note: "refused: stays sealed; --unapproved published it only on a copy of the instance file" },
      { warrant: 3, kind: "legal-basis", commitment: c3, published: false },
    ],
    instanceFile: { sealedDocuments: final.sealedDocuments, publishedDocuments: final.publishedDocuments, labels: final.labels },
    ttl: { tx: ext.hash, extendToLedgers: extendTo, ledgerAtExtension: before.latest, keepUntil: "2027-01-31T23:59:59Z", estimatedLedgerOfKeepUntil: needed, entries: ttl },
    checks,
    phrases,
    outputsWithASecretKey: leaks,
    seconds: Math.round((Date.now() - t0) / 1000),
    processes: run.procs,
    transactions: txs,
  };
  say(ok ? "all checks passed" : "SOME CHECKS FAILED");
  if (!ok) process.env.WARRANT_WRITE_EVIDENCE = "0";
  run.writeEvidence(EVIDENCE, summary);
  if (!ok) {
    process.env.WARRANT_KEEP_RUN = "1";
    process.exitCode = 1;
  }
}

/** The gate example's helpers write its deployment and transaction files (gate/deployments, tracked): put them back. */
function restoreGate(): Promise<void> {
  return new Promise((r) => spawn("git", ["checkout", "--", "gate"], { cwd: ROOT, stdio: "inherit" }).on("close", () => r()));
}

main()
  .catch((err: unknown) => {
    say(`error: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
    process.exitCode = 1;
    process.env.WARRANT_KEEP_RUN = "1";
    writeFileSync(join(run.dir, "partial.log"), `${run.logLines.join("\n")}\n`);
  })
  .finally(async () => {
    await restoreGate();
    run.cleanup();
  });
