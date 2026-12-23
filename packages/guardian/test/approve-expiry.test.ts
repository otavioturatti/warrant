/**
 * `approve <id> --wait` waits for a second approval, then delivers. It waits
 * no longer than the warrant: once the ledger clock passes expires_at the
 * contract takes no vote and no delivery, so the command stops with an error
 * that says so, instead of polling to the end of its --wait (a judge's
 * `npm run demo` hung there on a slow computer, Dec 23) or answering with the
 * contract's bare error number.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { parseInstance, type DeployedInstance } from "@warrant/chain";
import { pointFromBytes, toHex } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant, syntheticTransfer } from "../../chain/testing/memory.js";
import { createAuthority, openWarrant, registerAuthority, scopeFromTransfers } from "../../cli/src/authority-core.js";
import { approveAndDeliver, dkgStep, guardianContext, type GuardianContext } from "../src/guardian.js";
import { initIdentity } from "../src/identity.js";

const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
const fresh = (): string => {
  const d = mkdtempSync(join(tmpdir(), "warrant-approve-expiry-"));
  made.push(d);
  return join(d, "home");
};

/** Three guardians with the key, an endorsed authority, one warrant: approvals until 200 s after opening. */
async function setup() {
  const homes = [fresh(), fresh(), fresh()];
  const ids = (await Promise.all(homes.map((h, i) => initIdentity(h, { label: `g${i + 1}`, fund: async () => "funded" })))).map((r) => r.identity);
  const chain = new MemoryWarrant(ids.map((id) => ({ address: id.address, x25519: id.box.publicKey })));
  const transfers = new MemoryTransfers();
  const instance = parseInstance(
    {
      network: "testnet",
      contract: chain.contractId,
      registry: "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU",
      auditorId: 0,
      token: "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO",
      guardians: ids.map((id, i) => ({ index: i + 1, address: id.address, x25519: `x25519:${toHex(id.box.publicKey)}`, label: `g${i + 1}` })),
      labels: {},
      documents: {},
    },
    "memory",
  ) as DeployedInstance;
  const ctxs: GuardianContext[] = [];
  for (const [i, id] of ids.entries()) ctxs.push(await guardianContext({ home: homes[i]!, identity: id, instance, chain, transfers }));
  for (let round = 0; round < 12; round += 1) {
    const outs = [];
    for (const c of ctxs) outs.push(await dkgStep(c));
    if (outs.every((o) => o.kind === "done")) break;
  }
  const auth = createAuthority(fresh(), "Example Court, testnet fiction");
  instance.labels[auth.address] = auth.label;
  await registerAuthority(chain, auth);
  for (const c of ctxs.slice(0, 2)) await chain.approveAuthority(c.identity.keypair, auth.address);
  const e1 = syntheticTransfer(pointFromBytes((await chain.groupKey())!.key), 7_000_000n);
  transfers.add(e1);
  const w = await openWarrant(chain, auth, { items: await scopeFromTransfers(transfers, [{ txHash: e1.event.txHash }]), legalText: "order one", noticeIn: 240, expiresIn: 200 });
  instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;
  return { chain, ctxs, id: w.id, expiresAt: w.expiresAt };
}

const once = { waitSeconds: 0, emit: () => {}, recordFromReading: true };
const EXPIRED = (id: number) => new RegExp(`^Error: warrant ${id} expired at \\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d UTC \\(ledger clock\\)`);

test("approve --wait stops when the warrant expires without a second approval, long before its own wait ends", { timeout: 30_000 }, async () => {
  const s = await setup();
  await approveAndDeliver(s.ctxs[1]!, s.id, once); // guardian 2 votes; nobody else does
  let looks = 0;
  const clock = { ms: 0 };
  await assert.rejects(
    approveAndDeliver(s.ctxs[1]!, s.id, {
      ...once,
      waitSeconds: 3_600,
      clock: () => clock.ms,
      sleep: async (sec) => {
        looks += 1;
        if (looks > 100) throw new Error("still waiting after the warrant expired");
        clock.ms += sec * 1000;
        s.chain.clock += 60; // a minute of ledger time per look
      },
    }),
    EXPIRED(s.id),
  );
  assert.ok(s.chain.clock > s.expiresAt);
  assert.ok(looks <= 5, `stopped ${looks} looks after it started, at the expiry`);
});

test("approve on a warrant already expired says so at once, even without --wait", async () => {
  const s = await setup();
  await approveAndDeliver(s.ctxs[1]!, s.id, once);
  s.chain.clock = s.expiresAt + 1;
  await assert.rejects(approveAndDeliver(s.ctxs[1]!, s.id, once), EXPIRED(s.id));
});

test("an approved warrant past its expiry: the guardian that has not delivered is told it is too late, not the contract's error number", async () => {
  const s = await setup();
  await approveAndDeliver(s.ctxs[1]!, s.id, once);
  // Guardian 1's vote approves the warrant and it delivers at once; guardian 2 was not running then.
  await approveAndDeliver(s.ctxs[0]!, s.id, once);
  const w = (await s.chain.warrant(s.id))!;
  assert.deepEqual([w.decision, w.delivered], ["Approved", [1]]);
  s.chain.clock = s.expiresAt + 1;
  await assert.rejects(approveAndDeliver(s.ctxs[1]!, s.id, once), EXPIRED(s.id));
  assert.deepEqual((await s.chain.warrant(s.id))!.delivered, [1]);
});
