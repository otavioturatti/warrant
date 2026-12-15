/**
 * Warrant contract, minimal full cycle on testnet (contracts/warrant at HEAD).
 *
 *   1. Deploy the contract for auditor id 3 of our OpenZeppelin v0.8.0
 *      registry (bytes identical to mainnet), with three guardian accounts and
 *      X25519 keys; the registry admin grants it the `manager` role.
 *   2. DKG over the network: post_dkg (proof of knowledge checked on chain),
 *      post_dkg_shares (X25519 + ChaCha20-Poly1305 boxes), each guardian reads
 *      and checks its shares from chain and confirms; the third confirmation
 *      writes K to the registry.
 *   3. A confidential transfer under auditor id 3, built and proven by the
 *      unmodified SDK, encrypted to K.
 *   4. An authority registers its key with a proof of possession checked on
 *      chain; guardians 1 and 2 endorse it.
 *   5. Warrant 1 (honest) and warrant 2 (guardian 2 disguises the point of
 *      another event under the scoped label): sealed scope, approvals by
 *      guardians 1 and 2, sealed deliveries. The authority opens the transfer
 *      from two encrypted deliveries and checks it against C_transfer.
 *   6. At the notice date warrant 1 is revealed and published (no violation).
 *      Warrant 2 is left silent until notice + grace: LATE, flagged on chain;
 *      then revealed and published: WrongPoint, guardian 2 suspended.
 *
 * Run: npm run gate:cycle (after `stellar contract build` in contracts/warrant).
 * Log: gate/logs/7-warrant-cycle.log. Summary: gate/deployments/testnet-cycle.json.
 */

import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { sha256 } from "@noble/hashes/sha2";
import { Address, nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk";
import {
  AUTHORITY_POP_DOMAIN,
  H,
  authorityCtx,
  be32,
  bundleHash,
  bytesToBigInt,
  concat,
  deal,
  decodeBundle,
  decodeScope,
  deliverPartial,
  deliveryCtx,
  deliveryProofFromBytes,
  deliveryProofToBytes,
  dkgCtx,
  encodeBundle,
  encodeScope,
  finalShare,
  groupKey,
  instanceCtx,
  lagrangeAtZero,
  mul,
  networkId,
  openDelivery,
  openEnvelope,
  openSealed,
  openTransfer,
  opensCommitment,
  pointFromBytes,
  pointFromHex,
  pointToBytes,
  proofToBytes,
  proveSchnorr,
  scalarHex,
  scalarToBytes,
  scopeHash,
  sealEnvelope,
  sealTo,
  secureScalar,
  toHex,
  verificationKey,
  verifyDealing,
  verifyDelivery,
  x25519Keypair,
  type DeliveryItem,
  type Point,
  type PublicDealing,
  type ScopeItem,
  type X25519Keypair,
} from "@warrant/core";

import { chainClient, closeProvers, confidentialTransfer, engine, ensureRegistered, participant } from "./confidential.js";
import { loadDeployment, saveDeployment } from "./deployment.js";
import { NET, ROOT, STATE_DIR, deployContract, explorerContract, friendbot, invoke, keypair, log, openLog, readJson, server, simulateRead, uploadWasm, writeJson, type TxRecord } from "./net.js";

const AUDITOR_ID = 3;
const NOTICE_IN = 240;
const EXPIRES_IN = 200;
const GRACE = 60;
const QUICKNET = { chainHash: "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971", genesis: 1692803367, period: 3 };
const utf8 = (s: string) => new TextEncoder().encode(s);

// ---------------------------------------------------------------- ScVal helpers (soroban contracttype encodings)

const bytes = (b: Uint8Array) => xdr.ScVal.scvBytes(Buffer.from(b));
const u32 = (n: number) => xdr.ScVal.scvU32(n);
const u64 = (n: number | bigint) => nativeToScVal(BigInt(n), { type: "u64" });
const sym = (s: string) => xdr.ScVal.scvSymbol(s);
const addr = (a: string) => new Address(a).toScVal();
const vec = (xs: xdr.ScVal[]) => xdr.ScVal.scvVec(xs);
const unitEnum = (name: string) => vec([sym(name)]);
const none = () => xdr.ScVal.scvVoid();
/** A contracttype struct: a map with symbol keys in sorted order. */
const struct = (fields: Record<string, xdr.ScVal>) =>
  xdr.ScVal.scvMap(
    Object.keys(fields)
      .sort()
      .map((k) => new xdr.ScMapEntry({ key: sym(k), val: fields[k]! })),
  );
const eventRefVal = (ev: ScopeItem["event"]) => struct({ tx_hash: bytes(ev.txHash), event_index: u32(ev.eventIndex) });
const scopeVal = (items: ScopeItem[]) => vec(items.map((it) => struct({ event: eventRefVal(it.event), r_e: bytes(it.rE) })));
const bundleVal = (items: DeliveryItem[]) =>
  vec(items.map((it) => struct({ event: eventRefVal(it.event), r_e: bytes(it.rE), u: bytes(it.u), v: bytes(it.v), proof: bytes(it.proof) })));

// ---------------------------------------------------------------- actors

interface Actor {
  index: number;
  kp: ReturnType<typeof keypair>;
  box: X25519Keypair;
}

function x25519For(name: string): X25519Keypair {
  const path = join(STATE_DIR, `${name}-x25519.json`);
  const stored = readJson<{ secret?: string }>(path, {});
  if (stored.secret) return x25519Keypair(Buffer.from(stored.secret, "hex"));
  const kp = x25519Keypair();
  writeJson(path, { secret: toHex(kp.secret) }, 0o600);
  return kp;
}

const costs: Record<string, number[]> = {};
function cost(name: string, r: TxRecord): void {
  (costs[name] ??= []).push(r.instructions);
}

async function read(contract: string, method: string, args: xdr.ScVal[], source: string) {
  const r = await simulateRead(contract, method, args, source);
  return scValToNative(r.retval!);
}

/** Close time of the latest ledger (the contract's clock); falls back to the local clock minus 5 s. */
async function ledgerTime(): Promise<number> {
  try {
    const l = await server.getLatestLedger();
    const res = await server.getLedgers({ startLedger: l.sequence, pagination: { limit: 1 } });
    return Number(res.ledgers[0]!.ledgerCloseTime);
  } catch {
    return Math.floor(Date.now() / 1000) - 5;
  }
}

async function waitUntil(t: number, what: string): Promise<void> {
  for (;;) {
    const now = await ledgerTime();
    if (now >= t) return;
    log(`waiting ${t - now} s for ${what}`);
    await new Promise((res) => setTimeout(res, Math.min(30, t - now + 2) * 1000));
  }
}

async function main(): Promise<void> {
  openLog("7-warrant-cycle");
  const dep = loadDeployment();
  if (!dep.registry || !dep.token) throw new Error("run gate:stack first");
  const deployer = keypair("deployer");
  const G: Actor[] = [1, 2, 3].map((i) => ({ index: i, kp: keypair(`cycle-guardian${i}`), box: x25519For(`cycle-guardian${i}`) }));
  const authority = { kp: keypair("cycle-authority"), box: x25519For("cycle-authority"), a: bytesToBigInt(Buffer.from(readJson<{ a?: string }>(join(STATE_DIR, "cycle-authority-grumpkin.json"), {}).a ?? "", "hex")) };
  if (authority.a === 0n) {
    authority.a = secureScalar();
    writeJson(join(STATE_DIR, "cycle-authority-grumpkin.json"), { a: scalarHex(authority.a) }, 0o600);
  }
  for (const k of [deployer, authority.kp, ...G.map((g) => g.kp)]) await friendbot(k.publicKey());

  // 1. Deploy and grant `manager`.
  const wasmPath = join(ROOT, "contracts/warrant/target/wasm32v1-none/release/warrant.wasm");
  const wasm = readFileSync(wasmPath);
  const wasmSha = createHash("sha256").update(wasm).digest("hex");
  log(`warrant wasm ${wasm.length} bytes, sha256 ${wasmSha}`);
  const uploaded = await uploadWasm("upload warrant wasm (contracts/warrant, soroban-sdk 30.0.0)", deployer, wasm);
  const profile = struct({
    name: sym("transparency"),
    min_notice: u64(60),
    max_notice: u64(90 * 86400),
    max_extension: u64(30 * 86400),
    grace: u64(GRACE),
    sunset: unitEnum("Optional"),
    public_trail: xdr.ScVal.scvBool(true),
  });
  const drand = struct({ chain_hash: bytes(Buffer.from(QUICKNET.chainHash, "hex")), genesis: u64(QUICKNET.genesis), period: u64(QUICKNET.period) });
  const cards = vec(G.map((g) => struct({ address: addr(g.kp.publicKey()), x25519: bytes(g.box.publicKey) })));
  const warrant = await deployContract(`deploy warrant for auditor id ${AUDITOR_ID}`, deployer, uploaded, [addr(dep.registry), u32(AUDITOR_ID), cards, profile, drand], randomBytes(32));
  log(`warrant ${warrant} ${explorerContract(warrant)}`);
  const summary: Record<string, unknown> = { contract: warrant, wasmSha256: wasmSha, wasmBytes: wasm.length, auditorId: AUDITOR_ID, registry: dep.registry };
  writeJson(join(ROOT, "gate/deployments/testnet-cycle.json"), summary);
  await invoke("registry: grant_role(warrant, manager) by the registry admin", deployer, dep.registry, "grant_role", [addr(warrant), sym("manager"), addr(deployer.publicKey())]);
  const instance = instanceCtx(networkId(NET.passphrase), warrant);
  const src = deployer.publicKey();

  // 2. DKG over the network.
  const params = { n: 3, t: 2, ctx: dkgCtx(instance, 1) };
  const dealings = G.map((g) => deal(g.index, params));
  for (const [j, d] of dealings.entries()) {
    const r = await invoke(`post_dkg(epoch 1) by guardian ${j + 1}: A_j0, A_j1 and proof of knowledge checked on chain`, G[j]!.kp, warrant, "post_dkg", [
      u32(1),
      addr(G[j]!.kp.publicKey()),
      bytes(pointToBytes(d.commitments[0]!)),
      bytes(pointToBytes(d.commitments[1]!)),
      bytes(proofToBytes(d.pok)),
    ]);
    cost("post_dkg", r);
  }
  const shareInfo = (dealer: number, to: number) => concat(utf8("WARRANT_DKG_SHARE_V1"), dkgCtx(instance, 1), be32(dealer), be32(to));
  for (const [j, d] of dealings.entries()) {
    const dealer = j + 1;
    const boxes = G.filter((g) => g.index !== dealer).map((g) =>
      struct({ to: u32(g.index), ciphertext: bytes(sealTo(g.box.publicKey, scalarToBytes(d.shares.get(g.index)!), shareInfo(dealer, g.index))) }),
    );
    cost("post_dkg_shares", await invoke(`post_dkg_shares(epoch 1) by guardian ${dealer}: 2 sealed shares`, G[j]!.kp, warrant, "post_dkg_shares", [u32(1), addr(G[j]!.kp.publicKey()), vec(boxes)]));
  }
  // Each guardian reads every dealing from chain, opens its share, checks it and confirms.
  const shares = new Map<number, bigint>();
  let publicDealings: PublicDealing[] = [];
  for (const g of G) {
    const received = new Map<number, bigint>();
    publicDealings = [];
    for (let j = 1; j <= 3; j += 1) {
      const d = await read(warrant, "dealing", [u32(1), u32(j)], src);
      const pub: PublicDealing = { dealer: j, commitments: [pointFromBytes(d.a0), pointFromBytes(d.a1)], pok: { c: bytesToBigInt(d.pok.subarray(0, 16)), z: bytesToBigInt(d.pok.subarray(16)) } };
      if (!verifyDealing(pub, params)) throw new Error(`dealing ${j} does not verify`);
      publicDealings.push(pub);
      if (j === g.index) {
        received.set(j, dealings[j - 1]!.shares.get(j)!);
      } else {
        const box = d.shares.find((s: { to: number }) => s.to === g.index);
        received.set(j, bytesToBigInt(openSealed(g.box, new Uint8Array(box.ciphertext), shareInfo(j, g.index))));
      }
    }
    shares.set(g.index, finalShare(g.index, params, publicDealings, received));
    writeJson(join(STATE_DIR, `cycle-guardian${g.index}-share.json`), { warrant, epoch: 1, share: scalarHex(shares.get(g.index)!) }, 0o600);
    cost("confirm_dkg", await invoke(`confirm_dkg(epoch 1) by guardian ${g.index}: shares opened from chain and checked`, g.kp, warrant, "confirm_dkg", [u32(1), addr(g.kp.publicKey())]));
  }
  const K = groupKey(publicDealings);
  const gk = await read(warrant, "group_key", [], src);
  const onRegistry = await read(dep.registry, "get_key", [u32(AUDITOR_ID)], src);
  log(`group key K = ${toHex(pointToBytes(K))}`);
  log(`  contract group_key == sum of A_j0: ${toHex(gk.key) === toHex(pointToBytes(K))}; in_registry ${gk.in_registry}; rotated ${gk.rotated}`);
  log(`  registry get_key(${AUDITOR_ID}) == K: ${toHex(onRegistry) === toHex(pointToBytes(K))}`);
  const Ki = new Map<number, Point>([1, 2, 3].map((i) => [i, verificationKey(i, publicDealings)] as const));
  for (const i of [1, 2, 3]) if (toHex(gk.verification[i - 1]) !== toHex(pointToBytes(Ki.get(i)!))) throw new Error(`K_${i} differs`);
  log("  K_1..K_3 computed on chain equal the off-chain values");
  if (toHex(onRegistry) !== toHex(pointToBytes(K))) throw new Error("registry key is not K");

  // 3. A confidential transfer under auditor id 3.
  const client = chainClient(dep);
  const dave = participant("cycle-dave", dep.token);
  const erin = participant("cycle-erin", dep.token);
  const daveFrom = await ensureRegistered(client, dep, dave, AUDITOR_ID);
  await ensureRegistered(client, dep, erin, AUDITOR_ID);
  const AMOUNT = 123_000_000n;
  const sent = await confidentialTransfer(client, dave, engine(client, dave, daveFrom), erin, AMOUNT, "under the quorum key of the Warrant contract");
  const ev = sent.ev;
  const eventRef = { txHash: Buffer.from(ev.txHash, "hex"), eventIndex: Number(ev.cursor.split("-").pop()) };
  const rE = pointToBytes(ev.rE);
  log(`transfer event ${ev.cursor}: event_index ${eventRef.eventIndex}, R_e ${toHex(rE).slice(0, 16)}...`);

  // 4. Authority with proof of possession, endorsed by guardians 1 and 2.
  const A = mul(authority.a, H);
  const pop = proveSchnorr(AUTHORITY_POP_DOMAIN, authority.a, A, authorityCtx(instance, authority.kp.publicKey()));
  cost(
    "propose_authority",
    await invoke("propose_authority: key A with proof of possession checked on chain", authority.kp, warrant, "propose_authority", [
      addr(authority.kp.publicKey()),
      bytes(pointToBytes(A)),
      bytes(proofToBytes(pop)),
      bytes(authority.box.publicKey),
      bytes(sha256(utf8("Example Court, testnet fiction"))),
    ]),
  );
  for (const g of G.slice(0, 2)) {
    cost("approve_authority", await invoke(`approve_authority by guardian ${g.index}`, g.kp, warrant, "approve_authority", [addr(g.kp.publicKey()), addr(authority.kp.publicKey())]));
  }

  // 5. Two warrants over the same transfer.
  const scope: ScopeItem[] = [{ event: eventRef, rE }];
  const legal = sha256(utf8("Example Court, testnet fiction: order 2026-12-15/1"));
  const now = await ledgerTime();
  const ids: number[] = [];
  const salts: Uint8Array[] = [];
  for (const w of [1, 2]) {
    const salt = new Uint8Array(randomBytes(32));
    const sh = scopeHash(scope, salt);
    const fromContract = await read(warrant, "scope_hash", [scopeVal(scope), bytes(salt)], src);
    if (toHex(fromContract) !== toHex(sh)) throw new Error("scope_hash differs between TypeScript and the contract");
    const envelope = sealEnvelope([...G.map((g) => g.box.publicKey), authority.box.publicKey], encodeScope(scope, salt), concat(utf8("WARRANT_SCOPE_ENVELOPE_V1"), instance, sh));
    const r = await invoke(`open_warrant ${w}: sealed scope (1 event), notice in ${NOTICE_IN} s, expiry in ${EXPIRES_IN} s`, authority.kp, warrant, "open_warrant", [
      addr(authority.kp.publicKey()),
      bytes(sh),
      bytes(legal),
      bytes(envelope),
      u64(now + NOTICE_IN),
      none(),
      u64(now + EXPIRES_IN),
    ]);
    cost("open_warrant", r);
    ids.push(Number(scValToNative(r.returnValue!)));
    salts.push(salt);
  }
  log(`warrants ${ids.join(" and ")} opened; scope_hash checked against the contract's own scope_hash()`);

  // Guardians 1 and 2 open the scope envelope from chain, check it, and approve.
  for (const id of ids) {
    const w = await read(warrant, "warrant", [u32(id)], src);
    const env = new Uint8Array(await read(warrant, "envelope", [u32(id)], src));
    for (const g of G.slice(0, 2)) {
      const s = decodeScope(openEnvelope(g.box, g.index - 1, env, concat(utf8("WARRANT_SCOPE_ENVELOPE_V1"), instance, w.scope_hash)));
      const okHash = toHex(scopeHash(s.items, s.salt)) === toHex(w.scope_hash);
      const okPoint = s.items.every((it) => toHex(it.rE) === toHex(rE));
      log(`guardian ${g.index} reviews warrant ${id}: ${s.items.length} event(s), scope hash ${okHash ? "ok" : "MISMATCH"}, R_e matches the event on chain ${okPoint ? "ok" : "NO"}`);
      if (!okHash || !okPoint) throw new Error("review failed");
      cost("approve", await invoke(`approve(${id}) by guardian ${g.index}`, g.kp, warrant, "approve", [u32(id), addr(g.kp.publicKey())]));
    }
  }

  // Deliveries. In warrant 2 guardian 2 disguises: the scoped label with the point of another event.
  const quorum = JSON.parse(readFileSync(join(ROOT, "packages/core/test/vectors/testnet-quorum-key-id0.json"), "utf8"));
  const otherRE = pointFromHex(quorum.event.rE);
  const delivered = new Map<string, DeliveryItem[]>();
  for (const id of ids) {
    for (const g of G.slice(0, 2)) {
      const rogue = id === ids[1] && g.index === 2;
      const point = rogue ? otherRE : ev.rE;
      const pointBytes = pointToBytes(point);
      const d = deliverPartial(g.index, shares.get(g.index)!, point, A, deliveryCtx(instance, id, eventRef, pointBytes));
      const items: DeliveryItem[] = [{ event: eventRef, rE: pointBytes, u: pointToBytes(d.U), v: pointToBytes(d.V), proof: deliveryProofToBytes(d.proof) }];
      const bh = bundleHash(id, g.index, items);
      const fromContract = await read(warrant, "bundle_hash", [u32(id), u32(g.index), bundleVal(items)], src);
      if (toHex(fromContract) !== toHex(bh)) throw new Error("bundle_hash differs between TypeScript and the contract");
      const env = sealEnvelope([authority.box.publicKey, ...G.map((x) => x.box.publicKey)], encodeBundle(items), concat(utf8("WARRANT_BUNDLE_ENVELOPE_V1"), instance, be32(id), be32(g.index)));
      cost("deliver", await invoke(`deliver(${id}) by guardian ${g.index}${rogue ? " (ROGUE: point of another event under the scoped label)" : ""}`, g.kp, warrant, "deliver", [u32(id), addr(g.kp.publicKey()), bytes(bh), bytes(env)]));
      delivered.set(`${id}/${g.index}`, items);
    }
  }

  // The authority opens warrant 1 from the two encrypted deliveries read from chain.
  const parts = new Map<number, Point>();
  for (const i of [1, 2]) {
    const dv = await read(warrant, "delivery", [u32(ids[0]!), u32(i)], src);
    const items = decodeBundle(openEnvelope(authority.box, 0, new Uint8Array(dv.envelope), concat(utf8("WARRANT_BUNDLE_ENVELOPE_V1"), instance, be32(ids[0]!), be32(i))));
    const it = items[0]!;
    const del = { index: i, U: pointFromBytes(it.u), V: pointFromBytes(it.v), proof: deliveryProofFromBytes(it.proof) };
    const ok = verifyDelivery(del, Ki.get(i)!, ev.rE, A, deliveryCtx(instance, ids[0]!, eventRef, rE));
    log(`authority: guardian ${i}'s delivery for warrant ${ids[0]} opened from chain, proof ${ok ? "valid" : "INVALID"}`);
    if (!ok) throw new Error("bad delivery proof");
    parts.set(i, openDelivery(authority.a, del));
  }
  const lambda = lagrangeAtZero([1, 2]);
  const S = mul(lambda.get(1)!, parts.get(1)!).add(mul(lambda.get(2)!, parts.get(2)!));
  const opened = openTransfer(S, ev);
  const checks = opensCommitment(opened.amount, opened.rTransfer, sent.cTransfer);
  log(`OPENED transfer ${sent.tx.hash}: amount ${opened.amount} stroops (sent ${AMOUNT}), channels agree ${opened.channelsAgree}, C_transfer check ${checks ? "OK" : "FAILED"}`);
  if (opened.amount !== AMOUNT || !checks) throw new Error("opening failed");
  const single = openTransfer(parts.get(1)!, ev);
  log(`one delivery alone used as k*R_e: C_transfer check ${opensCommitment(single.amount, single.rTransfer, sent.cTransfer) ? "OK (must not happen)" : "FAILED, as it must"}`);
  // Guardian 2's rogue item in warrant 2 carries a valid proof for another point: the authority sees it before publication.
  {
    const it = delivered.get(`${ids[1]}/2`)![0]!;
    const del = { index: 2, U: pointFromBytes(it.u), V: pointFromBytes(it.v), proof: deliveryProofFromBytes(it.proof) };
    const validForOther = verifyDelivery(del, Ki.get(2)!, otherRE, A, deliveryCtx(instance, ids[1]!, eventRef, pointToBytes(otherRE)));
    const validForScope = verifyDelivery(del, Ki.get(2)!, ev.rE, A, deliveryCtx(instance, ids[1]!, eventRef, rE));
    log(`warrant ${ids[1]}, guardian 2's item: proof valid for the other event's point ${validForOther}, valid for the scoped point ${validForScope}`);
  }

  // 6. Warrant 1 at the notice date: reveal and publish.
  const w1 = await read(warrant, "warrant", [u32(ids[0]!)], src);
  await waitUntil(Number(w1.notice_at), `the notice date of warrant ${ids[0]}`);
  cost("reveal_scope", await invoke(`reveal_scope(${ids[0]})`, authority.kp, warrant, "reveal_scope", [u32(ids[0]!), scopeVal(scope), bytes(salts[0]!)]));
  for (const i of [1, 2]) {
    cost("publish_delivery", await invoke(`publish_delivery(${ids[0]}, guardian ${i})`, authority.kp, warrant, "publish_delivery", [u32(ids[0]!), u32(i), bundleVal(delivered.get(`${ids[0]}/${i}`)!)]));
  }
  const st1 = await read(warrant, "status", [u32(ids[0]!)], src);
  log(`warrant ${ids[0]} status: ${st1.state[0]}, violations ${st1.violations}`);

  // Warrant 2: silent past notice + grace, so LATE; then the trail comes out with the violation.
  const w2 = await read(warrant, "warrant", [u32(ids[1]!)], src);
  await waitUntil(Number(w2.notice_at) + GRACE + 2, `notice + grace of warrant ${ids[1]}`);
  const late = await read(warrant, "status", [u32(ids[1]!)], src);
  log(`warrant ${ids[1]} status: ${late.state[0]} (unpublished deliveries of guardians ${late.unpublished.join(" and ")})`);
  cost("flag_late", await invoke(`flag_late(${ids[1]}) by anyone`, deployer, warrant, "flag_late", [u32(ids[1]!)]));
  cost("reveal_scope", await invoke(`reveal_scope(${ids[1]})`, authority.kp, warrant, "reveal_scope", [u32(ids[1]!), scopeVal(scope), bytes(salts[1]!)]));
  for (const i of [1, 2]) {
    cost("publish_delivery", await invoke(`publish_delivery(${ids[1]}, guardian ${i})`, deployer, warrant, "publish_delivery", [u32(ids[1]!), u32(i), bundleVal(delivered.get(`${ids[1]}/${i}`)!)]));
  }
  const violations = await read(warrant, "violations", [u32(ids[1]!)], src);
  for (const v of violations) log(`violation in warrant ${ids[1]}: guardian ${v.guardian}, ${v.kind[0]}, slot ${v.slot}`);
  const guardians = await read(warrant, "guardians", [], src);
  log(`guardian 2 suspended: ${guardians[1].suspended} (in warrant ${guardians[1].suspended_in})`);
  const st2 = await read(warrant, "status", [u32(ids[1]!)], src);
  log(`warrant ${ids[1]} status: ${st2.state[0]}, violations ${st2.violations}`);

  for (const [name, xs] of Object.entries(costs)) log(`cost ${name}: ${xs.map((x) => x.toLocaleString("en-US")).join(", ")} instructions`);
  writeJson(join(ROOT, "gate/deployments/testnet-cycle.json"), {
    ...summary,
    guardians: G.map((g) => ({ index: g.index, address: g.kp.publicKey(), x25519: toHex(g.box.publicKey) })),
    authority: { address: authority.kp.publicKey(), key: toHex(pointToBytes(A)), x25519: toHex(authority.box.publicKey) },
    groupKey: toHex(pointToBytes(K)),
    transfer: { tx: sent.tx.hash, event: ev.cursor, amount: AMOUNT.toString(), parties: [dave.address, erin.address] },
    warrants: ids,
    opened: { amount: opened.amount.toString(), channelsAgree: opened.channelsAgree, cTransferCheck: checks },
    violations: violations.map((v: { guardian: number; kind: string[]; slot: number }) => ({ guardian: v.guardian, kind: v.kind[0], slot: v.slot })),
    costs,
  });
  saveDeployment({ ...dep, "warrant-cycle": warrant });
  await closeProvers();
}

await main();
