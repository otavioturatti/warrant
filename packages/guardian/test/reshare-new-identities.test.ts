/**
 * Offline (audit of Dec 18, P4): the subshares of a redistribution stay on
 * chain sealed to the X25519 key of each new card, so from generation 2 on a
 * guardian's identity.json recomputes its share of every generation it held
 * with that key, and erasing share.json does not erase it. A refresh with the
 * same cards changes nothing about that. docs/KEY_LIFECYCLE.md ("Refresh the
 * shares") therefore refreshes to new identities: each guardian makes a new
 * identity (a new address and a new X25519 key), the redistribution names the
 * three new cards, and each old folder, identity.json included, is destroyed
 * once its command says there is nothing more to do. This test runs that
 * procedure with the guardian command, as the guide writes it.
 */

import assert from "node:assert/strict";
import { mkdtempSync as mkdtempSyncFs, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { TESTNET, parseInstance, type DeployedInstance } from "@warrant/chain";
import { instanceCtx, networkId, openSealed, reshareInfo, toHex } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant } from "../../chain/testing/memory.js";
import { reconstructSecretTestOnly } from "../../core/test/helpers.js";
import { DepartedError, approveReshare, dkgStep, guardianContext, proposeReshare, runNext, type GuardianContext } from "../src/guardian.js";
import { initIdentity, type Identity } from "../src/identity.js";
import { loadShare } from "../src/secrets.js";

const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
const fresh = () => {
  const d = mkdtempSyncFs(join(tmpdir(), "warrant-new-ids-"));
  made.push(d);
  return join(d, "home");
};

function instanceFor(chain: MemoryWarrant, ids: Identity[], previous?: Identity[]): DeployedInstance {
  return parseInstance(
    {
      network: "testnet",
      contract: chain.contractId,
      registry: "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU",
      auditorId: 0,
      token: "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO",
      guardians: ids.map((id, i) => ({ index: i + 1, address: id.address, x25519: `x25519:${toHex(id.box.publicKey)}`, label: id.label })),
      // As update-guardians writes it while the file already lists a redistribution's new guardians.
      ...(previous ? { previousGuardians: previous.map((id, i) => ({ index: i + 1, address: id.address, x25519: `x25519:${toHex(id.box.publicKey)}`, label: id.label })) } : {}),
      labels: {},
      documents: {},
    },
    "memory",
  ) as DeployedInstance;
}

test("P4: a refresh to new identities leaves the new shares out of reach of the old identity.json files", async () => {
  // Homes 0, 1, 2: the three guardians as they are; homes 3, 4, 5: a new identity of each of the same three people.
  const homes = [0, 1, 2, 3, 4, 5].map(() => fresh());
  const ids = (await Promise.all(homes.map((h, i) => initIdentity(h, { label: `p${(i % 3) + 1}${i < 3 ? "" : "-new"}`, fund: async () => "funded" })))).map((r) => r.identity);
  const chain = new MemoryWarrant(ids.slice(0, 3).map((id) => ({ address: id.address, x25519: id.box.publicKey })));
  const transfers = new MemoryTransfers();
  const instance = instanceFor(chain, ids.slice(0, 3));
  const first: GuardianContext[] = [];
  for (let i = 0; i < 3; i += 1) first.push(await guardianContext({ home: homes[i]!, identity: ids[i]!, instance, chain, transfers }));
  for (let round = 0; round < 12; round += 1) {
    const outs = [];
    for (const c of first) outs.push(await dkgStep(c));
    if (outs.every((o) => o.kind === "done")) break;
  }
  const contract = chain.contractId;
  const k = reconstructSecretTestOnly(new Map([[1, loadShare(homes[0]!, contract)!.share], [2, loadShare(homes[1]!, contract)!.share]]));
  // The operator writes the new cards into the instance file; each old folder keeps working with the file it has.
  const updated = instanceFor(chain, ids.slice(3), ids.slice(0, 3));
  const ctx = (i: number, allowDeparted = false) => guardianContext({ home: homes[i]!, identity: ids[i]!, instance: i < 3 ? instance : updated, chain, transfers, allowDeparted });

  const id = await proposeReshare(await ctx(0), ids.slice(3).map((x) => ({ address: x.address, x25519: x.box.publicKey })), () => {});
  await approveReshare(await ctx(1), id, () => {});
  for (let round = 0; round < 6 && (await chain.generation()) < 2; round += 1)
    for (const i of [0, 1, 2, 3, 4, 5]) if ((await chain.generation()) < 2) await runNext(await ctx(i), { waitSeconds: 0, emit: () => {} });
  assert.equal(await chain.generation(), 2);
  // Each new identity's next run adopts the share it confirmed.
  for (const i of [3, 4, 5]) await runNext(await ctx(i), { waitSeconds: 0, emit: () => {} });
  assert.deepEqual(
    (await chain.guardians()).map((g) => g.address),
    ids.slice(3).map((x) => x.address),
  );
  const fresh2 = [3, 4, 5].map((i) => loadShare(homes[i]!, contract)!);
  assert.deepEqual(
    fresh2.map((s) => s.generation),
    [2, 2, 2],
  );
  assert.equal(reconstructSecretTestOnly(new Map([[1, fresh2[0]!.share], [3, fresh2[2]!.share]])), k, "the same key, now held by the new identities");

  // No box of the redistribution opens with an old identity's X25519 key: the old identity.json files recompute no share of generation 2.
  const inst = instanceCtx(networkId(TESTNET.passphrase), contract);
  const r = (await chain.reshareState(id))!;
  let boxes = 0;
  for (const j of r.dealers) {
    const d = (await chain.reshareDealing(id, j))!;
    for (const box of d.shares) {
      const info = reshareInfo(inst, id, r.generation + 1, j, box.to);
      for (const old of ids.slice(0, 3)) assert.throws(() => openSealed(old.box, box.ciphertext, info));
      assert.doesNotThrow(() => openSealed(ids[2 + box.to]!.box, box.ciphertext, info));
      boxes += 1;
    }
  }
  assert.ok(boxes >= 6, `${boxes} boxes checked`);

  // Each old folder: its command says it left and erased the old share, and, with no trail left to publish, that there
  // is nothing more to do (exit code 3): the guide then has the person destroy that folder, identity.json included.
  // With the file it had, nothing is erased: the network's word alone does not erase a share (verification of Dec 20,
  // R3). After git pull (the file of generation 2, the old guardians in previousGuardians) it does.
  const pulled = (i: number, allowDeparted = false) => guardianContext({ home: homes[i]!, identity: ids[i]!, instance: updated, chain, transfers, allowDeparted });
  for (const i of [0, 1, 2]) {
    await assert.rejects(ctx(i), /still lists you as guardian \d: nothing was erased/);
    assert.ok(loadShare(homes[i]!, contract));
    await assert.rejects(pulled(i), (e: unknown) => e instanceof DepartedError);
    assert.equal(loadShare(homes[i]!, contract), null);
    assert.equal(await runNext(await pulled(i, true), { waitSeconds: 0, emit: () => {} }), "nothing-left");
  }
});
