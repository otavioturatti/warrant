/**
 * npm run demo:pop (testnet only): the guardian quorum proves possession of
 * the group key to the auditor registry with the fix for OpenZeppelin issue
 * #983, without anyone ever holding the key.
 *
 *  1. A fresh OpenZeppelin v0.8.0 stack, except the registry: the #983 build
 *     (wasm/oz-983), a v0.8.0 verifier with the five keys, a v0.8.0 token
 *     pointing at both.
 *  2. A Warrant instance in bound mode; the registry's manager binds auditor
 *     id 0 to it (bind_auditor). From then on only the Warrant contract can
 *     register or rotate the key of id 0, and only with a proof.
 *  3. The three guardians run the DKG with the guardian code, each from its
 *     own home folder.
 *  4. Threshold Schnorr in two rounds on the contract (FROST style): session 1
 *     with guardians 1 and 2, where guardian 2 sends a wrong partial response
 *     on purpose: the contract refuses it, blames guardian 2 and opens session
 *     2; guardians 1 and 3 finish it; the contract checks the aggregate
 *     against the registry's own challenge and calls register_key.
 *  5. The registry's manager tries to rotate id 0 to a key of its own, with a
 *     valid proof for that key: refused (only the bound auditor may). A
 *     simulation with authorization enforced shows the reason first (the
 *     host's Error(Auth, InvalidAction) at require_auth of the bound Warrant
 *     contract; the registry has no error code of its own for this case),
 *     then the transaction is sent and fails on chain.
 *  6. One warrant end to end on this instance (synthetic scope: the contract
 *     does not read the token), to measure fees and rent with the new TTLs,
 *     and the cost of keeping the Warrant wasm alive for 30 days.
 *
 * Writes testnet-pop.json and .log to .warrant-demo/pop (not versioned; see
 * output.ts); with --record, to contracts/warrant/evidence instead. Every key
 * is new and funded by Friendbot; the guardian homes live in a temporary
 * folder that is deleted at the end (kept with --keep). No secret is printed
 * or written to the evidence.
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

import { Asset, Keypair, Operation, nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk";
import {
  DEFAULT_TTL,
  TESTNET,
  WarrantClient,
  addrVal,
  bytesVal,
  deployWarrant,
  errorMessage,
  fundWithFriendbot,
  invokeContract,
  parseCard,
  parseInstance,
  registryKey,
  rpcServer,
  simulateEnforced,
  simulateRead,
  structVal,
  submitOp,
  u32Val,
  popBindings,
  warrantPins,
  type DeployedInstance,
  type InstanceFile,
  type TxResult,
} from "@warrant/chain";
import {
  H,
  bytesToBigInt,
  groupCommitment,
  instanceCtx,
  modN,
  mul,
  networkId,
  pointFromBytes,
  pointToBytes,
  popNonces,
  popRespond,
  possessionChallenge,
  scalarToBytes,
  secureScalar,
  signerSet,
  toHex,
  verifyKeyPossession,
  type PopCommitment,
  type PopNonces,
  type PopSessionContext,
} from "@warrant/core";

import { MemoryTransfers, syntheticTransfer } from "../../packages/chain/testing/memory.js";
import { createAuthority, openWarrant, publishTrail, registerAuthority, scopeFromTransfers } from "../../packages/cli/src/authority-core.js";
import { deployProfile } from "../../packages/cli/src/profile.js";
import { approveAndDeliver, dkgStep, guardianContext, runNext, type GuardianContext } from "../../packages/guardian/src/guardian.js";
import type { GuardianEvent } from "../../packages/guardian/src/messages.js";
import { initIdentity } from "../../packages/guardian/src/identity.js";
import { loadShare } from "../../packages/guardian/src/secrets.js";
import { REPO_ROOT, codeKey, deployContract, deployVerifier, ensureWasm, extendTtl, sha256hex, wasmBytes } from "../../packages/tools/src/infra.js";
import { popOutput } from "./output.js";

const REGISTRY_983 = "wasm/oz-983/auditor-registry-26551acc.wasm";
const REGISTRY_983_SHA = "26551acce3d4dfcbe8273dcb8a00867d141e954ba14e21d461d64d6430af5185";
const AUDITOR_ID = 0;
const KEEP_ALIVE_LEDGERS = 518_400; // 30 days at 5 s

const log: string[] = [];
const say = (s: string) => {
  console.log(s);
  log.push(s);
};
const link = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;

interface Row {
  who: string;
  what: string;
  hash: string;
  instructions: number;
  feeCharged: string;
  rentFee: string | null;
}
const rows: Row[] = [];

/** Rent part of a transaction's fee, from its meta (null if the RPC no longer has it). */
async function rentOf(hash: string): Promise<bigint | null> {
  try {
    const r = await rpcServer().getTransaction(hash);
    if (r.status !== "SUCCESS") return null;
    const meta = r.resultMetaXdr as unknown as { switch(): number; v3(): MetaV; v4(): MetaV };
    const m = meta.switch() === 4 ? meta.v4() : meta.v3();
    const ext = m.sorobanMeta()?.ext();
    if (!ext || ext.switch() !== 1) return null;
    return BigInt(ext.v1().rentFeeCharged().toString());
  } catch {
    return null;
  }
}
type MetaV = { sorobanMeta(): { ext(): { switch(): number; v1(): { rentFeeCharged(): { toString(): string } } } } | null };

async function record(who: string, what: string, t: { hash: string; instructions: number; feeCharged: bigint }): Promise<void> {
  const rent = await rentOf(t.hash);
  rows.push({ who, what, hash: t.hash, instructions: t.instructions, feeCharged: t.feeCharged.toString(), rentFee: rent === null ? null : rent.toString() });
  say(`  ${what}\n    ${link(t.hash)}`);
}

const xlm = (stroops: bigint) => (Number(stroops) / 1e7).toFixed(4);

async function main(): Promise<void> {
  const tmp = mkdtempSync(join(tmpdir(), "warrant-pop-"));
  // The three guardian folders live in tmp and are deleted at the end: secret files in clear text, nothing in this computer's keystore.
  process.env.WARRANT_KEYSTORE = "off";
  const keep = process.argv.includes("--keep");
  try {
    await run(tmp);
  } finally {
    if (!keep) rmSync(tmp, { recursive: true, force: true });
  }
}

async function run(tmp: string): Promise<void> {
  say("npm run demo:pop: threshold proof of possession for the #983 auditor registry (testnet)\n");

  // ------------------------------------------------------------ accounts
  const issuer = Keypair.random();
  await fundWithFriendbot(issuer.publicKey());
  const me = issuer.publicKey();
  const homes = [1, 2, 3].map((i) => join(tmp, `guardian${i}`));
  const ids = await Promise.all(homes.map((h, i) => initIdentity(h, { label: `pop guardian ${i + 1}`, fund: fundWithFriendbot })));
  say(`issuer (registry admin and manager) ${me}; guardians ${ids.map((r) => r.identity.address).join(", ")}`);

  // ------------------------------------------------------------ 1. stack
  say("\n1. OpenZeppelin stack with the #983 registry");
  const regWasm = readFileSync(join(REPO_ROOT, REGISTRY_983));
  if (sha256hex(regWasm) !== REGISTRY_983_SHA) throw new Error(`${REGISTRY_983} is not the #983 build`);
  try {
    const up = await submitOp(issuer, Operation.uploadContractWasm({ wasm: regWasm }), "upload #983 registry wasm");
    await record("issuer", `#983 registry wasm uploaded (sha256 ${REGISTRY_983_SHA})`, up);
  } catch (err) {
    say(`  #983 registry wasm already installed (${errorMessage(err).slice(0, 80)})`);
  }
  const registry = await deployContract(issuer, REGISTRY_983_SHA, [addrVal(me), addrVal(me)], "deploy #983 registry");
  await record("issuer", `#983 auditor registry deployed: ${registry.contractId} (admin and manager: the issuer)`, { hash: registry.tx, instructions: 0, feeCharged: registry.fee });
  const verifier = await deployVerifier(issuer, (l) => say(`  ${l}`));
  for (const role of ["token", "warrant"] as const) {
    const w = await ensureWasm(issuer, role);
    if (w.tx) say(`  ${role} wasm ${w.action}: ${link(w.tx)}`);
  }
  const compliance = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("policy"), val: xdr.ScVal.scvVoid() }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("sac_passthrough"), val: nativeToScVal(false) }),
  ]);
  const underlying = Asset.native().contractId(TESTNET.passphrase);
  const token = await deployContract(issuer, wasmBytes("token").sha256, [addrVal(me), addrVal(underlying), addrVal(verifier), addrVal(registry.contractId), compliance], "deploy token");
  await record("issuer", `v0.8.0 confidential token deployed: ${token.contractId} (verifier ${verifier}, registry ${registry.contractId})`, {
    hash: token.tx,
    instructions: 0,
    feeCharged: token.fee,
  });

  // ------------------------------------------------------------ 2. Warrant in bound mode
  say("\n2. Warrant contract in bound mode, bound to auditor id 0");
  const cards = homes.map((h) => parseCard(readFileSync(join(h, "card.txt"), "utf8")));
  const profile = deployProfile({ minNotice: "60", grace: "30" });
  const warrantSha = wasmBytes("warrant").sha256;
  const d = await deployWarrant(issuer, { wasmHash: warrantSha, registry: registry.contractId, auditorId: AUDITOR_ID, cards, profile, mode: "Bound", ttl: DEFAULT_TTL, salt: Buffer.from(secureScalarBytes()) });
  const contract = d.contractId;
  await record("issuer", `Warrant deployed: ${contract} (wasm ${warrantSha}; mode Bound; trail TTL max, working TTL ${DEFAULT_TTL.working} ledgers)`, d.tx);
  const chain = new WarrantClient(contract, d.tx.ledger);
  const bind = await invokeContract(issuer, registry.contractId, "bind_auditor", [u32Val(AUDITOR_ID), addrVal(contract), addrVal(me)]);
  await record("issuer", "registry.bind_auditor(0, Warrant, manager): from now on only the Warrant contract may register or rotate the key of id 0", bind);
  const bound = scValToNative(await simulateRead(registry.contractId, "get_auditor", [u32Val(AUDITOR_ID)]));
  say(`  registry get_auditor(0) == Warrant: ${bound === contract}`);

  // ------------------------------------------------------------ 3. DKG with the guardian code
  say("\n3. DKG: each guardian from its own home folder, with the guardian code");
  const file: InstanceFile = {
    network: "testnet",
    networkPassphrase: TESTNET.passphrase,
    contract,
    note: "npm run demo:pop instance (testnet, bound mode).",
    deployedLedger: d.tx.ledger,
    deployTx: d.tx.hash,
    wasmSha256: warrantSha,
    registry: registry.contractId,
    auditorId: AUDITOR_ID,
    token: token.contractId,
    guardians: cards.map((c, i) => ({ index: i + 1, address: c.address, x25519: `x25519:${toHex(c.x25519)}`, label: `pop guardian ${i + 1}` })),
    labels: {},
    documents: {},
  };
  const instance = parseInstance(file, "demo:pop") as DeployedInstance;
  const transfers = new MemoryTransfers();
  const ctxs: GuardianContext[] = [];
  const pins = warrantPins(REPO_ROOT);
  for (const [i, r] of ids.entries()) ctxs.push(await guardianContext({ home: homes[i]!, identity: r.identity, instance, chain, transfers, pinnedWasm: pins.map((p) => p.sha256), popBindings: popBindings(pins) }));
  for (let round = 0; round < 20; round += 1) {
    const outs = [];
    for (const c of ctxs) {
      const o = await dkgStep(c);
      if (o.kind === "acted") await record(`g${c.index}`, `guardian ${c.index}: DKG ${o.step}`, o.tx);
      outs.push(o);
    }
    if (outs.every((o) => o.kind === "done")) break;
  }
  const gk = await chain.groupKey();
  if (!gk) throw new Error("the DKG did not finish");
  const K = pointFromBytes(gk.key);
  say(`  group key K = ${toHex(gk.key)}`);
  say(`  in the registry yet: ${gk.inRegistry} (bound mode waits for the proof of possession)`);

  // ------------------------------------------------------------ 4. threshold proof of possession
  say("\n4. Threshold proof of possession (two rounds on the contract; nobody forms k)");
  const epoch = gk.epoch;
  const binding = ctxs[0]!.popBinding;
  say(`  binding factors of this build (${warrantSha.slice(0, 8)}): ${binding === "rfc9591" ? "RFC 9591, section 4.4 (full size)" : "128 bits (v1)"}`);
  const popCtx = (session: number): PopSessionContext => ({
    instance: instanceCtx(networkId(TESTNET.passphrase), contract),
    epoch,
    session,
    registry: registry.contractId,
    auditorId: AUDITOR_ID,
    key: K,
    binding,
  });
  /** Each guardian's own state: its share comes from its own home folder only. */
  const guardian = (i: number) => {
    const s = loadShare(homes[i - 1]!, contract);
    if (!s || s.epoch !== epoch) throw new Error(`guardian ${i} has no share`);
    return { i, kp: ids[i - 1]!.identity.keypair, share: s.share };
  };
  const nonces = new Map<string, PopNonces>();
  async function commit(i: number, session: number): Promise<void> {
    const g = guardian(i);
    const n = popNonces(g.share);
    nonces.set(`${session}/${i}`, n);
    const t = await chain.popCommit(g.kp, epoch, pointToBytes(n.D), pointToBytes(n.E));
    await record(`g${i}`, `session ${session}, round 1: guardian ${i} posts its nonce commitments D_${i}, E_${i}`, t);
  }
  async function respond(i: number, session: number, wrong = false): Promise<boolean> {
    const g = guardian(i);
    const st = (await chain.popState(epoch))!;
    if (st.session !== session) throw new Error(`expected session ${session}, the contract is at ${st.session}`);
    const set = signerSet(st.commitments.map((c): PopCommitment => ({ guardian: c.guardian, D: pointFromBytes(c.d), E: pointFromBytes(c.e) })));
    let s = popRespond(popCtx(session), i, g.share, nonces.get(`${session}/${i}`)!, set);
    if (wrong) s = modN(s + 1n);
    const t = await chain.popRespond(g.kp, epoch, scalarToBytes(s));
    await record(`g${i}`, `session ${session}, round 2: guardian ${i} posts its partial response${wrong ? " (WRONG on purpose: s_2 + 1)" : ""}; contract answer: ${t.accepted ? "accepted" : "refused"}`, t);
    return t.accepted;
  }

  await commit(1, 1);
  await commit(2, 1);
  const st1 = (await chain.popState(epoch))!;
  const R1 = groupCommitment(popCtx(1), signerSet(st1.commitments.map((c) => ({ guardian: c.guardian, D: pointFromBytes(c.d), E: pointFromBytes(c.e) }))));
  say(`  session 1 signers ${st1.signers.join(", ")}; R = ${toHex(st1.r!)} (TypeScript agrees: ${toHex(pointToBytes(R1)) === toHex(st1.r!)})`);
  say(`  c = SHA-256(tag || registry || id || K || R) = ${toHex(st1.c!)} (TypeScript agrees: ${toHex(possessionChallenge(registry.contractId, AUDITOR_ID, K, R1)) === toHex(st1.c!)})`);
  const ok1 = await respond(1, 1);
  const ok2 = await respond(2, 1, true);
  const st2 = (await chain.popState(epoch))!;
  say(`  partial of guardian 1 accepted: ${ok1}; partial of guardian 2 accepted: ${ok2}; blamed: [${st2.blamed.join(", ")}]; new session: ${st2.session}`);
  if (ok2 || !st2.blamed.includes(2) || st2.session !== 2) throw new Error("the wrong partial was not refused and blamed");

  await commit(1, 2);
  await commit(3, 2);
  await respond(1, 2);
  const done = await respond(3, 2);
  const proof = await chain.popProof(epoch);
  const after = await chain.groupKey();
  const reg = await registryKey(registry.contractId, AUDITOR_ID);
  if (!done || !proof || !after?.inRegistry || reg === null || toHex(reg) !== toHex(gk.key)) throw new Error("the key did not reach the registry");
  const sAgg = bytesToBigInt(proof.s);
  const offChain = verifyKeyPossession(registry.contractId, AUDITOR_ID, K, proof.c, sAgg);
  say(`  aggregate proof: c = ${toHex(proof.c)}, s = ${toHex(proof.s)}, R = ${toHex(proof.r)}`);
  say(`  the contract checked s*H - c*K == R and called register_key; registry get_key(0) == K: true; the registry's check recomputed in TypeScript: ${offChain}`);

  // ------------------------------------------------------------ 5. the manager cannot rotate
  say("\n5. The registry's manager tries to rotate id 0 to a key of its own, with a valid proof for that key");
  const k2 = secureScalar();
  const K2 = mul(k2, H);
  const t2 = secureScalar();
  const R2 = mul(t2, H);
  const c2 = possessionChallenge(registry.contractId, AUDITOR_ID, K2, R2);
  const s2 = modN(t2 + bytesToBigInt(c2) * k2);
  if (!verifyKeyPossession(registry.contractId, AUDITOR_ID, K2, c2, s2)) throw new Error("own proof does not verify");
  const rotateArgs = [u32Val(AUDITOR_ID), bytesVal(pointToBytes(K2)), structVal({ c: bytesVal(c2), s: bytesVal(scalarToBytes(s2)) })];
  const sim = await simulateEnforced(issuer.publicKey(), registry.contractId, "rotate_key", rotateArgs);
  if (sim.ok) throw new Error("the simulation with authorization enforced accepts the manager's rotate_key: the #983 binding did not hold");
  say(`  simulated with authorization enforced: ${sim.failure.line}`);
  const boundNamed = sim.failure.messages.some((m) => m.includes(contract));
  say(`  ${boundNamed ? "that address is this instance's Warrant contract, the bound auditor; " : ""}${sim.failure.contractCode === null ? "the host refused, so there is no registry error code (the #983 codes 3300 to 3306 are for other checks)" : `registry error code ${sim.failure.contractCode}`}`);
  let refused = "";
  try {
    await invokeContract(issuer, registry.contractId, "rotate_key", rotateArgs);
  } catch (err) {
    refused = errorMessage(err).split("\n")[0]!.slice(0, 200);
  }
  if (!refused) throw new Error("the manager rotated the key: the #983 binding did not hold");
  say(`  sent anyway (the default simulation records authorization instead of checking it): ${refused}`);
  say(`  registry get_key(0) is still K: ${toHex((await registryKey(registry.contractId, AUDITOR_ID))!) === toHex(gk.key)}`);

  // ------------------------------------------------------------ 6. one warrant, fees and rent
  say("\n6. One warrant on this instance (synthetic scope), to measure fees and rent");
  const auth = createAuthority(join(tmp, "authority"), "Example Court, testnet fiction");
  await fundWithFriendbot(auth.address);
  instance.labels[auth.address] = auth.label;
  const reg1 = await registerAuthority(chain, auth);
  if (reg1) await record("authority", "propose_authority (key with proof of possession)", reg1);
  const t = syntheticTransfer(K, 123_000_000n);
  transfers.add(t);
  const items = await scopeFromTransfers(transfers, [{ txHash: t.event.txHash }]);
  const legal = "Example Court, testnet fiction: order demo-pop/1";
  const w = await openWarrant(chain, auth, { items, legalText: legal, noticeIn: 90, expiresIn: 80 });
  instance.sealedDocuments[toHex(w.legalHash)] = w.legalDocument;
  await record("authority", `open_warrant ${w.id}`, w.tx);
  const events: { who: string; kind: string; link?: string }[] = [];
  const emitFor = (who: string) => (e: GuardianEvent) => events.push({ who, kind: e.kind, link: "link" in e ? e.link : undefined });
  await approveAndDeliver(ctxs[0]!, w.id, { waitSeconds: 0, emit: emitFor("g1"), recordFromReading: true });
  await approveAndDeliver(ctxs[2]!, w.id, { waitSeconds: 0, emit: emitFor("g3"), recordFromReading: true });
  await runNext(ctxs[0]!, { waitSeconds: 0, emit: emitFor("g1") });
  for (const ev of events) {
    const hash = ev.link?.match(/tx\/([0-9a-f]{64})/)?.[1];
    if (hash && ["authority-endorsed", "voted", "delivered"].includes(ev.kind)) await record(ev.who, `guardian ${ev.who.slice(1)}: ${ev.kind === "authority-endorsed" ? "endorse the authority" : ev.kind === "voted" ? "approve" : ev.kind === "delivered" ? "deliver" : ev.kind}`, await sentTx(hash));
  }
  const status = await chain.status(w.id);
  say(`  guardians 1 and 3 approved and delivered: delivered [${status.delivered.join(", ")}]`);
  const waitUntil = (await chain.now()) + 95;
  while ((await chain.now()) < waitUntil) await new Promise((r) => setTimeout(r, 5000));
  const pubs = await publishTrail(chain, auth, w.id);
  for (const p of pubs) await record("authority", `publication of warrant ${w.id}`, p);
  say(`  warrant ${w.id}: ${(await chain.status(w.id)).state}`);

  // ------------------------------------------------------------ wasm keep-alive
  const ext = await extendTtl(issuer, [codeKey(warrantSha)], KEEP_ALIVE_LEDGERS);
  await record("issuer", `extend the Warrant wasm (${wasmBytes("warrant").bytes.length} bytes) to live ${KEEP_ALIVE_LEDGERS} more ledgers (30 days)`, ext as unknown as TxResult);

  // ------------------------------------------------------------ evidence
  const sum = (f: (r: Row) => boolean) => rows.filter(f).reduce((a, r) => a + BigInt(r.feeCharged), 0n);
  const rent = (f: (r: Row) => boolean) => rows.filter(f).reduce((a, r) => a + BigInt(r.rentFee ?? "0"), 0n);
  const isDkg = (r: Row) => /DKG/.test(r.what);
  const isPop = (r: Row) => /^session /.test(r.what);
  const isWarrant = (r: Row) => /open_warrant|propose_authority|publication|guardian \d: (approve|deliver|endorse)/.test(r.what);
  const costs = {
    deployWarrant: { fee: d.tx.feeCharged.toString(), rent: rows.find((r) => r.hash === d.tx.hash)?.rentFee ?? null },
    keyCreation: { dkgFee: sum(isDkg).toString(), dkgRent: rent(isDkg).toString(), popFee: sum(isPop).toString(), popRent: rent(isPop).toString() },
    oneWarrant: { fee: sum(isWarrant).toString(), rent: rent(isWarrant).toString(), transactions: rows.filter(isWarrant).length },
    wasmKeepAlive30Days: { fee: rows[rows.length - 1]!.feeCharged, rent: rows[rows.length - 1]!.rentFee },
  };
  say("\nCosts (XLM; rent in parentheses):");
  say(`  deploy the Warrant instance: ${xlm(BigInt(costs.deployWarrant.fee))} (${xlm(BigInt(costs.deployWarrant.rent ?? "0"))})`);
  say(`  key creation, DKG: ${xlm(BigInt(costs.keyCreation.dkgFee))} (${xlm(BigInt(costs.keyCreation.dkgRent))}); proof of possession: ${xlm(BigInt(costs.keyCreation.popFee))} (${xlm(BigInt(costs.keyCreation.popRent))})`);
  say(`  one warrant, ${costs.oneWarrant.transactions} transactions: ${xlm(BigInt(costs.oneWarrant.fee))} (${xlm(BigInt(costs.oneWarrant.rent))})`);
  say(`  keep the Warrant wasm alive 30 days: ${xlm(BigInt(costs.wasmKeepAlive30Days.fee))} (${xlm(BigInt(costs.wasmKeepAlive30Days.rent ?? "0"))})`);

  const evidence = {
    run: new Date().toISOString().slice(0, 16).replace(":", ""),
    network: "testnet",
    note: "npm run demo:pop. Fresh accounts (Friendbot); guardians run the guardian code from separate home folders in one process; the warrant's scope is synthetic (the contract does not read the token). No secret is recorded.",
    registry983: { contract: registry.contractId, wasmSha256: REGISTRY_983_SHA, source: "upstream/openzeppelin-983 (branch feat/auditor-key-binding-pop, commit 3f10043840a73fbfe613e498dc83b9bb1da6674b)" },
    verifier,
    token: token.contractId,
    warrant: { contract, wasmSha256: warrantSha, deployTx: d.tx.hash, mode: "Bound", ttl: DEFAULT_TTL, auditorId: AUDITOR_ID },
    guardians: ids.map((r, i) => ({ index: i + 1, address: r.identity.address })),
    groupKey: toHex(gk.key),
    pop: {
      bindingFactors: binding,
      session1: { signers: st1.signers, r: toHex(st1.r!), c: toHex(st1.c!), blamed: st2.blamed, wrongPartialFrom: 2 },
      final: { session: 2, signers: [1, 3], c: toHex(proof.c), s: toHex(proof.s), r: toHex(proof.r) },
      registryKeyEqualsK: true,
      registryCheckRecomputedOffChain: offChain,
    },
    managerRotation: { refused: true, simulatedWithAuthEnforced: sim.failure, error: refused },
    costs,
    transactions: rows,
  };
  const out = popOutput(process.argv.slice(2));
  mkdirSync(out.dir, { recursive: true });
  writeFileSync(out.json, `${JSON.stringify(evidence, null, 2)}\n`);
  say(`\nwrote ${relative(REPO_ROOT, out.json)} and ${relative(REPO_ROOT, out.log)}${out.recorded ? " (the versioned evidence)" : " (not versioned; --record replaces contracts/warrant/evidence)"}`);
  writeFileSync(out.log, `${log.join("\n")}\n`);
}

/** Fee and instructions of a transaction another component sent. */
async function sentTx(hash: string): Promise<{ hash: string; instructions: number; feeCharged: bigint }> {
  const r = await rpcServer().getTransaction(hash);
  if (r.status !== "SUCCESS") throw new Error(`transaction ${hash} is ${r.status}`);
  const data = r.envelopeXdr.v1().tx().ext().value() as xdr.SorobanTransactionData | undefined;
  return { hash, instructions: data && typeof data.resources === "function" ? data.resources().instructions() : 0, feeCharged: BigInt(r.resultXdr.feeCharged().toString()) };
}

function secureScalarBytes(): Uint8Array {
  return scalarToBytes(secureScalar());
}

main().catch((err) => {
  console.error(errorMessage(err));
  process.exit(1);
});
