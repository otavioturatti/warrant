import assert from "node:assert/strict";
import { test } from "node:test";

import { Keypair, hash } from "@stellar/stellar-sdk";

import { claimText, githubLogin, parseProof, proofText, signClaim, verifyClaim } from "../src/guardian-proof.js";

const contract = "CAFPJRJYGR6D45QQ7LWYAJKHOA5NOY5OBACZ3GLJEDBH45A2DM6LLKIX";
const key = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 7));
const claim = { contract, index: 3, account: key.publicKey(), github: "octo-cat" };

test("a guardian proof read back from a comment verifies, and any changed field does not", () => {
  const p = signClaim(claim, key);
  const read = parseProof(`I am guardian 3.\r\n\r\n\`\`\`\r\n${proofText(p).replace(/\n/g, "\r\n")}\r\n\`\`\`\r\n`);
  assert.deepEqual(read, p);
  assert.equal(verifyClaim(read!), true);
  const other = Keypair.random().publicKey();
  for (const bad of [{ github: "someone-else" }, { index: 2 }, { account: other }, { contract: contract.replace("CAF", "CAG") }, { signature: Buffer.alloc(64).toString("base64") }, { signature: "" }]) {
    assert.equal(verifyClaim({ ...p, ...bad }), false, JSON.stringify(bad));
  }
});

test("a guardian proof is a SEP-53 signature: the prefixed text, hashed, never the bare text", () => {
  const p = signClaim(claim, key);
  const sig = Buffer.from(p.signature, "base64");
  assert.equal(key.verify(hash(Buffer.from(`Stellar Signed Message:\n${claimText(claim)}`)), sig), true);
  assert.equal(key.verify(hash(Buffer.from(claimText(claim))), sig), false);
  assert.throws(() => signClaim(claim, Keypair.random()), /not the one of the guardian account/);
});

test("a guardian proof needs a real GitHub user name, and a comment with exactly one proof", () => {
  assert.equal(githubLogin("@octocat"), "octocat");
  for (const bad of ["", "-a", "a-", "a--b", "a b", "a\nb", "https://github.com/a", "x".repeat(40)]) assert.throws(() => githubLogin(bad), /GitHub user name/, JSON.stringify(bad));
  const text = proofText(signClaim(claim, key));
  assert.equal(parseProof("no proof here"), null);
  assert.equal(parseProof(`${text}\n\n${text}`), null);
});
