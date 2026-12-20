/**
 * Two guardian commands on the same folder at once (audit G9): a second run
 * stops while the first holds the folder, instead of both drawing a DKG
 * polynomial or proof-of-possession nonces and each keeping the other's file;
 * and two writes of the same file do not share a temporary file.
 */

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { writeFileAtomic } from "../src/home.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const made: string[] = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
const fresh = () => {
  const d = mkdtempSync(join(tmpdir(), "warrant-lock-"));
  made.push(d);
  return join(d, "home");
};

const guardian = (home: string, args: string[]) =>
  spawnSync(process.execPath, ["--import", "tsx", "packages/guardian/src/main.ts", ...args], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, WARRANT_HOME: home, WARRANT_KEYSTORE: "off", WARRANT_LANG: "en" },
    timeout: 60_000,
  });

/** Another process that holds the folder, as a guardian command waiting in another window would. */
async function holder(home: string) {
  const code = `const m = await import(${JSON.stringify(pathToFileURL(join(ROOT, "packages/guardian/src/home.ts")).href)}); m.lockHome(process.env.WARRANT_HOME); console.log("held"); setInterval(() => {}, 1000);`;
  const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], { cwd: ROOT, env: { ...process.env, WARRANT_HOME: home }, stdio: ["ignore", "pipe", "inherit"] });
  await new Promise<void>((ok, fail) => {
    child.stdout.on("data", (b: Buffer) => b.toString().includes("held") && ok());
    child.on("exit", (c) => fail(new Error(`the holder exited (${c})`)));
  });
  return child;
}

test("a second guardian command on the same folder stops while the first one runs, and runs once it is gone (audit G9)", async () => {
  const home = fresh();
  mkdirSync(home, { recursive: true });
  const first = await holder(home);
  try {
    const second = guardian(home, ["status"]);
    assert.equal(second.status, 1, second.stdout + second.stderr);
    assert.match(second.stderr, new RegExp(`another guardian command is running with ${home.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")} \\(process ${first.pid}`));
    assert.match(second.stderr, /wait for it to end, or stop it/);
    const pt = guardian(home, ["--lang", "pt", "status"]);
    assert.match(pt.stderr, /outro comando do guardião está rodando com .+ \(processo \d+, desde .+\): espere ele terminar/);
  } finally {
    first.kill("SIGKILL");
    await new Promise((ok) => first.on("exit", ok));
  }
  // The first one died without cleaning up: its lock names a process that is gone, so it is taken over.
  const third = guardian(home, ["status"]);
  assert.equal(third.status, 0, third.stdout + third.stderr);
  assert.match(third.stdout, /no guardian identity in/);
  assert.ok(!existsSync(join(home, "guardian.lock")), "the lock is removed when the command ends");
});

test("two writes of the same file do not share a temporary file (audit G9)", () => {
  const home = fresh();
  const path = join(home, "instances", "CXYZ", "share.json");
  // Whatever is left where a fixed temporary name would go (another writer's file) is not used.
  mkdirSync(`${path}.tmp`, { recursive: true });
  writeFileAtomic(path, "{\"a\":1}\n");
  assert.equal(readFileSync(path, "utf8"), "{\"a\":1}\n");
});
