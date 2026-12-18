/**
 * The on-chain check of published delivery proofs. Every proof is first
 * checked here, off chain (free); only the items whose proof does not verify
 * are sent to challenge_item, which checks them again on chain (about 246M
 * instructions each), records a BadProof violation and suspends the guardian.
 */

import type { Keypair } from "@stellar/stellar-sdk";
import { TESTNET, warrantVerification, type EventRef, type TxResult, type WarrantApi } from "@warrant/chain";
import { deliveryCtx, deliveryProofFromBytes, instanceCtx, networkId, pointFromBytes, verifyDelivery } from "@warrant/core";

export interface CheckedItem {
  guardian: number;
  slot: number;
  event: EventRef;
  valid: boolean;
}

/** Every item of every published bundle of warrant `id`, with whether its delivery proof verifies. */
export async function checkPublishedProofs(chain: WarrantApi, id: number): Promise<CheckedItem[]> {
  const w = await chain.warrant(id);
  if (!w) throw new Error(`warrant ${id} does not exist`);
  const verification = await warrantVerification(chain, w);
  const auth = await chain.authority(w.authority);
  if (!verification || !auth) throw new Error(`warrant ${id}: the instance has no group key or the authority is not registered`);
  const instance = instanceCtx(networkId(TESTNET.passphrase), chain.contractId);
  const out: CheckedItem[] = [];
  for (const g of [...w.published].sort()) {
    const items = (await chain.published(id, g)) ?? [];
    items.forEach((it, slot) => {
      let valid: boolean;
      try {
        const del = { index: g, U: pointFromBytes(it.u), V: pointFromBytes(it.v), proof: deliveryProofFromBytes(it.proof) };
        valid = verifyDelivery(del, pointFromBytes(verification[g - 1]!), pointFromBytes(it.rE), pointFromBytes(auth.key), deliveryCtx(instance, id, it.event, it.rE));
      } catch {
        valid = false;
      }
      out.push({ guardian: g, slot, event: it.event, valid });
    });
  }
  return out;
}

export interface ChallengeSent {
  guardian: number;
  slot: number;
  valid: boolean;
  tx: TxResult;
}

/** Sends challenge_item for every published item whose proof does not verify off chain and is not yet a BadProof violation. */
export async function challengeInvalid(chain: WarrantApi, signer: Keypair, id: number): Promise<ChallengeSent[]> {
  const recorded = (await chain.violations(id)).filter((v) => v.kind === "BadProof");
  const out: ChallengeSent[] = [];
  for (const c of await checkPublishedProofs(chain, id)) {
    if (c.valid || recorded.some((v) => v.guardian === c.guardian && v.slot === c.slot)) continue;
    const tx = await chain.challengeItem(signer, id, c.guardian, c.slot);
    out.push({ guardian: c.guardian, slot: c.slot, valid: tx.valid, tx });
  }
  return out;
}
