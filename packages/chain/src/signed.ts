/**
 * A contract call read back from its transaction envelope, taken only as its
 * signer signed it (verification of Dec 20, K2 residue). The RPC is not
 * authenticated: what it reports of a contract's state, or of who called what,
 * it can make up. A signature it cannot: the transaction hash covers the
 * network passphrase, the source, the contract, the method and the arguments,
 * and only the holder of the source's key signs it. The guardian answers a DKG
 * complaint only when the accuser signed the call that filed it.
 *
 * The contract's require_auth is met either way a Soroban call is authorized,
 * and both count here (verification of Dec 20, round 3, S2 and S3: a guardian
 * that sent its calls through another account was never taken as having
 * signed them): the source of the operation signing the transaction, or an
 * authorization entry with the guardian's address credentials whose root
 * invocation is this very call, signed over the HashIdPreimage of a Soroban
 * authorization (network id, nonce, expiration ledger, invocation; with the
 * address too for the ADDRESS_V2 and ADDRESS_WITH_DELEGATES credentials of
 * CAP-71, which xdr-cap71.ts teaches the SDK).
 */

import { Address, FeeBumpTransaction, Keypair, MuxedAccount, StrKey, Transaction, TransactionBuilder, hash, xdr } from "@stellar/stellar-sdk";

import { ADDRESS_V2, ADDRESS_WITH_DELEGATES, withAddressPreimage, type AddressCredentialsWithDelegates } from "./xdr-cap71.js";

export interface SignedCallQuery {
  /** The network the signature must be for (TESTNET.passphrase). */
  passphrase: string;
  /** The contract the call must be to (C...). */
  contract: string;
  /** The method the call must be. */
  method: string;
  /** The account (G...) that must have authorized the call: as the source that signed it, or in an authorization entry. */
  signer: string;
  /** The ledger the transaction entered, as the RPC reports it: an authorization entry must not expire before it. */
  ledger: number;
}

/**
 * The arguments of the one contract call in `envelope` (base64 XDR), when the
 * call is `method` on `contract` and `signer` authorized it for `passphrase`:
 * as the source of the operation (the transaction's, unless the operation names
 * one), with its signature on the transaction, or in an authorization entry
 * with its address credentials (authorizedBy). A fee bump counts by its inner
 * transaction: the sponsor signs only the fee. Throws, saying what differs,
 * otherwise. It says nothing about whether the transaction entered a ledger:
 * only that the signer authorized this call.
 */
export function signedCall(envelope: string, q: SignedCallQuery): xdr.ScVal[] {
  let tx: Transaction | FeeBumpTransaction;
  try {
    tx = TransactionBuilder.fromXDR(envelope, q.passphrase);
  } catch {
    throw new Error("not a transaction envelope");
  }
  const inner = tx instanceof FeeBumpTransaction ? tx.innerTransaction : tx;
  if (!StrKey.isValidEd25519PublicKey(q.signer)) throw new Error(`${q.signer} is not an account that signs`);
  if (inner.operations.length !== 1) throw new Error(`the transaction has ${inner.operations.length} operations, not one operation`);
  const op = inner.operations[0]!;
  if (op.type !== "invokeHostFunction" || op.func.switch() !== xdr.HostFunctionType.hostFunctionTypeInvokeContract()) throw new Error("the operation is not a contract call");
  const call = op.func.invokeContract();
  const called = Address.fromScAddress(call.contractAddress()).toString();
  if (called !== q.contract) throw new Error(`the transaction calls another contract (${called}), not ${q.contract}`);
  const method = call.functionName().toString();
  if (method !== q.method) throw new Error(`the transaction calls ${method}, not ${q.method}`);
  const kp = Keypair.fromPublicKey(q.signer);
  const source = baseAccount(op.source ?? inner.source);
  const hashed = inner.hash();
  const bySource = source === q.signer && inner.signatures.some((s) => s.hint().equals(kp.signatureHint()) && kp.verify(hashed, s.signature()));
  if (bySource || authorizedBy(op.auth ?? [], call, kp, q)) return call.args();
  if (source === q.signer) throw new Error(`${q.signer} did not sign the transaction for this network, and no authorization entry of it verifies`);
  throw new Error(`the ${op.source !== undefined ? "operation's" : "transaction's"} source is ${source}, not ${q.signer}, and no authorization entry of it verifies`);
}

/**
 * The account a source names: a muxed one (M..., SEP-23) is its base account's key with an id, and the base account
 * signs (verification of Dec 20, round 4, T1 a: a dealer that sent from its own account written as M... went unseen).
 */
export function baseAccount(a: string): string {
  return StrKey.isValidMed25519PublicKey(a) ? MuxedAccount.fromAddress(a, "0").baseAccount().accountId() : a;
}

/**
 * Whether one of `entries` authorizes `call` for `kp`'s account: address credentials (ADDRESS, ADDRESS_V2 or
 * ADDRESS_WITH_DELEGATES) naming that account, a root invocation that is this very call (same contract, function
 * and arguments, compared as XDR), an expiration ledger not before the transaction's, and an ed25519 signature by
 * the account's own key, in the {public_key, signature} vec that stellar-base's authorizeEntry writes, over the
 * hash of the HashIdPreimage for this network: ENVELOPE_TYPE_SOROBAN_AUTHORIZATION for ADDRESS,
 * ENVELOPE_TYPE_SOROBAN_AUTHORIZATION_WITH_ADDRESS for the other two (whose delegates do not count here: the
 * account's own signature does). A signature by another signer of the account (multisig) is not taken: which keys
 * sign for an account is account state the RPC reports.
 */
function authorizedBy(entries: xdr.SorobanAuthorizationEntry[], call: xdr.InvokeContractArgs, kp: Keypair, q: SignedCallQuery): boolean {
  const networkId = hash(Buffer.from(q.passphrase));
  const wanted = call.toXDR("base64");
  return entries.some((entry) => {
    const cred = entry.credentials();
    const type: number = cred.switch().value; // the SDK's types know 0 and 1; xdr-cap71.ts adds 2 and 3
    const root = entry.rootInvocation();
    let a: xdr.SorobanAddressCredentials;
    let preimage: () => Buffer;
    if (type === xdr.SorobanCredentialsType.sorobanCredentialsAddress().value) {
      a = cred.address();
      const v1 = a;
      preimage = () =>
        xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
          new xdr.HashIdPreimageSorobanAuthorization({ networkId, nonce: v1.nonce(), signatureExpirationLedger: v1.signatureExpirationLedger(), invocation: root }),
        ).toXDR();
    } else if (type === ADDRESS_V2 || type === ADDRESS_WITH_DELEGATES) {
      const c = cred as unknown as { addressV2(): xdr.SorobanAddressCredentials; addressWithDelegates(): AddressCredentialsWithDelegates };
      a = type === ADDRESS_V2 ? c.addressV2() : c.addressWithDelegates().addressCredentials();
      const v2 = a;
      preimage = () => withAddressPreimage(networkId, v2, root);
    } else return false;
    let who: string;
    try {
      who = Address.fromScAddress(a.address()).toString();
    } catch {
      return false;
    }
    if (who !== q.signer) return false;
    const fn = root.function();
    if (fn.switch() !== xdr.SorobanAuthorizedFunctionType.sorobanAuthorizedFunctionTypeContractFn() || fn.contractFn().toXDR("base64") !== wanted) return false;
    if (a.signatureExpirationLedger() < q.ledger) return false;
    const payload = hash(preimage());
    const sigs = a.signature().switch() === xdr.ScValType.scvVec() ? (a.signature().vec() ?? []) : [];
    return sigs.some((sv) => {
      if (sv.switch() !== xdr.ScValType.scvMap()) return false;
      const field = (k: string) => (sv.map() ?? []).find((e) => e.key().switch() === xdr.ScValType.scvSymbol() && e.key().sym().toString() === k)?.val();
      const pk = bytesArg(field("public_key"));
      const sig = bytesArg(field("signature"));
      return pk !== null && sig !== null && Buffer.from(pk).equals(kp.rawPublicKey()) && kp.verify(payload, Buffer.from(sig));
    });
  });
}

/** Arguments of a given type, or null. */
const bytesArg = (v: xdr.ScVal | undefined): Uint8Array | null => (v !== undefined && v.switch() === xdr.ScValType.scvBytes() ? new Uint8Array(v.bytes()) : null);
const u32Arg = (v: xdr.ScVal | undefined): number | null => (v !== undefined && v.switch() === xdr.ScValType.scvU32() ? v.u32() : null);
const addressArg = (v: xdr.ScVal | undefined): string | null => {
  try {
    return v !== undefined && v.switch() === xdr.ScValType.scvAddress() ? Address.fromScVal(v).toString() : null;
  } catch {
    return null;
  }
};

/**
 * Whether `envelope` is `accuser`'s own signed call `complain(epoch, accuser, against)` on `contract`, for
 * `passphrase` (signedCall, then the three arguments with their types). The guardian answers a DKG complaint
 * only then: answering reveals f_against(by) in clear.
 */
export function isSignedComplaint(envelope: string, o: { passphrase: string; contract: string; epoch: number; accuser: string; against: number; ledger: number }): boolean {
  let args: xdr.ScVal[];
  try {
    args = signedCall(envelope, { passphrase: o.passphrase, contract: o.contract, method: "complain", signer: o.accuser, ledger: o.ledger });
  } catch {
    return false;
  }
  return args.length === 3 && u32Arg(args[0]) === o.epoch && addressArg(args[1]) === o.accuser && u32Arg(args[2]) === o.against;
}

/** Where a dealer's signed DKG round is looked for: this network, this contract, this epoch, the dealer's address. */
export interface SignedRoundQuery {
  passphrase: string;
  contract: string;
  epoch: number;
  dealer: string;
  /** The ledger the transaction entered (an authorization entry must not expire before it). */
  ledger: number;
}

/** The arguments of `method` as `q.dealer` signed it, when the first two are this epoch and the dealer's address; else null. */
function dealerCall(envelope: string, q: SignedRoundQuery, method: string): xdr.ScVal[] | null {
  let args: xdr.ScVal[];
  try {
    args = signedCall(envelope, { passphrase: q.passphrase, contract: q.contract, method, signer: q.dealer, ledger: q.ledger });
  } catch {
    return null;
  }
  return u32Arg(args[0]) === q.epoch && addressArg(args[1]) === q.dealer ? args : null;
}

/**
 * Round 1 as the dealer signed it: `post_dkg(epoch, dealer, a0, a1, pok)` (verification of Dec 20, K2 residue).
 * Null when `envelope` is not that call, signed by the dealer for this network, contract and epoch.
 */
export function signedDkgRound1(envelope: string, q: SignedRoundQuery): { a0: Uint8Array; a1: Uint8Array; pok: Uint8Array } | null {
  const args = dealerCall(envelope, q, "post_dkg");
  if (args === null || args.length !== 5) return null;
  const [a0, a1, pok] = [bytesArg(args[2]), bytesArg(args[3]), bytesArg(args[4])];
  return a0 && a1 && pok ? { a0, a1, pok } : null;
}

/**
 * Round 2 as the dealer signed it: `post_dkg_shares(epoch, dealer, shares)`, each share a map of `to` and
 * `ciphertext` (verification of Dec 20, K2 residue). Null when `envelope` is not that call, signed by the dealer
 * for this network, contract and epoch, or a share is not of that form.
 */
export function signedDkgRound2(envelope: string, q: SignedRoundQuery): { to: number; ciphertext: Uint8Array }[] | null {
  const args = dealerCall(envelope, q, "post_dkg_shares");
  if (args === null || args.length !== 3 || args[2]!.switch() !== xdr.ScValType.scvVec()) return null;
  const out: { to: number; ciphertext: Uint8Array }[] = [];
  for (const s of args[2]!.vec() ?? []) {
    if (s.switch() !== xdr.ScValType.scvMap()) return null;
    const field = (k: string) => (s.map() ?? []).find((e) => e.key().switch() === xdr.ScValType.scvSymbol() && e.key().sym().toString() === k)?.val();
    const to = u32Arg(field("to"));
    const ciphertext = bytesArg(field("ciphertext"));
    if (to === null || ciphertext === null) return null;
    out.push({ to, ciphertext });
  }
  return out;
}

/**
 * Why a dealer's round cannot be verified (verification of Dec 20, round 3d): `unreadable`, the envelope does not
 * parse with this command's SDK (a newer format); `source`, the dealer's account is the source but did not sign the
 * transaction with its own key; `entry`, an authorization entry of the dealer's address for this very call does not
 * verify with the address's own key, or expired; `other`, any other transaction behind the dealer's round event that
 * is not its round as this command verifies it (a call through a contract, another epoch: round 4, T1 b). Each is a dealer that authorized its round in a way this command
 * cannot check (another signer of its account, a format newer than the SDK), or an RPC that is not telling the truth.
 */
export type UnverifiedRound = "unreadable" | "source" | "entry" | "other";

/**
 * Why `envelope`, a transaction the RPC shows behind `q.dealer`'s round event, is not that dealer's round `method`
 * as signedDkgRound1 or signedDkgRound2 takes it (UnverifiedRound): any such transaction is one (round 4, T1 b).
 * Call it only for an envelope they refused.
 */
export function unverifiedDealerCall(envelope: string, q: SignedRoundQuery, method: string): UnverifiedRound {
  let tx: Transaction | FeeBumpTransaction;
  try {
    tx = TransactionBuilder.fromXDR(envelope, q.passphrase);
  } catch {
    return "unreadable";
  }
  const inner = tx instanceof FeeBumpTransaction ? tx.innerTransaction : tx;
  if (inner.operations.length !== 1) return "other";
  const op = inner.operations[0]!;
  if (op.type !== "invokeHostFunction" || op.func.switch() !== xdr.HostFunctionType.hostFunctionTypeInvokeContract()) return "other";
  const call = op.func.invokeContract();
  if (Address.fromScAddress(call.contractAddress()).toString() !== q.contract || call.functionName().toString() !== method) return "other";
  if (u32Arg(call.args()[0]) !== q.epoch || addressArg(call.args()[1]) !== q.dealer) return "other";
  try {
    signedCall(envelope, { passphrase: q.passphrase, contract: q.contract, method, signer: q.dealer, ledger: q.ledger });
    return "other"; // signed, but not a round that reads
  } catch {
    // not taken: does it claim the dealer's authority?
  }
  if (baseAccount(op.source ?? inner.source) === q.dealer) return "source";
  const wanted = call.toXDR("base64");
  for (const entry of op.auth ?? []) {
    const cred = entry.credentials();
    const type: number = cred.switch().value;
    const c = cred as unknown as { address(): xdr.SorobanAddressCredentials; addressV2(): xdr.SorobanAddressCredentials; addressWithDelegates(): AddressCredentialsWithDelegates };
    const a = type === 1 ? c.address() : type === ADDRESS_V2 ? c.addressV2() : type === ADDRESS_WITH_DELEGATES ? c.addressWithDelegates().addressCredentials() : null;
    if (a === null) continue;
    let who: string;
    try {
      who = Address.fromScAddress(a.address()).toString();
    } catch {
      continue;
    }
    const fn = entry.rootInvocation().function();
    if (who === q.dealer && fn.switch() === xdr.SorobanAuthorizedFunctionType.sorobanAuthorizedFunctionTypeContractFn() && fn.contractFn().toXDR("base64") === wanted) return "entry";
  }
  return "other";
}
