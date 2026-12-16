/**
 * Any system: the data key sealed under a passphrase, with the format of
 * ../passphrase.ts (scrypt N = 2^17, r = 8, p = 1, then ChaCha20-Poly1305).
 * The passphrase comes from WARRANT_PASSPHRASE_FILE, WARRANT_PASSPHRASE or
 * the terminal (session.ts); it is never written anywhere.
 */

import { openSealedText, sealText, SEAL_DEFAULTS, type ScryptParams } from "../passphrase.js";
import { checkedKey, type KeyProtector, type ProtectorRecord } from "./protector.js";

export interface PassphraseProtectorOptions {
  /** The passphrase, or null when none was given. */
  passphrase: () => string | null;
  /** The file named in errors (keystore.json of the folder). */
  name: string;
  /** Only tests lower them. */
  params?: ScryptParams;
}

export function passphraseProtector(o: PassphraseProtectorOptions): KeyProtector {
  const pass = (): string => {
    const p = o.passphrase();
    if (p === null) throw new Error(`${o.name} is encrypted with a passphrase: set WARRANT_PASSPHRASE_FILE to a file that holds it (or WARRANT_PASSPHRASE) and run the command again`);
    return p;
  };
  return {
    name: "passphrase",
    available: () => o.passphrase() !== null,
    protect: (dataKey: Buffer): ProtectorRecord => ({ wrapped: sealText(dataKey.toString("hex"), pass(), o.params ?? SEAL_DEFAULTS) }),
    unprotect: (record: ProtectorRecord): Buffer => checkedKey(Buffer.from(openSealedText(record.wrapped ?? "{}", pass(), o.name), "hex"), "passphrase"),
    forget: () => undefined,
  };
}
