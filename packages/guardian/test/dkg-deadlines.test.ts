/**
 * The finish of the two one-day DKG deadlines (npm run dkg-failures -- finish,
 * packages/guardian/test/e2e/dkg-deadlines.ts), offline, against the
 * in-memory contract in bound mode: the same final calls, made by the same
 * guardian code the testnet run starts as processes, and the same checks of
 * the state they leave.
 *
 *   T: guardian 3 posts round 1 and goes silent; a day later guardian 1's
 *      command calls dkg_timeout, guardians 1 and 2 make the key without it.
 *   R: guardian 1 complains against guardian 3, which never answers; a day
 *      later guardian 1's command calls resolve_complaint (DealerFault).
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { DKG_ANSWER_WINDOW, DKG_STEP_WINDOW, errorMessage, parseInstance, type DeployedInstance } from "@warrant/chain";
import { toHex } from "@warrant/core";

import { FAST_PROFILE, MemoryTransfers, MemoryWarrant } from "../../chain/testing/memory.js";
import { parseDuration } from "../src/duration.js";
import { dkgStep, guardianContext, runNext } from "../src/guardian.js";
import { initIdentity, type Identity } from "../src/identity.js";
import { render } from "../src/messages.js";
import { loadShare } from "../src/secrets.js";
import { WindowOpenError, evidenceRows, faultyRound2, finishCase, recordCase, type FinishDeps, type GuardianRun } from "./e2e/dkg-deadlines.js";

async function setup(t: { after: (fn: () => void) => void }) {
  const root = mkdtempSync(join(tmpdir(), "warrant-dkg-deadlines-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const homes = [1, 2, 3].map((i) => join(root, `g${i}`));
  const ids = await Promise.all(homes.map((h, i) => initIdentity(h, { label: `g${i + 1}`, fund: async () => "funded" })));
  const chain = new MemoryWarrant(
    ids.map((r) => ({ address: r.identity.address, x25519: r.identity.box.publicKey })),
    FAST_PROFILE,
    0,
    { mode: "Bound" },
  );
  const instance = parseInstance(
    {
      network: "testnet",
      contract: chain.contractId,
      registry: chain.registryId,
      auditorId: 0,
      token: "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO",
      mode: "Bound",
      guardians: ids.map((r, i) => ({ index: i + 1, address: r.identity.address, x25519: `x25519:${toHex(r.identity.box.publicKey)}`, label: `g${i + 1}` })),
      labels: {},
      documents: {},
    },
    "memory",
  ) as DeployedInstance;
  const identities: Identity[] = ids.map((r) => r.identity);
  /** A guardian command run, as a fresh process would start it: a new context, English output line by line. */
  const guardian = async (i: number, args: string[], onLine?: (line: string) => void): Promise<GuardianRun> => {
    const lines: string[] = [];
    const k = args.indexOf("--wait");
    const waitSeconds = k >= 0 ? parseDuration(args[k + 1]!) : 0;
    try {
      const ctx = await guardianContext({ home: homes[i - 1]!, identity: identities[i - 1]!, instance, chain, transfers: new MemoryTransfers() });
      await runNext(ctx, {
        waitSeconds,
        emit: (e) => {
          for (const l of render("en", e).split("\n")) {
            lines.push(l);
            onLine?.(l);
          }
        },
        sleep: () => new Promise((r) => setTimeout(r, 2)),
      });
      return { code: 0, text: lines.join("\n") };
    } catch (err) {
      lines.push(`error: ${errorMessage(err)}`);
      return { code: 1, text: lines.join("\n") };
    }
  };
  const step = async (i: number) => dkgStep(await guardianContext({ home: homes[i - 1]!, identity: identities[i - 1]!, instance, chain, transfers: new MemoryTransfers() }));
  const deps: FinishDeps = {
    chain,
    guardian,
    registryKey: async () => chain.registry.get(0) ?? null,
    share: (i) => loadShare(homes[i - 1]!, chain.contractId)?.share ?? null,
    log: () => {},
  };
  return { homes, chain, identities, step, deps };
}

type Kit = Awaited<ReturnType<typeof setup>>;

/** T as the setup leaves it: guardian 3 posted round 1 only; guardians 1 and 2 both rounds. */
async function stalledByASilentDealer(k: Kit) {
  assert.equal((await k.step(3)).kind, "acted");
  for (let r = 0; r < 3; r += 1) for (const i of [1, 2]) await k.step(i);
  assert.deepEqual(await k.step(1), { kind: "waiting", step: "round2" });
  return recordCase("timeout", k.chain);
}

/** R as the setup leaves it: guardian 3's round 2 seals a wrong share to guardian 1, which complains; guardian 3 never answers. */
async function unansweredComplaint(k: Kit) {
  assert.equal((await k.step(3)).kind, "acted");
  for (let r = 0; r < 3; r += 1) for (const i of [1, 2]) await k.step(i);
  await faultyRound2(k.chain, k.homes[2]!, k.identities[2]!.keypair);
  const c = await k.step(1);
  assert.deepEqual([c.kind, c.kind === "complained" && c.against], ["complained", 3]);
  return recordCase("resolve", k.chain);
}

test("finish refuses to start before the window closes, and sends nothing", async (t) => {
  const k = await setup(t);
  const s = await stalledByASilentDealer(k);
  assert.equal(s.windowClosesAt, s.dkg.updatedAt + DKG_STEP_WINDOW);
  const sent = k.chain.txs.length;
  k.chain.clock = s.windowClosesAt; // the contract wants the ledger time past it, not equal
  await assert.rejects(finishCase(k.deps, s), (err: unknown) => err instanceof WindowOpenError && /dkg_timeout/.test(err.message) && /UTC/.test(err.message));
  assert.equal(k.chain.txs.length, sent);
});

test("T: a day after the last step, guardian 1's command calls dkg_timeout; guardians 1 and 2 make the key without guardian 3, which gets its share when it comes back", async (t) => {
  const k = await setup(t);
  const s = await stalledByASilentDealer(k);
  assert.deepEqual([s.dkg.posted.slice().sort(), s.dkg.shared.slice().sort(), s.dkg.complaints], [[1, 2, 3], [1, 2], []]);
  k.chain.clock = s.windowClosesAt + 1;
  const r = await finishCase(k.deps, s);
  const timeout = k.chain.txs.filter((x) => x.method === "dkg_timeout");
  assert.equal(timeout.length, 1, "one deadline call");
  assert.equal(r.decisiveTx, timeout[0]!.hash);
  assert.equal(timeout[0]!.by, k.identities[0]!.address, "made by guardian 1's command");
  assert.deepEqual([r.status.phase, r.status.disqualified, r.status.confirmed.slice().sort()], ["Confirmed", [3], [1, 2]]);
  assert.deepEqual(r.keyOverDealers, [1, 2]);
  assert.equal(r.groupKey, toHex((await k.chain.groupKey())!.key));
  assert.equal(r.registryKeyEqualsK, true);
  assert.equal(r.possessionCheckedOffChain, true);
  assert.deepEqual(r.sharesFit, [true, true, true]);
  assert.match(r.guardian3Back, /group key created/);
  assert.equal(r.runs.length, 3);
});

test("R: a day after the complaint, guardian 1's command calls resolve_complaint; the contract decides DealerFault and guardians 1 and 2 make the key", async (t) => {
  const k = await setup(t);
  const s = await unansweredComplaint(k);
  assert.equal(s.dkg.complaints.length, 1);
  assert.equal(s.windowClosesAt, s.dkg.complaints[0]!.filedAt + DKG_ANSWER_WINDOW);
  k.chain.clock = s.windowClosesAt + 1;
  const r = await finishCase(k.deps, s);
  const resolve = k.chain.txs.filter((x) => x.method === "resolve_complaint");
  assert.equal(resolve.length, 1);
  assert.equal(r.decisiveTx, resolve[0]!.hash);
  assert.equal(k.chain.txs.filter((x) => x.method === "dkg_timeout").length, 0, "no deadline call while the complaint decides it");
  assert.deepEqual(r.status.complaints.map((c) => [c.by, c.against, c.outcome, c.share]), [[1, 3, "DealerFault", null]]);
  assert.deepEqual([r.status.phase, r.status.disqualified], ["Confirmed", [3]]);
  assert.deepEqual(r.keyOverDealers, [1, 2]);
  assert.equal(r.registryKeyEqualsK, true);
  assert.deepEqual(r.sharesFit, [true, true, true]);
  assert.match(r.guardian3Back, /group key created/);
});

test("finish run again after it finished only checks the chain: no new transaction", async (t) => {
  const k = await setup(t);
  const s = await stalledByASilentDealer(k);
  k.chain.clock = s.windowClosesAt + 1;
  await finishCase(k.deps, s);
  const sent = k.chain.txs.length;
  const again = await finishCase(k.deps, s);
  assert.equal(k.chain.txs.length, sent);
  assert.equal(again.decisiveTx, null, "made by an earlier run");
  assert.deepEqual(again.sharesFit, [true, true, true]);
});

test("the rows for docs/EVIDENCE.md link every transaction of the finish and name the decision", async (t) => {
  const k = await setup(t);
  const s = await stalledByASilentDealer(k);
  k.chain.clock = s.windowClosesAt + 1;
  const r = await finishCase(k.deps, s);
  const rows = evidenceRows(s, r);
  assert.ok(rows.includes(`https://stellar.expert/explorer/testnet/tx/${r.decisiveTx}`));
  assert.match(rows, /dkg_timeout/);
  assert.match(rows, /guardian 3/);
  assert.doesNotMatch(rows, new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`));
});
