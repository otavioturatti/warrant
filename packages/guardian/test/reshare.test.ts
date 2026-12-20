/**
 * Offline: a redistribution of the shares with the guardian command against
 * the in-memory contract. Guardian 1 proposes replacing guardian 3 by a new
 * guardian 4; guardian 2 approves; guardians 1 and 2 deal; the three new
 * guardians confirm; the key and the registry stay; a transfer made before
 * the change is opened by guardians 1 and 4 exactly as the SDK's
 * auditTransfer does with the whole key; guardian 3's old share is erased.
 * Also: a stalled redistribution is cancelled and the old shares still work,
 * the prompt, and the command line.
 */

import assert from "node:assert/strict";
import { existsSync, mkdtempSync as mkdtempSyncFs, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { ContractError, RESHARE_WINDOW, TESTNET, parseInstance, type DeployedInstance } from "@warrant/chain";
import { H, combineSubshares, dealReshare, instanceCtx, mul, networkId, pointFromBytes, pointToBytes, proofToBytes, proveNewShare, reshareCtx, toHex } from "@warrant/core";
import { auditTransfer } from "@warrant/confidential-token-sdk";

import { MemoryTransfers, MemoryWarrant, syntheticTransfer } from "../../chain/testing/memory.js";
import { createAuthority, openResult, openWarrant, registerAuthority, scopeFromTransfers } from "../../cli/src/authority-core.js";
import { reconstructSecretTestOnly } from "../../core/test/helpers.js";
import { parseArgs } from "../src/args.js";
import { CancelledJoinError, DepartedError, approveAndDeliver, approveReshare, consentReshare, dkgStep, guardianContext, proposeReshare, runNext, statusReport, type GuardianContext } from "../src/guardian.js";
import { initIdentity, type Identity } from "../src/identity.js";
import { exportBackup, importBackup } from "../src/keystore/backup.js";
import { render, type GuardianEvent } from "../src/messages.js";
import { loadShare, savePendingShare } from "../src/secrets.js";

const made: string[] = [];
const mkdtempSync = (prefix: string): string => {
  const d = mkdtempSyncFs(prefix);
  made.push(d);
  return d;
};
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
const fresh = () => join(mkdtempSync(join(tmpdir(), "warrant-reshare-")), "home");

function instanceFor(chain: MemoryWarrant, ids: Identity[], previous?: Identity[]): DeployedInstance {
  return parseInstance(
    {
      network: "testnet",
      contract: chain.contractId,
      registry: "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU",
      auditorId: 0,
      token: "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO",
      guardians: ids.map((id, i) => ({ index: i + 1, address: id.address, x25519: `x25519:${toHex(id.box.publicKey)}`, label: id.label })),
      // As update-guardians writes it while the file already lists a redistribution's new guardians.
      ...(previous ? { previousGuardians: previous.map((id, i) => ({ index: i + 1, address: id.address, x25519: `x25519:${toHex(id.box.publicKey)}`, label: id.label })) } : {}),
      labels: {},
      documents: {},
    },
    "memory",
  ) as DeployedInstance;
}

async function setup() {
  const homes = [fresh(), fresh(), fresh(), fresh()];
  const ids = (await Promise.all(homes.map((h, i) => initIdentity(h, { label: `g${i + 1}`, fund: async () => "funded" })))).map((r) => r.identity);
  const chain = new MemoryWarrant(ids.slice(0, 3).map((id) => ({ address: id.address, x25519: id.box.publicKey })));
  const transfers = new MemoryTransfers();
  const instance = instanceFor(chain, ids.slice(0, 3));
  const ctxs: GuardianContext[] = [];
  for (let i = 0; i < 3; i += 1) ctxs.push(await guardianContext({ home: homes[i]!, identity: ids[i]!, instance, chain, transfers }));
  for (let round = 0; round < 12; round += 1) {
    const outs = [];
    for (const c of ctxs) outs.push(await dkgStep(c));
    if (outs.every((o) => o.kind === "done")) break;
  }
  return { homes, ids, chain, transfers, instance, ctxs };
}

const collect = () => {
  const events: GuardianEvent[] = [];
  return { events, emit: (e: GuardianEvent) => events.push(e) };
};

test("offline: guardian 3 replaced by guardian 4, same key; the new set opens a transfer from before exactly as auditTransfer", async () => {
  const { homes, ids, chain, transfers, instance, ctxs } = await setup();
  const gk = (await chain.groupKey())!;
  const registryBefore = toHex(chain.registry.get(0)!);
  const oldShares = [1, 2, 3].map((i) => loadShare(homes[i - 1]!, chain.contractId)!.share);
  const k = reconstructSecretTestOnly(new Map([[1, oldShares[0]!], [2, oldShares[1]!]]));

  // A confidential transfer under K, before the change.
  const t = syntheticTransfer(pointFromBytes(gk.key), 77_000_000n);
  transfers.add(t);

  // Guardian 1 proposes; the operator writes the new guardians into the instance file.
  const cards = [ids[0]!, ids[1]!, ids[3]!].map((id) => ({ address: id.address, x25519: id.box.publicKey }));
  const p = collect();
  const id = await proposeReshare(ctxs[0]!, cards, p.emit);
  assert.equal(id, 1);
  assert.ok(p.events.some((e) => e.kind === "reshare-proposed" && e.id === 1));
  const updated = instanceFor(chain, [ids[0]!, ids[1]!, ids[3]!], ids.slice(0, 3));
  // Every guardian accepts either file while the redistribution is in progress.
  const g4 = await guardianContext({ home: homes[3]!, identity: ids[3]!, instance: updated, chain, transfers });
  assert.deepEqual(g4.joining, { id: 1, index: 3 });
  assert.equal(g4.index, 0);
  const g2 = await guardianContext({ home: homes[1]!, identity: ids[1]!, instance: updated, chain, transfers });

  // Guardian 2's next run asks for its decision; it approves and its share is dealt at once.
  const n2 = collect();
  await runNext(g2, { waitSeconds: 0, emit: n2.emit });
  assert.ok(n2.events.some((e) => e.kind === "needs-reshare-vote" && e.id === 1));
  const v2 = collect();
  await approveReshare(g2, 1, v2.emit);
  await runNext(g2, { waitSeconds: 0, emit: v2.emit });
  assert.ok(v2.events.some((e) => e.kind === "reshare-acted" && e.step === "deal"));
  // One dealing is not enough for a new guardian: it waits.
  const w4 = collect();
  await runNext(g4, { waitSeconds: 0, emit: w4.emit });
  assert.ok(w4.events.some((e) => e.kind === "reshare-waiting" && e.step === "deal"), JSON.stringify(w4.events));

  // Guardian 1 deals, then (a new guardian too) confirms over D = {1, 2}.
  const n1 = collect();
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: n1.emit });
  assert.deepEqual(n1.events.filter((e) => e.kind === "reshare-acted").map((e) => (e as { step: string }).step), ["deal", "confirm"]);
  assert.deepEqual((await chain.activeReshare())!.dealers, [1, 2]);
  // The old share is kept until the redistribution completes.
  assert.equal(loadShare(homes[0]!, chain.contractId)!.share, oldShares[0]);
  assert.ok(existsSync(join(homes[0]!, "instances", chain.contractId, "reshare1.json")));

  // Guardian 4 confirms; guardian 2 confirms third: the next generation starts.
  await runNext(g4, { waitSeconds: 0, emit: w4.emit });
  const joinedAt = w4.events.length;
  assert.equal(await chain.generation(), 1);
  const done2 = collect();
  await runNext(g2, { waitSeconds: 0, emit: done2.emit });
  assert.equal(await chain.generation(), 2);
  assert.ok(done2.events.some((e) => e.kind === "reshare-done" && e.generation === 2 && !e.left));
  assert.match(render("en", done2.events.find((e) => e.kind === "reshare-done")!), /^guardians replaced, same key: generation 2; you are guardian 2/);
  assert.match(render("pt", done2.events.find((e) => e.kind === "reshare-done")!), /^guardiões trocados, mesma chave \(guardians replaced, same key\)/);

  // Same key, same registry key; new K_i.
  const after = (await chain.groupKey())!;
  assert.equal(toHex(after.key), toHex(gk.key));
  assert.equal(toHex(chain.registry.get(0)!), registryBefore);
  for (let i = 0; i < 3; i += 1) assert.notEqual(toHex(after.verification[i]!), toHex(gk.verification[i]!));

  // Each remaining guardian adopts its new share on its next run; the old share is gone.
  const c1 = await guardianContext({ home: homes[0]!, identity: ids[0]!, instance: updated, chain, transfers });
  const c4 = await guardianContext({ home: homes[3]!, identity: ids[3]!, instance: updated, chain, transfers });
  assert.equal(c4.index, 3);
  // Guardian 4 had no old share: it is told it joined.
  await runNext(c4, { waitSeconds: 0, emit: w4.emit });
  const joined = w4.events.slice(joinedAt).find((e) => e.kind === "reshare-done")!;
  assert.match(render("en", joined), /^guardians replaced, same key: generation 2; you joined as guardian 3, with your own share of the same key\.$/);
  assert.match(render("pt", joined), /você entrou como guardião 3/);
  assert.equal(c4.joining, null);
  const shares = new Map<number, bigint>();
  for (const [i, h] of [[1, homes[0]!], [2, homes[1]!], [3, homes[3]!]] as const) {
    const s = loadShare(h, chain.contractId)!;
    assert.equal(s.generation, 2);
    assert.equal(s.index, i);
    assert.equal(toHex(pointToBytes(mul(s.share, H))), toHex(after.verification[i - 1]!), `new share ${i} matches K'_${i}`);
    assert.ok(!readdirSync(join(h, "instances", chain.contractId)).some((f) => f.startsWith("reshare")), "the pending file is gone");
    shares.set(i, s.share);
  }
  assert.notEqual(shares.get(1), oldShares[0]);
  assert.equal((await statusReport(c1)).shareMatches, true);
  // Any two new shares still interpolate to the same k.
  assert.equal(reconstructSecretTestOnly(new Map([[1, shares.get(1)!], [3, shares.get(3)!]])), k);

  // Guardian 3 left: its next run erases its old share and says so.
  await assert.rejects(guardianContext({ home: homes[2]!, identity: ids[2]!, instance: updated, chain, transfers }), (err: unknown) => err instanceof DepartedError && err.erased);
  assert.equal(loadShare(homes[2]!, chain.contractId), null);

  // A warrant on the transfer from before, approved and delivered by guardians 1 and 4.
  const auth = createAuthority(fresh(), "Example Court, testnet fiction");
  updated.labels[auth.address] = auth.label;
  await registerAuthority(chain, auth);
  const items = await scopeFromTransfers(transfers, [{ txHash: t.event.txHash }]);
  const w = await openWarrant(chain, auth, { items, legalText: "order after the change", noticeIn: 240, expiresIn: 200 });
  updated.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;
  await approveAndDeliver(c1, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  await approveAndDeliver(c4, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  await runNext(c1, { waitSeconds: 0, emit: () => {} });
  assert.deepEqual((await chain.status(w.id)).delivered.sort(), [1, 3]);
  const res = await openResult(chain, auth, transfers, w.id);
  const opened = res.events[0]!;
  assert.ok(opened.cTransferOk && opened.channelsAgree);
  assert.deepEqual(opened.used, [1, 3]);
  const sdk = auditTransfer(k, t.transfer);
  assert.deepEqual({ amount: opened.amount, senderBalance: opened.senderBalance, senderBlinding: opened.senderBlinding, rTransfer: opened.rTransfer, channelsAgree: opened.channelsAgree }, sdk);
  assert.equal(opened.amount, 77_000_000n);
});

// R3b (Dec 20): the honest end of a departure through reshareStep. Guardian 3's `next --wait` was already running,
// its context built during the redistribution on the file update-guardians wrote (previousGuardians): when the
// redistribution completes, the same run erases its old share.
test("offline: a guardian 3 whose run was waiting when the redistribution completed erases its old share in that run, the instance file confirming it", async () => {
  const { homes, ids, chain, transfers, ctxs } = await setup();
  const cards = [ids[0]!, ids[1]!, ids[3]!].map((id) => ({ address: id.address, x25519: id.box.publicKey }));
  await proposeReshare(ctxs[0]!, cards, () => {});
  const updated = instanceFor(chain, [ids[0]!, ids[1]!, ids[3]!], ids.slice(0, 3));
  const c3 = await guardianContext({ home: homes[2]!, identity: ids[2]!, instance: updated, chain, transfers });
  assert.equal(c3.index, 3);
  const c2 = await guardianContext({ home: homes[1]!, identity: ids[1]!, instance: updated, chain, transfers });
  await approveReshare(c2, 1, () => {});
  // Two approvals put it in Dealing: guardian 3 agrees with `reshare 1` in this phase, as the guides say.
  await consentReshare(c3, 1, () => {});
  // Guardian 3's run deals and waits for the confirmations; while it sleeps, the others complete the redistribution.
  let completedWhileWaiting = false;
  const others = async () => {
    // Each run of theirs is a process of its own, with its own context.
    for (let round = 0; round < 4 && (await chain.generation()) === 1; round += 1) {
      for (const g of [0, 1, 3]) {
        if ((await chain.generation()) !== 1) break;
        await runNext(await guardianContext({ home: homes[g]!, identity: ids[g]!, instance: updated, chain, transfers }), { waitSeconds: 0, emit: () => {} });
      }
    }
    assert.equal(await chain.generation(), 2);
    assert.ok(loadShare(homes[2]!, chain.contractId), "guardian 3's old share is there before its run goes on");
    completedWhileWaiting = true;
  };
  const n3 = collect();
  await runNext(c3, { waitSeconds: 600, emit: n3.emit, sleep: async () => (completedWhileWaiting ? undefined : others()) });
  assert.ok(completedWhileWaiting, JSON.stringify(n3.events));
  assert.ok(n3.events.some((e) => e.kind === "reshare-acted" && e.step === "deal"), JSON.stringify(n3.events));
  assert.ok(n3.events.some((e) => e.kind === "reshare-done" && e.left), JSON.stringify(n3.events));
  assert.equal(loadShare(homes[2]!, chain.contractId), null);
  assert.equal(c3.index, 0);
});

test("offline: a redistribution nobody approves is cancelled after a day; the old shares keep working", async () => {
  const { homes, ids, chain, transfers, instance, ctxs } = await setup();
  const cards = [ids[0]!, ids[1]!, ids[3]!].map((id) => ({ address: id.address, x25519: id.box.publicKey }));
  await proposeReshare(ctxs[0]!, cards, () => {});
  const wait = collect();
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: wait.emit });
  assert.ok(wait.events.some((e) => e.kind === "reshare-waiting" && e.step === "vote"));
  chain.clock += RESHARE_WINDOW + 1;
  const late = collect();
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: late.emit });
  assert.ok(late.events.some((e) => e.kind === "reshare-acted" && e.step === "timeout"));
  assert.equal(await chain.activeReshare(), null);
  assert.equal(await chain.generation(), 1);
  const gk = (await chain.groupKey())!;
  for (let i = 0; i < 3; i += 1) assert.equal(toHex(pointToBytes(mul(loadShare(homes[i]!, chain.contractId)!.share, H))), toHex(gk.verification[i]!));
  // A guardian 4 that never joined is told the redistribution that named it was cancelled.
  await assert.rejects(guardianContext({ home: homes[3]!, identity: ids[3]!, instance, chain, transfers }), (err: unknown) => err instanceof CancelledJoinError && err.reshare === 1 && !err.erased);
  assert.match(render("pt", { kind: "departed-done" }), /não há mais nada para você fazer/);
});

test("offline: the in-memory contract refuses what the contract refuses, with the same codes", async () => {
  const { homes, ids, chain, transfers, ctxs } = await setup();
  const code = (n: number) => (err: unknown) => err instanceof ContractError && err.code === n;
  const kp = (i: number) => ids[i - 1]!.keypair;
  const cards = [ids[0]!, ids[1]!, ids[3]!].map((id) => ({ address: id.address, x25519: id.box.publicKey }));
  const boxes = [1, 2, 3].map((to) => ({ to, ciphertext: new Uint8Array(80).fill(to) }));

  // An approved warrant with a delivery due blocks a redistribution (WarrantsPending); an undecided one does not.
  const gk = (await chain.groupKey())!;
  const t = syntheticTransfer(pointFromBytes(gk.key), 5_000_000n);
  transfers.add(t);
  const auth = createAuthority(fresh(), "Example Court, testnet fiction");
  await registerAuthority(chain, auth);
  await chain.approveAuthority(kp(1), auth.address);
  await chain.approveAuthority(kp(2), auth.address);
  const items = await scopeFromTransfers(transfers, [{ txHash: t.event.txHash }]);
  const w = await openWarrant(chain, auth, { items, legalText: "pending", noticeIn: 240, expiresIn: 200 });
  const undecided = await openWarrant(chain, auth, { items, legalText: "undecided", noticeIn: 2400, expiresIn: 2000 });
  const during = await openWarrant(chain, auth, { items, legalText: "approved while the proposal waits", noticeIn: 600, expiresIn: 500 });
  await chain.approve(kp(3), undecided.id);
  await chain.approve(kp(1), w.id);
  await chain.approve(kp(2), w.id);
  await assert.rejects(chain.proposeReshare(kp(1), cards), code(65));
  chain.clock += 201; // approved but past its expiry: no delivery can come, no longer pending

  await chain.proposeReshare(kp(1), cards);
  await assert.rejects(chain.proposeReshare(kp(2), cards), code(64)); // ReshareActive
  // One approval holds nothing: warrants are approved as usual; the second approval waits for their deliveries.
  await chain.approve(kp(1), during.id);
  await chain.approve(kp(3), during.id);
  // Held (WarrantsPending): not counted, and the proposal records it (verification of Dec 20, N2).
  assert.equal((await chain.voteReshare(kp(2), 1, cards)).recorded, false);
  assert.equal((await chain.reshareState(1))!.held, true);
  chain.clock += 301; // past its expiry: no delivery can come any more
  await assert.rejects(chain.reshareTimeout(kp(1), 1), code(71)); // ReshareWindowOpen
  const share = (i: number) => loadShare(homes[i - 1]!, chain.contractId)!.share;
  const d1 = dealReshare(1, share(1));
  await assert.rejects(chain.postReshareDealing(kp(1), 1, pointToBytes(d1.b0), pointToBytes(d1.b1), boxes), code(73)); // ReshareNotApproved
  await chain.voteReshare(kp(2), 1, cards);
  await assert.rejects(chain.approve(kp(1), undecided.id), code(64)); // approved: no warrant vote while it runs
  // b0 must be the dealer's own K_j: guardian 1 dealing guardian 2's K_2 is refused (BadDealing).
  await assert.rejects(chain.postReshareDealing(kp(1), 1, gk.verification[1]!, pointToBytes(d1.b1), boxes), code(68));
  await chain.postReshareDealing(kp(1), 1, pointToBytes(d1.b0), pointToBytes(d1.b1), boxes);
  const d2 = dealReshare(2, share(2));
  await chain.postReshareDealing(kp(2), 1, pointToBytes(d2.b0), pointToBytes(d2.b1), boxes);
  const d3 = dealReshare(3, share(3));
  await chain.postReshareDealing(kp(3), 1, pointToBytes(d3.b0), pointToBytes(d3.b1), boxes);
  // Each new guardian proves possession of k'_i over D = {1, 2}.
  const instanceBytes = instanceCtx(networkId(TESTNET.passphrase), chain.contractId);
  const newShare = (i: number) => combineSubshares(i, [d1, d2], new Map([[1, d1.subshares.get(i)!], [2, d2.subshares.get(i)!]]));
  const pok = (i: number, address: string, share = newShare(i)) => proofToBytes(proveNewShare(share, reshareCtx(instanceBytes, 1, 2, i, address)));
  const none = new Uint8Array(48);
  await assert.rejects(chain.confirmReshare(kp(3), 1, [1, 2], none), code(70)); // NotNewGuardian: guardian 3 leaves
  await assert.rejects(chain.confirmReshare(kp(1), 1, [1], none), code(69)); // one dealer is not enough
  await assert.rejects(chain.confirmReshare(kp(1), 1, [1, 2], none), code(11)); // BadProof: no proof of possession
  await assert.rejects(chain.confirmReshare(kp(1), 1, [1, 2], pok(1, ids[0]!.address, share(1))), code(11)); // the old share
  await assert.rejects(chain.confirmReshare(kp(1), 1, [1, 2], pok(2, ids[1]!.address)), code(11)); // another guardian's proof
  await chain.confirmReshare(kp(1), 1, [1, 2], pok(1, ids[0]!.address));
  assert.equal(toHex((await chain.activeReshare())!.verification[2]!), toHex(pointToBytes(mul(newShare(3), H))));
  await assert.rejects(chain.confirmReshare(ids[3]!.keypair, 1, [1, 2, 3], none), code(69)); // BadDealerSet: D is fixed by the first confirmation
  await chain.confirmReshare(ids[3]!.keypair, 1, [1, 2], pok(3, ids[3]!.address));
  await chain.confirmReshare(kp(2), 1, [1, 2], pok(2, ids[1]!.address));
  assert.equal(await chain.generation(), 2);
  assert.equal(toHex((await chain.groupKey())!.key), toHex(gk.key));
  assert.equal(await chain.departedAt(ids[2]!.address), chain.clock);
  assert.equal(await chain.departedAt(ids[0]!.address), null);
  await assert.rejects(chain.reshareTimeout(kp(1), 1), code(67)); // ReshareClosed
  await assert.rejects(chain.voteReshare(kp(1), 2, cards), code(66)); // UnknownReshare
  // The undecided warrant of generation 1 is not decided by the new set (EarlierGeneration).
  await assert.rejects(chain.approve(ids[3]!.keypair, undecided.id), code(74));
  await assert.rejects(chain.reject(kp(1), undecided.id), code(74));
  assert.equal(await chain.generationInfo(3), null);
  assert.deepEqual((await chain.generationInfo(1))!.guardians.map((g) => g.address), ids.slice(0, 3).map((id) => id.address));
  // A proposal nobody seconds keeps its proposer out for RESHARE_COOLDOWN (ReshareCooldown); the others may propose.
  await chain.proposeReshare(kp(1), cards);
  chain.clock += RESHARE_WINDOW + 1;
  await chain.reshareTimeout(kp(2), 2);
  await assert.rejects(chain.proposeReshare(kp(1), cards), code(75));
  assert.equal((await chain.proposeReshare(kp(2), cards)).id, 3);
});

test("the prompt and the command line of a redistribution", () => {
  assert.equal(render("en", { kind: "ask-reshare", id: 1 }), "Approve replacing the guardians? (y/n)");
  assert.equal(render("pt", { kind: "ask-reshare", id: 1 }), "Aprovar a troca dos guardiões? (s/n)");
  assert.deepEqual(parseArgs(["reshare", "--cards", "a.txt", "--cards", "b.txt", "--cards=c.txt"]), { command: "reshare", cards: ["a.txt", "b.txt", "c.txt"] });
  assert.deepEqual(parseArgs(["reshare", "2"]), { command: "reshare", id: 2 });
  assert.throws(() => parseArgs(["reshare", "--cards", "a.txt"]), /reshare needs three guardian cards/);
  assert.throws(() => parseArgs(["reshare"]), /reshare needs three guardian cards/);
  assert.throws(() => parseArgs(["reshare", "--fast"]), /unknown option --fast/);
});

const pendingFiles = (homes: string[], contract: string) =>
  homes.flatMap((h) => (existsSync(join(h, "instances", contract)) ? readdirSync(join(h, "instances", contract)).filter((f) => f.startsWith("reshare")).map((f) => `${h}:${f}`) : []));

test("offline: a redistribution cancelled after two confirmations leaves no new share on any computer, and the updated instance file still works", async () => {
  const { homes, ids, chain, transfers, ctxs } = await setup();
  const contract = chain.contractId;
  const gk = (await chain.groupKey())!;
  const cards = [ids[0]!, ids[1]!, ids[3]!].map((id) => ({ address: id.address, x25519: id.box.publicKey }));
  await proposeReshare(ctxs[0]!, cards, () => {});
  // The operator wrote the new guardians into the instance file right after the proposal.
  const updated = instanceFor(chain, [ids[0]!, ids[1]!, ids[3]!], ids.slice(0, 3));
  const ctx = (i: number) => guardianContext({ home: homes[i]!, identity: ids[i]!, instance: updated, chain, transfers });
  const g2 = await ctx(1);
  await approveReshare(g2, 1, () => {});
  await runNext(g2, { waitSeconds: 0, emit: () => {} });
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: () => {} });
  await runNext(await ctx(3), { waitSeconds: 0, emit: () => {} });
  // Guardians 1 and 4 confirmed and hold new shares on the new line; guardian 2 never confirms.
  assert.deepEqual((await chain.activeReshare())!.confirmed.sort(), [1, 3]);
  assert.equal(pendingFiles(homes, contract).length, 2);
  chain.clock += RESHARE_WINDOW + 1;
  // Guardian 1's next run cancels it and erases its new share; the instance file naming the new set does not stop it.
  const c1 = await ctx(0);
  assert.deepEqual(c1.staleInstance, null);
  const n1 = collect();
  await runNext(c1, { waitSeconds: 0, emit: n1.emit });
  assert.ok(n1.events.some((e) => e.kind === "reshare-acted" && e.step === "timeout"));
  const again = await ctx(0);
  assert.equal(again.staleInstance?.reshare, 1);
  assert.equal(again.index, 1);
  assert.equal((await ctx(1)).index, 2);
  assert.equal((await ctx(2)).index, 3);
  // Guardian 4 is told the redistribution that would have made it a guardian was cancelled; its new share is erased.
  await assert.rejects(ctx(3), (err: unknown) => err instanceof CancelledJoinError && err.reshare === 1 && err.erased);
  assert.deepEqual(pendingFiles(homes, contract), []);
  assert.equal(loadShare(homes[3]!, contract), null);
  for (let i = 0; i < 3; i += 1) assert.equal(toHex(pointToBytes(mul(loadShare(homes[i]!, contract)!.share, H))), toHex(gk.verification[i]!));
});

test("offline: a guardian that lost its share, named again with its own card, gets a new share", async () => {
  const { homes, ids, chain, transfers, instance, ctxs } = await setup();
  const contract = chain.contractId;
  rmSync(join(homes[2]!, "instances", contract, "share.json"));
  const cards = ids.slice(0, 3).map((id) => ({ address: id.address, x25519: id.box.publicKey }));
  await proposeReshare(ctxs[0]!, cards, () => {});
  await approveReshare(ctxs[1]!, 1, () => {});
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: () => {} });
  await runNext(ctxs[1]!, { waitSeconds: 0, emit: () => {} });
  const c3 = await guardianContext({ home: homes[2]!, identity: ids[2]!, instance, chain, transfers });
  const n3 = collect();
  await runNext(c3, { waitSeconds: 0, emit: n3.emit });
  assert.ok(n3.events.some((e) => e.kind === "reshare-no-share" && e.id === 1 && e.joining), JSON.stringify(n3.events));
  assert.ok(n3.events.some((e) => e.kind === "reshare-acted" && e.step === "confirm"), JSON.stringify(n3.events));
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: () => {} });
  assert.equal(await chain.generation(), 2);
  // Its next run adopts the new share.
  await guardianContext({ home: homes[2]!, identity: ids[2]!, instance, chain, transfers });
  const s3 = loadShare(homes[2]!, contract)!;
  assert.equal(toHex(pointToBytes(mul(s3.share, H))), toHex((await chain.groupKey())!.verification[2]!));
});

test("offline: a guardian that restored a backup from before a redistribution gets a new share; the old file is kept, never dealt, and goes once the new share is on chain", async () => {
  const { homes, ids, chain, transfers, instance, ctxs } = await setup();
  const contract = chain.contractId;
  const ctx = (i: number) => guardianContext({ home: homes[i]!, identity: ids[i]!, instance, chain, transfers });
  const PASS = "the passphrase of guardian 3's backup";
  const backup = join(mkdtempSync(join(tmpdir(), "warrant-backup-")), "g3.json");
  exportBackup(homes[2]!, backup, PASS, { N: 1024, r: 8, p: 1 });
  // A refresh to generation 2: every share changes.
  const cards = ids.slice(0, 3).map((id) => ({ address: id.address, x25519: id.box.publicKey }));
  await proposeReshare(ctxs[0]!, cards, () => {});
  await approveReshare(ctxs[1]!, 1, () => {});
  for (const c of [ctxs[0]!, ctxs[1]!, ctxs[2]!, ctxs[0]!]) await runNext(c, { waitSeconds: 0, emit: () => {} });
  assert.equal(await chain.generation(), 2);
  for (let i = 0; i < 3; i += 1) await ctx(i);
  // Guardian 3 loses its share and restores the backup made before: a share of generation 1.
  const dirOf = join(homes[2]!, "instances", contract);
  rmSync(join(dirOf, "share.json"));
  importBackup(homes[2]!, backup, PASS);
  const restored = readFileSync(join(dirOf, "share.json"), "utf8");
  assert.equal(loadShare(homes[2]!, contract)!.generation, 1);
  // Outside a redistribution its command refuses as before, and names the way back; the file stays as it is.
  await assert.rejects(async () => runNext(await ctx(2), { waitSeconds: 0, emit: () => {} }), /^Error: your stored share does not match K_i on chain\. .*"Lose one share".*Tell the operator of the instance\.$/);
  assert.equal(readFileSync(join(dirOf, "share.json"), "utf8"), restored);
  // Guardians 1 and 2 name it again with its card: its command keeps the old file aside, deals nothing and confirms.
  const [c1, c2] = [await ctx(0), await ctx(1)];
  await proposeReshare(c1, cards, () => {});
  await approveReshare(c2, 2, () => {});
  await runNext(c1, { waitSeconds: 0, emit: () => {} });
  await runNext(c2, { waitSeconds: 0, emit: () => {} });
  const n3 = collect();
  await runNext(await ctx(2), { waitSeconds: 0, emit: n3.emit });
  const aside = n3.events.find((e) => e.kind === "share-set-aside");
  assert.ok(aside, JSON.stringify(n3.events));
  assert.match(render("en", aside), /^redistribution 2: the share on this computer does not match your K_3 on chain .*kept, unchanged, as share-unmatched\.json/);
  assert.match(render("pt", aside), /share-unmatched\.json/);
  assert.ok(n3.events.some((e) => e.kind === "reshare-acted" && e.step === "confirm"), JSON.stringify(n3.events));
  assert.equal(await chain.reshareDealing(2, 3), null);
  assert.equal(existsSync(join(dirOf, "share.json")), false);
  assert.equal(readFileSync(join(dirOf, "share-unmatched.json"), "utf8"), restored);
  // A second run in the meantime changes nothing.
  await runNext(await ctx(2), { waitSeconds: 0, emit: () => {} });
  assert.equal(readFileSync(join(dirOf, "share-unmatched.json"), "utf8"), restored);
  // The third confirmation starts generation 3; guardian 3 adopts its new share, and only then is the old file erased.
  await runNext(c1, { waitSeconds: 0, emit: () => {} });
  assert.equal(await chain.generation(), 3);
  await ctx(2);
  assert.equal(toHex(pointToBytes(mul(loadShare(homes[2]!, contract)!.share, H))), toHex((await chain.groupKey())!.verification[2]!));
  assert.equal(existsSync(join(dirOf, "share-unmatched.json")), false);
});

test("offline: a guardian that left still publishes the trail of its generation's warrants, and only then has nothing more to do", async () => {
  const { homes, ids, chain, transfers, instance, ctxs } = await setup();
  const gk = (await chain.groupKey())!;
  const t = syntheticTransfer(pointFromBytes(gk.key), 9_000_000n);
  transfers.add(t);
  const auth = createAuthority(fresh(), "Example Court, testnet fiction");
  instance.labels[auth.address] = auth.label;
  await registerAuthority(chain, auth);
  const items = await scopeFromTransfers(transfers, [{ txHash: t.event.txHash }]);
  const w = await openWarrant(chain, auth, { items, legalText: "order before the change", noticeIn: 40_000, expiresIn: 200 });
  instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;
  await approveAndDeliver(ctxs[0]!, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  await approveAndDeliver(ctxs[2]!, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: () => {} });
  assert.deepEqual((await chain.status(w.id)).delivered.sort(), [1, 3]);
  // Guardian 3 is replaced by guardian 4.
  const cards = [ids[0]!, ids[1]!, ids[3]!].map((id) => ({ address: id.address, x25519: id.box.publicKey }));
  await proposeReshare(ctxs[0]!, cards, () => {});
  await approveReshare(ctxs[1]!, 1, () => {});
  await runNext(ctxs[1]!, { waitSeconds: 0, emit: () => {} });
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: () => {} });
  const g4 = await guardianContext({ home: homes[3]!, identity: ids[3]!, instance, chain, transfers });
  await runNext(g4, { waitSeconds: 0, emit: () => {} });
  await runNext(ctxs[1]!, { waitSeconds: 0, emit: () => {} });
  assert.equal(await chain.generation(), 2);
  // The operator publishes the instance file of generation 2, with the guardians before it in previousGuardians:
  // only then does guardian 3's command take the network's word that it left (verification of Dec 20, R3).
  await assert.rejects(guardianContext({ home: homes[2]!, identity: ids[2]!, instance, chain, transfers, allowDeparted: true }), /still lists you as guardian 3: nothing was erased/);
  assert.ok(loadShare(homes[2]!, chain.contractId));
  const updated = { ...instanceFor(chain, [ids[0]!, ids[1]!, ids[3]!], ids.slice(0, 3)), labels: instance.labels, sealedDocuments: instance.sealedDocuments };
  // Before the notice date: the share is erased, and the trail of warrant 1 is still guardian 3's to publish.
  const left = await guardianContext({ home: homes[2]!, identity: ids[2]!, instance: updated, chain, transfers, allowDeparted: true });
  assert.ok(left.departed && left.departed.erased);
  assert.equal(loadShare(homes[2]!, chain.contractId), null);
  const before = collect();
  // Exit code 3 (nothing more to do) only once no trail is left: a scheduler that stops on 3 keeps running it until then.
  assert.equal(await runNext(left, { waitSeconds: 0, emit: before.emit }), "done");
  assert.ok(before.events.some((e) => e.kind === "publish-later" && e.id === w.id), JSON.stringify(before.events));
  assert.ok(!before.events.some((e) => e.kind === "departed-done"));
  // At the notice date its command reveals the scope and publishes both bundles; then nothing is left for it.
  chain.clock = (await chain.warrant(w.id))!.noticeAt;
  const at = collect();
  assert.equal(await runNext(left, { waitSeconds: 0, emit: at.emit }), "nothing-left");
  assert.ok(at.events.some((e) => e.kind === "revealed" && e.id === w.id), JSON.stringify(at.events));
  assert.equal((await chain.status(w.id)).state, "Published");
  assert.ok(at.events.some((e) => e.kind === "departed-done"));
  assert.match(render("en", { kind: "departed-done" }), /nothing more for you to do on this instance/);
  // Commands that need a current guardian still refuse it.
  await assert.rejects(guardianContext({ home: homes[2]!, identity: ids[2]!, instance: updated, chain, transfers }), (err: unknown) => err instanceof DepartedError);
});

test("offline: a redistribution that completes between two reads of a joining guardian's run: its share is adopted in that same run (testnet, Dec 20)", async () => {
  const { homes, ids, chain, transfers, ctxs } = await setup();
  const contract = chain.contractId;
  const cards = [ids[0]!, ids[1]!, ids[3]!].map((id) => ({ address: id.address, x25519: id.box.publicKey }));
  await proposeReshare(ctxs[0]!, cards, () => {});
  const updated = instanceFor(chain, [ids[0]!, ids[1]!, ids[3]!], ids.slice(0, 3));
  const g4 = await guardianContext({ home: homes[3]!, identity: ids[3]!, instance: updated, chain, transfers });
  const g2 = await guardianContext({ home: homes[1]!, identity: ids[1]!, instance: updated, chain, transfers });
  await approveReshare(g2, 1, () => {});
  await runNext(g2, { waitSeconds: 0, emit: () => {} });
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: () => {} });
  await runNext(g4, { waitSeconds: 0, emit: () => {} });
  assert.equal(await chain.generation(), 1);
  // Guardian 2 confirms last while guardian 4's run is between its reads of the chain: each read is an RPC call of
  // its own, at its own ledger. On the testnet guardian 4 then ended its run without its new share.
  const real = chain.activeReshare.bind(chain);
  chain.activeReshare = async () => {
    chain.activeReshare = real;
    await runNext(g2, { waitSeconds: 0, emit: () => {} });
    return real();
  };
  const w4 = collect();
  await runNext(g4, { waitSeconds: 0, emit: w4.emit });
  chain.activeReshare = real;
  assert.equal(await chain.generation(), 2);
  const s = loadShare(homes[3]!, contract);
  assert.ok(s !== null && s.generation === 2 && s.index === 3, "guardian 4 holds its share of generation 2");
  assert.ok(w4.events.some((e) => e.kind === "reshare-done" && e.generation === 2 && !e.left), JSON.stringify(w4.events));
  assert.ok(!existsSync(join(homes[3]!, "instances", contract, "reshare1.json")), "the pending file is gone");
});

test("offline: a crash before a confirmation lands, or after the new share is adopted, leaves nothing behind", async () => {
  const { homes, ids, chain, transfers, instance, ctxs } = await setup();
  const contract = chain.contractId;
  const cards = ids.slice(0, 3).map((id) => ({ address: id.address, x25519: id.box.publicKey }));
  await proposeReshare(ctxs[0]!, cards, () => {});
  await approveReshare(ctxs[1]!, 1, () => {});
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: () => {} });
  await runNext(ctxs[1]!, { waitSeconds: 0, emit: () => {} });
  // Guardian 3 deals, computes its new share and saves it, and the confirmation never lands.
  const real = chain.confirmReshare.bind(chain);
  chain.confirmReshare = async () => {
    throw new Error("connection lost");
  };
  const crash = collect();
  await runNext(ctxs[2]!, { waitSeconds: 0, emit: crash.emit });
  chain.confirmReshare = real;
  assert.ok(crash.events.some((e) => e.kind === "reshare-error" && /connection lost/.test(e.message)), JSON.stringify(crash.events));
  assert.ok(existsSync(join(homes[2]!, "instances", contract, "reshare1.json")));
  // The next run computes the same share again and confirms; guardian 1 confirms third.
  await runNext(ctxs[2]!, { waitSeconds: 0, emit: () => {} });
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: () => {} });
  assert.equal(await chain.generation(), 2);
  for (let i = 0; i < 3; i += 1) await guardianContext({ home: homes[i]!, identity: ids[i]!, instance, chain, transfers });
  // A crash between writing share.json and erasing reshare1.json: the next run erases it.
  savePendingShare(homes[0]!, contract, { reshare: 1, generation: 2, index: 1, share: loadShare(homes[0]!, contract)!.share });
  await guardianContext({ home: homes[0]!, identity: ids[0]!, instance, chain, transfers });
  assert.deepEqual(pendingFiles(homes, contract), []);
  const gk = (await chain.groupKey())!;
  for (let i = 0; i < 3; i += 1) assert.equal(toHex(pointToBytes(mul(loadShare(homes[i]!, contract)!.share, H))), toHex(gk.verification[i]!));
});

test("offline: a refresh that changes the guardians' order; a warrant from before and one after both open", async () => {
  const { homes, ids, chain, transfers, instance, ctxs } = await setup();
  const gk = (await chain.groupKey())!;
  const t = syntheticTransfer(pointFromBytes(gk.key), 12_000_000n);
  transfers.add(t);
  const auth = createAuthority(fresh(), "Example Court, testnet fiction");
  instance.labels[auth.address] = auth.label;
  await registerAuthority(chain, auth);
  const items = await scopeFromTransfers(transfers, [{ txHash: t.event.txHash }]);
  const before = await openWarrant(chain, auth, { items, legalText: "order before the refresh", noticeIn: 40_000, expiresIn: 200 });
  instance.sealedDocuments[toHex(before.legalHash)] = before.legalDocument;
  await approveAndDeliver(ctxs[0]!, before.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  await approveAndDeliver(ctxs[1]!, before.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: () => {} });
  assert.deepEqual((await chain.status(before.id)).delivered.sort(), [1, 2]);
  // The same three guardians in another order: guardian 3 becomes 1, guardian 1 becomes 2, guardian 2 becomes 3.
  const order = [ids[2]!, ids[0]!, ids[1]!];
  const reordered = instanceFor(chain, order);
  await proposeReshare(ctxs[0]!, order.map((id) => ({ address: id.address, x25519: id.box.publicKey })), () => {});
  await approveReshare(ctxs[1]!, 1, () => {});
  for (const c of [ctxs[0]!, ctxs[1]!, ctxs[2]!, ctxs[0]!]) await runNext(c, { waitSeconds: 0, emit: () => {} });
  assert.equal(await chain.generation(), 2);
  const now = await Promise.all([0, 1, 2].map((i) => guardianContext({ home: homes[i]!, identity: ids[i]!, instance: reordered, chain, transfers })));
  assert.deepEqual(now.map((c) => c.index), [2, 3, 1]);
  // A warrant of generation 2, delivered by guardians 1 and 3 of the old order (indices 2 and 1 now).
  reordered.labels[auth.address] = auth.label;
  const after = await openWarrant(chain, auth, { items, legalText: "order after the refresh", noticeIn: 240, expiresIn: 200 });
  reordered.sealedDocuments[toHex(after.legalHash)] = after.legalDocument;
  await approveAndDeliver(now[0]!, after.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  await approveAndDeliver(now[2]!, after.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  await runNext(now[0]!, { waitSeconds: 0, emit: () => {} });
  assert.deepEqual((await chain.status(after.id)).delivered.sort(), [1, 2]);
  for (const w of [before, after]) {
    const res = await openResult(chain, auth, transfers, w.id);
    assert.ok(res.events[0]!.cTransferOk && res.events[0]!.channelsAgree, `warrant ${w.id} opens`);
    assert.equal(res.events[0]!.amount, 12_000_000n);
  }
  // At its notice date the warrant from before is published with the old indices.
  chain.clock = (await chain.warrant(before.id))!.noticeAt;
  await runNext(now[1]!, { waitSeconds: 0, emit: () => {} });
  assert.equal((await chain.status(before.id)).state, "Published");
});
