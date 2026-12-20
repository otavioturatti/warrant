/**
 * Offline (verification of Dec 20): publication at the notice date reads the
 * ledger time from the RPC. An RPC that reports a later time used to get the
 * transaction that reveals the scope and its salt before the notice date: the
 * contract refuses it, but the RPC has read which events the warrant names.
 * Now this computer's clock must have passed the notice date too.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { parseInstance, type DeployedInstance } from "@warrant/chain";
import { pointFromBytes, toHex } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant, syntheticTransfer } from "../../chain/testing/memory.js";
import { createAuthority, openWarrant, registerAuthority, scopeFromTransfers } from "../../cli/src/authority-core.js";
import { approveAndDeliver, dkgStep, guardianContext, runNext, type GuardianContext } from "../src/guardian.js";
import { initIdentity } from "../src/identity.js";
import type { GuardianEvent } from "../src/messages.js";

test("publishWarrant: an RPC that reports a later ledger time gets no scope before the notice date; once this computer's clock passes it, the trail is published", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "warrant-publish-clock-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const homes = [1, 2, 3].map((i) => join(root, `g${i}`));
  const ids = await Promise.all(homes.map((h, i) => initIdentity(h, { label: `g${i + 1}`, fund: async () => "funded" })));
  const chain = new MemoryWarrant(ids.map((r) => ({ address: r.identity.address, x25519: r.identity.box.publicKey })));
  const transfers = new MemoryTransfers();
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
  const ctxs: GuardianContext[] = [];
  for (const [i, r] of ids.entries()) ctxs.push(await guardianContext({ home: homes[i]!, identity: r.identity, instance, chain, transfers }));
  for (let r = 0; r < 6; r += 1) for (const c of ctxs) await dkgStep(c);
  const auth = createAuthority(join(root, "authority"), "Example Court, testnet fiction");
  instance.labels[auth.address] = auth.label;
  await registerAuthority(chain, auth);
  for (const c of ctxs.slice(0, 2)) await chain.approveAuthority(c.identity.keypair, auth.address);
  const tr = syntheticTransfer(pointFromBytes((await chain.groupKey())!.key), 7_000_000n);
  transfers.add(tr);
  const w = await openWarrant(chain, auth, { items: await scopeFromTransfers(transfers, [{ txHash: tr.event.txHash }]), legalText: "order of Dec 20", noticeIn: 40_000, expiresIn: 200 });
  instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;
  for (const c of ctxs.slice(0, 2)) await approveAndDeliver(c, w.id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: () => {} });
  assert.deepEqual((await chain.status(w.id)).delivered.sort(), [1, 2]);

  // The RPC reports a ledger time ten days ahead and keeps what is sent to it.
  const sent: string[] = [];
  const lying = new Proxy(chain, {
    get(target, prop, recv) {
      if (prop === "now") return async () => target.clock + 10 * 86_400;
      if (prop === "revealScope") return async () => (sent.push("revealScope"), { hash: "00".repeat(32), ledger: 1, feeCharged: 100n, instructions: 1 });
      const v = Reflect.get(target, prop, recv);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
  const c1 = await guardianContext({ home: homes[0]!, identity: ids[0]!.identity, instance, chain: lying, transfers });
  const ev: GuardianEvent[] = [];
  await runNext(c1, { waitSeconds: 0, emit: (e) => ev.push(e) });
  assert.deepEqual(sent, [], "the RPC received no revealScope before the notice date");
  const err = ev.find((e) => e.kind === "warrant-error");
  assert.ok(err && err.kind === "warrant-error" && /^the network says the notice date of warrant 1 has passed, but this computer's clock says it is \d+ s away: nothing was published/.test(err.message), JSON.stringify(ev));
  assert.equal((await chain.warrant(w.id))!.revealedAt, null);

  // The notice date passes for real: the honest network and this computer agree, and the trail goes out.
  chain.clock += 40_001;
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: () => {} });
  assert.notEqual((await chain.warrant(w.id))!.revealedAt, null);
});
