/**
 * The token's event archive. The testnet RPC keeps about 7 days of events
 * and transactions; a warrant can name an older transfer. The issuer (or
 * anyone) runs `npm run archive` every day: it appends the token's events and
 * the signed envelope of each transfer transaction to a JSON file that
 * carries the SHA-256 of its content and the hash of its previous version.
 *
 * The archive is not trusted blindly. For each archived transfer:
 *   - the envelope must hash to the transaction hash the scope names (the
 *     signed transaction, so its arguments, are exactly what was sent);
 *   - it must call the token, and its source account must be the sender of
 *     the transfer and must have signed it (the hash does not cover the
 *     signatures: a copy with another fee has a new hash that never entered a
 *     ledger, and only the sender can sign it);
 *   - the R_e of the event must be the r_e_point of the signed payload, and
 *     C_transfer is read from the signed payload itself.
 * The review and `npm run verify` read the RPC first and the archive only for
 * what the RPC no longer has; the guardian also refuses an archived
 * transaction inside the RPC window that the RPC does not know. What this
 * cannot catch: a sender who signs a second copy of its own transfer that it
 * never submits (docs/THREAT_MODEL.md).
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { Address, Keypair, StrKey, Transaction, TransactionBuilder, xdr, type rpc } from "@stellar/stellar-sdk";
import { TESTNET, cTransferOf, rpcServer, transferPayloadOf, type FoundTransfer, type TransferLookup } from "@warrant/chain";
import { toHex } from "@warrant/core";
import { naturalEventId, pointToBytes, resolveEventRef, type ChainClient } from "@warrant/confidential-token-sdk";

/** One raw event of the token as the RPC returned it (XDR in base64). */
export interface ArchivedEvent {
  id: string;
  ledger: number;
  txHash: string;
  topic: string[];
  value: string;
}

export interface ArchiveFile {
  version: 1;
  kind: "warrant-token-events";
  network: "testnet";
  networkPassphrase: string;
  token: string;
  /** First and last ledger covered (inclusive). */
  fromLedger: number;
  toLedger: number;
  updatedAt: string;
  /** SHA-256 of the previous version of this file (null for the first). */
  previousSha256: string | null;
  events: ArchivedEvent[];
  /** Signed envelope (base64 XDR) of each transfer transaction, by transaction hash. */
  envelopes: Record<string, string>;
  /** SHA-256 of every field above, as canonical JSON. */
  sha256: string;
}

type Body = Omit<ArchiveFile, "sha256">;

/** JSON with sorted keys, so the digest does not depend on key order. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v !== null && typeof v === "object") {
    return `{${Object.keys(v as Record<string, unknown>)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

export function archiveDigest(body: Body): string {
  const { sha256: _drop, ...rest } = body as ArchiveFile;
  return createHash("sha256").update(canonical(rest)).digest("hex");
}

export function sealArchive(body: Body | ArchiveFile): ArchiveFile {
  const { sha256: _drop, ...rest } = body as ArchiveFile;
  return { ...rest, sha256: archiveDigest(rest) };
}

export function parseArchive(text: string, source: string): ArchiveFile {
  const f = JSON.parse(text) as ArchiveFile;
  if (f.kind !== "warrant-token-events" || f.version !== 1) throw new Error(`${source}: not a Warrant event archive`);
  if (f.network !== "testnet" || f.networkPassphrase !== TESTNET.passphrase) throw new Error(`${source}: the archive is not of the testnet`);
  if (archiveDigest(f) !== f.sha256) throw new Error(`${source}: the content does not match its sha256 (the archive was changed)`);
  return f;
}

export function loadArchive(path: string): ArchiveFile {
  if (!existsSync(path)) throw new Error(`no archive at ${path} (npm run archive writes it)`);
  return parseArchive(readFileSync(path, "utf8"), path);
}

const eventKey = (e: ArchivedEvent) => e.id;
const byOrder = (a: ArchivedEvent, b: ArchivedEvent) => a.ledger - b.ledger || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The archive after one more run: new events appended once, earlier ones kept, previous hash chained. */
export function mergeArchive(
  prev: ArchiveFile | null,
  add: { token: string; fromLedger: number; toLedger: number; events: ArchivedEvent[]; envelopes: Record<string, string>; now: string },
): ArchiveFile {
  if (prev && prev.token !== add.token) throw new Error(`the archive is of another token (${prev.token}, not ${add.token})`);
  const all = new Map<string, ArchivedEvent>();
  for (const e of [...(prev?.events ?? []), ...add.events]) all.set(eventKey(e), e);
  const events = [...all.values()].sort(byOrder);
  const wanted = new Set(events.map((e) => e.txHash));
  const envelopes: Record<string, string> = {};
  for (const [k, v] of Object.entries({ ...(prev?.envelopes ?? {}), ...add.envelopes })) if (wanted.has(k)) envelopes[k] = v;
  return sealArchive({
    version: 1,
    kind: "warrant-token-events",
    network: "testnet",
    networkPassphrase: TESTNET.passphrase,
    token: add.token,
    fromLedger: prev ? Math.min(prev.fromLedger, add.fromLedger) : add.fromLedger,
    toLedger: prev ? Math.max(prev.toLedger, add.toLedger) : add.toLedger,
    updatedAt: add.now,
    previousSha256: prev?.sha256 ?? null,
    events,
    envelopes,
  });
}

/** The RPC's event shape again, from the archived XDR. */
function rehydrate(e: ArchivedEvent): rpc.Api.EventResponse {
  return { id: e.id, ledger: e.ledger, txHash: e.txHash, topic: e.topic.map((t) => xdr.ScVal.fromXDR(t, "base64")), value: xdr.ScVal.fromXDR(e.value, "base64") } as unknown as rpc.Api.EventResponse;
}

/** Transfers read from an archive, each checked against its signed transaction. */
export class ArchiveTransferLookup implements TransferLookup {
  constructor(readonly file: ArchiveFile) {}

  async transfersOf(txHash: Uint8Array): Promise<FoundTransfer[]> {
    const hex = toHex(txHash);
    const events = this.file.events.filter((e) => e.txHash === hex);
    const b64 = this.file.envelopes[hex];
    if (events.length === 0 || !b64) return [];
    const tx = TransactionBuilder.fromXDR(b64, this.file.networkPassphrase);
    const short = `${hex.slice(0, 12)}...`;
    if (tx.hash().toString("hex") !== hex) throw new Error(`archive: the envelope of transaction ${short} does not hash to it (the archive was changed)`);
    if (!(tx instanceof Transaction)) throw new Error(`archive: transaction ${short} is not a plain signed transaction (the archive was changed)`);
    const envelope = xdr.TransactionEnvelope.fromXDR(b64, "base64");
    const invoked = Address.fromScAddress(envelope.v1().tx().operations()[0]!.body().invokeHostFunctionOp().hostFunction().invokeContract().contractAddress()).toString();
    if (invoked !== this.file.token) throw new Error(`archive: transaction ${short} calls another contract (${invoked}), not the token (the archive was changed)`);
    // The hash does not cover the signatures: a copy of a transfer with another fee or sequence has a new hash that never
    // entered a ledger. Only the sender can sign such a copy, so the source account must be the sender and must have signed.
    const sender = tx.source;
    const kp = StrKey.isValidEd25519PublicKey(sender) ? Keypair.fromPublicKey(sender) : null;
    const signed = kp !== null && tx.signatures.some((s) => s.hint().equals(kp.signatureHint()) && kp.verify(tx.hash(), s.signature()));
    const signedRe = transferPayloadOf(envelope)["r_e_point"];
    const out: FoundTransfer[] = [];
    for (const e of events) {
      // The SDK's own parser, fed with the archived event instead of an RPC answer.
      const fake = { server: { getEvents: async () => ({ events: [rehydrate(e)] }) }, cfg: { contracts: { token: this.file.token } } } as unknown as ChainClient;
      const [toid, order] = e.id.split("-");
      const opIndex = Number(BigInt(toid!) & 0xfffn);
      const eventIndex = Number(order ?? "0");
      const ev = await resolveEventRef(fake, { ledger: e.ledger, id: naturalEventId({ ledger: e.ledger, txHash: hex, opIndex, eventIndex }), txHash: hex });
      if (ev?.type !== "transfer") continue;
      if (!signed || ev.from !== sender) throw new Error(`archive: transaction ${short} is not signed by the sender of its transfer (the archive was changed)`);
      if (!signedRe || toHex(signedRe) !== toHex(pointToBytes(ev.rE))) throw new Error(`archive: the R_e of event ${e.id} is not the r_e_point the sender signed (the archive was changed)`);
      out.push({ event: { txHash: new Uint8Array(txHash), eventIndex }, ledger: e.ledger, transfer: ev, cTransfer: cTransferOf(envelope), source: "archive" });
    }
    return out;
  }

  async transferAt(ref: { txHash: Uint8Array; eventIndex: number }): Promise<FoundTransfer | null> {
    return (await this.transfersOf(ref.txHash)).find((t) => t.event.eventIndex === ref.eventIndex) ?? null;
  }
}

/**
 * The RPC first; the archive for what the RPC no longer has (older than its
 * window). With `oldestLedger` (the RPC's first ledger), an archived
 * transaction inside the RPC window that the RPC does not know is refused:
 * it never entered a ledger.
 */
export class FallbackTransferLookup implements TransferLookup {
  constructor(
    readonly primary: TransferLookup,
    readonly archive: TransferLookup,
    readonly oldestLedger: (() => Promise<number>) | null = null,
  ) {}

  private async older(found: FoundTransfer[]): Promise<FoundTransfer[]> {
    if (found.length === 0 || !this.oldestLedger) return found;
    const oldest = await this.oldestLedger();
    const bad = found.find((t) => t.ledger >= oldest);
    if (bad) throw new Error(`archive: transaction ${toHex(bad.event.txHash).slice(0, 12)}... is at ledger ${bad.ledger}, inside the RPC window (from ledger ${oldest}), but the RPC does not know it: it never entered a ledger (the archive was changed)`);
    return found;
  }

  async transfersOf(txHash: Uint8Array): Promise<FoundTransfer[]> {
    const p = await this.primary.transfersOf(txHash);
    return p.length > 0 ? p : this.older(await this.archive.transfersOf(txHash));
  }

  async transferAt(ref: { txHash: Uint8Array; eventIndex: number }): Promise<FoundTransfer | null> {
    const p = await this.primary.transferAt(ref);
    if (p) return p;
    const a = await this.archive.transferAt(ref);
    return a ? ((await this.older([a]))[0] ?? null) : null;
  }
}

/** The RPC's first ledger (its window), for FallbackTransferLookup. */
export async function rpcOldestLedger(): Promise<number> {
  return (await rpcServer().getHealth()).oldestLedger;
}

/**
 * The archive a guardian reads for its instance's token: WARRANT_ARCHIVE if
 * set, else reference/archive/<token>.json in the repository (the operator
 * commits it; git pull brings it). Null when there is none, or when it is the
 * archive of another token.
 */
export function archiveFor(token: string, env: Record<string, string | undefined>, repoRoot: string): ArchiveTransferLookup | null {
  const path = env.WARRANT_ARCHIVE ? env.WARRANT_ARCHIVE : join(repoRoot, "reference", "archive", `${token}.json`);
  if (!existsSync(path)) return null;
  const f = loadArchive(path);
  return f.token === token ? new ArchiveTransferLookup(f) : null;
}
