/**
 * Encryption at rest of ~/.warrant by envelope (src/keystore/vault.ts): which
 * backend is chosen, the fallback when the system has no keystore, the
 * migration of a folder in clear text, a folder from another account or
 * computer, a change of backend, and WARRANT_KEYSTORE=off. The system
 * backends are fakes here (their programs are tested in
 * keystore-backends.test.ts and, on each system, keystore-real.test.ts).
 */

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, test } from "node:test";

import { readSecretJson, writeSecretJson } from "../src/home.js";
import { initIdentity, loadIdentity } from "../src/identity.js";
import { errorText } from "../src/messages.js";
import { sealText } from "../src/passphrase.js";
import { ForeignKeyError, KeystoreUnavailableError, type KeyProtector, type ProtectorName, type ProtectorRecord } from "../src/keystore/protector.js";
import { closeVaults, homeOf, keystoreChoice, keystoreLabel, openVault, PassphraseNeeded, useVault, type VaultContext } from "../src/keystore/vault.js";
import { loadShare, popNoncesFor, saveShare } from "../src/secrets.js";
import { loadTold, saveTold } from "../src/told.js";

const made: string[] = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
afterEach(() => closeVaults());
const fresh = () => {
  const d = mkdtempSync(join(tmpdir(), "warrant-vault-"));
  made.push(d);
  return join(d, "home");
};

const PASS = "correct horse battery staple 7f3a";
const FAST = { N: 1024, r: 8, p: 1 };
const fund = async () => "funded" as const;

/** A system keystore in memory: up or down, keeping keys by key id, or answering as another account would. */
class Fake implements KeyProtector {
  readonly keys = new Map<string, Buffer>();
  readonly forgotten: string[] = [];
  constructor(
    readonly name: ProtectorName,
    public up = true,
    public refuse: string | null = null,
    public foreign = false,
  ) {}
  available() {
    return this.up;
  }
  protect(k: Buffer, id: string): ProtectorRecord {
    if (this.refuse) throw new KeystoreUnavailableError(`${this.name}: ${this.refuse}`);
    this.keys.set(id, Buffer.from(k));
    return { fake: this.name };
  }
  unprotect(_r: ProtectorRecord, id: string): Buffer {
    const k = this.keys.get(id);
    if (this.foreign || !k) throw new ForeignKeyError(`${this.name}: not this account's key`);
    return Buffer.from(k);
  }
  forget(_r: ProtectorRecord, id: string) {
    this.keys.delete(id);
    this.forgotten.push(id);
  }
}

function system() {
  const fakes = { dpapi: new Fake("dpapi"), keychain: new Fake("keychain"), "secret-service": new Fake("secret-service") };
  const ctx = (platform: NodeJS.Platform, env: Record<string, string> = {}, more: Partial<VaultContext> = {}): VaultContext => ({ env, platform, protector: (n) => fakes[n], params: FAST, ...more });
  return { fakes, ctx };
}

const onDisk = (p: string) => readFileSync(p, "utf8");
const sealedBy = (p: string) => (JSON.parse(onDisk(p)) as { warrantSealed?: number; key?: { name: string } }).key?.name;

/** A guardian folder in clear text, as every version before this one wrote it. */
async function clearHome() {
  const home = fresh();
  useVault(openVault(home, { env: { WARRANT_KEYSTORE: "off" } }));
  const r = await initIdentity(home, { label: "g1", fund });
  saveShare(home, "CXYZ", { epoch: 1, index: 2, share: 123456789n });
  saveTold(home, "CXYZ", { groupKey: "ab", trails: [1] });
  closeVaults();
  return { home, address: r.identity.address, secret: r.identity.keypair.secret() };
}

// ------------------------------------------------------------ precedence

test("default: the system keystore of each system (DPAPI, keychain, Secret Service) keeps the data key", async () => {
  for (const [platform, name] of [["win32", "dpapi"], ["darwin", "keychain"], ["linux", "secret-service"]] as const) {
    const { fakes, ctx } = system();
    const home = fresh();
    const v = openVault(home, ctx(platform));
    useVault(v);
    assert.equal(v.backend, name);
    const r = await initIdentity(home, { fund });
    const ks = JSON.parse(onDisk(join(home, "keystore.json"))) as { warrantKeystore: number; backend: string; keyId: string; record: ProtectorRecord };
    assert.equal(ks.warrantKeystore, 1);
    assert.equal(ks.backend, name);
    assert.match(ks.keyId, /^[0-9a-f]{32}$/);
    assert.deepEqual(ks.record, { fake: name });
    assert.ok(fakes[name].keys.has(ks.keyId));
    assert.equal(sealedBy(join(home, "identity.json")), "keystore");
    assert.ok(!onDisk(join(home, "identity.json")).includes(r.identity.keypair.secret()));
    closeVaults();
    useVault(openVault(home, ctx(platform)));
    assert.equal(loadIdentity(home)!.address, r.identity.address);
  }
});

test("precedence: a passphrase in the environment wins over the system keystore; WARRANT_KEYSTORE forces a backend", () => {
  const { fakes, ctx } = system();
  fakes.keychain.up = false; // as on Windows
  assert.equal(openVault(fresh(), ctx("win32", { WARRANT_PASSPHRASE: PASS })).backend, "passphrase");
  assert.equal(openVault(fresh(), ctx("win32", { WARRANT_KEYSTORE: "off" })).backend, null);
  assert.equal(openVault(fresh(), ctx("linux", { WARRANT_KEYSTORE: "passphrase", WARRANT_PASSPHRASE: PASS })).backend, "passphrase");
  assert.equal(openVault(fresh(), ctx("win32", { WARRANT_KEYSTORE: "auto" })).backend, "dpapi");
  assert.throws(() => openVault(fresh(), ctx("win32", { WARRANT_KEYSTORE: "off", WARRANT_PASSPHRASE: PASS })), /^Error: WARRANT_KEYSTORE=off and a passphrase \(WARRANT_PASSPHRASE_FILE or WARRANT_PASSPHRASE\) contradict each other: unset one$/);
  assert.throws(() => keystoreChoice({ WARRANT_KEYSTORE: "vault" }), /^Error: WARRANT_KEYSTORE must be one of auto, dpapi, keychain, secret-service, passphrase, off \(got "vault"\)$/);
  assert.throws(() => openVault(fresh(), ctx("win32", { WARRANT_KEYSTORE: "keychain" })), /^Error: WARRANT_KEYSTORE=keychain: the macOS keychain is not available on this computer$/);
  assert.throws(() => openVault(fresh(), ctx("linux", { WARRANT_KEYSTORE: "passphrase" })), PassphraseNeeded);
  assert.equal(keystoreChoice({}), "auto");
  assert.equal(keystoreChoice({ WARRANT_KEYSTORE: " Off " }), "off");
});

test("WARRANT_KEYSTORE=off: clear JSON (mode 600), no keystore.json, nothing said", async () => {
  const home = fresh();
  const v = openVault(home, { env: { WARRANT_KEYSTORE: "off" }, platform: "win32", protector: () => assert.fail("no backend is asked") });
  useVault(v);
  assert.deepEqual(v.notes, []);
  await initIdentity(home, { fund });
  assert.ok("stellarSecret" in (JSON.parse(onDisk(join(home, "identity.json"))) as object));
  assert.equal(existsSync(join(home, "keystore.json")), false);
});

// -------------------------------------------------------------- fallback

test("fallback: no system keystore answers and no terminal: stop before writing anything, saying how to choose (pt and en)", () => {
  const { fakes, ctx } = system();
  fakes["secret-service"].refuse = "Object does not exist at path /org/freedesktop/secrets/collection/login";
  const home = fresh();
  let err: Error | undefined;
  try {
    openVault(home, ctx("linux"));
  } catch (e) {
    err = e as Error;
  }
  assert.ok(err instanceof PassphraseNeeded && err.purpose === "create");
  assert.match(err.message, /^no system keystore answers on this computer \(secret-service: Object does not exist at path \/org\/freedesktop\/secrets\/collection\/login\), and there is no terminal to type a passphrase: stopping, so that the guardian's secret is not written in clear text\. /);
  for (const s of ["WARRANT_PASSPHRASE_FILE", "WARRANT_KEYSTORE=off", "packages/guardian/README.md"]) assert.ok(err.message.includes(s), s);
  const pt = errorText("pt", err.message);
  assert.match(pt, /^nenhum cofre de segredos do sistema respondeu neste computador \(secret-service: Object does not exist/);
  for (const s of ["texto claro", "WARRANT_PASSPHRASE_FILE", "WARRANT_KEYSTORE=off", "terminal"]) assert.ok(pt.includes(s), s);
  assert.equal(existsSync(home), false, "nothing written");
  // A server with no session bus: secret-tool is not even tried.
  fakes["secret-service"].up = false;
  assert.throws(() => openVault(home, ctx("linux")), /\(secret-service: not available on this computer\)/);
});

test("fallback: with a passphrase typed at the terminal the portable passphrase backend is used", async () => {
  const { fakes, ctx } = system();
  fakes["secret-service"].up = false;
  const home = fresh();
  const v = openVault(home, ctx("linux", {}, { typed: PASS }));
  assert.equal(v.backend, "passphrase");
  useVault(v);
  const r = await initIdentity(home, { fund });
  const ks = JSON.parse(onDisk(join(home, "keystore.json"))) as { backend: string; record: { wrapped: string } };
  assert.equal(ks.backend, "passphrase");
  assert.equal((JSON.parse(ks.record.wrapped) as { kdf: { name: string } }).kdf.name, "scrypt");
  closeVaults();
  assert.throws(() => openVault(home, ctx("linux")), (e: Error) => e instanceof PassphraseNeeded && e.purpose === "open" && /keystore\.json is encrypted with a passphrase: set WARRANT_PASSPHRASE_FILE/.test(e.message));
  useVault(openVault(home, ctx("linux", { WARRANT_PASSPHRASE: PASS })));
  assert.equal(loadIdentity(home)!.address, r.identity.address);
  closeVaults();
  assert.throws(() => openVault(home, ctx("linux", {}, { typed: "wrong passphrase 123" })), /keystore\.json does not open with this passphrase/);
});

// ------------------------------------------------------------- migration

test("migration: a folder in clear text is sealed on the next run, file by file, and no clear copy is left", async () => {
  const { home, address, secret } = await clearHome();
  const { ctx } = system();
  const v = openVault(home, ctx("win32"));
  assert.deepEqual(v.notes, [{ kind: "migrated", backend: "dpapi", files: 3 }]);
  for (const f of ["identity.json", join("instances", "CXYZ", "share.json"), join("instances", "CXYZ", "told.json")]) {
    assert.equal(sealedBy(join(home, f)), "keystore", f);
  }
  const everything = [join(home, "identity.json"), join(home, "instances", "CXYZ", "share.json")].map(onDisk).join("");
  assert.ok(!everything.includes(secret) && !everything.includes("stellarSecret") && !everything.includes('"share"'), "no secret in clear");
  assert.deepEqual(readdirSync(home).sort(), ["card.txt", "identity.json", "instances", "keystore.json"]);
  assert.deepEqual(readdirSync(join(home, "instances", "CXYZ")).sort(), ["share.json", "told.json"]);
  useVault(v);
  assert.equal(loadIdentity(home)!.address, address);
  assert.equal(loadShare(home, "CXYZ")!.share, 123456789n);
  assert.deepEqual(loadTold(home, "CXYZ"), { groupKey: "ab", trails: [1] });
  closeVaults();
  assert.deepEqual(openVault(home, ctx("win32")).notes, [], "said once");
});

test("an encrypted folder refuses a secret file in clear text: it is not used and not re-encrypted (audit G3)", async () => {
  const { ctx } = system();
  const home = fresh();
  useVault(openVault(home, ctx("darwin")));
  await initIdentity(home, { fund });
  const late = join(home, "instances", "CABC", "share.json");
  writeSecretJson(late, { contract: "CABC", epoch: 1, index: 1, share: "00".repeat(32), savedAt: "x" });
  const planted = JSON.stringify({ contract: "CABC", epoch: 1, index: 1, share: "11".repeat(32), savedAt: "x" });
  writeFileSync(late, planted);
  let message = "";
  assert.throws(
    () => readSecretJson(late),
    (err: Error) => {
      message = err.message;
      return /share\.json is in clear text, but .+ is encrypted \(keystore\.json\): this program never writes a secret file there in clear text/.test(err.message);
    },
  );
  assert.equal(onDisk(late), planted, "left as it was: not re-encrypted, so the trace stays");
  assert.match(message, /Move it out of .+ and run the command again; if it held your share or identity, restore your backup/);
  assert.match(errorText("pt", message), /está em texto claro, mas .+ está cifrada \(keystore\.json\).+Ele não foi usado nem cifrado de novo/);
  // Opening the folder again (the next command) stops too, before writing anything.
  closeVaults();
  assert.throws(() => openVault(home, ctx("darwin")), /is in clear text/);
  assert.equal(onDisk(late), planted);
});

test("the audit's proof: clear proof-of-possession nonces planted in an encrypted folder are never used (audit G3)", () => {
  const { ctx } = system();
  const home = fresh();
  useVault(openVault(home, ctx("win32")));
  const contract = "CAX5XZXMSXRMJ4DKCVSDPFUQ246WFS2UZKYGKOWTOBGVAYSZGMUHMX7Y";
  saveShare(home, contract, { epoch: 1, index: 1, share: 987654321n });
  const p = join(home, "instances", contract, "pop-epoch1.json");
  const planted = JSON.stringify({ contract, epoch: 1, session: 0, index: 1, d: "01".repeat(32), e: "02".repeat(32) });
  writeFileSync(p, planted);
  assert.throws(() => popNoncesFor(home, contract, 1, 0, 1, 987654321n), /pop-epoch1\.json is in clear text/);
  assert.equal(onDisk(p), planted, "the planted nonces were not adopted, nor sealed over");
  closeVaults();
  assert.throws(() => openVault(home, ctx("win32")), /pop-epoch1\.json is in clear text/);
});

test("migration: files sealed with a passphrase by the previous version open with that passphrase and move to the envelope", () => {
  const home = fresh();
  const legacy = sealText(JSON.stringify({ version: 1, label: "", stellarSecret: "SBX", x25519Secret: "00".repeat(32), createdAt: "x" }), PASS, FAST);
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, "identity.json"), legacy);
  const { ctx } = system();
  assert.throws(() => openVault(home, ctx("win32")), PassphraseNeeded, "the folder says passphrase: the system keystore is not picked over it");
  const v = openVault(home, ctx("win32", { WARRANT_PASSPHRASE: PASS }));
  assert.equal(v.backend, "passphrase");
  assert.deepEqual(v.notes, [{ kind: "migrated", backend: "passphrase", files: 1 }]);
  assert.equal(sealedBy(join(home, "identity.json")), "keystore");
});

// ------------------------------------------------------ another account

test("another account or computer: a clear error (pt and en) that says the secret is bound there and points to the backup", async () => {
  const { fakes, ctx } = system();
  const home = fresh();
  useVault(openVault(home, ctx("win32")));
  await initIdentity(home, { fund });
  closeVaults();
  fakes.dpapi.foreign = true;
  let err: Error | undefined;
  try {
    openVault(home, ctx("win32"));
  } catch (e) {
    err = e as Error;
  }
  assert.ok(err);
  assert.equal(
    err.message,
    `the secret in ${home} is protected by the system keystore (dpapi) of another system account or another computer: only the account and the computer that created it open it, and copying the folder does not carry that protection. Run the command in that account on that computer, or restore your backup here with npm run guardian -- restore <file> (see packages/guardian/README.md). With 2 of 3 guardians the key still works.`,
  );
  const pt = errorText("pt", err.message);
  assert.equal(
    pt,
    `o segredo em ${home} está protegido pelo cofre do sistema (dpapi) de outra conta do sistema ou de outro computador: só a conta e o computador que o criaram conseguem abrir, e copiar a pasta não leva essa proteção junto. Rode o comando naquela conta e naquele computador, ou restaure aqui a sua cópia de segurança com npm run guardian -- restore <arquivo> (veja packages/guardian/README.md). Com 2 de 3 guardiões a chave continua funcionando.`,
  );
});

test("a system keystore that does not answer for an existing folder: a clear error, and nothing is rewritten", async () => {
  const { fakes, ctx } = system();
  const home = fresh();
  useVault(openVault(home, ctx("darwin")));
  await initIdentity(home, { fund });
  closeVaults();
  const before = onDisk(join(home, "keystore.json"));
  fakes.keychain.unprotect = () => {
    throw new KeystoreUnavailableError("keychain: User interaction is not allowed.");
  };
  assert.throws(() => openVault(home, ctx("darwin")), /^Error: the system keystore \(keychain\) did not answer \(keychain: User interaction is not allowed\.\)\. The secret in .+ needs it: run the command again in your own desktop session, with it unlocked, or restore your backup$/);
  assert.equal(onDisk(join(home, "keystore.json")), before);
});

// ----------------------------------------------------- change of backend

test("switch: a passphrase given later moves the data key from the system keystore to the passphrase (the files stay as they are)", async () => {
  const { fakes, ctx } = system();
  const home = fresh();
  useVault(openVault(home, ctx("win32")));
  const r = await initIdentity(home, { fund });
  const idBefore = onDisk(join(home, "identity.json"));
  closeVaults();
  const v = openVault(home, ctx("win32", { WARRANT_PASSPHRASE: PASS }));
  assert.equal(v.backend, "passphrase");
  assert.deepEqual(v.notes, [{ kind: "switched", backend: "passphrase", from: "dpapi", files: 0 }]);
  assert.equal(onDisk(join(home, "identity.json")), idBefore, "the data key is the same: no file is rewritten");
  assert.equal(fakes.dpapi.forgotten.length, 1);
  closeVaults();
  assert.equal(openVault(home, ctx("win32", { WARRANT_PASSPHRASE: PASS })).backend, "passphrase", "stays");
  closeVaults();
  const back = openVault(home, ctx("win32", { WARRANT_KEYSTORE: "dpapi", WARRANT_PASSPHRASE: PASS }));
  assert.equal(back.backend, "dpapi");
  useVault(back);
  assert.equal(loadIdentity(home)!.address, r.identity.address);
});

test("WARRANT_KEYSTORE=off on an encrypted folder is refused (never a silent downgrade to clear text)", async () => {
  const { ctx } = system();
  const home = fresh();
  useVault(openVault(home, ctx("win32")));
  await initIdentity(home, { fund });
  closeVaults();
  assert.throws(() => openVault(home, ctx("win32", { WARRANT_KEYSTORE: "off" })), /^Error: .+ is encrypted \(dpapi\); WARRANT_KEYSTORE=off only applies to a folder in clear text\. To keep the files in clear text, make a backup and restore it into a new folder with WARRANT_KEYSTORE=off$/);
});

test("a sealed file whose data key keystore.json does not hold stops with a clear error", async () => {
  const { ctx } = system();
  const home = fresh();
  useVault(openVault(home, ctx("win32")));
  await initIdentity(home, { fund });
  closeVaults();
  rmSync(join(home, "keystore.json"));
  assert.throws(() => openVault(home, ctx("win32")), /identity\.json is encrypted with a data key that .+keystore\.json does not hold \(keystore\.json missing or replaced\): restore your backup$/);
  assert.equal(existsSync(join(home, "keystore.json")), false, "no new key is made over files it could not open");
});

// ------------------------------------------------------------- the rest

test("homeOf: the folder of a secret file, for files at the top and under instances/<contract>/", () => {
  assert.equal(homeOf(join("/h", ".warrant", "identity.json")), join("/h", ".warrant"));
  assert.equal(homeOf(join("/h", ".warrant", "instances", "CABC", "share.json")), join("/h", ".warrant"));
  assert.equal(homeOf(join("/h", ".warrant", "instances", "CABC", "dkg-epoch2.json")), join("/h", ".warrant"));
});

test("labels: one line per backend in each language", () => {
  assert.match(keystoreLabel("dpapi", "pt"), /DPAPI do Windows/);
  assert.match(keystoreLabel("keychain", "en"), /macOS keychain/);
  assert.match(keystoreLabel("secret-service", "pt"), /Secret Service/);
  assert.match(keystoreLabel("passphrase", "pt"), /senha/);
  assert.match(keystoreLabel(null, "en"), /clear text \(WARRANT_KEYSTORE=off\)/);
});

test("the demos and the test runs keep their throwaway guardian folders out of the keystore (WARRANT_KEYSTORE=off)", () => {
  const root = join(import.meta.dirname, "../../..");
  assert.match(readFileSync(join(root, "packages/tools/src/demo/main.ts"), "utf8"), /WARRANT_HOME: this\.home\.guardian\(i\),[^\n]*WARRANT_KEYSTORE: "off"/);
  assert.match(readFileSync(join(root, "examples/pop/demo-pop.ts"), "utf8"), /process\.env\.WARRANT_KEYSTORE = "off";/);
  const scripts = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;
  for (const s of ["test", "test:e2e"]) assert.match(scripts[s]!, /--import \.\/test\/setup\/keystore-off\.ts --test/, s);
  assert.match(readFileSync(join(root, "test/setup/keystore-off.ts"), "utf8"), /process\.env\.WARRANT_KEYSTORE \?\?= "off";/);
});
