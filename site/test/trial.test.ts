/**
 * "Open one transfer yourself": the part of the page where the visitor plays
 * the court and two guardians. The cryptography is the product's own, run in
 * the page: these tests check that two parts open the named transfer, that
 * one part or another transfer does not open, and that the page says so.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { useDocument } from "../src/dom.js";
import { PAGE_PATH } from "../src/paths.js";
import { newTrial, type Movement } from "../src/trial.js";
import { mountTrial } from "../src/trial-view.js";

import { FakeDocument, type FakeElement } from "./fake-dom.js";

const MOVES: Movement[] = [
  { from: "Ana", to: "Bruno", amount: 12_500_000_000n, before: 90_000_000_000n },
  { from: "Clara", to: "Davi", amount: 1n, before: 30_000_000n },
  { from: "Elisa", to: "Ana", amount: 0n, before: 5n },
];

test("any two guardians open exactly the named transfer: its amount and the sender's balance after it", () => {
  for (const [named, pair] of [[0, [1, 2]], [1, [3, 1]], [2, [2, 3]]] as const) {
    const t = newTrial(MOVES);
    t.name(named);
    for (const g of pair) assert.equal(t.deliver(g), true, `guardian ${g}'s proof checks`);
    assert.deepEqual(t.attempt(named), { ok: true, amount: MOVES[named]!.amount, balance: MOVES[named]!.before - MOVES[named]!.amount });
  }
});

test("one part opens nothing, and the two parts of the named transfer open no other", () => {
  const t = newTrial(MOVES);
  t.name(0);
  assert.deepEqual(t.attempt(0), { ok: false }, "no part at all");
  t.deliver(2);
  assert.deepEqual(t.attempt(0), { ok: false }, "one part");
  t.deliver(3);
  assert.equal(t.attempt(0).ok, true);
  assert.deepEqual([t.attempt(1), t.attempt(2)], [{ ok: false }, { ok: false }]);
});

test("a guardian delivers only on a warrant, and only once; a warrant names one transfer", () => {
  const t = newTrial(MOVES);
  assert.throws(() => t.deliver(1), /no warrant/);
  t.name(1);
  assert.throws(() => t.name(0), /already/);
  t.deliver(1);
  assert.throws(() => t.deliver(1), /already/);
  assert.throws(() => t.deliver(4), /no guardian 4/);
  assert.deepEqual(t.delivered(), [1]);
});

test("the page walks the visitor through it: name, one part, two parts, the others stay closed, start again", () => {
  const doc = new FakeDocument();
  useDocument(doc as unknown as Document);
  const body = doc.createElement("div");
  doc.body.appendChild(body);
  let made = 0;
  mountTrial(body as unknown as HTMLElement, () => (made++, newTrial(MOVES)));
  const text = () => body.textContent;
  const button = (label: RegExp): FakeElement => {
    const b = body.all().find((e) => e.tagName === "button" && label.test(e.getAttribute("aria-label") ?? e.textContent));
    assert.ok(b, `no button ${label} in: ${text()}`);
    return b;
  };

  assert.match(text(), /Step 1 of 3/);
  assert.doesNotMatch(text(), /1,250\.00/, "no amount is shown before it is opened");
  button(/Name transfer 1/).click();
  assert.match(text(), /Step 2 of 3/);
  button(/Approve as guardian 1/).click();
  assert.match(text(), /opens nothing/);
  assert.doesNotMatch(text(), /1,250\.00/);
  button(/Approve as guardian 3/).click();
  assert.match(text(), /Step 3 of 3/);
  assert.match(text(), /1,250\.00/);
  assert.match(text(), /balance right after it, 7,750\.00/);
  button(/Try the other transfers/).click();
  assert.equal(body.byClass("try-still").length, MOVES.length - 1);
  assert.match(text(), /Two guardians who agree to cheat/);
  button(/Start again/).click();
  assert.equal(made, 2);
  assert.match(text(), /Step 1 of 3/);
});

test("a browser that cannot run it gets a sentence, not a broken page", () => {
  const doc = new FakeDocument();
  useDocument(doc as unknown as Document);
  const body = doc.createElement("div");
  mountTrial(body as unknown as HTMLElement, () => {
    throw new Error("no random numbers");
  });
  assert.match(body.textContent, /could not run in this browser \(no random numbers\)/);
});

test("site/index.html has the section, says what is real in it, and links to it from the top", () => {
  const html = readFileSync(PAGE_PATH, "utf8");
  assert.match(html, /id="try-body"/);
  assert.match(html, /href="#try"/);
  assert.match(html, /Nothing here touches the chain/);
});
