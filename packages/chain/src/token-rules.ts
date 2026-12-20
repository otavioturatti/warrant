/**
 * What a confidential token must be wired to, decided from what was read
 * (token.ts reads it with the Stellar SDK; the page reads it with its own
 * decoder). No I/O here, so that the guardian, npm run verify and the
 * transparency page judge a token with the same rules and the same words.
 *
 *   - the token runs a plain Wasm hash this repository pins (wasm/SHA256SUMS:
 *     OpenZeppelin's confidential token, v0.8.0), whose `Auditor` and
 *     `Verifier` are written once, by its constructor;
 *   - its `Auditor` is the registry of the Warrant contract's own config;
 *   - its `Verifier` is one of the verifiers pinned by ADDRESS in
 *     deployments/confidential-token.json, with the record of its whole
 *     history (deployment, the five keys it registered, the renunciation of
 *     its roles), runs the pinned verifier Wasm, has no admin, holds no
 *     account in any role (OpenZeppelin's `ExistingRoles` is empty), and
 *     holds the five verification keys of the SDK bundle, byte for byte.
 *
 * The address pin is what covers the past: a verifier is read only as it is
 * today, and one deployed by anyone could have held other keys when the
 * transfers were made (verification of Dec 20, V1).
 */

import { notPlainWasm, wasmOf, type Executable } from "./executable.js";

/** The code, keys and verifiers a token must be wired to. */
export interface TokenPins {
  tokenWasm: readonly string[];
  verifierWasm: readonly string[];
  /** Circuit type (as a string) to the SHA-256 of its verification key. */
  verificationKeys: Readonly<Record<string, string>>;
  /** The verifiers whose deployment and history are recorded (deployments/confidential-token.json). */
  verifiers: readonly string[];
}

/** What the token is wired to, as read on the network. */
export interface TokenWiring {
  token: Executable;
  /** The token's `Auditor` (the auditor registry), or null when it has none. */
  auditor: string | null;
  verifier: string | null;
  verifierExecutable: Executable | null;
  verifierHasAdmin: boolean;
  /** The verifier's roles that hold at least one account (`ExistingRoles`); null when the list could not be read. */
  verifierRoles: string[] | null;
  /** Circuit type to the SHA-256 of the verification key the verifier holds. */
  verificationKeys: Record<string, string>;
}

/** Why a token does not pass, or null when it does. */
export type TokenProblem =
  | { kind: "token-code"; found: Executable }
  | { kind: "token-registry"; found: string | null }
  | { kind: "verifier-code"; verifier: string | null; found: Executable | null }
  | { kind: "verifier-unpinned"; verifier: string }
  | { kind: "verifier-admin"; verifier: string }
  | { kind: "verifier-roles"; verifier: string; roles: string[] | null }
  | { kind: "verifier-keys"; verifier: string; circuits: string[] };

export function tokenProblem(w: TokenWiring, registry: string, pins: TokenPins): TokenProblem | null {
  const tw = wasmOf(w.token);
  if (tw === null || !pins.tokenWasm.includes(tw)) return { kind: "token-code", found: w.token };
  if (w.auditor !== registry) return { kind: "token-registry", found: w.auditor };
  const vw = w.verifierExecutable ? wasmOf(w.verifierExecutable) : null;
  if (w.verifier === null || vw === null || !pins.verifierWasm.includes(vw)) return { kind: "verifier-code", verifier: w.verifier, found: w.verifierExecutable };
  if (!pins.verifiers.includes(w.verifier)) return { kind: "verifier-unpinned", verifier: w.verifier };
  if (w.verifierHasAdmin) return { kind: "verifier-admin", verifier: w.verifier };
  // An unread list is not an empty one: a manager can swap the keys at any time.
  if (!Array.isArray(w.verifierRoles) || w.verifierRoles.length > 0) return { kind: "verifier-roles", verifier: w.verifier, roles: Array.isArray(w.verifierRoles) ? w.verifierRoles : null };
  const wanted = Object.keys(pins.verificationKeys);
  const bad = wanted.filter((c) => w.verificationKeys[c] !== pins.verificationKeys[c]);
  if (wanted.length === 0 || bad.length > 0) return { kind: "verifier-keys", verifier: w.verifier, circuits: wanted.length === 0 ? ["(no pinned key)"] : bad };
  return null;
}

/** The problem in words (English and Portuguese), naming the token `t`; `registry` is the Warrant contract's own. */
export function tokenProblemText(problem: TokenProblem, t: string, registry: string): { en: string; pt: string } {
  switch (problem.kind) {
    case "token-code": {
      const what = problem.found.kind === "wasm" ? `wasm ${problem.found.sha256}` : notPlainWasm(problem.found);
      return {
        en: `the instance file's token ${t} runs ${what}, not the pinned code of OpenZeppelin's confidential token (wasm/SHA256SUMS): its "transfers" prove nothing`,
        pt: `o token ${t} do arquivo da instância roda ${what}, não o código fixado do token confidencial da OpenZeppelin (wasm/SHA256SUMS): as "transferências" dele não provam nada`,
      };
    }
    case "token-registry":
      return {
        en: `the token ${t} is wired to the registry ${problem.found ?? "(none)"}, not to this contract's registry ${registry}: this key does not audit it`,
        pt: `o token ${t} está ligado ao registro ${problem.found ?? "(nenhum)"}, não ao registro deste contrato, ${registry}: esta chave não o audita`,
      };
    case "verifier-code":
      return {
        en: `the verifier of the token ${t} (${problem.verifier ?? "none"}) does not run the pinned verifier code of OpenZeppelin (wasm/SHA256SUMS): its proofs prove nothing`,
        pt: `o verificador do token ${t} (${problem.verifier ?? "nenhum"}) não roda o código fixado do verificador da OpenZeppelin (wasm/SHA256SUMS): as provas dele não provam nada`,
      };
    case "verifier-unpinned":
      return {
        en: `the verifier ${problem.verifier} of the token ${t} is not one this repository pins (deployments/confidential-token.json): it is read only as it is today, so nothing shows which keys it held when the transfers were made`,
        pt: `o verificador ${problem.verifier} do token ${t} não é um dos fixados neste repositório (deployments/confidential-token.json): ele só é lido como está hoje, então nada mostra que chaves ele tinha quando as transferências foram feitas`,
      };
    case "verifier-admin":
      return {
        en: `the verifier ${problem.verifier} of the token ${t} still has an admin, who can change its verification keys`,
        pt: `o verificador ${problem.verifier} do token ${t} ainda tem um administrador, que pode trocar as chaves de verificação`,
      };
    case "verifier-roles":
      return problem.roles === null
        ? {
            en: `the list of roles of the verifier ${problem.verifier} of the token ${t} could not be read: nothing shows that no account can change its verification keys`,
            pt: `não deu para ler a lista de papéis do verificador ${problem.verifier} do token ${t}: nada mostra que nenhuma conta pode trocar as chaves de verificação`,
          }
        : {
            en: `the verifier ${problem.verifier} of the token ${t} holds accounts in the roles ${problem.roles.join(", ")}, which can change its verification keys`,
            pt: `o verificador ${problem.verifier} do token ${t} tem contas nos papéis ${problem.roles.join(", ")}, que podem trocar as chaves de verificação`,
          };
    case "verifier-keys":
      return {
        en: `the verifier ${problem.verifier} of the token ${t} does not hold the SDK's verification keys (circuits ${problem.circuits.join(", ")}): its proofs prove nothing`,
        pt: `o verificador ${problem.verifier} do token ${t} não guarda as chaves de verificação do SDK (circuitos ${problem.circuits.join(", ")}): as provas dele não provam nada`,
      };
  }
}
