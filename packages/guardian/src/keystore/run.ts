/**
 * The only place the guardian command starts another program: the system's
 * own keystore tool, which is
 *
 *   Windows  %SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe (DPAPI)
 *   macOS    /usr/bin/security (the keychain)
 *   Linux    secret-tool (the Secret Service)
 *
 * A secret goes to the program's standard input, never into its arguments,
 * which other users of the computer can read in the process list. No shell
 * is involved.
 */

import { spawnSync } from "node:child_process";

export interface RunResult {
  /** The exit code; null when the program did not finish (timeout, signal, not found). */
  status: number | null;
  stdout: string;
  stderr: string;
  error?: Error;
}

export interface RunOptions {
  /** Written to the program's standard input. */
  input?: string;
  timeoutMs?: number;
}

export type ProcessRunner = (command: string, args: readonly string[], opts?: RunOptions) => RunResult;

/** A keystore tool that stops answering (an unlock prompt nobody sees) does not hang the command. */
export const TOOL_TIMEOUT_MS = 60_000;

export const runProcess: ProcessRunner = (command, args, opts = {}) => {
  const r = spawnSync(command, [...args], {
    input: opts.input ?? "",
    encoding: "utf8",
    timeout: opts.timeoutMs ?? TOOL_TIMEOUT_MS,
    windowsHide: true,
    shell: false,
    maxBuffer: 1 << 20,
  });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "", ...(r.error ? { error: r.error } : {}) };
};

/** Why a run failed, in one line (never the standard output, which may hold a key). */
export function failure(r: RunResult): string {
  const code = (r.error as NodeJS.ErrnoException | undefined)?.code;
  if (code === "ENOENT") return "the program is not installed";
  if (code === "ETIMEDOUT") return "no answer in time";
  if (r.error) return r.error.message;
  const line = r.stderr.trim().split(/\r?\n/).find((l) => l.trim()) ?? "";
  return line ? line.trim().slice(0, 300) : `exit code ${r.status}`;
}
