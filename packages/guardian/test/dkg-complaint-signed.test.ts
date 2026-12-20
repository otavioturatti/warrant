/**
 * Offline (verification of Dec 20, K2 residue): a lying RPC together with one
 * malicious guardian learned k by inventing, for each honest dealer, a
 * complaint by the other honest guardian. The dealer now answers only a
 * complaint whose transaction the accuser signed: the source is the accuser's
 * address in the instance file, signed for this network, one call to
 * `complain` on this contract with this epoch, the accuser and this dealer.
 * The RPC cannot sign for an honest guardian.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { Address, Networks } from "@stellar/stellar-sdk";
import { parseInstance, u32Val, type DeployedInstance } from "@warrant/chain";
import { bytesToBigInt, toHex } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant, signedInvocation } from "../../chain/testing/memory.js";
import { dkgStep, guardianContext, runDkg } from "../src/guardian.js";
import { initIdentity, loadIdentity } from "../src/identity.js";
import { render, type GuardianEvent } from "../src/messages.js";

const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

async function setup() {
  const root = mkdtempSync(join(tmpdir(), "warrant-signed-complaint-"));
  made.push(root);
  const homes = [1, 2, 3].map((i) => join(root, `g${i}`));
  const ids = await Promise.all(homes.map((h, i) => initIdentity(h, { label: `g${i + 1}`, fund: async () => "funded" })));
  const chain = new MemoryWarrant(ids.map((r) => ({ address: r.identity.address, x25519: r.identity.box.publicKey })));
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
  const transfers = new MemoryTransfers();
  const keys = ids.map((r) => r.identity.keypair);
  const proc = async (i: number, c: MemoryWarrant = chain) => guardianContext({ home: homes[i - 1]!, identity: loadIdentity(homes[i - 1]!)!, instance, chain: c, transfers });
  for (const i of [1, 2, 3]) await dkgStep(await proc(i));
  for (const i of [1, 2, 3]) await dkgStep(await proc(i));
  return { chain, proc, keys };
}

type Envelope = (epoch: number, by: number, against: number) => string | null;

/** An RPC that shows dealer `me` an open complaint by `by`, gives `envelope` as its transaction, and keeps the answer. */
function lying(chain: MemoryWarrant, me: number, by: number, envelope: Envelope, revealed: Map<number, { by: number; y: bigint }>): MemoryWarrant {
  return new Proxy(chain, {
    get(t, p, r) {
      if (p === "dkgStatus")
        return async (e: number) => {
          const s = await t.dkgStatus(e);
          return revealed.has(me) ? s : { ...s, complaints: [{ by, against: me, filedAt: t.clock, outcome: "Open", share: null }] };
        };
      if (p === "complaintTx")
        return async (e: number, b: number, a: number) => {
          const env = envelope(e, b, a);
          return env === null ? null : { envelope: env, ledger: 1 };
        };
      if (p === "answerComplaint")
        return async (_k: unknown, _e: number, b: number, share: Uint8Array) => {
          revealed.set(me, { by: b, y: bytesToBigInt(share) });
          return { hash: "00".repeat(32), ledger: 1, feeCharged: 100n, instructions: 1 };
        };
      const v = Reflect.get(t, p, r);
      return typeof v === "function" ? v.bind(t) : v;
    },
  });
}

test("K2 residue: a lying RPC with one malicious guardian no longer gets k, the complaints it invents are not signed by the accusers", async () => {
  const { chain, proc, keys } = await setup();
  // Guardian 2 (malicious) holds f_1(2) and f_3(2); a second point of each line would give it a_10 and a_30, hence k.
  // What the RPC can offer as the complaint's transaction: none, or one guardian 2 signs (with its own key, naming the honest accuser).
  const accuser = (b: number) => new Address(keys[b - 1]!.publicKey()).toScVal();
  const forged: Record<string, Envelope> = {
    none: () => null,
    "sent and signed by guardian 2, naming the accuser": (e, b, a) => signedInvocation(keys[1]!, chain.contractId, "complain", [u32Val(e), accuser(b), u32Val(a)]),
    "the accuser as the source, signed by guardian 2": (e, b, a) => signedInvocation(keys[1]!, chain.contractId, "complain", [u32Val(e), accuser(b), u32Val(a)], { source: keys[b - 1]!.publicKey() }),
  };
  for (const [what, envelope] of Object.entries(forged)) {
    const revealed = new Map<number, { by: number; y: bigint }>();
    for (const [me, by] of [
      [1, 3],
      [3, 1],
    ] as const) {
      const out = await dkgStep(await proc(me, lying(chain, me, by, envelope, revealed)));
      assert.deepEqual([out.kind, out.kind === "waiting" && out.unsigned], ["waiting", by], `${what}: dealer ${me} waits and says it`);
    }
    assert.deepEqual([...revealed.keys()], [], `${what}: no dealer revealed a point`);
  }

  // The rest of the DKG, honest, on chain: the key is made with no complaint, and no point of a line went out.
  for (let r = 0; r < 6; r += 1) for (const i of [1, 2, 3]) await dkgStep(await proc(i));
  assert.ok(await chain.groupKey(), "the key is made");
  assert.equal((await chain.dkgStatus(1)).complaints.length, 0);
});

test("K2 residue: a complaint transaction the accuser signed for something else is not answered either", async () => {
  const { chain, proc, keys } = await setup();
  const k3 = keys[2]!;
  const g3 = new Address(k3.publicKey()).toScVal();
  // Real signatures of guardian 3, each for another call: another epoch, another dealer, another method, another contract, another network.
  const other = "CAX5XZXMSXRMJ4DKCVSDPFUQ246WFS2UZKYGKOWTOBGVAYSZGMUHMX7Y";
  const cases: Record<string, Envelope> = {
    "another epoch": (e) => signedInvocation(k3, chain.contractId, "complain", [u32Val(e + 1), g3, u32Val(1)]),
    "against another dealer": (e) => signedInvocation(k3, chain.contractId, "complain", [u32Val(e), g3, u32Val(2)]),
    "another method": (e) => signedInvocation(k3, chain.contractId, "confirm_dkg", [u32Val(e), g3]),
    "another contract": (e) => signedInvocation(k3, other, "complain", [u32Val(e), g3, u32Val(1)]),
    "another network": (e) => signedInvocation(k3, chain.contractId, "complain", [u32Val(e), g3, u32Val(1)], { passphrase: Networks.PUBLIC }),
    "not an envelope": () => "AAAA",
  };
  for (const [what, envelope] of Object.entries(cases)) {
    const revealed = new Map<number, { by: number; y: bigint }>();
    const out = await dkgStep(await proc(1, lying(chain, 1, 3, envelope, revealed)));
    assert.deepEqual([out.kind, out.kind === "waiting" && out.unsigned], ["waiting", 3], what);
    assert.equal(revealed.size, 0, what);
  }
  // The same complaint signed by guardian 3 as filed: answered.
  const revealed = new Map<number, { by: number; y: bigint }>();
  const out = await dkgStep(await proc(1, lying(chain, 1, 3, (e) => signedInvocation(k3, chain.contractId, "complain", [u32Val(e), g3, u32Val(1)]), revealed)));
  assert.deepEqual([out.kind, out.kind === "acted" && out.step], ["acted", "answer"]);
  assert.deepEqual([...revealed.keys()], [1]);
});

test("K2 residue: an unsigned complaint is said once, in both languages, and nothing is revealed", async () => {
  const { chain, proc } = await setup();
  const revealed = new Map<number, { by: number; y: bigint }>();
  const events: GuardianEvent[] = [];
  const ctx = await proc(1, lying(chain, 1, 3, () => null, revealed));
  assert.equal(await runDkg(ctx, { waitSeconds: 0, emit: (e) => events.push(e), sleep: async () => {} }), "waiting");
  assert.equal(revealed.size, 0);
  const told = events.filter((e) => e.kind === "dkg-answer-unsigned");
  assert.equal(told.length, 1, JSON.stringify(events));
  assert.match(render("en", told[0]!), /guardian 3 complains against you in epoch 1, but this computer finds no transaction guardian 3 signed to file it/);
  assert.match(render("pt", told[0]!), /nenhuma transação assinada pelo guardião 3/);
});

test("a real complaint, filed on chain by the accuser, is answered as before", async () => {
  const { chain, proc, keys } = await setup();
  await chain.complain(keys[2]!, 1, 1);
  const out = await dkgStep(await proc(1));
  assert.deepEqual([out.kind, out.kind === "acted" && out.step], ["acted", "answer"]);
  assert.equal((await chain.dkgStatus(1)).complaints[0]!.outcome, "ShareRevealed");
});
