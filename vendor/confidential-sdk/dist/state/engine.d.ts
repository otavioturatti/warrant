/**
 * State reconstruction from the contract event stream.
 *
 * Replays confidential-token events to recover the local openings (`v`, `r`) of
 * an account's spendable and receiving balances — the secrets needed to build
 * the next proof. Events come from the hybrid source (`chain/event-source.ts`):
 * the RPC `getEvents` API for the recent tail, plus an optional Goldsky indexer
 * for history older than the RPC's ~7-day retention window.
 *
 * Reconstruction rules (owner = `state.address`; docs/protocol/wallet-state.md):
 *   - register(me)              → mark registered.
 *   - deposit(_, me)            → receiving += (amount, 0)   [deposits carry r = 0].
 *   - transfer(other, me)       → ECDH-decrypt (v_transfer, r_transfer); receiving += both.
 *   - spender_transfer(_, _, me)→ the same, keyed by the new allowance salt σ_a′.
 *   - merge(me)                 → spendable += receiving; receiving = (0, 0).
 *   - withdraw(me, _)           → spendable = open(b_tilde, sigma)  [checkpoint].
 *   - transfer(me, _)           → spendable = open(b_tilde, sigma)  [checkpoint].
 *   - set_spender(me, _)        → spendable = open(b_tilde, sigma)  [checkpoint].
 *   - revoke_spender(me, sp)    → spendable += (v_a, r_a) from (a_tilde, salt) under dvk.
 *   - clawback(me)              → spendable = spendable + receiving − (amount, 0);
 *                                 receiving = (0, 0).
 * Blindings accumulate mod p (the Grumpkin group order) in every fold.
 *
 * Checkpoints overwrite the spendable side, so a client that missed events
 * before the latest one still converges there. Everything else ACCUMULATES:
 * the receiving balance is a running sum since the last merge/clawback, and
 * merge, revoke_spender and clawback after the latest checkpoint are folded on
 * top of it — so every one of those events must be replayed, in order. With
 * RPC alone they are only recoverable inside the ~7-day window, so a client
 * must persist state and sync at least once per retention period; a
 * revoke_spender that ages out is lost permanently (its `a_tilde`/salt survive
 * nowhere else once the delegation is deleted — docs/sdk/wallet.md#recovery).
 * A configured indexer lifts this for a fresh client.
 *
 * Event application here is NOT idempotent: ordering and deduplication are
 * discharged by the event source (`hybridFetchEvents` → `dedupeById`), and the
 * persisted cursor keeps a sync from re-applying what it already applied.
 * Every sync ends by re-committing the openings against the on-chain points
 * read at the synced ledger ({@link StateEngine.sync}), so a missed or
 * duplicated event surfaces as a {@link StateDivergedError}, not as a
 * plausible wrong balance.
 */
import { type Point } from "../crypto/grumpkin.js";
import type { KeyPair } from "../crypto/keys.js";
import type { ChainClient } from "../chain/client.js";
import type { IndexerClient } from "../chain/indexer.js";
import type { StateStore } from "./store.js";
import { type AccountState, type Opening } from "./types.js";
import { type Allowance } from "./spender.js";
export interface StateEngineConfig {
    client: ChainClient;
    store: StateStore;
    /** Owner's confidential key set (for ECDH decryption + balance opening). */
    keys: KeyPair;
    /** Owner's Stellar (G-) address (for event direction). */
    address: string;
    /**
     * Ledger to start the FIRST sync from (e.g. the contract deploy ledger).
     * When an {@link indexer} is provided this may predate the RPC retention
     * window — the hybrid source backfills the gap from the indexer.
     */
    fromLedger: number;
    /**
     * Optional Goldsky indexer for full-history backfill below the RPC's ~7-day
     * window. When omitted, sync is RPC-only (the original behavior): events
     * older than retention are unavailable.
     */
    indexer?: IndexerClient;
    /**
     * Ledgers before expiry at which {@link StateEngine.delegation} reports
     * `"expiring"` (default `DEFAULT_EXPIRY_WARNING_LEDGERS`).
     */
    expiryWarningLedgers?: number;
}
/** Result of re-committing the local openings against the on-chain points. */
export interface ConsistencyReport {
    ok: boolean;
    spendableOk: boolean;
    receivingOk: boolean;
}
/**
 * The local openings do not re-commit to the on-chain commitments. Says which
 * accumulator diverged — they have different causes (spendable: a missed
 * revoke/clawback/merge after the last checkpoint; receiving: a missed or
 * aged-out credit) — and carries the (saved) state for inspection. A diverged
 * spendable opening MUST NOT be proven against: the proof would fail on-chain
 * with InvalidProof (3506) at best.
 */
export declare class StateDivergedError extends Error {
    readonly report: ConsistencyReport;
    /**
     * The saved state. Non-enumerable: it holds the secret openings `(v, r)`,
     * which error serializers and trackers (JSON loggers, Sentry's extra error
     * data) would otherwise ship off-device.
     */
    readonly state: AccountState;
    constructor(report: ConsistencyReport, state: AccountState);
}
/**
 * The local openings differ from an on-chain balance read at a different
 * ledger than the one the events were synced through, so the difference may
 * be events the sync has not seen yet, or a lagging RPC node — not evidence of
 * a missed event. Nothing was verified either way: sync and retry. Carries no
 * openings.
 */
export declare class StateUnverifiedError extends Error {
    readonly address: string;
    readonly syncedLedger: number;
    readonly balanceLedger: number;
    constructor(address: string, syncedLedger: number, balanceLedger: number, advice: string);
}
export declare class StateEngine {
    private cfg;
    constructor(cfg: StateEngineConfig);
    /**
     * Recover an incoming transfer's amount and blinding from its event. For a
     * `spender_transfer`, pass the event's `sigmaANew` as `sigma`.
     */
    decryptIncoming(rE: Point, vTilde: bigint, sigma: bigint): {
        vTransfer: bigint;
        rTransfer: bigint;
    };
    /** Recover the owner's post-op spendable opening from an emitted b_tilde. */
    openSpendable(bTilde: bigint, sigma: bigint): Opening;
    /**
     * Recover a delegation's allowance opening `(v_a, r_a)` from a
     * `revoke_spender` event's `(a_tilde, allowance_salt)`, under
     * `dvk = Poseidon2(DELEGATION_VIEWING_KEY, vk, addr_f(spender))`.
     */
    openAllowance(spender: string, aTilde: bigint, allowanceSalt: bigint): Opening;
    /** The owner's `dvk` for a delegation to `spender`. */
    private delegationKey;
    /**
     * The allowance currently escrowed with `spender`, read from the on-chain
     * delegation entry and opened under the owner's own `dvk`, or `null` if
     * none exists. Expired entries are returned: their value comes back on
     * `revoke_spender`. A spender_transfer moves it without touching the owner's
     * accumulators, so this is the only owner-side view of it.
     *
     * @throws {DelegationUnreadableError} if the entry does not re-commit
     *   under the owner's `dvk`: these keys did not create it.
     */
    delegation(spender: string): Promise<Allowance | null>;
    /** Apply one event in-place to `state`. */
    private apply;
    private credit;
    /** One fetch-apply-persist pass from the stored cursor. */
    private syncOnce;
    /**
     * Sync from the last cursor (or `fromLedger` on first run), applying every
     * relevant event, persist, then verify the openings against the chain
     * (docs/sdk/wallet.md#consistency-checking). Returns the updated state.
     *
     * A match verifies the openings at whatever ledger the balance was read —
     * the commitments bind them. A mismatch only proves divergence when the read
     * ran at the ledger the events were fetched through (`state.syncedLedger`).
     * A mismatching read ahead of it means events landed after the fetch: sync
     * incrementally from the cursor and read again. One behind it is a lagging
     * RPC node: read again, without re-fetching. At most
     * {@link MAX_BALANCE_READS} reads.
     *
     * @throws {StateDivergedError} if the openings do not re-commit to the
     *   on-chain points read at the synced ledger. The state is persisted
     *   regardless.
     * @throws {StateUnverifiedError} if no mismatching read lands on the synced
     *   ledger — a busy account or a flaky RPC, not a divergence; retry.
     */
    sync(): Promise<AccountState>;
    /** Read current state without syncing (or a fresh zero-state). */
    current(): Promise<AccountState>;
    /**
     * The spendable opening to build a proof from, verified against the chain
     * first (docs/sdk/wallet.md#consistency-checking: "before constructing any
     * proof"). Only the spendable accumulator gates proving — the withdraw,
     * transfer and set_spender circuits open `C_spend` alone; a receiving
     * divergence is still reported on the error if both diverged.
     *
     * @throws {StateDivergedError} if the spendable opening does not match
     *   on-chain `C_spend` read at the ledger the state is synced to.
     * @throws {StateUnverifiedError} if it does not match a read at another
     *   ledger — usually events the state has not seen yet: {@link sync} first.
     */
    spendableForProof(): Promise<Opening>;
    /**
     * Optimistically overwrite the cached spendable opening after a successful
     * owner op, avoiding a round-trip wait for the event to land. A later
     * {@link sync} reconciles against the chain.
     */
    setSpendable(next: Opening): Promise<AccountState>;
    /**
     * Strong correctness check: the cached openings must re-commit to the exact
     * points stored on-chain. Mismatch means the local state diverged (a missed
     * event, an expired credit, or a bug) and is unsafe to spend from. An
     * account with no on-chain record is consistent only with a state that has
     * never seen its registration and holds zero openings. A failed on-chain read
     * propagates as-is — it is never reported as a divergence. One read, at
     * whatever ledger the RPC serves: unlike {@link sync}, a mismatch here is not
     * lined up with the ledger the state is synced to.
     */
    verifyAgainstChain(): Promise<ConsistencyReport>;
    /** Compare against one balance read; `ledger` is the ledger it ran against. */
    private check;
}
//# sourceMappingURL=engine.d.ts.map