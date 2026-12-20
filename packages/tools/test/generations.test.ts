/**
 * The verifier on an instance whose shares were redistributed: guardian 3
 * replaced by a guardian 4 with the same key. npm run verify recomputes
 * every K'_i from the dealings, checks each dealer's b0 against its K_j of
 * the generation before, checks that K and the registry key did not change,
 * and checks each warrant against the K_i of its own generation.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { toHex } from "@warrant/core";

import { openWarrant, publishTrail, scopeFromTransfers } from "../../cli/src/authority-core.js";
import { approveAndDeliver, approveReshare, guardianContext, proposeReshare, runReshare, type GuardianContext } from "../../guardian/src/guardian.js";
import { initIdentity } from "../../guardian/src/identity.js";
import { setupChecks, warrantChecks, type CheckLine } from "../src/checks.js";
import type { Snapshot } from "../src/snapshot.js";

import { TOKEN_PINS, approveWith, passNotice, publish, scenario, type Scenario } from "./helpers.js";

const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
const fails = (lines: CheckLine[]) => lines.filter((l) => l.verdict === "fail");
const has = (lines: CheckLine[], verdict: CheckLine["verdict"], re: RegExp) => lines.some((l) => l.verdict === verdict && re.test(l.text));
const clone = (s: Snapshot): Snapshot => JSON.parse(JSON.stringify(s)) as Snapshot;
const quiet = { waitSeconds: 0, emit: () => undefined };

/** The demo's warrant 1 delivered and published, then guardian 3 replaced by guardian 4 (dealers 1 and 2); every guardian adopts its new share. */
async function replaced(): Promise<{ sc: Scenario; g4: GuardianContext; registryBefore: string }> {
  const sc = await scenario();
  await approveWith(sc, null);
  passNotice(sc);
  await publish(sc);
  const registryBefore = toHex(sc.chain.registry.get(0)!);
  const dir = mkdtempSync(join(tmpdir(), "warrant-gen-"));
  made.push(dir);
  const id4 = (await initIdentity(join(dir, "home"), { label: "guardian 4", fund: async () => "funded" })).identity;
  const [g1, g2, g3] = sc.ctxs as [GuardianContext, GuardianContext, GuardianContext];
  const cards = [g1.identity, g2.identity, id4].map((x) => ({ address: x.address, x25519: x.box.publicKey }));
  await proposeReshare(g1, cards, () => undefined);
  // The operator writes the new guardians into the instance file (npm run operator -- update-guardians).
  sc.instance.previousGuardians = sc.instance.guardians;
  sc.instance.guardians = [sc.instance.guardians[0]!, sc.instance.guardians[1]!, { index: 3, address: id4.address, x25519: `x25519:${toHex(id4.box.publicKey)}` }];
  sc.info.guardians = [sc.info.guardians![0]!, sc.info.guardians![1]!, { index: 3, address: id4.address, x25519: toHex(id4.box.publicKey), label: "guardian 4" }];
  const g4 = await guardianContext({ home: join(dir, "home"), identity: id4, instance: sc.instance, chain: sc.chain, transfers: sc.transfers });
  await approveReshare(g2, 1, () => undefined);
  await runReshare(g2, quiet);
  await runReshare(g1, quiet);
  await runReshare(g4, quiet);
  await runReshare(g2, quiet);
  assert.equal(await sc.chain.generation(), 2);
  for (const c of [g1, g2, g4]) await runReshare(c, quiet);
  void g3;
  return { sc, g4, registryBefore };
}

test("verify: a redistribution is recomputed from its dealings; K, the registry key and the old warrant's checks stay", async () => {
  const { sc, registryBefore } = await replaced();
  assert.equal(toHex(sc.chain.registry.get(0)!), registryBefore);
  const s = await sc.snapshot();
  assert.equal(s.generations!.length, 2);
  const lines = setupChecks(s);
  assert.deepEqual(fails(lines), []);
  assert.ok(has(lines, "info", /generation 2: redistribution 1 approved by guardians \[1,2\], dealt by \[1,2\], confirmed by all three new guardians: G\w+\.\.\.\w* left/));
  assert.ok(has(lines, "ok", /generation 2: dealer 1 dealt b0 = K_1 of generation 1/));
  assert.ok(has(lines, "ok", /generation 2: dealer 2 dealt b0 = K_2 of generation 1/));
  for (const i of [1, 2, 3]) assert.ok(has(lines, "ok", new RegExp(`generation 2: K'_${i} = K \\+ ${i}`)));
  assert.ok(has(lines, "ok", /group_key\(\) reports the K_i of generation 2/));
  assert.ok(has(lines, "ok", /^guardians replaced, same key: 1 redistribution\(s\) kept K/));
  // The DKG's K_i are still checked, against generation 1.
  assert.ok(has(lines, "ok", /K_3 recomputed/));
  // Warrant 1, opened in generation 1, is still checked against generation 1's K_i: no violation.
  assert.deepEqual(fails(warrantChecks(s, 1, TOKEN_PINS)), []);
  assert.equal(s.warrants.find((w) => w.id === 1)!.warrant.generation, 1);
});

// Audit of Dec 18, F15: with no reshare_completed event in the snapshot (an RPC that leaves them out), Math.min() of
// nothing is Infinity, and "the registry was not written again" was an ok with nothing behind it.
test("verify: without the events of the redistributions, that the registry was not written again is NOT CHECKED, not an ok", async () => {
  const { sc } = await replaced();
  const s = clone(await sc.snapshot());
  s.events = s.events.filter((e) => e.name !== "reshare_completed");
  const lines = setupChecks(s);
  assert.ok(!has(lines, "ok", /the registry was not written again/), lines.map((l) => `${l.verdict} ${l.text}`).join("\n"));
  assert.ok(has(lines, "ok", /^guardians replaced, same key: 1 redistribution\(s\) kept K/));
  assert.ok(has(lines, "unchecked", /registry was not written again after the redistributions is NOT checked: no reshare_completed event/));
});

test("verify: a dealer whose b0 is not its K_j, or a K'_i the dealings do not give, fails", async () => {
  const { sc } = await replaced();
  const s = await sc.snapshot();
  const badB0 = clone(s);
  const d = badB0.reshares![0]!.dealings.find((x) => x.dealer === 1)!;
  d.b0 = badB0.generations![0]!.verification[2]!;
  assert.ok(has(setupChecks(badB0), "fail", /generation 2: dealer 1's b0 is not K_1 of generation 1/));
  const badK = clone(s);
  badK.generations![1]!.verification[0] = badK.generations![1]!.verification[1]!;
  assert.ok(has(setupChecks(badK), "fail", /generation 2: K'_1 recomputed from the dealings differs/));
  const notDone = clone(s);
  notDone.reshares![0]!.phase = "Cancelled";
  assert.ok(has(setupChecks(notDone), "fail", /is not a completed one/));
});

test("verify: a warrant opened after the redistribution is checked against the new K_i (guardians 1 and 4 deliver)", async () => {
  const { sc, g4 } = await replaced();
  const g1 = sc.ctxs[0]!;
  const items = await scopeFromTransfers(sc.transfers, [{ txHash: sc.t2.event.txHash }]);
  const w = await openWarrant(sc.chain, sc.auth, { items, legalText: "order after the change", noticeIn: 120, expiresIn: 100 });
  sc.instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;
  await approveAndDeliver(g1, w.id, { ...quiet, recordFromReading: true });
  await approveAndDeliver(g4, w.id, { ...quiet, recordFromReading: true });
  await approveAndDeliver(g1, w.id, { ...quiet, recordFromReading: true });
  assert.deepEqual((await sc.chain.status(w.id)).delivered.sort(), [1, 3]);
  sc.chain.clock += 200;
  await publishTrail(sc.chain, sc.auth, w.id);
  const s = await sc.snapshot();
  assert.equal(s.warrants.find((x) => x.id === w.id)!.warrant.generation, 2);
  const lines = warrantChecks(s, w.id, TOKEN_PINS);
  assert.deepEqual(fails(lines), []);
  assert.ok(!has(lines, "warn", /violation/i), lines.filter((l) => l.verdict !== "ok").map((l) => l.text).join("\n"));
});

// Audit of Dec 18, F7: while a redistribution runs, the file already names the new guardian and the chain still has the old one.
test("verify during a redistribution: an instance file that already names the new guardian is a warning, and its label goes on no old address", async () => {
  const sc = await scenario();
  const dir = mkdtempSync(join(tmpdir(), "warrant-gen-"));
  made.push(dir);
  const id4 = (await initIdentity(join(dir, "home"), { label: "guardian 4", fund: async () => "funded" })).identity;
  const [g1, g2] = sc.ctxs as [GuardianContext, GuardianContext];
  await proposeReshare(g1, [g1.identity, g2.identity, id4].map((x) => ({ address: x.address, x25519: x.box.publicKey })), () => undefined);
  sc.info.guardians = [sc.info.guardians![0]!, sc.info.guardians![1]!, { index: 3, address: id4.address, x25519: toHex(id4.box.publicKey), label: "Universidade Federal" }];
  const lines = setupChecks(await sc.snapshot());
  assert.deepEqual(fails(lines), []);
  assert.ok(has(lines, "warn", /the instance file names guardian 3 as G\w+\.\.\.\w+, the new guardian of redistribution 1 \(Voting\); until it completes, the chain's guardian 3 is G/), lines.map((l) => l.text).join("\n"));
  assert.ok(!lines.some((l) => /Universidade Federal/.test(l.text)));
});

// Verification of Dec 20 (round 2), R1: the file update-guardians writes during a redistribution (the new guardians,
// the current ones in previousGuardians) is the one the guardian command takes; verify compares what it can.
test("verify during a redistribution: the file with the current guardians in previousGuardians is checked against both, and its labels stay", async () => {
  const sc = await scenario();
  const dir = mkdtempSync(join(tmpdir(), "warrant-gen-"));
  made.push(dir);
  const id4 = (await initIdentity(join(dir, "home"), { label: "guardian 4", fund: async () => "funded" })).identity;
  const [g1, g2] = sc.ctxs as [GuardianContext, GuardianContext];
  const before = sc.info.guardians!.map((g, i) => ({ ...g, label: `old ${i + 1}` }));
  const fourth = { index: 3, address: id4.address, x25519: toHex(id4.box.publicKey), label: "Universidade Federal" };
  // No redistribution yet: a file that names guardian 3 as another one fails, previousGuardians or not.
  sc.info.guardians = [before[0]!, before[1]!, fourth];
  sc.info.previousGuardians = before;
  const early = setupChecks(await sc.snapshot());
  assert.ok(has(early, "fail", /the instance file names guardian 3 as G\w+\.\.\.\w+, but the chain's guardian 3 is G\w+\.\.\.\w+: .*no redistribution to the guardians it names is in progress/), early.map((l) => `${l.verdict} ${l.text}`).join("\n"));

  await proposeReshare(g1, [g1.identity, g2.identity, id4].map((x) => ({ address: x.address, x25519: x.box.publicKey })), () => undefined);
  const s = await sc.snapshot();
  const lines = setupChecks(s);
  const text = lines.map((l) => `${l.verdict} ${l.text}`).join("\n");
  assert.deepEqual(fails(lines), [], text);
  assert.ok(!lines.some((l) => l.verdict === "warn" && /instance file/.test(l.text)), text);
  assert.ok(has(lines, "info", /the instance file names the new guardians of redistribution 1 \(Voting\), and the chain's current guardians in previousGuardians: both match/), text);
  // The labels of the current guardians come from previousGuardians; the new guardian's goes on no old address.
  assert.ok(has(lines, "ok", /3 distinct guardians: 1 G\w+\.\.\.\w+ \(old 1\), 2 G\w+\.\.\.\w+ \(old 2\), 3 G\w+\.\.\.\w+ \(old 3\)/), text);
  assert.ok(!lines.some((l) => /Universidade Federal/.test(l.text)), text);

  // Checked against both: a previousGuardians that is not the chain's, or guardians that are not the redistribution's, fail.
  sc.info.previousGuardians = [before[0]!, before[1]!, { ...before[2]!, x25519: toHex(id4.box.publicKey) }];
  const wrongPrevious = setupChecks(await sc.snapshot());
  assert.ok(has(wrongPrevious, "fail", /the instance file names guardian 3 with X25519 key/), wrongPrevious.map((l) => `${l.verdict} ${l.text}`).join("\n"));
  sc.info.previousGuardians = before;
  sc.info.guardians = [before[0]!, before[1]!, { ...fourth, x25519: before[2]!.x25519 }];
  const wrongNew = setupChecks(await sc.snapshot());
  assert.ok(fails(wrongNew).length > 0, wrongNew.map((l) => `${l.verdict} ${l.text}`).join("\n"));
});
