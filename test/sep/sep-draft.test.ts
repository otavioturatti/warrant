/**
 * The SEP draft (docs/sep/sep-draft-quorum-auditor-key.md) stays true to the
 * code it specifies. These tests read files and recompute vectors; they use
 * no network:
 *
 *   - every function, type, event, error and constant the draft gives is in
 *     contracts/warrant/src with the same shape, and the contract has nothing
 *     the draft leaves out;
 *   - the same names are in contracts/warrant/INTERFACE.md, and the error
 *     codes in packages/chain;
 *   - every domain string and group constant in the draft is the code's;
 *   - the draft cites every vector file and each one exists; sep-v1.json is
 *     what packages/core/test/sep-vectors.ts writes, and it verifies;
 *   - the pinned build the draft names is the newest pin of the contract and
 *     has the contract source of this tree.
 *
 * Run: npm run test:sep
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { ERROR_NAMES } from "../../packages/chain/src/errors.js";
import {
  AUTHORITY_POP_DOMAIN,
  FROST_CONTEXT,
  H,
  IDENTITY,
  N,
  be32,
  bundleHash,
  bytesToBigInt,
  challenge,
  concat,
  decodeBundle,
  decodeScope,
  deliveryProofFromBytes,
  encodeBundle,
  encodeScope,
  frostBindingFactors,
  fromHex,
  groupKey,
  lagrangeAtZero,
  mul,
  openDelivery,
  openEnvelope,
  openSealed,
  pointFromHex,
  pointHex,
  proofFromBytes,
  scalarHex,
  scopeHash,
  toHex,
  verificationKey,
  verifyDealing,
  verifyDelivery,
  verifyKeyPossession,
  verifySchnorr,
  verifyShare,
  x25519Keypair,
  type DeliveryItem,
  type Point,
  type PublicDealing,
  type ScopeItem,
} from "../../packages/core/src/index.js";
import { sha256 } from "@noble/hashes/sha2";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SEP = "docs/sep/sep-draft-quorum-auditor-key.md";
const SEP_VECTORS = "test-vectors/INSECURE/sep-v1.json";
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");
const exists = (path: string): boolean => existsSync(join(ROOT, path));

function sepText(): string {
  assert.ok(exists(SEP), `${SEP} is missing`);
  return read(SEP);
}

/** Line comments out, so the shapes below compare code only. */
const uncomment = (s: string): string => s.replace(/\/\/[^\n]*/g, "");
const normType = (t: string): string => t.replace(/soroban_sdk::/g, "").replace(/\s+/g, "");

function rustBlocks(md: string): string {
  return [...md.matchAll(/```rust\n([\s\S]*?)```/g)].map((m) => m[1]!).join("\n");
}

/** Splits on commas outside <...>. */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "<") depth += 1;
    if (ch === ">") depth -= 1;
    if (ch === "," && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.replace(/\s+/g, " ").trim()).filter((x) => x.length > 0);
}

/** `name: Type` with the type normalized. */
function field(s: string): string {
  const m = /^(?:pub\s+)?(\w+)\s*:\s*(.+)$/.exec(s.trim());
  assert.ok(m, `not a field: ${s}`);
  return `${m[1]}: ${normType(m[2]!)}`;
}

/** The body of `pub trait <name> { ... }`, up to the brace that closes it at the start of a line. */
function traitBody(src: string, name: string): string {
  const m = new RegExp(`pub trait ${name}\\s*\\{([\\s\\S]*?)\\n\\}`).exec(src);
  assert.ok(m, `no trait ${name}`);
  return m[1]!;
}

type Fn = { params: string[]; ret: string };

function functions(src: string, re: RegExp): Map<string, Fn> {
  const out = new Map<string, Fn>();
  for (const m of uncomment(src).matchAll(re)) {
    const params = splitTop(m[2]!).map(field).filter((p) => !p.endsWith(": Env"));
    out.set(m[1]!, { params, ret: normType(m[3] ?? "()") });
  }
  return out;
}

const SEP_FN = /\bfn\s+(\w+)\s*\(([^)]*)\)\s*(?:->\s*([^;{]+?))?\s*;/g;
const RUST_PUB_FN = /pub fn\s+(\w+)\s*\(([^)]*)\)\s*(?:->\s*([^{]+?))?\s*\{/g;

/**
 * The `#[contractimpl]` blocks of the contract crate (lib.rs and the modules
 * dkg.rs, pop.rs, warrants.rs, trail.rs): the contract's exported functions.
 * Each block ends at the first closing brace at the start of a line.
 */
function contractImpl(): string {
  const files = execFileSync("git", ["ls-files", "contracts/warrant/src/*.rs", ":(exclude)contracts/warrant/src/test"], { cwd: ROOT, encoding: "utf8" })
    .split("\n")
    .filter((f) => f && exists(f));
  const head = "#[contractimpl]\nimpl WarrantContract {";
  const blocks: string[] = [];
  for (const f of files) {
    const src = read(f);
    for (let at = src.indexOf(head); at >= 0; at = src.indexOf(head, at + 1)) {
      const end = src.indexOf("\n}\n", at);
      assert.ok(end > at, `${f}: a #[contractimpl] block does not close`);
      blocks.push(src.slice(at, end));
    }
  }
  assert.ok(blocks.length >= 5, `found ${blocks.length} #[contractimpl] blocks in contracts/warrant/src`);
  return blocks.join("\n");
}

type Event = { name: string; topics: string[]; data: string[] };

function events(src: string): Map<string, Event> {
  const out = new Map<string, Event>();
  for (const m of uncomment(src).matchAll(/#\[contractevent\(topics = \["(\w+)"\]\)\]\s*pub struct \w+\s*\{([^}]*)\}/g)) {
    const topics: string[] = [];
    const data: string[] = [];
    for (const raw of splitTop(m[2]!)) {
      const isTopic = raw.startsWith("#[topic]");
      const f = field(raw.replace("#[topic]", ""));
      (isTopic ? topics : data).push(f);
    }
    // The data is a map with sorted keys: its order carries no meaning.
    out.set(m[1]!, { name: m[1]!, topics, data: data.sort() });
  }
  return out;
}

type TypeDef = { kind: string; body: string[] };

function contractTypes(src: string): Map<string, TypeDef> {
  const out = new Map<string, TypeDef>();
  for (const m of uncomment(src).matchAll(/#\[contracttype\](?:\s*#\[derive\([^)]*\)\])?\s*pub (struct|enum) (\w+)\s*\{([^}]*)\}/g)) {
    const body = m[1] === "struct" ? splitTop(m[3]!).map(field) : splitTop(m[3]!);
    out.set(m[2]!, { kind: m[1]!, body });
  }
  return out;
}

function errors(src: string): Map<string, number> {
  const m = /#\[contracterror\][\s\S]*?pub enum Error\s*\{([^}]*)\}/.exec(uncomment(src));
  assert.ok(m, "no #[contracterror] enum Error");
  return new Map([...m[1]!.matchAll(/(\w+)\s*=\s*(\d+)/g)].map((x) => [x[1]!, Number(x[2])]));
}

function constants(src: string): Map<string, string> {
  return new Map([...uncomment(src).matchAll(/pub const (\w+): (\w+) = ([^;]+);/g)].map((m) => [m[1]!, `${m[2]} = ${m[3]!.replace(/_/g, "").trim()}`]));
}

const sorted = <T>(m: Map<string, T>): Array<[string, T]> => [...m.entries()].sort(([a], [b]) => (a < b ? -1 : 1));

test("sep: the preamble follows the SEP template and the sections come in its order", () => {
  const sep = sepText();
  const preamble = /^## Preamble\n\n```\n([\s\S]*?)```/.exec(sep);
  assert.ok(preamble, "the draft starts with ## Preamble and a fenced block");
  const fields = new Map([...preamble[1]!.matchAll(/^(\w+): (.+)$/gm)].map((m) => [m[1]!, m[2]!.trim()]));
  for (const k of ["SEP", "Title", "Author", "Status", "Created", "Updated", "Version", "Discussion"]) assert.ok(fields.has(k), `preamble field ${k}`);
  assert.equal(fields.get("SEP"), "To Be Assigned", "a draft does not pick its own number");
  assert.equal(fields.get("Status"), "Draft");
  assert.equal(fields.get("Author"), "@otavioturatti");
  assert.match(fields.get("Created")!, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(fields.get("Updated")!, /^\d{4}-\d{2}-\d{2}$/);
  const version = fields.get("Version")!;
  assert.match(version, /^0\.\d+\.\d+$/, "a draft keeps major version 0");
  const headings = [...sep.matchAll(/^## (.+)$/gm)].map((m) => m[1]!);
  const order = ["Preamble", "Simple Summary", "Dependencies", "Motivation", "Abstract", "Specification", "Design Rationale", "Security Concerns", "Test Vectors", "Implementations", "Changelog"];
  assert.deepEqual(headings, order);
  assert.match(sep, /RFC 2119/);
  assert.ok(sep.includes(`- \`v${version}\``), `the changelog has an entry for v${version}`);
});

test("sep: every contract function is specified with the contract's parameters and return type, and has its own rules", () => {
  const sep = sepText();
  const rust = rustBlocks(sep);
  const specified = functions(traitBody(rust, "QuorumAuditorKey"), SEP_FN);
  const implemented = functions(contractImpl(), RUST_PUB_FN);
  assert.ok(implemented.size >= 45, `found ${implemented.size} contract functions`);
  assert.deepEqual(sorted(specified), sorted(implemented));
  // The registry calls the contract makes, in both modes.
  const lib = read("contracts/warrant/src/lib.rs");
  for (const t of ["AuditorRegistry", "BoundAuditorRegistry"]) {
    assert.deepEqual(sorted(functions(traitBody(rust, t), SEP_FN)), sorted(functions(traitBody(lib, t), SEP_FN)), `trait ${t}`);
  }
  const iface = read("contracts/warrant/INTERFACE.md");
  for (const name of implemented.keys()) {
    assert.ok(iface.includes(`${name}(`), `INTERFACE.md does not name ${name}`);
    const heading = new RegExp(`^#### \`${name}\`$`, "m").test(sep);
    const row = sep.includes(`| \`${name}(`);
    assert.ok(heading || row, `the draft gives ${name} no rules: a "#### \`${name}\`" section or a read-function row`);
  }
});

test("sep: the types are the contract's, field by field", () => {
  const specified = contractTypes(rustBlocks(sepText()));
  const implemented = contractTypes(read("contracts/warrant/src/types.rs"));
  assert.ok(implemented.size >= 30, `found ${implemented.size} contract types`);
  assert.deepEqual(sorted(specified), sorted(implemented));
});

test("sep: the events are the contract's, with the same topics and data, and INTERFACE.md lists them", () => {
  const sep = sepText();
  const specified = events(rustBlocks(sep));
  const implemented = events(read("contracts/warrant/src/events.rs"));
  assert.ok(implemented.size >= 30, `found ${implemented.size} events`);
  assert.deepEqual(sorted(specified), sorted(implemented));
  const iface = read("contracts/warrant/INTERFACE.md");
  for (const name of implemented.keys()) assert.ok(iface.includes(`| \`${name}\` |`), `INTERFACE.md, section 7, does not list ${name}`);
  // Every event a function's rules name exists.
  for (const line of sep.split("\n").filter((l) => /^- Events?\b/.test(l))) {
    for (const m of line.matchAll(/`(\w+)`/g)) assert.ok(implemented.has(m[1]!), `the draft names an event ${m[1]} that the contract does not emit`);
  }
});

test("sep: the error codes are the contract's, INTERFACE.md's and packages/chain's", () => {
  const sep = sepText();
  const specified = errors(rustBlocks(sep));
  const implemented = errors(read("contracts/warrant/src/types.rs"));
  assert.ok(implemented.size >= 50, `found ${implemented.size} errors`);
  assert.deepEqual(sorted(specified), sorted(implemented));
  const iface = read("contracts/warrant/INTERFACE.md");
  for (const [name, code] of implemented) {
    assert.equal(ERROR_NAMES[code], name, `packages/chain names error ${code} differently`);
    assert.match(iface, new RegExp(`\\|\\s*${code}\\s*\\|\\s*${name}\\s*\\|`), `INTERFACE.md, section 8, lacks ${code} ${name}`);
  }
  assert.equal(Object.keys(ERROR_NAMES).length, implemented.size, "packages/chain knows every error and no other");
  for (const line of sep.split("\n").filter((l) => /^- Errors\b/.test(l))) {
    for (const m of line.matchAll(/`(\w+)`/g)) assert.ok(implemented.has(m[1]!), `the draft names an error ${m[1]} that the contract does not have`);
  }
});

test("sep: the constants, domain strings and group parameters are the code's", () => {
  const sep = sepText();
  assert.deepEqual(sorted(constants(rustBlocks(sep))), sorted(constants(read("contracts/warrant/src/types.rs"))));
  const sources = execFileSync("git", ["ls-files", "packages/*/src/*.ts", "contracts/warrant/src/*.rs"], { cwd: ROOT, encoding: "utf8" })
    .split("\n")
    .filter((f) => f && exists(f))
    .map(read)
    .join("\n");
  const inCode = new Set([...sources.matchAll(/"(WARRANT_[A-Z0-9_]+_V\d+)"/g)].map((m) => m[1]!));
  const inSep = new Set([...sep.matchAll(/\b(WARRANT_[A-Z0-9_]+_V\d+)\b/g)].map((m) => m[1]!));
  assert.ok(inCode.size >= 10, `found ${inCode.size} domain strings in the code`);
  assert.deepEqual([...inSep].sort(), [...inCode].sort());
  for (const s of ["openzeppelin/confidential-token/v1:auditor-key-possession", "warrant/event/v1|"]) {
    assert.ok(sep.includes(s), `the draft must give ${s}`);
    assert.ok(sources.includes(s), `the code no longer uses ${s}`);
  }
  const hex = (name: string): string => {
    const m = new RegExp(`^${name.replace(".", "\\.")} = 0x([0-9a-f]{64})$`, "m").exec(sep);
    assert.ok(m, `the draft must give ${name} = 0x... on a line of its own`);
    return m[1]!;
  };
  assert.equal(hex("q"), N.toString(16).padStart(64, "0"), "q is Grumpkin's group order");
  const rBe = /const R_BE: \[u8; 32\] = \[([^\]]*)\]/.exec(read("contracts/warrant/src/grumpkin.rs"))![1]!;
  assert.equal(hex("r"), [...rBe.matchAll(/0x([0-9a-f]{2})/g)].map((m) => m[1]).join(""), "r is the contract's R_BE");
  const h = pointHex(H);
  assert.equal(hex("H.x"), h.slice(0, 64));
  assert.equal(hex("H.y"), h.slice(64));
  assert.ok(sep.includes("y^2 = x^3 - 17"));
});

test("sep: the draft cites every vector file, and each one it cites exists", () => {
  const sep = sepText();
  const cited = new Set([...sep.matchAll(/\b((?:test-vectors\/INSECURE|packages\/core\/test\/vectors)\/[\w.-]+\.json)\b/g)].map((m) => m[1]!));
  const onDisk = [
    ...readdirSync(join(ROOT, "test-vectors/INSECURE")).map((f) => `test-vectors/INSECURE/${f}`),
    ...readdirSync(join(ROOT, "packages/core/test/vectors")).map((f) => `packages/core/test/vectors/${f}`),
  ].filter((f) => f.endsWith(".json"));
  for (const f of cited) assert.ok(exists(f), `the draft cites ${f}, which does not exist`);
  for (const f of onDisk) assert.ok(cited.has(f), `the draft does not cite ${f}`);
  assert.ok(cited.has(SEP_VECTORS));
  for (const s of ["packages/core/test/sep-vectors.ts", "packages/core/scripts/make-sep-vectors.ts"]) {
    assert.ok(sep.includes(s), `the draft must name ${s}`);
    assert.ok(exists(s), `${s} is missing`);
  }
});

test("sep: sep-v1.json is what the generator writes, byte for byte", async () => {
  const { sepVectors } = (await import("../../packages/core/test/sep-vectors.js")) as { sepVectors: () => unknown };
  assert.ok(exists(SEP_VECTORS), `${SEP_VECTORS} is missing`);
  assert.equal(read(SEP_VECTORS), `${JSON.stringify(sepVectors(), null, 2)}\n`, "regenerate with: npx tsx packages/core/scripts/make-sep-vectors.ts");
});

type Hex = string;
interface SepVectors {
  contexts: { networkPassphrase: string; networkId: Hex; contract: string; instance: Hex; epoch: number; dkgCtx: Hex; authority: string; authorityCtx: Hex };
  transcripts: Array<{ domain: string; ctx: Hex; points: Hex[]; preimage: Hex; challenge: Hex }>;
  guardians: Array<{ index: number; x25519SecretTestOnly: Hex; x25519Public: Hex }>;
  dkg: {
    dealers: Array<{ dealer: number; coefficientsTestOnly: Hex[]; A0: Hex; A1: Hex; pok: Hex; shares: Array<{ to: number; shareTestOnly: Hex; info: Hex; ephemeralSecretTestOnly: Hex; nonce: Hex; box: Hex }> }>;
    groupKey: Hex;
    verificationKeys: Hex[];
    finalSharesTestOnly: Hex[];
  };
  lagrange: Array<{ set: number[]; lambdas: Hex[] }>;
  authority: { aTestOnly: Hex; A: Hex; pop: Hex; x25519SecretTestOnly: Hex; x25519Public: Hex };
  event: { txHash: Hex; eventIndex: number; rE: Hex };
  opening: { partials: Array<{ index: number; D: Hex }>; pairs: Array<{ set: number[]; S: Hex }> };
  delivery: { warrant: number; ctx: Hex; items: Array<{ guardian: number; U: Hex; V: Hex; proof: Hex }> };
  scope: { items: Array<{ txHash: Hex; eventIndex: number; rE: Hex }>; salt: Hex; hash: Hex; payload: Hex; legalBasisHash: Hex; info: Hex; envelope: Hex };
  bundle: { warrant: number; guardian: number; hash: Hex; payload: Hex; info: Hex; envelope: Hex };
  pop: { registry: string; auditorId: number; session: number; signers: number[]; D: Hex[]; E: Hex[]; msg: Hex; rho: Hex[]; R: Hex; c: Hex; s: Hex };
}

test("sep: sep-v1.json verifies with the implementation", () => {
  const v = JSON.parse(read(SEP_VECTORS)) as SepVectors;
  const P = (h: Hex): Point => pointFromHex(h);
  const S = (h: Hex): bigint => bytesToBigInt(fromHex(h));
  const utf8 = (s: string) => new TextEncoder().encode(s);

  // Every transcript hashes to its challenge, and the implementation computes the same challenge.
  assert.equal(v.transcripts.length, 4);
  for (const t of v.transcripts) {
    const want = concat(be32(t.domain.length), utf8(t.domain), be32(fromHex(t.ctx).length), fromHex(t.ctx), ...t.points.map(fromHex));
    assert.equal(toHex(want), t.preimage, `${t.domain}: preimage`);
    assert.equal(toHex(sha256(want).slice(0, 16)), t.challenge, `${t.domain}: first 16 bytes of SHA-256`);
    assert.equal(challenge(t.domain, fromHex(t.ctx), t.points.map(P)), S(t.challenge), `${t.domain}: challenge()`);
  }

  // DKG: proofs of knowledge, sealed shares, Feldman checks, K and K_i.
  const params = { n: 3, t: 2, ctx: fromHex(v.contexts.dkgCtx) };
  const pubs: PublicDealing[] = v.dkg.dealers.map((d) => ({ dealer: d.dealer, commitments: [P(d.A0), P(d.A1)], pok: proofFromBytes(fromHex(d.pok)) }));
  for (const [k, d] of v.dkg.dealers.entries()) {
    assert.ok(verifyDealing(pubs[k]!, params), `dealer ${d.dealer}: proof of knowledge`);
    assert.equal(d.shares.length, 2, "a dealer seals a share to each other guardian");
    for (const s of d.shares) {
      const g = v.guardians.find((x) => x.index === s.to)!;
      const me = x25519Keypair(fromHex(g.x25519SecretTestOnly));
      assert.equal(toHex(openSealed(me, fromHex(s.box), fromHex(s.info))), s.shareTestOnly, `share ${d.dealer} to ${s.to} opens`);
      assert.ok(verifyShare(pubs[k]!, s.to, S(s.shareTestOnly)));
      assert.equal(toHex(fromHex(s.box).slice(0, 32)), toHex(x25519Keypair(fromHex(s.ephemeralSecretTestOnly)).publicKey), "the box starts with the ephemeral public key");
      assert.equal(toHex(fromHex(s.box).slice(32, 44)), s.nonce, "then the nonce");
    }
  }
  assert.equal(pointHex(groupKey(pubs)), v.dkg.groupKey);
  for (let i = 1; i <= 3; i += 1) {
    assert.equal(pointHex(verificationKey(i, pubs)), v.dkg.verificationKeys[i - 1]);
    assert.equal(pointHex(mul(S(v.dkg.finalSharesTestOnly[i - 1]!), H)), v.dkg.verificationKeys[i - 1], `k_${i}·H == K_${i}`);
  }

  // Partials combine to the same S from every pair.
  const rE = P(v.event.rE);
  for (const p of v.opening.partials) assert.equal(pointHex(mul(S(v.dkg.finalSharesTestOnly[p.index - 1]!), rE)), p.D);
  assert.equal(v.opening.pairs.length, 3);
  for (const pair of v.opening.pairs) {
    const lambdas = lagrangeAtZero(pair.set);
    assert.deepEqual(v.lagrange.find((l) => l.set.join() === pair.set.join())!.lambdas, pair.set.map((i) => scalarHex(lambdas.get(i)!)));
    const sum = pair.set.reduce((acc, i) => acc.add(mul(lambdas.get(i)!, P(v.opening.partials.find((p) => p.index === i)!.D))), IDENTITY as Point);
    assert.equal(pointHex(sum), pair.S, `pair ${pair.set}`);
    assert.equal(pair.S, v.opening.pairs[0]!.S, "every pair gives the same S");
  }

  // The authority's proof of possession, and the encrypted deliveries it opens.
  const A = P(v.authority.A);
  assert.ok(verifySchnorr(AUTHORITY_POP_DOMAIN, proofFromBytes(fromHex(v.authority.pop)), A, fromHex(v.contexts.authorityCtx)));
  for (const d of v.delivery.items) {
    const Ki = P(v.dkg.verificationKeys[d.guardian - 1]!);
    const delivery = { index: d.guardian, U: P(d.U), V: P(d.V), proof: deliveryProofFromBytes(fromHex(d.proof)) };
    assert.ok(verifyDelivery(delivery, Ki, rE, A, fromHex(v.delivery.ctx)), `delivery of guardian ${d.guardian}`);
    assert.equal(pointHex(openDelivery(S(v.authority.aTestOnly), delivery)), v.opening.partials.find((p) => p.index === d.guardian)!.D);
  }

  // The scope: hash, padded payload, and an envelope every guardian and the authority open.
  const items: ScopeItem[] = v.scope.items.map((it) => ({ event: { txHash: fromHex(it.txHash), eventIndex: it.eventIndex }, rE: fromHex(it.rE) }));
  assert.equal(toHex(scopeHash(items, fromHex(v.scope.salt))), v.scope.hash);
  assert.equal(toHex(encodeScope(items, fromHex(v.scope.salt))), v.scope.payload);
  assert.equal(decodeScope(fromHex(v.scope.payload)).items.length, items.length);
  const readers = [...v.guardians.map((g) => g.x25519SecretTestOnly), v.authority.x25519SecretTestOnly];
  readers.forEach((secret, slot) => {
    assert.equal(toHex(openEnvelope(x25519Keypair(fromHex(secret)), slot, fromHex(v.scope.envelope), fromHex(v.scope.info))), v.scope.payload, `scope slot ${slot}`);
  });

  // The bundle of one guardian: hash, payload, and the authority's slot 0.
  const bundle: DeliveryItem[] = decodeBundle(fromHex(v.bundle.payload));
  assert.equal(toHex(bundleHash(v.bundle.warrant, v.bundle.guardian, bundle)), v.bundle.hash);
  assert.equal(toHex(encodeBundle(bundle)), v.bundle.payload);
  assert.equal(toHex(openEnvelope(x25519Keypair(fromHex(v.authority.x25519SecretTestOnly)), 0, fromHex(v.bundle.envelope), fromHex(v.bundle.info))), v.bundle.payload);

  // The threshold proof of possession: msg, the binding factors of RFC 9591 section 4.4, R; then the #983 registry's check over the DKG's K.
  assert.equal(v.pop.msg, toHex(concat(utf8("openzeppelin/confidential-token/v1:auditor-key-possession"), utf8(v.pop.registry), be32(v.pop.auditorId))));
  const list = v.pop.signers.map((g, x) => ({ identifier: g, hiding: fromHex(v.pop.D[x]!), binding: fromHex(v.pop.E[x]!) }));
  const rhos = frostBindingFactors(FROST_CONTEXT, fromHex(v.dkg.groupKey), fromHex(v.pop.msg), list, N);
  assert.deepEqual(v.pop.rho, rhos.map(scalarHex), "rho_a, rho_b");
  const R = v.pop.signers.reduce((acc, _, x) => acc.add(P(v.pop.D[x]!)).add(mul(rhos[x]!, P(v.pop.E[x]!))), IDENTITY as Point);
  assert.equal(pointHex(R), v.pop.R, "R = sum (D_i + rho_i*E_i)");
  assert.ok(verifyKeyPossession(v.pop.registry, v.pop.auditorId, P(v.dkg.groupKey), fromHex(v.pop.c), S(v.pop.s)));
});

test("sep: every long hex value in the draft comes from a vector file or a recorded run", () => {
  const sep = sepText();
  const pins = read("deployments/warrant-wasm.json");
  const sources = [
    ...readdirSync(join(ROOT, "test-vectors/INSECURE")).map((f) => `test-vectors/INSECURE/${f}`),
    ...readdirSync(join(ROOT, "packages/core/test/vectors")).map((f) => `packages/core/test/vectors/${f}`),
    ...readdirSync(join(ROOT, "contracts/warrant/evidence")).map((f) => `contracts/warrant/evidence/${f}`),
    ...readdirSync(join(ROOT, "fixtures/demo")).map((f) => `fixtures/demo/${f}`),
  ]
    .filter((f) => /\.(json|log|md)$/.test(f))
    .map(read)
    .join("\n");
  const group = new Set([N.toString(16).padStart(64, "0"), pointHex(H).slice(0, 64), pointHex(H).slice(64)]);
  const rBe = /^r = 0x([0-9a-f]{64})$/m.exec(sep)?.[1];
  if (rBe) group.add(rBe);
  for (const m of sep.matchAll(/(?<![0-9a-fA-F])[0-9a-f]{64,}(?![0-9a-fA-F])/g)) {
    const h = m[0];
    assert.ok(group.has(h) || sources.includes(h) || pins.includes(h), `${h.slice(0, 16)}... is in no vector file, recorded run or pin`);
  }
});

type Pin = { name: string; commit: string; crate: string; sha256: string; contracts: string[] };

test("sep: the draft names the newest pinned build of the contract, and this tree has its source", () => {
  const sep = sepText();
  const pins = (JSON.parse(read("deployments/warrant-wasm.json")) as { pins: Pin[] }).pins.filter((p) => p.crate === "contracts/warrant");
  const newest = pins[pins.length - 1]!;
  const named = new Set([...sep.matchAll(/`(warrant-[\w-]+)`/g)].map((m) => m[1]!).filter((n) => pins.some((p) => p.name === n)));
  assert.deepEqual([...named], [newest.name], `the draft must name the newest pinned build, ${newest.name}, and no other`);
  assert.ok(sep.includes(newest.commit), `the draft must give the commit ${newest.commit}`);
  assert.ok(sep.includes(newest.sha256), `the draft must give the wasm SHA-256 ${newest.sha256}`);
  try {
    // The tests in src/test do not enter the wasm (as in packages/tools/test/pin.test.ts): a new test needs no new build.
    execFileSync("git", ["diff", "--quiet", newest.commit, "--", "contracts/warrant/src", "contracts/warrant/Cargo.toml", ":(exclude)contracts/warrant/src/test"], { cwd: ROOT });
  } catch {
    assert.fail(`contracts/warrant changed since ${newest.name} (${newest.commit}): pin a new build and update the draft`);
  }
  const implementations = sep.slice(sep.indexOf("\n## Implementations\n"), sep.indexOf("\n## Changelog\n"));
  const cited = [...implementations.matchAll(/\bC[A-Z2-7]{55}\b/g)].map((m) => m[0]);
  assert.ok(cited.length >= 1, "the implementations section cites at least one testnet instance");
  for (const c of cited) assert.ok(newest.contracts.includes(c), `${c} is not an instance of ${newest.name}`);
});
