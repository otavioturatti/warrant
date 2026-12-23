/**
 * One language per run (src/lang.ts): --lang en|pt, else WARRANT_LANG, else
 * the language of the system (Portuguese when it is Portuguese, English
 * otherwise). The operator's contact comes from the instance file.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { contactFor, operatorContact, pickLang, systemLang } from "../src/lang.js";

test("system language: LC_ALL, LC_MESSAGES, LANG, then the locale of the machine; C and POSIX say nothing", () => {
  assert.equal(systemLang({}, "pt-BR"), "pt");
  assert.equal(systemLang({}, "pt-PT"), "pt");
  assert.equal(systemLang({}, "en-US"), "en");
  assert.equal(systemLang({}, "es-ES"), "en");
  assert.equal(systemLang({ LANG: "pt_BR.UTF-8" }, "en-US"), "pt");
  assert.equal(systemLang({ LANG: "en_US.UTF-8" }, "pt-BR"), "en");
  assert.equal(systemLang({ LANG: "C.UTF-8" }, "pt-BR"), "pt");
  assert.equal(systemLang({ LANG: "POSIX" }, "en-GB"), "en");
  assert.equal(systemLang({ LC_ALL: "en_US.UTF-8", LANG: "pt_BR.UTF-8" }, "pt-BR"), "en");
  assert.equal(systemLang({ LC_MESSAGES: "pt_BR", LANG: "en_US" }, "en-US"), "pt");
});

test("--lang wins over WARRANT_LANG, which wins over the system; the option is taken out of the arguments", () => {
  assert.deepEqual(pickLang(["--lang", "en", "status"], { WARRANT_LANG: "pt" }, "pt-BR"), { lang: "en", rest: ["status"] });
  assert.deepEqual(pickLang(["review", "1", "--lang=pt"], {}, "en-US"), { lang: "pt", rest: ["review", "1"] });
  assert.deepEqual(pickLang([], { WARRANT_LANG: "en" }, "pt-BR"), { lang: "en", rest: [] });
  assert.deepEqual(pickLang([], { WARRANT_LANG: "PT" }, "en-US"), { lang: "pt", rest: [] });
  assert.deepEqual(pickLang(["next"], {}, "pt-BR"), { lang: "pt", rest: ["next"] });
  assert.deepEqual(pickLang(["next"], {}, "en-US"), { lang: "en", rest: ["next"] });
  // An npm that kept --lang=en as its own setting would hand it on as npm_config_lang.
  assert.deepEqual(pickLang(["status"], { npm_config_lang: "en" }, "pt-BR"), { lang: "en", rest: ["status"] });
});

test("--lang through npm without the -- (PowerShell's npm.ps1 always drops it): npm reads it as -l -a -n -g and hands the value on as a word", () => {
  // Seen with npm 10.9.9 (Linux) and 11.6.1 (Windows): `npm run guardian -- status --lang en` in PowerShell,
  // or `npm run guardian status --lang en` in any shell, runs the guardian with ["status", "en"], and npm
  // sets npm_config_long, npm_config_all and npm_config_global to "true" (and npm_config_yes to "false").
  const ate = { npm_config_long: "true", npm_config_all: "true", npm_config_global: "true", npm_config_yes: "false" };
  assert.deepEqual(pickLang(["status", "en"], ate, "pt-BR"), { lang: "en", rest: ["status"] });
  assert.deepEqual(pickLang(["pt"], ate, "en-US"), { lang: "pt", rest: [] });
  assert.deepEqual(pickLang(["review", "1", "EN"], ate, "pt-BR"), { lang: "en", rest: ["review", "1"] });
  assert.deepEqual(pickLang(["init", "Ana Souza", "pt"], { ...ate, npm_config_label: "true" }, "en-US"), { lang: "pt", rest: ["init", "Ana Souza"] });
  assert.deepEqual(pickLang(["status", "en"], { ...ate, WARRANT_LANG: "pt" }, "pt-BR"), { lang: "en", rest: ["status"] });
  // An explicit --lang still wins; without npm's mark a word "en" stays an argument (and the command refuses it).
  assert.deepEqual(pickLang(["status", "--lang", "pt"], ate, "en-US"), { lang: "pt", rest: ["status"] });
  assert.deepEqual(pickLang(["status", "en"], {}, "pt-BR"), { lang: "pt", rest: ["status", "en"] });
  assert.deepEqual(pickLang(["status"], ate, "pt-BR"), { lang: "pt", rest: ["status"] });
});

test("a language other than en or pt is refused with a clear message", () => {
  assert.throws(() => pickLang(["--lang", "fr"], {}, "en-US"), /--lang must be en or pt/);
  assert.throws(() => pickLang(["--lang"], {}, "en-US"), /--lang must be en or pt/);
  assert.throws(() => pickLang([], { WARRANT_LANG: "de" }, "en-US"), /WARRANT_LANG must be en or pt/);
});

test("the operator's contact: operator_contact of the instance file, else a generic name", () => {
  assert.equal(operatorContact({ operator_contact: "Ana (ana@example.org)" }), "Ana (ana@example.org)");
  assert.equal(operatorContact({ operator_contact: "  " }), null);
  assert.equal(operatorContact({ operator_contact: null }), null);
  assert.equal(operatorContact({}), null);
  assert.equal(operatorContact(null), null);
  assert.equal(contactFor("en", null), "the operator");
  assert.equal(contactFor("pt", null), "o operador");
  assert.equal(contactFor("en", "Ana (ana@example.org)"), "the operator (Ana (ana@example.org))");
  assert.equal(contactFor("pt", "Ana"), "o operador (Ana)");
});

test("errors: a Portuguese run shows the guardian's errors in Portuguese; an unknown one says it is technical text in English", async () => {
  const { errorText } = await import("../src/messages.js");
  const cases: Array<[string, RegExp]> = [
    ["refusing to approve warrant 3: 2 automatic check(s) failed (see review 3). The recommendation is to reject it.", /^não aprovo a ordem 3: 2 checagens automáticas falharam \(veja npm run guardian -- review 3\)\. A recomendação é recusar\.$/],
    ["refusing to approve the extension of warrant 3: 1 check(s) failed (see review 3)", /^não aprovo a prorrogação da ordem 3: 1 checagem falhou/],
    ["you already voted for this extension of warrant 3; a vote from another guardian applies it", /^você já votou nesta prorrogação da ordem 3/],
    ["warrant 3 has no extension request from its authority", /^a ordem 3 não tem pedido de prorrogação/],
    ["the extension request of warrant 3 changed after it was shown: nothing was voted. Run review 3 again", /^o pedido de prorrogação da ordem 3 mudou depois de mostrado: nada foi votado\. Rode npm run guardian -- review 3 de novo$/],
    ["warrant 9 does not exist in CABC (there are 2)", /^a ordem 9 não existe em CABC \(existem 2\)$/],
    ["you already rejected warrant 3", /^você já recusou a ordem 3$/],
    ["warrant 3 was rejected by two guardians", /^a ordem 3 foi recusada por dois guardiões$/],
    [
      "warrant 3 expired at 2026-12-23 16:00:00 UTC (ledger clock) before this guardian delivered: the contract takes no vote and no delivery after that, so this guardian stops here",
      /^a ordem 3 expirou em 2026-12-23 16:00:00 UTC \(relógio do ledger\) antes de este guardião entregar: o contrato não aceita voto nem entrega depois disso, então este guardião para aqui$/,
    ],
    [
      "warrant 3 changed after it was shown: nothing was voted or delivered (this computer keeps the record of the screen you said yes to). Run review 3 again",
      /^a ordem 3 mudou depois de mostrada: nada foi votado nem entregue \(este computador guarda o registro da tela a que você disse sim\)\. Rode npm run guardian -- review 3 de novo$/,
    ],
    [
      "refusing to act on warrant 3: the network now shows it with another scope, authority, authority keys, epoch or generation than the screen you approved on this computer. Nothing was written. Do not act on this instance and tell the operator",
      /^não ajo sobre a ordem 3: a rede agora a mostra com outro escopo, autoridade, chaves da autoridade, época ou geração que os da tela que você aprovou neste computador\. Nada foi gravado\./,
    ],
    ["warrant 3 is not approved (decision Pending)", /^a ordem 3 não está aprovada \(decisão Pending\)$/],
    ["you did not approve warrant 3; only approvers deliver", /^você não aprovou a ordem 3/],
    ["this computer has no share for key epoch 2", /^este computador não tem a parte da chave da época 2$/],
    ["the sealed scope of warrant 3 does not open or does not match scope_hash", /^o escopo selado da ordem 3 não abre/],
    [
      "this computer has no record that you approved warrant 3 here, so it delivers nothing on the network's word alone: run npm run guardian -- approve 3, which shows the review again and asks: answer yes only if you approved this warrant yourself",
      /^este computador não tem registro de que você aprovou a ordem 3 aqui, .*pergunta; responda sim só se você mesmo aprovou esta ordem$/,
    ],
    [
      "warrant 3 was not approved on a screen of this computer: nothing was voted or written. Run npm run guardian -- approve 3: it shows the review and asks",
      /^a ordem 3 não foi aprovada numa tela deste computador: nada foi votado nem gravado\. Rode npm run guardian -- approve 3: ele mostra a revisão e pergunta$/,
    ],
    [
      "the extension request of warrant 3 was not shown on a screen of this computer: nothing was voted. Run npm run guardian -- extend 3: it shows the review and asks",
      /^o pedido de prorrogação da ordem 3 não foi mostrado numa tela deste computador: nada foi votado\. Rode npm run guardian -- extend 3: ele mostra a revisão e pergunta$/,
    ],
    [
      "this computer has no record of a screen on which you approved warrant 3, and the network says you already voted: nothing is delivered on the network's word. Run npm run guardian -- approve 3: it shows the review and asks; answer yes only if you approved this warrant yourself",
      /^este computador não tem registro de uma tela em que você aprovou a ordem 3, e a rede diz que você já votou/,
    ],
    ["refusing to deliver warrant 3: the network shows it with another scope, authority, epoch or generation than the one you approved on this computer. Do not act on this instance and tell the operator", /^entrega da ordem 3 recusada: a rede a mostra com escopo/],
    ["refusing to deliver warrant 3: the network shows authority GABC with keys that are not the ones of your review on this computer. Do not act on this instance and tell the operator", /^entrega da ordem 3 recusada: a rede mostra a autoridade GABC com chaves/],
    ["the network says the notice date of warrant 3 has passed, but this computer's clock says it is 86400 s away: nothing was published. If this computer's clock is right, the RPC is not telling the truth; tell the operator", /^a rede diz que a data de aviso da ordem 3 já passou, mas o relógio deste computador diz que faltam 86400 s/],
    ["the authority of warrant 3 is not registered", /^a autoridade da ordem 3 não está registrada$/],
    ["refusing to deliver: the R_e of event ab12...#0 in the scope is not the one on chain", /^entrega recusada: o R_e do evento ab12\.\.\.#0/],
    [
      'the group key was created, but this computer has no share for it (the one kept as share-unmatched.json does not match K_i). To get a new share, two current guardians name you again with your card in a redistribution, and this command then receives it (docs/KEY_LIFECYCLE.md, "Lose one share"). Tell the operator of the instance; 2 of 3 guardians still work.',
      /^a chave do grupo foi criada, mas este computador não tem a parte dela \(a guardada como share-unmatched\.json não confere com K_i\)\. Para ter uma parte nova/,
    ],
    ["the group key was created, but this computer has no share for it. To get a new share, two current guardians name you again with your card in a redistribution, and this command then receives it (docs/KEY_LIFECYCLE.md, \"Lose one share\"). Tell the operator of the instance; 2 of 3 guardians still work.", /^a chave do grupo foi criada, mas este computador não tem a parte dela/],
    ['your stored share does not match K_i on chain. A backup made before a redistribution holds an old share, which is never used. To get a new share, two current guardians name you again with your card in a redistribution, and this command then receives it (docs/KEY_LIFECYCLE.md, "Lose one share"). Tell the operator of the instance.', /^a sua parte guardada não confere com K_i/],
    ["the instance file reference/testnet.json does not match the contract's guardian 2; run git pull, and if it still does not match, the operator runs npm run operator -- update-guardians and publishes the file", /^o arquivo da instância reference\/testnet\.json não confere com o guardião 2 do contrato; rode git pull e, se ainda não conferir, o operador roda npm run operator -- update-guardians e publica o arquivo$/],
    ["the network reports redistribution 1, but this instance has no key yet and the contract refuses a redistribution before it: the RPC is not telling the truth. Do not act on this instance and tell the operator", /^a rede mostra a troca 1, mas esta instância ainda não tem chave/],
    ["refusing to seal for the guardians: the network's guardian 2 is not the one the instance file reference/testnet.json lists; run git pull, and if it still does not match, do not act on this instance and tell the operator", /^nada foi selado para os guardiões: o guardião 2 da rede/],
    ["the x25519 key on chain for your address is not the one in your ~/.warrant identity", /^a chave x25519 do seu endereço/],
    ["this computer has no DKG polynomial for a round already on chain (was ~/.warrant deleted or copied from elsewhere?). Tell the operator of the instance.", /^este computador não tem o polinômio/],
    ["approve needs a warrant id (a number such as 1): npm run guardian -- approve <warrantId>", /^approve precisa do número da ordem/],
    ["prove needs your GitHub user name: npm run guardian -- prove <github-user>", /^prove precisa do seu nome de usuário do GitHub/],
    ["not a GitHub user name (letters, digits and hyphens, such as octocat)", /^isso não é um nome de usuário/],
    ["unknown command \"aprove\" (see npm run guardian -- --help)", /^comando desconhecido "aprove"/],
    ["unknown option --fast (see npm run guardian -- --help)", /^opção desconhecida --fast/],
  ];
  for (const [en, pt] of cases) {
    assert.equal(errorText("en", en), en);
    const out = errorText("pt", en);
    assert.match(out, pt, en);
    assert.doesNotMatch(out, /(?<![./])\b(the|warrant|refusing|already|computer|needs|unknown)\b/, `no English left in: ${out}`);
  }
  assert.equal(errorText("pt", "approve: RPC timeout"), "approve: RPC timeout (texto técnico em inglês)");
});
