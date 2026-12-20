/**
 * The confidential token an instance file names, read on the network
 * (token.ts): the instance entries of the token and of its verifier, read
 * from the raw ledger bytes, and what a token must be wired to. Offline, with
 * a fake RPC that answers with hand-made ledger entries.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { Address, xdr } from "@stellar/stellar-sdk";

import { pinnedVerifierRecords, readContractInstance, tokenPins, tokenProblem, tokenProblemText, type PinnedVerifier, type TokenWiring } from "../src/index.js";

const MINE = "CAX5XZXMSXRMJ4DKCVSDPFUQ246WFS2UZKYGKOWTOBGVAYSZGMUHMX7Y";
const OTHER = "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO";
const HASH = "ab".repeat(32);

/** The instance entry of `contract` (LedgerEntryData, as getLedgerEntries returns it in `xdr`), running a plain Wasm hash. */
function instanceEntry(contract: string, storage: Array<[xdr.ScVal, xdr.ScVal]> = []): Buffer {
  const val = xdr.ScVal.scvContractInstance(
    new xdr.ScContractInstance({ executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.from(HASH, "hex")), storage: storage.map(([key, v]) => new xdr.ScMapEntry({ key, val: v })) }),
  );
  return Buffer.from(
    xdr.LedgerEntryData.contractData(
      new xdr.ContractDataEntry({ ext: new xdr.ExtensionPoint(0), contract: new Address(contract).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent(), val }),
    ).toXDR(),
  );
}

/** An RPC that answers every getLedgerEntries with `entries`, whatever was asked. */
const answering = (...entries: Buffer[]) => ({ _getLedgerEntries: async (..._k: xdr.LedgerKey[]) => ({ entries: entries.map((b) => ({ xdr: b.toString("base64") })) }) });

// Verification of Dec 20, N2: readContractInstance called executableOf without the id of the contract asked for (audit F14 again).
test("readContractInstance refuses the instance entry of another contract: a mixed-up answer is not the token asked for", async () => {
  const got = await readContractInstance(answering(instanceEntry(OTHER)), MINE);
  assert.notEqual(got.executable.kind, "wasm", JSON.stringify(got.executable));
  assert.equal(got.storage.size, 0, "no storage is read from an entry that is not the contract's");
  assert.deepEqual((await readContractInstance(answering(instanceEntry(MINE)), MINE)).executable, { kind: "wasm", sha256: HASH });
});

// Verification of Dec 20, V1: the verifier was checked only as it is today. A verifier that runs the pinned code,
// deployed by whoever wants, could have held the attacker's keys when the false transfers were made and the SDK's
// keys again by the time a guardian looks, or keep a manager that can swap them at any time.
const REPO = fileURLToPath(new URL("../../..", import.meta.url));
const PINS = tokenPins(REPO);
const REGISTRY = "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU";
const TOKEN = "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO";
const VERIFIER = "CAEYQ5TWWCWHX74KDVMBLUVQY3ZHT7SYXKYVGXWKUQ6VI2FDDAS5HZXS";
const good = (): TokenWiring => ({
  token: { kind: "wasm", sha256: PINS.tokenWasm[0]! },
  auditor: REGISTRY,
  verifier: VERIFIER,
  verifierExecutable: { kind: "wasm", sha256: PINS.verifierWasm[0]! },
  verifierHasAdmin: false,
  verifierRoles: [],
  verificationKeys: { ...PINS.verificationKeys },
});

test("the token's verifier must be one this repository pins by address (deployments/confidential-token.json), with no admin and no account in any role", () => {
  assert.ok(PINS.verifiers.includes(VERIFIER), "the shared testnet verifier, whose deployment is recorded");
  assert.equal(tokenProblem(good(), REGISTRY, PINS), null);
  // The same code and the SDK's keys today, but deployed by someone else: its past keys are unknown.
  const elsewhere = { ...good(), verifier: OTHER };
  assert.equal(tokenProblem(elsewhere, REGISTRY, PINS)?.kind, "verifier-unpinned");
  assert.match(tokenProblemText(tokenProblem(elsewhere, REGISTRY, PINS)!, TOKEN, REGISTRY).en, /the verifier CCHZWMJR\w+ of the token C\w+ is not one this repository pins \(deployments\/confidential-token\.json\)/);
  assert.equal(tokenProblem(elsewhere, REGISTRY, { ...PINS, verifiers: [] })?.kind, "verifier-unpinned", "no pinned verifier: nothing passes");
  // The pinned verifier with an account in a role (a manager can swap the keys), or whose list of roles was not read.
  const manager = tokenProblem({ ...good(), verifierRoles: ["manager"] }, REGISTRY, PINS);
  assert.equal(manager?.kind, "verifier-roles");
  assert.match(tokenProblemText(manager!, TOKEN, REGISTRY).en, /the verifier C\w+ of the token C\w+ holds accounts in the roles manager, which can change its verification keys/);
  assert.equal(tokenProblem({ ...good(), verifierRoles: null }, REGISTRY, PINS)?.kind, "verifier-roles", "an unread list of roles is not an empty one");
  assert.equal(tokenProblem({ ...good(), verifierHasAdmin: true }, REGISTRY, PINS)?.kind, "verifier-admin");
});

test("readContractInstance reads the contract's list of roles (ExistingRoles) next to its instance", async () => {
  const rolesKey = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("ExistingRoles")]);
  const rolesEntry = (contract: string, roles: string[]) =>
    Buffer.from(
      xdr.LedgerEntryData.contractData(
        new xdr.ContractDataEntry({ ext: new xdr.ExtensionPoint(0), contract: new Address(contract).toScAddress(), key: rolesKey, durability: xdr.ContractDataDurability.persistent(), val: xdr.ScVal.scvVec(roles.map((r) => xdr.ScVal.scvSymbol(r))) }),
      ).toXDR(),
    );
  const byKey = (roles: Buffer | null) => ({
    _getLedgerEntries: async (...k: xdr.LedgerKey[]) => {
      const asked = k[0]!.contractData().key();
      const b = asked.switch().name === "scvLedgerKeyContractInstance" ? instanceEntry(MINE) : roles;
      return { entries: b ? [{ xdr: b.toString("base64") }] : [] };
    },
  });
  assert.deepEqual((await readContractInstance(byKey(rolesEntry(MINE, [])), MINE)).roles, []);
  assert.deepEqual((await readContractInstance(byKey(rolesEntry(MINE, ["manager"])), MINE)).roles, ["manager"]);
  assert.equal((await readContractInstance(byKey(null), MINE)).roles, null, "no entry: the list is unknown");
  assert.equal((await readContractInstance(byKey(rolesEntry(OTHER, [])), MINE)).roles, null, "another contract's list is not this one's");
});

test("every pinned verifier's record shows a history in which only the SDK's keys were ever registered, and then no one could change them", () => {
  const records = pinnedVerifierRecords(REPO);
  assert.ok(records.length > 0 && records.some((v) => v.address === VERIFIER));
  assert.deepEqual(PINS.verifiers, records.filter((v) => v.network === "testnet").map((v) => v.address));
  const registered = (v: PinnedVerifier) => v.events.filter((e) => e.name === "verification_key_registered");
  for (const v of records) {
    const at = `verifier ${v.address}`;
    assert.ok(PINS.verifierWasm.includes(v.deploy.wasm), `${at}: deployed from the pinned verifier code`);
    assert.deepEqual(v.deploy.args, { admin: v.deployedBy, manager: v.deployedBy }, `${at}: the deployer was its admin and its only manager`);
    // The whole history, in order: the constructor's grant, the five registrations, the two renunciations. No update, no other grant, no admin transfer.
    assert.deepEqual(
      v.events.map((e) => [e.name, ...e.topics]),
      [["role_granted", "manager", v.deployedBy], ...[0, 1, 2, 3, 4].map((c) => ["verification_key_registered", String(c)]), ["role_revoked", "manager", v.deployedBy], ["admin_renounced", v.deployedBy]],
      `${at}: its events`,
    );
    assert.ok(v.events.every((e, i) => i === 0 || e.ledger > v.events[i - 1]!.ledger), `${at}: events in ledger order`);
    assert.equal(v.events[0]!.tx, v.deploy.tx, `${at}: the grant is the deployment's`);
    assert.deepEqual([v.events[6]!.tx, v.events[7]!.tx], [v.renounced.manager.tx, v.renounced.admin.tx], `${at}: the renunciations`);
    assert.deepEqual(Object.fromEntries(v.keys.map((k) => [String(k.circuit), k.sha256])), PINS.verificationKeys, `${at}: the keys it registered are the SDK bundle's`);
    assert.deepEqual(v.keys.map((k) => k.tx), registered(v).map((e) => e.tx), `${at}: one registration per key, the ones in its events`);
  }
});
