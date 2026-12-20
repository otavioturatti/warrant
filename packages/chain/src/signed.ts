/**
 * A contract call read back from its transaction envelope, taken only as its
 * signer signed it (verification of Dec 20, K2 residue). The RPC is not
 * authenticated: what it reports of a contract's state, or of who called what,
 * it can make up. A signature it cannot: the transaction hash covers the
 * network passphrase, the source, the contract, the method and the arguments,
 * and only the holder of the source's key signs it. The guardian answers a DKG
 * complaint only when the accuser signed the call that filed it.
 */

import { Address, FeeBumpTransaction, Keypair, StrKey, Transaction, TransactionBuilder, xdr } from "@stellar/stellar-sdk";

export interface SignedCallQuery {
  /** The network the signature must be for (TESTNET.passphrase). */
  passphrase: string;
  /** The contract the call must be to (C...). */
  contract: string;
  /** The method the call must be. */
  method: string;
  /** The account (G...) that must be the source of the transaction and have signed it. */
  signer: string;
}

/**
 * The arguments of the one contract call in `envelope` (base64 XDR), when the
 * transaction's source is `signer`, `signer` signed it for `passphrase`, and
 * the call is `method` on `contract`. A fee bump counts by its inner
 * transaction: the sponsor signs only the fee. Throws, saying what differs,
 * otherwise. It says nothing about whether the transaction entered a ledger:
 * only that the signer signed this call.
 */
export function signedCall(envelope: string, q: SignedCallQuery): xdr.ScVal[] {
  let tx: Transaction | FeeBumpTransaction;
  try {
    tx = TransactionBuilder.fromXDR(envelope, q.passphrase);
  } catch {
    throw new Error("not a transaction envelope");
  }
  const inner = tx instanceof FeeBumpTransaction ? tx.innerTransaction : tx;
  if (inner.source !== q.signer) throw new Error(`the transaction's source is ${inner.source}, not ${q.signer}`);
  if (!StrKey.isValidEd25519PublicKey(q.signer)) throw new Error(`${q.signer} is not an account that signs`);
  const kp = Keypair.fromPublicKey(q.signer);
  const hash = inner.hash();
  if (!inner.signatures.some((s) => s.hint().equals(kp.signatureHint()) && kp.verify(hash, s.signature()))) throw new Error(`${q.signer} did not sign the transaction for this network`);
  if (inner.operations.length !== 1) throw new Error(`the transaction has ${inner.operations.length} operations, not one operation`);
  const op = inner.operations[0]!;
  if (op.source !== undefined && op.source !== q.signer) throw new Error(`the operation's source is ${op.source}, not ${q.signer}`);
  if (op.type !== "invokeHostFunction" || op.func.switch() !== xdr.HostFunctionType.hostFunctionTypeInvokeContract()) throw new Error("the operation is not a contract call");
  const call = op.func.invokeContract();
  const called = Address.fromScAddress(call.contractAddress()).toString();
  if (called !== q.contract) throw new Error(`the transaction calls another contract (${called}), not ${q.contract}`);
  const method = call.functionName().toString();
  if (method !== q.method) throw new Error(`the transaction calls ${method}, not ${q.method}`);
  return call.args();
}

/**
 * Whether `envelope` is `accuser`'s own signed call `complain(epoch, accuser, against)` on `contract`, for
 * `passphrase` (signedCall, then the three arguments with their types). The guardian answers a DKG complaint
 * only then: answering reveals f_against(by) in clear.
 */
export function isSignedComplaint(envelope: string, o: { passphrase: string; contract: string; epoch: number; accuser: string; against: number }): boolean {
  let args: xdr.ScVal[];
  try {
    args = signedCall(envelope, { passphrase: o.passphrase, contract: o.contract, method: "complain", signer: o.accuser });
  } catch {
    return false;
  }
  const u32 = (v: xdr.ScVal | undefined) => (v !== undefined && v.switch() === xdr.ScValType.scvU32() ? v.u32() : null);
  const address = (v: xdr.ScVal | undefined) => {
    try {
      return v !== undefined && v.switch() === xdr.ScValType.scvAddress() ? Address.fromScVal(v).toString() : null;
    } catch {
      return null;
    }
  };
  return args.length === 3 && u32(args[0]) === o.epoch && address(args[1]) === o.accuser && u32(args[2]) === o.against;
}
