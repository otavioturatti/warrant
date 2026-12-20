/**
 * `approve <id>` of a warrant that two other guardians approved (verification
 * of 20/12, V2): the contract takes this guardian as a third approver then,
 * until the warrant expires, however many delivered (so an approver that
 * never delivers cannot hold the warrant), and the vote hands the authority
 * one more partial. That is a decision like any approval: the review, then
 * the question at a terminal, or `--confirm` with the code of that screen
 * without one.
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
import { approveAndDeliver, dkgStep, guardianContext, reviewWarrant, type GuardianContext } from "../src/guardian.js";
import { initIdentity } from "../src/identity.js";

const made: string[] = [];
const fresh = (): string => {
  const d = mkdtempSync(join(tmpdir(), "warrant-confirm-third-"));
  made.push(d);
  return join(d, "home");
};
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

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
  const open = async (legalText: string) => {
    const t = syntheticTransfer(pointFromBytes((await chain.groupKey())!.key), 7_000_000n);
    transfers.add(t);
    const w = await openWarrant(chain, auth, { items: await scopeFromTransfers(transfers, [{ txHash: t.event.txHash }]), legalText, noticeIn: 240, expiresIn: 200 });
    instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;
    return w.id;
  };
  const refresh = ids.map((id) => ({ address: id.address, x25519: id.box.publicKey }));
  return { chain, instance, ctxs, auth, open, ids, refresh };
}

/** A guardian's shell without a terminal: the lines shown. */
function blind() {
  const lines: string[] = [];
  return { lines, io: { tty: false, say: (l = "") => void lines.push(l), ask: async () => false }, text: () => lines.join("\n") };
}

const codeIn = (text: string, command: string, id: number): string => {
  const m = text.match(new RegExp(`npm run guardian -- ${command} ${id} --confirm ([0-9a-f]{8})`));
  assert.ok(m, `the screen shows how to confirm ${command} ${id}:\n${text}`);
  return m[1]!;
};

/** A decision without the screen it carries (an approval carries the review it was given for). */
const plain = <D extends { act: boolean }>(d: D): Omit<D, "approval"> => {
  const { approval: _screen, ...rest } = d as D & { approval?: unknown };
  return rest;
};


/** Warrant `id` approved by guardians 1 and 2, delivered by 2 only. */
async function approvedByTwo(s: Awaited<ReturnType<typeof setup>>) {
  const id = await s.open("order 1");
  await approveAndDeliver(s.ctxs[0]!, id, { waitSeconds: 0, emit: () => {}, endorse: true, recordFromReading: true });
  await approveAndDeliver(s.ctxs[1]!, id, { waitSeconds: 0, emit: () => {}, endorse: true, recordFromReading: true });
  const w = (await s.chain.warrant(id))!;
  assert.equal(w.decision, "Approved");
  assert.deepEqual(w.approvals, [1, 2]);
  assert.deepEqual(w.delivered, [2]);
  return id;
}

test("approve <id> as a third approver without a terminal shows the review and writes nothing without its code (verification 20/12, V2)", async () => {
  const s = await setup();
  const { decideApproval } = await import("../src/decide.js");
  const id = await approvedByTwo(s);
  const first = blind();
  assert.deepEqual(await decideApproval(s.ctxs[2]!, id, "en", first.io), { act: false, exitCode: 2 }, "nothing without the code");
  assert.match(first.text(), new RegExp(`^Warrant ${id} \\(state`, "m"), "the review was shown");
  assert.match(first.text(), /Two guardians already approved \(1 and 2\) and 1 delivered/);
  const code = codeIn(first.text(), "approve", id);
  assert.deepEqual((await s.chain.warrant(id))!.approvals, [1, 2], "not voted");
  const go = await decideApproval(s.ctxs[2]!, id, "en", blind().io, code);
  assert.deepEqual(plain(go), { act: true, endorse: false });
  await approveAndDeliver(s.ctxs[2]!, id, { waitSeconds: 0, emit: () => {}, endorse: go.act && go.endorse, recordFromReading: true });
  const w = (await s.chain.warrant(id))!;
  assert.deepEqual(w.approvals, [1, 2, 3]);
  assert.deepEqual(w.delivered, [2, 3]);
});

test("approve <id> as a third approver at a terminal asks after the review; no is no (verification 20/12, V2)", async () => {
  const s = await setup();
  const { decideApproval } = await import("../src/decide.js");
  const id = await approvedByTwo(s);
  const asked: string[] = [];
  const lines: string[] = [];
  const io = { tty: true, say: (l = "") => void lines.push(l), ask: async (q: string) => (asked.push(q), false) };
  assert.deepEqual(await decideApproval(s.ctxs[2]!, id, "pt", io), { act: false, exitCode: 0 });
  assert.deepEqual(asked, ["Aprovar esta ordem? (s/n)"]);
  assert.deepEqual((await s.chain.warrant(id))!.approvals, [1, 2]);
});

test("review shows the code to join as a third approver; the approvers themselves only resume their delivery (verification 20/12, V2)", async () => {
  const s = await setup();
  const { decideApproval, reviewFooter } = await import("../src/decide.js");
  const id = await approvedByTwo(s);
  const line = reviewFooter(s.ctxs[2]!, await reviewWarrant(s.ctxs[2]!, id), "en");
  assert.equal(line.length, 1);
  assert.match(line[0]!, new RegExp(`npm run guardian -- approve ${id} --confirm [0-9a-f]{8}`));
  // Guardian 1 approved and has not delivered: approve resumes its delivery, nothing to ask.
  assert.deepEqual(reviewFooter(s.ctxs[0]!, await reviewWarrant(s.ctxs[0]!, id), "en"), []);
  assert.deepEqual(await decideApproval(s.ctxs[0]!, id, "en", blind().io), { act: true, endorse: false });
});

test("a third approver after two deliveries votes and delivers before the warrant expires: the warrant is served by three (verification of Dec 20, contract N1)", async () => {
  const s = await setup();
  const id = await approvedByTwo(s);
  await approveAndDeliver(s.ctxs[0]!, id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  assert.deepEqual((await s.chain.warrant(id))!.delivered, [2, 1]);
  // The contract takes guardian 3 until expires_at, also after two deliveries (one of them may be junk): the command does too.
  assert.ok((await s.chain.now()) < (await s.chain.warrant(id))!.expiresAt);
  const events: string[] = [];
  await approveAndDeliver(s.ctxs[2]!, id, { waitSeconds: 0, emit: (e) => void events.push(e.kind), recordFromReading: true });
  const w = (await s.chain.warrant(id))!;
  assert.deepEqual(w.approvals, [1, 2, 3]);
  assert.deepEqual(w.delivered, [2, 1, 3]);
  assert.ok(events.includes("voted"), JSON.stringify(events));
});

test("approve <id> as a third approver after two deliveries is still a decision: the review, the code, the question (verification 20/12, V2)", async () => {
  const s = await setup();
  const { decideApproval, reviewFooter } = await import("../src/decide.js");
  const id = await approvedByTwo(s);
  await approveAndDeliver(s.ctxs[0]!, id, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
  assert.deepEqual((await s.chain.warrant(id))!.delivered, [2, 1]);
  // The contract takes a third approver until the warrant expires, however many delivered: its vote is a decision too.
  const line = reviewFooter(s.ctxs[2]!, await reviewWarrant(s.ctxs[2]!, id), "en");
  assert.equal(line.length, 1);
  assert.match(line[0]!, new RegExp(`npm run guardian -- approve ${id} --confirm [0-9a-f]{8}`));
  const first = blind();
  assert.deepEqual(await decideApproval(s.ctxs[2]!, id, "en", first.io), { act: false, exitCode: 2 }, "nothing without the code");
  assert.match(first.text(), /Two guardians already approved \(1 and 2\) and 2 delivered: approving now adds your vote as a third/);
  const asked: string[] = [];
  const lines: string[] = [];
  const io = { tty: true, say: (l = "") => void lines.push(l), ask: async (q: string) => (asked.push(q), false) };
  assert.deepEqual(await decideApproval(s.ctxs[2]!, id, "pt", io), { act: false, exitCode: 0 });
  assert.match(lines.join("\n"), /Dois guardiões já aprovaram \(1 e 2\) e 2 entregaram: aprovar agora soma o seu voto como terceiro/);
  assert.deepEqual(asked, ["Aprovar esta ordem? (s/n)"]);
  assert.deepEqual((await s.chain.warrant(id))!.approvals, [1, 2], "not voted");
});
