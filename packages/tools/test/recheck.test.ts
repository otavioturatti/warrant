/**
 * The page's recheck (site/src/recheck.ts) on snapshots of the in-memory
 * contract: what it counts when data is missing (audit of Dec 18).
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { recheck } from "../../../site/src/recheck.js";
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
