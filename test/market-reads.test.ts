/**
 * The mainnet reads behind docs/MARKET.md and the README's "Why now" (scripts/market-reads.mjs),
 * without network: the checks the script applies to a read, the evidence it
 * recorded, and that docs/MARKET.md says what that evidence shows. The read
 * itself: `npm run market-reads`.
 *
 * Run: npm run test:repo
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");

type Signer = { key: string; weight: number };
type Operation = { id: string; type: string; source: string; signer_key?: string; signer_weight?: number; master_key_weight?: number; low_threshold?: number; med_threshold?: number; high_threshold?: number };
type AssetRead = { code: string; issuer: string; raw: Record<string, unknown>; total: string; millions: number; link: string };
type MarketEvidence = {
  network: string;
  takenAt: string;
  ledger: number;
  signing: {
    transaction: string;
    ledger: number;
    closedAt: string;
    successful: boolean;
    source: string;
    operations: Operation[];
    account: { id: string; lastModifiedLedger: number; thresholds: Record<string, number>; signers: Signer[] };
  };
  assets: Record<string, AssetRead>;
  links: { transaction: string };
};
type Market = {
  EVIDENCE: string;
  PILOT_ADMIN: string;
  SIGNING_TX: string;
  ASSETS: Record<string, string>;
  problems: (doc: MarketEvidence) => string[];
  comparable: (doc: MarketEvidence) => unknown;
};
const load = async (): Promise<Market> => (await import(pathToFileURL(join(ROOT, "scripts/market-reads.mjs")).href)) as Market;
const MARKET = "contracts/warrant/evidence/market-mainnet-dec22.json";
const recorded = (): MarketEvidence => JSON.parse(read(MARKET)) as MarketEvidence;
const copy = <T>(x: T): T => structuredClone(x);

test("market reads: the recorded evidence passes the script's checks, and the script rejects another network, day, account, arrangement or total", async () => {
  const mk = await load();
  assert.equal(mk.EVIDENCE, MARKET);
  const doc = recorded();
  assert.deepEqual(mk.problems(doc), []);
  assert.equal(doc.network, "mainnet");
  // The account the transaction changed is the admin npm run check-mainnet read from the pilot's contracts.
  const pilot = JSON.parse(read("fixtures/mainnet/remura.json")) as { answers: Record<string, { value?: unknown }> };
  const admins = Object.entries(pilot.answers).filter(([k]) => k.endsWith(":get_admin:[]")).map(([, v]) => v.value).filter((v) => v !== null);
  assert.ok(admins.length > 0 && admins.every((a) => a === mk.PILOT_ADMIN), `the pilot's admins are ${admins.join(", ")}`);
  const broken: Array<[string, (d: MarketEvidence) => void]> = [
    ["network", (d) => void (d.network = "testnet")],
    ["transaction", (d) => void (d.signing.transaction = "ab".repeat(32))],
    ["failed transaction", (d) => void (d.signing.successful = false)],
    ["day", (d) => void (d.signing.closedAt = "2026-12-14T00:00:00Z")],
    ["source", (d) => void (d.signing.source = "GAXU7BFY5HDIBEBUS2E5C3ZXJYMJMOISVDCMGLXTCHK5QZEHMTRWCRW4")],
    ["threshold", (d) => void (d.signing.operations.at(-1)!.med_threshold = 1)],
    ["signer weight", (d) => void (d.signing.operations[0]!.signer_weight = 2)],
    ["account signers", (d) => void d.signing.account.signers.pop()],
    ["account thresholds", (d) => void (d.signing.account.thresholds.high_threshold = 3)],
    ["total", (d) => void (d.assets.USDC!.total = "1.0000000")],
    ["issuer", (d) => void (d.assets.PYUSD!.issuer = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN")],
  ];
  for (const [what, edit] of broken) {
    const d = copy(doc);
    edit(d);
    assert.ok(mk.problems(d).length > 0, `the script accepts a read with another ${what}`);
  }
  // Between two reads the amounts may drift: they are left out of the comparison.
  const later = copy(doc);
  later.takenAt = "2027-01-01T00:00:00.000Z";
  later.assets.USDC!.total = "1.0000000";
  assert.deepEqual(mk.comparable(later), mk.comparable(doc));
  const scripts = (JSON.parse(read("package.json")) as { scripts: Record<string, string> }).scripts;
  assert.equal(scripts["market-reads"], "node scripts/market-reads.mjs");
});

test("market reads: docs/MARKET.md says the date, the 2-of-3 signing and the amounts the evidence shows", () => {
  const doc = recorded();
  const readme = read("docs/MARKET.md").replace(/\s+/g, " ");
  const day = new Date(doc.signing.closedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  assert.ok(readme.includes(`On ${day} the pilot's admin account moved to 2-of-3 signing ([transaction](${doc.links.transaction}))`), `docs/MARKET.md must date the move ${day} and link ${doc.links.transaction}`);
  const read_ = new Date(doc.takenAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const usdc = doc.assets.USDC!;
  const pyusd = doc.assets.PYUSD!;
  assert.ok(readme.includes(`about ${usdc.millions} million [USDC](${usdc.link})`), `docs/MARKET.md must say about ${usdc.millions} million USDC`);
  assert.ok(readme.includes(`${pyusd.millions} million [PYUSD](${pyusd.link})`), `docs/MARKET.md must say ${pyusd.millions} million PYUSD`);
  assert.ok(readme.includes(`(Horizon's balance, contract, pool and claimable totals, read ${read_})`), `docs/MARKET.md must give the read's day, ${read_}`);
  assert.ok(readme.includes("npm run market-reads"), "docs/MARKET.md must give npm run market-reads");
});
