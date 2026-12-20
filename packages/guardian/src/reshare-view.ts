/**
 * The screen a person reads before approving a redistribution of the shares
 * (or agreeing to deal in one): who proposed and who approved, who stays,
 * leaves and joins, and every new card with its address and x25519 key as
 * the card file writes them, checked against the chain and the instance file.
 * A card that carries another key for an address that has one is flagged.
 * Names from the instance file are written out by terminalLine, on one line
 * (audit G5; verification of 20/12, V3).
 */

import { x25519ToText } from "@warrant/chain";

import type { ReshareMember, ReshareReview } from "./guardian.js";
import { when, type Lang } from "./messages.js";
import { bold, dim, red, terminalLine, yellow } from "./ui.js";

const WIDTH = 15;
const row = (label: string, value: string) => `  ${`${label}:`.padEnd(Math.max(WIDTH, label.length + 2))}${value}`;
const pad = " ".repeat(WIDTH + 2);

export function reshareScreen(v: ReshareReview, lang: Lang): string[] {
  const pt = lang === "pt";
  const r = v.reshare;
  const name = (m: { address: string; label: string | null }) => `${m.address}${m.label ? ` (${terminalLine(m.label)})` : ""}`;
  const who = (m: ReshareMember) => `${pt ? "guardião" : "guardian"} ${m.index}, ${name(m)}`;
  const out: string[] = [bold(pt ? `Troca de guardiões ${r.id} (fase ${r.phase})` : `Redistribution ${r.id} (phase ${r.phase})`)];
  out.push(row(pt ? "proposta em" : "proposed", when(r.proposedAt, lang)));
  out.push(row(pt ? "proposta por" : "proposed by", who(v.proposer)));
  out.push(row(pt ? "aprovações" : "approvals", `[${r.approvals.join(",")}]`));
  for (const m of v.approvals.slice(1)) out.push(`${pad}${who(m)}`);
  for (const g of v.current) out.push(row(pt ? `atual ${g.index}` : `current ${g.index}`, `${name(g)} ${g.stays ? (pt ? "fica" : "stays") : red(pt ? "SAI" : "LEAVES")}`));
  for (const c of v.cards) {
    const state = c.now !== null ? dim(pt ? `(hoje guardião ${c.now})` : `(guardian ${c.now} now)`) : yellow(pt ? "ENTRA" : "JOINS");
    out.push(row(pt ? `novo ${c.index}` : `new ${c.index}`, `${name(c)} ${state}${c.mine ? (pt ? " (o seu cartão)" : " (your card)") : ""}`));
    out.push(`${pad}${x25519ToText(c.x25519)}`);
    if (c.keyChangedFrom !== null) {
      out.push(
        `${pad}${red(
          pt
            ? `CHAVE DE CIFRA DIFERENTE da que este endereço tem hoje (${x25519ToText(c.keyChangedFrom)}): quem tem a chave nova abre as parcelas deste guardião. Não aprove sem que o próprio guardião confirme a chave nova por outro canal.`
            : `DIFFERENT ENCRYPTION KEY from the one this address has now (${x25519ToText(c.keyChangedFrom)}): whoever holds the new key opens this guardian's subshares. Do not approve unless that guardian confirms the new key by another channel.`,
        )}`,
      );
    } else if (c.inInstance) out.push(`${pad}${dim(pt ? "endereço e chave conferem com o arquivo da instância" : "address and key match the instance file")}`);
    else out.push(`${pad}${yellow(pt ? "NÃO está no arquivo da instância: confira endereço e chave com o cartão que a pessoa mandou, por outro canal" : "NOT in the instance file: check the address and the key against the card its holder sent, by another channel")}`);
  }
  out.push(
    yellow(
      pt
        ? "  Os guardiões novos, dois a dois, abrem tudo o que esta chave abre: as transferências passadas e as futuras. Aprove só se conhece cada guardião novo e conferiu cada chave."
        : "  The new guardians, any two of them open everything this key opens: past and future transfers. Approve only if you know each new guardian and checked each key.",
    ),
  );
  if (v.consent === "other-cards") out.push(red(pt ? "  Os cartões na rede NÃO são os que você aprovou neste computador: não aprove de novo; avise os outros guardiões e o operador." : "  The cards on chain are NOT the ones you approved on this computer: do not approve again; tell the other guardians and the operator."));
  out.push(
    dim(
      pt
        ? "  A chave do grupo não muda: o registro continua com a mesma chave, e as transferências antigas continuam abríveis pelos guardiões novos. Cada parte antiga é apagada pelo comando de quem a guarda."
        : "  The group key does not change: the registry keeps the same key, and earlier transfers stay openable by the new guardians. Each old share is erased by its holder's command.",
    ),
  );
  return out;
}
