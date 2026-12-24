/**
 * What the page says about each instance and each warrant, built from the
 * archive in the repository: the votes, deliveries, violations, LATE flags,
 * extensions and registry bindings the chain recorded, each step with its
 * transaction, and a plain sentence for every event the contract emits.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { orderCommitment, toHex } from "@warrant/core";

import type { InstanceRecord } from "../src/archive.js";
import { describe as describeEvent, instanceView, totals, warrantOf } from "../src/model.js";
import { REPO_ROOT } from "../src/paths.js";
import { outcomeParts } from "../src/render.js";
import { RUNS } from "../src/runs.js";
import { loadArchive } from "../src/snapshot-cli.js";

const archive = loadArchive()!;
const view = (prefix: string) => {
  const c = Object.keys(archive.records).find((k) => k.startsWith(prefix))!;
  const run = RUNS.find((r) => r.contract === c)!;
  return instanceView(archive.records[c]!, { pins: archive.pins, ...(run.labels ? { labels: run.labels } : {}), ...(run.documents ? { documents: run.documents } : {}) });
};
const TX = /^[0-9a-f]{64}$/;

test("the full demo's warrant: two deliveries, LATE, the moved notice date and guardian 2's WrongPoint, each with its transaction", () => {
  const v = view("CBIVJ4Q4");
  assert.equal(v.build.name, "warrant-phase4");
  assert.equal(v.mode, "V080");
  assert.equal(v.registryHoldsGroupKey, true);
  assert.equal(v.publicTrail, true);
  assert.deepEqual(v.confirmedBy, [1, 2, 3]);
  assert.match(v.keySetTx ?? "", TX);
  assert.equal(v.guardians.find((g) => g.index === 2)!.suspended, true);
  assert.equal(v.warrants.length, 1);
  const w = v.warrants[0]!;
  assert.equal(w.state, "Published");
  assert.equal(w.tone, "bad");
  assert.equal(w.authorityLabel, "Example Court (testnet fiction)");
  assert.match(w.legalText ?? "", /Demo only, not a real order/);
  assert.deepEqual(w.guardians.map((g) => [g.vote, g.delivered, g.published, g.violations]), [
    ["approved", true, true, []],
    ["approved", true, true, ["WrongPoint"]],
    [null, false, false, []],
  ]);
  assert.equal(w.openable, true);
  assert.deepEqual(w.violations.map((x) => [x.guardian, x.kind]), [[2, "WrongPoint"]]);
  assert.match(w.violations[0]!.txHash ?? "", TX);
  assert.ok(w.late);
  assert.match(w.late!.txHash ?? "", TX);
  assert.equal(w.extensions.length, 1);
  assert.ok(w.noticeAt! > w.originalNoticeAt!);
  assert.ok(w.checks.length >= 1);
  for (const s of w.steps) {
    assert.match(s.txHash, TX);
    assert.doesNotMatch(s.text, /^Contract event/);
  }
  assert.ok(w.steps.some((s) => s.event === "scope_violation" && s.tone === "bad"));
});

test("the #983 run shows Bound mode, the registry's binding to this contract and the proof of possession", () => {
  const v = view("CAX2FGFY");
  assert.equal(v.mode, "Bound");
  assert.equal(v.boundToThis, true);
  assert.equal(v.registryHoldsGroupKey, true);
  assert.ok(v.ceremony.some((s) => s.event === "pop_complete"));
  assert.equal(v.warrants.length, 1);
  assert.equal(v.warrants[0]!.state, "Published");
});

test("the silent-guardian run blames the guardian that committed and never responded", () => {
  const v = view("CAUKTL2V");
  assert.ok(v.ceremony.some((s) => s.event === "pop_silent"));
  assert.ok(v.guardians.some((g) => g.popBlamed));
});

test("an older build's warrants come from its picked fields and trail: violations, a refusal and LATE", () => {
  const v = view("CCZYXO4H");
  assert.equal(v.format, "older");
  assert.deepEqual(v.warrants.map((w) => w.state), ["Published", "Rejected", "Late"]);
  assert.deepEqual(v.warrants[0]!.violations.map((x) => [x.guardian, x.kind]), [[2, "OutOfScope"], [2, "BadProof"]]);
  assert.equal(v.warrants[1]!.openable, false);
  assert.ok(v.warrants[2]!.late);
});

test("the register's totals are the archive's", () => {
  const views = RUNS.map((r) => ({ role: "demo" as const, view: instanceView(archive.records[r.contract]!, { pins: archive.pins }) }));
  // With the redistribution of Dec 18 (CBDJIMI5): one more instance and one more warrant, LATE since nobody published its trail.
  // With the runs of Dec 20 on warrant-dec20: the demo (CAN5N2NQ: one warrant, LATE, guardian 2's WrongPoint) and the redistribution (CAZGCHWE: one warrant, LATE).
  assert.deepEqual(totals(views), { instances: 12, warrants: 20, violations: 5, late: 7, rejected: 4 });
});

test("every event of INTERFACE.md section 7 has its own sentence, and the warrant events are filed under their warrant", () => {
  const iface = readFileSync(join(REPO_ROOT, "contracts/warrant/INTERFACE.md"), "utf8");
  const section = iface.slice(iface.indexOf("## 7. Events"), iface.indexOf("## 8."));
  const names = [...section.matchAll(/^\| `([a-z0-9_]+)` \|/gm)].map((m) => m[1]!);
  assert.ok(names.length >= 33, names.join(", "));
  const authority = "GCLQL24F55WG2AUXJEAYY76EQ5DLZTK2OUTHK367DTJL43C66AUOPVBZ";
  for (const name of names) {
    const topics = name.startsWith("authority_") ? [authority] : [3, 2];
    const d = describeEvent({ name, txHash: "00".repeat(32), ledger: 1, closedAt: "2026-12-16T00:00:00Z", topics, data: {} }, { authority: (a) => a });
    assert.doesNotMatch(d.text, /^Contract event/, name);
    assert.doesNotMatch(d.text, /undefined|NaN|\[object/, `${name}: ${d.text}`);
  }
  for (const name of names.filter((x) => /^(warrant_|delivery_|scope_|extension_|notice_|item_)/.test(x))) {
    assert.equal(warrantOf({ name, txHash: "", ledger: 1, closedAt: "", topics: [5], data: {} }), 5, name);
  }
  assert.equal(warrantOf({ name: "guardian_suspended", txHash: "", ledger: 1, closedAt: "", topics: [2], data: { warrant: 7 } }), 7);
  // Index 0: the guardian had left; the event names its address.
  const left = "G" + "L".repeat(55);
  const gone = describeEvent({ name: "guardian_suspended", txHash: "", ledger: 1, closedAt: "", topics: [0], data: { address: left, warrant: 7 } }, { authority: (a) => a });
  assert.doesNotMatch(gone.text, /Guardian 0/);
  assert.match(gone.text, /^A guardian that left, GLLLLLLL\.\.\.LLLLLL, is suspended by address for its violation in warrant 7/);
});

test("a LATE flag names the approvers that never delivered, when the contract records them (audit C2); an older event without the field reads as before", () => {
  const late = (data: Record<string, unknown>) => describeEvent({ name: "warrant_late", txHash: "", ledger: 1, closedAt: "", topics: [4], data }, { authority: (a) => a }).text;
  const now = late({ notice_at: 1, unpublished: [1, 3], undelivered: [2] });
  assert.match(now, /unpublished deliveries of guardians 1 and 3/);
  assert.match(now, /guardian 2 approved and never delivered/);
  const before = late({ notice_at: 1, unpublished: [1, 2] });
  assert.doesNotMatch(before, /never delivered/);
  assert.equal(late({ notice_at: 1, unpublished: [], undelivered: [] }), "LATE recorded: nothing was published by the notice date plus its grace");
});

test("a legal basis reads as sealed before the notice date, then as published and checked against its commitment, and a text that does not open it is flagged", () => {
  const c = Object.keys(archive.records).find((k) => k.startsWith("CBIVJ4Q4"))!;
  const make = (edit: (r: InstanceRecord) => void) => {
    const r = JSON.parse(JSON.stringify(archive.records[c]!)) as InstanceRecord;
    edit(r);
    return instanceView(r, { pins: archive.pins }).warrants[0]!;
  };
  const text = "Example Court, testnet fiction: order 2026-12-17/sealed";
  const salt = new Uint8Array(32).fill(7);
  const commitment = toHex(orderCommitment(salt, text));
  const sealed = make((r) => {
    const w = r.snapshot!.warrants[0]!;
    w.warrant.legalBasisHash = commitment;
    delete w.legalText;
    w.legalSealedFor = [1, 2, 3];
    r.readAt.ledgerTime = w.warrant.noticeAt - 60;
  });
  assert.equal(sealed.legalState, "sealed");
  assert.equal(sealed.legalText, null);
  const published = make((r) => {
    const w = r.snapshot!.warrants[0]!;
    w.warrant.legalBasisHash = commitment;
    w.legalText = text;
    w.legalSalt = toHex(salt);
  });
  assert.equal(published.legalState, "published");
  assert.equal(published.legalText, text);
  const forged = make((r) => {
    const w = r.snapshot!.warrants[0]!;
    w.warrant.legalBasisHash = commitment;
    w.legalText = `${text}, and more`;
    w.legalSalt = toHex(salt);
  });
  assert.equal(forged.legalState, "mismatch");
  const early = make((r) => {
    const w = r.snapshot!.warrants[0]!;
    w.warrant.legalBasisHash = commitment;
    w.legalText = text;
    w.legalSalt = toHex(salt);
    r.readAt.ledgerTime = w.warrant.noticeAt - 60;
  });
  assert.equal(early.legalState, "early");
  assert.equal(view("CBIVJ4Q4").warrants[0]!.legalState, "legacy", "the recorded demo kept its text in the clear under the plain SHA-256");
});

test("after the notice date a legal basis still sealed reads as unpublished (a warning) for an approved warrant, and as sealed for good, a normal state, for a rejected one", () => {
  const c = Object.keys(archive.records).find((k) => k.startsWith("CBTVBT2P"))!;
  const r = JSON.parse(JSON.stringify(archive.records[c]!)) as InstanceRecord;
  for (const w of r.snapshot!.warrants) {
    delete w.legalText;
    delete w.legalSalt;
  }
  const v = instanceView(r, { pins: archive.pins });
  assert.deepEqual(v.warrants.map((w) => [w.id, w.state, w.legalState, w.legalText]), [
    [1, "Published", "unpublished", null],
    [2, "Rejected", "unapproved", null],
    [3, "Open", "sealed", null],
  ]);
});

test("a plain SHA-256 text before the notice date reads as early; an empty list of sealed copies is no copy, unless the instance seals its texts", () => {
  const c = Object.keys(archive.records).find((k) => k.startsWith("CBIVJ4Q4"))!;
  const r = JSON.parse(JSON.stringify(archive.records[c]!)) as InstanceRecord;
  r.readAt.ledgerTime = r.snapshot!.warrants[0]!.warrant.noticeAt - 60;
  assert.equal(instanceView(r, { pins: archive.pins }).warrants[0]!.legalState, "early");
  const t = JSON.parse(JSON.stringify(archive.records[c]!)) as InstanceRecord;
  const w = t.snapshot!.warrants[0]!;
  delete w.legalText;
  w.legalSealedFor = [];
  assert.equal(instanceView(t, { pins: archive.pins }).warrants[0]!.legalState, null);
  t.snapshot!.sealedOrders = true;
  assert.equal(instanceView(t, { pins: archive.pins }).warrants[0]!.legalState, "unpublished");
});

test("the sealed-orders run: the legal bases published at their notice dates open their commitments, and warrant 3's stays sealed", () => {
  const v = view("CBTVBT2P");
  assert.deepEqual(v.warrants.map((w) => [w.id, w.state, w.legalState]), [
    [1, "Published", "published"],
    [2, "Rejected", "unapproved"],
    [3, "Open", "sealed"],
  ]);
  assert.equal(v.warrants[1]!.legalText, null, "the refused warrant's text stays sealed");
  assert.match(v.warrants[0]!.legalText ?? "", /order 2026-12-17\/tipoff-1$/);
  assert.equal(v.warrants[2]!.legalText, null);
  assert.equal(v.warrants[0]!.extensions.length, 1);
});

// A judge's reading of Dec 24, 2026: a revealed scope with a delivery still unpublished was stamped in green.
test("a revealed scope with a delivery not published yet is a warning that names the guardian, in the state read and in the one built from events", () => {
  const c = Object.keys(archive.records).find((k) => k.startsWith("CBTVBT2P"))!;
  const r = JSON.parse(JSON.stringify(archive.records[c]!)) as InstanceRecord;
  const w = r.snapshot!.warrants.find((x) => x.id === 1)!;
  const [first, second] = w.warrant.delivered;
  w.warrant.published = [first!];
  w.status.state = "Revealed";
  const v = instanceView(r, { pins: archive.pins }).warrants.find((x) => x.id === 1)!;
  assert.equal(v.tone, "warn");
  assert.deepEqual(outcomeParts(v).slice(0, 1).map((p) => [p.text, p.tone]), [[`Revealed, guardian ${second} has not published`, "warn"]]);
  // With no state entry, the events decide: one delivery published out of two is not "Published".
  const e = JSON.parse(JSON.stringify(archive.records[c]!)) as InstanceRecord;
  e.snapshot!.warrants = [];
  e.snapshot!.events = e.snapshot!.events.filter((x) => !(x.name === "delivery_published" && warrantOf(x) === 1 && Number((x.data as { guardian: unknown }).guardian) === second));
  assert.equal(instanceView(e, { pins: archive.pins }).warrants.find((x) => x.id === 1)!.state, "Revealed");
});
