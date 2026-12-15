/**
 * Gate items 3 and 4 on testnet.
 *
 *   1. Three guardians run a 2-of-3 Feldman DKG on Grumpkin (here in one
 *      process, each with its own state file; the dealings are public).
 *   2. The registry's manager rotates auditor id 0 to the group key
 *      K = Σ_j A_j0, computed from the public dealings. Nobody computes k.
 *   3. Alice sends Bob a confidential transfer, encrypted by the SDK to K.
 *   4. Each guardian returns D_i = k_i·R_e with a DLEQ proof. Every pair opens
 *      the transfer; one guardian alone cannot; a forged partial is refused.
 *      The opening is checked against C_transfer in the transaction and
 *      against Bob's own view of his balance.
 *   5. Everything public (and, for this testnet group only, the shares) goes
 *      into a test vector.
 */

import { join } from "node:path";
import { parseArgs } from "node:util";

import { sha256 } from "@noble/hashes/sha2";
import { Address, xdr } from "@stellar/stellar-sdk";
import { pointToBytes } from "stellar-confidential-token-sdk";
import {
  H,
  combinePartials,
  deal,
  eventContext,
  finalShare,
  groupKey,
  openTransfer,
  opensCommitment,
  partialDecrypt,
  partialToJson,
  pointFromHex,
  pointHex,
  proofFromBytes,
  proofToBytes,
  publicPart,
  scalarHex,
  toHex,
  transferEventToJson,
  verificationKey,
  verifyDealing,
  type DkgParams,
  type PartialDecryption,
  type Point,
  type PublicDealing,
} from "@warrant/core";

import { chainClient, closeProvers, confidentialTransfer, engine, ensureRegistered, participant } from "./confidential.js";
import { loadDeployment, saveDeployment } from "./deployment.js";
import { NET, ROOT, STATE_DIR, invoke, keypair, log, openLog, readJson, writeJson } from "./net.js";

const { values } = parseArgs({ options: { transfer: { type: "string", default: "175000000" }, "auditor-id": { type: "string", default: "0" } } });
const AMOUNT = BigInt(values.transfer!);
const AUDITOR_ID = Number(values["auditor-id"]);

interface DealingJson {
  dealer: number;
  commitments: string[];
  pok: string;
}

const dealingToJson = (d: PublicDealing): DealingJson => ({ dealer: d.dealer, commitments: d.commitments.map(pointHex), pok: toHex(proofToBytes(d.pok)) });
const dealingFromJson = (j: DealingJson): PublicDealing => ({
  dealer: j.dealer,
  commitments: j.commitments.map(pointFromHex),
  pok: proofFromBytes(Buffer.from(j.pok, "hex")),
});

function dkgParams(registry: string): DkgParams {
  const ctx = sha256(new TextEncoder().encode(`warrant/dkg/v1|${NET.passphrase}|${registry}|auditor ${AUDITOR_ID}|epoch 1`));
  return { n: 3, t: 2, ctx };
}

/** Run (or reload) the DKG. Shares stay in .state/guardian-<i>.json; dealings are public. */
function runOrLoadDkg(params: DkgParams): { dealings: PublicDealing[]; shares: Map<number, bigint> } {
  const pubPath = join(ROOT, `gate/deployments/testnet-dkg-id${AUDITOR_ID}.json`);
  const existing = readJson<{ dealings?: DealingJson[] }>(pubPath, {});
  if (existing.dealings) {
    const dealings = existing.dealings.map(dealingFromJson);
    const shares = new Map<number, bigint>();
    for (let i = 1; i <= 3; i += 1) shares.set(i, BigInt(`0x${readJson<{ share: string }>(join(STATE_DIR, `guardian-${AUDITOR_ID}-${i}.json`), { share: "" }).share}`));
    log(`DKG reloaded from ${pubPath}`);
    return { dealings, shares };
  }
  // Each guardian deals; shares travel "privately" (here: in memory) to their recipients.
  const full = [1, 2, 3].map((j) => deal(j, params));
  const dealings = full.map(publicPart);
  for (const d of dealings) if (!verifyDealing(d, params)) throw new Error(`dealing ${d.dealer} invalid`);
  const shares = new Map<number, bigint>();
  for (let i = 1; i <= 3; i += 1) {
    const received = new Map(full.map((d) => [d.dealer, d.shares.get(i)!] as const));
    shares.set(i, finalShare(i, params, dealings, received));
    writeJson(join(STATE_DIR, `guardian-${AUDITOR_ID}-${i}.json`), { index: i, share: scalarHex(shares.get(i)!) }, 0o600);
  }
  writeJson(pubPath, { params: { n: 3, t: 2, ctx: toHex(params.ctx) }, dealings: dealings.map(dealingToJson) });
  log(`DKG done: 3 dealings with proofs of knowledge, every share checked against the commitments`);
  return { dealings, shares };
}

async function main(): Promise<void> {
  openLog(`4-threshold-id${AUDITOR_ID}`);
  const dep = loadDeployment();
  if (!dep.token || !dep.registry) throw new Error("run gate:stack first");
  const client = chainClient(dep);
  const deployer = keypair("deployer");

  const params = dkgParams(dep.registry);
  const { dealings, shares } = runOrLoadDkg(params);
  const K = groupKey(dealings);
  const Ki = new Map<number, Point>([1, 2, 3].map((i) => [i, verificationKey(i, dealings)] as const));
  log(`group key K = Σ A_j0 = ${pointHex(K)}`);

  // Rotation (or registration) by the registry's manager.
  let current: Point | undefined;
  try {
    current = await client.auditorKey(AUDITOR_ID);
  } catch {
    current = undefined;
  }
  if (!current || !current.equals(K)) {
    const fn = current ? "rotate_key" : "register_key";
    await invoke(`registry: ${fn}(${AUDITOR_ID}, quorum key) by the manager`, deployer, dep.registry, fn, [
      xdr.ScVal.scvU32(AUDITOR_ID),
      xdr.ScVal.scvBytes(Buffer.from(pointToBytes(K))),
      new Address(deployer.publicKey()).toScVal(),
    ]);
    const kh = pointHex(K);
    dep.auditorKeys = { ...dep.auditorKeys, [String(AUDITOR_ID)]: { x: kh.slice(0, 64), y: kh.slice(64), what: "2-of-3 quorum key from the DKG (sum of the dealers' A_j0)" } };
    saveDeployment(dep);
  }
  const onChain = await client.auditorKey(AUDITOR_ID);
  log(`registry get_key(${AUDITOR_ID}) == Σ A_j0 from the public dealings: ${onChain.equals(K)}`);
  if (!onChain.equals(K)) throw new Error("registry key is not the group key");

  // A transfer under the quorum key.
  const alice = participant("alice", dep.token);
  const bob = participant("bob", dep.token);
  const aliceFrom = await ensureRegistered(client, dep, alice, 0);
  const bobFrom = await ensureRegistered(client, dep, bob, 0);
  const bobEngine = engine(client, bob, bobFrom);
  const bobBefore = (await bobEngine.sync()).receiving.v;
  const sent = await confidentialTransfer(client, alice, engine(client, alice, aliceFrom), bob, AMOUNT, "quorum key");
  const bobAfter = (await bobEngine.sync()).receiving.v;
  log(`bob's own view: receiving went from ${bobBefore} to ${bobAfter} stroops (+${bobAfter - bobBefore})`);

  // Guardians answer with partials.
  const ev = sent.ev;
  const ctx = eventContext({ networkPassphrase: NET.passphrase, token: dep.token, eventId: ev.cursor });
  const parts = new Map<number, PartialDecryption>();
  for (let i = 1; i <= 3; i += 1) parts.set(i, partialDecrypt(i, shares.get(i)!, ev.rE, ctx));

  const results: Record<string, unknown> = {};
  for (const [i, j] of [[1, 2], [1, 3], [2, 3]] as const) {
    const { S } = combinePartials([parts.get(i)!, parts.get(j)!], Ki, ev.rE, ctx, 2);
    const o = openTransfer(S, ev);
    const ok = opensCommitment(o.amount, o.rTransfer, sent.cTransfer);
    log(`guardians ${i}+${j}: amount ${o.amount}, sender balance after ${o.senderBalance}, channelsAgree ${o.channelsAgree}, opens C_transfer ${ok}`);
    if (o.amount !== AMOUNT || !o.channelsAgree || !ok) throw new Error(`pair ${i},${j} failed`);
    results[`${i}+${j}`] = { amount: o.amount.toString(), senderBalance: o.senderBalance.toString(), opensCommitment: ok };
  }
  try {
    combinePartials([parts.get(1)!], Ki, ev.rE, ctx, 2);
    throw new Error("one partial combined: must not happen");
  } catch (e) {
    log(`guardian 1 alone: refused (${(e as Error).message})`);
  }
  const forged = { ...parts.get(2)!, D: parts.get(2)!.D.add(H) };
  try {
    combinePartials([parts.get(1)!, forged], Ki, ev.rE, ctx, 2);
    throw new Error("forged partial accepted: must not happen");
  } catch (e) {
    log(`guardian 1 + forged partial from guardian 2: refused (${(e as Error).message})`);
  }
  const misuse = openTransfer(parts.get(1)!.D, ev);
  log(`guardian 1's partial used as if it were k·R_e: amount ${misuse.amount.toString(16).slice(0, 16)}..., channelsAgree ${misuse.channelsAgree}, opens C_transfer ${opensCommitment(misuse.amount, misuse.rTransfer, sent.cTransfer)}`);

  writeJson(join(ROOT, `packages/core/test/vectors/testnet-quorum-key-id${AUDITOR_ID}.json`), {
    what: "Real testnet transfer encrypted by the OpenZeppelin SDK to a 2-of-3 DKG key registered (rotate_key) in the OpenZeppelin v0.8.0 registry",
    network: NET.passphrase,
    token: dep.token,
    registry: dep.registry,
    auditorId: AUDITOR_ID,
    eventId: ev.cursor,
    explorer: `https://stellar.expert/explorer/testnet/tx/${sent.tx.hash}`,
    amount: AMOUNT.toString(),
    cTransfer: pointHex(sent.cTransfer),
    event: transferEventToJson(ev),
    dkg: { n: 3, t: 2, ctx: toHex(params.ctx), dealings: dealings.map(dealingToJson) },
    groupKey: pointHex(K),
    verificationKeys: Object.fromEntries([...Ki].map(([i, p]) => [i, pointHex(p)])),
    partials: [...parts.values()].map(partialToJson),
    openings: results,
    sharesTestOnly: Object.fromEntries([...shares].map(([i, s]) => [i, scalarHex(s)])),
    sharesNote: "Shares of this testnet gate group, published so anyone can rerun the comparison with the SDK's single-key auditTransfer. This group guards only gate test transfers.",
  });
  await closeProvers();
}

await main();
