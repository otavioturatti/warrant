/**
 * The vault at the start of a guardian command (main.ts): the only place
 * that may ask for a passphrase, and only at a terminal on a computer whose
 * system keystore does not answer (a server without a desktop session, for
 * example). On Windows, on macOS and on a Linux desktop nothing is asked.
 * Also the lines that tell the guardian where the secret is kept.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";

import { askHidden, say } from "../ui.js";
import type { ProtectorName } from "./protector.js";
import { KEYSTORE_FILE, keystoreLabel, openVault, PassphraseNeeded, useVault, type Vault, type VaultContext } from "./vault.js";

type Lang = "en" | "pt";

export interface KeystoreIO {
  /** Whether a passphrase can be typed (standard input is a terminal). */
  terminal: boolean;
  /** Asks without showing what is typed. */
  ask: (question: string) => Promise<string>;
  say: (line: string) => void;
}

const terminalIO = (): KeystoreIO => ({ terminal: Boolean(process.stdin.isTTY), ask: askHidden, say });

/** Whether a command touches the secret files. Status on a computer without an identity does not, so it sets nothing up. */
export function needsVault(home: string, command: string): boolean {
  if (command === "help") return false;
  if (command === "init" || command === "interactive" || command === "restore") return true;
  return existsSync(join(home, "identity.json")) || existsSync(join(home, KEYSTORE_FILE));
}

const MIN = 8;

async function createPassphrase(home: string, lang: Lang, io: KeystoreIO, ctx: VaultContext): Promise<Vault> {
  const pt = lang === "pt";
  io.say(
    pt
      ? "Nenhum cofre de segredos do sistema respondeu neste computador. Para a sua parte da chave não ficar em texto claro, crie uma senha (pelo menos 8 caracteres). Ela será pedida a cada execução e ninguém consegue recuperá-la; guarde-a bem. Se ela se perder, com 2 de 3 guardiões a chave continua funcionando."
      : "No system keystore answers on this computer. So that your share of the key is not kept in clear text, create a passphrase (at least 8 characters). It is asked on every run and nobody can recover it; keep it safe. If it is lost, with 2 of 3 guardians the key still works.",
  );
  for (let tries = 0; tries < 3; tries += 1) {
    const first = (await io.ask(pt ? "Senha nova (não aparece ao digitar):" : "New passphrase (not shown):")).normalize("NFC");
    if ([...first].length < MIN) {
      io.say(pt ? "A senha precisa de pelo menos 8 caracteres." : "The passphrase needs at least 8 characters.");
      continue;
    }
    const again = (await io.ask(pt ? "Repita a senha:" : "Type it again:")).normalize("NFC");
    if (first !== again) {
      io.say(pt ? "As duas senhas não são iguais. Tente de novo." : "The two passphrases differ. Try again.");
      continue;
    }
    return openVault(home, { ...ctx, typed: first });
  }
  throw new Error("no passphrase was set after three tries; nothing was written");
}

async function typePassphrase(home: string, lang: Lang, io: KeystoreIO, ctx: VaultContext): Promise<Vault> {
  const pt = lang === "pt";
  for (let tries = 1; ; tries += 1) {
    const typed = (await io.ask(pt ? "Senha do Warrant (não aparece ao digitar):" : "Warrant passphrase (not shown):")).normalize("NFC");
    try {
      return openVault(home, { ...ctx, typed });
    } catch (err) {
      if (tries >= 3 || !/does not open with this passphrase/.test((err as Error).message)) throw err;
      io.say(pt ? "Senha errada." : "Wrong passphrase.");
    }
  }
}

/** Opens the folder's vault for this run (asking for a passphrase only where described above) and says what changed. */
export async function openKeystore(home: string, lang: Lang, command: string, io: KeystoreIO = terminalIO(), ctx: VaultContext = {}): Promise<Vault | null> {
  if (!needsVault(home, command)) return null;
  let vault: Vault;
  try {
    vault = openVault(home, ctx);
  } catch (err) {
    if (!(err instanceof PassphraseNeeded) || !io.terminal) throw err;
    vault = err.purpose === "create" ? await createPassphrase(home, lang, io, ctx) : await typePassphrase(home, lang, io, ctx);
  }
  useVault(vault);
  for (const line of noteLines(vault, lang)) io.say(line);
  return vault;
}

/** What opening the vault changed: a migration, a change of backend. */
export function noteLines(vault: Vault, lang: Lang): string[] {
  const pt = lang === "pt";
  return vault.notes.map((n) => {
    const to = keystoreLabel(n.backend, lang);
    if (n.kind === "switched") {
      const from = keystoreLabel(n.from ?? null, lang);
      return pt ? `A chave dos arquivos secretos de ${vault.home} passou de ${from} para ${to}.` : `The key of the secret files in ${vault.home} moved from ${from} to ${to}.`;
    }
    return pt ? `Os arquivos secretos de ${vault.home} foram cifrados com ${to}; as cópias antigas foram apagadas.` : `The secret files in ${vault.home} are now encrypted with ${to}; the old copies were removed.`;
  });
}

/** One line for init and status: what keeps the secret (nothing with WARRANT_KEYSTORE=off). */
export function keystoreLine(backend: ProtectorName | null, lang: Lang): string | null {
  if (backend === null) return null;
  const label = keystoreLabel(backend, lang);
  if (backend === "passphrase") return lang === "pt" ? `Segredo cifrado com ${label}.` : `Secret encrypted with ${label}.`;
  return lang === "pt" ? `Segredo protegido pelo cofre do sistema: ${label}.` : `Secret protected by the system keystore: ${label}.`;
}
