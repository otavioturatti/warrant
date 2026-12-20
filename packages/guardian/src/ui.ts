/** Terminal output and questions. Colors only on a terminal, and never with NO_COLOR. */

import { createInterface } from "node:readline/promises";

const colorOn = (): boolean => Boolean(process.stdout.isTTY) && process.env.NO_COLOR === undefined && process.env.TERM !== "dumb";

const paint = (code: string) => (s: string) => (colorOn() ? `\u001b[${code}m${s}\u001b[0m` : s);
export const red = paint("31;1");
export const green = paint("32");
export const yellow = paint("33");
export const bold = paint("1");
export const dim = paint("2");

/** Control characters a terminal acts on: C0 but the line break, DEL, C1, and the marks that reorder or split text (bidi, line separators). */
const CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;

/**
 * Text that someone else wrote (an authority's order, a name in the instance
 * file, a message from the network), made safe to print (audit G5): each
 * control character is written out (\x1b, \u202e) instead of being acted on,
 * so it cannot move the cursor, erase or rewrite the lines above, hide text,
 * or set the clipboard. A line break stays a line break, followed by `indent`,
 * so the text stays inside its block.
 */
export function terminalText(text: string, indent = ""): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(CONTROL, (c) => {
      const n = c.charCodeAt(0);
      return n === 9 ? "\\t" : n < 0x100 ? `\\x${n.toString(16).padStart(2, "0")}` : `\\u${n.toString(16).padStart(4, "0")}`;
    })
    .replace(/\n/g, `\n${indent}`);
}

/**
 * A name (an authority's label, a guardian's), made safe to print inside a
 * line (verification of 20/12, V3): as terminalText, and each line break is
 * written out too (\n), since a name has no block of its own to keep a second
 * line in, and a line at column 0 would look like the real ones.
 */
export function terminalLine(text: string): string {
  return terminalText(text.replace(/\r\n/g, "\n")).replace(/\n/g, "\\n");
}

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

/** Where a question is asked: the process's terminal, or one a test makes. */
export interface Terminal {
  input: NodeJS.ReadableStream & { isTTY?: boolean; isRaw?: boolean; setRawMode?: (on: boolean) => unknown };
  output: NodeJS.WritableStream;
}

const stdio = (): Terminal => ({ input: process.stdin, output: process.stdout });

/**
 * Drops whatever was typed before a question appears (audit G7): keys pressed
 * while the program worked ("is it stuck?") wait in the terminal's buffer and
 * would otherwise answer the next question the instant it is shown. The
 * terminal is put in raw mode, so a line not yet ended with Enter is dropped
 * too, read for `ms`, and put back as it was. Same calls on Windows, macOS
 * and Linux (Node's TTY stream).
 */
export async function discardTyped(input: Terminal["input"], ms = 60): Promise<void> {
  if (!input.isTTY) return;
  const wasRaw = input.isRaw === true;
  input.setRawMode?.(true);
  const drop = (): void => {};
  input.on("data", drop);
  input.resume();
  await new Promise((done) => setTimeout(done, ms));
  input.removeListener("data", drop);
  input.pause();
  input.setRawMode?.(wasRaw);
}

/**
 * Asks until the answer is yes or no, counting only what is typed after the
 * question appears. Without a terminal it answers no (never approves by accident).
 */
export async function askYesNo(question: string, lang: "en" | "pt", term: Terminal = stdio()): Promise<boolean> {
  if (!term.input.isTTY) {
    say(noTerminalLine(question, lang));
    return false;
  }
  await discardTyped(term.input);
  const rl = createInterface({ input: term.input, output: term.output });
  try {
    for (;;) {
      const v = parseYesNo(await rl.question(`${question} `));
      if (v !== null) return v;
    }
  } finally {
    rl.close();
  }
}

export async function askText(question: string, term: Terminal = stdio()): Promise<string> {
  if (!term.input.isTTY) return "";
  await discardTyped(term.input);
  const rl = createInterface({ input: term.input, output: term.output });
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
