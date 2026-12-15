/**
 * Token-admin operations (admin persona), for the upstream
 * `examples/confidential/compliant-token` and `allowlist-policy`
 * (stellar-contracts v0.8.0).
 *
 * Both contracts use `stellar_access::access_control` roles, not Ownable:
 *
 *   compliant token   freezer         freeze, unfreeze
 *                     config_manager  set_compliance_config
 *                     clawback        clawback, force_revoke_spender
 *   allowlist policy  manager         allow, disallow
 *
 * The token's constructor grants NONE of its roles: the admin must
 * {@link grantRole} each before the matching call can succeed (until then
 * every one fails with AccessControlError::Unauthorized, 2000). The allowlist
 * constructor grants `manager` to its `manager` argument. Every role-gated
 * entry point takes the authorizing role holder as its trailing `operator`
 * argument, and the signer must be that account.
 *
 * Membership lists (frozen accounts, allowed users) are reconstructed from the
 * contract's events by the dashboard — these helpers cover the point reads
 * and the mutations.
 */
import type { ChainClient, Signer, InvokeResult } from "./client.js";
import { type ComplianceConfig } from "./factory.js";
/** Role symbols of the compliant-token example. */
export declare const TOKEN_ROLES: {
    readonly freezer: "freezer";
    readonly configManager: "config_manager";
    readonly clawback: "clawback";
};
/** Role symbol of the allowlist-policy example (and the verifier/auditor registries). */
export declare const MANAGER_ROLE = "manager";
/**
 * `get_admin() -> Option<Address>`: the access-control admin, or `null` when
 * none is set (renounced). Call failures propagate — a contract without
 * AccessControl is an error, not "no admin".
 */
export declare function readAdmin(client: ChainClient, contractId: string): Promise<string | null>;
/** `has_role(account, role) -> Option<u32>` (the member index when held). */
export declare function hasRole(client: ChainClient, contractId: string, account: string, role: string): Promise<boolean>;
/** `is_frozen(account)` on a compliant token (`false` when compliance is unset). */
export declare function isFrozen(client: ChainClient, tokenId: string, account: string): Promise<boolean>;
/** `compliance_config() -> Option<ComplianceConfig>`, or `null` when unset. */
export declare function readComplianceConfig(client: ChainClient, tokenId: string): Promise<ComplianceConfig | null>;
/**
 * `clawback_nonce(account) -> u32`: seizures executed against `account` so
 * far — the value the auditor binds into the next clawback proof.
 */
export declare function clawbackNonce(client: ChainClient, tokenId: string, account: string): Promise<number>;
/** `allowed(account)` on an allowlist policy. */
export declare function isAllowed(client: ChainClient, policyId: string, account: string): Promise<boolean>;
/** `grant_role(account, role, caller)` — `caller` is the admin (or the role's admin). */
export declare function grantRole(client: ChainClient, signer: Signer, contractId: string, account: string, role: string, caller: string): Promise<InvokeResult>;
/** `revoke_role(account, role, caller)`. */
export declare function revokeRole(client: ChainClient, signer: Signer, contractId: string, account: string, role: string, caller: string): Promise<InvokeResult>;
/** `freeze(account, operator)` — `operator` holds `freezer`. */
export declare function freezeAccount(client: ChainClient, signer: Signer, tokenId: string, account: string, operator: string): Promise<InvokeResult>;
/** `unfreeze(account, operator)` — `operator` holds `freezer`. */
export declare function unfreezeAccount(client: ChainClient, signer: Signer, tokenId: string, account: string, operator: string): Promise<InvokeResult>;
/** `set_compliance_config(config, operator)` — `operator` holds `config_manager`. */
export declare function setComplianceConfig(client: ChainClient, signer: Signer, tokenId: string, config: ComplianceConfig, operator: string): Promise<InvokeResult>;
/**
 * `force_revoke_spender(account, spender, operator)` — `operator` holds
 * `clawback`; `account` must be frozen (3604 otherwise). Folds the delegation's
 * escrowed allowance back into `C_spend`, where {@link clawback} can reach it.
 */
export declare function forceRevokeSpender(client: ChainClient, signer: Signer, tokenId: string, account: string, spender: string, operator: string): Promise<InvokeResult>;
/**
 * `clawback(account, amount, destination, data, operator)` — `operator` holds
 * `clawback`; `account` must be frozen and `amount > 0`. `proof` is a clawback
 * circuit proof from the account's AUDITOR (it binds `destination` and the
 * account's {@link clawbackNonce}); this SDK does not build that witness yet.
 * `destination` undefined leaves the seized underlying in the pool.
 */
export declare function clawback(client: ChainClient, signer: Signer, tokenId: string, account: string, amount: bigint, destination: string | undefined, proof: Uint8Array, operator: string): Promise<InvokeResult>;
/** `allow(account, operator)` on an allowlist policy — `operator` holds `manager`. */
export declare function allowUser(client: ChainClient, signer: Signer, policyId: string, account: string, operator: string): Promise<InvokeResult>;
/** `disallow(account, operator)` on an allowlist policy — `operator` holds `manager`. */
export declare function disallowUser(client: ChainClient, signer: Signer, policyId: string, account: string, operator: string): Promise<InvokeResult>;
//# sourceMappingURL=admin.d.ts.map