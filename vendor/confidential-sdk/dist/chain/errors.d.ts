/**
 * Human-readable messages for on-chain contract errors.
 *
 * Soroban surfaces a failed contract call as a `HostError` whose string carries
 * `Error(Contract, #NNNN)`, where `NNNN` is a `#[contracterror]` discriminant.
 * The raw HostError (with its diagnostic event log) is unreadable in a UI, so
 * this maps the known codes to plain language.
 *
 * Every `#[contracterror]` code in stellar-contracts is unique across the
 * workspace (Architecture.md "Error Codes"), so a code identifies its enum even
 * when the failing contract is deep in the call tree. Codes mirror these enums
 * at stellar-contracts v0.8.0; keep in sync if they change:
 *   - CryptoError            1400–1499  (stellar_contract_utils::crypto)
 *   - AccessControlError     2000–2099  (stellar_access::access_control)
 *   - OwnableError           2100–2199  (stellar_access::ownable)
 *   - RoleTransferError      2200–2299  (stellar_access::role_transfer)
 *   - AuditorError           3300–3399  (stellar_confidential::auditor)
 *   - VerifierError          3400–3499  (stellar_confidential::verifier)
 *   - ConfidentialTokenError 3500–3599  (stellar_confidential)
 *   - ComplianceError        3600–3699  (stellar_confidential::compliance)
 */
export declare const CONTRACT_ERRORS: Readonly<Record<number, string>>;
/** The contract error code embedded in a raw HostError string, or `null`. */
export declare function parseContractErrorCode(raw: string): number | null;
/**
 * Translate a raw error string to a friendly message when it carries a known
 * contract error code; otherwise `null` (caller falls back to the raw text).
 */
export declare function humanizeContractError(raw: string): string | null;
//# sourceMappingURL=errors.d.ts.map