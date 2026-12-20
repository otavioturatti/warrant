/**
 * Offline (verification of Dec 20, round 3, S2 and S3): the contract's
 * require_auth accepts a guardian's call in a transaction another account
 * sends, with an authorization entry the guardian signs (address
 * credentials). The command took a call as signed only when the guardian was
 * the source: a malicious guardian that sent its rounds through a relayer and
 * sealed garbage to guardian 1 was never complained against, and the key was
 * made without a share for guardian 1 (S2); one that complained through a
 * relayer against both honest dealers got them disqualified, epoch after
 * epoch (S3). Adapted from zz-check-protocolo-r3-origem: here the relayer's
 * transaction carries the guardian's signed authorization entry, as on chain.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { Keypair, type xdr } from "@stellar/stellar-sdk";
import { addrVal, bytesVal, parseInstance, structVal, u32Val, vecVal, type DeployedInstance } from "@warrant/chain";
import { H, mul, pointToBytes, toHex } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant, signedInvocation } from "../../chain/testing/memory.js";
import { dkgStep, guardianContext } from "../src/guardian.js";
import { initIdentity, type Identity } from "../src/identity.js";
import { loadShare } from "../src/secrets.js";

const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

async function setup() {
  const root = mkdtempSync(join(tmpdir(), "warrant-auth-entry-"));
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

// "muxed": M sends from its own account written as M... (verification of Dec 20, round 4, T1 a).
const kinds = ["address", "address_v2", "address_with_delegates", "muxed"] as const;
const sent = (kind: (typeof kinds)[number], relayer: Keypair, m: Keypair, contract: string, method: string, args: xdr.ScVal[]) =>
  kind === "muxed" ? signedInvocation(m, contract, method, args, { muxedId: "7" }) : signedInvocation(relayer, contract, method, args, { auth: { by: m, kind } });

for (const kind of kinds)
  test(`S2 (${kind}): a dealer that sends its rounds through another account, authorizing them with an entry it signs, is complained against for the box it garbled, and guardian 1 gets its share`, async () => {
    const { homes, ids, chain, instance, transfers } = await setup();
    const relayer = Keypair.random();
    const m = ids[2]!;
    // M (guardian 3): round 2 seals garbage to guardian 1.
    const mChain = new Proxy(chain, {
      get(t, p, r) {
        if (p === "postDkgShares")
          return async (s: Keypair, e: number, shares: { to: number; ciphertext: Uint8Array }[]) =>
            t.postDkgShares(s, e, shares.map((x) => (x.to === 1 ? { ...x, ciphertext: new Uint8Array(x.ciphertext.length).fill(9) } : x)));
        return bypass(t, p, r);
      },
    });
    // An honest RPC: M's rounds as they entered the ledger, sent by the relayer with M's signed authorization entry.
    const honest = new Proxy(chain, {
      get(t, p, r) {
        if (p === "dkgRoundTx")
          return async (round: 1 | 2, e: number, j: number) => {
            if (j !== 3) return t.dkgRoundTx(round, e, j);
            const d = await t.dealing(e, 3);
            if (!d) return null;
            const who = addrVal(m.address);
            if (round === 1) return asTx(sent(kind, relayer, m.keypair, t.contractId, "post_dkg", [u32Val(e), who, bytesVal(d.a0), bytesVal(d.a1), bytesVal(d.pok)]));
            if (d.shares.length === 0) return null;
            return asTx(sent(kind, relayer, m.keypair, t.contractId, "post_dkg_shares", [u32Val(e), who, vecVal(d.shares.map((s) => structVal({ to: u32Val(s.to), ciphertext: bytesVal(s.ciphertext) })))]));
          };
        return bypass(t, p, r);
      },
    });
    const ctxOf = (i: number) => guardianContext({ home: homes[i - 1]!, identity: ids[i - 1]!, instance, chain: i === 3 ? mChain : honest, transfers });
    for (let r = 0; r < 12 && !(await chain.groupKey()); r += 1) for (const i of [1, 2, 3]) await dkgStep(await ctxOf(i));
    const st = await chain.dkgStatus(1);
    assert.deepEqual(
      st.complaints.map((c) => `${c.by}/${c.against}`),
      ["1/3"],
      "guardian 1 complained against M",
    );
    const gk = await chain.groupKey();
    assert.ok(gk, "the key is made");
    const s1 = loadShare(homes[0]!, chain.contractId);
    assert.ok(s1, "guardian 1 holds a share");
    assert.equal(toHex(pointToBytes(mul(s1.share, H))), toHex(gk.verification[0]!), "and it is its K_1");
  });

for (const kind of kinds)
  test(`S3 (${kind}): a complaint sent through another account, with the accuser's signed authorization entry, is answered: no honest dealer is disqualified, the epoch goes on`, async () => {
    const { homes, ids, chain, instance, transfers } = await setup();
    const relayer = Keypair.random();
    const m = ids[2]!;
    const honest = new Proxy(chain, {
      get(t, p, r) {
        if (p === "complaintTx")
          return async (e: number, by: number, against: number) =>
            by === 3 ? asTx(sent(kind, relayer, m.keypair, t.contractId, "complain", [u32Val(e), addrVal(m.address), u32Val(against)])) : t.complaintTx(e, by, against);
        return bypass(t, p, r);
      },
    });
    const ctxOf = (i: number) => guardianContext({ home: homes[i - 1]!, identity: ids[i - 1]!, instance, chain: honest, transfers });
    for (let r = 0; r < 6 && (await chain.dkgStatus(1)).shared.length < 3; r += 1) for (const i of [1, 2, 3]) await dkgStep(await ctxOf(i));
    // M complains against 1 and 2 (on chain, through the relayer and its authorization entry).
    await chain.complain(m.keypair, 1, 1);
    await chain.complain(m.keypair, 1, 2);
    const outs = [];
    for (const i of [1, 2]) outs.push(await dkgStep(await ctxOf(i)));
    assert.deepEqual(
      outs.map((o) => [o.kind, o.kind === "acted" && o.step]),
      [
        ["acted", "answer"],
        ["acted", "answer"],
      ],
    );
    const st = await chain.dkgStatus(1);
    assert.deepEqual(st.complaints.map((c) => c.outcome), ["ShareRevealed", "ShareRevealed"]);
    assert.deepEqual(st.disqualified, []);
    for (let r = 0; r < 6 && !(await chain.groupKey()); r += 1) for (const i of [1, 2, 3]) await dkgStep(await ctxOf(i));
    assert.equal((await chain.groupKey())?.epoch, 1, "the key is made in epoch 1");
  });

test("S2 and S3: an authorization entry that does not hold is still not taken (another key, another network, other arguments, expired)", async () => {
  const { homes, ids, chain, instance, transfers } = await setup();
  const relayer = Keypair.random();
  const m = ids[2]!;
  const ctxOf = (i: number, c: MemoryWarrant) => guardianContext({ home: homes[i - 1]!, identity: ids[i - 1]!, instance, chain: c, transfers });
  for (let r = 0; r < 6 && (await chain.dkgStatus(1)).shared.length < 3; r += 1) for (const i of [1, 2, 3]) await dkgStep(await ctxOf(i, chain));
  await chain.complain(m.keypair, 1, 1);
  const forged: Record<string, (e: number) => string> = {
    "signed by another key": (e) => signedInvocation(relayer, chain.contractId, "complain", [u32Val(e), addrVal(m.address), u32Val(1)], { auth: { by: m.keypair, signer: Keypair.random() } }),
    "signed for another network": (e) => signedInvocation(relayer, chain.contractId, "complain", [u32Val(e), addrVal(m.address), u32Val(1)], { auth: { by: m.keypair, passphrase: "Public Global Stellar Network ; September 2015" } }),
    "authorizing other arguments": (e) => signedInvocation(relayer, chain.contractId, "complain", [u32Val(e), addrVal(m.address), u32Val(1)], { auth: { by: m.keypair, args: [u32Val(e), addrVal(m.address), u32Val(2)] } }),
    "expired before the ledger": (e) => signedInvocation(relayer, chain.contractId, "complain", [u32Val(e), addrVal(m.address), u32Val(1)], { auth: { by: m.keypair, expiration: 6 } }),
    "address_v2 signed over the payload without the address": (e) => signedInvocation(relayer, chain.contractId, "complain", [u32Val(e), addrVal(m.address), u32Val(1)], { auth: { by: m.keypair, kind: "address_v2", preimage: "address" } }),
  };
  for (const [what, envelope] of Object.entries(forged)) {
    let answered = false;
    const rpc = new Proxy(chain, {
      get(t, p, r) {
        if (p === "complaintTx") return async (e: number) => asTx(envelope(e));
        if (p === "answerComplaint")
          return async () => {
            answered = true;
            return { hash: "00".repeat(32), ledger: 1, feeCharged: 100n, instructions: 1 };
          };
        return bypass(t, p, r);
      },
    });
    const out = await dkgStep(await ctxOf(1, rpc));
    assert.deepEqual([out.kind, out.kind === "waiting" && out.unsigned, answered], ["waiting", 3, false], what);
  }
});
