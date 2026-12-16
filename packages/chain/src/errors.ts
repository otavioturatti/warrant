/** Contract error codes (INTERFACE.md section 8) and their recognition in RPC messages. */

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
  const msg = err instanceof Error ? err.message : String(err);
  const code = contractErrorCode(msg);
  return code === null ? err : new ContractError(code, method);
}

export function isContractError(err: unknown, name: string): boolean {
  return err instanceof ContractError && err.errorName === name;
}
