/**
 * npm run guardian-proofs [-- --offline]
 *
 * Checks each proof in reference/guardian-proofs.json: that the guardian's
 * account of the reference instance signed the text naming a GitHub account,
 * and that this GitHub account is the one that posted it (read from GitHub;
 * --offline checks the signatures only). Reads only; signs nothing.
 * Exit code: 0 all ok, 1 a check failed, 3 something was not checked.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { errorMessage, loadInstance, parseProof, verifyClaim, type GuardianProof } from "@warrant/chain";

import type { CheckLine } from "./checks.js";
import { REPO_ROOT } from "./infra.js";
import { bold, checkLine, dim, stdout, type Sink } from "./ui.js";

export interface RecordedProof {
  /** The comment: https://github.com/otavioturatti/warrant/issues/<n>#issuecomment-<id> */
  url: string;
  text: string;
}

export interface Comment {
  login: string;
  body: string;
}

export type ReadComment = (id: string) => Promise<Comment>;

const COMMENT = /^https:\/\/github\.com\/otavioturatti\/warrant\/issues\/\d+#issuecomment-(\d+)$/;
const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

export const readGithubComment: ReadComment = async (id) => {
  const r = await fetch(`https://api.github.com/repos/otavioturatti/warrant/issues/comments/${id}`, {
    headers: { accept: "application/vnd.github+json", "user-agent": "warrant-guardian-proofs" },
    signal: AbortSignal.timeout(15_000),
  });
  if (r.status === 404) return { login: "", body: "" };
  if (!r.ok) throw new Error(`GitHub answered HTTP ${r.status}`);
  const j = (await r.json()) as { user?: { login?: string }; body?: string };
  return { login: j.user?.login ?? "", body: j.body ?? "" };
};

export async function checkProofs(
  proofs: readonly RecordedProof[],
  reference: { contract: string; guardians: readonly { index: number; address: string }[] },
  read: ReadComment | null,
): Promise<CheckLine[]> {
  const out: CheckLine[] = [];
  const add = (verdict: CheckLine["verdict"], text: string) => out.push({ verdict, text });
  const seen = new Set<number>();
  const logins = new Set<string>();
  for (const r of proofs) {
    const p: GuardianProof | null = parseProof(r.text);
    const id = COMMENT.exec(r.url)?.[1];
    if (!p || !id) {
      add("fail", `${r.url}: not a guardian proof with the address of its comment`);
      continue;
    }
    const who = `guardian ${p.index}`;
    if (seen.has(p.index)) add("fail", `${who}: two proofs for the same guardian`);
    if (logins.has(p.github.toLowerCase())) add("fail", `${who}: GitHub account ${p.github} already stands for another guardian`);
    seen.add(p.index);
    logins.add(p.github.toLowerCase());
    const onInstance = p.contract === reference.contract && reference.guardians.some((g) => g.index === p.index && g.address === p.account);
    add(onInstance ? "ok" : "fail", `${who}: ${p.account} ${onInstance ? "is" : "is NOT"} that guardian of the reference instance`);
    const signed = verifyClaim(p);
    add(signed ? "ok" : "fail", `${who}: that account ${signed ? "signed" : "did NOT sign"} the text naming GitHub account ${p.github}`);
    if (!read) {
      add("unchecked", `${who}: who posted it was not read (offline): ${r.url}`);
      continue;
    }
    try {
      const c = await read(id);
      const live = parseProof(c.body);
      const posted = same(c.login, p.github) && live !== null && live.signature === p.signature && live.github === p.github && live.account === p.account;
      add(posted ? "ok" : "fail", `${who}: ${posted ? `GitHub account ${p.github} posted it` : `the comment is NOT this proof posted by ${p.github}`}: ${r.url}`);
    } catch (err) {
      add("unchecked", `${who}: the comment could not be read (${errorMessage(err)}): ${r.url}`);
    }
  }
  for (const g of reference.guardians) if (!seen.has(g.index)) add("unchecked", `guardian ${g.index}: no proof published`);
  return out;
}

export const exitCode = (lines: readonly CheckLine[]): number => (lines.some((l) => l.verdict === "fail") ? 1 : lines.some((l) => l.verdict === "unchecked") ? 3 : 0);

async function main(argv: string[], out: Sink): Promise<number> {
  const extra = argv.filter((a) => a !== "--offline");
  if (extra.length > 0) throw new Error(`unknown option ${extra[0]} (only --offline)`);
  const ref = loadInstance(join(REPO_ROOT, "reference/testnet.json"));
  if (!ref.deployed) throw new Error("the reference instance is not deployed");
  const { proofs } = JSON.parse(readFileSync(join(REPO_ROOT, "reference/guardian-proofs.json"), "utf8")) as { proofs: RecordedProof[] };
  out(bold("Who holds the guardian accounts of the reference instance"));
  const lines = await checkProofs(proofs, ref, argv.includes("--offline") ? null : readGithubComment);
  for (const l of lines) out(checkLine(l));
  out(dim("A proof links a guardian account to a GitHub account. It does not prove separate computers, nor that the guardians do not know each other."));
  return exitCode(lines);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2), stdout).then(
    (c) => (process.exitCode = c),
    (err) => {
      process.stderr.write(`error: ${errorMessage(err)}\n`);
      process.exitCode = 1;
    },
  );
}
