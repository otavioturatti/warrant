/**
 * A secret file with one wrong character does not put the secret in the
 * error message (audit K5): the terminal, the shell history and any log that
 * captures the output would keep it.
 */

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { fromHex } from "@warrant/core";

import { loadShare } from "../src/secrets.js";

const made: string[] = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

const SECRET = "1d2c3b4a59687766554433221100ffeeddccbbaa99887766554433221100ffe";

test("fromHex: the error says where the input is wrong, never what it holds (audit K5)", () => {
  assert.throws(() => fromHex(`${SECRET}g`), (e: Error) => !e.message.includes(SECRET.slice(0, 16)) && /position 63/.test(e.message));
  assert.throws(() => fromHex(SECRET), (e: Error) => !e.message.includes(SECRET.slice(0, 16)) && /odd number of characters \(63\)/.test(e.message));
  assert.deepEqual([...fromHex("0x0aff")], [10, 255]);
});

test("a share.json with one wrong character does not echo the share in the error (audit K5)", () => {
  const home = join(mkdtempSync(join(tmpdir(), "warrant-k5-")), "home");
  made.push(home);
  const contract = "CAX5XZXMSXRMJ4DKCVSDPFUQ246WFS2UZKYGKOWTOBGVAYSZGMUHMX7Y";
  mkdirSync(join(home, "instances", contract), { recursive: true });
  writeFileSync(join(home, "instances", contract, "share.json"), JSON.stringify({ contract, epoch: 1, index: 1, share: `${SECRET}g`, savedAt: "x" }));
  assert.throws(
    () => loadShare(home, contract),
    (e: Error) => {
      assert.ok(!e.message.includes(SECRET.slice(0, 16)), `the message echoes the share: ${e.message.slice(0, 40)}...`);
      return true;
    },
  );
});
