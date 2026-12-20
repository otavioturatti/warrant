/**
 * The recorded testnet run of npm run example:records, and the README that
 * cites it. These tests read files, not the network:
 *
 *   - the README declares Mandacaru as prior work at a pinned commit and
 *     says what runs on chain and what does not;
 *   - every transaction and account the README cites is in the recorded run;
 *   - the recorded run replays offline: the anchored digest, the opening of
 *     record 1 from its recorded opening point, the other records sealed,
 *     each record's proof of knowledge of r, and the later register whose
 *     record 3 is related to record 1 and has no valid proof;
 *   - nothing in the example holds a secret key, a personal path or a CPF
 *     that passes the check digits.
 *
 * Run: npm run test:examples
 */

import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { H, fromHex, mul, pointFromBytes, pointToBytes, toHex } from "@warrant/core";

import { FICTITIOUS_BENEFICIARIES, cpfCheckDigitsValid, decodeBeneficiary } from "../src/beneficiary.js";
import { recordsOutput } from "../src/output.js";
import { stillSealed } from "../src/record-authority.js";
import { openRecord, recordProblem, registerDigest, registerFromJson, type SealedRegisterJson } from "../src/records.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const DIR = resolve(HERE, "..");
const read = (p: string) => readFileSync(join(DIR, p), "utf8");
const readme = () => read("README.md");
const flat = (s: string) => s.replace(/\s+/g, " ");

interface Evidence {
  organization: string;
  groupKey: string;
  register: SealedRegisterJson & { organization: string; anchorTx: string; anchorName: string; digest: string };
  warrant: { contract: string; deployTx: string };
  registry: { contract: string };
  guardians: { index: number; label: string; address: string }[];
  warrant1: {
    opening: { index: number; used: number[]; S: string; record: unknown };
    stillSealed: number[];
    oneDeliveryRefused: string;
    revealedScope: { txHash: string; eventIndex: number; rE: string }[];
    challenge: { valid: boolean };
    state: string;
    violations: number;
  };
  warrant2: { refusal: string; rejectedBy: number[]; state: string };
  warrant3: {
    laterRegister: { anchorTx: string; digest: string; extra: SealedRegisterJson["records"][number]; t: string };
    refusal: string;
    rejectedBy: number[];
    state: string;
  };
  transactions: { hash: string; who: string; what: string }[];
}
const evidence = (): Evidence => JSON.parse(read("evidence/testnet-records.json")) as Evidence;

test("the README declares Mandacaru as prior work at a pinned commit, says what runs on chain and what does not, and keeps the full version as a next step", () => {
  const r = flat(readme());
  assert.match(r, /https:\/\/github\.com\/otavioturatti\/mandacaru\/tree\/[0-9a-f]{40}/, "Mandacaru must be linked at a pinned commit");
  for (const h of ["## The scenario", "## Run it", "## What runs on chain", "## What does not run on chain", "## Prior work: Mandacaru", "## Next step: the full version"]) {
    assert.ok(readme().includes(`\n${h}\n`), `README.md needs the section "${h}"`);
  }
  for (const s of ["npm run example:records", "npm run test:examples", "fictitious", "check digits", "LGPD", "not legal advice", "no code", "new circuit", "new ceremony", "npm run guardian", "RPC"]) {
    assert.ok(r.includes(s), `README.md must say: ${s}`);
  }
});

test("every transaction and account the README cites is in the recorded run", () => {
  const body = readme();
  const rec = read("evidence/testnet-records.json");
  const recorded = new Set(evidence().transactions.map((t) => t.hash));
  const problems: string[] = [];
  let links = 0;
  for (const m of body.matchAll(/https:\/\/stellar\.expert\/explorer\/(\w+)\/(tx|contract|account)\/([0-9a-zA-Z]+)/g)) {
    if (m[1] !== "testnet") problems.push(`${m[0]}: not testnet`);
    if (m[2] === "tx") {
      links += 1;
      if (!recorded.has(m[3]!)) problems.push(`${m[0]}: not a recorded transaction`);
    } else if (!rec.includes(m[3]!)) problems.push(`${m[0]}: not in the recorded run`);
  }
  for (const m of body.matchAll(/\b[0-9a-f]{64}\b/g)) if (!rec.includes(m[0])) problems.push(`${m[0]}: not in the recorded run`);
  for (const m of body.matchAll(/\b[CG][A-Z2-7]{55}\b/g)) if (!rec.includes(m[0])) problems.push(`${m[0]}: not in the recorded run`);
  assert.deepEqual(problems, []);
  assert.ok(links >= 10, `the README links ${links} transactions`);
});

test("the recorded run replays offline: the anchored digest, the opening of record 1, the other records sealed, the refused warrant", () => {
  const e = evidence();
  const reg = registerFromJson(e.register);
  assert.equal(e.register.groupKey, e.groupKey, "the register is sealed to the instance's group key");
  assert.equal(toHex(registerDigest(reg)), e.register.digest, "the recorded register hashes to the anchored digest");
  assert.ok(e.transactions.some((t) => t.hash === e.register.anchorTx && /manage_data/.test(t.what)), "the anchor transaction is recorded");
  assert.equal(e.register.organization, e.organization);

  const S = pointFromBytes(fromHex(e.warrant1.opening.S));
  assert.equal(e.warrant1.opening.index, 1);
  assert.deepEqual(decodeBeneficiary(openRecord(S, reg, 1)), e.warrant1.opening.record);
  assert.deepEqual(e.warrant1.opening.record, FICTITIOUS_BENEFICIARIES[1]);
  assert.deepEqual(stillSealed(S, reg, 1), [0, 2]);
  assert.deepEqual(e.warrant1.stillSealed, [0, 2]);
  assert.deepEqual(e.warrant1.opening.used, [2, 3], "the auditor and the prosecutor opened it; the organization took no part");
  assert.match(e.warrant1.oneDeliveryRefused, /needs the partials of 2 guardians; have 1/);

  assert.deepEqual(e.warrant1.revealedScope, [{ txHash: e.register.anchorTx, eventIndex: 1, rE: e.register.records[1]!.R }]);
  assert.equal(e.warrant1.challenge.valid, true);
  assert.equal(e.warrant1.state, "Published");
  assert.equal(e.warrant1.violations, 0);
  assert.match(e.warrant2.refusal, /differs from the record's R/);
  assert.deepEqual(e.warrant2.rejectedBy, [2, 3]);
  assert.equal(e.warrant2.state, "Rejected");

  const hashes = e.transactions.map((t) => t.hash);
  assert.ok(hashes.every((h) => /^[0-9a-f]{64}$/.test(h)));
  assert.equal(new Set(hashes).size, hashes.length);
});

test("the recorded run: every record proves its r; the later register's record 3 is record 1's point plus t*H, has no valid proof, and was rejected", () => {
  const e = evidence();
  const reg = registerFromJson(e.register);
  for (const r of reg.records) assert.equal(recordProblem(reg, r.index), null, `record ${r.index}`);
  const x = e.warrant3.laterRegister;
  const later = registerFromJson({ ...e.register, records: [...e.register.records, x.extra] });
  assert.equal(toHex(registerDigest(later)), x.digest, "the later register hashes to its anchored digest");
  assert.ok(e.transactions.some((t) => t.hash === x.anchorTx && /manage_data/.test(t.what)), "the second anchor transaction is recorded");
  assert.equal(x.extra.index, 3);
  const t = BigInt(`0x${x.t}`);
  assert.equal(toHex(pointToBytes(pointFromBytes(fromHex(x.extra.R)).subtract(mul(t, H)))), e.register.records[1]!.R, "record 3's point is record 1's plus t*H");
  assert.match(recordProblem(later, 3) ?? "", /no valid proof/);
  assert.match(e.warrant3.refusal, /no valid proof that its sealer knew r/);
  assert.deepEqual(e.warrant3.rejectedBy, [2, 3]);
  assert.equal(e.warrant3.state, "Rejected");
});

/** Every file of the example, except this one (it holds the patterns it looks for). */
function exampleFiles(dir = DIR): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return exampleFiles(p);
    return p === fileURLToPath(import.meta.url) ? [] : [p];
  });
}

test("nothing in the example holds a secret key, a personal path or a CPF that passes the check digits", () => {
  const files = exampleFiles();
  assert.ok(files.length >= 12, files.map((f) => relative(DIR, f)).join(", "));
  const problems: string[] = [];
  for (const f of files) {
    const body = readFileSync(f, "utf8");
    const name = relative(DIR, f);
    if (/\bS[A-Z2-7]{55}\b/.test(body)) problems.push(`${name}: a Stellar secret seed`);
    if (/\/home\/|\/Users\/|[A-Z]:\\Users|\/tmp\//.test(body)) problems.push(`${name}: a personal or temporary path`);
    for (const m of body.matchAll(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g)) if (cpfCheckDigitsValid(m[0])) problems.push(`${name}: a CPF that passes the check digits`);
  }
  assert.deepEqual(problems, []);
});

test("a run writes to the ignored demo folder, and to the versioned evidence only with --record", () => {
  assert.match(recordsOutput([], {}).dir.replace(/\\/g, "/"), /\/\.warrant-demo\/records$/);
  assert.match(recordsOutput([], { WARRANT_DEMO_DIR: join(HERE, "elsewhere") }).dir.replace(/\\/g, "/"), /\/test\/elsewhere\/records$/);
  const rec = recordsOutput(["--record"], {});
  assert.equal(rec.recorded, true);
  assert.match(rec.json.replace(/\\/g, "/"), /\/examples\/sealed-records\/evidence\/testnet-records\.json$/);
});
