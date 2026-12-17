/**
 * A warrant for one record of the sealed register, end to end against the
 * in-memory Warrant contract of packages/chain/testing: the DKG run by the
 * guardian code from three home folders, the register sealed to the group
 * key and anchored, a warrant naming one record, the guardians' review,
 * approvals and encrypted deliveries, the authority's opening, and the
 * public trail (reveal_scope, publish_delivery, challenge_item). The same
 * steps run on testnet in npm run example:records.
 *
 * Run: npm run test:examples
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { Keypair } from "@stellar/stellar-sdk";
import { H, mul, pointFromBytes, pointToBytes, secureScalar, toHex } from "@warrant/core";

import { MemoryWarrant } from "../../../packages/chain/testing/memory.js";
import { createAuthority, openWarrant, publishTrail, registerAuthority } from "../../../packages/cli/src/authority-core.js";
import { dkgStep, guardianContext, type GuardianContext } from "../../../packages/guardian/src/guardian.js";
import { initIdentity } from "../../../packages/guardian/src/identity.js";
import { anchorName, scopeItemFor } from "../src/anchor.js";
import { FICTITIOUS_BENEFICIARIES, assertFictitious, decodeBeneficiary, encodeBeneficiary } from "../src/beneficiary.js";
import { openRecordWarrant, stillSealed } from "../src/record-authority.js";
import { NO_TRANSFERS, approveRecordWarrant, deliverRecordWarrant, registerInstance, reviewRecordWarrant, type RegisterView } from "../src/record-guardian.js";
import { NotEnoughPartialsError, registerDigest, sealRecord, sealRegister, type SealedRegister } from "../src/records.js";
import { MemoryAnchors } from "./helpers.js";

const made: string[] = [];
const fresh = (): string => {
  const d = mkdtempSync(join(tmpdir(), "warrant-records-"));
  made.push(d);
  return d;
};
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

const LABELS = ["the paying organization", "the auditor", "the public prosecutor"];

async function setup() {
  const homes = [fresh(), fresh(), fresh()];
  const ids = await Promise.all(homes.map((h, i) => initIdentity(h, { label: LABELS[i]!, fund: async () => "funded" })));
  const chain = new MemoryWarrant(ids.map((r) => ({ address: r.identity.address, x25519: r.identity.box.publicKey })));
  const instance = registerInstance({
    contract: chain.contractId,
    registry: chain.registryId,
    guardians: ids.map((r, i) => ({ index: i + 1, address: r.identity.address, x25519: `x25519:${toHex(r.identity.box.publicKey)}`, label: LABELS[i]! })),
  });
  const ctxs: GuardianContext[] = [];
  for (const [i, r] of ids.entries()) ctxs.push(await guardianContext({ home: homes[i]!, identity: r.identity, instance, chain, transfers: NO_TRANSFERS }));
  for (let round = 0; round < 12; round += 1) {
    const outs = [];
    for (const c of ctxs) outs.push(await dkgStep(c));
    if (outs.every((o) => o.kind === "done")) break;
  }
  const gk = await chain.groupKey();
  assert.ok(gk, "the DKG did not finish");

  for (const b of FICTITIOUS_BENEFICIARIES) assertFictitious(b);
  const register = sealRegister(pointFromBytes(gk.key), FICTITIOUS_BENEFICIARIES.map(encodeBeneficiary));
  const organization = Keypair.random().publicKey();
  const anchors = new MemoryAnchors();
  const anchorTx = anchors.add(organization, anchorName(register.id), registerDigest(register));
  const view: RegisterView = { register, organization, anchors };

  const auth = createAuthority(fresh(), "Example Court, testnet fiction");
  await registerAuthority(chain, auth);
  instance.labels[auth.address] = auth.label;
  const open = async (items: Parameters<typeof openWarrant>[2]["items"], order: string) => {
    const legal = `Example Court, testnet fiction: ${order}`;
    const w = await openWarrant(chain, auth, { items, legalText: legal, noticeIn: 90, expiresIn: 80 });
    instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;
    return w.id;
  };
  return { chain, ctxs, register, organization, anchors, anchorTx, view, auth, open };
}

test("a warrant for one record: two guardians open it, one delivery is not enough, the other records stay sealed, the trail is published", async () => {
  const { chain, ctxs, register, anchorTx, view, auth, open } = await setup();
  const id = await open([scopeItemFor(register, anchorTx, 1)], "order records/1, suspected duplicate benefit");

  // The auditor and the prosecutor review and approve; the paying organization takes no part.
  for (const g of [ctxs[1]!, ctxs[2]!]) {
    const rv = await reviewRecordWarrant(g, id, view);
    assert.ok(rv.allOk, JSON.stringify(rv.checks.filter((c) => !c.ok)));
    assert.ok(rv.checks.some((c) => c.what === "record" && c.ok));
    await approveRecordWarrant(g, id, view);
  }
  assert.equal((await chain.warrant(id))!.decision, "Approved");

  await deliverRecordWarrant(ctxs[1]!, id, view);
  await assert.rejects(openRecordWarrant(chain, auth, id, register), NotEnoughPartialsError, "one delivery must not open the record");

  await deliverRecordWarrant(ctxs[2]!, id, view);
  const o = await openRecordWarrant(chain, auth, id, register);
  assert.deepEqual(o.deliveries.map((d) => [d.guardian, d.proofsOk]), [
    [2, true],
    [3, true],
  ]);
  assert.equal(o.opened.length, 1);
  assert.equal(o.opened[0]!.index, 1);
  assert.deepEqual(o.opened[0]!.used, [2, 3]);
  assert.deepEqual(decodeBeneficiary(o.opened[0]!.payload), FICTITIOUS_BENEFICIARIES[1]);
  assert.deepEqual(stillSealed(o.opened[0]!.S, register, 1), [0, 2]);
  assert.deepEqual([...(await chain.warrant(id))!.delivered].sort(), [2, 3]);

  // At the notice date the trail goes public: the scope names one record, by its anchor and index.
  chain.clock += 100;
  await publishTrail(chain, auth, id);
  const scope = await chain.scope(id);
  assert.equal(scope!.items.length, 1);
  assert.equal(toHex(scope!.items[0]!.event.txHash), toHex(anchorTx));
  assert.equal(scope!.items[0]!.event.eventIndex, 1);
  assert.equal(toHex(scope!.items[0]!.rE), toHex(register.records[1]!.R));
  for (const g of [2, 3]) assert.equal((await chain.challengeItem(Keypair.random(), id, g, 0)).valid, true);
  assert.equal((await chain.status(id)).state, "Published");
  assert.deepEqual(await chain.violations(id), []);

  // After publication the authority opens the record again from the published items.
  assert.deepEqual(decodeBeneficiary((await openRecordWarrant(chain, auth, id, register)).opened[0]!.payload), FICTITIOUS_BENEFICIARIES[1]);
});

test("the guardians refuse a warrant whose point or reference is not a record of the anchored register; the contract alone would accept it", async () => {
  const { chain, ctxs, register, organization, anchors, anchorTx, view, open } = await setup();
  const stranger = Keypair.random().publicKey();
  const cases: [string, Parameters<typeof open>[0], RegExp][] = [
    ["a point that is not the record's", [{ event: { txHash: anchorTx, eventIndex: 0 }, rE: pointToBytes(mul(secureScalar(), H)) }], /differs/],
    ["an index past the end of the register", [{ event: { txHash: anchorTx, eventIndex: 3 }, rE: register.records[0]!.R }], /no record 3/],
    ["a transaction that is not an anchor", [{ event: { txHash: anchors.add(organization, "something-else", new Uint8Array(32)), eventIndex: 0 }, rE: register.records[0]!.R }], /no anchor/],
    ["an anchor written by another account", [{ event: { txHash: anchors.add(stranger, anchorName(register.id), registerDigest(register)), eventIndex: 0 }, rE: register.records[0]!.R }], /no anchor/],
    ["an unknown transaction", [{ event: { txHash: new Uint8Array(32).fill(7), eventIndex: 0 }, rE: register.records[0]!.R }], /not found/],
  ];
  for (const [name, items, why] of cases) {
    const id = await open(items, `order for ${name}`);
    assert.equal((await chain.warrant(id))!.decision, "Pending", `${name}: the contract opened the warrant (it does not read the register)`);
    const rv = await reviewRecordWarrant(ctxs[1]!, id, view);
    assert.equal(rv.allOk, false, name);
    const bad = rv.checks.filter((c) => !c.ok);
    assert.deepEqual(
      bad.map((c) => c.what),
      ["record"],
      `${name}: ${JSON.stringify(bad)}`,
    );
    assert.match(bad[0]!.en, why, name);
    await assert.rejects(approveRecordWarrant(ctxs[1]!, id, view), /refusing/, name);
  }
});

test("the guardians refuse when the register they are shown no longer matches its anchor", async () => {
  const { ctxs, register, organization, anchors, anchorTx, open } = await setup();
  const id = await open([scopeItemFor(register, anchorTx, 2)], "order records/2");
  // Record 2 replaced by another one sealed to the same key: R matches the scope, the digest does not.
  const swapped = sealRecord(pointFromBytes(register.K), register.id, 2, encodeBeneficiary({ ...FICTITIOUS_BENEFICIARIES[2]!, benefit: "another benefit (fictitious)" }));
  const tampered: SealedRegister = { ...register, records: register.records.map((r) => (r.index === 2 ? swapped : r)) };
  const id2 = await open([scopeItemFor(tampered, anchorTx, 2)], "order records/2, tampered copy");
  for (const [w, reg] of [
    [id, tampered],
    [id2, tampered],
  ] as const) {
    const rv = await reviewRecordWarrant(ctxs[2]!, w, { register: reg, organization, anchors });
    assert.equal(rv.allOk, false);
    assert.match(rv.checks.find((c) => c.what === "record")!.en, /digest/);
  }
});
