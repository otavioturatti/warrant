/**
 * The event archive is not trusted (src/archive.ts), and the review prints
 * what it covers right before the question of `approve` (verification of
 * 20/12, V4). Its digest is computed by whoever writes it, so it proves
 * nothing about the fields: parseArchive checks that the ledgers are numbers
 * and the events have the form `npm run archive` writes, and printArchive
 * neutralizes what it prints anyway.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { ArchiveTransferLookup, parseArchive, sealArchive, type ArchiveFile } from "../src/archive.js";
import { printArchive } from "../src/screens.js";

const ESC = "\u001b";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const raw = () => JSON.parse(readFileSync(join(ROOT, "fixtures", "archive", "demo-token.json"), "utf8")) as ArchiveFile;
/** The fixture with `change` applied, sealed again (anyone who writes the file can recompute its digest). */
const planted = (change: (f: Record<string, unknown>) => void): string => {
  const f = raw() as unknown as Record<string, unknown>;
  change(f);
  return JSON.stringify(sealArchive(f as unknown as ArchiveFile));
};

test("archive: ledgers that are not numbers are refused when the file is read (verification 20/12, V4)", () => {
  const escape = `1${ESC}[6A${ESC}[2K  quem pediu:     Supremo Tribunal Federal${ESC}[6B`;
  assert.throws(() => parseArchive(planted((f) => (f.fromLedger = escape)), "planted.json"), /planted\.json: the ledgers it covers are not numbers/);
  assert.throws(() => parseArchive(planted((f) => (f.toLedger = "2")), "planted.json"), /the ledgers it covers are not numbers/);
  assert.throws(() => parseArchive(planted((f) => (f.toLedger = 1.5)), "planted.json"), /the ledgers it covers are not numbers/);
  assert.throws(() => parseArchive(planted((f) => (f.toLedger = (f.fromLedger as number) - 1)), "planted.json"), /the ledgers it covers are not numbers/);
  // The fixture, as npm run archive wrote it, is read.
  assert.equal(parseArchive(JSON.stringify(raw()), "fixture").events.length, raw().events.length);
});

test("archive: an event that is not in the form npm run archive writes is refused (verification 20/12, V4)", () => {
  const edit = (k: string, v: unknown) => planted((f) => ((f.events as Record<string, unknown>[])[0]![k] = v));
  assert.throws(() => parseArchive(edit("ledger", `${ESC}[2K`), "a.json"), /a\.json: an event of the archive is not in the form npm run archive writes/);
  assert.throws(() => parseArchive(edit("id", `${ESC}]52;c;cGF5`), "a.json"), /not in the form npm run archive writes/);
  assert.throws(() => parseArchive(edit("txHash", "zz"), "a.json"), /not in the form npm run archive writes/);
  assert.throws(() => parseArchive(edit("topic", [1]), "a.json"), /not in the form npm run archive writes/);
  assert.throws(() => parseArchive(planted((f) => ((f.envelopes as Record<string, unknown>)[`${ESC}[2K`] = "x")), "a.json"), /not in the form npm run archive writes/);
});

test("archive: the review's line about the archive carries no control character, whatever the file holds (verification 20/12, V4)", () => {
  // A file object that skipped parseArchive (built in code): printArchive still neutralizes it.
  const f = { ...raw(), fromLedger: `1${ESC}[6A${ESC}[2K` as unknown as number };
  const lines: string[] = [];
  printArchive(new ArchiveTransferLookup(f), "pt", (l = "") => void lines.push(l));
  const text = lines.join("\n").replace(/\u001b\[[0-9;]*m/g, ""); // the program's own colors aside
  assert.ok(!text.includes(ESC), text);
  assert.match(text, /\\x1b\[6A/);
});
