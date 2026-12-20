/**
 * Offline (audit of Dec 18, K2): answering a DKG complaint reveals f_me(by)
 * in clear. The command never answers a complaint "by" itself, which the
 * contract never makes, and reveals at most one point of its polynomial per
 * epoch, written down before it goes out: a lying RPC that shows complaints
 * that do not exist learns one point of each line at most, never a_j0. Since
 * the verification of Dec 20 it answers only complaints the accuser signed
 * (dkg-complaint-signed.test.ts); here the complaints are signed by the
 * guardians named, as a real complaint is, to test the limit of one point.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import type { Keypair } from "@stellar/stellar-sdk";
import { addrVal, parseInstance, u32Val, type DeployedInstance } from "@warrant/chain";
import { bytesToBigInt, toHex } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant, signedInvocation } from "../../chain/testing/memory.js";
import { dkgStep, guardianContext, runDkg } from "../src/guardian.js";
import { initIdentity, loadIdentity } from "../src/identity.js";
import { render, type GuardianEvent } from "../src/messages.js";

const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

async function setup() {
  const root = mkdtempSync(join(tmpdir(), "warrant-reveal-"));
  made.push(root);
  const homes = [1, 2, 3].map((i) => join(root, `g${i}`));
  const ids = await Promise.all(homes.map((h, i) => initIdentity(h, { label: `g${i + 1}`, fund: async () => "funded" })));
  const chain = new MemoryWarrant(ids.map((r) => ({ address: r.identity.address, x25519: r.identity.box.publicKey })));
  const instance = parseInstance(
    {
      network: "testnet",
      contract: chain.contractId,
      registry: "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU",
      auditorId: 0,
      token: "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO",
      guardians: ids.map((r, i) => ({ index: i + 1, address: r.identity.address, x25519: `x25519:${toHex(r.identity.box.publicKey)}`, label: `g${i + 1}` })),
      labels: {},
      documents: {},
    },
    "memory",
  ) as DeployedInstance;
  const transfers = new MemoryTransfers();
  const proc = async (i: number, c: MemoryWarrant = chain) => guardianContext({ home: homes[i - 1]!, identity: loadIdentity(homes[i - 1]!)!, instance, chain: c, transfers });
  // Rounds 1 and 2 on the real chain; nobody confirms yet.
  for (const i of [1, 2, 3]) await dkgStep(await proc(i));
  for (const i of [1, 2, 3]) await dkgStep(await proc(i));
  return { chain, proc, keys: ids.map((r) => r.identity.keypair) };
}

/** An RPC that shows guardian `me` an open complaint against it, by each of `bys` in turn (signed by that guardian), and keeps the answers. */
function lying(chain: MemoryWarrant, keys: Keypair[], me: number, bys: number[], revealed: Map<number, Map<number, bigint>>, failFirst = false): MemoryWarrant {
  const queue = [...bys];
  let fail = failFirst;
  return new Proxy(chain, {
    get(t, p, r) {
      if (p === "dkgStatus")
        return async (epoch: number) => {
          const s = await t.dkgStatus(epoch);
          const by = queue[0];
          return by === undefined ? s : { ...s, complaints: [{ by, against: me, filedAt: t.clock, outcome: "Open", share: null }] };
        };
      if (p === "complaintTx")
        return async (e: number, by: number, against: number) => ({ envelope: signedInvocation(keys[by - 1]!, t.contractId, "complain", [u32Val(e), addrVal(keys[by - 1]!.publicKey()), u32Val(against)]), ledger: 1 });
      if (p === "answerComplaint")
        return async (_k: unknown, _e: number, by: number, share: Uint8Array) => {
          const m = revealed.get(me) ?? new Map<number, bigint>();
          m.set(by, bytesToBigInt(share));
          revealed.set(me, m);
          if (fail) {
            fail = false;
            throw new Error("connection lost");
          }
          queue.shift();
          return { hash: "00".repeat(32), ledger: 1, feeCharged: 100n, instructions: 1 };
        };
      const v = Reflect.get(t, p, r);
      return typeof v === "function" ? v.bind(t) : v;
    },
  });
}

test("K2: the command never answers a complaint by itself, and reveals at most one point of its polynomial per epoch", async () => {
  const { chain, proc, keys } = await setup();
  const revealed = new Map<number, Map<number, bigint>>();
  for (const [me, bys] of [
    [1, [1, 2, 3]],
    [2, [3, 1]],
    [3, [1, 2]],
  ] as const) {
    const rpc = lying(chain, keys, me, [...bys], revealed);
    for (let n = 0; n < 3; n += 1) await dkgStep(await proc(me, rpc));
  }
  assert.deepEqual([...(revealed.get(1)?.keys() ?? [])], [], "guardian 1 did not answer a complaint by itself, nor the one shown after it");
  assert.deepEqual([...revealed.get(2)!.keys()], [3], "guardian 2 revealed one point only");
  assert.deepEqual([...revealed.get(3)!.keys()], [1], "guardian 3 revealed one point only");
});

test("K2: a refused second answer is said once, and the same answer goes out again after a failed send", async () => {
  const { chain, proc, keys } = await setup();
  const revealed = new Map<number, Map<number, bigint>>();
  // The first answer (to guardian 2) fails on the way: the next step sends the same value to the same complainer.
  const rpc = lying(chain, keys, 1, [2, 3], revealed, true);
  await assert.rejects(dkgStep(await proc(1, rpc)), /connection lost/);
  const first = revealed.get(1)!.get(2);
  const again = await dkgStep(await proc(1, rpc));
  assert.deepEqual([again.kind, again.kind === "acted" && again.step], ["acted", "answer"]);
  assert.equal(revealed.get(1)!.get(2), first);
  // A complaint by guardian 3 is then refused: answering it would make f_1 public.
  const events: GuardianEvent[] = [];
  const ctx = await proc(1, rpc);
  assert.equal(await runDkg(ctx, { waitSeconds: 0, emit: (e) => events.push(e), sleep: async () => {} }), "waiting");
  assert.deepEqual([...revealed.get(1)!.keys()], [2]);
  const refused = events.filter((e) => e.kind === "dkg-answer-refused");
  assert.equal(refused.length, 1, JSON.stringify(events));
  assert.match(render("en", refused[0]!), /guardian 3 complains against you in epoch 1, but this computer already revealed a point of its polynomial \(to guardian 2\)/);
  assert.match(render("pt", refused[0]!), /já revelou um ponto/);
});
