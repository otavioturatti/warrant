/**
 * Per-instance secrets in ~/.warrant/instances/<contract>/ (mode 600):
 *
 *   dkg-epoch<e>.json   the guardian's polynomial f(x) = a0 + a1 x for DKG
 *                       epoch e, written before round 1 is sent so a crash
 *                       never strands a dealing; deleted once the key is set
 *   share.json          k_i, the guardian's share of the group key
 *
 * Nothing here adds or interpolates shares of different guardians.
 */

import { join } from "node:path";

import { bytesToBigInt, fromHex, scalarHex, secureScalar } from "@warrant/core";

import { readSecretJson, removeFile, writeSecretJson } from "./home.js";

const dir = (home: string, contract: string) => join(home, "instances", contract);

interface CoefficientsFile {
  contract: string;
  epoch: number;
  index: number;
  a: string[];
}

export function loadCoefficients(home: string, contract: string, epoch: number): bigint[] | null {
  const f = readSecretJson<CoefficientsFile>(join(dir(home, contract), `dkg-epoch${epoch}.json`));
  return f ? f.a.map((h) => bytesToBigInt(fromHex(h))) : null;
}

/** The stored polynomial for this epoch, or a fresh one (t = 2 coefficients) saved before use. */
export function coefficientsFor(home: string, contract: string, epoch: number, index: number): bigint[] {
  const have = loadCoefficients(home, contract, epoch);
  if (have) return have;
  const a = [secureScalar(), secureScalar()];
  writeSecretJson(join(dir(home, contract), `dkg-epoch${epoch}.json`), { contract, epoch, index, a: a.map(scalarHex) } satisfies CoefficientsFile);
  return a;
}

export function deleteCoefficients(home: string, contract: string, epoch: number): void {
  removeFile(join(dir(home, contract), `dkg-epoch${epoch}.json`));
}

interface ShareFile {
  contract: string;
  epoch: number;
  index: number;
  share: string;
  savedAt: string;
}

export interface StoredShare {
  epoch: number;
  index: number;
  share: bigint;
}

export function loadShare(home: string, contract: string): StoredShare | null {
  const f = readSecretJson<ShareFile>(join(dir(home, contract), "share.json"));
  return f ? { epoch: f.epoch, index: f.index, share: bytesToBigInt(fromHex(f.share)) } : null;
}

export function saveShare(home: string, contract: string, s: StoredShare): void {
  writeSecretJson(join(dir(home, contract), "share.json"), { contract, epoch: s.epoch, index: s.index, share: scalarHex(s.share), savedAt: new Date().toISOString() } satisfies ShareFile);
}
