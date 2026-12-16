/**
 * npm run doctor (src/doctor.ts): what it concludes from what it measured.
 * The planner is pure; these facts are the shapes the live probes return.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { LEDGERS_PER_DAY, doctor, plan, type Facts } from "../src/doctor.js";

const day = LEDGERS_PER_DAY;

function facts(over: Partial<Facts> = {}): Facts {
  return {
    node: "22.14.0",
    rpc: { ok: true, passphrase: "Test SDF Network ; September 2015", latest: 6_272_000 },
    friendbot: { ok: true, status: 400 },
    verifier: { id: "CAEYQ5TWWCWHX74KDVMBLUVQY3ZHT7SYXKYVGXWKUQ6VI2FDDAS5HZXS", ok: true },
    entries: [
      { name: "verifier instance", kind: "instance", id: "CAEY", live: true, left: 100 * day },
      { name: "verifier wasm", kind: "code", id: "f6ca", live: true, left: 100 * day, role: "verifier" },
      { name: "Warrant wasm", kind: "code", id: "7b53", live: true, left: 100 * day, role: "warrant" },
    ],
    demo: { exists: false },
    ...over,
  };
}

const has = (lines: { verdict: string; text: string }[], verdict: string, re: RegExp) => lines.some((l) => l.verdict === verdict && re.test(l.text));

test("all healthy: every line ok, nothing to do", () => {
  const p = plan(facts());
  assert.deepEqual(p.actions, []);
  assert.ok(!p.lines.some((l) => l.verdict === "fail"));
  assert.ok(has(p.lines, "ok", /Node 22\.14\.0/));
  assert.ok(has(p.lines, "ok", /testnet RPC/));
  assert.ok(has(p.lines, "ok", /Friendbot/));
  assert.ok(has(p.lines, "ok", /Warrant wasm: live, about 100 days left/));
});

test("old Node, a wrong network or no RPC fail with what to do", () => {
  assert.ok(has(plan(facts({ node: "20.11.1" })).lines, "fail", /Node 22\.12 or newer/));
  assert.ok(has(plan(facts({ rpc: { ok: true, passphrase: "Public Global Stellar Network ; September 2015", latest: 1 } })).lines, "fail", /not the testnet/));
  const down = plan(facts({ rpc: { ok: false, error: "ECONNREFUSED" } }));
  assert.ok(has(down.lines, "fail", /RPC .*ECONNREFUSED/));
  assert.ok(has(down.lines, "info", /--offline/));
  assert.deepEqual(down.actions, []);
});

test("drand relays are reported for information only (sunsets are not in this version)", () => {
  assert.ok(has(plan(facts({ drand: { ok: true } })).lines, "ok", /drand quicknet relay reachable.*not in this version/));
  const p = plan(facts({ drand: { ok: false, error: "timeout" } }));
  assert.ok(has(p.lines, "info", /drand .*timeout.*not needed by the demo.*not in this version/));
  assert.deepEqual(p.actions, []);
});

test("Friendbot down is a warning that points to the offline demo", () => {
  const p = plan(facts({ friendbot: { ok: false, error: "503" } }));
  assert.ok(has(p.lines, "warn", /Friendbot .*503/));
  assert.ok(has(p.lines, "warn", /npm run demo -- --offline/));
});

test("an entry with less than 14 days left is renewed to 30 days", () => {
  const p = plan(facts({ entries: [{ name: "Warrant wasm", kind: "code", id: "7b53", live: true, left: 3 * day, role: "warrant" }] }));
  assert.ok(has(p.lines, "warn", /Warrant wasm: about 3 days left/));
  assert.deepEqual(p.actions, [{ kind: "extend", names: ["Warrant wasm"], ids: [{ kind: "code", id: "7b53" }], to: 30 * day }]);
});

test("an archived or missing code entry is restored, else uploaded again", () => {
  const p = plan(facts({ entries: [{ name: "token wasm", kind: "code", id: "c846", live: false, left: null, role: "token" }] }));
  assert.ok(has(p.lines, "warn", /token wasm: not live/));
  assert.deepEqual(p.actions, [{ kind: "wasm", role: "token" }]);
});

test("an unusable verifier is replaced by a new one with the same five keys", () => {
  const p = plan(facts({ verifier: { id: "CAEY", ok: false, why: "instance not found" } }));
  assert.ok(has(p.lines, "warn", /verifier .*instance not found/));
  assert.ok(p.actions.some((a) => a.kind === "verifier"));
});

test("a demo whose contracts are gone (testnet reset or expiry) is deployed again, and the doctor says so", () => {
  const p = plan(facts({ demo: { exists: true, contract: "CDFG", token: "CBII", contractLive: false, tokenLive: false } }));
  assert.ok(has(p.lines, "warn", /testnet was reset or the demo expired/));
  assert.ok(p.actions.some((a) => a.kind === "redeploy-demo"));
});

test("a live demo gets its instance TTLs checked like the rest", () => {
  const p = plan(facts({ demo: { exists: true, contract: "CDFG", token: "CBII", contractLive: true, tokenLive: true } }));
  assert.ok(has(p.lines, "ok", /demo contracts are live/));
  assert.ok(!p.actions.some((a) => a.kind === "redeploy-demo"));
});

// ---------------------------------------------------------------- read only by default, --fix signs

function run(argv: string[], f: Facts) {
  const out: string[] = [];
  const signed: string[] = [];
  const deps = {
    probe: async () => f,
    repair: async (actions: { kind: string }[]) => {
      out.push("<signing>");
      for (const a of actions) signed.push(a.kind);
      return 0;
    },
    payerAddress: () => "GISSUER",
  };
  return doctor(argv, (l) => out.push(l), deps).then((code) => ({ code, out, signed, text: out.join("\n") }));
}

const lowTtl = () => facts({ entries: [{ name: "Warrant wasm", kind: "code", id: "7b53", live: true, left: 3 * day, role: "warrant" }] });

test("doctor without options only reads: nothing is signed, and it says how to repair", async () => {
  const r = await run([], lowTtl());
  assert.deepEqual(r.signed, []);
  assert.match(r.text, /read only/i);
  assert.match(r.text, /npm run doctor -- --fix/);
  assert.match(r.text, /renew Warrant wasm/);
  assert.doesNotMatch(r.text, /renewing to/);
  assert.equal(r.code, 0);
});

test("doctor --check is still accepted and still only reads", async () => {
  const r = await run(["--check"], lowTtl());
  assert.deepEqual(r.signed, []);
});

test("doctor --fix says what it will sign, and with which account, before signing", async () => {
  const r = await run(["--fix"], lowTtl());
  assert.deepEqual(r.signed, ["extend"]);
  const warnAt = r.out.findIndex((l) => /will sign/.test(l));
  const signAt = r.out.indexOf("<signing>");
  assert.ok(warnAt >= 0 && warnAt < signAt, r.text);
  assert.match(r.out[warnAt]!, /GISSUER/);
  assert.match(r.text, /renew Warrant wasm to 30 days/);
});

test("doctor --fix with nothing to repair signs nothing", async () => {
  const r = await run(["--fix"], facts());
  assert.deepEqual(r.signed, []);
  assert.match(r.text, /all good/);
});

test("a gone demo is redeployed only with --fix", async () => {
  const gone = facts({ demo: { exists: true, contract: "CDFG", token: "CBII", contractLive: false, tokenLive: false } });
  assert.deepEqual((await run([], gone)).signed, []);
  assert.match((await run([], gone)).text, /--fix/);
  assert.deepEqual((await run(["--fix"], gone)).signed, ["redeploy-demo"]);
});
