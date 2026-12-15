/**
 * Gate item 6: mixed mode on one token. Two auditor ids in the same
 * OpenZeppelin v0.8.0 registry:
 *   - id 0: the 2-of-3 quorum key (retail accounts: Alice, Bob), from gate:threshold;
 *   - id 1: a single compliance key (an institutional account: Carol).
 * Carol (id 1) pays Bob (id 0). The SDK encrypts the sender channel to id 1's
 * key and the recipient channel to id 0's key, with the same R_e. The
 * compliance key alone opens Carol's side (amount, her balance); only the
 * quorum opens Bob's side (amount, C_transfer blinding). Both give the same
 * amount, and the quorum's opening matches C_transfer on chain.
 */

import { join } from "node:path";

import { Address, xdr } from "@stellar/stellar-sdk";
import { H, auditTransferSenderChannel, pointToBytes, scalarMul } from "stellar-confidential-token-sdk";
import {
  combinePartials,
  eventContext,
  openRecipientChannel,
  openSenderChannel,
  opensCommitment,
  partialDecrypt,
  partialToJson,
  pointFromHex,
  pointHex,
  scalarHex,
  secureScalar,
  transferEventToJson,
  verificationKey,
  type Point,
} from "@warrant/core";

import { chainClient, closeProvers, confidentialTransfer, engine, ensureRegistered, participant } from "./confidential.js";
import { loadDeployment, saveDeployment } from "./deployment.js";
import { NET, ROOT, STATE_DIR, invoke, keypair, log, openLog, readJson, secret, writeJson } from "./net.js";

const AMOUNT = 99_000_000n;

async function main(): Promise<void> {
  openLog("6-mixed-mode");
  const dep = loadDeployment();
  if (!dep.token || !dep.registry) throw new Error("run gate:stack and gate:threshold first");
  const client = chainClient(dep);
  const deployer = keypair("deployer");

  // id 1: a single compliance key.
  const k1 = BigInt(`0x${secret("auditor.compliance1", () => scalarHex(secureScalar()))}`);
  const K1 = scalarMul(k1, H);
  let has1 = false;
  try {
    has1 = (await client.auditorKey(1)).equals(K1);
  } catch {
    has1 = false;
  }
  if (!has1) {
    await invoke("registry: register_key(1, single compliance key)", deployer, dep.registry, "register_key", [
      xdr.ScVal.scvU32(1),
      xdr.ScVal.scvBytes(Buffer.from(pointToBytes(K1))),
      new Address(deployer.publicKey()).toScVal(),
    ]);
    const kh = pointHex(K1);
    dep.auditorKeys = { ...dep.auditorKeys, "1": { x: kh.slice(0, 64), y: kh.slice(64), what: "single compliance key for institutional accounts" } };
    saveDeployment(dep);
  }
  const K0 = await client.auditorKey(0);
  log(`registry: id 0 key ${pointHex(K0).slice(0, 16)}... (quorum), id 1 key ${pointHex(K1).slice(0, 16)}... (compliance)`);

  const carol = participant("carol", dep.token);
  const bob = participant("bob", dep.token);
  const carolFrom = await ensureRegistered(client, dep, carol, 1);
  await ensureRegistered(client, dep, bob, 0);
  for (const p of [carol, bob]) {
    const a = await client.confidentialBalance(p.address);
    log(`on chain: confidential_balance(${p.label}).auditor_id = ${a?.auditorId}`);
  }

  const sent = await confidentialTransfer(client, carol, engine(client, carol, carolFrom), bob, AMOUNT, "mixed: institutional sender, retail recipient");
  const ev = sent.ev;

  // Carol's side: the compliance key alone, with the SDK.
  const snd = auditTransferSenderChannel(k1, ev);
  log(`compliance key (id 1) opens the sender channel: amount ${snd.amount}, carol's balance after ${snd.senderBalance}`);

  // Bob's side: only the quorum.
  const dkg = readJson<{ dealings: { dealer: number; commitments: string[]; pok: string }[] }>(join(ROOT, "gate/deployments/testnet-dkg-id0.json"), { dealings: [] });
  const dealings = dkg.dealings.map((d) => ({ dealer: d.dealer, commitments: d.commitments.map(pointFromHex), pok: { c: 0n, z: 0n } }));
  const Ki = new Map<number, Point>([1, 2, 3].map((i) => [i, verificationKey(i, dealings)] as const));
  const ctx = eventContext({ networkPassphrase: NET.passphrase, token: dep.token, eventId: ev.cursor });
  const shares = [1, 2, 3].map((i) => BigInt(`0x${readJson<{ share: string }>(join(STATE_DIR, `guardian-0-${i}.json`), { share: "" }).share}`));
  const parts = [2, 3].map((i) => partialDecrypt(i, shares[i - 1]!, ev.rE, ctx));
  const { S } = combinePartials(parts, Ki, ev.rE, ctx, 2);
  const rcp = openRecipientChannel(S, ev);
  const ok = opensCommitment(rcp.amount, rcp.rTransfer, sent.cTransfer);
  log(`quorum (guardians 2+3) opens the recipient channel: amount ${rcp.amount}, opens C_transfer ${ok}`);
  const crossQ = openSenderChannel(S, ev).amount === AMOUNT;
  const crossC = auditTransferSenderChannel(k1, { ...ev }).amount === AMOUNT && openRecipientChannel(scalarMul(k1, ev.rE), ev).amount === AMOUNT;
  log(`quorum point on the sender channel gives the amount: ${crossQ}; compliance key on the recipient channel gives the amount: ${crossC}`);
  if (snd.amount !== AMOUNT || rcp.amount !== AMOUNT || !ok || crossQ || crossC) throw new Error("mixed-mode check failed");

  writeJson(join(ROOT, "packages/core/test/vectors/testnet-mixed.json"), {
    what: "Real testnet transfer from an account on auditor id 1 (single compliance key) to an account on auditor id 0 (2-of-3 quorum key)",
    network: NET.passphrase,
    token: dep.token,
    eventId: ev.cursor,
    explorer: `https://stellar.expert/explorer/testnet/tx/${sent.tx.hash}`,
    amount: AMOUNT.toString(),
    cTransfer: pointHex(sent.cTransfer),
    event: transferEventToJson(ev),
    senderAuditorId: 1,
    recipientAuditorId: 0,
    complianceKeySecret: scalarHex(k1),
    complianceKeyNote: "Testnet-only compliance key of the gate stack (auditor id 1), published as a test vector.",
    quorumPartials: parts.map(partialToJson),
  });
  await closeProvers();
}

await main();
