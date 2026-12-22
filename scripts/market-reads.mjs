#!/usr/bin/env node
/**
 * The mainnet reads behind the README's "Why now": the transaction by which
 * the admin account of Remura's confidential USDC pilot moved to 2-of-3
 * signing, and the amounts of Circle's USDC and PayPal's PYUSD on Stellar.
 *
 *   npm run market-reads              reads both and compares them with the recorded evidence
 *   npm run market-reads -- --write   reads both and records them in contracts/warrant/evidence/market-mainnet-dec22.json
 *
 * Read-only, no keys, signs nothing: everything comes from the public mainnet
 * Horizon, which must answer with the mainnet's network passphrase.
 *
 * Checked: the transaction succeeded, closed on Dec 13, 2026, its source is the
 * pilot's admin account (the get_admin of the pilot's contracts in
 * fixtures/mainnet/remura.json, read by npm run check-mainnet), and every
 * operation is a set_options on that account; together they set the master
 * key and two added signers to weight 1 and every threshold to 2. The account
 * as read now still has exactly those three signers of weight 1 and thresholds
 * of 2, last modified in that transaction's ledger: 2 of 3.
 *
 * The amounts: for each asset, Horizon's /assets record, and the total of its
 * account balances (every authorization state), contract balances, liquidity
 * pool reserves and claimable balances.
 *
 * Exit 0 when every check passes (and, without --write, the read matches the
 * recorded evidence apart from the time and the ledger; amounts drift as
 * people move money, so a changed amount is printed as a warning, not a
 * failure), 1 when a check fails or anything else differs, 2 when the read
 * could not run.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Networks } from "@stellar/stellar-sdk";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const EVIDENCE = "contracts/warrant/evidence/market-mainnet-dec22.json";

export const NETWORK = "mainnet";
export const HORIZON = "https://horizon.stellar.org";

/** The admin account of Remura's pilot (get_admin of its token and registry in fixtures/mainnet/remura.json). */
export const PILOT_ADMIN = "GCILSMVUOUEPYFNY5EDVBOL4P4YGELKZLMZOHL2VL5OD54NJG5BC5EZG";
export const SIGNING_TX = "f9bcdd2ba7847c7b2353ddcc289f50846c230ca75b5a06243b1057a1d03cf29b";
export const SIGNING_DAY = "2026-12-13";

export const ASSETS = {
  USDC: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
  PYUSD: "GDQE7IXJ4HUHV6RQHIUPRJSEZE4DRS5WY577O2FY6YQ5LVWZ7JZTU2V5",
};

const NOTE =
  "npm run market-reads -- --write. Read-only, from Horizon: the transaction, its operations and the admin account's current thresholds and signers; each asset's /assets record. ledger: Horizon's latest ledger at the read. total: balances (every authorization state) + contracts_amount + liquidity_pools_amount + claimable_balances_amount, in the asset's units as Horizon gives them.";

const STROOPS = 10_000_000n;

/** "348.9500000" to 3489500000n. */
export function toUnits(amount) {
  const m = /^(\d+)(?:\.(\d{1,7}))?$/.exec(String(amount));
  if (!m) throw new Error(`not an amount: ${amount}`);
  return BigInt(m[1]) * STROOPS + BigInt((m[2] ?? "").padEnd(7, "0"));
}

/** 3489500000n to "348.9500000". */
export const fromUnits = (units) => `${units / STROOPS}.${(units % STROOPS).toString().padStart(7, "0")}`;

/** A total in whole millions, rounded: what the README says after "about". */
export const millions = (amount) => Number((toUnits(amount) + 500_000n * STROOPS) / (1_000_000n * STROOPS));

const OP_FIELDS = ["signer_key", "signer_weight", "master_key_weight", "low_threshold", "med_threshold", "high_threshold"];

/** The transaction, its operations and the account as the evidence records them. */
export function signingFacts(tx, operations, account) {
  return {
    transaction: tx.hash,
    ledger: tx.ledger,
    closedAt: tx.created_at,
    successful: tx.successful,
    source: tx.source_account,
    operations: operations.map((o) => ({
      id: o.id,
      type: o.type,
      source: o.source_account,
      ...Object.fromEntries(OP_FIELDS.filter((k) => o[k] !== undefined).map((k) => [k, o[k]])),
    })),
    account: {
      id: account.account_id,
      lastModifiedLedger: account.last_modified_ledger,
      thresholds: account.thresholds,
      signers: account.signers.map((s) => ({ key: s.key, weight: s.weight })),
    },
  };
}

/** The signers and thresholds the operations set, applied in order: the master key under the account's own address. */
export function arrangementOf(operations, source) {
  const signers = {};
  const thresholds = {};
  for (const o of operations) {
    if (o.master_key_weight !== undefined) signers[source] = o.master_key_weight;
    if (o.signer_key !== undefined) signers[o.signer_key] = o.signer_weight;
    for (const t of ["low", "med", "high"]) if (o[`${t}_threshold`] !== undefined) thresholds[t] = o[`${t}_threshold`];
  }
  return { signers, thresholds };
}

/** An asset as the evidence records it: the raw fields of its /assets record and their total. */
export function assetFacts(code, record) {
  const raw = {
    balances: record.balances,
    contracts_amount: record.contracts_amount,
    liquidity_pools_amount: record.liquidity_pools_amount,
    claimable_balances_amount: record.claimable_balances_amount,
  };
  let total = 0n;
  for (const v of Object.values(record.balances ?? {})) total += toUnits(v);
  for (const k of ["contracts_amount", "liquidity_pools_amount", "claimable_balances_amount"]) total += toUnits(record[k]);
  return {
    code: record.asset_code,
    issuer: record.asset_issuer,
    contract: record.contract_id,
    accounts: record.accounts,
    num_contracts: record.num_contracts,
    num_liquidity_pools: record.num_liquidity_pools,
    num_claimable_balances: record.num_claimable_balances,
    raw,
    total: fromUnits(total),
    millions: millions(fromUnits(total)),
    link: `${HORIZON}/assets?asset_code=${code}&asset_issuer=${ASSETS[code]}`,
  };
}

export const linksFor = () => ({
  transaction: `https://stellar.expert/explorer/public/tx/${SIGNING_TX}`,
  horizonTransaction: `${HORIZON}/transactions/${SIGNING_TX}`,
  horizonOperations: `${HORIZON}/transactions/${SIGNING_TX}/operations`,
  horizonAccount: `${HORIZON}/accounts/${PILOT_ADMIN}`,
});

/** Every way `doc` falls short of the README's statements; empty when they hold. */
export function problems(doc) {
  const out = [];
  const want = (ok, why) => {
    if (!ok) out.push(why);
  };
  const s = doc.signing ?? {};
  const ops = Array.isArray(s.operations) ? s.operations : [];
  const acct = s.account ?? {};
  want(doc.network === NETWORK, `read on ${doc.network}, not on the ${NETWORK}`);
  want(s.transaction === SIGNING_TX, `transaction ${s.transaction}, not ${SIGNING_TX}`);
  want(s.successful === true, "the transaction did not succeed");
  want(typeof s.closedAt === "string" && s.closedAt.startsWith(SIGNING_DAY), `the transaction closed at ${s.closedAt}, not on ${SIGNING_DAY}`);
  want(s.source === PILOT_ADMIN, `the transaction's source is ${s.source}, not the pilot's admin ${PILOT_ADMIN}`);
  want(ops.length > 0 && ops.every((o) => o.type === "set_options" && o.source === PILOT_ADMIN), "not every operation is a set_options on the pilot's admin account");
  const set = arrangementOf(ops, PILOT_ADMIN);
  const weights = Object.values(set.signers);
  want(weights.length === 3 && weights.every((w) => w === 1), `the operations set ${weights.length} signers of weights ${weights.join(", ")}, not 3 of weight 1`);
  want(set.thresholds.low === 2 && set.thresholds.med === 2 && set.thresholds.high === 2, `the operations set thresholds ${JSON.stringify(set.thresholds)}, not 2, 2, 2`);
  const signers = Array.isArray(acct.signers) ? acct.signers : [];
  const t = acct.thresholds ?? {};
  want(acct.id === PILOT_ADMIN, `the account read is ${acct.id}, not ${PILOT_ADMIN}`);
  want(acct.lastModifiedLedger === s.ledger, `the account was last modified in ledger ${acct.lastModifiedLedger}, not in the transaction's ${s.ledger}`);
  want(
    signers.length === 3 && signers.every((x) => x.weight === 1 && set.signers[x.key] === 1),
    "the account's signers are not the three of weight 1 the transaction set",
  );
  want(t.low_threshold === 2 && t.med_threshold === 2 && t.high_threshold === 2, `the account's thresholds are ${JSON.stringify(t)}, not 2, 2, 2`);
  for (const [code, issuer] of Object.entries(ASSETS)) {
    const a = doc.assets?.[code] ?? {};
    want(a.code === code && a.issuer === issuer, `asset ${a.code}:${a.issuer}, not ${code}:${issuer}`);
    if (a.raw) {
      const again = assetFacts(code, { ...a.raw, asset_code: a.code, asset_issuer: a.issuer });
      want(again.total === a.total && again.millions === a.millions, `${code}: the total ${a.total} is not the sum of its fields (${again.total})`);
    } else out.push(`${code}: no raw fields`);
  }
  const links = doc.links ?? {};
  want(links.transaction === linksFor().transaction, "the transaction link is not the one on stellar.expert");
  return out;
}

/** What must not change between two reads: everything but the time, the ledger and the amounts. */
export function comparable(doc) {
  const { takenAt, ledger, assets, ...rest } = doc;
  const kept = {};
  for (const [code, a] of Object.entries(assets ?? {})) {
    const { code: c, issuer, contract, link } = a ?? {};
    kept[code] = { code: c, issuer, contract, link };
  }
  return { ...rest, assets: kept };
}

/** The amounts, which drift between reads and only warn. */
export function amounts(doc) {
  const { assets } = doc;
  const out = {};
  for (const [code, a] of Object.entries(assets ?? {})) out[code] = { raw: a?.raw, total: a?.total, millions: a?.millions, accounts: a?.accounts };
  return out;
}

/** The paths where `a` and `b` differ, with both values. */
export function differences(a, b, path = "") {
  if (a !== null && b !== null && typeof a === "object" && typeof b === "object") {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
    return keys.flatMap((k) => differences(a[k], b[k], path ? `${path}.${k}` : k));
  }
  return a === b ? [] : [`${path}: recorded ${JSON.stringify(a)}, read ${JSON.stringify(b)}`];
}

async function horizon(path) {
  const res = await fetch(`${HORIZON}${path}`, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${HORIZON}${path}: HTTP ${res.status}`);
  return res.json();
}

/** Reads the transaction, the account and both assets from Horizon, checked to be the mainnet. */
export async function readMainnet() {
  const root = await horizon("/");
  const [tx, ops, account, ...records] = await Promise.all([
    horizon(`/transactions/${SIGNING_TX}`),
    horizon(`/transactions/${SIGNING_TX}/operations?limit=200`),
    horizon(`/accounts/${PILOT_ADMIN}`),
    ...Object.entries(ASSETS).map(([code, issuer]) => horizon(`/assets?asset_code=${code}&asset_issuer=${issuer}`)),
  ]);
  const assets = {};
  Object.keys(ASSETS).forEach((code, i) => {
    const record = records[i]._embedded.records[0];
    if (!record) throw new Error(`Horizon has no asset ${code}:${ASSETS[code]}`);
    assets[code] = assetFacts(code, record);
  });
  return {
    takenAt: new Date().toISOString(),
    note: NOTE,
    network: root.network_passphrase === Networks.PUBLIC ? NETWORK : root.network_passphrase,
    networkPassphrase: Networks.PUBLIC,
    horizon: HORIZON,
    ledger: root.history_latest_ledger,
    signing: signingFacts(tx, ops._embedded.records, account),
    assets,
    links: linksFor(),
  };
}

async function main(argv) {
  const unknown = argv.filter((a) => a !== "--write");
  if (unknown.length > 0) throw new Error(`unknown argument ${unknown[0]} (only --write)`);
  const write = argv.includes("--write");
  const doc = await readMainnet();
  const s = doc.signing;
  const set = arrangementOf(s.operations, PILOT_ADMIN);
  console.log(`${doc.network}: Horizon ${doc.horizon} at ledger ${doc.ledger}`);
  console.log(`transaction ${s.transaction}, ledger ${s.ledger}, ${s.closedAt}, source ${s.source}: ${s.operations.length} set_options`);
  console.log(`  signers ${Object.entries(set.signers).map(([k, w]) => `${k} (${w})`).join(", ")}; thresholds ${set.thresholds.low}/${set.thresholds.med}/${set.thresholds.high}`);
  for (const a of Object.values(doc.assets)) {
    console.log(`${a.code}:${a.issuer}: ${a.total} (about ${a.millions} million): balances ${Object.values(a.raw.balances).join(" + ")}, contracts ${a.raw.contracts_amount}, pools ${a.raw.liquidity_pools_amount}, claimable ${a.raw.claimable_balances_amount}`);
  }
  const bad = problems(doc);
  for (const p of bad) console.log(`  FAILED: ${p}`);
  if (bad.length > 0) return 1;
  if (write) {
    writeFileSync(join(ROOT, EVIDENCE), `${JSON.stringify(doc, null, 2)}\n`);
    console.log(`ok: every check passes; wrote ${EVIDENCE}`);
    return 0;
  }
  if (!existsSync(join(ROOT, EVIDENCE))) throw new Error(`no recorded evidence in ${EVIDENCE} (record it with --write)`);
  const recorded = JSON.parse(readFileSync(join(ROOT, EVIDENCE), "utf8"));
  const drift = differences(amounts(recorded), amounts(doc));
  if (drift.length > 0) {
    console.log(`warning: the amounts moved since ${recorded.takenAt} (amounts drift as money moves; not a failure):`);
    for (const d of drift) console.log(`  ${d}`);
  }
  const diff = differences(comparable(recorded), comparable(doc));
  if (diff.length > 0) {
    console.log(`the read differs from ${EVIDENCE}:`);
    for (const d of diff) console.log(`  ${d}`);
    return 1;
  }
  console.log(`ok: every check passes, and the read matches ${EVIDENCE} (recorded ${recorded.takenAt}, ledger ${recorded.ledger})${drift.length > 0 ? ", amounts aside" : ""}`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (err) => {
      console.error(`market-reads: ${err instanceof Error ? err.message : String(err)}`);
      process.exitCode = 2;
    },
  );
}
