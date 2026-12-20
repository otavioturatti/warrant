/**
 * The page's recheck (site/src/recheck.ts) on snapshots of the in-memory
 * contract: what it counts when data is missing (audit of Dec 18).
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { PAGE_PINS, recheck } from "../../../site/src/recheck.js";
import { pinnedBuilds } from "../src/facts.js";
import { approveWith, passNotice, publish, scenario } from "./helpers.js";

// F3: in the page the transfers are almost never readable (the browser does not read the token).
test("page recheck: a scope R_e it could not compare with the chain is counted as not checked, never as ok", async () => {
  const sc = await scenario();
  await approveWith(sc, null);
  passNotice(sc);
  await publish(sc);
  const s = { ...(await sc.snapshot()), transfers: [] };
  const r = recheck(s, undefined);
  assert.equal(r.fail, 0);
  assert.equal(r.unchecked, 1, r.lines.filter((l) => /R_e/.test(l.text)).map((l) => `${l.verdict} ${l.text}`).join("\n"));
  assert.ok(!r.lines.some((l) => l.verdict === "ok" && /R_e is the transfer's/.test(l.text)));
});

// F10: with no pin list (no data/archive.js next to the page) the page skipped the code check and still said "Rechecked here".
test("page recheck: an unpinned wasm fails also when the page is given no pin list: the pins are built into the page", async () => {
  const sc = await scenario();
  const s = { ...(await sc.snapshot()), wasmSha256: "ab".repeat(32) };
  for (const r of [recheck(s, []), recheck(s, undefined)]) {
    assert.ok(r.fail > 0, `fail ${r.fail}, ok ${r.ok}: ${r.lines.filter((l) => /wasm/.test(l.text)).map((l) => l.text).join(" | ") || "no wasm line at all"}`);
    assert.ok(r.lines.some((l) => l.verdict === "fail" && /not a pinned build of deployments\/warrant-wasm\.json/.test(l.text)));
  }
});

test("the pins built into the page are the contracts/warrant pins of deployments/warrant-wasm.json, with their roles", () => {
  assert.deepEqual(PAGE_PINS, pinnedBuilds());
});

// Verification of Dec 20, N1: the page took the token the instance file names as the confidential token, unchecked.
test("page recheck: a named token that is not the confidential token fails, and a snapshot with no reading of it is not fully checked", async () => {
  const sc = await scenario();
  await approveWith(sc, null);
  passNotice(sc);
  await publish(sc);
  const s = await sc.snapshot();
  assert.ok(s.tokenWiring, "the reader read the token");
  const good = recheck(s, undefined);
  assert.equal(good.fail + good.unchecked, 0, good.lines.filter((l) => l.verdict !== "ok" && l.verdict !== "info" && l.verdict !== "warn").map((l) => l.text).join("\n"));
  assert.ok(good.lines.some((l) => l.verdict === "ok" && /token CCHZWM\S*: the pinned code of OpenZeppelin's confidential token/.test(l.text)));
  const elsewhere = recheck({ ...s, tokenWiring: { ...s.tokenWiring, verifier: "CBUXL5PPMPQFK43P3EDYLGNNFZZ62BCARPITCNEVTBT62WHZLUEBOI3M" } }, undefined);
  assert.ok(elsewhere.fail > 0 && elsewhere.lines.some((l) => l.verdict === "fail" && /is not one this repository pins/.test(l.text)));
  assert.ok(!elsewhere.lines.some((l) => l.verdict === "ok" && /R_e is the transfer's/.test(l.text)));
  const { tokenWiring: _t, ...older } = s;
  const unread = recheck(older, undefined);
  assert.ok(unread.unchecked > 0 && unread.lines.some((l) => l.verdict === "unchecked" && /no reading of the token/.test(l.text)));
});
