/**
 * Differential tests on real testnet transfers (OpenZeppelin v0.8.0 token,
 * events read back from the RPC by examples/gate). The threshold opening must
 * equal, field by field, what the SDK's own single-key decryption returns.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { auditTransfer, auditTransferSenderChannel } from "@warrant/confidential-token-sdk";

import {
  H,
  combinePartials,
  eventContext,
  fromHex,
  groupKey,
  mul,
  openRecipientChannel,
  openSenderChannel,
  openTransfer,
  opensCommitment,
  partialDecrypt,
  partialFromJson,
  pointFromHex,
  proofFromBytes,
  transferEventFromJson,
  verificationKey,
  verifyDealing,
  type PartialDecryption,
  type Point,
  type PublicDealing,
  type TransferEventJson,
  type PartialJson,
} from "../src/index.js";
import { dealerSplitTestOnly, pairs, reconstructSecretTestOnly, seededScalars } from "./helpers.js";

interface Vector {
  network: string;
  token: string;
  eventId: string;
  explorer: string;
  amount: string;
  cTransfer: string;
  event: TransferEventJson;
}

const load = <T>(name: string): T => JSON.parse(readFileSync(new URL(`../../../test-vectors/INSECURE/${name}`, import.meta.url), "utf8")) as T;
const ctxOf = (v: Vector) => eventContext({ networkPassphrase: v.network, token: v.token, eventId: v.eventId });

test("testnet single-key transfer: every 2-of-3 split of the key opens it exactly as the SDK's auditTransfer", () => {
  const v = load<Vector & { singleKeySecret: string }>("testnet-single-key.json");
  const ev = transferEventFromJson(v.event);
  const k = BigInt(`0x${v.singleKeySecret}`);
  const sdk = auditTransfer(k, ev);
  assert.equal(sdk.amount, BigInt(v.amount));
  assert.ok(opensCommitment(sdk.amount, sdk.rTransfer, pointFromHex(v.cTransfer)));

  const shares = dealerSplitTestOnly(k, 2, 3, seededScalars("testnet-single-key"));
  const Ki = new Map<number, Point>([...shares].map(([i, s]) => [i, mul(s, H)] as const));
  const ctx = ctxOf(v);
  const parts = new Map([...shares].map(([i, s]) => [i, partialDecrypt(i, s, ev.rE, ctx)] as const));
  for (const [i, j] of pairs(3)) {
    const { S } = combinePartials([parts.get(i)!, parts.get(j)!], Ki, ev.rE, ctx, 2);
    assert.deepEqual(openTransfer(S, ev), sdk, `pair ${i},${j}`);
  }
  assert.throws(() => combinePartials([parts.get(3)!], Ki, ev.rE, ctx, 2), /need 2 valid/);
});

test("testnet quorum-key transfer: recorded DKG, registry key and partials open it exactly as the SDK would with k", () => {
  const v = load<
    Vector & {
      dkg: { n: number; t: number; ctx: string; dealings: { dealer: number; commitments: string[]; pok: string }[] };
      groupKey: string;
      verificationKeys: Record<string, string>;
      partials: PartialJson[];
      sharesTestOnly: Record<string, string>;
    }
  >("testnet-quorum-key-id0.json");
  const ev = transferEventFromJson(v.event);
  const params = { n: v.dkg.n, t: v.dkg.t, ctx: fromHex(v.dkg.ctx) };
  const dealings: PublicDealing[] = v.dkg.dealings.map((d) => ({
    dealer: d.dealer,
    commitments: d.commitments.map(pointFromHex),
    pok: proofFromBytes(fromHex(d.pok)),
  }));
  for (const d of dealings) assert.ok(verifyDealing(d, params), `dealing ${d.dealer} proof of knowledge`);
  const K = groupKey(dealings);
  assert.ok(K.equals(pointFromHex(v.groupKey)), "registry key is Σ A_j0");
  const Ki = new Map<number, Point>([1, 2, 3].map((i) => [i, verificationKey(i, dealings)] as const));
  for (const [i, p] of Ki) assert.ok(p.equals(pointFromHex(v.verificationKeys[i]!)));

  const k = reconstructSecretTestOnly(new Map(Object.entries(v.sharesTestOnly).map(([i, s]) => [Number(i), BigInt(`0x${s}`)] as const)));
  assert.ok(mul(k, H).equals(K), "published shares are shares of the registered key");
  const sdk = auditTransfer(k, ev);
  assert.equal(sdk.amount, BigInt(v.amount));
  assert.ok(opensCommitment(sdk.amount, sdk.rTransfer, pointFromHex(v.cTransfer)));

  const ctx = ctxOf(v);
  const parts = new Map<number, PartialDecryption>(v.partials.map((p) => [p.index, partialFromJson(p)] as const));
  for (const [i, j] of pairs(3)) {
    const { S } = combinePartials([parts.get(i)!, parts.get(j)!], Ki, ev.rE, ctx, 2);
    assert.deepEqual(openTransfer(S, ev), sdk, `recorded partials ${i},${j}`);
  }
  for (const i of [1, 2, 3]) assert.throws(() => combinePartials([parts.get(i)!], Ki, ev.rE, ctx, 2), /need 2 valid/);
  const forged = { ...parts.get(1)!, D: parts.get(1)!.D.add(H) };
  assert.throws(() => combinePartials([forged, parts.get(2)!], Ki, ev.rE, ctx, 2), /rejected: 1/);
  const otherEvent = eventContext({ networkPassphrase: v.network, token: v.token, eventId: "0-other-0-0" });
  assert.throws(() => combinePartials([parts.get(1)!, parts.get(2)!], Ki, ev.rE, otherEvent, 2), /rejected: 1, 2/);
});

test("testnet mixed transfer: compliance key opens the sender side, quorum opens the recipient side, same amount", () => {
  const v = load<Vector & { complianceKeySecret: string; quorumPartials: PartialJson[] }>("testnet-mixed.json");
  const q = load<{ dkg: { dealings: { dealer: number; commitments: string[]; pok: string }[] } }>("testnet-quorum-key-id0.json");
  const ev = transferEventFromJson(v.event);
  const k1 = BigInt(`0x${v.complianceKeySecret}`);
  const snd = auditTransferSenderChannel(k1, ev);
  assert.equal(snd.amount, BigInt(v.amount));

  const dealings: PublicDealing[] = q.dkg.dealings.map((d) => ({ dealer: d.dealer, commitments: d.commitments.map(pointFromHex), pok: proofFromBytes(fromHex(d.pok)) }));
  const Ki = new Map<number, Point>([1, 2, 3].map((i) => [i, verificationKey(i, dealings)] as const));
  const { S } = combinePartials(v.quorumPartials.map(partialFromJson), Ki, ev.rE, ctxOf(v), 2);
  const rcp = openRecipientChannel(S, ev);
  assert.equal(rcp.amount, BigInt(v.amount));
  assert.ok(opensCommitment(rcp.amount, rcp.rTransfer, pointFromHex(v.cTransfer)));
  assert.notEqual(openSenderChannel(S, ev).amount, BigInt(v.amount), "quorum cannot read the institutional side");
  assert.notEqual(openRecipientChannel(mul(k1, ev.rE), ev).amount, BigInt(v.amount), "compliance key cannot read the retail side");
});
