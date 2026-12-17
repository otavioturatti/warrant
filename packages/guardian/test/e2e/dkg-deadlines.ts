/**
 * The two one-day deadlines of the DKG, the part that does not depend on the
 * network: what the setup left on chain, when each window closes, the final
 * calls (made by the guardian command, as its own process on the testnet) and
 * the checks of the state they leave. dkg-failures.ts runs it on the testnet
 * (npm run dkg-failures -- setup, then -- finish a day later); the unit test
 * packages/guardian/test/dkg-deadlines.test.ts runs it against the in-memory
 * contract. Not a test file itself (no .e2e.ts suffix).
 *
 *   timeout   instance T: guardian 3 posted round 1 and went silent; once the
 *             DKG has not changed for DKG_STEP_WINDOW, dkg_timeout disqualifies
 *             it and guardians 1 and 2 make the key over their two dealings.
 *   resolve   instance R: guardian 1 complained against guardian 3, which never
 *             answered; once DKG_ANSWER_WINDOW has passed since the complaint,
 *             resolve_complaint decides it as DealerFault, with the same end.
 */

import assert from "node:assert/strict";

import type { Keypair } from "@stellar/stellar-sdk";
import { DKG_ANSWER_WINDOW, DKG_STEP_WINDOW, TESTNET, explorerTx, type DkgStatus, type TxResult, type WarrantApi } from "@warrant/chain";
import { H, be32, bytesToBigInt, concat, dkgCtx, instanceCtx, modN, mul, networkId, pointFromBytes, pointToBytes, scalarToBytes, sealTo, toHex, verifyKeyPossession } from "@warrant/core";

import { loadCoefficients } from "../../src/secrets.js";

export type Case = "timeout" | "resolve";

/** The guardians are indexed 1, 2, 3; guardian 3 is the one that goes silent in both cases. */
export const SILENT = 3;
/** The command each guardian runs in the finish, as the guides write it. */
export const NEXT = ["next", "--wait", "15m"];

const CALL: Record<Case, string> = { timeout: "dkg_timeout(1)", resolve: "resolve_complaint(1, 1, 3)" };
/** The line guardian 1's command prints once its call is on chain (messages.ts, in English). */
const DECISIVE: Record<Case, RegExp> = {
  timeout: /The DKG stood still for more than a day/,
  resolve: /The accused guardian did not answer within a day/,
};

export const utc = (t: number): string => new Date(t * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
/** Brasilia time (UTC-3, no daylight saving time since 2019). */
export const brasilia = (t: number): string => `${new Date((t - 3 * 3600) * 1000).toISOString().replace(/\.\d{3}Z$/, "").replace("T", " ")} Brasilia (UTC-3)`;

/** dkg_status(1) as plain JSON. */
export interface StatusRecord {
  phase: DkgStatus["phase"];
  posted: number[];
  shared: number[];
  confirmed: number[];
  disqualified: number[];
  complaints: { by: number; against: number; filedAt: number; outcome: string; share: string | null }[];
  updatedAt: number;
}

export const statusRecord = (st: DkgStatus): StatusRecord => ({
  phase: st.phase,
  posted: [...st.posted],
  shared: [...st.shared],
  confirmed: [...st.confirmed],
  disqualified: [...st.disqualified],
  complaints: st.complaints.map((c) => ({ by: c.by, against: c.against, filedAt: c.filedAt, outcome: c.outcome, share: c.share ? toHex(c.share) : null })),
  updatedAt: st.updatedAt,
});

/** What the setup recorded for one instance (no secret), and when its window closes. */
export interface CaseSetup {
  case: Case;
  contract: string;
  call: string;
  windowSeconds: number;
  /** The contract accepts the call once the ledger time is past this (Unix seconds); it refuses it at this second. */
  windowClosesAt: number;
  windowClosesAtUtc: string;
  windowClosesAtBrasilia: string;
  dkg: StatusRecord;
}

/** Reads the DKG of epoch 1 as the setup leaves it and computes when the window closes. */
export async function recordCase(c: Case, chain: WarrantApi): Promise<CaseSetup> {
  const st = await chain.dkgStatus(1);
  assert.equal(st.phase, "Collecting", "the DKG of epoch 1 must still be open");
  let windowClosesAt: number;
  if (c === "timeout") {
    assert.deepEqual([[...st.posted].sort(), [...st.shared].sort(), st.complaints.length], [[1, 2, 3], [1, 2], 0], "T: all three posted round 1, guardians 1 and 2 round 2, no complaint");
    windowClosesAt = st.updatedAt + DKG_STEP_WINDOW;
  } else {
    const open = st.complaints.filter((x) => x.outcome === "Open");
    assert.deepEqual(open.map((x) => [x.by, x.against]), [[1, SILENT]], "R: one open complaint, guardian 1 against guardian 3");
    windowClosesAt = open[0]!.filedAt + DKG_ANSWER_WINDOW;
  }
  return {
    case: c,
    contract: chain.contractId,
    call: CALL[c],
    windowSeconds: c === "timeout" ? DKG_STEP_WINDOW : DKG_ANSWER_WINDOW,
    windowClosesAt,
    windowClosesAtUtc: utc(windowClosesAt),
    windowClosesAtBrasilia: brasilia(windowClosesAt),
    dkg: statusRecord(st),
  };
}

const utf8 = (s: string) => new TextEncoder().encode(s);

/**
 * Guardian 3's round 2 written with guardian 3's own key and polynomial (as a
 * faulty or dishonest dealer would send it): the share sealed to guardian 1 is
 * f_3(1) + 1, which does not match guardian 3's commitments; the share to
 * guardian 2 is the right one. Guardian 1's command then complains.
 */
export async function faultyRound2(chain: WarrantApi, home: string, signer: Keypair): Promise<TxResult> {
  const coeffs = loadCoefficients(home, chain.contractId, 1);
  if (!coeffs) throw new Error("guardian 3 has no DKG polynomial for epoch 1: its round 1 must come first");
  const guardians = await chain.guardians();
  const ctx = dkgCtx(instanceCtx(networkId(TESTNET.passphrase), chain.contractId), 1);
  const f = (x: number) => modN(coeffs[0]! + coeffs[1]! * BigInt(x));
  const seal = (to: number, v: bigint) => ({ to, ciphertext: sealTo(guardians[to - 1]!.x25519, scalarToBytes(v), concat(utf8("WARRANT_DKG_SHARE_V1"), ctx, be32(SILENT), be32(to))) });
  return chain.postDkgShares(signer, 1, [seal(1, modN(f(1) + 1n)), seal(2, f(2))]);
}

export interface GuardianRun {
  code: number | null;
  text: string;
}

export interface FinishDeps {
  /** The instance. */
  chain: WarrantApi;
  /** `npm run guardian -- <args>` as guardian i of the instance; `onLine` sees each output line as it comes. */
  guardian(i: number, args: string[], onLine?: (line: string) => void): Promise<GuardianRun>;
  /** The registry's key for the instance's auditor id (null when none). */
  registryKey(): Promise<Uint8Array | null>;
  /** Guardian i's stored share of the key, read from its own folder; compared with K_i, never printed. */
  share(i: number): bigint | null;
  log(line: string): void;
}

export class WindowOpenError extends Error {
  constructor(
    readonly setup: CaseSetup,
    readonly now: number,
  ) {
    super(
      `${setup.call} on ${setup.contract}: the window closes at ${setup.windowClosesAtUtc} (${setup.windowClosesAtBrasilia}); the contract accepts the call once the ledger time is past ${setup.windowClosesAt}, and it is ${now} now (${setup.windowClosesAt - now + 1} s to go)`,
    );
    this.name = "WindowOpenError";
  }
}

export interface CaseResult {
  case: Case;
  contract: string;
  call: string;
  /** The transaction of the call made by guardian 1's command in this run (null: an earlier run made it). */
  decisiveTx: string | null;
  status: StatusRecord;
  groupKey: string;
  /** The dealers whose round 1 commitments add up to K. */
  keyOverDealers: number[];
  registryKeyEqualsK: boolean;
  popProof: { c: string; s: string; r: string } | null;
  /** The registry's check of the proof (c, s) for K, recomputed off chain. */
  possessionCheckedOffChain: boolean;
  /** For guardians 1, 2, 3: the share in its folder times H equals K_i on chain. */
  sharesFit: boolean[];
  /** What guardian 3's command says when it comes back. */
  guardian3Back: string;
  runs: { guardian: number; code: number | null }[];
}

/** The hash of the explorer link printed right after the first line that matches `re`. */
export function linkAfter(text: string, re: RegExp): string | null {
  const lines = text.split("\n");
  const at = lines.findIndex((l) => re.test(l));
  if (at < 0) return null;
  const m = /stellar\.expert\/explorer\/testnet\/tx\/([0-9a-f]{64})/.exec(lines.slice(at, at + 2).join("\n"));
  return m ? m[1]! : null;
}

/**
 * After the window: guardian 1's `npm run guardian -- next --wait 15m` makes
 * the call and confirms; guardian 2's starts once the call is on chain (two
 * calls at the same time: the second would fail on chain), confirms, and both
 * prove possession of the key to the registry; then guardian 3 comes back with
 * `npm run guardian -- next`. Checks the chain and returns what it found.
 * Run again after a finished run, it sends nothing and checks again.
 */
export async function finishCase(d: FinishDeps, s: CaseSetup): Promise<CaseResult> {
  const before = await d.chain.dkgStatus(1);
  assert.notEqual(before.phase, "Failed", `${s.contract}: the DKG of epoch 1 failed`);
  const decided = s.case === "timeout" ? before.disqualified.includes(SILENT) : before.complaints.some((c) => c.by === 1 && c.against === SILENT && c.outcome !== "Open");
  const now = await d.chain.now();
  if (before.phase === "Collecting" && !decided && now <= s.windowClosesAt) throw new WindowOpenError(s, now);

  const runs: { guardian: number; run: GuardianRun }[] = [];
  let decisiveTx: string | null = null;
  if (before.phase === "Collecting") {
    let g1: Promise<GuardianRun>;
    let g2: Promise<GuardianRun>;
    if (!decided) {
      d.log(`${s.call}: the window closed at ${s.windowClosesAtUtc}; guardian 1's command makes the call, guardian 2's starts once it is on chain`);
      let seen!: () => void;
      const onChain = new Promise<"seen">((r) => (seen = () => r("seen")));
      g1 = d.guardian(1, NEXT, (l) => {
        if (DECISIVE[s.case].test(l)) seen();
      });
      const first = await Promise.race([onChain, g1.then(() => "ended" as const)]);
      if (first === "ended") throw new Error(`guardian 1's command ended without making ${s.call}:\n${(await g1).text}`);
      g2 = d.guardian(2, NEXT);
    } else {
      d.log(`${s.call} is already on chain; guardians 1 and 2 finish the key`);
      g1 = d.guardian(1, NEXT);
      g2 = d.guardian(2, NEXT);
    }
    const [r1, r2] = await Promise.all([g1, g2]);
    runs.push({ guardian: 1, run: r1 }, { guardian: 2, run: r2 });
    for (const { guardian, run } of runs) {
      assert.equal(run.code, 0, `guardian ${guardian}:\n${run.text}`);
      assert.match(run.text, /group key created/, `guardian ${guardian}:\n${run.text}`);
    }
    if (!decided) {
      decisiveTx = linkAfter(r1.text, DECISIVE[s.case]);
      assert.ok(decisiveTx, `the link of ${s.call} in guardian 1's output`);
    }
  }

  // What the chain says.
  const st = await d.chain.dkgStatus(1);
  assert.equal(st.phase, "Confirmed", `${s.contract}: the key is made`);
  assert.deepEqual(st.disqualified, [SILENT], "guardian 3 left the key");
  if (s.case === "timeout") assert.deepEqual(st.complaints, [], "no complaint in T");
  else {
    const c = st.complaints.find((x) => x.by === 1 && x.against === SILENT);
    assert.ok(c && c.outcome === "DealerFault" && c.share === null, "the complaint was decided against the silent dealer, with no share revealed");
  }
  const gk = await d.chain.groupKey();
  assert.ok(gk && gk.epoch === 1, "the group key of epoch 1");
  const dealers = [1, 2, 3].filter((j) => !st.disqualified.includes(j));
  let K = pointFromBytes((await d.chain.dealing(1, dealers[0]!))!.a0);
  for (const j of dealers.slice(1)) K = K.add(pointFromBytes((await d.chain.dealing(1, j))!.a0));
  assert.equal(toHex(gk.key), toHex(pointToBytes(K)), "K is the sum of the round 1 commitments of guardians 1 and 2");
  const reg = await d.registryKey();
  const registryKeyEqualsK = gk.inRegistry && reg !== null && toHex(reg) === toHex(gk.key);
  assert.ok(registryKeyEqualsK, "the registry holds K");
  const proof = await d.chain.popProof(1);
  const cfg = await d.chain.config();
  const possessionCheckedOffChain = proof !== null && verifyKeyPossession(cfg.registry, cfg.auditorId, K, proof.c, bytesToBigInt(proof.s));
  assert.ok(possessionCheckedOffChain, "the proof of possession verifies off chain");

  // Guardian 3 comes back (the command says that the key exists once; a later run has nothing to say).
  const fits = (i: number) => {
    const k = d.share(i);
    return k !== null && toHex(pointToBytes(mul(k, H))) === toHex(gk.verification[i - 1]!);
  };
  const backBefore = fits(SILENT);
  const r3 = await d.guardian(SILENT, ["next"]);
  runs.push({ guardian: SILENT, run: r3 });
  assert.equal(r3.code, 0, `guardian 3:\n${r3.text}`);
  const back = r3.text.split("\n").find((l) => /group key created/.test(l)) ?? (backBefore ? r3.text.split("\n")[0] : undefined);
  assert.ok(back, `guardian 3 is told the key exists:\n${r3.text}`);
  const sharesFit = [1, 2, 3].map(fits);
  assert.deepEqual(sharesFit, [true, true, true], "every guardian's share matches its K_i");

  return {
    case: s.case,
    contract: s.contract,
    call: s.call,
    decisiveTx,
    status: statusRecord(st),
    groupKey: toHex(gk.key),
    keyOverDealers: dealers,
    registryKeyEqualsK,
    popProof: proof ? { c: toHex(proof.c), s: toHex(proof.s), r: toHex(proof.r) } : null,
    possessionCheckedOffChain,
    sharesFit,
    guardian3Back: back.trim(),
    runs: runs.map((r) => ({ guardian: r.guardian, code: r.run.code })),
  };
}

const link = (hash: string) => `[${hash.slice(0, 8)}...](${explorerTx(hash)})`;

/** Table rows for docs/EVIDENCE.md, one per case (Markdown, no dash punctuation). */
export function evidenceRows(s: CaseSetup, r: CaseResult): string {
  const what =
    s.case === "timeout"
      ? `Instance T: guardian 3 posted round 1 and went silent. A day after the last step (\`DKG_STEP_WINDOW\`, 86,400 s, a constant of the contract), guardian 1's \`npm run guardian -- next\` calls \`dkg_timeout\`: the contract disqualifies guardian 3, and guardians 1 and 2 make the key over their two dealings and prove possession of it to the registry`
      : `Instance R: guardian 1 complained against guardian 3, which never answered. A day after the complaint (\`DKG_ANSWER_WINDOW\`, 86,400 s), guardian 1's \`npm run guardian -- next\` calls \`resolve_complaint\`: the contract decides \`DealerFault\`, disqualifies guardian 3, and guardians 1 and 2 make the key`;
  const tx = r.decisiveTx ? link(r.decisiveTx) : "made by an earlier run";
  return `| ${what}; guardian 3, back, gets its share of K from the boxes of dealers 1 and 2 | ${tx} |`;
}
