/**
 * The evidence package an authority keeps after opening a transfer
 * (desenho 3.3): the transaction and event, the amount and r_transfer (a
 * full opening of C_transfer), the warrant, and the commitments of the
 * deliveries it combined. No S, no balance unless asked. `npm run verify --
 * --evidence <file>` checks it against the chain.
 */

import { readFileSync } from "node:fs";

import type { EventRef } from "@warrant/chain";

import type { Evidence } from "./checks.js";
import { eventRefJson } from "./snapshot.js";

export interface OpenedLike {
  event: EventRef;
  amount: bigint;
  rTransfer: bigint;
  senderBalance?: bigint;
  senderBlinding?: bigint;
  used: number[];
}

export function evidenceFromOpening(contract: string, warrant: number, o: OpenedLike, bundleHashes: Record<string, string>, withBalance = false): Evidence {
  return {
    kind: "warrant-evidence",
    version: 1,
    network: "testnet",
    contract,
    warrant,
    event: eventRefJson(o.event),
    amount: o.amount.toString(),
    rTransfer: o.rTransfer.toString(),
    ...(withBalance && o.senderBalance !== undefined && o.senderBlinding !== undefined ? { senderBalance: o.senderBalance.toString(), senderBlinding: o.senderBlinding.toString() } : {}),
    guardians: [...o.used],
    bundleHashes,
    createdAt: new Date().toISOString(),
  };
}

export function readEvidence(path: string): Evidence {
  const e = JSON.parse(readFileSync(path, "utf8")) as Evidence;
  if (e.kind !== "warrant-evidence") throw new Error(`${path}: not a Warrant evidence file`);
  return e;
}
