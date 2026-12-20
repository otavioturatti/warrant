/**
 * Contract error codes (INTERFACE.md section 8) and their recognition in RPC
 * messages; errors of any shape as one readable line; which RPC failures are
 * worth trying again.
 */

import { NOT_PLAIN_WASM } from "./executable.js";

export const ERROR_NAMES: Readonly<Record<number, string>> = {
  1: "NotGuardian",
  2: "AlreadyPosted",
  3: "DkgIncomplete",
  4: "InvalidPoint",
  5: "KeyNotSet",
  6: "UnknownWarrant",
  7: "AlreadyVoted",
  8: "NotApproved",
  9: "NotApprover",
  10: "AlreadyDelivered",
  11: "BadProof",
  12: "KeyAlreadySet",
  13: "BadGuardians",
  14: "WrongEpoch",
  15: "DkgClosed",
  16: "NotPosted",
  17: "AlreadyConfirmed",
  18: "BadShares",
  19: "UnknownAuthority",
  20: "AuthorityExists",
  21: "AuthorityNotApproved",
  22: "Suspended",
  23: "BadTimes",
  24: "Expired",
  25: "AlreadyDecided",
  26: "NoticeNotReached",
  27: "ExtensionNotAllowed",
  28: "AlreadyRevealed",
  29: "ScopeMismatch",
  30: "TooManyItems",
  31: "ScopeNotRevealed",
  32: "NoDelivery",
  33: "AlreadyPublished",
  34: "BundleMismatch",
  35: "NoPublicTrail",
  36: "EnvelopeTooLarge",
  37: "NotLate",
  38: "BadProfile",
  39: "AuthorityActive",
  40: "AlreadyFlagged",
  41: "ExtensionNotRequested",
  42: "NoSuchItem",
  43: "AlreadyChallenged",
  44: "BadTtl",
  45: "AlreadyComplained",
  46: "NoComplaint",
  47: "AnswerWindowOpen",
  48: "ComplaintOpen",
  49: "WrongMode",
  50: "PopNotOpen",
  51: "NotSigner",
  52: "NonceReused",
  53: "Blamed",
  54: "PopSessionActive",
  55: "NoPopProof",
  56: "DkgActive",
  57: "Disqualified",
  58: "BadX25519",
  63: "UnknownGeneration",
  64: "ReshareActive",
  65: "WarrantsPending",
  66: "UnknownReshare",
  67: "ReshareClosed",
  68: "BadDealing",
  69: "BadDealerSet",
  70: "NotNewGuardian",
  71: "ReshareWindowOpen",
  72: "KeyMismatch",
  73: "ReshareNotApproved",
  74: "EarlierGeneration",
  75: "ReshareCooldown",
  76: "CardsMismatch",
};

export class ContractError extends Error {
  constructor(
    readonly code: number,
    readonly method: string,
  ) {
    super(`${method}: contract error ${code} (${ERROR_NAMES[code] ?? "unknown"})`);
    this.name = "ContractError";
  }

  get errorName(): string {
    return ERROR_NAMES[this.code] ?? "unknown";
  }
}

/** The contract error code inside an RPC simulation or diagnostic message, if any. */
export function contractErrorCode(message: string): number | null {
  const m = /Error\(Contract, #(\d+)\)/.exec(message);
  return m ? Number(m[1]) : null;
}

/** Turns an error from the RPC into a ContractError when it carries a contract error code. */
export function asContractError(err: unknown, method: string): unknown {
  const code = contractErrorCode(errorMessage(err));
  return code === null ? err : new ContractError(code, method);
}

/** A simulation that ran and failed on the ledger's state (a host error that is not a contract error, such as a missing contract). */
export class SimulationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SimulationError";
  }
}

/** An error the RPC answered as a JSON-RPC error object ({ code, message, data }), as an Error. */
export class RpcError extends Error {
  /** True when the call was already tried several times: an outer loop does not try it again. */
  readonly exhausted: boolean;
  constructor(
    message: string,
    readonly rpcCode?: number,
    options?: { cause?: unknown; exhausted?: boolean },
  ) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = "RpcError";
    this.exhausted = options?.exhausted === true;
  }
}

const MAX_JSON = 300;

/** JSON of any value: bigints as strings, cycles cut, at most MAX_JSON characters. */
function shortJson(v: unknown): string {
  const seen = new WeakSet<object>();
  let text: string | undefined;
  try {
    text = JSON.stringify(v, (_k, x: unknown) => {
      if (typeof x === "bigint") return x.toString();
      if (x !== null && typeof x === "object") {
        if (seen.has(x)) return "[circular]";
        seen.add(x);
      }
      return x;
    });
  } catch {
    text = undefined;
  }
  if (text === undefined) return "";
  return text.length > MAX_JSON ? `${text.slice(0, MAX_JSON)}...` : text;
}

function describeObject(o: object, depth: number): string {
  const r = o as { code?: unknown; message?: unknown; data?: unknown; error?: unknown };
  if (typeof r.message === "string" && r.message.length > 0) {
    const data = r.data === undefined ? "" : ` (${typeof r.data === "string" ? r.data : shortJson(r.data)})`;
    return `${typeof r.code === "number" ? `RPC error ${r.code}: ` : ""}${r.message}${data}`;
  }
  if (r.error !== undefined && depth < 3) return errorText(r.error, depth + 1);
  const json = shortJson(o);
  if (json && json !== "{}") return json;
  const name = (Object.getPrototypeOf(o) as { constructor?: { name?: string } } | null)?.constructor?.name;
  return `${name || "object"} without a message`;
}

function errorText(err: unknown, depth: number): string {
  if (err instanceof Error) {
    let m = err.message || err.name || "Error without a message";
    // An axios error carries the RPC's own answer in response.data.
    const answer = (err as { response?: { data?: { error?: unknown } } }).response?.data?.error;
    if (answer !== undefined && depth < 3) {
      const inner = errorText(answer, depth + 1);
      if (!m.includes(inner)) m += `: ${inner}`;
    }
    const cause = (err as { cause?: unknown }).cause;
    if (cause !== undefined && cause !== err && depth < 3) {
      const c = errorText(cause, depth + 1);
      if (!m.includes(c)) m += ` (${c})`;
    }
    return m;
  }
  if (typeof err === "string") return err || "empty error text";
  if (err === null || err === undefined) return `unknown error (${String(err)})`;
  if (typeof err === "object") return describeObject(err, depth);
  return String(err);
}

/**
 * What went wrong, as one readable line, whatever was thrown. The SDK's
 * JSON-RPC client throws the RPC's error object ({ code, message }) as it
 * is; String() of that is "[object Object]", which is never returned here.
 */
export function errorMessage(err: unknown): string {
  return errorText(err, 0);
}

/** An Error for anything thrown: Errors stay as they are; anything else becomes an RpcError with a readable message. */
export function toError(err: unknown, label?: string): Error {
  // stellar-sdk 14.6.1 decodes only executable types 0 (Wasm) and 1 (Stellar asset): name the newer one it met.
  const exe = /unknown ContractExecutableType member for value (-?\d+)/.exec(errorMessage(err));
  if (exe) {
    const text = `the RPC returned a contract instance whose executable has type ${exe[1]}, which stellar-sdk does not decode: it ${NOT_PLAIN_WASM}, so its code cannot be pinned`;
    return new Error(label ? `${label}: ${text}` : text, { cause: err });
  }
  if (err instanceof Error) return err;
  const text = errorMessage(err);
  const code = err !== null && typeof err === "object" && typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : undefined;
  return new RpcError(label && !text.startsWith(`${label}:`) ? `${label}: ${text}` : text, code, { cause: err });
}

/** JSON-RPC codes the Stellar RPC uses for an internal failure, a timeout or a cancelled request. */
const TRANSIENT_CODES = new Set([-32603, -32098, -32097, -32096]);
const TRANSIENT_TEXT =
  /time(d)? ?out|deadline exceeded|context canceled|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EPIPE|socket hang up|fetch failed|network error|status code (429|5\d\d)|HTTP (429|5\d\d)|too many requests|rate limit|TRY_AGAIN_LATER|try again later|retry later|queue full|txBadSeq|service unavailable|bad gateway|database is locked/i;

/**
 * Whether trying again later may succeed: a timeout, a lost connection, an
 * HTTP 5xx or 429, TRY_AGAIN_LATER, a full preflight queue ("retry later"),
 * a stale sequence number (txBadSeq), or the RPC's internal error. Never a contract error: those are decided by
 * the contract and come back the same. Never a call that already went
 * through its own retries.
 */
export function isTransient(err: unknown): boolean {
  if (err instanceof RpcError && err.exhausted) return false;
  const text = errorMessage(err);
  if (contractErrorCode(text) !== null) return false;
  const code = err !== null && typeof err === "object" ? (err as { code?: unknown; rpcCode?: unknown }).rpcCode ?? (err as { code?: unknown }).code : undefined;
  if (typeof code === "number" && TRANSIENT_CODES.has(code)) return true;
  return TRANSIENT_TEXT.test(text);
}

export function isContractError(err: unknown, name: string): boolean {
  return err instanceof ContractError && err.errorName === name;
}
