/** Terminal output shared by the judge's tools: short lines, colour only on a TTY without NO_COLOR. */

import type { CheckLine } from "./checks.js";

const tty = (): boolean => Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const paint = (code: string) => (s: string) => (tty() ? `\x1b[${code}m${s}\x1b[0m` : s);
export const bold = paint("1");
export const dim = paint("2");
export const green = paint("32");
export const red = paint("31");
export const yellow = paint("33");
export const cyan = paint("36");

export type Sink = (line: string) => void;
export const stdout: Sink = (line) => process.stdout.write(`${line}\n`);

const MARK: Record<CheckLine["verdict"], string> = { ok: "ok  ", fail: "FAIL", warn: "WARN", unchecked: "SKIP", info: "info" };

export function checkLine(l: CheckLine): string {
  const m = MARK[l.verdict];
  const mark = l.verdict === "ok" ? green(m) : l.verdict === "fail" ? red(m) : l.verdict === "warn" ? yellow(m) : l.verdict === "unchecked" ? bold(yellow(m)) : dim(m);
  return `  ${mark} ${l.text}`;
}

export function tally(lines: CheckLine[]): Record<CheckLine["verdict"], number> {
  const t = { ok: 0, fail: 0, warn: 0, unchecked: 0, info: 0 };
  for (const l of lines) t[l.verdict] += 1;
  return t;
}

export function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return `${m} min ${String(s % 60).padStart(2, "0")} s`;
}

export const xlm = (stroops: bigint | number | string): string => {
  const v = BigInt(stroops);
  const whole = v / 10_000_000n;
  const frac = (v % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
};

export const shortAddr = (a: string): string => `${a.slice(0, 8)}...${a.slice(-6)}`;
