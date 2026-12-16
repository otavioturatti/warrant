/**
 * Everything the guardian command tells the person, in English (subcommands,
 * as in GUARDIAO-instrucoes-para-o-claude.md) and in Portuguese (plain
 * `npm run guardian`, as in passo-a-passo-guardiao.txt). The phrases the
 * guides quote are fixed by a test.
 */

export type Lang = "en" | "pt";
export type DkgStep = "round1" | "round2" | "confirm" | "answer" | "resolve";

export type GuardianEvent =
  | { kind: "dkg-acted"; step: DkgStep; link: string }
  | { kind: "dkg-complaint"; against: number; link: string }
  | { kind: "dkg-waiting"; step: DkgStep }
  | { kind: "dkg-done"; key: string; link: string }
  | { kind: "authority-endorsed"; id: number; link: string }
  | { kind: "voted"; id: number; approve: boolean; link: string }
  | { kind: "waiting-approval"; id: number }
  | { kind: "delivered"; id: number; link: string }
  | { kind: "revealed"; id: number; link: string }
  | { kind: "published"; id: number; guardian: number; link: string }
  | { kind: "trail-published"; id: number; link: string }
  | { kind: "needs-decision"; id: number }
  | { kind: "publish-later"; id: number; at: number }
  | { kind: "ask-approve"; id: number }
  | { kind: "needs-extension"; id: number; at: number }
  | { kind: "extension-voted"; id: number; applied: boolean; at: number; link: string }
  | { kind: "ask-extend"; id: number }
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
};
const STEP_PT: Record<DkgStep, string> = {
  round1: "rodada 1, compromissos",
  round2: "rodada 2, parcelas cifradas",
  confirm: "confirmações",
  answer: "resposta a uma reclamação",
  resolve: "decisão de uma reclamação",
};

export function render(lang: Lang, ev: GuardianEvent): string {
  const pt = lang === "pt";
  switch (ev.kind) {
    case "dkg-acted":
      if (ev.step === "round1") return pt ? `Rodada 1 da chave dividida enviada (compromissos e prova de conhecimento).\n  ${ev.link}` : `DKG round 1 posted: commitments and proof of knowledge.\n  ${ev.link}`;
      if (ev.step === "round2") return pt ? `Rodada 2 enviada: parcelas cifradas para os outros dois guardiões.\n  ${ev.link}` : `DKG round 2 posted: sealed shares for the other two guardians.\n  ${ev.link}`;
      if (ev.step === "answer")
        return pt
          ? `Reclamação contra você respondida: a parcela foi revelada e o contrato decidiu quem errou.\n  ${ev.link}`
          : `Complaint against you answered: the share was revealed and the contract decided who was at fault.\n  ${ev.link}`;
      if (ev.step === "resolve")
        return pt
          ? `O guardião acusado não respondeu em um dia: o contrato o tirou da chave.\n  ${ev.link}`
          : `The accused guardian did not answer within a day: the contract left it out of the key.\n  ${ev.link}`;
      return pt ? `Parcelas recebidas conferidas contra os compromissos e confirmadas.\n  ${ev.link}` : `Shares received, checked against the commitments, and confirmed.\n  ${ev.link}`;
    case "dkg-complaint":
      return pt
        ? `A parcela do guardião ${ev.against} não confere. Reclamação registrada; ele tem um dia para revelar a parcela, e o contrato decide quem errou.\n  ${ev.link}`
        : `The share from guardian ${ev.against} does not verify. Complaint recorded; it has a day to reveal the share, and the contract decides who was at fault.\n  ${ev.link}`;
    case "dkg-waiting":
      return pt ? `aguardando os outros guardiões (${STEP_PT[ev.step]})` : `waiting for other guardians (DKG ${STEP_EN[ev.step]})`;
    case "dkg-done":
      return pt ? `chave do grupo criada: ${short(ev.key)}\n  ${ev.link}` : `group key created: ${short(ev.key)}\n  ${ev.link}`;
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
      return pt ? `entrega gravada: ordem ${ev.id}\n  ${ev.link}` : `delivery recorded: warrant ${ev.id}\n  ${ev.link}`;
    case "revealed":
      return pt ? `Escopo da ordem ${ev.id} revelado na rede.\n  ${ev.link}` : `Scope of warrant ${ev.id} revealed on chain.\n  ${ev.link}`;
    case "published":
      return pt ? `Pacote do guardião ${ev.guardian} publicado (ordem ${ev.id}).\n  ${ev.link}` : `Bundle of guardian ${ev.guardian} published (warrant ${ev.id}).\n  ${ev.link}`;
    case "trail-published":
      return pt ? `trilha publicada: ordem ${ev.id}\n  ${ev.link}` : `trail published: warrant ${ev.id}\n  ${ev.link}`;
    case "needs-decision":
      return pt
        ? `A ordem ${ev.id} espera a sua decisão.`
        : `warrant ${ev.id} awaits your decision: npm run guardian -- review ${ev.id}, then approve ${ev.id} or reject ${ev.id}`;
    case "publish-later":
      return pt
        ? `A trilha da ordem ${ev.id} pode ser publicada a partir de ${when(ev.at, lang)}. Rode o mesmo comando depois disso.`
        : `the trail of warrant ${ev.id} can be published from ${when(ev.at, lang)}. Run npm run guardian -- next after that.`;
    case "ask-approve":
      return pt ? "Aprovar esta ordem? (s/n)" : "Approve this warrant? (y/n)";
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
    case "nothing-to-do":
      return pt ? "Nada pendente agora. Rode o mesmo comando quando o Otávio avisar." : "nothing to do now.";
  }
}
