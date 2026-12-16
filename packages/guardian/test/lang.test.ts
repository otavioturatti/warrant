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
  // PowerShell's npm.ps1 drops the `--`: npm keeps --lang=en as its own setting.
  assert.deepEqual(pickLang(["status"], { npm_config_lang: "en" }, "pt-BR"), { lang: "en", rest: ["status"] });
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
