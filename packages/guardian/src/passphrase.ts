/**
 * Optional encryption of the guardian's secret files with a passphrase.
 *
 * Off by default: with neither WARRANT_PASSPHRASE_FILE nor WARRANT_PASSPHRASE
 * set, the secret files are JSON in clear text (mode 600 on Linux and macOS)
 * and the command never asks for a passphrase. With one of them set, every
 * secret file written to ~/.warrant (identity.json, share.json,
 * dkg-epoch<e>.json, told.json) is sealed:
 *
 *   key    scrypt(passphrase, salt, N = 2^17, r = 8, p = 1), 32 bytes
 *   AEAD   ChaCha20-Poly1305, random 12-byte nonce; the format, the scrypt
 *          parameters, the salt and the cipher name are its associated data
 *   file   { warrantSealed: 1, kdf: { name: "scrypt", N, r, p, salt },
 *            cipher: "chacha20-poly1305", nonce, ciphertext, tag }
 *
 * WARRANT_PASSPHRASE_FILE names a file that holds the passphrase (one final
 * newline is ignored); WARRANT_PASSPHRASE holds it directly. The passphrase
 * is never printed, logged or written by this command. This module only
 * reads files; home.ts does the writing.
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "node:crypto";
import { readFileSync } from "node:fs";

export interface ScryptParams {
  N: number;
  r: number;
  p: number;
}

/** About 128 MiB of memory and a fraction of a second per key on a laptop. */
export const SEAL_DEFAULTS: ScryptParams = { N: 2 ** 17, r: 8, p: 1 };

export const CIPHER = "chacha20-poly1305";

interface SealedFile {
  warrantSealed: 1;
  kdf: { name: "scrypt"; N: number; r: number; p: number; salt: string };
  cipher: typeof CIPHER;
  nonce: string;
  ciphertext: string;
  tag: string;
}

/** Whether a parsed secret file is a sealed one (whatever its version). */
export function isSealed(v: unknown): boolean {
  return v !== null && typeof v === "object" && "warrantSealed" in v;
}

export type PassphraseSource = "WARRANT_PASSPHRASE_FILE" | "WARRANT_PASSPHRASE";

/** Which variable gives the passphrase, or null when encryption is off. */
export function passphraseSource(env: Record<string, string | undefined> = process.env): PassphraseSource | null {
  if (env.WARRANT_PASSPHRASE_FILE !== undefined) return "WARRANT_PASSPHRASE_FILE";
  if (env.WARRANT_PASSPHRASE !== undefined) return "WARRANT_PASSPHRASE";
  return null;
}

/** The passphrase, or null when neither variable is set. Throws a clear error when it is set wrong. */
export function passphraseFromEnv(env: Record<string, string | undefined> = process.env): string | null {
  const file = env.WARRANT_PASSPHRASE_FILE;
  const direct = env.WARRANT_PASSPHRASE;
  if (file !== undefined && direct !== undefined) throw new Error("set WARRANT_PASSPHRASE_FILE or WARRANT_PASSPHRASE, not both");
  let pass: string;
  if (file !== undefined) {
    try {
      pass = readFileSync(file, "utf8").replace(/\r?\n$/, "");
    } catch {
      throw new Error(`WARRANT_PASSPHRASE_FILE: cannot read ${file}`);
    }
  } else if (direct !== undefined) pass = direct;
  else return null;
  pass = pass.normalize("NFC");
  if ([...pass].length < 8) throw new Error(`the passphrase in ${passphraseSource(env)} is shorter than 8 characters`);
  return pass;
}

const keys = new Map<string, Buffer>();

function deriveKey(passphrase: string, salt: Buffer, k: ScryptParams): Buffer {
  const id = `${createHash("sha256").update(passphrase).digest("hex")}:${salt.toString("hex")}:${k.N}:${k.r}:${k.p}`;
  let key = keys.get(id);
  if (!key) {
    key = scryptSync(passphrase, salt, 32, { N: k.N, r: k.r, p: k.p, maxmem: 256 * k.N * k.r * k.p });
    keys.set(id, key);
  }
  return key;
}

function supported(k: ScryptParams): boolean {
  const pow2 = Number.isInteger(k.N) && k.N >= 2 ** 10 && k.N <= 2 ** 20 && (k.N & (k.N - 1)) === 0;
  return pow2 && Number.isInteger(k.r) && k.r >= 1 && k.r <= 32 && Number.isInteger(k.p) && k.p >= 1 && k.p <= 16;
}

const header = (kdf: SealedFile["kdf"]) => `warrant-sealed:1|scrypt:${kdf.N}:${kdf.r}:${kdf.p}:${kdf.salt}|${CIPHER}`;

/** Seals `text` under `passphrase`: a fresh salt unless one is given, always a fresh nonce. */
export function sealText(text: string, passphrase: string, params: ScryptParams = SEAL_DEFAULTS, salt: Buffer = randomBytes(16)): string {
  if (!supported(params)) throw new Error("unsupported scrypt parameters");
  const kdf = { name: "scrypt" as const, N: params.N, r: params.r, p: params.p, salt: salt.toString("hex") };
  const f: SealedFile = { warrantSealed: 1, kdf, cipher: CIPHER, ...aeadSeal(deriveKey(passphrase, salt, params), header(kdf), text) };
  return JSON.stringify(f, null, 2);
}

let sessionSalt: Buffer | undefined;
/** sealText with one salt per process, so a run that writes many files derives its key once. */
export function sealForWrite(text: string, passphrase: string): string {
  sessionSalt ??= randomBytes(16);
  return sealText(text, passphrase, SEAL_DEFAULTS, sessionSalt);
}

/** Opens a sealed file's text; `name` (the file's path) goes in the errors. */
export function openSealedText(text: string, passphrase: string, name = "the file"): string {
  return openSealed(JSON.parse(text) as unknown, passphrase, name);
}

/** Opens a parsed sealed file. */
export function openSealed(v: unknown, passphrase: string, name = "the file"): string {
  const f = v as Partial<SealedFile>;
  if (f.warrantSealed !== 1 || f.cipher !== CIPHER || f.kdf?.name !== "scrypt") throw new Error(`${name}: not a sealed file this version reads`);
  const k = f.kdf;
  if (!supported(k)) throw new Error(`${name}: unsupported scrypt parameters`);
  let text: string | null = null;
  try {
    text = aeadOpen(deriveKey(passphrase, Buffer.from(k.salt, "hex"), k), header(k), f);
  } catch {
    text = null;
  }
  if (text === null) throw new Error(`${name} does not open with this passphrase (a wrong passphrase, or the file was changed)`);
  return text;
}

/** The sealed part of a file: nonce and tag in hex, ciphertext in base64. */
export interface AeadBox {
  nonce: string;
  ciphertext: string;
  tag: string;
}

/** ChaCha20-Poly1305 under a 32-byte key with a fresh 12-byte nonce; `header` is the associated data. */
export function aeadSeal(key: Buffer, header: string, text: string): AeadBox {
  const nonce = randomBytes(12);
  const c = createCipheriv(CIPHER, key, nonce, { authTagLength: 16 });
  c.setAAD(Buffer.from(header, "utf8"), { plaintextLength: Buffer.byteLength(text, "utf8") });
  const ciphertext = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return { nonce: nonce.toString("hex"), ciphertext: ciphertext.toString("base64"), tag: c.getAuthTag().toString("hex") };
}

/** The text of a box, or null when it does not open (another key, changed bytes or header, bad lengths). */
export function aeadOpen(key: Buffer, header: string, box: Partial<AeadBox>): string | null {
  try {
    const nonce = Buffer.from(box.nonce ?? "", "hex");
    const tag = Buffer.from(box.tag ?? "", "hex");
    const ciphertext = Buffer.from(box.ciphertext ?? "", "base64");
    if (nonce.length !== 12 || tag.length !== 16) return null;
    const d = createDecipheriv(CIPHER, key, nonce, { authTagLength: 16 });
    d.setAAD(Buffer.from(header, "utf8"), { plaintextLength: ciphertext.length });
    d.setAuthTag(tag);
    return Buffer.concat([d.update(ciphertext), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
