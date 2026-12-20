/**
 * Phase 2 evidence on the Stellar testnet, in a fresh test instance of the
 * current wasm (never the reference instance):
 *
 *   deploy by an operator that is NOT the registry admin, so the key stays
 *   pending; DKG epoch 1 fails by a complaint (guardian 3's share for
 *   guardian 1 is wrong on purpose); epoch 2 succeeds; the admin grants the
 *   manager role late and finalize_key writes the key; a warrant with a
 *   sunset is refused at opening; warrant 1: the authority asks for an
 *   extension and two guardians approve it with the commands, then at the new
 *   notice date the scope is revealed and the bundles published, one item
 *   OutOfScope; challenge_item on a valid proof and on an invalid one
 *   (BadProof); warrant 2 rejected; warrant 3 LATE and flagged.
 *
 * The transfers in the scopes are synthetic (built like the SDK's, under the
 * group key, but not on chain): the contract never reads the token, and the
 * real-transfer path is the one of testnet.e2e.ts. Guardian 2's bad bundle is
 * written by this test with guardian 2's key, as a dishonest guardian would.
 *
 * Run (about 20 minutes): stellar contract build in contracts/warrant, then
 *   WARRANT_GATE_SECRETS=<gate .state/secrets.json> node --import tsx --test packages/guardian/test/e2e/network-gaps.e2e.ts
 * Evidence (committed): contracts/warrant/evidence/testnet-phase2.json and .log.
 * The registry admin key is read from WARRANT_GATE_SECRETS and never printed.
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { Keypair } from "@stellar/stellar-sdk";
import { TESTNET, WarrantClient, fundWithFriendbot, grantManager, ledgerTime, loadInstance, registryKey, waitForTx, type DeployedInstance, type TxResult } from "@warrant/chain";
import {
  H,
  be32,
  bundleHash,
  concat,
  deal,
  deliverPartial,
  deliveryCtx,
  deliveryProofToBytes,
  dkgCtx,
  encodeBundle,
  instanceCtx,
  modN,
  networkId,
  pointFromBytes,
  pointToBytes,
  proofToBytes,
  scalarToBytes,
  sealEnvelope,
  sealTo,
  toHex,
  type DeliveryItem,
} from "@warrant/core";

import { MemoryTransfers, syntheticTransfer } from "../../../chain/testing/memory.js";
import { loadAuthority, openWarrant, publishTrail, scopeFromTransfers } from "../../../cli/src/authority-core.js";
import { loadDeployment } from "../../../../examples/gate/src/deployment.js";
import { approveAndDeliver, deliverWarrant, guardianContext, type GuardianContext } from "../../src/guardian.js";
import { loadIdentity } from "../../src/identity.js";
import { render, type GuardianEvent } from "../../src/messages.js";
import { loadShare } from "../../src/secrets.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../../..");
/** Not used by any earlier run on the gate registry (0, 1, 2, 3, 5 and 7 are). */
const AUDITOR_ID = 13;
const RUN = new Date().toISOString().replace(/[:.]/g, "").slice(0, 15);
const DIR = join(ROOT, ".state", "e2e", `phase2-${RUN}`);
const INSTANCE = join(DIR, "instance.json");
const EVIDENCE = join(ROOT, "contracts/warrant/evidence");
const LOG = join(EVIDENCE, "testnet-phase2.log");
const SUMMARY = join(EVIDENCE, "testnet-phase2.json");
const home = (who: string) => join(DIR, who);
/**
 * The file each npm script runs (package.json), started with tsx and without a shell: through a shell,
 * cmd.exe on Windows would split an argument with spaces into words. WARRANT_LANG=en: the checks below
 * read the guardian's English output, whatever the language of the system.
 */
const ENTRY = { guardian: "packages/guardian/src/main.ts", authority: "packages/cli/src/authority.ts", operator: "packages/cli/src/operator.ts" } as const;
const utf8 = (s: string) => new TextEncoder().encode(s);

interface TxSeen {
  who: string;
  what: string;
  hash: string;
  instructions?: number;
  feeCharged?: string;
}
const txs: TxSeen[] = [];
const refused: { what: string; error: string }[] = [];

/** The log is committed: the home folder of whoever ran it is written as ~. */
const redact = (s: string) => s.split(homedir()).join("~");

function log(line: string): void {
  const stamped = `${new Date().toISOString().replace(/\.\d{3}Z$/, "Z")}  ${line}`;
  console.log(redact(stamped));
  appendFileSync(LOG, `${redact(stamped)}\n`);
}

function record(who: string, what: string, tx: TxResult): void {
  txs.push({ who, what, hash: tx.hash });
  log(`[${who}] ${what}: ${tx.hash}`);
}

/** Runs the command of `npm run <script> -- <args>` as its own process with its own WARRANT_HOME; exit codes outside `ok` reject. */
function run(script: "guardian" | "authority" | "operator", who: string, args: string[], ok: number[] = [0]): Promise<string> {
  return new Promise((resolve, reject) => {
    log(`[${who}] npm run ${script} -- ${args.join(" ")}`);
    const child = spawn(process.execPath, ["--import", "tsx", ENTRY[script], ...args], {
      cwd: ROOT,
      env: { ...process.env, WARRANT_HOME: home(who), WARRANT_INSTANCE: INSTANCE, NO_COLOR: "1", WARRANT_LANG: "en" },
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
        if (m) txs.push({ who, what: (l.trim().startsWith("https://") ? prev : l).trim(), hash: m[1]! });
        prev = l;
        all.push(l);
      }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("close", (code) => {
      if (out) all.push(out);
      const text = all.join("\n");
      if (ok.includes(code ?? -1)) resolve(text);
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

const emitTo = (who: string) => (e: GuardianEvent) => {
  const text = render("en", e);
  log(`[${who}] ${text.split("\n").join(" ")}`);
  if ("link" in e) {
    const m = /tx\/([0-9a-f]{64})/.exec(e.link);
    if (m) txs.push({ who, what: text.split("\n")[0]!, hash: m[1]! });
  }
};

test("testnet phase 2: complaint, finalize_key, extension, OutOfScope, challenge_item, reject and LATE", { timeout: 60 * 60 * 1000 }, async () => {
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  mkdirSync(EVIDENCE, { recursive: true });
  writeFileSync(LOG, `# phase 2 testnet evidence, run ${RUN}, started ${new Date().toISOString()}\n`);
  const dep = loadDeployment();
  assert.ok(dep.registry && dep.token, "the gate stack (registry, token) must exist");
  const secretsPath = process.env.WARRANT_GATE_SECRETS ?? join(ROOT, ".state/secrets.json");
  const admin = Keypair.fromSecret((JSON.parse(readFileSync(secretsPath, "utf8")) as Record<string, string>)["account.deployer"]!);
  assert.equal(await registryKey(dep.registry!, AUDITOR_ID), null, `auditor id ${AUDITOR_ID} must be unused`);
  const wasm = readFileSync(join(ROOT, "contracts/warrant/target/wasm32v1-none/release/warrant.wasm"));
  const wasmSha = createHash("sha256").update(wasm).digest("hex");
  log(`warrant wasm sha256 ${wasmSha}`);

  // 1. Three guardians, an operator that is not the registry admin, the deploy.
  await Promise.all([1, 2, 3].map((i) => run("guardian", `g${i}`, ["init", "--label", `phase2 guardian ${i}`])));
  const opInit = await run("operator", "operator", ["init"]);
  assert.doesNotMatch(opInit, /\bS[A-Z2-7]{55}\b/, "no secret printed");
  const cards = [1, 2, 3].map((i) => join(home(`g${i}`), "card.txt"));
  const deployOut = await run("operator", "operator", ["deploy", "--yes", ...cards.flatMap((c) => ["--cards", c]), "--registry", dep.registry!, "--auditor-id", String(AUDITOR_ID), "--token", dep.token!, "--out", INSTANCE, "--min-notice", "60", "--grace", "60"]);
  assert.match(deployOut, /could not grant the manager role/, "the operator is not the registry admin: the key will be pending");
  const inst0 = loadInstance(INSTANCE) as DeployedInstance;
  const chain = new WarrantClient(inst0.contract, inst0.deployedLedger);
  log(`instance ${inst0.contract}, wasm ${inst0.file.wasmSha256}`);
  assert.equal(inst0.file.wasmSha256, wasmSha);
  assert.equal((await chain.config()).profile.sunset, "Forbidden");

  // 2. DKG epoch 1 with a wrong share: guardian 3 (written here with its key) seals a wrong share for guardian 1.
  const guardians = await chain.guardians();
  const g3 = loadIdentity(home("g3"))!;
  const ctxBytes = instanceCtx(networkId(TESTNET.passphrase), chain.contractId);
  const params = { n: 3, t: 2, ctx: dkgCtx(ctxBytes, 1) };
  const d3 = deal(3, params);
  const shareInfo = (dealer: number, to: number) => concat(utf8("WARRANT_DKG_SHARE_V1"), dkgCtx(ctxBytes, 1), be32(dealer), be32(to));
  record("g3", "post_dkg epoch 1 (dealing written by the test)", await chain.postDkg(g3.keypair, 1, pointToBytes(d3.commitments[0]!), pointToBytes(d3.commitments[1]!), proofToBytes(d3.pok)));
  const wrong = sealTo(guardians[0]!.x25519, scalarToBytes(modN(d3.shares.get(1)! + 1n)), shareInfo(3, 1));
  const right = sealTo(guardians[1]!.x25519, scalarToBytes(d3.shares.get(2)!), shareInfo(3, 2));
  record("g3", "post_dkg_shares epoch 1 (wrong share for guardian 1)", await chain.postDkgShares(g3.keypair, 1, [
    { to: 1, ciphertext: wrong },
    { to: 2, ciphertext: right },
  ]));
  await run("guardian", "g1", ["next"]);
  await run("guardian", "g2", ["next"]);
  const complaint = await run("guardian", "g1", ["next"]);
  assert.match(complaint, /The share from guardian 3 does not verify\. Complaint recorded/);
  const dkg1 = await chain.dkgStatus(1);
  assert.equal(dkg1.phase, "Failed");
  assert.deepEqual(dkg1.complaints, [{ by: 1, against: 3 }]);
  assert.equal(await chain.epoch(), 2);

  // 3. Epoch 2: the three guardian processes finish the DKG; the key is pending (no manager role).
  const dkg2 = await Promise.all([1, 2, 3].map((i) => run("guardian", `g${i}`, ["next", "--wait", "10m"])));
  for (const out of dkg2) assert.match(out, /group key created/);
  const pending = (await chain.groupKey())!;
  assert.equal(pending.epoch, 2);
  assert.equal(pending.inRegistry, false, "key_pending: the third confirmation could not write to the registry");
  assert.equal(await registryKey(dep.registry!, AUDITOR_ID), null);

  // 4. The registry admin grants the manager role; anyone (the operator) calls finalize_key.
  record("registry admin", "grant_role(manager) to the Warrant contract, after the DKG", await grantManager(admin, dep.registry!, chain.contractId));
  const fin = await run("operator", "operator", ["finalize-key"]);
  assert.match(fin, /group key of epoch 2 written to the registry/);
  const gk = (await chain.groupKey())!;
  assert.equal(gk.inRegistry, true);
  assert.equal(toHex((await registryKey(dep.registry!, AUDITOR_ID))!), toHex(gk.key));
  log(`group key ${toHex(gk.key)} is get_key(${AUDITOR_ID}) after finalize_key`);

  // 5. Authority (commands), synthetic transfers under K, guardian contexts in this process.
  await run("authority", "authority", ["init", "--label", "Example Court, testnet fiction"]);
  await run("authority", "authority", ["register", "--record"]);
  const auth = loadAuthority(home("authority"))!;
  const inst = loadInstance(INSTANCE) as DeployedInstance;
  const K = pointFromBytes(gk.key);
  const t1 = syntheticTransfer(K, 11_000_000n);
  const t2 = syntheticTransfer(K, 22_000_000n);
  const transfers = new MemoryTransfers();
  transfers.add(t1);
  transfers.add(t2);
  const ctx: GuardianContext[] = [];
  for (const i of [1, 2, 3]) ctx.push(await guardianContext({ home: home(`g${i}`), identity: loadIdentity(home(`g${i}`))!, instance: inst, chain, transfers }));
  const items1 = await scopeFromTransfers(transfers, [{ txHash: t1.event.txHash }]);

  // 6. A warrant with a sunset is refused at opening (profile Forbidden).
  const now0 = await chain.now();
  await assert.rejects(
    chain.openWarrant(auth.keypair, { scopeHash: new Uint8Array(32), legalBasisHash: new Uint8Array(32), envelope: new Uint8Array(16), noticeAt: now0 + 300, sunsetAt: now0 + 3600, expiresAt: now0 + 240 }),
    (e: Error) => {
      refused.push({ what: "open_warrant with a sunset (profile Forbidden)", error: e.message });
      return /BadTimes/.test(e.message);
    },
  );
  log("open_warrant with a sunset: refused in simulation (BadTimes)");

  // 7. Warrant 1: approved by 1 and 2; guardian 1 delivers honestly, guardian 2 a bad bundle.
  const w1 = await openWarrant(chain, auth, { items: items1, legalText: "Example Court, testnet fiction: order 2026-12-16/phase2-1", noticeIn: 300, expiresIn: 240 });
  inst.labels[auth.address] = auth.label;
  inst.sealedDocuments[toHex(w1.legalHash)] = w1.legalDocument;
  record("authority", `open_warrant ${w1.id}`, w1.tx);
  await approveAndDeliver(ctx[0]!, w1.id, { waitSeconds: 0, emit: emitTo("g1"), recordFromReading: true });
  const g2kp = ctx[1]!.identity.keypair;
  record("g2", "approve_authority", await chain.approveAuthority(g2kp, auth.address));
  record("g2", `approve ${w1.id}`, await chain.approve(g2kp, w1.id));
  await deliverWarrant(ctx[0]!, w1.id, emitTo("g1"));
  const share2 = loadShare(home("g2"), chain.contractId)!.share;
  const mk = (t: typeof t1, moveV: boolean): DeliveryItem => {
    const rE = pointToBytes(t.transfer.rE);
    const d = deliverPartial(2, share2, t.transfer.rE, auth.A, deliveryCtx(ctxBytes, w1.id, t.event, rE));
    return { event: t.event, rE, u: pointToBytes(d.U), v: pointToBytes(moveV ? d.V.add(H) : d.V), proof: deliveryProofToBytes(d.proof) };
  };
  const bad = [mk(t1, true), mk(t2, false)];
  const env2 = sealEnvelope([auth.box.publicKey, ...guardians.map((g) => g.x25519)], encodeBundle(bad), concat(utf8("WARRANT_BUNDLE_ENVELOPE_V1"), ctxBytes, be32(w1.id), be32(2)));
  record("g2", `deliver ${w1.id} (item 0: V moved by H; item 1: a transfer outside the scope)`, await chain.deliver(g2kp, w1.id, bundleHash(w1.id, 2, bad), env2));

  // 8. Extension with the commands: the authority asks, guardian 3 reviews and votes, guardian 1 votes.
  const w1rec = (await chain.warrant(w1.id))!;
  const newNotice = w1rec.noticeAt + 240;
  const order = "Example Court, testnet fiction: order 2026-12-16/phase2-1-ext, notice extended by four minutes";
  const asked = await run("authority", "authority", ["extend", String(w1.id), "--notice", new Date(newNotice * 1000).toISOString(), "--order", order, "--record"]);
  assert.match(asked, new RegExp(`extension of warrant ${w1.id} requested`));
  const rv = await run("guardian", "g3", ["review", String(w1.id)], [0, 2]);
  assert.match(rv, /Extension requested by the authority/);
  assert.match(rv, /the text of the new order matches its hash on chain/);
  // Without a terminal, extend votes only with the code its review shows (audit G7).
  const extendCode = (review: string) => /extend \d+ --confirm ([0-9a-f]{8})/.exec(review)![1]!;
  const v1 = await run("guardian", "g3", ["extend", String(w1.id), "--confirm", extendCode(rv)]);
  assert.match(v1, new RegExp(`Extension vote for warrant ${w1.id} recorded`));
  const v2 = await run("guardian", "g1", ["extend", String(w1.id), "--confirm", extendCode(await run("guardian", "g1", ["review", String(w1.id)], [0, 2]))]);
  assert.match(v2, /extension applied: notice date moved to/);
  const ext = await chain.extensions(w1.id);
  assert.equal(ext.length, 1);
  assert.deepEqual(ext[0]!.approvers, [1, 3]);
  assert.equal((await chain.warrant(w1.id))!.noticeAt, newNotice);
  assert.equal(await chain.extensionRequest(w1.id), null);

  // 9. Warrant 2: rejected by guardians 1 and 3 (commands).
  const w2 = await openWarrant(chain, auth, { items: items1, legalText: "Example Court, testnet fiction: order 2026-12-16/phase2-2", noticeIn: 300, expiresIn: 240 });
  inst.sealedDocuments[toHex(w2.legalHash)] = w2.legalDocument;
  record("authority", `open_warrant ${w2.id}`, w2.tx);
  await Promise.all([run("guardian", "g1", ["reject", String(w2.id)]), run("guardian", "g3", ["reject", String(w2.id)])]);
  assert.equal((await chain.status(w2.id)).state, "Rejected");

  // 10. Warrant 3: approved by 1 and 3, delivered, nobody publishes: LATE, flagged by the operator.
  const w3 = await openWarrant(chain, auth, { items: items1, legalText: "Example Court, testnet fiction: order 2026-12-16/phase2-3", noticeIn: 90, expiresIn: 80 });
  inst.sealedDocuments[toHex(w3.legalHash)] = w3.legalDocument;
  record("authority", `open_warrant ${w3.id}`, w3.tx);
  await approveAndDeliver(ctx[0]!, w3.id, { waitSeconds: 0, emit: emitTo("g1"), recordFromReading: true });
  await approveAndDeliver(ctx[2]!, w3.id, { waitSeconds: 0, emit: emitTo("g3"), recordFromReading: true });
  await deliverWarrant(ctx[0]!, w3.id, emitTo("g1"));
  assert.deepEqual([...(await chain.status(w3.id)).delivered].sort(), [1, 3]);
  await waitUntil(w3.noticeAt + 60 + 3, `notice + grace of warrant ${w3.id}`);
  assert.equal((await chain.status(w3.id)).state, "Late");
  await run("operator", "operator", ["flag-late", String(w3.id)]);
  assert.notEqual((await chain.warrant(w3.id))!.lateFlaggedAt, null);

  // 11. Warrant 1 at its extended notice date: reveal_scope and publish_delivery (OutOfScope for guardian 2).
  await waitUntil(newNotice, `the extended notice date of warrant ${w1.id}`);
  const before = (await chain.warrant(w1.id))!;
  const pub = await publishTrail(chain, auth, w1.id);
  const labels = [before.revealedAt === null ? `reveal_scope ${w1.id}` : null, ...before.delivered.filter((g) => !before.published.includes(g)).map((g) => `publish_delivery ${w1.id} guardian ${g}`)].filter((x): x is string => x !== null);
  pub.forEach((t, i) => record("authority", labels[i] ?? "publish", t));
  const v = await chain.violations(w1.id);
  assert.deepEqual(
    v.map((x) => [x.guardian, x.kind, x.slot]),
    [[2, "OutOfScope", 1]],
  );
  assert.equal((await chain.guardians())[1]!.suspended, true);

  // 12. challenge_item: anyone checks a valid proof; the operator command challenges the invalid one.
  const anyone = Keypair.random();
  await fundWithFriendbot(anyone.publicKey());
  const okTx = await chain.challengeItem(anyone, w1.id, 1, 0);
  assert.equal(okTx.valid, true);
  record("anyone", `challenge_item ${w1.id} guardian 1 item 0 (valid proof)`, okTx);
  const ch = await run("operator", "operator", ["challenge", String(w1.id)]);
  assert.match(ch, /guardian 2 item 0: proof INVALID/);
  assert.match(ch, /guardian 2 item 1: proof valid/);
  assert.match(ch, /challenge_item guardian 2 item 0: BadProof recorded/);
  const v3 = await chain.violations(w1.id);
  assert.deepEqual(
    v3.map((x) => [x.guardian, x.kind, x.slot]),
    [
      [2, "OutOfScope", 1],
      [2, "BadProof", 0],
    ],
  );

  // 13. Instructions and fees of every transaction, from the network.
  for (const t of txs) {
    const s = await waitForTx(t.hash);
    t.instructions = s.instructions;
    t.feeCharged = s.feeCharged.toString();
  }
  const cost = (re: RegExp) => txs.filter((t) => re.test(t.what)).map((t) => ({ what: t.what, instructions: t.instructions, feeCharged: t.feeCharged }));
  const final = await run("operator", "operator", ["status"]);
  writeFileSync(
    SUMMARY,
    `${JSON.stringify(
      {
        run: RUN,
        network: "testnet",
        note: "Test instance of phase 2, not the reference. Scope transfers are synthetic (not on chain); the contract does not read the token.",
        contract: chain.contractId,
        deployTx: inst0.file.deployTx,
        wasmSha256: wasmSha,
        registry: dep.registry,
        auditorId: AUDITOR_ID,
        profile: (await chain.config()).profile,
        guardians: inst0.guardians.map((g) => ({ index: g.index, address: g.address })),
        dkg: { epoch1: { phase: dkg1.phase, complaints: dkg1.complaints }, epoch2: { groupKey: toHex(gk.key), pendingUntilFinalizeKey: true } },
        warrants: {
          [w1.id]: { state: (await chain.status(w1.id)).state, extensions: ext.map((x) => ({ previousNoticeAt: x.previousNoticeAt, newNoticeAt: x.newNoticeAt, approvers: x.approvers, orderHash: toHex(x.orderHash) })), violations: v3.map((x) => ({ guardian: x.guardian, kind: x.kind, slot: x.slot })) },
          [w2.id]: { state: (await chain.status(w2.id)).state },
          [w3.id]: { state: (await chain.status(w3.id)).state, lateFlaggedAt: (await chain.warrant(w3.id))!.lateFlaggedAt },
        },
        costs: {
          challengeItem: cost(/challenge_item/),
          extension: cost(/extension|Extension/),
          publish: cost(/reveal_scope|publish_delivery/),
          dkg: cost(/post_dkg|complain|Complaint|finalize|written to the registry/),
        },
        refusedInSimulation: refused,
        transactions: txs,
      },
      null,
      2,
    )}\n`,
  );
  log(final);
  log(`summary written to ${redact(SUMMARY)}`);
});
