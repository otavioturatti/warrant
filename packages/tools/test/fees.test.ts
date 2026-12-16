/**
 * The Soroban fee model of packages/tools/src/fees.ts, the arithmetic of
 * soroban-env-host 30 (src/fees.rs), checked against transactions of the
 * testnet: the numbers below are the resources, the storage changes and the
 * fees charged of three transactions of contracts/warrant/evidence/
 * testnet-pop-guardians.json, read from their metadata.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { impliedRentRate, mainnetRent, nonRefundableFee, rentFee, rentRateRange, rentRatePer1Kb, type FeeParams, type RentChange } from "../src/fees.js";

/** The settings both networks had on 2026-12-16 (ConfigSetting entries); they differ in the four marked fields. */
const COMMON = {
  feePerInstructionIncrement: 3n,
  feeDiskReadEntry: 781n,
  feeWriteEntry: 1250n,
  feeDiskRead1Kb: 223n,
  feeWrite1Kb: 437n,
  feeHistorical1Kb: 2029n,
  feeEvents1Kb: 2500n,
  feeTxSize1Kb: 203n,
  rentLow: -17000n,
  rentHigh: 10000n,
  growthFactor: 5000n,
  persistentDenominator: 1215n,
  temporaryDenominator: 2430n,
  maxEntryTtl: 3_110_400,
};
const TESTNET: FeeParams = { ...COMMON, stateTarget: 7_000_000_000n, stateSize: 5_589_795_447n, minPersistentTtl: 120_960, minTemporaryTtl: 720 };
const MAINNET: FeeParams = { ...COMMON, stateTarget: 3_000_000_000n, stateSize: 1_721_216_370n, minPersistentTtl: 2_073_600, minTemporaryTtl: 17_280 };

const p = (o: Partial<RentChange>): RentChange => ({ persistent: true, code: false, oldSize: 0, newSize: 0, oldLiveUntil: 0, newLiveUntil: 0, ...o });

/** post_dkg of guardian 2 (130f2a93..., ledger 6,282,266): a new dealing and the DKG state growing by 8 bytes. */
const POST_DKG = { ledger: 6_282_266, rent: 807_086n, changes: [p({ newSize: 376, newLiveUntil: 6_800_666 }), p({ oldSize: 364, newSize: 372, oldLiveUntil: 9_392_663, newLiveUntil: 9_392_665 })] };
/** The bound deploy (73dab67e..., ledger 6,282,261): a trail entry at the maximum TTL and the instance at the working TTL. */
const DEPLOY = { ledger: 6_282_261, rent: 6_362_966n, changes: [p({ newSize: 356, newLiveUntil: 9_392_660 }), p({ newSize: 1216, newLiveUntil: 6_800_661 })] };
/** The last pop_respond (b56bc37b..., ledger 6,282,281): a read-only entry extended, two new entries, two grown. */
const RESPOND = {
  ledger: 6_282_281,
  rent: 3_760_648n,
  changes: [
    p({ oldSize: 132, newSize: 132, oldLiveUntil: 6_403_221, newLiveUntil: 6_800_681 }),
    p({ newSize: 160, newLiveUntil: 6_403_240 }),
    p({ oldSize: 512, newSize: 512, oldLiveUntil: 9_392_675, newLiveUntil: 9_392_680 }),
    p({ oldSize: 968, newSize: 1056, oldLiveUntil: 6_800_679, newLiveUntil: 6_800_681 }),
    p({ newSize: 292, newLiveUntil: 9_392_680 }),
  ],
};

test("the rent rate per KB follows the size of the network's state, with a floor of 1,000 stroops", () => {
  assert.equal(rentRatePer1Kb(TESTNET), 4561n, "testnet: 5.59 GB of a 7 GB target");
  assert.equal(rentRatePer1Kb(MAINNET), 1000n, "mainnet: 1.72 GB of a 3 GB target, below the floor");
  assert.equal(rentRatePer1Kb({ ...MAINNET, stateSize: 2_000_000_000n }), 1000n);
  assert.equal(rentRatePer1Kb({ ...MAINNET, stateSize: 2_100_000_000n }), 1900n);
  assert.equal(rentRatePer1Kb({ ...MAINNET, stateSize: 3_000_000_000n }), 10000n);
  assert.equal(rentRatePer1Kb({ ...MAINNET, stateSize: 3_000_000_300n }), 10014n, "past the target the slope is 5,000 times steeper: 300 bytes add 13.5, rounded up");
});

test("the non-refundable fee of three testnet transactions, to the stroop", () => {
  assert.equal(nonRefundableFee({ instructions: 128_799_023, diskReadEntries: 0, writeEntries: 2, diskReadBytes: 0, writeBytes: 748, txSize: 1076 }, TESTNET), 44_401n);
  assert.equal(nonRefundableFee({ instructions: 267_194_040, diskReadEntries: 0, writeEntries: 4, diskReadBytes: 0, writeBytes: 2020, txSize: 1076 }, TESTNET), 88_963n);
  assert.equal(nonRefundableFee({ instructions: 2_048_924, diskReadEntries: 0, writeEntries: 2, diskReadBytes: 0, writeBytes: 1572, txSize: 2148 }, TESTNET), 9_063n);
});

test("the rent of three testnet transactions, to the stroop, at the rate they paid", () => {
  for (const t of [POST_DKG, DEPLOY, RESPOND]) {
    assert.equal(rentFee(t.changes, 4554n, t.ledger, TESTNET), t.rent);
    assert.equal(impliedRentRate(t.changes, t.ledger, t.rent, TESTNET), 4554n, "the rate is recovered from the fee");
  }
  assert.equal(impliedRentRate(POST_DKG.changes, POST_DKG.ledger, POST_DKG.rent + 1n, TESTNET), null, "no rate gives a fee that is off by one");
});

test("a small rent fixes the rate only within a band: the wrong partial response of demo:pop (8eb36d31...)", () => {
  // One entry shrinks from 968 to 360 bytes and lives one more ledger: 1,271 stroops for the lifetime write, plus
  // ceil(360 x rate / 1,244,160), which is 2 for every rate from 3,457 to 6,912.
  const wrong = [p({ oldSize: 968, newSize: 360, oldLiveUntil: 6_794_752, newLiveUntil: 6_794_753 })];
  assert.deepEqual(rentRateRange(wrong, 6_276_353, 1273n, TESTNET), { low: 3457n, high: 6912n });
  assert.deepEqual(rentRateRange(POST_DKG.changes, POST_DKG.ledger, POST_DKG.rent, TESTNET), { low: 4554n, high: 4554n }, "a large rent fixes it");
  assert.equal(rentRateRange(POST_DKG.changes, POST_DKG.ledger, POST_DKG.rent + 1n, TESTNET), null);
});

test("a code entry pays a third of the rent of a data entry of the same size", () => {
  const data = rentFee([p({ newSize: 90_000, newLiveUntil: 1_000 + 120_959 })], 4000n, 1_000, TESTNET);
  const code = rentFee([p({ code: true, newSize: 90_000, newLiveUntil: 1_000 + 120_959 })], 4000n, 1_000, TESTNET);
  const ttlWrite = 1250n + 21n;
  assert.equal(code - ttlWrite, (data - ttlWrite + 2n) / 3n);
});

test("on the mainnet a new entry lives at least 2,073,600 ledgers and pays for them; an extension of an older entry may not happen", () => {
  // The deploy: the trail entry keeps the maximum TTL; the instance gets the mainnet minimum instead of 518,401 ledgers.
  const d = mainnetRent(DEPLOY.changes, DEPLOY.ledger, MAINNET);
  assert.equal(d.low, 890_000n + 2_026_667n + 2541n);
  assert.equal(d.high, d.low, "only new entries: no range");
  // post_dkg: the new dealing pays 2,073,600 ledgers; the DKG state (on the trail) grows by 8 bytes over the ledgers it had left.
  const k = mainnetRent(POST_DKG.changes, POST_DKG.ledger, MAINNET);
  const dealing = (376n * 1000n * 2_073_600n + 1_244_159n) / 1_244_160n;
  const extend2 = (372n * 1000n * 2n + 1_244_159n) / 1_244_160n;
  const topUp = (8n * 1000n * BigInt(9_392_663 - 6_282_266 + 1) + 1_244_159n) / 1_244_160n;
  assert.equal(k.high, dealing + extend2 + topUp + 2n * 1250n + 41n, "two TTL entries written: 2 x 1,250 + 96 bytes at 437 per KB");
  assert.equal(k.low, dealing + topUp + 1250n + 21n, "the low end leaves out the extension of the older entry");
  // A working entry that grows: on the mainnet it may have up to 2,073,600 prepaid ledgers to top up.
  const grow = [p({ oldSize: 968, newSize: 1056, oldLiveUntil: 6_800_679, newLiveUntil: 6_800_679 })];
  const g = mainnetRent(grow, 6_282_281, MAINNET);
  assert.equal(g.low, (88n * 1000n * BigInt(6_800_679 - 6_282_281 + 1) + 1_244_159n) / 1_244_160n);
  assert.equal(g.high, (88n * 1000n * 2_073_600n + 1_244_159n) / 1_244_160n);
});
