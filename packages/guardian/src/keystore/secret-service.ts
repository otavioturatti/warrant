/**
 * Linux (and other systems with libsecret): the data key in the Secret
 * Service of the user's session (GNOME Keyring, KWallet, KeePassXC), with the
 * attributes service=warrant-guardian and key=<the folder's key id>.
 *
 * Through secret-tool (package libsecret-tools on Debian and Ubuntu,
 * libsecret on Fedora and Arch). The key is written to its standard input;
 * the arguments hold only the label and the attributes. It needs a session
 * bus with a Secret Service on it and an unlocked default collection, which a
 * desktop session has; a server reached over ssh usually has neither, and
 * then the vault falls back (vault.ts). Paths here are POSIX ones: this
 * backend is never tried on Windows.
 */

import { existsSync } from "node:fs";
import { posix } from "node:path";

import { ForeignKeyError, KeystoreUnavailableError, keyFromHex, type KeyProtector, type ProtectorRecord } from "./protector.js";
import { failure, runProcess, type ProcessRunner } from "./run.js";

export const SECRET_SERVICE_LABEL = "Warrant guardian data key";
const SERVICE = "warrant-guardian";

type Env = Record<string, string | undefined>;

const attrs = (keyId: string) => ["service", SERVICE, "key", keyId];

/**
 * The folders secret-tool is taken from, in this order: the system's own
 * (where the distribution's libsecret-tools puts it) and NixOS's. The PATH is
 * not read: npm run puts node_modules/.bin first in it, and a relative entry
 * would be the current folder, so any program named secret-tool there would
 * receive the data key on its standard input (audit G10).
 */
export const SECRET_TOOL_DIRS = ["/usr/bin", "/bin", "/usr/local/bin", "/run/current-system/sw/bin"] as const;

/** secret-tool in a system folder (SECRET_TOOL_DIRS), or null. */
export function findSecretTool(exists: (p: string) => boolean = existsSync): string | null {
  for (const dir of SECRET_TOOL_DIRS) {
    const path = posix.join(dir, "secret-tool");
    if (exists(path)) return path;
  }
  return null;
}

export interface SecretServiceOptions {
  run?: ProcessRunner;
  platform?: NodeJS.Platform;
  env?: Env;
  exists?: (path: string) => boolean;
  /** The secret-tool to run (default: the one in a system folder, findSecretTool). */
  tool?: string;
}

export function secretServiceProtector(o: SecretServiceOptions = {}): KeyProtector {
  const run = o.run ?? runProcess;
  const platform = o.platform ?? process.platform;
  const env = o.env ?? process.env;
  const exists = o.exists ?? existsSync;
  // Never a bare name: without one in a system folder, available() is false and nothing runs.
  const tool = () => o.tool ?? findSecretTool(exists) ?? "/usr/bin/secret-tool";
  const bus = () => Boolean(env.DBUS_SESSION_BUS_ADDRESS) || (Boolean(env.XDG_RUNTIME_DIR) && exists(posix.join(env.XDG_RUNTIME_DIR!, "bus")));
  const lookup = (keyId: string): Buffer => {
    const r = run(tool(), ["lookup", ...attrs(keyId)]);
    if (r.status === 0 && r.stdout.trim()) return keyFromHex(r.stdout, "secret-service");
    // secret-tool says nothing and exits 1 when no item matches.
    if ((r.status === 0 || r.status === 1) && !r.error && !r.stderr.trim()) throw new ForeignKeyError(`secret-service: no item ${SERVICE}/${keyId} in this session's keyring`);
    throw new KeystoreUnavailableError(`secret-service: ${failure(r)}`);
  };
  return {
    name: "secret-service",
    available: () => platform !== "win32" && platform !== "darwin" && (o.tool !== undefined || findSecretTool(exists) !== null) && bus(),
    protect: (dataKey: Buffer, keyId: string): ProtectorRecord => {
      const r = run(tool(), ["store", `--label=${SECRET_SERVICE_LABEL}`, ...attrs(keyId)], { input: dataKey.toString("hex") });
      if (r.status !== 0) throw new KeystoreUnavailableError(`secret-service: ${failure(r)}`);
      let back: Buffer;
      try {
        back = lookup(keyId);
      } catch (err) {
        throw new KeystoreUnavailableError(`secret-service: the keyring did not keep the key (${(err as Error).message})`);
      }
      if (!back.equals(dataKey)) throw new KeystoreUnavailableError("secret-service: the keyring did not keep the key (another value came back)");
      return { service: SERVICE };
    },
    unprotect: (_record: ProtectorRecord, keyId: string): Buffer => lookup(keyId),
    forget: (_record: ProtectorRecord, keyId: string): void => {
      run(tool(), ["clear", ...attrs(keyId)]);
    },
  };
}
