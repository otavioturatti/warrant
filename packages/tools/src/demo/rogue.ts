/**
 * DEMO ONLY: the dishonest guardian of `npm run demo`, guardian 2 in the
 * warrant step (`--rogue` picks what it smuggles). It runs as its own
 * process with its own WARRANT_HOME, like the
 * honest guardians, and uses only its own share. Its bundle holds the honest
 * item for each event of the scope plus one smuggled item:
 *
 *   disguise   labelled with the first event of the scope, carrying the R_e
 *              of another transfer: a real partial of that other transfer,
 *              hidden under an in-scope label. Becomes WrongPoint on chain.
 *   label      labelled with the other transfer itself (outside the scope).
 *              Becomes OutOfScope on chain.
 *
 * The contract cannot see this at delivery (the bundle is sealed); it is
 * recorded as a violation, and the guardian suspended, when the trail is
 * published.
 */

import type { FoundTransfer, TransferLookup } from "@warrant/chain";
import {
  deliverPartial,
  deliveryCtx,
  deliveryProofToBytes,
  pointFromBytes,
  pointToBytes,
  type DeliveryItem,
  type Point,
  type ScopeItem,
} from "@warrant/core";

export type RogueMode = "disguise" | "label";

export const ROGUE_MODES: readonly RogueMode[] = ["disguise", "label"];

export interface RogueInput {
  mode: RogueMode;
  /** This guardian's index and share (its own, from its own folder). */
  index: number;
  share: bigint;
  /** The authority's Grumpkin key A. */
  authorityKey: Point;
  /** network id || contract strkey. */
  instanceBytes: Uint8Array;
  warrant: number;
  scope: readonly ScopeItem[];
  transfers: TransferLookup;
  /** The transfer outside the warrant whose partial is smuggled out. */
  smuggle: FoundTransfer;
}

function item(i: RogueInput, label: ScopeItem["event"], rE: Point, labelPoint: Uint8Array): DeliveryItem {
  const ctx = deliveryCtx(i.instanceBytes, i.warrant, label, labelPoint);
  const d = deliverPartial(i.index, i.share, rE, i.authorityKey, ctx);
  return { event: label, rE: labelPoint, u: pointToBytes(d.U), v: pointToBytes(d.V), proof: deliveryProofToBytes(d.proof) };
}

/** The honest items for every event of the scope, then the smuggled one. */
export async function rogueBundle(i: RogueInput): Promise<DeliveryItem[]> {
  if (i.scope.length === 0) throw new Error("empty scope");
  if (i.scope.length >= 8) throw new Error("no slot left for the smuggled item");
  const items: DeliveryItem[] = [];
  for (const it of i.scope) {
    const t = await i.transfers.transferAt(it.event);
    if (!t) throw new Error("a scope event is not on chain");
    items.push(item(i, it.event, t.transfer.rE, it.rE));
  }
  const smuggledPoint = pointToBytes(i.smuggle.transfer.rE);
  if (i.mode === "disguise") items.push(item(i, i.scope[0]!.event, pointFromBytes(smuggledPoint), smuggledPoint));
  else items.push(item(i, i.smuggle.event, i.smuggle.transfer.rE, smuggledPoint));
  return items;
}

/** The warrant as guardian 2 sees it while it waits. */
export interface WaitedWarrant {
  decision: "Pending" | "Approved" | "Rejected";
  delivered: number[];
  expiresAt: number;
}

/**
 * One look of guardian 2 at the warrant while it waits for the second
 * approval: "delivered" (nothing left), "approved" (deliver now) or "wait".
 * It stops with an error once the ledger clock passes expires_at (the
 * contract takes no vote and no delivery after it, so waiting on would only
 * hang the demo), on a rejection, and at the end of its own --wait.
 */
export function rogueWaitStep(id: number, w: WaitedWarrant, index: number, ledgerNow: number, timedOut: boolean): "delivered" | "approved" | "wait" {
  if (w.delivered.includes(index)) return "delivered";
  if (w.decision === "Rejected") throw new Error(`warrant ${id} was rejected (${w.decision})`);
  if (ledgerNow > w.expiresAt) {
    const at = new Date(w.expiresAt * 1000).toISOString().replace("T", " ").replace(/\.\d{3}Z$/, "");
    throw new Error(`warrant ${id} expired at ${at} UTC (ledger clock) before this guardian delivered: the contract takes no vote and no delivery after that, so this guardian stops here`);
  }
  if (w.decision === "Approved") return "approved";
  if (timedOut) throw new Error(`warrant ${id} was not approved within --wait (${w.decision})`);
  return "wait";
}
