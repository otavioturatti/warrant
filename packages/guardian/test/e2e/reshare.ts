/**
 * The redistribution of the shares on the testnet, with the guardian command
 * run as separate processes (one WARRANT_HOME per guardian, each command its
 * own process in a pseudoterminal, script -qfec from util-linux), on a fresh
 * #983 registry, token and instance in bound mode (as pop-stack.ts does):
 *
 *   1. three guardians make the key (DKG and proof of possession);
 *   2. a real confidential transfer under the group key;
 *   3. guardian 1 proposes replacing guardian 3 by a guardian 4
 *      (npm run guardian -- reshare --cards ...), the operator writes the new
 *      guardians into the instance file, guardian 2's plain npm run guardian
 *      asks "Aprovar a troca dos guardiões? (s/n)" and deals; guardians 1
 *      and 2 deal, the three new guardians confirm with npm run guardian --
 *      next; guardian 3's next run erases its old share;
 *   4. the key and the registry key are the same; a warrant on the transfer
 *      from before, approved and delivered by guardians 1 and 4, opens
 *      exactly as the SDK's auditTransfer does with the whole key (the key
 *      put together here, in this test, from the two new share files);
 *   5. npm run verify recomputes the new K_i from the dealings.
 *
 *   node --import tsx packages/guardian/test/e2e/reshare.ts    (from the repository root, after
 *                                                              stellar contract build in contracts/warrant)
 *
 * The build deployed is the local build of this commit (operator deploy
 * --local-build). Until the coordinator pins it in deployments/warrant-wasm.json,
 * the guardian command and npm run verify refuse an unpinned build, so while
 * this run lasts the pins file holds one more entry for it, and git checkout
 * puts the file back at the end (it must be unchanged at the start). Once the
 * build is pinned, the file is not touched.
 *
 * WARRANT_WRITE_EVIDENCE=1 writes contracts/warrant/evidence/testnet-reshare.json
 * and .log when every check passes. The run folder under .state (test keys) is
 * deleted at the end; no secret is printed or recorded, and the logs write the
 * home folder as ~. About 15 minutes and some testnet XLM from friendbot.
 */

import { execFileSync, spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { sha256 } from "@noble/hashes/sha2";
import { RpcTransferLookup, WarrantClient, registryKey, wasmOf } from "@warrant/chain";
import { bytesToBigInt, fromHex, toHex } from "@warrant/core";
import { auditTransfer } from "@warrant/confidential-token-sdk";

import { chainClient, closeProvers, confidentialTransfer, engine, ensureRegistered, participant } from "../../../../examples/gate/src/confidential.js";
import { loadAuthority, openResult } from "../../../cli/src/authority-core.js";
import { reconstructSecretTestOnly } from "../../../core/test/helpers.js";
import { AUDITOR_ID, ROOT, Run, deployStack } from "./pop-stack.js";

const EVIDENCE = "testnet-reshare";
const AMOUNT = 66_000_000n;
const LEGAL = "Example Court, testnet fiction: order 2026-12-18/reshare-1";
const PINS = join(ROOT, "deployments/warrant-wasm.json");
const BUILT = join(ROOT, "contracts/warrant/target/wasm32v1-none/release/warrant.wasm");

const run = new Run(EVIDENCE);
const t0 = Date.now();
const outputs: string[] = [];
const checks: { name: string; ok: boolean; detail?: string }[] = [];

const redact = (s: string) => s.split(run.dir).join("<run>").split(homedir()).join("~");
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
const PROMPTS = [/\((s\/n|y\/n)\)\s*$/];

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
    LANG: o.pt === true ? "pt_BR.UTF-8" : "C.UTF-8",
    ...o.env,
  };
  delete env.WARRANT_LANG;
  delete env.LC_ALL;
  const started = Date.now();
  const child = spawn("script", ["-qfec", argv.map(quote).join(" "), "/dev/null"], { cwd: ROOT, env, stdio: ["pipe", "pipe", "pipe"] });
  const rec = { who, command: redact(line), lang: o.pt === true ? "pt" : "en", started: new Date(started).toISOString(), seconds: 0, exit: null as number | null, killed: false };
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
const authority = (args: string[], o: CmdOpts = {}) => cmd("authority", ["npm", "run", "authority", "--", ...args], o);
const operator = (args: string[], o: CmdOpts = {}) => cmd("operator", ["npm", "run", "operator", "--", ...args], o);

function textFile(name: string, text: string): string {
  const path = join(run.dir, name);
  writeFileSync(path, `${text}\n`);
  return path;
}

const sharePath = (who: string, contract: string) => join(run.home(who), "instances", contract, "share.json");
/** A share file of the run (WARRANT_KEYSTORE=off: plain JSON); never printed. */
function shareOf(who: string, contract: string): { index: number; share: bigint; generation: number } | null {
  const p = sharePath(who, contract);
  if (!existsSync(p)) return null;
  const f = JSON.parse(readFileSync(p, "utf8")) as { index: number; share: string; generation?: number };
  return { index: f.index, share: bytesToBigInt(fromHex(f.share)), generation: f.generation ?? 1 };
}

/** Every secret the run's folders hold: Stellar secret keys, X25519 and Grumpkin secrets, shares. */
function secretsOnDisk(extra: string[]): string[] {
  const out = new Set<string>(extra);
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

let pinnedForRun = false;

async function main(): Promise<void> {
  say(`# redistribution of the shares on the testnet, run ${run.id}`);
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT }).toString().trim();
  const script = toHex(sha256(readFileSync(join(ROOT, "packages/guardian/test/e2e/reshare.ts"))));
  say(`code: commit ${head}; this script's SHA-256 ${script}`);
  if (!existsSync(BUILT)) throw new Error(`no local build at ${BUILT}: run stellar contract build in contracts/warrant`);
  const wasmSha = toHex(sha256(readFileSync(BUILT)));
  const pinsText = readFileSync(PINS, "utf8");
  const pins = JSON.parse(pinsText) as { pins: { name: string; crate: string; sha256: string; commit: string; popBinding?: string }[] };
  const pinned = pins.pins.find((p) => p.sha256 === wasmSha);
  if (pinned) say(`local build ${wasmSha} is pinned as ${pinned.name}`);
  else {
    execFileSync("git", ["diff", "--quiet", "--", "deployments/warrant-wasm.json"], { cwd: ROOT });
    const entry = { name: `local-${wasmSha.slice(0, 8)}`, crate: "contracts/warrant", sha256: wasmSha, commit: head, popBinding: "rfc9591" };
    const at = pins.pins.findIndex((p) => p.crate !== "contracts/warrant");
    pins.pins.splice(at < 0 ? pins.pins.length : at, 0, entry);
    writeFileSync(PINS, `${JSON.stringify(pins, null, 2)}\n`);
    pinnedForRun = true;
    say(`local build ${wasmSha} is not pinned yet: pinned for this run only as ${entry.name} (the file is restored at the end)`);
  }

  // Each guardian makes its card; guardian 4 too (it joins later).
  const inits = await Promise.all([guardian("g1", ["init", "--label", "Guardian 1 (test)"]), guardian("g2", ["init"]), guardian("g3", ["init"]), guardian("g4", ["init", "--label", "Guardian 4 (test)"])]);
  const cards: string[] = [];
  const addresses: string[] = [];
  for (const [i, r] of inits.entries()) {
    const m = /guardian card\n\s*stellar: (G[A-Z2-7]{55})\n\s*x25519:\s+(x25519:[0-9a-f]{64})/.exec(r.text);
    check(`guardian ${i + 1}: the guardian card`, m !== null);
    const path = join(run.dir, `g${i + 1}`, "card.txt");
    writeFileSync(path, `guardian card\n  stellar: ${m![1]}\n  x25519:  ${m![2]}\n${i === 3 ? "  label:   Guardian 4 (test)\n" : ""}`);
    cards.push(path);
    addresses.push(m![1]!);
  }

  // The operator deploys the stack and the instance of the local build in bound mode (#983 registry).
  await operator(["init"]);
  const stack = await deployStack(run, run.operatorKey());
  const dep = await operator(["deploy", "--yes", "--cards", cards[0]!, "--cards", cards[1]!, "--cards", cards[2]!, "--registry", stack.registry, "--auditor-id", String(AUDITOR_ID), "--token", stack.token, "--mode", "bound", "--local-build", "--out", run.instance, "--min-notice", "60", "--grace", "60"]);
  const contract = /deployed (C[A-Z2-7]{55}) \(mode Bound\)/.exec(dep.text)![1]!;
  const deployTx = run.txs.find((t) => t.what.includes(`deployed ${contract}`))?.hash ?? "";
  const chain = new WarrantClient(contract);
  check("the instance runs the local build of this commit", wasmOf(await chain.executable()) === wasmSha);

  // The key: DKG and the proof of possession, the commands of the guides.
  const dkg = await Promise.all([guardian("g1", ["next", "--wait", "15m"]), guardian("g2", []), guardian("g3", [])]);
  for (const [i, r] of dkg.entries()) check(`guardian ${i + 1}: group key created`, /group key created/.test(r.text));
  const gk = (await chain.groupKey())!;
  const regBefore = toHex((await registryKey(stack.registry, AUDITOR_ID))!);
  check("registry get_key(0) == K", regBefore === toHex(gk.key));
  check("generation 1 after the key ceremony", (await chain.generation()) === 1);
  const old = [1, 2, 3].map((i) => shareOf(`g${i}`, contract)!);
  const k = reconstructSecretTestOnly(new Map([[1, old[0]!.share], [2, old[1]!.share]]));

  // A real confidential transfer under the group key, before the change.
  const client = chainClient({ network: "testnet", registry: stack.registry, token: stack.token, verifier: stack.verifier });
  const hana = participant(`reshare-hana-${run.id}`, stack.token);
  const ivan = participant(`reshare-ivan-${run.id}`, stack.token);
  let sent: Awaited<ReturnType<typeof confidentialTransfer>> | null = null;
  for (let attempt = 1; attempt <= 3 && !sent; attempt += 1) {
    try {
      const depl = { network: "testnet", registry: stack.registry, token: stack.token, verifier: stack.verifier };
      const from = await ensureRegistered(client, depl, hana, AUDITOR_ID);
      await ensureRegistered(client, depl, ivan, AUDITOR_ID);
      sent = await confidentialTransfer(client, hana, engine(client, hana, from), ivan, AMOUNT, "phase 10 transfer before the guardians change");
    } catch (err) {
      say(`transfer attempt ${attempt} failed: ${(err as Error).message}`);
      await sleep(10_000);
    }
  }
  await closeProvers();
  if (!sent) throw new Error("no confidential transfer");
  run.tx("hana", `confidential transfer ${AMOUNT} stroops under auditor id ${AUDITOR_ID}, before the change`, sent.tx.hash);
  const transferTx = sent.tx.hash;

  // Guardian 1 proposes replacing guardian 3 by guardian 4; the operator writes the new guardians into the instance file.
  const prop = await guardian("g1", ["reshare", "--cards", cards[0]!, "--cards", cards[1]!, "--cards", cards[3]!]);
  check("guardian 1: redistribution 1 proposed", /redistribution 1 proposed/.test(prop.text));
  const upd = await operator(["update-guardians", "--cards", cards[3]!]);
  check("the operator writes the new guardians into the instance file", /the new guardians of redistribution 1/.test(upd.text));
  const st4 = await guardian("g4", ["status"]);
  check("guardian 4's status shows the redistribution: guardian 3 LEAVES, guardian 4 JOINS", /Redistribution 1 \(phase Voting\)/.test(st4.text) && /LEAVES/.test(st4.text) && /JOINS/.test(st4.text));

  // Guardian 2's plain command asks (in Portuguese) and, approved, deals its share at once.
  const p2 = await guardian("g2", [], { pt: true, policy: (prompt) => (/Aprovar a troca dos guardiões\? \(s\/n\)/.test(prompt) ? "s" : "n") });
  check('guardian 2: "Aprovar a troca dos guardiões? (s/n)" answered s, the approval and the dealing recorded', /Aprovar a troca dos guardiões\? \(s\/n\)/.test(p2.text) && /Aprovação da troca de guardiões 1 gravada/.test(p2.text) && /a sua parte da chave foi redistribuída/.test(p2.text));

  // Guardian 1 deals; the three new guardians confirm (npm run guardian -- next); guardian 4 gets its share.
  const nx = await Promise.all([guardian("g1", ["next", "--wait", "10m"]), guardian("g4", ["next", "--wait", "10m"]), guardian("g2", ["next", "--wait", "10m"], { pt: true })]);
  check("guardian 1 deals and confirms", /your share dealt to the new guardians/.test(nx[0].text) && /your new share computed and confirmed/.test(nx[0].text));
  check("guardian 4 confirms its share", /your new share computed and confirmed/.test(nx[1].text));
  for (const [who, r] of [["guardian 1", nx[0]], ["guardian 4", nx[1]]] as const) check(`${who}: guardians replaced, same key`, /guardians replaced, same key: generation 2/.test(r.text));
  check("guardian 2: guardiões trocados, mesma chave (guardians replaced, same key)", /guardiões trocados, mesma chave \(guardians replaced, same key\): geração 2/.test(nx[2].text));

  const after = (await chain.groupKey())!;
  const g2info = (await chain.generationInfo(2))!;
  const rs = (await chain.reshareState(1))!;
  check("generation 2, made by redistribution 1, completed", (await chain.generation()) === 2 && g2info.reshare === 1 && rs.phase === "Completed");
  check("the key is the same: group_key() K unchanged", toHex(after.key) === toHex(gk.key));
  check("the registry key is the same: get_key(0) unchanged, still K", toHex((await registryKey(stack.registry, AUDITOR_ID))!) === regBefore);
  check("every K_i changed", after.verification.every((v, i) => toHex(v) !== toHex(gk.verification[i]!)));
  check("the new guardians are 1, 2 and 4", JSON.stringify((await chain.guardians()).map((g) => g.address)) === JSON.stringify([addresses[0], addresses[1], addresses[3]]));
  check("guardian 3 departed on chain", (await chain.departedAt(addresses[2]!)) !== null);
  const fresh = [shareOf("g1", contract)!, shareOf("g2", contract)!, shareOf("g4", contract)!];
  check("the new share files are of generation 2 and match K'_i on chain", fresh.every((s, i) => s.generation === 2 && s.index === i + 1));
  check("guardian 1's share changed", fresh[0]!.share !== old[0]!.share);
  check("the new shares of guardians 1 and 4 put together give the same key k (computed in this test only)", reconstructSecretTestOnly(new Map([[1, fresh[0]!.share], [3, fresh[2]!.share]])) === k);

  // Guardian 3, gone: its next run erases its old share.
  check("guardian 3's old share is on its computer before its next run", existsSync(sharePath("g3", contract)));
  const g3 = await guardian("g3", ["next"], { expect: "fail" });
  check("guardian 3: told it left, its old share erased, no trail left for it to publish (exit 3)", g3.code === 3 && /left the guardians of the instance/.test(g3.text) && /your old share was erased from this computer/.test(g3.text) && /nothing more for you to do on this instance/.test(g3.text) && !existsSync(sharePath("g3", contract)));

  // A warrant on the transfer from before, approved and delivered by guardians 1 and 4.
  await authority(["init", "--label", "Example Court, testnet fiction"]);
  await authority(["register", "--record"]);
  await authority(["open", "--tx", transferTx, "--legal-file", textFile("legal-1.txt", LEGAL), "--notice", "600s", "--expires", "570s", "--record"]);
  check("warrant 1 is bound to generation 2", (await chain.warrant(1))!.generation === 2);
  // approve shows the review and asks (audit G7): guardian 1 answers yes in its terminal.
  const approver = guardian("g1", ["approve", "1", "--wait", "10m"], { policy: () => "y" });
  await sleep(12_000);
  // The question names the endorsement when approving also endorses the authority (audit G8): yes to it too.
  const p4 = await guardian("g4", [], { policy: (prompt) => (/^Approve this warrant\?.*\(y\/n\)$/.test(prompt) ? "y" : "n") });
  const a1 = await approver;
  check("delivery recorded, guardians 1 and 4", /delivery recorded/.test(a1.text) && /delivery recorded/.test(p4.text));
  const st = await chain.status(1);
  check("warrant 1 approved and delivered by guardians 1 and 3 (guardian 4 is guardian 3 of generation 2)", JSON.stringify([...st.delivered].sort()) === "[1,3]");
  const res = await authority(["result", "1"]);
  check("the authority opens warrant 1: amount and C_transfer check OK", new RegExp(`amount ${AMOUNT} stroops`).test(res.text) && /C_transfer check OK/.test(res.text));
  const auth = loadAuthority(run.home("authority"))!;
  const transfers = new RpcTransferLookup(stack.token);
  const opened = (await openResult(chain, auth, transfers, 1)).events[0]!;
  const found = (await transfers.transferAt(opened.event))!;
  const sdk = auditTransfer(k, found.transfer);
  const mine = { amount: opened.amount, senderBalance: opened.senderBalance, senderBlinding: opened.senderBlinding, rTransfer: opened.rTransfer, channelsAgree: opened.channelsAgree };
  check(
    "opened from the deliveries of guardians 1 and 4, the transfer from before reads exactly as the SDK's auditTransfer with the whole key",
    JSON.stringify(mine, (_k, v) => (typeof v === "bigint" ? v.toString() : v)) === JSON.stringify(sdk, (_k, v) => (typeof v === "bigint" ? v.toString() : v)) && opened.amount === AMOUNT && opened.cTransferOk,
  );

  // npm run verify: the generation history, each b0 against K_j, the new K_i recomputed.
  const v = await cmd("verifier", ["npm", "run", "verify", "--", "--instance", run.instance]);
  check("npm run verify: dealers 1 and 2 dealt b0 = K_j of generation 1", /generation 2: dealer 1 dealt b0 = K_1 of generation 1/.test(v.text) && /generation 2: dealer 2 dealt b0 = K_2 of generation 1/.test(v.text));
  check("npm run verify: K'_1, K'_2, K'_3 recomputed from the dealings", [1, 2, 3].every((i) => new RegExp(`generation 2: K'_${i} = K \\+ ${i}`).test(v.text)));
  check("npm run verify: guardians replaced, same key", /guardians replaced, same key: 1 redistribution\(s\) kept K/.test(v.text));
  check("npm run verify: 0 failed", /0 failed/.test(v.text));

  // Phrases and secrets.
  const all = outputs.join("\n");
  const phrases = ["guardian card", "redistribution 1 proposed", "Troca de guardiões 1 (fase Voting)", "Aprovar a troca dos guardiões? (s/n)", "guardiões trocados, mesma chave", "guardians replaced, same key", "your share dealt to the new guardians", "your new share computed and confirmed", "your old share was erased from this computer", "delivery recorded", "stellar.expert/explorer/testnet/tx/"].map((p) => ({ phrase: p, seen: all.includes(p) }));
  for (const p of phrases) say(`  phrase ${p.seen ? "seen" : "MISSING"}: ${p.phrase}`);
  const shareHex = [...old, ...fresh].map((s) => s.share.toString(16).padStart(64, "0"));
  const secrets = secretsOnDisk([...shareHex, k.toString(16).padStart(64, "0")]);
  const leaks = outputs.filter((t) => /\bS[A-Z2-7]{55}\b/.test(t) || secrets.some((s) => t.toLowerCase().includes(s))).length;
  check(`no output shows a secret key (${secrets.length} secrets checked: Stellar, X25519, Grumpkin, old and new shares, k)`, leaks === 0 && secrets.length >= 10);

  const txs = await run.facts();
  const ok = checks.every((c) => c.ok) && phrases.every((p) => p.seen);
  const summary = {
    run: run.id,
    what:
      "The redistribution of the shares without changing the key, on the testnet in bound mode with the #983 registry: each guardian with its own WARRANT_HOME, each command its own process, typed as in the guides (npm run guardian ...) in a pseudoterminal; WARRANT_KEYSTORE=off; NO_COLOR=1. Three guardians make the key; a real confidential transfer is made under it; guardian 1 proposes replacing guardian 3 by guardian 4; guardian 2's plain command asks in Portuguese and approves; guardians 1 and 2 deal their shares (the contract checks each b0 against the dealer's K_j); the three new guardians confirm over the same dealer set and the third confirmation starts generation 2 with K'_i = K + i * B1; guardian 3's next run erases its old share. The key and the registry key do not change; a warrant on the transfer from before, delivered by guardians 1 and 4, opens exactly as the SDK's auditTransfer with the whole key (put together in the test from the two new share files and never printed). npm run verify recomputes every K'_i from the dealings. No secret is recorded.",
    code: head,
    scriptSha256: script,
    build: { sha256: wasmSha, pinned: pinned ? pinned.name : null, note: pinned ? undefined : "the local build of this commit, not pinned yet: deployments/warrant-wasm.json held it only while the run lasted (restored with git checkout at the end)" },
    contract,
    deployTx,
    registry983: stack.registry,
    token: stack.token,
    verifier: stack.verifier,
    auditorId: AUDITOR_ID,
    groupKey: toHex(gk.key),
    registryKeyBefore: regBefore,
    registryKeyAfter: toHex((await registryKey(stack.registry, AUDITOR_ID))!),
    generations: [
      { generation: 1, guardians: addresses.slice(0, 3), verification: gk.verification.map(toHex) },
      { generation: 2, guardians: [addresses[0], addresses[1], addresses[3]], verification: after.verification.map(toHex), reshare: 1, dealers: rs.dealers, approvals: rs.approvals },
    ],
    departed: { guardian3: addresses[2], at: await chain.departedAt(addresses[2]!) },
    transfer: { tx: transferTx, amount: AMOUNT.toString() },
    warrant: { id: 1, generation: 2, state: st.state, delivered: st.delivered, opened: { amount: opened.amount.toString(), cTransferOk: opened.cTransferOk, channelsAgree: opened.channelsAgree, used: opened.used } },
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
function restore(paths: string[]): Promise<void> {
  return new Promise((r) => spawn("git", ["checkout", "--", ...paths], { cwd: ROOT, stdio: "inherit" }).on("close", () => r()));
}

main()
  .catch((err: unknown) => {
    say(`error: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
    process.exitCode = 1;
    process.env.WARRANT_KEEP_RUN = "1";
    writeFileSync(join(run.dir, "partial.log"), `${run.logLines.join("\n")}\n`);
  })
  .finally(async () => {
    await restore(["gate"]);
    if (pinnedForRun) {
      await restore(["deployments/warrant-wasm.json"]);
      say("deployments/warrant-wasm.json restored");
    }
    run.cleanup();
  });
