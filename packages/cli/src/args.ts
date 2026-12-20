/** Small option parser shared by the authority and operator commands. */

import { readFileSync } from "node:fs";

export interface Parsed {
  command: string;
  pos: string[];
  opts: Record<string, string[]>;
}

/** `flags`: the options that take no value (on when given); `--name=value` is refused for them. */
export function parseCommandLine(argv: string[], flags: string[] = []): Parsed {
  const [command = "help", ...rest] = argv;
  const pos: string[] = [];
  const opts: Record<string, string[]> = {};
  for (let i = 0; i < rest.length; i += 1) {
    const a = rest[i]!;
    if (!a.startsWith("--")) {
      pos.push(a);
      continue;
    }
    const eq = a.indexOf("=");
    const name = eq >= 0 ? a.slice(2, eq) : a.slice(2);
    // A flag is on when given and off when left out: --force=no would otherwise read as yes (verification of Dec 20, N3).
    if (eq >= 0 && flags.includes(name)) throw new Error(`--${name} is a flag and takes no value: give --${name} alone, or leave it out`);
    let v: string;
    if (eq >= 0) v = a.slice(eq + 1);
    else if (flags.includes(name)) v = "true";
    else {
      const next = rest[i + 1];
      if (next === undefined) throw new Error(`--${name} needs a value`);
      v = next;
      i += 1;
    }
    (opts[name] ??= []).push(v);
  }
  return { command: command === "--help" || command === "-h" ? "help" : command, pos, opts };
}

export function one(p: Parsed, name: string): string | undefined {
  const v = p.opts[name];
  return v ? v[v.length - 1] : undefined;
}

export function required(p: Parsed, name: string): string {
  const v = one(p, name);
  if (v === undefined) throw new Error(`--${name} is required`);
  return v;
}

export function idArg(p: Parsed, what: string): number {
  const v = p.pos[0];
  if (v === undefined || !/^\d+$/.test(v) || Number(v) < 1) throw new Error(`${what} needs a warrant id`);
  return Number(v);
}

/**
 * A court order's text: from `--<name>-file <path>` (the text of the file,
 * without its final line break), or `--<name> "<text>"`. The file keeps the
 * text, which is secret until the notice date, out of the shell history and
 * the process list; the inline option stays for demos.
 */
export function orderTextOption(p: Parsed, name: "legal" | "order"): string {
  const inline = one(p, name);
  const file = one(p, `${name}-file`);
  if (inline !== undefined && file !== undefined) throw new Error(`give either --${name} or --${name}-file, not both`);
  if (file !== undefined) {
    const text = readFileSync(file, "utf8").replace(/\r?\n$/, "");
    if (text.trim() === "") throw new Error(`--${name}-file ${file} is empty`);
    return text;
  }
  if (inline !== undefined) return inline;
  throw new Error(`missing --${name}-file <path>: the order text in a file (--${name} "<text>" also works, but puts the secret text in the shell history and the process list)`);
}
