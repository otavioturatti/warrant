/**
 * The authority's side: open what the guardians delivered for a warrant that
 * names records. Each delivered item is checked against the sealed scope,
 * the guardian's verification key K_i and the authority's key A
 * (verifyDelivery), decrypted to D_i = k_i*R, and two of them combine to the
 * record's opening point S = k*R (records.ts). Reading the bundles reuses
 * the authority command's `deliveredItems` (packages/cli), which also reads
 * them after publication.
 */

import { TESTNET, type WarrantApi } from "@warrant/chain";
import {
  decodeScope,
  deliveryCtx,
  deliveryProofFromBytes,
  instanceCtx,
  networkId,
  openDelivery,
  openEnvelope,
  pointFromBytes,
  scopeEnvelopeInfo,
  scopeHash,
  toHex,
  verifyDelivery,
  type Point,
} from "@warrant/core";

import { UnreadableBundleError, deliveredItems, type AuthorityIdentity } from "../../../packages/cli/src/authority-core.js";
import { RecordSealedError, combinePartialPoints, openRecord, type SealedRegister } from "./records.js";

const same = (a: Uint8Array, b: Uint8Array) => toHex(a) === toHex(b);

export interface OpenedRecord {
  index: number;
  /** The record's bytes (records are padded; see beneficiary.ts). */
  payload: Uint8Array;
  /** The record's opening point S = k*R: it opens this record and no other. */
  S: Point;
  /** The guardians whose partials were combined. */
  used: number[];
}

export interface RecordOpening {
  id: number;
  /** `unreadable`: the bundle does not open or does not match its commitment on chain. */
  deliveries: { guardian: number; items: number; proofsOk: boolean; unreadable?: boolean }[];
  opened: OpenedRecord[];
}

/** Opens every record a warrant names. Throws NotEnoughPartialsError while fewer than two guardians delivered valid partials. */
export async function openRecordWarrant(chain: WarrantApi, auth: AuthorityIdentity, id: number, register: SealedRegister): Promise<RecordOpening> {
  const w = await chain.warrant(id);
  if (!w) throw new Error(`warrant ${id} does not exist`);
  if (w.authority !== auth.address) throw new Error(`warrant ${id} belongs to another authority (${w.authority})`);
  const gk = await chain.groupKey();
  if (!gk) throw new Error("the instance has no group key");
  if (!same(gk.key, register.K)) throw new Error("the register is sealed to another key than this instance's group key");
  const instance = instanceCtx(networkId(TESTNET.passphrase), chain.contractId);
  const scope = decodeScope(openEnvelope(auth.box, 3, await chain.envelope(id), scopeEnvelopeInfo(instance, w.authority, w.legalBasisHash, w.scopeHash)));
  if (!same(scopeHash(scope.items, scope.salt), w.scopeHash)) throw new Error("the sealed scope does not match scope_hash");

  const keyOf = (e: { txHash: Uint8Array; eventIndex: number }) => `${toHex(e.txHash)}#${e.eventIndex}`;
  const partials = new Map<string, Map<number, Point>>();
  const deliveries: RecordOpening["deliveries"] = [];
  for (const g of [...w.delivered].sort((a, b) => a - b)) {
    let items;
    try {
      items = await deliveredItems(chain, auth, id, g);
    } catch (err) {
      if (!(err instanceof UnreadableBundleError)) throw err;
      deliveries.push({ guardian: g, items: 0, proofsOk: false, unreadable: true });
      continue;
    }
    if (!items) continue;
    const Ki = pointFromBytes(gk.verification[g - 1]!);
    let all = true;
    for (const it of items) {
      const inScope = scope.items.find((s) => same(s.event.txHash, it.event.txHash) && s.event.eventIndex === it.event.eventIndex);
      const del = { index: g, U: pointFromBytes(it.u), V: pointFromBytes(it.v), proof: deliveryProofFromBytes(it.proof) };
      if (inScope === undefined || !same(inScope.rE, it.rE) || !verifyDelivery(del, Ki, pointFromBytes(inScope.rE), auth.A, deliveryCtx(instance, id, it.event, it.rE))) {
        all = false;
        continue;
      }
      const m = partials.get(keyOf(it.event)) ?? new Map<number, Point>();
      m.set(g, openDelivery(auth.a, del));
      partials.set(keyOf(it.event), m);
    }
    deliveries.push({ guardian: g, items: items.length, proofsOk: all });
  }

  const opened: OpenedRecord[] = [];
  for (const it of scope.items) {
    const index = it.event.eventIndex;
    const rec = register.records[index];
    if (!rec || !same(rec.R, it.rE)) throw new Error(`the scope names a point that is not the R of record ${index} of this register`);
    const { S, used } = combinePartialPoints(partials.get(keyOf(it.event)) ?? new Map());
    opened.push({ index, payload: openRecord(S, register, index), S, used });
  }
  return { id, deliveries, opened };
}

/** The records other than `except` that the point S does not open: with S from a warrant for one record, all the others. */
export function stillSealed(S: Point, register: SealedRegister, except: number): number[] {
  const out: number[] = [];
  for (const rec of register.records) {
    if (rec.index === except) continue;
    try {
      openRecord(S, register, rec.index);
    } catch (err) {
      if (err instanceof RecordSealedError) out.push(rec.index);
      else throw err;
    }
  }
  return out;
}
