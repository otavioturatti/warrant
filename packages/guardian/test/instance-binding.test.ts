/**
 * The instance file's token, registry and auditor id are checked against the
 * chain (audit 18/12, G1). The review reads transfers from the token the file
 * names: a file that names another contract, one that emits transfer events
 * with any R_e, would make the guardians answer k_i·P for a P of the
 * authority's choice. Offline, with a fake reader of contract instances.
 */

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";

import { Address, StrKey, xdr } from "@stellar/stellar-sdk";
import { parseInstance, tokenPins, type ContractInstanceRead, type DeployedInstance } from "@warrant/chain";
import { pointFromBytes, toHex } from "@warrant/core";
import { CIRCUIT_TYPE } from "@warrant/confidential-token-sdk";

import { MemoryTransfers, MemoryWarrant, syntheticTransfer } from "../../chain/testing/memory.js";
import { createAuthority, openWarrant, registerAuthority, scopeFromTransfers } from "../../cli/src/authority-core.js";
import { approveAndDeliver, deliverWarrant, dkgStep, guardianContext, reviewWarrant, type GuardianContext } from "../src/guardian.js";
import { initIdentity } from "../src/identity.js";

const REPO = fileURLToPath(new URL("../../..", import.meta.url));
const PINS = tokenPins(REPO);
const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
const fresh = () => {
  const d = mkdtempSync(join(tmpdir(), "warrant-binding-"));
  made.push(d);
  return join(d, "home");
};

const REGISTRY = "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU";
const TOKEN = "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO";
const VERIFIER = "CAEYQ5TWWCWHX74KDVMBLUVQY3ZHT7SYXKYVGXWKUQ6VI2FDDAS5HZXS";
const OTHER = StrKey.encodeContract(Buffer.alloc(32, 7));

const VK_NAMES: Record<number, string> = { [CIRCUIT_TYPE.Register]: "register", [CIRCUIT_TYPE.Withdraw]: "withdraw", [CIRCUIT_TYPE.Transfer]: "transfer", [CIRCUIT_TYPE.SpenderTransfer]: "spender_transfer", [CIRCUIT_TYPE.SetSpender]: "set_spender" };
const vkBytes = (type: number) => readFileSync(join(REPO, "vendor/confidential-sdk/circuits/vks", `${VK_NAMES[type]}.vk.bin`));
const addr = (a: string) => Address.fromString(a).toScVal();

interface Net {
  tokenWasm?: string;
  auditor?: string;
  verifierWasm?: string;
  verifierAdmin?: boolean;
  /** A circuit whose key differs from the SDK bundle. */
  badKey?: number;
  /** The token's verifier: the pinned one unless given (the same code and keys at another address). */
  verifier?: string;
  /** The verifier's ExistingRoles: none unless given; null when it cannot be read. */
  roles?: readonly string[] | null;
}

/** The ledger as the guardian reads it: the token and its verifier, as wired by `n`. */
function network(n: Net = {}): (id: string) => Promise<ContractInstanceRead> {
  return async (id) => {
    if (id === TOKEN) {
      return {
        executable: { kind: "wasm", sha256: n.tokenWasm ?? PINS.tokenWasm[0]! },
        storage: new Map([
          ["Admin", addr("GC7NPP34FI2URIZEIIBSIAC4C3FTKDE32VFWM2ZBJTQLSYNUEBDGR7Q5")],
          ["Auditor", addr(n.auditor ?? REGISTRY)],
          ["Verifier", addr(n.verifier ?? VERIFIER)],
        ]),
      };
    }
    if (id === (n.verifier ?? VERIFIER)) {
      const storage = new Map<string, xdr.ScVal>();
      for (const t of Object.keys(VK_NAMES).map(Number)) storage.set(`VerificationKey:${t}`, xdr.ScVal.scvBytes(t === n.badKey ? Buffer.from("not the key") : vkBytes(t)));
      if (n.verifierAdmin) storage.set("Admin", addr("GC7NPP34FI2URIZEIIBSIAC4C3FTKDE32VFWM2ZBJTQLSYNUEBDGR7Q5"));
      return { executable: { kind: "wasm", sha256: n.verifierWasm ?? PINS.verifierWasm[0]! }, storage, roles: n.roles === undefined ? [] : n.roles === null ? null : [...n.roles] };
    }
    return { executable: { kind: "not-live" }, storage: new Map() };
  };
}

/** Three guardians with the DKG done, an authority with a label, and one warrant over one transfer. */
async function scenario(n: Net, file: { registry?: string; auditorId?: number } = {}) {
  const homes = [fresh(), fresh(), fresh()];
  const ids = await Promise.all(homes.map((h, i) => initIdentity(h, { label: `g${i + 1}`, fund: async () => "funded" })));
  const chain = new MemoryWarrant(ids.map((r) => ({ address: r.identity.address, x25519: r.identity.box.publicKey })));
  const cfg = await chain.config();
  chain.config = async () => ({ ...cfg, registry: REGISTRY });
  const transfers = new MemoryTransfers();
  const instance = parseInstance(
    {
      network: "testnet",
      contract: chain.contractId,
      registry: file.registry ?? REGISTRY,
      auditorId: file.auditorId ?? 0,
      token: TOKEN,
      guardians: ids.map((r, i) => ({ index: i + 1, address: r.identity.address, x25519: `x25519:${toHex(r.identity.box.publicKey)}` })),
      labels: {},
    },
    "memory",
  ) as DeployedInstance;
  const ctxs: GuardianContext[] = [];
  for (const [i, r] of ids.entries()) ctxs.push(await guardianContext({ home: homes[i]!, identity: r.identity, instance, chain, transfers, token: { read: network(n), pins: PINS } }));
  for (let round = 0; round < 12; round += 1) if ((await Promise.all(ctxs.map((c) => dkgStep(c)))).every((o) => o.kind === "done")) break;
  const t = syntheticTransfer(pointFromBytes((await chain.groupKey())!.key), 5_000_000n);
  transfers.add(t);
  const a = createAuthority(fresh(), "Example Court, testnet fiction");
  instance.labels[a.address] = a.label;
  await registerAuthority(chain, a);
  const w = await openWarrant(chain, a, { items: await scopeFromTransfers(transfers, [{ txHash: t.event.txHash }]), legalText: "order g1", noticeIn: 240, expiresIn: 200 });
  instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;
  return { chain, ctxs, id: w.id, authority: a.address };
}

test("binding: the pinned token, wired to this contract's registry and to a verifier with the SDK's keys, passes", async () => {
  assert.equal(PINS.tokenWasm.length, 1, "wasm/SHA256SUMS pins the token");
  assert.equal(Object.keys(PINS.verificationKeys).length, 5, "the five verification keys of the SDK bundle");
  const { ctxs, id } = await scenario({});
  const rv = await reviewWarrant(ctxs[0]!, id);
  const c = rv.checks.find((x) => x.id === "token");
  assert.ok(c?.ok, JSON.stringify(c));
  assert.ok(rv.allOk, JSON.stringify(rv.checks.filter((x) => !x.ok)));
});

for (const [name, net, why] of [
  ["a file whose token is another contract (not the pinned code)", { tokenWasm: "ab".repeat(32) }, /not the pinned code of OpenZeppelin's confidential token/],
  ["the pinned token wired to another registry", { auditor: OTHER }, /is wired to the registry C\w+, not to this contract's registry/],
  ["a token whose verifier runs other code", { verifierWasm: "cd".repeat(32) }, /does not run the pinned verifier code/],
  ["a token whose verifier holds another transfer key", { badKey: CIRCUIT_TYPE.Transfer }, /does not hold the SDK's verification keys \(circuits 2\)/],
  ["a token whose verifier still has an admin", { verifierAdmin: true }, /still has an admin/],
  // Verification of Dec 20, V1: the verifier's past is covered only by its pinned address and recorded history.
  ["a token wired to the same verifier code and keys at an address this repository does not pin", { verifier: OTHER }, /is not one this repository pins \(deployments\/confidential-token\.json\)/],
  ["a token whose verifier still has a manager", { roles: ["manager"] }, /holds accounts in the roles manager, which can change its verification keys/],
  ["a token whose verifier's list of roles cannot be read", { roles: null }, /list of roles of the verifier C\w+ of the token C\w+ could not be read/],
] as const) {
  test(`binding: ${name} is refused: review fails, approve refuses, deliver refuses`, async () => {
    const { chain, ctxs, id, authority } = await scenario(net);
    const rv = await reviewWarrant(ctxs[0]!, id);
    const c = rv.checks.find((x) => x.id === "token");
    assert.equal(c?.ok, false, "the review has a failing token check");
    assert.match(c!.en, why);
    assert.equal(rv.allOk, false);
    await assert.rejects(approveAndDeliver(ctxs[0]!, id, { waitSeconds: 0, emit: () => {}, recordFromReading: true }), /refusing to approve/);
    // Even with two votes recorded some other way, this guardian does not deliver.
    for (const c of ctxs.slice(0, 2)) await chain.approveAuthority(c.identity.keypair, authority);
    await chain.approve(ctxs[0]!.identity.keypair, id);
    await chain.approve(ctxs[1]!.identity.keypair, id);
    await assert.rejects(deliverWarrant(ctxs[0]!, id, () => {}), /refusing to deliver warrant/);
  });
}

test("binding: an instance file whose registry or auditor id differs from the contract's config is refused", async () => {
  const reg = await scenario({}, { registry: OTHER });
  const c1 = (await reviewWarrant(reg.ctxs[0]!, reg.id)).checks.find((x) => x.id === "token");
  assert.equal(c1?.ok, false);
  assert.match(c1!.en, /names the registry C\w+, but the contract's config on chain says CBO4FRG/);
  const aud = await scenario({}, { auditorId: 7 });
  const c2 = (await reviewWarrant(aud.ctxs[0]!, aud.id)).checks.find((x) => x.id === "token");
  assert.equal(c2?.ok, false);
  assert.match(c2!.en, /names auditor id 7, but the contract's config on chain says 0/);
});

test("review: a transfer the archive cannot confirm (audit G2) is a failed check, not a crash; approve refuses", async () => {
  const { ctxs, id } = await scenario({});
  const refused = async (): Promise<never> => {
    throw new Error("archive: the testnet's Horizon does not know transaction 0011aa...: it never entered a ledger (the archive was changed)");
  };
  ctxs[0]!.transfers = { transferAt: refused, transfersOf: refused };
  const rv = await reviewWarrant(ctxs[0]!, id);
  const ev = rv.checks.find((c) => c.id === "event")!;
  assert.equal(ev.ok, false);
  assert.match(ev.en, /not confirmed \(archive: the testnet's Horizon does not know transaction/);
  assert.match(ev.pt, /não confirmada/);
  await assert.rejects(approveAndDeliver(ctxs[0]!, id, { waitSeconds: 0, emit: () => {}, recordFromReading: true }), /refusing to approve/);
});
