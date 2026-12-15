/**
 * Token-factory deploy helpers (advanced mode), for the upstream
 * `examples/confidential/factory` (stellar-contracts v0.8.0).
 *
 * The factory deploys the compliant token (`examples/confidential/
 * compliant-token`) and the allowlist policy (`examples/confidential/
 * allowlist-policy`) from WASM already uploaded on-chain — the hashes are
 * pinned in its constructor `(token_wasm_hash, allowlist_wasm_hash)`. The
 * browser only INVOKES these methods; it never installs WASM. The verifier and
 * auditor registries are passed per deployment, since tokens share them.
 *
 * Each deployed address is `sha256(xdr((constructor args, salt)))` in the
 * factory's namespace, so a configuration's address is bound to its
 * arguments, and the `u32` salt (passed last) only distinguishes several
 * deployments of one configuration. `predict*` returns that address without
 * deploying.
 *
 * Arg tuples mirror the factory's Rust signatures; keep them in sync with
 * `examples/confidential/factory/src/contract.rs`.
 */
import { xdr } from "@stellar/stellar-sdk";
import type { ChainClient, Signer } from "./client.js";
/**
 * `Option<Address>`: only `null`/`undefined` → Void. Any string, `""`
 * included, is encoded as an address and throws if it is not one — an empty
 * form field must not silently become None.
 */
export declare const optionAddr: (a: string | null | undefined) => xdr.ScVal;
/**
 * `stellar_confidential::compliance::ComplianceConfig`: the token's optional
 * external policy (`null` = None), and whether every gate also consults the
 * underlying SAC's `authorized` view (traps unless the underlying IS a Stellar
 * Asset Contract). Decoded by `decodeComplianceConfig` (events.ts).
 */
export interface ComplianceConfig {
    policy: string | null;
    sacPassthrough: boolean;
}
/** `ComplianceConfig` as its contracttype ScMap (`policy: None` → Void). */
export declare function complianceConfigVal(c: ComplianceConfig): xdr.ScVal;
/** A random `u32` deploy salt. */
export declare function randomSalt(): number;
/** Constant collaborators every token deploy is wired to. */
export interface FactoryWiring {
    factory: string;
    underlying: string;
    verifier: string;
    auditor: string;
}
/**
 * `deploy_token(admin, underlying_asset, verifier, auditor, compliance, salt)`
 * → compliant token address. The token grants no role at construction: the
 * `admin` must `grant_role` freezer / config_manager / clawback before any
 * admin call succeeds (see `admin.ts`).
 */
export declare function deployToken(client: ChainClient, signer: Signer, w: FactoryWiring, admin: string, compliance: ComplianceConfig, salt?: number): Promise<string>;
/** `deploy_allowlist(admin, manager, salt)` → allowlist policy address. */
export declare function deployAllowlist(client: ChainClient, signer: Signer, factory: string, admin: string, manager: string, salt?: number): Promise<string>;
export interface AllowlistAndTokenParams {
    policyAdmin: string;
    /** Granted the allowlist's `manager` role (allow / disallow). */
    policyManager: string;
    tokenAdmin: string;
    sacPassthrough: boolean;
}
/**
 * `deploy_allowlist_and_token(policy_admin, policy_manager, token_admin,
 * underlying_asset, verifier, auditor, sac_passthrough, salt)` →
 * `{ policy, token }`: a fresh allowlist and a compliant token whose
 * `compliance.policy` points at it, both under the same salt.
 */
export declare function deployAllowlistAndToken(client: ChainClient, signer: Signer, w: FactoryWiring, p: AllowlistAndTokenParams, salt?: number): Promise<{
    policy: string;
    token: string;
}>;
/** `predict_token_address(...)` — same arguments as {@link deployToken}. */
export declare function predictTokenAddress(client: ChainClient, w: FactoryWiring, admin: string, compliance: ComplianceConfig, salt: number): Promise<string>;
/** `predict_allowlist_address(admin, manager, salt)`. */
export declare function predictAllowlistAddress(client: ChainClient, factory: string, admin: string, manager: string, salt: number): Promise<string>;
//# sourceMappingURL=factory.d.ts.map