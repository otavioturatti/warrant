/**
 * npm run costs: what Warrant costs on the testnet, measured, and on the
 * mainnet, simulated. Read-only on both networks: nothing is signed or sent.
 *
 *   1. Reads the fee settings of both networks (ConfigSetting entries) and
 *      computes each one's rent rate per KB from the size of its live state.
 *   2. Fetches, from the testnet RPC, every Warrant transaction of the recorded
 *      demo (fixtures/demo/snapshot.json) and of the testnet evidence
 *      (contracts/warrant/evidence/testnet-pop*.json, with the run that
 *      uploaded the current pinned wasm), recomputes its
 *      non-refundable fee and its rent from its resources and storage changes
 *      (packages/tools/src/fees.ts), and recovers the rent rate it paid; a
 *      transaction whose fee the model cannot reproduce to the stroop is marked.
 *   3. Prices the same transactions with the mainnet settings, as a range
 *      (fees.ts, mainnetRent).
 *   4. Simulates on the mainnet RPC (simulateTransaction, unsigned) the upload
 *      of the pinned Warrant wasm, the extension of a code entry that both
 *      networks hold (the v0.8.0 token wasm), and grant_role on Remura's
 *      registry (the adoption step of npm run check-mainnet).
 *
 * Usage: npm run costs [-- --write]
 * With --write it saves contracts/warrant/evidence/costs-mainnet.json.
 * The testnet RPC keeps transactions for a limited time (about 7 days): older
 * ones are reported as unavailable.
 */

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { Account, Operation, TransactionBuilder, rpc, xdr } from "@stellar/stellar-sdk";
import { TESTNET } from "@warrant/chain";

import { LivePort, PLACEHOLDER_WARRANT, REMURA } from "./check-mainnet.js";
import { mainnetRent, nonRefundableFee, rentFee, rentRateRange, rentRatePer1Kb, type FeeParams, type RentChange } from "./fees.js";
import { REPO_ROOT, warrantPin, wasmBytes } from "./infra.js";

const MAINNET_RPC = "https://mainnet.sorobanrpc.com";
const MAINNET = "Public Global Stellar Network ; September 2015";
const NULL_ACCOUNT = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const LEDGERS_30_DAYS = 518_400;
const OUT = join(REPO_ROOT, "contracts/warrant/evidence/costs-mainnet.json");

const sha = (b: Buffer): string => createHash("sha256").update(b).digest("hex");

// ---------------------------------------------------------------- settings

const SETTINGS = [
  "configSettingContractComputeV0",
  "configSettingContractLedgerCostV0",
  "configSettingContractLedgerCostExtV0",
  "configSettingContractHistoricalDataV0",
  "configSettingContractEventsV0",
  "configSettingContractBandwidthV0",
  "configSettingStateArchival",
  "configSettingLiveSorobanStateSizeWindow",
] as const;

/** The fee settings of a network, read now. */
export async function readParams(server: rpc.Server): Promise<{ ledger: number; params: FeeParams }> {
  const keys = SETTINGS.map((id) => xdr.LedgerKey.configSetting(new xdr.LedgerKeyConfigSetting({ configSettingId: (xdr.ConfigSettingId as unknown as Record<string, () => xdr.ConfigSettingId>)[id]!() })));
  const res = await server.getLedgerEntries(...keys);
  const by = new Map<string, xdr.ConfigSettingEntry>(res.entries.map((e) => [e.val.configSetting().switch().name, e.val.configSetting()]));
  const get = (n: string) => {
    const v = by.get(n);
    if (!v) throw new Error(`setting ${n} not found`);
    return v;
  };
  const big = (x: { toString(): string }) => BigInt(x.toString());
  const compute = get("configSettingContractComputeV0").contractCompute();
  const ledger = get("configSettingContractLedgerCostV0").contractLedgerCost();
  const ext = get("configSettingContractLedgerCostExtV0").contractLedgerCostExt();
  const arch = get("configSettingStateArchival").stateArchivalSettings();
  const window = get("configSettingLiveSorobanStateSizeWindow").liveSorobanStateSizeWindow().map(big);
  return {
    ledger: res.latestLedger,
    params: {
      feePerInstructionIncrement: big(compute.feeRatePerInstructionsIncrement()),
      feeDiskReadEntry: big(ledger.feeDiskReadLedgerEntry()),
      feeWriteEntry: big(ledger.feeWriteLedgerEntry()),
      feeDiskRead1Kb: big(ledger.feeDiskRead1Kb()),
      feeWrite1Kb: big(ext.feeWrite1Kb()),
      feeHistorical1Kb: big(get("configSettingContractHistoricalDataV0").contractHistoricalData().feeHistorical1Kb()),
      feeEvents1Kb: big(get("configSettingContractEventsV0").contractEvents().feeContractEvents1Kb()),
      feeTxSize1Kb: big(get("configSettingContractBandwidthV0").contractBandwidth().feeTxSize1Kb()),
      stateTarget: big(ledger.sorobanStateTargetSizeBytes()),
      rentLow: big(ledger.rentFee1KbSorobanStateSizeLow()),
      rentHigh: big(ledger.rentFee1KbSorobanStateSizeHigh()),
      growthFactor: BigInt(ledger.sorobanStateRentFeeGrowthFactor()),
      persistentDenominator: big(arch.persistentRentRateDenominator()),
      temporaryDenominator: big(arch.tempRentRateDenominator()),
      stateSize: window.reduce((a, b) => a + b, 0n) / BigInt(window.length),
      minPersistentTtl: arch.minPersistentTtl(),
      minTemporaryTtl: arch.minTemporaryTtl(),
      maxEntryTtl: arch.maxEntryTtl(),
    },
  };
}

// ---------------------------------------------------------------- transactions

export interface TxSource {
  source: string;
  hash: string;
  what: string;
}

export interface TxCost extends TxSource {
  ledger: number | null;
  feeCharged: string | null;
  inclusionFee?: string;
  nonRefundable?: string;
  events?: string;
  rent?: string;
  /** The rent rate (stroops per KB) that reproduces the rent to the stroop (the lowest, for a small rent); null when the transaction paid no rent. */
  rentRate?: string | null;
  /** For a small rent, the highest rate that also reproduces it. */
  rentRateHigh?: string;
  rentReproduced?: boolean;
  /** The same storage changes at the testnet rate of the moment npm run costs ran. */
  rentAtCurrentRate?: string;
  /** The hash of the contract code entry this transaction created (a wasm upload). */
  codeWritten?: string;
  mainnet?: { low: string; high: string };
  note?: string;
}

/** Sizes and lifetimes of entries, followed through the transactions in ledger order. */
type Seen = Map<string, { size?: number; liveUntil?: number }>;

function entryKey(e: xdr.LedgerEntry): xdr.LedgerKey | null {
  const d = e.data();
  switch (d.switch().name) {
    case "contractData":
      return xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: d.contractData().contract(), key: d.contractData().key(), durability: d.contractData().durability() }));
    case "contractCode":
      return xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: d.contractCode().hash() }));
    default:
      return null;
  }
}

/** Everything fees.ts needs from one transaction, from its envelope and metadata. */
async function txCost(server: rpc.Server, t: TxSource, seen: Seen, codeSizes: Map<string, number>, test: FeeParams, main: FeeParams, rateNow: bigint): Promise<TxCost> {
  const r = await server.getTransaction(t.hash);
  if (r.status !== "SUCCESS") return { ...t, ledger: null, feeCharged: null, note: r.status === "NOT_FOUND" ? "not available from the testnet RPC (outside its retention window)" : r.status };
  const env = r.envelopeXdr;
  const tx = env.switch().name === "envelopeTypeTxFeeBump" ? env.feeBump().tx().innerTx().v1().tx() : env.v1().tx();
  const fee = r.resultXdr.feeCharged().toString();
  const data = tx.ext().switch() === 1 ? (tx.ext().value() as xdr.SorobanTransactionData) : null;
  if (!data) return { ...t, ledger: r.ledger, feeCharged: fee, note: "not a Soroban transaction" };
  const meta = r.resultMetaXdr as unknown as { switch(): number; v3(): Meta; v4(): Meta };
  const m = meta.switch() === 4 ? meta.v4() : meta.v3();
  const sm = m.sorobanMeta();
  const smx = sm?.ext();
  if (!smx || smx.switch() !== 1) return { ...t, ledger: r.ledger, feeCharged: fee, note: "no fee breakdown in the metadata" };
  const nonRef = BigInt(smx.v1().totalNonRefundableResourceFeeCharged().toString());
  const refund = BigInt(smx.v1().totalRefundableResourceFeeCharged().toString());
  const rent = BigInt(smx.v1().rentFeeCharged().toString());
  const res = data.resources();
  const fp = res.footprint();
  const keys = [...fp.readOnly(), ...fp.readWrite()];
  const classic = keys.filter((k) => !["contractData", "contractCode"].includes(k.switch().name)).length;
  const recomputed = nonRefundableFee({ instructions: res.instructions(), diskReadEntries: classic, writeEntries: fp.readWrite().length, diskReadBytes: res.diskReadBytes(), writeBytes: res.writeBytes(), txSize: env.toXDR().length }, test);

  // Storage changes: data entries before (state) and after (created, updated), TTL entries likewise.
  const changes = m.operations()[0]?.changes() ?? [];
  const before = new Map<string, number>(), after = new Map<string, number>(), ttlBefore = new Map<string, number>(), ttlAfter = new Map<string, number>();
  for (const c of changes) {
    const kind = c.switch().name;
    if (kind === "ledgerEntryRemoved") continue;
    const e = c.value() as xdr.LedgerEntry;
    if (e.data().switch().name === "ttl") {
      const kh = e.data().ttl().keyHash().toString("hex");
      (kind === "ledgerEntryState" ? ttlBefore : ttlAfter).set(kh, e.data().ttl().liveUntilLedgerSeq());
      continue;
    }
    const k = entryKey(e);
    if (!k) continue;
    (kind === "ledgerEntryState" ? before : after).set(sha(k.toXDR()), e.toXDR().length);
  }
  const rows: RentChange[] = [];
  let unknown = "";
  for (const k of keys) {
    const n = k.switch().name;
    if (n !== "contractData" && n !== "contractCode") continue;
    const kh = sha(k.toXDR());
    const code = n === "contractCode";
    const written = after.has(kh);
    const extended = ttlAfter.has(kh);
    if (!written && !extended) continue;
    const prior = seen.get(kh) ?? {};
    let oldSize = before.get(kh) ?? (written ? 0 : (prior.size ?? -1));
    let newSize = after.get(kh) ?? oldSize;
    if (code) {
      const s = codeSizes.get(k.contractCode().hash().toString("hex"));
      if (s === undefined) unknown = "a code entry whose in-memory size is not known here";
      else {
        oldSize = before.has(kh) || !written ? s : 0;
        newSize = s;
      }
    }
    if (!code && newSize < 0) {
      const live = (await server.getLedgerEntries(k)).entries[0];
      if (live) newSize = oldSize = new xdr.LedgerEntry({ lastModifiedLedgerSeq: live.lastModifiedLedgerSeq ?? 0, data: live.val, ext: new xdr.LedgerEntryExt(0) }).toXDR().length;
    }
    const isNew = !before.has(kh) && written && !ttlBefore.has(kh) && prior.liveUntil === undefined;
    let oldLiveUntil = isNew ? 0 : (ttlBefore.get(kh) ?? prior.liveUntil ?? 0);
    if (!isNew && oldLiveUntil === 0) {
      const live = (await server.getLedgerEntries(k)).entries[0];
      oldLiveUntil = live?.liveUntilLedgerSeq ?? 0;
      if (!unknown) unknown = "an entry whose earlier lifetime is read as it is today";
    }
    const newLiveUntil = ttlAfter.get(kh) ?? oldLiveUntil;
    rows.push({ persistent: code || k.contractData().durability().name === "persistent", code, oldSize: isNew ? 0 : oldSize, newSize, oldLiveUntil, newLiveUntil });
    seen.set(kh, { size: newSize, liveUntil: newLiveUntil });
  }
  const noRent = rent === 0n && rentFee(rows, 1_000_000n, r.ledger, test) === 0n;
  const band = noRent ? null : rentRateRange(rows, r.ledger, rent, test);
  const rate = noRent ? 0n : (band?.low ?? null);
  const events = refund - rent;
  const inclusion = BigInt(fee) - nonRef - refund;
  const mr = mainnetRent(rows, r.ledger, main);
  const rest = nonRefundableFee({ instructions: res.instructions(), diskReadEntries: classic, writeEntries: fp.readWrite().length, diskReadBytes: res.diskReadBytes(), writeBytes: res.writeBytes(), txSize: env.toXDR().length }, main) + events + inclusion;
  const notes = [recomputed !== nonRef ? `non-refundable fee recomputed as ${recomputed}, charged ${nonRef}` : "", rate === null ? `rent not reproduced${unknown ? ` (${unknown})` : ""}` : ""].filter(Boolean);
  const uploaded = fp.readWrite().find((k) => k.switch().name === "contractCode" && after.has(sha(k.toXDR())) && !before.has(sha(k.toXDR())));
  return {
    ...t,
    ledger: r.ledger,
    feeCharged: fee,
    inclusionFee: inclusion.toString(),
    nonRefundable: nonRef.toString(),
    events: events.toString(),
    rent: rent.toString(),
    rentRate: rate === null || rate === 0n ? null : rate.toString(),
    ...(band && band.high !== band.low ? { rentRateHigh: band.high.toString() } : {}),
    rentReproduced: rate !== null,
    rentAtCurrentRate: rentFee(rows, rateNow, r.ledger, test).toString(),
    mainnet: { low: (rest + mr.low).toString(), high: (rest + mr.high).toString() },
    ...(uploaded ? { codeWritten: uploaded.contractCode().hash().toString("hex") } : {}),
    ...(notes.length ? { note: notes.join("; ") } : {}),
  };
}
type Num = { toString(): string };
type Meta = {
  operations(): { changes(): xdr.LedgerEntryChange[] }[];
  sorobanMeta(): { ext(): { switch(): number; v1(): { totalNonRefundableResourceFeeCharged(): Num; totalRefundableResourceFeeCharged(): Num; rentFeeCharged(): Num } } } | null;
};

// ---------------------------------------------------------------- sources

const read = (p: string): unknown => JSON.parse(readFileSync(join(REPO_ROOT, p), "utf8"));

/**
 * The guardian-process evidence in which the operator uploaded the current
 * pinned Warrant wasm: the testnet upload of the current build, its first
 * instance, its key ceremony and its proof of possession. Null if no run
 * uploaded that wasm.
 */
export function currentBuildSource(root = REPO_ROOT): string | null {
  const pin = warrantPin(root);
  const dir = join(root, "contracts/warrant/evidence");
  for (const f of readdirSync(dir).filter((x) => /^testnet-pop-guardians.*\.json$/.test(x)).sort()) {
    const e = JSON.parse(readFileSync(join(dir, f), "utf8")) as { warrant?: { wasmSha256?: string }; transactions?: { what: string }[] };
    if (e.warrant?.wasmSha256 === pin.sha256 && e.transactions?.some((t) => t.what === "Warrant wasm uploaded")) return `contracts/warrant/evidence/${f}`;
  }
  return null;
}

/** The Warrant transactions of the recorded demo and of the testnet evidence. */
export function sources(): TxSource[] {
  const out: TxSource[] = [];
  const snap = read("fixtures/demo/snapshot.json") as { txs: { hash: string; fn: string; label?: string }[] };
  const warrantFns = /^(grant_role|post_dkg|post_dkg_shares|confirm_dkg|propose_authority|approve_authority|open_warrant|approve|deliver|request_extension|extend|flag_late|reveal_scope|publish_delivery|challenge_item)$/;
  for (const t of snap.txs) {
    if (warrantFns.test(t.fn) || (t.fn === "create contract" && /warrant/i.test(t.label ?? ""))) out.push({ source: "fixtures/demo/snapshot.json", hash: t.hash, what: `${t.fn}${t.label ? `: ${t.label}` : ""}` });
  }
  const pop = read("contracts/warrant/evidence/testnet-pop.json") as { transactions: { hash: string; what: string }[]; costs: Record<string, { hash?: string }> };
  for (const [k, v] of Object.entries(pop.costs)) if (v.hash) out.push({ source: "contracts/warrant/evidence/testnet-pop.json", hash: v.hash, what: k });
  for (const t of pop.transactions) if (!/registry wasm uploaded|registry deployed|token deployed/.test(t.what)) out.push({ source: "contracts/warrant/evidence/testnet-pop.json", hash: t.hash, what: t.what });
  for (const f of ["testnet-pop-guardians", "testnet-pop-silent"]) {
    const p = `contracts/warrant/evidence/${f}.json`;
    if (!existsSync(join(REPO_ROOT, p))) continue;
    const e = read(p) as { transactions: { hash: string; what: string }[] };
    for (const t of e.transactions) if (!/registry deployed|token deployed|wasm (uploaded|restored)/.test(t.what)) out.push({ source: p, hash: t.hash, what: t.what });
  }
  const cur = currentBuildSource();
  if (cur) {
    const e = read(cur) as { transactions: { hash: string; what: string }[] };
    for (const t of e.transactions) if (!/registry deployed|token deployed|wasm restored/.test(t.what)) out.push({ source: cur, hash: t.hash, what: t.what });
  }
  const unique = new Map(out.map((t) => [t.hash, t]));
  return [...unique.values()];
}

// ---------------------------------------------------------------- groups

interface Pick {
  source: string;
  match: RegExp;
  times?: number;
  count?: number;
}
const SNAP = "fixtures/demo/snapshot.json";
const POP = "contracts/warrant/evidence/testnet-pop.json";
const GUARD = "contracts/warrant/evidence/testnet-pop-guardians.json";
const SILENT = "contracts/warrant/evidence/testnet-pop-silent.json";
const CUR = currentBuildSource();
/** The runs of the current build's own upload, first instance, key ceremony and proof of possession, when its evidence holds them. */
const current = (picks: Pick[]) => (CUR ? [{ run: `guardian processes, ${warrantPin().name} (#983)`, picks }] : []);

/** What a reader asks about, each measured in one or more runs. */
const GROUPS: { id: string; what: string; extends?: true; runs: { run: string; picks: Pick[] }[] }[] = [
  { id: "upload", what: "Upload the Warrant wasm", runs: [{ run: "demo:pop", picks: [{ source: POP, match: /^wasmUpload$/ }] }, ...current([{ source: CUR!, match: /^Warrant wasm uploaded$/ }])] },
  { id: "deployFirst", what: "First instance right after the upload (its constructor extends the wasm to 30 days)", runs: [{ run: "demo:pop", picks: [{ source: POP, match: /^Warrant deployed/ }] }, ...current([{ source: CUR!, match: /^deployed C/ }])] },
  {
    id: "adopt",
    what: "Adopt: deploy an instance from a live wasm, then grant_role (v0.8.0 registry) or bind_auditor (#983 registry)",
    runs: [
      { run: "recorded demo (v0.8.0)", picks: [{ source: SNAP, match: /^create contract/ }, { source: SNAP, match: /^grant_role/ }] },
      { run: "guardian processes (#983)", picks: [{ source: GUARD, match: /^deployed C/ }, { source: GUARD, match: /bind_auditor/ }] },
    ],
  },
  {
    id: "dkg",
    what: "Create the key: all DKG transactions of the three guardians",
    runs: [
      { run: "recorded demo (v0.8.0)", picks: [{ source: SNAP, match: /^(post_dkg|post_dkg_shares|confirm_dkg)\b/, count: 9 }] },
      { run: "demo:pop (#983)", picks: [{ source: POP, match: /: DKG /, count: 9 }] },
      { run: "guardian processes (#983)", picks: [{ source: GUARD, match: /DKG round|Rodada|Shares received|Parcelas recebidas/, count: 9 }] },
      ...current([{ source: CUR!, match: /DKG round|Rodada|Shares received|Parcelas recebidas/, count: 9 }]),
    ],
  },
  {
    id: "pop",
    what: "Proof of possession of the key (#983 registry only): two commitments, two responses",
    runs: [
      { run: "guardian processes (#983)", picks: [{ source: GUARD, match: /Proof of possession|Prova de posse/, count: 4 }] },
      // In the current client the response that completes the proof says that the group key was created.
      ...current([{ source: CUR!, match: /Proof of possession|Prova de posse|^group key created/, count: 4 }]),
    ],
  },
  {
    id: "authority",
    what: "Register an authority (once per authority): its key with a proof of possession, endorsed by two guardians",
    runs: [
      { run: "recorded demo", picks: [{ source: SNAP, match: /^(propose_authority|approve_authority)\b/, count: 3 }] },
      { run: "demo:pop", picks: [{ source: POP, match: /propose_authority|endorse the authority/, count: 3 }] },
    ],
  },
  {
    id: "warrant",
    what: "One honest warrant of one transfer: open, two approvals, two deliveries, scope revealed, two publications",
    runs: [
      { run: "recorded demo", picks: [{ source: SNAP, match: /^(open_warrant|approve|deliver|reveal_scope)\b/, count: 6 }, { source: SNAP, match: /^publish_delivery: the authority publishes delivery 1/, times: 2 }] },
      { run: "demo:pop", picks: [{ source: POP, match: /open_warrant|: approve$|: deliver$|publication of warrant/, count: 8 }] },
    ],
  },
  { id: "extension", what: "Move the notice date: the authority's request and two votes", runs: [{ run: "recorded demo", picks: [{ source: SNAP, match: /^(request_extension|extend)\b/, count: 3 }] }] },
  { id: "challenge", what: "challenge_item: the contract recomputes one published proof", runs: [{ run: "recorded demo", picks: [{ source: SNAP, match: /^challenge_item/ }] }] },
  { id: "instance30", what: "Keep an instance alive 30 more days", extends: true, runs: [{ run: "demo:pop", picks: [{ source: POP, match: /^instanceKeepAlive30Days$/ }] }] },
  { id: "wasm30", what: "Keep the Warrant wasm alive 30 more days", extends: true, runs: [{ run: "demo:pop", picks: [{ source: POP, match: /^wasmKeepAlive30Days$/ }] }] },
  { id: "popRestart", what: "pop_restart after a silent signer (anyone, after an hour), in a short-lived instance (storage lifetimes of 17,280 ledgers)", runs: [{ run: "pop-silent", picks: [{ source: SILENT, match: /stood still|ficou parada/ }] }] },
];

export interface GroupRun {
  run: string;
  transactions: string[];
  testnetFee: string;
  /** The rent rates the transactions paid, recovered from their fees. */
  testnetRentRates: string[];
  /** The same transactions at the testnet rate of the moment of this run (rent scaled by rate, other parts unchanged); null if a rate is unknown. */
  testnetFeeAtCurrentRate: string | null;
  mainnet: { low: string; high: string };
  complete: boolean;
}

function groupRuns(costs: TxCost[]): { id: string; what: string; runs: GroupRun[] }[] {
  return GROUPS.map((g) => ({
    id: g.id,
    what: g.what,
    runs: g.runs
      .map((r) => {
        const picked: { c: TxCost; times: number }[] = [];
        let complete = true;
        for (const p of r.picks) {
          const hits = costs.filter((c) => c.source === p.source && p.match.test(c.what));
          if (hits.length === 0 || (p.count !== undefined && hits.length !== p.count)) complete = false;
          for (const c of hits) picked.push({ c, times: p.times ?? 1 });
        }
        const ok = picked.filter((x) => x.c.feeCharged !== null);
        if (ok.length !== picked.length) complete = false;
        const sum = (f: (c: TxCost) => bigint) => ok.reduce((a, x) => a + f(x.c) * BigInt(x.times), 0n);
        const known = ok.every((x) => x.c.rentReproduced);
        const atNow = known ? sum((c) => BigInt(c.feeCharged!) - BigInt(c.rent!) + BigInt(c.rentAtCurrentRate!)) : null;
        return {
          run: r.run,
          transactions: ok.map((x) => (x.times > 1 ? `${x.c.hash} (x${x.times})` : x.c.hash)),
          testnetFee: sum((c) => BigInt(c.feeCharged!)).toString(),
          testnetRentRates: [...new Set(ok.filter((x) => x.c.rentRate !== null).map((x) => (!x.c.rentReproduced ? "not reproduced" : x.c.rentRateHigh ? `${x.c.rentRate} to ${x.c.rentRateHigh}` : x.c.rentRate!)))],
          testnetFeeAtCurrentRate: atNow === null ? null : atNow.toString(),
          mainnet: { low: sum((c) => BigInt(c.mainnet![g.extends ? "high" : "low"])).toString(), high: sum((c) => BigInt(c.mainnet!.high)).toString() },
          complete: complete && ok.length > 0,
        };
      })
      .filter((r) => r.transactions.length > 0),
  })).filter((g) => g.runs.length > 0);
}

// ---------------------------------------------------------------- simulations

const unsigned = (pass: string, op: xdr.Operation, data?: xdr.SorobanTransactionData) => {
  const b = new TransactionBuilder(new Account(NULL_ACCOUNT, "0"), { fee: "100", networkPassphrase: pass }).addOperation(op).setTimeout(60);
  if (data) b.setSorobanData(data);
  return b.build();
};
const codeKey = (h: string) => xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(h, "hex") }));

/** extendFootprintTtl of one code entry, simulated: the fee for the ledgers it would add. */
async function simulateExtend(server: rpc.Server, pass: string, hash: string, extendTo: number) {
  const key = codeKey(hash);
  const live = (await server.getLedgerEntries(key)).entries[0];
  if (!live) return { present: false as const };
  const data = new xdr.SorobanTransactionData({ ext: new xdr.SorobanTransactionDataExt(0), resources: new xdr.SorobanResources({ footprint: new xdr.LedgerFootprint({ readOnly: [key], readWrite: [] }), instructions: 0, diskReadBytes: 0, writeBytes: 0 }), resourceFee: new xdr.Int64(0) });
  const sim = await server.simulateTransaction(unsigned(pass, Operation.extendFootprintTtl({ extendTo }), data));
  if (rpc.Api.isSimulationError(sim)) return { present: true as const, error: sim.error.split("\n")[0]!.slice(0, 160) };
  return { present: true as const, liveUntil: live.liveUntilLedgerSeq!, latestLedger: sim.latestLedger, ledgersAdded: sim.latestLedger + extendTo - live.liveUntilLedgerSeq!, minResourceFee: String(sim.minResourceFee) };
}

// ---------------------------------------------------------------- main

export async function measure(say: (s: string) => void): Promise<Record<string, unknown>> {
  const T = new rpc.Server(TESTNET.rpcUrl);
  const M = new rpc.Server(MAINNET_RPC);
  if ((await M.getNetwork()).passphrase !== MAINNET) throw new Error(`${MAINNET_RPC} is not the mainnet`);
  const [t, m] = await Promise.all([readParams(T), readParams(M)]);
  const rt = rentRatePer1Kb(t.params), rm = rentRatePer1Kb(m.params);
  say(`testnet ledger ${t.ledger}: state ${(Number(t.params.stateSize) / 1e9).toFixed(2)} GB, rent rate ${rt} stroops per KB, minimum persistent TTL ${t.params.minPersistentTtl} ledgers`);
  say(`mainnet ledger ${m.ledger}: state ${(Number(m.params.stateSize) / 1e9).toFixed(2)} GB, rent rate ${rm} stroops per KB, minimum persistent TTL ${m.params.minPersistentTtl} ledgers`);

  // The pinned Warrant wasm, simulated as an upload on the mainnet (unsigned, not sent).
  const pin = warrantPin();
  const wasm = wasmBytes("warrant");
  const up = await M.simulateTransaction(unsigned(MAINNET, Operation.uploadContractWasm({ wasm: wasm.bytes })));
  if (rpc.Api.isSimulationError(up)) throw new Error(`mainnet upload simulation failed: ${up.error}`);
  const upRes = up.transactionData.build().resources();
  const upTx = TransactionBuilder.cloneFrom(unsigned(MAINNET, Operation.uploadContractWasm({ wasm: wasm.bytes })), { fee: "100", sorobanData: up.transactionData.build() }).build();
  const upNonRef = nonRefundableFee({ instructions: upRes.instructions(), diskReadEntries: 0, writeEntries: upRes.footprint().readWrite().length, diskReadBytes: upRes.diskReadBytes(), writeBytes: upRes.writeBytes(), txSize: upTx.toEnvelope().toXDR().length + 72 }, m.params);
  say(`mainnet: uploading the Warrant wasm (${wasm.bytes.length} bytes, sha256 ${wasm.sha256.slice(0, 8)}) simulates at ${up.minResourceFee} stroops`);

  // The same code entry on both networks: the v0.8.0 token wasm, extended toward the maximum TTL; and the Warrant wasm on the testnet.
  const tokenHash = wasmBytes("token").sha256;
  const tokenTest = await simulateExtend(T, TESTNET.passphrase, tokenHash, t.params.maxEntryTtl - 1);
  const tokenMain = await simulateExtend(M, MAINNET, tokenHash, m.params.maxEntryTtl - 1);
  const warrantTest = await simulateExtend(T, TESTNET.passphrase, pin.sha256, t.params.maxEntryTtl - 1);

  // The testnet transactions, in ledger order, so entry sizes and lifetimes carry over.
  const list = sources();
  const order = await Promise.all(list.map(async (s) => ({ s, at: await T.getTransaction(s.hash).then((r) => (r.status === "SUCCESS" ? [r.ledger, r.applicationOrder] : [Infinity, 0])) })));
  order.sort((a, b) => a.at[0]! - b.at[0]! || a.at[1]! - b.at[1]!);
  const pass = async (codeSizes: Map<string, number>) => {
    const seen: Seen = new Map();
    const out: TxCost[] = [];
    for (const { s } of order) out.push(await txCost(T, s, seen, codeSizes, t.params, m.params, rt));
    return out;
  };
  // First pass without code entries; then the size the host bills for each Warrant code entry these runs uploaded (its XDR
  // plus the memory of the parsed module), solved from its upload with the rate of the nearest transaction, and every
  // transaction again with them. The figures of the code entry below are those of the current pinned wasm.
  let costs = await pass(new Map());
  const sizes = new Map<string, number>();
  for (const up of costs.filter((c) => c.codeWritten && c.ledger !== null && c.rent)) {
    const near = costs.filter((c) => c.rentReproduced && c.rentRate && c.ledger !== null).sort((a, b) => Math.abs(a.ledger! - up.ledger!) - Math.abs(b.ledger! - up.ledger!))[0];
    const rate = near ? BigInt(near.rentRate!) : null;
    if (!rate) continue;
    const rent = BigInt(up.rent!);
    const at = (size: number) => rentFee([{ persistent: true, code: true, oldSize: 0, newSize: size, oldLiveUntil: 0, newLiveUntil: t.params.minPersistentTtl }], rate, 1, t.params);
    const guess = Number(((rent - (t.params.feeWriteEntry + 21n)) * 3n * 1024n * t.params.persistentDenominator) / (rate * BigInt(t.params.minPersistentTtl)));
    for (let d = -5; d <= 5; d += 1) if (at(guess + d) === rent) { sizes.set(up.codeWritten!, guess + d); break; }
  }
  if (sizes.size > 0) costs = await pass(sizes);
  const codeSize = sizes.get(pin.sha256) ?? null;
  const upload = costs.find((c) => c.codeWritten === pin.sha256 && c.ledger !== null);
  const exact = costs.filter((c) => c.rentReproduced).length;
  const available = costs.filter((c) => c.feeCharged !== null).length;
  const billed = [...sizes].map(([h, s]) => `${h.slice(0, 8)} as ${s}`).join(", ") || "none solved";
  say(`testnet: ${costs.length} transactions, ${available} available from the RPC, rent reproduced to the stroop for ${exact}; Warrant code entries billed: ${billed}`);

  // What a simulation asks for and what the network charged: the refundable part (rent and events) is asked with a margin and the rest refunded.
  const margins: number[] = [];
  for (const { s } of order) {
    const r = await T.getTransaction(s.hash);
    if (r.status !== "SUCCESS") continue;
    const c = costs.find((x) => x.hash === s.hash)!;
    const data = r.envelopeXdr.v1().tx().ext().value() as xdr.SorobanTransactionData | undefined;
    if (!data || !c.rent || BigInt(c.rent) + BigInt(c.events!) < 1_000_000n) continue;
    const declared = BigInt(data.resourceFee().toString()) - BigInt(c.nonRefundable!);
    margins.push(Number((declared * 10000n) / (BigInt(c.rent) + BigInt(c.events!))) / 10000);
  }
  margins.sort((a, b) => a - b);

  // The mainnet upload: what the transaction must offer (the simulation) and what the network would charge (rent of the billed size, no margin).
  const rentFor = (p: FeeParams, rate: bigint, ledgers: number, isNew = false) =>
    codeSize === null ? null : rentFee([{ persistent: true, code: true, oldSize: isNew ? 0 : codeSize, newSize: codeSize, oldLiveUntil: isNew ? 0 : 1_000_000, newLiveUntil: isNew ? ledgers : 1_000_000 + ledgers }], rate, 1, p);
  const upCharged = codeSize === null ? null : upNonRef + rentFor(m.params, rm, m.params.minPersistentTtl, true)! + 100n;

  // Remura's registry: grant_role, the adoption step, as npm run check-mainnet simulates it.
  const port = new LivePort();
  const admin = await port.read(REMURA.registry, "get_admin", []);
  const grant = "value" in admin && typeof admin.value === "string" ? await port.simulateGrant(REMURA.registry, PLACEHOLDER_WARRANT, admin.value) : null;

  const groups = groupRuns(costs);
  const perLedger = (x: typeof tokenTest) => ("ledgersAdded" in x && x.ledgersAdded && x.ledgersAdded > 0 ? Number(x.minResourceFee) / x.ledgersAdded : null);
  const tt = perLedger(tokenTest), tm = perLedger(tokenMain);
  return {
    takenAt: new Date().toISOString(),
    note: "npm run costs -- --write. Read-only: testnet transactions fetched from the testnet RPC; mainnet settings read and mainnet transactions only simulated (unsigned, not sent). Fees in stroops (1 XLM = 10,000,000 stroops). The mainnet range comes from packages/tools/src/fees.ts (mainnetRent): new entries pay the mainnet's minimum TTL, extensions of older entries are left out (low) or kept (high).",
    testnet: { rpc: TESTNET.rpcUrl, ledger: t.ledger, rentRatePer1Kb: rt.toString(), params: plain(t.params) },
    mainnet: { rpc: MAINNET_RPC, ledger: m.ledger, rentRatePer1Kb: rm.toString(), params: plain(m.params), rentRateFloorUntilStateBytes: "2000000000" },
    simulationMargin: {
      note: "resource fee a transaction declared (from its simulation) minus the non-refundable fee it was charged, divided by the refundable fee (rent and events) it was charged; transactions with at least 0.1 XLM of refundable fee",
      transactions: margins.length,
      min: margins[0] ?? null,
      max: margins.at(-1) ?? null,
    },
    warrantCode: {
      wasmSha256: pin.sha256,
      billedBytes: codeSize,
      billedBytesByCode: Object.fromEntries(sizes),
      note: "the size the host bills for rent for the code entry of the current pinned Warrant wasm: its XDR bytes plus the memory of the parsed module; solved from its testnet upload and checked on the other transactions that touch the code entry (rentReproduced). billedBytesByCode: the same for every Warrant wasm these runs uploaded",
      wasm30Days: { mainnet: rentFor(m.params, rm, LEDGERS_30_DAYS)?.toString() ?? null, testnetAtCurrentRate: rentFor(t.params, rt, LEDGERS_30_DAYS)?.toString() ?? null, note: "rent of 518,400 more ledgers for the billed size at each network's current rate; the extend transaction adds a few thousand stroops" },
      uploadTestnetAtCurrentRate: codeSize === null ? null : (rentFor(t.params, rt, t.params.minPersistentTtl, true)! + (upload ? BigInt(upload.nonRefundable!) + BigInt(upload.inclusionFee!) : 0n)).toString(),
    },
    simulations: {
      mainnetUpload: { wasmSha256: wasm.sha256, wasmBytes: wasm.bytes.length, minResourceFee: String(up.minResourceFee), instructions: upRes.instructions(), writeBytes: upRes.writeBytes(), nonRefundableEstimated: upNonRef.toString(), rentLedgers: m.params.minPersistentTtl, chargedEstimate: upCharged?.toString() ?? null, note: "minResourceFee is what the upload must offer; the network charges the non-refundable fee and the rent of the billed size (chargedEstimate) and refunds the rest" },
      warrantCodeExtendTestnet: warrantTest,
      tokenCodeExtend: { wasmSha256: tokenHash, testnet: tokenTest, mainnet: tokenMain, testnetOverMainnetPerLedger: tt && tm ? Math.round((tt / tm) * 100) / 100 : null },
      grantRoleOnRemuraRegistry: grant,
    },
    groups,
    transactions: costs,
  };
}

const plain = (o: object) => JSON.parse(JSON.stringify(o, (_k, v) => (typeof v === "bigint" ? v.toString() : v))) as unknown;

async function main(): Promise<void> {
  const out = await measure((l) => process.stdout.write(`${l}\n`));
  for (const g of out.groups as { what: string; runs: GroupRun[] }[]) {
    for (const r of g.runs) process.stdout.write(`  ${g.what} [${r.run}]: testnet ${r.testnetFee}, mainnet ${r.mainnet.low} to ${r.mainnet.high}${r.complete ? "" : " (incomplete)"}\n`);
  }
  if (process.argv.includes("--write")) {
    writeFileSync(OUT, `${JSON.stringify(out, null, 2)}\n`);
    process.stdout.write(`written: contracts/warrant/evidence/costs-mainnet.json\n`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e: Error) => {
    process.stderr.write(`npm run costs: ${e.message}\n`);
    process.exitCode = 1;
  });
}
