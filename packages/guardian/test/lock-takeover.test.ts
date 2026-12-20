/**
 * The guardian folder's lock (audit G9), when the lock is stale
 * (verification of 20/12, V7). Two commands that find the same stale lock
 * must not both take it: each one used to delete the lock it found and
 * create its own, so the second could delete the first one's fresh lock.
 * And a lock goes away when the command is stopped with Ctrl+C or a
 * termination signal, which is how most stale locks were made.
 */

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { lockHome, lockSeam } from "../src/home.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const made: string[] = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
const fresh = () => {
  const d = mkdtempSync(join(tmpdir(), "warrant-lock-takeover-"));
  made.push(d);
  const home = join(d, "home");
  mkdirSync(home, { recursive: true });
  return home;
};

/** A lock left by a command that is gone (its process ended). */
function staleLock(home: string): string {
  const dead = spawnSync(process.execPath, ["-e", ""]).pid!;
  const path = join(home, "guardian.lock");
  writeFileSync(path, `${JSON.stringify({ pid: dead, host: hostname(), startedAt: "2026-12-19T00:00:00.000Z" })}\n`);
  return path;
}

test("two commands that find the same stale lock: one takes it over, the other stops (verification 20/12, V7)", () => {
  const home = fresh();
  const path = staleLock(home);
  let other: (() => void) | null = null;
  const real = lockSeam.staleSeen;
  // Right after this command sees the stale lock, another command finds it too and takes it over.
  lockSeam.staleSeen = () => {
    if (other !== null) return;
    other = () => {};
    other = lockHome(home);
  };
  try {
    assert.throws(() => lockHome(home), /another guardian command is running/, "the second one to take it over finds the first one's lock");
  } finally {
    lockSeam.staleSeen = real;
  }
  assert.ok(existsSync(path), "the lock of the command that took it over is still there");
  (other as unknown as () => void)();
  assert.ok(!existsSync(path), "and it goes away with that command");
  assert.ok(!existsSync(join(home, "guardian.lock.break")), "nothing else is left");
});

test("a stale lock alone is still taken over, and released at the end (audit G9)", () => {
  const home = fresh();
  const path = staleLock(home);
  const release = lockHome(home);
  assert.equal((JSON.parse(readFileSync(path, "utf8")) as { pid: number }).pid, process.pid);
  release();
  assert.ok(!existsSync(path));
});

/** A guardian command holding the folder, in a process of its own. */
async function holder(home: string) {
  const code = `const m = await import(${JSON.stringify(join(ROOT, "packages/guardian/src/home.ts"))}); m.lockHome(process.env.WARRANT_HOME); console.log("held"); setInterval(() => {}, 1000);`;
  const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], { cwd: ROOT, env: { ...process.env, WARRANT_HOME: home }, stdio: ["ignore", "pipe", "inherit"] });
  await new Promise<void>((ok, fail) => {
    child.stdout.on("data", (b: Buffer) => b.toString().includes("held") && ok());
    child.on("exit", (c) => fail(new Error(`the holder exited (${c})`)));
  });
  return child;
}

// On Windows a child process cannot be sent a signal (kill ends it at once); Ctrl+C in a console reaches node as SIGINT there too.
const signals = process.platform === "win32" ? { skip: "no signals to a child process on Windows" } : {};

for (const [sig, code] of [["SIGINT", 130], ["SIGTERM", 143]] as const) {
  test(`a command stopped by ${sig}${sig === "SIGINT" ? " (Ctrl+C)" : ""} leaves no lock behind (verification 20/12, V7)`, signals, async () => {
    const home = fresh();
    const child = await holder(home);
    assert.ok(existsSync(join(home, "guardian.lock")));
    const exited = new Promise<number | null>((ok) => child.on("exit", (c) => ok(c)));
    child.kill(sig);
    assert.equal(await exited, code, `it ends as a ${sig} ends a program`);
    assert.ok(!existsSync(join(home, "guardian.lock")), "the lock is gone");
  });
}

test("a temporary file left by a command that died while writing is wiped when the folder is next taken (verification 20/12, I2)", async () => {
  const home = fresh();
  const inst = join(home, "instances", "CXYZ");
  mkdirSync(inst, { recursive: true });
  const dead = spawnSync(process.execPath, ["-e", ""]).pid!;
  const left = [join(home, `identity.json.${dead}.0a1b2c3d4e5f.tmp`), join(inst, `share.json.${dead}.abcdef012345.tmp`)];
  for (const f of left) writeFileSync(f, "{\"share\":\"secret\"}\n");
  // One written right now by a live process (another computer's command on a synced folder, say) is not touched.
  const live = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"]);
  const kept = join(inst, `told.json.${live.pid}.0123456789ab.tmp`);
  writeFileSync(kept, "{}\n");
  // And a file that only looks like one is not touched either.
  const other = join(inst, "notes.tmp");
  writeFileSync(other, "x\n");
  try {
    const release = lockHome(home);
    for (const f of left) assert.ok(!existsSync(f), `${f} is gone`);
    assert.ok(existsSync(kept), "a live writer's temporary file stays");
    assert.ok(existsSync(other));
    release();
  } finally {
    live.kill("SIGKILL");
  }
});
