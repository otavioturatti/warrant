/**
 * Offline (verification of Dec 20, round 3d): a round or a complaint authorized in a form the command cannot
 * verify. A dealer whose box does not verify and whose round the RPC shows authorized that way (another signer of
 * its account, a format newer than the SDK) gets no complaint and no confirmation, and the guardian says once, in
 * red, that the key of this epoch must not be used. A complaint authorized that way goes unanswered, as an unsigned one.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { Keypair, type xdr } from "@stellar/stellar-sdk";
import { DKG_STEP_WINDOW, addrVal, bytesVal, parseInstance, structVal, u32Val, vecVal, type DeployedInstance } from "@warrant/chain";
import { toHex } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant, signedInvocation } from "../../chain/testing/memory.js";
import { dkgStep, guardianContext, runDkg } from "../src/guardian.js";
import { initIdentity, type Identity } from "../src/identity.js";
import { errorText, render, type GuardianEvent } from "../src/messages.js";

/** No test here may hang `npm test`: each ends in well under this on any computer, or fails. */
const TIMEOUT = 120_000;

const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

async function setup() {
  const root = mkdtempSync(join(tmpdir(), "warrant-unverified-"));
  made.push(root);
  const homes = [1, 2, 3].map((i) => join(root, `g${i}`));
  const ids: Identity[] = (await Promise.all(homes.map((h, i) => initIdentity(h, { label: `g${i + 1}`, fund: async () => "funded" })))).map((r) => r.identity);
  const chain = new MemoryWarrant(ids.map((id) => ({ address: id.address, x25519: id.box.publicKey })));
  const instance = parseInstance(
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
  return { homes, ids, chain, instance, transfers: new MemoryTransfers() };
}

const bypass = (t: MemoryWarrant, p: string | symbol, r: unknown) => {
  const v = Reflect.get(t, p, r);
  return typeof v === "function" ? v.bind(t) : v;
};
const asTx = (envelope: string | null) => (envelope === null ? null : { envelope, ledger: 7 });

test("a dealer whose bad box comes with a round authorized in a form the command cannot verify: no complaint, no confirmation, and the guardian says once, in red, not to use the key", { timeout: TIMEOUT }, async () => {
  const forms: [string, string, (t: MemoryWarrant, e: number, method: string, args: xdr.ScVal[]) => string][] = [
    ["entry", "another signer of M's account in an authorization entry", (t, _e, method, args) => signedInvocation(Keypair.random(), t.contractId, method, args, { auth: { by: m(), signer: Keypair.random(), kind: "address_v2" } })],
    ["source", "M's account as the source, the transaction signed by another signer", (t, _e, method, args) => signedInvocation(Keypair.random(), t.contractId, method, args, { source: m().publicKey() })],
    ["unreadable", "an envelope this SDK does not read", () => "AAAA"],
    // Round 4, T1 b: M calls the Warrant from inside a contract of its own; its entry, signed with its own key, is rooted at the Warrant's call.
    ["other", "M's own entry, the call made through a contract of M's", (t, _e, method, args) => signedInvocation(Keypair.random(), t.contractId, method, args, { via: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC", auth: { by: m() } })],
  ];
  let mk: Keypair;
  const m = () => mk;
  for (const [why, what, envelope] of forms) {
    const { homes, ids, chain, instance, transfers } = await setup();
    mk = ids[2]!.keypair;
    const filed: number[] = [];
    const mChain = new Proxy(chain, {
      get(t, p, r) {
        if (p === "postDkgShares")
          return async (s: Keypair, e: number, shares: { to: number; ciphertext: Uint8Array }[]) =>
            t.postDkgShares(s, e, shares.map((x) => (x.to === 1 ? { ...x, ciphertext: new Uint8Array(x.ciphertext.length).fill(9) } : x)));
        return bypass(t, p, r);
      },
    });
    const rpc = new Proxy(chain, {
      get(t, p, r) {
        if (p === "dkgRoundTx")
          return async (round: 1 | 2, e: number, j: number) => {
            if (j !== 3) return t.dkgRoundTx(round, e, j);
            const d = await t.dealing(e, 3);
            if (!d || (round === 2 && d.shares.length === 0)) return null;
            const who = addrVal(ids[2]!.address);
            const args = round === 1 ? [u32Val(e), who, bytesVal(d.a0), bytesVal(d.a1), bytesVal(d.pok)] : [u32Val(e), who, vecVal(d.shares.map((s) => structVal({ to: u32Val(s.to), ciphertext: bytesVal(s.ciphertext) })))];
            return asTx(envelope(t, e, round === 1 ? "post_dkg" : "post_dkg_shares", args));
          };
        if (p === "complain") return async (k: Keypair, e: number, against: number) => (filed.push(against), t.complain(k, e, against));
        return bypass(t, p, r);
      },
    });
    const ctxOf = (i: number) => guardianContext({ home: homes[i - 1]!, identity: ids[i - 1]!, instance, chain: i === 3 ? mChain : rpc, transfers });
    let out: Awaited<ReturnType<typeof dkgStep>> | null = null;
    for (let r = 0; r < 6; r += 1)
      for (const i of [1, 2, 3]) {
        const o = await dkgStep(await ctxOf(i));
        if (i === 1) out = o;
      }
    assert.deepEqual(out && out.kind === "waiting" ? out.unverified : out, { dealer: 3, why }, what);
    assert.deepEqual(filed, [], `${what}: no complaint`);
    assert.ok(!(await chain.dkgStatus(1)).confirmed.includes(1), `${what}: guardian 1 does not confirm`);
    const events: GuardianEvent[] = [];
    await runDkg(await ctxOf(1), { waitSeconds: 0, emit: (e) => events.push(e), sleep: async () => {} });
    await runDkg(await ctxOf(1), { waitSeconds: 0, emit: (e) => events.push(e), sleep: async () => {} });
    const told = events.filter((e) => e.kind === "dkg-dealer-unverified");
    assert.ok(told.length >= 1 && told.every((e) => JSON.stringify(e) === JSON.stringify(told[0])), JSON.stringify(events));
    const where = `contract ${chain.contractId}, epoch 1, dealer 3: the dkg_round1 and dkg_round2 events`;
    const ondeh = `contrato ${chain.contractId}, época 1, repartidor 3: os eventos dkg_round1 e dkg_round2`;
    assert.ok(
      render("en", told[0]!).startsWith(
        `Guardian 3's round is on the network but this computer cannot verify it was signed by guardian 3's own key: either guardian 3 or the RPC this computer reads is cheating. If the key of epoch 1 is created without this computer, do not use it; check guardian 3's round transactions (${where}) on another RPC or on Horizon before you redeploy the instance without guardian 3.`,
      ),
      render("en", told[0]!),
    );
    assert.ok(
      render("pt", told[0]!).startsWith(
        `A rodada do guardião 3 está na rede, mas este computador não consegue verificar que foi assinada pela chave do próprio guardião 3: ou o guardião 3 ou a RPC que este computador lê está trapaceando. Se a chave da época 1 for criada sem este computador, não a use; confira as transações da rodada do guardião 3 (${ondeh}) em outra RPC ou no Horizon antes de refazer a instância sem o guardião 3.`,
      ),
      render("pt", told[0]!),
    );
    // The key made without guardian 1 (dkg_timeout, a day later): its "no share" names the suspect dealer.
    chain.clock += DKG_STEP_WINDOW + 1;
    await chain.dkgTimeout(ids[1]!.keypair, 1);
    assert.ok(await chain.groupKey(), `${what}: the key is made by the other two`);
    await assert.rejects(dkgStep(await ctxOf(1)), (err: Error) => {
      assert.equal(
        err.message,
        `the group key was created without this computer's share, and guardian 3's round is on the network but this computer cannot verify it was signed by guardian 3's own key: either guardian 3 or the RPC this computer reads is cheating. Do not use this key; check guardian 3's round transactions (${where}) on another RPC or on Horizon before you redeploy the instance without guardian 3. Tell the operator of the instance`,
      );
      assert.equal(
        errorText("pt", err.message),
        `a chave do grupo foi criada sem a parte deste computador, e a rodada do guardião 3 está na rede, mas este computador não consegue verificar que foi assinada pela chave do próprio guardião 3: ou o guardião 3 ou a RPC que este computador lê está trapaceando. Não use esta chave; confira as transações da rodada do guardião 3 (${ondeh}) em outra RPC ou no Horizon antes de refazer a instância sem o guardião 3. Avise o operador da instância`,
      );
      return true;
    }, what);
  }
});

test("runDkg says the unverified dealer once per run, however many passes", { timeout: TIMEOUT }, async () => {
  const { homes, ids, chain, instance, transfers } = await setup();
  const mChain = new Proxy(chain, {
    get(t, p, r) {
      if (p === "postDkgShares")
        return async (s: Keypair, e: number, shares: { to: number; ciphertext: Uint8Array }[]) =>
          t.postDkgShares(s, e, shares.map((x) => (x.to === 1 ? { ...x, ciphertext: new Uint8Array(x.ciphertext.length).fill(9) } : x)));
      return bypass(t, p, r);
    },
  });
  const rpc = new Proxy(chain, {
    get(t, p, r) {
      if (p === "dkgRoundTx") return async (_round: 1 | 2, e: number, j: number) => (j === 3 ? asTx("AAAA") : t.dkgRoundTx(_round, e, j));
      return bypass(t, p, r);
    },
  });
  const ctxOf = (i: number) => guardianContext({ home: homes[i - 1]!, identity: ids[i - 1]!, instance, chain: i === 3 ? mChain : rpc, transfers });
  for (let r = 0; r < 6; r += 1) for (const i of [1, 2, 3]) await dkgStep(await ctxOf(i));
  const events: GuardianEvent[] = [];
  let passes = 0;
  // The run's own clock: each look at the chain is 100 ms of it, so a 1 s wait makes ten passes on any computer, however loaded.
  const clock = { ms: 0 };
  const waited = await runDkg(await ctxOf(1), {
    waitSeconds: 1,
    clock: () => clock.ms,
    emit: (e) => events.push(e),
    sleep: async () => {
      passes += 1;
      clock.ms += 100;
    },
  });
  assert.equal(waited, "waiting");
  assert.equal(passes, 10);
  assert.equal(events.filter((e) => e.kind === "dkg-dealer-unverified").length, 1, JSON.stringify(events));
});

test("runDkg ends at its wait even when every pass acts: a complaint the network keeps dropping does not spin forever", { timeout: TIMEOUT }, async () => {
  const { homes, ids, chain, instance, transfers } = await setup();
  const mChain = new Proxy(chain, {
    get(t, p, r) {
      if (p === "postDkgShares")
        return async (s: Keypair, e: number, shares: { to: number; ciphertext: Uint8Array }[]) =>
          t.postDkgShares(s, e, shares.map((x) => (x.to === 1 ? { ...x, ciphertext: new Uint8Array(x.ciphertext.length).fill(9) } : x)));
      return bypass(t, p, r);
    },
  });
  // Guardian 1's network takes its complaint against guardian 3 and never records it: every pass complains again.
  const clock = { ms: 0 };
  let complaints = 0;
  const dropping = new Proxy(chain, {
    get(t, p, r) {
      if (p === "complain")
        return async () => {
          complaints += 1;
          if (complaints > 200) throw new Error("runDkg is still complaining past its wait");
          clock.ms += 5_000; // a transaction takes a few seconds
          return { hash: "ab".repeat(32), ledger: 1, feeCharged: 0n, instructions: 0 };
        };
      return bypass(t, p, r);
    },
  });
  const ctxOf = (i: number) => guardianContext({ home: homes[i - 1]!, identity: ids[i - 1]!, instance, chain: i === 3 ? mChain : i === 1 ? dropping : chain, transfers });
  for (let r = 0; r < 6; r += 1) for (const i of [1, 2, 3]) await dkgStep(await ctxOf(i));
  for (const waitSeconds of [30, 0]) {
    complaints = 0;
    clock.ms = 0;
    const out = await runDkg(await ctxOf(1), { waitSeconds, clock: () => clock.ms, emit: () => {}, sleep: async (s) => void (clock.ms += s * 1000) });
    assert.equal(out, "waiting", `wait ${waitSeconds}`);
    assert.ok(complaints >= 1 && complaints <= 20, `wait ${waitSeconds}: ${complaints} complaints in one run`);
  }
});

test("a complaint authorized in a form the command cannot verify (another signer of the accuser's account) goes unanswered, said once", { timeout: TIMEOUT }, async () => {
  const { homes, ids, chain, instance, transfers } = await setup();
  const m = ids[2]!;
  const rpc = new Proxy(chain, {
    get(t, p, r) {
      if (p === "complaintTx")
        return async (e: number, by: number, against: number) =>
          by === 3 ? asTx(signedInvocation(Keypair.random(), t.contractId, "complain", [u32Val(e), addrVal(m.address), u32Val(against)], { auth: { by: m.keypair, signer: Keypair.random(), kind: "address_v2" } })) : t.complaintTx(e, by, against);
      return bypass(t, p, r);
    },
  });
  const ctxOf = (i: number) => guardianContext({ home: homes[i - 1]!, identity: ids[i - 1]!, instance, chain: rpc, transfers });
  for (let r = 0; r < 6 && (await chain.dkgStatus(1)).shared.length < 3; r += 1) for (const i of [1, 2, 3]) await dkgStep(await ctxOf(i));
  await chain.complain(m.keypair, 1, 1);
  const out = await dkgStep(await ctxOf(1));
  assert.deepEqual([out.kind, out.kind === "waiting" && out.unsigned], ["waiting", 3]);
  assert.deepEqual((await chain.dkgStatus(1)).complaints.map((c) => c.outcome), ["Open"]);
  const events: GuardianEvent[] = [];
  await runDkg(await ctxOf(1), { waitSeconds: 0, emit: (e) => events.push(e), sleep: async () => {} });
  assert.equal(events.filter((e) => e.kind === "dkg-answer-unsigned").length, 1, JSON.stringify(events));
});
