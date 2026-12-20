/**
 * Offline (verification of Dec 20, R3): a guardian's share is erased when it
 * left the set, and only when the instance file (from git) confirms it: the
 * file no longer lists the address, lists it with this computer's key in
 * previousGuardians, and the network's guardians are exactly the file's. The
 * RPC alone (a list without the address and a departedAt) is not enough: with
 * one endpoint for everyone it could erase the three shares, one run each, and
 * k with them. In doubt the command refuses, says why, and erases nothing.
 */

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { Keypair } from "@stellar/stellar-sdk";
import { parseInstance, type DeployedInstance } from "@warrant/chain";
import { toHex } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant } from "../../chain/testing/memory.js";
import { dkgStep, guardianContext, runNext, type GuardianContext } from "../src/guardian.js";
import { initIdentity, type Identity } from "../src/identity.js";
import { errorText, type GuardianEvent } from "../src/messages.js";
import { loadShare } from "../src/secrets.js";

const card = (address: string, x25519: Uint8Array, i: number) => ({ index: i + 1, address, x25519: `x25519:${toHex(x25519)}`, label: `g${i + 1}` });

function instanceFor(chain: MemoryWarrant, guardians: { address: string; x25519: Uint8Array }[], previous?: Identity[]): DeployedInstance {
  return parseInstance(
    {
      network: "testnet",
      contract: chain.contractId,
      registry: "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU",
      auditorId: 0,
      token: "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO",
      guardians: guardians.map((g, i) => card(g.address, g.x25519, i)),
      ...(previous ? { previousGuardians: previous.map((id, i) => card(id.address, id.box.publicKey, i)) } : {}),
      labels: {},
      documents: {},
    },
    "memory",
  ) as DeployedInstance;
}

const files = (home: string, contract: string) => {
  const d = join(home, "instances", contract);
  return existsSync(d) ? readdirSync(d).filter((f) => /^(share|dkg-epoch\d+|pending-share.*|unmatched.*)\.json$/.test(f)).sort() : [];
};

/** The chain as an RPC shows it that says `address` left: another address in its place, and a departure time. */
function lyingAbout(chain: MemoryWarrant, address: string, stranger: string): MemoryWarrant {
  return new Proxy(chain, {
    get(target, prop, recv) {
      if (prop === "guardians") return async () => (await target.guardians()).map((x) => (x.address === address ? { ...x, address: stranger } : x));
      if (prop === "departedAt") return async (a: string) => (a === address ? target.clock - 60 : target.departedAt(a));
      const v = Reflect.get(target, prop, recv);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
}

test("R3: the RPC's word that a guardian left erases nothing unless the instance file confirms it; in doubt the command refuses and says why", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "warrant-departure-anchor-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const homes = [1, 2, 3].map((i) => join(root, `g${i}`));
  const ids = (await Promise.all(homes.map((h, i) => initIdentity(h, { label: `g${i + 1}`, fund: async () => "funded" })))).map((r) => r.identity);
  const chain = new MemoryWarrant(ids.map((id) => ({ address: id.address, x25519: id.box.publicKey })));
  const transfers = new MemoryTransfers();
  const current = ids.map((id) => ({ address: id.address, x25519: id.box.publicKey }));
  const instance = instanceFor(chain, current);
  const ctxs: GuardianContext[] = [];
  for (const [i, id] of ids.entries()) ctxs.push(await guardianContext({ home: homes[i]!, identity: id, instance, chain, transfers }));
  for (let r = 0; r < 6; r += 1) for (const c of ctxs) await dkgStep(c);
  assert.ok(await chain.groupKey());

  for (const g of [0, 1, 2]) {
    const me = ids[g]!;
    const kept = files(homes[g]!, chain.contractId);
    assert.ok(loadShare(homes[g]!, chain.contractId), `guardian ${g + 1} has its share`);
    const stranger = Keypair.random().publicKey();
    const lying = lyingAbout(chain, me.address, stranger);
    const other = Keypair.random().publicKey();
    const replaced = (address: string) => current.map((c, k) => (k === g ? { address, x25519: c.x25519 } : c));
    const cases: [string, DeployedInstance, RegExp][] = [
      // The file from git still lists this guardian (the usual case: the RPC lies, the file is right).
      ["the file still lists you", instance, /the instance file .* still lists you as guardian/],
      // A file that dropped the address but does not say it was a guardian before (no previousGuardians).
      ["no previousGuardians", instanceFor(chain, replaced(stranger)), /does not list you, with this computer.s key, in previousGuardians/],
      // The file confirms a departure, but the network's guardians are not the file's (another address in the slot).
      ["the network is not the file", instanceFor(chain, replaced(other), ids), /the network's guardians are not the ones the instance file lists/],
    ];
    for (const [what, inst, why] of cases) {
      await assert.rejects(guardianContext({ home: homes[g]!, identity: me, instance: inst, chain: lying, transfers }), (e: unknown) => {
        const m = (e as Error).message;
        assert.match(m, /the network says your address .* left the guardians/, what);
        assert.match(m, why, what);
        assert.match(m, /nothing was erased/, what);
        assert.doesNotMatch(errorText("pt", m), /texto técnico em inglês/, `${what}: the Portuguese text`);
        return true;
      });
      assert.deepEqual(files(homes[g]!, chain.contractId), kept, `guardian ${g + 1}, ${what}: nothing erased`);
      assert.ok(loadShare(homes[g]!, chain.contractId), `guardian ${g + 1}, ${what}: the share is still there`);
    }
  }
  // The three shares are all still there: k is not lost, and the real contract never changed.
  for (const [i, id] of ids.entries()) assert.ok((await guardianContext({ home: homes[i]!, identity: id, instance, chain, transfers })).index === i + 1);
});

// R3b (Dec 20): the same word, given only after the context was built (an honest RPC then, a lying one after), reached
// reshareStep's "left" branch, which erased the share with no look at the instance file.
test("R3b: a run whose RPC says, after the context, that the guardian left erases nothing unless the instance file confirms it", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "warrant-departure-anchor-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const homes = [1, 2, 3].map((i) => join(root, `g${i}`));
  const ids = (await Promise.all(homes.map((h, i) => initIdentity(h, { label: `g${i + 1}`, fund: async () => "funded" })))).map((r) => r.identity);
  const chain = new MemoryWarrant(ids.map((id) => ({ address: id.address, x25519: id.box.publicKey })));
  const transfers = new MemoryTransfers();
  const instance = instanceFor(chain, ids.map((id) => ({ address: id.address, x25519: id.box.publicKey })));
  const ctxs: GuardianContext[] = [];
  for (const [i, id] of ids.entries()) ctxs.push(await guardianContext({ home: homes[i]!, identity: id, instance, chain, transfers }));
  for (let r = 0; r < 6; r += 1) for (const c of ctxs) await dkgStep(c);
  assert.ok(await chain.groupKey());

  for (const g of [0, 1, 2]) {
    const me = ids[g]!;
    const kept = files(homes[g]!, chain.contractId);
    // The context is built on honest answers; from then on the RPC says generation 2 started without this address.
    const ctx = await guardianContext({ home: homes[g]!, identity: me, instance, chain, transfers });
    assert.equal(ctx.index, g + 1);
    const stranger = Keypair.random().publicKey();
    const base = lyingAbout(chain, me.address, stranger);
    ctx.chain = new Proxy(base, {
      get(target, prop, recv) {
        if (prop === "generation") return async () => 2;
        if (prop === "generationInfo") return async (n: number) => (n === 2 ? { reshare: 1, guardians: [], verification: [], departedAt: 0 } : chain.generationInfo(n));
        if (prop === "activeReshare") return async () => null;
        const v = Reflect.get(target, prop, recv);
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(target) : v;
      },
    }) as MemoryWarrant;
    const events: GuardianEvent[] = [];
    await runNext(ctx, { waitSeconds: 0, emit: (e) => events.push(e) });
    // Said once in the run (runNext reports a redistribution that cannot go on and goes on with the warrants).
    const said = events.filter((e) => e.kind === "reshare-error").map((e) => (e as { message: string }).message);
    assert.equal(said.length, 1, JSON.stringify(events));
    const m = said[0]!;
    assert.match(m, /the network says your address .* left the guardians/);
    assert.match(m, /the instance file .* still lists you as guardian/);
    assert.match(m, /nothing was erased/);
    assert.doesNotMatch(errorText("pt", m), /texto técnico em inglês/);
    assert.ok(!events.some((e) => e.kind === "reshare-done"), JSON.stringify(events));
    assert.deepEqual(files(homes[g]!, chain.contractId), kept, `guardian ${g + 1}: nothing erased`);
    assert.ok(loadShare(homes[g]!, chain.contractId), `guardian ${g + 1}: the share is still there`);
    assert.equal(ctx.index, g + 1, `guardian ${g + 1}: still a guardian on this computer`);
  }
  for (const [i, id] of ids.entries()) assert.ok((await guardianContext({ home: homes[i]!, identity: id, instance, chain, transfers })).index === i + 1);
});
