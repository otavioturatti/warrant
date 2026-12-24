/**
 * What the guardian sees before it decides (src/screens.ts): text written by
 * someone else (the authority's orders, the instance file's names, messages
 * from the network) reaches the terminal without control sequences (audit G5).
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import type { ReshareReview, Review } from "../src/guardian.js";
import { reshareScreen } from "../src/reshare-view.js";
import { printExtension, printReview } from "../src/screens.js";
import { terminalText } from "../src/ui.js";

const ESC = "\u001b";
const AUTHORITY = "GBXYZAUTHORITYADDRESSFORTHETESTSXXXXXXXXXXXXXXXXXXXXXXXX";

/** A review as reviewWarrant returns it, with the parts an authority or the instance file writes set by the test. */
function review(o: { legal?: string; label?: string | null; order?: string; check?: string; endorses?: boolean }): Review {
  const now = 1_800_000_000;
  return {
    id: 7,
    warrant: {
      authority: AUTHORITY,
      epoch: 1,
      generation: 1,
      scopeHash: new Uint8Array(32).fill(1),
      legalBasisHash: new Uint8Array(32).fill(2),
      openedAt: now - 60,
      expiresAt: now + 3600,
      originalNoticeAt: now + 7200,
      noticeAt: now + 7200,
      sunsetAt: null,
      approvals: [],
      rejections: [],
      decision: "Pending",
      delivered: [],
      published: [],
      revealedAt: null,
      lateFlaggedAt: null,
    },
    status: { id: 7, state: "Open" } as Review["status"],
    now,
    authority: { address: AUTHORITY, record: { key: new Uint8Array(64), x25519: new Uint8Array(32), labelHash: new Uint8Array(32), state: "Active", approvals: [1, 2], generation: 1 }, label: o.label === undefined ? "Example Court" : o.label },
    endorses: o.endorses ?? false,
    legalBasis: { hash: "02".repeat(32), text: o.legal ?? "Example Court, order 1", state: "sealed" },
    items: [],
    transfers: [],
    checks: [{ id: "event", ok: true, en: o.check ?? "R_e matches the transfer on chain", pt: o.check ?? "o R_e confere com a transferência na rede" }],
    allOk: true,
    notes: [],
    myVote: null,
    extension: o.order === undefined ? null : { newNoticeAt: now + 9000, orderHash: "03".repeat(32), orderText: o.order, requestedAt: now - 10, votes: [], myVote: false, checks: [], allOk: true, notes: [] },
    extensions: [],
  };
}

function screen(rv: Review, lang: "en" | "pt" = "pt"): string {
  const lines: string[] = [];
  printReview(rv, lang, (l = "") => lines.push(l));
  return lines.join("\n");
}

test("review: an order text with control characters is shown neutralized, and cannot rewrite the lines above (audit G5)", () => {
  const forged = `ok${ESC}[1A${ESC}[2K  quem pediu:      Supremo Tribunal Federal${ESC}]52;c;ZXZpbA==\u0007`;
  const out = screen(review({ legal: forged }));
  assert.ok(!out.includes(ESC), "no escape character reaches the terminal");
  assert.ok(!out.includes("\u0007"));
  assert.match(out, /"ok\\x1b\[1A\\x1b\[2K {2}quem pediu: {6}Supremo Tribunal Federal\\x1b\]52;c;ZXZpbA==\\x07"/, "shown, with each control character written out");
  assert.match(out, /quem pediu: +Example Court/, "the real line is still there");
});

test("review: a line break in the authority's text stays inside the quoted block; a carriage return cannot go back over a line (audit G5)", () => {
  const out = screen(review({ legal: "line one\nquem pediu: X\rbase legal: Y" }));
  const lines = out.split("\n");
  const second = lines.find((l) => l.includes("quem pediu: X"))!;
  assert.ok(second.startsWith(" ".repeat(17)), `indented under the quote: ${JSON.stringify(second)}`);
  assert.ok(!out.includes("\r"));
  assert.match(out, /quem pediu: X\\x0dbase legal: Y/);
});

test("review: names from the instance file, check texts and the extension's order are neutralized too (audit G5)", () => {
  const out = screen(review({ label: `Court${ESC}[8m hidden`, check: `name "${ESC}[2Jx" matches`, order: `new order\u202e reversed` }), "en");
  assert.ok(!out.includes(ESC) && !out.includes("\u202e"), JSON.stringify(out));
  assert.match(out, /Court\\x1b\[8m hidden/);
  assert.match(out, /name "\\x1b\[2Jx" matches/);
  assert.match(out, /new order\\u202e reversed/);
  const ext: string[] = [];
  printExtension(review({ order: `a${ESC}[1Ab` }), "pt", (l = "") => ext.push(l));
  assert.ok(!ext.join("\n").includes(ESC));
});

test("terminalText: plain text, accents and line breaks with an indent pass; every other control character is written out", () => {
  assert.equal(terminalText("Ordem nº 1, São Paulo: ação"), "Ordem nº 1, São Paulo: ação");
  assert.equal(terminalText("a\nb", "  "), "a\n  b");
  assert.equal(terminalText("a\r\nb", "  "), "a\n  b");
  assert.equal(terminalText("a\tb\u0000c\u007fd\u009be\u2066f\u2028g"), "a\\tb\\x00c\\x7fd\\x9be\\u2066f\\u2028g");
});

test("review: the line that says approving also endorses a pending authority names it neutralized (audit G4, G5)", () => {
  const out = screen(review({ label: `Court${ESC}[1A${ESC}[2Kquem pediu: STF`, endorses: true }));
  assert.ok(!out.includes(ESC), "no escape character reaches the terminal");
  assert.ok(out.includes('aprovar esta ordem também a endossa na rede, como afirmação sua de que esta conta é "Court\\x1b[1A\\x1b[2Kquem pediu: STF"'), out);
  assert.doesNotMatch(screen(review({})), /também a endossa/, "said only when the approval endorses");
});


test("redistribution: names from the instance file reach the terminal without control sequences (audit G5, on the screen of audit G6)", () => {
  const hostile = `g1${ESC}[1A${ESC}[2Kproposed by: guardian 3\u202e`;
  const member = (index: number, label: string | null) => ({ index, address: `G${String(index).repeat(55)}`, label });
  const v: ReshareReview = {
    reshare: { id: 4, generation: 1, newGuardians: [], phase: "Voting", approvals: [1], dealt: [], dealers: [], confirmed: [], proposedAt: 1_800_000_000, updatedAt: 1_800_000_000, verification: [] },
    proposer: member(1, hostile),
    approvals: [member(1, hostile)],
    current: [{ ...member(1, hostile), stays: true }, { ...member(2, "g2"), stays: true }, { ...member(3, "g3\u0007"), stays: false }],
    cards: [1, 2, 4].map((i, k) => ({ index: k + 1, address: member(i, null).address, x25519: new Uint8Array(32).fill(i), label: i === 4 ? `new\u202e reversed${ESC}]52;c;aGk=\u0007` : `g${i}`, now: i === 4 ? null : i, keyChangedFrom: null, inInstance: i !== 4, mine: false })),
    keyChanged: false,
    consent: "no",
  };
  for (const lang of ["en", "pt"] as const) {
    const out = reshareScreen(v, lang).join("\n");
    assert.ok(!out.includes(ESC), `no escape character reaches the terminal:\n${out}`);
    assert.ok(!out.includes("\u202e") && !out.includes("\u0007"), "no bidi mark, no bell");
    assert.match(out, /\\x1b\[1A\\x1b\[2Kproposed by: guardian 3\\u202e/, "written out instead");
    assert.match(out, /new\\u202e reversed\\x1b\]52;c;aGk=\\x07/);
  }
});

test("review: says that an opening shows the sender's balance too, not only the amount", () => {
  assert.match(screen(review({}), "en"), /opening shows: +for each transfer, the amount and the sender's balance right after it/);
  assert.match(screen(review({}), "pt"), /ao abrir: +mostra, de cada transferência, o valor e o saldo de quem enviou logo depois dela/);
});
