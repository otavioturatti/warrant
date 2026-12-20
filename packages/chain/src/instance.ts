/**
 * The instance file: which Warrant contract the commands talk to. The
 * reference instance is versioned in the repository (reference/testnet.json),
 * so guardians find it after `git pull`, with no join command.
 * WARRANT_INSTANCE points to another file (tests, the demo).
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { StrKey } from "@stellar/stellar-sdk";

import { x25519FromText } from "./card.js";
import { MAINNET_PASSPHRASE, TESTNET } from "./network.js";

export interface InstanceGuardian {
  index: number;
  address: string;
  /** "x25519:" and 64 hex characters. */
  x25519: string;
  label?: string;
}

/** The file as written. */
export interface InstanceFile {
  network: string;
  networkPassphrase?: string;
  contract: string | null;
  note?: string;
  deployedLedger?: number;
  deployTx?: string;
  grantTx?: string;
  wasmSha256?: string;
  registry?: string;
  auditorId?: number;
  token?: string;
  guardians?: InstanceGuardian[];
  /**
   * Written by update-guardians while a redistribution is on: the current
   * guardians, when `guardians` already lists the new ones. The guardian
   * command takes a file that lists the new guardians only when the network's
   * current guardians are exactly these (the RPC is not authenticated).
   */
  previousGuardians?: InstanceGuardian[];
  /** Authority address to its human label (the contract stores only the label's SHA-256). */
  labels?: Record<string, string>;
  /**
   * Older runs only: the SHA-256 (hex) of a legal basis to its text, in the
   * clear. The text of a court order is now sealed (sealedDocuments) until the
   * notice date, then published with its salt (publishedDocuments).
   */
  documents?: Record<string, string>;
  /** Commitment (hex) of a court order on chain to its sealed copies: the text stays secret until the notice date. */
  sealedDocuments?: Record<string, SealedDocument>;
  /** Commitment (hex) of a court order to its text and salt, published at the notice date. */
  publishedDocuments?: Record<string, PublishedDocument>;
  [k: string]: unknown;
}

/**
 * A court order text sealed to each guardian and to the authority
 * (packages/core/src/orders.ts). The chain holds only its salted commitment.
 */
export interface SealedDocument {
  kind: "legal-basis" | "extension-order";
  /** The authority that sealed it: every box is bound to it. */
  authority: string;
  /** Hex boxes by recipient: "1", "2", "3" for the guardians, "0" for the authority's own copy. */
  boxes: Record<string, string>;
}

/** A court order text published at the notice date, with the salt of its commitment (hex). */
export interface PublishedDocument {
  text: string;
  salt: string;
}

export interface DeployedInstance {
  deployed: true;
  source: string;
  contract: string;
  deployedLedger?: number;
  registry: string;
  auditorId: number;
  token: string;
  guardians: InstanceGuardian[];
  /** The current guardians, when `guardians` already lists a redistribution's new ones (see InstanceFile). */
  previousGuardians?: InstanceGuardian[];
  labels: Record<string, string>;
  documents: Record<string, string>;
  sealedDocuments: Record<string, SealedDocument>;
  publishedDocuments: Record<string, PublishedDocument>;
  file: InstanceFile;
}

export interface MissingInstance {
  deployed: false;
  source: string;
  note: string;
}

export type Instance = DeployedInstance | MissingInstance;

const NOT_YET = "The reference instance is not deployed yet. Run git pull when Otavio says it is ready.";

export function parseInstance(json: unknown, source: string): Instance {
  if (json === null || typeof json !== "object") throw new Error(`${source}: not a JSON object`);
  const f = json as InstanceFile;
  if (f.network !== TESTNET.name) throw new Error(`${source}: network is "${String(f.network)}", but Warrant runs on testnet only`);
  if (f.networkPassphrase !== undefined && f.networkPassphrase !== TESTNET.passphrase) {
    throw new Error(`${source}: network passphrase is not the testnet's${f.networkPassphrase === MAINNET_PASSPHRASE ? " (it is mainnet)" : ""}`);
  }
  if (f.contract === null || f.contract === undefined) return { deployed: false, source, note: f.note ?? NOT_YET };
  if (!StrKey.isValidContract(f.contract)) throw new Error(`${source}: contract "${f.contract}" is not a C... contract id`);
  for (const k of ["registry", "token"] as const) if (!f[k] || !StrKey.isValidContract(f[k]!)) throw new Error(`${source}: ${k} is not a C... contract id`);
  if (!Number.isInteger(f.auditorId) || f.auditorId! < 0) throw new Error(`${source}: auditorId is missing`);
  const check = (gs: InstanceGuardian[], many: string, one: string) => {
    if (gs.length !== 3) throw new Error(`${source}: expected 3 ${many}, found ${gs.length}`);
    gs.forEach((g, i) => {
      if (g.index !== i + 1) throw new Error(`${source}: ${one} ${i + 1} has index ${g.index}`);
      if (!StrKey.isValidEd25519PublicKey(g.address)) throw new Error(`${source}: ${one} ${g.index} address is not a G... account`);
      x25519FromText(g.x25519);
    });
  };
  const gs = f.guardians ?? [];
  check(gs, "guardians", "guardian");
  if (f.previousGuardians !== undefined) check(f.previousGuardians, "previousGuardians", "previous guardian");
  return {
    deployed: true,
    source,
    contract: f.contract,
    deployedLedger: f.deployedLedger,
    registry: f.registry!,
    auditorId: f.auditorId!,
    token: f.token!,
    guardians: gs,
    ...(f.previousGuardians ? { previousGuardians: f.previousGuardians } : {}),
    labels: { ...(f.labels ?? {}) },
    documents: { ...(f.documents ?? {}) },
    sealedDocuments: Object.fromEntries(Object.entries(f.sealedDocuments ?? {}).map(([k, d]) => [k, { ...d, boxes: { ...d.boxes } }])),
    publishedDocuments: { ...(f.publishedDocuments ?? {}) },
    file: f,
  };
}

/** WARRANT_INSTANCE if set, else reference/testnet.json in the repository. */
export function instancePath(env: Record<string, string | undefined>, repoRoot: string): string {
  return env.WARRANT_INSTANCE ? env.WARRANT_INSTANCE : join(repoRoot, "reference", "testnet.json");
}

export function loadInstance(path: string): Instance {
  if (!existsSync(path)) return { deployed: false, source: path, note: NOT_YET };
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    throw new Error(`${path}: not valid JSON (${(err as Error).message})`);
  }
  return parseInstance(json, path);
}

export function saveInstance(path: string, f: InstanceFile): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(f, null, 2)}\n`);
  renameSync(tmp, path);
}

/** The instance file with the sealed copies of one court order added, under its commitment (hex). */
export function withSealedDocument(f: InstanceFile, commitment: string, doc: SealedDocument): InstanceFile {
  return { ...f, sealedDocuments: { ...(f.sealedDocuments ?? {}), [commitment]: doc } };
}

/** The instance file with court order texts published at the notice date, each under its commitment (hex). */
export function withPublishedDocuments(f: InstanceFile, docs: readonly { hash: string; document: PublishedDocument }[]): InstanceFile {
  return { ...f, publishedDocuments: { ...(f.publishedDocuments ?? {}), ...Object.fromEntries(docs.map((d) => [d.hash, d.document])) } };
}
