import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { auditTransfer, buildTransferWitness, generateKeys, randomScalar, type TransferEvent } from "@warrant/confidential-token-sdk";

import {
  H,
  deliverPartial,
  deliveryProofFromBytes,
  deliveryProofToBytes,
  eventContext,
  fromHex,
  lagrangeAtZero,
  mul,
  openDelivery,
  openTransfer,
  pointFromHex,
  secureScalar,
  verifyDelivery,
  type DkgParams,
  type Point,
} from "../src/index.js";
import { pairs, reconstructSecretTestOnly, runDkg } from "./helpers.js";

const params: DkgParams = { n: 3, t: 2, ctx: new TextEncoder().encode("delivery.test") };
const ctx = eventContext({ networkPassphrase: "Test SDF Network ; September 2015", token: "CTEST", eventId: "7-ab-0-0" });

test("delivery: honest delivery verifies, the authority recovers k_i·R_e, and 2 deliveries open the transfer like the SDK", () => {
  const dkg = runDkg(params, secureScalar);
  const alice = generateKeys(randomScalar());
  const bob = generateKeys(randomScalar());
  const w = buildTransferWitness({ keys: alice, v: 10_000n, r: randomScalar(), amount: 1234n, pvkB: bob.PVK, kAudR: dkg.K, kAudS: dkg.K });
  const p = w.payload;
  const ev: TransferEvent = {
    type: "transfer", ledger: 0, txHash: "00".repeat(32), cursor: "", from: "GA", to: "GB",
    rE: p.rE, vTilde: p.vTilde, sigma: p.sigma, bTilde: p.bTilde, vAudR: p.vAudR, rAudR: p.rAudR, vAudS: p.vAudS, bAudS: p.bAudS, rAudS: p.rAudS,
  } as TransferEvent;
  const a = secureScalar();
  const A = mul(a, H);
  const sdk = auditTransfer(reconstructSecretTestOnly(dkg.shares), ev);
  const ds = new Map([1, 2, 3].map((i) => [i, deliverPartial(i, dkg.shares.get(i)!, ev.rE, A, ctx)] as const));
  for (const [i, d] of ds) {
    assert.ok(verifyDelivery(d, dkg.Ki.get(i)!, ev.rE, A, ctx), `delivery ${i}`);
    assert.ok(openDelivery(a, d).equals(mul(dkg.shares.get(i)!, ev.rE)));
    const wire = deliveryProofToBytes(d.proof);
    assert.equal(wire.length, 80);
    assert.deepEqual(deliveryProofFromBytes(wire), d.proof);
  }
  for (const [i, j] of pairs(3)) {
    const l = lagrangeAtZero([i, j]);
    const S: Point = mul(l.get(i)!, openDelivery(a, ds.get(i)!)).add(mul(l.get(j)!, openDelivery(a, ds.get(j)!)));
    assert.deepEqual(openTransfer(S, ev), sdk, `pair ${i},${j}`);
  }
});

test("delivery: wrong ciphertext, authority, guardian, event or proof bit is refused", () => {
  const dkg = runDkg(params, secureScalar);
  const rE = mul(secureScalar(), H);
  const A = mul(secureScalar(), H);
  const d = deliverPartial(2, dkg.shares.get(2)!, rE, A, ctx);
  const K2 = dkg.Ki.get(2)!;
  assert.ok(verifyDelivery(d, K2, rE, A, ctx));
  assert.ok(!verifyDelivery({ ...d, V: d.V.add(H) }, K2, rE, A, ctx), "V + H");
  assert.ok(!verifyDelivery({ ...d, U: d.U.add(H) }, K2, rE, A, ctx), "U + H");
  assert.ok(!verifyDelivery(d, K2, rE, A.add(H), ctx), "other authority");
  assert.ok(!verifyDelivery(d, dkg.Ki.get(3)!, rE, A, ctx), "other guardian's K_i");
  assert.ok(!verifyDelivery({ ...d, index: 3 }, K2, rE, A, ctx), "other index in the context");
  assert.ok(!verifyDelivery(d, K2, rE.add(H), A, ctx), "other R_e");
  assert.ok(!verifyDelivery(d, K2, rE, A, new Uint8Array(32)), "other event");
  assert.ok(!verifyDelivery({ ...d, proof: { ...d.proof, z2: d.proof.z2 ^ 1n } }, K2, rE, A, ctx), "z2 bit");
});

test("delivery-v1 vectors: TypeScript agrees with the committed file (the Rust contract checks the same file)", () => {
  const v = JSON.parse(readFileSync(new URL("./vectors/delivery-v1.json", import.meta.url), "utf8"));
  for (const c of v.cases) {
    let ok: boolean;
    try {
      const d = { index: c.index, U: pointFromHex(c.U), V: pointFromHex(c.V), proof: deliveryProofFromBytes(fromHex(c.proof)) };
      ok = verifyDelivery(d, pointFromHex(c.Ki), pointFromHex(c.rE), pointFromHex(c.A), fromHex(c.ctx));
    } catch {
      ok = false;
    }
    assert.equal(ok, c.valid, c.name);
  }
});
