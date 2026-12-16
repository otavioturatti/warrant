/**
 * The profile `npm run operator -- deploy` gives a new instance. Sunsets are
 * forbidden: this version does not make the drand time-locked copy, so a
 * sunset date would promise an opening that never happens. With "Forbidden"
 * the contract refuses a warrant with a sunset at opening (BadTimes).
 */

import type { ProfileInput } from "@warrant/chain";

const seconds = (text: string): number => {
  const m = /^(\d+)([smhd]?)$/.exec(text.trim());
  if (!m) throw new Error(`not a duration: ${text}`);
  return Number(m[1]) * ({ "": 1, s: 1, m: 60, h: 3600, d: 86400 } as Record<string, number>)[m[2]!]!;
};

export function deployProfile(o: { minNotice?: string; grace?: string }): ProfileInput {
  return {
    name: "transparency",
    minNotice: seconds(o.minNotice ?? "60"),
    maxNotice: 90 * 86400,
    maxExtension: 30 * 86400,
    grace: seconds(o.grace ?? "60"),
    sunset: "Forbidden",
    publicTrail: true,
  };
}
