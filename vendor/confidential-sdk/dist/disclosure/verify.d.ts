/**
 * Disclosure-receiver verification — the mandatory receiver protocol for the
 * D-recipient and D-sender circuits.
 *
 * The trust-boundary rule is load-bearing here: the ONLY bundle values
 * that enter the public-input vector are `(R_disc, v_tilde_disc)`. Everything
 * else — the event fields, the disclosing accounts' PVKs, `addr_f` — is
 * resolved independently from the chain, and `(P_R, nu)` come from the
 * verifier's OWN request record, never from the prover. Which account each
 * PVK is read from is dictated by the variant and the event payload
 * (step 2): `E.to` for D-recipient; the originator plus `E.to` (transfer
 * recipient) for D-sender, the originator being `E.from` on a Transfer and
 * `E.spender` on a SpenderTransfer. A verifier that took any of these from
 * the bundle would prove nothing. The event nonce `σ_E` (`σ`, or `σ_a'` on a
 * SpenderTransfer) is read from the resolved event too.
 */
import type { ChainClient } from "../chain/client.js";
import type { IndexerClient } from "../chain/indexer.js";
import type { CircuitProver } from "../proving/prover.js";
import { type DisclosableEvent, type DisclosureBundle, type DisclosureRequest, type RecipientKeys } from "./types.js";
/** Which receiver-protocol step a rejection happened at. */
export type VerifyStage = "vk-pinning" | "resolve-event" | "resolve-account" | "verify-proof" | "decrypt";
export declare class DisclosureVerifyError extends Error {
    readonly stage: VerifyStage;
    constructor(stage: VerifyStage, message: string);
}
export interface VerifiedDisclosure {
    /** The disclosed amount — trustworthy as the chain itself. */
    amount: bigint;
    /** The resolved on-chain event the proof is pinned to. */
    event: DisclosableEvent;
    /** What was proven: the disclosing party received or sent the payment. */
    role: "recipient" | "sender";
    /**
     * The account the proof binds to: `E.to` for recipient; for sender `E.from`
     * on a Transfer, `E.spender` on a SpenderTransfer.
     */
    disclosingAccount: string;
    /** Human-readable trace of each verifier step, for display. */
    steps: string[];
}
export declare function verifyDisclosure(params: {
    client: ChainClient;
    bundle: DisclosureBundle;
    /** The verifier's own request this bundle answers — NOT taken from the bundle. */
    request: DisclosureRequest;
    /** The verifier's keypair (request.pR must be its public half). */
    keys: RecipientKeys;
    /**
     * ZK prover/verifier (`{ zk: true }`) over the shared artifact for the
     * BUNDLE's circuit_id.
     */
    prover: CircuitProver;
    /**
     * Pinned verification key: the decoded `vkBase64` of the vk.json in
     * `circuits/disclosure/` matching the bundle's circuit_id. The VK derived
     * from the loaded circuit bytecode must match it byte-for-byte; without
     * that, the proof attests to an unknown statement
     * (docs/sdk/clients.md#disclosure-verification).
     */
    pinnedVk: Uint8Array;
    /**
     * Optional Goldsky indexer. When given, `ref_E` is resolved via the indexer
     * first (so disclosures of transfers older than the RPC's ~7-day window still
     * verify), falling back to the RPC.
     */
    indexer?: IndexerClient;
}): Promise<VerifiedDisclosure>;
//# sourceMappingURL=verify.d.ts.map