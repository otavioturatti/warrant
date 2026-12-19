/**
 * `approve <id>` and `extend <id>` decide only after showing what they decide
 * on (audit G7). At a terminal they ask; without one they act only with
 * --confirm <code>, a code that only the screen of that decision shows.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { parseInstance, type DeployedInstance } from "@warrant/chain";
import { pointFromBytes, toHex } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant, syntheticTransfer } from "../../chain/testing/memory.js";
import { createAuthority, openWarrant, registerAuthority, requestExtension, scopeFromTransfers } from "../../cli/src/authority-core.js";
import { parseArgs } from "../src/args.js";
import { approveAndDeliver, approveExtension, approveReshare, dkgStep, guardianContext, proposeReshare, reviewWarrant, type GuardianContext } from "../src/guardian.js";
import { initIdentity } from "../src/identity.js";

const made: string[] = [];
const fresh = (): string => {
  const d = mkdtempSync(join(tmpdir(), "warrant-confirm-"));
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
  return { chain, instance, ctxs, auth, open, ids };
}

/** A guardian's terminal in a test: the lines shown, the questions asked and the answers given. */
function asker(o: { tty: boolean; answers?: boolean[] }) {
  const lines: string[] = [];
  const asked: string[] = [];
  const answers = [...(o.answers ?? [])];
  return {
    lines,
    asked,
    io: {
      tty: o.tty,
      say: (l = "") => void lines.push(l),
      ask: async (q: string) => {
        asked.push(q);
        return answers.shift() ?? false;
      },
    },
    text: () => lines.join("\n"),
  };
}

const codeIn = (text: string, command: string, id: number): string => {
  const m = text.match(new RegExp(`npm run guardian -- ${command} ${id} --confirm ([0-9a-f]{8})`));
  assert.ok(m, `the screen shows how to confirm ${command} ${id}:\n${text}`);
  return m[1]!;
};

test("args: approve, extend and reshare <id> take --confirm with the 8-character code; anything else is refused", () => {
  assert.deepEqual(parseArgs(["approve", "3", "--confirm", "AB12cd34"]), { command: "approve", id: 3, wait: 900, confirm: "ab12cd34" });
  assert.deepEqual(parseArgs(["approve", "3", "--confirm=ab12cd34", "--wait", "1m"]), { command: "approve", id: 3, wait: 60, confirm: "ab12cd34" });
  assert.deepEqual(parseArgs(["extend", "4", "--confirm", "0011aabb"]), { command: "extend", id: 4, confirm: "0011aabb" });
  // Without it, the commands are the ones of the guides.
  assert.deepEqual(parseArgs(["approve", "3"]), { command: "approve", id: 3, wait: 900 });
  assert.deepEqual(parseArgs(["extend", "4"]), { command: "extend", id: 4 });
  // PowerShell's npm.ps1 drops the --: npm keeps --confirm as its own setting and hands the code on as a word.
  assert.deepEqual(parseArgs(["approve", "3", "ab12cd34"], { npm_config_confirm: "true" }), { command: "approve", id: 3, wait: 900, confirm: "ab12cd34" });
  assert.deepEqual(parseArgs(["reshare", "2", "--confirm", "ab12cd34"]), { command: "reshare", id: 2, confirm: "ab12cd34" });
  assert.deepEqual(parseArgs(["reshare", "2", "ab12cd34"], { npm_config_confirm: "true" }), { command: "reshare", id: 2, confirm: "ab12cd34" });
  assert.deepEqual(parseArgs(["reshare", "2"]), { command: "reshare", id: 2 });
  assert.throws(() => parseArgs(["reshare", "--cards", "a", "--cards", "b", "--cards", "c", "--confirm", "ab12cd34"]), /reshare needs three guardian cards/);
  assert.throws(() => parseArgs(["reshare", "2", "--confirm", "x"]), /--confirm needs the 8-character code/);
  assert.throws(() => parseArgs(["approve", "3", "--confirm", "yes"]), /--confirm needs the 8-character code/);
  assert.throws(() => parseArgs(["extend", "4", "--confirm", "ab12cd3"]), /--confirm needs the 8-character code/);
});

test("approve <id> without a terminal shows the review and writes nothing without the code; with the code of that review it approves (audit G7)", async () => {
  const { chain, ctxs, open } = await setup();
  const { decideApproval } = await import("../src/decide.js");
  const seven = await open("order 7");
  const eight = await open("order 8");

  const first = asker({ tty: false });
  const d = await decideApproval(ctxs[0]!, eight, "en", first.io);
  assert.deepEqual(d, { act: false, exitCode: 2 }, "nothing is decided without the code");
  assert.match(first.text(), new RegExp(`^Warrant ${eight} \\(state`, "m"), "the review was shown");
  assert.match(first.text(), /legal basis/);
  const code8 = codeIn(first.text(), "approve", eight);
  assert.deepEqual((await chain.warrant(eight))!.approvals, [], "not voted");

  // The code of warrant 8 does not approve warrant 7 (approve 7 typed instead of 8, or the other way round).
  const wrong = asker({ tty: false });
  assert.deepEqual(await decideApproval(ctxs[0]!, seven, "en", wrong.io, code8), { act: false, exitCode: 2 });
  assert.match(wrong.text(), /The confirmation code is not this screen's/);
  assert.deepEqual((await chain.warrant(seven))!.approvals, []);

  // The code the review showed: approved, and the pending authority endorsed, as the review said.
  const ok = asker({ tty: false });
  const go = await decideApproval(ctxs[0]!, eight, "en", ok.io, code8);
  assert.deepEqual(go, { act: true, endorse: true });
  await approveAndDeliver(ctxs[0]!, eight, { waitSeconds: 0, emit: () => {}, endorse: go.act && go.endorse });
  assert.deepEqual((await chain.warrant(eight))!.approvals, [1]);

  // Once voted, approve only resumes the delivery: no code needed.
  assert.deepEqual(await decideApproval(ctxs[0]!, eight, "en", asker({ tty: false }).io), { act: true, endorse: false });
});

test("approve <id> at a terminal asks after the review, naming the endorsement; no is no (audit G7, G8)", async () => {
  const { chain, ctxs, open } = await setup();
  const { decideApproval } = await import("../src/decide.js");
  const id = await open("order 1");
  const no = asker({ tty: true, answers: [false] });
  assert.deepEqual(await decideApproval(ctxs[1]!, id, "pt", no.io), { act: false, exitCode: 0 });
  assert.equal(no.asked.length, 1);
  assert.match(no.asked[0]!, /^Aprovar esta ordem\? Aprovar também endossa a autoridade "Example Court, testnet fiction"/);
  assert.ok(no.lines.findIndex((l) => /^Ordem \d+ \(estado/.test(l)) >= 0, "the review came before the question");
  assert.match(no.text(), /Nada foi feito/);
  assert.deepEqual((await chain.warrant(id))!.approvals, []);
  const yes = asker({ tty: true, answers: [true] });
  assert.deepEqual(await decideApproval(ctxs[1]!, id, "pt", yes.io), { act: true, endorse: true });
});

test("approve <id> of a warrant whose checks fail shows them, asks nothing and refuses as before", async () => {
  const { instance, ctxs, open } = await setup();
  const { decideApproval } = await import("../src/decide.js");
  const id = await open("order 1");
  instance.sealedDocuments = {}; // the legal basis is not in the instance file: its check fails
  const a = asker({ tty: true, answers: [true] });
  await assert.rejects(decideApproval(ctxs[0]!, id, "en", a.io), /^Error: refusing to approve warrant \d+: 1 automatic check\(s\) failed/);
  assert.equal(a.asked.length, 0, "no question");
  assert.match(a.text(), /FAIL/, "the review with the failed check was shown first");
});

test("extend <id> shows the extension and asks; without a terminal it votes only with the code of that screen (audit G7)", async () => {
  const { chain, instance, ctxs, auth, open } = await setup();
  const { decideExtension } = await import("../src/decide.js");
  const id = await open("order 1");
  await approveAndDeliver(ctxs[0]!, id, { waitSeconds: 0, emit: () => {}, endorse: true });
  await approveAndDeliver(ctxs[1]!, id, { waitSeconds: 0, emit: () => {}, endorse: true });
  const req = await requestExtension(chain, auth, id, { noticeIn: 3600, orderText: "order 1, extended" });
  instance.sealedDocuments[toHex(req.orderHash)] = req.orderDocument;

  const blind = asker({ tty: false });
  assert.deepEqual(await decideExtension(ctxs[2]!, id, "pt", blind.io), { act: false, exitCode: 2 });
  assert.match(blind.text(), /Prorrogação pedida pela autoridade/);
  const code = codeIn(blind.text(), "extend", id);
  assert.deepEqual(await chain.extensionVotes(id), [], "not voted");
  assert.deepEqual(await decideExtension(ctxs[2]!, id, "pt", asker({ tty: false }).io, "00000000"), { act: false, exitCode: 2 });
  assert.deepEqual(await decideExtension(ctxs[2]!, id, "pt", asker({ tty: false }).io, code), { act: true, endorse: false });
  await approveExtension(ctxs[2]!, id, () => {});
  assert.deepEqual((await chain.extensionVotes(id)).map((v) => v.guardian), [3]);

  const tty = asker({ tty: true, answers: [false] });
  assert.deepEqual(await decideExtension(ctxs[0]!, id, "en", tty.io), { act: false, exitCode: 0 });
  assert.deepEqual(tty.asked, ["Approve this extension? (y/n)"]);
});

test("review shows the code to approve by command only while this guardian still has a decision to take", async () => {
  const { ctxs, open } = await setup();
  const { reviewFooter, approvalCode } = await import("../src/decide.js");
  const id = await open("order 1");
  const rv = await reviewWarrant(ctxs[0]!, id);
  assert.deepEqual(reviewFooter(ctxs[0]!, rv, "en"), [`To approve this warrant after reading this screen, run: npm run guardian -- approve ${id} --confirm ${approvalCode(ctxs[0]!, rv)} (the code changes if the warrant does)`]);
  assert.match(reviewFooter(ctxs[0]!, rv, "pt")[0]!, /^Para aprovar esta ordem depois de ler esta tela, rode: npm run guardian -- approve/);
  await approveAndDeliver(ctxs[0]!, id, { waitSeconds: 0, emit: () => {}, endorse: true });
  assert.deepEqual(reviewFooter(ctxs[0]!, await reviewWarrant(ctxs[0]!, id), "en"), [], "already voted");
  // Another guardian's code differs while the endorsement differs: guardian 1 endorsed, guardian 2's approval still endorses.
  const g2 = await reviewWarrant(ctxs[1]!, id);
  assert.equal(g2.endorses, true);
});

test("reshare <id> asks after the screen of the redistribution; without a terminal it approves only with that screen's code (audit G7)", async () => {
  const { chain, ctxs, ids } = await setup();
  const { decideReshare, reshareFooter } = await import("../src/decide.js");
  // Guardian 1 proposes a refresh of the shares (the same three cards).
  const id = await proposeReshare(ctxs[0]!, ids.map((r) => ({ address: r.identity.address, x25519: r.identity.box.publicKey })), () => {});
  const r = (await chain.activeReshare())!;

  const blind = asker({ tty: false });
  assert.deepEqual(await decideReshare(ctxs[1]!, r, "en", blind.io), { act: false, exitCode: 2 });
  const code = codeIn(blind.text(), "reshare", id);
  assert.deepEqual(reshareFooter(ctxs[1]!, r, "en"), [blind.lines.at(-1)], "status shows the same line");
  assert.deepEqual(reshareFooter(ctxs[0]!, r, "en"), [], "nothing left to decide for the proposer");
  assert.deepEqual((await chain.activeReshare())!.approvals, [1], "not approved");
  assert.deepEqual(await decideReshare(ctxs[1]!, r, "en", asker({ tty: false }).io, "00000000"), { act: false, exitCode: 2 });

  const tty = asker({ tty: true, answers: [false] });
  assert.deepEqual(await decideReshare(ctxs[1]!, r, "pt", tty.io), { act: false, exitCode: 0 });
  assert.deepEqual(tty.asked, ["Aprovar a troca dos guardiões? (s/n)"]);

  assert.deepEqual(await decideReshare(ctxs[1]!, r, "en", asker({ tty: false }).io, code), { act: true, endorse: false });
  await approveReshare(ctxs[1]!, id, () => {});
  assert.deepEqual((await chain.activeReshare())!.approvals, [1, 2]);
});

