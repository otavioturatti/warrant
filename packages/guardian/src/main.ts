/**
 * npm run guardian [-- <command>]
 *
 * Without a command: the interactive mode for people who are not
 * programmers (Portuguese). It shows the status, does whatever is pending,
 * and for a warrant waiting for this guardian shows the review and asks.
 * The subcommands (English) are the ones of GUARDIAO-instrucoes-para-o-claude.md.
 */

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { RpcTransferLookup, WarrantClient, explorerAccount, explorerContract, fundWithFriendbot, instancePath, loadInstance, type DeployedInstance } from "@warrant/chain";

import { parseArgs, type Command } from "./args.js";
import { formatDuration } from "./duration.js";
import {
  NotAGuardianError,
  approveAndDeliver,
  approveExtension,
  guardianContext,
  rejectWarrant,
  reviewWarrant,
  runNext,
  runPending,
  statusReport,
  warrantWork,
  type GuardianContext,
  type Review,
} from "./guardian.js";
import { warrantHome } from "./home.js";
import { initIdentity, loadIdentity, cardOf, type Identity } from "./identity.js";
import { onceEach, render, when, type GuardianEvent, type Lang } from "./messages.js";
import { askText, askYesNo, bold, dim, green, okFail, red, say, warn, yellow } from "./ui.js";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const INTERACTIVE_WAIT = 60 * 60;

const HELP = `Warrant guardian (Stellar testnet only)

  npm run guardian                      interactive mode (Portuguese): shows the status,
                                        does what is pending and asks before approving
  npm run guardian -- init [--label X]  create your testnet account and X25519 key in
                                        ~/.warrant and print your guardian card
  npm run guardian -- status            the reference instance, your index, DKG and warrants
  npm run guardian -- next [--wait 15m] do what is pending: DKG rounds, the delivery after
                                        an approval, the trail at the notice date
  npm run guardian -- review <id>       who asks, legal basis hash, scope size, dates and
                                        the automatic checks (each ok or FAIL)
  npm run guardian -- approve <id>      vote yes, then deliver your encrypted partial
                                        (waits up to 15 min for a second approval; --wait)
  npm run guardian -- reject <id>       vote no
  npm run guardian -- extend <id>       approve the authority's request to move the notice
                                        date under a new order (review <id> shows it)
  npm run guardian -- --help            this text

Files: secrets only in ~/.warrant (WARRANT_HOME overrides), mode 600.
Instance: reference/testnet.json in this repository (WARRANT_INSTANCE overrides); git pull updates it.
Network: testnet RPC, Horizon and Friendbot only. In PowerShell, use npm.cmd if npm is blocked.`;

const emitter = (lang: Lang) => (e: GuardianEvent) => {
  const text = render(lang, e);
  const head = text.split("\n")[0]!;
  const rest = text.slice(head.length);
  const strong = ["dkg-done", "delivered", "trail-published"].includes(e.kind) ? green(head) : e.kind === "needs-decision" ? yellow(head) : head;
  say(`${strong}${rest}`);
};

interface Session {
  home: string;
  identity: Identity;
  instance: DeployedInstance;
  ctx: GuardianContext;
}

/** Loads identity and instance and finds this guardian; prints why not and returns null otherwise. */
async function connect(lang: Lang): Promise<Session | null> {
  const pt = lang === "pt";
  const home = warrantHome();
  const identity = loadIdentity(home);
  if (!identity) {
    say(pt ? "Você ainda não tem identidade de guardião neste computador." : `no guardian identity in ${home}: run npm run guardian -- init --label "<your name>"`);
    return null;
  }
  const path = instancePath(process.env, REPO_ROOT);
  const instance = loadInstance(path);
  if (!instance.deployed) {
    say(pt ? `Instância de referência: ainda não implantada (${path}).` : `reference instance: not deployed yet (${path})`);
    say(dim(instance.note));
    return null;
  }
  const chain = new WarrantClient(instance.contract, instance.deployedLedger);
  try {
    const ctx = await guardianContext({ home, identity, instance, chain, transfers: new RpcTransferLookup(instance.token) });
    return { home, identity, instance, ctx };
  } catch (err) {
    if (err instanceof NotAGuardianError) {
      say(red(pt ? `O seu endereço ${err.address} NÃO está entre os 3 guardiões da instância ${err.contract}.` : `your address ${err.address} is NOT one of the 3 guardians of the instance ${err.contract}.`));
      say(pt ? "Pare aqui e avise o Otávio (mande esta tela). Confira também se rodou git pull." : "Stop here and tell Otavio (send this output). Check that you ran git pull.");
      process.exitCode = 3;
      return null;
    }
    throw err;
  }
}

// ---------------------------------------------------------------- commands

async function cmdInit(label: string | undefined, lang: Lang): Promise<void> {
  const pt = lang === "pt";
  const home = warrantHome();
  const r = await initIdentity(home, { label, fund: fundWithFriendbot });
  if (r.created) say(pt ? `Identidade de guardião criada em ${home}.` : `guardian identity created in ${home}`);
  else say(pt ? `Identidade já existia em ${home}; nada foi recriado.` : `identity already in ${home}; reusing it (never a second identity)`);
  if (r.funding instanceof Error) {
    say(red(pt ? `O Friendbot falhou (${r.funding.message}). Espere alguns minutos e rode o mesmo comando de novo.` : `Friendbot failed (${r.funding.message}). Wait a few minutes and run init again; your identity is kept.`));
    process.exitCode = 2;
  } else {
    say(pt ? `Conta de testes ${r.funding === "funded" ? "criada pelo Friendbot" : "já existe"}: ${explorerAccount(r.identity.address)}` : `testnet account ${r.funding === "funded" ? "funded by Friendbot" : "already exists"}: ${explorerAccount(r.identity.address)}`);
  }
  say("");
  say(bold(r.card));
  say("");
  say(pt ? "Este cartão é público: mande ao Otávio. Não mande nada da pasta .warrant." : "This card is public: send it to Otavio. Never send anything from ~/.warrant.");
  if (!r.identity.label) {
    say(pt ? 'Sem nome no cartão (opcional): npm run guardian -- init --label "seu nome ou apelido", ou mande o nome junto com o cartão.' : 'No label on the card (optional): npm run guardian -- init --label "your name or nickname", or send the name with the card.');
  }
}

/** One aligned "label: value" line of status or review. */
const row = (label: string, value: string, width = 15) => say(`  ${`${label}:`.padEnd(width)}${value}`);

function printStatusHeader(s: Session, lang: Lang): void {
  const pt = lang === "pt";
  say(bold(pt ? "Warrant: guardião (testnet)" : "Warrant guardian (testnet)"));
  row(pt ? "pasta" : "home", s.home);
  row(pt ? "endereço" : "address", `${s.identity.address}${s.identity.label ? ` (${s.identity.label})` : ""}`);
  row(pt ? "instância" : "instance", `${s.instance.contract} ${dim(`(${s.instance.source})`)}`);
  say(`  ${" ".repeat(15)}${explorerContract(s.instance.contract)}`);
  row(pt ? "você é" : "you are", `${pt ? `guardião ${s.ctx.index} de 3` : `guardian ${s.ctx.index} of 3`}, auditor id ${s.instance.auditorId}`);
}

async function cmdStatus(lang: Lang): Promise<void> {
  const pt = lang === "pt";
  const s = await connect(lang);
  if (!s) {
    const id = loadIdentity(warrantHome());
    if (id) {
      say("");
      say(cardOf(id));
    }
    return;
  }
  printStatusHeader(s, lang);
  const r = await statusReport(s.ctx);
  if (r.suspended) say(red(pt ? "  SUSPENSO: uma violação sua foi gravada na rede." : "  SUSPENDED: a violation of yours is recorded on chain."));
  const d = r.dkg;
  const stage = d.phase === "Confirmed" ? "done" : "dkg";
  row(pt ? "etapa" : "stage", stage);
  row("dkg", `epoch ${d.epoch}, ${d.phase}; round 1 [${d.posted.join(",")}], round 2 [${d.shared.join(",")}], confirmed [${d.confirmed.join(",")}]`);
  if (r.groupKey) {
    row(pt ? "chave" : "group key", `${r.groupKey.slice(0, 16)}...${r.groupKey.slice(-8)}, ${pt ? "no registro" : "in registry"}: ${r.inRegistry ? (pt ? "sim" : "yes") : pt ? "não" : "no"}`);
    row(pt ? "sua parte" : "your share", `${r.shareMatches === null ? red(pt ? "AUSENTE neste computador" : "MISSING on this computer") : r.shareMatches ? green(pt ? "guardada, confere com K_i" : "stored, matches K_i") : red(pt ? "NÃO confere com K_i" : "does NOT match K_i")}`);
  }
  if (r.warrants.length === 0) row(pt ? "ordens" : "warrants", pt ? "nenhuma ainda" : "none yet");
  for (const w of r.warrants) {
    const st = w.status;
    say(
      `  #${w.id} ${st.state.padEnd(9)} approvals [${st.approvals.join(",")}] rejections [${st.rejections.join(",")}] delivered [${st.delivered.join(",")}] published [${st.published.join(",")}] violations ${st.violations}${w.myVote ? ` (you ${w.myVote})` : ""}`,
    );
    if (st.state === "Late") say(red(`     LATE: notice was ${when(st.noticeAt, lang)}; unpublished deliveries of guardians ${st.unpublished.join(" and ")}`));
  }
  const work = r.groupKey ? await warrantWork(s.ctx) : null;
  const reviewId = work ? (work.decide[0] ?? work.extend[0]) : undefined;
  const next = !r.groupKey ? "npm run guardian -- next --wait 15m" : reviewId !== undefined ? `npm run guardian -- review ${reviewId}` : work && (work.deliver.length || work.publish.length) ? "npm run guardian -- next" : null;
  if (next) row(pt ? "próximo passo" : "next step", next);
}

function printReview(rv: Review, lang: Lang): void {
  const pt = lang === "pt";
  const w = rv.warrant;
  const pad = " ".repeat(17);
  say(bold(pt ? `Ordem ${rv.id} (estado ${rv.status.state})` : `Warrant ${rv.id} (state ${rv.status.state})`));
  row(pt ? "quem pediu" : "authority", `${rv.authority.label ?? (pt ? "(nome não informado no arquivo da instância)" : "(label not in the instance file)")} ${dim(rv.authority.address)}`);
  row(pt ? "base legal" : "legal basis", `sha256 ${rv.legalBasis.hash}${rv.legalBasis.text ? `\n${pad}"${rv.legalBasis.text}"` : ""}`);
  row(pt ? "escopo" : "scope", rv.items === null ? red(pt ? "não abriu" : "did not open") : pt ? `${rv.items.length} transferência(s)` : `${rv.items.length} transfer(s)`);
  row(pt ? "pedido vence" : "expires", `${when(w.expiresAt, lang)} (${formatDuration(w.expiresAt - rv.now)})`);
  row(pt ? "data de aviso" : "notice date", `${when(w.noticeAt, lang)} (${formatDuration(w.noticeAt - rv.now)})`);
  row("sunset", w.sunsetAt === null ? (pt ? "nenhum" : "none") : when(w.sunsetAt, lang));
  row(
    pt ? "votos" : "votes",
    `${pt ? "aprovações" : "approvals"} [${w.approvals.join(",")}], ${pt ? "recusas" : "rejections"} [${w.rejections.join(",")}]${rv.myVote ? (pt ? ` (você: ${rv.myVote === "approved" ? "aprovou" : "recusou"})` : ` (you ${rv.myVote})`) : ""}`,
  );
  for (const x of rv.extensions) {
    row(pt ? "prorrogada" : "extended", `${when(x.previousNoticeAt, lang)} -> ${when(x.newNoticeAt, lang)}, ${pt ? "aprovada por" : "approved by"} [${x.approvers.join(",")}], ${pt ? "ordem" : "order"} sha256 ${x.orderHash}${x.orderText ? `\n${pad}"${x.orderText}"` : ""}`);
  }
  say(bold(pt ? "  Conferências automáticas:" : "  Automatic checks:"));
  for (const c of rv.checks) say(`    ${okFail(c.ok, lang).padEnd(6)} ${pt ? c.pt : c.en}`);
  if (rv.extension) printExtension(rv, lang);
}

/** The authority's pending request to move the notice date. */
function printExtension(rv: Review, lang: Lang): void {
  const pt = lang === "pt";
  const x = rv.extension!;
  const pad = " ".repeat(17);
  say(bold(pt ? `  Prorrogação pedida pela autoridade (ordem ${rv.id}):` : `  Extension requested by the authority (warrant ${rv.id}):`));
  row(pt ? "nova data" : "new notice", `${when(x.newNoticeAt, lang)} (${pt ? "hoje" : "now"} ${when(rv.warrant.noticeAt, lang)})`);
  row(pt ? "nova ordem" : "new order", `sha256 ${x.orderHash}${x.orderText ? `\n${pad}"${x.orderText}"` : ""}`);
  row(pt ? "votos" : "votes", `[${x.votes.join(",")}]${x.myVote ? (pt ? " (você já votou)" : " (you voted)") : ""}; ${pt ? "2 votos aplicam" : "2 votes apply it"}`);
  for (const c of x.checks) say(`    ${okFail(c.ok, lang).padEnd(6)} ${pt ? c.pt : c.en}`);
}

async function cmdReview(id: number, lang: Lang): Promise<Review | null> {
  const s = await connect(lang);
  if (!s) return null;
  const rv = await reviewWarrant(s.ctx, id);
  printReview(rv, lang);
  if (!rv.allOk) {
    say(red(lang === "pt" ? "  Alguma conferência falhou. Recomendação: recusar. Mande esta tela ao Otávio antes de decidir." : "  Some check FAILED. Recommendation: reject. Send this output to Otavio before deciding."));
    process.exitCode = 2;
  }
  return rv;
}

async function cmdNext(wait: number, lang: Lang): Promise<void> {
  const s = await connect(lang);
  if (!s) return;
  await runNext(s.ctx, { waitSeconds: wait, emit: emitter(lang) });
}

async function cmdApprove(id: number, wait: number, lang: Lang): Promise<void> {
  const s = await connect(lang);
  if (!s) return;
  await approveAndDeliver(s.ctx, id, { waitSeconds: wait, emit: emitter(lang) });
}

async function cmdExtend(id: number, lang: Lang): Promise<void> {
  const s = await connect(lang);
  if (!s) return;
  const rv = await reviewWarrant(s.ctx, id);
  if (rv.extension) printExtension(rv, lang);
  await approveExtension(s.ctx, id, emitter(lang));
}

async function cmdReject(id: number, lang: Lang): Promise<void> {
  const s = await connect(lang);
  if (!s) return;
  await rejectWarrant(s.ctx, id, emitter(lang));
}

/** npm run guardian: does whatever is pending, in Portuguese, asking before any decision. */
async function interactive(): Promise<void> {
  const lang: Lang = "pt";
  const home = warrantHome();
  if (!loadIdentity(home)) {
    say("Você ainda não tem identidade de guardião neste computador. Vou criar agora (só testnet, sem dinheiro).");
    const label = await askText("Seu nome ou apelido para o README (Enter para pular):");
    await cmdInit(label, lang);
    return;
  }
  const s = await connect(lang);
  if (!s) {
    const id = loadIdentity(home)!;
    say("");
    say("Seu cartão de guardião (público):");
    say(bold(cardOf(id)));
    return;
  }
  printStatusHeader(s, lang);
  say("");
  const emit = onceEach(emitter(lang));
  const pending = await runPending(s.ctx, { waitSeconds: INTERACTIVE_WAIT, emit: (e) => (e.kind === "needs-decision" || e.kind === "needs-extension" || e.kind === "nothing-to-do" ? undefined : emit(e)) });
  if (pending !== "done") {
    say("A chave dividida ainda não terminou. Rode o mesmo comando mais tarde: ele continua de onde parou.");
    return;
  }
  const work = await warrantWork(s.ctx);
  for (const id of work.decide) {
    say("");
    const rv = await reviewWarrant(s.ctx, id);
    printReview(rv, lang);
    say("");
    if (rv.allOk) {
      if (await askYesNo(render(lang, { kind: "ask-approve", id }))) {
        await approveAndDeliver(s.ctx, id, { waitSeconds: INTERACTIVE_WAIT, emit });
      } else if (await askYesNo("Registrar a RECUSA desta ordem na rede? (s/n)")) {
        await rejectWarrant(s.ctx, id, emit);
      } else {
        say("Nada foi feito. Rode o mesmo comando quando decidir.");
      }
    } else {
      say(red("Alguma conferência FALHOU. Recomendação: recusar. Mande esta tela ao Otávio antes de responder."));
      if (await askYesNo("Recusar esta ordem? (s/n)")) await rejectWarrant(s.ctx, id, emit);
      else say("Nada foi feito.");
    }
  }
  for (const id of work.extend) {
    say("");
    const rv = await reviewWarrant(s.ctx, id);
    printReview(rv, lang);
    say("");
    if (!rv.extension || rv.extension.myVote) continue;
    if (!rv.extension.allOk) {
      say(red("Alguma conferência da prorrogação FALHOU. Não aprove; mande esta tela ao Otávio."));
      continue;
    }
    if (await askYesNo(render(lang, { kind: "ask-extend", id }))) await approveExtension(s.ctx, id, emit);
    else say("Nada foi feito. Rode o mesmo comando quando decidir.");
  }
  const after = await warrantWork(s.ctx);
  if (work.decide.length === 0 && work.extend.length === 0 && after.deliver.length === 0 && after.publish.length === 0) {
    for (const p of after.publishLater) emit({ kind: "publish-later", id: p.id, at: p.at });
    for (const id of after.waitingApproval) emit({ kind: "waiting-approval", id });
    if (after.publishLater.length === 0 && after.waitingApproval.length === 0) emit({ kind: "nothing-to-do" });
  }
}

async function run(cmd: Command): Promise<void> {
  switch (cmd.command) {
    case "help":
      say(HELP);
      return;
    case "interactive":
      return interactive();
    case "init":
      return cmdInit(cmd.label, "en");
    case "status":
      return cmdStatus("en");
    case "next":
      return cmdNext(cmd.wait, "en");
    case "review":
      await cmdReview(cmd.id, "en");
      return;
    case "approve":
      return cmdApprove(cmd.id, cmd.wait, "en");
    case "reject":
      return cmdReject(cmd.id, "en");
    case "extend":
      return cmdExtend(cmd.id, "en");
  }
}

async function main(): Promise<void> {
  let cmd: Command;
  try {
    cmd = parseArgs(process.argv.slice(2), process.env);
  } catch (err) {
    warn(red(`error: ${(err as Error).message}`));
    process.exitCode = 64;
    return;
  }
  try {
    await run(cmd);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    warn(red(cmd.command === "interactive" ? `Erro: ${msg}` : `error: ${msg}`));
    warn(cmd.command === "interactive" ? "Mande esta tela ao Otávio (sem nada da pasta .warrant). Rodar de novo é seguro: o programa continua de onde parou." : "Send this output to Otavio (nothing from ~/.warrant). Running the command again is safe: it resumes.");
    process.exitCode = 1;
  }
}

await main();
