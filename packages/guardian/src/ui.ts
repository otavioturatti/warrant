/** Terminal output and questions. Colors only on a terminal, and never with NO_COLOR. */

import { createInterface } from "node:readline/promises";

const colorOn = (): boolean => Boolean(process.stdout.isTTY) && process.env.NO_COLOR === undefined && process.env.TERM !== "dumb";

const paint = (code: string) => (s: string) => (colorOn() ? `\u001b[${code}m${s}\u001b[0m` : s);
export const red = paint("31;1");
export const green = paint("32");
export const yellow = paint("33");
export const bold = paint("1");
export const dim = paint("2");

export function say(line = ""): void {
  process.stdout.write(`${line}\n`);
}

export function warn(line: string): void {
  process.stderr.write(`${line}\n`);
}

/** "s", "sim", "y", "yes" are yes; "n", "nao", "não", "no" are no; anything else is null. */
export function parseYesNo(answer: string): boolean | null {
  const a = answer.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (["s", "sim", "y", "yes"].includes(a)) return true;
  if (["n", "nao", "no"].includes(a)) return false;
  return null;
}

/** The line a question becomes without a terminal: the answer is no, said in the run's language. */
export const noTerminalLine = (question: string, lang: "en" | "pt"): string => `${question} ${lang === "pt" ? "(sem terminal: respondo n)" : "(no terminal: answering n)"}`;

/** Asks until the answer is yes or no. Without a terminal it answers no (never approves by accident). */
export async function askYesNo(question: string, lang: "en" | "pt"): Promise<boolean> {
  if (!process.stdin.isTTY) {
    say(noTerminalLine(question, lang));
    return false;
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    for (;;) {
      const v = parseYesNo(await rl.question(`${question} `));
      if (v !== null) return v;
    }
  } finally {
    rl.close();
  }
}

export async function askText(question: string): Promise<string> {
  if (!process.stdin.isTTY) return "";
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(`${question} `)).trim();
  } finally {
    rl.close();
  }
}

export const okFail = (ok: boolean, lang: "en" | "pt"): string => (ok ? green("ok") : red(lang === "pt" ? "FALHOU" : "FAIL"));
