import assert from "node:assert/strict";
import { test } from "node:test";

import { parseArgs } from "../src/args.js";
import { parseDuration } from "../src/duration.js";
import { onceEach, render, type GuardianEvent } from "../src/messages.js";
import { parseYesNo } from "../src/ui.js";

test("duration: 15m, 30s, 2h, 1d and bare seconds", () => {
  assert.equal(parseDuration("15m"), 900);
  assert.equal(parseDuration("30s"), 30);
  assert.equal(parseDuration("2h"), 7200);
  assert.equal(parseDuration("1d"), 86400);
  assert.equal(parseDuration("45"), 45);
  assert.equal(parseDuration("1h30m"), 5400);
  for (const bad of ["", "m", "-5m", "15x", "abc", "1.5h"]) assert.throws(() => parseDuration(bad), /duration/, bad);
});

test("args: no arguments is the interactive mode", () => {
  assert.deepEqual(parseArgs([]), { command: "interactive" });
});

test("args: the commands of the guides", () => {
  assert.deepEqual(parseArgs(["init", "--label", "Ana Souza"]), { command: "init", label: "Ana Souza" });
  assert.deepEqual(parseArgs(["init"]), { command: "init" });
  assert.deepEqual(parseArgs(["init", "--label=Bia"]), { command: "init", label: "Bia" });
  assert.deepEqual(parseArgs(["status"]), { command: "status" });
  assert.deepEqual(parseArgs(["next"]), { command: "next", wait: 0 });
  assert.deepEqual(parseArgs(["next", "--wait", "15m"]), { command: "next", wait: 900 });
  assert.deepEqual(parseArgs(["review", "3"]), { command: "review", id: 3 });
  assert.deepEqual(parseArgs(["approve", "3"]), { command: "approve", id: 3, wait: 900 });
  assert.deepEqual(parseArgs(["approve", "3", "--wait", "1m"]), { command: "approve", id: 3, wait: 60 });
  assert.deepEqual(parseArgs(["reject", "12"]), { command: "reject", id: 12 });
  assert.deepEqual(parseArgs(["extend", "4"]), { command: "extend", id: 4 });
  assert.deepEqual(parseArgs(["--help"]), { command: "help" });
  assert.deepEqual(parseArgs(["help"]), { command: "help" });
  assert.deepEqual(parseArgs(["-h"]), { command: "help" });
});

test("args: mistakes are reported, not guessed", () => {
  assert.throws(() => parseArgs(["review"]), /warrant id/);
  assert.throws(() => parseArgs(["approve", "x"]), /warrant id/);
  assert.throws(() => parseArgs(["approve", "0"]), /warrant id/);
  assert.throws(() => parseArgs(["fly"]), /unknown command/);
  assert.throws(() => parseArgs(["extend"]), /warrant id/);
  assert.throws(() => parseArgs(["extend", "2", "--wait", "1m"]), /unknown option/);
  assert.throws(() => parseArgs(["next", "--wait"]), /--wait/);
  assert.throws(() => parseArgs(["status", "--bogus"]), /unknown option/);
});

test("args: PowerShell drops the -- before the options, npm keeps them as npm_config_*", () => {
  // In PowerShell, npm runs through npm.ps1, which loses the -- of
  // `npm run guardian -- init --label "Ana Souza"`: the command gets
  // ["init", "Ana Souza"] and npm sets npm_config_label=true (seen with npm 11.6.1).
  assert.deepEqual(parseArgs(["init", "Ana Souza"], { npm_config_label: "true" }), { command: "init", label: "Ana Souza" });
  assert.deepEqual(parseArgs(["init", "Ana", "Souza"], { npm_config_label: "true" }), { command: "init", label: "Ana Souza" });
  assert.deepEqual(parseArgs(["next", "15m"], { npm_config_wait: "true" }), { command: "next", wait: 900 });
  assert.deepEqual(parseArgs(["approve", "3", "1m"], { npm_config_wait: "true" }), { command: "approve", id: 3, wait: 60 });
  // `--wait=1m` keeps its value in the environment.
  assert.deepEqual(parseArgs(["approve", "3"], { npm_config_wait: "1m" }), { command: "approve", id: 3, wait: 60 });
  assert.deepEqual(parseArgs(["init"], { npm_config_label: "Bia" }), { command: "init", label: "Bia" });
  // Options written after the -- win over the environment.
  assert.deepEqual(parseArgs(["next", "--wait", "2m"], { npm_config_wait: "true" }), { command: "next", wait: 120 });
  assert.throws(() => parseArgs(["next"], { npm_config_wait: "true" }), /--wait needs a value/);
});

test("args: a stray word is reported, not taken as a label or a wait", () => {
  assert.throws(() => parseArgs(["init", "Ana"], {}), /unexpected argument "Ana"/);
  assert.throws(() => parseArgs(["next", "15m"], {}), /unexpected argument "15m"/);
  assert.throws(() => parseArgs(["review", "3", "4"], {}), /unexpected argument "4"/);
  assert.throws(() => parseArgs(["status", "now"], {}), /unexpected argument "now"/);
});

test("messages: one run of the command never says the same thing twice", () => {
  const out: GuardianEvent[] = [];
  const emit = onceEach((e) => out.push(e));
  emit({ kind: "publish-later", id: 1, at: 1_800_000_000 });
  emit({ kind: "publish-later", id: 1, at: 1_800_000_000 });
  emit({ kind: "waiting-approval", id: 1 });
  emit({ kind: "waiting-approval", id: 1 });
  emit({ kind: "publish-later", id: 2, at: 1_800_000_000 });
  assert.deepEqual(
    out.map((e) => `${e.kind}:${"id" in e ? e.id : ""}`),
    ["publish-later:1", "waiting-approval:1", "publish-later:2"],
  );
});

test("yes/no: Portuguese and English answers", () => {
  for (const y of ["s", "S", "sim", "Sim", "y", "yes", " s "]) assert.equal(parseYesNo(y), true, y);
  for (const n of ["n", "N", "nao", "não", "Não", "no"]) assert.equal(parseYesNo(n), false, n);
  for (const u of ["", "talvez", "ok"]) assert.equal(parseYesNo(u), null, u);
});

test("messages: the exact phrases the guides promise, in English and in Portuguese", () => {
  const link = "https://stellar.expert/explorer/testnet/tx/ab";
  assert.match(render("en", { kind: "dkg-waiting", step: "round1" }), /waiting for other guardians/);
  assert.match(render("en", { kind: "dkg-done", key: "11".repeat(64), link }), /^group key created/);
  assert.match(render("en", { kind: "delivered", id: 1, link }), /^delivery recorded/);
  assert.match(render("en", { kind: "trail-published", id: 1, link }), /^trail published/);
  assert.match(render("pt", { kind: "dkg-waiting", step: "round1" }), /aguardando os outros guardiões/);
  assert.match(render("pt", { kind: "dkg-done", key: "11".repeat(64), link }), /^chave do grupo criada/);
  assert.match(render("pt", { kind: "delivered", id: 1, link }), /^entrega gravada/);
  assert.match(render("pt", { kind: "trail-published", id: 1, link }), /^trilha publicada/);
  assert.equal(render("pt", { kind: "ask-approve", id: 1 }), "Aprovar esta ordem? (s/n)");
  for (const lang of ["en", "pt"] as const) {
    for (const ev of [{ kind: "dkg-done" as const, key: "11".repeat(64), link }, { kind: "delivered" as const, id: 1, link }, { kind: "trail-published" as const, id: 1, link }]) {
      assert.ok(render(lang, ev).includes(link), `${lang} ${ev.kind} shows the link`);
    }
  }
});

test("messages: no dash characters in any rendered message", () => {
  const events = [
    { kind: "dkg-waiting" as const, step: "confirm" as const },
    { kind: "needs-decision" as const, id: 2 },
    { kind: "waiting-approval" as const, id: 2 },
    { kind: "publish-later" as const, id: 2, at: 1_800_000_000 },
  ];
  for (const lang of ["en", "pt"] as const) for (const ev of events) assert.doesNotMatch(render(lang, ev), /[\u2013\u2014]/);
});
