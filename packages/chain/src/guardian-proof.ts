/**
 * A guardian's public proof that one GitHub account and one guardian account
 * are the same person's: a fixed text naming both, signed with the guardian's
 * testnet key (SEP-53, so the signature can never be one of a transaction),
 * and posted from that GitHub account.
 *
 * It does not prove that the guardians used separate computers, nor that they
 * are strangers to each other.
 */

import { Keypair, hash } from "@stellar/stellar-sdk";

const TITLE = "Warrant guardian proof";
const SEP53_PREFIX = "Stellar Signed Message:\n";

export interface GuardianClaim {
  contract: string;
  index: number;
  account: string;
  /** The GitHub login, without the @. */
  github: string;
}

export interface GuardianProof extends GuardianClaim {
  /** Base64 of the 64-byte Ed25519 signature. */
  signature: string;
}

/** A GitHub login: letters, digits and single hyphens inside, at most 39. A leading @ is dropped. */
export function githubLogin(v: string): string {
  const login = v.replace(/^@/, "");
  if (!/^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/.test(login)) throw new Error("not a GitHub user name (letters, digits and hyphens, such as octocat)");
  return login;
}

/** The exact text that is signed. */
export function claimText(c: GuardianClaim): string {
  return [TITLE, "network: testnet", `contract: ${c.contract}`, `guardian: ${c.index} of 3`, `account: ${c.account}`, `github: ${c.github}`].join("\n");
}

const digest = (text: string): Buffer => hash(Buffer.from(SEP53_PREFIX + text, "utf8"));

export function signClaim(c: GuardianClaim, key: Keypair): GuardianProof {
  if (key.publicKey() !== c.account) throw new Error("the key is not the one of the guardian account");
  return { ...c, github: githubLogin(c.github), signature: key.sign(digest(claimText({ ...c, github: githubLogin(c.github) }))).toString("base64") };
}

export function verifyClaim(p: GuardianProof): boolean {
  try {
    const sig = Buffer.from(p.signature, "base64");
    return sig.length === 64 && Keypair.fromPublicKey(p.account).verify(digest(claimText(p)), sig);
  } catch {
    return false;
  }
}

/** What the guardian posts. */
export const proofText = (p: GuardianProof): string => `${claimText(p)}\nsignature: ${p.signature}`;

/** Reads a proof out of a comment (other text and code fences around it are ignored); null when there is not exactly one. */
export function parseProof(body: string): GuardianProof | null {
  const re = new RegExp(
    `^${TITLE}\\nnetwork: testnet\\ncontract: (C[A-Z2-7]{55})\\nguardian: ([1-3]) of 3\\naccount: (G[A-Z2-7]{55})\\ngithub: ([a-zA-Z0-9-]{1,39})\\nsignature: ([A-Za-z0-9+/]{86}==)$`,
    "gm",
  );
  const text = body.split(/\r?\n/).map((l) => l.trim()).join("\n");
  const found = [...text.matchAll(re)];
  if (found.length !== 1) return null;
  const m = found[0]!;
  return { contract: m[1]!, index: Number(m[2]), account: m[3]!, github: m[4]!, signature: m[5]! };
}
