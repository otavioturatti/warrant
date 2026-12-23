/**
 * npm run guardian [-- <command>] [--lang en|pt]
 *
 * Without a command: the interactive mode for people who are not
 * programmers. It shows the status, does whatever is pending, and for a
 * warrant waiting for this guardian shows the review and asks.
 * The subcommands are the ones of the guardian guide for AI assistants.
 * One language per run (lang.ts): --lang, else WARRANT_LANG, else the system's.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  RpcTransferLookup,
  WarrantClient,
  errorMessage,
  explorerAccount,
  explorerContract,
  fundWithFriendbot,
  instancePath,
  loadInstance,
  parseCards,
  popBindings,
  proofText,
  readContractInstance,
  rpcServer,
  signClaim,
  tokenPins,
  warrantPins,
  type DeployedInstance,
  type RawEntries,
  type ReshareState,
} from "@warrant/chain";

import { parseArgs, type Command } from "./args.js";
import { formatDuration } from "./duration.js";
import {
  CancelledJoinError,
  DepartedError,
  NotAGuardianError,
  approveAndDeliver,
  approveExtension,
  approveReshare,
  consentReshare,
  guardianContext,
  proposeReshare,
  reshareAwaitsConsent,
  runReshare,
  rejectWarrant,
  reviewReshare,
  reviewWarrant,
  runNext,
  runPending,
  statusReport,
  warrantWork,
  type GuardianContext,
  type ReshareReview,
  type Review,
} from "./guardian.js";
import { reshareScreen } from "./reshare-view.js";
import { lockHome, warrantHome } from "./home.js";
import { askWarrant, decideApproval, decideExtension, reshareById, reshareFooter, reviewFooter, terminalAsker } from "./decide.js";
import { printArchive, printReview } from "./screens.js";
import { FallbackTransferLookup, archiveFor, rpcOldestLedger, type ArchiveTransferLookup } from "./archive.js";
import { initIdentity, loadIdentity, cardOf, type Identity } from "./identity.js";
import { contactFor, operatorContact, pickLang } from "./lang.js";
import { errorText, onceEach, render, when, type GuardianEvent, type Lang } from "./messages.js";
import { runBackup, runRestore } from "./keystore/backup.js";
import { keystoreLine, openKeystore } from "./keystore/session.js";
import { keystoreLabel, vaultFor } from "./keystore/vault.js";
import { askText, askYesNo, bold, dim, green, okFail, red, say, terminalLine, terminalText, warn, yellow } from "./ui.js";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const INTERACTIVE_WAIT = 60 * 60;

const HELP_EN = `Warrant guardian (Stellar testnet only)

  npm run guardian                      interactive mode: shows the status,
                                        does what is pending and asks before approving
  npm run guardian -- init [--label X]  create your testnet account and X25519 key in
                                        ~/.warrant and print your guardian card
  npm run guardian -- status            the reference instance, your index, DKG and warrants
  npm run guardian -- next [--wait 15m] do what is pending: DKG rounds (and, with the #983
                                        registry, the proof of possession of the key), the
                                        delivery after an approval, the trail at the notice date
  npm run guardian -- review <id>       who asks, legal basis hash, scope size, dates and
                                        the automatic checks (each ok or FAIL)
  npm run guardian -- approve <id>      shows the review and asks; then votes yes and delivers your
                                        encrypted partial (waits up to 15 min for a second approval;
                                        --wait). Without a terminal it only shows the review and the
                                        code to run approve <id> --confirm <code> with
  npm run guardian -- reject <id>       vote no
  npm run guardian -- extend <id>       shows the authority's request to move the notice date
                                        under a new order and asks before approving it (without
                                        a terminal: extend <id> --confirm <code>, as for approve)
  npm run guardian -- reshare --cards <file> --cards <file> --cards <file>
                                        propose replacing the guardians by these three cards
                                        (the same three: a refresh of the shares); the key stays
  npm run guardian -- reshare <id>      shows that replacement and asks before approving it (without
                                        a terminal: reshare <id> --confirm <code>, the code its screen
                                        and status show); your share is then dealt to the new
                                        guardians automatically, and only to the cards shown; a card
                                        that carries another x25519 key for an address that has one
                                        is refused (add --allow-key-change only once that guardian
                                        confirmed it by another channel)
  npm run guardian -- prove <github>    sign a text linking your guardian account to your GitHub
                                        account, for you to post there (no network, no vote)
  npm run guardian -- backup <file>     optional: a copy of your secret sealed with a passphrase,
                                        to restore on another computer or account
  npm run guardian -- restore <file>    put that copy back into ~/.warrant
  npm run guardian -- --help            this text

Language: --lang en or --lang pt (in PowerShell: --lang=en), else WARRANT_LANG, else the system's.
Files: secrets only in ~/.warrant (WARRANT_HOME overrides), mode 600, encrypted with a key that
       the system keystore keeps (WARRANT_KEYSTORE, see packages/guardian/README.md).
Instance: reference/testnet.json in this repository (WARRANT_INSTANCE overrides); git pull updates it.
Network: testnet RPC, Horizon and Friendbot only. In PowerShell, use npm.cmd if npm is blocked.`;

const HELP_PT = `Warrant: guardião (só na testnet da Stellar)

  npm run guardian                      modo simples: mostra a situação, faz o que estiver
                                        pendente e pergunta antes de aprovar
  npm run guardian -- init [--label X]  cria a sua conta de testes e a chave X25519 em
                                        ~/.warrant e mostra o seu cartão de guardião
  npm run guardian -- status            a instância de referência, o seu número, a DKG e as ordens
  npm run guardian -- next [--wait 15m] faz o que estiver pendente: rodadas da DKG (e, com o
                                        registro do #983, a prova de posse da chave), a entrega
                                        depois de uma aprovação, a trilha na data de aviso
  npm run guardian -- review <id>       quem pede, hash da base legal, tamanho do escopo, datas
                                        e as conferências automáticas (cada uma ok ou FALHOU)
  npm run guardian -- approve <id>      mostra a revisão e pergunta; depois vota sim e entrega a sua
                                        parcial cifrada (espera até 15 min por uma segunda aprovação;
                                        --wait). Sem terminal, só mostra a revisão e o código para
                                        rodar approve <id> --confirm <código>
  npm run guardian -- reject <id>       vota não
  npm run guardian -- extend <id>       mostra o pedido da autoridade de mudar a data de aviso
                                        com uma nova ordem e pergunta antes de aprovar (sem
                                        terminal: extend <id> --confirm <código>, como no approve)
  npm run guardian -- reshare --cards <arquivo> --cards <arquivo> --cards <arquivo>
                                        propõe trocar os guardiões por estes três cartões
                                        (os mesmos três: renova as partes); a chave não muda
  npm run guardian -- reshare <id>      mostra essa troca e pergunta antes de aprovar (sem terminal:
                                        reshare <id> --confirm <código>, o código que a tela dela e
                                        o status mostram); a sua parte é então redistribuída aos
                                        guardiões novos automaticamente, e só para os cartões
                                        mostrados; um cartão que traz outra chave x25519 para um
                                        endereço que já tem uma é recusado (use --allow-key-change
                                        só depois que esse guardião confirmar a chave por outro canal)
  npm run guardian -- prove <github>    assina um texto que liga a sua conta de guardião à sua conta
                                        do GitHub, para você postar lá (sem rede, sem voto)
  npm run guardian -- backup <arquivo>  opcional: uma cópia do seu segredo cifrada com uma senha,
                                        para restaurar em outro computador ou conta
  npm run guardian -- restore <arquivo> põe essa cópia de volta em ~/.warrant
  npm run guardian -- --help            este texto

Idioma: --lang pt ou --lang en (no PowerShell: --lang=pt), senão WARRANT_LANG, senão o do sistema.
Arquivos: segredos só em ~/.warrant (WARRANT_HOME muda o lugar), modo 600, cifrados com uma chave
          guardada pelo cofre do sistema (WARRANT_KEYSTORE, veja packages/guardian/README.md).
Instância: reference/testnet.json neste repositório (WARRANT_INSTANCE muda); git pull atualiza.
Rede: só RPC, Horizon e Friendbot da testnet. No PowerShell, use npm.cmd se o npm for bloqueado.`;

/** The operator's contact from the instance file (operator_contact), if any. */
function readContact(): string | null {
  try {
    const path = instancePath(process.env, REPO_ROOT);
    return existsSync(path) ? operatorContact(JSON.parse(readFileSync(path, "utf8"))) : null;
  } catch {
    return null;
  }
}

/** "the operator (contact)" in the run's language. */
const operator = (lang: Lang): string => terminalText(contactFor(lang, readContact()));

const emitter = (lang: Lang) => (e: GuardianEvent) => {
  const text = terminalText(render(lang, e, readContact()));
  const head = text.split("\n")[0]!;
  const rest = text.slice(head.length);
  const strong = ["dkg-done", "delivered", "trail-published"].includes(e.kind) ? green(head) : e.kind === "needs-decision" ? yellow(head) : e.kind === "dkg-dealer-unverified" ? red(head) : head;
  say(`${strong}${rest}`);
};

interface Session {
  home: string;
  identity: Identity;
  instance: DeployedInstance;
  ctx: GuardianContext;
  /** The token's event archive, for transfers older than the RPC window (null: none). */
  archive: ArchiveTransferLookup | null;
}

/**
 * Loads identity and instance and finds this guardian; prints why not and
 * returns null otherwise. With `allowDeparted` (next and the plain command), a
 * guardian that left gets a session for the trail of its earlier warrants.
 */
async function connect(lang: Lang, allowDeparted = false): Promise<Session | null> {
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
    say(dim(pt ? `Rode git pull quando ${operator(lang)} avisar que ela está pronta.` : terminalText(instance.note)));
    return null;
  }
  const chain = new WarrantClient(instance.contract, instance.deployedLedger);
  try {
    const archive = archiveFor(instance.token, process.env, REPO_ROOT);
    const rpcTransfers = new RpcTransferLookup(instance.token);
    const transfers = archive ? new FallbackTransferLookup(rpcTransfers, archive, rpcOldestLedger) : rpcTransfers;
    const pins = warrantPins(REPO_ROOT);
    // The token, registry and auditor id of the instance file are checked against the chain (review and deliver use them).
    const token = { read: (id: string) => readContractInstance(rpcServer() as unknown as RawEntries, id), pins: tokenPins(REPO_ROOT) };
    const ctx = await guardianContext({ home, identity, instance, chain, transfers, pinnedWasm: pins.map((p) => p.sha256), popBindings: popBindings(pins), allowDeparted, token });
    if (ctx.staleInstance) {
      const id = ctx.staleInstance.reshare;
      say(yellow(pt ? `A troca de guardiões ${id} foi cancelada, e o arquivo da instância ainda lista os guardiões novos dela. Este comando usa os guardiões do contrato. Avise ${operator(lang)}: npm run operator -- update-guardians grava de novo os guardiões de agora.` : `redistribution ${id} was cancelled, and the instance file still lists its new guardians. This command uses the contract's guardians. Tell ${operator(lang)}: npm run operator -- update-guardians writes the current guardians again.`));
    }
    // A guardian that left: exit code 3 only once runNext finds no trail left for it to publish.
    if (ctx.departed) say(yellow(errorText(lang, new DepartedError(identity.address, instance.contract, ctx.departed.at, ctx.departed.erased).message)));
    return { home, identity, instance, ctx, archive };
  } catch (err) {
    if (err instanceof DepartedError) {
      say(yellow(errorText(lang, err.message)));
      say(pt ? `A chave do grupo continua a mesma, com os guardiões novos. Se uma ordem da sua geração ainda tem trilha a publicar, npm run guardian -- next a publica e diz quando não resta mais nada.` : `The group key stays the same, with the new guardians. If a warrant of your generation still has a trail to publish, npm run guardian -- next publishes it and says when nothing more is left.`);
      process.exitCode = 3;
      return null;
    }
    if (err instanceof CancelledJoinError) {
      say(yellow(errorText(lang, err.message)));
      say(pt ? `Não há nada para você fazer nesta instância, a não ser que uma troca nova o inclua. Avise ${operator(lang)}.` : `There is nothing for you to do on this instance unless a new redistribution names you. Tell ${operator(lang)}.`);
      process.exitCode = 3;
      return null;
    }
    if (err instanceof NotAGuardianError) {
      say(red(pt ? `O seu endereço ${err.address} NÃO está entre os 3 guardiões da instância ${err.contract}.` : `your address ${err.address} is NOT one of the 3 guardians of the instance ${err.contract}.`));
      say(pt ? `Pare aqui e avise ${operator(lang)} (mande esta tela). Confira também se rodou git pull.` : `Stop here and tell ${operator(lang)} (send this output). Check that you ran git pull.`);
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
  const kept = keystoreLine(vaultFor(home).backend, lang);
  if (kept) say(kept);
  if (r.funding instanceof Error) {
    say(red(pt ? `O Friendbot falhou (${r.funding.message}). Espere alguns minutos e rode o mesmo comando de novo.` : `Friendbot failed (${r.funding.message}). Wait a few minutes and run init again; your identity is kept.`));
    process.exitCode = 2;
  } else {
    say(pt ? `Conta de testes ${r.funding === "funded" ? "criada pelo Friendbot" : "já existe"}: ${explorerAccount(r.identity.address)}` : `testnet account ${r.funding === "funded" ? "funded by Friendbot" : "already exists"}: ${explorerAccount(r.identity.address)}`);
  }
  say("");
  say(bold(r.card));
  say("");
  say(pt ? `Este cartão é público: mande para ${operator(lang)}. Não mande nada da pasta .warrant.` : `This card is public: send it to ${operator(lang)}. Never send anything from ~/.warrant.`);
  if (!r.identity.label) {
    say(pt ? 'Sem nome no cartão (opcional): npm run guardian -- init --label "seu nome ou apelido", ou mande o nome junto com o cartão.' : 'No label on the card (optional): npm run guardian -- init --label "your name or nickname", or send the name with the card.');
  }
}

/** Signs the text that links this guardian's account to a GitHub account; reads only the identity and the instance file. */
function cmdProve(github: string, lang: Lang): void {
  const pt = lang === "pt";
  const home = warrantHome();
  const identity = loadIdentity(home);
  if (!identity) {
    say(pt ? "Você ainda não tem identidade de guardião neste computador." : `no guardian identity in ${home}: run npm run guardian -- init --label "<your name>"`);
    process.exitCode = 3;
    return;
  }
  const instance = loadInstance(instancePath(process.env, REPO_ROOT));
  const me = instance.deployed ? instance.guardians.find((g) => g.address === identity.address) : undefined;
  if (!instance.deployed || !me) {
    say(red(pt ? `O seu endereço ${identity.address} NÃO está entre os guardiões da instância; nada foi assinado.` : `your address ${identity.address} is NOT one of the guardians of the instance; nothing was signed.`));
    process.exitCode = 3;
    return;
  }
  const proof = signClaim({ contract: instance.contract, index: me.index, account: identity.address, github }, identity.keypair);
  say(pt ? `Copie as 7 linhas abaixo e poste como comentário, com a conta ${github} do GitHub. Elas são públicas; o seu segredo não está nelas.` : `Copy the 7 lines below and post them as a comment, from the GitHub account ${github}. They are public; your secret is not in them.`);
  say("");
  say(proofText(proof));
}

/** One aligned "label: value" line of status or review. */
const row = (label: string, value: string, width = 15) => say(`  ${`${label}:`.padEnd(Math.max(width, label.length + 2))}${value}`);

function printStatusHeader(s: Session, lang: Lang): void {
  const pt = lang === "pt";
  say(bold(pt ? "Warrant: guardião (testnet)" : "Warrant guardian (testnet)"));
  row(pt ? "pasta" : "home", s.home);
  row(pt ? "endereço" : "address", `${s.identity.address}${s.identity.label ? ` (${terminalLine(s.identity.label)})` : ""}`);
  row(pt ? "instância" : "instance", `${s.instance.contract} ${dim(`(${s.instance.source})`)}`);
  say(`  ${" ".repeat(15)}${explorerContract(s.instance.contract)}`);
  const joining = s.ctx.joining;
  row(
    pt ? "você é" : "you are",
    `${joining ? (pt ? `guardião novo ${joining.index} de 3 (troca de guardiões ${joining.id} em andamento)` : `new guardian ${joining.index} of 3 (redistribution ${joining.id} in progress)`) : pt ? `guardião ${s.ctx.index} de 3` : `guardian ${s.ctx.index} of 3`}, auditor id ${s.instance.auditorId}`,
  );
  const kept = vaultFor(s.home).backend;
  if (kept) row(pt ? "segredo" : "secret", keystoreLabel(kept, lang));
}

/** A redistribution of the shares: who proposed and approved, who stays, leaves and joins, each new card with its x25519 key; the key does not change. */
function printReshare(s: Session, r: ReshareState, lang: Lang): ReshareReview {
  const v = reviewReshare(s.ctx, r);
  for (const line of reshareScreen(v, lang)) say(line);
  return v;
}

/** What to do when a card carries another x25519 key for an address that has one. */
const keyChangeAdvice = (id: number, lang: Lang): string =>
  red(
    lang === "pt"
      ? `Um cartão traz outra chave de cifra para um endereço que já tem uma: esta troca não é aprovada aqui. Só se o próprio guardião desse endereço confirmar a chave nova por outro canal: npm run guardian -- reshare ${id} --allow-key-change. Senão, avise ${operator(lang)}.`
      : `A card carries another encryption key for an address that already has one: this redistribution is not approved here. Only if that address's guardian confirms the new key by another channel: npm run guardian -- reshare ${id} --allow-key-change. Otherwise tell ${operator(lang)}.`,
  );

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
  const gen = await s.ctx.chain.generation();
  if (gen > 1) row(pt ? "geração" : "generation", pt ? `${gen} (guardiões trocados, mesma chave)` : `${gen} (guardians replaced, same key)`);
  const active = await s.ctx.chain.activeReshare();
  if (active) {
    printReshare(s, active, lang);
    for (const line of reshareFooter(s.ctx, active, lang)) say(dim(`  ${line}`));
  }
  if (s.ctx.joining) return;
  const r = await statusReport(s.ctx);
  if (r.suspended) say(red(pt ? "  SUSPENSO: uma violação sua foi gravada na rede." : "  SUSPENDED: a violation of yours is recorded on chain."));
  const d = r.dkg;
  // Bound mode: the key is final once the quorum proved possession of it to the registry.
  const stage = d.phase === "Confirmed" && r.popDone ? "done" : "dkg";
  row(pt ? "etapa" : "stage", stage);
  row(
    "dkg",
    pt
      ? `época ${d.epoch}, ${d.phase}; rodada 1 [${d.posted.join(",")}], rodada 2 [${d.shared.join(",")}], confirmados [${d.confirmed.join(",")}]`
      : `epoch ${d.epoch}, ${d.phase}; round 1 [${d.posted.join(",")}], round 2 [${d.shared.join(",")}], confirmed [${d.confirmed.join(",")}]`,
  );
  if (r.groupKey) {
    row(pt ? "chave" : "group key", `${r.groupKey.slice(0, 16)}...${r.groupKey.slice(-8)}, ${pt ? "no registro" : "in registry"}: ${r.inRegistry ? (pt ? "sim" : "yes") : pt ? "não" : "no"}`);
    row(pt ? "sua parte" : "your share", `${r.shareMatches === null ? red(pt ? "AUSENTE neste computador" : "MISSING on this computer") : r.shareMatches ? green(pt ? "guardada, confere com K_i" : "stored, matches K_i") : red(pt ? "NÃO confere com K_i" : "does NOT match K_i")}`);
  }
  if (r.mode === "Bound" && r.groupKey) row(pt ? "prova de posse" : "possession", popLine(r, lang));
  if (r.warrants.length === 0) row(pt ? "ordens" : "warrants", pt ? "nenhuma ainda" : "none yet");
  for (const w of r.warrants) {
    const st = w.status;
    say(
      pt
        ? `  #${w.id} ${st.state.padEnd(9)} aprovações [${st.approvals.join(",")}] recusas [${st.rejections.join(",")}] entregas [${st.delivered.join(",")}] publicados [${st.published.join(",")}] violações ${st.violations}${w.myVote ? ` (você: ${w.myVote === "approved" ? "aprovou" : "recusou"})` : ""}`
        : `  #${w.id} ${st.state.padEnd(9)} approvals [${st.approvals.join(",")}] rejections [${st.rejections.join(",")}] delivered [${st.delivered.join(",")}] published [${st.published.join(",")}] violations ${st.violations}${w.myVote ? ` (you ${w.myVote})` : ""}`,
    );
    if (st.state === "Late") {
      say(
        red(
          pt
            ? `     LATE: a data de aviso era ${when(st.noticeAt, lang)}; entregas não publicadas dos guardiões ${st.unpublished.join(" e ")}`
            : `     LATE: notice was ${when(st.noticeAt, lang)}; unpublished deliveries of guardians ${st.unpublished.join(" and ")}`,
        ),
      );
    }
  }
  const work = r.groupKey ? await warrantWork(s.ctx) : null;
  const reviewId = work ? (work.decide[0] ?? work.extend[0]) : undefined;
  const next = !r.groupKey || !r.popDone ? "npm run guardian -- next --wait 15m" : reviewId !== undefined ? `npm run guardian -- review ${reviewId}` : work && (work.deliver.length || work.publish.length) ? "npm run guardian -- next" : null;
  if (next) row(pt ? "próximo passo" : "next step", next);
}

/** Bound mode: where the threshold proof of possession of the key stands. */
function popLine(r: Awaited<ReturnType<typeof statusReport>>, lang: Lang): string {
  const pt = lang === "pt";
  const p = r.pop;
  if (r.popDone) return pt ? `completa, conferida pelo registro do #983${r.inRegistry ? "" : " (a chave ainda espera o registro)"}` : `complete, checked by the #983 registry${r.inRegistry ? "" : " (the key still waits for the registry)"}`;
  if (!p) return pt ? "ainda não aberta" : "not open yet";
  const list = (xs: number[]) => `[${xs.join(",")}]`;
  return pt
    ? `sessão ${p.session}; compromissos ${list(p.commitments.map((c) => c.guardian))}, assinantes ${list(p.signers)}, respostas ${list(p.responses.map((x) => x.guardian))}, de fora ${list(p.blamed)}`
    : `session ${p.session}; commitments ${list(p.commitments.map((c) => c.guardian))}, signers ${list(p.signers)}, responses ${list(p.responses.map((x) => x.guardian))}, left out ${list(p.blamed)}`;
}

async function cmdReview(id: number, lang: Lang): Promise<Review | null> {
  const s = await connect(lang);
  if (!s) return null;
  const rv = await reviewWarrant(s.ctx, id);
  printReview(rv, lang);
  printArchive(s.archive, lang);
  if (!rv.allOk) {
    say(red(lang === "pt" ? `  Alguma conferência falhou. Recomendação: recusar. Mande esta tela para ${operator(lang)} antes de decidir.` : `  Some check FAILED. Recommendation: reject. Send this output to ${operator(lang)} before deciding.`));
    process.exitCode = 2;
  }
  // How to approve by command after reading this, with the code bound to this screen (audit G7).
  for (const line of reviewFooter(s.ctx, rv, lang)) say(dim(line));
  return rv;
}

async function cmdNext(wait: number, lang: Lang): Promise<void> {
  const s = await connect(lang, true);
  if (!s) return;
  if ((await runNext(s.ctx, { waitSeconds: wait, emit: emitter(lang) })) === "nothing-left") process.exitCode = 3;
}

/** approve <id>: the review, then the guardian's yes (the question, or --confirm with the review's code), then the vote (audit G7). */
async function cmdApprove(id: number, wait: number, confirm: string | undefined, lang: Lang): Promise<void> {
  const s = await connect(lang);
  if (!s) return;
  const d = await decideApproval(s.ctx, id, lang, terminalAsker(lang, operator(lang)), confirm, s.archive);
  if (!d.act) {
    process.exitCode = d.exitCode;
    return;
  }
  await approveAndDeliver(s.ctx, id, { waitSeconds: wait, emit: emitter(lang), endorse: d.endorse, approval: d.approval });
}

/** extend <id>: the review with the extension, then the guardian's yes, then the vote (audit G7). */
async function cmdExtend(id: number, confirm: string | undefined, lang: Lang): Promise<void> {
  const s = await connect(lang);
  if (!s) return;
  const d = await decideExtension(s.ctx, id, lang, terminalAsker(lang, operator(lang)), confirm);
  if (!d.act) {
    process.exitCode = d.exitCode;
    return;
  }
  await approveExtension(s.ctx, id, emitter(lang), d.seen);
}

async function cmdReshare(cmd: ({ cards: string[] } | { id: number; confirm?: string }) & { allowKeyChange?: boolean }, lang: Lang): Promise<void> {
  const s = await connect(lang);
  if (!s) return;
  const emit = emitter(lang);
  const allowKeyChange = cmd.allowKeyChange === true;
  if ("cards" in cmd) {
    const cards = parseCards(cmd.cards.map((f) => readFileSync(f, "utf8")).join("\n"));
    if (cards.length !== 3) throw new Error(`need exactly 3 guardian cards, found ${cards.length}`);
    await proposeReshare(s.ctx, cards, emit, { allowKeyChange });
  } else {
    // The screen, then the guardian's yes (audit G7); without a terminal, only with that screen's --confirm code.
    // While voting the yes is the vote; while dealing, the agreement to deal this guardian's share (audit G6).
    const d = await reshareById(s.ctx, cmd.id, lang, terminalAsker(lang, operator(lang)), emit, { confirm: cmd.confirm, allowKeyChange });
    if (!d.act) {
      process.exitCode = d.exitCode;
      return;
    }
  }
  // The dealing of this guardian's share follows at once.
  await runReshare(s.ctx, { waitSeconds: 0, emit });
}

async function cmdReject(id: number, lang: Lang): Promise<void> {
  const s = await connect(lang);
  if (!s) return;
  await rejectWarrant(s.ctx, id, emitter(lang));
}

/** npm run guardian: does whatever is pending, asking before any decision. */
async function interactive(lang: Lang): Promise<void> {
  const pt = lang === "pt";
  const t = (ptText: string, enText: string) => (pt ? ptText : enText);
  const home = warrantHome();
  if (!loadIdentity(home)) {
    say(t("Você ainda não tem identidade de guardião neste computador. Vou criar agora (só testnet, sem dinheiro).", "There is no guardian identity on this computer yet. Creating it now (testnet only, no money)."));
    const label = await askText(t("Seu nome ou apelido para o README (Enter para pular):", "Your name or nickname for the README (Enter to skip):"));
    await cmdInit(label, lang);
    return;
  }
  const s = await connect(lang, true);
  if (!s) {
    const id = loadIdentity(home)!;
    say("");
    say(t("Seu cartão de guardião (público):", "Your guardian card (public):"));
    say(bold(cardOf(id)));
    return;
  }
  if (s.ctx.departed) {
    // A guardian that left: only the trail of its earlier warrants, then it is told nothing more is left.
    if ((await runNext(s.ctx, { waitSeconds: 0, emit: emitter(lang) })) === "nothing-left") process.exitCode = 3;
    return;
  }
  printStatusHeader(s, lang);
  say("");
  const emit = onceEach(emitter(lang));
  const quiet = ["needs-decision", "needs-extension", "needs-reshare-vote", "nothing-to-do"];
  const pending = await runPending(s.ctx, { waitSeconds: INTERACTIVE_WAIT, emit: (e) => (quiet.includes(e.kind) ? undefined : emit(e)) });
  if (pending !== "done") {
    say(t("A chave dividida ainda não terminou. Rode o mesmo comando mais tarde: ele continua de onde parou.", "The split key is not finished yet. Run the same command later: it continues where it stopped."));
    return;
  }
  // A redistribution of the shares waiting for this guardian's approval.
  const r = s.ctx.index > 0 ? await s.ctx.chain.activeReshare() : null;
  let reshareAsked = false;
  if (r && r.phase === "Voting" && !r.approvals.includes(s.ctx.index) && !s.ctx.guardians[s.ctx.index - 1]!.suspended) {
    reshareAsked = true;
    say("");
    const v = printReshare(s, r, lang);
    say("");
    if (v.keyChanged) say(keyChangeAdvice(r.id, lang));
    else if (await askYesNo(render(lang, { kind: "ask-reshare", id: r.id }), lang)) {
      await approveReshare(s.ctx, r.id, emit, { seen: r });
      await runReshare(s.ctx, { waitSeconds: 0, emit });
    } else say(t("Nada foi feito. Rode o mesmo comando quando decidir.", "Nothing was done. Run the same command when you decide."));
  } else if (r && (await reshareAwaitsConsent(s.ctx, r))) {
    // Dealing without this guardian's approval, and the new guardians wait for its share: one of the approvals is
    // from a guardian the redistribution removes (verification of Dec 20, N2). Asked as a vote is.
    reshareAsked = true;
    say("");
    const v = printReshare(s, r, lang);
    say("");
    if (v.keyChanged) say(keyChangeAdvice(r.id, lang));
    else if (await askYesNo(render(lang, { kind: "ask-reshare-deal", id: r.id }), lang)) {
      await consentReshare(s.ctx, r.id, emit, { seen: r });
      await runReshare(s.ctx, { waitSeconds: 0, emit });
    } else say(t("Nada foi feito. Rode o mesmo comando quando decidir.", "Nothing was done. Run the same command when you decide."));
  }
  if (s.ctx.index === 0) return;
  const work = await warrantWork(s.ctx);
  for (const id of work.decide) {
    say("");
    await askWarrant(s.ctx, id, lang, terminalAsker(lang, operator(lang)), emit, INTERACTIVE_WAIT);
  }
  for (const id of work.extend) {
    say("");
    const rv = await reviewWarrant(s.ctx, id);
    printReview(rv, lang);
    say("");
    if (!rv.extension || rv.extension.myVote) continue;
    if (!rv.extension.allOk) {
      say(red(t(`Alguma conferência da prorrogação FALHOU. Não aprove; mande esta tela para ${operator(lang)}.`, `Some check of the extension FAILED. Do not approve; send this output to ${operator(lang)}.`)));
      continue;
    }
    const seen = { newNoticeAt: rv.extension.newNoticeAt, orderHash: rv.extension.orderHash };
    if (await askYesNo(render(lang, { kind: "ask-extend", id }), lang)) await approveExtension(s.ctx, id, emit, seen);
    else say(t("Nada foi feito. Rode o mesmo comando quando decidir.", "Nothing was done. Run the same command when you decide."));
  }
  const after = await warrantWork(s.ctx);
  if (!reshareAsked && work.decide.length === 0 && work.extend.length === 0 && after.deliver.length === 0 && after.publish.length === 0) {
    for (const p of after.publishLater) emit({ kind: "publish-later", id: p.id, at: p.at });
    for (const id of after.publishUnrecorded) emit({ kind: "publish-unrecorded", id });
    for (const id of after.waitingApproval) emit({ kind: "waiting-approval", id });
    if (after.publishLater.length === 0 && after.waitingApproval.length === 0) emit({ kind: "nothing-to-do" });
  }
}

async function run(cmd: Command, lang: Lang): Promise<void> {
  // One guardian command at a time on a folder (audit G9); help reads nothing.
  const release = cmd.command === "help" ? () => {} : lockHome(warrantHome());
  try {
    await dispatch(cmd, lang);
  } finally {
    release();
  }
}

async function dispatch(cmd: Command, lang: Lang): Promise<void> {
  // Opens the encrypted secret files (and migrates a folder in clear text) before anything else.
  await openKeystore(warrantHome(), lang, cmd.command);
  switch (cmd.command) {
    case "help":
      say(lang === "pt" ? HELP_PT : HELP_EN);
      return;
    case "interactive":
      return interactive(lang);
    case "init":
      return cmdInit(cmd.label, lang);
    case "status":
      return cmdStatus(lang);
    case "next":
      return cmdNext(cmd.wait, lang);
    case "review":
      await cmdReview(cmd.id, lang);
      return;
    case "approve":
      return cmdApprove(cmd.id, cmd.wait, cmd.confirm, lang);
    case "reject":
      return cmdReject(cmd.id, lang);
    case "extend":
      return cmdExtend(cmd.id, cmd.confirm, lang);
    case "reshare":
      return cmdReshare(cmd, lang);
    case "prove":
      return cmdProve(cmd.github, lang);
    case "backup":
      return runBackup(warrantHome(), cmd.file, lang);
    case "restore":
      return runRestore(warrantHome(), cmd.file, lang);
  }
}

async function main(): Promise<void> {
  let cmd: Command;
  let lang: Lang = "en";
  try {
    const picked = pickLang(process.argv.slice(2), process.env);
    lang = picked.lang;
    cmd = parseArgs(picked.rest, process.env);
  } catch (err) {
    warn(red(`${lang === "pt" ? "erro" : "error"}: ${terminalText(errorText(lang, errorMessage(err)))}`));
    process.exitCode = 64;
    return;
  }
  try {
    await run(cmd, lang);
  } catch (err) {
    const msg = errorMessage(err);
    // A message may quote the network or a file: neutralized like any text someone else wrote (audit G5).
    warn(red(lang === "pt" ? `Erro: ${terminalText(errorText(lang, msg))}` : `error: ${terminalText(msg)}`));
    warn(
      lang === "pt"
        ? `Mande esta tela para ${operator(lang)} (sem nada da pasta .warrant). Rodar de novo é seguro: o programa continua de onde parou.`
        : `Send this output to ${operator(lang)} (nothing from ~/.warrant). Running the command again is safe: it resumes.`,
    );
    process.exitCode = 1;
  }
}

await main();
