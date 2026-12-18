/**
 * The audit report (src/report.ts): one self-contained HTML file from a
 * snapshot, readable offline, every warrant's timeline, the guardians, the
 * key creation, the costs and the verifier's verdict.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { renderReport } from "../src/report.js";
import type { EventJson, Snapshot, TxJson } from "../src/snapshot.js";
import { sha256 } from "@noble/hashes/sha2";

import { toHex } from "@warrant/core";

import { rejectWarrant } from "../../guardian/src/guardian.js";
import { LEGAL, approveWith, passNotice, publish, publishTexts, scenario } from "./helpers.js";

async function published(): Promise<Snapshot> {
  const sc = await scenario();
  await approveWith(sc, "disguise");
  passNotice(sc);
  await publish(sc);
  return sc.snapshot();
}

const ev = (name: string, topics: unknown[], data: unknown, ledger: number, closedAt: string, txHash: string): EventJson => ({ name, topics, data, ledger, closedAt, txHash });

test("the report is one self-contained HTML file: inline CSS, no script, no external resource", async () => {
  const html = renderReport(await published());
  assert.match(html, /^<!DOCTYPE html>/);
  assert.match(html, /<style>[\s\S]+<\/style>/);
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /<link\b/i);
  assert.doesNotMatch(html, /@import|url\(/i);
  assert.doesNotMatch(html, /src=/i);
  for (const m of html.matchAll(/href="([^"]+)"/g)) assert.match(m[1]!, /^(#|https:\/\/stellar\.expert\/explorer\/testnet\/)/, m[1]);
  assert.doesNotMatch(html, /[\u2013\u2014]/);
});

test("guardians, key creation and the verifier's verdict are in the report", async () => {
  const s = await published();
  const html = renderReport(s);
  for (const g of s.guardians) assert.ok(html.includes(g.address), g.address);
  assert.match(html, /suspended/i);
  assert.match(html, /Key creation/);
  assert.ok(html.includes(s.groupKey!.key.slice(0, 16)));
  assert.match(html, /proof of knowledge/);
  assert.match(html, /registry/i);
  assert.match(html, /\d+ facts? checked/);
  assert.match(html, /0 failed/);
});

test("each warrant has its state, scope, deliveries, violations and a timeline", async () => {
  const s = await published();
  const html = renderReport(s);
  assert.match(html, /Warrant 1/);
  assert.match(html, /Published/);
  assert.match(html, /WrongPoint/);
  assert.match(html, /Timeline/);
  for (const what of [/opened/i, /approved/i, /delivered/i, /scope revealed/i, /published/i, /violation/i]) assert.match(html, what);
  assert.ok(html.includes(s.warrants[0]!.warrant.scopeHash.slice(0, 16)));
});

test("timeline entries from contract events link to their transactions on stellar.expert", async () => {
  const s = await published();
  const tx = "ab".repeat(32);
  s.events = [
    ev("warrant_opened", [1], { authority: s.warrants[0]!.warrant.authority }, 100, "2026-12-15T22:33:48Z", tx),
    ev("warrant_vote", [1], { guardian: 2, approve: true }, 101, "2026-12-15T22:33:58Z", "cd".repeat(32)),
    ev("warrant_late", [1], { notice_at: 1, unpublished: [1, 2] }, 150, "2026-12-15T22:40:00Z", "ef".repeat(32)),
    ev("guardian_suspended", [2], { warrant: 1 }, 160, "2026-12-15T22:41:00Z", "01".repeat(32)),
  ];
  const html = renderReport(s);
  assert.ok(html.includes(`https://stellar.expert/explorer/testnet/tx/${tx}`));
  assert.match(html, /guardian 2 voted yes/i);
  assert.match(html, /LATE/);
  assert.match(html, /guardian 2 suspended/i);
  // Index 0: a guardian that had left, named by its address.
  s.events.push(ev("guardian_suspended", [0], { address: "G" + "L".repeat(55), warrant: 1 }, 170, "2026-12-15T22:42:00Z", "02".repeat(32)));
  const again = renderReport(s);
  assert.doesNotMatch(again, /guardian 0 suspended/i);
  assert.match(again, /a guardian that left \(GLLLLL\.\.\.LLLLLL\) suspended by address/);
});

test("costs: every transaction with its fee in XLM, and the total", async () => {
  const s = await published();
  const t = (hash: string, fn: string, fee: string, who: string): TxJson => ({ hash, ledger: 1, closedAt: "2026-12-15T22:00:00Z", fn, source: "G", feeCharged: fee, who });
  s.txs = [t("aa".repeat(32), "open_warrant", "100000", "authority"), t("bb".repeat(32), "approve", "23456", "guardian 1")];
  const html = renderReport(s);
  assert.match(html, /Costs/);
  assert.match(html, /0\.01/);
  assert.match(html, /0\.0023456/);
  assert.match(html, /0\.0123456/);
});

test("the legal basis reads as sealed before the notice date, and as published with its commitment checked after", async () => {
  const sc = await scenario();
  await approveWith(sc, null);
  const before = renderReport(await sc.snapshot());
  assert.match(before, /<dt>Legal basis<\/dt><dd>commitment <span class="mono">[0-9a-f]{8}/);
  assert.match(before, /sealed to the guardians until the notice date/);
  assert.ok(!before.includes(LEGAL), "no order text in the report before the notice date");
  passNotice(sc);
  await publish(sc);
  await publishTexts(sc);
  const after = renderReport(await sc.snapshot());
  assert.ok(after.includes(LEGAL));
  assert.match(after, /published at the notice date; with its salt it opens the commitment/);
  const s = await sc.snapshot();
  s.warrants[0]!.legalText = "Example Court, testnet fiction: another order";
  assert.match(renderReport(s), /does NOT match its commitment/);
});

test("after the notice date: an approved warrant's unpublished text is flagged; a rejected warrant's stays sealed, plainly", async () => {
  const sc = await scenario();
  await approveWith(sc, null);
  passNotice(sc);
  await publish(sc);
  const late = renderReport(await sc.snapshot());
  assert.match(late, /<span class="bad">the warrant was approved and the notice date passed, but the authority has not published the text<\/span>/);
  const rj = await scenario();
  await rejectWarrant(rj.ctxs[1]!, rj.id, () => {});
  await rejectWarrant(rj.ctxs[2]!, rj.id, () => {});
  passNotice(rj);
  await publishTexts(rj);
  const kept = renderReport(await rj.snapshot());
  assert.match(kept, /<span class="muted">\(the warrant was rejected: its text stays sealed; only this salted commitment is public\)<\/span>/);
  assert.doesNotMatch(kept, /has not published/);
  assert.ok(!kept.includes(LEGAL));
});

test("the report: a plain SHA-256 text before the notice date is public too early, and an empty list of sealed copies is no copy", async () => {
  const sc = await scenario();
  const s = await sc.snapshot();
  const w = s.warrants[0]!;
  w.warrant.legalBasisHash = toHex(sha256(new TextEncoder().encode(LEGAL)));
  w.legalText = LEGAL;
  delete w.legalSalt;
  s.ledgerTime = w.warrant.noticeAt - 10;
  assert.match(renderReport(s), /<span class="bad">public before the notice date: it tips off the target<\/span>/);
  const ap = await scenario();
  await approveWith(ap, null);
  passNotice(ap);
  await publish(ap);
  const t = await ap.snapshot();
  t.warrants[0]!.legalSealedFor = [];
  delete t.sealedOrders;
  assert.doesNotMatch(renderReport(t), /has not published|neither a sealed copy/);
  t.sealedOrders = true;
  assert.match(renderReport(t), /<span class="bad">the warrant was approved and the notice date passed, but the instance file has neither a sealed copy nor the published text<\/span>/);
});

test("text from the chain or the instance file is escaped", async () => {
  const s = await published();
  s.warrants[0]!.legalText = `<img src=x onerror=alert(1)> & "quotes"`;
  s.guardians[0]!.label = "<b>guardian</b>";
  const html = renderReport(s);
  assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt; &amp; &quot;quotes&quot;"));
  assert.ok(html.includes("&lt;b&gt;guardian&lt;/b&gt;"));
  assert.doesNotMatch(html, /<img/);
});

test("the same snapshot gives the same report, and an empty instance still renders", async () => {
  const s = await published();
  assert.equal(renderReport(s), renderReport(s));
  const sc = await scenario();
  const empty = await sc.snapshot();
  empty.warrants = [];
  const html = renderReport(empty);
  assert.match(html, /No warrant yet/);
});

test("the timeline names the events of the gaps contract: extension requests and on-chain proof checks", async () => {
  const sc = await scenario();
  await approveWith(sc, "disguise");
  passNotice(sc);
  await publish(sc);
  const s = await sc.snapshot();
  const t = s.events[s.events.length - 1]!;
  s.events.push(
    { ...t, name: "extension_requested", topics: [sc.id], data: { new_notice_at: s.warrants[0]!.warrant.noticeAt + 3600, order_hash: "ab".repeat(32) } },
    { ...t, name: "item_checked", topics: [sc.id], data: { guardian: 1, slot: 0, valid: true } },
    { ...t, name: "item_checked", topics: [sc.id], data: { guardian: 2, slot: 1, valid: false } },
  );
  const html = renderReport(s);
  assert.match(html, /the authority asked to move the notice date to /);
  assert.match(html, /guardian 1&#39;s item 0 checked on chain: the proof verifies/);
  assert.match(html, /guardian 2&#39;s item 1 checked on chain: the proof does NOT verify/);
});

test("costs: a short payer name such as guardian 3 stays on one line", async () => {
  const sc = await scenario();
  const s = await sc.snapshot();
  s.txs = [{ hash: "ab".repeat(32), ledger: 1, closedAt: "2026-12-16T01:00:00Z", fn: "post_dkg", source: s.guardians[2]!.address, feeCharged: "100", who: "guardian 3" } as TxJson];
  assert.match(renderReport(s), /<td class="nw">guardian 3<\/td>/);
});
