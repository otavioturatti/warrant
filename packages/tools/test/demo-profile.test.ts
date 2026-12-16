/**
 * The demo's Warrant instance is deployed like every new instance of
 * `npm run operator -- deploy`: sunsets forbidden (this version makes no drand
 * time-locked copy), only the grace period is shorter so the demo fits in
 * minutes.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { deployProfile } from "../../cli/src/profile.js";
import { DEMO_PROFILE } from "../src/demo/profile.js";

test("the demo instance refuses sunsets, like every new instance", () => {
  assert.equal(DEMO_PROFILE.sunset, "Forbidden");
});

test("the demo profile is the operator's, with a 30 s grace", () => {
  assert.deepEqual(DEMO_PROFILE, deployProfile({ minNotice: "60", grace: "30" }));
});
