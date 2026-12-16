/** JSON forms used by the test vectors and the gate logs (hex, no bigint). */

import type { TransferEvent } from "@warrant/confidential-token-sdk";

import { fromHex, pointFromHex, pointHex, scalarHex, toHex, bytesToBigInt } from "./group.js";
import { proofFromBytes, proofToBytes } from "./proofs.js";
import type { PartialDecryption } from "./threshold.js";

export interface TransferEventJson {
  ledger: number;
  txHash: string;
  from: string;
  to: string;
  rE: string;
  vTilde: string;
  sigma: string;
  bTilde: string;
  vAudR: string;
  rAudR: string;
  vAudS: string;
  bAudS: string;
  rAudS: string;
}

const FIELDS = ["vTilde", "sigma", "bTilde", "vAudR", "rAudR", "vAudS", "bAudS", "rAudS"] as const;

export function transferEventToJson(ev: TransferEvent): TransferEventJson {
  const out: Record<string, unknown> = { ledger: ev.ledger, txHash: ev.txHash, from: ev.from, to: ev.to, rE: pointHex(ev.rE) };
  for (const f of FIELDS) out[f] = scalarHex(ev[f]);
  return out as unknown as TransferEventJson;
}

export function transferEventFromJson(j: TransferEventJson): TransferEvent {
  const ev: Record<string, unknown> = {
    type: "transfer",
    ledger: j.ledger,
    txHash: j.txHash,
    cursor: "",
    from: j.from,
    to: j.to,
    rE: pointFromHex(j.rE),
  };
  for (const f of FIELDS) ev[f] = bytesToBigInt(fromHex(j[f]));
  return ev as unknown as TransferEvent;
}

export interface PartialJson {
  index: number;
  D: string;
  proof: string;
}

export function partialToJson(p: PartialDecryption): PartialJson {
  return { index: p.index, D: pointHex(p.D), proof: toHex(proofToBytes(p.proof)) };
}

export function partialFromJson(j: PartialJson): PartialDecryption {
  return { index: j.index, D: pointFromHex(j.D), proof: proofFromBytes(fromHex(j.proof)) };
}
