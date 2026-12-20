/**
 * npm run verify judges the token that the instance file or --token names,
 * with the rules of the guardians' review (chain/token-rules.ts): a token
 * named is not a token confirmed (verification of Dec 20, N1). Until then a
 * contract that emits transfer events of its own, with a real transfer's R_e
 * and a C_transfer of its choice, gave "ok" on the scope's R_e and on the
 * opening of an evidence package, and no line said the token was not checked.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { StrKey } from "@stellar/stellar-sdk";
import { tokenPins, type TokenWiring } from "@warrant/chain";

import { evidenceChecks, setupChecks, warrantChecks, type CheckLine } from "../src/checks.js";
import { collect } from "../src/collect.js";
import { REPO_ROOT } from "../src/infra.js";
import type { Snapshot } from "../src/snapshot.js";
import { approveWith, evidence, passNotice, publish, scenario } from "./helpers.js";

const PINS = tokenPins(REPO_ROOT);
const VERIFIER = "CAEYQ5TWWCWHX74KDVMBLUVQY3ZHT7SYXKYVGXWKUQ6VI2FDDAS5HZXS";
const OTHER = StrKey.encodeContract(Buffer.alloc(32, 9));
const has = (lines: CheckLine[], verdict: CheckLine["verdict"], re: RegExp) => lines.some((l) => l.verdict === verdict && re.test(l.text));
const RE_OK = /the scope's R_e is the transfer's R_e on chain/;

/** The pinned token, wired to the snapshot's registry and to the shared testnet verifier, as the network shows it. */
const wired = (s: Snapshot): TokenWiring => ({
  token: { kind: "wasm", sha256: PINS.tokenWasm[0]! },
  auditor: s.registry,
  verifier: VERIFIER,
  verifierExecutable: { kind: "wasm", sha256: PINS.verifierWasm[0]! },
  verifierHasAdmin: false,
  verifierRoles: [],
  verificationKeys: { ...PINS.verificationKeys },
});

/** A warrant approved, delivered and published, its snapshot, and the authority's evidence package. */
async function published() {
  const sc = await scenario();
  await approveWith(sc, null);
  passNotice(sc);
  await publish(sc);
  return { sc, s: await sc.snapshot(), ev: await evidence(sc) };
}

for (const [name, change, why] of [
  ["a token that runs other code", (w: TokenWiring): TokenWiring => ({ ...w, token: { kind: "wasm", sha256: "ab".repeat(32) } }), /token CCHZWM\S* runs wasm (ab)+, not the pinned code of OpenZeppelin's confidential token/],
  ["the pinned token wired to another registry", (w: TokenWiring): TokenWiring => ({ ...w, auditor: OTHER }), /is wired to the registry C\w+, not to this contract's registry/],
  ["a token wired to a verifier this repository does not pin", (w: TokenWiring): TokenWiring => ({ ...w, verifier: OTHER }), /is not one this repository pins \(deployments\/confidential-token\.json\)/],
  ["a token whose verifier keeps a manager", (w: TokenWiring): TokenWiring => ({ ...w, verifierRoles: ["manager"] }), /holds accounts in the roles manager/],
] as const) {
  test(`verify: ${name} fails the setup, the scope's R_e and the opening of the evidence`, async () => {
    const { s, ev } = await published();
    const bad: Snapshot = { ...s, tokenWiring: change(wired(s)) };
    assert.ok(has(setupChecks(bad, undefined, PINS), "fail", why), JSON.stringify(setupChecks(bad, undefined, PINS).filter((l) => /token/.test(l.text))));
    const w = warrantChecks(bad, 1, PINS);
    assert.ok(!has(w, "ok", RE_OK), "no ok on the R_e of a token that is not confirmed");
    assert.ok(has(w, "fail", /the scope's R_e is the R_e of that event, but /), JSON.stringify(w.filter((l) => /R_e/.test(l.text))));
    const e = evidenceChecks(bad, ev, PINS);
    assert.equal(e.verdict, "REJECTED");
    assert.ok(has(e.lines, "fail", /amount and r_transfer open C_transfer of .*, but /));
  });
}

test("verify: a token named but not read (an older snapshot, a read that failed) or judged with no pin is a SKIP, never an ok", async () => {
  const { s, ev } = await published();
  const { tokenWiring: _drop, ...older } = { ...s, tokenWiring: wired(s) };
  for (const [snap, pins, why] of [
    [older, PINS, /this snapshot has no reading of the token CCHZWM/],
    [{ ...older, tokenWiringError: "getLedgerEntries: 503" }, PINS, /the token CCHZWM\S* could not be read on the network \(getLedgerEntries: 503\)/],
    [{ ...s, tokenWiring: wired(s) }, undefined, /compared with no pin/],
    [{ ...s, tokenWiring: wired(s) }, { ...PINS, verifiers: [] }, /compared with no pin/],
  ] as const) {
    assert.ok(has(setupChecks(snap, undefined, pins), "unchecked", why), JSON.stringify(setupChecks(snap, undefined, pins).filter((l) => /token/.test(l.text))));
    const w = warrantChecks(snap, 1, pins);
    assert.ok(!has(w, "ok", RE_OK) && has(w, "unchecked", why));
    const e = evidenceChecks(snap, ev, pins);
    assert.notEqual(e.verdict, "ACCEPTED");
    assert.ok(has(e.lines, "unchecked", why));
  }
});

test("verify: the pinned token, wired to the contract's registry and to a pinned verifier, is an ok line, and so are the R_e and the opening", async () => {
  const { s, ev } = await published();
  const good: Snapshot = { ...s, tokenWiring: wired(s) };
  assert.ok(has(setupChecks(good, undefined, PINS), "ok", /token CCHZWM\S*: the pinned code of OpenZeppelin's confidential token, wired to this contract's registry .* and to a pinned verifier/));
  assert.ok(has(warrantChecks(good, 1, PINS), "ok", RE_OK));
  assert.ok(has(evidenceChecks(good, ev, PINS).lines, "ok", /amount \d+ and r_transfer open C_transfer/));
});

test("collect reads the named token's wiring from the reader, and records why it could not", async () => {
  const sc = await scenario();
  let asked = "";
  const reader = { ...sc.reader, tokenWiring: async (t: string) => ((asked = t), wired(await sc.snapshot())) };
  const s = await collect(reader, sc.info, { readTxs: false });
  assert.equal(asked, sc.info.token);
  assert.deepEqual(s.tokenWiring?.verifier, VERIFIER);
  const broken = await collect({ ...sc.reader, tokenWiring: async () => Promise.reject(new Error("getLedgerEntries: 503")) }, sc.info, { readTxs: false });
  assert.equal(broken.tokenWiringError, "getLedgerEntries: 503");
  assert.equal(broken.tokenWiring, undefined);
  assert.equal((await collect(sc.reader, { ...sc.info, token: "" }, { readTxs: false })).tokenWiring, undefined, "no token named, nothing read");
});
