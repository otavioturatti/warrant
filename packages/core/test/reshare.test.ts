import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  H,
  N,
  combineSubshares,
  dealReshare,
  fromHex,
  mul,
  openSealed,
  pointFromHex,
  pointHex,
  reshareInfo,
  reshareVerification,
  scalarToBytes,
  sealTo,
  secureScalar,
  toHex,
  verifySubshare,
  x25519Keypair,
} from "../src/index.js";
import { pairs, reconstructSecretTestOnly, runDkg } from "./helpers.js";

const params = { n: 3, t: 2, ctx: new TextEncoder().encode("reshare.test") };

test("reshare: every dealer set gives new shares of the same key, on the line through K'_i", () => {
  const dkg = runDkg(params, secureScalar);
  const dealings = [1, 2, 3].map((j) => dealReshare(j, dkg.shares.get(j)!));
  for (const d of [[1, 2], [1, 3], [2, 3], [1, 2, 3]]) {
    const used = dealings.filter((x) => d.includes(x.dealer));
    for (const x of used) assert.ok(x.b0.equals(dkg.Ki.get(x.dealer)!), "b0 is K_j");
    const Kp = reshareVerification(dkg.K, used);
    const shares = new Map<number, bigint>();
    for (let i = 1; i <= 3; i += 1) {
      const received = new Map(used.map((x) => [x.dealer, x.subshares.get(i)!] as const));
      const k = combineSubshares(i, used, received);
      assert.ok(mul(k, H).equals(Kp[i - 1]!), `K'_${i} over D = {${d}}`);
      assert.notEqual(k, dkg.shares.get(i), "the share changed");
      shares.set(i, k);
    }
    for (const [i, j] of pairs(3)) {
      const k = reconstructSecretTestOnly(new Map([[i, shares.get(i)!], [j, shares.get(j)!]]));
      assert.ok(mul(k, H).equals(dkg.K), `new guardians ${i} and ${j} still open K`);
    }
  }
});

test("reshare: a wrong subshare, a missing one and a b0 off the old line are caught", () => {
  const dkg = runDkg(params, secureScalar);
  const dealings = [1, 2].map((j) => dealReshare(j, dkg.shares.get(j)!));
  const good = new Map(dealings.map((x) => [x.dealer, x.subshares.get(3)!] as const));
  assert.equal(verifySubshare(dealings[0]!, 3, good.get(1)! + 1n), false);
  assert.equal(verifySubshare(dealings[0]!, 2, good.get(1)!), false, "a subshare checks only for its recipient");
  assert.equal(verifySubshare(dealings[0]!, 3, N), false);
  assert.throws(() => combineSubshares(3, dealings, new Map([...good, [1, good.get(1)! + 1n]])), /does not match/);
  assert.throws(() => combineSubshares(3, dealings, new Map([[1, good.get(1)!]])), /exactly one subshare/);
  assert.throws(() => combineSubshares(3, dealings.slice(0, 1), new Map([[1, good.get(1)!]])), /at least two/);
  // A dealer that shares something other than its k_j: the dealings do not interpolate to K.
  const rogue = dealReshare(2, secureScalar());
  assert.throws(() => reshareVerification(dkg.K, [dealings[0]!, rogue]), /do not interpolate/);
});

test("reshare: a subshare box opens only under its redistribution, dealer and recipient", () => {
  const me = x25519Keypair();
  const instance = new Uint8Array(88).fill(7);
  const box = sealTo(me.publicKey, scalarToBytes(12345n), reshareInfo(instance, 1, 2, 3));
  assert.deepEqual(openSealed(me, box, reshareInfo(instance, 1, 2, 3)), scalarToBytes(12345n));
  for (const [id, dealer, to] of [[2, 2, 3], [1, 1, 3], [1, 2, 1]] as const) {
    assert.throws(() => openSealed(me, box, reshareInfo(instance, id, dealer, to)));
  }
  assert.equal(toHex(reshareInfo(instance, 1, 2, 3)).slice(0, 36), toHex(new TextEncoder().encode("WARRANT_RESHARE_V1")));
});

test("reshare-v1 vectors: TypeScript agrees with the committed file (the Rust contract checks the same file)", () => {
  const v = JSON.parse(readFileSync(new URL("./vectors/reshare-v1.json", import.meta.url), "utf8"));
  const K = pointFromHex(v.key);
  for (const c of v.cases) {
    const ds = (c.dealers as number[]).map((dealer, k) => ({ dealer, b0: pointFromHex(c.b0[k]), b1: pointFromHex(c.b1[k]) }));
    if (c.verification === null) {
      assert.throws(() => reshareVerification(K, ds), c.name);
      continue;
    }
    assert.deepEqual(reshareVerification(K, ds).map(pointHex), c.verification, c.name);
    for (const d of ds) assert.equal(pointHex(d.b0), v.oldVerification[d.dealer - 1], `${c.name}: b0 is K_j`);
  }
  const s = v.sealInfo;
  assert.equal(toHex(reshareInfo(fromHex(s.instance), s.id, s.dealer, s.to)), s.info);
});
