/**
 * Transfer events of the confidential token, read back from the testnet RPC
 * with the confidential-token SDK's own parser. A scope item names an event by
 * (transaction hash, event index), where the index is the last component of
 * the SDK's event id `ledger-txhash-op-event` (the RPC event order).
 *
 * Limit: the RPC keeps about 7 days of transactions and events; older events
 * are reported as not found.
 */

import { Address, rpc, xdr } from "@stellar/stellar-sdk";
import { toHex, type EventRef } from "@warrant/core";
import { ChainClient, naturalEventId, pointFromBytes, resolveEventRef, type Point } from "@warrant/confidential-token-sdk";

import { TESTNET } from "./network.js";
import { rpcServer } from "./tx.js";
import type { FoundTransfer, TransferLookup } from "./types.js";

/**
 * The envelope the transaction's source signed: the envelope itself, or the inner transaction of a fee bump (a
 * sponsor paying the fee; the transfer and its proof do not depend on who pays it). Null for any other kind (a
 * legacy v0 envelope). Audit of Dec 18, F8: the RPC path here and the guardian's archive read envelopes with it.
 */
export function innerEnvelope(envelope: xdr.TransactionEnvelope): xdr.TransactionEnvelope | null {
  const kind = envelope.switch().value;
  if (kind === xdr.EnvelopeType.envelopeTypeTx().value) return envelope;
  if (kind === xdr.EnvelopeType.envelopeTypeTxFeeBump().value) return xdr.TransactionEnvelope.envelopeTypeTx(envelope.feeBump().tx().innerTx().v1());
  return null;
}

/**
 * The transfer payload as the token received it (fields named as in OpenZeppelin's TransferPayload), from a
 * plain or fee-bump envelope. With `token`, the call must be to that contract.
 */
export function transferPayloadOf(envelope: xdr.TransactionEnvelope, token?: string): Record<string, Uint8Array> {
  const signed = innerEnvelope(envelope);
  if (signed === null) throw new Error(`a ${envelope.switch().name} envelope carries no transfer read here (only a signed transaction, or one inside a fee bump)`);
  const op = signed.v1().tx().operations()[0]!;
  const call = op.body().invokeHostFunctionOp().hostFunction().invokeContract();
  if (token !== undefined) {
    const called = Address.fromScAddress(call.contractAddress()).toString();
    if (called !== token) throw new Error(`the transaction calls ${called}, not the token ${token}`);
  }
  const args = call.args();
  const data = args[args.length - 1]!;
  const outer = xdr.ScVal.fromXDR(Buffer.from(data.bytes()));
  const payload = outer.map()!.find((e) => e.key().sym().toString() === "payload")!.val();
  const out: Record<string, Uint8Array> = {};
  for (const e of payload.map()!) out[e.key().sym().toString()] = new Uint8Array(e.val().bytes());
  return out;
}

export function cTransferOf(envelope: xdr.TransactionEnvelope, token?: string): Point {
  const c = transferPayloadOf(envelope, token)["c_transfer"];
  if (!c) throw new Error("no c_transfer in the transfer payload");
  return pointFromBytes(c);
}

export class RpcTransferLookup implements TransferLookup {
  private readonly client: ChainClient;
  private readonly cache = new Map<string, FoundTransfer[]>();

  constructor(readonly token: string) {
    this.client = new ChainClient({ rpcUrl: TESTNET.rpcUrl, networkPassphrase: TESTNET.passphrase, contracts: { token, verifier: token, auditor: token } });
  }

  async transfersOf(txHash: Uint8Array): Promise<FoundTransfer[]> {
    const hex = toHex(txHash);
    const cached = this.cache.get(hex);
    if (cached) return cached;
    const server = rpcServer();
    const tx = await server.getTransaction(hex);
    if (tx.status !== rpc.Api.GetTransactionStatus.SUCCESS) return [];
    const ledger = tx.ledger;
    const raw = await server.getEvents({ filters: [{ type: "contract", contractIds: [this.token] }], startLedger: ledger, endLedger: ledger + 1, limit: 200 });
    const out: FoundTransfer[] = [];
    for (const e of raw.events) {
      if (e.txHash !== hex) continue;
      const [toid, order] = e.id.split("-");
      const opIndex = Number(BigInt(toid!) & 0xfffn);
      const eventIndex = Number(order ?? "0");
      const ev = await resolveEventRef(this.client, { ledger, id: naturalEventId({ ledger, txHash: hex, opIndex, eventIndex }), txHash: hex });
      if (ev?.type !== "transfer") continue;
      out.push({ event: { txHash: new Uint8Array(txHash), eventIndex }, ledger, transfer: ev, cTransfer: cTransferOf(tx.envelopeXdr, this.token) });
    }
    this.cache.set(hex, out);
    return out;
  }

  async transferAt(ref: EventRef): Promise<FoundTransfer | null> {
    const all = await this.transfersOf(ref.txHash);
    return all.find((t) => t.event.eventIndex === ref.eventIndex) ?? null;
  }
}
