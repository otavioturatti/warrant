/**
 * Everything the guardian command tells the person, in English or in
 * Portuguese (one language per run, see lang.ts). The phrases the guides
 * quote are fixed by a test: the Portuguese ones of passo-a-passo-guardiao.txt
 * and, in Portuguese runs too, the English ones that
 * the guardian guide for AI assistants quotes, in parentheses.
 */

import type { UnverifiedRound } from "@warrant/chain";

import { contactFor, type Lang } from "./lang.js";
import { KEYSTORE_ERRORS_PT } from "./keystore/messages.js";

export type { Lang } from "./lang.js";
export type DkgStep = "round1" | "round2" | "confirm" | "answer" | "resolve" | "timeout" | "pop1" | "pop2";
/** Bound mode: what this guardian sent for the proof of possession of the key. */
export type PopStepName = "commit" | "respond" | "restart";
/** What this guardian did, or waits for, in a redistribution of the shares. */
export type ReshareStep = "vote" | "deal" | "confirm" | "timeout";

export type GuardianEvent =
  | { kind: "dkg-acted"; step: DkgStep; link: string }
  | { kind: "dkg-complaint"; against: number; link: string }
  | { kind: "dkg-waiting"; step: DkgStep }
  /** A complaint by `by` left unanswered: this guardian already revealed a point of its polynomial (to `revealed`) in `epoch`. */
  | { kind: "dkg-answer-refused"; epoch: number; by: number; revealed: number }
  /** A complaint by `by` left unanswered: the RPC shows no transaction that guardian signed to file it (verification of Dec 20, K2 residue). */
  | { kind: "dkg-answer-unsigned"; epoch: number; by: number }
  /** The share `dealer` sent does not verify, but the RPC shows no round 1 and round 2 that dealer signed: no complaint yet (K2 residue). */
  | { kind: "dkg-complaint-unbacked"; epoch: number; dealer: number }
  /**
   * The share `dealer` sent does not verify, and the RPC shows its round authorized in a form this command cannot
   * verify (`why`): no confirmation, no complaint; the key of this epoch must not be used (verification of Dec 20, round 3d).
   */
  | { kind: "dkg-dealer-unverified"; contract: string; epoch: number; dealer: number; why: UnverifiedRound }
  | { kind: "dkg-done"; key: string; link: string }
  | { kind: "pop-acted"; step: PopStepName; session: number; link: string; silent: number[] }
  | { kind: "pop-blamed" }
  | { kind: "key-pending" }
  | { kind: "authority-endorsed"; id: number; link: string }
  | { kind: "voted"; id: number; approve: boolean; link: string }
  | { kind: "waiting-approval"; id: number }
  | { kind: "delivered"; id: number; link: string }
  | { kind: "revealed"; id: number; link: string }
  | { kind: "published"; id: number; guardian: number; link: string }
  | { kind: "trail-published"; id: number; link: string }
  | { kind: "bundle-unreadable"; id: number; guardian: number }
  | { kind: "warrant-error"; id: number; message: string }
  | { kind: "needs-decision"; id: number }
  | { kind: "publish-later"; id: number; at: number }
  | { kind: "publish-unrecorded"; id: number }
  /** endorses: approving also endorses this pending authority (audit G8). */
  | { kind: "ask-approve"; id: number; endorses?: { label: string | null; address: string } }
  | { kind: "needs-extension"; id: number; at: number }
  | { kind: "extension-voted"; id: number; applied: boolean; at: number; link: string }
  | { kind: "ask-extend"; id: number }
  | { kind: "reshare-proposed"; id: number; link: string }
  | { kind: "needs-reshare-vote"; id: number }
  | { kind: "ask-reshare"; id: number }
  | { kind: "reshare-voted"; id: number; link: string }
  | { kind: "reshare-acted"; step: ReshareStep; id: number; link: string }
  | { kind: "reshare-waiting"; step: ReshareStep; id: number }
  | { kind: "reshare-done"; generation: number; left: boolean; index: number; joined?: boolean }
  /** A current guardian without a share matching K_i: it does not deal; `joining`: it is one of the new guardians and gets a new share. */
  | { kind: "reshare-no-share"; id: number; joining: boolean }
  /**
   * A current guardian with a usable share that did not agree to this redistribution on this computer: it does not deal.
   * `needed`: it stays and the new guardians wait for its dealing (one approval is from a guardian being removed).
   */
  | { kind: "reshare-not-dealt"; id: number; needed?: boolean }
  /** npm run guardian: agree to redistribution `id` in its dealing phase and deal now (the new guardians wait for it). */
  | { kind: "ask-reshare-deal"; id: number }
  /** This guardian's address is new guardian `index` of redistribution `id` with an x25519 key that is not its own. */
  | { kind: "reshare-wrong-key"; id: number; index: number }
  /** `reshare <id>` in the dealing phase: the person agreed to deal with the cards shown. */
  | { kind: "reshare-consented"; id: number }
  /** A stored share did not match K_i: moved, unchanged, to `file`; this guardian gets a new share in redistribution `id`. */
  | { kind: "share-set-aside"; id: number; file: string; index: number }
  /** A guardian that left: no trail of its warrants is left to publish. */
  | { kind: "departed-done" }
  /** The redistribution step failed this run; deliveries and publications went on. */
  | { kind: "reshare-error"; message: string }
  | { kind: "nothing-to-do" };

/** Wraps an emitter so that one run of the command never says the same thing twice. */
export function onceEach(emit: (e: GuardianEvent) => void): (e: GuardianEvent) => void {
  const seen = new Set<string>();
  return (e) => {
    const key = JSON.stringify(e);
    if (seen.has(key)) return;
    seen.add(key);
    emit(e);
  };
}

const short = (hex: string) => `${hex.slice(0, 8)}...${hex.slice(-8)}`;
export const when = (unix: number, lang: Lang): string => {
  const d = new Date(unix * 1000);
  const s = d.toISOString().replace("T", " ").replace(/\.\d{3}Z$/, " UTC");
  return lang === "pt" ? s.replace(" UTC", " UTC") : s;
};

const STEP_EN: Record<DkgStep, string> = {
  round1: "round 1, commitments",
  round2: "round 2, sealed shares",
  confirm: "confirmations",
  answer: "answer to a complaint",
  resolve: "complaint decision",
  timeout: "deadline",
  pop1: "proof of possession, round 1",
  pop2: "proof of possession, round 2",
};
const STEP_PT: Record<DkgStep, string> = {
  round1: "rodada 1, compromissos",
  round2: "rodada 2, parcelas cifradas",
  confirm: "confirmações",
  answer: "resposta a uma reclamação",
  resolve: "decisão de uma reclamação",
  timeout: "prazo",
  pop1: "prova de posse, rodada 1",
  pop2: "prova de posse, rodada 2",
};

export function render(lang: Lang, ev: GuardianEvent, contact: string | null = null): string {
  const pt = lang === "pt";
  switch (ev.kind) {
    case "dkg-acted":
      if (ev.step === "round1") return pt ? `Rodada 1 da chave dividida enviada (compromissos e prova de conhecimento).\n  ${ev.link}` : `DKG round 1 posted: commitments and proof of knowledge.\n  ${ev.link}`;
      if (ev.step === "round2") return pt ? `Rodada 2 enviada: parcelas cifradas para os outros dois guardiões.\n  ${ev.link}` : `DKG round 2 posted: sealed shares for the other two guardians.\n  ${ev.link}`;
      if (ev.step === "answer")
        return pt
          ? `Reclamação contra você respondida: a parcela foi revelada e o contrato a conferiu contra os seus compromissos.\n  ${ev.link}`
          : `Complaint against you answered: the share was revealed and the contract checked it against your commitments.\n  ${ev.link}`;
      if (ev.step === "resolve")
        return pt
          ? `O guardião acusado não respondeu em um dia: o contrato o tirou da chave.\n  ${ev.link}`
          : `The accused guardian did not answer within a day: the contract left it out of the key.\n  ${ev.link}`;
      if (ev.step === "timeout")
        return pt
          ? `A cerimônia ficou parada por mais de um dia: quem não fez a sua parte saiu da chave, e os outros seguem.\n  ${ev.link}`
          : `The DKG stood still for more than a day: the guardians that did not take their step left the key, and the others go on.\n  ${ev.link}`;
      return pt ? `Parcelas recebidas conferidas contra os compromissos e confirmadas.\n  ${ev.link}` : `Shares received, checked against the commitments, and confirmed.\n  ${ev.link}`;
    case "dkg-complaint":
      return pt
        ? `A parcela do guardião ${ev.against} não confere. Reclamação registrada; ele tem um dia para revelar a parcela na rede, e sai da chave se ela não conferir com os compromissos dele ou se não responder.\n  ${ev.link}`
        : `The share from guardian ${ev.against} does not verify. Complaint recorded; it has a day to reveal the share on chain, and leaves the key if the share does not match its commitments or if it does not answer.\n  ${ev.link}`;
    case "dkg-waiting":
      return pt
        ? `aguardando os outros guardiões (waiting for other guardians): ${STEP_PT[ev.step]}`
        : `waiting for other guardians (${ev.step === "pop1" || ev.step === "pop2" ? STEP_EN[ev.step] : `DKG ${STEP_EN[ev.step]}`})`;
    case "dkg-answer-refused":
      return pt
        ? `O guardião ${ev.by} reclama contra você na época ${ev.epoch}, mas este computador já revelou um ponto do seu polinômio (ao guardião ${ev.revealed}): um segundo o tornaria público, então não responde. Sem resposta, o contrato deixa a sua rodada fora da chave e os outros dois a fazem. Avise o operador da instância.`
        : `guardian ${ev.by} complains against you in epoch ${ev.epoch}, but this computer already revealed a point of its polynomial (to guardian ${ev.revealed}): a second one would make it public, so it does not answer. Unanswered, the contract leaves your round out of the key and the other two make it. Tell the operator of the instance.`;
    case "dkg-answer-unsigned":
      return pt
        ? `O guardião ${ev.by} reclama contra você na época ${ev.epoch}, mas este computador não encontra nenhuma transação assinada pelo guardião ${ev.by} que a tenha registrado: não responde. Responder revela em claro um ponto do seu polinômio, e as reclamações vêm da RPC, que pode inventar uma. Se a reclamação for real, a transação aparece numa próxima execução e a resposta sai então; sem resposta por um dia, o contrato deixa a sua rodada fora da chave e os outros dois a fazem. Se isso continuar, a RPC pode não estar dizendo a verdade: avise o operador da instância.`
        : `guardian ${ev.by} complains against you in epoch ${ev.epoch}, but this computer finds no transaction guardian ${ev.by} signed to file it: it does not answer. Answering reveals a point of your polynomial in clear, and the complaints come from the RPC, which can make one up. If the complaint is real, its transaction shows up on a later run and the answer goes out then; unanswered for a day, the contract leaves your round out of the key and the other two make it. If this goes on, the RPC may not be telling the truth: tell the operator of the instance.`;
    case "dkg-complaint-unbacked":
      return pt
        ? `A parte que o guardião ${ev.dealer} enviou a você na época ${ev.epoch} não confere neste computador, mas ele não encontra rodada 1 e rodada 2 assinadas pelo guardião ${ev.dealer}: não registra reclamação só com a palavra da rede, porque uma reclamação faz o guardião ${ev.dealer} revelar em claro um ponto do seu polinômio. Este comando procura de novo a cada volta: uma rodada recém-postada pode demorar a aparecer na RPC. Se isso continuar, a RPC pode não estar dizendo a verdade: avise o operador da instância.`
        : `the share guardian ${ev.dealer} sent you does not verify on this computer, but it finds no round 1 and round 2 that guardian ${ev.dealer} signed: it files no complaint on the network's word alone, since a complaint makes guardian ${ev.dealer} reveal a point of its polynomial in clear. This command looks again on each pass: a round just posted can take a moment to show up on the RPC. If this goes on, the RPC may not be telling the truth: tell the operator of the instance.`;
    case "dkg-dealer-unverified": {
      const why = {
        unreadable: pt ? "a transação não é lida pelo SDK deste comando, num formato mais novo" : "the transaction does not parse with this command's SDK, in a newer format",
        source: pt ? `a conta do guardião ${ev.dealer} é a origem, mas a transação não foi assinada pela chave dela` : `guardian ${ev.dealer}'s account is the source, but its own key did not sign the transaction`,
        entry: pt ? `uma entrada de autorização do endereço do guardião ${ev.dealer} para essa mesma chamada não confere com a chave do endereço, ou expirou` : `an authorization entry of guardian ${ev.dealer}'s address for that very call does not verify with the address's own key, or expired`,
        other: pt
          ? `a transação por trás do evento da rodada não é uma chamada que este comando consiga verificar como do guardião ${ev.dealer}: uma chamada por dentro de um contrato, outra época, outro signatário`
          : `the transaction behind its round event is not a call this command can verify as guardian ${ev.dealer}'s own: a call through a contract, another epoch, another signer`,
      }[ev.why];
      return pt
        ? `A rodada do guardião ${ev.dealer} está na rede, mas este computador não consegue verificar que foi assinada pela chave do próprio guardião ${ev.dealer}: ou o guardião ${ev.dealer} ou a RPC que este computador lê está trapaceando. Se a chave da época ${ev.epoch} for criada sem este computador, não a use; confira as transações da rodada do guardião ${ev.dealer} (contrato ${ev.contract}, época ${ev.epoch}, repartidor ${ev.dealer}: os eventos dkg_round1 e dkg_round2) em outra RPC ou no Horizon antes de refazer a instância sem o guardião ${ev.dealer}. A parte que ele enviou a você não confere, e a rodada dele vem autorizada de um jeito que este comando não verifica (${why}). Este computador não confirma a chave e não registra reclamação, porque uma reclamação faria o guardião ${ev.dealer} revelar em claro um ponto do seu polinômio. Avise o operador da instância.`
        : `Guardian ${ev.dealer}'s round is on the network but this computer cannot verify it was signed by guardian ${ev.dealer}'s own key: either guardian ${ev.dealer} or the RPC this computer reads is cheating. If the key of epoch ${ev.epoch} is created without this computer, do not use it; check guardian ${ev.dealer}'s round transactions (contract ${ev.contract}, epoch ${ev.epoch}, dealer ${ev.dealer}: the dkg_round1 and dkg_round2 events) on another RPC or on Horizon before you redeploy the instance without guardian ${ev.dealer}. The share it sent you does not verify, and its round comes authorized in a way this command cannot verify (${why}). This computer does not confirm the key and files no complaint, since a complaint would make guardian ${ev.dealer} reveal a point of its polynomial in clear. Tell the operator of the instance.`;
    }
    case "dkg-done":
      return pt ? `chave do grupo criada (group key created): ${short(ev.key)}\n  ${ev.link}` : `group key created: ${short(ev.key)}\n  ${ev.link}`;
    case "pop-acted":
      if (ev.step === "commit")
        return pt
          ? `Prova de posse da chave, rodada 1 (sessão ${ev.session}): compromissos de nonce enviados.\n  ${ev.link}`
          : `Proof of possession of the key, round 1 (session ${ev.session}): nonce commitments posted.\n  ${ev.link}`;
      if (ev.step === "respond")
        return pt
          ? `Prova de posse da chave, rodada 2 (sessão ${ev.session}): resposta parcial enviada; o contrato a conferiu com a sua parte pública K_i.\n  ${ev.link}`
          : `Proof of possession of the key, round 2 (session ${ev.session}): partial response posted; the contract checked it against your public share K_i.\n  ${ev.link}`;
      return pt
        ? `A sessão ${ev.session} da prova de posse ficou parada por mais de uma hora: nova sessão aberta.${ev.silent.length ? ` O guardião ${ev.silent.join(" e ")} se comprometeu e não respondeu, e fica de fora desta nova sessão.` : ""}\n  ${ev.link}`
        : `Proof of possession session ${ev.session} stood still for more than an hour: a new session is open.${ev.silent.length ? ` Guardian ${ev.silent.join(" and ")} committed and did not answer, and sits out this new session.` : ""}\n  ${ev.link}`;
    case "pop-blamed":
      return pt
        ? "O contrato deixou você de fora da prova de posse por enquanto: uma resposta errada deixa você de fora até o fim desta prova, e o silêncio depois do seu compromisso só na sessão seguinte. Os outros dois guardiões podem terminá-la; a sua parte da chave continua valendo para as ordens."
        : "The contract left you out of the proof of possession for now: a wrong response keeps you out for the rest of this proof, silence after your commitment only for the next session. The other two guardians can finish it; your share still counts for warrants.";
    case "key-pending":
      return pt
        ? `Prova de posse completa, mas o registro de auditores ainda não aceitou a chave. Avise ${contactFor(lang, contact)}: falta vincular este contrato ao auditor no registro (bind_auditor) e rodar npm run operator -- finalize-key.`
        : `Proof of possession complete, but the auditor registry has not taken the key yet. Tell ${contactFor(lang, contact)}: the registry must bind this contract to the auditor id (bind_auditor), then npm run operator -- finalize-key writes the key.`;
    case "authority-endorsed":
      return pt ? `Autoridade da ordem ${ev.id} endossada (primeira ordem dela).\n  ${ev.link}` : `Authority of warrant ${ev.id} endorsed (its first warrant).\n  ${ev.link}`;
    case "voted":
      if (ev.approve) return pt ? `Voto de aprovação da ordem ${ev.id} gravado.\n  ${ev.link}` : `Approval of warrant ${ev.id} recorded.\n  ${ev.link}`;
      return pt ? `Recusa da ordem ${ev.id} gravada.\n  ${ev.link}` : `Rejection of warrant ${ev.id} recorded.\n  ${ev.link}`;
    case "waiting-approval":
      return pt
        ? `Ordem ${ev.id}: aguardando a aprovação de outro guardião para entregar. Pode deixar esperando ou rodar o mesmo comando mais tarde.`
        : `warrant ${ev.id}: waiting for other guardians (a second approval) before delivering. Run npm run guardian -- next later to deliver.`;
    case "delivered":
      return pt ? `entrega gravada (delivery recorded): ordem ${ev.id}\n  ${ev.link}` : `delivery recorded: warrant ${ev.id}\n  ${ev.link}`;
    case "revealed":
      return pt ? `Escopo da ordem ${ev.id} revelado na rede.\n  ${ev.link}` : `Scope of warrant ${ev.id} revealed on chain.\n  ${ev.link}`;
    case "published":
      return pt ? `Pacote do guardião ${ev.guardian} publicado (ordem ${ev.id}).\n  ${ev.link}` : `Bundle of guardian ${ev.guardian} published (warrant ${ev.id}).\n  ${ev.link}`;
    case "trail-published":
      return pt ? `trilha publicada (trail published): ordem ${ev.id}\n  ${ev.link}` : `trail published: warrant ${ev.id}\n  ${ev.link}`;
    case "bundle-unreadable":
      return pt
        ? `Ordem ${ev.id}: o pacote do guardião ${ev.guardian} não abre com a sua chave, ou não confere com o compromisso dele na rede. Ele não foi publicado; os outros foram. Avise o operador.`
        : `warrant ${ev.id}: the bundle of guardian ${ev.guardian} does not open with your key, or does not match its commitment on chain. It was not published; the others were. Tell the operator.`;
    case "warrant-error":
      return pt ? `Ordem ${ev.id}: ${errorText(lang, ev.message)}` : `warrant ${ev.id}: ${ev.message}`;
    case "needs-decision":
      return pt
        ? `A ordem ${ev.id} espera a sua decisão: npm run guardian -- review ${ev.id}, depois approve ${ev.id} ou reject ${ev.id} (ou só npm run guardian, que pergunta).`
        : `warrant ${ev.id} awaits your decision: npm run guardian -- review ${ev.id}, then approve ${ev.id} or reject ${ev.id}`;
    case "publish-later":
      return pt
        ? `A trilha da ordem ${ev.id} pode ser publicada a partir de ${when(ev.at, lang)}. Rode o mesmo comando depois disso.`
        : `the trail of warrant ${ev.id} can be published from ${when(ev.at, lang)}. Run npm run guardian -- next after that.`;
    case "publish-unrecorded":
      return pt
        ? `A rede mostra a ordem ${ev.id} aprovada e entregue por você, mas este computador não tem registro de que você aprovou a ordem ${ev.id} neste computador (ou a rede a mostra com outro escopo ou outra autoridade): ele não publica o escopo dela pela palavra da rede. Outro guardião que a entregou a publica na data de aviso. Se você a aprovou aqui, avise o operador da instância.`
        : `the network shows warrant ${ev.id} approved and delivered by you, but there is no record that you approved warrant ${ev.id} on this computer (or the network shows it with another scope or authority): this computer does not publish its scope on the network's word. Another guardian that delivered it publishes it at the notice date. If you did approve it here, tell the operator of the instance.`;
    case "ask-approve": {
      if (!ev.endorses) return pt ? "Aprovar esta ordem? (s/n)" : "Approve this warrant? (y/n)";
      const who = ev.endorses.label !== null ? `"${ev.endorses.label}" (${ev.endorses.address})` : ev.endorses.address;
      return pt
        ? `Aprovar esta ordem? Aprovar também endossa a autoridade ${who} na rede: responda s só se você confirmou, por um canal seu, que esta conta é dessa autoridade. (s/n)`
        : `Approve this warrant? Approving also endorses the authority ${who} on chain: answer y only if you confirmed, through a channel of your own, that this account is that authority's. (y/n)`;
    }
    case "needs-extension":
      return pt
        ? `A autoridade pediu para prorrogar a data de aviso da ordem ${ev.id} para ${when(ev.at, lang)}. Espera a sua decisão.`
        : `warrant ${ev.id}: the authority asks to move the notice date to ${when(ev.at, lang)}: npm run guardian -- review ${ev.id}, then npm run guardian -- extend ${ev.id} to approve`;
    case "extension-voted":
      if (ev.applied) {
        return pt
          ? `Prorrogação aplicada: a data de aviso da ordem ${ev.id} passou para ${when(ev.at, lang)}.\n  ${ev.link}`
          : `extension applied: notice date moved to ${when(ev.at, lang)} (warrant ${ev.id}).\n  ${ev.link}`;
      }
      return pt
        ? `Voto na prorrogação da ordem ${ev.id} gravado; aguardando o voto de outro guardião.\n  ${ev.link}`
        : `Extension vote for warrant ${ev.id} recorded; waiting for other guardians (a second vote applies it).\n  ${ev.link}`;
    case "ask-extend":
      return pt ? "Aprovar esta prorrogação? (s/n)" : "Approve this extension? (y/n)";
    case "reshare-proposed":
      return pt
        ? `Troca de guardiões ${ev.id} proposta (a sua aprovação já conta); falta a aprovação de mais um guardião atual.\n  ${ev.link}`
        : `redistribution ${ev.id} proposed (your approval counts); one more current guardian must approve it.\n  ${ev.link}`;
    case "needs-reshare-vote":
      return pt
        ? `Uma troca de guardiões (${ev.id}) espera a sua decisão: rode npm run guardian, que mostra os guardiões novos e pergunta.`
        : `redistribution ${ev.id} awaits your decision: npm run guardian -- status shows the new guardians, then npm run guardian -- reshare ${ev.id} to approve`;
    case "ask-reshare":
      return pt ? "Aprovar a troca dos guardiões? (s/n)" : "Approve replacing the guardians? (y/n)";
    case "reshare-voted":
      return pt ? `Aprovação da troca de guardiões ${ev.id} gravada.\n  ${ev.link}` : `Approval of redistribution ${ev.id} recorded.\n  ${ev.link}`;
    case "reshare-acted":
      if (ev.step === "deal")
        return pt
          ? `Troca de guardiões ${ev.id}: a sua parte da chave foi redistribuída, cifrada para cada guardião novo (o contrato conferiu que ela é a sua K_i).\n  ${ev.link}`
          : `redistribution ${ev.id}: your share dealt to the new guardians, sealed to each (the contract checked it is your K_i).\n  ${ev.link}`;
      if (ev.step === "confirm")
        return pt
          ? `Troca de guardiões ${ev.id}: as parcelas recebidas conferem com os compromissos; a sua parte nova foi calculada e confirmada.\n  ${ev.link}`
          : `redistribution ${ev.id}: subshares received and checked against the commitments; your new share computed and confirmed.\n  ${ev.link}`;
      return pt
        ? `Troca de guardiões ${ev.id}: ficou parada por mais de um dia e foi cancelada; os guardiões de agora continuam.\n  ${ev.link}`
        : `redistribution ${ev.id} stood still for more than a day and was cancelled; the current guardians stay.\n  ${ev.link}`;
    case "reshare-waiting":
      return pt
        ? `aguardando os outros guardiões (waiting for other guardians): troca de guardiões ${ev.id}, ${{ vote: "segunda aprovação", deal: "parcelas dos guardiões atuais", confirm: "confirmações dos guardiões novos", timeout: "prazo" }[ev.step]}`
        : `waiting for other guardians (redistribution ${ev.id}: ${{ vote: "a second approval", deal: "dealings of the current guardians", confirm: "confirmations of the new guardians", timeout: "deadline" }[ev.step]})`;
    case "reshare-done":
      if (ev.joined)
        return pt
          ? `guardiões trocados, mesma chave (guardians replaced, same key): geração ${ev.generation}; você entrou como guardião ${ev.index}, com a sua parte da mesma chave.`
          : `guardians replaced, same key: generation ${ev.generation}; you joined as guardian ${ev.index}, with your own share of the same key.`;
      if (ev.left)
        return pt
          ? `guardiões trocados, mesma chave (guardians replaced, same key): você não está no grupo novo, e a sua parte antiga foi apagada deste computador.`
          : `guardians replaced, same key: you are not in the new set, and your old share was erased from this computer.`;
      return pt
        ? `guardiões trocados, mesma chave (guardians replaced, same key): geração ${ev.generation}; você é o guardião ${ev.index}, e a sua parte antiga foi apagada deste computador.`
        : `guardians replaced, same key: generation ${ev.generation}; you are guardian ${ev.index}, and your old share was erased from this computer.`;
    case "reshare-no-share":
      if (ev.joining)
        return pt
          ? `Troca de guardiões ${ev.id}: este computador não tem uma parte que confira com a sua K_i, então não redistribui nada; os outros dois guardiões redistribuem, e você recebe uma parte nova como guardião novo. Rode npm run guardian -- next de novo depois que eles redistribuírem: se um deles sai, os outros guardiões novos esperam a sua confirmação, que vem primeiro.`
          : `redistribution ${ev.id}: this computer has no share matching your K_i, so it deals nothing; the other two guardians deal, and you receive a new share as a new guardian. Run npm run guardian -- next again once they dealt: if one of them leaves, the other new guardians wait for your confirmation, which comes first.`;
      return pt
        ? `Troca de guardiões ${ev.id}: este computador não tem uma parte que confira com a sua K_i, então não redistribui nada; os outros dois guardiões redistribuem (2 de 3 ainda funcionam). Avise o operador da instância.`
        : `redistribution ${ev.id}: this computer has no share matching your K_i, so it deals nothing; the other two guardians deal (2 of 3 still work). Tell the operator of the instance.`;
    case "reshare-not-dealt":
      if (ev.needed)
        return pt
          ? `Troca de guardiões ${ev.id}: os guardiões novos esperam a sua parte, e ela não foi redistribuída, porque você não aprovou esta troca neste computador (uma das aprovações é de um guardião que ela remove). Sem a sua parte a troca não termina e é cancelada depois de um dia sem progresso. Se você concorda com ela, rode npm run guardian (ou npm run guardian -- reshare ${ev.id}), confira os cartões novos e concorde em redistribuir agora.`
          : `redistribution ${ev.id}: the new guardians wait for your dealing, and it is not dealt, because you did not approve this redistribution on this computer (one of its approvals is from a guardian it removes). Without your dealing it does not complete, and it is cancelled after a day without progress. If you agree with it, run npm run guardian (or npm run guardian -- reshare ${ev.id}), check the new cards, and agree to deal now.`;
      return pt
        ? `Troca de guardiões ${ev.id}: você não aprovou esta troca neste computador, então a sua parte não é redistribuída; outros dois guardiões redistribuem sem ela. Se um deles não redistribuir, npm run guardian -- reshare ${ev.id} mostra os cartões novos e redistribui a sua parte depois que você conferir.`
        : `redistribution ${ev.id}: you did not approve it on this computer, so your share is not dealt; two other guardians deal without it. If one of them does not deal, npm run guardian -- reshare ${ev.id} shows the new cards and deals your share once you checked them.`;
    case "ask-reshare-deal":
      return pt ? "Concordar com esta troca e redistribuir a sua parte agora? (s/n)" : "Agree with this redistribution and deal your share now? (y/n)";
    case "reshare-wrong-key":
      return pt
        ? `Troca de guardiões ${ev.id}: o seu endereço aparece como guardião novo ${ev.index} com uma chave x25519 que NÃO é a sua; quem tem essa chave abriria as parcelas mandadas para você. Não aprove esta troca e avise os outros guardiões e o operador.`
        : `redistribution ${ev.id}: your address is new guardian ${ev.index} with an x25519 key that is NOT yours; whoever holds that key would open the subshares sent to you. Do not approve it, and tell the other guardians and the operator.`;
    case "reshare-consented":
      return pt
        ? `Troca de guardiões ${ev.id}: a sua concordância com estes cartões foi gravada neste computador; a sua parte é redistribuída para eles.`
        : `redistribution ${ev.id}: your consent to these cards is recorded on this computer; your share is dealt to them.`;
    case "share-set-aside":
      return pt
        ? `Troca de guardiões ${ev.id}: a parte deste computador não confere com a sua K_${ev.index} na rede (uma cópia de segurança de antes de uma troca?), então não é usada e foi guardada, sem mudança, como ${ev.file} até a sua parte nova estar na rede; você recebe uma parte nova como guardião novo.`
        : `redistribution ${ev.id}: the share on this computer does not match your K_${ev.index} on chain (a backup made before a redistribution?), so it is not used and was kept, unchanged, as ${ev.file} until your new share is on chain; you receive a new share as a new guardian.`;
    case "reshare-error":
      return pt
        ? `Troca de guardiões: ${errorText("pt", ev.message)} (as entregas e publicações continuam).`
        : `redistribution: ${ev.message} (deliveries and publications go on).`;
    case "departed-done":
      return pt
        ? "A chave do grupo continua a mesma, com os guardiões novos. Nenhuma trilha das ordens da sua geração falta publicar: não há mais nada para você fazer nesta instância."
        : "The group key stays the same, with the new guardians. No trail of your generation's warrants is left to publish: there is nothing more for you to do on this instance.";
    case "nothing-to-do":
      return pt ? `Nada pendente agora. Rode o mesmo comando quando ${contactFor(lang, contact)} avisar.` : `nothing to do now. Run the same command when ${contactFor(lang, contact)} says so.`;
  }
}

const RECOVERY_PT = 'Para ter uma parte nova, dois guardiões atuais o nomeiam de novo com o seu cartão numa troca de guardiões, e este comando a recebe (docs/KEY_LIFECYCLE.md, "Lose one share").';

const checksFailed = (n: string, adjective = ""): string =>
  n === "1" ? `1 checagem${adjective ? ` ${adjective}` : ""} falhou` : `${n} checagens${adjective ? ` ${adjective}s` : ""} falharam`;

/** The guardian's own errors, in Portuguese. Anything else (the network, the contract) keeps its text and says it is technical text in English. */
const ERRORS_PT: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
  ...KEYSTORE_ERRORS_PT,
  [
    /^another guardian command is running with (.+) \(process (\d+)(?: on (.+))?, started (.+)\): wait for it to end, or stop it \(Ctrl\+C in its window\), and run this command again\. .* If no guardian command is running, delete (.+)$/,
    (m) =>
      `outro comando do guardião está rodando com ${m[1]} (processo ${m[2]}${m[3] ? ` em ${m[3]}` : ""}, desde ${m[4]}): espere ele terminar, ou pare-o (Ctrl+C na janela dele), e rode este comando de novo. Dois comandos ao mesmo tempo podem sortear cada um o seu polinômio da DKG ou os seus nonces. Se nenhum comando do guardião estiver rodando, apague ${m[5]}`,
  ],
  [/^refusing to approve warrant (\d+): (\d+) automatic check\(s\) failed \(see review \d+\)\. The recommendation is to reject it\.$/, (m) => `não aprovo a ordem ${m[1]}: ${checksFailed(m[2]!, "automática")} (veja npm run guardian -- review ${m[1]}). A recomendação é recusar.`],
  [
    /^approving warrant (\d+) also endorses its authority (\S+), which is still pending, and this approval did not include that endorsement\. Nothing was written\. Run review \d+ again: it says so, and the question names the authority$/,
    (m) => `aprovar a ordem ${m[1]} também endossa a autoridade ${m[2]}, que ainda está pendente, e esta aprovação não incluiu esse endosso. Nada foi gravado. Rode npm run guardian -- review ${m[1]} de novo: a revisão diz isso, e a pergunta dá o nome da autoridade`,
  ],
  [/^refusing to approve the extension of warrant (\d+): (\d+) check\(s\) failed \(see review \d+\)$/, (m) => `não aprovo a prorrogação da ordem ${m[1]}: ${checksFailed(m[2]!)} (veja npm run guardian -- review ${m[1]})`],
  [/^you already voted for this extension of warrant (\d+); a vote from another guardian applies it$/, (m) => `você já votou nesta prorrogação da ordem ${m[1]}; o voto de outro guardião a aplica`],
  [/^warrant (\d+) has no extension request from its authority$/, (m) => `a ordem ${m[1]} não tem pedido de prorrogação da autoridade`],
  [/^the extension request of warrant (\d+) changed after it was shown: nothing was voted\. Run review \d+ again$/, (m) => `o pedido de prorrogação da ordem ${m[1]} mudou depois de mostrado: nada foi votado. Rode npm run guardian -- review ${m[1]} de novo`],
  [/^warrant (\d+) does not exist in (\S+) \(there are (\d+)\)$/, (m) => `a ordem ${m[1]} não existe em ${m[2]} (existem ${m[3]})`],
  [/^you already rejected warrant (\d+)$/, (m) => `você já recusou a ordem ${m[1]}`],
  [/^warrant (\d+) was rejected by two guardians$/, (m) => `a ordem ${m[1]} foi recusada por dois guardiões`],
  [
    /^warrant (\d+) expired at (\S+ \S+) UTC \(ledger clock\) before this guardian delivered: the contract takes no vote and no delivery after that, so this guardian stops here$/,
    (m) => `a ordem ${m[1]} expirou em ${m[2]} UTC (relógio do ledger) antes de este guardião entregar: o contrato não aceita voto nem entrega depois disso, então este guardião para aqui`,
  ],
  [
    /^warrant (\d+) changed after it was shown: nothing was voted or delivered \(this computer keeps the record of the screen you said yes to\)\. Run review \d+ again$/,
    (m) => `a ordem ${m[1]} mudou depois de mostrada: nada foi votado nem entregue (este computador guarda o registro da tela a que você disse sim). Rode npm run guardian -- review ${m[1]} de novo`,
  ],
  [
    /^refusing to act on warrant (\d+): the network now shows it with another scope, authority, authority keys, epoch or generation than the screen you approved on this computer\. Nothing was written\. Do not act on this instance and tell the operator$/,
    (m) => `não ajo sobre a ordem ${m[1]}: a rede agora a mostra com outro escopo, autoridade, chaves da autoridade, época ou geração que os da tela que você aprovou neste computador. Nada foi gravado. Não aja nesta instância e avise o operador`,
  ],
  [/^warrant (\d+) is not approved \(decision (\w+)\)$/, (m) => `a ordem ${m[1]} não está aprovada (decisão ${m[2]})`],
  [/^you did not approve warrant (\d+); only approvers deliver$/, (m) => `você não aprovou a ordem ${m[1]}; só quem aprovou entrega`],
  [/^this computer has no share for key epoch (\d+)$/, (m) => `este computador não tem a parte da chave da época ${m[1]}`],
  [/^the sealed scope of warrant (\d+) does not open or does not match scope_hash$/, (m) => `o escopo selado da ordem ${m[1]} não abre ou não confere com scope_hash`],
  [/^the authority of warrant (\d+) is not registered$/, (m) => `a autoridade da ordem ${m[1]} não está registrada`],
  [/^refusing to deliver: the R_e of event (\S+) in the scope is not the one on chain$/, (m) => `entrega recusada: o R_e do evento ${m[1]} no escopo não é o da rede`],
  [
    /^this computer has no record that you approved warrant (\d+) here, so it delivers nothing on the network's word alone: run npm run guardian -- approve \d+, which shows the review again and asks: answer yes only if you approved this warrant yourself$/,
    (m) => `este computador não tem registro de que você aprovou a ordem ${m[1]} aqui, e não entrega nada só porque a rede diz: rode npm run guardian -- approve ${m[1]}, que mostra a revisão de novo e pergunta; responda sim só se você mesmo aprovou esta ordem`,
  ],
  [
    /^warrant (\d+) was not approved on a screen of this computer: nothing was voted or written\. Run npm run guardian -- approve \d+: it shows the review and asks$/,
    (m) => `a ordem ${m[1]} não foi aprovada numa tela deste computador: nada foi votado nem gravado. Rode npm run guardian -- approve ${m[1]}: ele mostra a revisão e pergunta`,
  ],
  [
    /^the extension request of warrant (\d+) was not shown on a screen of this computer: nothing was voted\. Run npm run guardian -- extend \d+: it shows the review and asks$/,
    (m) => `o pedido de prorrogação da ordem ${m[1]} não foi mostrado numa tela deste computador: nada foi votado. Rode npm run guardian -- extend ${m[1]}: ele mostra a revisão e pergunta`,
  ],
  [
    /^this computer has no record of a screen on which you approved warrant (\d+), and the network says you already voted: nothing is delivered on the network's word\. Run npm run guardian -- approve \d+: it shows the review and asks; answer yes only if you approved this warrant yourself$/,
    (m) => `este computador não tem registro de uma tela em que você aprovou a ordem ${m[1]}, e a rede diz que você já votou: nada é entregue só porque a rede diz. Rode npm run guardian -- approve ${m[1]}: ele mostra a revisão e pergunta; responda sim só se você mesmo aprovou esta ordem`,
  ],
  [
    /^refusing to deliver warrant (\d+): the network shows it with another scope, authority, epoch or generation than the one you approved on this computer\. Do not act on this instance and tell the operator$/,
    (m) => `entrega da ordem ${m[1]} recusada: a rede a mostra com escopo, autoridade, época ou geração diferentes dos que você aprovou neste computador. Não aja nesta instância e avise o operador`,
  ],
  [
    /^the network says the notice date of warrant (\d+) has passed, but this computer's clock says it is (\d+) s away: nothing was published\. If this computer's clock is right, the RPC is not telling the truth; tell the operator$/,
    (m) => `a rede diz que a data de aviso da ordem ${m[1]} já passou, mas o relógio deste computador diz que faltam ${m[2]} s: nada foi publicado. Se o relógio deste computador está certo, o RPC não está dizendo a verdade; avise o operador`,
  ],
  [
    /^refusing to deliver warrant (\d+): the network shows authority (\S+) with keys that are not the ones of your review on this computer\. Do not act on this instance and tell the operator$/,
    (m) => `entrega da ordem ${m[1]} recusada: a rede mostra a autoridade ${m[2]} com chaves que não são as da sua revisão neste computador. Não aja nesta instância e avise o operador`,
  ],
  [
    /^the group key was created without this computer's share, and guardian (\d+)'s round is on the network but this computer cannot verify it was signed by guardian \d+'s own key: either guardian \d+ or the RPC this computer reads is cheating\. Do not use this key; check guardian \d+'s round transactions \(contract (\S+), epoch (\d+), dealer \d+: the dkg_round1 and dkg_round2 events\) on another RPC or on Horizon before you redeploy the instance without guardian \d+\. Tell the operator of the instance$/,
    (m) => `a chave do grupo foi criada sem a parte deste computador, e a rodada do guardião ${m[1]} está na rede, mas este computador não consegue verificar que foi assinada pela chave do próprio guardião ${m[1]}: ou o guardião ${m[1]} ou a RPC que este computador lê está trapaceando. Não use esta chave; confira as transações da rodada do guardião ${m[1]} (contrato ${m[2]}, época ${m[3]}, repartidor ${m[1]}: os eventos dkg_round1 e dkg_round2) em outra RPC ou no Horizon antes de refazer a instância sem o guardião ${m[1]}. Avise o operador da instância`,
  ],
  [
    /^the group key was created, but this computer has no share for it(?: \(the one kept as (.+) does not match K_i\))?\. To get a new share, .+ Tell the operator of the instance; 2 of 3 guardians still work\.$/,
    (m) => `a chave do grupo foi criada, mas este computador não tem a parte dela${m[1] ? ` (a guardada como ${m[1]} não confere com K_i)` : ""}. ${RECOVERY_PT} Avise o operador da instância; 2 de 3 guardiões ainda funcionam.`,
  ],
  [
    /^your stored share does not match K_i on chain\. A backup made before a redistribution holds an old share, which is never used\. To get a new share, .+ Tell the operator of the instance\.$/,
    () => `a sua parte guardada não confere com K_i na rede. Uma cópia de segurança feita antes de uma troca guarda uma parte antiga, que nunca é usada. ${RECOVERY_PT} Avise o operador da instância.`,
  ],
  [
    /^the instance file (.+) does not match the contract's guardian (\d+); run git pull, and if it still does not match, the operator runs npm run operator -- update-guardians and publishes the file$/,
    (m) => `o arquivo da instância ${m[1]} não confere com o guardião ${m[2]} do contrato; rode git pull e, se ainda não conferir, o operador roda npm run operator -- update-guardians e publica o arquivo`,
  ],
  [
    /^the network reports redistribution (\d+), but this instance has no key yet and the contract refuses a redistribution before it: the RPC is not telling the truth\. Do not act on this instance and tell the operator$/,
    (m) => `a rede mostra a troca ${m[1]}, mas esta instância ainda não tem chave e o contrato recusa troca antes dela: o RPC não está dizendo a verdade. Não aja nesta instância e avise o operador`,
  ],
  [
    /^refusing to (seal for the guardians|answer a complaint|complain): the network's guardian (\d+) is not the one the instance file (.+) lists; run git pull, and if it still does not match, do not act on this instance and tell the operator$/,
    (m) =>
      `${m[1] === "answer a complaint" ? "nenhuma reclamação foi respondida" : m[1] === "complain" ? "nenhuma reclamação foi registrada" : "nada foi selado para os guardiões"}: o guardião ${m[2]} da rede não é o que o arquivo da instância ${m[3]} lista; rode git pull e, se ainda não conferir, não aja nesta instância e avise o operador`,
  ],
  [
    /^the network shows guardian (\d+)'s round 1 or round 2 other than the one guardian \1 signed, which verifies: the RPC is not telling the truth, and nothing was filed\. Do not act on this instance and tell the operator$/,
    (m) => `a rede mostra a rodada 1 ou a rodada 2 do guardião ${m[1]} diferente da que o guardião ${m[1]} assinou, que confere: a RPC não está dizendo a verdade, e nada foi registrado. Não aja nesta instância e avise o operador`,
  ],
  [/^the x25519 key on chain for your address is not the one in your ~\/\.warrant identity$/, () => "a chave x25519 do seu endereço na rede não é a da sua identidade em ~/.warrant"],
  [
    /^(the round 1 on chain is not this computer's polynomial\. )?this computer has no DKG polynomial for a round already on chain \(was ~\/\.warrant deleted or copied from elsewhere\?\)\. Tell the operator of the instance\.$/,
    (m) => `${m[1] ? "a rodada 1 na rede não é o polinômio deste computador. " : ""}este computador não tem o polinômio da cerimônia de chave de uma rodada que já está na rede (a pasta ~/.warrant foi apagada ou copiada de outro lugar?). Avise o operador da instância.`,
  ],
  [/^the share guardian (\d+) revealed on chain does not verify on this computer\. Tell the operator of the instance\.$/, (m) => `a parcela que o guardião ${m[1]} revelou na rede não confere neste computador. Avise o operador da instância.`],
  [/^the contract (\S+) runs wasm (\S+), which is not a pinned build of deployments\/warrant-wasm\.json: run git pull; if it is still not pinned, do not act on this instance and tell the operator$/, (m) => `o contrato ${m[1]} roda o wasm ${m[2]}, que não é um build fixado em deployments/warrant-wasm.json: rode git pull; se continuar fora da lista, não aja nesta instância e avise o operador`],
  [/^the DKG is confirmed but the contract has no group key$/, () => "a cerimônia de chave terminou, mas o contrato não tem chave do grupo"],
  [
    /^the network says your address (\S+) left the guardians of the instance (\S+), but (.+): nothing was erased\. Run git pull and the command again; if the file still does not confirm it, do not act on this instance and tell the operator$/,
    (m) => {
      const why = m[3]!
        .replace(/^the instance file (.+) still lists you as guardian (\d+)$/, "o arquivo da instância $1 ainda lista você como guardião $2")
        .replace(/^the instance file (.+) does not list you, with this computer's key, in previousGuardians \(the guardians before the redistribution that removed you\)$/, "o arquivo da instância $1 não lista você, com a chave deste computador, em previousGuardians (os guardiões de antes da troca que tirou você)")
        .replace(/^the network's guardians are not the ones the instance file lists$/, "os guardiões da rede não são os que o arquivo da instância lista");
      return `a rede diz que o seu endereço ${m[1]} saiu dos guardiões da instância ${m[2]}, mas ${why}: nada foi apagado. Rode git pull e o comando de novo; se o arquivo continuar sem confirmar, não aja nesta instância e avise o operador`;
    },
  ],
  [
    /^your address (\S+) left the guardians of the instance (\S+) on (\S+) \(the shares were redistributed without it\)(; your old share was erased from this computer)?$/,
    (m) => `o seu endereço ${m[1]} saiu dos guardiões da instância ${m[2]} em ${m[3]} (as partes foram redistribuídas sem ele)${m[4] ? "; a sua parte antiga foi apagada deste computador" : ""}`,
  ],
  [
    /^redistribution (\d+) of the instance (\S+), which would have made your address (\S+) a guardian, was cancelled; you are not a guardian of this instance(; the share it gave you was erased from this computer)?$/,
    (m) => `a troca de guardiões ${m[1]} da instância ${m[2]}, que faria do seu endereço ${m[3]} um guardião, foi cancelada; você não é guardião desta instância${m[4] ? "; a parte que ela deu a você foi apagada deste computador" : ""}`,
  ],
  [
    /^the subshare guardian (\d+) dealt to you in redistribution (\d+) does not verify; the redistribution cannot complete and is cancelled after a day without progress\. Tell the operator of the instance\.$/,
    (m) => `a parcela que o guardião ${m[1]} mandou para você na troca de guardiões ${m[2]} não confere; a troca não pode terminar e é cancelada depois de um dia sem progresso. Avise o operador da instância.`,
  ],
  [/^the share this computer computed in redistribution (\d+) does not match K_(\d+) on chain\. Tell the operator of the instance\.$/, (m) => `a parte que este computador calculou na troca de guardiões ${m[1]} não confere com K_${m[2]} na rede. Avise o operador da instância.`],
  [/^warrant (\d+) was opened by the guardians of generation (\d+); the share on this computer is of generation (\d+)$/, (m) => `a ordem ${m[1]} foi aberta pelos guardiões da geração ${m[2]}; a parte neste computador é da geração ${m[3]}`],
  [/^internal error: the new share does not match K' from the dealings$/, () => "erro interno: a parte nova não confere com K' das parcelas"],
  [/^reshare needs three guardian cards \(--cards <file> three times\) or a redistribution id: npm run guardian -- reshare <id>$/, () => "reshare precisa de três cartões de guardião (--cards <arquivo> três vezes) ou do número da troca: npm run guardian -- reshare <número>"],
  [/^there is no redistribution (\d+) waiting for approval \(see npm run guardian -- status\)$/, (m) => `não há troca de guardiões ${m[1]} esperando aprovação (veja npm run guardian -- status)`],
  [/^there is no redistribution (\d+) in its dealing phase \(see npm run guardian -- status\)$/, (m) => `não há troca de guardiões ${m[1]} na fase de redistribuição (veja npm run guardian -- status)`],
  [
    /^refusing to (approve|deal in) redistribution (\d+): the card of new guardian (\d+) \((?:guardian (\d+) now|in the instance file)\) carries another x25519 key than the one (?:on chain|in the instance file) \((\S+)\); an address keeps its key in a redistribution unless its guardian confirms the new one by another channel, and only then run npm run guardian -- reshare \d+ --allow-key-change$/,
    (m) =>
      `${m[1] === "approve" ? "não aprovo" : "não redistribuo na"} troca de guardiões ${m[2]}: o cartão do guardião novo ${m[3]} (${m[4] ? `hoje guardião ${m[4]}` : "no arquivo da instância"}) traz outra chave x25519, diferente da atual (${m[5]}); um endereço mantém a sua chave numa troca, a não ser que o próprio guardião confirme a chave nova por outro canal, e só então rode npm run guardian -- reshare ${m[2]} --allow-key-change`,
  ],
  [
    /^refusing to propose: the card of new guardian (\d+) \((?:guardian (\d+) now|in the instance file)\) carries another x25519 key than the one (?:on chain|in the instance file) \((\S+)\); an address keeps its key in a redistribution unless its guardian confirms the new one by another channel, and only then propose again with --allow-key-change$/,
    (m) =>
      `não proponho: o cartão do guardião novo ${m[1]} (${m[2] ? `hoje guardião ${m[2]}` : "no arquivo da instância"}) traz outra chave x25519, diferente da atual (${m[3]}); um endereço mantém a sua chave numa troca, a não ser que o próprio guardião confirme a chave nova por outro canal, e só então proponha de novo com --allow-key-change`,
  ],
  [
    /^refusing to deal in redistribution (\d+): the new guardians' cards on chain are not the ones approved on this computer\. Do not approve it again; tell the other guardians and the operator\.$/,
    (m) => `não redistribuo na troca de guardiões ${m[1]}: os cartões dos guardiões novos na rede não são os que foram aprovados neste computador. Não aprove de novo; avise os outros guardiões e o operador.`,
  ],
  [/^need exactly 3 guardian cards, found (\d+)$/, (m) => `são precisos exatamente 3 cartões de guardião; encontrei ${m[1]}`],
  [/^prove needs your GitHub user name: npm run guardian -- prove <github-user>$/, () => "prove precisa do seu nome de usuário do GitHub: npm run guardian -- prove <usuário>"],
  [/^not a GitHub user name \(letters, digits and hyphens, such as octocat\)$/, () => "isso não é um nome de usuário do GitHub (letras, números e hífens, como octocat)"],
  [/^internal error: a delivery proof did not verify$/, () => "erro interno: uma prova de entrega não conferiu"],
  [/^(\w+) needs a warrant id \(a number such as 1\): npm run guardian -- \w+ <warrantId>$/, (m) => `${m[1]} precisa do número da ordem (por exemplo 1): npm run guardian -- ${m[1]} <número>`],
  [
    /^--confirm needs the 8-character code shown with the decision \(by review <id> for approve and extend, by status for reshare\); or run (\w+) <id> without --confirm$/,
    (m) => `--confirm precisa do código de 8 caracteres mostrado com a decisão (por review <número> para approve e extend, por status para reshare); ou rode ${m[1]} <número> sem --confirm`,
  ],
  [/^unknown command "(.*)" \(see npm run guardian -- --help\)$/, (m) => `comando desconhecido "${m[1]}" (veja npm run guardian -- --help)`],
  [/^unknown option --(\S+) \(see npm run guardian -- --help\)$/, (m) => `opção desconhecida --${m[1]} (veja npm run guardian -- --help)`],
  [/^--(\S+) needs a value$/, (m) => `--${m[1]} precisa de um valor`],
  [/^--(\S+) takes no value: write it to allow, leave it out not to$/, (m) => `--${m[1]} não leva valor: escreva-a para permitir, deixe-a de fora para não permitir`],
  [/^unexpected argument "(.*)" \(see npm run guardian -- --help\)$/, (m) => `argumento inesperado "${m[1]}" (veja npm run guardian -- --help)`],
  [/^not a duration: "(.*)" \(use 30s, 15m, 2h or 1d\)$/, (m) => `não é uma duração: "${m[1]}" (use 30s, 15m, 2h ou 1d)`],
  [/^(.+) is encrypted with a passphrase: set WARRANT_PASSPHRASE_FILE to a file that holds it \(or WARRANT_PASSPHRASE\) and run the command again$/, (m) => `${m[1]} está cifrado com uma senha: defina WARRANT_PASSPHRASE_FILE com o caminho de um arquivo que contenha a senha (ou WARRANT_PASSPHRASE) e rode o comando de novo`],
  [/^(.+) does not open with this passphrase \(a wrong passphrase, or the file was changed\)$/, (m) => `${m[1]} não abre com esta senha (senha errada, ou o arquivo foi alterado)`],
  [/^set WARRANT_PASSPHRASE_FILE or WARRANT_PASSPHRASE, not both$/, () => "defina WARRANT_PASSPHRASE_FILE ou WARRANT_PASSPHRASE, não as duas"],
  [/^WARRANT_PASSPHRASE_FILE: cannot read (.+)$/, (m) => `WARRANT_PASSPHRASE_FILE: não consegui ler ${m[1]}`],
  [/^the passphrase in (WARRANT_PASSPHRASE(?:_FILE)?) is shorter than 8 characters$/, (m) => `a senha em ${m[1]} tem menos de 8 caracteres`],
  [/^(.+): unsupported scrypt parameters$/, (m) => `${m[1]}: parâmetros de scrypt que esta versão não aceita (senha)`],
  [/^(.+): not a sealed file this version reads$/, (m) => `${m[1]}: arquivo cifrado com senha num formato que esta versão não lê`],
];

/** An error message in the language of the run. */
export function errorText(lang: Lang, message: string): string {
  if (lang === "en") return message;
  for (const [re, pt] of ERRORS_PT) {
    const m = message.match(re);
    if (m) return pt(m);
  }
  return `${message} (texto técnico em inglês)`;
}
