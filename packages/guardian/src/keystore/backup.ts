/**
 * The optional backup of the guardian's secret. The system keystore binds a
 * folder to one account on one computer; this copy, sealed with a passphrase,
 * is how the secret moves to another computer or account. Not part of the
 * guides (2 of 3 guardians suffice if one folder is lost).
 *
 *   npm run guardian -- backup <file>    writes <file>, which must not exist yet
 *   npm run guardian -- restore <file>   puts the secret back into ~/.warrant,
 *                                        where this computer's keystore protects it
 *
 * The passphrase is typed at the terminal (twice for a backup), or read from
 * the file WARRANT_BACKUP_PASSPHRASE_FILE names. It is not WARRANT_PASSPHRASE:
 * that one would also move the folder itself to the passphrase backend.
 *
 * File: { warrantBackup: 1, createdAt, address, files, sealed }, where
 * address (public) tells which guardian it is and sealed is the format of
 * ../passphrase.ts (scrypt N = 2^17, r = 8, p = 1, ChaCha20-Poly1305) over
 * {"files": {"identity.json": ..., "instances/<contract>/share.json": ...}}.
 */

import { readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { Keypair } from "@stellar/stellar-sdk";

import { readSecretJson, writeNewFile, writePublicText, writeSecretJson } from "../home.js";
import { cardOf, loadIdentity } from "../identity.js";
import { openSealed, sealText, SEAL_DEFAULTS, type ScryptParams } from "../passphrase.js";
import type { KeystoreIO } from "./session.js";
import { parseSecretJson, secretFiles, vaultFor } from "./vault.js";
import { keystoreLine } from "./session.js";
import { askHidden, say } from "../ui.js";

type Lang = "en" | "pt";

/** The entries a backup may hold: the identity and the files of each instance. */
const ENTRY = /^(identity\.json|instances\/[A-Z0-9]{1,56}\/[a-z0-9-]+\.json)$/;

export interface BackupResult {
  address: string;
  files: number;
}

export interface RestoreResult {
  address: string;
  /** Files written. */
  written: number;
  /** Files this folder already had, left as they are. */
  kept: number;
}

const addressOf = (identity: unknown): string => Keypair.fromSecret((identity as { stellarSecret: string }).stellarSecret).publicKey();

export function exportBackup(home: string, file: string, passphrase: string, params: ScryptParams = SEAL_DEFAULTS): BackupResult {
  const identity = readSecretJson<unknown>(join(home, "identity.json"));
  if (identity === null) throw new Error(`backup: no guardian identity in ${home}`);
  const files: Record<string, unknown> = {};
  for (const path of secretFiles(home)) files[relative(home, path).split(sep).join("/")] = readSecretJson<unknown>(path);
  const address = addressOf(identity);
  const sealed = JSON.parse(sealText(JSON.stringify({ files }), passphrase, params)) as unknown;
  const n = Object.keys(files).length;
  try {
    writeNewFile(file, `${JSON.stringify({ warrantBackup: 1, createdAt: new Date().toISOString(), address, files: n, sealed }, null, 2)}\n`);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") throw new Error(`backup: ${file} already exists; choose a new file name`);
    throw err;
  }
  return { address, files: n };
}

export function importBackup(home: string, file: string, passphrase: string): RestoreResult {
  let outer: { warrantBackup?: number; sealed?: unknown };
  try {
    outer = JSON.parse(readFileSync(file, "utf8")) as typeof outer;
  } catch {
    outer = {};
  }
  if (outer.warrantBackup !== 1 || outer.sealed === undefined) throw new Error(`restore: ${file} is not a Warrant backup`);
  const inner = parseSecretJson(openSealed(outer.sealed, passphrase, file), file) as { files?: Record<string, unknown> };
  const entries = Object.entries(inner.files ?? {});
  for (const [rel] of entries) if (!ENTRY.test(rel)) throw new Error(`restore: ${file} holds an entry this version does not restore: ${rel}`);
  const identity = inner.files?.["identity.json"];
  if (identity === undefined) throw new Error(`restore: ${file} is not a Warrant backup`);
  const address = addressOf(identity);
  const have = loadIdentity(home);
  if (have && have.address !== address) {
    throw new Error(`restore: ${home} already holds the guardian identity ${have.address}; the backup holds ${address}. Restore into another folder (WARRANT_HOME) or move this one away first`);
  }
  const existing = new Set(secretFiles(home).map((p) => relative(home, p).split(sep).join("/")));
  let written = 0;
  for (const [rel, value] of entries) {
    if (existing.has(rel)) continue;
    writeSecretJson(join(home, ...rel.split("/")), value);
    written += 1;
  }
  writePublicText(join(home, "card.txt"), cardOf(loadIdentity(home)!));
  return { address, written, kept: entries.length - written };
}

const MIN = 8;

const files = (n: number, lang: Lang): string => (lang === "pt" ? (n === 1 ? "1 arquivo" : `${n} arquivos`) : n === 1 ? "1 file" : `${n} files`);

function passphraseFile(): string | null {
  const f = process.env.WARRANT_BACKUP_PASSPHRASE_FILE;
  if (f === undefined) return null;
  let p: string;
  try {
    p = readFileSync(f, "utf8").replace(/\r?\n$/, "");
  } catch {
    throw new Error(`WARRANT_BACKUP_PASSPHRASE_FILE: cannot read ${f}`);
  }
  p = p.normalize("NFC");
  if ([...p].length < MIN) throw new Error("the passphrase in WARRANT_BACKUP_PASSPHRASE_FILE is shorter than 8 characters");
  return p;
}

const terminalIO = (): KeystoreIO => ({ terminal: Boolean(process.stdin.isTTY), ask: askHidden, say });

/** npm run guardian -- backup <file> */
export async function runBackup(home: string, file: string, lang: Lang, io: KeystoreIO = terminalIO(), params: ScryptParams = SEAL_DEFAULTS): Promise<void> {
  const pt = lang === "pt";
  let pass = passphraseFile();
  if (pass === null) {
    if (!io.terminal) throw new Error("backup needs a passphrase: run it in a terminal to type one, or set WARRANT_BACKUP_PASSPHRASE_FILE to a file that holds it");
    for (let tries = 0; tries < 3 && pass === null; tries += 1) {
      const first = (await io.ask(pt ? "Senha nova para a cópia de segurança (não aparece ao digitar):" : "New passphrase for the backup (not shown):")).normalize("NFC");
      if ([...first].length < MIN) {
        io.say(pt ? "A senha precisa de pelo menos 8 caracteres." : "The passphrase needs at least 8 characters.");
        continue;
      }
      if ((await io.ask(pt ? "Repita a senha:" : "Type it again:")).normalize("NFC") !== first) {
        io.say(pt ? "As duas senhas não são iguais. Tente de novo." : "The two passphrases differ. Try again.");
        continue;
      }
      pass = first;
    }
    if (pass === null) throw new Error("no passphrase was set after three tries; nothing was written");
  }
  const r = exportBackup(home, file, pass, params);
  io.say(
    pt
      ? `Cópia de segurança gravada em ${file} (${files(r.files, lang)}, guardião ${r.address}). Ela está cifrada com a senha; guarde o arquivo e a senha em lugares diferentes. Em outro computador ou conta: npm run guardian -- restore <arquivo>.`
      : `Backup written to ${file} (${files(r.files, lang)}, guardian ${r.address}). It is encrypted with the passphrase; keep the file and the passphrase in different places. On another computer or account: npm run guardian -- restore <file>.`,
  );
}

/** npm run guardian -- restore <file> */
export async function runRestore(home: string, file: string, lang: Lang, io: KeystoreIO = terminalIO()): Promise<void> {
  const pt = lang === "pt";
  const fromFile = passphraseFile();
  let r: RestoreResult | null = null;
  if (fromFile !== null) r = importBackup(home, file, fromFile);
  else {
    if (!io.terminal) throw new Error("restore needs the backup's passphrase: run it in a terminal to type it, or set WARRANT_BACKUP_PASSPHRASE_FILE to a file that holds it");
    for (let tries = 1; r === null; tries += 1) {
      const typed = (await io.ask(pt ? "Senha da cópia de segurança (não aparece ao digitar):" : "Backup passphrase (not shown):")).normalize("NFC");
      try {
        r = importBackup(home, file, typed);
      } catch (err) {
        if (tries >= 3 || !/does not open with this passphrase/.test((err as Error).message)) throw err;
        io.say(pt ? "Senha errada." : "Wrong passphrase.");
      }
    }
  }
  io.say(
    pt
      ? `Segredo restaurado em ${home} (guardião ${r.address}): ${r.written === 1 ? "1 arquivo gravado" : `${r.written} arquivos gravados`}${r.kept === 0 ? "" : r.kept === 1 ? "; 1 já existia e ficou como estava" : `; ${r.kept} já existiam e ficaram como estavam`}.`
      : `Secret restored into ${home} (guardian ${r.address}): ${files(r.written, lang)} written${r.kept === 0 ? "" : `; ${r.kept} already there, left as ${r.kept === 1 ? "it was" : "they were"}`}.`,
  );
  const kept = keystoreLine(vaultFor(home).backend, lang);
  if (kept) io.say(kept);
}
