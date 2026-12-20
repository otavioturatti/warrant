import assert from "node:assert/strict";
import { test } from "node:test";

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { orderTextOption, parseCommandLine } from "../../cli/src/args.js";
import { parseArgs } from "../src/args.js";
import { confirmLine } from "../src/decide.js";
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

test("authority: --legal-file and --order-file read the order text from a file, so it stays out of the shell history and the process list", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "warrant-order-file-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "order.txt");
  writeFileSync(file, "Example Court, testnet fiction: order 2026-12-22/9\nsecond line\r\n");
  assert.equal(orderTextOption(parseCommandLine(["open", "--legal-file", file]), "legal"), "Example Court, testnet fiction: order 2026-12-22/9\nsecond line", "the text of the file, without its final line break");
  assert.equal(orderTextOption(parseCommandLine(["extend", "1", "--order-file", file]), "order"), "Example Court, testnet fiction: order 2026-12-22/9\nsecond line");
  assert.equal(orderTextOption(parseCommandLine(["open", "--legal", "demo text"]), "legal"), "demo text", "--legal stays for the demos");
  assert.throws(() => orderTextOption(parseCommandLine(["open", "--legal", "a", "--legal-file", file]), "legal"), /either --legal or --legal-file/);
  assert.throws(() => orderTextOption(parseCommandLine(["open"]), "legal"), /--legal-file/);
  writeFileSync(file, "\n");
  assert.throws(() => orderTextOption(parseCommandLine(["open", "--legal-file", file]), "legal"), /empty/);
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

test("yes/no without a terminal: the answer is no, said in the language of the run", async () => {
  const { noTerminalLine } = await import("../src/ui.js");
  assert.equal(noTerminalLine("Aprovar esta ordem? (s/n)", "pt"), "Aprovar esta ordem? (s/n) (sem terminal: respondo n)");
  assert.equal(noTerminalLine("Approve this warrant? (y/n)", "en"), "Approve this warrant? (y/n) (no terminal: answering n)");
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

test("messages: the line the assistant guide says to run without a terminal is the same command in English and in Portuguese, with --confirm and the code (audit G7)", () => {
  for (const command of ["approve", "extend", "reshare"] as const) {
    for (const lang of ["en", "pt"] as const) {
      const line = confirmLine(command, 7, "ab12cd34", lang);
      assert.ok(line.includes(`npm run guardian -- ${command} 7 --confirm ab12cd34 `), `${lang} ${command}: ${line}`);
    }
  }
  assert.match(confirmLine("approve", 7, "ab12cd34", "en"), /^To approve this warrant after reading this screen, run: npm run guardian -- approve 7 --confirm ab12cd34 /);
  assert.match(confirmLine("approve", 7, "ab12cd34", "pt"), /^Para aprovar esta ordem depois de ler esta tela, rode: npm run guardian -- approve 7 --confirm ab12cd34 /);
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

test("messages: in Portuguese the English phrases the assistant guide quotes stay, next to the Portuguese ones", () => {
  const link = "https://stellar.expert/explorer/testnet/tx/ab";
  const waiting = render("pt", { kind: "dkg-waiting", step: "round2" });
  assert.match(waiting, /^aguardando os outros guardiões/);
  assert.match(waiting, /waiting for other guardians/);
  const done = render("pt", { kind: "dkg-done", key: "11".repeat(64), link });
  assert.match(done, /^chave do grupo criada/);
  assert.match(done, /group key created/);
  const delivered = render("pt", { kind: "delivered", id: 1, link });
  assert.match(delivered, /^entrega gravada/);
  assert.match(delivered, /delivery recorded/);
  const trail = render("pt", { kind: "trail-published", id: 1, link });
  assert.match(trail, /^trilha publicada/);
  assert.match(trail, /trail published/);
  // English runs stay in English only.
  for (const ev of [{ kind: "dkg-waiting" as const, step: "round2" as const }, { kind: "dkg-done" as const, key: "11".repeat(64), link }, { kind: "delivered" as const, id: 1, link }]) {
    assert.doesNotMatch(render("en", ev), /aguardando|chave|entrega|ordem/);
  }
});

test("messages: the interactive questions exist in English too", () => {
  assert.equal(render("en", { kind: "ask-approve", id: 1 }), "Approve this warrant? (y/n)");
  assert.equal(render("en", { kind: "ask-extend", id: 1 }), "Approve this extension? (y/n)");
  assert.equal(render("en", { kind: "ask-reshare-deal", id: 1 }), "Agree with this redistribution and deal your share now? (y/n)");
  assert.equal(render("pt", { kind: "ask-reshare-deal", id: 1 }), "Concordar com esta troca e redistribuir a sua parte agora? (s/n)");
});

test("messages: nobody's name; the operator's contact comes from the instance file", () => {
  assert.equal(render("pt", { kind: "nothing-to-do" }), "Nada pendente agora. Rode o mesmo comando quando o operador avisar.");
  assert.equal(render("pt", { kind: "nothing-to-do" }, "Ana"), "Nada pendente agora. Rode o mesmo comando quando o operador (Ana) avisar.");
  assert.equal(render("en", { kind: "nothing-to-do" }), "nothing to do now. Run the same command when the operator says so.");
});

test("guardian: the seconds between two looks at the chain can be shortened by WARRANT_POLL_SECONDS (the demo uses it)", async () => {
  const { pollSeconds } = await import("../src/guardian.js");
  assert.equal(pollSeconds({}), 10);
  assert.equal(pollSeconds({ WARRANT_POLL_SECONDS: "2" }), 2);
  for (const bad of ["0", "-1", "abc", "1.5", "601"]) assert.equal(pollSeconds({ WARRANT_POLL_SECONDS: bad }), 10, bad);
});
