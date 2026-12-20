/**
 * The authorization credentials of CAP-71, which the network takes and the
 * stellar-base this repository pins (14.1) does not read (verification of
 * Dec 20, round 3, S2 and S3): ADDRESS_V2 (2), address credentials whose
 * signature payload binds the address (ENVELOPE_TYPE_SOROBAN_AUTHORIZATION_WITH_ADDRESS,
 * 10), and ADDRESS_WITH_DELEGATES (3), the same credentials with delegate
 * signatures; and two other arms of the same protocol that a transaction
 * envelope can carry (ScAddress MUXED_CONTRACT, ScVal EXECUTABLE_TAG).
 * Without them a transaction that carries one does not even parse, and a
 * guardian that sent its call that way would not count as having signed it.
 * This adds the arms to the SDK's own enums and unions, in place, so that
 * every envelope the SDK reads knows them (the layouts are those of
 * stellar-sdk 17.5's generated XDR; its other new members are of results,
 * metadata, costs and settings, not of envelopes), once, and not at all when
 * the SDK already has them. ContractExecutable EXTERNAL_REF (CAP-85) is left
 * out on purpose: an SDK decode that meets it must keep failing closed
 * (executable.ts), so an envelope that carries one stays unread.
 */

import { xdr } from "@stellar/stellar-sdk";

interface EnumClass {
  new (name: string, value: number): unknown;
  _members: Record<string, unknown>;
  _byValue: Record<number, unknown>;
  [k: string]: unknown;
}
interface UnionClass {
  new (aSwitch: unknown, value: unknown): unknown;
  _switches: Map<unknown, string>;
  _arms: Record<string, unknown>;
  prototype: Record<string, unknown>;
  [k: string]: unknown;
}
interface StructClass {
  new (attributes: Record<string, unknown>): xdr.SorobanAddressCredentials;
  _fields: [string, unknown][];
  create(context: { results: Record<string, unknown> }, name: string, fields: [string, unknown][]): StructClass;
  fromXDR(input: Buffer | string, format?: "raw" | "base64"): unknown;
}

/** SorobanAddressCredentialsWithDelegates: { addressCredentials, delegates<SorobanDelegateSignature> }. */
export interface AddressCredentialsWithDelegates {
  addressCredentials(): xdr.SorobanAddressCredentials;
  delegates(): unknown[];
}

/** Adds member `value` named `name` to the SDK's `Type` enum, and an arm `arm` of `armType` for it to `Union`. */
function addArm(Type: EnumClass, Union: UnionClass, name: string, value: number, arm: string, armType: unknown): void {
  const member = new Type(name, value);
  Type._members[name] = member;
  Type._byValue[value] = member;
  Type[name] = () => member;
  Union._switches.set(member, arm);
  Union._arms[arm] = armType;
  Union[name] = (v: unknown) => new Union(member, v);
  Union.prototype[name] = function set(this: { set(s: unknown, v: unknown): unknown }, v: unknown) {
    return this.set(member, v);
  };
  Union.prototype[arm] = function get(this: { get(a: string): unknown }) {
    return this.get(arm);
  };
}

const types = (): { Delegate: StructClass; WithDelegates: StructClass } => {
  const x = xdr as unknown as Record<string, unknown>;
  const enumOf = (n: string) => x[n] as EnumClass;
  const unionOf = (n: string) => x[n] as UnionClass;
  const struct = xdr.SorobanAddressCredentials as unknown as StructClass;
  const subInvocations = (xdr.SorobanAuthorizedInvocation as unknown as StructClass)._fields.find(([n]) => n === "subInvocations")![1] as object;
  const VarArray = subInvocations.constructor as new (child: unknown, max?: number) => unknown;
  const ctx = { results: {} };
  const Delegate = struct.create(ctx, "SorobanDelegateSignature", [
    ["address", xdr.ScAddress],
    ["signature", xdr.ScVal],
    ["nestedDelegates", null],
  ]);
  Delegate._fields[2]![1] = new VarArray(Delegate);
  const WithDelegates = struct.create(ctx, "SorobanAddressCredentialsWithDelegates", [
    ["addressCredentials", xdr.SorobanAddressCredentials],
    ["delegates", new VarArray(Delegate)],
  ]);
  addArm(enumOf("SorobanCredentialsType"), unionOf("SorobanCredentials"), "sorobanCredentialsAddressV2", 2, "addressV2", xdr.SorobanAddressCredentials);
  addArm(enumOf("SorobanCredentialsType"), unionOf("SorobanCredentials"), "sorobanCredentialsAddressWithDelegates", 3, "addressWithDelegates", WithDelegates);
  // Two other arms of the same protocol that an envelope can carry (in an argument or a footprint key): a muxed
  // contract address and an executable tag value. Without them a dealer could make its transaction unreadable here
  // by naming one anywhere in it.
  const MuxedContract = struct.create(ctx, "MuxedContract", [
    ["id", x["Uint64"]],
    ["contractId", x["ContractId"]],
  ]);
  addArm(enumOf("ScAddressType"), unionOf("ScAddress"), "scAddressTypeMuxedContract", 5, "muxedContract", MuxedContract);
  addArm(enumOf("ScValType"), unionOf("ScVal"), "scvExecutableTag", 22, "executableTag", x["ScString"]);
  return { Delegate, WithDelegates };
};

let made: { Delegate: StructClass; WithDelegates: StructClass } | null = null;

/** Teaches the SDK's XDR the CAP-71 credentials (once, also across copies of this module); returns the two new structs. */
export function cap71(): { Delegate: StructClass; WithDelegates: StructClass } {
  if (made) return made;
  const Type = xdr.SorobanCredentialsType as unknown as EnumClass;
  if (!("sorobanCredentialsAddressV2" in Type._members)) made = types();
  else {
    const WithDelegates = (xdr.SorobanCredentials as unknown as UnionClass)._arms["addressWithDelegates"] as StructClass;
    made = { WithDelegates, Delegate: (WithDelegates._fields[1]![1] as { _childType: StructClass })._childType };
  }
  return made;
}

cap71();

/** ADDRESS_V2 (2) and ADDRESS_WITH_DELEGATES (3), the credential types the pinned SDK lacks. */
export const ADDRESS_V2 = 2;
export const ADDRESS_WITH_DELEGATES = 3;

/**
 * The payload an address signs for ADDRESS_V2 and ADDRESS_WITH_DELEGATES: the sha256 of the XDR of
 * HashIdPreimage ENVELOPE_TYPE_SOROBAN_AUTHORIZATION_WITH_ADDRESS (10), { networkId, nonce,
 * signatureExpirationLedger, address, invocation }.
 */
export function withAddressPreimage(networkId: Buffer, a: xdr.SorobanAddressCredentials, invocation: xdr.SorobanAuthorizedInvocation): Buffer {
  const head = Buffer.alloc(4);
  head.writeInt32BE(10);
  const nonce = Buffer.alloc(8);
  nonce.writeBigInt64BE(BigInt(a.nonce().toString()));
  const expiration = Buffer.alloc(4);
  expiration.writeUInt32BE(a.signatureExpirationLedger());
  return Buffer.concat([head, networkId, nonce, expiration, a.address().toXDR(), invocation.toXDR()]);
}
