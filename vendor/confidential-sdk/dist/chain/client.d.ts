/**
 * Soroban RPC client: read-only simulation, full invoke (build → simulate →
 * assemble → sign → send → poll), and typed reads of confidential state.
 *
 * No indexer. State that the protocol exposes only through events is read with
 * the RPC `getEvents` API (see `events.ts`), accepting its ~7-day retention
 * window — the central trade-off of this design.
 */
import { xdr, rpc } from "@stellar/stellar-sdk";
import { type Point } from "../crypto/grumpkin.js";
import type { EscrowedDvk } from "../crypto/delegation.js";
/**
 * Minimal transaction signer. A Node script wraps a {@link Keypair} via
 * {@link keypairSigner}; the web app wraps Freighter's `signTransaction`.
 */
export interface Signer {
    /** G-address of the signer (transaction source / auth principal). */
    publicKey: string;
    /** Sign an assembled transaction (base64 XDR) and return signed base64 XDR. */
    sign(txXdrBase64: string): Promise<string>;
}
export interface ContractIds {
    token: string;
    verifier: string;
    auditor: string;
}
export interface ChainConfig {
    rpcUrl: string;
    networkPassphrase: string;
    contracts: ContractIds;
}
export interface InvokeResult {
    hash: string;
    status: string;
    /** Return value of the invoked function (if any). */
    returnValue?: xdr.ScVal;
}
/** On-chain confidential account (`confidential_balance` return value). */
export interface OnChainAccount {
    spendingKey: Point;
    viewingPublicKey: Point;
    spendableBalance: Point;
    receivingBalance: Point;
    auditorId: number;
}
/** On-chain `(owner, spender)` delegation (`get_spender_delegation` return value). */
export interface OnChainDelegation {
    /** `C_a = Com(v_a, r_a)`. */
    allowanceCommitment: Point;
    /** `a_tilde = v_a + Poseidon2(ENCRYPTED_ALLOWANCE, dvk, σ_a)`. */
    aTilde: bigint;
    /** ECDH escrow of `dvk` under the spender's spending key. */
    escrowedDvk: EscrowedDvk;
    /** `σ_a`, the salt `C_a` and `a_tilde` are derived under. */
    allowanceSalt: bigint;
    /** Spendable while `ledger ≤ liveUntilLedger`; the value stays escrowed after. */
    liveUntilLedger: number;
}
/**
 * The RPC rejected a simulation (a contract panic, a host or storage error).
 * The message keeps the `simulate <method> failed: <host error>` form that
 * `humanizeContractError` parses; `latestLedger` is the ledger it ran against.
 */
export declare class SimulationFailedError extends Error {
    readonly latestLedger: number;
    constructor(method: string, hostError: string, latestLedger: number);
}
export declare function keypairSigner(secret: string, networkPassphrase: string): Signer;
export declare class ChainClient {
    readonly cfg: ChainConfig;
    readonly server: rpc.Server;
    constructor(cfg: ChainConfig);
    /** Simulate a read-only call and return its raw `ScVal` result. */
    simulate(contractId: string, method: string, args: xdr.ScVal[]): Promise<xdr.ScVal>;
    /**
     * {@link simulate}, plus the ledger the simulation ran against (the
     * response's `latestLedger`) — for reads that are compared with an event
     * fetch through a given ledger. A rejected simulation throws a
     * {@link SimulationFailedError} carrying that ledger too.
     */
    simulateAt(contractId: string, method: string, args: xdr.ScVal[]): Promise<{
        retval: xdr.ScVal;
        latestLedger: number;
    }>;
    /**
     * Read a confidential account, or `null` if `address` is not registered.
     *
     * Only the contract's `AccountNotRegistered` panic means "not registered".
     * Every other simulate failure (transport, rate limit, an archived entry,
     * any other contract error) propagates: reporting it as `null` would make an
     * unreachable chain look like an empty account, and the state engine's
     * consistency check would then call a healthy local state diverged. A
     * {@link parseAccount} failure is a real SDK/contract mismatch and propagates
     * too — swallowing it would report every account as unregistered after a
     * contract-side field rename.
     */
    confidentialBalance(address: string): Promise<OnChainAccount | null>;
    /**
     * {@link confidentialBalance}, plus the ledger the read ran against — what
     * `StateEngine` compares with the ledger its events were fetched through.
     */
    confidentialBalanceAt(address: string): Promise<{
        account: OnChainAccount | null;
        latestLedger: number;
    }>;
    isRegistered(address: string): Promise<boolean>;
    /**
     * Read the `(owner, spender)` delegation, or `null` if none exists — never
     * delegated, or revoked. An expired entry is returned: its value is still
     * escrowed until revoked. Only `DelegationNotFound` maps to `null`; every
     * other failure propagates, as in {@link confidentialBalance}.
     */
    spenderDelegation(owner: string, spender: string): Promise<OnChainDelegation | null>;
    /**
     * {@link spenderDelegation}, plus the ledger the read ran against — what an
     * expiry check compares `liveUntilLedger` with.
     */
    spenderDelegationAt(owner: string, spender: string): Promise<{
        delegation: OnChainDelegation | null;
        latestLedger: number;
    }>;
    /** `is_spender(account, spender)`: a delegation exists AND is not expired. */
    isSpender(owner: string, spender: string): Promise<boolean>;
    /** Fetch auditor key `K_aud` (BytesN<64>) for an `auditor_id`. */
    auditorKey(auditorId: number): Promise<Point>;
    latestLedger(): Promise<number>;
    /**
     * Build, simulate, assemble, sign, submit, and poll a contract invocation.
     * Auth is taken from simulation; for these operations the source account is the
     * sole auth principal, so a single signature suffices.
     */
    invoke(contractId: string, method: string, args: xdr.ScVal[], signer: Signer): Promise<InvokeResult>;
}
/**
 * Decode the `SpenderDelegation` struct returned by `get_spender_delegation`.
 * Field names are the contract's verbatim (`storage.rs`); a missing one throws
 * for the same reason as in {@link parseAccount}.
 */
export declare function parseDelegation(val: xdr.ScVal): OnChainDelegation;
//# sourceMappingURL=client.d.ts.map