/**
 * A key protector keeps the guardian's data key: 32 random bytes that
 * encrypt the secret files of ~/.warrant (vault.ts). Only the data key is
 * handed to a protector; the files never leave the folder.
 *
 * Built in, one per system, chosen by detection (vault.ts) or forced with
 * WARRANT_KEYSTORE:
 *
 *   dpapi           Windows: DPAPI, scope CurrentUser (dpapi.ts)
 *   keychain        macOS: the user's login keychain, through /usr/bin/security (keychain.ts)
 *   secret-service  Linux: the Secret Service of the session (GNOME Keyring,
 *                   KWallet, KeePassXC), through secret-tool (secret-service.ts)
 *   passphrase      any system: scrypt of a passphrase (passphrase.ts)
 *
 * A backend for servers fits the same interface: protect() hands the data
 * key to the service and returns what is needed to get it back (a blob sealed
 * to the TPM2 by systemd-creds, a ciphertext of a Vault transit key or of a
 * cloud KMS), unprotect() asks for it again, forget() deletes what the
 * service keeps. No such backend is part of this version.
 */

export type ProtectorName = "dpapi" | "keychain" | "secret-service" | "passphrase";

export const PROTECTOR_NAMES: readonly ProtectorName[] = ["dpapi", "keychain", "secret-service", "passphrase"];

/** The size of a data key. */
export const DATA_KEY_BYTES = 32;

/** What keystore.json keeps for a backend: never the data key in clear. */
export type ProtectorRecord = Record<string, string>;

export interface KeyProtector {
  readonly name: ProtectorName;
  /** Whether the backend can be tried on this computer (its tool is there); no secret is involved. */
  available(): boolean;
  /** Protects a data key; `keyId` names it (16 random bytes in hex, not secret). */
  protect(dataKey: Buffer, keyId: string): ProtectorRecord;
  /**
   * The data key back. Throws ForeignKeyError when the backend answers but the
   * key is not this account's on this computer, KeystoreUnavailableError when
   * the backend cannot be reached.
   */
  unprotect(record: ProtectorRecord, keyId: string): Buffer;
  /** Deletes what protect() left outside ~/.warrant (a keychain item), if anything. */
  forget(record: ProtectorRecord, keyId: string): void;
}

/** The backend cannot be reached or refused to work (tool missing, no session service, keychain locked). */
export class KeystoreUnavailableError extends Error {}

/** The backend answered, but the key belongs to another account or another computer (or its record was changed). */
export class ForeignKeyError extends Error {}

/** A data key of the right size, or an error naming the backend. */
export function checkedKey(bytes: Buffer, backend: ProtectorName): Buffer {
  if (bytes.length !== DATA_KEY_BYTES) throw new KeystoreUnavailableError(`${backend}: the key that came back has ${bytes.length} bytes, not ${DATA_KEY_BYTES}`);
  return bytes;
}

const HEX_KEY = /^[0-9a-f]{64}$/;

/** A data key from its hex form, as the keychain and the Secret Service keep it. */
export function keyFromHex(text: string, backend: ProtectorName): Buffer {
  const t = text.trim();
  if (!HEX_KEY.test(t)) throw new KeystoreUnavailableError(`${backend}: the stored item is not a Warrant data key`);
  return Buffer.from(t, "hex");
}
