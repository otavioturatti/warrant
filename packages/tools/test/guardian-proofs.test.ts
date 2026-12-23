import assert from "node:assert/strict";
import { test } from "node:test";

import { Keypair } from "@stellar/stellar-sdk";
import { proofText, signClaim } from "@warrant/chain";

import { checkProofs, exitCode, type RecordedProof } from "../src/guardian-proofs.js";

const contract = "CAFPJRJYGR6D45QQ7LWYAJKHOA5NOY5OBACZ3GLJEDBH45A2DM6LLKIX";
const keys = [1, 2, 3].map((i) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, i)));
const reference = { contract, guardians: keys.map((k, i) => ({ index: i + 1, address: k.publicKey() })) };
const names = ["ana", "bia", "caio"];
const url = (i: number) => `https://github.com/otavioturatti/warrant/issues/9#issuecomment-10${i}`;
const proof = (i: number, github = names[i - 1]!, key = keys[i - 1]!): RecordedProof => ({ url: url(i), text: proofText(signClaim({ contract, index: i, account: key.publicKey(), github }, key)) });
const all = [1, 2, 3].map((i) => proof(i));
const github = (posts: Record<string, { login: string; body: string }>) => async (id: string) => posts[id] ?? { login: "", body: "" };
const posted = Object.fromEntries(all.map((p, i) => [`10${i + 1}`, { login: names[i]!, body: `Hello\n\n${p.text}` }]));
const fails = (lines: Awaited<ReturnType<typeof checkProofs>>) => lines.filter((l) => l.verdict === "fail").map((l) => l.text);

test("guardian proofs: three posted by the accounts they name pass; a missing one or no network is not checked, never ok", async () => {
  const lines = await checkProofs(all, reference, github(posted));
  assert.deepEqual([lines.length, exitCode(lines)], [9, 0]);
  assert.equal(exitCode(await checkProofs(all.slice(0, 2), reference, github(posted))), 3);
  assert.equal(exitCode(await checkProofs(all, reference, null)), 3);
  assert.equal(exitCode(await checkProofs(all, reference, async () => Promise.reject(new Error("HTTP 403")))), 3);
  assert.equal(exitCode(await checkProofs([], reference, github({}))), 3);
});

test("guardian proofs: posted by someone else, deleted, signed by another key, or one GitHub account for two guardians fails", async () => {
  assert.match(fails(await checkProofs(all, reference, github({ ...posted, 102: { ...posted["102"]!, login: "mallory" } })))[0]!, /NOT this proof posted by bia/);
  assert.match(fails(await checkProofs(all, reference, github({ 101: posted["101"]!, 103: posted["103"]! })))[0]!, /guardian 2/);
  const stranger = proof(2, "bia", Keypair.fromRawEd25519Seed(Buffer.alloc(32, 9)));
  assert.match(fails(await checkProofs([stranger], reference, null))[0]!, /is NOT that guardian/);
  assert.match(fails(await checkProofs([{ url: url(1), text: all[0]!.text.replace("github: ana", "github: eve") }], reference, null))[0]!, /did NOT sign/);
  assert.match(fails(await checkProofs([proof(1), proof(2, "ana")], reference, null))[0]!, /already stands for another guardian/);
  assert.equal(exitCode(await checkProofs([{ url: "https://example.org/x", text: all[0]!.text }], reference, null)), 1);
});
