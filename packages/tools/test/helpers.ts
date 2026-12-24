/**
 * TEST SUPPORT: the demo's story against the in-memory contract of
 * packages/chain/testing. Three guardian homes, the DKG, two synthetic
 * transfers under the group key, an authority, warrant 1 scoped to transfer 1,
 * guardian 1 honest, guardian 2 rogue (or honest), guardian 3 silent, LATE,
 * then the authority publishes the trail. Snapshots come from collect().
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { TESTNET, parseInstance, tokenPins, warrantPins, type DeliveryItem, type DeployedInstance, type ScopeItem, type TokenWiring } from "@warrant/chain";
import {
  be32,
  bundleHash,
  concat,
  encodeBundle,
  instanceCtx,
  networkId,
  pointFromBytes,
  pointHex,
  sealEnvelope,
  toHex,
  transferEventToJson,
} from "@warrant/core";

import { MemoryTransfers, MemoryWarrant, syntheticTransfer, type SyntheticTransfer } from "../../chain/testing/memory.js";
import { createAuthority, openResult, openWarrant, publishTrail, publishableOrders, registerAuthority, scopeFromTransfers, type AuthorityIdentity } from "../../cli/src/authority-core.js";
import { approveAndDeliver, dkgStep, guardianContext, type GuardianContext } from "../../guardian/src/guardian.js";
import { initIdentity } from "../../guardian/src/identity.js";
import { loadShare } from "../../guardian/src/secrets.js";
import { collect, type InstanceInfo, type InstanceReader } from "../src/collect.js";
import { REPO_ROOT } from "../src/infra.js";
import { evidenceFromOpening } from "../src/evidence.js";
import { rogueBundle, type RogueMode } from "../src/demo/rogue.js";
import { eventRefJson, type Snapshot, type TransferJson } from "../src/snapshot.js";

// Every scenario makes three guardian homes and an authority home; remove them when the test process ends.
const made: string[] = [];
process.on("exit", () => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
const fresh = () => {
  const d = mkdtempSync(join(tmpdir(), "warrant-tools-"));
  made.push(d);
  return join(d, "home");
};
const utf8 = (s: string) => new TextEncoder().encode(s);
/** The build the in-memory contract plays: the current pin of contracts/warrant. */
export const CURRENT_WASM = warrantPins(REPO_ROOT).at(-1)!.sha256;
export const LEGAL = "Example Court, testnet fiction: order 2026-12-15/demo-1";

/** The pins a named token is judged with (chain/token.ts), from this checkout. */
export const TOKEN_PINS = tokenPins(REPO_ROOT);

/** The pinned token, wired to `registry` and to the shared testnet verifier (deployments/confidential-token.json), as the network shows the reference token. */
export const tokenWiringOf = (registry: string): TokenWiring => ({
  token: { kind: "wasm", sha256: TOKEN_PINS.tokenWasm[0]! },
  auditor: registry,
  verifier: "CAEYQ5TWWCWHX74KDVMBLUVQY3ZHT7SYXKYVGXWKUQ6VI2FDDAS5HZXS",
  verifierExecutable: { kind: "wasm", sha256: TOKEN_PINS.verifierWasm[0]! },
  verifierHasAdmin: false,
  verifierRoles: [],
  verificationKeys: { ...TOKEN_PINS.verificationKeys },
});

export interface Scenario {
  chain: MemoryWarrant;
  transfers: MemoryTransfers;
  instance: DeployedInstance;
  ctxs: GuardianContext[];
  homes: string[];
  auth: AuthorityIdentity;
  t1: SyntheticTransfer;
  t2: SyntheticTransfer;
  id: number;
  published: Map<string, DeliveryItem[]>;
  info: InstanceInfo;
  reader: InstanceReader;
  snapshot(): Promise<Snapshot>;
}

export function transferJson(t: SyntheticTransfer, label: string): TransferJson {
  return { event: eventRefJson(t.event), ledger: t.ledger, transfer: transferEventToJson(t.transfer), cTransfer: pointHex(t.cTransfer), label };
}

/** Sets up the instance, runs the DKG, makes two transfers and opens warrant 1 for transfer 1. */
export async function scenario(): Promise<Scenario> {
  const homes = [fresh(), fresh(), fresh()];
  const ids = await Promise.all(homes.map((h, i) => initIdentity(h, { label: `guardian ${i + 1}`, fund: async () => "funded" })));
  const chain = new MemoryWarrant(ids.map((r) => ({ address: r.identity.address, x25519: r.identity.box.publicKey })));
  // It runs the current pinned build, as a new instance does.
  chain.wasm = CURRENT_WASM;
  const published = new Map<string, DeliveryItem[]>();
  const publish = chain.publishDelivery.bind(chain);
  chain.publishDelivery = async (signer, id, g, items) => {
    const r = await publish(signer, id, g, items);
    published.set(`${id}/${g}`, items);
    return r;
  };
  const transfers = new MemoryTransfers();
  const info: InstanceInfo = {
    contract: chain.contractId,
    // The registry the contract is configured with: verify reads config() and compares the instance file with it.
    registry: chain.registryId,
    auditorId: 0,
    token: "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO",
    guardians: ids.map((r, i) => ({ index: i + 1, address: r.identity.address, x25519: toHex(r.identity.box.publicKey), label: `guardian ${i + 1}` })),
  };
  const instance = parseInstance(
    {
      network: "testnet",
      contract: chain.contractId,
      registry: info.registry,
      auditorId: 0,
      token: info.token,
      guardians: ids.map((r, i) => ({ index: i + 1, address: r.identity.address, x25519: `x25519:${toHex(r.identity.box.publicKey)}` })),
    },
    "memory",
  ) as DeployedInstance;
  const ctxs: GuardianContext[] = [];
  for (const [i, r] of ids.entries()) ctxs.push(await guardianContext({ home: homes[i]!, identity: r.identity, instance, chain, transfers }));
  for (let round = 0; round < 12; round += 1) {
    const outs = [];
    for (const c of ctxs) outs.push(await dkgStep(c));
    if (outs.every((o) => o.kind === "done")) break;
  }
  const K = pointFromBytes((await chain.groupKey())!.key);
  const t1 = syntheticTransfer(K, 250_000_000n, 750_000_000n);
  const t2 = syntheticTransfer(K, 175_000_000n, 575_000_000n);
  transfers.add(t1);
  transfers.add(t2);
  const auth = createAuthority(fresh(), "Example Court, testnet fiction");
  await registerAuthority(chain, auth);
  const items = await scopeFromTransfers(transfers, [{ txHash: t1.event.txHash }]);
  const opened = await openWarrant(chain, auth, { items, legalText: LEGAL, noticeIn: 120, expiresIn: 100 });
  // The operator names the authority and files the sealed legal basis (never its text) in the instance file the guardians read.
  instance.labels[auth.address] = auth.label;
  instance.sealedDocuments[toHex(opened.legalHash)] = opened.legalDocument;
  const tjson = [transferJson(t1, "transfer 1 (Alice to Bob, 25 XLM)"), transferJson(t2, "transfer 2 (Alice to Bob, 17.5 XLM)")];
  const reader: InstanceReader = {
    chain,
    ledger: async () => ({ sequence: chain.txs.length + 1, closeTime: chain.clock }),
    registryKey: async (_r, id) => chain.registry.get(id) ?? null,
    published: async (id, g) => published.get(`${id}/${g}`) ?? null,
    extensions: async () => [],
    transfer: async (ref) => tjson.find((t) => t.event.txHash === toHex(ref.txHash) && t.event.eventIndex === ref.eventIndex) ?? null,
    events: async () => ({ events: [], gaps: [] }),
    txs: async () => [],
    // The token as the network shows the reference one: the pinned code, wired to this contract's registry and to the shared verifier.
    tokenWiring: async () => tokenWiringOf(chain.registryId),
  };
  const sc: Scenario = {
    chain,
    transfers,
    instance,
    ctxs,
    homes,
    auth,
    t1,
    t2,
    id: opened.id,
    published,
    info: { ...info, labels: { [auth.address]: auth.label }, sealedDocuments: { [toHex(opened.legalHash)]: opened.legalDocument } },
    reader,
    snapshot: () => collect(reader, sc.info, { transfers: tjson.map((t) => ({ event: t.event, label: t.label! })), readTxs: false }),
  };
  return sc;
}

/** Guardian 2 votes and delivers a rogue bundle (or honestly), then guardian 1 approves and delivers. */
/**
 * "badproof" (tests only): guardian 2 delivers one in-scope item with the
 * right point whose proof belongs to another statement. Nothing in the
 * contract of main refuses it; the contract of the gaps branch records it as
 * BadProof when someone calls challenge_item.
 */
export async function approveWith(sc: Scenario, rogue: RogueMode | "badproof" | "noncanonical" | null): Promise<void> {
  const g2 = sc.ctxs[1]!;
  const g1 = sc.ctxs[0]!;
  const silent = { waitSeconds: 0, emit: () => undefined };
  if (rogue === null) {
    await approveAndDeliver(g2, sc.id, { ...silent, recordFromReading: true });
    await approveAndDeliver(g1, sc.id, { ...silent, recordFromReading: true });
    await approveAndDeliver(g2, sc.id, { ...silent, recordFromReading: true });
    return;
  }
  const w = (await sc.chain.warrant(sc.id))!;
  await sc.chain.approveAuthority(g2.identity.keypair, w.authority);
  await sc.chain.approve(g2.identity.keypair, sc.id);
  await approveAndDeliver(g1, sc.id, { ...silent, recordFromReading: true });
  const share = loadShare(g2.home, sc.chain.contractId)!;
  const auth = (await sc.chain.authority(w.authority))!;
  const inst = instanceCtx(networkId(TESTNET.passphrase), sc.chain.contractId);
  const scope = await scopeFromTransfers(sc.transfers, [{ txHash: sc.t1.event.txHash }]);
  let items = await rogueBundle({ mode: rogue === "badproof" || rogue === "noncanonical" ? "disguise" : rogue, index: 2, share: share.share, authorityKey: pointFromBytes(auth.key), instanceBytes: inst, warrant: sc.id, scope, transfers: sc.transfers, smuggle: sc.t2 });
  if (rogue === "badproof") items = [{ ...items[0]!, proof: items[1]!.proof }];
  // "noncanonical" (tests only): U is not a point at all (coordinates past the field), bytes the contract stores without decoding.
  if (rogue === "noncanonical") items = [{ ...items[0]!, u: new Uint8Array(64).fill(0xff) }];
  const env = sealEnvelope([auth.x25519, ...g2.guardians.map((g) => g.x25519)], encodeBundle(items), concat(utf8("WARRANT_BUNDLE_ENVELOPE_V1"), inst, be32(sc.id), be32(2)));
  await sc.chain.deliver(g2.identity.keypair, sc.id, bundleHash(sc.id, 2, items), env);
}

/** Guardians 1 and 2 approve warrant `id`; guardian 1 delivers all of `scope`, guardian 2 only its first `n` items, each correct. */
export async function approveShort(sc: Scenario, id: number, scope: ScopeItem[], n: number): Promise<void> {
  const [g1, g2] = [sc.ctxs[0]!, sc.ctxs[1]!];
  const w = (await sc.chain.warrant(id))!;
  await sc.chain.approveAuthority(g2.identity.keypair, w.authority);
  await sc.chain.approve(g2.identity.keypair, id);
  await approveAndDeliver(g1, id, { waitSeconds: 0, emit: () => undefined, recordFromReading: true });
  const auth = (await sc.chain.authority(w.authority))!;
  const inst = instanceCtx(networkId(TESTNET.passphrase), sc.chain.contractId);
  const share = loadShare(g2.home, sc.chain.contractId)!.share;
  // rogueBundle puts the honest items first and the smuggled one last: only the honest ones are kept.
  const items = (await rogueBundle({ mode: "disguise", index: 2, share, authorityKey: pointFromBytes(auth.key), instanceBytes: inst, warrant: id, scope: scope.slice(0, n), transfers: sc.transfers, smuggle: sc.t2 })).slice(0, n);
  const env = sealEnvelope([auth.x25519, ...g2.guardians.map((g) => g.x25519)], encodeBundle(items), concat(utf8("WARRANT_BUNDLE_ENVELOPE_V1"), inst, be32(id), be32(2)));
  await sc.chain.deliver(g2.identity.keypair, id, bundleHash(id, 2, items), env);
}

/** Past notice + grace: the warrant is LATE. */
export function passNotice(sc: Scenario): void {
  sc.chain.clock += 200;
}

export async function publish(sc: Scenario): Promise<void> {
  await publishTrail(sc.chain, sc.auth, sc.id);
}

/** At the notice date the authority publishes the order texts with their salts (npm run authority -- publish <id> --record). */
export async function publishTexts(sc: Scenario, opts: { unapproved?: boolean } = {}): Promise<void> {
  const out = await publishableOrders(sc.chain, sc.auth, { sealedDocuments: sc.info.sealedDocuments ?? {} }, sc.id, opts);
  sc.info.publishedDocuments = { ...(sc.info.publishedDocuments ?? {}), ...Object.fromEntries(out.documents.map((d) => [d.hash, d.document])) };
}

export async function evidence(sc: Scenario) {
  const r = await openResult(sc.chain, sc.auth, sc.transfers, sc.id);
  const bundles: Record<string, string> = {};
  for (const g of r.events[0]!.used) bundles[String(g)] = toHex((await sc.chain.delivery(sc.id, g))!.bundleHash);
  return evidenceFromOpening(sc.chain.contractId, sc.id, r.events[0]!, bundles);
}
