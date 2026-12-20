/**
 * The page judges the token an instance file names as npm run verify and the
 * guardians do (verification of Dec 20, N1): it reads the token's and its
 * verifier's ledger entries with its own decoder, and carries the pins.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { Address, Contract, StrKey, xdr } from "@stellar/stellar-sdk";
import { readContractInstance, readTokenWiring as sdkWiring, tokenPins, type RawEntries } from "@warrant/chain";

import { readTokenWiring } from "../src/reader.js";
import { PAGE_TOKEN_PINS } from "../src/recheck.js";
import type { Rpc } from "../src/rpc.js";
import { REPO_ROOT } from "../src/paths.js";

const TOKEN = "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO";
const VERIFIER = "CAEYQ5TWWCWHX74KDVMBLUVQY3ZHT7SYXKYVGXWKUQ6VI2FDDAS5HZXS";
const REGISTRY = "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU";
const ADMIN = "GC7NPP34FI2URIZEIIBSIAC4C3FTKDE32VFWM2ZBJTQLSYNUEBDGR7Q5";

test("the token pins built into the page are those of the checkout (wasm/SHA256SUMS, the SDK's keys, deployments/confidential-token.json)", () => {
  assert.deepEqual(PAGE_TOKEN_PINS, tokenPins(REPO_ROOT));
});

const sym = (s: string) => xdr.ScVal.scvSymbol(s);
const entry = (contract: string, key: xdr.ScVal, val: xdr.ScVal) =>
  xdr.LedgerEntryData.contractData(new xdr.ContractDataEntry({ ext: new xdr.ExtensionPoint(0), contract: new Address(contract).toScAddress(), key, durability: xdr.ContractDataDurability.persistent(), val })).toXDR("base64");
const instance = (contract: string, wasm: string, storage: Array<[xdr.ScVal, xdr.ScVal]>) =>
  entry(
    contract,
    xdr.ScVal.scvLedgerKeyContractInstance(),
    xdr.ScVal.scvContractInstance(new xdr.ScContractInstance({ executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.from(wasm, "hex")), storage: storage.map(([key, val]) => new xdr.ScMapEntry({ key, val })) })),
  );

/** A ledger with the token and its verifier, answered by key to the page's fetch RPC and to the SDK's reader alike. */
function ledger(roles: string[] | null) {
  const pins = tokenPins(REPO_ROOT);
  const at = new Map<string, string>();
  const put = (contract: string, key: xdr.ScVal, b64: string) => at.set(xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: new Contract(contract).address().toScAddress(), key, durability: xdr.ContractDataDurability.persistent() })).toXDR("base64"), b64);
  put(TOKEN, xdr.ScVal.scvLedgerKeyContractInstance(), instance(TOKEN, pins.tokenWasm[0]!, [[xdr.ScVal.scvVec([sym("Admin")]), new Address(ADMIN).toScVal()], [xdr.ScVal.scvVec([sym("Auditor")]), new Address(REGISTRY).toScVal()], [xdr.ScVal.scvVec([sym("Verifier")]), new Address(VERIFIER).toScVal()]]));
  const keys: Array<[xdr.ScVal, xdr.ScVal]> = [0, 1, 2, 3].map((c) => [xdr.ScVal.scvVec([sym("VerificationKey"), xdr.ScVal.scvU32(c)]), xdr.ScVal.scvBytes(Buffer.from(`key ${c}`))]);
  put(VERIFIER, xdr.ScVal.scvLedgerKeyContractInstance(), instance(VERIFIER, pins.verifierWasm[0]!, keys));
  if (roles) put(VERIFIER, xdr.ScVal.scvVec([sym("ExistingRoles")]), entry(VERIFIER, xdr.ScVal.scvVec([sym("ExistingRoles")]), xdr.ScVal.scvVec(roles.map(sym))));
  const rpc: Rpc = async (method, params) => {
    assert.equal(method, "getLedgerEntries");
    const ks = (params as { keys: string[] }).keys;
    return { entries: ks.filter((k) => at.has(k)).map((k) => ({ xdr: at.get(k)! })), latestLedger: 100 };
  };
  const raw: RawEntries = { _getLedgerEntries: async (...ks: xdr.LedgerKey[]) => ({ entries: ks.map((k) => k.toXDR("base64")).filter((k) => at.has(k)).map((k) => ({ xdr: at.get(k)! })) }) };
  return { rpc, raw };
}

test("the page reads the token's wiring as the commands do: code, registry, verifier, admin, roles, keys", async () => {
  for (const roles of [[], ["manager"], null]) {
    const { rpc, raw } = ledger(roles);
    const page = await readTokenWiring(rpc, TOKEN);
    const sdk = await sdkWiring((id) => readContractInstance(raw, id), TOKEN);
    assert.deepEqual(page, sdk, `roles ${JSON.stringify(roles)}`);
    assert.equal(page.verifier, VERIFIER);
    assert.deepEqual(page.verifierRoles, roles);
    assert.equal(Object.keys(page.verificationKeys).length, 4);
  }
  const missing = await readTokenWiring(ledger([]).rpc, StrKey.encodeContract(Buffer.alloc(32, 3)));
  assert.deepEqual(missing.token, { kind: "not-live" });
  assert.equal(missing.verifier, null);
});
