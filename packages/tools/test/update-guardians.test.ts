/**
 * Offline (verification of Dec 20, round 3, R3-1): what npm run operator --
 * update-guardians writes. A guardian that left erases its old share only
 * when the instance file lists it in previousGuardians (guardianContext), so
 * the file written after the redistribution must keep or set that list: run
 * again after the end it used to drop it, and the guardians that left then
 * kept their old shares, every command of theirs refused.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { x25519ToText, type InstanceFile } from "@warrant/chain";

import { guardiansFile } from "../../cli/src/update-guardians.js";

interface Card {
  address: string;
  x25519: Uint8Array;
}
const card = (n: number): Card => ({ address: `G${String(n).repeat(55)}`.slice(0, 56), x25519: new Uint8Array(32).fill(n) });
const [g1, g2, g3, g4, g5] = [1, 2, 3, 4, 5].map(card);
const listed = (cs: Card[]) => cs.map((c, i) => ({ index: i + 1, address: c.address, x25519: x25519ToText(c.x25519) }));
const file = (guardians: Card[], previous?: Card[]): InstanceFile => ({ network: "testnet", contract: "C".padEnd(56, "A"), guardians: listed(guardians), ...(previous ? { previousGuardians: listed(previous) } : {}) }) as InstanceFile;
const addresses = (f: InstanceFile, k: "guardians" | "previousGuardians") => f[k]?.map((g) => g.address) ?? null;

test("update-guardians during a redistribution: the new guardians, and the current ones in previousGuardians, from the file as published", () => {
  const during = guardiansFile(file([g1!, g2!, g3!]), [g1!, g2!, g3!], { newGuardians: [g1!, g2!, g4!] });
  assert.deepEqual(addresses(during.file, "guardians"), [g1!, g2!, g4!].map((g) => g.address));
  assert.deepEqual(addresses(during.file, "previousGuardians"), [g1!, g2!, g3!].map((g) => g.address));
  // A second run during the same redistribution keeps them.
  assert.deepEqual(addresses(guardiansFile(during.file, [g1!, g2!, g3!], { newGuardians: [g1!, g2!, g4!] }).file, "previousGuardians"), [g1!, g2!, g3!].map((g) => g.address));
  // A file that names neither: refused, as before.
  assert.throws(() => guardiansFile(file([g1!, g2!, g5!]), [g1!, g2!, g3!], { newGuardians: [g1!, g2!, g4!] }), /lists neither the network's current guardians nor them in previousGuardians/);
});

test("update-guardians after the redistribution: previousGuardians stays, or is set from the file, so the guardian that left can still erase its share", () => {
  // Written during the redistribution, run again after its end: the list is kept (it used to be dropped).
  const during = guardiansFile(file([g1!, g2!, g3!]), [g1!, g2!, g3!], { newGuardians: [g1!, g2!, g4!] }).file;
  const again = guardiansFile(during, [g1!, g2!, g4!], null);
  assert.deepEqual(addresses(again.file, "guardians"), [g1!, g2!, g4!].map((g) => g.address));
  assert.deepEqual(addresses(again.file, "previousGuardians"), [g1!, g2!, g3!].map((g) => g.address));
  // Not updated during the redistribution: the file's guardians, the ones before it, become previousGuardians, when
  // the operator vouches for each new guardian with its card (--cards). The RPC alone would otherwise decide who
  // "left", and a published file then lets that guardian's command erase its share.
  const late = guardiansFile(file([g1!, g2!, g3!]), [g1!, g2!, g4!], null, { cards: [g4!] });
  assert.deepEqual(addresses(late.file, "previousGuardians"), [g1!, g2!, g3!].map((g) => g.address));
  assert.deepEqual(late.notes, []);
  const unvouched = guardiansFile(file([g1!, g2!, g3!]), [g1!, g2!, g4!], null);
  assert.equal(unvouched.file.previousGuardians, undefined);
  assert.match(unvouched.notes.join("\n"), /give the card of each new guardian with --cards/);
  // A card with another key for that address is not one.
  assert.equal(guardiansFile(file([g1!, g2!, g3!]), [g1!, g2!, g4!], null, { cards: [{ ...g4!, x25519: g5!.x25519 }] }).file.previousGuardians, undefined);
  // After a cancelled redistribution (the file lists its new guardians, the current ones in previousGuardians): the
  // current guardians again, and no previousGuardians, since nobody left.
  const cancelled = guardiansFile(during, [g1!, g2!, g3!], null);
  assert.deepEqual(addresses(cancelled.file, "guardians"), [g1!, g2!, g3!].map((g) => g.address));
  assert.equal(cancelled.file.previousGuardians, undefined);
  // No redistribution at all: nothing to keep.
  assert.equal(guardiansFile(file([g1!, g2!, g3!]), [g1!, g2!, g3!], null).file.previousGuardians, undefined);
});

test("update-guardians at the next redistribution: previousGuardians becomes the current guardians, and the file says who no longer confirms a departure", () => {
  const first = guardiansFile(guardiansFile(file([g1!, g2!, g3!]), [g1!, g2!, g3!], { newGuardians: [g1!, g2!, g4!] }).file, [g1!, g2!, g4!], null).file;
  const second = guardiansFile(first, [g1!, g2!, g4!], { newGuardians: [g1!, g4!, g5!] });
  assert.deepEqual(addresses(second.file, "previousGuardians"), [g1!, g2!, g4!].map((g) => g.address));
  // Guardian 3 left in the first redistribution: with this file its command no longer confirms that departure.
  assert.equal(second.notes.length, 1);
  assert.match(second.notes[0]!, new RegExp(`${g3!.address}.*left in an earlier redistribution.*no longer erases its old share`));
});
