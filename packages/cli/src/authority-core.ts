/**
 * The authority (a court, for the demo "Example Court, testnet fiction"):
 *
 *   identity   a testnet account, a Grumpkin key A = a*H that deliveries are
 *              encrypted to, and an X25519 key for the sealed scope and bundles,
 *              kept in <home>/authority.json (mode 600)
 *   register   propose_authority with a proof of possession of a
 *   open       a warrant whose scope is built from real transfer events read
 *              from the chain (R_e of each event), sealed for the 3 guardians
 *              and the authority; the text of the legal basis is sealed to
 *              each guardian too, and only its salted commitment goes on chain
 *   result     open each delivery, check its proof against K_i and R_e,
 *              combine two, open the transfer and check it against C_transfer
 *   publish    at the notice date, reveal the scope, publish the bundles and
 *              the order texts with their salts
 */

import { randomBytes } from "node:crypto";
import { join } from "node:path";

import { sha256 } from "@noble/hashes/sha2";
import { Keypair } from "@stellar/stellar-sdk";
import {
  ContractError,
  TESTNET,
  warrantVerification,
  withSealedDocument,
  type DeployedInstance,
  type FoundTransfer,
  type InstanceFile,
  type PublishedDocument,
  type SealedDocument,
  type TransferLookup,
  type TxResult,
  type WarrantApi,
} from "@warrant/chain";
import {
  AUTHORITY_POP_DOMAIN,
  AUTHORITY_RECIPIENT,
  H,
  authorityCtx,
  be32,
  bundleHash,
  bytesToBigInt,
  concat,
  decodeBundle,
  decodeScope,
  deliveryCtx,
  deliveryProofFromBytes,
  encodeScope,
  fromHex,
  instanceCtx,
  lagrangeAtZero,
  mul,
  networkId,
  openDelivery,
  openEnvelope,
  openOrderText,
  openTransfer,
  opensCommitment,
  pointFromBytes,
  pointToBytes,
  proofToBytes,
  proveSchnorr,
  scalarHex,
  scopeEnvelopeInfo,
  scopeHash,
  sealEnvelope,
  sealOrderText,
  secureScalar,
  toHex,
  verifyDelivery,
  x25519Keypair,
  type DeliveryItem,
  type EventRef,
  type Point,
  type ScopeItem,
  type X25519Keypair,
} from "@warrant/core";

import { readSecretJson, writeSecretJson } from "./store.js";

const utf8 = (s: string) => new TextEncoder().encode(s);
const same = (a: Uint8Array, b: Uint8Array) => toHex(a) === toHex(b);

interface AuthorityFile {
  version: 1;
  label: string;
  stellarSecret: string;
  grumpkinSecret: string;
  x25519Secret: string;
  createdAt: string;
}

export interface AuthorityIdentity {
  label: string;
  address: string;
  keypair: Keypair;
  a: bigint;
  A: Point;
  box: X25519Keypair;
}

const authorityPath = (home: string) => join(home, "authority.json");

function fromFile(f: AuthorityFile): AuthorityIdentity {
  const keypair = Keypair.fromSecret(f.stellarSecret);
  const a = bytesToBigInt(fromHex(f.grumpkinSecret));
  return { label: f.label, address: keypair.publicKey(), keypair, a, A: mul(a, H), box: x25519Keypair(fromHex(f.x25519Secret)) };
}

export function loadAuthority(home: string): AuthorityIdentity | null {
  const f = readSecretJson<AuthorityFile>(authorityPath(home));
  return f ? fromFile(f) : null;
}

/** Creates the authority identity once; later calls return the same one. */
export function createAuthority(home: string, label: string): AuthorityIdentity {
  const have = readSecretJson<AuthorityFile>(authorityPath(home));
  if (have) return fromFile(have);
  const f: AuthorityFile = {
    version: 1,
    label,
    stellarSecret: Keypair.random().secret(),
    grumpkinSecret: scalarHex(secureScalar()),
    x25519Secret: toHex(x25519Keypair().secret),
    createdAt: new Date().toISOString(),
  };
  writeSecretJson(authorityPath(home), f);
  return fromFile(f);
}

const instanceOf = (chain: WarrantApi) => instanceCtx(networkId(TESTNET.passphrase), chain.contractId);

/** propose_authority with the proof of possession of a; returns null if already registered. */
export async function registerAuthority(chain: WarrantApi, auth: AuthorityIdentity): Promise<TxResult | null> {
  if (await chain.authority(auth.address)) return null;
  const pop = proveSchnorr(AUTHORITY_POP_DOMAIN, auth.a, auth.A, authorityCtx(instanceOf(chain), auth.address));
  return chain.proposeAuthority(auth.keypair, pointToBytes(auth.A), proofToBytes(pop), auth.box.publicKey, sha256(utf8(auth.label)));
}

/** Scope items from transactions on chain: every transfer event of each transaction, or the one at eventIndex. */
export async function scopeFromTransfers(transfers: TransferLookup, refs: { txHash: Uint8Array; eventIndex?: number }[]): Promise<ScopeItem[]> {
  const items: ScopeItem[] = [];
  for (const r of refs) {
    const all = await transfers.transfersOf(r.txHash);
    const pick = r.eventIndex === undefined ? all : all.filter((t) => t.event.eventIndex === r.eventIndex);
    if (pick.length === 0) throw new Error(`no confidential transfer event in transaction ${toHex(r.txHash)}${r.eventIndex === undefined ? "" : ` at index ${r.eventIndex}`} (or it is older than the RPC window)`);
    for (const t of pick) items.push({ event: t.event, rE: pointToBytes(t.transfer.rE) });
  }
  if (items.length > 8) throw new Error("a warrant covers at most 8 events");
  return items;
}

export interface OpenOptions {
  items: ScopeItem[];
  legalText: string;
  noticeIn: number;
  expiresIn: number;
}

export interface OpenedWarrant {
  id: number;
  tx: TxResult;
  scopeHash: Uint8Array;
  /** The salted commitment to the legal basis text (legal_basis_hash on chain). */
  legalHash: Uint8Array;
  /** The salt of that commitment: secret until the notice date (it is also inside the authority's own box). */
  legalSalt: Uint8Array;
  /** The text sealed to each guardian and to the authority, for the instance file (recordOpened). */
  legalDocument: SealedDocument;
  noticeAt: number;
  expiresAt: number;
}

/** Who receives a sealed court order: the three guardians, and the authority itself (recipient 0) to publish it at the notice date. */
async function orderRecipients(chain: WarrantApi, auth: AuthorityIdentity) {
  const guardians = await chain.guardians();
  return [...guardians.map((g) => ({ index: g.index, x25519: g.x25519 })), { index: AUTHORITY_RECIPIENT, x25519: auth.box.publicKey }];
}

function sealedDocument(kind: SealedDocument["kind"], auth: AuthorityIdentity, boxes: Map<number, Uint8Array>): SealedDocument {
  return { kind, authority: auth.address, boxes: Object.fromEntries([...boxes].sort(([a], [b]) => a - b).map(([r, b]) => [String(r), toHex(b)])) };
}

export async function openWarrant(chain: WarrantApi, auth: AuthorityIdentity, o: OpenOptions): Promise<OpenedWarrant> {
  const salt = new Uint8Array(randomBytes(32));
  const sh = scopeHash(o.items, salt);
  const guardians = await chain.guardians();
  const legal = sealOrderText(o.legalText, instanceOf(chain), auth.address, await orderRecipients(chain, auth));
  const legalHash = legal.commitment;
  const envelope = sealEnvelope([...guardians.map((g) => g.x25519), auth.box.publicKey], encodeScope(o.items, salt), scopeEnvelopeInfo(instanceOf(chain), auth.address, legalHash, sh));
  const now = await chain.now();
  const noticeAt = now + o.noticeIn;
  const expiresAt = now + o.expiresIn;
  const tx = await chain.openWarrant(auth.keypair, { scopeHash: sh, legalBasisHash: legalHash, envelope, noticeAt, sunsetAt: null, expiresAt });
  return { id: tx.id, tx, scopeHash: sh, legalHash, legalSalt: legal.salt, legalDocument: sealedDocument("legal-basis", auth, legal.boxes), noticeAt, expiresAt };
}

/**
 * The instance file with the sealed copies of a court order filed under its
 * commitment, and the authority's name (public: the chain keeps only its
 * hash, and the guardians' review shows it). The name is the authority's own
 * claim, not a vouch: what vouches for an authority is the guardians'
 * endorsement on chain (audit G4). The text itself is never written.
 */
export function recordSealed(file: InstanceFile, auth: AuthorityIdentity, commitment: Uint8Array, doc: SealedDocument): InstanceFile {
  return withSealedDocument({ ...file, labels: { ...(file.labels ?? {}), [auth.address]: auth.label } }, toHex(commitment), doc);
}

/** What `npm run authority -- open --record` writes: the sealed legal basis of the warrant just opened. */
export function recordOpened(file: InstanceFile, auth: AuthorityIdentity, w: Pick<OpenedWarrant, "legalHash" | "legalDocument">): InstanceFile {
  return recordSealed(file, auth, w.legalHash, w.legalDocument);
}

export interface ExtensionOptions {
  /** The text of the new court order: sealed to each guardian; only its salted commitment goes on chain. */
  orderText: string;
  /** The new notice date, as seconds from now or as a unix time. */
  noticeIn?: number;
  noticeAt?: number;
}

export interface RequestedExtension {
  tx: TxResult;
  newNoticeAt: number;
  /** The salted commitment to the order text (order_hash on chain). */
  orderHash: Uint8Array;
  orderSalt: Uint8Array;
  /** The order text sealed to each guardian and to the authority, for the instance file (recordSealed). */
  orderDocument: SealedDocument;
}

/** The authority asks to move the notice date of its warrant `id` under a new order (request_extension). Two guardians then approve it. */
export async function requestExtension(chain: WarrantApi, auth: AuthorityIdentity, id: number, o: ExtensionOptions): Promise<RequestedExtension> {
  const w = await chain.warrant(id);
  if (!w) throw new Error(`warrant ${id} does not exist`);
  if (w.authority !== auth.address) throw new Error(`warrant ${id} belongs to another authority (${w.authority})`);
  if ((o.noticeIn === undefined) === (o.noticeAt === undefined)) throw new Error("give the new notice date either as a duration from now or as a date");
  const newNoticeAt = o.noticeAt ?? (await chain.now()) + o.noticeIn!;
  const order = sealOrderText(o.orderText, instanceOf(chain), auth.address, await orderRecipients(chain, auth));
  const tx = await chain.requestExtension(auth.keypair, id, newNoticeAt, order.commitment);
  return { tx, newNoticeAt, orderHash: order.commitment, orderSalt: order.salt, orderDocument: sealedDocument("extension-order", auth, order.boxes) };
}

export interface PublishableOrders {
  /** Each court order of the warrant, opened from the authority's own box and checked against its commitment. */
  documents: { hash: string; kind: SealedDocument["kind"]; document: PublishedDocument }[];
  /** Commitments whose sealed copy is not in the instance file, or does not open for the authority. */
  missing: string[];
  /**
   * Commitments kept sealed because the warrant was never approved (rejected,
   * or expired without a quorum): published only with `unapproved: true`.
   */
  unapproved: string[];
}

/**
 * At the notice date (the current one, after any extension): the texts of the
 * warrant's legal basis and of every applied extension order, with their
 * salts, ready for the instance file (withPublishedDocuments). Before it, an
 * error: publishing earlier would tip off the target.
 *
 * Only for an approved warrant, by default. The text of a warrant never
 * approved stays sealed after its notice date too: its commitment and the
 * votes already show that it was asked for and who refused it, and its text
 * would expose a person with no authorized basis. `unapproved: true`
 * (npm run authority -- publish <id> --unapproved) publishes it on purpose.
 */
export async function publishableOrders(chain: WarrantApi, auth: AuthorityIdentity, inst: Pick<DeployedInstance, "sealedDocuments">, id: number, opts: { unapproved?: boolean } = {}): Promise<PublishableOrders> {
  const w = await chain.warrant(id);
  if (!w) throw new Error(`warrant ${id} does not exist`);
  if (w.authority !== auth.address) throw new Error(`warrant ${id} belongs to another authority (${w.authority})`);
  const now = await chain.now();
  if (now < w.noticeAt) throw new Error(`the notice date of warrant ${id} has not passed (${new Date(w.noticeAt * 1000).toISOString()}): its order texts stay sealed until then`);
  const hashes = [w.legalBasisHash, ...(await chain.extensions(id)).map((x) => x.orderHash)];
  const out: PublishableOrders = { documents: [], missing: [], unapproved: [] };
  if (w.decision !== "Approved" && !opts.unapproved) {
    out.unapproved = hashes.map((h) => toHex(h));
    return out;
  }
  for (const h of hashes) {
    const hash = toHex(h);
    const doc = inst.sealedDocuments[hash];
    const box = doc?.boxes[String(AUTHORITY_RECIPIENT)];
    const opened = doc && box ? openOrderText(auth.box, AUTHORITY_RECIPIENT, fromHex(box), instanceOf(chain), w.authority, h) : null;
    if (!doc || !opened?.ok) {
      out.missing.push(hash);
      continue;
    }
    out.documents.push({ hash, kind: doc.kind, document: { text: opened.text, salt: toHex(opened.salt) } });
  }
  return out;
}

export interface OpenedEvent {
  event: EventRef;
  txHash: string;
  amount: bigint;
  senderBalance: bigint;
  senderBlinding: bigint;
  rTransfer: bigint;
  channelsAgree: boolean;
  cTransferOk: boolean;
  used: number[];
  invalid: number[];
}

export interface WarrantResult {
  id: number;
  /** `unreadable`: the sealed bundle does not open, or does not match the guardian's commitment on chain; none of it is used. */
  deliveries: { guardian: number; items: number; proofsOk: boolean; unreadable?: boolean }[];
  events: OpenedEvent[];
  /** The transfers of the scope that stay closed: fewer than two valid deliveries. `from`: the guardians whose delivery is valid. */
  unopened: { event: EventRef; txHash: string; from: number[]; invalid: number[] }[];
}

/** A delivered bundle that does not open, or whose items do not match the guardian's commitment on chain. */
export class UnreadableBundleError extends Error {
  constructor(readonly guardian: number) {
    super(`the bundle of guardian ${guardian} does not open, or does not match its commitment on chain`);
    this.name = "UnreadableBundleError";
  }
}

/**
 * The items guardian `g` delivered for warrant `id`: from its sealed bundle
 * while the trail is not published, and from the published items after (the
 * contract drops the sealed copy at publication and keeps the commitment).
 * Either way the items must match the commitment on chain (UnreadableBundleError).
 */
export async function deliveredItems(chain: WarrantApi, auth: AuthorityIdentity, id: number, g: number): Promise<DeliveryItem[] | null> {
  const d = await chain.delivery(id, g);
  if (!d) return null;
  if (d.envelope.length === 0) {
    const items = await chain.published(id, g);
    if (items && !same(bundleHash(id, g, items), d.bundleHash)) throw new UnreadableBundleError(g);
    return items;
  }
  let items: DeliveryItem[];
  try {
    items = decodeBundle(openEnvelope(auth.box, 0, d.envelope, concat(utf8("WARRANT_BUNDLE_ENVELOPE_V1"), instanceOf(chain), be32(id), be32(g))));
  } catch {
    throw new UnreadableBundleError(g);
  }
  if (!same(bundleHash(id, g, items), d.bundleHash)) throw new UnreadableBundleError(g);
  return items;
}

/** Opens what the guardians delivered for warrant `id`: proofs checked, two partials combined per event, checked against C_transfer. Throws when no transfer of the scope opens. */
export async function openResult(chain: WarrantApi, auth: AuthorityIdentity, transfers: TransferLookup, id: number): Promise<WarrantResult> {
  const w = await chain.warrant(id);
  if (!w) throw new Error(`warrant ${id} does not exist`);
  if (w.authority !== auth.address) throw new Error(`warrant ${id} belongs to another authority (${w.authority})`);
  // The K_i of the generation of shares the warrant was opened in.
  const verification = await warrantVerification(chain, w);
  if (!verification) throw new Error("the instance has no group key");
  const instance = instanceOf(chain);
  const scope = decodeScope(openEnvelope(auth.box, 3, await chain.envelope(id), scopeEnvelopeInfo(instance, w.authority, w.legalBasisHash, w.scopeHash)));
  if (!same(scopeHash(scope.items, scope.salt), w.scopeHash)) throw new Error("the sealed scope does not match scope_hash");

  const partials = new Map<string, Map<number, Point>>();
  const invalid = new Map<string, number[]>();
  const deliveries: WarrantResult["deliveries"] = [];
  for (const g of w.delivered) {
    let items: DeliveryItem[] | null;
    try {
      items = await deliveredItems(chain, auth, id, g);
    } catch (err) {
      if (!(err instanceof UnreadableBundleError)) throw err;
      deliveries.push({ guardian: g, items: 0, proofsOk: false, unreadable: true });
      continue;
    }
    if (!items) continue;
    const Ki = pointFromBytes(verification[g - 1]!);
    let all = true;
    for (const it of items) {
      const key = `${toHex(it.event.txHash)}#${it.event.eventIndex}`;
      const inScope = scope.items.find((s) => same(s.event.txHash, it.event.txHash) && s.event.eventIndex === it.event.eventIndex);
      // Bytes the guardian chose: a point that does not decode makes the item invalid, like a proof that fails (audit K4).
      let del: { index: number; U: Point; V: Point; proof: ReturnType<typeof deliveryProofFromBytes> } | null;
      try {
        del = { index: g, U: pointFromBytes(it.u), V: pointFromBytes(it.v), proof: deliveryProofFromBytes(it.proof) };
      } catch {
        del = null;
      }
      const ok = del !== null && inScope !== undefined && same(inScope.rE, it.rE) && verifyDelivery(del, Ki, pointFromBytes(inScope.rE), auth.A, deliveryCtx(instance, id, it.event, it.rE));
      if (!ok || del === null) {
        all = false;
        invalid.set(key, [...(invalid.get(key) ?? []), g]);
        continue;
      }
      const m = partials.get(key) ?? new Map<number, Point>();
      m.set(g, openDelivery(auth.a, del));
      partials.set(key, m);
    }
    deliveries.push({ guardian: g, items: items.length, proofsOk: all });
  }

  const events: OpenedEvent[] = [];
  const unopened: WarrantResult["unopened"] = [];
  for (const it of scope.items) {
    const key = `${toHex(it.event.txHash)}#${it.event.eventIndex}`;
    const t: FoundTransfer | null = await transfers.transferAt(it.event);
    if (!t) throw new Error(`event ${key} is not on chain (or older than the RPC window)`);
    const m = partials.get(key) ?? new Map<number, Point>();
    if (m.size < 2) {
      // One transfer short of deliveries does not hold back the others of the same warrant.
      unopened.push({ event: it.event, txHash: toHex(it.event.txHash), from: [...m.keys()].sort(), invalid: invalid.get(key) ?? [] });
      continue;
    }
    const used = [...m.keys()].sort().slice(0, 2);
    const lambda = lagrangeAtZero(used);
    const S = mul(lambda.get(used[0]!)!, m.get(used[0]!)!).add(mul(lambda.get(used[1]!)!, m.get(used[1]!)!));
    const o = openTransfer(S, t.transfer);
    events.push({
      event: it.event,
      txHash: toHex(it.event.txHash),
      amount: o.amount,
      senderBalance: o.senderBalance,
      senderBlinding: o.senderBlinding,
      rTransfer: o.rTransfer,
      channelsAgree: o.channelsAgree,
      cTransferOk: opensCommitment(o.amount, o.rTransfer, t.cTransfer),
      used,
      invalid: invalid.get(key) ?? [],
    });
  }
  if (events.length === 0) {
    const u = unopened[0]!;
    throw new Error(`event ${u.txHash}#${u.event.eventIndex}: need 2 valid deliveries, have ${u.from.length}`);
  }
  return { id, deliveries, events, unopened };
}

/**
 * At the notice date the authority can also publish the trail (it holds the
 * scope and every bundle). A bundle that does not open, or does not match its
 * commitment, is skipped and listed in `unreadable`.
 */
export async function publishTrail(chain: WarrantApi, auth: AuthorityIdentity, id: number): Promise<TxResult[] & { unreadable: number[] }> {
  const w = await chain.warrant(id);
  if (!w) throw new Error(`warrant ${id} does not exist`);
  const instance = instanceOf(chain);
  const out: TxResult[] = [];
  const tolerate = async (p: Promise<TxResult>, name: string) => {
    try {
      out.push(await p);
    } catch (err) {
      if (!(err instanceof ContractError && err.errorName === name)) throw err;
    }
  };
  if (w.revealedAt === null) {
    const scope = decodeScope(openEnvelope(auth.box, 3, await chain.envelope(id), scopeEnvelopeInfo(instance, w.authority, w.legalBasisHash, w.scopeHash)));
    await tolerate(chain.revealScope(auth.keypair, id, scope.items, scope.salt), "AlreadyRevealed");
  }
  const unreadable: number[] = [];
  for (const g of w.delivered.filter((x) => !w.published.includes(x))) {
    let items: DeliveryItem[] | null;
    try {
      items = await deliveredItems(chain, auth, id, g);
    } catch (err) {
      if (!(err instanceof UnreadableBundleError)) throw err;
      unreadable.push(g);
      continue;
    }
    if (!items) continue;
    await tolerate(chain.publishDelivery(auth.keypair, id, g, items), "AlreadyPublished");
  }
  return Object.assign(out, { unreadable });
}
