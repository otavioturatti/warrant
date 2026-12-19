/**
 * A guardian that disappears in the middle of the proof of possession, on the
 * Stellar testnet, in a short-lived instance (both storage lifetimes at the
 * contract's minimum, 17,280 ledgers, about a day; its entries are then
 * archived, not kept alive):
 *
 *   the operator deploys the #983 registry, a v0.8.0 token and the Warrant
 *   instance in bound mode, and binds auditor id 0 with
 *   npm run operator -- bind; the DKG runs with the guardian code (each
 *   guardian from its own home folder, in this process); then, each as its
 *   own process: guardian 2 runs npm run guardian -- next, commits its nonces
 *   and its process is killed (the computer that disappears); guardian 1
 *   commits, which fixes the signer set {1, 2}, answers, and waits until its
 *   --wait runs out. An hour later (POP_SESSION_TIMEOUT, a constant of the
 *   contract) guardians 1 and 3 run npm run guardian -- next: whichever comes
 *   first calls pop_restart, the contract blames guardian 2 (pop_silent) and
 *   opens session 2, and guardians 1 and 3 finish the proof. Guardian 2, back,
 *   is told it was left out and that the key exists.
 *
 * dkg_timeout is not run here: its window (DKG_STEP_WINDOW, 86,400 s) is a
 * constant of the contract, so on the testnet it takes a day of waiting, with
 * the same wasm. npm run dkg-failures (dkg-failures.ts) sets it up one day and
 * finishes it the next; offline, dkg-timeout.test.ts and the contract's own
 * tests cover it.
 *
 * Run (about 70 minutes; skipped unless WARRANT_E2E_SLOW=1):
 *   WARRANT_E2E_SLOW=1 node --import tsx --test packages/guardian/test/e2e/pop-silent.e2e.ts
 * With WARRANT_WRITE_EVIDENCE=1 it writes the committed evidence,
 * contracts/warrant/evidence/testnet-pop-silent.json and .log.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { POP_SESSION_TIMEOUT, WarrantClient, boundAuditor, deployWarrant, ledgerTime, loadInstance, parseCards, rpcServer, saveInstance, x25519ToText, type DeployedInstance, type InstanceFile } from "@warrant/chain";
import { toHex } from "@warrant/core";
import { scValToNative, xdr } from "@stellar/stellar-sdk";

import { deployProfile } from "../../../cli/src/profile.js";
import { dkgStep, guardianContext } from "../../src/guardian.js";
import { loadIdentity } from "../../src/identity.js";
import { MemoryTransfers } from "../../../chain/testing/memory.js";
import { AUDITOR_ID, REGISTRY_983_SHA, ROOT, Run, deployStack } from "./pop-stack.js";
import { wasmBytes } from "../../../tools/src/infra.js";

const SHORT_TTL = { trail: 17_280, working: 17_280 };

/** The contract's own events of one kind, read back from the testnet RPC. */
async function eventsOf(contract: string, fromLedger: number, name: string): Promise<{ txHash: string; ledger: number; value: unknown }[]> {
  const res = await rpcServer().getEvents({ startLedger: fromLedger, filters: [{ type: "contract", contractIds: [contract], topics: [[xdr.ScVal.scvSymbol(name).toXDR("base64"), "*"]] }], limit: 50 });
  const plain = (v: unknown) => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x))) as unknown;
  return res.events.map((e) => ({ txHash: e.txHash, ledger: e.ledger, value: plain(scValToNative(e.value)) }));
}

test("testnet: a guardian commits to the proof of possession and disappears; an hour later the others restart the session, the contract blames it (pop_silent), and they finish", { skip: process.env.WARRANT_E2E_SLOW !== "1" && "about 70 minutes: set WARRANT_E2E_SLOW=1", timeout: 100 * 60 * 1000 }, async () => {
  const run = new Run("pop-silent");
  const t0 = Date.now();
  try {
    run.log(`# a guardian disappears during the proof of possession, run ${run.id}`);
    await Promise.all([1, 2, 3].map((i) => run.run("guardian", `g${i}`, ["init", "--label", `silent-test guardian ${i}`])));
    await run.run("operator", "operator", ["init"]);
    const kp = run.operatorKey();
    const stack = await deployStack(run, kp);

    // A short-lived instance: the operator command deploys with the default lifetimes, so this one is deployed here.
    const cards = parseCards([1, 2, 3].map((i) => readFileSync(join(run.home(`g${i}`), "card.txt"), "utf8")).join("\n"));
    const warrantSha = wasmBytes("warrant").sha256;
    const d = await deployWarrant(kp, { wasmHash: warrantSha, registry: stack.registry, auditorId: AUDITOR_ID, cards, profile: deployProfile({}), mode: "Bound", ttl: SHORT_TTL, salt: randomBytes(32) });
    run.tx("operator", `Warrant deployed: ${d.contractId} (mode Bound; trail and working TTL ${SHORT_TTL.working} ledgers, about a day)`, d.tx.hash);
    const file: InstanceFile = {
      network: "testnet",
      networkPassphrase: "Test SDF Network ; September 2015",
      contract: d.contractId,
      note: "pop-silent.e2e.ts test instance (testnet, bound mode, short-lived).",
      deployedLedger: d.tx.ledger,
      deployTx: d.tx.hash,
      wasmSha256: warrantSha,
      registry: stack.registry,
      auditorId: AUDITOR_ID,
      token: stack.token,
      mode: "Bound",
      guardians: cards.map((c, i) => ({ index: i + 1, address: c.address, x25519: x25519ToText(c.x25519), label: c.label })),
      labels: {},
      documents: {},
    };
    saveInstance(run.instance, file);
    const bind = await run.run("operator", "operator", ["bind"]);
    assert.match(bind, /bind_auditor\(0, C[A-Z2-7]{55}, G[A-Z2-7]{55}\)/);
    assert.equal(await boundAuditor(stack.registry, AUDITOR_ID), d.contractId);
    const inst = loadInstance(run.instance) as DeployedInstance;
    const chain = new WarrantClient(inst.contract, inst.deployedLedger);

    // The DKG with the guardian code, each guardian from its own home folder (in this process).
    const transfers = new MemoryTransfers();
    const ctx = async (i: number) => guardianContext({ home: run.home(`g${i}`), identity: loadIdentity(run.home(`g${i}`))!, instance: inst, chain, transfers });
    for (let round = 0; round < 12; round += 1) {
      let all = true;
      for (const i of [1, 2, 3]) {
        const o = await dkgStep(await ctx(i));
        if (o.kind === "acted") run.tx(`g${i}`, `guardian ${i}: DKG ${o.step}`, o.tx.hash);
        if (o.kind !== "done") all = false;
      }
      if (all) break;
    }
    const gk0 = (await chain.groupKey())!;
    assert.ok(gk0 && !gk0.inRegistry, "the key exists and waits for its proof of possession");
    run.log(`group key K = ${toHex(gk0.key)}; in the registry: ${gk0.inRegistry}`);

    // Guardian 2 commits, then its process is killed (the computer that disappears).
    let prev = "";
    const g2 = run.start("guardian", "g2", ["next", "--wait", "10m"], {
      onLine: (l, child) => {
        if (/^\s+https:/.test(l) && /round 1 \(session 1\): nonce commitments posted/.test(prev)) child.kill("SIGKILL");
        prev = l;
      },
    });
    const g2out = await g2.done;
    assert.ok(g2out.code !== 0 || /round 1/.test(g2out.text), g2out.text);
    let ps = (await chain.popState(gk0.epoch))!;
    assert.deepEqual(ps.commitments.map((c) => c.guardian), [2], "guardian 2 committed and is gone");
    // Guardian 1 commits (the set is {1, 2}), answers, and waits for guardian 2 until its --wait runs out.
    const g1 = await run.start("guardian", "g1", ["next", "--wait", "2m"]).done;
    assert.equal(g1.code, 0, g1.text);
    assert.match(g1.text, /waiting for other guardians \(proof of possession, round 2\)/);
    ps = (await chain.popState(gk0.epoch))!;
    assert.deepEqual([ps.session, ps.signers, ps.responses.map((r) => r.guardian)], [1, [1, 2], [1]]);
    const opened = ps.openedAt;

    // An hour of silence (the contract's POP_SESSION_TIMEOUT counts from the moment the set was fixed).
    const until = opened + POP_SESSION_TIMEOUT + 20;
    for (;;) {
      const now = await ledgerTime();
      if (now > until) break;
      run.log(`waiting ${until - now} s of ledger time for the session window (${POP_SESSION_TIMEOUT} s from ${new Date(opened * 1000).toISOString()})`);
      await new Promise((r) => setTimeout(r, Math.min(300, until - now + 5) * 1000));
    }

    // Guardians 1 and 3 run the same command; one restarts the session, both finish it.
    const tFinish = Date.now();
    const [g3b, g1b] = await Promise.all([run.start("guardian", "g3", ["next", "--wait", "15m"]).done, run.start("guardian", "g1", ["next", "--wait", "15m"]).done]);
    assert.equal(g3b.code, 0, g3b.text);
    assert.equal(g1b.code, 0, g1b.text);
    const both = `${g3b.text}\n${g1b.text}`;
    assert.match(both, /stood still for more than an hour: a new session is open\. Guardian 2 committed and did not answer, and sits out this new session\./);
    assert.match(g3b.text, /group key created/);
    assert.match(g1b.text, /group key created/);
    const finishSeconds = Math.round((Date.now() - tFinish) / 1000);
    const gk = (await chain.groupKey())!;
    assert.ok(gk.inRegistry, "guardians 1 and 3 finished the proof; K is in the registry");
    ps = (await chain.popState(gk.epoch))!;
    assert.deepEqual([ps.session, ps.signers, ps.blamed], [2, [1, 3], [2]]);
    const silent = await eventsOf(inst.contract, inst.deployedLedger!, "pop_silent");
    assert.equal(silent.length, 1, "one pop_silent event");
    const restarted = await eventsOf(inst.contract, inst.deployedLedger!, "pop_session");

    // Guardian 2 comes back: left out of this proof, the key exists, its share still counts.
    const g2back = await run.run("guardian", "g2", ["next"]);
    assert.match(g2back, /The contract left you out of the proof of possession for now/);
    assert.match(g2back, /group key created/);

    const facts = await run.facts();
    const proof = (await chain.popProof(gk.epoch))!;
    run.writeEvidence("testnet-pop-silent", {
      run: run.id,
      network: "testnet",
      note: "WARRANT_E2E_SLOW=1 node --import tsx --test packages/guardian/test/e2e/pop-silent.e2e.ts. Fresh accounts (Friendbot); short-lived instance (trail and working TTL 17,280 ledgers). The DKG ran with the guardian code in the test process, each guardian from its own home folder; the proof of possession ran as separate guardian processes (npm run guardian -- next). Guardian 2's process was killed right after its commitment. No secret is recorded.",
      commit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim(),
      registry983: { contract: stack.registry, wasmSha256: REGISTRY_983_SHA },
      token: stack.token,
      warrant: { contract: inst.contract, wasmSha256: warrantSha, mode: "Bound", ttl: SHORT_TTL, deployTx: d.tx.hash },
      guardians: inst.guardians.map((g) => ({ index: g.index, address: g.address })),
      processes: run.procs,
      groupKey: toHex(gk.key),
      session1: { signers: [1, 2], answered: [1], signerSetFixedAt: new Date(opened * 1000).toISOString(), windowSeconds: POP_SESSION_TIMEOUT },
      popSilent: silent,
      popSessionsOpened: restarted.map((e) => ({ txHash: e.txHash, ledger: e.ledger })),
      final: { session: ps.session, signers: ps.signers, blamed: ps.blamed, c: toHex(proof.c), s: toHex(proof.s), r: toHex(proof.r), registryKeyEqualsK: true },
      secondsToFinishAfterTheWindow: finishSeconds,
      dkgTimeout: "not run on the testnet: DKG_STEP_WINDOW (86,400 s) is a constant of the contract",
      transactions: facts,
      totalSeconds: Math.round((Date.now() - t0) / 1000),
    });
  } finally {
    run.cleanup();
  }
});
