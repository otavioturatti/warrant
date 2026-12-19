/**
 * The register's anchor on chain, and how a scope item names a record.
 *
 * The organization sends one classic transaction from its own account with a
 * manage_data operation: name `warrant-register:<first 16 hex digits of the
 * register id>`, value the register digest (records.ts). A warrant's scope
 * item then names record i of that register exactly as it would name a
 * transfer event:
 *
 *   event = (tx_hash = the anchor transaction, event_index = i),  r_e = R_i
 *
 * The Warrant contract treats both fields as opaque: it never reads the
 * register, as it never reads the token. The guardians check, before they
 * approve or deliver, that the anchor exists, was written by the
 * organization, holds the digest of the register they were shown, that r_e
 * is the R of record i, and that record i may be opened: its R is a usable
 * point other than H and K, repeats no other record's R, and carries a valid
 * proof that the organization knew its r when it sealed it (`checkRecordItem`,
 * with `recordProblem` of records.ts).
 */

import { FeeBumpTransaction, Operation, TransactionBuilder, type rpc, type xdr } from "@stellar/stellar-sdk";
import { TESTNET, rpcServer } from "@warrant/chain";
import { toHex, type ScopeItem } from "@warrant/core";

import { recordProblem, registerDigest, type SealedRegister } from "./records.js";

/** One manage_data operation of a transaction: who wrote which name and value. */
export interface DataEntry {
  source: string;
  name: string;
  value: Uint8Array;
}

/** Reads the manage_data operations of a transaction. */
export interface AnchorLookup {
  /** null when the transaction is not found, failed, or is older than the RPC keeps. */
  dataEntriesOf(txHash: Uint8Array): Promise<DataEntry[] | null>;
}

/** What a guardian is shown: the sealed register, the organization that keeps it, and where to read anchors. */
export interface RegisterView {
  register: SealedRegister;
  /** The organization's account (G...), the only one whose anchor counts. */
  organization: string;
  anchors: AnchorLookup;
}

const same = (a: Uint8Array, b: Uint8Array) => toHex(a) === toHex(b);

export const anchorName = (registerId: Uint8Array): string => `warrant-register:${toHex(registerId).slice(0, 16)}`;

/** The manage_data operation the organization signs to anchor the register. */
export function anchorOperation(register: SealedRegister): xdr.Operation {
  return Operation.manageData({ name: anchorName(register.id), value: Buffer.from(registerDigest(register)) });
}

/** The scope item that names record `index` of a register anchored in transaction `anchorTx`. */
export function scopeItemFor(register: SealedRegister, anchorTx: Uint8Array, index: number): ScopeItem {
  const rec = register.records[index];
  if (!rec || rec.index !== index) throw new Error(`the register has no record ${index}`);
  return { event: { txHash: anchorTx, eventIndex: index }, rE: rec.R };
}

/** A guardian's check of one scope item against the register it was shown and the anchor on chain. */
export async function checkRecordItem(view: RegisterView, item: ScopeItem): Promise<{ ok: boolean; en: string }> {
  const index = item.event.eventIndex;
  const label = `record ${index} of anchor ${toHex(item.event.txHash).slice(0, 12)}...`;
  const entries = await view.anchors.dataEntriesOf(item.event.txHash);
  if (entries === null) return { ok: false, en: `${label}: transaction not found on chain (or failed, or older than the RPC window)` };
  const name = anchorName(view.register.id);
  const entry = entries.find((e) => e.name === name && e.source === view.organization);
  if (!entry) return { ok: false, en: `${label}: the transaction holds no anchor of this register written by the organization ${view.organization.slice(0, 6)}...` };
  if (!same(entry.value, registerDigest(view.register))) return { ok: false, en: `${label}: the register shown does not match the digest anchored on chain` };
  const rec = view.register.records[index];
  if (!rec || rec.index !== index) return { ok: false, en: `${label}: the register has no record ${index}` };
  if (!same(rec.R, item.rE)) return { ok: false, en: `${label}: the point in the scope differs from the record's R` };
  const problem = recordProblem(view.register, index);
  if (problem) return { ok: false, en: `${label}: ${problem}` };
  return { ok: true, en: `${label}: the point in the scope is the record's R, in the register whose digest the organization anchored on chain; the R is unique and the organization proved it knew its r` };
}

/** Anchors read from the testnet RPC (which keeps transactions for a limited window). */
export class RpcAnchors implements AnchorLookup {
  constructor(private readonly server: Pick<rpc.Server, "getTransaction"> = rpcServer()) {}

  async dataEntriesOf(txHash: Uint8Array): Promise<DataEntry[] | null> {
    const r = await this.server.getTransaction(toHex(txHash));
    if (r.status !== "SUCCESS") return null;
    const outer = TransactionBuilder.fromXDR(r.envelopeXdr, TESTNET.passphrase);
    const tx = outer instanceof FeeBumpTransaction ? outer.innerTransaction : outer;
    return tx.operations
      .filter((op): op is Operation.ManageData => op.type === "manageData")
      .map((op) => ({ source: op.source ?? tx.source, name: op.name, value: new Uint8Array(op.value ?? Buffer.alloc(0)) }));
  }
}
