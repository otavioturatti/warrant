/**
 * The language of one run: `--lang en|pt` (also when npm, without the `--`,
 * took it for its own flags), else WARRANT_LANG, else the language of the
 * system (Portuguese when the system is in Portuguese, English otherwise).
 * A run speaks one language; in Portuguese the English phrases quoted by the
 * guide written for a guardian's AI coding assistant (one of the two guides
 * sent to the guardians) stay next to their Portuguese text (see messages.ts).
 *
 * Also the operator's contact, read from the instance file
 * (operator_contact), so no message names a person.
 */

export type Lang = "en" | "pt";

type Env = Record<string, string | undefined>;

const machineLocale = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    return "en";
  }
};

/** LC_ALL, LC_MESSAGES, LANG (C and POSIX say nothing), then the locale the machine reports. */
export function systemLang(env: Env = process.env, locale: string = machineLocale()): Lang {
  for (const k of ["LC_ALL", "LC_MESSAGES", "LANG"]) {
    const v = env[k]?.trim();
    if (!v || /^(C|POSIX)([._@].*)?$/i.test(v)) continue;
    return /^pt([_\-.@]|$)/i.test(v) ? "pt" : "en";
  }
  return /^pt([_\-]|$)/i.test(locale) ? "pt" : "en";
}

function asLang(v: string | undefined, what: string): Lang {
  const l = v?.trim().toLowerCase();
  if (l === "en" || l === "pt") return l;
  throw new Error(`${what} must be en or pt${v ? ` (got "${v}")` : ""}`);
}

/**
 * Without the `--` (PowerShell's npm.ps1 always drops it), npm reads `--lang`
 * as four of its own one-letter flags, -l -a -n -g: it sets npm_config_long,
 * npm_config_all and npm_config_global to "true" and hands the value on as a
 * plain word (npm 10 and 11).
 */
const npmReadLangAsFlags = (env: Env): boolean => env.npm_config_long === "true" && env.npm_config_all === "true" && env.npm_config_global === "true";

/** Takes `--lang X` or `--lang=X` out of the arguments and decides the language of this run. */
export function pickLang(argv: string[], env: Env = process.env, locale?: string): { lang: Lang; rest: string[] } {
  const rest: string[] = [];
  let chosen: Lang | undefined;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]!;
    if (a === "--lang") {
      chosen = asLang(argv[i + 1], "--lang");
      i += 1;
    } else if (a.startsWith("--lang=")) chosen = asLang(a.slice("--lang=".length), "--lang");
    else rest.push(a);
  }
  if (chosen) return { lang: chosen, rest };
  const npm = env.npm_config_lang?.trim().toLowerCase();
  if (npm === "en" || npm === "pt") return { lang: npm, rest };
  if (npmReadLangAsFlags(env)) {
    const at = rest.findIndex((w) => /^(en|pt)$/i.test(w));
    if (at >= 0) return { lang: rest.splice(at, 1)[0]!.toLowerCase() as Lang, rest };
  }
  if (env.WARRANT_LANG !== undefined && env.WARRANT_LANG.trim() !== "") return { lang: asLang(env.WARRANT_LANG, "WARRANT_LANG"), rest };
  return { lang: systemLang(env, locale), rest };
}

/** operator_contact of an instance file, if it says anything. */
export function operatorContact(file: unknown): string | null {
  if (file === null || typeof file !== "object") return null;
  const v = (file as { operator_contact?: unknown }).operator_contact;
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

/** Who to tell, in the run's language: "the operator (contact)" or just "the operator". */
export function contactFor(lang: Lang, contact: string | null): string {
  const who = lang === "pt" ? "o operador" : "the operator";
  return contact ? `${who} (${contact})` : who;
}
