/**
 * npm run demo: the whole Warrant story on the Stellar testnet, end to end.
 *
 *   npm run demo                       run (or resume) the demo; state in .warrant-demo/ (about 6 min)
 *   npm run demo -- --full             also the authority's extension, approved by two guardians,
 *                                      and challenge_item on a published proof (about 9 min)
 *   npm run demo -- --rogue label      guardian 2 smuggles an out-of-scope label instead
 *   npm run demo -- --fresh            start over in a new folder (the old one is kept)
 *   npm run demo -- --offline [--fast] replay the recorded run in fixtures/demo/, no network
 *   npm run demo -- --record           copy a finished demo into fixtures/demo/ (public files only)
 *
 * Three guardians (each with its own WARRANT_HOME, driven by the real
 * `npm run guardian` commands), an issuer with OpenZeppelin's confidential
 * token, Alice and Bob, an authority. Guardian 2 is dishonest on purpose and
 * guardian 3 stays offline. Run it again after an interruption: it continues,
 * with a fresh warrant if the one it opened expired in the meantime.
 */

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { createInterface } from "node:readline";

import { Asset, Keypair, Operation, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import {
  RpcTransferLookup,
  TESTNET,
  WarrantClient,
  accountExists,
  addrVal,
  bytesVal,
  errorMessage,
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
  parseInstance,
  saveInstance,
  submitClassic,
  tokenPins,
  u32Val,
  waitForTx,
  withPublishedDocuments,
  type DeployedInstance,
  type InstanceFile,
} from "@warrant/chain";
import { fromHex, lagrangeAtZero, mul, openDelivery, openTransfer, opensCommitment, pointFromBytes, pointHex, pointToBytes as corePointToBytes, deliveryProofFromBytes, toHex } from "@warrant/core";
import { H, auditTransfer, auditTransferRecipientChannel, auditTransferSenderChannel, fetchEvents, pointToBytes, scalarMul } from "@warrant/confidential-token-sdk";

import {
  createAuthority,
  deliveredItems,
  openResult,
  openWarrant,
  publishTrail,
  publishableOrders,
  recordOpened,
  recordSealed,
  registerAuthority,
  requestExtension,
  scopeFromTransfers,
} from "../../../cli/src/authority-core.js";
import { checkPublishedProofs } from "../../../cli/src/challenge.js";
import { evidenceChecks } from "../checks.js";
import { collect, namedGuardians } from "../collect.js";
import { evidenceFromOpening } from "../evidence.js";
import { factLines, pinnedBuilds } from "../facts.js";
import { REPO_ROOT, currentVerifier, deployContract, deployVerifier, demoDir, ensureWasm, saveVerifier, verifierHealthy, wasmBytes } from "../infra.js";
import { LiveReader } from "../live.js";
import { renderReport } from "../report.js";
import { toJsonText } from "../snapshot.js";
import { bold, checkLine, dim, duration, green, red, shortAddr, tally, xlm, yellow, type Sink } from "../ui.js";
import { recordFixtures, replay, FIXTURES, REPORT_PAGE } from "./offline.js";
import { FreshWarrantError, countdownLine, demoSteps, demoTiming, parseDemoOptions, resumeChoice, retryLine, stoppedLine, type DemoStep, type StepKey } from "./plan.js";
import { DEMO_PROFILE } from "./profile.js";
import type { RogueMode } from "./rogue.js";
import { demoKeys, forgetWarrant, loadState, runLogPath, saveState, statePath, type DemoState, type RunLine } from "./state.js";
import { closeProvers, deposit, engine, merge, register, registeredUnder, sdkClient, spendable, transfer, wallet } from "./wallets.js";


const TRANSFERS = [
  { label: "transfer 1: Alice to Bob, 25 XLM", amount: 250_000_000n, from: "alice" as const },
  { label: "transfer 2: Alice to Bob, 17.5 XLM", amount: 175_000_000n, from: "alice" as const },
  { label: "transfer 3: Carol (institutional) to Bob, 9.9 XLM", amount: 99_000_000n, from: "carol" as const },
];

const LEGAL_TEXT = "Example Court (testnet fiction), order 0001/2026: disclose the amount of transfer 1 between Alice and Bob. Demo only, not a real order.";
const AUTHORITY_LABEL = "Example Court (testnet fiction)";
const EXTENSION_TEXT = "Example Court (testnet fiction), order 0002/2026: the investigation continues; the notice date of warrant 1 moves later. Demo only, not a real order.";
const PROFILE = DEMO_PROFILE;
const DEPOSIT = 500_000_000n;
const CAROL_DEPOSIT = 200_000_000n;

/** A path inside the repository as a relative one (logs carry no local path). */
const rel = (p: string): string => {
  const r = relative(REPO_ROOT, p);
  return r && !r.startsWith("..") ? r : p;
};

class Demo {
  readonly dir: string;
  s: DemoState;
  readonly keys;
  readonly log: RunLine[] = [];
  private step = 0;
  private readonly t0 = Date.now();
  private stepStart = Date.now();
  readonly steps: DemoStep[];

  constructor(dir: string, rogue: RogueMode, full: boolean, private readonly out: Sink) {
    this.dir = dir;
    this.s = loadState(dir, rogue);
    this.s.full ??= full;
    this.keys = demoKeys(dir);
    this.steps = demoSteps(this.s.full);
  }

  get timing() {
    return demoTiming(this.s.full === true);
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

  begin(key: StepKey): void {
    this.endStep();
    const n = this.steps.findIndex((s) => s.key === key) + 1;
    this.step = n;
    this.stepStart = Date.now();
    this.say("");
    this.say(bold(`[${n}/${this.steps.length}] ${this.steps[n - 1]!.title}`));
  }

  /**
   * Waits until the ledger clock passes `at`, with a countdown: on a terminal
   * one line counts down every second; otherwise a line every 15 s.
   */
  async waitForLedger(chain: WarrantClient, at: number, what: string): Promise<void> {
    let ledgerNow = await chain.now();
    if (ledgerNow > at) return;
    let base = Date.now();
    const tty = Boolean(process.stdout.isTTY) && this.live;
    this.say(dim(countdownLine(at - ledgerNow + 1, what)));
    let lastLine = Date.now();
    let lastLook = Date.now();
    for (;;) {
      const est = ledgerNow + Math.floor((Date.now() - base) / 1000);
      if (est > at || Date.now() - lastLook >= 10_000) {
        ledgerNow = await chain.now();
        base = Date.now();
        lastLook = Date.now();
        if (ledgerNow > at) break;
      }
      const left = at - Math.max(est, ledgerNow) + 1;
      if (tty) process.stdout.write(`\r${dim(countdownLine(left, what))}\u001b[K`);
      else if (Date.now() - lastLine >= 15_000) {
        this.say(dim(countdownLine(left, what)));
        lastLine = Date.now();
      }
      await sleep(1000);
    }
    if (tty) process.stdout.write("\r\u001b[K");
  }

  /** Whether lines go to this terminal (not to a test's sink). */
  live = true;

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
      // The demo speaks English; its guardians too. They look at the chain every second instead of every 10 s.
      // Their folders are the demo's own throwaway ones: secret files in clear text, nothing in this computer's keystore.
      const env = { ...process.env, WARRANT_HOME: this.home.guardian(i), WARRANT_INSTANCE: this.home.instance, NO_COLOR: "1", WARRANT_LANG: "en", WARRANT_POLL_SECONDS: "1", WARRANT_KEYSTORE: "off" };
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
  return (await submitClassic(funder, targets.map((t) => Operation.createAccount({ destination: t, startingBalance })), "create accounts")).hash;
}

async function latestLedger(): Promise<number> {
  return (await rpcServer().getLatestLedger()).sequence;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- steps

async function stepAccounts(d: Demo): Promise<void> {
  d.begin("accounts");
  const { issuer, alice, bob, carol } = d.keys;
  if (!(await accountExists(issuer.publicKey()))) {
    try {
      await fundWithFriendbot(issuer.publicKey());
    } catch (err) {
      throw new Error(`Friendbot did not fund the issuer (${errorMessage(err)}). Run npm run doctor, or npm run demo -- --offline to see a recorded run.`);
    }
  }
  d.say(`  issuer   ${issuer.publicKey()} funded by Friendbot`);
  d.say(`    ${dim(explorerAccount(issuer.publicKey()))}`);

  // The three guardians create their identities at the same time, each in its own folder.
  await Promise.all([1, 2, 3].filter((i) => !existsSync(join(d.home.guardian(i), "card.txt"))).map((i) => d.guardian(i, ["init", "--label", `demo guardian ${i}`], (l) => /testnet account|Friendbot/.test(l))));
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
  d.begin("issuer");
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
    if (w.action !== "ok" && w.tx) d.link(`${role} wasm ${w.action} (sha256 ${w.sha256.slice(0, 16)}..., byte-identical to Remura's mainnet contracts)`, w.tx);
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
  d.begin("wallets");
  const client = sdkClient({ token: d.s.token!, verifier: d.s.verifier!, registry: d.s.registry! });
  d.s.wallets ??= { fromLedger: d.s.tokenLedger ?? (await latestLedger()) };
  d.save();
  const wallets = d.s.wallets;
  // Each account sends its own transactions, so the three join at the same time.
  await Promise.all(
    ([["alice", d.keys.alice, 0], ["bob", d.keys.bob, 0], ["carol", d.keys.carol, 1]] as const).map(async ([name, kp, id]) => {
      const w = wallet(name, kp, d.s.token!);
      const under = await registeredUnder(client, w);
      if (under === null) {
        const r = await register(client, w, id);
        d.link(`${name} registered under auditor id ${id}${id === 1 ? " (the compliance desk)" : ""} (register proof made locally in ${duration(r.proofMs)})`, r.hash);
      } else d.say(`  ${name} already registered under auditor id ${under}`);
      wallets[name] = true;
      d.save();
    }),
  );
  const fundAlice = async () => {
    if (wallets.funded) return;
    const alice = wallet("alice", d.keys.alice, d.s.token!);
    const e = engine(client, alice, wallets.fromLedger, d.dir);
    await e.sync();
    const st = await e.sync();
    if (st.spendable.v < DEPOSIT) {
      d.link(`alice deposits ${xlm(DEPOSIT)} XLM into her confidential balance (a public amount, like any on-ramp)`, await deposit(client, alice, DEPOSIT));
      d.link("alice merges it into her spendable balance", await merge(client, alice));
    }
    wallets.funded = true;
    d.save();
  };
  const fundCarol = async () => {
    if (wallets.carolFunded) return;
    const carol = wallet("carol", d.keys.carol, d.s.token!);
    const e = engine(client, carol, wallets.fromLedger, d.dir);
    const st = await e.sync();
    if (st.spendable.v < CAROL_DEPOSIT) {
      d.link(`carol deposits ${xlm(CAROL_DEPOSIT)} XLM and merges it`, await deposit(client, carol, CAROL_DEPOSIT));
      d.link("carol merges it into her spendable balance", await merge(client, carol));
    }
    wallets.carolFunded = true;
    d.save();
  };
  await Promise.all([fundAlice(), fundCarol()]);
  d.say("  from here on, amounts move encrypted: to the recipient's key and to each party's auditor key");
}

async function stepAdoption(d: Demo): Promise<void> {
  d.begin("adoption");
  const issuer = d.keys.issuer;
  if (!d.s.contract) {
    const w = await ensureWasm(issuer, "warrant");
    if (w.tx) d.link(`warrant wasm ${w.action} (sha256 ${w.sha256.slice(0, 16)}...)`, w.tx);
    const cards = [1, 2, 3].map((i) => parseCard(readFileSync(join(d.home.guardian(i), "card.txt"), "utf8")));
    const salt = randomBytes(32);
    const r = await deployWarrant(issuer, { wasmHash: w.sha256, registry: d.s.registry!, auditorId: 0, cards, profile: PROFILE, salt });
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
    };
    saveInstance(d.home.instance, file);
    d.link(`Warrant contract deployed: ${r.contractId} (no admin; 3 guardians, 2 needed; profile transparency)`, r.tx.hash);
  } else d.say(`  Warrant contract ${d.s.contract}`);
  const grant = async () => {
    if (d.s.granted) return;
    const t = await grantManager(issuer, d.s.registry!, d.s.contract!);
    d.s.granted = true;
    d.link("the issuer makes the Warrant contract a manager of the registry (one role grant, the only step it signs)", t.hash);
  };
  const chain = new WarrantClient(d.s.contract, d.s.deployedLedger);
  if (!d.s.keyReady) {
    d.say("  the three guardians run the key ceremony, each with npm run guardian -- next (DKG: the protocol never assembles the whole key), while the issuer grants the role:");
    // The grant lands long before the third confirmation (three rounds of the ceremony); if not, finalize_key below writes the key.
    const [codes] = await Promise.all([Promise.all([1, 2, 3].map((i) => d.guardian(i, ["next", "--wait", "15m"], (l) => !/^npm run guardian|^Next:/.test(l)))), grant()]);
    if (codes.some((c) => c !== 0)) throw new Error(`a guardian stopped during the key ceremony (exit codes ${codes.join(", ")}); run npm run demo again to continue`);
  } else await grant();
  let gk = await chain.groupKey();
  if (!gk) throw new Error("the key ceremony did not finish; run npm run demo again to continue");
  if (!gk.inRegistry) {
    d.link("finalize_key: the key was confirmed before the role grant landed; anyone writes it to the registry now", (await chain.finalizeKey(issuer, gk.epoch)).hash);
    gk = (await chain.groupKey())!;
  }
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
  d.begin("transfers");
  const client = sdkClient({ token: d.s.token!, verifier: d.s.verifier!, registry: d.s.registry! });
  const alice = wallet("alice", d.keys.alice, d.s.token!);
  const carol = wallet("carol", d.keys.carol, d.s.token!);
  const bob = wallet("bob", d.keys.bob, d.s.token!);
  const e = engine(client, alice, d.s.wallets!.fromLedger, d.dir);
  const ec = engine(client, carol, d.s.wallets!.fromLedger, d.dir);
  const sendOne = async (i: number) => {
    const t = TRANSFERS[i]!;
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
  };
  for (let i = 0; i < TRANSFERS.length; i += 1) d.s.transfers[i] ??= { label: TRANSFERS[i]!.label, amount: TRANSFERS[i]!.amount.toString(), from: TRANSFERS[i]!.from };
  // Alice's two transfers one after the other (each spends her new balance); Carol's at the same time.
  await Promise.all([(async () => {
    await sendOne(0);
    await sendOne(1);
  })(), sendOne(2)]);
  d.say(`  Alice's own wallet after transfer 1: balance ${xlm(d.s.transfers[0]!.aliceBalanceAfter ?? "0")} XLM (only Alice can read this)`);
  d.say("  transfers 1 and 2 are encrypted to the quorum key (Alice and Bob are on id 0); transfer 3 to the compliance desk on Carol's side and to the quorum on Bob's");
  d.say("  on chain the amounts are ciphertexts; stellar.expert shows no amount");
}

async function stepWarrant(d: Demo): Promise<void> {
  d.begin("warrant");
  const chain = new WarrantClient(d.s.contract!, d.s.deployedLedger);
  const auth = createAuthority(d.home.authority, AUTHORITY_LABEL);
  if (!d.s.authorityRegistered) {
    const t = await registerAuthority(chain, auth);
    if (t) d.link(`authority registered with a proof of possession of its key (${AUTHORITY_LABEL}); guardians endorse it on first approval`, t.hash);
    d.s.authorityRegistered = true;
    d.save();
  }
  if (d.s.warrantId !== undefined) {
    // A run started again: a warrant that can no longer finish (expired before two deliveries, say) is left on chain and a fresh one opened.
    const choice = resumeChoice({ warrantId: d.s.warrantId, full: d.s.full, extensionApplied: d.s.extension?.applied }, await chain.warrant(d.s.warrantId), await chain.now());
    if (choice.action === "reopen") {
      d.say(yellow(`  ${choice.why}: opening a fresh warrant (the old one stays on chain, never opened)`));
      d.s = forgetWarrant(d.s);
      d.save();
    }
  }
  if (d.s.warrantId === undefined) {
    const transfers = new RpcTransferLookup(d.s.token!);
    const items = await scopeFromTransfers(transfers, [{ txHash: fromHex(d.s.transfers[0]!.hash!) }]);
    const o = await openWarrant(chain, auth, { items, legalText: LEGAL_TEXT, noticeIn: d.timing.noticeIn, expiresIn: d.timing.expiresIn });
    d.s.warrantId = o.id;
    d.s.noticeAt = o.noticeAt;
    d.s.expiresAt = o.expiresAt;
    // Only the commitment and one sealed copy per guardian (and the authority's) go into the instance file.
    saveInstance(d.home.instance, recordOpened(JSON.parse(readFileSync(d.home.instance, "utf8")) as InstanceFile, auth, o));
    d.link(`warrant ${o.id} opened: scope = transfer 1, sealed to the guardians; approvals until ${new Date(o.expiresAt * 1000).toISOString().slice(11, 19)} UTC, notice date ${new Date(o.noticeAt * 1000).toISOString().slice(11, 19)} UTC`, o.tx.hash);
  } else d.say(`  warrant ${d.s.warrantId} is open (notice date ${new Date(d.s.noticeAt! * 1000).toISOString().slice(11, 19)} UTC)`);
  d.say(`  legal basis, sealed to each guardian until the notice date (only its salted commitment is on chain and in the instance file): "${LEGAL_TEXT}"`);
}

async function stepGuardians(d: Demo): Promise<void> {
  d.begin("guardians");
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
          // approve without a terminal acts only with the code its review shows (audit G7).
          let code: string | undefined;
          const r = await d.guardian(1, ["review", String(id)], (l) => {
            code = /approve \d+ --confirm ([0-9a-f]{8})/.exec(l)?.[1] ?? code;
            return true;
          });
          return r !== 0 ? r : d.guardian(1, ["approve", String(id), "--wait", "10m", ...(code ? ["--confirm", code] : [])]);
        })(),
      );
    }
    if (!w.delivered.includes(2)) jobs.push(d.child(2, ["packages/tools/src/demo/rogue-guardian.ts", String(id), "--mode", d.s.rogue, "--smuggle", `${t2}:0`, "--wait", "600"], "guardian 2"));
    const codes = await Promise.all(jobs);
    if (codes.some((c) => c !== 0)) {
      const now = await chain.warrant(id);
      if (resumeChoice({ warrantId: id }, now, await chain.now()).action === "reopen") throw new FreshWarrantError(`warrant ${id} expired before two guardians delivered (exit codes ${codes.join(", ")}; a slow computer or a busy network)`);
      throw new Error(`a guardian failed (exit codes ${codes.join(", ")})`);
    }
    d.s.decided = true;
    d.save();
  }
  const w = (await chain.warrant(id))!;
  for (const g of w.delivered) {
    const rec = (await chain.delivery(id, g))!;
    const c = toHex(rec.bundleHash).slice(0, 16);
    if (rec.envelope.length > 0) d.say(`  guardian ${g}: delivery on chain, only a commitment ${c}... and a sealed envelope (${rec.envelope.length} bytes)`);
    else d.say(`  guardian ${g}: delivery on chain, a commitment ${c}...; its items were published at the notice date and the contract dropped the sealed copy`);
  }
  d.say(`  approvals ${JSON.stringify(w.approvals)}, decision ${w.decision}; nobody but the authority can open the envelopes`);
}

async function stepOpen(d: Demo): Promise<void> {
  d.begin("open");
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
  const parts = new Map<number, ReturnType<typeof openDelivery>>();
  let smuggled: ReturnType<typeof openDelivery> | null = null;
  for (const g of (await chain.warrant(id))!.delivered) {
    // From the sealed bundle, or from the published items once the trail is out (a rerun of a finished demo).
    const items = (await deliveredItems(chain, auth, id, g))!;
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
  d.begin("notice");
  const id = d.s.warrantId!;
  const chain = new WarrantClient(d.s.contract!, d.s.deployedLedger);
  const lateAt = d.s.noticeAt! + PROFILE.grace;
  if (!d.s.lateFlagged) {
    d.say(`  nobody publishes at the notice date (${new Date(d.s.noticeAt! * 1000).toISOString().slice(11, 19)} UTC) on purpose: after ${PROFILE.grace} s of grace the contract calls it LATE`);
    await d.waitForLedger(chain, lateAt, `the notice date plus ${PROFILE.grace} s of grace`);
    const st = await chain.status(id);
    d.say(`  nobody published at the notice date: the contract computes ${yellow(st.state)} by itself`);
    try {
      const t = await chain.flagLate(d.keys.issuer, id);
      d.link("anyone may record it: flag_late (here the issuer)", t.hash);
    } catch (err) {
      d.say(dim(`  flag_late: ${errorMessage(err)}`));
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
  if (!d.s.textsPublished) {
    // The order texts become public now, with the salts that open their commitments on chain.
    const auth = createAuthority(d.home.authority, AUTHORITY_LABEL);
    const inst = parseInstance(JSON.parse(readFileSync(d.home.instance, "utf8")), d.home.instance) as DeployedInstance;
    const texts = await publishableOrders(chain, auth, inst, id);
    saveInstance(d.home.instance, withPublishedDocuments(inst.file, texts.documents));
    d.say(`  the authority publishes ${texts.documents.length} order text(s) with their salts in the instance file; anyone checks them against the commitments on chain`);
    d.s.textsPublished = true;
    d.save();
  }
  const v = await chain.violations(id);
  for (const x of v) d.say(red(`  violation recorded by the contract: ${x.kind} by guardian ${x.guardian} (item ${x.slot})`));
  const gs = await chain.guardians();
  for (const g of gs) if (g.suspended) d.say(red(`  guardian ${g.index} is suspended on chain: it can no longer vote or deliver`));
  const st = await chain.status(id);
  d.say(`  warrant ${id}: ${st.state}`);
}

/** --full: the authority asks to move the notice date under a new order; guardians 3 and 1 approve it with npm run guardian -- extend. */
async function stepExtension(d: Demo): Promise<void> {
  d.begin("extension");
  const id = d.s.warrantId!;
  const chain = new WarrantClient(d.s.contract!, d.s.deployedLedger);
  const auth = createAuthority(d.home.authority, AUTHORITY_LABEL);
  if (!d.s.extension && (await chain.now()) >= d.s.noticeAt!) throw new FreshWarrantError(`the first notice date of warrant ${id} passed before the extension was asked for`);
  if (!d.s.extension) {
    const r = await requestExtension(chain, auth, id, { orderText: EXTENSION_TEXT, noticeAt: d.s.noticeAt! + d.timing.extendBy });
    saveInstance(d.home.instance, recordSealed(JSON.parse(readFileSync(d.home.instance, "utf8")) as InstanceFile, auth, r.orderHash, r.orderDocument));
    d.s.extension = { newNoticeAt: r.newNoticeAt, previousNoticeAt: d.s.noticeAt!, applied: false };
    d.link(`request_extension: the authority asks to move the notice date from ${new Date(d.s.noticeAt! * 1000).toISOString().slice(11, 19)} to ${new Date(r.newNoticeAt * 1000).toISOString().slice(11, 19)} UTC under a new order (sealed to each guardian; only its salted commitment on chain)`, r.tx.hash);
  }
  d.say(`  new order: "${EXTENSION_TEXT}"`);
  if (!d.s.extension.applied) {
    d.say("  guardian 3 comes online: it reviews the request (new date, order text against its hash) and approves; guardian 1 approves too; the second vote applies it");
    for (const g of [3, 1]) {
      const w = (await chain.warrant(id))!;
      if (w.noticeAt === d.s.extension.newNoticeAt) break;
      // extend without a terminal acts only with the code its review shows (audit G7); that review is not repeated here.
      let confirm: string | undefined;
      await d.guardian(g, ["review", String(id)], (l) => {
        confirm = /extend \d+ --confirm ([0-9a-f]{8})/.exec(l)?.[1] ?? confirm;
        return false;
      });
      const code = await d.guardian(g, ["extend", String(id), ...(confirm ? ["--confirm", confirm] : [])], (l) => !/^npm run guardian|^\s*$/.test(l));
      if (code !== 0) throw new Error(`guardian ${g} could not approve the extension (exit code ${code}); run npm run demo -- --full again to continue`);
    }
    const w = (await chain.warrant(id))!;
    if (w.noticeAt !== d.s.extension.newNoticeAt) throw new Error("the extension was not applied");
    d.s.noticeAt = w.noticeAt;
    d.s.extension.applied = true;
    d.save();
  }
  const ext = (await chain.extensions(id)).at(-1);
  d.say(`  notice date on chain is now ${new Date(d.s.noticeAt! * 1000).toISOString().slice(11, 19)} UTC${ext ? `, approved by guardians [${ext.approvers.join(",")}]` : ""}; the guardians still cannot publish before it`);
}

/** --full: anyone (here Bob) makes the contract recompute a published delivery proof: challenge_item. */
async function stepChallenge(d: Demo): Promise<void> {
  d.begin("challenge");
  const id = d.s.warrantId!;
  const chain = new WarrantClient(d.s.contract!, d.s.deployedLedger);
  const checked = await checkPublishedProofs(chain, id);
  for (const c of checked) d.say(`  guardian ${c.guardian}, item ${c.slot}: delivery proof checked off chain (free): ${c.valid ? green("valid") : red("INVALID")}`);
  if (!d.s.challenge) {
    const target = checked.find((c) => c.guardian === 1) ?? checked[0];
    if (!target) throw new Error("no published item to challenge");
    const tx = await chain.challengeItem(d.keys.bob, id, target.guardian, target.slot);
    d.s.challenge = { guardian: target.guardian, slot: target.slot, valid: tx.valid, hash: tx.hash, instructions: tx.instructions };
    d.link(`challenge_item(guardian ${target.guardian}, item ${target.slot}) sent by Bob: the contract recomputes the proof on chain (${(tx.instructions / 1e6).toFixed(1)}M of the 400M instruction limit)`, tx.hash);
  }
  const c = d.s.challenge;
  d.say(`  result on chain: the proof is ${c.valid ? green("valid") : red("INVALID")}; ${c.valid ? "no violation (a wrong proof would be recorded as BadProof and suspend the guardian)" : "BadProof recorded, the guardian is suspended"}`);
}

async function stepVerify(d: Demo): Promise<void> {
  d.begin("verify");
  const inst = JSON.parse(readFileSync(d.home.instance, "utf8")) as InstanceFile;
  const info = {
    contract: d.s.contract!,
    registry: d.s.registry!,
    auditorId: 0,
    token: d.s.token!,
    deployedLedger: d.s.deployedLedger!,
    deployTx: d.s.deployTx!,
    wasmSha256: d.s.wasmSha256!,
    guardians: namedGuardians((inst.guardians ?? []).map((g) => ({ ...g, label: g.label ?? `guardian ${g.index}` })))!,
    labels: { ...(inst.labels ?? {}), [d.s.accounts!.issuer]: "issuer", [d.s.accounts!.alice]: "Alice", [d.s.accounts!.bob]: "Bob", ...(d.s.accounts!.carol ? { [d.s.accounts!.carol]: "Carol" } : {}) },
    documents: inst.documents ?? {},
    sealedDocuments: inst.sealedDocuments ?? {},
    publishedDocuments: inst.publishedDocuments ?? {},
  };
  const snap = await collect(new LiveReader(info), info, {
    transfers: d.s.transfers.map((t, i) => ({ event: { txHash: t.hash!, eventIndex: 0 }, label: `transfer ${i + 1} (${t.label.split(": ")[1]})` })),
    knownTxs: d.s.txs.map((t) => ({ hash: t.hash, label: t.label })),
  });
  const snapText = toJsonText(snap);
  writeFileSync(join(d.dir, "snapshot.json"), snapText);
  const lines = factLines(snap, pinnedBuilds());
  const t = tally(lines);
  for (const l of lines.filter((x) => x.verdict === "warn" || x.verdict === "fail" || x.verdict === "unchecked")) d.say(checkLine(l));
  d.say(`  npm run verify recomputed ${t.ok + t.warn + t.fail} facts from public chain data: ${green(`${t.ok} ok`)}, ${t.warn ? yellow(`${t.warn} warnings`) : "0 warnings"} (misbehaviour, correctly recorded), ${t.fail ? red(`${t.fail} FAIL`) : "0 FAIL"}`);
  const evPath = join(d.dir, `evidence-warrant-${d.s.warrantId}.json`);
  const ev = evidenceChecks(snap, JSON.parse(readFileSync(evPath, "utf8")), tokenPins(REPO_ROOT));
  d.say(`  the court's evidence package checked against the chain: ${ev.verdict === "ACCEPTED" ? green(ev.verdict) : red(ev.verdict)}`);
  const html = renderReport(snap, pinnedBuilds(), tokenPins(REPO_ROOT));
  writeFileSync(join(d.dir, "warrant-report.html"), html);
  d.say(`  audit report written: ${rel(join(d.dir, "warrant-report.html"))} (one file, opens offline)`);
  d.say(`  contract on stellar.expert: ${explorerContract(d.s.contract!)}`);
  if (t.fail > 0 || t.unchecked > 0 || ev.verdict !== "ACCEPTED") throw new Error("the independent check failed");
  d.s.done = true;
  d.save();
}

// ---------------------------------------------------------------- main

async function main(): Promise<void> {
  const o = parseDemoOptions(process.argv.slice(2));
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
  // A demo folder holds one kind of run: asking for the other kind starts a new one (the old one is kept).
  const prev = existsSync(statePath(dir)) ? (JSON.parse(readFileSync(statePath(dir), "utf8")) as DemoState) : null;
  const otherKind = prev !== null && prev.warrantId !== undefined && (prev.full === true) !== o.full;
  if ((o.fresh || otherKind) && existsSync(dir)) {
    const old = `${dir}-${new Date().toISOString().replace(/[:.]/g, "")}`;
    renameSync(dir, old);
    process.stdout.write(`${otherKind ? `the demo in ${rel(dir)} is a ${prev!.full ? "--full" : "default"} run; ` : ""}previous demo kept in ${old}\n`);
  }
  const d = new Demo(dir, o.rogue, o.full, (l) => process.stdout.write(`${l}\n`));
  if (d.s.rogue !== o.rogue && d.s.warrantId !== undefined) d.say(yellow(`  (this demo already runs with --rogue ${d.s.rogue}; keeping it)`));
  else d.s.rogue = o.rogue;
  const wasDone = d.s.done === true;
  d.s.runs += 1;
  d.save();
  d.say(bold(`Warrant demo on the Stellar testnet${d.s.full ? " (--full: with the extension and challenge_item)" : ""}`));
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
    if (d.s.full) await stepExtension(d);
    await stepNotice(d);
    if (d.s.full) await stepChallenge(d);
    await stepVerify(d);
    d.finish();
    d.say("");
    d.say(bold(`done in ${duration(d.runMs)} (this run)${d.s.runs > 1 ? `; ${duration(d.s.elapsedMs)} over ${d.s.runs} runs` : ""}`));
    d.say(dim(`step times: ${Object.entries(d.s.stepMs).map(([k, v]) => `${k}: ${duration(v)}`).join(", ")}`));
  } catch (err) {
    d.finish();
    d.say(red(stoppedLine(err)));
    d.say(dim(retryLine(err, d.s.full === true)));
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
  process.stderr.write(`error: ${errorMessage(err)}\n`);
  process.exitCode = 1;
});
