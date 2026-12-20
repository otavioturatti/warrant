/**
 * End to end on the Stellar testnet with the commands as separate processes:
 * three guardians in three WARRANT_HOME folders (npm run guardian), the
 * authority (npm run authority) and the operator (npm run operator).
 *
 *   init x3, deploy from the three cards, status (and an outsider is told it
 *   is not a guardian), DKG with next --wait, a real confidential transfer
 *   under the new key (unmodified SDK), authority registered with a proof of
 *   possession, warrant 1 approved by guardians 1 and 2 and delivered, the
 *   authority opens it (equal to the SDK's auditTransfer, C_transfer OK),
 *   warrant 2 approved by 1 and 3 and left silent until LATE, warrant 3
 *   rejected by 2 and 3, trail of warrant 1 published at its notice date, then
 *   warrant 2 flagged LATE on chain and published.
 *
 * Run: npm run test:e2e (needs the testnet, about 15 minutes).
 * Log: gate/logs/8-guardian-e2e.log. Summary: gate/deployments/testnet-guardian-e2e.json.
 * Uses the gate's registry (OpenZeppelin v0.8.0, bytes from mainnet) with
 * auditor id 5, and the gate's registry admin key from .state (never printed).
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { WarrantClient, ledgerTime, loadInstance, registryKey, type DeployedInstance } from "@warrant/chain";
import { toHex } from "@warrant/core";
import { auditTransfer } from "@warrant/confidential-token-sdk";

import { reconstructSecretTestOnly } from "../../../core/test/helpers.js";
import { chainClient, closeProvers, confidentialTransfer, engine, ensureRegistered, participant } from "../../../../examples/gate/src/confidential.js";
import { loadDeployment } from "../../../../examples/gate/src/deployment.js";
import { loadShare } from "../../src/secrets.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../../..");
const AUDITOR_ID = 5;
const AMOUNT = 77_000_000n;
const RUN = new Date().toISOString().replace(/[:.]/g, "").slice(0, 15);
const DIR = join(ROOT, ".state", "e2e", RUN);
const INSTANCE = join(DIR, "instance.json");
const LOG = join(ROOT, "gate/logs/8-guardian-e2e.log");
const SUMMARY = join(ROOT, "gate/deployments/testnet-guardian-e2e.json");
const home = (who: string) => join(DIR, who);
/**
 * The file each npm script runs (package.json), started with tsx and without a shell: through a shell,
 * cmd.exe on Windows would split an argument with spaces into words. WARRANT_LANG=en: the checks below
 * read the guardian's English output, whatever the language of the system.
 */
const ENTRY = { guardian: "packages/guardian/src/main.ts", authority: "packages/cli/src/authority.ts", operator: "packages/cli/src/operator.ts" } as const;

interface TxSeen {
  who: string;
  what: string;
  hash: string;
}
const txs: TxSeen[] = [];

/** The log is committed: the home folder of whoever ran the test is written as ~. */
const redact = (s: string) => s.split(homedir()).join("~");

function log(line: string): void {
  const stamped = `${new Date().toISOString().replace(/\.\d{3}Z$/, "Z")}  ${line}`;
  console.log(stamped);
  appendFileSync(LOG, `${redact(stamped)}\n`);
}

/** Runs the command of `npm run <script> -- <args>` as its own process with its own WARRANT_HOME. */
function run(script: "guardian" | "authority" | "operator", who: string, args: string[], env: Record<string, string> = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    log(`[${who}] npm run ${script} -- ${args.join(" ")}`);
    const child = spawn(process.execPath, ["--import", "tsx", ENTRY[script], ...args], {
      cwd: ROOT,
      env: { ...process.env, WARRANT_HOME: home(who), WARRANT_INSTANCE: INSTANCE, NO_COLOR: "1", WARRANT_LANG: "en", ...env },
    });
    let out = "";
    let prev = "";
    const all: string[] = [];
    const onData = (d: Buffer) => {
      out += d.toString();
      const lines = out.split("\n");
      out = lines.pop()!;
      for (const l of lines) {
        appendFileSync(LOG, `    [${who}] ${redact(l)}\n`);
        const m = /stellar\.expert\/explorer\/testnet\/tx\/([0-9a-f]{64})/.exec(l);
        if (m) txs.push({ who, what: prev.trim(), hash: m[1]! });
        prev = l;
        all.push(l);
      }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("close", (code) => {
      if (out) all.push(out);
      const text = all.join("\n");
      if (code === 0) resolve(text);
      else reject(new Error(`[${who}] ${script} ${args.join(" ")} exited ${code}:\n${text}`));
    });
  });
}

async function waitUntil(t: number, what: string): Promise<void> {
  for (;;) {
    const now = await ledgerTime();
    if (now >= t) return;
    log(`waiting ${t - now} s for ${what}`);
    await new Promise((r) => setTimeout(r, Math.min(30, t - now + 2) * 1000));
  }
}

test("testnet: three guardian processes, authority and operator, from init to LATE", { timeout: 40 * 60 * 1000 }, async () => {
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  mkdirSync(dirname(LOG), { recursive: true });
  appendFileSync(LOG, `\n# guardian e2e ${RUN}, started ${new Date().toISOString()}\n`);
  const dep = loadDeployment();
  assert.ok(dep.registry && dep.token, "run npm run gate:stack first");

  // 1. Three guardians create their identities (separate processes, separate homes).
  const inits = await Promise.all([1, 2, 3].map((i) => run("guardian", `g${i}`, ["init", "--label", `e2e guardian ${i}`])));
  for (const out of inits) {
    assert.match(out, /guardian card\n {2}stellar: G[A-Z2-7]{55}\n {2}x25519: {2}x25519:[0-9a-f]{64}\n {2}label: {3}e2e guardian \d/);
    assert.doesNotMatch(out, /\bS[A-Z2-7]{55}\b/, "init never prints a secret key");
  }
  const again = await run("guardian", "g1", ["init"]);
  assert.match(again, /reusing it/);
  assert.equal(again.match(/stellar: (G\w+)/)![1], inits[0]!.match(/stellar: (G\w+)/)![1], "a second init keeps the same identity");

  // 2. The operator (here the registry admin of the gate) deploys from the three cards.
  const secrets = JSON.parse(readFileSync(join(ROOT, ".state/secrets.json"), "utf8")) as Record<string, string>;
  await run("operator", "operator", ["init", "--import-secret-env", "WARRANT_E2E_ADMIN"], { WARRANT_E2E_ADMIN: secrets["account.deployer"]! });
  const cards = [1, 2, 3].map((i) => join(home(`g${i}`), "card.txt"));
  await run("operator", "operator", ["deploy", "--yes", ...cards.flatMap((c) => ["--cards", c]), "--registry", dep.registry!, "--auditor-id", String(AUDITOR_ID), "--token", dep.token!, "--out", INSTANCE, "--min-notice", "60", "--grace", "60"]);
  const inst = loadInstance(INSTANCE) as DeployedInstance;
  assert.ok(inst.deployed);
  log(`instance ${inst.contract}`);
  const chain = new WarrantClient(inst.contract, inst.deployedLedger);

  // 3. Status: guardian 1 sees itself and the dkg stage; an outsider is told it is not a guardian.
  const st = await run("guardian", "g1", ["status"]);
  assert.match(st, /guardian 1 of 3/);
  assert.match(st, /stage: +dkg/);
  await run("guardian", "outsider", ["init", "--label", "not a guardian"]);
  const outsider = await run("guardian", "outsider", ["status"]).catch((e: Error) => e.message);
  assert.match(outsider, /is NOT one of the 3 guardians/);

  // 4. DKG: the three guardians run next --wait in parallel until the group key exists.
  const dkg = await Promise.all([1, 2, 3].map((i) => run("guardian", `g${i}`, ["next", "--wait", "10m"])));
  for (const out of dkg) assert.match(out, /group key created/);
  assert.ok(dkg.some((o) => /waiting for other guardians/.test(o)), "someone waited for the others");
  const gk = (await chain.groupKey())!;
  const reg = await registryKey(inst.registry, AUDITOR_ID);
  assert.equal(toHex(reg!), toHex(gk.key), "registry get_key(5) is the group key");
  log(`group key ${toHex(gk.key)} is get_key(${AUDITOR_ID}) in the registry`);

  // 5. A confidential transfer under auditor id 5, built and proven by the unmodified SDK.
  const client = chainClient(dep);
  const frank = participant("e2e-frank", dep.token!);
  const grace = participant("e2e-grace", dep.token!);
  const fromLedger = await ensureRegistered(client, dep, frank, AUDITOR_ID);
  await ensureRegistered(client, dep, grace, AUDITOR_ID);
  const sent = await confidentialTransfer(client, frank, engine(client, frank, fromLedger), grace, AMOUNT, "e2e transfer under the guardians' key");
  await closeProvers();
  txs.push({ who: "frank", what: `confidential transfer ${AMOUNT} stroops`, hash: sent.tx.hash });
  log(`transfer ${sent.tx.hash}`);

  // 6. The authority registers and opens three warrants scoped to that transfer.
  await run("authority", "authority", ["init", "--label", "Example Court, testnet fiction"]);
  await run("authority", "authority", ["register", "--record"]);
  const open = async (n: string, notice: number, expires: number) => {
    const out = await run("authority", "authority", ["open", "--tx", sent.tx.hash, "--legal", `Example Court, testnet fiction: order 2026-12-15/e2e-${n}`, "--notice", `${notice}s`, "--expires", `${expires}s`, "--record"]);
    return Number(out.match(/warrant (\d+) opened/)![1]);
  };
  const w1 = await open("1", 330, 300);
  const w2 = await open("2", 450, 420);
  const w3 = await open("3", 480, 450);
  log(`warrants ${w1}, ${w2}, ${w3} opened`);

  // 7. Review shows every automatic check ok.
  const rv = await run("guardian", "g1", ["review", String(w1)]);
  assert.match(rv, /Example Court, testnet fiction/);
  assert.match(rv, /1 transfer\(s\)/);
  assert.doesNotMatch(rv, /FAIL/);
  assert.match(rv, /R_e matches the transfer on chain/);

  // 8. Guardians 1 and 2 approve warrant 1 (1 endorses the new authority first), and deliver.
  // Without a terminal, approve votes only with the code its review shows (audit G7).
  const approve = async (who: string, id: number) => {
    const code = /approve \d+ --confirm ([0-9a-f]{8})/.exec(await run("guardian", who, ["review", String(id)]))![1]!;
    return run("guardian", who, ["approve", String(id), "--wait", "5m", "--confirm", code]);
  };
  const ap1 = await Promise.all([approve("g1", w1), approve("g2", w1)]);
  for (const out of ap1) assert.match(out, /delivery recorded: warrant/);
  assert.ok(ap1.some((o) => /Authority of warrant \d+ endorsed/.test(o)));

  // 9. Guardians 1 and 3 approve warrant 2; guardians 2 and 3 reject warrant 3.
  const ap2 = await Promise.all([approve("g1", w2), approve("g3", w2)]);
  for (const out of ap2) assert.match(out, /delivery recorded: warrant/);
  await Promise.all([run("guardian", "g2", ["reject", String(w3)]), run("guardian", "g3", ["reject", String(w3)])]);
  assert.equal((await chain.status(w3)).state, "Rejected");

  // 10. The authority opens warrant 1 from the two encrypted deliveries.
  const res = await run("authority", "authority", ["result", String(w1)]);
  assert.match(res, new RegExp(`amount ${AMOUNT} stroops`));
  assert.match(res, /C_transfer check OK, channels agree true/);
  const saved = JSON.parse(readFileSync(join(home("authority"), "results", `${inst.contract}-${w1}.json`), "utf8"));
  const ev = saved.events[0];
  // TEST ORACLE ONLY: rebuild k from two test homes to call the SDK's single-key auditTransfer.
  const k = reconstructSecretTestOnly(new Map([1, 2].map((i) => [i, loadShare(home(`g${i}`), inst.contract)!.share] as const)));
  const sdk = auditTransfer(k, sent.ev);
  assert.deepEqual(
    { amount: BigInt(ev.amount), senderBalance: BigInt(ev.senderBalance), senderBlinding: BigInt(ev.senderBlinding), rTransfer: BigInt(ev.rTransfer), channelsAgree: ev.channelsAgree },
    sdk,
  );
  log(`authority opening equals auditTransfer field by field: amount ${sdk.amount}, channels agree ${sdk.channelsAgree}`);

  // 11. At the notice date of warrant 1, guardian 2 publishes the trail.
  const w1rec = (await chain.warrant(w1))!;
  await waitUntil(w1rec.noticeAt, `the notice date of warrant ${w1}`);
  const pub1 = await run("guardian", "g2", ["next"]);
  assert.match(pub1, new RegExp(`trail published: warrant ${w1}`));
  const s1 = await chain.status(w1);
  assert.equal(s1.state, "Published");
  assert.equal(s1.violations, 0);

  // 12. Nobody publishes warrant 2: LATE after notice + grace, seen in status and flagged on chain.
  const w2rec = (await chain.warrant(w2))!;
  await waitUntil(w2rec.noticeAt + 60 + 3, `notice + grace of warrant ${w2}`);
  const late = await run("guardian", "g3", ["status"]);
  assert.match(late, new RegExp(`#${w2} Late`));
  assert.match(late, /LATE: notice was/);
  await run("operator", "operator", ["flag-late", String(w2)]);
  assert.notEqual((await chain.warrant(w2))!.lateFlaggedAt, null);

  // 13. Then guardian 3 publishes warrant 2's trail.
  const pub2 = await run("guardian", "g3", ["next"]);
  assert.match(pub2, new RegExp(`trail published: warrant ${w2}`));
  const s2 = await chain.status(w2);
  assert.equal(s2.state, "Published");

  const final = await run("guardian", "g1", ["status"]);
  log(final);
  writeFileSync(
    SUMMARY,
    `${JSON.stringify(
      {
        run: RUN,
        contract: inst.contract,
        deployTx: inst.file.deployTx,
        wasmSha256: inst.file.wasmSha256,
        registry: inst.registry,
        auditorId: AUDITOR_ID,
        guardians: inst.guardians.map((g) => ({ index: g.index, address: g.address })),
        groupKey: toHex(gk.key),
        transfer: { tx: sent.tx.hash, amount: AMOUNT.toString() },
        warrants: { [w1]: s1.state, [w2]: `${s2.state} (flagged LATE first)`, [w3]: "Rejected" },
        opened: { amount: sdk.amount.toString(), channelsAgree: sdk.channelsAgree, equalsAuditTransfer: true, cTransferCheck: true },
        transactions: txs,
      },
      null,
      2,
    )}\n`,
  );
  log(`summary written to ${SUMMARY}`);
});
