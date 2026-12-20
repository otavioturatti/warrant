/**
 * The failure paths of the DKG on the Stellar testnet, with the guardian
 * command run as separate processes (one WARRANT_HOME per guardian), on the
 * pinned Warrant build in bound mode and a fresh registry with the #983 fix:
 *
 *   complaint  instance C, in a few minutes. Guardian 3 posts round 1 and its
 *              process is killed; guardians 1 and 2 post both rounds. This
 *              script then sends guardian 3's round 2 with guardian 3's own
 *              key, with a share for guardian 1 that does not match guardian
 *              3's commitments. Guardian 1's npm run guardian -- next complains
 *              (complain); guardian 3's, back, answers by revealing the share
 *              (answer_complaint); the contract checks it against the
 *              commitments and decides ShareRevealed; the three confirm and
 *              prove possession of the key to the registry. Evidence:
 *              contracts/warrant/evidence/testnet-dkg-complaint.json and .log.
 *   setup      instances T and R, for the two one-day windows of the contract
 *              (DKG_STEP_WINDOW and DKG_ANSWER_WINDOW, 86,400 s each,
 *              constants). T: guardian 3 posts round 1 and its process is
 *              killed for good; guardians 1 and 2 post both rounds. R: as C,
 *              but guardian 3 never answers guardian 1's complaint. Writes
 *              contracts/warrant/evidence/testnet-dkg-deadlines-setup.json and
 *              .log (no secret; the finish reads it) and keeps the guardians'
 *              folders, which hold testnet keys, outside the repository
 *              (--keys, default ~/.warrant-dkg-failures, mode 700).
 *   status     when each window closes (UTC and Brasilia) and the DKG of T and R now.
 *   finish     once both windows closed: guardian 1's npm run guardian -- next
 *              calls dkg_timeout on T and resolve_complaint on R, guardians 1
 *              and 2 make each key without guardian 3 and prove possession of
 *              it, and guardian 3, back, gets its share (dkg-deadlines.ts).
 *              Checks the chain, writes contracts/warrant/evidence/
 *              testnet-dkg-deadlines.json and .log, prints the rows for
 *              docs/EVIDENCE.md and deletes the keys. Before the windows close
 *              it says when and exits with code 2 (--wait: sleeps until then).
 *
 * Run: npm run dkg-failures -- <complaint|setup|status|finish> [--keys <dir>] [--wait]
 * No secret is printed or recorded; logs write the home folder as ~. The guardian
 * folders are kept in clear text (WARRANT_KEYSTORE=off), as in the demos.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

import { scValToNative, xdr, type Keypair } from "@stellar/stellar-sdk";
import { WarrantClient, boundAuditor, errorMessage, explorerTx, ledgerTime, loadInstance, registryKey, rpcServer, type DeployedInstance } from "@warrant/chain";
import { H, bytesToBigInt, modN, mul, pointFromBytes, pointToBytes, scalarToBytes, toHex, verifyKeyPossession } from "@warrant/core";

import { loadIdentity } from "../../src/identity.js";
import { loadCoefficients, loadShare } from "../../src/secrets.js";
import { entryLives, extendTtl } from "../../../tools/src/infra.js";
import { brasilia, evidenceRows, faultyRound2, finishCase, linkAfter, recordCase, statusRecord, utc, type CaseResult, type CaseSetup } from "./dkg-deadlines.js";
import { REGISTRY_983_SHA, ROOT, Run, deployStack } from "./pop-stack.js";

const EVIDENCE = join(ROOT, "contracts/warrant/evidence");
const SETUP = "testnet-dkg-deadlines-setup";
const FINISH = "testnet-dkg-deadlines";
const COMPLAINT = "testnet-dkg-complaint";
/** Entries the runs touched that would expire within 15 days are extended to about 30 (518,400 ledgers). */
const KEEP_LEDGERS = 259_200;
const EXTEND_TO = 518_400;

const say = (s = "") => process.stdout.write(`${s}\n`);
const commit = () => execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();

/** The contract's own events of one kind since a ledger, read back from the testnet RPC. */
async function eventsOf(contract: string, fromLedger: number, name: string): Promise<{ txHash: string; ledger: number; value: unknown }[]> {
  const res = await rpcServer().getEvents({ startLedger: fromLedger, filters: [{ type: "contract", contractIds: [contract], topics: [[xdr.ScVal.scvSymbol(name).toXDR("base64"), "*"]] }], limit: 50 });
  // JSON.stringify turns a Buffer into { type: "Buffer", data } before the replacer sees it: bytes are written as hex.
  const hexOf = (x: { type?: unknown; data?: unknown }) => (x.type === "Buffer" && Array.isArray(x.data) ? toHex(Uint8Array.from(x.data as number[])) : null);
  const plain = (v: unknown) => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x && typeof x === "object" ? (hexOf(x) ?? x) : x))) as unknown;
  return res.events.map((e) => ({ txHash: e.txHash, ledger: e.ledger, value: plain(scValToNative(e.value)) }));
}

/** Persistent contract entries (data and code) in the footprints of these transactions. */
async function footprintKeys(hashes: string[]): Promise<xdr.LedgerKey[]> {
  const seen = new Map<string, xdr.LedgerKey>();
  for (const h of hashes) {
    const r = await rpcServer().getTransaction(h);
    if (r.status !== "SUCCESS") continue;
    const data = r.envelopeXdr.v1().tx().ext().value() as xdr.SorobanTransactionData | undefined;
    if (!data || typeof data.resources !== "function") continue;
    const fp = data.resources().footprint();
    for (const k of [...fp.readOnly(), ...fp.readWrite()]) {
      const kind = k.switch().name;
      if (kind === "contractCode" || (kind === "contractData" && k.contractData().durability().name === "persistent")) seen.set(k.toXDR("base64"), k);
    }
  }
  return [...seen.values()];
}

interface Ttl {
  entries: number;
  extended: number;
  extendTx: string | null;
  earliestLiveUntilLedger: number;
  /** Estimated at 5 s per ledger, which is no slower than the testnet: the real date is this one or later. */
  earliestLiveUntilUtc: string;
}

/** Keeps every persistent entry the run touched (the registry's included) alive for at least 15 more days. */
async function keepAlive(run: Run, kp: Keypair): Promise<Ttl> {
  const keys = await footprintKeys(run.txs.map((t) => t.hash));
  const { lives } = await entryLives(keys);
  const short = keys.filter((_, i) => lives[i]!.live && lives[i]!.left! < KEEP_LEDGERS);
  let extendTx: string | null = null;
  if (short.length > 0) {
    const t = await extendTtl(kp, short, EXTEND_TO);
    extendTx = t.hash;
    run.tx("operator", `extend the TTL of ${short.length} contract entries (the registry's among them) to ${EXTEND_TO} ledgers, about 30 days`, t.hash);
  }
  const after = await entryLives(keys);
  const live = after.lives.filter((l) => l.live).map((l) => l.liveUntil!);
  const earliest = Math.min(...live);
  const now = await ledgerTime();
  const t: Ttl = { entries: keys.length, extended: short.length, extendTx, earliestLiveUntilLedger: earliest, earliestLiveUntilUtc: utc(now + (earliest - after.latest) * 5) };
  run.log(`TTL: ${keys.length} contract entries touched by the run, ${after.lives.length - live.length} not live; the earliest lives until ledger ${earliest}, about ${t.earliestLiveUntilUtc} or later`);
  return t;
}

/** `npm run operator -- deploy --mode bound` from three guardian cards; binds `auditorId` of the registry to the new instance. */
async function deployInstance(run: Run, stack: { registry: string; token: string }, auditorId: number, out: string, prefix: string): Promise<DeployedInstance> {
  const cards = [1, 2, 3].map((i) => join(run.home(`${prefix}${i}`), "card.txt"));
  const dep = await run.run("operator", "operator", ["deploy", "--yes", ...cards.flatMap((c) => ["--cards", c]), "--registry", stack.registry, "--auditor-id", String(auditorId), "--token", stack.token, "--mode", "bound", "--out", out]);
  assert.match(dep, /deployed C[A-Z2-7]{55} \(mode Bound\)/);
  assert.match(dep, new RegExp(`bind_auditor\\(${auditorId}, C[A-Z2-7]{55}, G[A-Z2-7]{55}\\)`));
  const inst = loadInstance(out) as DeployedInstance;
  assert.ok(inst.deployed);
  assert.equal(await boundAuditor(stack.registry, auditorId), inst.contract, `the registry binds auditor id ${auditorId} to the new instance`);
  return inst;
}

/** Guardian 3's npm run guardian -- next posts round 1; its process is killed as soon as the link is printed. */
async function round1ThenGone(run: Run, who: string, instance: string): Promise<void> {
  let prev = "";
  const p = run.start("guardian", who, ["next", "--wait", "10m"], {
    env: { WARRANT_INSTANCE: instance },
    onLine: (l, child) => {
      if (/^\s+https:/.test(l) && /DKG round 1 posted/.test(prev)) child.kill("SIGKILL");
      prev = l;
    },
  });
  const r = await p.done;
  assert.match(r.text, /DKG round 1 posted/, r.text);
  assert.doesNotMatch(r.text, /DKG round 2 posted/, r.text);
}

/** Guardians 1 and 2, at the same time: rounds 1 and 2, then they wait for guardian 3 until --wait runs out. */
async function rounds1and2(run: Run, prefix: string, instance: string): Promise<void> {
  const outs = await Promise.all([1, 2].map((i) => run.start("guardian", `${prefix}${i}`, ["next", "--wait", "2m"], { env: { WARRANT_INSTANCE: instance } }).done));
  outs.forEach((o, k) => {
    assert.equal(o.code, 0, `guardian ${k + 1}:\n${o.text}`);
    assert.match(o.text, /DKG round 2 posted/, o.text);
    assert.match(o.text, /waiting for other guardians \(DKG round 2, sealed shares\)/, o.text);
  });
}

function guardiansOf(inst: DeployedInstance) {
  return inst.guardians.map((g) => ({ index: g.index, address: g.address }));
}

async function txTime(hash: string): Promise<number | null> {
  const r = await rpcServer().getTransaction(hash);
  return r.status === "SUCCESS" ? Number(r.createdAt) : null;
}

// ---------------------------------------------------------------- complaint (instance C)

async function complaint(keys: string): Promise<void> {
  if (existsSync(join(EVIDENCE, `${COMPLAINT}.json`))) throw new Error(`contracts/warrant/evidence/${COMPLAINT}.json exists: this run is recorded already`);
  const run = new Run("dkg-complaint", { dir: join(keys, "complaint") });
  const t0 = Date.now();
  try {
    run.log(`# a DKG complaint answered and decided on chain, run ${run.id}`);
    await Promise.all([1, 2, 3].map((i) => run.run("guardian", `g${i}`, ["init", "--label", `complaint guardian ${i}`])));
    await run.run("operator", "operator", ["init"]);
    const kp = run.operatorKey();
    const stack = await deployStack(run, kp);
    const inst = await deployInstance(run, stack, 0, run.instance, "g");
    const chain = new WarrantClient(inst.contract, inst.deployedLedger);

    await round1ThenGone(run, "g3", run.instance);
    await rounds1and2(run, "g", run.instance);
    const coeffs = loadCoefficients(run.home("g3"), inst.contract, 1)!;
    const right = modN(coeffs[0]! + coeffs[1]!);
    const bad = await faultyRound2(chain, run.home("g3"), loadIdentity(run.home("g3"))!.keypair);
    run.tx("g3", "post_dkg_shares epoch 1, sent by this script with guardian 3's key: the share sealed to guardian 1 is f_3(1) + 1, which does not match guardian 3's commitments", bad.hash);

    // Guardian 1 complains; guardians 3 (back) and 2 start once the complaint is on chain.
    let filed!: () => void;
    const onChain = new Promise<"filed">((r) => (filed = () => r("filed")));
    const g1 = run.start("guardian", "g1", ["next", "--wait", "10m"], { onLine: (l) => (/does not verify\. Complaint recorded/.test(l) ? filed() : undefined) });
    if ((await Promise.race([onChain, g1.done.then(() => "ended" as const)])) === "ended") throw new Error(`guardian 1 did not complain:\n${(await g1.done).text}`);
    const g3 = run.start("guardian", "g3", ["next", "--wait", "10m"]);
    const g2 = run.start("guardian", "g2", ["next", "--wait", "10m"]);
    const outs = await Promise.all([g1.done, g2.done, g3.done]);
    outs.forEach((o, k) => {
      assert.equal(o.code, 0, `guardian ${k + 1}:\n${o.text}`);
      assert.match(o.text, /group key created/, `guardian ${k + 1}:\n${o.text}`);
      assert.doesNotMatch(o.text, /\bS[A-Z2-7]{55}\b/, "no secret key printed");
    });
    assert.match(outs[2]!.text, /Complaint against you answered/);
    const complainTx = linkAfter(outs[0]!.text, /does not verify\. Complaint recorded/)!;
    const answerTx = linkAfter(outs[2]!.text, /Complaint against you answered/)!;
    assert.ok(complainTx && answerTx);

    // What the chain says.
    const st = await chain.dkgStatus(1);
    assert.equal(st.phase, "Confirmed");
    assert.deepEqual(st.disqualified, [], "nobody is disqualified");
    assert.equal(st.complaints.length, 1);
    const c = st.complaints[0]!;
    assert.deepEqual([c.by, c.against, c.outcome], [1, 3, "ShareRevealed"]);
    assert.equal(toHex(c.share!), toHex(scalarToBytes(right)), "the revealed share is f_3(1), the right one");
    const d3 = (await chain.dealing(1, 3))!;
    const matches = mul(bytesToBigInt(c.share!), H).equals(pointFromBytes(d3.a0).add(pointFromBytes(d3.a1)));
    assert.ok(matches, "share*H == A_30 + 1*A_31, recomputed off chain");
    const gk = (await chain.groupKey())!;
    let K = pointFromBytes((await chain.dealing(1, 1))!.a0);
    for (const j of [2, 3]) K = K.add(pointFromBytes((await chain.dealing(1, j))!.a0));
    assert.equal(toHex(gk.key), toHex(pointToBytes(K)), "K is the sum over the three dealers");
    const reg = await registryKey(stack.registry, inst.auditorId);
    assert.ok(gk.inRegistry && reg && toHex(reg) === toHex(gk.key), "the registry holds K");
    const proof = (await chain.popProof(1))!;
    const offChain = verifyKeyPossession(stack.registry, inst.auditorId, K, proof.c, bytesToBigInt(proof.s));
    assert.ok(offChain);
    const sharesFit = [1, 2, 3].map((i) => toHex(pointToBytes(mul(loadShare(run.home(`g${i}`), inst.contract)!.share, H))) === toHex(gk.verification[i - 1]!));
    assert.deepEqual(sharesFit, [true, true, true]);
    run.log(`complaint ${complainTx}: guardian 1 against guardian 3; answer ${answerTx}: ShareRevealed; K = ${toHex(gk.key)} over dealers 1, 2, 3, in the registry`);

    const events = { dkg_complaint: await eventsOf(inst.contract, inst.deployedLedger!, "dkg_complaint"), dkg_blame: await eventsOf(inst.contract, inst.deployedLedger!, "dkg_blame") };
    const ttl = await keepAlive(run, kp);
    const facts = await run.facts();
    run.writeEvidence(
      COMPLAINT,
      {
        run: run.id,
        network: "testnet",
        note: "npm run dkg-failures -- complaint (packages/guardian/test/e2e/dkg-failures.ts). Fresh accounts (Friendbot). Each guardian ran npm run guardian -- next as its own process with its own WARRANT_HOME; guardian 3's process was killed right after its round 1, and its round 2 was sent by the script with guardian 3's own key, the share for guardian 1 being f_3(1) + 1. The revealed share is public on chain by design (answer_complaint). No secret is recorded.",
        commit: commit(),
        registry983: { contract: stack.registry, wasmSha256: REGISTRY_983_SHA },
        token: stack.token,
        warrant: { contract: inst.contract, wasmSha256: inst.file.wasmSha256, mode: "Bound", deployTx: inst.file.deployTx, bindTx: inst.file.bindTx, auditorId: inst.auditorId },
        guardians: guardiansOf(inst),
        faultyRound2: { dealer: 3, to: 1, sealed: "f_3(1) + 1", tx: bad.hash },
        complaint: { by: 1, against: 3, filedAt: c.filedAt, tx: complainTx },
        answer: { by: 3, tx: answerTx, outcome: c.outcome, revealedShare: toHex(c.share!), isF31: true, matchesCommitmentsOffChain: matches },
        dkg: statusRecord(st),
        groupKey: toHex(gk.key),
        keyOverDealers: [1, 2, 3],
        registryKeyEqualsK: true,
        pop: { c: toHex(proof.c), s: toHex(proof.s), r: toHex(proof.r), registryCheckRecomputedOffChain: offChain },
        sharesFit,
        events,
        ttl,
        processes: run.procs,
        transactions: facts,
        totalSeconds: Math.round((Date.now() - t0) / 1000),
      },
      true,
    );
  } finally {
    run.cleanup();
  }
}

// ---------------------------------------------------------------- setup (instances T and R)

interface SetupState {
  run: string;
  network: "testnet";
  note: string;
  commit: string;
  registry983: { contract: string; wasmSha256: string };
  token: string;
  instances: { label: "T" | "R"; case: "timeout" | "resolve"; contract: string; wasmSha256: string; auditorId: number; deployTx: string; bindTx?: string; deployedLedger: number; guardians: { index: number; address: string }[] }[];
  cases: CaseSetup[];
  finishAfter: number;
  finishAfterUtc: string;
  finishAfterBrasilia: string;
  finishCommand: string;
  keys: string;
  ttl: Ttl;
  processes: unknown;
  transactions: unknown;
  totalSeconds: number;
}

const instanceFile = (dir: string, label: "T" | "R") => join(dir, `${label.toLowerCase()}-instance.json`);
const prefixOf = (label: "T" | "R") => `${label.toLowerCase()}-g`;

async function setup(keys: string): Promise<void> {
  if (existsSync(join(EVIDENCE, `${SETUP}.json`))) throw new Error(`contracts/warrant/evidence/${SETUP}.json exists: instances T and R are set up already (npm run dkg-failures -- status)`);
  const dir = join(keys, "deadlines");
  if (existsSync(dir) && readdirSync(dir).length > 0) throw new Error(`${dir} is not empty: it may hold the keys of a setup in progress`);
  const run = new Run("dkg-deadlines-setup", { dir });
  chmodSync(keys, 0o700);
  const t0 = Date.now();
  run.log(`# the two one-day DKG deadlines on testnet, setup, run ${run.id}`);
  for (const label of ["T", "R"] as const) await Promise.all([1, 2, 3].map((i) => run.run("guardian", `${prefixOf(label)}${i}`, ["init", "--label", `deadline ${label} guardian ${i}`])));
  await run.run("operator", "operator", ["init"]);
  const kp = run.operatorKey();
  const stack = await deployStack(run, kp);
  const T = await deployInstance(run, stack, 0, instanceFile(dir, "T"), prefixOf("T"));
  const R = await deployInstance(run, stack, 1, instanceFile(dir, "R"), prefixOf("R"));

  // T: guardian 3 posts round 1 and disappears; guardians 1 and 2 post both rounds and wait.
  run.log("instance T: guardian 3 posts round 1 and its process is killed for good");
  await round1ThenGone(run, "t-g3", instanceFile(dir, "T"));
  await rounds1and2(run, prefixOf("T"), instanceFile(dir, "T"));
  const caseT = await recordCase("timeout", new WarrantClient(T.contract, T.deployedLedger));
  run.log(`instance T: last change at ${utc(caseT.dkg.updatedAt)}; ${caseT.call} opens after ${caseT.windowClosesAtUtc} (${caseT.windowClosesAtBrasilia})`);

  // R: guardian 3's round 2 seals a wrong share to guardian 1; guardian 1 complains; guardian 3 never answers.
  run.log("instance R: guardian 3 posts round 1 and its process is killed; its round 2 is sent by this script with its key");
  await round1ThenGone(run, "r-g3", instanceFile(dir, "R"));
  await rounds1and2(run, prefixOf("R"), instanceFile(dir, "R"));
  const chainR = new WarrantClient(R.contract, R.deployedLedger);
  const bad = await faultyRound2(chainR, run.home("r-g3"), loadIdentity(run.home("r-g3"))!.keypair);
  run.tx("r-g3", "post_dkg_shares epoch 1, sent by this script with guardian 3's key: the share sealed to guardian 1 is f_3(1) + 1, which does not match guardian 3's commitments", bad.hash);
  const g1 = await run.start("guardian", "r-g1", ["next", "--wait", "1m"], { env: { WARRANT_INSTANCE: instanceFile(dir, "R") } }).done;
  assert.equal(g1.code, 0, g1.text);
  assert.match(g1.text, /The share from guardian 3 does not verify\. Complaint recorded/);
  assert.match(g1.text, /waiting for other guardians \(DKG answer to a complaint\)/);
  const caseR = await recordCase("resolve", chainR);
  run.log(`instance R: complaint filed at ${utc(caseR.dkg.complaints[0]!.filedAt)}; ${caseR.call} opens after ${caseR.windowClosesAtUtc} (${caseR.windowClosesAtBrasilia})`);

  const ttl = await keepAlive(run, kp);
  const facts = await run.facts();
  const finishAfter = Math.max(caseT.windowClosesAt, caseR.windowClosesAt) + 1;
  const state: SetupState = {
    run: run.id,
    network: "testnet",
    note: "npm run dkg-failures -- setup (packages/guardian/test/e2e/dkg-failures.ts). Fresh accounts (Friendbot). Each guardian ran npm run guardian -- next as its own process with its own WARRANT_HOME; both guardian 3 processes were killed right after their round 1. In R, guardian 3's round 2 was sent by the script with guardian 3's own key, the share for guardian 1 being f_3(1) + 1. This file is also the state npm run dkg-failures -- finish reads. The guardians' keys are kept outside the repository and never recorded.",
    commit: commit(),
    registry983: { contract: stack.registry, wasmSha256: REGISTRY_983_SHA },
    token: stack.token,
    instances: (
      [
        ["T", "timeout", T],
        ["R", "resolve", R],
      ] as const
    ).map(([label, c, inst]) => ({ label, case: c, contract: inst.contract, wasmSha256: inst.file.wasmSha256!, auditorId: inst.auditorId, deployTx: inst.file.deployTx!, ...(typeof inst.file.bindTx === "string" ? { bindTx: inst.file.bindTx } : {}), deployedLedger: inst.deployedLedger!, guardians: guardiansOf(inst) })),
    cases: [caseT, caseR],
    finishAfter,
    finishAfterUtc: utc(finishAfter),
    finishAfterBrasilia: brasilia(finishAfter),
    finishCommand: "npm run dkg-failures -- finish",
    keys: "the guardians' folders (testnet keys) stay outside the repository, in --keys/deadlines (default ~/.warrant-dkg-failures/deadlines), mode 700",
    ttl,
    processes: run.procs,
    transactions: facts,
    totalSeconds: Math.round((Date.now() - t0) / 1000),
  };
  run.log(`finish: npm run dkg-failures -- finish, from ${state.finishAfterUtc} (${state.finishAfterBrasilia})`);
  run.writeEvidence(SETUP, state, true);
  chmodSync(keys, 0o700);
  chmodSync(dir, 0o700);
}

function readSetup(): SetupState {
  const p = join(EVIDENCE, `${SETUP}.json`);
  if (!existsSync(p)) throw new Error(`no contracts/warrant/evidence/${SETUP}.json: run npm run dkg-failures -- setup first`);
  return JSON.parse(readFileSync(p, "utf8")) as SetupState;
}

// ---------------------------------------------------------------- status

async function status(keys: string): Promise<void> {
  const s = readSetup();
  const now = await ledgerTime();
  say(`setup run ${s.run}; ledger time now ${utc(now)} (${brasilia(now)})`);
  for (const c of s.cases) {
    const inst = s.instances.find((i) => i.case === c.case)!;
    const st = await new WarrantClient(c.contract).dkgStatus(1);
    say(`${inst.label} ${c.contract}: ${c.call} accepted after ${c.windowClosesAtUtc} (${c.windowClosesAtBrasilia}); ${now > c.windowClosesAt ? "open now" : `${c.windowClosesAt - now + 1} s to go`}`);
    say(`  dkg epoch 1 ${st.phase}: posted [${st.posted}] shared [${st.shared}] confirmed [${st.confirmed}] disqualified [${st.disqualified}] complaints [${st.complaints.map((x) => `${x.by} against ${x.against}: ${x.outcome}`).join("; ")}]`);
  }
  const dir = join(keys, "deadlines");
  say(`keys: ${existsSync(dir) ? `${dir.split(homedir()).join("~")} present` : `${dir.split(homedir()).join("~")} MISSING`}`);
  say(`finish: ${s.finishCommand}, from ${s.finishAfterUtc} (${s.finishAfterBrasilia})`);
}

// ---------------------------------------------------------------- finish

async function finish(keys: string, wait: boolean): Promise<void> {
  const s = readSetup();
  if (existsSync(join(EVIDENCE, `${FINISH}.json`))) throw new Error(`contracts/warrant/evidence/${FINISH}.json exists: the finish is recorded already`);
  const dir = join(keys, "deadlines");
  for (const inst of s.instances) {
    const file = instanceFile(dir, inst.label);
    if (!existsSync(file)) throw new Error(`${file} is missing: the finish needs the folder the setup kept (--keys)`);
    assert.equal((loadInstance(file) as DeployedInstance).contract, inst.contract, `${file} is not instance ${inst.label} of the setup`);
    for (const g of inst.guardians) {
      const id = loadIdentity(join(dir, `${prefixOf(inst.label)}${g.index}`));
      assert.equal(id?.address, g.address, `the folder of guardian ${g.index} of ${inst.label} does not hold its key`);
    }
  }
  for (;;) {
    const now = await ledgerTime();
    if (now >= s.finishAfter) break;
    say(`the windows close at ${utc(s.finishAfter - 1)}: the finish can start at ${s.finishAfterUtc} (${s.finishAfterBrasilia}), ${s.finishAfter - now} s from now`);
    if (!wait) {
      process.exitCode = 2;
      return;
    }
    await new Promise((r) => setTimeout(r, Math.min(600, s.finishAfter - now + 5) * 1000));
  }

  const run = new Run("dkg-deadlines", { dir });
  try {
    await finishRun(run, s, dir);
  } catch (err) {
    // The keys stay; the log of this attempt goes next to them (not to the evidence) for the next one.
    writeFileSync(join(dir, `finish-${run.id}.log`), `${run.logLines.join("\n")}\nerror: ${errorMessage(err)}\n`, { mode: 0o600 });
    throw err;
  }
  run.cleanup();
}

async function finishRun(run: Run, s: SetupState, dir: string): Promise<void> {
  const t0 = Date.now();
  run.log(`# the two one-day DKG deadlines on testnet, finish, run ${run.id} (setup run ${s.run})`);
  const fromLedger = (await rpcServer().getLatestLedger()).sequence;
  const results: { setup: CaseSetup; result: CaseResult; label: string; decisiveTxAt: number | null }[] = [];
  for (const c of s.cases) {
    const inst = s.instances.find((i) => i.case === c.case)!;
    const file = instanceFile(dir, inst.label);
    const di = loadInstance(file) as DeployedInstance;
    const prefix = prefixOf(inst.label);
    run.log(`instance ${inst.label} ${c.contract}: ${c.call}`);
    const result = await finishCase(
      {
        chain: new WarrantClient(di.contract, di.deployedLedger),
        guardian: (i, args, onLine) => run.start("guardian", `${prefix}${i}`, args, { env: { WARRANT_INSTANCE: file }, ...(onLine ? { onLine: (l: string) => onLine(l) } : {}) }).done,
        registryKey: () => registryKey(di.registry, di.auditorId),
        share: (i) => loadShare(run.home(`${prefix}${i}`), di.contract)?.share ?? null,
        log: (l) => run.log(l),
      },
      c,
    );
    const at = result.decisiveTx ? await txTime(result.decisiveTx) : null;
    run.log(`instance ${inst.label}: ${c.call} ${result.decisiveTx ? explorerTx(result.decisiveTx) : "(earlier run)"}${at ? `, ${at - c.windowClosesAt} s after the window closed` : ""}; guardian 3 disqualified; K = ${result.groupKey} over dealers [${result.keyOverDealers}], in the registry`);
    results.push({ setup: c, result, label: inst.label, decisiveTxAt: at });
  }
  const events: Record<string, unknown> = {};
  for (const { setup: c, label } of results) {
    events[label] = {
      dkg_timeout: await eventsOf(c.contract, fromLedger, "dkg_timeout"),
      dkg_blame: await eventsOf(c.contract, fromLedger, "dkg_blame"),
      key_set: await eventsOf(c.contract, fromLedger, "key_set"),
    };
  }
  const ttl = await keepAlive(run, run.operatorKey());
  const facts = await run.facts();
  run.writeEvidence(
    FINISH,
    {
      run: run.id,
      network: "testnet",
      note: "npm run dkg-failures -- finish (packages/guardian/test/e2e/dkg-failures.ts, checks in dkg-deadlines.ts), a day after npm run dkg-failures -- setup. Each guardian ran npm run guardian -- next as its own process with its own WARRANT_HOME, kept since the setup outside the repository. No secret is recorded.",
      commit: commit(),
      setup: { file: `contracts/warrant/evidence/${SETUP}.json`, run: s.run },
      cases: results.map(({ setup: c, result, label, decisiveTxAt }) => ({
        label,
        ...result,
        windowSeconds: c.windowSeconds,
        windowClosesAt: c.windowClosesAt,
        windowClosesAtUtc: c.windowClosesAtUtc,
        decisiveTxLedgerTime: decisiveTxAt,
        secondsAfterTheWindow: decisiveTxAt === null ? null : decisiveTxAt - c.windowClosesAt,
      })),
      events,
      ttl,
      processes: run.procs,
      transactions: facts,
      totalSeconds: Math.round((Date.now() - t0) / 1000),
    },
    true,
  );
  say("\nRows for docs/EVIDENCE.md, section 13:");
  for (const { setup: c, result } of results) say(evidenceRows(c, result));
  say(
    "\nThe texts that still say dkg_timeout or resolve_complaint did not run on testnet: docs/EVIDENCE.md (end of section 7, section 13), docs/PROTOCOL.md (Blame and Deadline paragraphs), docs/THREAT_MODEL.md (the rows of a bad and of a silent DKG guardian), docs/INTERNAL_REVIEW.md (dkg_timeout ran in tests only), README.md (the DKG row of the table, limit 6), packages/guardian/README.md (the pop-silent.e2e.ts item).",
  );
}

// ---------------------------------------------------------------- main

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const command = argv[0];
  const k = argv.indexOf("--keys");
  const keys = resolve(k >= 0 && argv[k + 1] ? argv[k + 1]! : join(homedir(), ".warrant-dkg-failures"));
  // The guardian folders of these runs are throwaway testnet ones, written in clear text (mode 600) by the
  // setup: this process and every guardian it starts read them so, as the demos do, with no keystore or
  // terminal needed between the setup and the finish a day later.
  process.env.WARRANT_KEYSTORE = "off";
  switch (command) {
    case "complaint":
      return complaint(keys);
    case "setup":
      return setup(keys);
    case "status":
      return status(keys);
    case "finish":
      return finish(keys, argv.includes("--wait"));
    default:
      say("npm run dkg-failures -- <complaint|setup|status|finish> [--keys <dir>] [--wait]  (see the head of packages/guardian/test/e2e/dkg-failures.ts)");
      process.exitCode = command === undefined || command === "--help" ? 0 : 1;
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`error: ${errorMessage(err)}\n`);
  process.exitCode = 1;
});
