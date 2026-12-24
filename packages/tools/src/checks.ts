/**
 * The independent verifier: pure checks over a snapshot (snapshot.ts). Every
 * cryptographic fact is recomputed here from public data; nothing is taken
 * from the contract's own verdicts except to compare with them.
 *
 *   setupChecks     the DKG proofs of knowledge, K = sum of A_j0, every K_i,
 *                   the shares revealed in answer to complaints (none may
 *                   leave k to one guardian), every redistribution of the
 *                   shares (b0_j == K_j of the generation before, K'_i
 *                   recomputed from the dealings, K unchanged), and the
 *                   registry key equal to the contract's group key
 *   warrantChecks   votes, deliveries, the state by the ledger clock, the
 *                   revealed scope against scope_hash and the chain, every
 *                   published bundle against its commitment, every delivery
 *                   proof, and the violations recomputed and compared
 *   evidenceChecks  an evidence package: the opening against C_transfer on
 *                   chain, and its binding to deliveries committed under an
 *                   approved warrant
 */

import { NOT_PLAIN_WASM, TESTNET, tokenProblem, tokenProblemText } from "@warrant/chain";
import type { Profile, TokenPins, WarrantState } from "@warrant/chain";
import { sha256 } from "@noble/hashes/sha2";
import {
  H,
  bundleHash,
  bytesToBigInt,
  deliveryCtx,
  deliveryProofFromBytes,
  dkgCtx,
  groupKey,
  instanceCtx,
  modN,
  mul,
  networkId,
  pointFromBytes,
  pointToBytes,
  proofFromBytes,
  publishedOrderMatches,
  reshareVerification,
  scopeHash,
  toHex,
  verificationKey,
  verifyDealing,
  verifyDelivery,
  verifyShare,
  type Point,
  type PublicDealing,
} from "@warrant/core";
import { commit } from "@warrant/confidential-token-sdk";

import {
  deliveryItemOf,
  eventKey,
  scopeItemOf,
  unhex,
  type DeliveryItemJson,
  type DkgEpochJson,
  type EventRefJson,
  type Snapshot,
  type TransferJson,
  type WarrantJson,
  type WarrantRecordJson,
} from "./snapshot.js";

/**
 * ok: checked and holds. fail: the records are inconsistent (the chain data,
 * the contract or a file disagrees with the recomputation). warn: misbehaviour
 * that the records show correctly (a violation, a LATE trail, a drift to look
 * at). unchecked: a fact the verifier had to check and could not (data it
 * could not read): never counted as a success, the run is incomplete. info:
 * context.
 */
export type Verdict = "ok" | "fail" | "warn" | "unchecked" | "info";

export interface CheckLine {
  verdict: Verdict;
  text: string;
  /** A transaction or contract the line is about (printed as an explorer link). */
  tx?: string;
}

const ok = (text: string, tx?: string): CheckLine => ({ verdict: "ok", text, ...(tx ? { tx } : {}) });
const fail = (text: string, tx?: string): CheckLine => ({ verdict: "fail", text, ...(tx ? { tx } : {}) });
const warn = (text: string, tx?: string): CheckLine => ({ verdict: "warn", text, ...(tx ? { tx } : {}) });
const info = (text: string, tx?: string): CheckLine => ({ verdict: "info", text, ...(tx ? { tx } : {}) });
const unchecked = (text: string, tx?: string): CheckLine => ({ verdict: "unchecked", text, ...(tx ? { tx } : {}) });

export const short = (h: string): string => (h.length > 16 ? `${h.slice(0, 8)}...${h.slice(-6)}` : h);
export const eventName = (s: Snapshot, e: EventRefJson): string => {
  const t = s.transfers.find((x) => eventKey(x.event) === eventKey(e));
  return t?.label ?? `event ${short(e.txHash)}#${e.eventIndex}`;
};
export const isoTime = (t: number): string => new Date(t * 1000).toISOString().replace(".000Z", "Z");

const instanceBytes = (s: Snapshot) => instanceCtx(networkId(TESTNET.passphrase), s.contract);

/**
 * A point or a delivery proof from bytes a guardian chose (a published item): null when they do not decode (a
 * coordinate past the field, not on the curve, cut short). The contract stores published items without decoding
 * them, so such an item is a failed proof (BadProof), never an exception that stops the run (audit K4).
 */
function tryPoint(b: Uint8Array): Point | null {
  try {
    return pointFromBytes(b);
  } catch {
    return null;
  }
}
function tryDelivery(index: number, it: { u: Uint8Array; v: Uint8Array; proof: Uint8Array }): Parameters<typeof verifyDelivery>[0] | null {
  try {
    return { index, U: pointFromBytes(it.u), V: pointFromBytes(it.v), proof: deliveryProofFromBytes(it.proof) };
  } catch {
    return null;
  }
}

/** The dealings that make the key of `epoch`: every dealer not disqualified (at least two), or null if one is missing. */
export function publicDealings(s: Snapshot, epoch: number): PublicDealing[] | null {
  const d = s.dkg.find((x) => x.epoch === epoch);
  if (!d) return null;
  const out = d.disqualified ?? [];
  const qual = [1, 2, 3].filter((j) => !out.includes(j));
  const used = d.dealings.filter((x) => qual.includes(x.dealer));
  if (qual.length < 2 || used.length !== qual.length) return null;
  return used.map((x) => ({ dealer: x.dealer, commitments: [pointFromBytes(unhex(x.a0)), pointFromBytes(unhex(x.a1))], pok: proofFromBytes(unhex(x.pok)) }));
}

/**
 * K_i of guardian `index` for key epoch `epoch` and generation of shares
 * `generation`, recomputed from public data: the DKG dealings for
 * generation 1, then each redistribution's dealings (b0_j must be K_j of the
 * generation before) for the later ones.
 */
export function verificationKeyOf(s: Snapshot, epoch: number, index: number, generation = 1): Point | null {
  if (generation <= 1) {
    const d = publicDealings(s, epoch);
    return d ? verificationKey(index, d) : null;
  }
  return recomputedGeneration(s, epoch, generation)?.[index - 1] ?? null;
}

/** K'_1..K'_3 of generation `g` (at least 2) from the dealings of the redistribution that made it, or null. */
export function recomputedGeneration(s: Snapshot, epoch: number, g: number): Point[] | null {
  const gen = s.generations?.find((x) => x.generation === g);
  const r = gen?.reshare != null ? s.reshares?.find((x) => x.id === gen.reshare) : undefined;
  const dealings = publicDealings(s, epoch);
  if (!gen || !r || !dealings || gen.dealers.length < 2) return null;
  const before = [1, 2, 3].map((i) => verificationKeyOf(s, epoch, i, g - 1));
  const used = gen.dealers.map((j) => r.dealings.find((d) => d.dealer === j));
  if (used.some((d) => d === undefined) || before.some((p) => p === null)) return null;
  if (used.some((d) => !pointFromBytes(unhex(d!.b0)).equals(before[d!.dealer - 1]!))) return null;
  try {
    return reshareVerification(groupKey(dealings), used.map((d) => ({ dealer: d!.dealer, b0: pointFromBytes(unhex(d!.b0)), b1: pointFromBytes(unhex(d!.b1)) })));
  } catch {
    return null;
  }
}

/** The lines on the generations of shares: every redistribution, its b0 checks and its K'_i; K the same throughout. */
function generationChecks(s: Snapshot, epoch: number, K: Point): CheckLine[] {
  const gens = s.generations ?? [];
  if (gens.length <= 1) return [];
  const out: CheckLine[] = [];
  const hexOf = (p: Point) => Buffer.from(pointToBytes(p)).toString("hex");
  for (const gen of gens.slice(1)) {
    const g = gen.generation;
    const r = s.reshares?.find((x) => x.id === gen.reshare);
    const tx = s.events.find((e) => e.name === "reshare_completed" && e.topics[0] === gen.reshare)?.txHash;
    if (!r || r.phase !== "Completed") {
      out.push(fail(`generation ${g}: the redistribution that made it (${gen.reshare ?? "none"}) is not a completed one`, tx));
      continue;
    }
    const prev = gens.find((x) => x.generation === g - 1);
    const left = (prev?.guardians ?? []).filter((o) => !gen.guardians.some((n) => n.address === o.address));
    const joined = gen.guardians.filter((n) => !(prev?.guardians ?? []).some((o) => o.address === n.address));
    out.push(
      info(
        `generation ${g}: redistribution ${r.id} approved by guardians [${r.approvals.join(",")}], dealt by [${gen.dealers.join(",")}], confirmed by all three new guardians${
          left.length === 0 ? " (the same guardians: a refresh of the shares)" : `: ${left.map((x) => short(x.address)).join(", ")} left, ${joined.map((x) => short(x.address)).join(", ")} joined`
        }`,
        tx,
      ),
    );
    for (const j of gen.dealers) {
      const d = r.dealings.find((x) => x.dealer === j);
      const Kj = verificationKeyOf(s, epoch, j, g - 1);
      const good = d !== undefined && Kj !== null && pointFromBytes(unhex(d.b0)).equals(Kj);
      out.push(
        good
          ? ok(`generation ${g}: dealer ${j} dealt b0 = K_${j} of generation ${g - 1}: it redistributed its own share, not a value of its choosing`)
          : fail(`generation ${g}: dealer ${j}'s b0 is not K_${j} of generation ${g - 1}`),
      );
    }
    const Kp = recomputedGeneration(s, epoch, g);
    for (let i = 1; i <= 3; i += 1) {
      const mine = Kp?.[i - 1];
      out.push(
        mine && hexOf(mine) === gen.verification[i - 1]
          ? ok(`generation ${g}: K'_${i} = K + ${i}·sum(lambda_j b1_j) recomputed from the dealings equals the contract's`)
          : fail(`generation ${g}: K'_${i} recomputed from the dealings differs from the contract's`),
      );
    }
  }
  const last = gens[gens.length - 1]!;
  const gk = s.groupKey!;
  out.push(
    last.verification.every((v, k) => v === gk.verification[k])
      ? ok(`group_key() reports the K_i of generation ${last.generation}, the current one`)
      : fail(`group_key() does not report the K_i of the current generation ${last.generation}`),
  );
  const completed = s.events.filter((e) => e.name === "reshare_completed").map((e) => e.ledger);
  if (completed.length === 0) {
    // No event to date the redistributions (an RPC that left them out, or older than its window): Math.min() of
    // nothing is Infinity, which made "not written again" an ok with nothing behind it (audit of Dec 18, F15).
    out.push(hexOf(K) === gk.key ? ok(`guardians replaced, same key: ${gens.length - 1} redistribution(s) kept K = ${short(gk.key)}`) : fail(`the key changed across the generations of shares`));
    out.push(unchecked("that the registry was not written again after the redistributions is NOT checked: no reshare_completed event in this snapshot to date them"));
    return out;
  }
  const firstReshare = Math.min(...completed);
  const keyWrittenAfter = s.events.some((e) => e.name === "key_set" && e.ledger >= firstReshare);
  out.push(
    hexOf(K) === gk.key && !keyWrittenAfter
      ? ok(`guardians replaced, same key: ${gens.length - 1} redistribution(s) kept K = ${short(gk.key)}, and the registry was not written again`)
      : fail(`the key changed across the generations of shares`),
  );
  return out;
}

// ---------------------------------------------------------------- setup

/** A share revealed in answer to a complaint: bytes when read from the chain, hex in a snapshot file. */
function revealedScalar(share: Uint8Array | string | null | undefined): bigint | null {
  if (share === null || share === undefined) return null;
  return bytesToBigInt(typeof share === "string" ? unhex(share) : share);
}

/**
 * The guardians that could compute k alone in a DKG epoch. A share revealed
 * in answer to a complaint is public, and guardian m holds its own polynomial
 * and f_j(m) from every dealer j: a revealed f_j(i) with i != m is a second
 * point of the line f_j, so m learns a_j0. When that holds for every dealer
 * in the key other than m, m holds k. The contract refuses such a key
 * (`one_guardian_holds_k` in contracts/warrant/src/dkg.rs); earlier builds made it.
 */
export function loneKeyHolders(d: Pick<DkgEpochJson, "complaints" | "disqualified">): number[] {
  const qual = [1, 2, 3].filter((j) => !(d.disqualified ?? []).includes(j));
  return [1, 2, 3].filter((m) => qual.filter((j) => j !== m).every((j) => d.complaints.some((c) => c.against === j && c.by !== m && c.outcome === "ShareRevealed")));
}

/**
 * The shares revealed in the key's epoch: each against its dealer's
 * commitments, the share of a disqualified guardian made public by them, and
 * whether they leave k to one guardian.
 */
/** `verification`: the K_i of the DKG's generation (generation 1), which the revealed shares belong to. */
function revealedShareChecks(d: DkgEpochJson, verification: readonly string[]): CheckLine[] {
  const revealed = d.complaints.filter((c) => c.outcome === "ShareRevealed");
  if (revealed.length === 0) return [];
  const out: CheckLine[] = [];
  const value = new Map<string, bigint>();
  for (const c of revealed) {
    const x = d.dealings.find((y) => y.dealer === c.against);
    const s = revealedScalar(c.share as Uint8Array | string | null);
    const pub = x ? { dealer: x.dealer, commitments: [pointFromBytes(unhex(x.a0)), pointFromBytes(unhex(x.a1))], pok: proofFromBytes(unhex(x.pok)) } : null;
    if (s === null || !pub || !verifyShare(pub, c.by, s)) out.push(fail(`complaint of guardian ${c.by} against dealer ${c.against}: decided ShareRevealed, but the revealed share does not match the dealer's commitments`));
    else value.set(`${c.by}/${c.against}`, s);
  }
  const qual = [1, 2, 3].filter((j) => !(d.disqualified ?? []).includes(j));
  for (const g of d.disqualified ?? []) {
    const parts = qual.map((j) => value.get(`${g}/${j}`));
    if (parts.some((p) => p === undefined)) continue;
    const kg = parts.reduce<bigint>((acc, p) => modN(acc + p!), 0n);
    const same = toHex(pointToBytes(mul(kg, H))) === verification[g - 1];
    out.push(
      fail(
        `the share k_${g} of disqualified guardian ${g} is public: every dealer in the key revealed f_j(${g}) on chain, and k_${g}·H ${same ? "equals" : "does NOT equal"} K_${g}; any one other guardian adds its own share and computes k`,
      ),
    );
  }
  const lone = loneKeyHolders(d);
  const list = revealed.map((c) => `${c.by} against ${c.against}`).join(", ");
  out.push(
    lone.length > 0
      ? fail(`the key of epoch ${d.epoch} is not 2-of-3: guardian(s) [${lone.join(",")}] can compute k alone from their own share and the shares revealed on chain (complaints ${list})`)
      : ok(`no guardian can compute k alone from the shares revealed on chain in answer to complaints (${list})`),
  );
  return out;
}

/**
 * A build of deployments/warrant-wasm.json, as setupChecks compares the instance's code with it. A bare SHA-256
 * is a current instance build with no name (tests). `role` "gate" or "bench": not a build for an instance (a
 * failure); `supersededBy`: an instance build replaced by a later one with security fixes (a warning naming
 * what it lacks). Only a current instance build is an ok.
 */
export interface PinnedBuild {
  sha256: string;
  name?: string;
  commit?: string;
  role?: "instance" | "gate" | "bench";
  supersededBy?: string;
  lacks?: string;
}
export type Pinned = string | PinnedBuild;

/**
 * Of a superseded build, the current build (the end of its chain of supersededBy, verification of Dec 20 round 2,
 * R3) and what it lacks: what each build of the chain before the current one lacks, in order.
 */
export function supersededText(pin: { name?: string; supersededBy?: string; lacks?: string }, pins: readonly { name?: string; supersededBy?: string; lacks?: string }[]): string {
  const lacks: string[] = [];
  let cur = pin;
  const seen = new Set<string>();
  while (cur.supersededBy && !seen.has(cur.supersededBy)) {
    seen.add(cur.supersededBy);
    lacks.push(cur.lacks ?? `the security fixes of ${cur.supersededBy}`);
    const next = pins.find((p) => p.name === cur.supersededBy);
    if (!next) {
      cur = { name: cur.supersededBy };
      break;
    }
    cur = next;
  }
  return `superseded (the current build is ${cur.name}): it lacks ${lacks.join("; and ")}`;
}

/** The line on the code the instance runs, `w`, given the pinned builds. */
function codeLine(w: string, pins: readonly PinnedBuild[], file: string): CheckLine {
  const pin = pins.find((p) => p.sha256 === w);
  if (!pin) return fail(`the instance runs wasm ${short(w)}${file}, which is not a pinned build of deployments/warrant-wasm.json: its code is not this repository's`);
  const which = pin.name ? ` (${pin.name}${pin.commit ? `, built from commit ${pin.commit.slice(0, 7)} of this repository` : ""})` : " (built from a commit of this repository)";
  if (pin.role === "gate" || pin.role === "bench")
    return fail(`the instance runs wasm ${short(w)}${file}, the pinned build ${pin.name ?? short(w)}, which is ${pin.role === "gate" ? "the gate skeleton" : "a cost bench"} and not a build for a Warrant instance: it does not hold the protocol's checks`);
  if (pin.supersededBy)
    return warn(`the instance runs wasm ${short(w)}${file}, the pinned build ${pin.name ?? short(w)}, ${supersededText(pin, pins)}`);
  if (file) return warn(`the instance runs wasm ${short(w)}${file}, a pinned build of deployments/warrant-wasm.json${which}: no ledger entry was read, so the code it runs now is not checked`);
  return ok(`the instance runs wasm ${short(w)}, a pinned build of deployments/warrant-wasm.json${which}`);
}

/**
 * `pinned`: the Warrant builds pinned in deployments/warrant-wasm.json; when given, the instance must run a current one.
 * An empty list (no pins found: not a checkout of the repository) leaves the code unchecked, a SKIP line, never an ok.
 * Leaving it out entirely is for the unit tests of the other checks: every tool passes the list.
 */
/**
 * Whether the snapshot's token is the confidential token the contract's transfers come from (verification of
 * Dec 20, N1): its wiring, as read with the snapshot, judged by chain/token-rules.ts against `pins` (tokenPins of a
 * checkout, or the copy built into the page), the rules of the guardians' review. Null when no token was named
 * (the R_e lines then say so). A token not read, or no pins to compare it with, is a SKIP, never an ok.
 */
export function tokenVerdict(s: Snapshot, pins: TokenPins | undefined): { verdict: "ok" | "fail" | "unchecked"; text: string } | null {
  if (!s.token) return null;
  const t = short(s.token);
  if (s.tokenWiringError !== undefined) return { verdict: "unchecked", text: `the token ${t} could not be read on the network (${s.tokenWiringError}), so that it is the instance's confidential token is NOT checked` };
  if (!s.tokenWiring) return { verdict: "unchecked", text: `this snapshot has no reading of the token ${t} (taken before Dec 20, 2026, or by a reader that does not read it), so that it is the instance's confidential token is NOT checked` };
  if (!pins || pins.tokenWasm.length === 0 || pins.verifierWasm.length === 0 || Object.keys(pins.verificationKeys).length === 0 || pins.verifiers.length === 0)
    return { verdict: "unchecked", text: `the token ${t} was compared with no pin (wasm/SHA256SUMS, the SDK's verification keys and deployments/confidential-token.json are not here: run from a checkout of the repository)` };
  const problem = tokenProblem(s.tokenWiring, s.registry, pins);
  if (problem) return { verdict: "fail", text: tokenProblemText(problem, s.token, s.registry).en };
  const at = s.tokenWiringLedger !== undefined ? ` (read at ledger ${s.tokenWiringLedger}; none of it can change)` : "";
  return {
    verdict: "ok",
    text: `token ${t}: the pinned code of OpenZeppelin's confidential token, wired to this contract's registry ${short(s.registry)} and to a pinned verifier (deployments/confidential-token.json) with the SDK's verification keys, no admin and no account in any role${at}`,
  };
}

const lineOf = (v: { verdict: "ok" | "fail" | "unchecked"; text: string }, tx?: string): CheckLine => ({ verdict: v.verdict, text: v.text, ...(tx ? { tx } : {}) });

/** `token`: the pins the snapshot's token is judged with (tokenVerdict); left out, a named token is a SKIP. */
export function setupChecks(s: Snapshot, pinned?: readonly Pinned[], token?: TokenPins): CheckLine[] {
  const out: CheckLine[] = [];
  const addrs = new Set(s.guardians.map((g) => g.address));
  out.push(
    s.guardians.length === 3 && addrs.size === 3
      ? ok(`3 distinct guardians: ${s.guardians.map((g) => `${g.index} ${short(g.address)}${g.label ? ` (${g.label})` : ""}`).join(", ")}`)
      : fail(`expected 3 distinct guardians, found ${s.guardians.length}`),
  );
  for (const g of s.guardians.filter((x) => x.suspended)) out.push(warn(`guardian ${g.index} is suspended (violation in warrant ${g.suspendedIn ?? "?"})`));
  // The instance file names the guardians with labels: each must be the chain's guardian at that index (a label is shown only then).
  // During a redistribution, update-guardians writes its new guardians and keeps the current ones in previousGuardians
  // (verification of Dec 20 round 2, R1): the file is then checked against both, as the guardian command takes it.
  const listsSet = (list: readonly { index: number; address: string; x25519: string }[] | undefined, set: readonly { address: string; x25519: string }[]) =>
    !!list && list.length === set.length && set.every((g, k) => list.some((n) => n.index === k + 1 && n.address === g.address && n.x25519 === g.x25519));
  const chainSet = [...s.guardians].sort((a, b) => a.index - b.index);
  const previous = s.named?.previousGuardians;
  const live = s.reshares?.find((r) => r.phase === "Voting" || r.phase === "Dealing");
  const latest = s.reshares?.reduce<(typeof s.reshares)[number] | undefined>((a, r) => (!a || r.id > a.id ? r : a), undefined);
  let compared = s.named?.guardians ?? [];
  if (previous && !listsSet(compared, chainSet)) {
    if (live && listsSet(compared, live.newGuardians)) {
      if (listsSet(previous, chainSet)) {
        out.push(info(`the instance file names the new guardians of redistribution ${live.id} (${live.phase}), and the chain's current guardians in previousGuardians: both match; until it completes, the labels shown are those of previousGuardians`));
        compared = [];
      } else compared = previous;
    } else if (!live && latest?.phase === "Cancelled" && listsSet(compared, latest.newGuardians) && listsSet(previous, chainSet)) {
      out.push(warn(`the instance file still names the new guardians of redistribution ${latest.id}, which was cancelled; its previousGuardians are the chain's current guardians: the operator runs npm run operator -- update-guardians and publishes the file`));
      compared = [];
    }
  }
  const unmatched = previous && listsSet(previous, chainSet) ? "; its previousGuardians are the chain's guardians, but no redistribution to the guardians it names is in progress" : "";
  for (const n of compared) {
    const g = s.guardians.find((x) => x.index === n.index);
    const pending = s.reshares?.find((r) => (r.phase === "Voting" || r.phase === "Dealing") && r.newGuardians[n.index - 1]?.address === n.address);
    const pendingKey = pending?.newGuardians[n.index - 1]?.x25519;
    if (!g) out.push(fail(`the instance file names guardian ${n.index} as ${short(n.address)}, but the chain has no guardian ${n.index}`));
    else if (g.address !== n.address && pending && pendingKey !== n.x25519)
      out.push(fail(`the instance file names guardian ${n.index} as ${short(n.address)}, the new guardian of redistribution ${pending.id}, with X25519 key ${short(n.x25519)}, but the redistribution has ${short(pendingKey ?? "")} (no label is shown for it)`));
    else if (g.address !== n.address && pending)
      out.push(
        warn(`the instance file names guardian ${n.index} as ${short(n.address)}, the new guardian of redistribution ${pending.id} (${pending.phase}); until it completes, the chain's guardian ${n.index} is ${short(g.address)}, shown with no label`),
      );
    else if (g.address !== n.address) out.push(fail(`the instance file names guardian ${n.index} as ${short(n.address)}, but the chain's guardian ${n.index} is ${short(g.address)}: the file does not describe this instance${unmatched} (no label is shown for it)`));
    else if (g.x25519 !== n.x25519) out.push(fail(`the instance file names guardian ${n.index} with X25519 key ${short(n.x25519)}, but the chain has ${short(g.x25519)} for ${short(g.address)} (no label is shown for it)`));
  }
  const tv = tokenVerdict(s, token);
  if (tv) out.push(lineOf(tv));
  // The instance file only names the registry and the auditor id; the contract's config() is what the token and the key use.
  if (s.named?.registry !== undefined && (s.named.registry !== s.registry || s.named.auditorId !== s.auditorId)) {
    out.push(
      fail(
        `the instance file names registry ${short(s.named.registry)} and auditor id ${s.named.auditorId}, but the contract's config() is registry ${short(s.registry)}, auditor id ${s.auditorId}: the file does not describe this instance (the registry key below is read where the contract points)`,
      ),
    );
  }
  if (s.executable !== undefined) {
    // Only a plain Wasm hash pins the code (the Stellar security notice on CAP-85 cited in docs/THREAT_MODEL.md).
    out.push(fail(`the instance's executable ${NOT_PLAIN_WASM}: it is ${s.executable}`));
  } else if (pinned && pinned.length === 0) {
    out.push(unchecked("the code the instance runs was not compared with any pinned build: no deployments/warrant-wasm.json here (run npm run verify from a checkout of the repository)"));
  } else if (pinned) {
    const w = s.wasmSha256;
    const file = s.wasmFrom === "instance-file" ? " (from the instance file, not read from the ledger)" : "";
    const pins = pinned.map((p) => (typeof p === "string" ? { sha256: p } : p));
    out.push(w === undefined ? fail("the wasm the instance runs could not be read") : codeLine(w, pins, file));
  }

  const gk = s.groupKey;
  if (!gk) {
    const cur = s.dkg.find((d) => d.epoch === s.epoch);
    out.push(fail(`no group key yet: DKG epoch ${s.epoch} is ${cur?.phase ?? "unknown"} (round 1 [${cur?.posted.join(",") ?? ""}], round 2 [${cur?.shared.join(",") ?? ""}], confirmed [${cur?.confirmed.join(",") ?? ""}])`));
    return out;
  }
  const epoch = s.dkg.find((d) => d.epoch === gk.epoch);
  out.push(epoch?.phase === "Confirmed" ? ok(`DKG epoch ${gk.epoch} confirmed by guardians [${epoch.confirmed.join(",")}]`) : fail(`DKG epoch ${gk.epoch} is not confirmed`));
  for (const d of s.dkg.filter((x) => x.phase === "Failed")) {
    const qualified = [1, 2, 3].filter((j) => !(d.disqualified ?? []).includes(j)).length;
    const lone = qualified >= 2 ? loneKeyHolders(d) : [];
    const why = lone.length > 0 ? `: the shares revealed on chain would have let guardian(s) [${lone.join(",")}] compute k alone` : "";
    out.push(info(`DKG epoch ${d.epoch} failed (complaints ${d.complaints.map((c) => `${c.by} against ${c.against}`).join(", ")})${why} and was restarted`));
  }

  const dealings = publicDealings(s, gk.epoch);
  if (!dealings) {
    out.push(fail(`the dealings of epoch ${gk.epoch} (every dealer not disqualified) are not all readable`));
    return out;
  }
  const params = { n: 3, t: 2, ctx: dkgCtx(instanceBytes(s), gk.epoch) };
  for (const d of dealings) {
    const tx = s.events.find((e) => e.name === "dkg_round1" && e.topics[0] === gk.epoch && e.topics[1] === d.dealer)?.txHash;
    out.push(
      verifyDealing(d, params)
        ? ok(`dealer ${d.dealer}: proof of knowledge of a_${d.dealer}0 verifies here (the contract also checked it in post_dkg)`, tx)
        : fail(`dealer ${d.dealer}: proof of knowledge does NOT verify`, tx),
    );
  }
  for (const j of epoch?.disqualified ?? []) out.push(info(`dealer ${j} left the key of epoch ${gk.epoch} (a complaint decided against it, or silent past the DKG deadline): K and every K_i are sums over the other dealers`));
  const K = groupKey(dealings);
  const Khex = Buffer.from(pointToBytes(K)).toString("hex");
  const sum = dealings.map((d) => `A_${d.dealer}0`).join(" + ");
  out.push(Khex === gk.key ? ok(`group key K = ${sum} = ${short(gk.key)}, equal to the contract's group_key()`) : fail(`sum of A_j0 ${short(Khex)} differs from the contract's group key ${short(gk.key)}`));
  // K_i of generation 1 (the DKG's); after a redistribution group_key() reports the current generation's.
  const first = (s.generations?.length ?? 0) > 1 ? s.generations![0]!.verification : gk.verification;
  for (let i = 1; i <= 3; i += 1) {
    const Ki = Buffer.from(pointToBytes(verificationKey(i, dealings))).toString("hex");
    out.push(Ki === first[i - 1] ? ok(`K_${i} recomputed from the commitments equals the contract's`) : fail(`K_${i} differs from the contract's`));
  }
  if (epoch) out.push(...revealedShareChecks(epoch, first));
  out.push(...generationChecks(s, gk.epoch, K));
  const keyTx = s.events.filter((e) => e.name === "key_set").pop()?.txHash;
  const from = s.registryFrom === "config" ? "; registry and auditor id read from the contract's config()" : " (registry and auditor id as this snapshot recorded them, before verify compared them with the contract's config())";
  if (s.registryKey === null) out.push(fail(`registry ${short(s.registry)} has no key for auditor id ${s.auditorId}`));
  else if (s.registryKey === gk.key) out.push(ok(`registry get_key(${s.auditorId}) == K: every new transfer under auditor id ${s.auditorId} is encrypted to the quorum${from}`, keyTx));
  else out.push(fail(`registry get_key(${s.auditorId}) = ${short(s.registryKey)} is NOT the group key: the registry's manager rotated it after the DKG (drift)`, keyTx));
  out.push(info("Nobody ever held the whole key: not provable from outside. The protocol never needs the key, but public data cannot show it was never assembled."));
  return out;
}

// ---------------------------------------------------------------- warrants

/** The contract's `status(id).state` rule (INTERFACE.md section 4), recomputed. */
export function computeState(w: WarrantRecordJson, profile: Profile, now: number): WarrantState {
  if (w.decision === "Rejected") return "Rejected";
  if (w.decision === "Pending") return now > w.expiresAt ? "Expired" : "Open";
  const unpublished = w.delivered.filter((g) => !w.published.includes(g));
  if (w.revealedAt !== null) return w.delivered.length > 0 && unpublished.length === 0 ? "Published" : "Revealed";
  if (profile.publicTrail && now > w.noticeAt + profile.grace) return "Late";
  return w.delivered.length >= 2 ? "Delivered" : "Approved";
}

export type ItemClass = "in-scope" | "OutOfScope" | "WrongPoint";

/** How the contract classifies a published item against the revealed scope. */
export function classifyItem(scope: { event: EventRefJson; rE: string }[], it: DeliveryItemJson): ItemClass {
  const s = scope.find((x) => eventKey(x.event) === eventKey(it.event));
  if (!s) return "OutOfScope";
  return s.rE === it.rE ? "in-scope" : "WrongPoint";
}

function eventTx(s: Snapshot, name: string, id: number, extra?: (data: Record<string, unknown>) => boolean): string | undefined {
  return s.events.find((e) => e.name === name && e.topics[0] === id && (!extra || extra((e.data ?? {}) as Record<string, unknown>)))?.txHash;
}

function transferOf(s: Snapshot, e: EventRefJson): TransferJson | undefined {
  return s.transfers.find((t) => eventKey(t.event) === eventKey(e));
}

/** Whose R_e is this? Names the transfer in the snapshot that carries it, if any. */
function pointOwner(s: Snapshot, rE: string): TransferJson | undefined {
  return s.transfers.find((t) => t.transfer.rE === rE);
}

/**
 * Whether an order was authorized: an approved warrant, or an extension of an
 * approved warrant (an extension follows its warrant: one applied while the
 * warrant was pending is authorized only if the warrant is approved).
 * `unapproved` names why not (rejected, expired), once that is final; null
 * while a pending warrant can still be approved.
 */
interface OrderApproval {
  approved: boolean;
  unapproved: string | null;
  /** How the authority publishes it: npm run authority -- publish <id> --record. */
  warrant: number;
  /** The instance file seals its order texts (it has the sealedDocuments map). */
  sealedFormat: boolean;
}

/**
 * One court order of a warrant (its legal basis, or an extension order) under
 * its commitment on chain. Before the notice date it must stay sealed: only
 * the commitment, and sealed copies for the guardians, are public; a text in
 * the clear by then tips off the target (a warning: misbehaviour the records
 * show), salted or under the plain SHA-256 of older runs. After it, the text
 * of an authorized order is published, and its text and salt must open the
 * commitment: still sealed by then is a warning, and so is an order with
 * neither a sealed copy nor a published text in an instance that seals its
 * texts. The text of a warrant never approved stays sealed, a normal state:
 * its commitment and the votes are public, its text would expose a person
 * with no authorized basis. A text published anyway is still checked. Runs
 * from before the texts were sealed kept them in the clear under their plain
 * SHA-256: once the notice date passed, compared, but only as context; with
 * no sealed copy, nothing is expected of them.
 */
function orderTextLine(what: string, commitment: string, o: { text?: string; salt?: string; sealedFor?: number[] }, noticeAt: number, now: number, a: OrderApproval): CheckLine | null {
  if (o.text !== undefined) {
    let matches = false;
    try {
      matches = o.salt !== undefined ? publishedOrderMatches(unhex(commitment), o.text, unhex(o.salt)) : toHex(sha256(new TextEncoder().encode(o.text))) === commitment;
    } catch {
      matches = false;
    }
    if (!matches) return fail(`${what}: the published text does NOT match the commitment on chain ${short(commitment)}`);
    if (now < noticeAt) return warn(`${what} is public before the notice date ${isoTime(noticeAt)}: the text tips off the target (it opens the commitment ${short(commitment)})`);
    if (o.salt === undefined) return info(`${what}: kept in the clear by an older run (before order texts were sealed); it matches its plain SHA-256 ${short(commitment)} on chain`);
    return ok(`${what}: the text published at the notice date, with its salt, opens the commitment made when the warrant was opened (${short(commitment)})`);
  }
  const sealed = (o.sealedFor?.length ?? 0) > 0;
  if (!a.approved && a.unapproved !== null && sealed) {
    return ok(`${what}: stays sealed, as it should: warrant ${a.warrant} was ${a.unapproved}; only its salted commitment ${short(commitment)} is public, and the authority keeps its own sealed copy to show it to whoever must check it`);
  }
  if (now < noticeAt) {
    return sealed
      ? info(`${what}: sealed until the notice date ${isoTime(noticeAt)}; only its salted commitment ${short(commitment)} is public, with one sealed copy for each of guardians ${o.sealedFor!.join(", ")}`)
      : info(`${what}: not public before the notice date ${isoTime(noticeAt)}; only its commitment ${short(commitment)} is on chain`);
  }
  if (!a.approved || (!sealed && !a.sealedFormat)) return null;
  const why = what === "legal basis" ? `warrant ${a.warrant} was approved and its notice date passed` : "the extension was applied and the notice date passed";
  return sealed
    ? warn(`${what}: ${why}, but the authority has not published the text (npm run authority -- publish ${a.warrant} --record); only its commitment ${short(commitment)} is public`)
    : warn(`${what}: ${why}, but the instance file has neither a sealed copy nor the published text (only its commitment ${short(commitment)} is public); the authority files and publishes it with npm run authority -- publish ${a.warrant} --record`);
}

/** `token`: the pins the snapshot's token is judged with (tokenVerdict); left out, a named token is a SKIP. */
export function warrantChecks(s: Snapshot, id: number, token?: TokenPins): CheckLine[] {
  const wj = s.warrants.find((x) => x.id === id);
  if (!wj) return [fail(`warrant ${id} does not exist in ${short(s.contract)} (there are ${s.warrants.length})`)];
  const w = wj.warrant;
  const out: CheckLine[] = [];
  const auth = s.authorities.find((a) => a.address === w.authority);
  out.push(info(`warrant ${id}: authority ${auth?.label ?? short(w.authority)}, legal basis commitment ${short(w.legalBasisHash)}, opened ${isoTime(w.openedAt)}, expires ${isoTime(w.expiresAt)}, notice ${isoTime(w.noticeAt)}`, eventTx(s, "warrant_opened", id)));
  out.push(auth ? ok(`authority registered with a proof of possession of its key ${short(auth.key)} (checked on chain at registration), state ${auth.state}`) : fail("the warrant's authority is not registered"));
  const approval: OrderApproval = {
    approved: w.decision === "Approved",
    unapproved: w.decision === "Rejected" ? "rejected" : w.decision === "Pending" && s.ledgerTime > w.expiresAt ? "never approved (it expired)" : null,
    warrant: id,
    sealedFormat: s.sealedOrders === true,
  };
  const legal = orderTextLine("legal basis", w.legalBasisHash, { ...(wj.legalText !== undefined ? { text: wj.legalText } : {}), ...(wj.legalSalt ? { salt: wj.legalSalt } : {}), ...(wj.legalSealedFor ? { sealedFor: wj.legalSealedFor } : {}) }, w.noticeAt, s.ledgerTime, approval);
  if (legal) out.push(legal);

  // State by the ledger clock.
  const st = computeState(w, s.profile, s.ledgerTime);
  const near = [-15, 15].some((d) => computeState(w, s.profile, s.ledgerTime + d) === wj.status.state);
  out.push(st === wj.status.state ? ok(`state ${st}, recomputed from the record and the ledger clock`) : near ? info(`state ${wj.status.state} (a ledger boundary: recomputed ${st} at the snapshot time)`) : fail(`contract says ${wj.status.state}, recomputed ${st}`));

  // Votes.
  const votesOk = w.approvals.every((g) => !w.rejections.includes(g));
  // A vote cast by a guardian suspended since then no longer counts toward a pending decision.
  const counted = (votes: number[]) => votes.filter((g) => !s.guardians.find((x) => x.index === g)?.suspended).length;
  const decided = w.decision === "Approved" ? w.approvals.length >= 2 : w.decision === "Rejected" ? w.rejections.length >= 2 : counted(w.approvals) < 2 && counted(w.rejections) < 2;
  out.push(
    votesOk && decided
      ? ok(`votes: approvals [${w.approvals.join(",")}], rejections [${w.rejections.join(",")}], decision ${w.decision} (2 of 3 needed)`, eventTx(s, "warrant_approved", id) ?? eventTx(s, "warrant_rejected", id))
      : fail(`votes inconsistent with the decision ${w.decision}: approvals [${w.approvals.join(",")}], rejections [${w.rejections.join(",")}]`),
  );

  // Deliveries.
  for (const d of wj.deliveries) {
    const okD = w.approvals.includes(d.guardian) && d.deliveredAt <= w.expiresAt;
    const tx = eventTx(s, "delivery_committed", id, (x) => Number(x.guardian) === d.guardian);
    out.push(okD ? ok(`guardian ${d.guardian} delivered (it approved; before expiry): commitment ${short(d.bundleHash)}, envelope ${unhex(d.envelope).length} bytes`, tx) : fail(`guardian ${d.guardian} delivered without approving or after expiry`, tx));
  }
  if (w.delivered.length !== wj.deliveries.length) out.push(fail(`delivered [${w.delivered.join(",")}] but ${wj.deliveries.length} delivery records readable`));

  for (const e of wj.extensions) {
    const inLimit = e.newNoticeAt <= w.originalNoticeAt + s.profile.maxExtension && (w.sunsetAt === null || e.newNoticeAt <= w.sunsetAt);
    out.push(inLimit ? ok(`notice extended from ${isoTime(e.previousNoticeAt)} to ${isoTime(e.newNoticeAt)} under order ${short(e.orderHash)}, approved by [${e.approvers.join(",")}], within the profile`) : fail(`extension to ${isoTime(e.newNoticeAt)} is beyond the profile's limit`));
    // An applied extension follows its warrant: published at the notice date if the warrant was approved, sealed for good if never.
    const order = orderTextLine(`extension order ${short(e.orderHash)}`, e.orderHash, { ...(e.orderText !== undefined ? { text: e.orderText } : {}), ...(e.orderSalt ? { salt: e.orderSalt } : {}), ...(e.orderSealedFor ? { sealedFor: e.orderSealedFor } : {}) }, w.noticeAt, s.ledgerTime, approval);
    if (order) out.push(order);
  }

  if (w.decision !== "Approved") return out;
  if (!s.profile.publicTrail) {
    out.push(info("profile without public trail: nothing is revealed on chain"));
    return out;
  }

  // Before the reveal.
  if (!wj.scope) {
    if (s.ledgerTime < w.noticeAt) out.push(info(`scope and bundles sealed until the notice date ${isoTime(w.noticeAt)}`));
    else if (st === "Late") {
      const unpublished = w.delivered.filter((g) => !w.published.includes(g));
      out.push(warn(`LATE: notice was ${isoTime(w.noticeAt)} (grace ${s.profile.grace} s); scope not revealed; unpublished deliveries of guardians ${unpublished.join(" and ")}`));
    } else out.push(info(`notice date passed at ${isoTime(w.noticeAt)}; within the grace period`));
    if (w.lateFlaggedAt !== null) out.push(info(`LATE recorded on chain at ${isoTime(w.lateFlaggedAt)}`, eventTx(s, "warrant_late", id)));
    return out;
  }

  // The revealed scope.
  const scope = wj.scope;
  const sh = Buffer.from(scopeHash(scope.items.map(scopeItemOf), unhex(scope.salt))).toString("hex");
  out.push(sh === w.scopeHash ? ok(`revealed scope (${scope.items.length} event(s)) hashes to the scope_hash committed when the warrant was opened`, eventTx(s, "scope_revealed", id)) : fail("revealed scope does NOT match scope_hash"));
  out.push(scope.revealedAt >= w.noticeAt ? ok(`revealed at ${isoTime(scope.revealedAt)}, not before the notice date`) : fail("revealed before the notice date"));
  if (w.lateFlaggedAt !== null) out.push(info(`it had been flagged LATE on chain at ${isoTime(w.lateFlaggedAt)}`, eventTx(s, "warrant_late", id)));
  for (const it of scope.items) {
    const t = transferOf(s, it.event);
    if (!t)
      out.push(
        unchecked(`${eventName(s, it.event)}: transfer not in this snapshot (older than the RPC window? npm run verify -- --archive <file> reads it from the token's event archive), R_e not checkable here: the scope's point was NOT compared with the transfer it names`),
      );
    else if (t.transfer.rE !== it.rE) out.push(fail(`${eventName(s, it.event)}: the scope's R_e is NOT the transfer's on chain (a false scope)`));
    else if (!s.token)
      out.push(
        unchecked(`${eventName(s, it.event)}: the scope's R_e is the R_e of that transaction's event, but no token was named (--contract without --token), so that it is a transfer of the instance's confidential token is NOT checked: run with --token C... or --instance <file>`),
      );
    else {
      // The R_e matches the event of the token the file or --token names; it counts only for a confirmed token (N1).
      const tv = tokenVerdict(s, token)!;
      out.push(tv.verdict === "ok" ? ok(`${eventName(s, it.event)}: the scope's R_e is the transfer's R_e on chain`) : lineOf({ verdict: tv.verdict, text: `${eventName(s, it.event)}: the scope's R_e is the R_e of that event, but ${tv.text}` }));
    }
  }

  // Published bundles.
  const A = auth ? pointFromBytes(unhex(auth.key)) : null;
  const recomputed: { guardian: number; kind: ItemClass; event: string; slot: number }[] = [];
  const proofs = new Map<string, boolean>();
  const badOnChain = new Set(wj.violations.filter((v) => v.kind === "BadProof").map((v) => `${v.guardian}/${v.slot}`));
  const inst = instanceBytes(s);
  let unread = 0;
  let incomplete = 0;
  for (const d of wj.deliveries) {
    const pub = wj.published.find((p) => p.guardian === d.guardian);
    if (!pub && w.published.includes(d.guardian)) {
      // The record says published: a bundle that was not read hides its items, their proofs and their violations.
      unread += 1;
      out.push(fail(`guardian ${d.guardian}: its bundle is published on chain, but its items could not be read (published(${id}, ${d.guardian}) returned none): its points and delivery proofs were NOT checked`));
      continue;
    }
    if (!pub) {
      out.push(st === "Revealed" ? warn(`guardian ${d.guardian}: bundle not published yet`) : info(`guardian ${d.guardian}: bundle not published`));
      continue;
    }
    const bh = Buffer.from(bundleHash(id, d.guardian, pub.items.map(deliveryItemOf))).toString("hex");
    out.push(bh === d.bundleHash ? ok(`guardian ${d.guardian}: published bundle (${pub.items.length} item(s)) matches the commitment made at delivery`, eventTx(s, "delivery_published", id, (x) => Number(x.guardian) === d.guardian)) : fail(`guardian ${d.guardian}: published bundle does NOT match its commitment`));
    // The contract checks each item it receives, not that every transfer of the scope is among them.
    const missing = scope.items.filter((x) => !pub.items.some((it) => eventKey(it.event) === eventKey(x.event) && classifyItem(scope.items, it) === "in-scope"));
    if (missing.length > 0) {
      incomplete += 1;
      out.push(warn(`guardian ${d.guardian}: its published delivery lacks ${missing.length} of the ${scope.items.length} transfers of the scope (${missing.map((x) => eventName(s, x.event)).join(", ")}); the contract records no violation for a missing one`));
    }
    const Ki = verificationKeyOf(s, w.epoch, d.guardian, w.generation ?? 1);
    pub.items.forEach((it, slot) => {
      const cls = classifyItem(scope.items, it);
      if (cls !== "in-scope") recomputed.push({ guardian: d.guardian, kind: cls, event: eventKey(it.event), slot });
      const item = deliveryItemOf(it);
      const del = tryDelivery(d.guardian, item);
      const rE = tryPoint(item.rE);
      const proofOk = Ki !== null && A !== null && del !== null && rE !== null && verifyDelivery(del, Ki, rE, A, deliveryCtx(inst, id, item.event, item.rE));
      proofs.set(`${d.guardian}/${slot}`, proofOk);
      const label = eventName(s, it.event);
      if (cls === "in-scope") {
        const recorded = badOnChain.has(`${d.guardian}/${slot}`);
        out.push(proofOk ? ok(`guardian ${d.guardian}, slot ${slot}: ${label}, in scope, correct point, delivery proof verifies against K_${d.guardian}, R_e and the authority's key`) : warn(`VIOLATION guardian ${d.guardian}, slot ${slot}: ${label}: delivery proof does NOT verify (BadProof${recorded ? ", recorded by the contract" : ": the authority's opening fails for it; a contract with challenge_item records it when anyone asks"})`));
      } else if (cls === "WrongPoint") {
        const owner = pointOwner(s, it.rE);
        out.push(warn(`VIOLATION guardian ${d.guardian}, slot ${slot}: labelled ${label} but carries ${owner ? `the R_e of ${owner.label ?? eventName(s, owner.event)}` : "another event's R_e"}: WrongPoint${proofOk ? " (its proof verifies for the point it carries: a real share of another event, smuggled out)" : ""}`));
      } else {
        out.push(warn(`VIOLATION guardian ${d.guardian}, slot ${slot}: ${label} is not in the scope: OutOfScope${proofOk ? " (a real share of an event outside the warrant)" : ""}`));
      }
    });
  }

  // Violations: recomputed against the contract's list. OutOfScope and
  // WrongPoint follow from the scope alone; a BadProof (recorded by
  // challenge_item) must name an item whose proof fails here too.
  const all = wj.violations.map((v) => ({ guardian: v.guardian, kind: v.kind as string, event: eventKey(v.event), slot: v.slot }));
  const onChain = all.filter((v) => v.kind !== "BadProof");
  const key = (v: { guardian: number; kind: string; event: string; slot: number }) => `${v.guardian}/${v.kind}/${v.event}/${v.slot}`;
  const falseBad = all.filter((v) => v.kind === "BadProof" && proofs.get(`${v.guardian}/${v.slot}`) !== false);
  const same = recomputed.length === onChain.length && recomputed.map(key).sort().join() === onChain.map(key).sort().join() && falseBad.length === 0;
  const summary = all.length === 0 ? "none" : all.map((v) => `${v.kind} by guardian ${v.guardian}`).join(", ");
  if (same) out.push(ok(`violations recomputed here equal the contract's: ${summary}`, eventTx(s, "scope_violation", id)));
  else if (falseBad.length > 0) out.push(fail(`the contract records BadProof for ${falseBad.map((v) => `guardian ${v.guardian}, slot ${v.slot}`).join("; ")}, but that proof verifies here (or the item is not published)`));
  else out.push(fail(`violations differ: recomputed ${recomputed.map(key).join(" ")}, contract ${onChain.map(key).join(" ")}`));
  // A suspension follows the address: the violator is whoever held that index in the warrant's generation of
  // shares. It may hold another index now, or have left (its suspension is then in the guardian_suspended event:
  // the contract keeps it by address in storage that has no read function).
  const gen = w.generation ?? 1;
  const many = (s.generations?.length ?? 0) > 1;
  for (const g of new Set(all.map((v) => v.guardian))) {
    const addr = s.generations?.find((x) => x.generation === gen)?.guardians.find((x) => x.index === g)?.address ?? s.guardians.find((x) => x.index === g)?.address;
    const who = many ? `guardian ${g} of generation ${gen} (${addr ? short(addr) : "?"})` : `guardian ${g}`;
    const now = s.guardians.find((x) => x.address === addr);
    const ev = s.events.find((e) => e.name === "guardian_suspended" && (e.data as { address?: unknown } | null)?.address === addr);
    if (now?.suspended) out.push(ok(`${who} is suspended on chain (suspended in warrant ${now.suspendedIn})`));
    else if (!now && ev) out.push(ok(`${who} left the guardians, and its address is suspended on chain (warrant ${String((ev.data as { warrant?: unknown }).warrant)})`, ev.txHash));
    else if (!now && s.gaps.length > 0) out.push(warn(`${who} left the guardians; its suspension, kept by address, shows only in the guardian_suspended event, which is not among the events read (${s.gaps.join("; ")})`));
    else out.push(fail(`${who} has a violation but its address is not suspended`));
  }
  if (st === "Published" && unread === 0 && incomplete === 0) out.push(ok(`trail published: scope revealed and every delivered bundle published, read and checked`));
  return out;
}

// ---------------------------------------------------------------- evidence

/** What the authority writes after opening a transfer (npm run demo writes one). */
export interface Evidence {
  kind: "warrant-evidence";
  version: 1;
  network: "testnet";
  contract: string;
  warrant: number;
  event: EventRefJson;
  amount: string;
  rTransfer: string;
  /** Optional: the sender's balance and blinding after the transfer, if the authority attaches them. */
  senderBalance?: string;
  senderBlinding?: string;
  /** Guardians whose deliveries were combined. */
  guardians: number[];
  /** bundle_hash of each used delivery, as committed on chain. */
  bundleHashes: Record<string, string>;
  createdAt: string;
}

export interface EvidenceResult {
  lines: CheckLine[];
  verdict: "ACCEPTED" | "PENDING" | "REJECTED";
  /** PENDING because the scope or a used bundle is still sealed (run again after the notice date). */
  sealed?: boolean;
}

/** `token`: the pins the snapshot's token is judged with (tokenVerdict); left out, a named token is a SKIP. */
export function evidenceChecks(s: Snapshot, e: Evidence, token?: TokenPins): EvidenceResult {
  const out: CheckLine[] = [];
  if (e.kind !== "warrant-evidence" || e.version !== 1 || e.network !== "testnet") return { lines: [fail("not a Warrant evidence file (kind, version or network)")], verdict: "REJECTED" };
  if (e.contract !== s.contract) return { lines: [fail(`evidence names contract ${short(e.contract)}, the snapshot is of ${short(s.contract)}`)], verdict: "REJECTED" };
  const wj: WarrantJson | undefined = s.warrants.find((x) => x.id === e.warrant);
  if (!wj) return { lines: [fail(`warrant ${e.warrant} does not exist`)], verdict: "REJECTED" };
  const w = wj.warrant;
  out.push(w.decision === "Approved" ? ok(`warrant ${e.warrant} was approved by guardians [${w.approvals.join(",")}]`) : fail(`warrant ${e.warrant} is ${w.decision}, not approved`));

  const t = transferOf(s, e.event);
  if (!t)
    out.push(
      unchecked(`${eventName(s, e.event)}: the transfer could not be read (not in the snapshot, or older than the RPC window: npm run verify -- --archive <file> reads it from the token's event archive), so the opening was NOT compared with C_transfer`, e.event.txHash),
    );
  else {
    const opens = commit(BigInt(e.amount), BigInt(e.rTransfer)).equals(pointFromBytes(unhex(t.cTransfer)));
    const tv = tokenVerdict(s, token);
    out.push(
      !opens
        ? fail(`amount and r_transfer do NOT open C_transfer of ${eventName(s, e.event)}`, e.event.txHash)
        : !s.token
          ? unchecked(`amount and r_transfer open C_transfer of ${eventName(s, e.event)}, but no token was named (--contract without --token), so that it is a transfer of the instance's confidential token is NOT checked`, e.event.txHash)
          : tv && tv.verdict !== "ok"
            ? lineOf({ verdict: tv.verdict, text: `amount and r_transfer open C_transfer of ${eventName(s, e.event)}, but ${tv.text}` }, e.event.txHash)
            : ok(`amount ${e.amount} and r_transfer open C_transfer of ${eventName(s, e.event)} (from the transaction's arguments on chain)`, e.event.txHash),
    );
    if (e.senderBalance !== undefined && e.senderBlinding !== undefined && t.cSpendNew) {
      const opensSpend = commit(BigInt(e.senderBalance), BigInt(e.senderBlinding)).equals(pointFromBytes(unhex(t.cSpendNew)));
      out.push(opensSpend ? ok("sender balance and blinding open the sender's new spendable commitment on chain") : fail("sender balance and blinding do NOT open the sender's new spendable commitment"));
    }
  }

  const used = [...new Set(e.guardians)];
  out.push(used.length >= 2 ? ok(`opening combines the deliveries of guardians [${used.join(",")}] (2 of 3 needed)`) : fail(`only ${used.length} delivery used: one share opens nothing`));
  for (const g of used) {
    const d = wj.deliveries.find((x) => x.guardian === g);
    if (!d) out.push(fail(`guardian ${g} made no delivery for warrant ${e.warrant}`));
    else if (!w.approvals.includes(g)) out.push(fail(`guardian ${g} delivered without approving`));
    else out.push(d.bundleHash === e.bundleHashes[String(g)] ? ok(`guardian ${g}: the evidence's bundle hash is the commitment on chain`) : fail(`guardian ${g}: bundle hash differs from the commitment on chain`));
  }

  let pending = false;
  if (!wj.scope) {
    pending = true;
    out.push(info(`scope still sealed: the binding of this event to warrant ${e.warrant} becomes checkable at the notice date ${isoTime(w.noticeAt)} (npm run verify -- --evidence again then)`));
  } else {
    const inScope = wj.scope.items.find((x) => eventKey(x.event) === eventKey(e.event));
    out.push(inScope ? ok(`${eventName(s, e.event)} is in the revealed scope of warrant ${e.warrant}`) : fail(`${eventName(s, e.event)} is NOT in the scope of warrant ${e.warrant}`));
    const auth = s.authorities.find((a) => a.address === w.authority);
    for (const g of used) {
      const pub = wj.published.find((p) => p.guardian === g);
      if (!pub && w.published.includes(g)) {
        out.push(fail(`guardian ${g}: its bundle is published on chain, but its items could not be read: the item this evidence relies on was NOT checked`));
        continue;
      }
      if (!pub) {
        pending = true;
        out.push(info(`guardian ${g}: bundle not published yet`));
        continue;
      }
      const it = pub.items.find((x) => eventKey(x.event) === eventKey(e.event) && inScope && x.rE === inScope.rE);
      const Ki = verificationKeyOf(s, w.epoch, g, w.generation ?? 1);
      const item = it !== undefined ? deliveryItemOf(it) : null;
      const del = item ? tryDelivery(g, item) : null;
      const rE = item ? tryPoint(item.rE) : null;
      const good = item !== null && del !== null && rE !== null && Ki !== null && auth !== undefined && verifyDelivery(del, Ki, rE, pointFromBytes(unhex(auth.key)), deliveryCtx(instanceBytes(s), e.warrant, item.event, item.rE));
      out.push(good ? ok(`guardian ${g}: its published item for this event has the scope's point and a valid delivery proof bound to warrant ${e.warrant}`) : fail(`guardian ${g}: no valid published item for this event`));
    }
  }
  const failed = out.some((l) => l.verdict === "fail");
  const skipped = out.some((l) => l.verdict === "unchecked");
  return { lines: out, verdict: failed ? "REJECTED" : pending || skipped ? "PENDING" : "ACCEPTED", ...(pending ? { sealed: true } : {}) };
}
