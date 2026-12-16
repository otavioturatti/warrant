/**
 * The guardian's folder, ~/.warrant (or WARRANT_HOME). The only place this
 * command writes. Secrets are written with mode 600 inside a folder with mode
 * 700. On Windows the modes do not apply; the folder sits in the user's own
 * profile, which other standard users cannot read by default (administrators
 * and the system can). With WARRANT_PASSPHRASE_FILE or WARRANT_PASSPHRASE set,
 * secret files are also encrypted with the passphrase (passphrase.ts).
 */

import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { isSealed, openSealed, passphraseFromEnv, sealForWrite } from "./passphrase.js";

const POSIX = process.platform !== "win32";

export function warrantHome(env: Record<string, string | undefined> = process.env): string {
  return env.WARRANT_HOME ? resolve(env.WARRANT_HOME) : join(homedir(), ".warrant");
}

export function ensureDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (POSIX && (statSync(dir).mode & 0o077) !== 0) chmodSync(dir, 0o700);
}

/**
 * Writes JSON readable only by the owner, atomically (temporary file, then
 * rename); sealed with the passphrase when one is set.
 */
export function writeSecretJson(path: string, value: unknown): void {
  const pass = passphraseFromEnv();
  const json = JSON.stringify(value, null, 2);
  ensureDir(dirname(path));
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `${pass === null ? json : sealForWrite(json, pass)}\n`, { mode: 0o600 });
  if (POSIX) chmodSync(tmp, 0o600);
  renameSync(tmp, path);
}

/**
 * Reads a secret JSON file, tightening its mode if someone loosened it. A
 * sealed file needs the passphrase; a clear one read while a passphrase is
 * set is sealed in place.
 */
export function readSecretJson<T>(path: string): T | null {
  if (!existsSync(path)) return null;
  if (POSIX && (statSync(path).mode & 0o077) !== 0) chmodSync(path, 0o600);
  const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
  const pass = passphraseFromEnv();
  if (isSealed(parsed)) {
    if (pass === null) throw new Error(`${path} is encrypted with a passphrase: set WARRANT_PASSPHRASE_FILE to a file that holds it (or WARRANT_PASSPHRASE) and run the command again`);
    return JSON.parse(openSealed(parsed, pass, path)) as T;
  }
  if (pass !== null) writeSecretJson(path, parsed);
  return parsed as T;
}

/** A public file (the guardian card). */
export function writePublicText(path: string, text: string): void {
  ensureDir(dirname(path));
  writeFileSync(path, text.endsWith("\n") ? text : `${text}\n`, { mode: 0o644 });
}

export function removeFile(path: string): void {
  rmSync(path, { force: true });
}
