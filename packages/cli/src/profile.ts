/**
 * The profile `npm run operator -- deploy` gives a new instance.
 *
 *   transparency (default)  public trail: after the notice date the scope is
 *                           revealed, the guardians' bundles are published and
 *                           anyone can check them (challenge_item) or record a
 *                           late warrant (flag_late).
 *   br_judicial             no public trail, for orders that must stay under
 *                           seal: the contract refuses reveal_scope,
 *                           publish_delivery, challenge_item and flag_late, and
 *                           the chain keeps only the warrant's existence,
 *                           approvals, commitments and extensions. Detecting a
 *                           guardian that delivered something else then depends
 *                           on the court or an honest guardian, off chain.
 *
 * Neither profile has a sunset: the contract has no time-locked opening.
 */

import type { ProfileInput } from "@warrant/chain";

import { one, type Parsed } from "./args.js";

const seconds = (text: string): number => {
  const m = /^(\d+)([smhd]?)$/.exec(text.trim());
  if (!m) throw new Error(`not a duration: ${text}`);
  return Number(m[1]) * ({ "": 1, s: 1, m: 60, h: 3600, d: 86400 } as Record<string, number>)[m[2]!]!;
};

/** Profile names as the contract stores them (a Soroban Symbol: letters, digits and _). */
export const PROFILES = ["transparency", "br_judicial"] as const;
export type ProfileName = (typeof PROFILES)[number];

function profileName(text: string | undefined): ProfileName {
  const name = (text ?? "transparency").trim().replace(/-/g, "_");
  if (!(PROFILES as readonly string[]).includes(name)) throw new Error(`unknown profile ${text}: use ${PROFILES.join(" or ")}`);
  return name as ProfileName;
}

export function deployProfile(o: { minNotice?: string; grace?: string; profile?: string }): ProfileInput {
  const name = profileName(o.profile);
  return {
    name,
    minNotice: seconds(o.minNotice ?? "60"),
    maxNotice: 90 * 86400,
    maxExtension: 30 * 86400,
    grace: seconds(o.grace ?? "60"),
    sunset: "Forbidden",
    publicTrail: name === "transparency",
  };
}

/** The profile from deploy's options: --profile, --min-notice and --grace. */
export function profileFromArgs(p: Parsed): ProfileInput {
  return deployProfile({ minNotice: one(p, "min-notice"), grace: one(p, "grace"), profile: one(p, "profile") });
}
