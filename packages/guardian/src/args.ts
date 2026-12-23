/** Command line of `npm run guardian -- <command> ...`. */

import { githubLogin } from "@warrant/chain";

import { parseDuration } from "./duration.js";

export type Command =
  | { command: "interactive" }
  | { command: "help" }
  | { command: "init"; label?: string }
  | { command: "status" }
  | { command: "next"; wait: number }
  | { command: "review"; id: number }
  /** confirm: the code the review shows; without a terminal, approve and extend act only with it (audit G7). */
  | { command: "approve"; id: number; wait: number; confirm?: string }
  | { command: "reject"; id: number }
  | { command: "extend"; id: number; confirm?: string }
  | { command: "reshare"; cards: string[]; allowKeyChange?: true }
  | { command: "reshare"; id: number; allowKeyChange?: true; confirm?: string }
  | { command: "prove"; github: string }
  | { command: "backup"; file: string }
  | { command: "restore"; file: string };

/** The environment; only the npm_config_<option> variables are read. */
export type Env = Record<string, string | undefined>;

/** How long `approve` waits by default for a second approval before giving up (it resumes with `next`). */
export const APPROVE_WAIT = 15 * 60;

/** --confirm: the 8 hex characters shown with that decision (audit G7). */
function confirmCode(v: string | undefined, cmd: string): { confirm?: string } {
  if (v === undefined) return {};
  if (!/^[0-9a-fA-F]{8}$/.test(v)) throw new Error(`--confirm needs the 8-character code shown with the decision (by review <id> for approve and extend, by status for reshare); or run ${cmd} <id> without --confirm`);
  return { confirm: v.toLowerCase() };
}

/**
 * A yes/no option as npm hands it on when PowerShell dropped the `--`
 * (verification of 20/12, V5): "true" for the option, an empty value for
 * `--no-<name>` and `--<name>=false`. Only "true" is a yes; any other value
 * is refused rather than read as one.
 */
function npmFlag(env: Env, name: string): boolean {
  const v = env[`npm_config_${name.replace(/-/g, "_")}`];
  if (v === undefined || v === "" || v === "false") return false;
  if (v === "true") return true;
  throw new Error(`--${name} takes no value: write it to allow, leave it out not to`);
}

function warrantId(v: string | undefined, cmd: string): number {
  if (v === undefined || !/^\d+$/.test(v) || Number(v) < 1) throw new Error(`${cmd} needs a warrant id (a number such as 1): npm run guardian -- ${cmd} <warrantId>`);
  return Number(v);
}

/**
 * Splits `--name value` and `--name=value` options from the `positional`
 * arguments the command takes, and refuses any other word.
 *
 * In PowerShell, npm runs through npm.ps1, which loses the `--` of
 * `npm run guardian -- init --label "Ana Souza"`. npm then keeps `--label` as
 * its own unknown setting (npm_config_label=true, or the value of
 * `--label=Ana`) and hands the value on as a plain word. Such an option is
 * put back here: its value is the word after the positional arguments (all
 * the remaining words for `--label`).
 */
function options(args: string[], allowed: string[], positional: number, env: Env): { pos: string[]; opts: Record<string, string> } {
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
  const extra = pos.splice(positional);
  for (const name of allowed) {
    const fromNpm = env[`npm_config_${name}`];
    if (opts[name] !== undefined || fromNpm === undefined) continue;
    if (fromNpm !== "true" && fromNpm !== "") {
      opts[name] = fromNpm;
      continue;
    }
    if (extra.length === 0) throw new Error(`--${name} needs a value`);
    opts[name] = name === "label" ? extra.splice(0).join(" ") : extra.shift()!;
  }
  if (extra.length > 0) throw new Error(`unexpected argument "${extra[0]}" (see npm run guardian -- --help)`);
  return { pos, opts };
}

export function parseArgs(argv: string[], env: Env = {}): Command {
  if (argv.length === 0) return { command: "interactive" };
  const [cmd, ...rest] = argv;
  if (cmd === "--help" || cmd === "-h" || cmd === "help") return { command: "help" };
  switch (cmd) {
    case "init": {
      const { opts } = options(rest, ["label"], 0, env);
      return opts.label === undefined ? { command: "init" } : { command: "init", label: opts.label };
    }
    case "status":
      options(rest, [], 0, env);
      return { command: "status" };
    case "next": {
      const { opts } = options(rest, ["wait"], 0, env);
      return { command: "next", wait: opts.wait === undefined ? 0 : parseDuration(opts.wait) };
    }
    case "review": {
      const { pos } = options(rest, [], 1, env);
      return { command: "review", id: warrantId(pos[0], "review") };
    }
    case "approve": {
      const { pos, opts } = options(rest, ["wait", "confirm"], 1, env);
      return { command: "approve", id: warrantId(pos[0], "approve"), wait: opts.wait === undefined ? APPROVE_WAIT : parseDuration(opts.wait), ...confirmCode(opts.confirm, "approve") };
    }
    case "reject": {
      const { pos } = options(rest, [], 1, env);
      return { command: "reject", id: warrantId(pos[0], "reject") };
    }
    case "extend": {
      const { pos, opts } = options(rest, ["confirm"], 1, env);
      return { command: "extend", id: warrantId(pos[0], "extend"), ...confirmCode(opts.confirm, "extend") };
    }
    case "reshare": {
      // --cards <file> three times proposes; a number approves that redistribution (without a terminal, only with
      // --confirm <code>, the code its screen shows: audit G7). --allow-key-change (no value) accepts a card that
      // carries another x25519 key for an address that has one.
      const cards: string[] = [];
      const pos: string[] = [];
      let allow = npmFlag(env, "allow-key-change");
      let confirm: string | undefined;
      for (let i = 0; i < rest.length; i += 1) {
        const a = rest[i]!;
        if (a === "--allow-key-change") allow = true;
        else if (a.startsWith("--allow-key-change=")) throw new Error("--allow-key-change takes no value: write it to allow, leave it out not to");
        else if (a === "--cards" || a === "--confirm") {
          const v = rest[i + 1];
          if (v === undefined || v.startsWith("--")) throw new Error(`${a} needs a value`);
          if (a === "--cards") cards.push(v);
          else confirm = v;
          i += 1;
        } else if (a.startsWith("--cards=")) cards.push(a.slice("--cards=".length));
        else if (a.startsWith("--confirm=")) confirm = a.slice("--confirm=".length);
        else if (a.startsWith("--")) throw new Error(`unknown option ${a.split("=")[0]} (see npm run guardian -- --help)`);
        else pos.push(a);
      }
      // PowerShell's npm.ps1 drops the --: npm keeps --confirm as its own setting and hands the code on as a word.
      if (confirm === undefined && env.npm_config_confirm !== undefined && cards.length === 0) {
        confirm = env.npm_config_confirm !== "true" && env.npm_config_confirm !== "" ? env.npm_config_confirm : pos.splice(1, 1)[0];
      }
      const flag = allow ? { allowKeyChange: true as const } : {};
      if (cards.length === 3 && pos.length === 0 && confirm === undefined) return { command: "reshare", cards, ...flag };
      if (cards.length === 0 && pos.length === 1 && /^\d+$/.test(pos[0]!) && Number(pos[0]) >= 1) return { command: "reshare", id: Number(pos[0]), ...flag, ...confirmCode(confirm, "reshare") };
      throw new Error("reshare needs three guardian cards (--cards <file> three times) or a redistribution id: npm run guardian -- reshare <id>");
    }
    case "prove": {
      const { pos } = options(rest, [], 1, env);
      if (pos[0] === undefined) throw new Error("prove needs your GitHub user name: npm run guardian -- prove <github-user>");
      return { command: "prove", github: githubLogin(pos[0]) };
    }
    case "backup":
    case "restore": {
      const { pos } = options(rest, [], 1, env);
      if (pos[0] === undefined) throw new Error(`${cmd} needs a file name: npm run guardian -- ${cmd} <file>`);
      return { command: cmd, file: pos[0] };
    }
    default:
      throw new Error(`unknown command "${cmd}" (see npm run guardian -- --help)`);
  }
}
