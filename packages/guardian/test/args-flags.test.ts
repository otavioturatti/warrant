/**
 * A yes/no option written as a no is a no (verification of 20/12, V5). In
 * PowerShell npm.ps1 drops the `--` of `npm run guardian -- ...`, so npm keeps
 * the option as its own setting: `--allow-key-change` arrives as
 * npm_config_allow_key_change=true, and both `--no-allow-key-change` and
 * `--allow-key-change=false` arrive as an empty value (npm 10.9.9, measured
 * on 20/12). The empty value must not give the permission it denies.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { parseArgs } from "../src/args.js";
import { errorText } from "../src/messages.js";

test("args: --no-allow-key-change and --allow-key-change=false through npm do not allow a key change (verification 20/12, V5)", () => {
  assert.deepEqual(parseArgs(["reshare", "3"], { npm_config_allow_key_change: "" }), { command: "reshare", id: 3 });
  assert.deepEqual(parseArgs(["reshare", "3"], { npm_config_allow_key_change: "false" }), { command: "reshare", id: 3 });
  assert.deepEqual(parseArgs(["reshare", "--cards", "a", "--cards", "b", "--cards", "c"], { npm_config_allow_key_change: "" }), { command: "reshare", cards: ["a", "b", "c"] });
  // The option itself still allows it, written either way.
  assert.deepEqual(parseArgs(["reshare", "3"], { npm_config_allow_key_change: "true" }), { command: "reshare", id: 3, allowKeyChange: true });
  assert.deepEqual(parseArgs(["reshare", "3", "--allow-key-change"]), { command: "reshare", id: 3, allowKeyChange: true });
});

test("args: --allow-key-change with any other value is refused, not read as yes (verification 20/12, V5)", () => {
  assert.throws(() => parseArgs(["reshare", "3"], { npm_config_allow_key_change: "yes" }), /--allow-key-change takes no value/);
  assert.throws(() => parseArgs(["reshare", "3", "--allow-key-change=false"]), /--allow-key-change takes no value/);
  assert.throws(() => parseArgs(["reshare", "3", "--no-allow-key-change"]), /unknown option --no-allow-key-change/);
  assert.equal(errorText("pt", "--allow-key-change takes no value: write it to allow, leave it out not to"), "--allow-key-change não leva valor: escreva-a para permitir, deixe-a de fora para não permitir");
});
