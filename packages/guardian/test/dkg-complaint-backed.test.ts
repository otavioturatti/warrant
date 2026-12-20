/**
 * Offline (verification of Dec 20, K2 residue, second half): once the dealer
 * answered only complaints the accuser signed, a lying RPC could still lead an
 * honest guardian to complain for real, by showing it a round the dealer did
 * not post. The complaint was signed, the dealer answered it in public, and
 * with one malicious guardian (which holds the other point of each line) the
 * RPC learned k. A guardian now complains only when the round 1 and round 2
 * the dealer signed fail the same check: an honest dealer never signs a bad
 * round, so an honest guardian never complains against one.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import type { Keypair } from "@stellar/stellar-sdk";
import { addrVal, bytesVal, parseInstance, structVal, u32Val, vecVal, type Dealing, type DeployedInstance } from "@warrant/chain";
import { H, mul, pointToBytes, secureScalar, toHex } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant, signedInvocation } from "../../chain/testing/memory.js";
import { dkgStep, guardianContext, runDkg } from "../src/guardian.js";
import { initIdentity, loadIdentity } from "../src/identity.js";
import { errorText, render, type GuardianEvent } from "../src/messages.js";

const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

async function setup() {
  const root = mkdtempSync(join(tmpdir(), "warrant-backed-complaint-"));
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

type Shown = (d: Dealing) => Dealing;

/** An RPC that shows guardian `me` dealer `dealer`'s dealing changed by `shown`, offers `rounds` as its transactions, and counts the complaints sent through it. */
function lying(chain: MemoryWarrant, me: number, dealer: number, shown: Shown, filed: number[], rounds?: (round: 1 | 2, epoch: number, j: number) => string | null): MemoryWarrant {
  return new Proxy(chain, {
    get(t, p, r) {
      if (p === "dealing")
        return async (e: number, j: number) => {
          const d = await t.dealing(e, j);
          return d && j === dealer ? shown(structuredClone(d)) : d;
        };
      if (p === "dkgRoundTx" && rounds)
        return async (round: 1 | 2, e: number, j: number) => {
          const env = rounds(round, e, j);
          return env === null ? null : { envelope: env, ledger: 1 };
        };
      if (p === "complain")
        return async (k: Keypair, e: number, against: number) => {
          filed.push(me * 10 + against);
          return t.complain(k, e, against);
        };
      const v = Reflect.get(t, p, r);
      return typeof v === "function" ? v.bind(t) : v;
    },
  });
}

const garbled =
  (to: number): Shown =>
  (d) => ({ ...d, shares: d.shares.map((s) => (s.to === to ? { to, ciphertext: new Uint8Array(s.ciphertext.length).fill(7) } : s)) });
const otherCommitments: Shown = (d) => ({ ...d, a1: pointToBytes(mul(secureScalar(), H)) });
const noBox =
  (to: number): Shown =>
  (d) => ({ ...d, shares: d.shares.filter((s) => s.to !== to) });

test("K2 residue: a lying RPC that shows an honest guardian a round the dealer did not post gets no complaint, so no point of the dealer's line", async () => {
  const { chain, proc } = await setup();
  const cases: [string, number, number, Shown][] = [
    ["a garbled box from dealer 1 to guardian 3", 3, 1, garbled(3)],
    ["a garbled box from dealer 3 to guardian 1", 1, 3, garbled(1)],
    ["other commitments for dealer 1", 3, 1, otherCommitments],
    ["no box from dealer 3 to guardian 1", 1, 3, noBox(1)],
  ];
  const filed: number[] = [];
  for (const [what, me, dealer, shown] of cases) {
    await assert.rejects(dkgStep(await proc(me, lying(chain, me, dealer, shown, filed))), /other than the one guardian \d signed, which verifies: the RPC is not telling the truth, and nothing was filed/, what);
  }
  assert.deepEqual(filed, [], "no complaint went out");
  assert.equal((await chain.dkgStatus(1)).complaints.length, 0);
  // The rest of the DKG, honest: the key is made by the three, no point of any line revealed.
  for (let r = 0; r < 6; r += 1) for (const i of [1, 2, 3]) await dkgStep(await proc(i));
  assert.ok(await chain.groupKey());
  assert.equal((await chain.dkgStatus(1)).complaints.length, 0);
});

test("K2 residue: no complaint either when the RPC shows no signed round (the guardian waits and says so once), or another transaction behind the round event, of another epoch or signed by someone else (round 4: unverified)", async () => {
  const { chain, proc, keys } = await setup();
  const filed: number[] = [];
  const k1 = keys[0]!;
  const d1 = (await chain.dealing(1, 1))!;
  const roundOf = (round: 1 | 2, epoch: number) =>
    round === 1
      ? signedInvocation(k1, chain.contractId, "post_dkg", [u32Val(epoch), addrVal(k1.publicKey()), bytesVal(d1.a0), bytesVal(d1.a1), bytesVal(d1.pok)])
      : signedInvocation(k1, chain.contractId, "post_dkg_shares", [u32Val(epoch), addrVal(k1.publicKey()), vecVal(d1.shares.map((s) => structVal({ to: u32Val(s.to), ciphertext: bytesVal(s.ciphertext) })))]);
  const offers: Record<string, (round: 1 | 2, e: number, j: number) => string | null> = {
    none: () => null,
    "another epoch": (round, e) => roundOf(round, e + 1),
    "signed by guardian 2": (round, e) => (round === 1 ? signedInvocation(keys[1]!, chain.contractId, "post_dkg", [u32Val(e), addrVal(k1.publicKey()), bytesVal(d1.a0), bytesVal(d1.a1), bytesVal(d1.pok)]) : null),
  };
  for (const [what, rounds] of Object.entries(offers)) {
    const out = await dkgStep(await proc(3, lying(chain, 3, 1, garbled(3), filed, rounds)));
    const want = what === "none" ? { unbacked: 1, unverified: undefined } : { unbacked: undefined, unverified: { dealer: 1, why: "other" } };
    assert.deepEqual([out.kind, out.kind === "waiting" && { unbacked: out.unbacked, unverified: out.unverified }], ["waiting", want], what);
  }
  assert.deepEqual(filed, []);
  const events: GuardianEvent[] = [];
  const waited = await runDkg(await proc(3, lying(chain, 3, 1, garbled(3), filed, () => null)), { waitSeconds: 0, emit: (e) => events.push(e), sleep: async () => {} });
  assert.equal(waited, "waiting");
  const told = events.filter((e) => e.kind === "dkg-complaint-unbacked");
  assert.equal(told.length, 1, JSON.stringify(events));
  assert.match(render("en", told[0]!), /the share guardian 1 sent you does not verify on this computer, but it finds no round 1 and round 2 that guardian 1 signed: it files no complaint on the network's word alone/);
  assert.match(render("pt", told[0]!), /não encontra rodada 1 e rodada 2 assinadas pelo guardião 1/);
  assert.deepEqual(filed, []);
  // The rounds guardian 1 really signed, offered as such: they verify, so the RPC lied.
  await assert.rejects(dkgStep(await proc(3, lying(chain, 3, 1, garbled(3), filed, (round, e) => roundOf(round, e)))), (err: Error) => {
    assert.match(errorText("pt", err.message), /a RPC não está dizendo a verdade, e nada foi registrado/);
    return true;
  });
  assert.deepEqual(filed, []);
});

test("a signed bad round the RPC shows late (not indexed yet): the guardian waits, then complains", async () => {
  const { chain, proc } = await setup();
  const box = (await chain.dealing(1, 3))!.shares.find((s) => s.to === 1)!;
  box.ciphertext = new Uint8Array(box.ciphertext.length).fill(7);
  let calls = 0;
  const late = new Proxy(chain, {
    get(t, p, r) {
      if (p === "dkgRoundTx") return async (round: 1 | 2, e: number, j: number) => (++calls <= 2 ? null : t.dkgRoundTx(round, e, j));
      const v = Reflect.get(t, p, r);
      return typeof v === "function" ? v.bind(t) : v;
    },
  });
  const first = await dkgStep(await proc(1, late));
  assert.deepEqual([first.kind, first.kind === "waiting" && first.unbacked], ["waiting", 3]);
  const second = await dkgStep(await proc(1, late));
  assert.deepEqual([second.kind, second.kind === "complained" && second.against], ["complained", 3]);
});

test("a dealer that signed a bad round is still complained against, answered and decided on chain", async () => {
  const { chain, proc } = await setup();
  // The in-memory contract holds what dealer 3 posted: a box to guardian 1 that does not open, signed by dealer 3.
  const box = (await chain.dealing(1, 3))!.shares.find((s) => s.to === 1)!;
  box.ciphertext = new Uint8Array(box.ciphertext.length).fill(7);
  const c1 = await dkgStep(await proc(1));
  assert.deepEqual([c1.kind, c1.kind === "complained" && c1.against], ["complained", 3]);
  const a3 = await dkgStep(await proc(3));
  assert.deepEqual([a3.kind, a3.kind === "acted" && a3.step], ["acted", "answer"]);
  assert.equal((await chain.dkgStatus(1)).complaints[0]!.outcome, "ShareRevealed");
});
