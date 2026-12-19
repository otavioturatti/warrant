/**
 * A decision taken by command (audit G7): `approve <id>` and `extend <id>`
 * show what they decide on and ask before writing anything. At a terminal
 * the question comes after the screen; without one (an AI assistant's shell,
 * a script) nothing is written unless `--confirm <code>` carries the code
 * that this screen, or `review <id>`, shows. The code is bound to what was
 * shown (instance, warrant, scope and legal basis commitments, authority,
 * dates, whether approving also endorses; for an extension its new date and
 * order), so `approve 8` typed instead of `approve 7`, or a code read before
 * the warrant changed, does nothing.
 */

import { sha256 } from "@noble/hashes/sha2";
import { be32, concat, fromHex, toHex } from "@warrant/core";

import { reviewWarrant, type GuardianContext, type Review } from "./guardian.js";
import { render, type Lang } from "./messages.js";
import type { ArchiveTransferLookup } from "./archive.js";
import { approveQuestion, printArchive, printReview, type Say } from "./screens.js";
import { askYesNo, red, say as sayLine } from "./ui.js";

const utf8 = (s: string) => new TextEncoder().encode(s);
const field = (s: string) => utf8(`${s};`);
const code = (...parts: Uint8Array[]): string => toHex(sha256(concat(utf8("WARRANT_CONFIRM_V1;"), ...parts))).slice(0, 8);

/** The code of an approval, as the review shows it. */
export function approvalCode(ctx: GuardianContext, rv: Review): string {
  const w = rv.warrant;
  return code(field("approve"), ctx.instanceBytes, be32(rv.id), w.scopeHash, w.legalBasisHash, field(w.authority), field(String(w.expiresAt)), field(String(w.noticeAt)), field(rv.endorses ? "endorses" : ""));
}

/** The code of a vote for the pending extension of the review's warrant (null: none pending). */
export function extensionCode(ctx: GuardianContext, rv: Review): string | null {
  const x = rv.extension;
  return x ? code(field("extend"), ctx.instanceBytes, be32(rv.id), field(String(x.newNoticeAt)), fromHex(x.orderHash)) : null;
}

/** How the guardian is asked: a terminal, or a test. */
export interface Asker {
  tty: boolean;
  ask: (question: string) => Promise<boolean>;
  say: Say;
  /** Who to tell, as the other messages say it ("the operator (contact)"). */
  operator?: string;
}

/** The process's own terminal. */
export const terminalAsker = (lang: Lang, operator?: string): Asker => ({ tty: Boolean(process.stdin.isTTY), ask: (q) => askYesNo(q, lang), say: sayLine, operator });

const operatorOf = (io: Asker, lang: Lang): string => io.operator ?? (lang === "pt" ? "o operador" : "the operator");

/** What a command does after its screen: act (with or without endorsing the authority), or stop with this exit code. */
export type Decision = { act: true; endorse: boolean } | { act: false; exitCode: number };

const normalize = (s: string) => s.trim().toLowerCase();

/** The line that tells how to confirm without a terminal. */
export function confirmLine(command: string, id: number, c: string, lang: Lang): string {
  return lang === "pt"
    ? `Para ${command === "approve" ? "aprovar esta ordem" : "aprovar esta prorrogação"} depois de ler esta tela, rode: npm run guardian -- ${command} ${id} --confirm ${c} (o código muda se a ordem mudar)`
    : `To ${command === "approve" ? "approve this warrant" : "approve this extension"} after reading this screen, run: npm run guardian -- ${command} ${id} --confirm ${c} (the code changes if the warrant does)`;
}

/** The answer to a decision shown on screen: the code, else the question at a terminal, else nothing is done. */
async function confirm(o: { command: "approve" | "extend"; id: number; code: string; given: string | undefined; question: string; lang: Lang; io: Asker }): Promise<boolean | number> {
  const pt = o.lang === "pt";
  if (o.given !== undefined) {
    if (normalize(o.given) === o.code) return true;
    o.io.say(
      red(
        pt
          ? `O código de confirmação não é o desta tela: a ordem mudou desde que você a leu, ou é outra ordem. Nada foi feito. Leia a tela acima; para seguir, use o código dela.`
          : `The confirmation code is not this screen's: the warrant changed since you read it, or it is another warrant. Nothing was done. Read the screen above; to go on, use its code.`,
      ),
    );
    o.io.say(confirmLine(o.command, o.id, o.code, o.lang));
    return 2;
  }
  if (o.io.tty) {
    if (await o.io.ask(o.question)) return true;
    o.io.say(pt ? "Nada foi feito. Rode o mesmo comando quando decidir." : "Nothing was done. Run the same command when you decide.");
    return 0;
  }
  o.io.say(confirmLine(o.command, o.id, o.code, o.lang));
  return 2;
}

/** The review's last lines: how to approve by command, with the code (only while this guardian still has a decision to take). */
export function reviewFooter(ctx: GuardianContext, rv: Review, lang: Lang): string[] {
  const out: string[] = [];
  if (rv.allOk && rv.myVote === null && rv.warrant.decision === "Pending") out.push(confirmLine("approve", rv.id, approvalCode(ctx, rv), lang));
  const x = rv.extension;
  if (x && x.allOk && !x.myVote) out.push(confirmLine("extend", rv.id, extensionCode(ctx, rv)!, lang));
  return out;
}

/**
 * `approve <id>`: the review, then the guardian's yes. A warrant this
 * guardian already voted on, or that two others decided, needs no new answer
 * (approveAndDeliver resumes the delivery, or says why not).
 */
export async function decideApproval(ctx: GuardianContext, id: number, lang: Lang, io: Asker, given?: string, archive: ArchiveTransferLookup | null = null): Promise<Decision> {
  const rv = await reviewWarrant(ctx, id);
  printReview(rv, lang, io.say);
  printArchive(archive, lang, io.say);
  if (rv.myVote !== null || rv.warrant.decision !== "Pending") return { act: true, endorse: false };
  if (!rv.allOk) {
    // The same refusal as before this screen existed (the guides and the end-to-end runs quote it), after the review.
    const failed = rv.checks.filter((c) => !c.ok).length;
    throw new Error(`refusing to approve warrant ${id}: ${failed} automatic check(s) failed (see review ${id}). The recommendation is to reject it.`);
  }
  const answer = await confirm({ command: "approve", id, code: approvalCode(ctx, rv), given, question: approveQuestion(rv, lang), lang, io });
  return answer === true ? { act: true, endorse: rv.endorses } : { act: false, exitCode: answer as number };
}

/** `extend <id>`: the review with the extension the authority asks for, then the guardian's yes. */
export async function decideExtension(ctx: GuardianContext, id: number, lang: Lang, io: Asker, given?: string): Promise<Decision> {
  const pt = lang === "pt";
  const rv = await reviewWarrant(ctx, id);
  const x = rv.extension;
  if (!x) throw new Error(`warrant ${id} has no extension request from its authority`);
  printReview(rv, lang, io.say);
  if (x.myVote) return { act: true, endorse: false }; // approveExtension says it was already voted
  if (!x.allOk) {
    io.say(red(pt ? `  Alguma conferência da prorrogação FALHOU. Não aprove; mande esta tela para ${operatorOf(io, lang)}.` : `  Some check of the extension FAILED. Do not approve; send this output to ${operatorOf(io, lang)}.`));
    return { act: false, exitCode: 2 };
  }
  const answer = await confirm({ command: "extend", id, code: extensionCode(ctx, rv)!, given, question: render(lang, { kind: "ask-extend", id }), lang, io });
  return answer === true ? { act: true, endorse: false } : { act: false, exitCode: answer as number };
}
