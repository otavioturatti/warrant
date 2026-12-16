/**
 * npm run archive (src/archive-cli.ts): one run per day appends the token's
 * new events, and reports a gap when a run came after the RPC forgot some.
 * The RPC here is a fake that serves the events of fixtures/archive.
 */

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { TransactionBuilder, xdr, type rpc } from "@stellar/stellar-sdk";

import type { ArchiveFile } from "../../guardian/src/archive.js";
import { archiveOnce, target, type ArchiveRpc } from "../src/archive-cli.js";
import { REPO_ROOT } from "../src/infra.js";

const fixture = () => JSON.parse(readFileSync(join(REPO_ROOT, "fixtures", "archive", "demo-token.json"), "utf8")) as ArchiveFile;

function fakeRpc(f: ArchiveFile, oldest: number, latest: number): ArchiveRpc & { pages: number } {
  const events = f.events.map((e) => ({ id: e.id, ledger: e.ledger, txHash: e.txHash, topic: e.topic.map((t) => xdr.ScVal.fromXDR(t, "base64")), value: xdr.ScVal.fromXDR(e.value, "base64") }) as unknown as rpc.Api.EventResponse);
  const rpcFake = {
    pages: 0,
    getHealth: async () => ({ oldestLedger: oldest, latestLedger: latest }),
    getEvents: async (req: unknown) => {
      rpcFake.pages += 1;
      const r = req as { startLedger?: number; cursor?: string; limit: number };
      const from = r.cursor ? events.findIndex((e) => e.id === r.cursor) + 1 : events.findIndex((e) => e.ledger >= r.startLedger!);
      const page = from < 0 ? [] : events.slice(from, from + r.limit).filter((e) => e.ledger <= latest);
      return { events: page, cursor: page.at(-1)?.id ?? "" };
    },
    getTransaction: async (hash: string) => {
      const b64 = f.envelopes[hash];
      return b64 ? { status: "SUCCESS", envelopeXdr: TransactionBuilder.fromXDR(b64, f.networkPassphrase).toEnvelope() } : { status: "NOT_FOUND" };
    },
  };
  return rpcFake;
}

test("archive run: the first run takes every event in the RPC window and the envelope of each transfer", async () => {
  const f = fixture();
  const dir = mkdtempSync(join(tmpdir(), "warrant-archive-cli-"));
  try {
    const out = join(dir, "a.json");
    const log: string[] = [];
    const a = await archiveOnce({ server: fakeRpc(f, f.fromLedger, f.toLedger), token: f.token, out, now: f.updatedAt, log: (l) => log.push(l) });
    assert.equal(a.events.length, f.events.length);
    assert.deepEqual(Object.keys(a.envelopes).sort(), Object.keys(f.envelopes).sort());
    assert.match(log.join("\n"), /sha256 [0-9a-f]{64}/);
    assert.doesNotMatch(log.join("\n"), /WARNING/);
    // The next day: nothing new, the same events, the previous hash chained.
    const b = await archiveOnce({ server: fakeRpc(f, f.fromLedger, f.toLedger + 17_280), token: f.token, out, log: () => undefined });
    assert.equal(b.events.length, f.events.length);
    assert.equal(b.previousSha256, a.sha256);
    assert.equal(b.toLedger, f.toLedger + 17_280);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("archive run: a run after the RPC forgot some ledgers says which ones are missing", async () => {
  const f = fixture();
  const dir = mkdtempSync(join(tmpdir(), "warrant-archive-cli-"));
  try {
    const log: string[] = [];
    await archiveOnce({ server: fakeRpc(f, f.fromLedger + 10, f.toLedger), token: f.token, out: join(dir, "a.json"), from: f.fromLedger, log: (l) => log.push(l) });
    assert.match(log.join("\n"), new RegExp(`WARNING: ledgers ${f.fromLedger} to ${f.fromLedger + 9} are already outside the RPC window`));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("archive target: --token and --out, else the reference instance, else the demo; unknown options refused", () => {
  assert.deepEqual(target(["--token", "CTOKEN", "--out", "x.json"]), { token: "CTOKEN", out: "x.json" });
  assert.deepEqual(target(["--token", "CTOKEN", "--out", "x.json", "--from", "12"]), { token: "CTOKEN", out: "x.json", from: 12 });
  assert.equal(target(["--token", "CTOKEN"]).out, join(REPO_ROOT, "reference", "archive", "CTOKEN.json"));
  assert.throws(() => target(["--token", "CTOKEN", "--days", "3"]), /unknown option --days/);
  assert.throws(() => target([], REPO_ROOT, join(tmpdir(), "warrant-no-demo-here")), /no instance to archive/);
});
