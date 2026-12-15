/**
 * XDR encoding of the `{ payload, proof }` envelopes that the proof-carrying
 * entry points (`register`, `withdraw`, `confidential_transfer`, …) decode from
 * their `data: Bytes` argument via `RegisterData::from_xdr` etc.
 *
 * Layout, per `storage.rs`:
 *   - A `#[contracttype]` struct serializes to `ScVal::Map` with `Symbol` keys
 *     (the field names), entries sorted ascending by key.
 *   - `Point = BytesN<64>` is a FLAT 64-byte value (`be(x) || be(y)`), NOT an
 *     `{ x, y }` sub-map (that was the previous design).
 *   - `BytesN<32>` fields are 32-byte values; `proof` is variable `Bytes`.
 *   - Every field is required: a missing or misnamed key fails `from_xdr`,
 *     which the contract reports as `InvalidData` (3507), not as a proof error.
 *
 * The `data` argument itself is `Bytes`, so the wire value is
 * `scvBytes( ScVal(<XDR of the {payload, proof} map>) )`.
 */
import { xdr } from "@stellar/stellar-sdk";
import type { RegisterWitness } from "../witness/register.js";
import type { WithdrawWitness } from "../witness/withdraw.js";
import type { TransferWitness } from "../witness/transfer.js";
import type { SetSpenderWitness } from "../witness/set-spender.js";
import type { SpenderTransferWitness } from "../witness/spender-transfer.js";
import type { EscrowedDvk } from "../crypto/delegation.js";
/**
 * `escrowed_dvk: BytesN<64>` = `be(R_x) || be(dvk_cipher)`. Two field limbs,
 * not a point: `R.y` is not stored, so this must not go through `pointVal`.
 */
export declare function escrowedDvkToBytes(e: EscrowedDvk): Uint8Array;
/** A contracttype struct: ScMap with symbol keys sorted ascending (byte order). */
export declare function scvStruct(fields: Record<string, xdr.ScVal>): xdr.ScVal;
export declare function encodeRegisterData(w: RegisterWitness, proof: Uint8Array): xdr.ScVal;
export declare function encodeWithdrawData(w: WithdrawWitness, proof: Uint8Array): xdr.ScVal;
/**
 * `ClawbackData { proof }`: the clawback circuit has no prover-supplied public
 * inputs (the contract rebuilds all eleven from state and arguments), so the
 * envelope carries the proof alone.
 */
export declare function encodeClawbackData(proof: Uint8Array): xdr.ScVal;
export declare function encodeTransferData(w: TransferWitness, proof: Uint8Array): xdr.ScVal;
export declare function encodeSetSpenderData(w: SetSpenderWitness, proof: Uint8Array): xdr.ScVal;
export declare function encodeSpenderTransferData(w: SpenderTransferWitness, proof: Uint8Array): xdr.ScVal;
//# sourceMappingURL=payload.d.ts.map