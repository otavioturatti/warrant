/**
 * What `npm run operator -- update-guardians` writes into the instance file, from the file as published and the
 * guardians the network shows: the new guardians of the redistribution in progress, or else the current ones.
 */

import { x25519FromText, x25519ToText, type InstanceFile, type InstanceGuardian } from "@warrant/chain";

export interface Card {
  address: string;
  x25519: Uint8Array;
}

/**
 * `raw`: the instance file as published; `current`: the network's current guardians; `active`: the redistribution
 * in progress, if any; `cards`: the cards the operator gave (--cards). `notes`: what the operator should know before
 * publishing the file.
 *
 * previousGuardians (verification of Dec 20, round 3, R3-1): a guardian that left erases its old share only when
 * the file lists it there (guardianContext). During a redistribution it holds the current guardians; after the end
 * it is kept, or set from the file's guardians when the file was not updated during the redistribution and the
 * operator vouches for each new guardian with its card (else the RPC alone would decide who left). It holds one
 * redistribution: the next one replaces it, and a note names the guardians whose departure it no longer confirms.
 */
export function guardiansFile(
  raw: InstanceFile,
  current: readonly Card[],
  active: { newGuardians: readonly Card[] } | null,
  o: { labelOf?: (address: string) => string | undefined; source?: string; cards?: readonly Card[] } = {},
): { file: InstanceFile; notes: string[] } {
  const set = active ? active.newGuardians : current;
  const listed = (cs: readonly Card[]) =>
    cs.map((c, i) => {
      const label = o.labelOf?.(c.address);
      return { index: i + 1, address: c.address, x25519: x25519ToText(c.x25519), ...(label ? { label } : {}) };
    });
  // During a redistribution the file also keeps the current guardians: the guardian command takes a file that
  // already lists the new ones only when the network's current guardians are these (an RPC could show others).
  // They come from the file as it was published (its guardians, or its previousGuardians on a second run), not
  // from this RPC, and must be the network's current ones.
  const rest: InstanceFile = { ...raw };
  delete rest.previousGuardians;
  const notes: string[] = [];
  const norm = (x: string) => x25519ToText(x25519FromText(x));
  const isCurrent = (f?: InstanceGuardian[]) => !!f && f.length === current.length && current.every((c, k) => f[k]?.address === c.address && norm(f[k]!.x25519) === x25519ToText(c.x25519));
  let previous: InstanceGuardian[] | null = null;
  if (active) {
    previous = isCurrent(raw.guardians) ? raw.guardians! : isCurrent(raw.previousGuardians) ? raw.previousGuardians! : null;
    if (!previous) {
      throw new Error(`${o.source ?? "the instance file"} lists neither the network's current guardians nor them in previousGuardians: the file or the RPC is wrong. Compare the file's git history with the contract on the explorer before writing it`);
    }
    // Guardians that left in the redistribution before: this file no longer confirms their departure.
    const named = new Set([...current, ...active.newGuardians].map((c) => c.address));
    for (const g of raw.previousGuardians ?? []) {
      if (!named.has(g.address) && previous !== raw.previousGuardians) {
        notes.push(`${g.address} left in an earlier redistribution; with this file its command no longer erases its old share (it refuses, and the share stays sealed on that computer). Publish this file only after it ran npm run guardian since that redistribution, or tell it`);
      }
    }
  } else if (isCurrent(raw.guardians)) {
    // The file already lists the current guardians: what it says about the ones before is kept.
    previous = raw.previousGuardians ?? null;
  } else if (isCurrent(raw.previousGuardians)) {
    // A cancelled redistribution's file (its new guardians, the current ones before): nobody left.
    previous = null;
  } else if (raw.guardians) {
    // The file was not updated during the redistribution: its guardians are the ones before, if the operator vouches
    // for each new guardian with its card.
    const before = new Set(raw.guardians.map((g) => g.address));
    const vouched = current.filter((c) => !before.has(c.address)).every((c) => (o.cards ?? []).some((k) => k.address === c.address && x25519ToText(k.x25519) === x25519ToText(c.x25519)));
    if (vouched) previous = raw.guardians;
    else {
      notes.push(
        `the published file did not list the network's current guardians, and not every new one was given with its card: the file has no previousGuardians, so a guardian that left does not erase its old share with it. To keep the guardians before in previousGuardians, give the card of each new guardian with --cards and run update-guardians again on the file as published`,
      );
    }
  }
  return { file: { ...rest, guardians: listed(set), ...(previous ? { previousGuardians: previous } : {}) }, notes };
}
