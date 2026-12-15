/**
 * Gate item 1, read-only: are the testnet contracts byte-identical to the
 * OpenZeppelin v0.8.0 contracts behind Remura's confidential USDC on mainnet?
 * Fetches each contract's wasm over public RPC and compares SHA-256 with the
 * committed files in wasm/. Writes nothing to any network.
 *
 *   npm run gate:mainnet
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { rpc } from "@stellar/stellar-sdk";

import { loadDeployment } from "./deployment.js";
import { NET, ROOT, log, openLog } from "./net.js";

const MAINNET_RPC = "https://mainnet.sorobanrpc.com";
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

const ROLES = ["verifier", "registry", "token"] as const;
const FILES = { verifier: "oz-0.8.0-verifier.wasm", registry: "oz-0.8.0-auditor-registry.wasm", token: "oz-0.8.0-compliant-token.wasm" };
const REMURA_MAINNET = {
  verifier: "CARRN6VURPPLNO2PGHERBD5IMGSBJT4DGECFKBJP7TWOCPOP4SJVIKXF",
  registry: "CCS2242HA3OB5F7NBYGEHK63YQWKLKCUOXHFRZ4DKPPD6VUIRQ46RJOC",
  token: "CBMEYDHUGZRLMDI5H6URYGZ2XNBBQDQG7C6Z3JXYRMTADX6F24RXVDW4",
};
/** Public testnet deployment listed in brozorec/stellar-confidential-token-demo at 626d00f (packages/app/lib/deployment.ts). */
const DEMO_TESTNET = {
  verifier: "CAN45PFA5CVUCU3JB77IE2JNWNTRCDWMRNG55U452L3N2IOCAGOLTUVQ",
  registry: "CBQZRK72Y6KJ5DR4CUHKLHMHIKBMOZNSYTWHRUQPEXA35PRCBMSPBZTW",
  token: "CA642WUED6PACAQGVKSXND3DRSXGR7DP2L7TRHZORPWEPNRVGGN4L4ED",
};

async function wasmHash(server: rpc.Server, id: string): Promise<string> {
  try {
    return sha(await server.getContractWasmByContractId(id));
  } catch (e) {
    return `unavailable (${(e as Error).message.slice(0, 80)})`;
  }
}

async function main(): Promise<void> {
  openLog("1b-wasm-identity");
  const dep = loadDeployment();
  const mainnet = new rpc.Server(MAINNET_RPC);
  const testnet = new rpc.Server(NET.rpcUrl);
  const ours = { verifier: dep.verifier!, registry: dep.registry!, token: dep.token! };
  let allSame = true;
  for (const role of ROLES) {
    const file = sha(readFileSync(join(ROOT, "wasm", FILES[role])));
    const m = await wasmHash(mainnet, REMURA_MAINNET[role]);
    const t = await wasmHash(testnet, ours[role]);
    const d = await wasmHash(testnet, DEMO_TESTNET[role]);
    const same = file === m && m === t;
    allSame &&= same;
    log(`${role.padEnd(8)} wasm/${FILES[role]} ${file}`);
    log(`         mainnet Remura ${REMURA_MAINNET[role]} ${m}`);
    log(`         testnet ours   ${ours[role]} ${t}  ${same ? "IDENTICAL" : "DIFFERENT"}`);
    log(`         testnet demo   ${DEMO_TESTNET[role]} ${d}  ${d === m ? "identical to mainnet" : "different from mainnet"}`);
  }
  log(allSame ? "testnet stack == Remura mainnet stack, byte for byte" : "MISMATCH");
  if (!allSame) process.exitCode = 1;
}

await main();
