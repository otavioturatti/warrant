/**
 * Windows: the data key protected with DPAPI for the current Windows user
 * (scope CurrentUser), so only this account on this computer opens it.
 *
 * No native module: Windows PowerShell 5.1, which every Windows 10 and 11
 * has, called by its full path (never pwsh, never the execution policy),
 * runs a fixed script with Add-Type -AssemblyName System.Security and
 * [System.Security.Cryptography.ProtectedData]::Protect or ::Unprotect. The
 * script reads two lines of base64 from standard input (the entropy, then the
 * bytes) and writes base64 to standard output; nothing variable is in its
 * arguments. The entropy is a fixed Warrant string: another program of the
 * same user that calls DPAPI without it does not open the blob by accident.
 * The protected blob is kept in keystore.json (vault.ts).
 */

import { existsSync } from "node:fs";
import { win32 } from "node:path";

import { checkedKey, ForeignKeyError, KeystoreUnavailableError, type KeyProtector, type ProtectorRecord } from "./protector.js";
import { failure, runProcess, type ProcessRunner } from "./run.js";

export const DPAPI_ENTROPY = "warrant/guardian/keystore/v1";

type Env = Record<string, string | undefined>;

/** Windows PowerShell 5.1 under the Windows folder (not whatever "powershell" the PATH finds first). */
export function powershellPath(env: Env = process.env): string {
  return win32.join(env.SystemRoot ?? env.windir ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
}

/**
 * The whole script, one line, the same on every run. Exit 4: DPAPI cannot be
 * loaded here; exit 3: the call failed (for Unprotect: another account,
 * another computer, another entropy or a changed blob).
 */
export function dpapiScript(call: "Protect" | "Unprotect"): string {
  return [
    "$ErrorActionPreference='Stop'",
    "try{Add-Type -AssemblyName System.Security}catch{[Console]::Error.Write('warrant-dpapi-unavailable: '+$_.Exception.Message);exit 4}",
    "try{$l=[Console]::In.ReadToEnd().Split([char]10)",
    "$e=[Convert]::FromBase64String($l[0].Trim())",
    "$d=[Convert]::FromBase64String($l[1].Trim())",
    `$o=[System.Security.Cryptography.ProtectedData]::${call}($d,$e,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)`,
    "[Console]::Out.Write([Convert]::ToBase64String($o))",
    "[Array]::Clear($d,0,$d.Length);[Array]::Clear($o,0,$o.Length)",
    "}catch{[Console]::Error.Write('warrant-dpapi-failed: '+$_.Exception.Message);exit 3}",
  ].join(";");
}

export interface DpapiOptions {
  run?: ProcessRunner;
  env?: Env;
  platform?: NodeJS.Platform;
  /** Only tests change it (to show that another entropy does not open a blob). */
  entropy?: string;
  exists?: (path: string) => boolean;
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

export function dpapiProtector(o: DpapiOptions = {}): KeyProtector {
  const run = o.run ?? runProcess;
  const env = o.env ?? process.env;
  const platform = o.platform ?? process.platform;
  const exists = o.exists ?? existsSync;
  const entropy = Buffer.from(o.entropy ?? DPAPI_ENTROPY, "utf8").toString("base64");
  const call = (op: "Protect" | "Unprotect", data: string): string => {
    const r = run(powershellPath(env), ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", dpapiScript(op)], { input: `${entropy}\n${data}\n` });
    if (r.status === 0) {
      const out = r.stdout.trim();
      if (BASE64.test(out)) return out;
      throw new KeystoreUnavailableError("DPAPI: PowerShell answered something that is not base64");
    }
    if (op === "Unprotect" && r.status === 3) throw new ForeignKeyError(`DPAPI: ${failure(r)}`);
    throw new KeystoreUnavailableError(`DPAPI: ${failure(r)}`);
  };
  return {
    name: "dpapi",
    available: () => platform === "win32" && exists(powershellPath(env)),
    protect: (dataKey: Buffer): ProtectorRecord => ({ blob: call("Protect", dataKey.toString("base64")), scope: "CurrentUser" }),
    unprotect: (record: ProtectorRecord): Buffer => {
      const blob = record.blob ?? "";
      if (!BASE64.test(blob)) throw new ForeignKeyError("DPAPI: keystore.json has no protected blob");
      return checkedKey(Buffer.from(call("Unprotect", blob), "base64"), "dpapi");
    },
    forget: () => undefined,
  };
}
