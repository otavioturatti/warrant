/**
 * Gate item 5c: on-chain cost of the two proof checks of contracts/warrant,
 * on a fresh stateless instance (auditor id 99 is never registered):
 *   - check_dleq: partial decryption D_i in the clear (48-byte proof);
 *   - check_delivery: partial encrypted to the authority, (U, V) with an
 *     80-byte proof (the form the design needs, since two clear partials
 *     would let anyone open the event).
 * Vectors: packages/core/test/vectors/{dleq-v1,delivery-v1}.json.
 *
 * Historical: this script drives the gate skeleton built from commit 2658744
 * (check_dleq, deliver with a clear partial). The contract at HEAD has the
 * full interface in contracts/warrant/INTERFACE.md and does not expose it.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { Address, xdr } from "@stellar/stellar-sdk";

import { loadDeployment, saveDeployment } from "./deployment.js";
import { ROOT, deployContract, explorerContract, friendbot, invoke, keypair, log, openLog, uploadWasm } from "./net.js";

const bytes = (h: string) => xdr.ScVal.scvBytes(Buffer.from(h, "hex"));
const addr = (a: string) => new Address(a).toScVal();
const be32 = (n: number) => n.toString(16).padStart(8, "0");

async function main(): Promise<void> {
  openLog("5c-proof-check-costs");
  const dep = loadDeployment();
  if (!dep.registry) throw new Error("run gate:stack first");
  const deployer = keypair("deployer");
  await friendbot(deployer.publicKey());
  const vectors = (name: string) => JSON.parse(readFileSync(join(ROOT, `packages/core/test/vectors/${name}`), "utf8"));

  let bench = dep["warrant-proof-bench"] as string | undefined;
  if (!bench) {
    const wasm = readFileSync(join(ROOT, "contracts/warrant/target/wasm32v1-none/release/warrant.wasm"));
    const hash = await uploadWasm("upload warrant (with check_delivery)", deployer, wasm);
    const guardians = [1, 2, 3].map((i) => keypair(`guardian${i}`).publicKey());
    bench = await deployContract("deploy stateless warrant instance for proof-check costs", deployer, hash, [
      addr(dep.registry),
      xdr.ScVal.scvU32(99),
      xdr.ScVal.scvVec(guardians.map(addr)),
    ]);
    dep["warrant-proof-bench"] = bench;
    saveDeployment(dep);
  }
  log(`instance ${bench} ${explorerContract(bench)}`);

  const dl = vectors("dleq-v1.json").dleq.find((c: { name: string }) => c.name === "valid");
  const r1 = await invoke("check_dleq (valid, clear partial)", deployer, bench, "check_dleq", [bytes(dl.Ki), bytes(dl.rE), bytes(dl.D), bytes(dl.ctx), bytes(dl.proof)]);
  log(`  returned ${r1.returnValue!.b()}`);
  const dv = vectors("delivery-v1.json").cases.find((c: { name: string }) => c.name === "valid");
  try {
    const r2 = await invoke("check_delivery (valid, encrypted partial)", deployer, bench, "check_delivery", [
      bytes(dv.Ki), bytes(dv.rE), bytes(dv.A), bytes(dv.U), bytes(dv.V), bytes(dv.ctx + be32(dv.index)), bytes(dv.proof),
    ]);
    log(`  returned ${r2.returnValue!.b()}`);
  } catch (e) {
    log(`check_delivery did not go through: ${(e as Error).message.slice(0, 600)}`);
  }
}

await main();
