/**
 * The token's event archive. The testnet RPC keeps about 7 days of events
 * and transactions; a warrant can name an older transfer. The issuer (or
 * anyone) runs `npm run archive` every day: it appends the token's events and
 * the signed envelope of each transfer transaction to a JSON file that
 * carries the SHA-256 of its content and the hash of its previous version.
 * That digest is computed by whoever writes the file: it catches a broken
 * copy, not a forged one.
 *
 * The archive is not trusted. For each archived transfer, from the file:
 *   - the envelope must hash to the transaction hash the scope names;
 *   - it must call `confidential_transfer` on the token, its source account
 *     must be the sender of the transfer and must have signed it (a transfer
 *     a sponsor paid for comes inside a fee bump: the events and the archive
 *     carry the fee bump's hash, and these checks read the inner transaction,
 *     the one the sender signed);
 *   - the event must carry what the sender signed: its R_e is the
 *     r_e_point of the signed payload, its recipient the `to` argument, and
 *     its ciphertexts the payload's; C_transfer is read from the payload.
 * And from outside the file (FallbackTransferLookup), failing closed: the
 * testnet's Horizon must know the transaction, say it succeeded (so the
 * token's verifier accepted its proof), at the same ledger the archive says,
 * with the same envelope, and as the transaction that entered the ledger (not
 * as the inner transaction of a fee bump, whose hash the events do not carry). The ledger that decides "older than the RPC
 * window" is Horizon's: an archived transaction inside the window that the
 * RPC does not know is refused. No answer from Horizon, an unknown or a
 * failed transaction: the transfer is not used.
 * The review and `npm run verify` read the RPC first and the archive only for
 * what the RPC no longer has.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { Address, FeeBumpTransaction, Keypair, StrKey, Transaction, TransactionBuilder, xdr, type rpc } from "@stellar/stellar-sdk";
import { TESTNET, cTransferOf, errorMessage, innerEnvelope, rpcServer, transferPayloadOf, type FoundTransfer, type TransferLookup } from "@warrant/chain";
import { bytesToBigInt, toHex } from "@warrant/core";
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
  // The digest is computed by whoever writes the file: it says nothing about the fields (verification of 20/12, V4).
  const ledger = (n: unknown): boolean => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  if (!ledger(f.fromLedger) || !ledger(f.toLedger) || f.fromLedger > f.toLedger) throw new Error(`${source}: the ledgers it covers are not numbers (the archive was changed)`);
  const hash = (h: unknown): boolean => typeof h === "string" && /^[0-9a-f]{64}$/.test(h);
  const event = (e: Partial<ArchivedEvent>): boolean =>
    ledger(e.ledger) && typeof e.id === "string" && /^\d+-\d+$/.test(e.id) && hash(e.txHash) && Array.isArray(e.topic) && e.topic.every((t) => typeof t === "string") && typeof e.value === "string";
  const envelopes = f.envelopes !== null && typeof f.envelopes === "object" ? Object.entries(f.envelopes) : null;
  if (!Array.isArray(f.events) || !f.events.every(event) || envelopes === null || !envelopes.every(([k, v]) => hash(k) && typeof v === "string")) {
    throw new Error(`${source}: an event of the archive is not in the form npm run archive writes (the archive was changed)`);
  }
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
    // A fee bump is archived under its own hash, the one its events carry (checked above); the sender signed the inner transaction.
    const signedTx = tx instanceof FeeBumpTransaction ? tx.innerTransaction : tx;
    const envelope = innerEnvelope(xdr.TransactionEnvelope.fromXDR(b64, "base64"));
    if (!(signedTx instanceof Transaction) || envelope === null) throw new Error(`archive: transaction ${short} is not a plain signed transaction, nor one inside a fee bump (the archive was changed)`);
    const call = envelope.v1().tx().operations()[0]!.body().invokeHostFunctionOp().hostFunction().invokeContract();
    const invoked = Address.fromScAddress(call.contractAddress()).toString();
    if (invoked !== this.file.token) throw new Error(`archive: transaction ${short} calls another contract (${invoked}), not the token (the archive was changed)`);
    if (call.functionName().toString() !== "confidential_transfer") throw new Error(`archive: transaction ${short} calls ${call.functionName().toString()}, not confidential_transfer (the archive answers only for plain confidential transfers)`);
    const signedTo = (() => {
      try {
        return Address.fromScVal(call.args()[1]!).toString();
      } catch {
        return null;
      }
    })();
    // The hash does not cover the signatures: a copy of a transfer with another fee or sequence has a new hash that never
    // entered a ledger. Only the sender can sign such a copy, so the source account must be the sender and must have signed.
    // In a fee bump, the sponsor's signature covers the fee bump; only the sender's, on the inner transaction, counts here.
    const sender = signedTx.source;
    const kp = StrKey.isValidEd25519PublicKey(sender) ? Keypair.fromPublicKey(sender) : null;
    const signed = kp !== null && signedTx.signatures.some((s) => s.hint().equals(kp.signatureHint()) && kp.verify(signedTx.hash(), s.signature()));
    const payload = transferPayloadOf(envelope);
    const signedRe = payload["r_e_point"];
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
      // The recipient and the ciphertexts the review shows and the authority opens are the ones the sender signed.
      const fields: [string, bigint][] = [["v_tilde", ev.vTilde], ["b_tilde", ev.bTilde], ["sigma", ev.sigma], ["v_tilde_aud_r", ev.vAudR], ["r_tilde_aud_r", ev.rAudR], ["v_tilde_aud_s", ev.vAudS], ["b_tilde_aud_s", ev.bAudS], ["r_tilde_aud_s", ev.rAudS]];
      const off = fields.find(([k, v]) => !payload[k] || bytesToBigInt(payload[k]!) !== v);
      if (signedTo !== ev.to || off) throw new Error(`archive: event ${e.id} does not carry what the sender signed (${off ? off[0] : "the recipient"} differs; the archive was changed)`);
      out.push({ event: { txHash: new Uint8Array(txHash), eventIndex }, ledger: e.ledger, transfer: ev, cTransfer: cTransferOf(envelope), source: "archive" });
    }
    return out;
  }

  async transferAt(ref: { txHash: Uint8Array; eventIndex: number }): Promise<FoundTransfer | null> {
    return (await this.transfersOf(ref.txHash)).find((t) => t.event.eventIndex === ref.eventIndex) ?? null;
  }
}

/** What the testnet's Horizon says of a transaction. */
export interface ConfirmedTx {
  successful: boolean;
  ledger: number;
  /** The signed envelope, base64 XDR (for a fee bump, the fee bump's). */
  envelopeXdr: string;
  /**
   * The hash of the transaction that entered the ledger, whichever hash was
   * asked: for a fee bump, the fee bump's (Horizon also answers for the hash
   * of the transaction inside it), which is the one the token's events carry.
   */
  hash: string;
}

/** Looks a transaction up outside the archive: null when it is not known (it never entered a ledger). */
export type TxConfirmer = (hash: string) => Promise<ConfirmedTx | null>;

/** GET /transactions/<hash> on the testnet's Horizon (the SDF, as the RPC). Throws when Horizon does not answer clearly. */
export async function horizonTransaction(hash: string): Promise<ConfirmedTx | null> {
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error("not a transaction hash");
  const res = await fetch(`${TESTNET.horizonUrl}/transactions/${hash}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Horizon answered HTTP ${res.status}`);
  const j = (await res.json()) as Record<string, unknown>;
  if (j.hash !== hash || typeof j.successful !== "boolean" || typeof j.ledger !== "number" || typeof j.envelope_xdr !== "string") throw new Error("Horizon's answer is not the record of this transaction");
  // A fee bump (audit F8): Horizon gives the same record for its hash and for the inner transaction's, with both hashes.
  const outer = (j.fee_bump_transaction as { hash?: unknown } | undefined)?.hash;
  const inner = (j.inner_transaction as { hash?: unknown } | undefined)?.hash;
  if (j.fee_bump_transaction !== undefined && (typeof outer !== "string" || typeof inner !== "string" || (hash !== outer && hash !== inner))) throw new Error("Horizon's answer is not the record of this transaction");
  return { successful: j.successful, ledger: j.ledger, envelopeXdr: j.envelope_xdr, hash: typeof outer === "string" ? outer : hash };
}

/**
 * The RPC first; the archive for what the RPC no longer has (older than its
 * window), and only once a source outside the archive (`confirm`: the
 * testnet's Horizon) says the transaction entered a ledger and succeeded, at
 * the archive's ledger, with the archive's envelope. The ledger returned is
 * the confirmed one; with `oldestLedger` (the RPC's first ledger), a
 * transaction inside the RPC window that the RPC does not know is refused.
 */
export class FallbackTransferLookup implements TransferLookup {
  constructor(
    readonly primary: TransferLookup,
    readonly archive: ArchiveTransferLookup,
    readonly oldestLedger: (() => Promise<number>) | null = null,
    readonly confirm: TxConfirmer = horizonTransaction,
  ) {}

  private async confirmed(found: FoundTransfer[]): Promise<FoundTransfer[]> {
    if (found.length === 0) return found;
    const hex = toHex(found[0]!.event.txHash);
    const short = `${hex.slice(0, 12)}...`;
    let answer: ConfirmedTx | null;
    try {
      answer = await this.confirm(hex);
    } catch (err) {
      throw new Error(`archive: the testnet's Horizon did not confirm transaction ${short} (${errorMessage(err)}): nothing outside the archive says it entered a ledger, so it is not used; run the command again later`);
    }
    const h = answer;
    if (h === null) throw new Error(`archive: the testnet's Horizon does not know transaction ${short}: it never entered a ledger (the archive was changed)`);
    if (!h.successful) throw new Error(`archive: transaction ${short} failed on chain (Horizon): the token did not accept it`);
    if (h.hash !== hex) throw new Error(`archive: transaction ${short} entered the ledger inside fee bump ${h.hash.slice(0, 12)}... (Horizon), and the token's events carry the fee bump's hash, not this one (the archive was changed)`);
    if (h.envelopeXdr !== this.archive.file.envelopes[hex]) throw new Error(`archive: the envelope of transaction ${short} is not the one Horizon has (the archive was changed)`);
    const bad = found.find((t) => t.ledger !== h.ledger);
    if (bad) throw new Error(`archive: transaction ${short} is at ledger ${h.ledger} (Horizon), not ${bad.ledger} as the archive says (the archive was changed)`);
    if (this.oldestLedger) {
      const oldest = await this.oldestLedger();
      if (h.ledger >= oldest) throw new Error(`archive: transaction ${short} is at ledger ${h.ledger} (Horizon), inside the RPC window (from ledger ${oldest}), but the RPC does not know it: it is not used`);
    }
    return found.map((t) => ({ ...t, ledger: h.ledger }));
  }

  async transfersOf(txHash: Uint8Array): Promise<FoundTransfer[]> {
    const p = await this.primary.transfersOf(txHash);
    return p.length > 0 ? p : this.confirmed(await this.archive.transfersOf(txHash));
  }

  async transferAt(ref: { txHash: Uint8Array; eventIndex: number }): Promise<FoundTransfer | null> {
    const p = await this.primary.transferAt(ref);
    if (p) return p;
    const a = await this.archive.transferAt(ref);
    return a ? ((await this.confirmed([a]))[0] ?? null) : null;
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
