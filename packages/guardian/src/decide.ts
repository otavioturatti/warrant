/**
 * A decision taken by command (audit G7): `approve <id>`, `extend <id>` and
 * `reshare <id>` show what they decide on and ask before writing anything
 * (`reshare <id>` in both phases of a redistribution: the vote while it is
 * voting, the agreement to deal this guardian's share while it is dealing,
 * audit G6). At a terminal the question comes after the screen; without one
 * (an AI assistant's shell, a script) nothing is written unless
 * `--confirm <code>` carries the code that this screen shows (`review <id>`
 * shows it for a warrant, `status` for a redistribution). The code is bound
 * to what was shown (instance, warrant, scope and legal basis commitments,
 * authority, dates, whether approving also endorses; for an extension its
 * new date and order; for a redistribution everything its screen shows), so
 * `approve 8` typed instead of `approve 7`, or a code read before the warrant
 * changed, does nothing.
 */

import { sha256 } from "@noble/hashes/sha2";
import type { ReshareState } from "@warrant/chain";
import { be32, concat, fromHex, toHex } from "@warrant/core";

import { approveReshare, consentReshare, keyChangeRefusal, reviewReshare, reviewWarrant, type GuardianContext, type Review } from "./guardian.js";
import { render, type GuardianEvent, type Lang } from "./messages.js";
import type { ArchiveTransferLookup } from "./archive.js";
import { reshareScreen } from "./reshare-view.js";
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

/**
 * The code of a decision on a redistribution: everything its screen shows
 * (reshare-view.ts). From the chain: its id, the generation it replaces, the
 * phase, when it was proposed, who proposed and who approved, the current
 * guardians with their keys (so who stays and who leaves, and whether a card
 * changes a key) and the new guardians' cards with their keys, in order. From
 * the instance file: the name and the key it gives each of those addresses.
 * Any change in what was shown changes the code.
 */
export function reshareCode(ctx: GuardianContext, r: ReshareState): string {
  const text = (s: string) => sha256(utf8(s));
  // An address as the screen names it: the address, and the instance file's name and x25519 key for it.
  const named = (address: string) => {
    const f = ctx.instance.guardians.find((x) => x.address === address);
    return concat(text(address), text(f?.label ?? ""), text(f?.x25519 ?? ""));
  };
  const member = (i: number) => concat(be32(i), named(ctx.guardians[i - 1]?.address ?? "?"));
  return code(
    field("reshare"),
    ctx.instanceBytes,
    be32(r.id),
    field(String(r.generation)),
    field(r.phase),
    field(String(r.proposedAt)),
    be32(r.approvals.length),
    ...r.approvals.map(member),
    be32(ctx.guardians.length),
    ...ctx.guardians.map((g) => concat(member(g.index), g.x25519)),
    be32(r.newGuardians.length),
    ...r.newGuardians.map((g) => concat(named(g.address), g.x25519)),
  );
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

type Command = "approve" | "extend" | "reshare";

const WHAT: Record<Command, { en: string; pt: string; enOf: string; ptOf: string }> = {
  approve: { en: "approve this warrant", pt: "aprovar esta ordem", enOf: "the warrant", ptOf: "a ordem" },
  extend: { en: "approve this extension", pt: "aprovar esta prorrogação", enOf: "the warrant", ptOf: "a ordem" },
  reshare: { en: "approve this redistribution", pt: "aprovar esta troca de guardiões", enOf: "the redistribution", ptOf: "a troca" },
};

/** The line that tells how to confirm without a terminal. */
export function confirmLine(command: Command, id: number, c: string, lang: Lang): string {
  const w = WHAT[command];
  return lang === "pt"
    ? `Para ${w.pt} depois de ler esta tela, rode: npm run guardian -- ${command} ${id} --confirm ${c} (o código muda se ${w.ptOf} mudar)`
    : `To ${w.en} after reading this screen, run: npm run guardian -- ${command} ${id} --confirm ${c} (the code changes if ${w.enOf} does)`;
}

/** The answer to a decision shown on screen: the code, else the question at a terminal, else nothing is done. */
async function confirm(o: { command: Command; id: number; code: string; given: string | undefined; question: string; lang: Lang; io: Asker }): Promise<boolean | number> {
  const pt = o.lang === "pt";
  if (o.given !== undefined) {
    if (normalize(o.given) === o.code) return true;
    o.io.say(
      red(
        pt
          ? `O código de confirmação não é o desta tela: ${WHAT[o.command].ptOf} mudou desde que você a leu, ou é outra. Nada foi feito. Leia a tela acima; para seguir, use o código dela.`
          : `The confirmation code is not this screen's: ${WHAT[o.command].enOf} changed since you read it, or it is another one. Nothing was done. Read the screen above; to go on, use its code.`,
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

/** status and reshare <id>: how to approve the redistribution by command, while this current guardian has not. */
export function reshareFooter(ctx: GuardianContext, r: ReshareState, lang: Lang): string[] {
  return r.phase === "Voting" && ctx.index > 0 && !r.approvals.includes(ctx.index) ? [confirmLine("reshare", r.id, reshareCode(ctx, r), lang)] : [];
}

/**
 * `reshare <id>`: after the screen of the redistribution (printed by the
 * caller), the guardian's yes; without a terminal, only with that screen's
 * code. Nothing is asked only when this computer already agreed to exactly
 * these cards (it proposed, approved or agreed to deal with them).
 */
export async function decideReshare(ctx: GuardianContext, r: ReshareState, lang: Lang, io: Asker, given?: string): Promise<Decision> {
  // Being among the approvals on chain is not enough: this computer may have agreed to other cards than the ones
  // shown now (a lying RPC), and going on would record and deal to these without a question.
  if (reviewReshare(ctx, r).consent === "yes") return { act: true, endorse: false };
  const answer = await confirm({ command: "reshare", id: r.id, code: reshareCode(ctx, r), given, question: render(lang, { kind: "ask-reshare", id: r.id }), lang, io });
  return answer === true ? { act: true, endorse: false } : { act: false, exitCode: answer as number };
}

/**
 * `reshare <id>`: the screen of the redistribution, then the guardian's yes
 * (decideReshare), then what that yes authorizes. While voting it is the
 * vote (approveReshare); while dealing, for a current guardian, the
 * agreement to deal its share (consentReshare). Both record the cards on the
 * screen before anything else. The dealing itself follows in runReshare,
 * which the caller runs when this returns `act`.
 */
export async function reshareById(ctx: GuardianContext, id: number, lang: Lang, io: Asker, emit: (e: GuardianEvent) => void, o: { confirm?: string; allowKeyChange?: boolean } = {}): Promise<Decision> {
  const r = await ctx.chain.activeReshare();
  const dealing = r !== null && r.id === id && r.phase === "Dealing" && ctx.index > 0;
  if (!r || (!dealing && (r.id !== id || r.phase !== "Voting"))) throw new Error(`there is no redistribution ${id} waiting for approval (see npm run guardian -- status)`);
  const v = reviewReshare(ctx, r);
  for (const line of reshareScreen(v, lang)) io.say(line);
  const allowKeyChange = o.allowKeyChange === true;
  // A card that gives an address another x25519 key: refused before any question, as approveReshare and consentReshare refuse it.
  if (v.keyChanged && !allowKeyChange) throw keyChangeRefusal(dealing ? `refusing to deal in redistribution ${id}` : `refusing to approve redistribution ${id}`, v.cards, `run npm run guardian -- reshare ${id}`);
  const d = await decideReshare(ctx, r, lang, io, o.confirm);
  if (!d.act) return d;
  if (dealing) await consentReshare(ctx, id, emit, { seen: r, allowKeyChange });
  else await approveReshare(ctx, id, emit, { seen: r, allowKeyChange });
  return d;
}
