/**
 * Encryption at rest of the guardian's secret files (identity.json and every
 * file under instances/<contract>/), by envelope:
 *
 *   data key       32 random bytes, made once per folder; each secret file is
 *                  sealed with it (ChaCha20-Poly1305, fresh nonce, the key id
 *                  as associated data)
 *   keystore.json  which backend keeps the data key and what it returned
 *                  (protector.ts): for DPAPI the protected blob, for the
 *                  passphrase the sealed key, for the keychain and the Secret
 *                  Service nothing secret (the key is in the system's store
 *                  under the folder's key id)
 *
 * Which backend, first match wins:
 *   1. WARRANT_KEYSTORE=dpapi|keychain|secret-service|passphrase|off
 *   2. WARRANT_PASSPHRASE_FILE or WARRANT_PASSPHRASE: the passphrase
 *   3. the backend keystore.json already names (or the passphrase, for files
 *      sealed by the previous version's passphrase mode)
 *   4. the system's own keystore, if a full round trip works
 *   5. a passphrase typed at the terminal (session.ts asks)
 *   6. otherwise stop and say how to choose: a guardian's secret is never
 *      written in clear text unless WARRANT_KEYSTORE=off asks for it.
 * WARRANT_KEYSTORE=off keeps the files in clear JSON (mode 600): it is for
 * the throwaway folders of the demos and the tests.
 *
 * A folder in clear text (any earlier version) is migrated the first time a
 * guardian command opens it: every file is read and checked first, then
 * keystore.json is written, then each file is replaced by its sealed form
 * (home.ts: temporary file, then rename; on Linux and macOS the clear bytes
 * are also overwritten). Only a folder without keystore.json is migrated:
 * once the folder is encrypted, a secret file in clear text did not come
 * from this program (anyone who can only write to the folder could plant
 * one, for example nonces it knows), so it stops the command, unread and
 * left as it is. The one exception is a migration that stopped halfway (a
 * power cut, a write error; verification of 20/12, V6): while it runs,
 * keystore.json carries the list of the files it planned with the SHA-256
 * of each one's bytes, sealed with the data key, and the next run seals
 * exactly those files, as they were, then drops the list.
 */

import { createHash, randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

import { ensureDir, writeFileAtomic } from "../home.js";
import { aeadOpen, aeadSeal, CIPHER, isSealed, openSealed, passphraseFromEnv, type AeadBox, type ScryptParams } from "../passphrase.js";
import { dpapiProtector } from "./dpapi.js";
import { keychainProtector } from "./keychain.js";
import { passphraseProtector } from "./passphrase.js";
import { DATA_KEY_BYTES, ForeignKeyError, KeystoreUnavailableError, PROTECTOR_NAMES, type KeyProtector, type ProtectorName, type ProtectorRecord } from "./protector.js";
import { secretServiceProtector } from "./secret-service.js";

type Env = Record<string, string | undefined>;
type Lang = "en" | "pt";

export type SystemProtectorName = Exclude<ProtectorName, "passphrase">;
export type KeystoreChoice = "auto" | ProtectorName | "off";

export const KEYSTORE_FILE = "keystore.json";

const CHOICES: readonly KeystoreChoice[] = ["auto", ...PROTECTOR_NAMES, "off"];

/** WARRANT_KEYSTORE, or "auto" when it is not set. */
export function keystoreChoice(env: Env = process.env): KeystoreChoice {
  const v = env.WARRANT_KEYSTORE?.trim().toLowerCase();
  if (!v) return "auto";
  if ((CHOICES as readonly string[]).includes(v)) return v as KeystoreChoice;
  throw new Error(`WARRANT_KEYSTORE must be one of ${CHOICES.join(", ")} (got "${env.WARRANT_KEYSTORE}")`);
}

/** The system backend each platform tries. */
export function systemBackends(platform: NodeJS.Platform): SystemProtectorName[] {
  if (platform === "win32") return ["dpapi"];
  if (platform === "darwin") return ["keychain"];
  return ["secret-service"];
}

export function defaultProtector(name: SystemProtectorName): KeyProtector {
  if (name === "dpapi") return dpapiProtector();
  if (name === "keychain") return keychainProtector();
  return secretServiceProtector();
}

const SHORT: Record<ProtectorName, string> = {
  dpapi: "Windows DPAPI",
  keychain: "the macOS keychain",
  "secret-service": "the Secret Service (secret-tool)",
  passphrase: "the passphrase",
};

const LABELS: Record<Lang, Record<ProtectorName | "off", string>> = {
  en: {
    dpapi: "Windows DPAPI (this Windows account on this computer)",
    keychain: "the macOS keychain (this user's login keychain)",
    "secret-service": "the Secret Service of this session (libsecret)",
    passphrase: "a passphrase (scrypt, works on any system)",
    off: "none, files in clear text (WARRANT_KEYSTORE=off)",
  },
  pt: {
    dpapi: "DPAPI do Windows (esta conta do Windows neste computador)",
    keychain: "Keychain do macOS (as chaves de sessão deste usuário)",
    "secret-service": "Secret Service desta sessão (libsecret)",
    passphrase: "uma senha (scrypt, funciona em qualquer sistema)",
    off: "nenhuma, arquivos em texto claro (WARRANT_KEYSTORE=off)",
  },
};

/** What keeps the data key, in one phrase of the run's language. */
export function keystoreLabel(name: ProtectorName | null, lang: Lang): string {
  return LABELS[lang][name ?? "off"];
}

/** A passphrase is needed and none was given: session.ts asks at a terminal, otherwise the message stands. */
export class PassphraseNeeded extends Error {
  constructor(
    message: string,
    readonly purpose: "open" | "create",
  ) {
    super(message);
  }
}

export interface VaultNote {
  kind: "migrated" | "switched";
  backend: ProtectorName;
  from?: ProtectorName;
  /** Files rewritten sealed. */
  files: number;
}

interface KeystoreFile {
  warrantKeystore: 1;
  backend: ProtectorName;
  keyId: string;
  createdAt: string;
  record: ProtectorRecord;
  /** While a migration runs: the files it planned and their SHA-256, sealed with the data key. */
  migrating?: AeadBox;
}

const KEY_ID = /^[0-9a-f]{32}$/;
const envelopeHeader = (keyId: string) => `warrant-sealed:1|keystore:${keyId}|${CIPHER}`;

function readJson(path: string): unknown {
  return readJsonHashed(path).parsed;
}

/**
 * JSON.parse for the text of a file that may hold a secret: the error names
 * the file and, when the parser gives it, the position, never a piece of the
 * text (verification of 20/12, N3: for an unexpected character V8 quotes
 * about 10 characters on each side of it, so a share in clear text with one
 * wrong character printed 8 hex characters of the share). The parser's
 * error is not kept as the cause either.
 */
export function parseSecretJson(text: string, path: string): unknown {
  let at: string | undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch (err) {
    at = /at position (\d+)/.exec(err instanceof Error ? err.message : "")?.[1];
  }
  throw new Error(`${path}: not valid JSON${at === undefined ? "" : ` (at position ${at})`}`);
}

/** A JSON file and the SHA-256 of the bytes it was parsed from. */
function readJsonHashed(path: string): { parsed: unknown; sha256: string } {
  const bytes = readFileSync(path);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return { parsed: parseSecretJson(bytes.toString("utf8"), path), sha256 };
}

/** A file's name inside the folder, the same on every system. */
const inFolder = (home: string, path: string): string => relative(home, path).split(sep).join("/");

/** The associated data of the list of an unfinished migration (not the one of a secret file). */
const migratingHeader = (keyId: string) => `${envelopeHeader(keyId)}|migrating`;

/** The list of an unfinished migration: file name in the folder -> SHA-256 of the clear bytes it planned to seal. */
function openMigrating(path: string, ks: KeystoreFile, key: Buffer): Map<string, string> | null {
  if (ks.migrating === undefined) return null;
  const text = aeadOpen(key, migratingHeader(ks.keyId), ks.migrating);
  const list = text === null ? null : (JSON.parse(text) as Array<{ file?: unknown; sha256?: unknown }>);
  if (!Array.isArray(list) || !list.every((e) => typeof e.file === "string" && typeof e.sha256 === "string")) {
    throw new Error(`${path}: the list of an unfinished encryption does not open with its data key (keystore.json was changed). Restore your backup, or tell the operator`);
  }
  return new Map(list.map((e) => [e.file as string, e.sha256 as string]));
}

function readKeystore(path: string): KeystoreFile | null {
  if (!existsSync(path)) return null;
  const k = readJson(path) as Partial<KeystoreFile>;
  const record = k.record as unknown;
  const recordOk = record !== null && typeof record === "object" && Object.values(record as object).every((x) => typeof x === "string");
  const migratingOk = k.migrating === undefined || (k.migrating !== null && typeof k.migrating === "object" && Object.values(k.migrating).every((x) => typeof x === "string"));
  if (k.warrantKeystore !== 1 || !PROTECTOR_NAMES.includes(k.backend as ProtectorName) || !KEY_ID.test(k.keyId ?? "") || !recordOk || !migratingOk) {
    throw new Error(`${path}: not a keystore file this version reads`);
  }
  return k as KeystoreFile;
}

function writeKeystore(path: string, k: KeystoreFile): void {
  writeFileAtomic(path, `${JSON.stringify(k, null, 2)}\n`);
}

/** The folder of a secret file: files sit at the top or under instances/<contract>/. */
export function homeOf(path: string): string {
  const dir = dirname(path);
  return basename(dirname(dir)) === "instances" ? dirname(dirname(dir)) : dir;
}

/** The secret files a folder holds now. */
export function secretFiles(home: string): string[] {
  const out: string[] = [];
  if (existsSync(join(home, "identity.json"))) out.push(join(home, "identity.json"));
  const inst = join(home, "instances");
  if (existsSync(inst)) {
    for (const c of readdirSync(inst).sort()) {
      const d = join(inst, c);
      if (!statSync(d).isDirectory()) continue;
      for (const f of readdirSync(d).sort()) if (f.endsWith(".json")) out.push(join(d, f));
    }
  }
  return out;
}

const isLegacy = (v: unknown) => isSealed(v) && (v as { kdf?: { name?: string } }).kdf?.name === "scrypt";
const isEnvelope = (v: unknown) => isSealed(v) && (v as { key?: { name?: string } }).key?.name === "keystore";

/** A secret file in clear text inside an encrypted folder: refused, never used nor re-encrypted (audit G3). */
export const clearInSealedFolder = (path: string, home: string) =>
  `${path} is in clear text, but ${home} is encrypted (keystore.json): this program never writes a secret file there in clear text, so it came from outside (a copy put back, another account or program, or a file changed while an encryption of the folder was unfinished). It was not used and not re-encrypted. Move it out of ${home} and run the command again; if it held your share or identity, restore your backup (npm run guardian -- restore <file>), or tell the operator`;

const needPassphraseFor = (path: string) => `${path} is encrypted with a passphrase: set WARRANT_PASSPHRASE_FILE to a file that holds it (or WARRANT_PASSPHRASE) and run the command again`;

/** Tests stop a migration halfway here (a power cut, a write error), the same on every system. */
export const vaultSeam = { beforeSeal: (_path: string): void => {} };

/** One folder's way of reading and writing its secret files. */
export class Vault {
  constructor(
    readonly home: string,
    /** null: files in clear text (WARRANT_KEYSTORE=off). */
    readonly backend: ProtectorName | null,
    private readonly key: Buffer | null,
    readonly keyId: string | null,
    private readonly passphrase: string | null,
    readonly notes: VaultNote[],
    /** The clear files an unfinished migration planned (name in the folder -> SHA-256), which it may still seal. */
    private readonly resume: Map<string, string> | null = null,
  ) {}

  /** The text to store for a secret file: sealed with the data key, or as it is in clear mode. */
  seal(text: string): string {
    if (!this.key || !this.keyId) return text;
    return JSON.stringify({ warrantSealed: 1, key: { name: "keystore", id: this.keyId }, cipher: CIPHER, ...aeadSeal(this.key, envelopeHeader(this.keyId), text) }, null, 2);
  }

  /**
   * The value of a parsed secret file, and whether it is still in an old
   * form that a vault with a data key rewrites: sealed by the previous
   * passphrase mode, or in clear text while the folder has no data key yet
   * (the migration). Clear text in a folder with a data key is refused.
   */
  read(parsed: unknown, path: string, sha256?: string): { value: unknown; old: boolean } {
    if (!isSealed(parsed)) {
      const planned = this.resume !== null && sha256 !== undefined && this.resume.get(inFolder(this.home, path)) === sha256;
      if (this.key && !planned) throw new Error(clearInSealedFolder(path, this.home));
      return { value: parsed, old: true };
    }
    if (isLegacy(parsed)) {
      if (this.passphrase === null) throw new PassphraseNeeded(needPassphraseFor(path), "open");
      return { value: parseSecretJson(openSealed(parsed, this.passphrase, path), path), old: true };
    }
    this.mustHoldKeyOf(parsed, path);
    const text = aeadOpen(this.key!, envelopeHeader(this.keyId!), parsed as { nonce?: string; ciphertext?: string; tag?: string });
    if (text === null) throw new Error(`${path} does not open with the data key of ${join(this.home, KEYSTORE_FILE)} (the file was changed)`);
    return { value: parseSecretJson(text, path), old: false };
  }

  private mustHoldKeyOf(parsed: unknown, path: string): void {
    if (!isEnvelope(parsed)) throw new Error(`${path}: not a sealed file this version reads`);
    if (!this.key || (parsed as { key: { id?: string } }).key.id !== this.keyId) {
      throw new Error(`${path} is encrypted with a data key that ${join(this.home, KEYSTORE_FILE)} does not hold (keystore.json missing or replaced): restore your backup`);
    }
  }

  /** The files still in an old form, read and opened before anything is written (a wrong passphrase changes nothing). */
  plan(files: string[]): Array<{ path: string; value: unknown; sha256: string }> {
    const out: Array<{ path: string; value: unknown; sha256: string }> = [];
    for (const path of files) {
      const { parsed, sha256 } = readJsonHashed(path);
      if (isEnvelope(parsed)) {
        this.mustHoldKeyOf(parsed, path);
        continue;
      }
      out.push({ path, value: this.read(parsed, path, sha256).value, sha256 });
    }
    return out;
  }

  /** Replaces each planned file by its sealed form; the number of files rewritten. */
  apply(plan: Array<{ path: string; value: unknown }>): number {
    for (const p of plan) {
      vaultSeam.beforeSeal(p.path);
      writeFileAtomic(p.path, `${this.seal(JSON.stringify(p.value, null, 2))}\n`, true);
    }
    return plan.length;
  }
}

export interface VaultContext {
  env?: Env;
  platform?: NodeJS.Platform;
  /** Makes the system backends (tests inject fakes). */
  protector?: (name: SystemProtectorName) => KeyProtector;
  /** A passphrase typed at the terminal for this run (session.ts). */
  typed?: string | null;
  /** scrypt parameters of a new passphrase record (tests lower them). */
  params?: ScryptParams;
}

function foreign(home: string, backend: ProtectorName): Error {
  return new Error(
    `the secret in ${home} is protected by the system keystore (${backend}) of another system account or another computer: only the account and the computer that created it open it, and copying the folder does not carry that protection. Run the command in that account on that computer, or restore your backup here with npm run guardian -- restore <file> (see packages/guardian/README.md). With 2 of 3 guardians the key still works.`,
  );
}

export function noKeystoreMessage(reasons: string[]): string {
  return `no system keystore answers on this computer (${reasons.join("; ")}), and there is no terminal to type a passphrase: stopping, so that the guardian's secret is not written in clear text. Choose one and run the command again: WARRANT_PASSPHRASE_FILE=<a file that holds a passphrase> (portable, any system), or run the command in a terminal and type a passphrase, or WARRANT_KEYSTORE=off to keep the files in clear text (mode 600) on purpose. See packages/guardian/README.md.`;
}

/** Opens (or sets up, or migrates) the folder's vault. Never asks anything: a missing passphrase is a PassphraseNeeded. */
export function openVault(homeIn: string, c: VaultContext = {}): Vault {
  const home = resolve(homeIn);
  const env = c.env ?? process.env;
  const platform = c.platform ?? process.platform;
  const make = c.protector ?? defaultProtector;
  const choice = keystoreChoice(env);
  const fromEnv = passphraseFromEnv(env);
  if (choice === "off" && fromEnv !== null) throw new Error("WARRANT_KEYSTORE=off and a passphrase (WARRANT_PASSPHRASE_FILE or WARRANT_PASSPHRASE) contradict each other: unset one");
  const pass = fromEnv ?? c.typed ?? null;
  const ksPath = join(home, KEYSTORE_FILE);
  const protectorOf = (name: ProtectorName): KeyProtector => (name === "passphrase" ? passphraseProtector({ passphrase: () => pass, name: ksPath, params: c.params }) : make(name));
  const usable = (name: ProtectorName): KeyProtector => {
    const p = protectorOf(name);
    if (name !== "passphrase" && !p.available()) throw new Error(`WARRANT_KEYSTORE=${name}: ${SHORT[name]} is not available on this computer`);
    return p;
  };
  const ks = readKeystore(ksPath);
  const files = secretFiles(home);

  if (ks) {
    if (choice === "off") throw new Error(`${home} is encrypted (${ks.backend}); WARRANT_KEYSTORE=off only applies to a folder in clear text. To keep the files in clear text, make a backup and restore it into a new folder with WARRANT_KEYSTORE=off`);
    if (ks.backend === "passphrase" && pass === null) throw new PassphraseNeeded(needPassphraseFor(ksPath), "open");
    let key: Buffer;
    try {
      key = protectorOf(ks.backend).unprotect(ks.record, ks.keyId);
    } catch (err) {
      if (err instanceof ForeignKeyError) throw foreign(home, ks.backend);
      if (err instanceof KeystoreUnavailableError) throw new Error(`the system keystore (${ks.backend}) did not answer (${err.message}). The secret in ${home} needs it: run the command again in your own desktop session, with it unlocked, or restore your backup`);
      throw err;
    }
    const target: ProtectorName = choice !== "auto" ? choice : fromEnv !== null ? "passphrase" : ks.backend;
    // Every file is read and checked before anything is written (a clear file planted in the folder stops here, unless
    // it is one that a migration which stopped halfway planned to seal, with the same bytes).
    const resume = openMigrating(ksPath, ks, key);
    const planned = new Vault(home, ks.backend, key, ks.keyId, pass, [], resume).plan(files);
    const notes: VaultNote[] = [];
    let now: KeystoreFile = ks;
    if (target !== ks.backend) {
      const record = usable(target).protect(key, ks.keyId);
      now = { ...ks, backend: target, record };
      writeKeystore(ksPath, now);
      try {
        protectorOf(ks.backend).forget(ks.record, ks.keyId);
      } catch {
        // An item left in the old store opens nothing without this folder's files.
      }
      notes.push({ kind: "switched", backend: target, from: ks.backend, files: 0 });
    }
    const v = new Vault(home, target, key, ks.keyId, pass, notes);
    const n = v.apply(planned);
    if (resume !== null) {
      const { migrating: _done, ...finished } = now;
      writeKeystore(ksPath, finished);
    }
    if (n > 0) notes.push({ kind: "migrated", backend: target, files: n });
    return v;
  }

  // No keystore.json: a new folder, a folder in clear text, or one the previous version sealed with a passphrase.
  if (choice === "off") return new Vault(home, null, null, null, pass, []);
  const legacy = files.find((f) => isLegacy(readJson(f)));
  const key = randomBytes(DATA_KEY_BYTES);
  const keyId = randomBytes(16).toString("hex");
  let target: ProtectorName | null = choice !== "auto" ? choice : fromEnv !== null || legacy ? "passphrase" : null;
  if (target === "passphrase" && pass === null) {
    throw new PassphraseNeeded(
      legacy ? needPassphraseFor(legacy) : "WARRANT_KEYSTORE=passphrase needs a passphrase: set WARRANT_PASSPHRASE_FILE to a file that holds it (or WARRANT_PASSPHRASE), or run the command in a terminal to type one",
      legacy ? "open" : "create",
    );
  }
  // Every existing file is read before anything is written: a wrong passphrase or a broken file changes nothing.
  const pending = new Vault(home, null, null, null, pass, []).plan(files);
  let chosen: { p: KeyProtector; record: ProtectorRecord } | null = null;
  if (target === null) {
    const reasons: string[] = [];
    for (const name of systemBackends(platform)) {
      const p = make(name);
      if (!p.available()) {
        reasons.push(`${name}: not available on this computer`);
        continue;
      }
      try {
        chosen = { p, record: p.protect(key, keyId) };
        break;
      } catch (err) {
        reasons.push((err as Error).message);
      }
    }
    if (!chosen) {
      if (pass === null) throw new PassphraseNeeded(noKeystoreMessage(reasons), "create");
      target = "passphrase";
    }
  }
  if (!chosen) {
    const p = usable(target!);
    chosen = { p, record: p.protect(key, keyId) };
  }
  ensureDir(home);
  const created: KeystoreFile = { warrantKeystore: 1, backend: chosen.p.name, keyId, createdAt: new Date().toISOString(), record: chosen.record };
  // While the files are sealed one by one, keystore.json lists them, sealed: a stop halfway is finished by the next run.
  const list = pending.map((p) => ({ file: inFolder(home, p.path), sha256: p.sha256 }));
  writeKeystore(ksPath, list.length > 0 ? { ...created, migrating: aeadSeal(key, migratingHeader(keyId), JSON.stringify(list)) } : created);
  const v = new Vault(home, chosen.p.name, key, keyId, pass, []);
  const n = v.apply(pending);
  if (list.length > 0) writeKeystore(ksPath, created);
  if (n > 0) v.notes.push({ kind: "migrated", backend: chosen.p.name, files: n });
  return v;
}

// ------------------------------------------------- one vault per folder per run

const open = new Map<string, { sig: string; vault: Vault }>();

/** What in the environment decides the vault (a change opens it again). */
const sigOf = (env: Env) => [env.WARRANT_KEYSTORE ?? "", env.WARRANT_PASSPHRASE_FILE ?? "", env.WARRANT_PASSPHRASE === undefined ? "" : createHash("sha256").update(env.WARRANT_PASSPHRASE).digest("hex")].join("|");

/** Keeps a vault for its folder (session.ts, after asking for a passphrase; tests). */
export function useVault(v: Vault): Vault {
  open.set(v.home, { sig: sigOf(process.env), vault: v });
  return v;
}

/** The vault of a folder for this run, opened on first use (without asking anything). */
export function vaultFor(home: string): Vault {
  const h = resolve(home);
  const have = open.get(h);
  if (have && have.sig === sigOf(process.env)) return have.vault;
  return useVault(openVault(h));
}

/** Forgets the open vaults (and their data keys). */
export function closeVaults(): void {
  open.clear();
}
