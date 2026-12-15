import assert from "node:assert/strict";
import { test } from "node:test";

import { parseArgs } from "../src/args.js";
import { parseDuration } from "../src/duration.js";
import { render } from "../src/messages.js";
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
  assert.deepEqual(parseArgs(["--help"]), { command: "help" });
  assert.deepEqual(parseArgs(["help"]), { command: "help" });
  assert.deepEqual(parseArgs(["-h"]), { command: "help" });
});

test("args: mistakes are reported, not guessed", () => {
  assert.throws(() => parseArgs(["review"]), /warrant id/);
  assert.throws(() => parseArgs(["approve", "x"]), /warrant id/);
  assert.throws(() => parseArgs(["approve", "0"]), /warrant id/);
  assert.throws(() => parseArgs(["fly"]), /unknown command/);
  assert.throws(() => parseArgs(["next", "--wait"]), /--wait/);
  assert.throws(() => parseArgs(["status", "--bogus"]), /unknown option/);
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
