/**
 * The profile of the demo's Warrant instance: the one
 * `npm run operator -- deploy` gives every new instance (sunsets forbidden,
 * because this version makes no drand time-locked copy), with a 15 s grace so
 * the demo fits in about 5 minutes.
 */

import { deployProfile } from "../../../cli/src/profile.js";

export const DEMO_PROFILE = deployProfile({ minNotice: "60", grace: "15" });
