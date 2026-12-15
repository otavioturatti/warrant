/**
 * Gate item 5a: on-chain cost of Grumpkin with only OpenZeppelin v0.8.0's
 * arithmetic (contracts/grumpkin-bench). Real testnet transactions, using the
 * shared vectors in packages/core/test/vectors/dleq-v1.json.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { nativeToScVal, xdr } from "@stellar/stellar-sdk";

import { loadDeployment, saveDeployment } from "./deployment.js";
import { ROOT, deployContract, explorerContract, friendbot, invoke, keypair, log, openLog, uploadWasm } from "./net.js";

const bytes = (h: string) => xdr.ScVal.scvBytes(Buffer.from(h, "hex"));

async function main(): Promise<void> {
  openLog("5a-grumpkin-bench");
  const dep = loadDeployment();
  const deployer = keypair("deployer");
  await friendbot(deployer.publicKey());
  const v = JSON.parse(readFileSync(join(ROOT, "packages/core/test/vectors/dleq-v1.json"), "utf8"));

  if (!dep["bench"]) {
    const wasm = readFileSync(join(ROOT, "contracts/grumpkin-bench/target/wasm32v1-none/release/grumpkin_bench.wasm"));
    const hash = await uploadWasm("upload grumpkin-bench (soroban-sdk 28 + stellar-contract-utils 0.8.0)", deployer, wasm);
    dep["bench"] = await deployContract("deploy grumpkin-bench", deployer, hash, []);
    saveDeployment(dep);
  }
  const bench = dep["bench"] as string;
  log(`bench ${bench} ${explorerContract(bench)}`);

  const m = v.mul[0];
  await invoke("OZ Grumpkin::mul(P, u128::MAX)", deployer, bench, "mul_u128", [bytes(m.p), nativeToScVal((1n << 128n) - 1n, { type: "u128" })]);
  const r1 = await invoke("256-bit P·k from 4x OZ Grumpkin::mul(u128)", deployer, bench, "mul_256_via_mul", [bytes(m.p), bytes(m.k)]);
  const got1 = Buffer.from(r1.returnValue!.bytes()).toString("hex");
  log(`  result equals the TypeScript vector: ${got1 === m.kp}`);
  const r2 = await invoke("256-bit P·k by double-and-add over OZ Grumpkin::add", deployer, bench, "mul_256_double_add", [bytes(m.p), bytes(m.k)]);
  log(`  result equals the TypeScript vector: ${Buffer.from(r2.returnValue!.bytes()).toString("hex") === m.kp}`);
  const ok = v.dleq.find((c: { name: string }) => c.name === "valid");
  const r3 = await invoke("verify_dleq (valid partial) with OZ Grumpkin", deployer, bench, "verify_dleq", [bytes(ok.Ki), bytes(ok.rE), bytes(ok.D), bytes(ok.ctx), bytes(ok.proof)]);
  log(`  returned ${r3.returnValue!.b()}`);
  const bad = v.dleq.find((c: { name: string }) => c.name === "D + H");
  const r4 = await invoke("verify_dleq (forged partial D + H) with OZ Grumpkin", deployer, bench, "verify_dleq", [bytes(bad.Ki), bytes(bad.rE), bytes(bad.D), bytes(bad.ctx), bytes(bad.proof)]);
  log(`  returned ${r4.returnValue!.b()}`);
}

await main();
