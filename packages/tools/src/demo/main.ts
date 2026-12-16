/**
 * npm run demo: the whole Warrant story on the Stellar testnet, end to end.
 *
 *   npm run demo                       run (or resume) the demo; state in .warrant-demo/
 *   npm run demo -- --rogue label      guardian 2 smuggles an out-of-scope label instead
 *   npm run demo -- --fresh            start over in a new folder (the old one is kept)
 *   npm run demo -- --offline [--fast] replay the recorded run in fixtures/demo/, no network
 *   npm run demo -- --record           copy a finished demo into fixtures/demo/ (public files only)
 *
 * Three guardians (each with its own WARRANT_HOME, driven by the real
 * `npm run guardian` commands), an issuer with OpenZeppelin's confidential
 * token, Alice and Bob, an authority. Guardian 2 is dishonest on purpose and
 * guardian 3 stays offline. Run it again after an interruption: it continues.
 */

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { createInterface } from "node:readline";

import { Asset, Keypair, Operation, TransactionBuilder, BASE_FEE, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import {
  QUICKNET,
  RpcTransferLookup,
  TESTNET,
  WarrantClient,
  accountExists,
  addrVal,
  bytesVal,
  explorerAccount,
  explorerContract,
  explorerTx,
  fundWithFriendbot,
  grantManager,
  deployWarrant,
  invokeContract,
  parseCard,
  registryKey,
  rpcServer,
  saveInstance,
  u32Val,
  waitForTx,
  type InstanceFile,
} from "@warrant/chain";
import { be32, concat, decodeBundle, fromHex, instanceCtx, lagrangeAtZero, mul, networkId, openDelivery, openEnvelope, openTransfer, opensCommitment, pointFromBytes, pointHex, pointToBytes as corePointToBytes, deliveryProofFromBytes, toHex } from "@warrant/core";
import { H, auditTransfer, auditTransferRecipientChannel, auditTransferSenderChannel, fetchEvents, pointToBytes, scalarMul } from "stellar-confidential-token-sdk";

import { createAuthority, openResult, openWarrant, publishTrail, registerAuthority, scopeFromTransfers } from "../../../cli/src/authority-core.js";
import { evidenceChecks, setupChecks, warrantChecks } from "../checks.js";
import { collect } from "../collect.js";
import { evidenceFromOpening } from "../evidence.js";
import { REPO_ROOT, currentVerifier, deployContract, deployVerifier, demoDir, ensureWasm, saveVerifier, verifierHealthy, wasmBytes } from "../infra.js";
import { LiveReader } from "../live.js";
import { renderReport } from "../report.js";
import { toJsonText } from "../snapshot.js";
import { bold, checkLine, dim, duration, green, red, shortAddr, tally, xlm, yellow, type Sink } from "../ui.js";
import { recordFixtures, replay, FIXTURES, REPORT_PAGE } from "./offline.js";
import { ROGUE_MODES, type RogueMode } from "./rogue.js";
import { demoKeys, loadState, runLogPath, saveState, type DemoState, type RunLine } from "./state.js";
import { closeProvers, deposit, engine, merge, register, registeredUnder, sdkClient, spendable, transfer, wallet } from "./wallets.js";

const STEPS = [
  "Accounts",
  "The issuer today: confidential token, one auditor key",
  "Alice, Bob and Carol join the token",
  "Adoption: Warrant takes over the auditor key",
  "Three confidential transfers",
  "An authority asks for transfer 1",
  "The guardians decide",
  "The authority opens transfer 1, and only transfer 1",
  "Notice date: LATE, then the trail is published",
  "Independent check and report",
] as const;

const TRANSFERS = [
  { label: "transfer 1: Alice to Bob, 25 XLM", amount: 250_000_000n, from: "alice" as const },
  { label: "transfer 2: Alice to Bob, 17.5 XLM", amount: 175_000_000n, from: "alice" as const },
  { label: "transfer 3: Carol (institutional) to Bob, 9.9 XLM", amount: 99_000_000n, from: "carol" as const },
];

const LEGAL_TEXT = "Example Court (testnet fiction), order 0001/2026: disclose the amount of transfer 1 between Alice and Bob. Demo only, not a real order.";
const AUTHORITY_LABEL = "Example Court (testnet fiction)";
const PROFILE = { name: "transparency", minNotice: 60, maxNotice: 90 * 86400, maxExtension: 30 * 86400, grace: 30, sunset: "Optional" as const, publicTrail: true };
// Deliveries took about 40 s on the testnet; the notice date leaves room for slow ledgers.
const NOTICE_IN = 160;
const EXPIRES_IN = 130;
const DEPOSIT = 500_000_000n;
const CAROL_DEPOSIT = 200_000_000n;

/** A path inside the repository as a relative one (logs carry no local path). */
const rel = (p: string): string => {
  const r = relative(REPO_ROOT, p);
  return r && !r.startsWith("..") ? r : p;
};

interface Options {
  record: boolean;
  offline: boolean;
  fast: boolean;
  fresh: boolean;
  rogue: RogueMode;
}

function options(argv: string[]): Options {
  const o: Options = { record: false, offline: false, fast: false, fresh: false, rogue: "disguise" };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]!;
    if (a === "--offline") o.offline = true;
    else if (a === "--record") o.record = true;
    else if (a === "--fast") o.fast = true;
    else if (a === "--fresh") o.fresh = true;
    else if (a === "--rogue" || a.startsWith("--rogue=")) {
      const v = a.includes("=") ? a.split("=")[1]! : argv[++i];
      if (!ROGUE_MODES.includes(v as RogueMode)) throw new Error(`--rogue must be one of ${ROGUE_MODES.join(", ")}`);
      o.rogue = v as RogueMode;
    } else if (a === "--help" || a === "-h") {
      process.stdout.write(`${readFileSync(new URL(import.meta.url), "utf8").split("*/")[0]!.replace(/^\/\*\*?|^ \* ?/gm, "")}\n`);
      process.exit(0);
    } else throw new Error(`unknown option ${a} (try --help)`);
  }
  return o;
}

class Demo {
  readonly dir: string;
  readonly s: DemoState;
  readonly keys;
  readonly log: RunLine[] = [];
  private step = 0;
  private readonly t0 = Date.now();
  private stepStart = Date.now();

  constructor(dir: string, rogue: RogueMode, private readonly out: Sink) {
    this.dir = dir;
    this.s = loadState(dir, rogue);
    this.keys = demoKeys(dir);
  }

  say(text = ""): void {
    this.out(text);
    // Colour codes are not kept in the recorded run.
    this.log.push({ t: Date.now() - this.t0, step: this.step, text: text.replace(/\x1b\[[0-9;]*m/g, "") });
  }

  link(label: string, hash: string): void {
    if (!this.s.txs.some((t) => t.hash === hash)) this.s.txs.push({ step: this.step, label, hash });
    this.save();
    this.say(`  ${label}`);
    this.say(`    ${dim(explorerTx(hash))}`);
  }

  save(): void {
    saveState(this.dir, this.s);
  }

  begin(n: number): void {
    this.endStep();
    this.step = n;
    this.stepStart = Date.now();
    this.say("");
    this.say(bold(`[${n}/${STEPS.length}] ${STEPS[n - 1]}`));
  }

  endStep(): void {
    if (this.step === 0) return;
    const k = String(this.step);
    this.s.stepMs[k] = (this.s.stepMs[k] ?? 0) + (Date.now() - this.stepStart);
    this.save();
  }

  get home() {
    return {
      guardian: (i: number) => join(this.dir, `guardian-${i}`),
      authority: join(this.dir, "authority"),
      instance: join(this.dir, "instance.json"),
    };
  }

  /** Runs a real guardian command (`npm run guardian -- ...`) as guardian i. */
  guardian(i: number, args: string[], keep: (line: string) => boolean = () => true): Promise<number> {
    return this.child(i, ["packages/guardian/src/main.ts", ...args], `guardian ${i}`, keep);
  }

  child(i: number, argv: string[], tag: string, keep: (line: string) => boolean = () => true): Promise<number> {
    return new Promise((resolve) => {
      const env = { ...process.env, WARRANT_HOME: this.home.guardian(i), WARRANT_INSTANCE: this.home.instance, NO_COLOR: "1" };
      const c = spawn(process.execPath, ["--import", "tsx", ...argv], { cwd: REPO_ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
      for (const stream of [c.stdout, c.stderr]) {
        createInterface({ input: stream }).on("line", (line) => {
          const t = line.trimEnd();
          if (t.trim() && keep(t)) this.say(`    ${dim(`${tag} |`)} ${t.trim()}`);
        });
      }
      c.on("close", (code) => resolve(code ?? 1));
    });
  }

  finish(): void {
    this.endStep();
    this.s.elapsedMs += Date.now() - this.t0;
    this.save();
  }

  get runMs(): number {
    return Date.now() - this.t0;
  }
}

// ---------------------------------------------------------------- helpers

async function createAccounts(funder: Keypair, targets: string[], startingBalance: string): Promise<string> {
  const server = rpcServer();
  const account = await server.getAccount(funder.publicKey());
  let b = new TransactionBuilder(account, { fee: String(Number(BASE_FEE) * targets.length), networkPassphrase: TESTNET.passphrase });
  for (const t of targets) b = b.addOperation(Operation.createAccount({ destination: t, startingBalance }));
  const tx = b.setTimeout(120).build();
  tx.sign(funder);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error("create accounts: transaction refused");
  return (await waitForTx(sent.hash)).hash;
}

async function latestLedger(): Promise<number> {
  return (await rpcServer().getLatestLedger()).sequence;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- steps

async function stepAccounts(d: Demo): Promise<void> {
  d.begin(1);
  const { issuer, alice, bob, carol } = d.keys;
  if (!(await accountExists(issuer.publicKey()))) {
    try {
      await fundWithFriendbot(issuer.publicKey());
    } catch (err) {
      throw new Error(`Friendbot did not fund the issuer (${(err as Error).message}). Run npm run doctor, or npm run demo -- --offline to see a recorded run.`);
    }
  }
  d.say(`  issuer   ${issuer.publicKey()} funded by Friendbot`);
  d.say(`    ${dim(explorerAccount(issuer.publicKey()))}`);

  for (let i = 1; i <= 3; i += 1) {
    if (!existsSync(join(d.home.guardian(i), "card.txt"))) {
      await d.guardian(i, ["init", "--label", `demo guardian ${i}`], (l) => /testnet account|Friendbot/.test(l));
    }
  }
  const auth = createAuthority(d.home.authority, AUTHORITY_LABEL);
  const cards = [1, 2, 3].map((i) => parseCard(readFileSync(join(d.home.guardian(i), "card.txt"), "utf8")));
  const missing: string[] = [];
  for (const a of [alice.publicKey(), bob.publicKey(), carol.publicKey(), auth.address, ...cards.map((c) => c.address)]) if (!(await accountExists(a))) missing.push(a);
  if (missing.length > 0) d.link(`created ${missing.length} account(s) from the issuer (Alice, Bob, Carol, the authority${missing.length > 4 ? ", guardians Friendbot missed" : ""})`, await createAccounts(issuer, missing, "100"));
  d.s.accounts = { issuer: issuer.publicKey(), alice: alice.publicKey(), bob: bob.publicKey(), carol: carol.publicKey(), authority: auth.address, guardians: cards.map((c) => c.address) };
  d.say(`  alice    ${alice.publicKey()}`);
  d.say(`  bob      ${bob.publicKey()}`);
  d.say(`  carol    ${carol.publicKey()} (an institutional account)`);
  d.say(`  authority ${auth.address} (${AUTHORITY_LABEL})`);
  cards.forEach((c, i) => d.say(`  guardian ${i + 1} ${c.address} (own WARRANT_HOME: ${join(".", "guardian-" + String(i + 1))})`));
  d.save();
}

async function stepIssuer(d: Demo): Promise<void> {
  d.begin(2);
  const issuer = d.keys.issuer;
  const me = issuer.publicKey();
  if (!d.s.verifier) {
    let v = currentVerifier(d.dir);
    const h = await verifierHealthy(v);
    if (!h.ok) {
      d.say(yellow(`  the shared verifier ${shortAddr(v)} is not usable: ${h.why}; deploying a new one with the same five keys`));
      v = await deployVerifier(issuer, (l) => d.say(`  ${l}`));
      saveVerifier(d.dir, v, `deployed by npm run demo on ${new Date().toISOString()}: ${h.why}`);
    }
    d.s.verifier = v;
    d.save();
  }
  d.say(`  verifier ${d.s.verifier}: OpenZeppelin v0.8.0, the five verification keys of the SDK, no admin`);
  for (const role of ["registry", "token"] as const) {
    const w = await ensureWasm(issuer, role);
    if (w.action !== "ok" && w.tx) d.link(`${role} wasm ${w.action} (sha256 ${w.sha256.slice(0, 16)}..., byte-identical to mainnet v0.8.0)`, w.tx);
  }
  if (!d.s.registry) {
    const r = await deployContract(issuer, wasmBytes("registry").sha256, [addrVal(me), addrVal(me)], "deploy auditor registry");
    d.s.registry = r.contractId;
    d.link(`auditor registry deployed: ${r.contractId} (admin and manager: the issuer)`, r.tx);
  } else d.say(`  auditor registry ${d.s.registry}`);
  if (!d.s.token) {
    const compliance = xdr.ScVal.scvMap([
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("policy"), val: xdr.ScVal.scvVoid() }),
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("sac_passthrough"), val: nativeToScVal(false) }),
    ]);
    const underlying = Asset.native().contractId(TESTNET.passphrase);
    const t = await deployContract(issuer, wasmBytes("token").sha256, [addrVal(me), addrVal(underlying), addrVal(d.s.verifier!), addrVal(d.s.registry), compliance], "deploy confidential token");
    d.s.token = t.contractId;
    d.s.tokenLedger = t.ledger;
    d.link(`confidential token deployed over testnet XLM: ${t.contractId}`, t.tx);
  } else d.say(`  confidential token ${d.s.token}`);
  if (!d.s.oldKeySet) {
    const K0 = scalarMul(d.keys.oldAuditorKey, H);
    const have = await registryKey(d.s.registry!, 0);
    if (!have || toHex(have) !== toHex(pointToBytes(K0))) {
      const t = await invokeContract(issuer, d.s.registry!, "register_key", [u32Val(0), bytesVal(pointToBytes(K0)), addrVal(me)]);
      d.link("auditor id 0 = one key held by the issuer alone (how issuers run today)", t.hash);
    }
    d.s.oldKeySet = true;
    d.save();
  }
  if (!d.s.complianceKeySet) {
    const K1 = scalarMul(d.keys.complianceKey, H);
    const have = await registryKey(d.s.registry!, 1);
    if (!have || toHex(have) !== toHex(pointToBytes(K1))) {
      const t = await invokeContract(issuer, d.s.registry!, "register_key", [u32Val(1), bytesVal(pointToBytes(K1)), addrVal(me)]);
      d.link("auditor id 1 = the issuer's compliance desk key, for institutional accounts (it stays a single key)", t.hash);
    }
    d.s.complianceKeySet = true;
    d.save();
  }
  d.say(`    ${dim(explorerContract(d.s.token!))}`);
}

async function stepWallets(d: Demo): Promise<void> {
  d.begin(3);
  const client = sdkClient({ token: d.s.token!, verifier: d.s.verifier!, registry: d.s.registry! });
  d.s.wallets ??= { fromLedger: d.s.tokenLedger ?? (await latestLedger()) };
  d.save();
  for (const [name, kp, id] of [["alice", d.keys.alice, 0], ["bob", d.keys.bob, 0], ["carol", d.keys.carol, 1]] as const) {
    const w = wallet(name, kp, d.s.token!);
    const under = await registeredUnder(client, w);
    if (under === null) {
      const r = await register(client, w, id);
      d.link(`${name} registered under auditor id ${id}${id === 1 ? " (the compliance desk)" : ""} (register proof made locally in ${duration(r.proofMs)})`, r.hash);
    } else d.say(`  ${name} already registered under auditor id ${under}`);
    d.s.wallets[name] = true;
    d.save();
  }
  if (!d.s.wallets.funded) {
    const alice = wallet("alice", d.keys.alice, d.s.token!);
    const e = engine(client, alice, d.s.wallets.fromLedger, d.dir);
    await e.sync();
    const st = await e.sync();
    if (st.spendable.v < DEPOSIT) {
      d.link(`alice deposits ${xlm(DEPOSIT)} XLM into her confidential balance (a public amount, like any on-ramp)`, await deposit(client, alice, DEPOSIT));
      d.link("alice merges it into her spendable balance", await merge(client, alice));
    }
    d.s.wallets.funded = true;
    d.save();
  }
  if (!d.s.wallets.carolFunded) {
    const carol = wallet("carol", d.keys.carol, d.s.token!);
    const e = engine(client, carol, d.s.wallets.fromLedger, d.dir);
    const st = await e.sync();
    if (st.spendable.v < CAROL_DEPOSIT) {
      d.link(`carol deposits ${xlm(CAROL_DEPOSIT)} XLM and merges it`, await deposit(client, carol, CAROL_DEPOSIT));
      d.link("carol merges it into her spendable balance", await merge(client, carol));
    }
    d.s.wallets.carolFunded = true;
    d.save();
  }
  d.say("  from here on, amounts move encrypted: to the recipient's key and to each party's auditor key");
}

async function stepAdoption(d: Demo): Promise<void> {
  d.begin(4);
  const issuer = d.keys.issuer;
  if (!d.s.contract) {
    const w = await ensureWasm(issuer, "warrant");
    if (w.tx) d.link(`warrant wasm ${w.action} (sha256 ${w.sha256.slice(0, 16)}...)`, w.tx);
    const cards = [1, 2, 3].map((i) => parseCard(readFileSync(join(d.home.guardian(i), "card.txt"), "utf8")));
    const salt = randomBytes(32);
    const r = await deployWarrant(issuer, { wasmHash: w.sha256, registry: d.s.registry!, auditorId: 0, cards, profile: PROFILE, drand: QUICKNET, salt });
    d.s.contract = r.contractId;
    d.s.deployedLedger = r.tx.ledger;
    d.s.deployTx = r.tx.hash;
    d.s.wasmSha256 = w.sha256;
    const file: InstanceFile = {
      network: "testnet",
      networkPassphrase: TESTNET.passphrase,
      contract: r.contractId,
      note: "Demo instance of npm run demo (testnet).",
      deployedLedger: r.tx.ledger,
      deployTx: r.tx.hash,
      wasmSha256: w.sha256,
      registry: d.s.registry!,
      auditorId: 0,
      token: d.s.token!,
      guardians: cards.map((c, i) => ({ index: i + 1, address: c.address, x25519: `x25519:${toHex(c.x25519)}`, label: c.label ?? `demo guardian ${i + 1}` })),
      labels: { [d.s.accounts!.authority]: AUTHORITY_LABEL },
      documents: {},
    };
    saveInstance(d.home.instance, file);
    d.link(`Warrant contract deployed: ${r.contractId} (no admin; 3 guardians, 2 needed; profile transparency)`, r.tx.hash);
  } else d.say(`  Warrant contract ${d.s.contract}`);
  if (!d.s.granted) {
    const t = await grantManager(issuer, d.s.registry!, d.s.contract);
    d.s.granted = true;
    d.link("the issuer makes the Warrant contract a manager of the registry (one role grant, the only step it signs)", t.hash);
  }
  const chain = new WarrantClient(d.s.contract, d.s.deployedLedger);
  if (!d.s.keyReady) {
    d.say("  the three guardians run the key ceremony, each with npm run guardian -- next (DKG, nobody ever holds the whole key):");
    const codes = await Promise.all([1, 2, 3].map((i) => d.guardian(i, ["next", "--wait", "15m"], (l) => !/^npm run guardian|^Next:/.test(l))));
    if (codes.some((c) => c !== 0)) throw new Error(`a guardian stopped during the key ceremony (exit codes ${codes.join(", ")}); run npm run demo again to continue`);
  }
  const gk = await chain.groupKey();
  if (!gk) throw new Error("the key ceremony did not finish; run npm run demo again to continue");
  const reg = await registryKey(d.s.registry!, 0);
  const same = reg !== null && toHex(reg) === toHex(gk.key);
  d.s.keyReady = true;
  d.save();
  const keyTx = await chain.keySetTx().catch(() => null);
  if (keyTx) d.link("the contract wrote the group key K into the registry (rotate_key of auditor id 0)", keyTx);
  d.say(`  registry get_key(0) == K ${pointHex(pointFromBytes(gk.key)).slice(0, 16)}...: ${same ? green("yes") : red("NO")}`);
  if (!same) throw new Error("the registry key is not the group key");
  d.say("  Alice and Bob did nothing: the same accounts, the same SDK; new transfers now encrypt to K");
}

async function findTransfer(d: Demo, from: string, fromLedger: number, skip: Set<string>): Promise<{ hash: string; ledger: number } | null> {
  const client = sdkClient({ token: d.s.token!, verifier: d.s.verifier!, registry: d.s.registry! });
  const res = await fetchEvents(client, { startLedger: fromLedger, contractId: d.s.token!, pageLimit: 200 });
  const ev = res.events.find((e) => e.type === "transfer" && e.from === from && e.to === d.keys.bob.publicKey() && !skip.has(e.txHash));
  return ev ? { hash: ev.txHash, ledger: ev.ledger } : null;
}

async function stepTransfers(d: Demo): Promise<void> {
  d.begin(5);
  const client = sdkClient({ token: d.s.token!, verifier: d.s.verifier!, registry: d.s.registry! });
  const alice = wallet("alice", d.keys.alice, d.s.token!);
  const carol = wallet("carol", d.keys.carol, d.s.token!);
  const bob = wallet("bob", d.keys.bob, d.s.token!);
  const e = engine(client, alice, d.s.wallets!.fromLedger, d.dir);
  const ec = engine(client, carol, d.s.wallets!.fromLedger, d.dir);
  for (const [i, t] of TRANSFERS.entries()) {
    const rec = (d.s.transfers[i] ??= { label: t.label, amount: t.amount.toString(), from: t.from });
    const sender = t.from === "carol" ? carol : alice;
    if (!rec.hash && rec.pendingFrom !== undefined) {
      const found = await findTransfer(d, sender.address, rec.pendingFrom, new Set(d.s.transfers.map((x) => x.hash ?? "")));
      if (found) {
        rec.hash = found.hash;
        rec.ledger = found.ledger;
        d.say(dim(`  (found ${t.label.split(":")[0]} sent by the interrupted run)`));
      }
    }
    if (!rec.hash) {
      rec.pendingFrom = await latestLedger();
      d.save();
      const sent = await transfer(client, sender, t.from === "carol" ? ec : e, bob, t.amount);
      rec.hash = sent.hash;
      rec.ledger = (await waitForTx(sent.hash)).ledger;
      d.s.txs.push({ step: 5, label: t.label, hash: sent.hash });
      d.say(`  ${t.label} (transfer proof made locally in ${duration(sent.proofMs)})`);
      d.say(`    ${dim(explorerTx(sent.hash))}`);
    } else d.say(`  ${t.label}: ${dim(explorerTx(rec.hash))}`);
    if (rec.aliceBalanceAfter === undefined && i === 0) rec.aliceBalanceAfter = (await spendable(e)).v.toString();
    d.save();
  }
  d.say(`  Alice's own wallet after transfer 1: balance ${xlm(d.s.transfers[0]!.aliceBalanceAfter ?? "0")} XLM (only Alice can read this)`);
  d.say("  transfers 1 and 2 are encrypted to the quorum key (Alice and Bob are on id 0); transfer 3 to the compliance desk on Carol's side and to the quorum on Bob's");
  d.say("  on chain the amounts are ciphertexts; stellar.expert shows no amount");
}

async function stepWarrant(d: Demo): Promise<void> {
  d.begin(6);
  const chain = new WarrantClient(d.s.contract!, d.s.deployedLedger);
  const auth = createAuthority(d.home.authority, AUTHORITY_LABEL);
  if (!d.s.authorityRegistered) {
    const t = await registerAuthority(chain, auth);
    if (t) d.link(`authority registered with a proof of possession of its key (${AUTHORITY_LABEL}); guardians endorse it on first approval`, t.hash);
    d.s.authorityRegistered = true;
    d.save();
  }
  if (d.s.warrantId === undefined) {
    const transfers = new RpcTransferLookup(d.s.token!);
    const items = await scopeFromTransfers(transfers, [{ txHash: fromHex(d.s.transfers[0]!.hash!) }]);
    const o = await openWarrant(chain, auth, { items, legalText: LEGAL_TEXT, noticeIn: NOTICE_IN, expiresIn: EXPIRES_IN });
    d.s.warrantId = o.id;
    d.s.noticeAt = o.noticeAt;
    d.s.expiresAt = o.expiresAt;
    const inst = JSON.parse(readFileSync(d.home.instance, "utf8")) as InstanceFile;
    inst.documents = { ...(inst.documents ?? {}), [toHex(o.legalHash)]: LEGAL_TEXT };
    saveInstance(d.home.instance, inst);
    d.link(`warrant ${o.id} opened: scope = transfer 1, sealed to the guardians; notice date ${new Date(o.noticeAt * 1000).toISOString().slice(11, 19)} UTC`, o.tx.hash);
  } else d.say(`  warrant ${d.s.warrantId} is open (notice date ${new Date(d.s.noticeAt! * 1000).toISOString().slice(11, 19)} UTC)`);
  d.say(`  legal basis (only its SHA-256 is on chain): "${LEGAL_TEXT}"`);
}

async function stepGuardians(d: Demo): Promise<void> {
  d.begin(7);
  const id = d.s.warrantId!;
  const chain = new WarrantClient(d.s.contract!, d.s.deployedLedger);
  if (!d.s.decided) {
    const w = (await chain.warrant(id))!;
    const t2 = d.s.transfers[1]!.hash!;
    d.say("  guardian 1 (honest) reviews the warrant, approves, then delivers its encrypted partial:");
    d.say(`  guardian 2 (${red("dishonest on purpose")}) approves and smuggles a partial for transfer 2 (mode ${d.s.rogue}):`);
    d.say("  guardian 3 stays offline: 2 of 3 is enough");
    const jobs: Promise<number>[] = [];
    if (!w.delivered.includes(1)) {
      jobs.push(
        (async () => {
          const r = await d.guardian(1, ["review", String(id)]);
          return r !== 0 ? r : d.guardian(1, ["approve", String(id), "--wait", "10m"]);
        })(),
      );
    }
    if (!w.delivered.includes(2)) jobs.push(d.child(2, ["packages/tools/src/demo/rogue-guardian.ts", String(id), "--mode", d.s.rogue, "--smuggle", `${t2}:0`, "--wait", "600"], "guardian 2"));
    const codes = await Promise.all(jobs);
    if (codes.some((c) => c !== 0)) throw new Error(`a guardian failed (exit codes ${codes.join(", ")}); run npm run demo again to continue`);
    d.s.decided = true;
    d.save();
  }
  const w = (await chain.warrant(id))!;
  for (const g of w.delivered) {
    const rec = (await chain.delivery(id, g))!;
    d.say(`  guardian ${g}: delivery on chain, only a commitment ${toHex(rec.bundleHash).slice(0, 16)}... and a sealed envelope (${rec.envelope.length} bytes)`);
  }
  d.say(`  approvals ${JSON.stringify(w.approvals)}, decision ${w.decision}; nobody but the authority can open the envelopes`);
}

async function stepOpen(d: Demo): Promise<void> {
  d.begin(8);
  const id = d.s.warrantId!;
  const chain = new WarrantClient(d.s.contract!, d.s.deployedLedger);
  const transfers = new RpcTransferLookup(d.s.token!);
  const auth = createAuthority(d.home.authority, AUTHORITY_LABEL);
  const r = await openResult(chain, auth, transfers, id);
  const ev = r.events[0]!;
  d.s.opened = { amount: ev.amount.toString(), senderBalance: ev.senderBalance.toString(), used: ev.used, invalid: ev.invalid };
  d.save();
  for (const del of r.deliveries) d.say(`  guardian ${del.guardian}: ${del.items} item(s) in its envelope, every delivery proof valid: ${del.proofsOk ? green("yes") : red("no")}`);
  d.say(`  combined guardians ${ev.used.join(" and ")} (Lagrange at zero); rejected items from guardian(s): ${ev.invalid.length ? ev.invalid.join(", ") : "none"}`);
  d.say(bold(`  transfer 1 opened: amount ${xlm(ev.amount)} XLM, Alice's balance after ${xlm(ev.senderBalance)} XLM`));
  d.say(`  the same five fields as the SDK's auditTransfer: amount, sender balance, sender blinding, r_transfer, channels agree (${ev.channelsAgree})`);
  d.say(`  amount and r_transfer open the on-chain commitment C_transfer: ${ev.cTransferOk ? green("yes") : red("NO")}`);
  const want = d.s.transfers[0]!.aliceBalanceAfter;
  d.say(`  equal to what Alice's own wallet shows (${xlm(want ?? "0")} XLM after sending 25 XLM): ${want === ev.senderBalance.toString() && ev.amount === TRANSFERS[0]!.amount ? green("yes") : red("NO")}`);
  if (!ev.cTransferOk || !ev.channelsAgree) throw new Error("the opening of transfer 1 does not check");

  // What the authority cannot open.
  const t2 = (await transfers.transferAt({ txHash: fromHex(d.s.transfers[1]!.hash!), eventIndex: 0 }))!;
  const t1 = (await transfers.transferAt(ev.event))!;
  const inst = instanceCtx(networkId(TESTNET.passphrase), d.s.contract!);
  const parts = new Map<number, ReturnType<typeof openDelivery>>();
  let smuggled: ReturnType<typeof openDelivery> | null = null;
  for (const g of (await chain.warrant(id))!.delivered) {
    const rec = (await chain.delivery(id, g))!;
    const items = decodeBundle(openEnvelope(auth.box, 0, rec.envelope, concat(new TextEncoder().encode("WARRANT_BUNDLE_ENVELOPE_V1"), inst, be32(id), be32(g))));
    for (const it of items) {
      const P = openDelivery(auth.a, { index: g, U: pointFromBytes(it.u), V: pointFromBytes(it.v), proof: deliveryProofFromBytes(it.proof) });
      if (toHex(it.rE) === toHex(corePointToBytes(t1.transfer.rE))) parts.set(g, P);
      if (toHex(it.rE) === toHex(corePointToBytes(t2.transfer.rE))) smuggled = P;
    }
  }
  const used = [...parts.keys()].sort().slice(0, 2);
  const lam = lagrangeAtZero(used);
  const S1 = mul(lam.get(used[0]!)!, parts.get(used[0]!)!).add(mul(lam.get(used[1]!)!, parts.get(used[1]!)!));
  const with1 = openTransfer(S1, t2.transfer);
  d.say(`  transfer 2 with transfer 1's secret: ${with1.channelsAgree && opensCommitment(with1.amount, with1.rTransfer, t2.cTransfer) ? red("OPENED") : green("fails")} (each transfer has its own R_e; a warrant opens only its scope)`);
  if (smuggled) {
    const tries = [smuggled, mul(lam.get(2) ?? 1n, smuggled)];
    const any = tries.some((P) => {
      const o = openTransfer(P, t2.transfer);
      return o.channelsAgree && opensCommitment(o.amount, o.rTransfer, t2.cTransfer);
    });
    d.say(`  transfer 2 with guardian 2's smuggled partial: ${any ? red("OPENED") : green("fails")} (one partial is not enough: 2 of 3 are needed)`);
  }
  const old = auditTransfer(d.keys.oldAuditorKey, t1.transfer);
  d.say(`  transfer 1 with the issuer's old single key: ${old.channelsAgree && old.amount === ev.amount ? red("OPENED") : green("fails")} (after adoption the issuer cannot read new transfers alone)`);

  // The compliance desk (auditor id 1, one key) reads Carol's side of transfer 3, and nothing on the quorum's side.
  const t3hash = d.s.transfers[2]?.hash;
  if (t3hash) {
    const t3 = (await transfers.transferAt({ txHash: fromHex(t3hash), eventIndex: 0 }))!;
    const snd = auditTransferSenderChannel(d.keys.complianceKey, t3.transfer);
    const right = snd.amount === TRANSFERS[2]!.amount;
    d.say(`  compliance desk (auditor id 1, its own single key) reads Carol's side of transfer 3: amount ${xlm(snd.amount)} XLM, Carol's balance after ${xlm(snd.senderBalance)} XLM ${right ? green("(right)") : red("(WRONG)")}`);
    const rcp = auditTransferRecipientChannel(d.keys.complianceKey, t3.transfer);
    const onT1 = auditTransfer(d.keys.complianceKey, t1.transfer).channelsAgree;
    d.say(`  the desk's key on Bob's side of transfer 3 (under the quorum): ${opensCommitment(rcp.amount, rcp.rTransfer, t3.cTransfer) ? red("OPENED") : green("fails")}; on transfer 1: ${onT1 ? red("OPENED") : green("fails")}`);
    if (!right) throw new Error("the compliance desk could not read Carol's side of transfer 3");
  }

  const bundles: Record<string, string> = {};
  for (const g of ev.used) bundles[String(g)] = toHex((await chain.delivery(id, g))!.bundleHash);
  const evidence = evidenceFromOpening(d.s.contract!, id, ev, bundles);
  writeFileSync(join(d.dir, `evidence-warrant-${id}.json`), `${JSON.stringify(evidence, null, 2)}\n`);
  d.say(`  evidence package for the court written: evidence-warrant-${id}.json (amount, r_transfer, deliveries used; no secret key)`);
}

async function stepNotice(d: Demo): Promise<void> {
  d.begin(9);
  const id = d.s.warrantId!;
  const chain = new WarrantClient(d.s.contract!, d.s.deployedLedger);
  const lateAt = d.s.noticeAt! + PROFILE.grace;
  if (!d.s.lateFlagged) {
    for (;;) {
      const now = await chain.now();
      if (now > lateAt) break;
      d.say(dim(`  waiting for the notice date plus ${PROFILE.grace} s of grace: ${lateAt - now + 1} s left (ledger clock)`));
      await sleep(Math.min(30, lateAt - now + 3) * 1000);
    }
    const st = await chain.status(id);
    d.say(`  nobody published at the notice date: the contract computes ${yellow(st.state)} by itself`);
    try {
      const t = await chain.flagLate(d.keys.issuer, id);
      d.link("anyone may record it: flag_late (here the issuer)", t.hash);
    } catch (err) {
      d.say(dim(`  flag_late: ${(err as Error).message}`));
    }
    d.s.lateFlagged = true;
    d.save();
  }
  if (!d.s.published) {
    const auth = createAuthority(d.home.authority, AUTHORITY_LABEL);
    const txs = await publishTrail(chain, auth, id);
    for (const [i, t] of txs.entries()) d.link(i === 0 ? "the authority reveals the scope (it matches the scope_hash committed at opening)" : `the authority publishes delivery ${i} of the warrant (bundle checked against its commitment)`, t.hash);
    d.s.published = true;
    d.save();
  }
  const v = await chain.violations(id);
  for (const x of v) d.say(red(`  violation recorded by the contract: ${x.kind} by guardian ${x.guardian} (item ${x.slot})`));
  const gs = await chain.guardians();
  for (const g of gs) if (g.suspended) d.say(red(`  guardian ${g.index} is suspended on chain: it can no longer vote or deliver`));
  const st = await chain.status(id);
  d.say(`  warrant ${id}: ${st.state}`);
}

async function stepVerify(d: Demo): Promise<void> {
  d.begin(10);
  const inst = JSON.parse(readFileSync(d.home.instance, "utf8")) as InstanceFile;
  const info = {
    contract: d.s.contract!,
    registry: d.s.registry!,
    auditorId: 0,
    token: d.s.token!,
    deployedLedger: d.s.deployedLedger!,
    deployTx: d.s.deployTx!,
    wasmSha256: d.s.wasmSha256!,
    guardianLabels: Object.fromEntries((inst.guardians ?? []).map((g) => [g.index, g.label ?? `guardian ${g.index}`])),
    labels: { ...(inst.labels ?? {}), [d.s.accounts!.issuer]: "issuer", [d.s.accounts!.alice]: "Alice", [d.s.accounts!.bob]: "Bob", ...(d.s.accounts!.carol ? { [d.s.accounts!.carol]: "Carol" } : {}) },
    documents: inst.documents ?? {},
  };
  const snap = await collect(new LiveReader(info), info, {
    transfers: d.s.transfers.map((t, i) => ({ event: { txHash: t.hash!, eventIndex: 0 }, label: `transfer ${i + 1} (${t.label.split(": ")[1]})` })),
    knownTxs: d.s.txs.map((t) => ({ hash: t.hash, label: t.label })),
  });
  const snapText = toJsonText(snap);
  writeFileSync(join(d.dir, "snapshot.json"), snapText);
  const lines = [...setupChecks(snap), ...snap.warrants.flatMap((w) => warrantChecks(snap, w.id))];
  const t = tally(lines);
  for (const l of lines.filter((x) => x.verdict === "warn" || x.verdict === "fail")) d.say(checkLine(l));
  d.say(`  npm run verify recomputed ${t.ok + t.warn + t.fail} facts from public chain data: ${green(`${t.ok} ok`)}, ${t.warn ? yellow(`${t.warn} warnings`) : "0 warnings"} (misbehaviour, correctly recorded), ${t.fail ? red(`${t.fail} FAIL`) : "0 FAIL"}`);
  const evPath = join(d.dir, `evidence-warrant-${d.s.warrantId}.json`);
  const ev = evidenceChecks(snap, JSON.parse(readFileSync(evPath, "utf8")));
  d.say(`  the court's evidence package checked against the chain: ${ev.verdict === "ACCEPTED" ? green(ev.verdict) : red(ev.verdict)}`);
  const html = renderReport(snap);
  writeFileSync(join(d.dir, "warrant-report.html"), html);
  d.say(`  audit report written: ${rel(join(d.dir, "warrant-report.html"))} (one file, opens offline)`);
  d.say(`  contract on stellar.expert: ${explorerContract(d.s.contract!)}`);
  if (t.fail > 0 || ev.verdict !== "ACCEPTED") throw new Error("the independent check failed");
  d.s.done = true;
  d.save();
}

// ---------------------------------------------------------------- main

async function main(): Promise<void> {
  const o = options(process.argv.slice(2));
  if (o.offline) {
    process.exitCode = await replay({ fast: o.fast });
    return;
  }
  if (o.record) {
    recordFixtures(demoDir());
    process.stdout.write(`recorded ${rel(demoDir())} into ${rel(FIXTURES)} (run.json, snapshot.json, evidence.json) and ${rel(REPORT_PAGE)}\n`);
    return;
  }
  const dir = demoDir();
  if (o.fresh && existsSync(dir)) {
    const old = `${dir}-${new Date().toISOString().replace(/[:.]/g, "")}`;
    renameSync(dir, old);
    process.stdout.write(`previous demo kept in ${old}\n`);
  }
  const d = new Demo(dir, o.rogue, (l) => process.stdout.write(`${l}\n`));
  if (d.s.rogue !== o.rogue && d.s.warrantId !== undefined) d.say(yellow(`  (this demo already runs with --rogue ${d.s.rogue}; keeping it)`));
  else d.s.rogue = o.rogue;
  const wasDone = d.s.done === true;
  d.s.runs += 1;
  d.save();
  d.say(bold("Warrant demo on the Stellar testnet"));
  d.say(dim(`state in ${rel(dir)}; if anything stops, run npm run demo again and it continues (run ${d.s.runs})`));
  if (d.s.done) d.say(green("this demo already finished; showing the result again (npm run demo -- --fresh starts a new one)"));
  try {
    await stepAccounts(d);
    await stepIssuer(d);
    await stepWallets(d);
    await stepAdoption(d);
    await stepTransfers(d);
    await stepWarrant(d);
    await stepGuardians(d);
    await stepOpen(d);
    await stepNotice(d);
    await stepVerify(d);
    d.finish();
    d.say("");
    d.say(bold(`done in ${duration(d.runMs)} (this run)${d.s.runs > 1 ? `; ${duration(d.s.elapsedMs)} over ${d.s.runs} runs` : ""}`));
    d.say(dim(`step times: ${Object.entries(d.s.stepMs).map(([k, v]) => `${k}: ${duration(v)}`).join(", ")}`));
  } catch (err) {
    d.finish();
    d.say(red(`stopped: ${err instanceof Error ? err.message : String(err)}`));
    d.say(dim("run npm run demo again to continue from here; npm run doctor checks the network"));
    process.exitCode = 1;
  } finally {
    // The recorded run (for --offline) keeps every run that did work, in order; a rerun of a finished demo adds nothing.
    if (!wasDone) {
      const prev = existsSync(runLogPath(dir)) ? (JSON.parse(readFileSync(runLogPath(dir), "utf8")) as { lines: RunLine[] }).lines : [];
      const lines = prev.length ? [...prev, { t: 0, step: 0, text: `(run ${d.s.runs}: continuing where the previous run stopped)` }, ...d.log] : d.log;
      writeFileSync(runLogPath(dir), `${JSON.stringify({ startedAt: d.s.startedAt, runs: d.s.runs, totalMs: d.s.elapsedMs, lines }, null, 1)}\n`);
    }
    await closeProvers();
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
