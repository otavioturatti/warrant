/** Command line of `npm run guardian -- <command> ...`. */

import { parseDuration } from "./duration.js";

export type Command =
  | { command: "interactive" }
  | { command: "help" }
  | { command: "init"; label?: string }
  | { command: "status" }
  | { command: "next"; wait: number }
  | { command: "review"; id: number }
  | { command: "approve"; id: number; wait: number }
  | { command: "reject"; id: number };

/** How long `approve` waits by default for a second approval before giving up (it resumes with `next`). */
export const APPROVE_WAIT = 15 * 60;

function warrantId(v: string | undefined, cmd: string): number {
  if (v === undefined || !/^\d+$/.test(v) || Number(v) < 1) throw new Error(`${cmd} needs a warrant id (a number such as 1): npm run guardian -- ${cmd} <warrantId>`);
  return Number(v);
}

/** Splits `--name value` and `--name=value` options from positional arguments. */
function options(args: string[], allowed: string[]): { pos: string[]; opts: Record<string, string> } {
  const pos: string[] = [];
  const opts: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i]!;
    if (!a.startsWith("--")) {
      pos.push(a);
      continue;
    }
    const eq = a.indexOf("=");
    const name = eq >= 0 ? a.slice(2, eq) : a.slice(2);
    if (!allowed.includes(name)) throw new Error(`unknown option --${name} (see npm run guardian -- --help)`);
    if (eq >= 0) opts[name] = a.slice(eq + 1);
    else {
      const v = args[i + 1];
      if (v === undefined || v.startsWith("--")) throw new Error(`--${name} needs a value`);
      opts[name] = v;
      i += 1;
    }
  }
  return { pos, opts };
}

export function parseArgs(argv: string[]): Command {
  if (argv.length === 0) return { command: "interactive" };
  const [cmd, ...rest] = argv;
  if (cmd === "--help" || cmd === "-h" || cmd === "help") return { command: "help" };
  switch (cmd) {
    case "init": {
      const { opts } = options(rest, ["label"]);
      return opts.label === undefined ? { command: "init" } : { command: "init", label: opts.label };
    }
    case "status":
      options(rest, []);
      return { command: "status" };
    case "next": {
      const { opts } = options(rest, ["wait"]);
      return { command: "next", wait: opts.wait === undefined ? 0 : parseDuration(opts.wait) };
    }
    case "review": {
      const { pos } = options(rest, []);
      return { command: "review", id: warrantId(pos[0], "review") };
    }
    case "approve": {
      const { pos, opts } = options(rest, ["wait"]);
      return { command: "approve", id: warrantId(pos[0], "approve"), wait: opts.wait === undefined ? APPROVE_WAIT : parseDuration(opts.wait) };
    }
    case "reject": {
      const { pos } = options(rest, []);
      return { command: "reject", id: warrantId(pos[0], "reject") };
    }
    default:
      throw new Error(`unknown command "${cmd}" (see npm run guardian -- --help)`);
  }
}
