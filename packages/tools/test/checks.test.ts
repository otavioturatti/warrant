/**
 * The verifier (src/checks.ts) on snapshots of the in-memory contract: the
 * demo's story recomputed from public data, and tampered snapshots caught.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { TESTNET } from "@warrant/chain";
import {
  deal,
  dkgCtx,
  groupKey,
  instanceCtx,
  networkId,
  pointFromBytes,
  pointToBytes,
  proofFromBytes,
  proofToBytes,
  publicPart,
  scalarToBytes,
  toHex,
  verificationKey,
} from "@warrant/core";

import { FAST_PROFILE } from "../../chain/testing/memory.js";
import { openResult, openWarrant, requestExtension, scopeFromTransfers } from "../../cli/src/authority-core.js";
import { classifyItem, computeState, evidenceChecks, setupChecks, warrantChecks, type CheckLine } from "../src/checks.js";
import { pinnedBuilds } from "../src/facts.js";
import { parseSnapshot, toJsonText, unhex, type Snapshot, type WarrantRecordJson } from "../src/snapshot.js";
import { sha256 } from "@noble/hashes/sha2";

import { approveAndDeliver, approveExtension, rejectWarrant } from "../../guardian/src/guardian.js";
import { LEGAL, TOKEN_PINS, approveShort, approveWith, evidence, passNotice, publish, publishTexts, scenario } from "./helpers.js";

const fails = (lines: CheckLine[]) => lines.filter((l) => l.verdict === "fail");
const has = (lines: CheckLine[], verdict: CheckLine["verdict"], re: RegExp) => lines.some((l) => l.verdict === verdict && re.test(l.text));
const clone = (s: Snapshot): Snapshot => JSON.parse(JSON.stringify(s)) as Snapshot;

test("setup: proofs of knowledge, K = sum of A_j0, every K_i and the registry key all check", async () => {
  const sc = await scenario();
  const lines = setupChecks(await sc.snapshot());
  assert.deepEqual(fails(lines), []);
  assert.ok(has(lines, "ok", /dealer 1: proof of knowledge/));
  assert.ok(has(lines, "ok", /dealer 3: proof of knowledge/));
  assert.ok(has(lines, "ok", /group key K = A_10 \+ A_20 \+ A_30/));
  assert.ok(has(lines, "ok", /K_3 recomputed/));
  assert.ok(has(lines, "ok", /registry get_key\(0\) == K/));
  assert.ok(has(lines, "info", /not provable from outside/));
});

test("setup: a registry key rotated after the DKG is reported as drift", async () => {
  const s = clone(await (await scenario()).snapshot());
  s.registryKey = s.groupKey!.verification[0]!;
  assert.ok(has(setupChecks(s), "fail", /NOT the group key.*drift/));
});

test("setup: a forged proof of knowledge or commitment fails", async () => {
  const s = clone(await (await scenario()).snapshot());
  const d = s.dkg[0]!.dealings[1]!;
  d.pok = d.pok.slice(0, -2) + (d.pok.endsWith("00") ? "01" : "00");
  assert.ok(has(setupChecks(s), "fail", /dealer 2: proof of knowledge does NOT verify/));
  const t = clone(await (await scenario()).snapshot());
  t.dkg[0]!.dealings[0]!.a0 = t.dkg[0]!.dealings[1]!.a0;
  assert.ok(fails(setupChecks(t)).length > 0);
});

test("warrant: approved and delivered, scope sealed until the notice date", async () => {
  const sc = await scenario();
  await approveWith(sc, "disguise");
  const lines = warrantChecks(await sc.snapshot(), sc.id, TOKEN_PINS);
  assert.deepEqual(fails(lines), []);
  assert.ok(has(lines, "ok", /state Delivered/));
  assert.ok(has(lines, "ok", /approvals \[2,1\]|approvals \[1,2\]/));
  assert.ok(has(lines, "info", /sealed until the notice date/));
});

test("warrant: nobody publishes after notice + grace, LATE is reported with the guardians", async () => {
  const sc = await scenario();
  await approveWith(sc, "disguise");
  passNotice(sc);
  const lines = warrantChecks(await sc.snapshot(), sc.id, TOKEN_PINS);
  assert.deepEqual(fails(lines), []);
  assert.ok(has(lines, "ok", /state Late/));
  assert.ok(has(lines, "warn", /LATE: .*unpublished deliveries of guardians 1 and 2|LATE: .*guardians 2 and 1/));
});

test("warrant: the disguised item is recomputed as WrongPoint, names the smuggled transfer, and matches the contract", async () => {
  const sc = await scenario();
  await approveWith(sc, "disguise");
  passNotice(sc);
  await publish(sc);
  const s = await sc.snapshot();
  const lines = warrantChecks(s, sc.id, TOKEN_PINS);
  assert.deepEqual(fails(lines), []);
  assert.ok(has(lines, "ok", /revealed scope \(1 event\(s\)\) hashes to the scope_hash/));
  assert.ok(has(lines, "ok", /transfer 1 .*: the scope's R_e is the transfer's R_e on chain/));
  assert.ok(has(lines, "ok", /guardian 1: published bundle \(1 item\(s\)\) matches the commitment/));
  assert.ok(has(lines, "ok", /guardian 2: published bundle \(2 item\(s\)\) matches the commitment/));
  assert.ok(has(lines, "warn", /VIOLATION guardian 2, slot 1: labelled transfer 1 .* carries the R_e of transfer 2 .*WrongPoint .*smuggled/));
  assert.ok(has(lines, "ok", /violations recomputed here equal the contract's: WrongPoint by guardian 2/));
  assert.ok(has(lines, "ok", /guardian 2 is suspended on chain/));
  assert.ok(has(lines, "ok", /trail published/));
  assert.ok(s.guardians[1]!.suspended);
});

test("warrant: a violator that left is checked by its address, not by the index it had", async () => {
  const sc = await scenario();
  await approveWith(sc, "disguise");
  passNotice(sc);
  await publish(sc);
  const s = clone(await sc.snapshot());
  const old = s.guardians[1]!;
  assert.ok(old.suspended);
  // Guardian 2 left in a redistribution before its violation was published; its index belongs to a new guardian now.
  const newcomer = { ...old, address: "G" + "N".repeat(55), suspended: false, suspendedIn: null };
  const was = { ...old, suspended: false, suspendedIn: null };
  s.generations = [
    { generation: 1, guardians: [s.guardians[0]!, was, s.guardians[2]!], verification: s.groupKey!.verification, startedAt: 0, endedAt: 1, reshare: null, dealers: [] },
    { generation: 2, guardians: [s.guardians[0]!, newcomer, s.guardians[2]!], verification: s.groupKey!.verification, startedAt: 1, endedAt: null, reshare: 1, dealers: [1, 3] },
  ];
  s.guardians = [s.guardians[0]!, newcomer, s.guardians[2]!];
  // Its suspension follows its address (guardian_suspended with index 0: it had left).
  s.events.push({ name: "guardian_suspended", txHash: "ab".repeat(32), ledger: 1, closedAt: "2026-12-18T00:00:00Z", topics: [0], data: { address: old.address, warrant: sc.id } });
  let lines = warrantChecks(s, sc.id, TOKEN_PINS);
  assert.deepEqual(fails(lines), []);
  assert.ok(has(lines, "ok", /guardian 2 of generation 1 \(.+\) left the guardians, and its address is suspended on chain \(warrant 1\)/));
  // With no suspension of that address on record, it fails, whoever holds index 2 now.
  s.events = s.events.filter((e) => e.name !== "guardian_suspended");
  lines = warrantChecks(s, sc.id, TOKEN_PINS);
  assert.ok(has(lines, "fail", /guardian 2 of generation 1 \(.+\) has a violation but its address is not suspended/));
  // A newcomer suspended at index 2 does not stand in for it.
  s.guardians[1] = { ...newcomer, suspended: true, suspendedIn: 9 };
  assert.ok(has(warrantChecks(s, sc.id, TOKEN_PINS), "fail", /guardian 2 of generation 1 \(.+\) has a violation but its address is not suspended/));
});

test("warrant: the label variant is OutOfScope", async () => {
  const sc = await scenario();
  await approveWith(sc, "label");
  passNotice(sc);
  await publish(sc);
  const lines = warrantChecks(await sc.snapshot(), sc.id, TOKEN_PINS);
  assert.deepEqual(fails(lines), []);
  assert.ok(has(lines, "warn", /VIOLATION guardian 2, slot 1: transfer 2 .*is not in the scope: OutOfScope/));
  assert.ok(has(lines, "ok", /violations recomputed here equal the contract's: OutOfScope by guardian 2/));
});

test("warrant: a third guardian that joined an approved warrant and delivered in place of an approver that never did is not a violation (audit C2)", async () => {
  const sc = await scenario();
  const silent = { waitSeconds: 0, emit: () => undefined };
  // Guardian 2 votes first and never delivers; guardian 1 approves and delivers; guardian 3 joins and delivers.
  const w = (await sc.chain.warrant(sc.id))!;
  await sc.chain.approveAuthority(sc.ctxs[1]!.identity.keypair, w.authority);
  await sc.chain.approve(sc.ctxs[1]!.identity.keypair, sc.id);
  await approveAndDeliver(sc.ctxs[0]!, sc.id, { ...silent, recordFromReading: true });
  await approveAndDeliver(sc.ctxs[2]!, sc.id, { ...silent, recordFromReading: true });
  const ev = await evidence(sc);
  assert.deepEqual(ev.guardians, [1, 3]);
  passNotice(sc);
  await publish(sc);
  const s = await sc.snapshot();
  const lines = warrantChecks(s, sc.id, TOKEN_PINS);
  assert.deepEqual(fails(lines), []);
  assert.ok(has(lines, "ok", /approvals \[2,1,3\]/));
  assert.ok(has(lines, "ok", /guardian 3 delivered \(it approved; before expiry\)/));
  assert.equal(evidenceChecks(s, ev, TOKEN_PINS).verdict, "ACCEPTED", JSON.stringify(evidenceChecks(s, ev, TOKEN_PINS).lines, null, 1));
});

test("warrant: honest guardians give zero violations", async () => {
  const sc = await scenario();
  await approveWith(sc, null);
  passNotice(sc);
  await publish(sc);
  const lines = warrantChecks(await sc.snapshot(), sc.id, TOKEN_PINS);
  assert.deepEqual(fails(lines), []);
  assert.ok(has(lines, "ok", /violations recomputed here equal the contract's: none/));
  assert.ok(!lines.some((l) => /VIOLATION/.test(l.text)));
});

test("warrant: a snapshot whose violations were removed, or whose published bundle was altered, fails", async () => {
  const sc = await scenario();
  await approveWith(sc, "disguise");
  passNotice(sc);
  await publish(sc);
  const s = await sc.snapshot();
  const a = clone(s);
  a.warrants[0]!.violations = [];
  assert.ok(has(warrantChecks(a, sc.id, TOKEN_PINS), "fail", /violations differ/));
  const b = clone(s);
  const it = b.warrants[0]!.published.find((p) => p.guardian === 1)!.items[0]!;
  it.u = b.warrants[0]!.published.find((p) => p.guardian === 2)!.items[0]!.u;
  assert.ok(has(warrantChecks(b, sc.id, TOKEN_PINS), "fail", /guardian 1: published bundle does NOT match its commitment/));
  const c = clone(s);
  c.warrants[0]!.scope!.salt = "00".repeat(32);
  assert.ok(has(warrantChecks(c, sc.id, TOKEN_PINS), "fail", /revealed scope does NOT match scope_hash/));
  assert.ok(has(warrantChecks(s, 9, TOKEN_PINS), "fail", /warrant 9 does not exist/));
});

test("evidence: pending while the scope is sealed, accepted after publication, rejected when altered", async () => {
  const sc = await scenario();
  await approveWith(sc, "disguise");
  const ev = await evidence(sc);
  assert.equal(ev.amount, "250000000");
  assert.deepEqual(ev.guardians, [1, 2]);
  const before = evidenceChecks(await sc.snapshot(), ev, TOKEN_PINS);
  assert.equal(before.verdict, "PENDING", JSON.stringify(before.lines, null, 1));
  assert.ok(has(before.lines, "ok", /open C_transfer/));
  passNotice(sc);
  await publish(sc);
  const s = await sc.snapshot();
  const after = evidenceChecks(s, ev, TOKEN_PINS);
  assert.equal(after.verdict, "ACCEPTED", JSON.stringify(after.lines, null, 1));
  assert.ok(has(after.lines, "ok", /guardian 2: its published item for this event has the scope's point and a valid delivery proof/));
  assert.equal(evidenceChecks(s, { ...ev, amount: "250000001" }, TOKEN_PINS).verdict, "REJECTED");
  assert.equal(evidenceChecks(s, { ...ev, guardians: [1] }, TOKEN_PINS).verdict, "REJECTED");
  assert.equal(evidenceChecks(s, { ...ev, bundleHashes: { ...ev.bundleHashes, "1": "00".repeat(32) } }, TOKEN_PINS).verdict, "REJECTED");
  assert.equal(evidenceChecks(s, { ...ev, event: { ...ev.event, txHash: sc.t2.event.txHash.reduce((h, b) => h + b.toString(16).padStart(2, "0"), "") } }, TOKEN_PINS).verdict, "REJECTED");
});

test("computeState follows INTERFACE.md section 4", () => {
  const base: WarrantRecordJson = {
    authority: "G",
    epoch: 1,
    scopeHash: "",
    legalBasisHash: "",
    openedAt: 0,
    expiresAt: 100,
    originalNoticeAt: 200,
    noticeAt: 200,
    sunsetAt: null,
    approvals: [],
    rejections: [],
    decision: "Pending",
    delivered: [],
    published: [],
    revealedAt: null,
    lateFlaggedAt: null,
  };
  const p = FAST_PROFILE;
  assert.equal(computeState(base, p, 50), "Open");
  assert.equal(computeState(base, p, 101), "Expired");
  assert.equal(computeState({ ...base, decision: "Rejected" }, p, 50), "Rejected");
  const ap = { ...base, decision: "Approved" as const, approvals: [1, 2] };
  assert.equal(computeState(ap, p, 50), "Approved");
  assert.equal(computeState({ ...ap, delivered: [1, 2] }, p, 50), "Delivered");
  assert.equal(computeState({ ...ap, delivered: [1, 2] }, p, 200 + p.grace), "Delivered");
  assert.equal(computeState({ ...ap, delivered: [1, 2] }, p, 201 + p.grace), "Late");
  assert.equal(computeState({ ...ap, delivered: [1, 2] }, { ...p, publicTrail: false, sunset: "Forbidden" }, 10_000), "Delivered");
  assert.equal(computeState({ ...ap, delivered: [1, 2], revealedAt: 300, published: [1] }, p, 400), "Revealed");
  assert.equal(computeState({ ...ap, delivered: [1, 2], revealedAt: 300, published: [2, 1] }, p, 400), "Published");
});

test("classifyItem: in scope, WrongPoint, OutOfScope", () => {
  const e1 = { txHash: "aa".repeat(32), eventIndex: 0 };
  const e2 = { txHash: "bb".repeat(32), eventIndex: 0 };
  const scope = [{ event: e1, rE: "11" }];
  assert.equal(classifyItem(scope, { event: e1, rE: "11", u: "", v: "", proof: "" }), "in-scope");
  assert.equal(classifyItem(scope, { event: e1, rE: "22", u: "", v: "", proof: "" }), "WrongPoint");
  assert.equal(classifyItem(scope, { event: e2, rE: "11", u: "", v: "", proof: "" }), "OutOfScope");
});

test("warrant: a BadProof the contract recorded (challenge_item, gaps branch) is checked, not taken on trust", async () => {
  const sc = await scenario();
  await approveWith(sc, "badproof");
  passNotice(sc);
  await publish(sc);
  const s = await sc.snapshot();
  const before = warrantChecks(s, sc.id, TOKEN_PINS);
  assert.deepEqual(fails(before), []);
  assert.ok(has(before, "warn", /guardian 2, slot 0: .*delivery proof does NOT verify \(BadProof/));

  // What the gaps contract stores after challenge_item(1, 2, 0) returns false.
  const challenged = clone(s);
  const item = challenged.warrants[0]!.published.find((p) => p.guardian === 2)!.items[0]!;
  challenged.warrants[0]!.violations.push({ guardian: 2, kind: "BadProof", event: item.event, slot: 0, recordedAt: s.ledgerTime });
  const g2 = challenged.guardians.find((g) => g.index === 2)!;
  g2.suspended = true;
  g2.suspendedIn = sc.id;
  const after = warrantChecks(challenged, sc.id, TOKEN_PINS);
  assert.deepEqual(fails(after), []);
  assert.ok(has(after, "ok", /BadProof by guardian 2/));

  // A BadProof recorded against an item whose proof verifies would be a false accusation.
  const wrong = clone(challenged);
  const g1item = wrong.warrants[0]!.published.find((p) => p.guardian === 1)!.items[0]!;
  wrong.warrants[0]!.violations = [{ guardian: 1, kind: "BadProof", event: g1item.event, slot: 0, recordedAt: s.ledgerTime }];
  wrong.guardians.find((g) => g.index === 1)!.suspended = true;
  assert.ok(has(warrantChecks(wrong, sc.id, TOKEN_PINS), "fail", /BadProof/));
});

test("setup: a key made without a disqualified dealer is recomputed over the dealers left (review C3)", async () => {
  const s = clone(await (await scenario()).snapshot());
  const e = s.dkg.find((d) => d.epoch === s.groupKey!.epoch)!;
  // Dealer 3 left the key (silent past the deadline, before its round 1): its dealing is not on chain.
  e.dealings = e.dealings.filter((d) => d.dealer !== 3);
  e.posted = [1, 2];
  e.disqualified = [3];
  const pub = e.dealings.map((d) => ({ dealer: d.dealer, commitments: [pointFromBytes(unhex(d.a0)), pointFromBytes(unhex(d.a1))], pok: proofFromBytes(unhex(d.pok)) }));
  s.groupKey!.key = toHex(pointToBytes(groupKey(pub)));
  s.groupKey!.verification = [1, 2, 3].map((i) => toHex(pointToBytes(verificationKey(i, pub))));
  s.registryKey = s.groupKey!.key;
  const lines = setupChecks(s);
  assert.deepEqual(fails(lines), []);
  assert.ok(has(lines, "ok", /group key K = A_10 \+ A_20 = /));
  assert.ok(has(lines, "info", /dealer 3 left the key/));
});

test("setup: shares revealed in answer to complaints that leave k to one guardian fail (review of Dec 17)", async () => {
  const base = await (await scenario()).snapshot();
  const ctx = dkgCtx(instanceCtx(networkId(TESTNET.passphrase), base.contract), base.groupKey!.epoch);
  // Dealings whose shares the test knows (the scenario's guardians keep theirs secret).
  const ds = [1, 2, 3].map((j) => deal(j, { n: 3, t: 2, ctx }));
  /** The key epoch rebuilt with those dealings, these complaints (by, against, outcome) and disqualified dealers, and the key over the others. */
  const variant = (complaints: [number, number, "ShareRevealed" | "DealerFault"][], disqualified: number[]): Snapshot => {
    const s = clone(base);
    const e = s.dkg.find((d) => d.epoch === s.groupKey!.epoch)!;
    e.dealings = ds.map((d) => ({ dealer: d.dealer, a0: toHex(pointToBytes(d.commitments[0]!)), a1: toHex(pointToBytes(d.commitments[1]!)), pok: toHex(proofToBytes(d.pok)), shares: 2 }));
    e.disqualified = disqualified;
    e.complaints = complaints.map(([by, against, outcome]) => ({
      by,
      against,
      filedAt: 0,
      outcome,
      share: scalarToBytes(outcome === "ShareRevealed" ? ds[against - 1]!.shares.get(by)! : 1n),
    }));
    const used = ds.filter((d) => !disqualified.includes(d.dealer)).map(publicPart);
    s.groupKey!.key = toHex(pointToBytes(groupKey(used)));
    s.groupKey!.verification = [1, 2, 3].map((i) => toHex(pointToBytes(verificationKey(i, used))));
    s.registryKey = s.groupKey!.key;
    return s;
  };

  // The case of the review: guardian 3 complained against dealers 1 and 2, both revealed the right share, then guardian 3 was disqualified.
  const exposed = variant(
    [
      [3, 1, "ShareRevealed"],
      [3, 2, "ShareRevealed"],
      [1, 3, "DealerFault"],
    ],
    [3],
  );
  // Read from the chain (bytes) and from a snapshot file (hex).
  for (const s of [exposed, parseSnapshot(toJsonText(exposed))]) {
    const lines = setupChecks(s);
    assert.ok(has(lines, "fail", /share k_3 of disqualified guardian 3 is public: .* k_3·H equals K_3/), JSON.stringify(fails(lines)));
    assert.ok(has(lines, "fail", /key of epoch 1 is not 2-of-3: guardian\(s\) \[1,2\] can compute k alone .*complaints 3 against 1, 3 against 2/));
    assert.ok(has(lines, "ok", /group key K = A_10 \+ A_20 = /), "the rest of the setup still checks");
    assert.equal(fails(lines).length, 2);
  }

  // The same pattern in an epoch the contract refused: the note on the failed epoch says why.
  const refused = clone(base);
  refused.dkg.push({ ...exposed.dkg.find((d) => d.epoch === exposed.groupKey!.epoch)!, epoch: 7, phase: "Failed" });
  assert.ok(
    has(setupChecks(refused), "info", /DKG epoch 7 failed \(complaints 3 against 1, 3 against 2, 1 against 3\): the shares revealed on chain would have let guardian\(s\) \[1,2\] compute k alone/),
  );

  // One revealed share of the disqualified guardian: k_3 is not public, but guardian 2 knows f_2(3) itself.
  const one = setupChecks(
    variant(
      [
        [3, 1, "ShareRevealed"],
        [2, 3, "DealerFault"],
      ],
      [3],
    ),
  );
  assert.ok(!has(one, "fail", /share k_3/));
  assert.ok(has(one, "fail", /guardian\(s\) \[2\] can compute k alone/));

  // Guardians 2 and 3 complained against each other, nobody is disqualified: guardian 1 holds k.
  const mutual = variant(
    [
      [2, 3, "ShareRevealed"],
      [3, 2, "ShareRevealed"],
    ],
    [],
  );
  assert.ok(has(setupChecks(mutual), "fail", /guardian\(s\) \[1\] can compute k alone/));

  // Guardian 3 complained against both dealers and stays a dealer: k_3 also holds f_3(3), which nobody revealed.
  const fine = setupChecks(
    variant(
      [
        [3, 1, "ShareRevealed"],
        [3, 2, "ShareRevealed"],
      ],
      [],
    ),
  );
  assert.deepEqual(fails(fine), []);
  assert.ok(has(fine, "ok", /no guardian can compute k alone from the shares revealed on chain in answer to complaints \(3 against 1, 3 against 2\)/));

  // A share marked ShareRevealed that does not match the dealer's commitments is inconsistent.
  const forged = variant([[3, 1, "ShareRevealed"]], []);
  forged.dkg.find((d) => d.epoch === forged.groupKey!.epoch)!.complaints[0]!.share = scalarToBytes(5n);
  assert.ok(has(setupChecks(forged), "fail", /guardian 3 against dealer 1: decided ShareRevealed, but the revealed share does not match/));
});

test("warrant: the earlier approval of a guardian suspended since does not count, and verify agrees with the pending decision (review A3)", async () => {
  const sc = await scenario();
  const items = await scopeFromTransfers(sc.transfers, [{ txHash: sc.t2.event.txHash }]);
  const w2 = await openWarrant(sc.chain, sc.auth, { items, legalText: LEGAL, noticeIn: 2000, expiresIn: 1500 });
  await approveWith(sc, "disguise");
  await sc.chain.approve(sc.ctxs[1]!.identity.keypair, w2.id); // guardian 2, before its violation comes out
  passNotice(sc);
  await publish(sc); // guardian 2's rogue bundle: suspended
  assert.equal((await sc.chain.guardians())[1]!.suspended, true);
  await sc.chain.approve(sc.ctxs[0]!.identity.keypair, w2.id);
  assert.equal((await sc.chain.warrant(w2.id))!.decision, "Pending", "the suspended guardian's approval no longer decides");
  const lines = warrantChecks(await sc.snapshot(), w2.id, TOKEN_PINS);
  assert.deepEqual(fails(lines), []);
});

test("setup: verify reads the instance's wasm from the chain and fails when it is not a pinned build (review A5)", async () => {
  const sc = await scenario();
  sc.chain.wasm = "cc".repeat(32);
  const s = await sc.snapshot();
  assert.equal(s.wasmSha256, "cc".repeat(32), "the executable of the instance, read from the chain");
  assert.ok(has(setupChecks(s, ["aa".repeat(32)]), "fail", /not a pinned build/));
  assert.ok(has(setupChecks(s, ["aa".repeat(32), "cc".repeat(32)]), "ok", /pinned build/));
});

test("setup: an instance whose executable is not a plain Wasm hash fails; the instance file stands in only when no ledger entry was read, and the line says so (CAP-85)", async () => {
  const sc = await scenario();
  const pins = ["aa".repeat(32)];
  // The instance file says a pinned build was deployed; the ledger says the instance runs a CAP-85 external reference.
  sc.info.wasmSha256 = pins[0];
  sc.chain.exe = { kind: "external-ref" };
  const ext = parseSnapshot(toJsonText(await sc.snapshot()));
  assert.equal(ext.wasmSha256, undefined, "the instance file does not stand in for an executable that was read");
  const named = /the instance's executable is not a plain Wasm hash \(a CAP-85 external reference can be repointed by its owner\): it is a CAP-85 external reference/;
  assert.ok(has(setupChecks(ext, pins), "fail", named));
  assert.ok(has(setupChecks(ext), "fail", named), "with or without pins");
  assert.ok(!has(setupChecks(ext, pins), "ok", /pinned build/));
  sc.chain.exe = { kind: "not-live" };
  assert.ok(has(setupChecks(await sc.snapshot(), pins), "fail", /not a plain Wasm hash .*: it is missing from the ledger/));
  // No ledger entry read at all (the in-memory contract): the instance file stands in, and the check says so.
  sc.chain.exe = null;
  sc.chain.wasm = null;
  const file = parseSnapshot(toJsonText(await sc.snapshot()));
  assert.equal(file.wasmSha256, pins[0]);
  assert.equal(file.wasmFrom, "instance-file");
  assert.ok(has(setupChecks(file, pins), "warn", /from the instance file, not read from the ledger/));
  assert.ok(has(setupChecks(file, ["bb".repeat(32)]), "fail", /from the instance file, not read from the ledger.*not a pinned build/));
  // Read from the ledger: no note.
  sc.chain.wasm = pins[0]!;
  const live = await sc.snapshot();
  assert.equal(live.wasmFrom, undefined);
  assert.ok(has(setupChecks(live, pins), "ok", /^the instance runs wasm .*, a pinned build/));
});

test("warrant: the legal basis is sealed until the notice date; then its published text and salt open the commitment", async () => {
  const sc = await scenario();
  await approveWith(sc, null);
  const before = warrantChecks(await sc.snapshot(), sc.id, TOKEN_PINS);
  assert.deepEqual(fails(before), []);
  assert.ok(has(before, "info", /legal basis: sealed until the notice date .*only its salted commitment [0-9a-f]{8}\.\.\.[0-9a-f]{6} is public, with one sealed copy for each of guardians 1, 2, 3/));
  const snap = await sc.snapshot();
  assert.ok(!JSON.stringify(snap).includes(LEGAL), "the snapshot carries no order text before the notice date");
  passNotice(sc);
  await publish(sc);
  const unpublished = warrantChecks(await sc.snapshot(), sc.id, TOKEN_PINS);
  assert.ok(has(unpublished, "warn", /legal basis: warrant 1 was approved and its notice date passed, but the authority has not published the text/));
  await publishTexts(sc);
  const after = await sc.snapshot();
  assert.equal(after.warrants[0]!.legalText, LEGAL);
  const lines = warrantChecks(after, sc.id, TOKEN_PINS);
  assert.deepEqual(fails(lines), []);
  assert.ok(has(lines, "ok", /legal basis: the text published at the notice date, with its salt, opens the commitment made when the warrant was opened/));
});

test("warrant: an applied extension whose order is sealed and not published after the notice date is a warning; published, it is checked", async () => {
  const sc = await scenario();
  await approveWith(sc, null);
  passNotice(sc);
  await publish(sc);
  await publishTexts(sc);
  const s = clone(await sc.snapshot());
  const w = s.warrants[0]!;
  const order = "ab".repeat(32);
  w.extensions.push({ orderHash: order, previousNoticeAt: w.warrant.noticeAt, newNoticeAt: w.warrant.noticeAt, approvers: [1, 2], recordedAt: w.warrant.noticeAt - 5, orderSealedFor: [1, 2, 3] });
  const lines = warrantChecks(s, sc.id, TOKEN_PINS);
  assert.ok(has(lines, "warn", /extension order abababab\.\.\.ababab: the extension was applied and the notice date passed, but the authority has not published the text/));
  assert.ok(has(lines, "ok", /legal basis: the text published at the notice date/));
  // Runs from before the texts were sealed have no sealed copy to publish: no new warning for them.
  delete s.sealedOrders;
  delete w.extensions[0]!.orderSealedFor;
  delete w.legalSealedFor;
  delete w.legalText;
  delete w.legalSalt;
  assert.ok(!warrantChecks(s, sc.id, TOKEN_PINS).some((l) => l.verdict === "warn" && /legal basis|extension order/.test(l.text)));
});

test("warrant: the text of a warrant never approved stays sealed after the notice date, a normal state (no warning, nothing late); published on purpose, it is still checked", async () => {
  for (const how of ["rejected", "expired"] as const) {
    const sc = await scenario();
    if (how === "rejected") {
      await rejectWarrant(sc.ctxs[1]!, sc.id, () => {});
      await rejectWarrant(sc.ctxs[2]!, sc.id, () => {});
    }
    passNotice(sc);
    await publishTexts(sc);
    const snap = await sc.snapshot();
    assert.equal(snap.warrants[0]!.legalText, undefined, "the authority publishes nothing by default");
    const lines = warrantChecks(snap, sc.id, TOKEN_PINS);
    assert.deepEqual(fails(lines), []);
    assert.ok(has(lines, "ok", new RegExp(`legal basis: stays sealed, as it should: warrant 1 was ${how === "rejected" ? "rejected" : "never approved \\(it expired\\)"}; only its salted commitment [0-9a-f.]+ is public`)), how);
    assert.ok(!lines.some((l) => l.verdict === "warn"), how);
    assert.ok(!lines.some((l) => /not published yet|has not published/.test(l.text)), how);
    await publishTexts(sc, { unapproved: true });
    const pub = warrantChecks(await sc.snapshot(), sc.id, TOKEN_PINS);
    assert.ok(has(pub, "ok", /legal basis: the text published at the notice date, with its salt, opens the commitment/), how);
  }
});

test("warrant: an extension applied while the warrant was pending follows the warrant: never approved, its order stays sealed, a normal state, and publish leaves it sealed", async () => {
  const sc = await scenario();
  const req = await requestExtension(sc.chain, sc.auth, sc.id, { noticeIn: 600, orderText: `${LEGAL}, extension` });
  const hash = toHex(req.orderHash);
  sc.instance.sealedDocuments[hash] = req.orderDocument;
  sc.info.sealedDocuments = { ...(sc.info.sealedDocuments ?? {}), [hash]: req.orderDocument };
  await approveExtension(sc.ctxs[0]!, sc.id, () => {}, "from-reading");
  await approveExtension(sc.ctxs[1]!, sc.id, () => {}, "from-reading");
  assert.equal((await sc.chain.extensions(sc.id)).length, 1, "the contract applies an extension to a pending warrant");
  sc.reader.extensions = async (id) => (await sc.chain.extensions(id)).map((e) => ({ orderHash: toHex(e.orderHash), previousNoticeAt: e.previousNoticeAt, newNoticeAt: e.newNoticeAt, approvers: e.approvers, recordedAt: e.recordedAt }));
  sc.chain.clock += 800;
  await publishTexts(sc);
  const snap = await sc.snapshot();
  assert.equal(snap.warrants[0]!.status.state, "Expired");
  assert.equal(snap.warrants[0]!.extensions[0]!.orderText, undefined, "publish without --unapproved leaves the extension order sealed");
  const lines = warrantChecks(snap, sc.id, TOKEN_PINS);
  assert.deepEqual(lines.filter((l) => l.verdict === "warn").map((l) => l.text), []);
  assert.ok(has(lines, "ok", /extension order [0-9a-f.]+: stays sealed, as it should: warrant 1 was never approved \(it expired\)/));
});

test("warrant: a text in the clear that matches the plain SHA-256 reads as an older run only after the notice date; before it, it is public too early", async () => {
  const sc = await scenario();
  const s = clone(await sc.snapshot());
  const w = s.warrants[0]!;
  w.warrant.legalBasisHash = toHex(sha256(new TextEncoder().encode(LEGAL)));
  w.legalText = LEGAL;
  delete w.legalSalt;
  delete w.legalSealedFor;
  s.ledgerTime = w.warrant.noticeAt - 10;
  assert.ok(has(warrantChecks(s, sc.id, TOKEN_PINS), "warn", /legal basis is public before the notice date/));
  s.ledgerTime = w.warrant.noticeAt + 10;
  assert.ok(has(warrantChecks(s, sc.id, TOKEN_PINS), "info", /legal basis: kept in the clear by an older run/));
});

test("warrant: in an instance that seals its order texts, an approved warrant with neither a sealed copy nor a published text after the notice date is a warning too; an empty list of copies is no copy", async () => {
  const sc = await scenario();
  await approveWith(sc, null);
  passNotice(sc);
  await publish(sc);
  const s = clone(await sc.snapshot());
  assert.equal(s.sealedOrders, true, "the instance file has the sealedDocuments map");
  delete s.warrants[0]!.legalSealedFor;
  assert.ok(has(warrantChecks(s, sc.id, TOKEN_PINS), "warn", /legal basis: warrant 1 was approved and its notice date passed, but the instance file has neither a sealed copy nor the published text/));
  s.warrants[0]!.legalSealedFor = [];
  assert.ok(has(warrantChecks(s, sc.id, TOKEN_PINS), "warn", /neither a sealed copy nor the published text/));
  delete s.sealedOrders;
  assert.ok(!warrantChecks(s, sc.id, TOKEN_PINS).some((l) => l.verdict === "warn" && /legal basis/.test(l.text)), "an older instance file, without the map, expects nothing");
});

test("warrant: a published legal basis that does not match its commitment fails, and one public before the notice date is a warning", async () => {
  const sc = await scenario();
  await approveWith(sc, null);
  passNotice(sc);
  await publish(sc);
  await publishTexts(sc);
  const s = clone(await sc.snapshot());
  s.warrants[0]!.legalText = `${LEGAL}, and transfer 2 too`;
  assert.ok(has(warrantChecks(s, sc.id, TOKEN_PINS), "fail", /legal basis: the published text does NOT match the commitment on chain/));
  const t = clone(await sc.snapshot());
  t.warrants[0]!.legalSalt = "00".repeat(32);
  assert.ok(has(warrantChecks(t, sc.id, TOKEN_PINS), "fail", /does NOT match the commitment/));
  const early = clone(await sc.snapshot());
  early.ledgerTime = early.warrants[0]!.warrant.noticeAt - 10;
  assert.ok(has(warrantChecks(early, sc.id, TOKEN_PINS), "warn", /legal basis is public before the notice date/));
});

// Audit of Dec 18, F9: any pin of contracts/warrant was an ok, the gate skeleton and the builds before the internal review's fixes included.
test("setup: only the builds with the internal review's fixes are an ok; superseded builds warn and name what they lack, gate and bench builds fail", async () => {
  const sc = await scenario();
  const s = await sc.snapshot();
  const pins = pinnedBuilds();
  const lineFor = (name: string) => {
    const sha = pins.find((p) => p.name === name)!.sha256;
    return setupChecks({ ...s, wasmSha256: sha }, pins).find((l) => /the instance runs wasm/.test(l.text))!;
  };
  for (const name of ["warrant-skeleton", "warrant-proof-bench"]) {
    const l = lineFor(name);
    assert.equal(l.verdict, "fail", `${name}: ${l.verdict} ${l.text}`);
    assert.match(l.text, new RegExp(`${name}.*not a build for a Warrant instance`));
  }
  for (const name of ["warrant-cycle-1", "warrant-cycle-2", "warrant-phase2", "warrant-phase3"]) {
    const l = lineFor(name);
    assert.equal(l.verdict, "warn", `${name}: ${l.verdict} ${l.text}`);
    // Verification of Dec 20 (round 2), R3: the line names the current build, the end of the chain, and all it lacks.
    assert.match(l.text, new RegExp(`${name}, superseded \\(the current build is warrant-dec20\\): it lacks .*internal review.*audit of Dec 18.*verification of Dec 20`));
    assert.doesNotMatch(l.text, /superseded by warrant-phase4/);
  }
  for (const name of ["warrant-phase4", "warrant-rfc9591", "warrant-reshare"]) {
    const l = lineFor(name);
    assert.equal(l.verdict, "warn", `${name}: ${l.verdict} ${l.text}`);
    assert.match(l.text, new RegExp(`${name}, superseded \\(the current build is warrant-dec20\\): it lacks .*audit of Dec 18.*verification of Dec 20`));
    assert.doesNotMatch(l.text, /superseded by warrant-dec18/);
  }
  for (const name of ["warrant-dec18"]) {
    const l = lineFor(name);
    assert.equal(l.verdict, "warn", `${name}: ${l.verdict} ${l.text}`);
    assert.match(l.text, new RegExp(`${name}, superseded \\(the current build is warrant-dec20\\): it lacks .*verification of Dec 20`));
  }
  for (const name of ["warrant-dec20"]) {
    const l = lineFor(name);
    assert.equal(l.verdict, "ok", `${name}: ${l.verdict} ${l.text}`);
    assert.match(l.text, new RegExp(`a pinned build of deployments/warrant-wasm\\.json \\(${name}, built from commit [0-9a-f]{7}`));
  }
});

// Audit of Dec 18 (cryptography), K4: a published item whose U is not a canonical point threw inside warrantChecks and stopped verify.
test("warrant: a published item with a point that is not canonical is a VIOLATION (BadProof), not an exception", async () => {
  const sc = await scenario();
  await approveWith(sc, "disguise");
  passNotice(sc);
  await publish(sc);
  const b = clone(await sc.snapshot());
  const it = b.warrants[0]!.published.find((p) => p.guardian === 1)!.items[0]!;
  it.u = "ff".repeat(64);
  const lines = warrantChecks(b, sc.id, TOKEN_PINS);
  assert.ok(has(lines, "warn", /VIOLATION guardian 1, slot 0: .*delivery proof does NOT verify \(BadProof/), lines.map((l) => `${l.verdict} ${l.text}`).join("\n"));
  const ev = await evidence(sc);
  const e = clone(await sc.snapshot());
  for (const p of e.warrants[0]!.published) for (const x of p.items) x.v = "ff".repeat(64);
  const r = evidenceChecks(e, ev, TOKEN_PINS);
  assert.equal(r.verdict, "REJECTED");
  assert.ok(has(r.lines, "fail", /no valid published item for this event/));
});

test("authority: a delivered item whose point is not canonical goes to the invalid items, it does not stop the opening with an exception", async () => {
  const sc = await scenario();
  await approveWith(sc, "noncanonical");
  await assert.rejects(openResult(sc.chain, sc.auth, sc.transfers, sc.id), /need 2 valid deliveries, have 1/);
});

// A judge's reading of Dec 24, 2026: a guardian that delivers fewer transfers than the warrant names brings no violation
// on chain, and verify said "trail published" without a word about it.
/** A warrant over transfers 1 and 2, approved by guardians 1 and 2; guardian 2 delivers only the first `n` items of its scope. */
async function shortDelivery(sc: Awaited<ReturnType<typeof scenario>>, n: number): Promise<number> {
  const items = await scopeFromTransfers(sc.transfers, [{ txHash: sc.t1.event.txHash }, { txHash: sc.t2.event.txHash }]);
  const w = await openWarrant(sc.chain, sc.auth, { items, legalText: LEGAL, noticeIn: 120, expiresIn: 100 });
  sc.instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;
  await approveShort(sc, w.id, items, n);
  sc.id = w.id;
  return w.id;
}

test("warrant: a published delivery with fewer transfers than the scope is a warning that names what is missing, never a complete trail", async () => {
  const sc = await scenario();
  await shortDelivery(sc, 1);
  passNotice(sc);
  await publish(sc);
  const lines = warrantChecks(await sc.snapshot(), sc.id, TOKEN_PINS);
  const text = lines.map((l) => `${l.verdict} ${l.text}`).join("\n");
  assert.ok(has(lines, "warn", /guardian 2: its published delivery lacks 1 of the 2 transfers of the scope \(transfer 2[^)]*\)\); the contract records no violation for a missing one/), text);
  assert.ok(!has(lines, "ok", /trail published/), text);
  assert.ok(!lines.some((l) => /guardian 1: its published delivery lacks/.test(l.text)), text);
});

test("authority: a transfer without two valid deliveries stays closed and is named, and the others of the warrant still open", async () => {
  const sc = await scenario();
  await shortDelivery(sc, 1);
  const r = await openResult(sc.chain, sc.auth, sc.transfers, sc.id);
  assert.deepEqual(r.events.map((e) => [e.amount, e.cTransferOk]), [[250_000_000n, true]]);
  assert.deepEqual(r.unopened, [{ event: sc.t2.event, txHash: toHex(sc.t2.event.txHash), from: [1], invalid: [] }]);
});
