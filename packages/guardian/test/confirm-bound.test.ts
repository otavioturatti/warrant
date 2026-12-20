/**
 * The code of `--confirm` names a screen; it does not bind it (verification of
 * 20/12, N2). It is 8 hex characters, 32 bits: with about 2^32 hashes, seconds
 * of work, a lying RPC finds another state (cards of its own, another date)
 * whose code is the one the person read. So a command acts on `--confirm`
 * only when what it shows now has the full digest recorded on this computer
 * when that code was shown (by the command itself, `review` or `status`).
 *
 * These tests give every screen the same code through `codeSeam`, as a
 * collision would, instead of searching for one.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { parseInstance, type DeployedInstance, type ReshareState } from "@warrant/chain";
import { pointFromBytes, toHex, x25519Keypair } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant, syntheticTransfer } from "../../chain/testing/memory.js";
import { createAuthority, openWarrant, registerAuthority, requestExtension, scopeFromTransfers } from "../../cli/src/authority-core.js";
import { approveAndDeliver, approveExtension, dkgStep, guardianContext, proposeReshare, reviewReshare, reviewWarrant, type GuardianContext } from "../src/guardian.js";
import { initIdentity } from "../src/identity.js";

const made: string[] = [];
const fresh = (): string => {
  const d = mkdtempSync(join(tmpdir(), "warrant-confirm-bound-"));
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

/** The chain as a lying RPC answers it once `lie.on` is set: `over` rewrites what some reads return. */
function lyingChain(chain: MemoryWarrant, over: Partial<Record<"warrant" | "extensionRequest" | "extensionVotes" | "activeReshare", (v: never) => unknown>>) {
  const lie = { on: false };
  const proxy = new Proxy(chain, {
    get(target, prop, receiver) {
      const v = Reflect.get(target, prop, receiver) as unknown;
      if (typeof v !== "function") return v;
      const f = (v as (...a: unknown[]) => unknown).bind(target);
      const rewrite = over[prop as keyof typeof over] as ((x: unknown) => unknown) | undefined;
      if (!rewrite) return f;
      return async (...a: unknown[]) => {
        const real = await f(...a);
        return lie.on && real ? rewrite(real) : real;
      };
    },
  });
  return { chain: proxy as MemoryWarrant, lie };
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

/** Runs `body` with every screen's code equal to "c0ffee00". */
async function sameCodeForAll(body: () => Promise<void>): Promise<void> {
  const { codeSeam } = await import("../src/decide.js");
  const real = codeSeam.short;
  codeSeam.short = () => "c0ffee00";
  try {
    await body();
  } finally {
    codeSeam.short = real;
  }
}

test("approve --confirm: another warrant on screen with the code the person read does nothing, and that code is spent (verification 20/12, N2)", async () => {
  const s = await setup();
  const { decideApproval } = await import("../src/decide.js");
  const id = await s.open("order 1");
  const { chain, lie } = lyingChain(s.chain, { warrant: (w: { noticeAt: number }) => ({ ...w, noticeAt: w.noticeAt + 7200 }) });
  const ctx = { ...s.ctxs[0]!, chain } as GuardianContext;
  await sameCodeForAll(async () => {
    const first = blind();
    assert.deepEqual(await decideApproval(ctx, id, "en", first.io), { act: false, exitCode: 2 });
    const code = codeIn(first.text(), "approve", id);
    lie.on = true; // the next answer of the RPC: the same warrant, another notice date
    const second = blind();
    assert.deepEqual(await decideApproval(ctx, id, "en", second.io, code), { act: false, exitCode: 2 }, "the code matches, the screen does not: nothing");
    assert.match(second.text(), /not what was shown with that code/);
    lie.on = false; // and back: the code that named two screens names none
    assert.deepEqual(await decideApproval(ctx, id, "en", blind().io, code), { act: false, exitCode: 2 });
  });
  assert.deepEqual((await s.chain.warrant(id))!.approvals, [], "not voted");
});

test("approve --confirm with a code this computer never showed does nothing; the command shows it, and then it works (verification 20/12, N2)", async () => {
  const s = await setup();
  const { decideApproval } = await import("../src/decide.js");
  const id = await s.open("order 1");
  await sameCodeForAll(async () => {
    // Guardian 1's screen showed the code; guardian 2 types it without its own command having shown it.
    const one = blind();
    await decideApproval(s.ctxs[0]!, id, "en", one.io);
    const code = codeIn(one.text(), "approve", id);
    const two = blind();
    assert.deepEqual(await decideApproval(s.ctxs[1]!, id, "en", two.io, code), { act: false, exitCode: 2 });
    assert.match(two.text(), /was not shown on this computer/);
    assert.equal(codeIn(two.text(), "approve", id), code, "this run showed it");
    assert.deepEqual(plain(await decideApproval(s.ctxs[1]!, id, "en", blind().io, code)), { act: true, endorse: true });
  });
});

test("review records the screen it shows the code with: approve --confirm acts on that screen, and not on another one (verification 20/12, N2)", async () => {
  const s = await setup();
  const { decideApproval, reviewFooter } = await import("../src/decide.js");
  const id = await s.open("order 1");
  const { chain, lie } = lyingChain(s.chain, { warrant: (w: { noticeAt: number }) => ({ ...w, noticeAt: w.noticeAt + 3600 }) });
  const ctx = { ...s.ctxs[2]!, chain } as GuardianContext;
  await sameCodeForAll(async () => {
    const line = reviewFooter(ctx, await reviewWarrant(ctx, id), "en")[0]!;
    const code = codeIn(line, "approve", id);
    lie.on = true;
    assert.deepEqual(await decideApproval(ctx, id, "en", blind().io, code), { act: false, exitCode: 2 });
  });
  // Without the lie, the code of the review approves.
  const line = reviewFooter(s.ctxs[2]!, await reviewWarrant(s.ctxs[2]!, id), "en")[0]!;
  assert.deepEqual(plain(await decideApproval(s.ctxs[2]!, id, "en", blind().io, codeIn(line, "approve", id))), { act: true, endorse: true });
});

test("extend --confirm: another extension on screen with the same code does nothing (verification 20/12, N2)", async () => {
  const s = await setup();
  const { decideExtension } = await import("../src/decide.js");
  const id = await s.open("order 1");
  await approveAndDeliver(s.ctxs[0]!, id, { waitSeconds: 0, emit: () => {}, endorse: true, recordFromReading: true });
  await approveAndDeliver(s.ctxs[1]!, id, { waitSeconds: 0, emit: () => {}, endorse: true, recordFromReading: true });
  const req = await requestExtension(s.chain, s.auth, id, { noticeIn: 3600, orderText: "order 1, extended" });
  s.instance.sealedDocuments[toHex(req.orderHash)] = req.orderDocument;
  const { chain, lie } = lyingChain(s.chain, { extensionRequest: (x: { newNoticeAt: number }) => ({ ...x, newNoticeAt: x.newNoticeAt + 30 * 86_400 }) });
  const ctx = { ...s.ctxs[2]!, chain } as GuardianContext;
  await sameCodeForAll(async () => {
    const first = blind();
    assert.deepEqual(await decideExtension(ctx, id, "en", first.io), { act: false, exitCode: 2 });
    const code = codeIn(first.text(), "extend", id);
    lie.on = true;
    assert.deepEqual(await decideExtension(ctx, id, "en", blind().io, code), { act: false, exitCode: 2 });
  });
  assert.deepEqual(await s.chain.extensionVotes(id), [], "not voted");
});

test("extend: the authority swaps its request for one with another salt and the same code; neither --confirm nor a vote after the screen reach it (verification 20/12, crypto addendum)", async () => {
  const s = await setup();
  const { decideExtension } = await import("../src/decide.js");
  const id = await s.open("order 1");
  await approveAndDeliver(s.ctxs[0]!, id, { waitSeconds: 0, emit: () => {}, endorse: true, recordFromReading: true });
  await approveAndDeliver(s.ctxs[1]!, id, { waitSeconds: 0, emit: () => {}, endorse: true, recordFromReading: true });
  // The authority's own requests, on the real chain: the same text and date each time, a new salt each time.
  const ask = async () => {
    const r = await requestExtension(s.chain, s.auth, id, { noticeIn: 3600, orderText: "order 1, extended" });
    s.instance.sealedDocuments[toHex(r.orderHash)] = r.orderDocument;
    return r;
  };
  const a = await ask();
  await sameCodeForAll(async () => {
    const first = blind();
    assert.deepEqual(await decideExtension(s.ctxs[2]!, id, "en", first.io), { act: false, exitCode: 2 });
    const code = codeIn(first.text(), "extend", id);
    const b = await ask();
    assert.notEqual(toHex(b.orderHash), toHex(a.orderHash), "another salt, another commitment");
    assert.equal(b.newNoticeAt, a.newNoticeAt, "the same date");
    assert.deepEqual(await decideExtension(s.ctxs[2]!, id, "en", blind().io, code), { act: false, exitCode: 2 }, "the code of A does not vote B");
  });
  // A swap after the decision, before the vote: the vote carries what was shown, and the command stops.
  await ask();
  const shown = blind();
  await decideExtension(s.ctxs[2]!, id, "en", shown.io);
  const d = await decideExtension(s.ctxs[2]!, id, "en", blind().io, codeIn(shown.text(), "extend", id));
  assert.equal(d.act, true);
  await ask();
  await assert.rejects(approveExtension(s.ctxs[2]!, id, () => {}, d.act ? d.seen : undefined), /changed after it was shown: nothing was voted/);
  assert.deepEqual(await s.chain.extensionVotes(id), [], "not voted");
});

test("extend: the code covers the whole request, also when it was asked (verification 20/12, crypto addendum)", async () => {
  const s = await setup();
  const { decideExtension } = await import("../src/decide.js");
  const id = await s.open("order 1");
  await approveAndDeliver(s.ctxs[0]!, id, { waitSeconds: 0, emit: () => {}, endorse: true, recordFromReading: true });
  await approveAndDeliver(s.ctxs[1]!, id, { waitSeconds: 0, emit: () => {}, endorse: true, recordFromReading: true });
  const req = await requestExtension(s.chain, s.auth, id, { noticeIn: 3600, orderText: "order 1, extended" });
  s.instance.sealedDocuments[toHex(req.orderHash)] = req.orderDocument;
  const { chain, lie } = lyingChain(s.chain, { extensionRequest: (x: { requestedAt: number }) => ({ ...x, requestedAt: x.requestedAt + 1 }) });
  const ctx = { ...s.ctxs[2]!, chain } as GuardianContext;
  const first = blind();
  await decideExtension(ctx, id, "en", first.io);
  lie.on = true;
  assert.deepEqual(await decideExtension(ctx, id, "en", blind().io, codeIn(first.text(), "extend", id)), { act: false, exitCode: 2 });
});

test("extend: the digest kept in shown-codes.json holds no unsalted hash of the order's text, only its salted commitment (verification 20/12, round 2, R2-2)", async () => {
  const s = await setup();
  const { extensionDigest } = await import("../src/decide.js");
  const id = await s.open("order 1");
  await approveAndDeliver(s.ctxs[0]!, id, { waitSeconds: 0, emit: () => {}, endorse: true, recordFromReading: true });
  await approveAndDeliver(s.ctxs[1]!, id, { waitSeconds: 0, emit: () => {}, endorse: true, recordFromReading: true });
  const req = await requestExtension(s.chain, s.auth, id, { noticeIn: 3600, orderText: "order 1, extended" });
  s.instance.sealedDocuments[toHex(req.orderHash)] = req.orderDocument;
  const rv = await reviewWarrant(s.ctxs[2]!, id);
  assert.equal(rv.extension!.orderText, "order 1, extended");
  // A guess of the text, tested against the digest, tells nothing: the digest does not depend on the text, only on its commitment.
  const guess = { ...rv, extension: { ...rv.extension!, orderText: "a template a reader of the folder might guess" } };
  assert.equal(extensionDigest(s.ctxs[2]!, guess), extensionDigest(s.ctxs[2]!, rv));
  const otherCommitment = { ...rv, extension: { ...rv.extension!, orderHash: toHex(new Uint8Array(32).fill(7)) } };
  assert.notEqual(extensionDigest(s.ctxs[2]!, otherCommitment), extensionDigest(s.ctxs[2]!, rv));
});

test("reshare <id> --confirm: other cards on screen with the code the person read are neither approved nor recorded (verification 20/12, N2)", async () => {
  const s = await setup();
  const { reshareById, reshareFooter } = await import("../src/decide.js");
  const id = await proposeReshare(s.ctxs[0]!, s.refresh, () => {});
  // The RPC's second answer: the same redistribution, with two cards whose keys it holds.
  const theirs = [x25519Keypair().publicKey, x25519Keypair().publicKey];
  const { chain, lie } = lyingChain(s.chain, {
    activeReshare: (r: ReshareState) => ({ ...r, newGuardians: r.newGuardians.map((g, k) => (k < 2 ? { ...g, x25519: theirs[k]! } : g)) }),
  });
  const ctx = { ...s.ctxs[1]!, chain } as GuardianContext;
  await sameCodeForAll(async () => {
    const first = blind();
    assert.deepEqual(await reshareById(ctx, id, "en", first.io, () => {}), { act: false, exitCode: 2 });
    const code = codeIn(first.text(), "reshare", id);
    lie.on = true;
    const second = blind();
    await assert.rejects(reshareById(ctx, id, "en", second.io, () => {}, { confirm: code }), /another x25519 key/, "keys changed for current addresses: refused before the code, as before");
    // The same with --allow-key-change: the code is the one read, the cards are not.
    const third = blind();
    assert.deepEqual(await reshareById(ctx, id, "en", third.io, () => {}, { confirm: code, allowKeyChange: true }), { act: false, exitCode: 2 });
    assert.match(third.text(), /not what was shown with that code/);
    // status, too, shows a code only for a screen it records.
    lie.on = false;
    const r = (await s.chain.activeReshare())!;
    assert.equal(codeIn(reshareFooter(ctx, r, "en")[0]!, "reshare", id), code);
  });
  assert.deepEqual((await s.chain.activeReshare())!.approvals, [1], "not approved");
  assert.equal(reviewReshare(s.ctxs[1]!, (await s.chain.activeReshare())!).consent, "no", "no cards recorded on this computer");
});

// ---------------------------------------------------------------- verification 20/12, I5: what is shown is what is decided on

/** A terminal whose person answers yes, while `meanwhile` changes the chain before the answer arrives. */
function slowYes(meanwhile: () => void) {
  const lines: string[] = [];
  return { lines, io: { tty: true, say: (l = "") => void lines.push(l), ask: async () => (meanwhile(), true) }, text: () => lines.join("\n") };
}

test("at a terminal, a yes to a warrant that changed while the person read does nothing (verification 20/12, I5)", async () => {
  const s = await setup();
  const { decideApproval, decideExtension, reshareById } = await import("../src/decide.js");
  const id = await s.open("order 1");
  const w = lyingChain(s.chain, { warrant: (x: { noticeAt: number }) => ({ ...x, noticeAt: x.noticeAt + 7200 }) });
  const yes = slowYes(() => (w.lie.on = true));
  assert.deepEqual(await decideApproval({ ...s.ctxs[0]!, chain: w.chain } as GuardianContext, id, "en", yes.io), { act: false, exitCode: 2 });
  assert.match(yes.text(), /The warrant changed while you were reading/);
  // Unchanged, the yes is a yes.
  assert.deepEqual(plain(await decideApproval(s.ctxs[0]!, id, "en", slowYes(() => {}).io)), { act: true, endorse: true });

  // The same for an extension and for a redistribution.
  await approveAndDeliver(s.ctxs[0]!, id, { waitSeconds: 0, emit: () => {}, endorse: true, recordFromReading: true });
  await approveAndDeliver(s.ctxs[1]!, id, { waitSeconds: 0, emit: () => {}, endorse: true, recordFromReading: true });
  const req = await requestExtension(s.chain, s.auth, id, { noticeIn: 3600, orderText: "order 1, extended" });
  s.instance.sealedDocuments[toHex(req.orderHash)] = req.orderDocument;
  const x = lyingChain(s.chain, { extensionRequest: (r: { newNoticeAt: number }) => ({ ...r, newNoticeAt: r.newNoticeAt + 86_400 }) });
  const ext = slowYes(() => (x.lie.on = true));
  assert.deepEqual(await decideExtension({ ...s.ctxs[2]!, chain: x.chain } as GuardianContext, id, "en", ext.io), { act: false, exitCode: 2 });
  assert.match(ext.text(), /The warrant changed while you were reading/);

  // A redistribution needs no warrant in progress: another instance.
  const t = await setup();
  const rid = await proposeReshare(t.ctxs[0]!, t.refresh, () => {});
  const r = lyingChain(t.chain, { activeReshare: (v: ReshareState) => ({ ...v, proposedAt: v.proposedAt + 1 }) });
  const re = slowYes(() => (r.lie.on = true));
  assert.deepEqual(await reshareById({ ...t.ctxs[1]!, chain: r.chain } as GuardianContext, rid, "en", re.io, () => {}), { act: false, exitCode: 2 });
  assert.match(re.text(), /The redistribution changed while you were reading/);
  assert.deepEqual((await t.chain.activeReshare())!.approvals, [1], "not approved");
});

test("extend <id> without a code: a first reading that says you already voted skips the question, and then nothing is voted (verification 20/12, round 3, R3-2)", async () => {
  const s = await setup();
  const { decideExtension } = await import("../src/decide.js");
  const id = await s.open("order 1");
  await approveAndDeliver(s.ctxs[0]!, id, { waitSeconds: 0, emit: () => {}, endorse: true, recordFromReading: true });
  await approveAndDeliver(s.ctxs[1]!, id, { waitSeconds: 0, emit: () => {}, endorse: true, recordFromReading: true });
  const req = await requestExtension(s.chain, s.auth, id, { noticeIn: 3600, orderText: "order 1, extended" });
  s.instance.sealedDocuments[toHex(req.orderHash)] = req.orderDocument;
  const real = (await s.chain.extensionRequest(id))!;
  const { chain, lie } = lyingChain(s.chain, { extensionVotes: (v: unknown[]) => [...v, { guardian: 3, newNoticeAt: real.newNoticeAt, orderHash: real.orderHash, generation: 1 }] });
  const ctx = { ...s.ctxs[2]!, chain } as GuardianContext;
  lie.on = true; // only for the screen: "you already voted"
  const d = await decideExtension(ctx, id, "en", blind().io);
  lie.on = false;
  // What cmdExtend does with the decision.
  if (d.act) await assert.rejects(approveExtension(ctx, id, () => {}, d.seen), /^Error: the extension request of warrant 1 was not shown on a screen of this computer: nothing was voted/);
  assert.deepEqual((await s.chain.extensionVotes(id)).map((v) => v.guardian), [], "guardian 3 did not vote");
});
