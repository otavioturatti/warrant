/**
 * Offline: the guardian command deals its share only for a redistribution
 * this computer agreed to, with the cards the person saw (audit of Dec 18:
 * K1, P1, P2 and G6). A lying RPC that shows a redistribution "approved" with
 * its own keys gets nothing; a refresh that puts another x25519 key on a
 * staying guardian's address is flagged and refused; a guardian that did not
 * approve does not deal unless it says so with `reshare <id>`.
 */

import assert from "node:assert/strict";
import { mkdtempSync as mkdtempSyncFs, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { ContractError, parseInstance, x25519ToText, type DeployedInstance, type EncryptedShare } from "@warrant/chain";
import { toHex, x25519Keypair } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant } from "../../chain/testing/memory.js";
import { approveReshare, dkgStep, guardianContext, proposeReshare, runNext, type GuardianContext } from "../src/guardian.js";
import { initIdentity, type Identity } from "../src/identity.js";
import { render, type GuardianEvent } from "../src/messages.js";

const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
const fresh = () => {
  const d = mkdtempSyncFs(join(tmpdir(), "warrant-consent-"));
  made.push(d);
  return join(d, "home");
};

function instanceFor(chain: MemoryWarrant, ids: Identity[]): DeployedInstance {
  return parseInstance(
    {
      network: "testnet",
      contract: chain.contractId,
      registry: "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU",
      auditorId: 0,
      token: "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO",
      guardians: ids.map((id, i) => ({ index: i + 1, address: id.address, x25519: `x25519:${toHex(id.box.publicKey)}`, label: id.label })),
      labels: {},
      documents: {},
    },
    "memory",
  ) as DeployedInstance;
}

async function setup() {
  const homes = [fresh(), fresh(), fresh(), fresh()];
  const ids = (await Promise.all(homes.map((h, i) => initIdentity(h, { label: `g${i + 1}`, fund: async () => "funded" })))).map((r) => r.identity);
  const chain = new MemoryWarrant(ids.slice(0, 3).map((id) => ({ address: id.address, x25519: id.box.publicKey })));
  const transfers = new MemoryTransfers();
  const instance = instanceFor(chain, ids.slice(0, 3));
  const ctxs: GuardianContext[] = [];
  for (let i = 0; i < 3; i += 1) ctxs.push(await guardianContext({ home: homes[i]!, identity: ids[i]!, instance, chain, transfers }));
  for (let round = 0; round < 12; round += 1) {
    const outs = [];
    for (const c of ctxs) outs.push(await dkgStep(c));
    if (outs.every((o) => o.kind === "done")) break;
  }
  return { homes, ids, chain, transfers, instance, ctxs };
}

const collect = () => {
  const events: GuardianEvent[] = [];
  return { events, emit: (e: GuardianEvent) => events.push(e) };
};

/** A chain whose RPC lies about the redistribution in progress for guardian `who` and keeps the dealings it is handed. */
function lyingChain(chain: MemoryWarrant, who: number, fake: (real: MemoryWarrant) => Promise<{ dealt: number[] }>, captured: EncryptedShare[][]): MemoryWarrant {
  let dealt = false;
  return new Proxy(chain, {
    get(target, prop, recv) {
      if (prop === "activeReshare")
        return async () => {
          const r = await fake(target);
          return dealt ? { ...r, dealt: [...r.dealt, who] } : r;
        };
      if (prop === "postReshareDealing")
        return async (_s: unknown, _id: number, _b0: Uint8Array, _b1: Uint8Array, shares: EncryptedShare[]) => {
          captured.push(shares);
          dealt = true;
          return { hash: "00".repeat(32), ledger: 1, feeCharged: 100n, instructions: 1 };
        };
      const v = Reflect.get(target, prop, recv);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
}

test("P1: a dealer does not seal to a staying guardian's address under another x25519 key", async () => {
  const { homes, ids, chain, transfers, instance, ctxs } = await setup();
  // Guardian 3 proposes a "refresh" whose card for guardian 1 carries a second x25519 key of its own.
  const second = x25519Keypair();
  const tampered = [
    { address: ids[0]!.address, x25519: second.publicKey },
    { address: ids[1]!.address, x25519: ids[1]!.box.publicKey },
    { address: ids[2]!.address, x25519: ids[2]!.box.publicKey },
  ];
  const { id } = await chain.proposeReshare(ids[2]!.keypair, tampered);
  // Guardian 2's approval lands on chain (another tool, or an earlier version of the command).
  await chain.voteReshare(ids[1]!.keypair, id, tampered);
  const g2 = await guardianContext({ home: homes[1]!, identity: ids[1]!, instance, chain, transfers });
  const n2 = collect();
  await runNext(g2, { waitSeconds: 0, emit: n2.emit });
  const n1 = collect();
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: n1.emit });
  assert.deepEqual((await chain.activeReshare())!.dealt, [], "no honest guardian dealt to the tampered card");
  assert.ok(n2.events.some((e) => e.kind === "reshare-not-dealt" && e.id === id), JSON.stringify(n2.events));
  // Guardian 1, whose card was tampered with, is told so.
  const wrong = n1.events.find((e) => e.kind === "reshare-wrong-key");
  assert.ok(wrong, JSON.stringify(n1.events));
  assert.match(render("en", wrong), /your address is new guardian 1 with an x25519 key that is NOT yours/);
  assert.match(render("pt", wrong), /NÃO é a sua/);
});

test("P2 and K1: a redistribution the chain never approved is not dealt, whatever the RPC says", async () => {
  const { homes, ids, chain, transfers, instance } = await setup();
  const evil = [0, 1, 2].map(() => x25519Keypair());
  const captured: EncryptedShare[][] = [];
  const fake = async (real: MemoryWarrant) => ({
    id: 7,
    generation: await real.generation(),
    newGuardians: evil.map((e, x) => ({ address: ids[x]!.address, x25519: e.publicKey })),
    phase: "Dealing",
    approvals: [2, 3],
    dealt: [] as number[],
    dealers: [],
    confirmed: [],
    proposedAt: real.clock,
    updatedAt: real.clock,
    verification: [],
  });
  for (const who of [1, 2]) {
    const lying = lyingChain(chain, who, fake, captured);
    const ctx = await guardianContext({ home: homes[who - 1]!, identity: ids[who - 1]!, instance, chain: lying, transfers });
    await runNext(ctx, { waitSeconds: 0, emit: () => {} });
  }
  assert.equal(captured.length, 0, "the RPC received no dealing");
});

test("G6: a guardian that did not approve the redistribution does not deal its share unless it says so", async () => {
  const { homes, ids, chain, transfers, instance, ctxs } = await setup();
  const cards = [ids[0]!, ids[1]!, ids[3]!].map((x) => ({ address: x.address, x25519: x.box.publicKey }));
  const id = await proposeReshare(ctxs[0]!, cards, () => {});
  await approveReshare(ctxs[1]!, id, () => {});
  await runNext(ctxs[1]!, { waitSeconds: 0, emit: () => {} });
  const n3 = collect();
  await runNext(ctxs[2]!, { waitSeconds: 0, emit: n3.emit });
  assert.deepEqual((await chain.activeReshare())!.dealt, [2], "guardian 3 did not approve: it does not deal");
  const told = n3.events.find((e) => e.kind === "reshare-not-dealt");
  assert.ok(told, JSON.stringify(n3.events));
  assert.match(render("en", told), /npm run guardian -- reshare 1/);
  // The proposer approved by proposing: it deals.
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: () => {} });
  assert.deepEqual((await chain.activeReshare())!.dealt, [2, 1]);
  // With an explicit yes (npm run guardian -- reshare 1 in the dealing phase), guardian 3 deals too.
  const { consentReshare } = await import("../src/guardian.js");
  const c3 = await guardianContext({ home: homes[2]!, identity: ids[2]!, instance, chain, transfers });
  await consentReshare(c3, id, () => {});
  await runNext(c3, { waitSeconds: 0, emit: () => {} });
  assert.deepEqual((await chain.activeReshare())!.dealt, [2, 1, 3]);
});

test("a redistribution whose cards on chain are not the ones approved on this computer is refused", async () => {
  const { homes, ids, chain, transfers, instance, ctxs } = await setup();
  const cards = [ids[0]!, ids[1]!, ids[3]!].map((x) => ({ address: x.address, x25519: x.box.publicKey }));
  const id = await proposeReshare(ctxs[0]!, cards, () => {});
  await approveReshare(ctxs[1]!, id, () => {});
  // The RPC now shows redistribution 1 with the joining guardian's key swapped for its own.
  const evil = x25519Keypair();
  const captured: EncryptedShare[][] = [];
  const swapped = async (real: MemoryWarrant) => {
    const r = (await real.activeReshare())!;
    return { ...r, newGuardians: r.newGuardians.map((c, k) => (k === 2 ? { ...c, x25519: evil.publicKey } : c)) };
  };
  const lying = lyingChain(chain, 2, swapped, captured);
  const g2 = await guardianContext({ home: homes[1]!, identity: ids[1]!, instance, chain: lying, transfers });
  const n2 = collect();
  await runNext(g2, { waitSeconds: 0, emit: n2.emit });
  assert.equal(captured.length, 0);
  const err = n2.events.find((e) => e.kind === "reshare-error");
  assert.ok(err && err.kind === "reshare-error", JSON.stringify(n2.events));
  assert.match(err.message, /^refusing to deal in redistribution 1: the new guardians' cards on chain are not the ones approved on this computer/);
  assert.match(render("pt", err), /não são os que foram aprovados neste computador/);
});

test("the approval screen shows each card's x25519 key, who proposed and who approved, and flags a changed key; approving it needs --allow-key-change", async () => {
  const g = await import("../src/guardian.js");
  const { reshareScreen } = await import("../src/reshare-view.js");
  const { homes, ids, chain, transfers, instance, ctxs } = await setup();
  const second = x25519Keypair();
  const joining = ids[3]!;
  const cards = [
    { address: ids[0]!.address, x25519: second.publicKey },
    { address: ids[1]!.address, x25519: ids[1]!.box.publicKey },
    { address: joining.address, x25519: joining.box.publicKey },
  ];
  const { id } = await chain.proposeReshare(ids[2]!.keypair, cards);
  const g2 = await guardianContext({ home: homes[1]!, identity: ids[1]!, instance, chain, transfers });
  const r = (await chain.activeReshare())!;
  const v = await g.reviewReshare(g2, r);
  assert.equal(v.proposer.index, 3);
  assert.deepEqual(v.cards.map((c) => c.now), [1, 2, null]);
  assert.equal(toHex(v.cards[0]!.keyChangedFrom!), toHex(ids[0]!.box.publicKey));
  assert.equal(v.cards[1]!.keyChangedFrom, null);
  assert.equal(v.cards[2]!.inInstance, false, "the joining card is not in the instance file");
  assert.equal(v.keyChanged, true);
  for (const lang of ["en", "pt"] as const) {
    const text = reshareScreen(v, lang).join("\n");
    for (const c of cards) assert.ok(text.includes(x25519ToText(c.x25519)), `${lang}: the screen shows ${x25519ToText(c.x25519)}`);
    assert.ok(text.includes(x25519ToText(ids[0]!.box.publicKey)), `${lang}: and the key it replaces`);
    assert.match(text, lang === "pt" ? /proposta por: +guardião 3/ : /proposed by: +guardian 3/);
    assert.match(text, lang === "pt" ? /CHAVE DE CIFRA DIFERENTE/ : /DIFFERENT ENCRYPTION KEY/);
    assert.match(text, lang === "pt" ? /NÃO está no arquivo da instância/ : /NOT in the instance file/);
    assert.match(text, lang === "pt" ? /dois a dois, abrem tudo o que esta chave abre/ : /any two of them open everything this key opens/);
  }
  await assert.rejects(approveReshare(g2, id, () => {}), /^Error: refusing to approve redistribution 1: the card of new guardian 1 \(guardian 1 now\) carries another x25519 key than the one on chain/);
  assert.deepEqual((await chain.activeReshare())!.approvals, [3], "nothing was voted");
  // The proposer's own command refuses such cards too, without the option.
  await assert.rejects(proposeReshare(ctxs[0]!, cards, () => {}), /^Error: refusing to propose: the card of new guardian 1 \(guardian 1 now\) carries another x25519 key/);
  // With the explicit option the approval goes through and is recorded with those cards.
  await approveReshare(g2, id, () => {}, { allowKeyChange: true });
  assert.deepEqual((await chain.activeReshare())!.approvals, [3, 2]);
  const { parseArgs } = await import("../src/args.js");
  assert.deepEqual(parseArgs(["reshare", "1", "--allow-key-change"]), { command: "reshare", id: 1, allowKeyChange: true });
  assert.deepEqual(parseArgs(["reshare", "--cards", "a", "--allow-key-change", "--cards", "b", "--cards", "c"]), { command: "reshare", cards: ["a", "b", "c"], allowKeyChange: true });
  assert.deepEqual(parseArgs(["reshare", "1"]), { command: "reshare", id: 1 });
  const { errorText } = await import("../src/messages.js");
  for (const e of [
    "refusing to approve redistribution 1: the card of new guardian 1 (guardian 1 now) carries another x25519 key than the one on chain (x25519:ab); an address keeps its key in a redistribution unless its guardian confirms the new one by another channel, and only then run npm run guardian -- reshare 1 --allow-key-change",
    "refusing to propose: the card of new guardian 2 (in the instance file) carries another x25519 key than the one in the instance file (x25519:ab); an address keeps its key in a redistribution unless its guardian confirms the new one by another channel, and only then propose again with --allow-key-change",
    "there is no redistribution 4 in its dealing phase (see npm run guardian -- status)",
  ])
    assert.doesNotMatch(errorText("pt", e), /texto técnico/, e);
});

test("N5 (verification of Dec 20): an approval names the cards it approves, so one a lying RPC showed other cards for does not count on chain", async () => {
  const { homes, ids, chain, transfers, instance } = await setup();
  const card = (x: Identity) => ({ address: x.address, x25519: x.box.publicKey });
  // M (guardian 3) proposes on chain to remove guardian 1 and put an address of its own.
  const real = [ids[3]!, ids[1]!, ids[2]!].map(card);
  const { id } = await chain.proposeReshare(ids[2]!.keypair, real);
  // The RPC shows guardian 2 the same proposal as "replace M by guardian 4", proposed by guardian 1.
  const shown = [ids[0]!, ids[1]!, ids[3]!].map(card);
  const lying = new Proxy(chain, {
    get(target, prop, recv) {
      if (prop === "activeReshare")
        return async () => {
          const r = await target.activeReshare();
          return r ? { ...r, newGuardians: shown, approvals: r.approvals.map((a) => (a === 3 ? 1 : a)) } : r;
        };
      const v = Reflect.get(target, prop, recv);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
  const g2 = await guardianContext({ home: homes[1]!, identity: ids[1]!, instance, chain: lying, transfers });
  await assert.rejects(approveReshare(g2, id, () => {}), (e: unknown) => e instanceof ContractError && e.code === 76, "the contract refuses an approval of other cards (CardsMismatch)");
  const r = (await chain.activeReshare())!;
  assert.equal(r.phase, "Voting", "M's proposal did not get guardian 2's approval");
  assert.deepEqual(r.approvals, [3]);
});
