/**
 * `reshare <id>` decides only after its screen, in both phases (audit G7,
 * joined with the redistribution screen of audit G6). In the voting phase the
 * yes is a vote; in the dealing phase it is the agreement to deal this
 * guardian's share. At a terminal the command asks; without one it acts only
 * with `--confirm` and the code of that screen, a code that changes with
 * anything the screen shows about the proposal.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { parseInstance, x25519ToText, type DeployedInstance, type ReshareState } from "@warrant/chain";
import { toHex, x25519Keypair } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant } from "../../chain/testing/memory.js";
import { parseArgs } from "../src/args.js";
import { approveReshare, dkgStep, guardianContext, proposeReshare, reviewReshare, runNext, type GuardianContext } from "../src/guardian.js";
import { initIdentity } from "../src/identity.js";
import { type GuardianEvent } from "../src/messages.js";
import { saveConsent } from "../src/secrets.js";

const made: string[] = [];
const fresh = (): string => {
  const d = mkdtempSync(join(tmpdir(), "warrant-reshare-confirm-"));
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
  const refresh = ids.map((id) => ({ address: id.address, x25519: id.box.publicKey }));
  return { homes, ids, chain, transfers, instance, ctxs, refresh };
}

/** A guardian's terminal in a test: what it shows and asks, in order, and the answers given. */
function asker(o: { tty: boolean; answers?: boolean[] }) {
  const log: string[] = [];
  const asked: string[] = [];
  const answers = [...(o.answers ?? [])];
  return {
    log,
    asked,
    io: {
      tty: o.tty,
      say: (l = "") => void log.push(l),
      ask: async (q: string) => {
        asked.push(q);
        log.push(`? ${q}`);
        return answers.shift() ?? false;
      },
    },
    text: () => log.join("\n"),
  };
}

const codeIn = (text: string, id: number): string => {
  const m = text.match(new RegExp(`npm run guardian -- reshare ${id} --confirm ([0-9a-f]{8})`));
  assert.ok(m, `the screen shows how to confirm reshare ${id}:\n${text}`);
  return m[1]!;
};

const collect = () => {
  const events: GuardianEvent[] = [];
  return { events, emit: (e: GuardianEvent) => void events.push(e) };
};

test("args: reshare <id> takes --confirm with the 8-character code, alone or with --allow-key-change; anything else is refused", () => {
  assert.deepEqual(parseArgs(["reshare", "2", "--confirm", "AB12cd34"]), { command: "reshare", id: 2, confirm: "ab12cd34" });
  assert.deepEqual(parseArgs(["reshare", "2", "--confirm=ab12cd34"]), { command: "reshare", id: 2, confirm: "ab12cd34" });
  assert.deepEqual(parseArgs(["reshare", "2", "--allow-key-change", "--confirm", "ab12cd34"]), { command: "reshare", id: 2, allowKeyChange: true, confirm: "ab12cd34" });
  assert.deepEqual(parseArgs(["reshare", "2", "--confirm", "ab12cd34", "--allow-key-change"]), { command: "reshare", id: 2, allowKeyChange: true, confirm: "ab12cd34" });
  // Without it, the commands are the ones of the guides.
  assert.deepEqual(parseArgs(["reshare", "2"]), { command: "reshare", id: 2 });
  assert.deepEqual(parseArgs(["reshare", "2", "--allow-key-change"]), { command: "reshare", id: 2, allowKeyChange: true });
  // PowerShell's npm.ps1 drops the --: npm keeps --confirm and --allow-key-change as its own settings and hands the code on as a word.
  assert.deepEqual(parseArgs(["reshare", "2", "ab12cd34"], { npm_config_confirm: "true" }), { command: "reshare", id: 2, confirm: "ab12cd34" });
  assert.deepEqual(parseArgs(["reshare", "2", "ab12cd34"], { npm_config_confirm: "true", npm_config_allow_key_change: "true" }), { command: "reshare", id: 2, allowKeyChange: true, confirm: "ab12cd34" });
  // A proposal takes no code: it is not a decision on something shown.
  assert.throws(() => parseArgs(["reshare", "--cards", "a", "--cards", "b", "--cards", "c", "--confirm", "ab12cd34"]), /reshare needs three guardian cards/);
  assert.throws(() => parseArgs(["reshare", "2", "--confirm", "x"]), /--confirm needs the 8-character code/);
  assert.throws(() => parseArgs(["reshare", "2", "--confirm"]), /--confirm needs a value/);
});

test("the code of reshare <id> changes with anything its screen shows: the proposal, the current guardians, the names and keys of the instance file", async () => {
  const { chain, ctxs, refresh } = await setup();
  const { reshareCode } = await import("../src/decide.js");
  await proposeReshare(ctxs[0]!, refresh, () => {});
  const r = (await chain.activeReshare())!;
  const ctx = ctxs[2]!;
  const base = reshareCode(ctx, r);
  assert.equal(reshareCode(ctx, { ...r }), base, "the same proposal, the same code");
  assert.equal(reshareCode(ctxs[1]!, r), base, "the same for every guardian of the instance");
  const other = x25519Keypair().publicKey;
  const variants: [string, ReshareState, GuardianContext?][] = [
    ["another id", { ...r, id: r.id + 1 }],
    ["another generation", { ...r, generation: r.generation + 1 }],
    ["another phase", { ...r, phase: "Dealing" }],
    ["proposed at another time", { ...r, proposedAt: r.proposedAt + 1 }],
    ["another proposer", { ...r, approvals: [2] }],
    ["one more approval", { ...r, approvals: [1, 3] }],
    ["another key on a card", { ...r, newGuardians: r.newGuardians.map((c, k) => (k === 2 ? { ...c, x25519: other } : c)) }],
    ["the cards in another order", { ...r, newGuardians: [r.newGuardians[1]!, r.newGuardians[0]!, r.newGuardians[2]!] }],
    ["another guardian leaving", r, { ...ctx, guardians: ctx.guardians.map((g) => (g.index === 3 ? { ...g, address: "GLEAVESXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX" } : g)) }],
    ["another key of a current guardian", r, { ...ctx, guardians: ctx.guardians.map((g) => (g.index === 1 ? { ...g, x25519: other } : g)) }],
    ["another name in the instance file", r, { ...ctx, instance: { ...ctx.instance, guardians: ctx.instance.guardians.map((g) => (g.address === ctx.guardians[2]!.address ? { ...g, label: "someone else" } : g)) } }],
    ["another key in the instance file", r, { ...ctx, instance: { ...ctx.instance, guardians: ctx.instance.guardians.map((g) => (g.address === ctx.guardians[2]!.address ? { ...g, x25519: x25519ToText(other) } : g)) } }],
  ];
  const codes = new Map<string, string>([["base", base]]);
  for (const [what, v, c] of variants) {
    const k = reshareCode(c ?? ctx, v);
    assert.notEqual(k, base, `${what} changes the code`);
    codes.set(what, k);
  }
  assert.equal(new Set(codes.values()).size, codes.size, "every change gives its own code");
});

test("reshare <id> in the voting phase: the screen, then nothing without that screen's code or a yes; with the code it approves (audit G7)", async () => {
  const { chain, ctxs, refresh } = await setup();
  const { reshareById } = await import("../src/decide.js");
  const id = await proposeReshare(ctxs[0]!, refresh, () => {});
  const r = (await chain.activeReshare())!;

  const blind = asker({ tty: false });
  assert.deepEqual(await reshareById(ctxs[1]!, id, "en", blind.io, () => {}), { act: false, exitCode: 2 });
  assert.match(blind.log[0]!, new RegExp(`Redistribution ${id} \\(phase Voting\\)`), "the screen comes first");
  assert.match(blind.text(), /proposed by:\s+guardian 1/);
  const code = codeIn(blind.text(), id);
  assert.deepEqual(blind.asked, [], "no terminal: no question");
  assert.deepEqual((await chain.activeReshare())!.approvals, [1], "not approved");
  assert.equal(reviewReshare(ctxs[1]!, r).consent, "no", "no cards recorded on this computer");

  const tty = asker({ tty: true, answers: [false] });
  assert.deepEqual(await reshareById(ctxs[1]!, id, "pt", tty.io, () => {}), { act: false, exitCode: 0 });
  assert.deepEqual(tty.asked, ["Aprovar a troca dos guardiões? (s/n)"]);
  const asked = tty.log.indexOf("? Aprovar a troca dos guardiões? (s/n)");
  assert.ok(asked > tty.log.findIndex((l) => /Troca de guardiões \d+ \(fase Voting\)/.test(l)), "the question comes after the screen");
  assert.ok(asked > tty.log.findIndex((l) => /x25519:/.test(l)), "after the cards and their keys");

  const wrong = asker({ tty: false });
  assert.deepEqual(await reshareById(ctxs[1]!, id, "en", wrong.io, () => {}, { confirm: code === "00000000" ? "11111111" : "00000000" }), { act: false, exitCode: 2 });
  assert.match(wrong.text(), /The confirmation code is not this screen's/);
  assert.deepEqual((await chain.activeReshare())!.approvals, [1], "still not approved");

  const yes = collect();
  assert.deepEqual(await reshareById(ctxs[1]!, id, "en", asker({ tty: false }).io, yes.emit, { confirm: code }), { act: true, endorse: false });
  assert.deepEqual((await chain.activeReshare())!.approvals, [1, 2]);
  assert.ok(yes.events.some((e) => e.kind === "reshare-voted"), JSON.stringify(yes.events));
});

test("reshare <id> in the dealing phase: agreeing to deal needs the same yes; without it nothing is recorded and nothing is dealt (audit G7 and G6)", async () => {
  const { chain, ctxs, refresh } = await setup();
  const { reshareById } = await import("../src/decide.js");
  const id = await proposeReshare(ctxs[0]!, refresh, () => {});
  await approveReshare(ctxs[1]!, id, () => {});
  const r = (await chain.activeReshare())!;
  assert.equal(r.phase, "Dealing");

  // Guardian 3 did not approve: its command shows the screen and stops.
  const blind = asker({ tty: false });
  assert.deepEqual(await reshareById(ctxs[2]!, id, "en", blind.io, () => {}), { act: false, exitCode: 2 });
  assert.match(blind.log[0]!, new RegExp(`Redistribution ${id} \\(phase Dealing\\)`));
  const code = codeIn(blind.text(), id);
  const tty = asker({ tty: true, answers: [false] });
  assert.deepEqual(await reshareById(ctxs[2]!, id, "en", tty.io, () => {}), { act: false, exitCode: 0 });
  assert.deepEqual(tty.asked, ["Approve replacing the guardians? (y/n)"]);
  assert.equal(reviewReshare(ctxs[2]!, r).consent, "no", "nothing recorded");
  await runNext(ctxs[2]!, { waitSeconds: 0, emit: () => {} });
  assert.ok(!(await chain.activeReshare())!.dealt.includes(3), "guardian 3 did not deal");

  // With that screen's code it records the cards and deals.
  const yes = collect();
  assert.deepEqual(await reshareById(ctxs[2]!, id, "en", asker({ tty: false }).io, yes.emit, { confirm: code }), { act: true, endorse: false });
  assert.equal(reviewReshare(ctxs[2]!, r).consent, "yes");
  assert.ok(yes.events.some((e) => e.kind === "reshare-consented"), JSON.stringify(yes.events));
  await runNext(ctxs[2]!, { waitSeconds: 0, emit: () => {} });
  assert.ok((await chain.activeReshare())!.dealt.includes(3), "guardian 3 dealt once it said yes");
});

test("reshare <id> by a guardian that agreed on this computer to other cards asks again; without a yes it keeps what it agreed to (audit G7)", async () => {
  const { homes, chain, ctxs, refresh } = await setup();
  const { reshareById } = await import("../src/decide.js");
  const id = await proposeReshare(ctxs[0]!, refresh, () => {});
  await approveReshare(ctxs[1]!, id, () => {});
  const r = (await chain.activeReshare())!;
  // What guardian 1 agreed to on its computer is not what the chain (or the RPC) now shows.
  const other = [refresh[0]!, refresh[1]!, { address: refresh[2]!.address, x25519: x25519Keypair().publicKey }];
  saveConsent(homes[0]!, chain.contractId, { reshare: id, generation: r.generation, cards: other, how: "proposed", allowKeyChange: false });
  assert.equal(reviewReshare(ctxs[0]!, r).consent, "other-cards");

  const blind = asker({ tty: false });
  assert.deepEqual(await reshareById(ctxs[0]!, id, "en", blind.io, () => {}), { act: false, exitCode: 2 });
  assert.match(blind.text(), /The cards on chain are NOT the ones you approved on this computer/);
  assert.equal(reviewReshare(ctxs[0]!, r).consent, "other-cards", "what it agreed to is kept");
  const tty = asker({ tty: true, answers: [false] });
  assert.deepEqual(await reshareById(ctxs[0]!, id, "en", tty.io, () => {}), { act: false, exitCode: 0 });
  assert.deepEqual(tty.asked, ["Approve replacing the guardians? (y/n)"]);
  assert.equal(reviewReshare(ctxs[0]!, r).consent, "other-cards");

  // A guardian whose computer already agreed to exactly these cards is not asked again.
  const g2 = asker({ tty: false });
  assert.deepEqual(await reshareById(ctxs[1]!, id, "en", g2.io, () => {}), { act: true, endorse: false });
  assert.deepEqual(g2.asked, []);
});

test("reshare <id> refuses a card that carries another x25519 key before asking anything, unless --allow-key-change", async () => {
  const { ids, chain, ctxs, refresh } = await setup();
  const { reshareById } = await import("../src/decide.js");
  // Guardian 3 proposes a "refresh" that gives guardian 1's address a key of its own.
  const tampered = [{ address: refresh[0]!.address, x25519: x25519Keypair().publicKey }, refresh[1]!, refresh[2]!];
  const { id } = await chain.proposeReshare(ids[2]!.keypair, tampered);

  const tty = asker({ tty: true, answers: [true] });
  await assert.rejects(reshareById(ctxs[1]!, id, "en", tty.io, () => {}), /refusing to approve redistribution \d+: the card of new guardian 1 \(guardian 1 now\) carries another x25519 key/);
  assert.match(tty.text(), /DIFFERENT ENCRYPTION KEY/, "the screen was shown");
  assert.deepEqual(tty.asked, [], "nothing asked");
  assert.deepEqual((await chain.activeReshare())!.approvals, [3]);

  // With --allow-key-change the decision is asked for as for any other redistribution.
  const allowed = asker({ tty: true, answers: [false] });
  assert.deepEqual(await reshareById(ctxs[1]!, id, "en", allowed.io, () => {}, { allowKeyChange: true }), { act: false, exitCode: 0 });
  assert.deepEqual(allowed.asked, ["Approve replacing the guardians? (y/n)"]);
});
