/**
 * Offline (verification of Dec 20, round 3, S2 and S3; the reviewer's r4
 * proofs, zz-check-protocolo-r4-auth): M's transaction as it is on the network,
 * the relayer as the source and M's authorization in an entry with address
 * credentials, signed with stellar-sdk's own authorizeEntry. S2 and S3 now hold
 * the other way: guardian 1 complains against M's bad box, and dealers 1 and 2
 * answer M's complaints. The controls keep the K2 protection on both sides: an
 * entry signed by another key, for another network, contract or method, or
 * sewn onto other arguments (the signature holds over the true arguments, the
 * call carries others) is not a signature.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { Account, Address, Keypair, Operation, TransactionBuilder, authorizeEntry, xdr } from "@stellar/stellar-sdk";
import { TESTNET, parseInstance, type DeployedInstance } from "@warrant/chain";
import { H, mul, pointToBytes, toHex } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant } from "../../chain/testing/memory.js";
import { addrVal, bytesVal, structVal, u32Val, vecVal } from "../../chain/src/scval.js";
import { dkgStep, guardianContext } from "../src/guardian.js";
import { initIdentity, type Identity } from "../src/identity.js";
import { loadShare } from "../src/secrets.js";

const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
const fresh = () => {
  const d = mkdtempSync(join(tmpdir(), "warrant-auth-forged-"));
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


const invokeArgs = (contract: string, method: string, args: xdr.ScVal[]) =>
  new xdr.InvokeContractArgs({ contractAddress: Address.fromString(contract).toScAddress(), functionName: method, args });

let nonce = 1;
/**
 * The transaction as M sends it: the `relayer` as the source (it signs the transaction) and `signer`'s authorization
 * in an entry. `auth` changes what the entry covers (for the controls): another network, contract or method, other
 * arguments, or another key signing for the address.
 */
async function authorized(relayer: Keypair, signer: Keypair, contract: string, method: string, args: xdr.ScVal[], auth: { passphrase?: string; contract?: string; method?: string; args?: xdr.ScVal[]; address?: string } = {}): Promise<{ envelope: string; ledger: number }> {
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({ address: Address.fromString(auth.address ?? signer.publicKey()).toScAddress(), nonce: xdr.Int64.fromString(String(nonce++)), signatureExpirationLedger: 0, signature: xdr.ScVal.scvVoid() }),
    ),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(invokeArgs(auth.contract ?? contract, auth.method ?? method, auth.args ?? args)),
      subInvocations: [],
    }),
  });
  const signed = await authorizeEntry(entry, signer, 1_000_000, auth.passphrase ?? TESTNET.passphrase);
  const tx = new TransactionBuilder(new Account(relayer.publicKey(), "1"), { fee: "100", networkPassphrase: TESTNET.passphrase })
    .addOperation(Operation.invokeHostFunction({ func: xdr.HostFunction.hostFunctionTypeInvokeContract(invokeArgs(contract, method, args)), auth: [signed] }))
    .setTimeout(0)
    .build();
  tx.sign(relayer);
  return { envelope: tx.toEnvelope().toXDR("base64"), ledger: 1 };
}

const roundArgs = (e: number, who: string, d: { a0: Uint8Array; a1: Uint8Array; pok: Uint8Array; shares: { to: number; ciphertext: Uint8Array }[] }, round: 1 | 2) =>
  round === 1
    ? [u32Val(e), addrVal(who), bytesVal(d.a0), bytesVal(d.a1), bytesVal(d.pok)]
    : [u32Val(e), addrVal(who), vecVal(d.shares.map((s) => structVal({ to: u32Val(s.to), ciphertext: bytesVal(s.ciphertext) })))];

const bypass = (target: MemoryWarrant, prop: string | symbol, recv: unknown) => {
  const v = Reflect.get(target, prop, recv);
  return typeof v === "function" ? v.bind(target) : v;
};

async function three() {
  const homes = [0, 1, 2].map(() => fresh());
  const ids = (await Promise.all(homes.map((h, i) => initIdentity(h, { label: `g${i + 1}`, fund: async () => "funded" })))).map((r) => r.identity);
  const chain = new MemoryWarrant(ids.map((id) => ({ address: id.address, x25519: id.box.publicKey })));
  return { homes, ids, chain, transfers: new MemoryTransfers(), instance: instanceFor(chain, ids), relayer: Keypair.random() };
}

test("S2, with M's authorization entry: guardian 1 complains against M's bad box, M reveals, and guardian 1 holds its share of the key", async () => {
  const { homes, ids, chain, transfers, instance, relayer } = await three();
  const mChain = new Proxy(chain, {
    get(target, prop, recv) {
      if (prop === "postDkgShares")
        return async (s: Keypair, e: number, shares: { to: number; ciphertext: Uint8Array }[]) =>
          target.postDkgShares(s, e, shares.map((x) => (x.to === 1 ? { ...x, ciphertext: new Uint8Array(x.ciphertext.length).fill(9) } : x)));
      return bypass(target, prop, recv);
    },
  });
  const honest = new Proxy(chain, {
    get(target, prop, recv) {
      if (prop === "dkgRoundTx")
        return async (round: 1 | 2, e: number, j: number) => {
          if (j !== 3) return target.dkgRoundTx(round, e, j);
          const d = await target.dealing(e, 3);
          if (!d || (round === 2 && d.shares.length === 0)) return null;
          return authorized(relayer, ids[2]!.keypair, target.contractId, round === 1 ? "post_dkg" : "post_dkg_shares", roundArgs(e, ids[2]!.address, d, round));
        };
      return bypass(target, prop, recv);
    },
  });
  const ctxOf = (i: number) => guardianContext({ home: homes[i]!, identity: ids[i]!, instance, chain: i === 2 ? mChain : honest, transfers });
  for (let round = 0; round < 12 && !(await chain.groupKey()); round += 1) for (const i of [0, 1, 2]) await dkgStep(await ctxOf(i));
  const st = await chain.dkgStatus(1);
  assert.deepEqual(st.complaints.map((c) => [c.by, c.against]), [[1, 3]], "guardian 1 complained against M");
  assert.ok(st.complaints[0]!.outcome === "ShareRevealed" || st.disqualified.includes(3), "M revealed or was disqualified");
  const gk = await chain.groupKey();
  assert.ok(gk, "the key is made");
  const s1 = loadShare(homes[0]!, chain.contractId);
  assert.ok(s1, "guardian 1 holds a share");
  assert.equal(toHex(pointToBytes(mul(s1.share, H))), toHex(gk.verification[0]!));
});

test("S3, with M's authorization entry: M complains against dealers 1 and 2, and both answer; nobody is disqualified", async () => {
  const { homes, ids, chain, transfers, instance, relayer } = await three();
  const honest = new Proxy(chain, {
    get(target, prop, recv) {
      if (prop === "complaintTx")
        return async (e: number, by: number, against: number) =>
          by === 3 ? authorized(relayer, ids[2]!.keypair, target.contractId, "complain", [u32Val(e), addrVal(ids[2]!.address), u32Val(against)]) : target.complaintTx(e, by, against);
      return bypass(target, prop, recv);
    },
  });
  const ctxOf = (i: number) => guardianContext({ home: homes[i]!, identity: ids[i]!, instance, chain: honest, transfers });
  for (let round = 0; round < 6 && (await chain.dkgStatus(1)).shared.length < 3; round += 1) for (const i of [0, 1, 2]) await dkgStep(await ctxOf(i));
  await chain.complain(ids[2]!.keypair, 1, 1);
  await chain.complain(ids[2]!.keypair, 1, 2);
  for (const i of [0, 1]) await dkgStep(await ctxOf(i));
  const st = await chain.dkgStatus(1);
  assert.deepEqual(st.complaints.map((c) => c.outcome), ["ShareRevealed", "ShareRevealed"], "dealers 1 and 2 answered");
  assert.deepEqual(st.disqualified, []);
});

// Controls: the K2 protection holds on both sides.

type Forge = "another key" | "another network" | "another contract" | "another method" | "sewn";
const forges: Forge[] = ["another key", "another network", "another contract", "another method", "sewn"];

for (const how of forges) {
  test(`control (complainer, ${how}): the RPC shows guardian 2 a bad box of honest dealer 1 with a forged "authorized" transaction; guardian 2 does not complain`, async () => {
    const { homes, ids, chain, transfers, instance, relayer } = await three();
    for (let round = 0; round < 6 && (await chain.dkgStatus(1)).shared.length < 3; round += 1)
      for (const i of [0, 1, 2]) await dkgStep(await guardianContext({ home: homes[i]!, identity: ids[i]!, instance, chain, transfers }));
    const evil = Keypair.random();
    const otherContract = new MemoryWarrant(ids.map((id) => ({ address: id.address, x25519: id.box.publicKey }))).contractId;
    const bad = (d: { shares: { to: number; ciphertext: Uint8Array }[] }) => ({ ...d, shares: d.shares.map((x) => (x.to === 2 ? { ...x, ciphertext: new Uint8Array(x.ciphertext.length).fill(7) } : x)) });
    const filed: number[] = [];
    const lying = new Proxy(chain, {
      get(target, prop, recv) {
        if (prop === "dealing") return async (e: number, j: number) => { const d = await target.dealing(e, j); return d && j === 1 ? bad(d) : d; };
        if (prop === "dkgRoundTx")
          return async (round: 1 | 2, e: number, j: number) => {
            if (j !== 1) return target.dkgRoundTx(round, e, j);
            const real = (await target.dealing(e, 1))!;
            const shown = round === 2 ? bad(real) : real;
            const method = round === 1 ? "post_dkg" : "post_dkg_shares";
            const args = roundArgs(e, ids[0]!.address, shown as typeof real, round);
            const realArgs = roundArgs(e, ids[0]!.address, real, round);
            // Dealer 1's key here plays a signature of its that existed; the RPC has none over the bad arguments.
            if (how === "another key") return authorized(relayer, evil, target.contractId, method, args, { address: ids[0]!.address });
            if (how === "another network") return authorized(relayer, ids[0]!.keypair, target.contractId, method, args, { passphrase: "Public Global Stellar Network ; September 2015" });
            if (how === "another contract") return authorized(relayer, ids[0]!.keypair, target.contractId, method, args, { contract: otherContract });
            if (how === "another method") return authorized(relayer, ids[0]!.keypair, target.contractId, method, args, { method: "confirm_dkg" });
            return authorized(relayer, ids[0]!.keypair, target.contractId, method, args, { args: realArgs }); // sewn: the entry covers the true arguments, the call carries the bad ones
          };
        if (prop === "complain") return async (_s: unknown, _e: number, against: number) => (filed.push(against), { hash: "00".repeat(32), ledger: 1, feeCharged: 100n, instructions: 1 });
        return bypass(target, prop, recv);
      },
    });
    const c2 = await guardianContext({ home: homes[1]!, identity: ids[1]!, instance, chain: lying, transfers });
    await dkgStep(c2).catch(() => null);
    assert.deepEqual(filed, [], `${how}: no complaint against the honest dealer`);
  });

  test(`control (dealer, ${how}): the RPC and M forge a complaint "by guardian 2" against dealer 1 with an "authorized" transaction; dealer 1 reveals nothing`, async () => {
    const { homes, ids, chain, transfers, instance, relayer } = await three();
    for (let round = 0; round < 6 && (await chain.dkgStatus(1)).shared.length < 3; round += 1)
      for (const i of [0, 1, 2]) await dkgStep(await guardianContext({ home: homes[i]!, identity: ids[i]!, instance, chain, transfers }));
    const otherContract = new MemoryWarrant(ids.map((id) => ({ address: id.address, x25519: id.box.publicKey }))).contractId;
    const revealed: number[] = [];
    const lying = new Proxy(chain, {
      get(target, prop, recv) {
        if (prop === "dkgStatus") return async (e: number) => { const st = await target.dkgStatus(e); return { ...st, complaints: [...st.complaints, { by: 2, against: 1, filedAt: target.clock, outcome: "Open", share: null }] }; };
        if (prop === "complaintTx")
          return async (e: number) => {
            const args = [u32Val(e), addrVal(ids[1]!.address), u32Val(1)];
            if (how === "another key") return authorized(relayer, ids[2]!.keypair, target.contractId, "complain", args, { address: ids[1]!.address }); // M signs for guardian 2
            if (how === "another network") return authorized(relayer, ids[1]!.keypair, target.contractId, "complain", args, { passphrase: "Public Global Stellar Network ; September 2015" });
            if (how === "another contract") return authorized(relayer, ids[1]!.keypair, target.contractId, "complain", args, { contract: otherContract });
            if (how === "another method") return authorized(relayer, ids[1]!.keypair, target.contractId, "complain", args, { method: "confirm_dkg" });
            return authorized(relayer, ids[1]!.keypair, target.contractId, "complain", args, { args: [u32Val(e), addrVal(ids[1]!.address), u32Val(3)] }); // sewn: guardian 2 complained against 3, not 1
          };
        if (prop === "answerComplaint") return async () => (revealed.push(1), { hash: "00".repeat(32), ledger: 1, feeCharged: 100n, instructions: 1 });
        return bypass(target, prop, recv);
      },
    });
    await dkgStep(await guardianContext({ home: homes[0]!, identity: ids[0]!, instance, chain: lying, transfers })).catch(() => null);
    assert.deepEqual(revealed, [], `${how}: no point revealed`);
  });
}
