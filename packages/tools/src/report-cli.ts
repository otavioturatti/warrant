/**
 * npm run report: the audit report of an instance, as one HTML file.
 *
 *   npm run report                               the demo instance if there is one, else reference/testnet.json
 *   npm run report -- --contract C... [--token C...]
 *   npm run report -- --instance <file> | --reference
 *   npm run report -- --snapshot <file>          from a recorded snapshot, no network
 *   npm run report -- --out <file>               default: warrant-report.html here
 *
 * The file has its CSS inside, no script and no external resource: it opens
 * offline and can be published as a static page (docs/report/ is one).
 */

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { errorMessage, tokenPins } from "@warrant/chain";

import { pinnedBuilds } from "./facts.js";
import { renderReport } from "./report.js";
import { parseSnapshot, type Snapshot } from "./snapshot.js";
import { dim } from "./ui.js";
import { liveDeps, liveSnapshot, resolveInstance, type VerifyDeps } from "./verify.js";

export async function runReport(argv: string[], d: VerifyDeps, cwd = d.root): Promise<number> {
  const opt = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const known = new Set(["--contract", "--token", "--instance", "--snapshot", "--out", "--reference"]);
  for (const a of argv) if (a.startsWith("--") && !known.has(a)) throw new Error(`unknown option ${a} (npm run report -- --help)`);
  let s: Snapshot;
  const snap = opt("--snapshot");
  if (snap) s = parseSnapshot(readFileSync(snap, "utf8"), snap);
  else {
    const r = await resolveInstance({ contract: opt("--contract"), token: opt("--token"), instance: opt("--instance"), reference: argv.includes("--reference") }, d);
    if ("missing" in r) {
      d.out(r.missing);
      return argv.includes("--reference") && r.notYet ? 0 : 2;
    }
    d.out(dim(`reading ${r.info.contract} (${r.source}) from the testnet...`));
    s = await liveSnapshot(r.info, d);
  }
  const out = resolve(cwd, opt("--out") ?? "warrant-report.html");
  writeFileSync(out, renderReport(s, pinnedBuilds(d.root), tokenPins(d.root)));
  d.out(`report of ${s.contract} at ledger ${s.ledger}: ${s.warrants.length} warrant(s), written to ${out}`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  if (argv.includes("--help")) process.stdout.write(`${readFileSync(new URL(import.meta.url), "utf8").split("*/")[0]!.replace(/^\/\*\*?|^ \* ?/gm, "")}\n`);
  else
    runReport(argv, liveDeps(), process.cwd())
      .then((c) => (process.exitCode = c))
      .catch((err: unknown) => {
        process.stderr.write(`error: ${errorMessage(err)}\n`);
        process.exitCode = 1;
      });
}
