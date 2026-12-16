/**
 * Opening an event from the shared point S = k·R_e.
 *
 * This mirrors `src/auditor/decrypt.ts` of the OpenZeppelin confidential-token
 * SDK line by line, with one difference: the SDK starts from the whole secret
 * k and computes S itself (`ecdh(k, R_e)`); here S comes from combined partial
 * decryptions. The hash, domains and sponge lanes are the SDK's own exported
 * functions, and the differential tests check that the output is identical to
 * the SDK's `auditTransfer`.
 */

import {
  DOMAIN,
  commit,
  frMod,
  poseidonWithDomain,
  spongeSqueeze2,
  spongeSqueeze3,
  type AuditedRecipientChannel,
  type AuditedSenderChannel,
  type AuditedTransfer,
  type TransferEvent,
} from "@warrant/confidential-token-sdk";

import type { Point } from "./group.js";

/** s = Poseidon2(ECDH_SHARED_SECRET, S.x, S.y), the SDK's `ecdh` from the point. */
export function sharedSecretFromPoint(S: Point): bigint {
  if (S.is0()) throw new Error("shared point is the identity (degenerate key)");
  const { x, y } = S.toAffine();
  return poseidonWithDomain(DOMAIN.ECDH_SHARED_SECRET, [x, y]);
}

/** Sender-auditor channel: amount, sender's balance after the transfer, sender's new blinding. */
export function openSenderChannel(
  S: Point,
  ev: Pick<TransferEvent, "sigma" | "vAudS" | "bAudS" | "rAudS">,
): AuditedSenderChannel {
  const s = sharedSecretFromPoint(S);
  const [mV, mB, mR] = spongeSqueeze3(DOMAIN.AUDITOR_SENDER, s, ev.sigma);
  return {
    amount: frMod(ev.vAudS - mV),
    senderBalance: frMod(ev.bAudS - mB),
    senderBlinding: frMod(ev.rAudS - mR),
  };
}

/** Recipient-auditor channel: amount and the C_transfer blinding. */
export function openRecipientChannel(
  S: Point,
  ev: Pick<TransferEvent, "sigma" | "vAudR" | "rAudR">,
): AuditedRecipientChannel {
  const s = sharedSecretFromPoint(S);
  const [mV, mR] = spongeSqueeze2(DOMAIN.AUDITOR_RECIPIENT, s, ev.sigma);
  return { amount: frMod(ev.vAudR - mV), rTransfer: frMod(ev.rAudR - mR) };
}

/** Both channels under one key (both parties bound to the same auditor id): same shape as the SDK's `auditTransfer`. */
export function openTransfer(S: Point, ev: TransferEvent): AuditedTransfer {
  const snd = openSenderChannel(S, ev);
  const rcp = openRecipientChannel(S, ev);
  return {
    amount: snd.amount,
    senderBalance: snd.senderBalance,
    senderBlinding: snd.senderBlinding,
    rTransfer: rcp.rTransfer,
    channelsAgree: snd.amount === rcp.amount,
  };
}

/** amount·G + rTransfer·H == C_transfer: the opening matches the commitment the verifier accepted on chain. */
export function opensCommitment(amount: bigint, rTransfer: bigint, cTransfer: Point): boolean {
  return commit(amount, rTransfer).equals(cTransfer);
}
