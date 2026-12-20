/**
 * A guardian's side of a warrant that names records of a sealed register.
 *
 * The review is the guardian command's own (`reviewWarrant` in
 * packages/guardian: the sealed scope, the authority and its name, the legal
 * basis, the dates, the share) with one change: its transfer check is
 * replaced by a check of each item against the register and its anchor
 * (anchor.ts). Approval and delivery are the same contract calls; the
 * delivery is the same encrypted partial k_i*R with its proof
 * (deliverPartial in packages/core), sealed and committed as in the guardian
 * command.
 */

import type { DeployedInstance, InstanceGuardian, TransferLookup, TxResult, Warrant } from "@warrant/chain";
import {
  H,
  be32,
  bundleHash,
  concat,
  deliverPartial,
  deliveryCtx,
  deliveryProofToBytes,
  encodeBundle,
  mul,
  pointFromBytes,
  pointToBytes,
  sealEnvelope,
  verifyDelivery,
  type DeliveryItem,
  type ScopeItem,
} from "@warrant/core";

import { fileGuardianKeys, reviewWarrant, type GuardianContext } from "../../../packages/guardian/src/guardian.js";
import { loadShare } from "../../../packages/guardian/src/secrets.js";
import { checkRecordItem, type RegisterView } from "./anchor.js";

export type { RegisterView } from "./anchor.js";

/** A register instance has no token: no transfer is ever looked up. */
export const NO_TRANSFERS: TransferLookup = { transferAt: async () => null, transfersOf: async () => [] };

const utf8 = (s: string) => new TextEncoder().encode(s);

/**
 * The instance as the guardian code reads it. `token` stays empty: the
 * guardian code reads it only to look up transfers (in npm run guardian),
 * which a record review never does.
 */
export function registerInstance(o: { contract: string; registry: string; guardians: InstanceGuardian[] }): DeployedInstance {
  return {
    deployed: true,
    source: "examples/sealed-records",
    contract: o.contract,
    registry: o.registry,
    auditorId: 0,
    token: "",
    guardians: o.guardians,
    labels: {},
    documents: {},
    sealedDocuments: {},
    publishedDocuments: {},
    file: { network: "testnet", contract: o.contract, registry: o.registry, auditorId: 0, guardians: o.guardians },
  };
}

export interface RecordCheck {
  /** The guardian command's check id, or "record" for the register check. */
  what: string;
  ok: boolean;
  en: string;
}

export interface RecordReview {
  id: number;
  warrant: Warrant;
  items: ScopeItem[] | null;
  checks: RecordCheck[];
  allOk: boolean;
}

export async function reviewRecordWarrant(ctx: GuardianContext, id: number, view: RegisterView): Promise<RecordReview> {
  const base = await reviewWarrant({ ...ctx, transfers: NO_TRANSFERS }, id);
  const checks: RecordCheck[] = base.checks.filter((c) => c.id !== "event").map((c) => ({ what: c.id, ok: c.ok, en: c.en }));
  if (base.items && base.items.length === 0) checks.push({ what: "record", ok: false, en: "the scope names no record" });
  for (const it of base.items ?? []) checks.push({ what: "record", ...(await checkRecordItem(view, it)) });
  return { id, warrant: base.warrant, items: base.items, checks, allOk: checks.every((c) => c.ok) };
}

async function reviewed(ctx: GuardianContext, id: number, view: RegisterView): Promise<RecordReview & { items: ScopeItem[] }> {
  const rv = await reviewRecordWarrant(ctx, id, view);
  const failed = rv.checks.filter((c) => !c.ok);
  if (failed.length > 0 || rv.items === null) throw new Error(`refusing warrant ${id}: ${failed.map((c) => c.en).join("; ")}`);
  return { ...rv, items: rv.items };
}

/** Approves after a clean review, endorsing a new authority first when this guardian has not yet. */
export async function approveRecordWarrant(ctx: GuardianContext, id: number, view: RegisterView): Promise<{ what: string; tx: TxResult }[]> {
  const rv = await reviewed(ctx, id, view);
  const w = rv.warrant;
  if (w.approvals.includes(ctx.index)) return [];
  if (w.decision !== "Pending") throw new Error(`warrant ${id} is already decided (${w.decision})`);
  const out: { what: string; tx: TxResult }[] = [];
  const auth = await ctx.chain.authority(w.authority);
  if (auth && auth.state === "Pending" && !auth.approvals.includes(ctx.index)) out.push({ what: "approve_authority", tx: await ctx.chain.approveAuthority(ctx.identity.keypair, w.authority) });
  out.push({ what: "approve", tx: await ctx.chain.approve(ctx.identity.keypair, id) });
  return out;
}

/** The encrypted partial k_i*R of every record in the scope, sealed to the authority and the guardians, committed on chain. */
export async function deliverRecordWarrant(ctx: GuardianContext, id: number, view: RegisterView): Promise<TxResult> {
  const rv = await reviewed(ctx, id, view);
  const w = rv.warrant;
  if (w.decision !== "Approved") throw new Error(`warrant ${id} is not approved (decision ${w.decision})`);
  if (!w.approvals.includes(ctx.index)) throw new Error(`guardian ${ctx.index} did not approve warrant ${id}; only approvers deliver`);
  if (w.delivered.includes(ctx.index)) throw new Error(`guardian ${ctx.index} already delivered for warrant ${id}`);
  const share = loadShare(ctx.home, ctx.chain.contractId);
  if (!share || share.epoch !== w.epoch) throw new Error(`guardian ${ctx.index} has no share for key epoch ${w.epoch}`);
  const auth = await ctx.chain.authority(w.authority);
  if (!auth) throw new Error(`the authority of warrant ${id} is not registered`);
  const A = pointFromBytes(auth.key);
  const Ki = mul(share.share, H);
  const items: DeliveryItem[] = rv.items.map((it) => {
    // The review checked that it.rE is the R of the record this item names.
    const R = pointFromBytes(it.rE);
    const dctx = deliveryCtx(ctx.instanceBytes, id, it.event, it.rE);
    const d = deliverPartial(ctx.index, share.share, R, A, dctx);
    if (!verifyDelivery(d, Ki, R, A, dctx)) throw new Error("internal error: a delivery proof did not verify");
    return { event: it.event, rE: it.rE, u: pointToBytes(d.U), v: pointToBytes(d.V), proof: deliveryProofToBytes(d.proof) };
  });
  const info = concat(utf8("WARRANT_BUNDLE_ENVELOPE_V1"), ctx.instanceBytes, be32(id), be32(ctx.index));
  // To the instance file's guardian keys, as the guardian command does: not to keys the RPC alone shows.
  const keys = fileGuardianKeys(ctx);
  const envelope = sealEnvelope([auth.x25519, ...ctx.guardians.map((g) => keys.get(g.index)!)], encodeBundle(items), info);
  return ctx.chain.deliver(ctx.identity.keypair, id, bundleHash(id, ctx.index, items), envelope);
}
