/**
 * Who vouches for an authority (audit G4) and what an approval says about it
 * (audit G8). Any account can register itself as an authority, under any
 * name, and `npm run authority -- open --record` writes that name into the
 * instance file itself: the name is the authority's own claim. What vouches
 * for an authority is the guardians' endorsement on chain, and a guardian
 * gives it only when the question it answered said so.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { parseInstance, type DeployedInstance } from "@warrant/chain";
import { pointFromBytes, toHex } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant, syntheticTransfer } from "../../chain/testing/memory.js";
import { createAuthority, openWarrant, recordOpened, registerAuthority, scopeFromTransfers, type AuthorityIdentity } from "../../cli/src/authority-core.js";
import { approveAndDeliver, dkgStep, guardianContext, reviewWarrant, type GuardianContext } from "../src/guardian.js";
import { initIdentity } from "../src/identity.js";
import { render } from "../src/messages.js";
import { printReview } from "../src/screens.js";

const made: string[] = [];
const fresh = (): string => {
  const d = mkdtempSync(join(tmpdir(), "warrant-endorse-"));
  made.push(d);
  return join(d, "home");
};
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

async function setup() {
  const homes = [fresh(), fresh(), fresh()];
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
  for (let round = 0; round < 12; round += 1) {
    const outs = [];
    for (const c of ctxs) outs.push(await dkgStep(c));
    if (outs.every((o) => o.kind === "done")) break;
  }
  return { chain, transfers, instance, ctxs };
}

const screen = (rv: Awaited<ReturnType<typeof reviewWarrant>>, lang: "en" | "pt"): string => {
  const lines: string[] = [];
  printReview(rv, lang, (l = "") => lines.push(l));
  return lines.join("\n");
};

/** An account that registers itself under a court's name and opens a warrant with `open --record`, as the authority command does. */
async function selfNamed(s: Awaited<ReturnType<typeof setup>>, name: string): Promise<{ a: AuthorityIdentity; id: number }> {
  const t = syntheticTransfer(pointFromBytes((await s.chain.groupKey())!.key), 5_000_000n);
  s.transfers.add(t);
  const a = createAuthority(fresh(), name);
  await registerAuthority(s.chain, a);
  const w = await openWarrant(s.chain, a, { items: await scopeFromTransfers(s.transfers, [{ txHash: t.event.txHash }]), legalText: `${name}: order 1`, noticeIn: 240, expiresIn: 200 });
  // What `npm run authority -- open --record` writes, published by the operator with the rest of the file.
  const recorded = parseInstance(recordOpened(s.instance.file, a, w), "memory") as DeployedInstance;
  s.instance.labels = recorded.labels;
  s.instance.sealedDocuments = recorded.sealedDocuments;
  return { a, id: w.id };
}

test("review: the name an authority recorded for itself is its own claim, never shown as vouched for; approving it needs the guardian's explicit endorsement (audit G4)", async () => {
  const s = await setup();
  const { chain, ctxs } = s;
  const { a, id } = await selfNamed(s, "Supremo Tribunal Federal");
  const rv = await reviewWarrant(ctxs[0]!, id);
  const name = rv.checks.find((c) => c.id === "authority-label")!;
  assert.equal(name.ok, true, "the spelling matches the hash the authority put on chain");
  assert.doesNotMatch(`${name.en} ${name.pt}`, /vouch|aval/i, "nothing says someone vouched for it");
  assert.match(name.en, /declared/, "the name is said to be the authority's own claim");
  assert.match(name.pt, /declarou/);
  assert.equal(rv.endorses, true, "nobody endorsed this authority: approving would endorse it");
  assert.match(screen(rv, "en"), /approving this warrant also endorses it on chain/, "the review says so");
  assert.match(screen(rv, "pt"), /aprovar esta ordem também a endossa na rede/);

  // An approval that did not include the endorsement is refused, and nothing is written.
  await assert.rejects(approveAndDeliver(ctxs[0]!, id, { waitSeconds: 0, emit: () => {}, endorse: false, recordFromReading: true }), /endorse/);
  assert.deepEqual((await chain.authority(a.address))!.approvals, [], "not endorsed");
  assert.deepEqual((await chain.warrant(id))!.approvals, [], "not voted");

  // With the endorsement the guardian answered for, it is endorsed and voted.
  await approveAndDeliver(ctxs[0]!, id, { waitSeconds: 0, emit: () => {}, endorse: true, recordFromReading: true });
  assert.deepEqual((await chain.authority(a.address))!.approvals, [1]);
  assert.deepEqual((await chain.warrant(id))!.approvals, [1]);
  assert.equal((await reviewWarrant(ctxs[1]!, id)).endorses, true, "one endorsement does not make it active");
  await approveAndDeliver(ctxs[1]!, id, { waitSeconds: 0, emit: () => {}, endorse: true, recordFromReading: true });

  // Endorsed by two guardians on chain: the third sees who vouched, and approving endorses nothing.
  const third = await reviewWarrant(ctxs[2]!, id);
  assert.equal(third.endorses, false);
  const pop = third.checks.find((c) => c.id === "authority-pop")!;
  assert.match(pop.en, /active, endorsed on chain by guardians 1, 2/);
  assert.match(pop.pt, /ativa, endossada na rede pelos guardiões 1, 2/);
  assert.doesNotMatch(screen(third, "en"), /also endorses/);
});

test("approve: a library caller that says nothing about the endorsement keeps the earlier behaviour (the commands always say it)", async () => {
  const s = await setup();
  const { a, id } = await selfNamed(s, "Example Court, testnet fiction");
  await approveAndDeliver(s.ctxs[0]!, id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  assert.deepEqual((await s.chain.authority(a.address))!.approvals, [1]);
});

test("the question says when approving also endorses a pending authority, and whom (audit G8)", async () => {
  const address = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";
  const pt = render("pt", { kind: "ask-approve", id: 3, endorses: { label: "Tribunal X", address } });
  const en = render("en", { kind: "ask-approve", id: 3, endorses: { label: "Tribunal X", address } });
  assert.match(pt, /também endossa a autoridade "Tribunal X"/);
  assert.match(en, /also endorses the authority "Tribunal X"/);
  for (const q of [pt, en]) {
    assert.ok(q.includes(address), "with its address");
    assert.doesNotMatch(q, /[\u2013\u2014]/);
  }
  assert.match(pt, /\(s\/n\)$/);
  assert.match(en, /\(y\/n\)$/);
  // Without an endorsement the question is the one the guides quote.
  assert.equal(render("pt", { kind: "ask-approve", id: 3 }), "Aprovar esta ordem? (s/n)");
  assert.equal(render("en", { kind: "ask-approve", id: 3 }), "Approve this warrant? (y/n)");

  // The question built from a review: it names the authority while it is pending and this guardian has not endorsed it.
  const { approveQuestion } = await import("../src/screens.js");
  const s = await setup();
  const { a, id } = await selfNamed(s, "Tribunal \u001b[2KY");
  const first = approveQuestion(await reviewWarrant(s.ctxs[0]!, id), "pt");
  assert.match(first, /também endossa a autoridade "Tribunal \\x1b\[2KY"/, "named, its control characters written out (audit G5)");
  assert.ok(first.includes(a.address));
  await approveAndDeliver(s.ctxs[0]!, id, { waitSeconds: 0, emit: () => {}, endorse: true, recordFromReading: true });
  await approveAndDeliver(s.ctxs[1]!, id, { waitSeconds: 0, emit: () => {}, endorse: true, recordFromReading: true });
  assert.equal(approveQuestion(await reviewWarrant(s.ctxs[2]!, id), "en"), "Approve this warrant? (y/n)", "an active authority: nothing more to say");
});
