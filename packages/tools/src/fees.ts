/**
 * The Soroban fee model, as soroban-env-host 30 computes it (src/fees.rs):
 * used by npm run costs to recompute the fees of testnet transactions and to
 * price the same storage changes with the mainnet's settings.
 *
 * A Soroban fee is the inclusion fee plus a resource fee. The resource fee
 * has a non-refundable part (instructions, ledger reads and writes,
 * transaction size), charged on the declared resources, and a refundable part
 * (contract events and rent), charged on what the transaction used. Rent is
 * paid for the ledgers an entry is kept alive, at a rate per KB that follows
 * the size of the network's live state; a code entry pays a third of that.
 * Pure functions, no network.
 */

/** The network settings the fees depend on (ConfigSetting entries). */
export interface FeeParams {
  feePerInstructionIncrement: bigint;
  feeDiskReadEntry: bigint;
  feeWriteEntry: bigint;
  feeDiskRead1Kb: bigint;
  feeWrite1Kb: bigint;
  feeHistorical1Kb: bigint;
  feeEvents1Kb: bigint;
  feeTxSize1Kb: bigint;
  /** State size at which the rent rate reaches rentHigh. */
  stateTarget: bigint;
  rentLow: bigint;
  rentHigh: bigint;
  growthFactor: bigint;
  persistentDenominator: bigint;
  temporaryDenominator: bigint;
  /** Average of the live Soroban state size window, in bytes. */
  stateSize: bigint;
  minPersistentTtl: number;
  minTemporaryTtl: number;
  maxEntryTtl: number;
}

/** Declared resources of a transaction, as the non-refundable fee counts them. */
export interface Resources {
  instructions: number;
  diskReadEntries: number;
  writeEntries: number;
  diskReadBytes: number;
  writeBytes: number;
  /** Size of the transaction envelope in bytes. */
  txSize: number;
}

/** One storage entry a transaction created, changed or kept alive (sizes as the host counts them for rent). */
export interface RentChange {
  persistent: boolean;
  code: boolean;
  /** 0 with oldLiveUntil 0: the entry is new. */
  oldSize: number;
  newSize: number;
  oldLiveUntil: number;
  newLiveUntil: number;
}

const TX_BASE_RESULT_SIZE = 300n;
const TTL_ENTRY_SIZE = 48n;
const INSTRUCTIONS_INCREMENT = 10_000n;
const KB = 1024n;
const MINIMUM_RENT_PER_1KB = 1000n;
const CODE_RENT_DISCOUNT = 3n;

const divCeil = (a: bigint, b: bigint): bigint => (b <= 0n ? a : a <= 0n ? -(-a / b) : (a + b - 1n) / b);
const perIncrement = (v: number | bigint, rate: bigint, inc: bigint): bigint => divCeil(BigInt(v) * rate, inc);

/** compute_rent_write_fee_per_1kb: stroops per KB of rent, from the network's state size. */
export function rentRatePer1Kb(p: FeeParams): bigint {
  const slope = p.rentHigh - p.rentLow;
  const target = p.stateTarget > 0n ? p.stateTarget : 1n;
  let fee: bigint;
  if (p.stateSize < p.stateTarget) fee = divCeil(slope * p.stateSize, target) + p.rentLow;
  else fee = p.rentHigh + divCeil(slope * (p.stateSize - p.stateTarget) * p.growthFactor, target);
  return fee > MINIMUM_RENT_PER_1KB ? fee : MINIMUM_RENT_PER_1KB;
}

/** compute_transaction_resource_fee, non-refundable part. */
export function nonRefundableFee(r: Resources, p: FeeParams): bigint {
  return (
    perIncrement(r.instructions, p.feePerInstructionIncrement, INSTRUCTIONS_INCREMENT) +
    p.feeDiskReadEntry * BigInt(r.diskReadEntries) +
    p.feeWriteEntry * BigInt(r.writeEntries) +
    perIncrement(r.diskReadBytes, p.feeDiskRead1Kb, KB) +
    perIncrement(r.writeBytes, p.feeWrite1Kb, KB) +
    perIncrement(BigInt(r.txSize) + TX_BASE_RESULT_SIZE, p.feeHistorical1Kb, KB) +
    perIncrement(r.txSize, p.feeTxSize1Kb, KB)
  );
}

/** The events part of the refundable fee. */
export const eventsFee = (bytes: number, p: FeeParams): bigint => perIncrement(bytes, p.feeEvents1Kb, KB);

const forSizeAndLedgers = (persistent: boolean, size: number, ledgers: number, rate: bigint, p: FeeParams): bigint =>
  divCeil(BigInt(size) * rate * BigInt(ledgers), KB * (persistent ? p.persistentDenominator : p.temporaryDenominator));

const isNew = (c: RentChange): boolean => c.oldSize === 0 && c.oldLiveUntil === 0;

/** compute_rent_fee: the rent of a transaction's storage changes at `rate` stroops per KB, in ledger `ledger`. */
export function rentFee(changes: readonly RentChange[], rate: bigint, ledger: number, p: FeeParams): bigint {
  let fee = 0n;
  let extended = 0n;
  for (const c of changes) {
    let f = 0n;
    const before = isNew(c) ? ledger - 1 : c.oldLiveUntil;
    if (c.newLiveUntil >= before) f += forSizeAndLedgers(c.persistent, c.newSize, c.newLiveUntil - before, rate, p);
    if (!isNew(c) && c.oldLiveUntil >= ledger && c.newSize >= c.oldSize) f += forSizeAndLedgers(c.persistent, c.newSize - c.oldSize, c.oldLiveUntil - ledger + 1, rate, p);
    if (c.code) f = divCeil(f, CODE_RENT_DISCOUNT);
    fee += f;
    if (c.oldLiveUntil < c.newLiveUntil) extended += 1n;
  }
  return fee + p.feeWriteEntry * extended + perIncrement(TTL_ENTRY_SIZE * extended, p.feeWrite1Kb, KB);
}

/** The smallest rate at which the rent of `changes` reaches `target`. */
function firstRateReaching(changes: readonly RentChange[], ledger: number, target: bigint, p: FeeParams): bigint {
  let lo = MINIMUM_RENT_PER_1KB;
  let hi = 1_000_000n;
  while (lo < hi) {
    const mid = (lo + hi) / 2n;
    if (rentFee(changes, mid, ledger, p) >= target) hi = mid;
    else lo = mid + 1n;
  }
  return lo;
}

/**
 * The rent rates that give a transaction's rent to the stroop: one rate when
 * the rent is large, a band when it is a few stroops (rounding up hides the
 * rate), null when no rate does.
 */
export function rentRateRange(changes: readonly RentChange[], ledger: number, charged: bigint, p: FeeParams): { low: bigint; high: bigint } | null {
  const low = firstRateReaching(changes, ledger, charged, p);
  if (rentFee(changes, low, ledger, p) !== charged) return null;
  return { low, high: firstRateReaching(changes, ledger, charged + 1n, p) - 1n };
}

/** The lowest rent rate that gives a transaction's rent to the stroop, or null if none does. */
export function impliedRentRate(changes: readonly RentChange[], ledger: number, charged: bigint, p: FeeParams): bigint | null {
  return rentRateRange(changes, ledger, charged, p)?.low ?? null;
}

/**
 * The rent the same storage changes would pay on the mainnet (`main`), as a
 * range, from a testnet transaction:
 *   - a new entry lives at least the mainnet minimum TTL (2,073,600 ledgers
 *     for a persistent entry in December 2026, against 120,960 on the
 *     testnet), so it pays max(testnet ledgers, that minimum);
 *   - an older entry that the testnet transaction kept alive may not need it
 *     on the mainnet, where entries start with that longer TTL: the low end
 *     leaves those extensions out, the high end keeps them;
 *   - an older entry that grows pays for its prepaid ledgers: the testnet
 *     ones at the low end, up to the mainnet minimum TTL at the high end.
 */
export function mainnetRent(changes: readonly RentChange[], ledger: number, main: FeeParams): { low: bigint; high: bigint } {
  const rate = rentRatePer1Kb(main);
  const low: RentChange[] = [];
  const high: RentChange[] = [];
  for (const c of changes) {
    if (isNew(c)) {
      const min = c.persistent ? main.minPersistentTtl : main.minTemporaryTtl;
      const ledgers = Math.min(Math.max(c.newLiveUntil - (ledger - 1), min), main.maxEntryTtl);
      const n = { ...c, newLiveUntil: ledger - 1 + ledgers };
      low.push(n);
      high.push(n);
      continue;
    }
    const prepaid = c.oldLiveUntil - ledger + 1;
    const min = c.persistent ? main.minPersistentTtl : main.minTemporaryTtl;
    const longest = prepaid < min ? ledger - 1 + min : c.oldLiveUntil;
    low.push({ ...c, newLiveUntil: c.oldLiveUntil });
    high.push({ ...c, oldLiveUntil: longest, newLiveUntil: longest + Math.max(0, c.newLiveUntil - c.oldLiveUntil) });
  }
  return { low: rentFee(low, rate, ledger, main), high: rentFee(high, rate, ledger, main) };
}
