/**
 * Gate item 5b: the Warrant contract skeleton on testnet.
 *
 *   - deploy contracts/warrant (soroban-sdk 30) for auditor id 2 of our
 *     OpenZeppelin v0.8.0 registry, with three guardian accounts;
 *   - the registry admin grants the contract the `manager` role;
 *   - each guardian posts its DKG commitments (A_j0, A_j1): the ones of the
 *     2-of-3 group from gate:threshold;
 *   - finalize_key computes K and K_1..K_3 on chain and the contract itself
 *     calls register_key(2, K) on the registry;
 *   - open_warrant, approve by guardians 1 and 2, deliver of their real
 *     partial decryptions of the quorum-key transfer, each DLEQ-checked on chain;
 *   - a misattributed partial is refused by simulation (BadProof).
 * The instruction count of every call comes from the transaction itself.
 *
 * Historical: this script drives the gate skeleton built from commit 60c8019
 * (check_dleq, deliver with a clear partial). The contract at HEAD has the
 * full interface in contracts/warrant/INTERFACE.md and does not expose it.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { sha256 } from "@noble/hashes/sha2";
import { Address, xdr } from "@stellar/stellar-sdk";

import { loadDeployment, saveDeployment } from "./deployment.js";
import { ROOT, deployContract, explorerContract, friendbot, invoke, keypair, log, openLog, simulateRead, uploadWasm } from "./net.js";

const { values } = parseArgs({ options: { "auditor-id": { type: "string", default: "2" } } });
const AUDITOR_ID = Number(values["auditor-id"]);
const SLOT = `warrant-id${AUDITOR_ID}`;
const bytes = (h: string | Uint8Array) => xdr.ScVal.scvBytes(typeof h === "string" ? Buffer.from(h, "hex") : Buffer.from(h));
const addr = (a: string) => new Address(a).toScVal();

async function main(): Promise<void> {
  openLog(`5b-warrant-testnet-id${AUDITOR_ID}`);
  const dep = loadDeployment();
  if (!dep.registry) throw new Error("run gate:stack first");
  const q = JSON.parse(readFileSync(join(ROOT, "packages/core/test/vectors/testnet-quorum-key-id0.json"), "utf8"));
  const deployer = keypair("deployer");
  const guardians = [1, 2, 3].map((i) => keypair(`guardian${i}`));
  const authority = keypair("authority");
  for (const k of [deployer, ...guardians, authority]) await friendbot(k.publicKey());

  let warrant = dep[SLOT] as string | undefined;
  if (!warrant) {
    const wasm = readFileSync(join(ROOT, "contracts/warrant/target/wasm32v1-none/release/warrant.wasm"));
    const hash = await uploadWasm("upload warrant skeleton (soroban-sdk 30.0.0)", deployer, wasm);
    warrant = await deployContract(`deploy warrant skeleton for auditor id ${AUDITOR_ID}`, deployer, hash, [
      addr(dep.registry),
      xdr.ScVal.scvU32(AUDITOR_ID),
      xdr.ScVal.scvVec(guardians.map((g) => addr(g.publicKey()))),
    ]);
    dep[SLOT] = warrant;
    saveDeployment(dep);
    await invoke("registry: grant_role(warrant, manager) by the registry admin", deployer, dep.registry, "grant_role", [
      addr(warrant),
      xdr.ScVal.scvSymbol("manager"),
      addr(deployer.publicKey()),
    ]);
  }
  log(`warrant ${warrant} ${explorerContract(warrant)}`);

  for (const [j, d] of (q.dkg.dealings as { commitments: string[] }[]).entries()) {
    await invoke(`warrant: post_dkg by guardian ${j + 1}`, guardians[j]!, warrant, "post_dkg", [
      addr(guardians[j]!.publicKey()),
      bytes(d.commitments[0]!),
      bytes(d.commitments[1]!),
    ]);
  }
  const fin = await invoke(`warrant: finalize_key (K, K_i on chain; contract calls register_key(${AUDITOR_ID}) as manager)`, deployer, warrant, "finalize_key", [xdr.ScVal.scvBool(false)]);
  const K = Buffer.from(fin.returnValue!.bytes()).toString("hex");
  log(`  K returned by the contract equals the off-chain group key: ${K === q.groupKey}`);
  const onRegistry = await simulateRead(dep.registry, "get_key", [xdr.ScVal.scvU32(AUDITOR_ID)], deployer.publicKey());
  log(`  registry get_key(${AUDITOR_ID}) equals K: ${Buffer.from(onRegistry.retval!.bytes()).toString("hex") === q.groupKey}`);

  const open = await invoke("warrant: open_warrant by the authority", authority, warrant, "open_warrant", [
    addr(authority.publicKey()),
    bytes(sha256(new TextEncoder().encode("scope: transfer " + q.eventId))),
    bytes(sha256(new TextEncoder().encode("legal basis: gate test order 2026-12-15"))),
  ]);
  const id = open.returnValue!.u32();
  for (const g of [0, 1]) await invoke(`warrant: approve(${id}) by guardian ${g + 1}`, guardians[g]!, warrant, "approve", [xdr.ScVal.scvU32(id), addr(guardians[g]!.publicKey())]);

  const evCtx = sha256(new TextEncoder().encode(`warrant/event/v1|${q.network}|${q.token}|${String(q.eventId).toLowerCase()}`));
  const part = (i: number) => q.partials.find((p: { index: number }) => p.index === i) as { D: string; proof: string };
  const deliverArgs = (g: number, p: { D: string; proof: string }) => [
    xdr.ScVal.scvU32(id),
    addr(guardians[g - 1]!.publicKey()),
    bytes(evCtx),
    bytes(q.event.rE),
    bytes(p.D),
    bytes(p.proof),
  ];
  try {
    await simulateRead(warrant, "deliver", deliverArgs(1, part(2)), guardians[0]!.publicKey());
    log("  MISATTRIBUTED PARTIAL ACCEPTED: this must not happen");
    throw new Error("forged partial accepted");
  } catch (e) {
    const m = (e as Error).message;
    if (m === "forged partial accepted") throw e;
    log(`  guardian 2's partial submitted as guardian 1's: refused in simulation (${m.match(/Error\(Contract, #\d+\)/)?.[0] ?? m.slice(0, 120)})`);
  }
  for (const g of [1, 2]) {
    await invoke(`warrant: deliver(${id}) by guardian ${g}, DLEQ checked on chain against K_${g}`, guardians[g - 1]!, warrant, "deliver", deliverArgs(g, part(g)));
  }
  const n = await simulateRead(warrant, "mul_256", [bytes(q.groupKey), bytes("30644e72e131a029b85045b68181585d97816a916871ca8d3c208c16d87cfd46")], deployer.publicKey());
  log(`  simulation only: mul_256 (Jacobian) costs ${n.instructions.toLocaleString("en-US")} instructions (resource estimate)`);
}

await main();
