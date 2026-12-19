/**
 * Offline (audit of Dec 18, K3): a FROST nonce pair answers one challenge,
 * ever. The response is written down, and the secret nonces erased, in one
 * atomic write before it goes out; a later run that sees another signer set
 * (a lying RPC, say) does not answer again, and the same response goes out
 * again only for the same session and signer set.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { parseInstance, type DeployedInstance } from "@warrant/chain";
import { H, bytesToBigInt, mul, pointToBytes, secureScalar, toHex } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant } from "../../chain/testing/memory.js";
import { dkgStep, guardianContext, popStep } from "../src/guardian.js";
import { initIdentity, loadIdentity } from "../src/identity.js";
import { loadPopNonces } from "../src/secrets.js";

const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

async function setup() {
  const root = mkdtempSync(join(tmpdir(), "warrant-nonce-"));
  made.push(root);
  const homes = [1, 2, 3].map((i) => join(root, `g${i}`));
  const ids = await Promise.all(homes.map((h, i) => initIdentity(h, { label: `g${i + 1}`, fund: async () => "funded" })));
  const chain = new MemoryWarrant(
    ids.map((r) => ({ address: r.identity.address, x25519: r.identity.box.publicKey })),
    undefined,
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
      guardians: ids.map((r, i) => ({ index: i + 1, address: r.identity.address, x25519: `x25519:${toHex(r.identity.box.publicKey)}`, label: `g${i + 1}` })),
      labels: {},
      documents: {},
    },
    "memory",
  ) as DeployedInstance;
  const transfers = new MemoryTransfers();
  const proc = async (i: number, c: MemoryWarrant = chain) => guardianContext({ home: homes[i - 1]!, identity: loadIdentity(homes[i - 1]!)!, instance, chain: c, transfers });
  for (let r = 0; r < 6; r += 1) for (const i of [1, 2, 3]) await dkgStep(await proc(i));
  // Guardians 1 and 2 commit on the real chain: the signer set is {1, 2}.
  for (const i of [1, 2]) {
    const c = await popStep(await proc(i));
    assert.equal(c.kind === "acted" && c.step, "commit");
  }
  return { homes, chain, proc };
}

/** An RPC that answers pop_state with guardian 1's real commitment next to `fake()` and keeps every response it is handed. */
function lyingPop(chain: MemoryWarrant, fake: () => { guardian: number; d: Uint8Array; e: Uint8Array }, captured: bigint[]): MemoryWarrant {
  return new Proxy(chain, {
    get(t, p, r) {
      if (p === "popState")
        return async (epoch: number) => {
          const ps = (await t.popState(epoch))!;
          const mine = ps.commitments.find((c) => c.guardian === 1)!;
          const other = fake();
          return { ...ps, commitments: [mine, other], signers: [1, other.guardian], responses: [] };
        };
      if (p === "popRespond")
        return async (_s: unknown, _e: number, s: Uint8Array) => {
          captured.push(bytesToBigInt(s));
          return { hash: "00".repeat(32), ledger: 1, feeCharged: 100n, instructions: 1, accepted: true };
        };
      const v = Reflect.get(t, p, r);
      return typeof v === "function" ? v.bind(t) : v;
    },
  });
}

test("K3: popStep never answers two different challenges with the same nonce pair", async () => {
  const { homes, chain, proc } = await setup();
  const captured: bigint[] = [];
  const point = () => pointToBytes(mul(secureScalar(), H));
  for (const other of [2, 3, 2]) {
    const rpc = lyingPop(chain, () => ({ guardian: other, d: point(), e: point() }), captured);
    await popStep(await proc(1, rpc));
  }
  assert.equal(captured.length, 1, "one response for one nonce pair");
  // The secret nonces are gone from the disk once they answered.
  const stored = loadPopNonces(homes[0]!, chain.contractId, 1)!;
  assert.equal(stored.answered?.s, captured[0]);
  assert.equal(stored.nonces.d, 0n);
  assert.equal(stored.nonces.e, 0n);
});

test("K3: a response that did not land goes out again, the same, for the same session and signer set; the proof completes", async () => {
  const { chain, proc } = await setup();
  const sent: bigint[] = [];
  let fail = true;
  const flaky = new Proxy(chain, {
    get(t, p, r) {
      if (p === "popRespond")
        return async (signer: Parameters<MemoryWarrant["popRespond"]>[0], epoch: number, s: Uint8Array) => {
          sent.push(bytesToBigInt(s));
          if (fail) {
            fail = false;
            throw new Error("connection lost");
          }
          return t.popRespond(signer, epoch, s);
        };
      const v = Reflect.get(t, p, r);
      return typeof v === "function" ? v.bind(t) : v;
    },
  });
  await assert.rejects(popStep(await proc(1, flaky)), /connection lost/);
  const again = await popStep(await proc(1, flaky));
  assert.equal(again.kind === "acted" && again.step, "respond");
  assert.equal(sent.length, 2);
  assert.equal(sent[0], sent[1], "the same response");
  const two = await popStep(await proc(2));
  assert.equal(two.kind === "acted" && two.step, "respond");
  assert.ok(await chain.popProof(1), "the proof exists");
});
