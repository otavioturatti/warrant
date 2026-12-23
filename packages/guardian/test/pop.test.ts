/**
 * The threshold proof of possession inside the guardian command (bound mode,
 * the auditor registry with the fix for OpenZeppelin issue #983), offline
 * against the in-memory contract. Each guardian has its own home folder, and
 * every run builds a fresh context from that folder, as a new process on the
 * guardian's own computer would: nothing passes between runs except the chain
 * and the files in the home folder. The same path runs on the testnet, with
 * three processes, in test/e2e/pop.e2e.ts.
 */

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";

import { ContractError, POP_SESSION_TIMEOUT, parseInstance, popBindings, warrantPins, type DeployedInstance } from "@warrant/chain";
import { FROST_CONTEXT, N, bytesToBigInt, frostNonceGenerate, pointFromBytes, popNonces, scalarHex, toHex, verifyKeyPossession, type PopBinding } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant } from "../../chain/testing/memory.js";
import { dkgStep, guardianContext, popStep, runNext, runPending, statusReport, type GuardianContext } from "../src/guardian.js";
import { initIdentity, loadIdentity } from "../src/identity.js";
import { loadPopNonces, loadShare, popNoncesFor } from "../src/secrets.js";
import { render, type GuardianEvent } from "../src/messages.js";

const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
const posix = process.platform !== "win32";

const REPO = fileURLToPath(new URL("../../..", import.meta.url));

async function setup(o: { registryAccepts?: boolean; popBinding?: PopBinding; wasm?: string } = {}) {
  const root = mkdtempSync(join(tmpdir(), "warrant-pop-"));
  made.push(root);
  const homes = [1, 2, 3].map((i) => join(root, `g${i}`));
  const ids = await Promise.all(homes.map((h, i) => initIdentity(h, { label: `g${i + 1}`, fund: async () => "funded" })));
  const chain = new MemoryWarrant(
    ids.map((r) => ({ address: r.identity.address, x25519: r.identity.box.publicKey })),
    undefined,
    0,
    { mode: "Bound", ...(o.popBinding ? { popBinding: o.popBinding } : {}) },
  );
  if (o.registryAccepts === false) chain.registryAccepts = false;
  if (o.wasm) chain.wasm = o.wasm;
  /** What npm run guardian passes: the pinned builds and the binding factors of each (deployments/warrant-wasm.json). */
  const pins = o.wasm ? { pinnedWasm: warrantPins(REPO).map((p) => p.sha256), popBindings: popBindings(warrantPins(REPO)) } : {};
  const instance = parseInstance(
    {
      network: "testnet",
      contract: chain.contractId,
      registry: chain.registryId,
      auditorId: 0,
      token: "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO",
      guardians: ids.map((r, i) => ({ index: i + 1, address: r.identity.address, x25519: `x25519:${toHex(r.identity.box.publicKey)}`, label: `g${i + 1}` })),
      labels: {},
      documents: {},
    },
    "memory",
  ) as DeployedInstance;
  const transfers = new MemoryTransfers();
  /** A fresh context from guardian i's own home folder: what a new process of npm run guardian builds. */
  const proc = async (i: number): Promise<GuardianContext> => guardianContext({ home: homes[i - 1]!, identity: loadIdentity(homes[i - 1]!)!, instance, chain, transfers, ...pins });
  const events: { who: number; e: GuardianEvent }[] = [];
  /** One run of `npm run guardian -- next` (no waiting) for guardian i, in a new process. */
  const next = async (i: number) => runNext(await proc(i), { waitSeconds: 0, emit: (e) => events.push({ who: i, e }), sleep: async () => {} });
  /** The DKG of the three guardians, run by run, until each has its share. */
  const dkg = async () => {
    for (let r = 0; r < 6; r += 1) for (const i of [1, 2, 3]) await dkgStep(await proc(i));
    assert.equal((await chain.dkgStatus(1)).phase, "Confirmed");
  };
  return { homes, chain, proc, next, events, dkg };
}

const popFiles = (home: string) => {
  const dir = join(home, "instances");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((c) => readdirSync(join(dir, c)).filter((f) => f.startsWith("pop-")).map((f) => join(dir, c, f)));
};

test("bound mode: three guardians, each in its own process, make the key and its threshold proof of possession; the registry gets K only with the proof", async () => {
  const { homes, chain, next, events } = await setup();
  for (let r = 0; r < 8; r += 1) for (const i of [1, 2, 3]) await next(i);
  const gk = (await chain.groupKey())!;
  assert.ok(gk.inRegistry, "the key reached the registry");
  assert.equal(toHex(chain.registry.get(0)!), toHex(gk.key));
  const proof = (await chain.popProof(gk.epoch))!;
  assert.ok(verifyKeyPossession(chain.registryId, 0, pointFromBytes(gk.key), proof.c, bytesToBigInt(proof.s)), "the registry's own check passes");
  const acts = events.filter((x) => x.e.kind === "pop-acted");
  assert.equal(acts.filter((x) => x.e.kind === "pop-acted" && x.e.step === "commit").length, 2, "two signers commit");
  assert.equal(acts.filter((x) => x.e.kind === "pop-acted" && x.e.step === "respond").length, 2, "two signers respond");
  assert.deepEqual(
    chain.txs.filter((t) => t.method.startsWith("pop_")).map((t) => t.method),
    ["pop_commit", "pop_commit", "pop_respond", "pop_respond"],
  );
  // "group key created" is said once per guardian, and only once the key is final (after the proof).
  for (const i of [1, 2, 3]) {
    const mine = events.filter((x) => x.who === i);
    const done = mine.findIndex((x) => x.e.kind === "dkg-done");
    assert.ok(done >= 0, `guardian ${i} is told the group key was created`);
    assert.equal(mine.filter((x) => x.e.kind === "dkg-done").length, 1);
    assert.ok(mine.slice(done).every((x) => x.e.kind !== "pop-acted"), `guardian ${i}: nothing of the proof after "group key created"`);
    const at = mine[done]!.e;
    assert.ok(at.kind === "dkg-done" && at.link.includes((await chain.keySetTx())!), "the link is the transaction that wrote K to the registry");
  }
  // Nonces are gone once the proof exists.
  for (const h of homes) assert.deepEqual(popFiles(h), []);
});

test("the nonces are on disk, mode 600, before the commitment is sent, and the response comes from a later process", async () => {
  const { homes, chain, proc, dkg } = await setup();
  await dkg();
  const c1 = await popStep(await proc(1));
  assert.equal(c1.kind === "acted" && c1.step, "commit");
  const files = popFiles(homes[0]!);
  assert.equal(files.length, 1, "guardian 1 keeps its nonces in its own home");
  if (posix) assert.equal(statSync(files[0]!).mode & 0o777, 0o600);
  assert.deepEqual(popFiles(homes[1]!), []);
  assert.equal((await popStep(await proc(1))).kind, "waiting", "one commitment: waiting for a second signer");
  assert.equal((await popStep(await proc(2))).kind, "acted");
  // New processes answer with the nonces from disk; the contract checks each partial.
  const r1 = await popStep(await proc(1));
  const r2 = await popStep(await proc(2));
  assert.deepEqual([r1.kind === "acted" && r1.step, r2.kind === "acted" && r2.step], ["respond", "respond"]);
  assert.equal((await popStep(await proc(3))).kind, "done");
  assert.ok((await chain.groupKey())!.inRegistry);
});

test("a third guardian that comes after the signer set is fixed waits, and one whose commitment loses the race is not an error", async () => {
  const { chain, proc, dkg } = await setup();
  await dkg();
  await popStep(await proc(1));
  // While guardian 3 commits, guardian 2 fixes the set first: the contract refuses guardian 3 (PopNotOpen).
  const g2 = await proc(2);
  chain.beforePopCommit = async () => {
    chain.beforePopCommit = null;
    await popStep(g2);
  };
  const late = await popStep(await proc(3));
  assert.deepEqual([late.kind, late.kind === "waiting" && late.step], ["waiting", "pop2"]);
  assert.deepEqual((await chain.popState(1))!.signers, [1, 2]);
  assert.equal((await popStep(await proc(3))).kind, "waiting");
  assert.equal(chain.txs.filter((t) => t.method === "pop_commit").length, 2, "guardian 3 sent nothing");
});

test("a signer that commits and goes silent: after the session window the next guardian to run restarts it, the silent one is blamed (pop_silent), and the other two finish", async () => {
  const { chain, proc, next, events, dkg } = await setup();
  await dkg();
  // Guardian 2's computer commits and then goes away for good.
  const c2 = await popStep(await proc(2));
  assert.equal(c2.kind === "acted" && c2.step, "commit");
  await next(1); // commits (the set is {1, 2}) and responds
  assert.deepEqual((await chain.popState(1))!.responses.map((r) => r.guardian), [1]);
  await next(3);
  assert.ok(events.some((x) => x.who === 3 && x.e.kind === "dkg-waiting" && x.e.step === "pop2"), "guardian 3 waits: the other two sign this session");
  assert.equal(chain.txs.filter((t) => t.method === "pop_restart").length, 0, "nothing restarts inside the window");
  chain.clock += POP_SESSION_TIMEOUT + 1;
  await next(3);
  const restart = events.find((x) => x.e.kind === "pop-acted" && x.e.step === "restart");
  assert.ok(restart && restart.who === 3 && restart.e.kind === "pop-acted", "guardian 3 restarted the stalled session");
  assert.deepEqual(restart.e.kind === "pop-acted" && restart.e.silent, [2]);
  const st = (await chain.popState(1))!;
  assert.deepEqual([st.session, st.blamed], [2, [2]]);
  for (let r = 0; r < 4; r += 1) for (const i of [1, 3]) await next(i);
  const gk = (await chain.groupKey())!;
  assert.ok(gk.inRegistry, "guardians 1 and 3 finished the proof");
  assert.deepEqual((await chain.popState(1))!.signers, [1, 3]);
  // Back later, guardian 2 is told it was left out of this proof, and that the key exists.
  await next(2);
  const back = events.filter((x) => x.who === 2).map((x) => x.e.kind);
  assert.ok(back.includes("pop-blamed") && back.includes("dkg-done"), back.join(","));
  assert.equal(chain.txs.filter((t) => t.method === "pop_commit").length, 4, "the blamed guardian never commits again");
});

test("silence keeps a guardian out of the next session only: one honest guardian blamed once and a silent saboteur do not stop the proof (audit C1)", async () => {
  const { chain, proc, next, dkg } = await setup();
  await dkg();
  // Session 1: guardian 1 commits and leaves; guardian 2 fixes the set after that and answers.
  await popStep(await proc(1));
  await next(2);
  assert.deepEqual((await chain.popState(1))!.responses.map((r) => r.guardian), [2]);
  chain.clock += POP_SESSION_TIMEOUT + 1;
  // Guardian 3 restarts it (guardian 1 sits out session 2) and commits in session 2.
  await next(3);
  let st = (await chain.popState(1))!;
  assert.deepEqual([st.session, st.blamed, st.faulted, st.commitments.map((c) => c.guardian)], [2, [1], [], [3]]);
  // Guardian 2 fixes the set {2, 3} and stays silent; guardian 3 answers.
  await popStep(await proc(2));
  await next(3);
  chain.clock += POP_SESSION_TIMEOUT + 1;
  await next(3);
  st = (await chain.popState(1))!;
  assert.deepEqual([st.session, st.blamed], [3, [2]], "guardian 1 is back, guardian 2 sits out");
  // Guardians 1 and 3 finish.
  for (let r = 0; r < 3; r += 1) for (const i of [1, 3]) await next(i);
  const gk = (await chain.groupKey())!;
  assert.ok(gk.inRegistry, "the key reached the registry");
  assert.deepEqual((await chain.popState(1))!.signers, [1, 3]);
});

/**
 * A run of next --wait 1s on its own clock: the commitment goes out at its start (second 0), and each poll is a
 * second of that clock, so the wait is over from the first poll on, however slow the computer (the real clock made
 * these tests fail under load). Each poll moves the chain clock by `step` seconds and calls `during`.
 */
const waitingRun = (chain: MemoryWarrant, step: number, during: (poll: number) => Promise<void>) => {
  let poll = 0;
  let ms = 0;
  return {
    waitSeconds: 1,
    clock: () => ms,
    sleep: async () => {
      ms += 1000;
      chain.clock += step;
      poll += 1;
      await during(poll);
    },
  };
};

test("a run that waits stays while its commitment stands alone, past its own wait, so a signer that closes the set later meets an answer (verification of Dec 20, N4)", async () => {
  const { chain, proc, events, dkg } = await setup();
  await dkg();
  // Guardian 1 runs next --wait and commits; guardian 2 (the saboteur) closes the set only after that wait is over, and answers.
  const w = waitingRun(chain, 60, async (poll) => {
    if (poll !== 4) return;
    await popStep(await proc(2));
    await popStep(await proc(2));
  });
  await runNext(await proc(1), { ...w, emit: (e) => events.push({ who: 1, e }) });
  const ps = (await chain.popState(1))!;
  assert.deepEqual([ps.session, ps.signers, ps.responses.map((r) => r.guardian).sort(), ps.blamed], [1, [1, 2], [1, 2], []], "guardian 1 answered: nobody is blamed");
  assert.ok((await chain.groupKey())!.inRegistry, "the proof is done");
});

test("a run that waits withdraws a lone commitment when the session window ends: it restarts the session and does not commit again past its wait (verification of Dec 20, N4)", async () => {
  const { chain, proc, events, dkg } = await setup();
  await dkg();
  const w = waitingRun(chain, 600, async () => {});
  await runNext(await proc(1), { ...w, emit: (e) => events.push({ who: 1, e }) });
  const ps = (await chain.popState(1))!;
  assert.deepEqual([ps.session, ps.commitments.map((c) => c.guardian), ps.blamed], [2, [], []], "a new session, with no commitment of guardian 1 left to pair with");
  assert.deepEqual(chain.txs.filter((t) => t.method === "pop_commit" || t.method === "pop_restart").map((t) => t.method), ["pop_commit", "pop_restart"]);
  // The saboteur can no longer close a set with guardian 1's old commitment: session 2 holds none of it.
  await popStep(await proc(2));
  assert.deepEqual((await chain.popState(1))!.commitments.map((c) => c.guardian), [2]);
});

test("a new session never reuses the nonces of an earlier one", async () => {
  const { chain, proc, dkg } = await setup();
  await dkg();
  await popStep(await proc(1));
  const first = (await chain.popState(1))!.commitments.find((c) => c.guardian === 1)!;
  // Nobody else commits; after the window, a new session opens with nobody blamed.
  chain.clock += POP_SESSION_TIMEOUT + 1;
  await chain.popRestart((await proc(3)).identity.keypair, 1);
  assert.equal((await chain.popState(1))!.session, 2);
  const again = await popStep(await proc(1));
  assert.equal(again.kind === "acted" && again.step, "commit");
  const second = (await chain.popState(1))!.commitments.find((c) => c.guardian === 1)!;
  assert.notEqual(toHex(second.d), toHex(first.d));
  assert.notEqual(toHex(second.e), toHex(first.e));
});

test("a guardian's nonces mix its share with fresh randomness (RFC 9591, section 4.1) and are saved before they are used", async () => {
  const { chain, homes, dkg } = await setup();
  await dkg();
  const share = loadShare(homes[0]!, chain.contractId)!;
  const r = [new Uint8Array(32).fill(1), new Uint8Array(32).fill(2)];
  let k = 0;
  const n = popNoncesFor(homes[0]!, chain.contractId, share.epoch, 1, 1, share.share, () => r[k++]!);
  assert.equal(n.d, frostNonceGenerate(FROST_CONTEXT, share.share, r[0]!, N));
  assert.equal(n.e, frostNonceGenerate(FROST_CONTEXT, share.share, r[1]!, N));
  const stored = loadPopNonces(homes[0]!, chain.contractId, share.epoch)!;
  assert.equal(stored.session, 1);
  assert.equal(stored.nonces.d, n.d);
  assert.equal(stored.nonces.e, n.e);
  // Asked again for the same session (a commitment that may not have landed), it offers the same nonces.
  assert.equal(popNoncesFor(homes[0]!, chain.contractId, share.epoch, 1, 1, share.share).d, n.d);
});

test("a guardian never answers with nonces that are not its commitment in the current session", async () => {
  const { chain, proc, homes, dkg } = await setup();
  await dkg();
  await popStep(await proc(1));
  await popStep(await proc(2));
  // Guardian 1's nonce file is replaced by other nonces (a copied or restored folder): it must not answer.
  const { writeSecretJson } = await import("../src/home.js");
  const n = popNonces(7n);
  const file = popFiles(homes[0]!)[0]!;
  writeSecretJson(file, { contract: chain.contractId, epoch: 1, session: 1, index: 1, d: scalarHex(n.d), e: scalarHex(n.e) });
  const r = await popStep(await proc(1));
  assert.equal(r.kind, "waiting");
  assert.equal(chain.txs.filter((t) => t.method === "pop_respond").length, 0, "no response was sent");
});

test("with the registry not bound yet, the proof completes, the key waits in the contract, and the guardian is told what the operator must do", async () => {
  const { chain, next, events } = await setup({ registryAccepts: false });
  for (let r = 0; r < 8; r += 1) for (const i of [1, 2, 3]) await next(i);
  const gk = (await chain.groupKey())!;
  assert.ok(await chain.popProof(gk.epoch), "the proof is stored");
  assert.equal(gk.inRegistry, false);
  assert.equal(chain.registry.has(0), false);
  assert.ok(events.some((x) => x.e.kind === "key-pending"));
  const text = render("en", { kind: "key-pending" });
  assert.match(text, /bind_auditor/);
  assert.match(text, /npm run operator -- finalize-key/);
});

test("the plain npm run guardian waits for the proof before it counts the key as done, and status shows the proof", async () => {
  const { chain, proc, dkg } = await setup();
  await dkg();
  const emitted: GuardianEvent[] = [];
  const pending = await runPending(await proc(1), { waitSeconds: 0, emit: (e) => emitted.push(e), sleep: async () => {} });
  assert.equal(pending, "waiting", "one commitment is not a key in the registry");
  assert.ok(!emitted.some((e) => e.kind === "dkg-done"));
  const s = await statusReport(await proc(1));
  assert.equal(s.mode, "Bound");
  assert.equal(s.popDone, false);
  assert.deepEqual(s.pop?.commitments.map((c) => c.guardian), [1]);
  for (let r = 0; r < 3; r += 1) for (const i of [2, 1]) await popStep(await proc(i));
  const done = await statusReport(await proc(3));
  assert.equal(done.popDone, true);
  assert.ok(done.inRegistry);
});

test("the proof of possession speaks the run's language, and the phrases the guides quote stay as they are (repo.test.ts keeps dashes out of every message)", () => {
  assert.equal(render("pt", { kind: "dkg-waiting", step: "pop1" }), "aguardando os outros guardiões (waiting for other guardians): prova de posse, rodada 1");
  assert.equal(render("en", { kind: "dkg-waiting", step: "pop2" }), "waiting for other guardians (proof of possession, round 2)");
  assert.match(render("pt", { kind: "dkg-done", key: "ab".repeat(64), link: "L" }), /^chave do grupo criada \(group key created\): /);
  for (const lang of ["pt", "en"] as const) {
    for (const step of ["commit", "respond", "restart"] as const) {
      const t = render(lang, { kind: "pop-acted", step, session: 2, link: "https://x", silent: step === "restart" ? [2] : [] });
      assert.ok(t.includes("https://x") && t.includes("2"), t);
    }
  }
  assert.match(render("pt", { kind: "pop-acted", step: "commit", session: 1, link: "L", silent: [] }), /^Prova de posse da chave, rodada 1/);
  assert.match(render("pt", { kind: "pop-blamed" }), /continua valendo/);
});

test("in V080 mode nothing of the proof runs (the registry takes K at the third confirmation)", async () => {
  const root = mkdtempSync(join(tmpdir(), "warrant-pop-v080-"));
  made.push(root);
  const homes = [1, 2, 3].map((i) => join(root, `g${i}`));
  const ids = await Promise.all(homes.map((h, i) => initIdentity(h, { label: `g${i + 1}`, fund: async () => "funded" })));
  const chain = new MemoryWarrant(ids.map((r) => ({ address: r.identity.address, x25519: r.identity.box.publicKey })));
  const instance = parseInstance(
    {
      network: "testnet",
      contract: chain.contractId,
      registry: "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU",
      auditorId: 0,
      token: "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO",
      guardians: ids.map((r, i) => ({ index: i + 1, address: r.identity.address, x25519: `x25519:${toHex(r.identity.box.publicKey)}` })),
      labels: {},
      documents: {},
    },
    "memory",
  ) as DeployedInstance;
  for (let r = 0; r < 6; r += 1)
    for (const [i, h] of homes.entries()) await runNext(await guardianContext({ home: h, identity: ids[i]!.identity, instance, chain, transfers: new MemoryTransfers() }), { waitSeconds: 0, emit: () => {}, sleep: async () => {} });
  assert.ok((await chain.groupKey())!.inRegistry);
  assert.equal(chain.txs.filter((t) => t.method.startsWith("pop_")).length, 0);
  await assert.rejects(chain.popState(1).then(() => chain.popCommit(ids[0]!.identity.keypair, 1, new Uint8Array(64), new Uint8Array(64))), (e: unknown) => e instanceof ContractError && e.errorName === "WrongMode");
});

test("the pins name the binding factors of every build with the proof of possession: 128 bits up to warrant-phase4, RFC 9591 since", () => {
  const pins = warrantPins(REPO);
  const byName = new Map(pins.map((p) => [p.name, p.popBinding]));
  assert.equal(byName.get("warrant-phase3"), "v1");
  assert.equal(byName.get("warrant-phase4"), "v1");
  assert.equal(pins.at(-1)!.popBinding, "rfc9591", "the current build");
  const map = popBindings(pins);
  assert.equal(map[pins.find((p) => p.name === "warrant-phase4")!.sha256], "v1");
  assert.equal(map[pins.at(-1)!.sha256], "rfc9591");
  assert.equal(map[pins.find((p) => p.name === "warrant-phase2")!.sha256], undefined, "no proof of possession before phase 3");
});

for (const name of ["warrant-phase4", "the current build"])
  test(`an instance of ${name}: the guardian reads the binding factors from the instance's wasm hash, and three processes take the key to the registry`, async () => {
    const pins = warrantPins(REPO);
    const pin = name === "the current build" ? pins.at(-1)! : pins.find((p) => p.name === name)!;
    const { chain, next, proc } = await setup({ popBinding: pin.popBinding!, wasm: pin.sha256 });
    assert.equal((await proc(1)).popBinding, pin.popBinding);
    for (let r = 0; r < 8; r += 1) for (const i of [1, 2, 3]) await next(i);
    const gk = (await chain.groupKey())!;
    assert.ok(gk.inRegistry, "the key reached the registry");
    assert.deepEqual(
      chain.txs.filter((t) => t.method.startsWith("pop_")).map((t) => t.method),
      ["pop_commit", "pop_commit", "pop_respond", "pop_respond"],
      "no partial refused",
    );
  });

test("a guardian that used the other build's binding factors would be refused and blamed: the variant matters", async () => {
  const pins = warrantPins(REPO);
  const phase4 = pins.find((p) => p.name === "warrant-phase4")!;
  // The contract plays warrant-phase4 (128-bit factors), but reports the current build's hash: the guardians pick RFC 9591.
  const { chain, next } = await setup({ popBinding: "v1", wasm: pins.at(-1)!.sha256 });
  assert.notEqual(phase4.sha256, pins.at(-1)!.sha256);
  for (let r = 0; r < 4; r += 1) for (const i of [1, 2, 3]) await next(i).catch(() => {});
  const ps = (await chain.popState((await chain.groupKey())!.epoch))!;
  // Every partial is refused and on record (faulted); with two faults on record nobody is kept out of a session any more.
  assert.ok(ps.faulted.length > 0, "the contract refused a partial made with the wrong binding factors");
});
