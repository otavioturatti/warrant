/**
 * What this guardian's command already announced for an instance, in
 * ~/.warrant/instances/<contract>/told.json (nothing secret). A milestone
 * ("group key created", "trail published") is said in the run where it
 * happens or, if the guardian was not there, in the next run, and not again
 * after that.
 */

import { join } from "node:path";

import { readSecretJson, writeSecretJson } from "./home.js";

export interface Told {
  /** The group key already announced, in hex. */
  groupKey?: string;
  /** Warrants whose published trail was already announced. */
  trails: number[];
  /** The generation of shares already announced (guardians replaced, same key). */
  generation?: number;
}

const path = (home: string, contract: string) => join(home, "instances", contract, "told.json");

export function loadTold(home: string, contract: string): Told {
  const t = readSecretJson<Partial<Told>>(path(home, contract));
  return { ...(t?.groupKey !== undefined ? { groupKey: t.groupKey } : {}), trails: t?.trails ?? [], ...(t?.generation !== undefined ? { generation: t.generation } : {}) };
}

export function saveTold(home: string, contract: string, told: Told): void {
  writeSecretJson(path(home, contract), told);
}
