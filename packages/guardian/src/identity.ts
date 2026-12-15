/**
 * The guardian's identity: a testnet account (Ed25519) and an X25519 key for
 * sealed shares and envelopes. Created once by `init`; running `init` again
 * reuses it, so a guardian never gets a second identity.
 *
 *   ~/.warrant/identity.json   secret, mode 600
 *   ~/.warrant/card.txt        the public card, safe to send
 */

import { join } from "node:path";

import { Keypair } from "@stellar/stellar-sdk";
import { formatCard } from "@warrant/chain";
import { fromHex, toHex, x25519Keypair, type X25519Keypair } from "@warrant/core";

import { ensureDir, readSecretJson, writePublicText, writeSecretJson } from "./home.js";

interface IdentityFile {
  version: 1;
  label: string;
  stellarSecret: string;
  x25519Secret: string;
  createdAt: string;
}

export interface Identity {
  label: string;
  address: string;
  keypair: Keypair;
  box: X25519Keypair;
}

const identityPath = (home: string) => join(home, "identity.json");

function fromFile(f: IdentityFile): Identity {
  const keypair = Keypair.fromSecret(f.stellarSecret);
  return { label: f.label, address: keypair.publicKey(), keypair, box: x25519Keypair(fromHex(f.x25519Secret)) };
}

export function loadIdentity(home: string): Identity | null {
  const f = readSecretJson<IdentityFile>(identityPath(home));
  return f ? fromFile(f) : null;
}

export function cardOf(id: Identity): string {
  return formatCard({ address: id.address, x25519: id.box.publicKey, label: id.label });
}

export interface InitResult {
  identity: Identity;
  created: boolean;
  /** "funded" (Friendbot created the account), "existed", or the error Friendbot gave. */
  funding: "funded" | "existed" | Error;
  card: string;
}

export interface InitOptions {
  label?: string;
  fund: (address: string) => Promise<"funded" | "existed">;
}

export async function initIdentity(home: string, opts: InitOptions): Promise<InitResult> {
  ensureDir(home);
  const path = identityPath(home);
  let f = readSecretJson<IdentityFile>(path);
  let created = false;
  if (!f) {
    f = { version: 1, label: opts.label ?? "", stellarSecret: Keypair.random().secret(), x25519Secret: toHex(x25519Keypair().secret), createdAt: new Date().toISOString() };
    writeSecretJson(path, f);
    created = true;
  } else if (opts.label !== undefined && opts.label !== f.label) {
    f = { ...f, label: opts.label };
    writeSecretJson(path, f);
  }
  const identity = fromFile(f);
  const card = cardOf(identity);
  writePublicText(join(home, "card.txt"), card);
  let funding: InitResult["funding"];
  try {
    funding = await opts.fund(identity.address);
  } catch (err) {
    funding = err instanceof Error ? err : new Error(String(err));
  }
  return { identity, created, funding, card };
}
