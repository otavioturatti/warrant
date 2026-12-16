/**
 * macOS: the data key as a generic password in the user's login keychain,
 * service "warrant-guardian", account the folder's key id.
 *
 * Through /usr/bin/security, which ships with macOS. The item is added in
 * interactive mode (security -i) with the command written to standard
 * input, so the key never appears in the process list; it is read back with
 * find-generic-password -w, whose arguments hold only the service and the
 * key id. Items that security itself adds are readable again by security
 * without a dialog while the keychain is unlocked (it is, in the user's own
 * session).
 */

import { existsSync } from "node:fs";

import { ForeignKeyError, KeystoreUnavailableError, keyFromHex, type KeyProtector, type ProtectorRecord } from "./protector.js";
import { failure, runProcess, type ProcessRunner } from "./run.js";

export const KEYCHAIN_SERVICE = "warrant-guardian";
const SECURITY = "/usr/bin/security";
/** errSecItemNotFound, as security's exit code. */
const NOT_FOUND = 44;

const ID = /^[0-9a-f]{32}$/;

function quoted(keychain: string): string {
  if (/["\\\r\n]/.test(keychain)) throw new Error("keychain path: no quotes, backslashes or line breaks");
  return `"${keychain}"`;
}

/** The line written to `security -i`: add (or update, -U) the item. */
export function keychainAddCommand(keyId: string, secretHex: string, keychain?: string): string {
  if (!ID.test(keyId) || !/^[0-9a-f]+$/.test(secretHex)) throw new Error("keychain: bad key id or key");
  return `add-generic-password -U -a ${keyId} -s ${KEYCHAIN_SERVICE} -w ${secretHex}${keychain ? ` ${quoted(keychain)}` : ""}\n`;
}

export interface KeychainOptions {
  run?: ProcessRunner;
  platform?: NodeJS.Platform;
  exists?: (path: string) => boolean;
  /** A keychain file instead of the default one (the tests use a throwaway keychain). */
  keychain?: string;
}

export function keychainProtector(o: KeychainOptions = {}): KeyProtector {
  const run = o.run ?? runProcess;
  const platform = o.platform ?? process.platform;
  const exists = o.exists ?? existsSync;
  const kc = o.keychain ? [o.keychain] : [];
  const find = (keyId: string): Buffer => {
    const r = run(SECURITY, ["find-generic-password", "-a", keyId, "-s", KEYCHAIN_SERVICE, "-w", ...kc]);
    if (r.status === 0) return keyFromHex(r.stdout, "keychain");
    if (r.status === NOT_FOUND) throw new ForeignKeyError(`keychain: no item ${KEYCHAIN_SERVICE}/${keyId} in this user's keychain`);
    throw new KeystoreUnavailableError(`keychain: ${failure(r)}`);
  };
  return {
    name: "keychain",
    available: () => platform === "darwin" && exists(SECURITY),
    protect: (dataKey: Buffer, keyId: string): ProtectorRecord => {
      const hex = dataKey.toString("hex");
      const r = run(SECURITY, ["-i"], { input: keychainAddCommand(keyId, hex, o.keychain) });
      if (r.status !== 0) throw new KeystoreUnavailableError(`keychain: ${failure(r)}`);
      let back: Buffer;
      try {
        back = find(keyId);
      } catch (err) {
        throw new KeystoreUnavailableError(`keychain: the keychain did not keep the key (${(err as Error).message})`);
      }
      if (!back.equals(dataKey)) throw new KeystoreUnavailableError("keychain: the keychain did not keep the key (another value came back)");
      return { service: KEYCHAIN_SERVICE };
    },
    unprotect: (_record: ProtectorRecord, keyId: string): Buffer => find(keyId),
    forget: (_record: ProtectorRecord, keyId: string): void => {
      run(SECURITY, ["delete-generic-password", "-a", keyId, "-s", KEYCHAIN_SERVICE, ...kc]);
    },
  };
}
