/**
 * The guardian card: the public part of a guardian's identity, sent by chat
 * to the operator, who deploys the instance from three of them.
 *
 *   guardian card
 *     stellar: G...
 *     x25519:  x25519:<64 hex characters>
 *     label:   <name or nickname for the README>
 */

import { StrKey } from "@stellar/stellar-sdk";
import { fromHex, toHex } from "@warrant/core";

export interface GuardianCard {
  address: string;
  x25519: Uint8Array;
  label: string;
}

export function x25519ToText(key: Uint8Array): string {
  if (key.length !== 32) throw new Error("x25519 key must be 32 bytes");
  return `x25519:${toHex(key)}`;
}

export function x25519FromText(text: string): Uint8Array {
  const m = /^x25519:([0-9a-fA-F]{64})$/.exec(text.trim());
  if (!m) throw new Error(`not an x25519 key (expected x25519: and 64 hex characters): ${text.trim().slice(0, 80)}`);
  const key = fromHex(m[1]!.toLowerCase());
  if (key.every((b) => b === 0)) throw new Error("the x25519 key is zero");
  return key;
}

export function formatCard(c: GuardianCard): string {
  return ["guardian card", `  stellar: ${c.address}`, `  x25519:  ${x25519ToText(c.x25519)}`, `  label:   ${c.label}`].join("\n");
}

/** Strips chat decorations (bullets, asterisks, underscores, backticks) around a line. */
function clean(line: string): string {
  return line
    .replace(/^[\s*_`>•\-]+/, "")
    .replace(/[\s*_`]+$/, "")
    .trim();
}

function field(lines: string[], name: string): string | undefined {
  for (const l of lines) {
    const m = new RegExp(`^${name}\\s*:\\s*(.*)$`, "i").exec(l);
    if (m) return m[1]!.trim();
  }
  return undefined;
}

export function parseCard(text: string): GuardianCard {
  const lines = text.split(/\r?\n/).map(clean);
  const address = field(lines, "stellar");
  if (!address || !StrKey.isValidEd25519PublicKey(address)) throw new Error(`the card has no valid stellar: G... address (${address ?? "missing"})`);
  const x = field(lines, "x25519");
  if (!x) throw new Error("the card has no x25519: line");
  return { address, x25519: x25519FromText(x), label: field(lines, "label") ?? "" };
}

/** Several cards in one text, each starting at a "stellar:" line, in order. */
export function parseCards(text: string): GuardianCard[] {
  const lines = text.split(/\r?\n/);
  const starts = lines.flatMap((l, i) => (/^stellar\s*:/i.test(clean(l)) ? [i] : []));
  return starts.map((s, k) => parseCard(lines.slice(s, starts[k + 1] ?? lines.length).join("\n")));
}
