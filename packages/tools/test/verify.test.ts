/**
 * npm run verify (src/verify.ts) on recorded snapshots and on the in-memory
 * contract: what it prints, what it exits with, and --reference when the
 * reference instance does not exist yet.
 */

import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync as mkdtempSyncFs, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";

import { Keypair } from "@stellar/stellar-sdk";
import { warrantPins } from "@warrant/chain";
import { H, pointToBytes } from "@warrant/core";

import { REPO_ROOT } from "../src/infra.js";
import { LiveReader } from "../src/live.js";
import { parseVerifyArgs, runVerify, type VerifyDeps } from "../src/verify.js";
import { toJsonText } from "../src/snapshot.js";
import { LEGAL, approveWith, evidence, passNotice, publish, publishTexts, scenario, type Scenario } from "./helpers.js";

// Every temporary folder a test makes is removed when the file ends.
const made: string[] = [];
const mkdtempSync = (prefix: string): string => {
  const d = mkdtempSyncFs(prefix);
  made.push(d);
  return d;
};
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

const tmp = () => mkdtempSync(join(tmpdir(), "warrant-verify-"));

/**
 * A folder with the repository's pins and nothing else (no demo instance, no reference file): verify compares the
 * code with the pinned builds, and the named token with the token's pins (wasm/SHA256SUMS, the SDK's verification
 * keys, the pinned verifiers).
 */
function pinnedRoot(): string {
  const d = tmp();
  for (const f of ["deployments/warrant-wasm.json", "deployments/confidential-token.json", "wasm/SHA256SUMS", ...["register", "withdraw", "transfer", "spender_transfer", "set_spender"].map((c) => `vendor/confidential-sdk/circuits/vks/${c}.vk.bin`)]) {
    mkdirSync(dirname(join(d, f)), { recursive: true });
    copyFileSync(join(REPO_ROOT, f), join(d, f));
  }
  return d;
}

function deps(sc: Scenario | null, out: string[], extra: Partial<VerifyDeps> = {}): VerifyDeps {
  return {
    out: (l) => out.push(l),
    root: pinnedRoot(),
    env: {},
    reader: () => {
      if (!sc) throw new Error("no network in this test");
      return { reader: sc.reader, info: sc.info };
    },
    sleep: async () => undefined,
    ...extra,
  };
}

async function publishedScenario(): Promise<Scenario> {
  const sc = await scenario();
  await approveWith(sc, "disguise");
  passNotice(sc);
  await publish(sc);
  return sc;
}

test("arguments: modes, instance, watch interval; unknown options are refused", () => {
  assert.deepEqual(parseVerifyArgs(["--warrant", "3"]).warrants, [3]);
  assert.equal(parseVerifyArgs(["--setup"]).setup, true);
  assert.equal(parseVerifyArgs(["--watch"]).watch, 30);
  assert.equal(parseVerifyArgs(["--watch", "5"]).watch, 5);
  assert.equal(parseVerifyArgs(["--contract", "CABC"]).contract, "CABC");
  assert.equal(parseVerifyArgs(["--snapshot", "f.json"]).snapshot, "f.json");
  assert.equal(parseVerifyArgs(["--reference"]).reference, true);
  assert.throws(() => parseVerifyArgs(["--warrant", "x"]), /warrant/);
  assert.throws(() => parseVerifyArgs(["--nope"]), /unknown option/);
});

// Verification of Dec 20, N10: an instance on a superseded build gave ACCEPTED, the WARN only in the lines above.
test("--evidence on an instance that runs a superseded build: the verdict names it", async () => {
  const old = warrantPins(REPO_ROOT).find((p) => p.supersededBy && p.role !== "gate" && p.role !== "bench");
  assert.ok(old, "a superseded instance build is pinned");
  const sc = await publishedScenario();
  sc.chain.wasm = old.sha256;
  const file = join(tmp(), "ev.json");
  writeFileSync(file, JSON.stringify(await evidence(sc)));
  const out: string[] = [];
  const code = await runVerify(parseVerifyArgs(["--evidence", file, "--contract", sc.info.contract]), deps(sc, out));
  const text = out.join("\n");
  // Verification of Dec 20 (round 2), R3: the verdict names the current build, not the next one in the chain.
  const current = warrantPins(REPO_ROOT).filter((p) => p.role === "instance" && !p.supersededBy).at(-1)!.name;
  assert.match(text, new RegExp(`WARN .*${old.name}, superseded \\(the current build is ${current}\\)`), text);
  assert.ok(text.includes(`verdict: `) && text.includes(`(the instance runs a superseded build, ${old.name}; the current build is ${current}: the WARN above)`), text);
  // Verification of Dec 20 (round 2), R2: the summary does not call that warning misbehaviour the contract recorded.
  assert.match(text, /\d+ warnings? \(misbehaviour or lateness the contract recorded, or a superseded build\)/, text);
  assert.equal(code, 0, text);
});

// Verification of Dec 20, N9: offline, the verdict said ACCEPTED with nothing but the header to say it was a file's word.
test("--snapshot with --evidence: the verdict says it was reached against a recorded file, not the chain", async () => {
  const out: string[] = [];
  const code = await runVerify(parseVerifyArgs(["--snapshot", join(REPO_ROOT, "fixtures/demo/snapshot.json"), "--evidence", join(REPO_ROOT, "fixtures/demo/evidence.json")]), deps(null, out));
  const text = out.join("\n");
  assert.equal(code, 0, text);
  assert.match(text, /verdict: \S*ACCEPTED\S* \(against the recorded snapshot [^)]*snapshot\.json, not the chain: worth what that file is worth\)/, text);
});

test("a recorded snapshot is verified offline: setup and every warrant, exit 0 with warnings for misbehaviour", async () => {
  const sc = await publishedScenario();
  const dir = tmp();
  const file = join(dir, "snapshot.json");
  writeFileSync(file, toJsonText(await sc.snapshot()));
  const out: string[] = [];
  const code = await runVerify(parseVerifyArgs(["--snapshot", file]), deps(null, out));
  const text = out.join("\n");
  assert.equal(code, 0, text);
  assert.match(text, /Setup/);
  assert.match(text, /Warrant 1/);
  assert.match(text, /WARN .*VIOLATION guardian 2/);
  assert.match(text, /0 failed/);
});

test("a tampered snapshot fails with exit 1", async () => {
  const sc = await publishedScenario();
  const s = await sc.snapshot();
  s.warrants[0]!.violations = [];
  const file = join(tmp(), "snapshot.json");
  writeFileSync(file, toJsonText(s));
  const out: string[] = [];
  assert.equal(await runVerify(parseVerifyArgs(["--snapshot", file, "--warrant", "1"]), deps(null, out)), 1);
  assert.match(out.join("\n"), /FAIL .*violations differ/);
});

test("npm run verify refuses a published order text that does not open its commitment (exit 1) and accepts the real one", async () => {
  const sc = await publishedScenario();
  await publishTexts(sc);
  const good = join(tmp(), "snapshot.json");
  writeFileSync(good, toJsonText(await sc.snapshot()));
  const ok: string[] = [];
  assert.equal(await runVerify(parseVerifyArgs(["--snapshot", good, "--warrant", "1"]), deps(null, ok)), 0, ok.join("\n"));
  assert.match(ok.join("\n"), /ok +legal basis: the text published at the notice date, with its salt, opens the commitment/);
  const s = await sc.snapshot();
  s.warrants[0]!.legalText = LEGAL.replace("demo-1", "demo-2");
  const bad = join(tmp(), "snapshot.json");
  writeFileSync(bad, toJsonText(s));
  const out: string[] = [];
  assert.equal(await runVerify(parseVerifyArgs(["--snapshot", bad, "--warrant", "1"]), deps(null, out)), 1);
  assert.match(out.join("\n"), /FAIL .*legal basis: the published text does NOT match the commitment on chain/);
});

test("npm run verify warns (exit 0) when an approved warrant's notice date passed and its text is not published", async () => {
  const sc = await publishedScenario();
  const file = join(tmp(), "snapshot.json");
  writeFileSync(file, toJsonText(await sc.snapshot()));
  const out: string[] = [];
  assert.equal(await runVerify(parseVerifyArgs(["--snapshot", file, "--warrant", "1"]), deps(null, out)), 0, out.join("\n"));
  assert.match(out.join("\n"), /WARN +legal basis: warrant 1 was approved and its notice date passed, but the authority has not published the text/);
});

test("live mode reads through the reader: --setup only prints the key checks", async () => {
  const sc = await scenario();
  const out: string[] = [];
  assert.equal(await runVerify(parseVerifyArgs(["--setup", "--contract", sc.info.contract]), deps(sc, out)), 0);
  const text = out.join("\n");
  assert.match(text, /registry get_key\(0\) == K/);
  assert.doesNotMatch(text, /Warrant 1/);
});

test("--evidence: ACCEPTED after publication (exit 0), REJECTED when altered (exit 1)", async () => {
  const sc = await scenario();
  await approveWith(sc, "disguise");
  const ev = await evidence(sc);
  passNotice(sc);
  await publish(sc);
  const dir = tmp();
  const good = join(dir, "good.json");
  const bad = join(dir, "bad.json");
  writeFileSync(good, JSON.stringify(ev));
  writeFileSync(bad, JSON.stringify({ ...ev, amount: "1" }));
  const out: string[] = [];
  assert.equal(await runVerify(parseVerifyArgs(["--evidence", good, "--contract", sc.info.contract]), deps(sc, out)), 0);
  assert.match(out.join("\n"), /ACCEPTED/);
  const out2: string[] = [];
  assert.equal(await runVerify(parseVerifyArgs(["--evidence", bad, "--contract", sc.info.contract]), deps(sc, out2)), 1);
  assert.match(out2.join("\n"), /REJECTED/);
});

// Verification of Dec 20, N5: --evidence with --watch watched and never gave a verdict (exit 0), and --contract beat --instance in silence.
test("combinations that check nothing they seem to are refused: --watch with --evidence or --snapshot, two instances, --token without --contract", () => {
  const C = "CBIVJ4Q4LIM7O74YQCPVZYXDY6JXA6IUPCHCT6U7KBUH3EP4LWN7TMBW";
  const T = "CBUXL5PPMPQFK43P3EDYLGNNFZZ62BCARPITCNEVTBT62WHZLUEBOI3M";
  for (const [argv, why] of [
    [["--evidence", "e.json", "--watch", "60", "--contract", C], /--watch gives no verdict: check --evidence without --watch/],
    [["--watch", "--snapshot", "s.json"], /--watch reads the network again and again: a --snapshot does not change/],
    [["--contract", C, "--instance", "f.json"], /give one instance: --contract and --instance/],
    [["--reference", "--contract", C], /give one instance: --contract and --reference/],
    [["--snapshot", "s.json", "--instance", "f.json"], /give one instance: --instance and --snapshot/],
    [["--instance", "f.json", "--token", T], /--token goes with --contract: an instance file or a snapshot names its own token/],
    [["--token", T], /--token goes with --contract/],
  ] as const) assert.throws(() => parseVerifyArgs([...argv]), why, argv.join(" "));
  assert.equal(parseVerifyArgs(["--contract", C, "--token", T, "--watch", "5"]).watch, 5);
  assert.equal(parseVerifyArgs(["--evidence", "e.json", "--contract", C, "--token", T]).token, T);
});

test("--reference --evidence with contract null checks no evidence: exit 2, not 0", async () => {
  const root = tmp();
  const { mkdirSync } = await import("node:fs");
  mkdirSync(join(root, "reference"));
  writeFileSync(join(root, "reference/testnet.json"), JSON.stringify({ network: "testnet", contract: null, note: "pending" }));
  const sc = await publishedScenario();
  const file = join(tmp(), "evidence.json");
  writeFileSync(file, JSON.stringify(await evidence(sc)));
  const out: string[] = [];
  assert.equal(await runVerify(parseVerifyArgs(["--reference", "--evidence", file]), deps(null, out, { root })), 2, out.join("\n"));
  assert.match(out.join("\n"), /the evidence package was NOT checked/);
});

test("--reference with contract null says the reference instance does not exist yet", async () => {
  const root = tmp();
  const { mkdirSync } = await import("node:fs");
  mkdirSync(join(root, "reference"));
  writeFileSync(join(root, "reference/testnet.json"), JSON.stringify({ network: "testnet", contract: null, note: "pending" }));
  const out: string[] = [];
  assert.equal(await runVerify(parseVerifyArgs(["--reference"]), deps(null, out, { root })), 0);
  assert.match(out.join("\n"), /reference instance .*does not exist yet/i);
});

test("--watch prints what changed between rounds", async () => {
  const sc = await scenario();
  const out: string[] = [];
  let round = 0;
  const d = deps(sc, out, {
    sleep: async () => {
      round += 1;
      if (round === 1) await approveWith(sc, "disguise");
      if (round === 2) {
        passNotice(sc);
        await publish(sc);
      }
    },
  });
  assert.equal(await runVerify({ ...parseVerifyArgs(["--watch", "1", "--contract", sc.info.contract]), rounds: 3 }, d), 0);
  const text = out.join("\n");
  assert.match(text, /watching/i);
  assert.match(text, /warrant 1: Open -> Delivered/);
  assert.match(text, /guardian 2 delivered/);
  assert.match(text, /violation: WrongPoint by guardian 2/);
  assert.match(text, /guardian 2 suspended/);
});

test("verify --archive <file>: transfers the RPC no longer has are read from the token's event archive", async () => {
  assert.equal(parseVerifyArgs(["--archive", "fixtures/archive/demo-token.json"]).archive, "fixtures/archive/demo-token.json");
  assert.throws(() => parseVerifyArgs(["--archive"]), /--archive needs a value/);
  const { lookupWithArchive } = await import("../src/live.js");
  const { ArchiveTransferLookup, FallbackTransferLookup, loadArchive } = await import("../../guardian/src/archive.js");
  const { REPO_ROOT } = await import("../src/infra.js");
  const archive = new ArchiveTransferLookup(loadArchive(join(REPO_ROOT, "fixtures", "archive", "demo-token.json")));
  const rpcOnly = { transferAt: async () => null, transfersOf: async () => [] };
  assert.ok(lookupWithArchive(rpcOnly, archive, archive.file.token) instanceof FallbackTransferLookup);
  assert.equal(lookupWithArchive(rpcOnly, archive, "COTHERTOKEN"), rpcOnly, "an archive of another token is not used");
  assert.equal(lookupWithArchive(rpcOnly, null, archive.file.token), rpcOnly);
});

// Audit of Dec 18, F3: a scope R_e that was never compared with the chain is not a success.
test("a scope R_e that could not be compared with the chain is NOT CHECKED: exit 3, never 0", async () => {
  const sc = await scenario();
  await approveWith(sc, null);
  passNotice(sc);
  await publish(sc);
  const blind = { ...sc.reader, transfer: async () => null };
  const out: string[] = [];
  const code = await runVerify(parseVerifyArgs(["--contract", sc.info.contract]), deps(sc, out, { reader: () => ({ reader: blind, info: sc.info }) }));
  const text = out.join("\n");
  assert.match(text, /R_e not checkable here/);
  assert.match(text, /1 NOT checked/, text.split("\n").slice(-2).join("\n"));
  assert.equal(code, 3, `exit ${code} with the scope's R_e never compared with the chain`);
});

// Audit of Dec 18, F1: an evidence package stands on its instance, so --evidence checks the setup and the warrant too.
test("--evidence: an instance whose executable is a CAP-85 external reference is REJECTED (exit 1), as plain verify fails it", async () => {
  const sc = await scenario();
  await approveWith(sc, null);
  const ev = await evidence(sc);
  passNotice(sc);
  await publish(sc);
  sc.chain.exe = { kind: "external-ref" };
  const file = join(tmp(), "ev.json");
  writeFileSync(file, JSON.stringify(ev));
  const all: string[] = [];
  assert.equal(await runVerify(parseVerifyArgs(["--contract", sc.info.contract]), deps(sc, all)), 1, "plain verify does fail on the executable");
  const out: string[] = [];
  const code = await runVerify(parseVerifyArgs(["--evidence", file, "--contract", sc.info.contract]), deps(sc, out));
  const text = out.join("\n");
  assert.equal(code, 1, `--evidence exit ${code}:\n${text}`);
  assert.match(text, /FAIL .*not a plain Wasm hash/);
  assert.match(text, /verdict: REJECTED/);
});

test("--evidence: outside a checkout (no pinned builds to compare the code with) the verdict is at most PENDING, exit 3", async () => {
  const sc = await scenario();
  await approveWith(sc, null);
  const ev = await evidence(sc);
  passNotice(sc);
  await publish(sc);
  const file = join(tmp(), "ev.json");
  writeFileSync(file, JSON.stringify(ev));
  const out: string[] = [];
  const code = await runVerify(parseVerifyArgs(["--evidence", file, "--contract", sc.info.contract]), deps(sc, out, { root: tmp() }));
  const text = out.join("\n");
  assert.match(text, /SKIP .*not compared with any pinned build/);
  assert.match(text, /verdict: PENDING/);
  assert.doesNotMatch(text, /ACCEPTED/);
  assert.equal(code, 3, text);
});

// Audit of Dec 18, F2: the registry and the auditor id come from the contract's config(), never from the instance file alone.
test("--instance: a registry or auditor id that differs from the contract's config() fails, and the key checked is the config's", async () => {
  const sc = await scenario();
  const K = sc.chain.registry.get(0)!;
  sc.chain.registry.set(7, K); // a registry entry that holds K
  sc.chain.registry.set(0, pointToBytes(H)); // the id the contract is configured for: rotated away
  const file = join(tmp(), "inst.json");
  writeFileSync(file, JSON.stringify({ ...sc.instance.file, auditorId: 7 }));
  const out: string[] = [];
  const code = await runVerify(parseVerifyArgs(["--instance", file]), deps(sc, out, { reader: (info) => ({ reader: sc.reader, info }) }));
  const text = out.join("\n");
  assert.doesNotMatch(text, /ok +registry get_key\(7\) == K/, text);
  assert.match(text, /FAIL .*the instance file names .*auditor id 7.*the contract's config\(\) is .*auditor id 0/);
  assert.match(text, /FAIL .*registry get_key\(0\) = .* is NOT the group key/);
  assert.equal(code, 1);
});

test("--instance naming the contract's own registry and auditor id: the registry line says they were read from config()", async () => {
  const sc = await scenario();
  const file = join(tmp(), "inst.json");
  writeFileSync(file, JSON.stringify(sc.instance.file));
  const out: string[] = [];
  const code = await runVerify(parseVerifyArgs(["--instance", file, "--setup"]), deps(sc, out, { reader: (info) => ({ reader: sc.reader, info }) }));
  const text = out.join("\n");
  assert.match(text, /ok +registry get_key\(0\) == K.*auditor id read from the contract's config\(\)/);
  assert.equal(code, 0, text);
});

test("--contract without --token: a scope R_e read from whatever contract the transaction called is not an ok", async () => {
  const sc = await publishedScenario();
  const out: string[] = [];
  const code = await runVerify(parseVerifyArgs(["--contract", sc.info.contract, "--warrant", "1"]), deps(sc, out, { reader: (info) => ({ reader: sc.reader, info: { ...sc.info, ...info, token: "" } }) }));
  const text = out.join("\n");
  assert.doesNotMatch(text, /ok +.*the scope's R_e is the transfer's R_e on chain/, text);
  assert.match(text, /SKIP .*no token was named/);
  assert.equal(code, 3);
});

// Audit of Dec 18, F4: live, before the notice date the scope is sealed, so the collector never read the evidence's transfer.
// Verification of Dec 20, N14: that PENDING exited with 0, as ACCEPTED does, so `verify --evidence ... && accept` could not tell them apart.
test("--evidence before the notice date: the evidence's transfer is read, the verdict is PENDING, exit 3 (incomplete), not REJECTED and not 0", async () => {
  const sc = await scenario();
  await approveWith(sc, null);
  const ev = await evidence(sc);
  const file = join(tmp(), "ev.json");
  writeFileSync(file, JSON.stringify(ev));
  const out: string[] = [];
  const code = await runVerify(parseVerifyArgs(["--evidence", file, "--contract", sc.info.contract]), deps(sc, out));
  const text = out.join("\n");
  assert.match(text, /ok +amount \d+ and r_transfer open C_transfer/, text);
  assert.match(text, /verdict: PENDING/, text);
  assert.equal(code, 3, text);
});

test("--evidence whose transfer cannot be read (older than the RPC window, no --archive): not checked, PENDING and exit 3, never ACCEPTED", async () => {
  const sc = await publishedScenario();
  const ev = await evidence(sc);
  const file = join(tmp(), "ev.json");
  writeFileSync(file, JSON.stringify(ev));
  const blind = { ...sc.reader, transfer: async () => null };
  const out: string[] = [];
  const code = await runVerify(parseVerifyArgs(["--evidence", file, "--contract", sc.info.contract]), deps(sc, out, { reader: () => ({ reader: blind, info: sc.info }) }));
  const text = out.join("\n");
  assert.match(text, /SKIP .*the transfer could not be read/, text);
  assert.match(text, /verdict: PENDING/, text);
  assert.equal(code, 3, text);
});

// Audit of Dec 18, F5: only a reference file that says contract null is "not deployed yet" (exit 0); a broken one is an error.
const BROKEN_REFERENCES = [
  ["not JSON", "{ not json"],
  ["a mainnet file", JSON.stringify({ network: "mainnet", contract: "CAX5XZXMSXRMJ4DKCVSDPFUQ246WFS2UZKYGKOWTOBGVAYSZGMUHMX7Y" })],
  ["an invalid contract id", JSON.stringify({ network: "testnet", contract: "not-a-contract" })],
] as const;

test("--reference: an unreadable, mainnet or invalid reference file, or none at all, exits 2, not 0", async () => {
  for (const [what, body] of BROKEN_REFERENCES) {
    const root = tmp();
    mkdirSync(join(root, "reference"));
    writeFileSync(join(root, "reference/testnet.json"), body);
    const out: string[] = [];
    const code = await runVerify(parseVerifyArgs(["--reference"]), deps(null, out, { root }));
    assert.equal(code, 2, `${what}: exit ${code}: ${out.join(" | ")}`);
  }
  const out: string[] = [];
  assert.equal(await runVerify(parseVerifyArgs(["--reference"]), deps(null, out, { root: tmp() })), 2, out.join(" | "));
});

// Audit of Dec 18, F6: a bundle the record lists as published but that was not read was an info line, then "trail published".
test("a bundle the record lists as published but that could not be read fails, and the trail is not called published", async () => {
  const sc = await scenario();
  await approveWith(sc, "badproof");
  passNotice(sc);
  await publish(sc);
  const full: string[] = [];
  await runVerify(parseVerifyArgs(["--contract", sc.info.contract, "--warrant", "1"]), deps(sc, full));
  assert.match(full.join("\n"), /delivery proof does NOT verify/, "with the bundle readable, verify warns");
  const hiding = { ...sc.reader, published: async (id: number, g: number) => (g === 2 ? null : sc.reader.published(id, g)) };
  const out: string[] = [];
  const code = await runVerify(parseVerifyArgs(["--contract", sc.info.contract, "--warrant", "1"]), deps(sc, out, { reader: () => ({ reader: hiding, info: sc.info }) }));
  const text = out.join("\n");
  assert.match(text, /FAIL +guardian 2: its bundle is published on chain, but its items could not be read/, text);
  assert.doesNotMatch(text, /ok +trail published/, text);
  assert.equal(code, 1, text);
});

// Audit of Dec 18, F7: guardian labels came from the instance file by index, with no comparison of the address with the chain.
test("--instance: a guardian the file names at another address than the chain's fails, and its label is shown on no address", async () => {
  const sc = await scenario();
  const f = structuredClone(sc.instance.file) as { guardians: { index: number; address: string; x25519: string; label?: string }[] };
  const stranger = Keypair.random().publicKey();
  f.guardians[0] = { ...f.guardians[0]!, address: stranger, label: "Universidade Federal" };
  f.guardians[1] = { ...f.guardians[1]!, label: "Second guardian" };
  const file = join(tmp(), "inst.json");
  writeFileSync(file, JSON.stringify(f));
  const out: string[] = [];
  const code = await runVerify(parseVerifyArgs(["--instance", file, "--setup"]), deps(sc, out, { reader: (info) => ({ reader: sc.reader, info }) }));
  const text = out.join("\n");
  const line = out.find((l) => /3 distinct guardians/.test(l)) ?? "";
  assert.doesNotMatch(line, /Universidade Federal/, line);
  assert.match(line, /Second guardian/, line);
  assert.match(text, /FAIL +the instance file names guardian 1 as G[A-Z0-9.]+, but the chain's guardian 1 is G/, text);
  assert.equal(code, 1, text);
});

test("--instance naming a guardian with another X25519 key than the chain's fails too", async () => {
  const sc = await scenario();
  const f = structuredClone(sc.instance.file) as { guardians: { index: number; address: string; x25519: string; label?: string }[] };
  f.guardians[2] = { ...f.guardians[2]!, x25519: `x25519:${"11".repeat(32)}`, label: "Third guardian" };
  const file = join(tmp(), "inst.json");
  writeFileSync(file, JSON.stringify(f));
  const out: string[] = [];
  const code = await runVerify(parseVerifyArgs(["--instance", file, "--setup"]), deps(sc, out, { reader: (info) => ({ reader: sc.reader, info }) }));
  const text = out.join("\n");
  assert.match(text, /FAIL +the instance file names guardian 3 with X25519 key 11111111/, text);
  assert.doesNotMatch(out.find((l) => /3 distinct guardians/.test(l)) ?? "", /Third guardian/);
  assert.equal(code, 1, text);
});

// Audit of Dec 18, F10: --watch called setupChecks with no pin list, so an unpinned wasm never showed as a failure.
test("--watch: an unpinned wasm is a failure (exit 1), as in plain verify", async () => {
  const sc = await scenario();
  sc.chain.wasm = "ab".repeat(32);
  const out: string[] = [];
  const a = parseVerifyArgs(["--watch", "1", "--contract", sc.info.contract]);
  a.rounds = 1;
  const code = await runVerify(a, deps(sc, out));
  const text = out.join("\n");
  assert.match(text, /FAIL +the instance runs wasm abababab.*not a pinned build/, text);
  assert.equal(code, 1, text);
});

test("--watch outside a checkout: the code was compared with no build, a SKIP line and exit 3", async () => {
  const sc = await scenario();
  const out: string[] = [];
  const a = parseVerifyArgs(["--watch", "1", "--contract", sc.info.contract]);
  a.rounds = 1;
  const code = await runVerify(a, deps(sc, out, { root: tmp() }));
  const text = out.join("\n");
  assert.match(text, /SKIP +the code the instance runs was not compared with any pinned build/, text);
  assert.equal(code, 3, text);
});

// Audit of Dec 18, F8: a transfer the reader could not read (it threw) is a gap with its reason, and the run goes on.
test("a transfer whose reading failed is not readable, with the reason in what was not available, and the run goes on (exit 3)", async () => {
  const sc = await publishedScenario();
  const reason = "the transaction calls CAX5XZXM, not the token";
  const failing = { ...sc.reader, transfer: async () => null, whyNot: () => reason };
  const out: string[] = [];
  const code = await runVerify(parseVerifyArgs(["--contract", sc.info.contract, "--warrant", "1"]), deps(sc, out, { reader: () => ({ reader: failing, info: sc.info }) }));
  const text = out.join("\n");
  assert.match(text, /not available: transfer [0-9a-f]+#0 not readable \(the transaction calls CAX5XZXM, not the token\)/, text);
  assert.equal(code, 3, text);
});

// Verification of Dec 20, N7: the try/catch of LiveReader.transfer (audit F8) had no test that went through it.
test("LiveReader.transfer: a transaction of an unexpected shape makes that transfer unreadable, with its reason, and does not throw", async () => {
  const ref = { txHash: Buffer.alloc(32, 0xab), eventIndex: 0 };
  const odd = { switch: () => { throw new Error("an envelope of an unexpected shape"); } };
  let asked = 0;
  const server = { getTransaction: async () => ((asked += 1), { status: "SUCCESS", envelopeXdr: odd, ledger: 1 }) };
  // No token named: the reader asks the transaction which contract it called, and the envelope cannot say.
  const r = new LiveReader({ contract: "CAX5XZXMSXRMJ4DKCVSDPFUQ246WFS2UZKYGKOWTOBGVAYSZGMUHMX7Y", registry: "", auditorId: 0, token: "" }, null, { server: server as never, raw: async () => ({}) });
  assert.equal(await r.transfer(ref), null);
  assert.equal(asked, 1, "the transaction was read");
  assert.match(r.whyNot(ref) ?? "(no reason)", /an envelope of an unexpected shape/);
  assert.equal(r.whyNot({ txHash: Buffer.alloc(32, 0xcd), eventIndex: 0 }), undefined, "only that transfer");
});

// Audit of Dec 18, F15: when getLedgers returned no ledger, the close time silently became this computer's clock.
test("LiveReader.ledger fails when the RPC returns no close time for the latest ledger, instead of using the local clock", async () => {
  const raw = async (method: string) => (method === "getLatestLedger" ? { sequence: 1000 } : { ledgers: [] });
  const r = new LiveReader({ contract: "CAX5XZXMSXRMJ4DKCVSDPFUQ246WFS2UZKYGKOWTOBGVAYSZGMUHMX7Y", registry: "", auditorId: 0, token: "" }, null, { raw, server: {} as never });
  await assert.rejects(r.ledger(), /getLedgers returned no close time for ledger 1000/);
  const good = new LiveReader({ contract: "CAX5XZXMSXRMJ4DKCVSDPFUQ246WFS2UZKYGKOWTOBGVAYSZGMUHMX7Y", registry: "", auditorId: 0, token: "" }, null, {
    raw: async (method: string) => (method === "getLatestLedger" ? { sequence: 1000 } : { ledgers: [{ ledgerCloseTime: "1766000000" }] }),
    server: {} as never,
  });
  assert.deepEqual(await good.ledger(), { sequence: 1000, closeTime: 1766000000 });
});
