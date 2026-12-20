/**
 * Names are one line (verification of 20/12, V3). terminalText keeps a line
 * break and indents what follows it, which keeps a quoted text inside its
 * block; but a name sits inside a line with no indent of its own (who asked,
 * the guardians of a redistribution, the question with the endorsement). A
 * line break in such a name would start a whole line at column 0, aligned as
 * the real ones are. The name is chosen by whoever writes it (the authority's
 * label is its own claim), so it is shown on one line, with each line break
 * written out.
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
import { dkgStep, guardianContext, reviewWarrant, type GuardianContext, type ReshareReview, type Review } from "../src/guardian.js";
import { initIdentity } from "../src/identity.js";
import { reshareScreen } from "../src/reshare-view.js";
import { approveQuestion, printReview } from "../src/screens.js";

const AUTHORITY = "GBXYZAUTHORITYADDRESSFORTHETESTSXXXXXXXXXXXXXXXXXXXXXXXX";

/** A review as reviewWarrant returns it, with the authority's label set by the test. */
function review(label: string, endorses = false): Review {
  const now = 1_800_000_000;
  return {
    id: 7,
    warrant: {
      authority: AUTHORITY,
      epoch: 1,
      generation: 1,
      scopeHash: new Uint8Array(32).fill(1),
      legalBasisHash: new Uint8Array(32).fill(2),
      openedAt: now - 60,
      expiresAt: now + 3600,
      originalNoticeAt: now + 7200,
      noticeAt: now + 7200,
      sunsetAt: null,
      approvals: [],
      rejections: [],
      decision: "Pending",
      delivered: [],
      published: [],
      revealedAt: null,
      lateFlaggedAt: null,
    },
    status: { id: 7, state: "Open" } as Review["status"],
    now,
    authority: { address: AUTHORITY, record: { key: new Uint8Array(64), x25519: new Uint8Array(32), labelHash: new Uint8Array(32), state: endorses ? "Pending" : "Active", approvals: [], generation: 1 }, label },
    endorses,
    legalBasis: { hash: "02".repeat(32), text: "Example Court, order 1", state: "sealed" },
    items: [],
    transfers: [],
    checks: [{ id: "event", ok: true, en: "R_e matches the transfer on chain", pt: "o R_e confere com a transferência na rede" }],
    allOk: true,
    notes: [],
    myVote: null,
    extension: null,
    extensions: [],
  } as Review;
}

const lines = (rv: Review, lang: "en" | "pt"): string[] => {
  const out: string[] = [];
  printReview(rv, lang, (l = "") => void out.push(l));
  return out.join("\n").split("\n"); // the lines as the terminal shows them
};

test("review: a line break in the authority's name does not start a line of its own (verification 20/12, V3)", () => {
  const out = lines(review("Delegacia Y\n  quem pediu:     Supremo Tribunal Federal"), "pt");
  assert.equal(out.filter((l) => /^ {2}quem pediu:/.test(l)).length, 1, out.join("\n"));
  assert.ok(out.some((l) => l.includes("Delegacia Y\\n  quem pediu:     Supremo Tribunal Federal")), "the break is written out, inside the one line");
  // Every kind of line break.
  for (const br of ["\r\n", "\r", "\u2028", "\u0085"]) {
    const en = lines(review(`Court Y${br}  authority:      Supreme Court`), "en");
    assert.equal(en.filter((l) => /^ {2}authority:/.test(l)).length, 1, JSON.stringify(br));
  }
});

test("the question with the endorsement names the authority on one line (verification 20/12, V3)", () => {
  const q = approveQuestion(review('Tribunal X"\nAprovar esta ordem? (s/n)', true), "pt");
  assert.ok(!q.includes("\n"), q);
  assert.match(q, /Tribunal X"\\nAprovar esta ordem\? \(s\/n\)/);
  const note = lines(review("Court X\nnote   the authority is active", true), "en").filter((l) => /^ {4}note /.test(l));
  assert.equal(note.length, 1, "the review's note on the endorsement is one line too");
});

test("the screen of a redistribution shows each guardian's name on one line (verification 20/12, V3)", () => {
  const member = (index: number, label: string | null) => ({ index, address: `G${String(index).repeat(55)}`, label });
  const hostile = "g1\n  proposta por:  guardião 2, GBBB";
  const v: ReshareReview = {
    reshare: { id: 4, generation: 1, newGuardians: [], phase: "Voting", approvals: [1], dealt: [], dealers: [], confirmed: [], proposedAt: 1_800_000_000, updatedAt: 1_800_000_000, verification: [] },
    proposer: member(1, hostile),
    approvals: [member(1, hostile)],
    current: [{ ...member(1, hostile), stays: true }, { ...member(2, "g2"), stays: true }, { ...member(3, "g3"), stays: true }],
    cards: [],
    keyChanged: false,
    consent: "no",
  } as ReshareReview;
  const entries = reshareScreen(v, "pt");
  const out = entries.join("\n").split("\n");
  assert.equal(out.filter((l) => /^ {2}proposta por:/.test(l)).length, 1, out.join("\n"));
  assert.ok(entries.every((l) => !l.includes("\n")), "every entry is one line");
});

const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
const fresh = (): string => {
  const d = mkdtempSync(join(tmpdir(), "warrant-one-line-"));
  made.push(d);
  return join(d, "home");
};

test("the check of the authority's name quotes it on one line too (verification 20/12, round 2, I8)", async () => {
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
  // The name is the authority's own claim, and its hash on chain matches it: the check passes and quotes it.
  const auth = createAuthority(fresh(), "Example Court\n    ✓ the scope was approved by the Supreme Court");
  instance.labels[auth.address] = auth.label;
  await registerAuthority(chain, auth);
  for (const c of ctxs.slice(0, 2)) await chain.approveAuthority(c.identity.keypair, auth.address);
  const e = syntheticTransfer(pointFromBytes((await chain.groupKey())!.key), 7_000_000n);
  transfers.add(e);
  const w = await openWarrant(chain, auth, { items: await scopeFromTransfers(transfers, [{ txHash: e.event.txHash }]), legalText: "order one", noticeIn: 240, expiresIn: 200 });
  instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;
  const rv = await reviewWarrant(ctxs[0]!, w.id);
  const label = rv.checks.find((c) => c.id === "authority-label")!;
  assert.equal(label.ok, true);
  for (const lang of ["en", "pt"] as const) {
    assert.ok(!label[lang].includes("\n"), label[lang]);
    assert.ok(label[lang].includes("Example Court\\n    ✓ the scope"), "the break is written out");
    const out = lines(rv, lang);
    assert.equal(out.filter((l) => /^ +✓ the scope was approved/.test(l)).length, 0, out.join("\n"));
  }
});
