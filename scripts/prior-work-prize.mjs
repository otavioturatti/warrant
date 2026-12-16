#!/usr/bin/env node
/**
 * Prior work, the prize: reads from the Stellar mainnet the escrow through
 * which GrantFox paid the Zero-Knowledge & Privacy track of the Latam Caatinga
 * Bounties, and the transaction that released its milestone, to check the
 * README's statement that Mandacaru, the author's earlier project, won it.
 *
 *   npm run prior-work-prize              reads both and compares them with the recorded evidence
 *   npm run prior-work-prize -- --write   reads both and records them in contracts/warrant/evidence/prior-work-prize.json
 *
 * Read-only, no keys. The escrow's persistent entry vec[Symbol("Escrow")] comes
 * from a mainnet RPC (getLedgerEntries); the transaction, its operation and its
 * effects come from Horizon, which keeps the whole history (an RPC keeps
 * transactions for about 7 days). Both must answer with the mainnet's network
 * passphrase.
 *
 * Checked: the escrow's title is the track's name and its description the
 * track's id on GrantFox (the id in the track's URL); its token is Circle's
 * USDC; the milestone holds 350 USDC, is approved and released, and names the
 * author's wallet as receiver; the transaction succeeded, called
 * release_milestone_funds on the escrow for that milestone with the escrow's
 * release signer, took the 350 USDC out of the escrow and credited USDC to the
 * wallet.
 *
 * Exit 0 when every check passes (and, without --write, the read matches the
 * recorded evidence apart from the time, the ledger and the entry's lifetime),
 * 1 when a check fails or the read differs, 2 when the read could not run.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Address, Asset, Networks, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const EVIDENCE = "contracts/warrant/evidence/prior-work-prize.json";

export const NETWORK = "mainnet";
export const MAINNET_RPC = "https://mainnet.sorobanrpc.com";
export const HORIZON = "https://horizon.stellar.org";

/** GrantFox's escrow for the Zero-Knowledge & Privacy track of the Latam Caatinga Bounties. */
export const ESCROW_CONTRACT = "CC7XCUXD2NHDEAFMQ3NPC5346G25HF6RVR2DZHLB6CUFL33XMQAK23XF";
export const TRACK_TITLE = "Zero-Knowledge & Privacy";
export const TRACK_ID = "c922dfed-a2a0-4907-a37a-e1718426cb9d";
export const TRACK_URL = `https://bounties.grantfox.xyz/events/caatinga-bounties/bounties/${TRACK_ID}`;
/** The milestone the track's prize was paid from (the escrow's first one is a placeholder). */
export const MILESTONE_INDEX = 1;
/** 350 USDC in the token's units of 7 decimals. */
export const AMOUNT = "3500000000";
/** The author's wallet. */
export const RECEIVER = "GAXU7BFY5HDIBEBUS2E5C3ZXJYMJMOISVDCMGLXTCHK5QZEHMTRWCRW4";
export const RELEASE_TX = "5e65ff24fa5a57e217a99ec38c83a2f359821ada3cf3eef057a4e93c9b52075b";
export const RELEASE_FUNCTION = "release_milestone_funds";

/** Circle's USDC on the mainnet, and its Stellar Asset Contract. */
export const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
export const USDC_CONTRACT = new Asset("USDC", USDC_ISSUER).contractId(Networks.PUBLIC);

const NOTE =
  'npm run prior-work-prize -- --write. Read-only: the escrow\'s persistent entry vec[Symbol("Escrow")] from the mainnet RPC (getLedgerEntries); the release transaction, its operation and its effects from Horizon. ledger: the RPC\'s latest ledger at the read. The milestone\'s amount is in USDC units of 7 decimals (3500000000 = 350 USDC); debited and credited are in USDC, as Horizon gives them.';

const STROOPS = 10_000_000n;

/** "348.9500000" to 3489500000n. */
export function toUnits(amount) {
  const m = /^(\d+)(?:\.(\d{1,7}))?$/.exec(String(amount));
  if (!m) throw new Error(`not an amount: ${amount}`);
  return BigInt(m[1]) * STROOPS + BigInt((m[2] ?? "").padEnd(7, "0"));
}

/** 3489500000n to "348.9500000". */
export const fromUnits = (units) => `${units / STROOPS}.${(units % STROOPS).toString().padStart(7, "0")}`;

/** The escrow as the evidence records it, from the decoded entry and its ledger metadata. */
export function escrowFacts(escrow, { lastModifiedLedger, liveUntilLedger }) {
  const m = escrow.milestones?.[MILESTONE_INDEX] ?? {};
  return {
    contract: ESCROW_CONTRACT,
    key: 'vec[Symbol("Escrow")], persistent',
    lastModifiedLedger,
    liveUntilLedger,
    title: escrow.title,
    description: escrow.description,
    token: escrow.trustline?.address,
    releaseSigner: escrow.roles?.release_signer,
    milestoneIndex: MILESTONE_INDEX,
    milestone: {
      amount: m.amount === undefined ? undefined : String(m.amount),
      description: m.description,
      receiver: m.receiver,
      approved: m.flags?.approved,
      released: m.flags?.released,
      disputed: m.flags?.disputed,
      resolved: m.flags?.resolved,
      status: m.status,
    },
  };
}

const isUsdc = (e) => e.asset_code === "USDC" && e.asset_issuer === USDC_ISSUER;

/** The release as the evidence records it, from Horizon's transaction, operations and effects. */
export function releaseFacts(tx, operations, effects) {
  const op = operations.find((o) => o.type === "invoke_host_function") ?? {};
  const [contract, fn, signer, index] = (op.parameters ?? []).map((p) => scValToNative(xdr.ScVal.fromXDR(p.value, "base64")));
  const debited = effects.filter((e) => e.type === "contract_debited" && e.contract === ESCROW_CONTRACT && isUsdc(e)).reduce((sum, e) => sum + toUnits(e.amount), 0n);
  return {
    transaction: tx.hash,
    ledger: tx.ledger,
    closedAt: tx.created_at,
    successful: tx.successful,
    source: tx.source_account,
    operation: op.id,
    contract,
    function: fn,
    signer,
    milestoneIndex: index,
    asset: `USDC:${USDC_ISSUER}`,
    debited: fromUnits(debited),
    credited: effects.filter((e) => e.type === "account_credited" && isUsdc(e)).map((e) => ({ effect: e.id, account: e.account, amount: e.amount })),
  };
}

export const linksFor = (release) => ({
  contract: `https://stellar.expert/explorer/public/contract/${ESCROW_CONTRACT}`,
  transaction: `https://stellar.expert/explorer/public/tx/${RELEASE_TX}`,
  horizonTransaction: `${HORIZON}/transactions/${RELEASE_TX}`,
  horizonEffects: `${HORIZON}/operations/${release.operation}/effects`,
  track: TRACK_URL,
});

/** Every way `doc` falls short of the README's statement; empty when it holds. */
export function problems(doc) {
  const out = [];
  const want = (ok, why) => {
    if (!ok) out.push(why);
  };
  const e = doc.escrow ?? {};
  const m = e.milestone ?? {};
  const r = doc.release ?? {};
  want(doc.network === NETWORK, `read on ${doc.network}, not on the ${NETWORK}`);
  want(e.contract === ESCROW_CONTRACT, `escrow ${e.contract}, not ${ESCROW_CONTRACT}`);
  want(e.title === TRACK_TITLE, `the escrow's title is ${JSON.stringify(e.title)}, not the track's name ${JSON.stringify(TRACK_TITLE)}`);
  want(e.description === TRACK_ID, `the escrow's description is ${JSON.stringify(e.description)}, not the track's id ${TRACK_ID}`);
  want(e.token === USDC_CONTRACT, `the escrow's token is ${e.token}, not USDC (${USDC_CONTRACT})`);
  want(e.milestoneIndex === MILESTONE_INDEX, `milestone ${e.milestoneIndex}, not ${MILESTONE_INDEX}`);
  want(m.amount === AMOUNT, `the milestone holds ${m.amount}, not ${AMOUNT} (350 USDC)`);
  want(m.approved === true, "the milestone is not approved");
  want(m.released === true, "the milestone is not released");
  want(m.receiver === RECEIVER, `the milestone's receiver is ${m.receiver}, not ${RECEIVER}`);
  want(r.transaction === RELEASE_TX, `transaction ${r.transaction}, not ${RELEASE_TX}`);
  want(r.successful === true, "the transaction did not succeed");
  want(r.contract === ESCROW_CONTRACT && r.function === RELEASE_FUNCTION, `the transaction calls ${r.function} on ${r.contract}, not ${RELEASE_FUNCTION} on the escrow`);
  want(r.milestoneIndex === MILESTONE_INDEX, `the transaction releases milestone ${r.milestoneIndex}, not ${MILESTONE_INDEX}`);
  want(r.signer !== undefined && r.signer === e.releaseSigner, `the transaction names ${r.signer} as signer, not the escrow's release signer ${e.releaseSigner}`);
  want(Number.isInteger(r.ledger) && Number.isInteger(e.lastModifiedLedger) && e.lastModifiedLedger >= r.ledger, "the escrow entry read is older than the release");
  const credits = Array.isArray(r.credited) ? r.credited : [];
  const credit = credits.find((c) => c.account === RECEIVER);
  want(credit !== undefined && toUnits(credit.amount) > 0n, `the transaction credits no USDC to ${RECEIVER}`);
  let total = 0n;
  for (const c of credits) total += toUnits(c.amount);
  want(r.debited === fromUnits(BigInt(AMOUNT)) && total === BigInt(AMOUNT), `the transaction takes ${r.debited} USDC out of the escrow and credits ${fromUnits(total)}, not the milestone's ${fromUnits(BigInt(AMOUNT))}`);
  const links = doc.links ?? {};
  want(links.contract === linksFor(r).contract && links.transaction === linksFor(r).transaction, "the links are not the escrow's and the transaction's on stellar.expert");
  return out;
}

/** What must not change between two reads: everything but the time, the ledger and the entry's lifetime. */
export function comparable(doc) {
  const { takenAt, ledger, escrow, ...rest } = doc;
  const { lastModifiedLedger, liveUntilLedger, ...kept } = escrow ?? {};
  return { ...rest, escrow: kept };
}

/** The paths where `a` and `b` differ, with both values. */
function differences(a, b, path = "") {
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

/** Reads the escrow from the RPC and the release from Horizon, both checked to be the mainnet. */
export async function readMainnet() {
  const server = new rpc.Server(MAINNET_RPC);
  const [network, root] = await Promise.all([server.getNetwork(), horizon("/")]);
  const onMainnet = network.passphrase === Networks.PUBLIC && root.network_passphrase === Networks.PUBLIC;
  const key = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(ESCROW_CONTRACT).toScAddress(),
      key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Escrow")]),
      durability: xdr.ContractDataDurability.persistent(),
    }),
  );
  const res = await server.getLedgerEntries(key);
  const entry = res.entries[0];
  if (!entry) throw new Error(`${MAINNET_RPC} has no Escrow entry for ${ESCROW_CONTRACT}`);
  const escrow = escrowFacts(scValToNative(entry.val.contractData().val()), { lastModifiedLedger: entry.lastModifiedLedgerSeq, liveUntilLedger: entry.liveUntilLedgerSeq });
  const [tx, ops, effects] = await Promise.all([
    horizon(`/transactions/${RELEASE_TX}`),
    horizon(`/transactions/${RELEASE_TX}/operations?limit=200`),
    horizon(`/transactions/${RELEASE_TX}/effects?limit=200`),
  ]);
  const release = releaseFacts(tx, ops._embedded.records, effects._embedded.records);
  return {
    takenAt: new Date().toISOString(),
    note: NOTE,
    network: onMainnet ? NETWORK : `${network.passphrase} / ${root.network_passphrase}`,
    networkPassphrase: Networks.PUBLIC,
    rpc: MAINNET_RPC,
    horizon: HORIZON,
    ledger: res.latestLedger,
    escrow,
    release,
    links: linksFor(release),
  };
}

async function main(argv) {
  const unknown = argv.filter((a) => a !== "--write");
  if (unknown.length > 0) throw new Error(`unknown argument ${unknown[0]} (only --write)`);
  const write = argv.includes("--write");
  const doc = await readMainnet();
  const { escrow: e, release: r } = doc;
  const credit = r.credited.find((c) => c.account === RECEIVER);
  console.log(`${doc.network}: RPC ${doc.rpc} at ledger ${doc.ledger}; Horizon ${doc.horizon}`);
  console.log(`escrow ${e.contract}: title ${JSON.stringify(e.title)}, description ${e.description} (the track's id on GrantFox)`);
  console.log(`  milestone ${e.milestoneIndex}: ${fromUnits(BigInt(e.milestone.amount ?? 0))} USDC, approved ${e.milestone.approved}, released ${e.milestone.released}, receiver ${e.milestone.receiver}`);
  console.log(`release ${r.transaction}, ledger ${r.ledger}, ${r.closedAt}: ${r.function}(${r.signer}, ${r.milestoneIndex}), ${r.debited} USDC out of the escrow, ${credit?.amount ?? "nothing"} to ${RECEIVER}`);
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
  const diff = differences(comparable(recorded), comparable(doc));
  if (diff.length > 0) {
    console.log(`the read differs from ${EVIDENCE}:`);
    for (const d of diff) console.log(`  ${d}`);
    return 1;
  }
  console.log(`ok: every check passes, and the read matches ${EVIDENCE} (recorded ${recorded.takenAt}, ledger ${recorded.ledger})`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (err) => {
      console.error(`prior-work-prize: ${err instanceof Error ? err.message : String(err)}`);
      process.exitCode = 2;
    },
  );
}
