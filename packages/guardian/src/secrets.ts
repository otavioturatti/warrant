/**
 * Per-instance secrets in ~/.warrant/instances/<contract>/ (mode 600):
 *
 *   dkg-epoch<e>.json   the guardian's polynomial f(x) = a0 + a1 x for DKG
 *                       epoch e, written before round 1 is sent so a crash
 *                       never strands a dealing; with the round 2 boxes it
 *                       gives back the share, so it is erased once the key
 *                       exists (every other epoch at once, the key's own once
 *                       the share is stored), and every one of them when the
 *                       guardian leaves or a new generation starts
 *   share.json          k_i, the guardian's share of the group key, for one
 *                       generation of shares; replaced (the old share erased)
 *                       when a redistribution starts the next generation, and
 *                       erased when this guardian leaves the set
 *   reshare<id>.json    k'_i, the share computed from redistribution <id>,
 *                       kept apart until the redistribution completes (then
 *                       it becomes share.json); erased as soon as the command
 *                       sees the redistribution cancelled, and when this
 *                       guardian leaves the set
 *   pop-epoch<e>.json   bound mode: the secret nonces (d, e) of this guardian's
 *                       commitment to the proof of possession of epoch e,
 *                       written before the commitment is sent; before the
 *                       response goes out, d and e are erased and the response
 *                       written down with the session and signer set it
 *                       answers, in one write (a pair answers one challenge,
 *                       ever); replaced by fresh ones in a later session,
 *                       deleted once the proof exists
 *   consent-reshare<id>.json
 *                       not a secret: the cards of redistribution <id> as the
 *                       person saw them when it proposed, approved or agreed
 *                       to deal on this computer. The share is dealt only to
 *                       a redistribution with such a record and exactly these
 *                       cards, never on what the RPC alone says; deleted once
 *                       the redistribution is over
 *   approval-warrant<id>.json
 *                       not a secret: what the person approved on this
 *                       computer once the review of warrant <id> passed (scope
 *                       hash, authority and its keys, epoch, generation). The
 *                       partials are delivered only for a warrant with such a
 *                       record and to these keys, never on what the RPC alone
 *                       says; kept with the warrant's trail. With the notice
 *                       date the review showed: the trail is published only
 *                       for a warrant with such a record, and not before
 *                       that date
 *   extension-warrant<id>.json
 *                       not a secret: the latest notice date this computer
 *                       voted for in an extension of warrant <id>, written
 *                       before the vote; the trail is not published before it
 *
 * Nothing here adds or interpolates shares of different guardians.
 */

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { H, bytesToBigInt, fromHex, mul, pointFromBytes, pointToBytes, popNonces, scalarHex, secureScalar, toHex, type ByteSource, type PopNonces } from "@warrant/core";

import { moveFile, readSecretJson, removeFile, removeSecretFile, writeSecretJson } from "./home.js";

const dir = (home: string, contract: string) => join(home, "instances", contract);

interface CoefficientsFile {
  contract: string;
  epoch: number;
  index: number;
  a: string[];
  /** The complainer whose complaint this guardian answered in this epoch, revealing f(revealed) in clear: never a second one. */
  revealed?: number;
}

export function loadCoefficients(home: string, contract: string, epoch: number): bigint[] | null {
  const f = readSecretJson<CoefficientsFile>(join(dir(home, contract), `dkg-epoch${epoch}.json`));
  return f ? f.a.map((h) => bytesToBigInt(fromHex(h))) : null;
}

/** The complainer this guardian revealed a point of its epoch-`epoch` polynomial to, if any. */
export function revealedTo(home: string, contract: string, epoch: number): number | null {
  return readSecretJson<CoefficientsFile>(join(dir(home, contract), `dkg-epoch${epoch}.json`))?.revealed ?? null;
}

/**
 * Writes down, before the answer goes out, that f(by) of epoch `epoch` is
 * revealed: one point of a degree-1 polynomial says nothing about a0 to
 * anyone without a second one, two make it public.
 */
export function markRevealed(home: string, contract: string, epoch: number, by: number): void {
  const p = join(dir(home, contract), `dkg-epoch${epoch}.json`);
  const f = readSecretJson<CoefficientsFile>(p);
  if (!f) throw new Error(`no DKG polynomial for epoch ${epoch}`);
  if (f.revealed !== undefined && f.revealed !== by) throw new Error(`a point of the epoch ${epoch} polynomial was already revealed to guardian ${f.revealed}`);
  writeSecretJson(p, { ...f, revealed: by } satisfies CoefficientsFile);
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
  removeSecretFile(join(dir(home, contract), `dkg-epoch${epoch}.json`));
}

/**
 * Erases the DKG polynomial of every epoch but `keep`: with the round 2 boxes
 * on chain, a polynomial gives back the share it made. Returns how many.
 */
export function eraseDkgPolynomials(home: string, contract: string, keep?: number): number {
  const d = dir(home, contract);
  if (!existsSync(d)) return 0;
  let n = 0;
  for (const f of readdirSync(d)) {
    const m = /^dkg-epoch(\d+)\.json$/.exec(f);
    if (!m || Number(m[1]) === keep) continue;
    removeSecretFile(join(d, f));
    n += 1;
  }
  return n;
}

interface ShareFile {
  contract: string;
  epoch: number;
  index: number;
  share: string;
  savedAt: string;
  /** The generation of shares (absent in files written before redistribution existed: 1). */
  generation?: number;
}

export interface StoredShare {
  epoch: number;
  index: number;
  share: bigint;
  /** The generation of shares it belongs to (1 when the file does not say). */
  generation?: number;
}

export function loadShare(home: string, contract: string): StoredShare | null {
  const f = readSecretJson<ShareFile>(join(dir(home, contract), "share.json"));
  return f ? { epoch: f.epoch, index: f.index, share: bytesToBigInt(fromHex(f.share)), generation: f.generation ?? 1 } : null;
}

export function saveShare(home: string, contract: string, s: StoredShare): void {
  writeSecretJson(join(dir(home, contract), "share.json"), {
    contract,
    epoch: s.epoch,
    index: s.index,
    share: scalarHex(s.share),
    savedAt: new Date().toISOString(),
    ...(s.generation !== undefined && s.generation > 1 ? { generation: s.generation } : {}),
  } satisfies ShareFile);
}

/** Erases share.json: this guardian left the set, or a new generation replaced the share. */
export function eraseShare(home: string, contract: string): boolean {
  const p = join(dir(home, contract), "share.json");
  const had = readSecretJson<ShareFile>(p) !== null;
  removeSecretFile(p);
  return had;
}

/** share-unmatched.json, share-unmatched-2.json, ...: shares that did not match K_i on chain, kept aside. */
const UNMATCHED = /^share-unmatched(-\d+)?\.json$/;

/**
 * Moves share.json, which does not match K_i on chain (a backup made before
 * a redistribution, say), to share-unmatched.json (or -2, -3, ... when that
 * name is taken: nothing is overwritten). It is never dealt; it stays until
 * a redistribution that names this guardian again has completed on chain.
 * Returns the file name.
 */
export function setAsideShare(home: string, contract: string): string {
  const d = dir(home, contract);
  let name = "share-unmatched.json";
  for (let n = 2; existsSync(join(d, name)); n += 1) name = `share-unmatched-${n}.json`;
  moveFile(join(d, "share.json"), join(d, name));
  return name;
}

/** The names of the shares kept aside on this computer. */
export function unmatchedShares(home: string, contract: string): string[] {
  const d = dir(home, contract);
  return existsSync(d) ? readdirSync(d).filter((f) => UNMATCHED.test(f)).sort() : [];
}

/** Erases the shares kept aside: the redistribution that replaced them has completed on chain. Returns how many. */
export function eraseUnmatchedShares(home: string, contract: string): number {
  const names = unmatchedShares(home, contract);
  for (const f of names) removeSecretFile(join(dir(home, contract), f));
  return names.length;
}

interface PendingShareFile {
  contract: string;
  reshare: number;
  /** The generation the redistribution starts when it completes. */
  generation: number;
  index: number;
  share: string;
}

export interface PendingShare {
  reshare: number;
  generation: number;
  index: number;
  share: bigint;
}

const pendingPath = (home: string, contract: string, id: number) => join(dir(home, contract), `reshare${id}.json`);

export function loadPendingShare(home: string, contract: string, id: number): PendingShare | null {
  const f = readSecretJson<PendingShareFile>(pendingPath(home, contract, id));
  return f ? { reshare: f.reshare, generation: f.generation, index: f.index, share: bytesToBigInt(fromHex(f.share)) } : null;
}

export function savePendingShare(home: string, contract: string, s: PendingShare): void {
  writeSecretJson(pendingPath(home, contract, s.reshare), { contract, reshare: s.reshare, generation: s.generation, index: s.index, share: scalarHex(s.share) } satisfies PendingShareFile);
}

export function deletePendingShare(home: string, contract: string, id: number): void {
  removeSecretFile(pendingPath(home, contract, id));
}

/** The ids of the reshare<id>.json files on this computer. */
export function listPendingShares(home: string, contract: string): number[] {
  const d = dir(home, contract);
  if (!existsSync(d)) return [];
  return readdirSync(d)
    .map((f) => /^reshare(\d+)\.json$/.exec(f))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => Number(m[1]));
}

/** Erases every reshare<id>.json (this guardian left the set). */
export function erasePendingShares(home: string, contract: string): void {
  for (const id of listPendingShares(home, contract)) deletePendingShare(home, contract, id);
}

interface ConsentFile {
  contract: string;
  reshare: number;
  /** The generation the redistribution was proposed in (it makes generation + 1). */
  generation: number;
  cards: { address: string; x25519: string }[];
  how: ConsentHow;
  /** The person allowed a card that carries another x25519 key for an address that already has one (--allow-key-change). */
  allowKeyChange: boolean;
  at: string;
}

/** How this computer agreed: it proposed, approved on chain, or agreed to deal without a vote (dealing phase). */
export type ConsentHow = "proposed" | "approved" | "consented";

export interface ReshareConsent {
  reshare: number;
  generation: number;
  cards: { address: string; x25519: Uint8Array }[];
  how: ConsentHow;
  allowKeyChange: boolean;
}

const consentPath = (home: string, contract: string, id: number) => join(dir(home, contract), `consent-reshare${id}.json`);

/** Records, before any vote or dealing, the cards of redistribution `c.reshare` this computer agreed to. */
export function saveConsent(home: string, contract: string, c: ReshareConsent): void {
  writeSecretJson(consentPath(home, contract, c.reshare), {
    contract,
    reshare: c.reshare,
    generation: c.generation,
    cards: c.cards.map((x) => ({ address: x.address, x25519: toHex(x.x25519) })),
    how: c.how,
    allowKeyChange: c.allowKeyChange,
    at: new Date().toISOString(),
  } satisfies ConsentFile);
}

export function loadConsent(home: string, contract: string, id: number): ReshareConsent | null {
  const f = readSecretJson<ConsentFile>(consentPath(home, contract, id));
  return f ? { reshare: f.reshare, generation: f.generation, cards: f.cards.map((x) => ({ address: x.address, x25519: fromHex(x.x25519) })), how: f.how, allowKeyChange: f.allowKeyChange } : null;
}

export function deleteConsent(home: string, contract: string, id: number): void {
  removeFile(consentPath(home, contract, id));
}

/** The ids of the consent-reshare<id>.json files on this computer. */
export function listConsents(home: string, contract: string): number[] {
  const d = dir(home, contract);
  if (!existsSync(d)) return [];
  return readdirSync(d)
    .map((f) => /^consent-reshare(\d+)\.json$/.exec(f))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => Number(m[1]));
}

interface ApprovalFile {
  contract: string;
  warrant: number;
  scopeHash: string;
  authority: string;
  /** The authority's Grumpkin key A and its X25519 key, as the review read them. */
  key: string;
  x25519: string;
  epoch: number;
  generation: number;
  /** The notice date the review showed (verification of Dec 20, R2); records written before it have none. */
  noticeAt?: number;
  at: string;
}

/** What the person approved on this computer: a delivery goes only to a warrant with such a record, and to these keys. */
export interface WarrantApproval {
  warrant: number;
  scopeHash: Uint8Array;
  authority: string;
  key: Uint8Array;
  x25519: Uint8Array;
  epoch: number;
  generation: number;
  /** The notice date the review showed; publication waits at least for it (verification of Dec 20, R2). */
  noticeAt?: number;
}

const approvalPath = (home: string, contract: string, id: number) => join(dir(home, contract), `approval-warrant${id}.json`);

/** Records, once the review passes and before any vote, the warrant this computer approves (verification of Dec 20). */
export function saveApproval(home: string, contract: string, a: WarrantApproval): void {
  writeSecretJson(approvalPath(home, contract, a.warrant), {
    contract,
    warrant: a.warrant,
    scopeHash: toHex(a.scopeHash),
    authority: a.authority,
    key: toHex(a.key),
    x25519: toHex(a.x25519),
    epoch: a.epoch,
    generation: a.generation,
    ...(a.noticeAt !== undefined ? { noticeAt: a.noticeAt } : {}),
    at: new Date().toISOString(),
  } satisfies ApprovalFile);
}

export function loadApproval(home: string, contract: string, id: number): WarrantApproval | null {
  const f = readSecretJson<ApprovalFile>(approvalPath(home, contract, id));
  return f && f.contract === contract && f.warrant === id
    ? {
        warrant: f.warrant,
        scopeHash: fromHex(f.scopeHash),
        authority: f.authority,
        key: fromHex(f.key),
        x25519: fromHex(f.x25519),
        epoch: f.epoch,
        generation: f.generation,
        ...(typeof f.noticeAt === "number" ? { noticeAt: f.noticeAt } : {}),
      }
    : null;
}

interface ExtensionVoteFile {
  contract: string;
  warrant: number;
  newNoticeAt: number;
  at: string;
}

const extensionVotePath = (home: string, contract: string, id: number) => join(dir(home, contract), `extension-warrant${id}.json`);

/**
 * Records, before the vote, the notice date this computer votes for in an extension of warrant `id` (the latest one
 * when it votes more than once): the trail is not published before it, whatever the RPC shows (verification of Dec 20, R2).
 */
export function saveExtensionVote(home: string, contract: string, id: number, newNoticeAt: number): void {
  const before = loadExtensionVote(home, contract, id);
  writeSecretJson(extensionVotePath(home, contract, id), { contract, warrant: id, newNoticeAt: Math.max(before ?? 0, newNoticeAt), at: new Date().toISOString() } satisfies ExtensionVoteFile);
}

export function loadExtensionVote(home: string, contract: string, id: number): number | null {
  const f = readSecretJson<ExtensionVoteFile>(extensionVotePath(home, contract, id));
  return f && f.contract === contract && f.warrant === id && typeof f.newNoticeAt === "number" ? f.newNoticeAt : null;
}

interface PopNoncesFile {
  contract: string;
  epoch: number;
  /** The session the nonces were drawn for (they may land in a later one if a restart came first). */
  session: number;
  index: number;
  /** The secret nonces, erased (in the same write) once they answered. */
  d?: string;
  e?: string;
  /** The commitment D = d*H, E = e*H (public; files from before this field derive it from d, e). */
  D?: string;
  E?: string;
  answered?: { session: number; set: { guardian: number; D: string; E: string }[]; s: string };
}

/** The one response a nonce pair gave: the session, the signer set (index, D, E of both) and s. */
export interface PopAnswer {
  session: number;
  set: { guardian: number; D: Uint8Array; E: Uint8Array }[];
  s: bigint;
}

export interface StoredPopNonces {
  session: number;
  /** Once the pair answered, d and e are 0 and `used` is set: only D and E are left. */
  nonces: PopNonces;
  answered: PopAnswer | null;
}

const popPath = (home: string, contract: string, epoch: number) => join(dir(home, contract), `pop-epoch${epoch}.json`);

const toNonces = (d: bigint, e: bigint): PopNonces => ({ d, e, D: mul(d, H), E: mul(e, H), used: false });

export function loadPopNonces(home: string, contract: string, epoch: number): StoredPopNonces | null {
  const f = readSecretJson<PopNoncesFile>(popPath(home, contract, epoch));
  if (!f) return null;
  const answered = f.answered ? { session: f.answered.session, set: f.answered.set.map((x) => ({ guardian: x.guardian, D: fromHex(x.D), E: fromHex(x.E) })), s: bytesToBigInt(fromHex(f.answered.s)) } : null;
  if (f.d !== undefined && f.e !== undefined && !answered) return { session: f.session, nonces: toNonces(bytesToBigInt(fromHex(f.d)), bytesToBigInt(fromHex(f.e))), answered: null };
  if (f.D === undefined || f.E === undefined) return null;
  return { session: f.session, nonces: { d: 0n, e: 0n, D: pointFromBytes(fromHex(f.D)), E: pointFromBytes(fromHex(f.E)), used: true }, answered };
}

/**
 * Before a response goes out: writes it down with the session and signer set
 * it answers, and erases d and e, in one atomic write. The pair never answers
 * another challenge (two answers with one pair give the share away); the same
 * response may go out again for the same session and set.
 */
export function markPopAnswered(home: string, contract: string, epoch: number, a: PopAnswer): void {
  const p = popPath(home, contract, epoch);
  const f = readSecretJson<PopNoncesFile>(p);
  if (!f || f.d === undefined || f.e === undefined) throw new Error(`no unused proof-of-possession nonces for epoch ${epoch}`);
  const n = toNonces(bytesToBigInt(fromHex(f.d)), bytesToBigInt(fromHex(f.e)));
  writeSecretJson(p, {
    contract: f.contract,
    epoch: f.epoch,
    session: f.session,
    index: f.index,
    D: toHex(pointToBytes(n.D)),
    E: toHex(pointToBytes(n.E)),
    answered: { session: a.session, set: a.set.map((x) => ({ guardian: x.guardian, D: toHex(x.D), E: toHex(x.E) })), s: scalarHex(a.s) },
  } satisfies PopNoncesFile);
}

/**
 * The nonces to commit with in `session`: the stored ones when they were
 * drawn for this session and have not answered (a commitment that may not
 * have landed), otherwise new ones from nonce_generate of RFC 9591, section
 * 4.1 (the share mixed with fresh randomness), saved before use. Nonces drawn
 * for an earlier session are never offered again: the contract refuses a
 * nonce point it has seen, and a nonce pair answers at most one challenge.
 */
export function popNoncesFor(home: string, contract: string, epoch: number, session: number, index: number, share: bigint, random?: ByteSource): PopNonces {
  const have = loadPopNonces(home, contract, epoch);
  if (have && have.session === session && !have.answered) return have.nonces;
  const { d, e } = random ? popNonces(share, random) : popNonces(share);
  const n = toNonces(d, e);
  writeSecretJson(popPath(home, contract, epoch), { contract, epoch, session, index, d: scalarHex(d), e: scalarHex(e), D: toHex(pointToBytes(n.D)), E: toHex(pointToBytes(n.E)) } satisfies PopNoncesFile);
  return n;
}

export function deletePopNonces(home: string, contract: string, epoch: number): void {
  removeFile(popPath(home, contract, epoch));
}
