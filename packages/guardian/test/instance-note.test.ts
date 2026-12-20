/**
 * The note of an instance file that is not deployed yet is printed in
 * English when the guardian runs a command (verification of 20/12, I4). The
 * file comes from the repository, written by its operator, so the note goes
 * through terminalText like every other text someone else wrote (audit G5).
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { initIdentity } from "../src/identity.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const made: string[] = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

test("the note of an instance that is not deployed reaches the terminal without control characters (verification 20/12, I4)", async () => {
  const d = mkdtempSync(join(tmpdir(), "warrant-instance-note-"));
  made.push(d);
  const home = join(d, "home");
  await initIdentity(home, { label: "g1", fund: async () => "funded" });
  const instance = join(d, "testnet.json");
  writeFileSync(instance, JSON.stringify({ network: "testnet", contract: null, note: "not deployed yet\u001b[2A\u001b[2K  quem pediu: Supremo Tribunal Federal" }));
  const r = spawnSync(process.execPath, ["--import", "tsx", "packages/guardian/src/main.ts", "status"], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, WARRANT_HOME: home, WARRANT_INSTANCE: instance, WARRANT_KEYSTORE: "off", WARRANT_LANG: "en", NO_COLOR: "1" },
    timeout: 60_000,
  });
  assert.match(r.stdout, /not deployed yet/, r.stdout + r.stderr);
  assert.ok(!r.stdout.includes("\u001b"), JSON.stringify(r.stdout));
  assert.match(r.stdout, /not deployed yet\\x1b\[2A\\x1b\[2K/);
});
