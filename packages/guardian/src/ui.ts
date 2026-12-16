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

/**
 * Asks for a passphrase without showing it: raw mode, nothing echoed,
 * Backspace erases, Enter ends, Ctrl+C cancels. Only at a terminal; without
 * one the answer is empty.
 */
export function askHidden(question: string): Promise<string> {
  const input = process.stdin;
  if (!input.isTTY) return Promise.resolve("");
  process.stdout.write(`${question} `);
  return new Promise((done, fail) => {
    let typed = "";
    const wasRaw = input.isRaw;
    const finish = (err?: Error) => {
      input.removeListener("data", onData);
      input.setRawMode(wasRaw);
      input.pause();
      process.stdout.write("\n");
      if (err) fail(err);
      else done(typed);
    };
    const onData = (chunk: Buffer | string) => {
      for (const ch of chunk.toString()) {
        if (ch === "\r" || ch === "\n") return finish();
        if (ch === "\u0003") return finish(new Error("cancelled at the passphrase prompt"));
        if (ch === "\u0004" && typed === "") return finish();
        if (ch === "\u007f" || ch === "\b") typed = [...typed].slice(0, -1).join("");
        else if (ch >= " ") typed += ch;
      }
    };
    input.setRawMode(true);
    input.resume();
    input.on("data", onData);
  });
}

export const okFail =(ok: boolean, lang: "en" | "pt"): string => (ok ? green("ok") : red(lang === "pt" ? "FALHOU" : "FAIL"));
