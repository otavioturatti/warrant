import assert from "node:assert/strict";
import { test } from "node:test";

import {
  auditTransfer,
  auditTransferRecipientChannel,
  auditTransferSenderChannel,
  buildTransferWitness,
  generateKeys,
  randomScalar,
  type TransferEvent,
} from "stellar-confidential-token-sdk";

import {
  H,
  combinePartials,
  eventContext,
  mul,
  openRecipientChannel,
  openSenderChannel,
  openTransfer,
  opensCommitment,
  partialDecrypt,
  secureScalar,
  type DkgParams,
  type Point,
} from "../src/index.js";
import { pairs, reconstructSecretTestOnly, runDkg } from "./helpers.js";

const params: DkgParams = { n: 3, t: 2, ctx: new TextEncoder().encode("threshold.test") };

/** A transfer exactly as the SDK builds it (no proof needed to get the ciphertexts). */
function syntheticTransfer(kAudS: Point, kAudR: Point, amount: bigint): { ev: TransferEvent; cTransfer: Point } {
  const alice = generateKeys(randomScalar());
  const bob = generateKeys(randomScalar());
  const w = buildTransferWitness({ keys: alice, v: 1_000_000_000n, r: randomScalar(), amount, pvkB: bob.PVK, kAudR, kAudS });
  const p = w.payload;
  const ev: TransferEvent = {
    type: "transfer", ledger: 0, txHash: "00".repeat(32), cursor: "", from: "GA", to: "GB",
    rE: p.rE, vTilde: p.vTilde, sigma: p.sigma, bTilde: p.bTilde, vAudR: p.vAudR, rAudR: p.rAudR, vAudS: p.vAudS, bAudS: p.bAudS, rAudS: p.rAudS,
  };
  return { ev, cTransfer: p.cTransfer };
}

const ctxOf = (ev: TransferEvent) => eventContext({ networkPassphrase: "test", token: "CTEST", txHash: ev.txHash, eventIndex: 0 });

test("threshold_equals_sdk: every pair of guardians opens exactly what the SDK opens with the whole key", () => {
  for (let run = 0; run < 4; run += 1) {
    const g = runDkg(params, secureScalar);
    const amount = BigInt(1 + run) * 12_345_678n;
    const { ev, cTransfer } = syntheticTransfer(g.K, g.K, amount);
    const ctx = ctxOf(ev);
    const parts = [1, 2, 3].map((i) => partialDecrypt(i, g.shares.get(i)!, ev.rE, ctx));
    const k = reconstructSecretTestOnly(g.shares); // test only, for the SDK comparison
    const sdk = auditTransfer(k, ev);
    assert.equal(sdk.amount, amount);
    for (const [i, j] of pairs(3)) {
      const { S, used } = combinePartials([parts[i - 1]!, parts[j - 1]!], g.Ki, ev.rE, ctx, 2);
      assert.deepEqual(used, [i, j]);
      const opened = openTransfer(S, ev);
      assert.deepEqual(opened, sdk, `pair ${i},${j}`);
      assert.equal(opened.channelsAgree, true);
      assert.equal(opensCommitment(opened.amount, opened.rTransfer, cTransfer), true);
    }
  }
});

test("single_share_fails: one guardian cannot open, and its partial used alone gives garbage", () => {
  const g = runDkg(params, secureScalar);
  const { ev, cTransfer } = syntheticTransfer(g.K, g.K, 425_000_000n);
  const ctx = ctxOf(ev);
  const p1 = partialDecrypt(1, g.shares.get(1)!, ev.rE, ctx);
  assert.throws(() => combinePartials([p1], g.Ki, ev.rE, ctx, 2), /need 2 valid partial decryptions, have 1/);
  assert.throws(() => combinePartials([p1, p1], g.Ki, ev.rE, ctx, 2), /have 1/, "the same guardian twice counts once");
  const wrong = openTransfer(p1.D, ev); // misuse: D_1 taken as if it were k·R_e
  assert.equal(wrong.channelsAgree, false);
  assert.notEqual(wrong.amount, 425_000_000n);
  assert.equal(opensCommitment(wrong.amount, wrong.rTransfer, cTransfer), false);
});

test("fake_dleq_refused: a forged or misattributed partial is dropped, and with it the quorum", () => {
  const g = runDkg(params, secureScalar);
  const { ev } = syntheticTransfer(g.K, g.K, 7n);
  const ctx = ctxOf(ev);
  const p1 = partialDecrypt(1, g.shares.get(1)!, ev.rE, ctx);
  const p2 = partialDecrypt(2, g.shares.get(2)!, ev.rE, ctx);
  // Guardian 2 sends a wrong point with its old proof.
  const forgedPoint = { ...p2, D: p2.D.add(H) };
  // Guardian 2 sends guardian 1's partial under its own index.
  const relabeled = { ...p1, index: 2 };
  // Guardian 2 proves with a random scalar it does not hold the verification key for.
  const rogue = partialDecrypt(2, secureScalar(), ev.rE, ctx);
  // A valid partial for another event.
  const other = syntheticTransfer(g.K, g.K, 8n).ev;
  const replayed = partialDecrypt(2, g.shares.get(2)!, other.rE, ctxOf({ ...other, txHash: "11".repeat(32) }));
  for (const bad of [forgedPoint, relabeled, rogue, replayed]) {
    assert.throws(() => combinePartials([p1, bad], g.Ki, ev.rE, ctx, 2), /rejected: 2/);
  }
  // With the third guardian the quorum is met again, and guardian 2 is reported.
  const p3 = partialDecrypt(3, g.shares.get(3)!, ev.rE, ctx);
  const res = combinePartials([p1, forgedPoint, p3], g.Ki, ev.rE, ctx, 2);
  assert.deepEqual(res.used, [1, 3]);
  assert.deepEqual(res.rejected, [2]);
  assert.equal(openTransfer(res.S, ev).amount, 7n);
});

test("opening_is_per_event: the shared point of one transfer does not open another", () => {
  const g = runDkg(params, secureScalar);
  const a = syntheticTransfer(g.K, g.K, 250_000_000n);
  const b = syntheticTransfer(g.K, g.K, 175_000_000n);
  const ctx = ctxOf(a.ev);
  const parts = [1, 2].map((i) => partialDecrypt(i, g.shares.get(i)!, a.ev.rE, ctx));
  const { S } = combinePartials(parts, g.Ki, a.ev.rE, ctx, 2);
  assert.equal(openTransfer(S, a.ev).amount, 250_000_000n);
  const cross = openTransfer(S, b.ev);
  assert.equal(cross.channelsAgree, false);
  assert.equal(opensCommitment(cross.amount, cross.rTransfer, b.cTransfer), false);
});

test("mixed_mode_channels: sender and recipient bound to different auditor keys open separately", () => {
  const compliance = secureScalar(); // a single institutional key (like Remura's key 0 today)
  const g = runDkg(params, secureScalar); // the quorum key for retail accounts
  const { ev, cTransfer } = syntheticTransfer(mul(compliance, H), g.K, 99_000_000n);
  // Sender channel: the institutional key alone, exactly as the SDK does it.
  const sdkSender = auditTransferSenderChannel(compliance, ev);
  assert.equal(sdkSender.amount, 99_000_000n);
  // Recipient channel: only the quorum.
  const ctx = ctxOf(ev);
  const { S } = combinePartials([2, 3].map((i) => partialDecrypt(i, g.shares.get(i)!, ev.rE, ctx)), g.Ki, ev.rE, ctx, 2);
  const rcp = openRecipientChannel(S, ev);
  assert.deepEqual(rcp, auditTransferRecipientChannel(reconstructSecretTestOnly(g.shares), ev));
  assert.equal(rcp.amount, 99_000_000n);
  assert.equal(opensCommitment(rcp.amount, rcp.rTransfer, cTransfer), true);
  // The quorum's point does not open the institutional channel.
  assert.notEqual(openSenderChannel(S, ev).amount, 99_000_000n);
});
