/** Secret files of the authority and the operator: mode 600 in a folder with mode 700 (no effect on Windows). */

import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

const POSIX = process.platform !== "win32";

export function warrantHome(env: Record<string, string | undefined> = process.env): string {
  return env.WARRANT_HOME ? resolve(env.WARRANT_HOME) : join(homedir(), ".warrant");
}

function ensureDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (POSIX && (statSync(dir).mode & 0o077) !== 0) chmodSync(dir, 0o700);
}

export function writeSecretJson(path: string, value: unknown): void {
  ensureDir(dirname(path));
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v), 2)}\n`, { mode: 0o600 });
  if (POSIX) chmodSync(tmp, 0o600);
  renameSync(tmp, path);
}

export function readSecretJson<T>(path: string): T | null {
  if (!existsSync(path)) return null;
  if (POSIX && (statSync(path).mode & 0o077) !== 0) chmodSync(path, 0o600);
  return JSON.parse(readFileSync(path, "utf8")) as T;
}
