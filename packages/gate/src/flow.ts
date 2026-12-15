/**
 * Gate item 2: the confidential-token SDK flow in Node on the stack from
 * item 1. Alice and Bob register under auditor id 0 (one compliance key, as on
 * mainnet today), Alice deposits and merges, then sends Bob a confidential
 * transfer. The single compliance key opens it with the SDK's own
 * `auditTransfer`, and the opening is checked against C_transfer from the
 * transaction. The event is saved as a test vector.
 *
 *   npm run gate:flow -- [--transfer <stroops>]
 */

import { join } from "node:path";
import { parseArgs } from "node:util";

import { H, auditTransfer, scalarMul } from "stellar-confidential-token-sdk";
import { opensCommitment, pointHex, scalarHex, transferEventToJson } from "@warrant/core";

import { chainClient, closeProvers, confidentialTransfer, engine, ensureRegistered, participant } from "./confidential.js";
import { loadDeployment } from "./deployment.js";
import { NET, ROOT, log, openLog, secret, writeJson } from "./net.js";

const { values } = parseArgs({ options: { transfer: { type: "string", default: "250000000" } } });
const AMOUNT = BigInt(values.transfer!);

async function main(): Promise<void> {
  openLog("2-sdk-flow");
  const dep = loadDeployment();
  if (!dep.token) throw new Error("run gate:stack first");
  const client = chainClient(dep);
  const alice = participant("alice", dep.token);
  const bob = participant("bob", dep.token);
  const aliceFrom = await ensureRegistered(client, dep, alice, 0);
  const bobFrom = await ensureRegistered(client, dep, bob, 0);

  const k0 = BigInt(`0x${secret("auditor.compliance0", () => { throw new Error("no compliance key"); })}`);
  const kAud = await client.auditorKey(0);
  if (!scalarMul(k0, H).equals(kAud)) throw new Error("auditor id 0 no longer holds the single compliance key (already rotated)");

  const sent = await confidentialTransfer(client, alice, engine(client, alice, aliceFrom), bob, AMOUNT, "single compliance key");
  const bobState = await engine(client, bob, bobFrom).sync();
  log(`bob's own view (his viewing key): receiving ${bobState.receiving.v} stroops`);

  const a = auditTransfer(k0, sent.ev);
  const ok = opensCommitment(a.amount, a.rTransfer, sent.cTransfer);
  log(`SDK auditTransfer with the single key: amount ${a.amount}, sender balance after ${a.senderBalance}, channelsAgree ${a.channelsAgree}, opens C_transfer ${ok}`);
  if (a.amount !== AMOUNT || !a.channelsAgree || !ok) throw new Error("single-key opening failed");

  writeJson(join(ROOT, "packages/core/test/vectors/testnet-single-key.json"), {
    what: "Real testnet transfer under a single auditor key (auditor id 0 before rotation); OpenZeppelin v0.8.0 wasm fetched from mainnet",
    network: NET.passphrase,
    token: dep.token,
    eventId: sent.ev.cursor,
    explorer: `https://stellar.expert/explorer/testnet/tx/${sent.tx.hash}`,
    amount: AMOUNT.toString(),
    cTransfer: pointHex(sent.cTransfer),
    event: transferEventToJson(sent.ev),
    singleKeySecret: scalarHex(k0),
    singleKeyNote: "Testnet-only compliance key of the gate stack, published as a test vector after auditor id 0 was rotated to the quorum key.",
    proofMs: sent.proofMs,
  });
  await closeProvers();
}

await main();
