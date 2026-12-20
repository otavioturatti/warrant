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
 * authority, dates, whether approving also endorses; for an extension the
 * whole request, its order's salt included through the commitment; for a
 * redistribution everything its screen shows), so
 * `approve 8` typed instead of `approve 7`, or a code read before the warrant
 * changed, does nothing.
 *
 * The code is 8 hex characters, 32 bits: short enough to type, too short to
 * bind (verification of 20/12, N2: with about 2^32 hashes, seconds of work, a
 * lying RPC finds another state, with cards of its own, whose code is the one
 * the person read). So it is only the name of a screen. Each screen that shows
 * a code records, on this computer, the full SHA-256 of what it showed
 * (shown-codes.json in the instance's folder); `--confirm` acts only when what
 * the command shows now has that full digest. A code this computer never
 * showed does nothing, and a code that two different screens showed names
 * neither of them any more.
 */

import { join } from "node:path";

import { sha256 } from "@noble/hashes/sha2";
import type { ReshareState } from "@warrant/chain";
import { be32, concat, fromHex, toHex } from "@warrant/core";

import { approveReshare, consentReshare, keyChangeRefusal, reviewReshare, reviewWarrant, type ExtensionSeen, type GuardianContext, type Review } from "./guardian.js";
import { render, type GuardianEvent, type Lang } from "./messages.js";
import type { ArchiveTransferLookup } from "./archive.js";
import { readSecretJson, writeSecretJson } from "./home.js";
import { reshareScreen } from "./reshare-view.js";
import { approveQuestion, printArchive, printReview, type Say } from "./screens.js";
import { askYesNo, red, say as sayLine, yellow } from "./ui.js";

const utf8 = (s: string) => new TextEncoder().encode(s);
const field = (s: string) => utf8(`${s};`);
/** The full digest of what a screen shows (hex SHA-256). */
const digest = (...parts: Uint8Array[]): string => toHex(sha256(concat(utf8("WARRANT_CONFIRM_V1;"), ...parts)));

/**
 * The code a screen shows for its digest: its first 8 hex characters. Tests
 * replace `short` to give two different screens the same code, as a
 * collision would, without searching for one.
 */
export const codeSeam = { short: (fullDigest: string): string => fullDigest.slice(0, 8) };

/** The digest of an approval's screen. */
export function approvalDigest(ctx: GuardianContext, rv: Review): string {
  const w = rv.warrant;
  return digest(field("approve"), ctx.instanceBytes, be32(rv.id), w.scopeHash, w.legalBasisHash, field(w.authority), field(String(w.expiresAt)), field(String(w.noticeAt)), field(rv.endorses ? "endorses" : ""), field(w.decision));
}

/** The code of an approval, as the review shows it. */
export const approvalCode = (ctx: GuardianContext, rv: Review): string => codeSeam.short(approvalDigest(ctx, rv));

/**
 * The digest of the screen of the pending extension of the review's warrant
 * (null: none pending): the whole request (its new notice date, the
 * commitment of its order, when it was asked), the order's text as the
 * screen shows it, and the current notice date. The commitment binds the
 * order's text and its 32-byte salt, so a request swapped for one with
 * another salt, even with the same text and date, has another digest
 * (verification of 20/12, the crypto addendum: the authority itself can
 * swap its pending request, with no lying RPC).
 */
export function extensionDigest(ctx: GuardianContext, rv: Review): string | null {
  const x = rv.extension;
  if (!x) return null;
  const text = x.orderText === null ? field("no text") : concat(field("text"), sha256(utf8(x.orderText)));
  return digest(field("extend"), ctx.instanceBytes, be32(rv.id), field(String(x.newNoticeAt)), fromHex(x.orderHash), field(String(x.requestedAt)), text, field(String(rv.warrant.noticeAt)));
}

/** The code of a vote for the pending extension of the review's warrant (null: none pending). */
export function extensionCode(ctx: GuardianContext, rv: Review): string | null {
  const d = extensionDigest(ctx, rv);
  return d === null ? null : codeSeam.short(d);
}

/**
 * The digest of a decision on a redistribution: everything its screen shows
 * (reshare-view.ts). From the chain: its id, the generation it replaces, the
 * phase, when it was proposed, who proposed and who approved, the current
 * guardians with their keys (so who stays and who leaves, and whether a card
 * changes a key) and the new guardians' cards with their keys, in order. From
 * the instance file: the name and the key it gives each of those addresses.
 * Any change in what was shown changes the code.
 */
export function reshareDigest(ctx: GuardianContext, r: ReshareState): string {
  const text = (s: string) => sha256(utf8(s));
  // An address as the screen names it: the address, and the instance file's name and x25519 key for it.
  const named = (address: string) => {
    const f = ctx.instance.guardians.find((x) => x.address === address);
    return concat(text(address), text(f?.label ?? ""), text(f?.x25519 ?? ""));
  };
  const member = (i: number) => concat(be32(i), named(ctx.guardians[i - 1]?.address ?? "?"));
  return digest(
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

/** The code of a decision on a redistribution, as its screen and status show it. */
export const reshareCode = (ctx: GuardianContext, r: ReshareState): string => codeSeam.short(reshareDigest(ctx, r));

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

/**
 * What a command does after its screen: act (with or without endorsing the
 * authority; for an extension, on the request the screen showed), or stop
 * with this exit code.
 */
export type Decision = { act: true; endorse: boolean; seen?: ExtensionSeen } | { act: false; exitCode: number };

const normalize = (s: string) => s.trim().toLowerCase();

type Command = "approve" | "extend" | "reshare";

/** A screen with a decision on it: the command that decides, on what, and the full digest of what the screen shows. */
interface Shown {
  command: Command;
  id: number;
  digest: string;
}

interface ShownFile {
  contract: string;
  /** "<command> <id> <code>" and the digest of the screen that showed that code; null once two different screens showed it. */
  shown: { key: string; digest: string | null; at: string }[];
}

/** The screens remembered: the most recent ones; a decision is taken soon after its screen. */
const SHOWN_KEPT = 200;

const shownPath = (ctx: GuardianContext): string => join(ctx.home, "instances", ctx.chain.contractId, "shown-codes.json");
const shownKey = (s: Shown, c: string): string => `${s.command} ${s.id} ${c}`;

/**
 * Records that this computer showed `s` with its code, and returns the code.
 * The file is sealed like the guardian's other files (it is not a secret, but
 * it decides what --confirm accepts). A code already recorded for another
 * digest is spent.
 */
function remember(ctx: GuardianContext, s: Shown): string {
  const c = codeSeam.short(s.digest);
  const path = shownPath(ctx);
  const f = readSecretJson<ShownFile>(path) ?? { contract: ctx.chain.contractId, shown: [] };
  const key = shownKey(s, c);
  const prev = f.shown.find((e) => e.key === key);
  if (prev && prev.digest === s.digest) return c;
  if (prev) prev.digest = null;
  else f.shown.push({ key, digest: s.digest, at: new Date().toISOString() });
  writeSecretJson(path, { contract: f.contract, shown: f.shown.slice(-SHOWN_KEPT) } satisfies ShownFile);
  return c;
}

/** What this computer recorded for the code `c` of this decision: the digest of its screen, null when two screens showed it, undefined when none did. */
function recall(ctx: GuardianContext, s: Shown, c: string): string | null | undefined {
  return readSecretJson<ShownFile>(shownPath(ctx))?.shown.find((e) => e.key === shownKey(s, c))?.digest;
}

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

/**
 * The answer to a decision shown on screen: the code, else the question at a
 * terminal, else nothing is done. The code counts only if this computer
 * showed it with this very screen (the full digest, not the 8 characters).
 */
async function confirm(o: { ctx: GuardianContext; shown: Shown; given: string | undefined; question: string; lang: Lang; io: Asker; again: () => Promise<string | null> }): Promise<boolean | number> {
  const pt = o.lang === "pt";
  const { command, id } = o.shown;
  const w = WHAT[command];
  const showLine = () => o.io.say(confirmLine(command, id, remember(o.ctx, o.shown), o.lang));
  if (o.given !== undefined) {
    const given = normalize(o.given);
    if (given !== codeSeam.short(o.shown.digest)) {
      o.io.say(
        red(
          pt
            ? `O código de confirmação não é o desta tela: ${w.ptOf} mudou desde que você a leu, ou é outra. Nada foi feito. Leia a tela acima; para seguir, use o código dela.`
            : `The confirmation code is not this screen's: ${w.enOf} changed since you read it, or it is another one. Nothing was done. Read the screen above; to go on, use its code.`,
        ),
      );
      showLine();
      return 2;
    }
    const seen = recall(o.ctx, o.shown, given);
    if (seen === o.shown.digest) return true;
    if (seen === undefined) {
      o.io.say(
        red(
          pt
            ? `Este código não foi mostrado neste computador com esta tela (pelo review, pelo status ou por este comando): foi lido em outro lugar, ou digitado. Nada foi feito. Leia a tela acima; para seguir, rode:`
            : `This code was not shown on this computer with this screen (by review, status or this command): it was read somewhere else, or typed. Nothing was done. Read the screen above; to go on, run:`,
        ),
      );
      showLine();
      return 2;
    }
    // The 8 characters match, the screen does not: two different screens with one code, by chance or made so.
    remember(o.ctx, o.shown);
    o.io.say(
      red(
        pt
          ? `O código é o desta tela, mas esta tela não é a que foi mostrada com esse código: ${w.ptOf} mudou e o código ficou igual, o que por acaso quase nunca acontece. Nada foi feito, e esse código não vale mais. Mande esta tela para ${operatorOf(o.io, o.lang)}: a rede pode estar respondendo coisas diferentes a cada consulta.`
          : `The code is this screen's, but this screen is not what was shown with that code: ${w.enOf} changed and the code stayed the same, which almost never happens by chance. Nothing was done, and that code is spent. Send this output to ${operatorOf(o.io, o.lang)}: the network may be giving different answers to each query.`,
      ),
    );
    return 2;
  }
  if (o.io.tty) {
    if (await o.io.ask(o.question)) {
      // The answer took a person's time: what is decided on must still be what was shown (verification of 20/12, I5).
      if ((await o.again()) === o.shown.digest) return true;
      o.io.say(
        red(
          pt
            ? `${w.ptOf[0]!.toUpperCase()}${w.ptOf.slice(1)} mudou enquanto você lia: a resposta valia para a tela acima, não para a de agora. Nada foi feito. Rode o mesmo comando para ver como está.`
            : `${w.enOf[0]!.toUpperCase()}${w.enOf.slice(1)} changed while you were reading: the answer was for the screen above, not for the one now. Nothing was done. Run the same command to see it as it is.`,
        ),
      );
      return 2;
    }
    o.io.say(pt ? "Nada foi feito. Rode o mesmo comando quando decidir." : "Nothing was done. Run the same command when you decide.");
    return 0;
  }
  showLine();
  return 2;
}

/**
 * Whether approving this warrant is still this guardian's decision: it has
 * not voted, and the warrant is pending, or approved by two others that have
 * not both delivered (approveAndDeliver takes a third approver then, and its
 * vote hands the authority one more partial: verification of 20/12, V2).
 */
const approvalToDecide = (rv: Review): boolean => rv.myVote === null && (rv.warrant.decision === "Pending" || (rv.warrant.decision === "Approved" && rv.warrant.delivered.length < 2));

/**
 * The review's last lines: how to approve by command, with the code (only
 * while this guardian still has a decision to take). Each code is recorded
 * with the screen it names, so --confirm acts on that screen only.
 */
export function reviewFooter(ctx: GuardianContext, rv: Review, lang: Lang): string[] {
  const out: string[] = [];
  if (rv.allOk && approvalToDecide(rv)) out.push(confirmLine("approve", rv.id, remember(ctx, { command: "approve", id: rv.id, digest: approvalDigest(ctx, rv) }), lang));
  const x = rv.extension;
  if (x && x.allOk && !x.myVote) out.push(confirmLine("extend", rv.id, remember(ctx, { command: "extend", id: rv.id, digest: extensionDigest(ctx, rv)! }), lang));
  return out;
}

/**
 * `approve <id>`: the review, then the guardian's yes, also to join a warrant
 * two others approved as its third approver. A warrant this guardian already
 * voted on, or that is over for it (rejected, or delivered by two), needs no
 * new answer (approveAndDeliver resumes the delivery, or says why not).
 */
export async function decideApproval(ctx: GuardianContext, id: number, lang: Lang, io: Asker, given?: string, archive: ArchiveTransferLookup | null = null): Promise<Decision> {
  const rv = await reviewWarrant(ctx, id);
  printReview(rv, lang, io.say);
  printArchive(archive, lang, io.say);
  if (!approvalToDecide(rv)) return { act: true, endorse: false };
  if (!rv.allOk) {
    // The same refusal as before this screen existed (the guides and the end-to-end runs quote it), after the review.
    const failed = rv.checks.filter((c) => !c.ok).length;
    throw new Error(`refusing to approve warrant ${id}: ${failed} automatic check(s) failed (see review ${id}). The recommendation is to reject it.`);
  }
  if (rv.warrant.decision === "Approved") {
    const w = rv.warrant;
    io.say(
      yellow(
        lang === "pt"
          ? `  Dois guardiões já aprovaram (${w.approvals.join(" e ")}) e só ${w.delivered.length} entregou: aprovar agora soma o seu voto como terceiro e entrega a sua parcial, e a autoridade recebe uma parcial a mais.`
          : `  Two guardians already approved (${w.approvals.join(" and ")}) and ${w.delivered.length} delivered: approving now adds your vote as a third and delivers your partial, and the authority gets one more partial.`,
      ),
    );
  }
  const again = async () => approvalDigest(ctx, await reviewWarrant(ctx, id));
  const answer = await confirm({ ctx, shown: { command: "approve", id, digest: approvalDigest(ctx, rv) }, given, question: approveQuestion(rv, lang), lang, io, again });
  return answer === true ? { act: true, endorse: rv.endorses } : { act: false, exitCode: answer as number };
}

/** `extend <id>`: the review with the extension the authority asks for, then the guardian's yes, for that request. */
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
  const again = async () => extensionDigest(ctx, await reviewWarrant(ctx, id));
  const answer = await confirm({ ctx, shown: { command: "extend", id, digest: extensionDigest(ctx, rv)! }, given, question: render(lang, { kind: "ask-extend", id }), lang, io, again });
  // The vote carries the request this screen showed: one swapped in after it is not voted (approveExtension).
  return answer === true ? { act: true, endorse: false, seen: { newNoticeAt: x.newNoticeAt, orderHash: x.orderHash } } : { act: false, exitCode: answer as number };
}

/** status: how to approve the redistribution by command, while this current guardian has not; the code is recorded with its screen. */
export function reshareFooter(ctx: GuardianContext, r: ReshareState, lang: Lang): string[] {
  return r.phase === "Voting" && ctx.index > 0 && !r.approvals.includes(ctx.index) ? [confirmLine("reshare", r.id, remember(ctx, { command: "reshare", id: r.id, digest: reshareDigest(ctx, r) }), lang)] : [];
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
  const again = async () => {
    const now = await ctx.chain.activeReshare();
    return now ? reshareDigest(ctx, now) : null;
  };
  const answer = await confirm({ ctx, shown: { command: "reshare", id: r.id, digest: reshareDigest(ctx, r) }, given, question: render(lang, { kind: "ask-reshare", id: r.id }), lang, io, again });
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
