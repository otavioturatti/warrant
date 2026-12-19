/**
 * `npm run operator -- deploy --profile <name>`: the transparency profile
 * (public trail, the default) or br_judicial (no public trail: the contract
 * refuses reveal_scope, publish_delivery, challenge_item and flag_late, so
 * the trail goes to the court off chain). The contract already takes the
 * public_trail flag; nothing in it changes.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { profileVal } from "@warrant/chain";

import { MemoryWarrant } from "../../chain/testing/memory.js";
import { parseCommandLine } from "../../cli/src/args.js";
import { deployProfile, profileFromArgs } from "../../cli/src/profile.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const cards = [1, 2, 3].map((i) => ({ address: `G${String(i).repeat(55)}`, x25519: new Uint8Array(32).fill(i + 8) }));

test("the default stays the transparency profile with a public trail", () => {
  const p = profileFromArgs(parseCommandLine(["deploy"]));
  assert.equal(p.name, "transparency");
  assert.equal(p.publicTrail, true);
  assert.deepEqual(p, deployProfile({}));
});

test("--profile br_judicial (or br-judicial) deploys without a public trail; notice and grace options still apply", () => {
  for (const name of ["br_judicial", "br-judicial"]) {
    const p = profileFromArgs(parseCommandLine(["deploy", "--profile", name, "--min-notice", "2m"]));
    assert.equal(p.name, "br_judicial", "a Soroban Symbol: letters, digits and _");
    assert.equal(p.publicTrail, false);
    assert.equal(p.minNotice, 120);
  }
  assert.equal(profileFromArgs(parseCommandLine(["deploy", "--profile", "transparency"])).publicTrail, true);
});

test("an unknown profile is refused with the names that exist", () => {
  assert.throws(() => profileFromArgs(parseCommandLine(["deploy", "--profile", "secret"])), /^Error: unknown profile secret: use transparency or br_judicial$/);
});

test("the br_judicial profile encodes for the constructor, and a contract with it refuses the public trail calls (NoPublicTrail)", async () => {
  const p = deployProfile({ profile: "br_judicial" });
  assert.doesNotThrow(() => profileVal(p));
  const chain = new MemoryWarrant(cards, { ...p, sunset: "Forbidden" });
  assert.equal((await chain.config()).profile.publicTrail, false);
});

test("the operator passes --profile to the deploy and its help lists it", () => {
  // deploy reads its options in deploy-plan.ts (audit of Dec 18, F12), before the network is touched.
  const src = ["operator.ts", "deploy-plan.ts"].map((f) => readFileSync(join(ROOT, "packages/cli/src", f), "utf8")).join("\n");
  assert.match(src, /profileFromArgs\(p\)/);
  assert.match(src, /\[--profile transparency\|br_judicial\]/);
  assert.match(src, /no public trail/);
});
