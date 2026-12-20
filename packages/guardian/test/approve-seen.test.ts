/**
 * What a guardian approves is the warrant of the screen it confirmed, not a
 * later reading of it (verification of 20/12, round 2, R2-1). `approve <id>`
 * checked the full digest of the screen, but approveAndDeliver read the
 * warrant again through the RPC and wrote the approval record, which every
 * delivery holds the network to, from that second reading. A lying RPC that
 * shows the true warrant until the confirmation and then the scope of
 * another one (a sealed scope anyone can make for the guardians' keys) got
 * the partial of an event the person never saw. The same held in the
 * interactive mode, between its question and the vote, and in `approve <id>`
 * run again to resume a delivery.
 *
 * Here the RPC tells the truth until `lie.on`, then shows warrant 1 with the
 * scope (scope hash, legal basis and sealed scope) of warrant 2.
 */

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { parseInstance, type DeployedInstance } from "@warrant/chain";
import { pointFromBytes, toHex } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant, syntheticTransfer } from "../../chain/testing/memory.js";
import { createAuthority, openWarrant, registerAuthority, scopeFromTransfers } from "../../cli/src/authority-core.js";
import { approveAndDeliver, deliverWarrant, dkgStep, guardianContext, rejectWarrant, reviewWarrant, type GuardianContext } from "../src/guardian.js";
import { initIdentity } from "../src/identity.js";
import { loadApproval, saveApproval } from "../src/secrets.js";

const made: string[] = [];
const fresh = (): string => {
  const d = mkdtempSync(join(tmpdir(), "warrant-approve-seen-"));
  made.push(d);
  return join(d, "home");
};
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

/** Three guardians, an endorsed authority, and two warrants of it: warrant 1 on event E1, warrant 2 on event E2. */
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
  const K = pointFromBytes((await chain.groupKey())!.key);
  const e1 = syntheticTransfer(K, 7_000_000n);
  const e2 = syntheticTransfer(K, 9_000_000n);
  transfers.add(e1);
  transfers.add(e2);
  const w1 = await openWarrant(chain, auth, { items: await scopeFromTransfers(transfers, [{ txHash: e1.event.txHash }]), legalText: "order one", noticeIn: 240, expiresIn: 200 });
  const w2 = await openWarrant(chain, auth, { items: await scopeFromTransfers(transfers, [{ txHash: e2.event.txHash }]), legalText: "order two", noticeIn: 240, expiresIn: 200 });
  instance.sealedDocuments[toHex(w1.legalHash)] = w1.legalDocument;
  instance.sealedDocuments[toHex(w2.legalHash)] = w2.legalDocument;

  // The RPC of guardian 1: the truth until lie.on, then warrant 1 with the scope of warrant 2.
  const lie = { on: false };
  const lying = new Proxy(chain, {
    get(target, prop, receiver) {
      if (prop === "warrant") {
        return async (id: number) => {
          const w = await target.warrant(id);
          if (!lie.on || id !== w1.id || !w) return w;
          const other = (await target.warrant(w2.id))!;
          return { ...w, scopeHash: other.scopeHash, legalBasisHash: other.legalBasisHash };
        };
      }
      if (prop === "envelope") return async (id: number) => target.envelope(lie.on && id === w1.id ? w2.id : id);
      const v = Reflect.get(target, prop, receiver) as unknown;
      return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
  }) as MemoryWarrant;
  // Which events guardian 1's computer looks up: a partial is computed only for an event it looks up.
  const looked: string[] = [];
  const spy = new Proxy(transfers, {
    get(target, prop, receiver) {
      if (prop === "transferAt") return async (ref: { txHash: Uint8Array | string }) => (looked.push(typeof ref.txHash === "string" ? ref.txHash : toHex(ref.txHash)), target.transferAt(ref as never));
      const v = Reflect.get(target, prop, receiver) as unknown;
      return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
  }) as MemoryTransfers;
  const c1 = await guardianContext({ home: homes[0]!, identity: ids[0]!, instance, chain: lying, transfers: spy });
  const hex = (h: Uint8Array | string) => (typeof h === "string" ? h : toHex(h));
  return { chain, ctxs, c1, lie, looked, w1, w2, e1: hex(e1.event.txHash), e2: hex(e2.event.txHash), homes };
}

/** A guardian's shell without a terminal: the lines shown. */
function blind() {
  const lines: string[] = [];
  return { lines, io: { tty: false, say: (l = "") => void lines.push(l), ask: async () => false }, text: () => lines.join("\n") };
}

const codeIn = (text: string, id: number): string => {
  const m = text.match(new RegExp(`npm run guardian -- approve ${id} --confirm ([0-9a-f]{8})`));
  assert.ok(m, `the screen shows how to confirm approve ${id}:\n${text}`);
  return m[1]!;
};

const quiet = { waitSeconds: 0, emit: () => {} };
const OTHER = /^Error: refusing to act on warrant 1: the network now shows it with another scope/;

test("approve --confirm acts on the warrant of the screen: a reading after it with another scope is neither approved nor recorded, and gets no partial (verification 20/12, R2-1)", async () => {
  const s = await setup();
  const { decideApproval } = await import("../src/decide.js");
  await approveAndDeliver(s.ctxs[1]!, s.w1.id, { ...quiet, recordFromReading: true }); // guardian 2, on the honest chain: one vote short of Approved
  const first = blind();
  assert.deepEqual(await decideApproval(s.c1, s.w1.id, "en", first.io), { act: false, exitCode: 2 });
  const d = await decideApproval(s.c1, s.w1.id, "en", blind().io, codeIn(first.text(), s.w1.id));
  assert.equal(d.act, true, "the code of the screen is accepted");
  s.lie.on = true; // after the confirmation: warrant 1 with the scope of warrant 2
  s.looked.length = 0;
  // What cmdApprove does with the decision.
  await assert.rejects(approveAndDeliver(s.c1, s.w1.id, { ...quiet, endorse: d.act && d.endorse, approval: d.act ? d.approval : undefined }), OTHER);
  assert.deepEqual((await s.chain.warrant(s.w1.id))!.approvals, [2], "guardian 1 did not vote");
  assert.deepEqual((await s.chain.status(s.w1.id)).delivered, [], "nothing delivered");
  assert.ok(!s.looked.includes(s.e2), "no partial computed for the event of warrant 2");
  assert.equal(toHex(loadApproval(s.homes[0]!, s.chain.contractId, s.w1.id)!.scopeHash), toHex(s.w1.scopeHash), "the record holds the scope of the screen");
  // The same call without the screen passed along (the reviewer's proof): the record written at the confirmation holds.
  await assert.rejects(approveAndDeliver(s.c1, s.w1.id, { ...quiet, endorse: false }), OTHER);
  assert.ok(!s.looked.includes(s.e2), "still no partial for the event of warrant 2");
  assert.deepEqual((await s.chain.warrant(s.w1.id))!.approvals, [2]);
});

test("approve --confirm: a reading after the screen with other dates is not approved either (verification 20/12, R2-1)", async () => {
  const s = await setup();
  const { decideApproval } = await import("../src/decide.js");
  const first = blind();
  await decideApproval(s.ctxs[2]!, s.w1.id, "en", first.io);
  const d = await decideApproval(s.ctxs[2]!, s.w1.id, "en", blind().io, codeIn(first.text(), s.w1.id));
  assert.equal(d.act, true);
  // The RPC of guardian 3 moves the notice date after the confirmation: not in the record, but in the screen.
  const later = new Proxy(s.chain, {
    get(target, prop, receiver) {
      if (prop === "warrant") return async (id: number) => ({ ...(await target.warrant(id))!, noticeAt: (await target.warrant(id))!.noticeAt + 7200 });
      const v = Reflect.get(target, prop, receiver) as unknown;
      return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
  }) as MemoryWarrant;
  const c3 = { ...s.ctxs[2]!, chain: later } as GuardianContext;
  await assert.rejects(approveAndDeliver(c3, s.w1.id, { ...quiet, endorse: false, approval: d.act ? d.approval : undefined }), /^Error: warrant 1 changed after it was shown: nothing was voted or delivered \(this computer keeps the record of the screen you said yes to\)\. Run review 1 again$/);
  // Verification of Dec 20 (round 3), I11: the message says what is true: the record of the screen was written.
  assert.ok(existsSync(join(s.homes[2]!, "instances", s.chain.contractId, `approval-warrant${s.w1.id}.json`)), "the record of the screen is there");
  assert.deepEqual((await s.chain.warrant(s.w1.id))!.approvals, [], "not voted");
});

test("interactive mode: the yes is to the warrant of its review; one that changed before the vote is not approved (verification 20/12, R2-1)", async () => {
  const s = await setup();
  const { askWarrant } = await import("../src/decide.js");
  await approveAndDeliver(s.ctxs[1]!, s.w1.id, { ...quiet, recordFromReading: true });
  const lines: string[] = [];
  // The person reads the review and answers yes; meanwhile the RPC starts lying.
  const io = { tty: true, say: (l = "") => void lines.push(l), ask: async () => ((s.lie.on = true), true) };
  s.looked.length = 0;
  await assert.rejects(askWarrant(s.c1, s.w1.id, "en", io, () => {}, 0), OTHER);
  assert.deepEqual((await s.chain.warrant(s.w1.id))!.approvals, [2], "guardian 1 did not vote");
  assert.deepEqual((await s.chain.status(s.w1.id)).delivered, []);
  assert.ok(!s.looked.includes(s.e2), "no partial computed for the event of warrant 2");
  // Without the lie, the same yes approves and delivers.
  s.lie.on = false;
  await askWarrant(s.c1, s.w1.id, "en", { ...io, ask: async () => true }, () => {}, 0);
  assert.deepEqual((await s.chain.warrant(s.w1.id))!.approvals, [2, 1]);
  assert.deepEqual((await s.chain.status(s.w1.id)).delivered, [1]);
});

test("approve <id> run again to resume a delivery does not replace the record of the screen with a new reading (verification 20/12, R2-1)", async () => {
  const s = await setup();
  const { decideApproval } = await import("../src/decide.js");
  // Guardian 1 confirms and votes first: the warrant waits for a second approval, nothing delivered.
  const first = blind();
  await decideApproval(s.c1, s.w1.id, "en", first.io);
  const d = await decideApproval(s.c1, s.w1.id, "en", blind().io, codeIn(first.text(), s.w1.id));
  await approveAndDeliver(s.c1, s.w1.id, { ...quiet, endorse: d.act && d.endorse, approval: d.act ? d.approval : undefined });
  assert.deepEqual((await s.chain.warrant(s.w1.id))!.approvals, [1]);
  await approveAndDeliver(s.ctxs[1]!, s.w1.id, { ...quiet, recordFromReading: true }); // guardian 2: Approved, and it delivers
  s.lie.on = true;
  // approve 1 again, to deliver: already voted, so no question; the RPC now shows the scope of warrant 2.
  const again = await decideApproval(s.c1, s.w1.id, "en", blind().io);
  assert.equal(again.act, true);
  s.looked.length = 0;
  await assert.rejects(approveAndDeliver(s.c1, s.w1.id, { ...quiet, endorse: false, approval: again.act ? again.approval : undefined }), OTHER);
  assert.deepEqual((await s.chain.status(s.w1.id)).delivered, [2], "guardian 1 delivered nothing");
  assert.ok(!s.looked.includes(s.e2), "no partial computed for the event of warrant 2");
  assert.equal(toHex(loadApproval(s.homes[0]!, s.chain.contractId, s.w1.id)!.scopeHash), toHex(s.w1.scopeHash), "the record still holds the scope of the screen");
});

test("a vote this computer holds no screen for (another computer, an earlier version) is delivered from here only after its review and code (verification 20/12, R2-1)", async () => {
  const s = await setup();
  const { decideApproval } = await import("../src/decide.js");
  for (const c of s.ctxs.slice(0, 2)) await s.chain.approve(c.identity.keypair, s.w1.id); // the votes, with no approve on guardian 1's computer
  assert.equal(loadApproval(s.homes[0]!, s.chain.contractId, s.w1.id), null);
  const first = blind();
  assert.deepEqual(await decideApproval(s.ctxs[0]!, s.w1.id, "en", first.io), { act: false, exitCode: 2 }, "nothing without the code");
  assert.match(first.text(), /no record of the screen you approved it on/);
  const d = await decideApproval(s.ctxs[0]!, s.w1.id, "en", blind().io, codeIn(first.text(), s.w1.id));
  assert.equal(d.act, true);
  await approveAndDeliver(s.ctxs[0]!, s.w1.id, { ...quiet, endorse: false, approval: d.act ? d.approval : undefined });
  assert.deepEqual((await s.chain.status(s.w1.id)).delivered, [1]);
});

test("the code of an approval covers where the partials go: the authority's keys, the epoch and the generation (verification 20/12, R2-1)", async () => {
  const s = await setup();
  const { approvalDigest } = await import("../src/decide.js");
  const rv = await reviewWarrant(s.ctxs[2]!, s.w1.id);
  const a = rv.authority.record!;
  const flip = (b: Uint8Array) => Uint8Array.from(b, (x, i) => (i === 0 ? x ^ 1 : x));
  const base = approvalDigest(s.ctxs[2]!, rv);
  const other = (r: typeof rv) => assert.notEqual(approvalDigest(s.ctxs[2]!, r), base);
  other({ ...rv, authority: { ...rv.authority, record: { ...a, key: flip(a.key) } } });
  other({ ...rv, authority: { ...rv.authority, record: { ...a, x25519: flip(a.x25519) } } });
  other({ ...rv, warrant: { ...rv.warrant, epoch: rv.warrant.epoch + 1 } });
  other({ ...rv, warrant: { ...rv.warrant, generation: rv.warrant.generation + 1 } });
});

// ---------------------------------------------------------------- round 2, R1: "the network says you voted"

test("the network's word that this guardian voted, with no record here, is never delivered on its own (verification 20/12, round 2, R1)", async () => {
  const s = await setup();
  for (const c of s.ctxs.slice(0, 2)) await s.chain.approve(c.identity.keypair, s.w1.id); // the votes, with no screen on guardian 1's computer
  // A call that passes no screen (a script on the library) does not turn the network's word into a record.
  await assert.rejects(
    approveAndDeliver(s.ctxs[0]!, s.w1.id, quiet),
    /^Error: this computer has no record of a screen on which you approved warrant 1, and the network says you already voted: nothing is delivered on the network's word/,
  );
  // And the refusal of next says what approve does now, and when to answer yes.
  await assert.rejects(deliverWarrant(s.ctxs[0]!, s.w1.id, () => {}), /which shows the review again and asks: answer yes only if you approved this warrant yourself$/);
  assert.equal(loadApproval(s.homes[0]!, s.chain.contractId, s.w1.id), null, "no record");
  assert.deepEqual((await s.chain.status(s.w1.id)).delivered, [], "nothing delivered");
});

test("a guardian that rejected a warrant gets no approval record for it (verification 20/12, round 2, R1)", async () => {
  const s = await setup();
  await rejectWarrant(s.ctxs[0]!, s.w1.id, () => {});
  await assert.rejects(approveAndDeliver(s.ctxs[0]!, s.w1.id, quiet), /you already rejected warrant 1/);
  assert.equal(loadApproval(s.homes[0]!, s.chain.contractId, s.w1.id), null, "no record for a rejected warrant");
});

test("approve <id> of a warrant the RPC shows as approved by a guardian that rejected it: the screen says to answer yes only for an approval of one's own, and nothing goes out without the answer (verification 20/12, round 2, R1)", async () => {
  const s = await setup();
  const { decideApproval } = await import("../src/decide.js");
  await rejectWarrant(s.ctxs[0]!, s.w1.id, () => {}); // on the real chain, guardian 1 rejected
  await approveAndDeliver(s.ctxs[1]!, s.w1.id, { ...quiet, recordFromReading: true });
  const lying = new Proxy(s.chain, {
    get(target, prop, receiver) {
      if (prop === "warrant") return async (id: number) => ({ ...(await target.warrant(id))!, decision: "Approved", approvals: [1, 2], rejections: [] });
      const v = Reflect.get(target, prop, receiver) as unknown;
      return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
  }) as MemoryWarrant;
  const ctx = { ...s.ctxs[0]!, chain: lying } as GuardianContext;
  const first = blind();
  assert.deepEqual(await decideApproval(ctx, s.w1.id, "en", first.io), { act: false, exitCode: 2 }, "nothing without the code");
  assert.match(first.text(), /Answer yes only if you approved it yourself .*: answer no and tell the operator\./);
  const lines: string[] = [];
  const asked: string[] = [];
  const no = { tty: true, say: (l = "") => void lines.push(l), ask: async (q: string) => (asked.push(q), false) };
  assert.deepEqual(await decideApproval(ctx, s.w1.id, "pt", no), { act: false, exitCode: 0 });
  assert.equal(asked.length, 1, "asked");
  assert.match(lines.join("\n"), /Responda sim só se você mesmo a aprovou/);
  assert.equal(loadApproval(s.homes[0]!, s.chain.contractId, s.w1.id), null, "no record");
  assert.deepEqual((await s.chain.status(s.w1.id)).delivered, [], "nothing delivered (on the real chain the warrant is still pending)");
});

test("the approval record keeps the notice date of the screen the person said yes to; an older record without it still loads", async () => {
  const s = await setup();
  const { decideApproval } = await import("../src/decide.js");
  const first = blind();
  await decideApproval(s.c1, s.w1.id, "en", first.io);
  const d = await decideApproval(s.c1, s.w1.id, "en", blind().io, codeIn(first.text(), s.w1.id));
  assert.equal(d.act, true);
  const shown = (await s.chain.warrant(s.w1.id))!.noticeAt;
  assert.equal(loadApproval(s.homes[0]!, s.chain.contractId, s.w1.id)!.noticeAt, shown, "the date of the screen");
  // A record written by the earlier version, with no date: loaded with noticeAt undefined.
  const old = loadApproval(s.homes[0]!, s.chain.contractId, s.w1.id)!;
  saveApproval(s.homes[1]!, s.chain.contractId, { ...old, noticeAt: undefined });
  const back = loadApproval(s.homes[1]!, s.chain.contractId, s.w1.id)!;
  assert.equal(back.noticeAt, undefined);
  assert.equal(toHex(back.scopeHash), toHex(old.scopeHash));
});

test("approve <id> without a code: a first reading that says Rejected, or that you rejected, skips the question, and then nothing is voted, written or delivered (verification 20/12, round 3, R3-1)", async () => {
  for (const variant of ["Rejected", "you rejected"] as const) {
    const s = await setup();
    const { decideApproval } = await import("../src/decide.js");
    await approveAndDeliver(s.ctxs[1]!, s.w1.id, { ...quiet, recordFromReading: true }); // guardian 2, on the honest chain
    // The RPC of guardian 1 says, for the screen only, that the warrant is rejected; then it shows warrant 1 with the scope of warrant 2.
    const first = { on: true };
    const chain = new Proxy(s.c1.chain, {
      get(target, prop, receiver) {
        if (prop === "warrant") {
          return async (id: number) => {
            const w = (await target.warrant(id))!;
            if (!first.on || id !== s.w1.id) return w;
            return variant === "Rejected" ? { ...w, decision: "Rejected", rejections: [1, 3] } : { ...w, rejections: [1] };
          };
        }
        const v = Reflect.get(target, prop, receiver) as unknown;
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(target) : v;
      },
    }) as MemoryWarrant;
    const ctx = { ...s.c1, chain } as GuardianContext;
    const d = await decideApproval(ctx, s.w1.id, "en", blind().io);
    first.on = false;
    s.lie.on = true;
    s.looked.length = 0;
    // What cmdApprove does with the decision.
    if (d.act) {
      await assert.rejects(
        approveAndDeliver(ctx, s.w1.id, { ...quiet, endorse: d.endorse, approval: d.approval }),
        /^Error: warrant 1 was not approved on a screen of this computer: nothing was voted or written/,
        variant,
      );
    }
    assert.deepEqual((await s.chain.warrant(s.w1.id))!.approvals, [2], `${variant}: guardian 1 did not vote`);
    assert.deepEqual((await s.chain.status(s.w1.id)).delivered, [], `${variant}: nothing delivered`);
    assert.ok(!s.looked.includes(s.e2), `${variant}: not even a look-up of the event of warrant 2`);
    assert.equal(loadApproval(s.homes[0]!, s.chain.contractId, s.w1.id), null, `${variant}: no record`);
  }
});
