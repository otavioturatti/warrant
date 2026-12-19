/**
 * npm run example:records (testnet only): the Warrant quorum as the key of a
 * sealed register of aid beneficiaries, with no token at all.
 *
 *  1. Fresh accounts from Friendbot: the paying organization, an authority
 *     ("Example Court, testnet fiction") and three guardians, each with its
 *     own home folder: the organization, an auditor and the public
 *     prosecutor.
 *  2. The OpenZeppelin v0.8.0 auditor registry (wasm/), which the Warrant
 *     contract writes its key to, and a Warrant instance of the pinned build
 *     in V080 mode with a public trail; the organization grants the contract
 *     the registry's manager role.
 *  3. The DKG, run by the guardian code (packages/guardian) from the three
 *     home folders.
 *  4. Three fictitious records sealed to the group key K, each with a proof
 *     that the organization knew its r; the organization anchors the
 *     register's digest with one manage_data operation.
 *  5. A warrant for record 1: its scope names the anchor transaction, index
 *     1, and the record's R. The auditor and the prosecutor review it against
 *     the register and its anchor, approve and deliver; the organization
 *     takes no part.
 *  6. With one delivery the authority cannot open the record; with two it
 *     does, and the same opening point leaves records 0 and 2 sealed.
 *  7. At the notice date the trail goes public: reveal_scope,
 *     publish_delivery for both guardians, and challenge_item checks a
 *     delivery proof on chain.
 *  8. A second warrant names record 0's reference with a point that is not
 *     the record's R: the contract opens it (it never reads the register);
 *     the guardians' review refuses it and two of them reject it on chain.
 *  9. The organization anchors a later version of the register with a record
 *     3 whose point is record 1's plus t*H: a warrant for it would open
 *     record 1. The contract opens the warrant; the guardians ask for the
 *     proof of knowledge of its r, which the organization cannot make, and
 *     reject it on chain.
 *
 * Writes testnet-records.json and .log to .warrant-demo/records (not
 * versioned; see output.ts); with --record, to examples/sealed-records/evidence.
 * The guardian and authority homes live in a temporary folder that is deleted
 * at the end. No secret key is printed or written.
 */

import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

import { Keypair } from "@stellar/stellar-sdk";
import { DEFAULT_TTL, WarrantClient, addrVal, deployWarrant, errorMessage, fundWithFriendbot, grantManager, parseCard, registryKey, submitClassic } from "@warrant/chain";
import { H, fromHex, mul, pointFromBytes, pointToBytes, secureScalar, toHex } from "@warrant/core";

import { createAuthority, openWarrant, publishTrail, registerAuthority } from "../../../packages/cli/src/authority-core.js";
import { deployProfile } from "../../../packages/cli/src/profile.js";
import { dkgStep, guardianContext, type GuardianContext } from "../../../packages/guardian/src/guardian.js";
import { initIdentity } from "../../../packages/guardian/src/identity.js";
import { REPO_ROOT, deployContract, ensureWasm, wasmBytes } from "../../../packages/tools/src/infra.js";
import { RpcAnchors, anchorName, anchorOperation, scopeItemFor } from "./anchor.js";
import { FICTITIOUS_BENEFICIARIES, assertFictitious, decodeBeneficiary, encodeBeneficiary } from "./beneficiary.js";
import { recordsOutput } from "./output.js";
import { openRecordWarrant, stillSealed } from "./record-authority.js";
import { NO_TRANSFERS, approveRecordWarrant, deliverRecordWarrant, registerInstance, reviewRecordWarrant, type RecordReview, type RegisterView } from "./record-guardian.js";
import { NotEnoughPartialsError, recordProblem, registerDigest, registerToJson, sealRegister, type SealedRegister } from "./records.js";

const LABELS = ["the paying organization", "the auditor", "the public prosecutor"] as const;
const AUTHORITY = "Example Court, testnet fiction";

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
  feeCharged: string;
  instructions: number;
}
const rows: Row[] = [];

function record(who: string, what: string, t: { hash: string; feeCharged: bigint; instructions?: number }): void {
  rows.push({ who, what, hash: t.hash, feeCharged: t.feeCharged.toString(), instructions: t.instructions ?? 0 });
  say(`  ${who}: ${what}\n    ${link(t.hash)}`);
}

function showReview(who: string, rv: RecordReview): void {
  say(`  review by ${who}: ${rv.allOk ? "every check passes" : "a check FAILS"}`);
  for (const c of rv.checks) say(`    [${c.ok ? "ok" : "FAIL"}] ${c.en}`);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main(): Promise<void> {
  const tmp = mkdtempSync(join(tmpdir(), "warrant-records-"));
  // The three guardian folders live in tmp and are deleted at the end: secret files in clear text, nothing in this computer's keystore.
  process.env.WARRANT_KEYSTORE = "off";
  try {
    await run(tmp);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

async function run(tmp: string): Promise<void> {
  say("npm run example:records: a sealed register of aid beneficiaries, opened one record per warrant (testnet)\n");

  // ------------------------------------------------------------ 1. accounts
  say("1. Accounts (fresh, funded by Friendbot)");
  const org = Keypair.random();
  await fundWithFriendbot(org.publicKey());
  const homes = [1, 2, 3].map((i) => join(tmp, `guardian${i}`));
  const ids = await Promise.all(homes.map((h, i) => initIdentity(h, { label: LABELS[i]!, fund: fundWithFriendbot })));
  say(`  organization (keeps the register, deploys and anchors) ${org.publicKey()}`);
  ids.forEach((r, i) => say(`  guardian ${i + 1}, ${LABELS[i]}: ${r.identity.address}`));

  // ------------------------------------------------------------ 2. contracts
  say("\n2. The auditor registry and the Warrant contract (no token: there is no money here)");
  const me = org.publicKey();
  for (const role of ["registry", "warrant"] as const) {
    const w = await ensureWasm(org, role);
    if (w.tx) say(`  ${role} wasm ${w.action}: ${link(w.tx)}`);
  }
  const registrySha = wasmBytes("registry").sha256;
  const reg = await deployContract(org, registrySha, [addrVal(me), addrVal(me)], "deploy auditor registry");
  record("organization", `OpenZeppelin v0.8.0 auditor registry deployed: ${reg.contractId} (the Warrant contract writes its key there)`, { hash: reg.tx, feeCharged: reg.fee });
  const cards = homes.map((h) => parseCard(readFileSync(join(h, "card.txt"), "utf8")));
  const profile = deployProfile({ minNotice: "60", grace: "30" });
  const warrantSha = wasmBytes("warrant").sha256;
  const d = await deployWarrant(org, { wasmHash: warrantSha, registry: reg.contractId, auditorId: 0, cards, profile, mode: "V080", ttl: DEFAULT_TTL, salt: randomBytes(32) });
  const contract = d.contractId;
  record("organization", `Warrant contract deployed: ${contract} (wasm ${warrantSha}; 3 guardians, 2 needed; public trail; min notice 60 s)`, d.tx);
  record("organization", "registry.grant_role(Warrant, manager): the contract may write its group key to the registry", await grantManager(org, reg.contractId, contract));
  const chain = new WarrantClient(contract, d.tx.ledger);

  // ------------------------------------------------------------ 3. DKG
  say("\n3. DKG: each guardian from its own home folder, with the guardian code; the protocol never assembles the key");
  const instance = registerInstance({
    contract,
    registry: reg.contractId,
    guardians: cards.map((c, i) => ({ index: i + 1, address: c.address, x25519: `x25519:${toHex(c.x25519)}`, label: LABELS[i]! })),
  });
  const ctxs: GuardianContext[] = [];
  for (const [i, r] of ids.entries()) ctxs.push(await guardianContext({ home: homes[i]!, identity: r.identity, instance, chain, transfers: NO_TRANSFERS }));
  for (let round = 0; round < 20; round += 1) {
    const outs = [];
    for (const c of ctxs) {
      const o = await dkgStep(c);
      if ("tx" in o) record(`guardian ${c.index}`, `DKG ${o.kind === "acted" ? o.step : `complaint against ${o.against}`}`, o.tx);
      outs.push(o);
    }
    if (outs.every((o) => o.kind === "done")) break;
  }
  let gk = await chain.groupKey();
  if (!gk) throw new Error("the DKG did not finish");
  if (!gk.inRegistry) {
    record("organization", "finalize_key: the key was confirmed before the role grant landed", await chain.finalizeKey(org, gk.epoch));
    gk = (await chain.groupKey())!;
  }
  const inRegistry = await registryKey(reg.contractId, 0);
  if (inRegistry === null || toHex(inRegistry) !== toHex(gk.key)) throw new Error("the registry does not hold the group key");
  say(`  group key K = ${toHex(gk.key)} (registry get_key(0) == K: true)`);

  // ------------------------------------------------------------ 4. the sealed register
  say("\n4. The organization seals three fictitious records to K and anchors the register's digest");
  for (const b of FICTITIOUS_BENEFICIARIES) assertFictitious(b);
  const register = sealRegister(pointFromBytes(gk.key), FICTITIOUS_BENEFICIARIES.map(encodeBeneficiary));
  const digest = registerDigest(register);
  register.records.forEach((r) => say(`  record ${r.index}: R = ${toHex(r.R).slice(0, 24)}..., a proof that the organization knew its r, ${r.sealed.length} sealed bytes (every record the same size)`));
  for (const r of register.records) {
    const problem = recordProblem(register, r.index);
    if (problem) throw new Error(`record ${r.index}: ${problem}`);
  }
  const anchor = await submitClassic(org, [anchorOperation(register)], "anchor the sealed register");
  record("organization", `manage_data ${anchorName(register.id)} = register digest ${toHex(digest)}`, anchor);
  const anchorTx = fromHex(anchor.hash);
  const anchors = new RpcAnchors();
  const readBack = (await anchors.dataEntriesOf(anchorTx))?.find((e) => e.name === anchorName(register.id));
  say(`  read back from the RPC: source ${readBack?.source === me ? "is the organization" : "DIFFERS"}, value ${readBack && toHex(readBack.value) === toHex(digest) ? "is the digest" : "DIFFERS"}`);
  if (readBack?.source !== me || toHex(readBack.value) !== toHex(digest)) throw new Error("the anchor read back from the RPC is not the organization's digest");
  const view: RegisterView = { register, organization: me, anchors };

  // ------------------------------------------------------------ 5. a warrant for record 1
  say("\n5. A warrant for record 1 (suspected duplicate payment)");
  const auth = createAuthority(join(tmp, "authority"), AUTHORITY);
  await fundWithFriendbot(auth.address);
  instance.labels[auth.address] = auth.label;
  const reg1 = await registerAuthority(chain, auth);
  if (reg1) record("authority", "propose_authority (its key with a proof of possession, checked on chain)", reg1);
  const legal1 = `${AUTHORITY}: order records/1, suspected duplicate payment to record 1 of the register anchored in transaction ${anchor.hash}`;
  const w1 = await openWarrant(chain, auth, { items: [scopeItemFor(register, anchorTx, 1)], legalText: legal1, noticeIn: 90, expiresIn: 80 });
  instance.sealedDocuments[toHex(w1.legalHash)] = w1.legalDocument;
  record("authority", `open_warrant ${w1.id}: scope = (anchor transaction, index 1, R of record 1), sealed to the 3 guardians and the authority`, w1.tx);
  for (const g of [ctxs[1]!, ctxs[2]!]) {
    showReview(`guardian ${g.index} (${LABELS[g.index - 1]})`, await reviewRecordWarrant(g, w1.id, view));
    for (const t of await approveRecordWarrant(g, w1.id, view)) record(`guardian ${g.index}`, t.what === "approve" ? `approve warrant ${w1.id}` : "approve_authority (endorse the court)", t.tx);
  }
  say(`  decision: ${(await chain.warrant(w1.id))!.decision}; guardian 1 (${LABELS[0]}) took no part`);

  // ------------------------------------------------------------ 6. the opening
  say("\n6. The opening: two deliveries needed, one record opened, the others stay sealed");
  record("guardian 2", `deliver: k_2*R encrypted to the court's key, with its proof, sealed and committed`, await deliverRecordWarrant(ctxs[1]!, w1.id, view));
  let oneRefused = "";
  try {
    await openRecordWarrant(chain, auth, w1.id, register);
  } catch (err) {
    if (!(err instanceof NotEnoughPartialsError)) throw err;
    oneRefused = err.message;
  }
  if (!oneRefused) throw new Error("the record opened with one delivery");
  say(`  the court tries with one delivery: refused (${oneRefused})`);
  record("guardian 3", `deliver: k_3*R encrypted to the court's key, with its proof, sealed and committed`, await deliverRecordWarrant(ctxs[2]!, w1.id, view));
  const opening = await openRecordWarrant(chain, auth, w1.id, register);
  const opened = opening.opened[0]!;
  const beneficiary = decodeBeneficiary(opened.payload);
  const sealedStill = stillSealed(opened.S, register, opened.index);
  say(`  delivery proofs: ${opening.deliveries.map((x) => `guardian ${x.guardian} ${x.proofsOk ? "valid" : "INVALID"}`).join(", ")}; combined: guardians ${opened.used.join(" and ")}`);
  say(`  record ${opened.index} opened: ${beneficiary.name}, CPF ${beneficiary.cpf} (fictitious, fails the check digits), ${beneficiary.address}; ${beneficiary.benefit}`);
  say(`  the same opening point tried on the other records: ${sealedStill.map((i) => `record ${i} stays sealed`).join(", ")}`);
  if (JSON.stringify(beneficiary) !== JSON.stringify(FICTITIOUS_BENEFICIARIES[1]) || sealedStill.join() !== "0,2") throw new Error("the opening did not give record 1 alone");

  // ------------------------------------------------------------ 7. the public trail
  say("\n7. The public trail at the notice date");
  while ((await chain.now()) < w1.noticeAt) await sleep(5000);
  // publishTrail reveals the scope first, then publishes each delivered bundle.
  const pubs = await publishTrail(chain, auth, w1.id);
  pubs.forEach((t, i) => record("authority", i === 0 ? "reveal_scope (the scope, checked against scope_hash)" : "publish_delivery (a guardian's items, checked against its commitment)", t));
  const scope = (await chain.scope(w1.id))!;
  const item = scope.items[0]!;
  say(`  revealed scope: ${scope.items.length} item: transaction ${toHex(item.event.txHash) === anchor.hash ? "= the anchor" : "DIFFERS"}, index ${item.event.eventIndex}, r_e ${toHex(item.rE) === toHex(register.records[1]!.R) ? "= R of record 1" : "DIFFERS"}`);
  if (scope.items.length !== 1 || toHex(item.event.txHash) !== anchor.hash || item.event.eventIndex !== 1 || toHex(item.rE) !== toHex(register.records[1]!.R)) throw new Error("the revealed scope is not record 1 of the anchored register");
  const ch = await chain.challengeItem(org, w1.id, 2, 0);
  record("organization", `challenge_item(warrant ${w1.id}, guardian 2, slot 0): the contract checks the delivery proof against K_2, the court's key and R: ${ch.valid ? "valid" : "INVALID"}`, ch);
  const st1 = await chain.status(w1.id);
  const violations1 = await chain.violations(w1.id);
  say(`  warrant ${w1.id}: ${st1.state}; violations: ${violations1.length}`);
  if (!ch.valid || st1.state !== "Published" || violations1.length !== 0) throw new Error(`warrant ${w1.id} did not end published with a valid proof and no violation`);

  // ------------------------------------------------------------ 8. a warrant the guardians refuse
  say("\n8. A warrant whose point is not the record's: the contract cannot tell, the guardians can");
  const forged = [{ event: { txHash: anchorTx, eventIndex: 0 }, rE: pointToBytes(mul(secureScalar(), H)) }];
  const legal2 = `${AUTHORITY}: order records/0, with a point that is not the R of record 0, on purpose`;
  const w2 = await openWarrant(chain, auth, { items: forged, legalText: legal2, noticeIn: 90, expiresIn: 80 });
  instance.sealedDocuments[toHex(w2.legalHash)] = w2.legalDocument;
  record("authority", `open_warrant ${w2.id}: accepted by the contract, which never reads the register`, w2.tx);
  let refusal = "";
  for (const g of [ctxs[1]!, ctxs[2]!]) {
    const rv = await reviewRecordWarrant(g, w2.id, view);
    showReview(`guardian ${g.index} (${LABELS[g.index - 1]})`, rv);
    if (rv.allOk) throw new Error("the review accepted a point that is not the record's");
    refusal = rv.checks.find((c) => !c.ok)!.en;
    record(`guardian ${g.index}`, `reject warrant ${w2.id}`, await g.chain.reject(g.identity.keypair, w2.id));
  }
  const st2 = await chain.status(w2.id);
  say(`  warrant ${w2.id}: ${st2.state}`);
  if (st2.state !== "Rejected") throw new Error(`warrant ${w2.id} was not rejected`);

  // ------------------------------------------------------------ 9. a related record, added later
  say("\n9. A later version of the register adds a record whose point is related to record 1's: the guardians ask for a proof the organization cannot make");
  const t = secureScalar();
  const relatedR = pointToBytes(pointFromBytes(register.records[1]!.R).add(mul(t, H)));
  // S' = k*(R_1 + t*H) would give S_1 = S' - t*K, which opens record 1. Without r_1 the organization
  // can only reuse record 1's bytes and proof under the new point.
  const later: SealedRegister = { ...register, records: [...register.records, { ...register.records[1]!, index: 3, R: relatedR }] };
  const anchor2 = await submitClassic(org, [anchorOperation(later)], "anchor a later version of the register");
  record("organization", `manage_data ${anchorName(later.id)} = digest ${toHex(registerDigest(later))} of a later version: a record 3 whose R is R_1 + t*H`, anchor2);
  const anchor2Tx = fromHex(anchor2.hash);
  const laterView: RegisterView = { register: later, organization: me, anchors };
  const legal3 = `${AUTHORITY}: order records/3, a record whose point is record 1's plus t*H, on purpose`;
  const w3 = await openWarrant(chain, auth, { items: [scopeItemFor(later, anchor2Tx, 3)], legalText: legal3, noticeIn: 90, expiresIn: 80 });
  instance.sealedDocuments[toHex(w3.legalHash)] = w3.legalDocument;
  record("authority", `open_warrant ${w3.id}: names record 3 of the later version; accepted by the contract, which never reads the register`, w3.tx);
  let refusal3 = "";
  for (const g of [ctxs[1]!, ctxs[2]!]) {
    const rv = await reviewRecordWarrant(g, w3.id, laterView);
    showReview(`guardian ${g.index} (${LABELS[g.index - 1]})`, rv);
    if (rv.allOk) throw new Error("the review accepted a record with no proof of knowledge of its r");
    refusal3 = rv.checks.find((c) => !c.ok)!.en;
    record(`guardian ${g.index}`, `reject warrant ${w3.id}`, await g.chain.reject(g.identity.keypair, w3.id));
  }
  const st3 = await chain.status(w3.id);
  say(`  warrant ${w3.id}: ${st3.state}`);
  if (st3.state !== "Rejected") throw new Error(`warrant ${w3.id} was not rejected`);

  // ------------------------------------------------------------ evidence
  const fee = rows.reduce((a, r) => a + BigInt(r.feeCharged), 0n);
  say(`\n${rows.length} transactions, ${(Number(fee) / 1e7).toFixed(4)} XLM in fees.`);
  const evidence = {
    run: new Date().toISOString().slice(0, 16).replace(":", ""),
    network: "testnet",
    note: "npm run example:records. Fresh accounts (Friendbot); the three guardians run the guardian code from separate home folders in one process. Every beneficiary is fictitious and every CPF fails the check digits. No token is deployed. opening.S is the opening point of record 1 only, recorded so the opening can be replayed offline; no secret key is recorded.",
    organization: me,
    authority: { address: auth.address, label: auth.label },
    registry: { contract: reg.contractId, wasmSha256: registrySha },
    warrant: { contract, wasmSha256: warrantSha, deployTx: d.tx.hash, mode: "V080", profile: { name: profile.name, minNotice: profile.minNotice, grace: profile.grace, publicTrail: profile.publicTrail } },
    guardians: ids.map((r, i) => ({ index: i + 1, label: LABELS[i], address: r.identity.address })),
    groupKey: toHex(gk.key),
    register: { ...registerToJson(register), organization: me, anchorTx: anchor.hash, anchorName: anchorName(register.id), digest: toHex(digest) },
    warrant1: {
      id: w1.id,
      legalBasis: legal1,
      scopeHash: toHex(w1.scopeHash),
      approvals: [2, 3],
      delivered: opening.deliveries.map((x) => x.guardian),
      oneDeliveryRefused: oneRefused,
      opening: { index: opened.index, used: opened.used, S: toHex(pointToBytes(opened.S)), record: beneficiary },
      stillSealed: sealedStill,
      revealedScope: scope.items.map((x) => ({ txHash: toHex(x.event.txHash), eventIndex: x.event.eventIndex, rE: toHex(x.rE) })),
      challenge: { guardian: 2, slot: 0, valid: ch.valid },
      state: st1.state,
      violations: violations1.length,
    },
    warrant2: { id: w2.id, legalBasis: legal2, scope: forged.map((x) => ({ txHash: toHex(x.event.txHash), eventIndex: x.event.eventIndex, rE: toHex(x.rE) })), refusal, rejectedBy: [2, 3], state: st2.state },
    warrant3: {
      id: w3.id,
      legalBasis: legal3,
      laterRegister: { anchorTx: anchor2.hash, digest: toHex(registerDigest(later)), extra: registerToJson(later).records[3]!, t: t.toString(16).padStart(64, "0") },
      refusal: refusal3,
      rejectedBy: [2, 3],
      state: st3.state,
    },
    transactions: rows,
  };
  const out = recordsOutput(process.argv.slice(2));
  mkdirSync(out.dir, { recursive: true });
  writeFileSync(out.json, `${JSON.stringify(evidence, null, 2)}\n`);
  say(`wrote ${relative(REPO_ROOT, out.json)} and ${relative(REPO_ROOT, out.log)}${out.recorded ? " (the versioned evidence)" : " (not versioned; --record replaces examples/sealed-records/evidence)"}`);
  writeFileSync(out.log, `${log.join("\n")}\n`);
}

main().catch((err) => {
  console.error(errorMessage(err));
  process.exit(1);
});
