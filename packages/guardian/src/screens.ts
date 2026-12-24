/**
 * What the guardian reads before deciding: the review of a warrant, the
 * extension the authority asks for, where old transfers come from. Kept apart
 * from main.ts so that it can be tested without running a command. Text that
 * someone else wrote (the authority's orders, the instance file's names,
 * messages from the network) goes through terminalText (audit G5).
 */

import type { ArchiveTransferLookup } from "./archive.js";
import { formatDuration } from "./duration.js";
import type { Review } from "./guardian.js";
import { render, when, type Lang } from "./messages.js";
import { bold, dim, okFail, red, say as sayLine, terminalLine, terminalText } from "./ui.js";

/** Where a screen's lines go (the terminal, or a test). */
export type Say = (line?: string) => void;

/** Under a row's value (the 17 columns of "  label:" and its padding). */
const PAD = " ".repeat(17);
/** Under a check's text (the 11 columns of "    ok     "). */
const CHECK_PAD = " ".repeat(11);

/** A text written by someone else, quoted and neutralized, its lines kept under the quote. */
const quoted = (text: string): string => `"${terminalText(text, PAD)}"`;

/** One automatic check or note, its text neutralized (it may quote a name or a message from the network). */
const checkLine = (mark: string, text: string): string => `    ${mark.padEnd(6)} ${terminalText(text, CHECK_PAD)}`;

const rowOf =
  (say: Say) =>
  (label: string, value: string, width = 15): void =>
    say(`  ${`${label}:`.padEnd(Math.max(width, label.length + 2))}${value}`);

export function printReview(rv: Review, lang: Lang, say: Say = sayLine): void {
  const row = rowOf(say);
  const pt = lang === "pt";
  const w = rv.warrant;
  say(bold(pt ? `Ordem ${rv.id} (estado ${rv.status.state})` : `Warrant ${rv.id} (state ${rv.status.state})`));
  row(pt ? "quem pediu" : "authority", `${rv.authority.label !== null ? terminalLine(rv.authority.label) : pt ? "(nome não informado no arquivo da instância)" : "(label not in the instance file)"} ${dim(rv.authority.address)}`);
  const legalNote =
    rv.legalBasis.state === "sealed"
      ? pt
        ? "(lacrado: aberto com a sua chave; só fica público na data de aviso)"
        : "(sealed: opened with your key; public only at the notice date)"
      : pt
        ? "(publicado na data de aviso)"
        : "(published at the notice date)";
  row(pt ? "base legal" : "legal basis", `sha256 ${rv.legalBasis.hash}${rv.legalBasis.text ? `\n${PAD}${quoted(rv.legalBasis.text)}\n${PAD}${dim(legalNote)}` : ""}`);
  row(pt ? "escopo" : "scope", rv.items === null ? red(pt ? "não abriu" : "did not open") : pt ? `${rv.items.length} transferência(s)` : `${rv.items.length} transfer(s)`);
  row(pt ? "ao abrir" : "opening shows", pt ? "mostra, de cada transferência, o valor e o saldo de quem enviou logo depois dela" : "for each transfer, the amount and the sender's balance right after it");
  row(pt ? "pedido vence" : "expires", `${when(w.expiresAt, lang)} (${formatDuration(w.expiresAt - rv.now)})`);
  row(pt ? "data de aviso" : "notice date", `${when(w.noticeAt, lang)} (${formatDuration(w.noticeAt - rv.now)})`);
  row("sunset", w.sunsetAt === null ? (pt ? "nenhum" : "none") : when(w.sunsetAt, lang));
  row(
    pt ? "votos" : "votes",
    `${pt ? "aprovações" : "approvals"} [${w.approvals.join(",")}], ${pt ? "recusas" : "rejections"} [${w.rejections.join(",")}]${rv.myVote ? (pt ? ` (você: ${rv.myVote === "approved" ? "aprovou" : "recusou"})` : ` (you ${rv.myVote})`) : ""}`,
  );
  for (const x of rv.extensions) {
    row(pt ? "prorrogada" : "extended", `${when(x.previousNoticeAt, lang)} -> ${when(x.newNoticeAt, lang)}, ${pt ? "aprovada por" : "approved by"} [${x.approvers.join(",")}], ${pt ? "ordem" : "order"} sha256 ${x.orderHash}${x.orderText ? `\n${PAD}${quoted(x.orderText)}` : ""}`);
  }
  say(bold(pt ? "  Conferências automáticas:" : "  Automatic checks:"));
  for (const c of rv.checks) say(checkLine(okFail(c.ok, lang), pt ? c.pt : c.en));
  for (const n of rv.notes) say(checkLine(pt ? "aviso" : "note", pt ? n.pt : n.en));
  if (rv.endorses) say(checkLine(pt ? "aviso" : "note", endorsementNote(rv, lang)));
  if (rv.extension) printExtension(rv, lang, say);
}

/** The authority as the guardian would vouch for it: its declared name, on one line, else its address. */
const authorityName = (rv: Review): string => (rv.authority.label !== null ? terminalLine(rv.authority.label) : rv.authority.address);

/**
 * Approving also endorses a pending authority (audit G4, G8): said in the
 * review. The name is the one the authority declared; the endorsement is the
 * guardian's own statement about who it is.
 */
export function endorsementNote(rv: Review, lang: Lang): string {
  return lang === "pt"
    ? `a autoridade ainda está pendente: aprovar esta ordem também a endossa na rede, como afirmação sua de que esta conta é "${authorityName(rv)}". Esse nome é o que a própria autoridade declarou; nada aqui confere quem ela é: confirme por um canal seu`
    : `the authority is still pending: approving this warrant also endorses it on chain, as your statement that this account is "${authorityName(rv)}". That name is the one the authority itself declared; nothing here checks who it is: confirm it through a channel of your own`;
}

/** Where transfers older than the RPC window come from, if an archive is in use. */
export function printArchive(archive: ArchiveTransferLookup | null, lang: Lang, say: Say = sayLine): void {
  if (!archive) return;
  const f = archive.file;
  // The archive is not trusted; parseArchive checks its fields, and its line is neutralized anyway (verification of 20/12, V4).
  say(
    dim(
      terminalText(
        lang === "pt"
          ? `  transferências mais antigas que a janela da RPC (7 dias): lidas do arquivo de eventos sha256 ${f.sha256.slice(0, 16)}... (ledgers ${f.fromLedger} a ${f.toLedger}), cada uma conferida contra a transação assinada e confirmada pela Horizon da testnet (sem confirmação, a transferência não é usada)`
          : `  transfers older than the RPC window (7 days): read from the event archive sha256 ${f.sha256.slice(0, 16)}... (ledgers ${f.fromLedger} to ${f.toLedger}), each checked against its signed transaction and confirmed by the testnet's Horizon (without that, the transfer is not used)`,
      ),
    ),
  );
}

/** The authority's pending request to move the notice date. */
export function printExtension(rv: Review, lang: Lang, say: Say = sayLine): void {
  const row = rowOf(say);
  const pt = lang === "pt";
  const x = rv.extension!;
  say(bold(pt ? `  Prorrogação pedida pela autoridade (ordem ${rv.id}):` : `  Extension requested by the authority (warrant ${rv.id}):`));
  row(pt ? "nova data" : "new notice", `${when(x.newNoticeAt, lang)} (${pt ? "hoje" : "now"} ${when(rv.warrant.noticeAt, lang)})`);
  row(pt ? "nova ordem" : "new order", `sha256 ${x.orderHash}${x.orderText ? `\n${PAD}${quoted(x.orderText)}` : ""}`);
  row(pt ? "votos" : "votes", `[${x.votes.join(",")}]${x.myVote ? (pt ? " (você já votou)" : " (you voted)") : ""}; ${pt ? "2 votos aplicam" : "2 votes apply it"}`);
  for (const c of x.checks) say(checkLine(okFail(c.ok, lang), pt ? c.pt : c.en));
  for (const n of x.notes) say(checkLine(pt ? "aviso" : "note", pt ? n.pt : n.en));
}

/** The question before approving a warrant; it says when approving also endorses its pending authority, and names it (audit G8). */
export function approveQuestion(rv: Review, lang: Lang): string {
  const endorses = rv.endorses ? { endorses: { label: rv.authority.label === null ? null : terminalLine(rv.authority.label), address: rv.authority.address } } : {};
  return terminalText(render(lang, { kind: "ask-approve", id: rv.id, ...endorses }));
}
