/** npm run guardian -- prove <github-user>, as its own process, on a throwaway folder and instance file. */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { parseProof, verifyClaim } from "@warrant/chain";

import { parseArgs } from "../src/args.js";
import { initIdentity } from "../src/identity.js";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

test("args: prove takes one GitHub user name", () => {
  assert.deepEqual(parseArgs(["prove", "@octocat"]), { command: "prove", github: "octocat" });
  assert.throws(() => parseArgs(["prove"]), /needs your GitHub user name/);
  assert.throws(() => parseArgs(["prove", "a b"]), /not a GitHub user name/);
  assert.throws(() => parseArgs(["prove", "a", "b"]), /unexpected argument/);
});

test("prove prints a signed proof for a guardian of the instance, never the secret, and signs nothing for anyone else", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "warrant-prove-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const { identity } = await initIdentity(home, { label: "g", fund: async () => "existed" });
  const file = JSON.parse(readFileSync(join(ROOT, "reference/testnet.json"), "utf8")) as { contract: string; guardians: { address: string }[] };
  const run = () => {
    writeFileSync(join(home, "instance.json"), JSON.stringify(file));
    return spawnSync(process.execPath, ["--import", "tsx", "packages/guardian/src/main.ts", "prove", "octocat"], {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, WARRANT_HOME: home, WARRANT_INSTANCE: join(home, "instance.json"), WARRANT_KEYSTORE: "off", WARRANT_LANG: "en", NO_COLOR: "1" },
    });
  };
  const stranger = run();
  assert.equal(stranger.status, 3, stranger.stderr);
  assert.equal(parseProof(stranger.stdout), null);

  file.guardians[1]!.address = identity.address;
  const r = run();
  assert.equal(r.status, 0, r.stderr);
  const p = parseProof(r.stdout);
  assert.ok(p && verifyClaim(p), r.stdout);
  assert.deepEqual([p.contract, p.index, p.account, p.github], [file.contract, 2, identity.address, "octocat"]);
  assert.ok(!r.stdout.includes(identity.keypair.secret()) && !r.stderr.includes(identity.keypair.secret()));
});
