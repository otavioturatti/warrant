/**
 * Offline (verification of Dec 20, N1): the network says which guardian holds
 * which index, but the X25519 keys that round 2 of the DKG is sealed to are
 * the instance file's. A lying RPC that shows a redistribution (active, or
 * cancelled) whose cards are the instance file's, with its own X25519 keys for
 * the other guardians, gets no box it can open: the command refuses a
 * redistribution reported before the key exists, takes "the file already lists
 * the new guardians" only when the file keeps the current ones in
 * previousGuardians, and seals only to the file's keys.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { TESTNET, parseInstance, x25519FromText, type DeployedInstance, type ReshareState } from "@warrant/chain";
import { be32, concat, dkgCtx, instanceCtx, networkId, openSealed, sealTo, toHex, x25519Keypair } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant } from "../../chain/testing/memory.js";
import { dkgStep, guardianContext, proposeReshare, type GuardianContext } from "../src/guardian.js";
import { initIdentity, type Identity } from "../src/identity.js";

const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
const fresh = () => {
  const d = mkdtempSync(join(tmpdir(), "warrant-rpc-keys-"));
  made.push(d);
  return join(d, "home");
};

const entry = (id: Identity, i: number, key = id.box.publicKey) => ({ index: i + 1, address: id.address, x25519: `x25519:${toHex(key)}`, label: id.label });

function instanceFor(chain: MemoryWarrant, ids: Identity[], previous?: ReturnType<typeof entry>[]): DeployedInstance {
  return parseInstance(
    {
      network: "testnet",
      contract: chain.contractId,
      registry: "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU",
      auditorId: 0,
      token: "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO",
      guardians: ids.map((id, i) => entry(id, i)),
      ...(previous ? { previousGuardians: previous } : {}),
      labels: {},
      documents: {},
    },
    "memory",
  ) as DeployedInstance;
}

async function identities(n: number) {
  const homes = Array.from({ length: n }, () => fresh());
  const ids = (await Promise.all(homes.map((h, i) => initIdentity(h, { label: `g${i + 1}`, fund: async () => "funded" })))).map((r) => r.identity);
  return { homes, ids };
}

const dkgInfo = (contract: string, epoch: number, dealer: number, to: number) =>
  concat(new TextEncoder().encode("WARRANT_DKG_SHARE_V1"), dkgCtx(instanceCtx(networkId(TESTNET.passphrase), contract), epoch), be32(dealer), be32(to));

/** Every round 2 box on chain that opens with one of the RPC's keys. */
async function opened(chain: MemoryWarrant, evil: ReturnType<typeof x25519Keypair>[]): Promise<string[]> {
  const out: string[] = [];
  for (const j of [1, 2, 3]) {
    const d = await chain.dealing(1, j);
    for (const s of d?.shares ?? []) {
      try {
        openSealed(evil[s.to - 1]!, s.ciphertext, dkgInfo(chain.contractId, 1, j, s.to));
        out.push(`f_${j}(${s.to})`);
      } catch {
        // sealed to the guardian's own key: the RPC cannot open it
      }
    }
  }
  return out;
}

for (const via of ["active", "stale"] as const) {
  test(`N1 (${via}): an RPC that shows a ${via === "active" ? "redistribution in progress" : "cancelled redistribution"} with the instance file's cards and its own keys for the other guardians gets no DKG box it can open`, async () => {
    const { homes, ids } = await identities(3);
    const chain = new MemoryWarrant(ids.map((id) => ({ address: id.address, x25519: id.box.publicKey })));
    const transfers = new MemoryTransfers();
    const instance = instanceFor(chain, ids);
    const evil = [0, 1, 2].map(() => x25519Keypair());
    const fileCards = instance.guardians.map((f) => ({ address: f.address, x25519: x25519FromText(f.x25519) }));
    const fake = (phase: string): ReshareState =>
      ({ id: 1, generation: 1, newGuardians: fileCards, phase, approvals: [1, 2], dealt: [], dealers: [], confirmed: [], proposedAt: chain.clock, updatedAt: chain.clock, verification: [] }) as unknown as ReshareState;
    const lying = (who: number) =>
      new Proxy(chain, {
        get(target, prop, recv) {
          if (prop === "guardians") return async () => (await target.guardians()).map((g) => (g.index === who ? g : { ...g, x25519: evil[g.index - 1]!.publicKey }));
          if (prop === "activeReshare" && via === "active") return async () => fake("Voting");
          if (prop === "reshareState" && via === "stale") return async (id: number) => (id === 1 ? fake("Cancelled") : null);
          // The guardian reads its own box: the RPC opens it with its key and seals it again to the guardian's real key.
          if (prop === "dealing")
            return async (epoch: number, j: number) => {
              const d = await target.dealing(epoch, j);
              if (!d) return d;
              const info = dkgInfo(target.contractId, epoch, j, who);
              return { ...d, shares: d.shares.map((s) => (s.to !== who ? s : { ...s, ciphertext: sealTo(ids[who - 1]!.box.publicKey, openSealed(evil[who - 1]!, s.ciphertext, info), info) })) };
            };
          const v = Reflect.get(target, prop, recv);
          return typeof v === "function" ? v.bind(target) : v;
        },
      });
    const refusals: string[] = [];
    for (let round = 0; round < 12 && (await chain.dkgStatus(1)).phase !== "Confirmed"; round += 1)
      for (const i of [1, 2, 3]) {
        try {
          await dkgStep(await guardianContext({ home: homes[i - 1]!, identity: ids[i - 1]!, instance, chain: lying(i), transfers }));
        } catch (err) {
          refusals.push((err as Error).message);
        }
      }
    assert.deepEqual(await opened(chain, evil), [], "no round 2 box opens with the RPC's keys");
    assert.ok(refusals.length > 0, "the command refused the lying RPC");
    const why = via === "active" ? /^the network reports redistribution 1, but this instance has no key yet/ : /^the instance file memory does not match the contract's guardian/;
    for (const r of refusals) assert.match(r, why);
  });
}

test("N1: round 2 of the DKG seals only to the instance file's keys; a guardian list that differs from the file is refused before anything is sealed", async () => {
  const { homes, ids } = await identities(3);
  const chain = new MemoryWarrant(ids.map((id) => ({ address: id.address, x25519: id.box.publicKey })));
  const transfers = new MemoryTransfers();
  const instance = instanceFor(chain, ids);
  const ctx = (i: number) => guardianContext({ home: homes[i - 1]!, identity: ids[i - 1]!, instance, chain, transfers });
  for (const i of [1, 2, 3]) await dkgStep(await ctx(i));
  // A context whose list of guardians was read again from the network (as after a redistribution) and now differs from the file.
  const evil = [0, 1, 2].map(() => x25519Keypair());
  const c1: GuardianContext = await ctx(1);
  c1.guardians = c1.guardians.map((g) => (g.index === 1 ? g : { ...g, x25519: evil[g.index - 1]!.publicKey }));
  await assert.rejects(dkgStep(c1), /^Error: refusing to seal for the guardians: the network's guardian 2 is not the one the instance file memory lists/);
  assert.equal((await chain.dealing(1, 1))!.shares.length, 0, "guardian 1 posted no round 2");
  assert.deepEqual(await opened(chain, evil), []);
  // The honest context goes on.
  await dkgStep(await ctx(1));
  assert.equal((await chain.dealing(1, 1))!.shares.length, 2);
});

test("N1: an instance file that already lists the new guardians is taken only with the current ones in previousGuardians", async () => {
  const { homes, ids } = await identities(4);
  const chain = new MemoryWarrant(ids.slice(0, 3).map((id) => ({ address: id.address, x25519: id.box.publicKey })));
  const transfers = new MemoryTransfers();
  const instance = instanceFor(chain, ids.slice(0, 3));
  const ctxs: GuardianContext[] = [];
  for (let i = 0; i < 3; i += 1) ctxs.push(await guardianContext({ home: homes[i]!, identity: ids[i]!, instance, chain, transfers }));
  for (let round = 0; round < 12; round += 1) {
    const outs = [];
    for (const c of ctxs) outs.push(await dkgStep(c));
    if (outs.every((o) => o.kind === "done")) break;
  }
  const next = [ids[0]!, ids[1]!, ids[3]!];
  await proposeReshare(ctxs[0]!, next.map((x) => ({ address: x.address, x25519: x.box.publicKey })), () => {});
  const ctx = (inst: DeployedInstance, i = 0) => guardianContext({ home: homes[i]!, identity: ids[i]!, instance: inst, chain, transfers });
  // The new guardians alone: the file does not say who the current ones are.
  await assert.rejects(ctx(instanceFor(chain, next)), /^Error: the instance file memory does not match the contract's guardian 3/);
  // previousGuardians that are not the network's current guardians (another key for guardian 2).
  const other = x25519Keypair();
  await assert.rejects(ctx(instanceFor(chain, next, ids.slice(0, 3).map((x, i) => entry(x, i, i === 1 ? other.publicKey : x.box.publicKey)))), /^Error: the instance file memory does not match the contract's guardian 2/);
  // The file as update-guardians writes it during a redistribution.
  const written = instanceFor(chain, next, ids.slice(0, 3).map((x, i) => entry(x, i)));
  assert.equal((await ctx(written)).index, 1);
  assert.equal((await ctx(written, 3)).joining?.index, 3);
});
