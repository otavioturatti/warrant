/**
 * The system keystore backends with the process runner injected: the exact
 * program, arguments and standard input each one uses, how each answer is
 * read, and that no secret ever goes in a program's arguments.
 */

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";

import { DPAPI_ENTROPY, dpapiProtector, dpapiScript, powershellPath } from "../src/keystore/dpapi.js";
import { KEYCHAIN_SERVICE, keychainAddCommand, keychainProtector } from "../src/keystore/keychain.js";
import { passphraseProtector } from "../src/keystore/passphrase.js";
import { ForeignKeyError, KeystoreUnavailableError } from "../src/keystore/protector.js";
import type { ProcessRunner, RunResult } from "../src/keystore/run.js";
import { findSecretTool, SECRET_SERVICE_LABEL, secretServiceProtector } from "../src/keystore/secret-service.js";

interface Call {
  command: string;
  args: string[];
  input: string;
}

/** A runner that records every call and answers with `answer`. */
function recorder(answer: (c: Call, n: number) => RunResult) {
  const calls: Call[] = [];
  const run: ProcessRunner = (command, args, opts = {}) => {
    const c = { command, args: [...args], input: opts.input ?? "" };
    calls.push(c);
    return answer(c, calls.length);
  };
  return { run, calls };
}

const ok = (stdout = ""): RunResult => ({ status: 0, stdout, stderr: "" });
const fail = (status: number, stderr = ""): RunResult => ({ status, stdout: "", stderr });
const enoent = (): RunResult => ({ status: null, stdout: "", stderr: "", error: Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" }) });

const KEY = randomBytes(32);
const KEY_ID = "0123456789abcdef0123456789abcdef";
const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64");

// ------------------------------------------------------------------ DPAPI

const WIN_ENV = { SystemRoot: "C:\\Windows" };

test("dpapi: Windows PowerShell 5.1 by its full path, the script in -Command, the bytes in base64 on standard input", () => {
  assert.equal(powershellPath(WIN_ENV), "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
  assert.equal(powershellPath({ windir: "D:\\Win" }), "D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
  const { run, calls } = recorder(() => ok("QkxPQg==\r\n"));
  const p = dpapiProtector({ run, env: WIN_ENV, platform: "win32", exists: () => true });
  assert.equal(p.name, "dpapi");
  assert.equal(p.available(), true);
  const record = p.protect(KEY, KEY_ID);
  assert.deepEqual(record, { blob: "QkxPQg==", scope: "CurrentUser" });
  assert.equal(calls.length, 1);
  const c = calls[0]!;
  assert.equal(c.command, "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
  assert.deepEqual(c.args, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", dpapiScript("Protect")]);
  assert.equal(c.input, `${b64(DPAPI_ENTROPY)}\n${KEY.toString("base64")}\n`);
  const script = dpapiScript("Protect");
  for (const s of ["Add-Type -AssemblyName System.Security", "[System.Security.Cryptography.ProtectedData]::Protect(", "[System.Security.Cryptography.DataProtectionScope]::CurrentUser", "[Console]::In.ReadToEnd()"]) assert.ok(script.includes(s), s);
  assert.ok(dpapiScript("Unprotect").includes("[System.Security.Cryptography.ProtectedData]::Unprotect("));
  for (const bad of ["pwsh", "ExecutionPolicy", "EncodedCommand", '"', "LocalMachine"]) assert.ok(!script.includes(bad), bad);
});

test("dpapi: unprotect sends the fixed entropy and the blob, and reads the key back", () => {
  const { run, calls } = recorder(() => ok(KEY.toString("base64")));
  const p = dpapiProtector({ run, env: WIN_ENV, platform: "win32", exists: () => true });
  assert.deepEqual(p.unprotect({ blob: "QkxPQg==", scope: "CurrentUser" }, KEY_ID), KEY);
  assert.deepEqual(calls[0]!.args.slice(-1), [dpapiScript("Unprotect")]);
  assert.equal(calls[0]!.input, `${b64(DPAPI_ENTROPY)}\nQkxPQg==\n`);
});

test("dpapi: another account, another computer or a changed blob is a ForeignKeyError; no DPAPI is unavailable", () => {
  const foreign = dpapiProtector({ run: () => fail(3, "warrant-dpapi-failed: Key not valid for use in specified state."), env: WIN_ENV, platform: "win32", exists: () => true });
  assert.throws(() => foreign.unprotect({ blob: "QkxPQg==" }, KEY_ID), ForeignKeyError);
  assert.throws(() => foreign.protect(KEY, KEY_ID), KeystoreUnavailableError);
  const noType = dpapiProtector({ run: () => fail(4, "warrant-dpapi-unavailable: Cannot add type"), env: WIN_ENV, platform: "win32", exists: () => true });
  assert.throws(() => noType.unprotect({ blob: "QkxPQg==" }, KEY_ID), KeystoreUnavailableError);
  const missing = dpapiProtector({ run: enoent, env: WIN_ENV, platform: "win32", exists: () => true });
  assert.throws(() => missing.protect(KEY, KEY_ID), /DPAPI.*not installed/);
  const short = dpapiProtector({ run: () => ok(b64("short")), env: WIN_ENV, platform: "win32", exists: () => true });
  assert.throws(() => short.unprotect({ blob: "QkxPQg==" }, KEY_ID), /not 32/);
  assert.throws(() => short.unprotect({}, KEY_ID), ForeignKeyError);
  assert.equal(dpapiProtector({ platform: "linux", exists: () => true }).available(), false);
  assert.equal(dpapiProtector({ platform: "win32", env: WIN_ENV, exists: () => false }).available(), false);
});

// --------------------------------------------------------------- keychain

test("keychain: security -i with the add command on standard input, then a read back to confirm", () => {
  const hex = KEY.toString("hex");
  const { run, calls } = recorder((c) => (c.args[0] === "-i" ? ok("security> ") : ok(`${hex}\n`)));
  const p = keychainProtector({ run, platform: "darwin", exists: () => true });
  assert.equal(p.name, "keychain");
  assert.equal(p.available(), true);
  assert.deepEqual(p.protect(KEY, KEY_ID), { service: KEYCHAIN_SERVICE });
  assert.equal(calls.length, 2);
  assert.equal(calls[0]!.command, "/usr/bin/security");
  assert.deepEqual(calls[0]!.args, ["-i"]);
  assert.equal(calls[0]!.input, `add-generic-password -U -a ${KEY_ID} -s ${KEYCHAIN_SERVICE} -w ${hex}\n`);
  assert.equal(calls[0]!.input, keychainAddCommand(KEY_ID, hex));
  assert.deepEqual(calls[1]!.args, ["find-generic-password", "-a", KEY_ID, "-s", KEYCHAIN_SERVICE, "-w"]);
  assert.equal(calls[1]!.input, "");
  assert.equal(KEYCHAIN_SERVICE, "warrant-guardian");
});

test("keychain: an explicit keychain file (the tests' throwaway keychain) goes last, quoted in the interactive command", () => {
  const hex = KEY.toString("hex");
  assert.equal(keychainAddCommand(KEY_ID, hex, "/tmp/w.keychain"), `add-generic-password -U -a ${KEY_ID} -s ${KEYCHAIN_SERVICE} -w ${hex} "/tmp/w.keychain"\n`);
  assert.throws(() => keychainAddCommand(KEY_ID, hex, '/tmp/a"b'), /keychain path/);
  const { run, calls } = recorder((c) => (c.args[0] === "-i" ? ok() : ok(hex)));
  keychainProtector({ run, platform: "darwin", exists: () => true, keychain: "/tmp/w.keychain" }).protect(KEY, KEY_ID);
  assert.deepEqual(calls[1]!.args.slice(-1), ["/tmp/w.keychain"]);
});

test("keychain: unprotect reads the item; not found (44) is foreign, anything else unavailable; forget deletes it", () => {
  const hex = KEY.toString("hex");
  const { run, calls } = recorder((c) => (c.args[0] === "find-generic-password" ? ok(`${hex}\n`) : ok()));
  const p = keychainProtector({ run, platform: "darwin", exists: () => true });
  assert.deepEqual(p.unprotect({ service: KEYCHAIN_SERVICE }, KEY_ID), KEY);
  p.forget({ service: KEYCHAIN_SERVICE }, KEY_ID);
  assert.deepEqual(calls[1]!.args, ["delete-generic-password", "-a", KEY_ID, "-s", KEYCHAIN_SERVICE]);
  const notFound = keychainProtector({ run: () => fail(44, "security: SecKeychainSearchCopyNext: The specified item could not be found in the keychain."), platform: "darwin", exists: () => true });
  assert.throws(() => notFound.unprotect({ service: KEYCHAIN_SERVICE }, KEY_ID), ForeignKeyError);
  const locked = keychainProtector({ run: () => fail(36, "security: User interaction is not allowed."), platform: "darwin", exists: () => true });
  assert.throws(() => locked.unprotect({ service: KEYCHAIN_SERVICE }, KEY_ID), (e: Error) => e instanceof KeystoreUnavailableError && /User interaction is not allowed/.test(e.message));
  const lost = keychainProtector({ run: (cmd, args) => (args[0] === "-i" ? ok() : fail(44)), platform: "darwin", exists: () => true });
  assert.throws(() => lost.protect(KEY, KEY_ID), (e: Error) => e instanceof KeystoreUnavailableError && /did not keep the key/.test(e.message));
  assert.equal(keychainProtector({ platform: "linux", exists: () => true }).available(), false);
});

// --------------------------------------------------------- Secret Service

const LINUX_ENV = { DBUS_SESSION_BUS_ADDRESS: "unix:path=/run/user/1000/bus", PATH: "/usr/bin" };

test("secret-service: secret-tool store with the key on standard input, then lookup to confirm", () => {
  const hex = KEY.toString("hex");
  const { run, calls } = recorder((c) => (c.args[0] === "lookup" ? ok(hex) : ok()));
  const p = secretServiceProtector({ run, platform: "linux", env: LINUX_ENV, tool: "/usr/bin/secret-tool", exists: () => true });
  assert.equal(p.name, "secret-service");
  assert.equal(p.available(), true);
  assert.deepEqual(p.protect(KEY, KEY_ID), { service: "warrant-guardian" });
  assert.equal(calls[0]!.command, "/usr/bin/secret-tool");
  assert.deepEqual(calls[0]!.args, ["store", `--label=${SECRET_SERVICE_LABEL}`, "service", "warrant-guardian", "key", KEY_ID]);
  assert.equal(calls[0]!.input, hex);
  assert.deepEqual(calls[1]!.args, ["lookup", "service", "warrant-guardian", "key", KEY_ID]);
});

test("secret-service: lookup reads the key; not found is foreign, no service is unavailable; clear forgets it", () => {
  const hex = KEY.toString("hex");
  const { run, calls } = recorder((c) => (c.args[0] === "lookup" ? ok(`${hex}\n`) : ok()));
  const p = secretServiceProtector({ run, platform: "linux", env: LINUX_ENV, tool: "/usr/bin/secret-tool", exists: () => true });
  assert.deepEqual(p.unprotect({ service: "warrant-guardian" }, KEY_ID), KEY);
  p.forget({ service: "warrant-guardian" }, KEY_ID);
  assert.deepEqual(calls[1]!.args, ["clear", "service", "warrant-guardian", "key", KEY_ID]);
  const notFound = secretServiceProtector({ run: () => fail(1, ""), platform: "linux", env: LINUX_ENV, tool: "/usr/bin/secret-tool", exists: () => true });
  assert.throws(() => notFound.unprotect({}, KEY_ID), ForeignKeyError);
  const noBus = secretServiceProtector({ run: () => fail(1, "secret-tool: Cannot autolaunch D-Bus without X11 $DISPLAY"), platform: "linux", env: LINUX_ENV, tool: "/usr/bin/secret-tool", exists: () => true });
  assert.throws(() => noBus.unprotect({}, KEY_ID), (e: Error) => e instanceof KeystoreUnavailableError && /autolaunch/.test(e.message));
  const noCollection = secretServiceProtector({ run: () => fail(1, "secret-tool: Object does not exist at path “/org/freedesktop/secrets/collection/login”"), platform: "linux", env: LINUX_ENV, tool: "/usr/bin/secret-tool", exists: () => true });
  assert.throws(() => noCollection.protect(KEY, KEY_ID), KeystoreUnavailableError);
});

test("secret-service: available only on a system with secret-tool in a system folder and a session bus", () => {
  const exists = (p: string) => p === "/usr/bin/secret-tool" || p === "/run/user/1000/bus";
  assert.equal(secretServiceProtector({ platform: "linux", env: { PATH: "/usr/bin", DBUS_SESSION_BUS_ADDRESS: "x" }, exists }).available(), true);
  assert.equal(secretServiceProtector({ platform: "linux", env: { PATH: "/usr/bin", XDG_RUNTIME_DIR: "/run/user/1000" }, exists }).available(), true);
  assert.equal(secretServiceProtector({ platform: "linux", env: { PATH: "/usr/bin" }, exists }).available(), false, "no session bus (a server over ssh without a user session)");
  const elsewhere = (p: string) => p === "/opt/bin/secret-tool";
  assert.equal(secretServiceProtector({ platform: "linux", env: { PATH: "/opt/bin", DBUS_SESSION_BUS_ADDRESS: "x" }, exists: elsewhere }).available(), false, "no secret-tool in a system folder");
  assert.equal(secretServiceProtector({ platform: "win32", env: { PATH: "/usr/bin", DBUS_SESSION_BUS_ADDRESS: "x" }, exists }).available(), false);
  assert.equal(secretServiceProtector({ platform: "darwin", env: { PATH: "/usr/bin", DBUS_SESSION_BUS_ADDRESS: "x" }, exists }).available(), false);
});

test("secret-service: only a secret-tool from a system folder gets the key, whatever the PATH says (audit G10)", () => {
  // npm run puts node_modules/.bin first in the PATH; a relative entry is worse.
  const planted = ["/home/g/w11/node_modules/.bin/secret-tool", "bin/secret-tool", "./secret-tool"];
  const env = { PATH: "/home/g/w11/node_modules/.bin:bin:.:/usr/bin", DBUS_SESSION_BUS_ADDRESS: "x" };
  const calls: { command: string }[] = [];
  const run: ProcessRunner = (command, _args, o) => {
    calls.push({ command });
    return ok(o?.input ? "" : KEY.toString("hex"));
  };
  const both = (p: string) => p === "/usr/bin/secret-tool" || planted.includes(p);
  const p = secretServiceProtector({ run, platform: "linux", env, exists: both });
  assert.equal(p.available(), true);
  p.protect(KEY, KEY_ID);
  assert.deepEqual([...new Set(calls.map((c) => c.command))], ["/usr/bin/secret-tool"]);
  const onlyPlanted = (p: string) => planted.includes(p);
  assert.equal(secretServiceProtector({ run, platform: "linux", env, exists: onlyPlanted }).available(), false, "a secret-tool found only outside the system folders is not used");
  assert.equal(findSecretTool(onlyPlanted), null);
  assert.equal(findSecretTool((p) => p === "/run/current-system/sw/bin/secret-tool"), "/run/current-system/sw/bin/secret-tool", "NixOS keeps it there");
});

// ------------------------------------------------------------- passphrase

const FAST = { N: 1024, r: 8, p: 1 };

test("passphrase: the data key wrapped with scrypt and ChaCha20-Poly1305; a wrong passphrase does not open it", () => {
  const p = passphraseProtector({ passphrase: () => "correct horse battery staple", name: "/h/keystore.json", params: FAST });
  assert.equal(p.name, "passphrase");
  assert.equal(p.available(), true);
  const record = p.protect(KEY, KEY_ID);
  assert.ok(record.wrapped && !record.wrapped.includes(KEY.toString("hex")) && !record.wrapped.includes(KEY.toString("base64")));
  assert.deepEqual(p.unprotect(record, KEY_ID), KEY);
  const wrong = passphraseProtector({ passphrase: () => "another passphrase here", name: "/h/keystore.json" });
  assert.throws(() => wrong.unprotect(record, KEY_ID), /^Error: \/h\/keystore\.json does not open with this passphrase \(a wrong passphrase, or the file was changed\)$/);
  assert.equal(passphraseProtector({ passphrase: () => null, name: "x" }).available(), false);
});

// ----------------------------------------------------- nothing in the arguments

test("no secret in any program argument: every backend, protect and unprotect, the key only on standard input or standard output", () => {
  const hex = KEY.toString("hex");
  const forms = [hex, KEY.toString("base64"), hex.toUpperCase(), hex.slice(0, 16), KEY.toString("base64").slice(0, 12)];
  const all: Call[] = [];
  const answer = (c: Call): RunResult => {
    all.push(c);
    if (c.command.endsWith("powershell.exe")) return ok(c.args.at(-1)!.includes("::Unprotect(") ? KEY.toString("base64") : "QkxPQg==");
    if (c.args[0] === "find-generic-password" || c.args[0] === "lookup") return ok(hex);
    return ok();
  };
  const run: ProcessRunner = (command, args, opts = {}) => answer({ command, args: [...args], input: opts.input ?? "" });
  const backends = [
    dpapiProtector({ run, env: WIN_ENV, platform: "win32", exists: () => true }),
    keychainProtector({ run, platform: "darwin", exists: () => true }),
    secretServiceProtector({ run, platform: "linux", env: LINUX_ENV, tool: "/usr/bin/secret-tool", exists: () => true }),
  ];
  for (const p of backends) {
    const rec = p.protect(KEY, KEY_ID);
    assert.deepEqual(p.unprotect(rec, KEY_ID), KEY, p.name);
    p.forget(rec, KEY_ID);
  }
  assert.ok(all.length >= 8);
  for (const c of all) {
    for (const a of [c.command, ...c.args]) for (const f of forms) assert.ok(!a.includes(f), `${c.command} ${c.args[0]}: a form of the key in the arguments`);
  }
  assert.ok(all.some((c) => c.input.includes(KEY.toString("base64")) || c.input.includes(hex)), "the key does travel, on standard input");
});
