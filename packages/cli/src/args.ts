/** Small option parser shared by the authority and operator commands. */

export interface Parsed {
  command: string;
  pos: string[];
  opts: Record<string, string[]>;
}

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
