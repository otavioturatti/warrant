/**
 * The guardian's folder, ~/.warrant (or WARRANT_HOME). The only place this
 * command writes, besides the file a guardian names for `backup <file>`.
 * Secret files are encrypted at rest (keystore/vault.ts: by default the data
 * key is kept by the system's own keystore) and written with mode 600 inside
 * a folder with mode 700. On Windows the modes do not apply; the folder sits
 * in the user's own profile, which other standard users cannot read by
 * default (administrators and the system can).
 */

import { randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  constants as fsConstants,
  existsSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { constants, homedir, hostname } from "node:os";
import { dirname, join, resolve } from "node:path";

import { homeOf, parseSecretJson, vaultFor } from "./keystore/vault.js";

const POSIX = process.platform !== "win32";

export function warrantHome(env: Record<string, string | undefined> = process.env): string {
  return env.WARRANT_HOME ? resolve(env.WARRANT_HOME) : join(homedir(), ".warrant");
}

export function ensureDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (POSIX && (statSync(dir).mode & 0o077) !== 0) chmodSync(dir, 0o700);
}

/**
 * Writes a file readable only by the owner, atomically: a temporary file
 * flushed to disk, then a rename over the old one. With `wipeOld`, on Linux
 * and macOS the old file's bytes are also overwritten with zeros through a
 * handle kept open across the rename. That is a best effort: an SSD, a
 * copy-on-write file system, a snapshot or a backup may still hold them.
 */
export function writeFileAtomic(path: string, text: string, wipeOld = false): void {
  ensureDir(dirname(path));
  // A name of its own (process and random part), created new: two writers never share it (audit G9).
  const tmp = `${path}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  const fd = openSync(tmp, "wx", 0o600);
  try {
    writeSync(fd, text);
    fsyncSync(fd);
  } catch (err) {
    closeSync(fd);
    rmSync(tmp, { force: true });
    throw err;
  }
  closeSync(fd);
  if (POSIX) chmodSync(tmp, 0o600);
  const old = wipeOld && POSIX ? openOwnFile(path) : null;
  try {
    renameSync(tmp, path);
    if (old !== null) zeroFile(old);
  } finally {
    if (old !== null) closeSync(old);
  }
}

/**
 * Opens a file of the folder for writing only when the name is its only one:
 * not a symbolic link, and not a name that shares its bytes with another (a
 * hard link). Someone who can write to the folder can plant either, and
 * zeroing through it would destroy a file outside the folder (verification of
 * 20/12, round 2, R2). Null when it is not such a file, or not there.
 */
function openOwnFile(path: string): number | null {
  let seen;
  try {
    seen = lstatSync(path);
  } catch {
    return null;
  }
  if (!seen.isFile() || seen.nlink !== 1) return null;
  let fd: number;
  try {
    // O_NOFOLLOW where the system has it (Linux, macOS): a link put there after the lstat is not opened either.
    fd = openSync(path, fsConstants.O_RDWR | (fsConstants.O_NOFOLLOW ?? 0));
  } catch (err) {
    // Gone, or turned into a link meanwhile; any other failure (no permission, say) is reported as before.
    if (["ENOENT", "ELOOP", "EMLINK"].includes((err as NodeJS.ErrnoException).code ?? "")) return null;
    throw err;
  }
  const now = fstatSync(fd);
  if (now.isFile() && now.nlink === 1 && now.ino === seen.ino && now.dev === seen.dev) return fd;
  closeSync(fd);
  return null;
}

function zeroFile(fd: number): void {
  const size = fstatSync(fd).size;
  if (size > 0) writeSync(fd, Buffer.alloc(size), 0, size, 0);
  fsyncSync(fd);
}

/** Writes a secret JSON file, sealed by the folder's vault (as it is with WARRANT_KEYSTORE=off). */
export function writeSecretJson(path: string, value: unknown): void {
  const vault = vaultFor(homeOf(path));
  writeFileAtomic(path, `${vault.seal(JSON.stringify(value, null, 2))}\n`, true);
}

/**
 * Reads a secret JSON file, tightening its mode if someone loosened it. A
 * file sealed by the previous passphrase mode is rewritten sealed. The vault
 * is opened first: opening it may migrate the folder, and the file is read as
 * it is after that. A file in clear text in an encrypted folder stops the
 * command (keystore/vault.ts). A file that is not valid JSON stops it too,
 * with an error that quotes nothing of the file (parseSecretJson).
 */
export function readSecretJson<T>(path: string): T | null {
  if (!existsSync(path)) return null;
  if (POSIX && (statSync(path).mode & 0o077) !== 0) chmodSync(path, 0o600);
  const vault = vaultFor(homeOf(path));
  const parsed = parseSecretJson(readFileSync(path, "utf8"), path);
  const { value, old } = vault.read(parsed, path);
  if (old && vault.backend !== null) writeFileAtomic(path, `${vault.seal(JSON.stringify(value, null, 2))}\n`, true);
  return value as T;
}

/** A new file that must not exist yet (the backup), readable only by the owner. */
export function writeNewFile(path: string, text: string): void {
  const fd = openSync(path, "wx", 0o600);
  try {
    writeSync(fd, text);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** A public file (the guardian card). */
export function writePublicText(path: string, text: string): void {
  ensureDir(dirname(path));
  writeFileSync(path, text.endsWith("\n") ? text : `${text}\n`, { mode: 0o644 });
}

/** Moves a file within the home folder (its bytes, sealed or not, unchanged). */
export function moveFile(from: string, to: string): void {
  renameSync(from, to);
}

export function removeFile(path: string): void {
  rmSync(path, { force: true });
}

/**
 * Removes a secret file after overwriting its bytes with zeros (a best
 * effort, as in writeFileAtomic: an SSD, a copy-on-write file system, a
 * snapshot or a backup may still hold them). A symbolic link or a hard link
 * is only removed: its bytes may be a file outside the folder.
 */
export function removeSecretFile(path: string): void {
  // A symbolic link or a hard link loses only its name here: its bytes are not the folder's to wipe (round 2, R2).
  const fd = openOwnFile(path);
  if (fd !== null) {
    try {
      zeroFile(fd);
    } finally {
      closeSync(fd);
    }
  }
  rmSync(path, { force: true });
}

// ------------------------------------------------------------------- lock

const LOCK = "guardian.lock";
/** Held for an instant by the one command that takes a stale lock over. */
const BREAK = "guardian.lock.break";

interface LockFile {
  pid: number;
  host: string;
  startedAt: string;
}

/** Whether a process with this id runs on this computer (signal 0 only asks; EPERM: it runs as someone else). */
function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The lock's holder, or null when the lock is left over from a command that is gone. */
function holderOf(path: string): LockFile | null {
  let f: Partial<LockFile>;
  try {
    f = JSON.parse(readFileSync(path, "utf8")) as Partial<LockFile>;
  } catch {
    // Being written right now (a fraction of a second), or left half written by a crash long ago.
    try {
      return Date.now() - statSync(path).mtimeMs < 10_000 ? { pid: 0, host: "", startedAt: "just now" } : null;
    } catch {
      return null;
    }
  }
  if (typeof f.pid !== "number") return null;
  const holder = { pid: f.pid, host: String(f.host ?? ""), startedAt: String(f.startedAt ?? "") };
  // A lock written on another computer (a folder copied or synced while a command ran) cannot be checked from here.
  if (holder.host !== hostname()) return holder;
  return running(f.pid) ? holder : null;
}

/** Tests run a second command here, between seeing a stale lock and taking it over, as a race would. */
export const lockSeam = { staleSeen: (): void => {} };

const readText = (path: string): string | null => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
};

/** Waits a little without returning to the event loop (the lock is taken before anything else runs). */
const pause = (ms: number): void => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Removes the stale lock `seen` (verification of 20/12, V7): only one command
 * at a time does it (a second lock file of its own, created new), and only if
 * the lock is still the one it saw stale; another command may have taken it
 * over meanwhile, and its fresh lock stays. False when another command is
 * doing it right now.
 */
function breakStale(path: string, brk: string, seen: string | null): boolean {
  let fd: number;
  try {
    fd = openSync(brk, "wx", 0o600);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    // Another command is at it (an instant), or one died at it long ago.
    try {
      if (Date.now() - statSync(brk).mtimeMs > 10_000) rmSync(brk, { force: true });
    } catch {
      // Gone already.
    }
    return false;
  }
  closeSync(fd);
  try {
    if (readText(path) === seen) rmSync(path, { force: true });
  } finally {
    rmSync(brk, { force: true });
  }
  return true;
}

export const homeBusy = (home: string, h: LockFile) =>
  `another guardian command is running with ${home} (process ${h.pid}${h.host && h.host !== hostname() ? ` on ${h.host}` : ""}, started ${h.startedAt}): wait for it to end, or stop it (Ctrl+C in its window), and run this command again. Two commands at once could each draw their own DKG polynomial or nonces. If no guardian command is running, delete ${join(home, LOCK)}`;

/**
 * Takes the guardian folder for this process (audit G9): a lock file created
 * new (open "wx"), with this process's id. While it is held, a second guardian
 * command on the same folder stops with a message; a lock whose process is
 * gone (killed, a power cut) is taken over. Returns the release, which only
 * removes a lock this process holds; it also runs when the process exits.
 */
export function lockHome(home: string): () => void {
  ensureDir(home);
  const path = join(home, LOCK);
  const mine = `${JSON.stringify({ pid: process.pid, host: hostname(), startedAt: new Date().toISOString() } satisfies LockFile)}\n`;
  for (let attempt = 0; ; attempt++) {
    let fd: number;
    try {
      fd = openSync(path, "wx", 0o600);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      const seen = readText(path);
      const h = holderOf(path);
      if (h !== null || attempt >= 20) throw new Error(homeBusy(home, h ?? { pid: 0, host: "", startedAt: "just now" }));
      lockSeam.staleSeen();
      if (!breakStale(path, join(home, BREAK), seen)) pause(25);
      continue;
    }
    try {
      writeSync(fd, mine);
    } finally {
      closeSync(fd);
    }
    break;
  }
  wipeLeftTemps(home);
  let held = true;
  // Ctrl+C or a termination signal ends the command as before, and the lock goes with it (verification of 20/12, V7).
  const onSignal = (sig: NodeJS.Signals) => {
    release();
    process.exit(128 + (constants.signals[sig] ?? 0));
  };
  const release = () => {
    if (!held) return;
    held = false;
    process.removeListener("exit", release);
    for (const s of LOCK_SIGNALS) process.removeListener(s, onSignal);
    try {
      if (readFileSync(path, "utf8") === mine) rmSync(path, { force: true });
    } catch {
      // Already gone.
    }
  };
  process.on("exit", release);
  for (const s of LOCK_SIGNALS) process.on(s, onSignal);
  return release;
}

/** The temporary name writeFileAtomic gives a file: <file>.<pid>.<12 hex>.tmp. */
const TEMP = /^.+\.(\d+)\.[0-9a-f]{12}\.tmp$/;

/**
 * Wipes the temporary files a command left when it died while writing
 * (verification of 20/12, I2): with names of their own they are never
 * written over, and one may hold a secret (sealed, or in clear text with
 * WARRANT_KEYSTORE=off). Runs with the folder taken, so no command of this
 * computer is writing; a file whose process still runs is left alone.
 */
function wipeLeftTemps(home: string): void {
  const dirs = [home];
  const inst = join(home, "instances");
  try {
    for (const c of readdirSync(inst)) dirs.push(join(inst, c));
  } catch {
    // No instance yet.
  }
  for (const d of dirs) {
    let names: string[];
    try {
      names = readdirSync(d);
    } catch {
      continue;
    }
    for (const n of names) {
      const m = TEMP.exec(n);
      if (!m || running(Number(m[1]))) continue;
      try {
        removeSecretFile(join(d, n));
      } catch {
        // Gone already, or not a file: left as it is.
      }
    }
  }
}

/** The signals that stop a command: Ctrl+C, a termination request, the terminal closing (on every system that has them). */
const LOCK_SIGNALS: NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];
