/**
 * Per-instance secrets in ~/.warrant/instances/<contract>/ (mode 600):
 *
 *   dkg-epoch<e>.json   the guardian's polynomial f(x) = a0 + a1 x for DKG
 *                       epoch e, written before round 1 is sent so a crash
 *                       never strands a dealing; deleted once the key is set
 *   share.json          k_i, the guardian's share of the group key
 *   pop-epoch<e>.json   bound mode: the secret nonces (d, e) of this guardian's
 *                       commitment to the proof of possession of epoch e,
 *                       written before the commitment is sent; replaced by
 *                       fresh ones in a later session, deleted once the
 *                       proof exists
 *
 * Nothing here adds or interpolates shares of different guardians.
 */

import { join } from "node:path";

import { H, bytesToBigInt, fromHex, mul, popNonces, scalarHex, secureScalar, type ByteSource, type PopNonces } from "@warrant/core";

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

interface PopNoncesFile {
  contract: string;
  epoch: number;
  /** The session the nonces were drawn for (they may land in a later one if a restart came first). */
  session: number;
  index: number;
  d: string;
  e: string;
}

export interface StoredPopNonces {
  session: number;
  nonces: PopNonces;
}

const popPath = (home: string, contract: string, epoch: number) => join(dir(home, contract), `pop-epoch${epoch}.json`);

const toNonces = (d: bigint, e: bigint): PopNonces => ({ d, e, D: mul(d, H), E: mul(e, H), used: false });

export function loadPopNonces(home: string, contract: string, epoch: number): StoredPopNonces | null {
  const f = readSecretJson<PopNoncesFile>(popPath(home, contract, epoch));
  return f ? { session: f.session, nonces: toNonces(bytesToBigInt(fromHex(f.d)), bytesToBigInt(fromHex(f.e))) } : null;
}

/**
 * The nonces to commit with in `session`: the stored ones when they were
 * drawn for this session (a commitment that may not have landed), otherwise
 * new ones from nonce_generate of RFC 9591, section 4.1 (the share mixed with
 * fresh randomness), saved before use. Nonces drawn for an earlier session are never
 * offered again: the contract refuses a nonce point it has seen, and a nonce
 * pair answers at most one challenge.
 */
export function popNoncesFor(home: string, contract: string, epoch: number, session: number, index: number, share: bigint, random?: ByteSource): PopNonces {
  const have = loadPopNonces(home, contract, epoch);
  if (have && have.session === session) return have.nonces;
  const { d, e } = random ? popNonces(share, random) : popNonces(share);
  writeSecretJson(popPath(home, contract, epoch), { contract, epoch, session, index, d: scalarHex(d), e: scalarHex(e) } satisfies PopNoncesFile);
  return toNonces(d, e);
}

export function deletePopNonces(home: string, contract: string, epoch: number): void {
  removeFile(popPath(home, contract, epoch));
}
