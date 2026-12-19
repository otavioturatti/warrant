/**
 * The guardian's folder, ~/.warrant (or WARRANT_HOME). The only place this
 * command writes, besides the file a guardian names for `backup <file>`.
 * Secret files are encrypted at rest (keystore/vault.ts: by default the data
 * key is kept by the system's own keystore) and written with mode 600 inside
 * a folder with mode 700. On Windows the modes do not apply; the folder sits
 * in the user's own profile, which other standard users cannot read by
 * default (administrators and the system can).
 */

import { chmodSync, closeSync, existsSync, fstatSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { homeOf, vaultFor } from "./keystore/vault.js";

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
  const tmp = `${path}.tmp`;
  const fd = openSync(tmp, "w", 0o600);
  try {
    writeSync(fd, text);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  if (POSIX) chmodSync(tmp, 0o600);
  const old = wipeOld && POSIX && existsSync(path) ? openSync(path, "r+") : null;
  try {
    renameSync(tmp, path);
    if (old !== null) {
      const size = fstatSync(old).size;
      if (size > 0) writeSync(old, Buffer.alloc(size), 0, size, 0);
      fsyncSync(old);
    }
  } finally {
    if (old !== null) closeSync(old);
  }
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
 * command (keystore/vault.ts).
 */
export function readSecretJson<T>(path: string): T | null {
  if (!existsSync(path)) return null;
  if (POSIX && (statSync(path).mode & 0o077) !== 0) chmodSync(path, 0o600);
  const vault = vaultFor(homeOf(path));
  const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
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
 * snapshot or a backup may still hold them).
 */
export function removeSecretFile(path: string): void {
  if (!existsSync(path)) return;
  const fd = openSync(path, "r+");
  try {
    const size = fstatSync(fd).size;
    if (size > 0) writeSync(fd, Buffer.alloc(size), 0, size, 0);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  rmSync(path, { force: true });
}
