/**
 * Gate item 1: the OpenZeppelin v0.8.0 confidential stack on testnet, from
 * the exact bytes running on mainnet (Remura's confidential USDC).
 *
 *   1. Check wasm/ against SHA256SUMS (bytes fetched from mainnet, see wasm/README.md).
 *   2. Upload the three wasm to testnet; the returned hashes must equal the mainnet ones.
 *   3. Verifier: deploy, register the five verification keys Remura registered
 *      (register, withdraw, transfer, spender_transfer, set_spender), read
 *      each back and compare with the SDK bundle, then renounce the manager
 *      role and the admin, as Remura did.
 *   4. Auditor registry: deploy with the deployer as admin and manager; register
 *      a single compliance key under id 0 (the situation on mainnet today).
 *   5. Compliant token over the native XLM asset contract, no policy.
 *   6. addr_f parity: the token's address-as-field equals the SDK's.
 *
 * Re-running resumes: steps already recorded in gate/deployments/testnet.json are skipped.
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { Address, Asset, xdr, nativeToScVal } from "@stellar/stellar-sdk";
import { CIRCUIT_TYPE, H, addressToField, fromBytesBE, pointToBytes, scalarMul, toHex32 } from "stellar-confidential-token-sdk";
import { secureScalar, scalarHex } from "@warrant/core";

import { loadDeployment, saveDeployment } from "./deployment.js";
import { NET, ROOT, explorerContract, deployContract, friendbot, invoke, keypair, log, openLog, secret, server, simulateRead, uploadWasm } from "./net.js";

const WASM = {
  verifier: "oz-0.8.0-verifier.wasm",
  registry: "oz-0.8.0-auditor-registry.wasm",
  token: "oz-0.8.0-compliant-token.wasm",
} as const;

const VKS: ReadonlyArray<[string, number]> = [
  ["register", CIRCUIT_TYPE.Register],
  ["withdraw", CIRCUIT_TYPE.Withdraw],
  ["transfer", CIRCUIT_TYPE.Transfer],
  ["spender_transfer", CIRCUIT_TYPE.SpenderTransfer],
  ["set_spender", CIRCUIT_TYPE.SetSpender],
];

const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const addr = (a: string) => new Address(a).toScVal();
const sym = (s: string) => xdr.ScVal.scvSymbol(s);

function checkSums(): Record<string, Buffer> {
  const sums = new Map(
    readFileSync(join(ROOT, "wasm/SHA256SUMS"), "utf8").trim().split("\n").map((l) => {
      const [h, f] = l.trim().split(/\s+/);
      return [f!, h!] as const;
    }),
  );
  const out: Record<string, Buffer> = {};
  for (const [key, file] of Object.entries(WASM)) {
    const bytes = readFileSync(join(ROOT, "wasm", file));
    const h = sha256(bytes);
    if (h !== sums.get(file)) throw new Error(`${file}: sha256 ${h} does not match SHA256SUMS`);
    out[key] = bytes;
    log(`wasm ${file}: sha256 ${h} (matches SHA256SUMS, fetched from mainnet)`);
  }
  return out;
}

async function main(): Promise<void> {
  openLog("1-deploy-stack");
  const dep = loadDeployment();
  const deployer = keypair("deployer");
  dep.deployer = deployer.publicKey();
  await friendbot(deployer.publicKey());
  log(`deployer ${deployer.publicKey()}`);

  // 1-2. wasm: local check, upload, hash equality.
  const bytes = checkSums();
  dep.wasmHashes ??= {};
  for (const key of Object.keys(WASM) as (keyof typeof WASM)[]) {
    if (dep.wasmHashes[key]) continue;
    const onChain = await uploadWasm(`upload ${WASM[key]}`, deployer, bytes[key]!);
    if (onChain !== sha256(bytes[key]!)) throw new Error(`uploaded hash ${onChain} differs from the file`);
    dep.wasmHashes[key] = onChain;
    saveDeployment(dep);
  }

  // 3. Verifier with the five keys, then renounced.
  if (!dep.verifier) {
    dep.verifier = await deployContract("deploy verifier", deployer, dep.wasmHashes.verifier!, [addr(deployer.publicKey()), addr(deployer.publicKey())]);
    saveDeployment(dep);
    log(`verifier ${dep.verifier} ${explorerContract(dep.verifier)}`);
  }
  dep.verifierVks ??= {};
  const vkDir = join(ROOT, "vendor/confidential-sdk/circuits/vks");
  for (const [name, type] of VKS) {
    if (dep.verifierVks[name]) continue;
    const vk = readFileSync(join(vkDir, `${name}.vk.bin`));
    await invoke(`register VK ${name} (type ${type}, ${vk.length} B)`, deployer, dep.verifier, "register_verification_key", [
      xdr.ScVal.scvU32(type),
      xdr.ScVal.scvBytes(vk),
      addr(deployer.publicKey()),
    ]);
    const back = await simulateRead(dep.verifier, "get_verification_key", [xdr.ScVal.scvU32(type)], deployer.publicKey());
    const onChain = sha256(new Uint8Array(back.retval!.bytes()));
    if (onChain !== sha256(vk)) throw new Error(`VK ${name}: on chain ${onChain} != bundle ${sha256(vk)}`);
    dep.verifierVks[name] = onChain;
    saveDeployment(dep);
    log(`VK ${name}: read back, sha256 ${onChain} equals the SDK bundle and OpenZeppelin v0.8.0`);
  }
  if (!dep.verifierRenounced) {
    await invoke("verifier: renounce manager role", deployer, dep.verifier, "renounce_role", [sym("manager"), addr(deployer.publicKey())]);
    await invoke("verifier: renounce admin", deployer, dep.verifier, "renounce_admin", []);
    dep.verifierRenounced = true;
    saveDeployment(dep);
  }

  // 4. Registry, with a single compliance key under id 0 (as on mainnet today).
  if (!dep.registry) {
    dep.registry = await deployContract("deploy auditor registry", deployer, dep.wasmHashes.registry!, [addr(deployer.publicKey()), addr(deployer.publicKey())]);
    saveDeployment(dep);
    log(`auditor registry ${dep.registry} ${explorerContract(dep.registry)}`);
  }
  dep.auditorKeys ??= {};
  if (!dep.auditorKeys["0"]) {
    const k0 = BigInt(`0x${secret("auditor.compliance0", () => scalarHex(secureScalar()))}`);
    const K0 = scalarMul(k0, H);
    await invoke("registry: register_key(0, single compliance key)", deployer, dep.registry, "register_key", [
      xdr.ScVal.scvU32(0),
      xdr.ScVal.scvBytes(Buffer.from(pointToBytes(K0))),
      addr(deployer.publicKey()),
    ]);
    const a = K0.toAffine();
    dep.auditorKeys["0"] = { x: toHex32(a.x), y: toHex32(a.y), what: "single compliance key (secret in .state)" };
    saveDeployment(dep);
  }

  // 5. Token over native XLM, no policy, no SAC passthrough.
  dep.underlying ??= Asset.native().contractId(NET.passphrase);
  if (!dep.token) {
    const before = (await server.getLatestLedger()).sequence;
    const compliance = xdr.ScVal.scvMap([
      new xdr.ScMapEntry({ key: sym("policy"), val: xdr.ScVal.scvVoid() }),
      new xdr.ScMapEntry({ key: sym("sac_passthrough"), val: nativeToScVal(false) }),
    ]);
    dep.token = await deployContract("deploy compliant token", deployer, dep.wasmHashes.token!, [
      addr(deployer.publicKey()),
      addr(dep.underlying),
      addr(dep.verifier),
      addr(dep.registry),
      compliance,
    ]);
    dep.tokenDeployedAtLedger = before;
    saveDeployment(dep);
    log(`token ${dep.token} ${explorerContract(dep.token)}`);
  }

  // 6. addr_f parity.
  if (!dep.addrF) {
    const sdk = addressToField(dep.token);
    const ev = await server.getEvents({ startLedger: dep.tokenDeployedAtLedger!, filters: [{ type: "contract", contractIds: [dep.token] }], limit: 50 });
    let onChain: bigint | undefined;
    for (const e of ev.events) {
      if (e.topic[0]?.sym().toString() !== "address_as_field_set") continue;
      for (const entry of e.value.map() ?? []) {
        if (entry.key().sym().toString() === "address_as_field") onChain = fromBytesBE(new Uint8Array(entry.val().bytes()));
      }
    }
    if (onChain === undefined) throw new Error("address_as_field_set event not found");
    if (onChain !== sdk) throw new Error(`addr_f mismatch: SDK ${toHex32(sdk)} != chain ${toHex32(onChain)}`);
    dep.addrF = toHex32(sdk);
    saveDeployment(dep);
    log(`addr_f parity OK: ${dep.addrF}`);
  }
  log(`stack ready: verifier ${dep.verifier}, registry ${dep.registry}, token ${dep.token}, underlying ${dep.underlying}`);
}

await main();
