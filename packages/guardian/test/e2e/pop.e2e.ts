/**
 * The threshold proof of possession on the Stellar testnet, run by the
 * guardian command in three separate processes, each with its own
 * WARRANT_HOME, against a fresh auditor registry with the fix for
 * OpenZeppelin issue #983 (the wasm npm run demo:pop deploys):
 *
 *   three guardians create their identities (init); the operator creates its
 *   account, deploys the registry, a verifier and a v0.8.0 token, then runs
 *   npm run operator -- deploy --mode bound, which binds auditor id 0 to the
 *   new Warrant contract (bind_auditor); the three guardians then run the
 *   commands of the guides at the same time: guardians 1 and 2
 *   npm run guardian -- next --wait 15m (the guide for AI assistants), and
 *   guardian 3 the plain npm run guardian on a system in Portuguese (the
 *   step-by-step guide). They make the key (DKG) and, in the same runs, the
 *   threshold proof of possession; the registry takes K only with that proof.
 *
 * Run (about 3 minutes, testnet, fresh Friendbot accounts):
 *   node --import tsx --test packages/guardian/test/e2e/pop.e2e.ts
 * With WARRANT_WRITE_EVIDENCE=1 it writes the committed evidence,
 * contracts/warrant/evidence/testnet-pop-guardians.json and .log.
 * No secret is printed or written to the evidence.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { WarrantClient, boundAuditor, loadInstance, registryKey, type DeployedInstance } from "@warrant/chain";
import { bytesToBigInt, pointFromBytes, toHex, verifyKeyPossession } from "@warrant/core";

import { AUDITOR_ID, REGISTRY_983_SHA, ROOT, Run, deployStack } from "./pop-stack.js";

const popFiles = (home: string) => {
  const dir = join(home, "instances");
  return existsSync(dir) ? readdirSync(dir).flatMap((c) => readdirSync(join(dir, c)).filter((f) => f.startsWith("pop-"))) : [];
};

test("testnet: three guardian processes make the key and its threshold proof of possession for the #983 registry", { timeout: 30 * 60 * 1000 }, async () => {
  const run = new Run("pop");
  const t0 = Date.now();
  try {
    run.log(`# proof of possession by three guardian processes, run ${run.id}`);
    // 1. Identities, each guardian in its own process and home.
    const inits = await Promise.all([1, 2, 3].map((i) => run.run("guardian", `g${i}`, ["init", "--label", `pop guardian ${i}`])));
    for (const out of inits) assert.doesNotMatch(out, /\bS[A-Z2-7]{55}\b/, "init never prints a secret key");
    // 2. The operator: account, stack with the #983 registry, deploy in bound mode (binds auditor id 0).
    await run.run("operator", "operator", ["init"]);
    const kp = run.operatorKey();
    const stack = await deployStack(run, kp);
    const cards = [1, 2, 3].map((i) => join(run.home(`g${i}`), "card.txt"));
    const dep = await run.run("operator", "operator", ["deploy", "--yes", ...cards.flatMap((c) => ["--cards", c]), "--registry", stack.registry, "--auditor-id", String(AUDITOR_ID), "--token", stack.token, "--mode", "bound", "--out", run.instance]);
    assert.match(dep, /deployed C[A-Z2-7]{55} \(mode Bound\)/);
    assert.match(dep, /bind_auditor\(0, C[A-Z2-7]{55}, G[A-Z2-7]{55}\)/);
    const inst = loadInstance(run.instance) as DeployedInstance;
    assert.ok(inst.deployed);
    assert.equal(await boundAuditor(stack.registry, AUDITOR_ID), inst.contract, "the registry binds auditor id 0 to the new contract");
    const chain = new WarrantClient(inst.contract, inst.deployedLedger);
    assert.equal((await chain.config()).mode, "Bound");
    const before = await run.run("guardian", "g1", ["status"]);
    assert.match(before, /stage: +dkg/);

    // 3. The three guardians at the same time, with the commands of the guides.
    const tKey = Date.now();
    const procs = [
      run.start("guardian", "g1", ["next", "--wait", "15m"]),
      run.start("guardian", "g2", ["next", "--wait", "15m"]),
      run.start("guardian", "g3", [], { env: { WARRANT_LANG: "pt" } }),
    ];
    const outs = await Promise.all(procs.map((p) => p.done));
    const keySeconds = Math.round((Date.now() - tKey) / 1000);
    outs.forEach((o, i) => assert.equal(o.code, 0, `guardian ${i + 1}:\n${o.text}`));
    for (const o of outs) assert.doesNotMatch(o.text, /\bS[A-Z2-7]{55}\b/, "no secret key printed");
    assert.match(outs[0]!.text, /group key created/);
    assert.match(outs[1]!.text, /group key created/);
    assert.match(outs[2]!.text, /chave do grupo criada \(group key created\)/, "the phrase of the step-by-step guide");
    const said = outs.map((o) => o.text).join("\n");
    assert.equal((said.match(/round 1 \(session \d+\): nonce commitments posted|rodada 1 \(sessão \d+\): compromissos de nonce enviados/g) ?? []).length, 2, "two signers commit");
    assert.equal((said.match(/round 2 \(session \d+\): partial response posted|rodada 2 \(sessão \d+\): resposta parcial enviada/g) ?? []).length, 2, "two signers respond");

    // 4. What the chain says.
    const gk = (await chain.groupKey())!;
    assert.ok(gk.inRegistry, "K is in the registry");
    const reg = await registryKey(stack.registry, AUDITOR_ID);
    assert.equal(toHex(reg!), toHex(gk.key), "registry get_key(0) == K");
    const proof = (await chain.popProof(gk.epoch))!;
    const ps = (await chain.popState(gk.epoch))!;
    const offChain = verifyKeyPossession(stack.registry, AUDITOR_ID, pointFromBytes(gk.key), proof.c, bytesToBigInt(proof.s));
    assert.ok(offChain, "the registry's check, recomputed here, passes");
    for (const i of [1, 2, 3]) assert.deepEqual(popFiles(run.home(`g${i}`)), [], `guardian ${i} deleted its nonces`);
    const after = await run.run("guardian", "g1", ["status"]);
    assert.match(after, /stage: +done/);
    assert.match(after, /possession: +complete/);
    const op = await run.run("operator", "operator", ["status"]);
    assert.match(op, /bound to C[A-Z2-7]{55} \(this instance\)/);
    assert.match(op, /proof of possession: complete/);

    // 5. Evidence.
    const facts = await run.facts();
    const pop = facts.filter((f) => /Proof of possession|Prova de posse/.test(f.what));
    run.writeEvidence("testnet-pop-guardians", {
      run: run.id,
      network: "testnet",
      note: "node --import tsx --test packages/guardian/test/e2e/pop.e2e.ts. Fresh accounts (Friendbot). Each guardian ran the guardian command as its own process with its own WARRANT_HOME, all three at the same time on one machine (guardians 1 and 2: npm run guardian -- next --wait 15m; guardian 3: npm run guardian with WARRANT_LANG=pt). The operator deployed with npm run operator -- deploy --mode bound. No secret is recorded.",
      commit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim(),
      registry983: { contract: stack.registry, wasmSha256: REGISTRY_983_SHA, admin: kp.publicKey(), manager: kp.publicKey() },
      verifier: stack.verifier,
      token: stack.token,
      warrant: { contract: inst.contract, wasmSha256: inst.file.wasmSha256, mode: "Bound", deployTx: inst.file.deployTx, bindTx: inst.file.bindTx, auditorId: AUDITOR_ID },
      guardians: inst.guardians.map((g) => ({ index: g.index, address: g.address })),
      processes: run.procs,
      secondsFromStartToKeyInRegistry: keySeconds,
      groupKey: toHex(gk.key),
      pop: {
        session: ps.session,
        signers: ps.signers,
        blamed: ps.blamed,
        c: toHex(proof.c),
        s: toHex(proof.s),
        r: toHex(proof.r),
        registryKeyEqualsK: true,
        registryBindsTheContract: true,
        registryCheckRecomputedOffChain: offChain,
        transactions: pop.length,
      },
      transactions: facts,
      totalSeconds: Math.round((Date.now() - t0) / 1000),
    });
  } finally {
    run.cleanup();
  }
});
