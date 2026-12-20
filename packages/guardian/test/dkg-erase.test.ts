/**
 * Offline (audit of Dec 18, P5): the DKG polynomial (dkg-epoch<e>.json) is
 * as good as the share it made, with the round 2 boxes on chain. It is
 * erased once the key exists for every epoch but the key's own (failed
 * epochs included), with the key's own as soon as the share is stored, and
 * all of them when the guardian leaves the set or a redistribution replaces
 * the generation, even for a guardian that never stored a share.
 */

import assert from "node:assert/strict";
import { existsSync, mkdtempSync as mkdtempSyncFs, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { DKG_STEP_WINDOW, parseInstance, type DeployedInstance } from "@warrant/chain";
import { toHex } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant } from "../../chain/testing/memory.js";
import { DepartedError, approveReshare, dkgStep, guardianContext, proposeReshare, runNext } from "../src/guardian.js";
import { initIdentity, type Identity } from "../src/identity.js";
import { coefficientsFor } from "../src/secrets.js";

const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
const fresh = () => {
  const d = mkdtempSyncFs(join(tmpdir(), "warrant-dkgerase-"));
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

const polynomials = (home: string, contract: string) => {
  const d = join(home, "instances", contract);
  return existsSync(d) ? readdirSync(d).filter((f) => /^dkg-epoch\d+\.json$/.test(f)) : [];
};

test("P5: a guardian that stayed silent at the confirmation and then left keeps no DKG polynomial", async () => {
  const homes = [fresh(), fresh(), fresh(), fresh()];
  const ids = (await Promise.all(homes.map((h, i) => initIdentity(h, { label: `g${i + 1}`, fund: async () => "funded" })))).map((r) => r.identity);
  const chain = new MemoryWarrant(ids.slice(0, 3).map((id) => ({ address: id.address, x25519: id.box.publicKey })));
  const transfers = new MemoryTransfers();
  const instance = instanceFor(chain, ids.slice(0, 3));
  const updated = instanceFor(chain, [ids[0]!, ids[1]!, ids[3]!], ids.slice(0, 3));
  const ctxOf = (i: number, inst = instance) => guardianContext({ home: homes[i]!, identity: ids[i]!, instance: inst, chain, transfers });
  // Rounds 1 and 2 for everyone; then guardian 3's computer is off.
  for (let round = 0; round < 6 && (await chain.dkgStatus(1)).shared.length < 3; round += 1) for (const i of [0, 1, 2]) await dkgStep(await ctxOf(i));
  for (let round = 0; round < 3; round += 1) for (const i of [0, 1]) await dkgStep(await ctxOf(i));
  chain.clock += DKG_STEP_WINDOW + 1;
  await dkgStep(await ctxOf(0)); // dkg_timeout: two confirmations, the key is made without guardian 3
  assert.ok(await chain.groupKey());
  assert.deepEqual(polynomials(homes[2]!, chain.contractId), ["dkg-epoch1.json"]);
  // Guardians 1 and 2 replace the silent guardian 3 by a guardian 4.
  const cards = [ids[0]!, ids[1]!, ids[3]!].map((x) => ({ address: x.address, x25519: x.box.publicKey }));
  await proposeReshare(await ctxOf(0), cards, () => {});
  await approveReshare(await ctxOf(1, updated), 1, () => {});
  for (let round = 0; round < 4 && (await chain.generation()) < 2; round += 1)
    for (const i of [0, 1, 3]) if ((await chain.generation()) < 2) await runNext(await ctxOf(i, updated), { waitSeconds: 0, emit: () => {} });
  assert.equal(await chain.generation(), 2);
  // Guardian 3 comes back: it is told it left, and its polynomial is gone with the rest.
  await assert.rejects(ctxOf(2, updated), (e: unknown) => e instanceof DepartedError);
  assert.deepEqual(polynomials(homes[2]!, chain.contractId), []);
  // The guardians that stay keep none either.
  for (const i of [0, 1, 3]) assert.deepEqual(polynomials(homes[i]!, chain.contractId), [], `guardian ${i + 1}`);
});

test("P5: once the key exists, the polynomials of every other epoch (a failed one, say) are erased", async () => {
  const homes = [fresh(), fresh(), fresh()];
  const ids = (await Promise.all(homes.map((h, i) => initIdentity(h, { label: `g${i + 1}`, fund: async () => "funded" })))).map((r) => r.identity);
  const chain = new MemoryWarrant(ids.map((id) => ({ address: id.address, x25519: id.box.publicKey })));
  const transfers = new MemoryTransfers();
  const instance = instanceFor(chain, ids);
  // A polynomial left from an epoch that failed (epoch 7 here, as a stand-in).
  coefficientsFor(homes[0]!, chain.contractId, 7, 1);
  for (let round = 0; round < 8; round += 1) for (const i of [0, 1, 2]) await dkgStep(await guardianContext({ home: homes[i]!, identity: ids[i]!, instance, chain, transfers }));
  assert.equal((await chain.dkgStatus(1)).phase, "Confirmed");
  for (const h of homes) assert.deepEqual(polynomials(h, chain.contractId), []);
});
