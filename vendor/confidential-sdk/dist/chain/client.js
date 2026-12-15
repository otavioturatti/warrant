/**
 * Soroban RPC client: read-only simulation, full invoke (build → simulate →
 * assemble → sign → send → poll), and typed reads of confidential state.
 *
 * No indexer. State that the protocol exposes only through events is read with
 * the RPC `getEvents` API (see `events.ts`), accepting its ~7-day retention
 * window — the central trade-off of this design.
 */
import { xdr, Address, Account, Contract, Keypair, TransactionBuilder, BASE_FEE, rpc, } from "@stellar/stellar-sdk";
import { pointFromBytes } from "../crypto/grumpkin.js";
import { fromBytesBE } from "../crypto/field.js";
import { parseContractErrorCode } from "./errors.js";
/** Source used for read-only simulation; never signs, never pays. */
const NULL_ACCOUNT = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
/** `ConfidentialTokenError::AccountNotRegistered` — `confidential_balance` on an unknown account. */
const ACCOUNT_NOT_REGISTERED = 3501;
/** `ConfidentialTokenError::DelegationNotFound` — `get_spender_delegation` on an absent pair. */
const DELEGATION_NOT_FOUND = 3504;
const POLL_INTERVAL_MS = 2000;
const MAX_POLL_ATTEMPTS = 60;
/**
 * The RPC rejected a simulation (a contract panic, a host or storage error).
 * The message keeps the `simulate <method> failed: <host error>` form that
 * `humanizeContractError` parses; `latestLedger` is the ledger it ran against.
 */
export class SimulationFailedError extends Error {
    latestLedger;
    constructor(method, hostError, latestLedger) {
        super(`simulate ${method} failed: ${hostError}`);
        this.latestLedger = latestLedger;
        this.name = "SimulationFailedError";
    }
}
export function keypairSigner(secret, networkPassphrase) {
    const kp = Keypair.fromSecret(secret);
    return {
        publicKey: kp.publicKey(),
        async sign(txXdrBase64) {
            const tx = TransactionBuilder.fromXDR(txXdrBase64, networkPassphrase);
            tx.sign(kp);
            return tx.toXDR();
        },
    };
}
export class ChainClient {
    cfg;
    server;
    constructor(cfg) {
        this.cfg = cfg;
        this.server = new rpc.Server(cfg.rpcUrl, {
            allowHttp: cfg.rpcUrl.startsWith("http://"),
        });
    }
    // ----- reads -------------------------------------------------------------
    /** Simulate a read-only call and return its raw `ScVal` result. */
    async simulate(contractId, method, args) {
        return (await this.simulateAt(contractId, method, args)).retval;
    }
    /**
     * {@link simulate}, plus the ledger the simulation ran against (the
     * response's `latestLedger`) — for reads that are compared with an event
     * fetch through a given ledger. A rejected simulation throws a
     * {@link SimulationFailedError} carrying that ledger too.
     */
    async simulateAt(contractId, method, args) {
        const account = await this.server
            .getAccount(NULL_ACCOUNT)
            .catch(() => new Account(NULL_ACCOUNT, "0"));
        const tx = new TransactionBuilder(account, {
            fee: BASE_FEE,
            networkPassphrase: this.cfg.networkPassphrase,
        })
            .addOperation(new Contract(contractId).call(method, ...args))
            .setTimeout(30)
            .build();
        const sim = await this.server.simulateTransaction(tx);
        if (rpc.Api.isSimulationError(sim)) {
            throw new SimulationFailedError(method, sim.error, sim.latestLedger);
        }
        const ok = sim;
        if (!ok.result)
            throw new Error(`simulate ${method}: no result`);
        return { retval: ok.result.retval, latestLedger: ok.latestLedger };
    }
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
    async confidentialBalance(address) {
        return (await this.confidentialBalanceAt(address)).account;
    }
    /**
     * {@link confidentialBalance}, plus the ledger the read ran against — what
     * `StateEngine` compares with the ledger its events were fetched through.
     */
    async confidentialBalanceAt(address) {
        let read;
        try {
            read = await this.simulateAt(this.cfg.contracts.token, "confidential_balance", [
                new Address(address).toScVal(),
            ]);
        }
        catch (e) {
            if (e instanceof SimulationFailedError && parseContractErrorCode(e.message) === ACCOUNT_NOT_REGISTERED) {
                return { account: null, latestLedger: e.latestLedger };
            }
            throw e;
        }
        return { account: parseAccount(read.retval), latestLedger: read.latestLedger };
    }
    async isRegistered(address) {
        return (await this.confidentialBalance(address)) !== null;
    }
    /**
     * Read the `(owner, spender)` delegation, or `null` if none exists — never
     * delegated, or revoked. An expired entry is returned: its value is still
     * escrowed until revoked. Only `DelegationNotFound` maps to `null`; every
     * other failure propagates, as in {@link confidentialBalance}.
     */
    async spenderDelegation(owner, spender) {
        return (await this.spenderDelegationAt(owner, spender)).delegation;
    }
    /**
     * {@link spenderDelegation}, plus the ledger the read ran against — what an
     * expiry check compares `liveUntilLedger` with.
     */
    async spenderDelegationAt(owner, spender) {
        let read;
        try {
            read = await this.simulateAt(this.cfg.contracts.token, "get_spender_delegation", [
                new Address(owner).toScVal(),
                new Address(spender).toScVal(),
            ]);
        }
        catch (e) {
            if (e instanceof SimulationFailedError && parseContractErrorCode(e.message) === DELEGATION_NOT_FOUND) {
                return { delegation: null, latestLedger: e.latestLedger };
            }
            throw e;
        }
        return { delegation: parseDelegation(read.retval), latestLedger: read.latestLedger };
    }
    /** `is_spender(account, spender)`: a delegation exists AND is not expired. */
    async isSpender(owner, spender) {
        const retval = await this.simulate(this.cfg.contracts.token, "is_spender", [
            new Address(owner).toScVal(),
            new Address(spender).toScVal(),
        ]);
        return retval.b();
    }
    /** Fetch auditor key `K_aud` (BytesN<64>) for an `auditor_id`. */
    async auditorKey(auditorId) {
        const retval = await this.simulate(this.cfg.contracts.auditor, "get_key", [
            xdr.ScVal.scvU32(auditorId),
        ]);
        return pointFromBytes(new Uint8Array(retval.bytes()));
    }
    async latestLedger() {
        return (await this.server.getHealth()).latestLedger;
    }
    // ----- writes ------------------------------------------------------------
    /**
     * Build, simulate, assemble, sign, submit, and poll a contract invocation.
     * Auth is taken from simulation; for these operations the source account is the
     * sole auth principal, so a single signature suffices.
     */
    async invoke(contractId, method, args, signer) {
        const source = await this.server.getAccount(signer.publicKey);
        const tx = new TransactionBuilder(source, {
            fee: BASE_FEE,
            networkPassphrase: this.cfg.networkPassphrase,
        })
            .addOperation(new Contract(contractId).call(method, ...args))
            .setTimeout(180)
            .build();
        const sim = await this.server.simulateTransaction(tx);
        if (rpc.Api.isSimulationError(sim)) {
            throw new Error(`simulate ${method} failed: ${sim.error}`);
        }
        const assembled = rpc.assembleTransaction(tx, sim).build();
        const signedXdr = await signer.sign(assembled.toXDR());
        const signedTx = TransactionBuilder.fromXDR(signedXdr, this.cfg.networkPassphrase);
        const send = await this.server.sendTransaction(signedTx);
        if (send.status === "ERROR") {
            throw new Error(`send ${method} rejected: ${JSON.stringify(send.errorResult)}`);
        }
        for (let i = 0; i < MAX_POLL_ATTEMPTS; i++) {
            await sleep(POLL_INTERVAL_MS);
            const res = await this.server.getTransaction(send.hash);
            if (res.status === rpc.Api.GetTransactionStatus.NOT_FOUND)
                continue;
            if (res.status === rpc.Api.GetTransactionStatus.FAILED) {
                throw new Error(`${method} failed on-chain (tx ${send.hash})`);
            }
            return { hash: send.hash, status: res.status, returnValue: res.returnValue };
        }
        throw new Error(`${method} confirmation timed out (tx ${send.hash})`);
    }
}
function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}
/**
 * Decode the `ConfidentialAccount` struct returned by `confidential_balance`.
 *
 * The keys are the contract's struct field names verbatim (`storage.rs`), so
 * they move when the contract renames them — as `spending_key`/`spendable_balance`/
 * `receiving_balance` did, becoming `spending_public_key`/
 * `spendable_commitment`/`receiving_commitment`. The completeness check at the
 * end is what makes such a rename loud: without it an unrecognized key set
 * yields an all-`undefined` object that passes as a registered account and only
 * fails much later, inside commitment arithmetic.
 */
function parseAccount(val) {
    const entries = val.map();
    if (!entries)
        throw new Error("expected ScMap for ConfidentialAccount");
    const out = {};
    for (const e of entries) {
        const key = e.key().sym().toString();
        switch (key) {
            case "spending_public_key":
                out.spendingKey = pointFromBytes(new Uint8Array(e.val().bytes()));
                break;
            case "viewing_public_key":
                out.viewingPublicKey = pointFromBytes(new Uint8Array(e.val().bytes()));
                break;
            case "spendable_commitment":
                out.spendableBalance = pointFromBytes(new Uint8Array(e.val().bytes()));
                break;
            case "receiving_commitment":
                out.receivingBalance = pointFromBytes(new Uint8Array(e.val().bytes()));
                break;
            case "auditor_id":
                out.auditorId = e.val().u32();
                break;
        }
    }
    const missing = ["spendingKey", "viewingPublicKey", "spendableBalance", "receivingBalance", "auditorId"].filter((k) => out[k] === undefined);
    if (missing.length > 0) {
        throw new Error(`ConfidentialAccount is missing ${missing.join(", ")} — the contract's field names ` +
            `(${entries.map((e) => e.key().sym().toString()).join(", ")}) do not match this SDK build`);
    }
    return out;
}
/**
 * Decode the `SpenderDelegation` struct returned by `get_spender_delegation`.
 * Field names are the contract's verbatim (`storage.rs`); a missing one throws
 * for the same reason as in {@link parseAccount}.
 */
export function parseDelegation(val) {
    const entries = val.map();
    if (!entries)
        throw new Error("expected ScMap for SpenderDelegation");
    const out = {};
    const bytes = (e) => new Uint8Array(e.val().bytes());
    for (const e of entries) {
        switch (e.key().sym().toString()) {
            case "allowance_commitment":
                out.allowanceCommitment = pointFromBytes(bytes(e));
                break;
            case "a_tilde":
                out.aTilde = fromBytesBE(bytes(e));
                break;
            case "escrowed_dvk": {
                const b = bytes(e);
                if (b.length !== 64)
                    throw new Error(`escrowed_dvk: expected 64 bytes, got ${b.length}`);
                out.escrowedDvk = { rX: fromBytesBE(b.subarray(0, 32)), cipher: fromBytesBE(b.subarray(32, 64)) };
                break;
            }
            case "allowance_salt":
                out.allowanceSalt = fromBytesBE(bytes(e));
                break;
            case "live_until_ledger":
                out.liveUntilLedger = e.val().u32();
                break;
        }
    }
    const missing = ["allowanceCommitment", "aTilde", "escrowedDvk", "allowanceSalt", "liveUntilLedger"].filter((k) => out[k] === undefined);
    if (missing.length > 0) {
        throw new Error(`SpenderDelegation is missing ${missing.join(", ")} — the contract's field names ` +
            `(${entries.map((e) => e.key().sym().toString()).join(", ")}) do not match this SDK build`);
    }
    return out;
}
//# sourceMappingURL=client.js.map