/**
 * npm run check-mainnet: reads Remura's public deployment of OpenZeppelin
 * Confidential Tokens v0.8.0 on the Stellar mainnet and prints what an issuer
 * like it would do to adopt Warrant. Read-only: public mainnet RPC and
 * Horizon, simulation without any signature, nothing sent.
 *
 *   npm run check-mainnet
 *   npm run check-mainnet -- --record fixtures/mainnet/remura.json   (keep the answers for the tests)
 *
 * Contract ids from the gate report (portao.md, item 1).
 */

import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";

import { Account, Address, Contract, StrKey, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { errorMessage, executableLabel, readExecutable, retrying } from "@warrant/chain";

import { wasmBytes } from "./infra.js";
import { bold, dim, green, red, yellow, type Sink } from "./ui.js";

const MAINNET_RPC = "https://mainnet.sorobanrpc.com";
const MAINNET_HORIZON = "https://horizon.stellar.org";
const MAINNET = "Public Global Stellar Network ; September 2015";

export const REMURA = {
  verifier: "CARRN6VURPPLNO2PGHERBD5IMGSBJT4DGECFKBJP7TWOCPOP4SJVIKXF",
  registry: "CCS2242HA3OB5F7NBYGEHK63YQWKLKCUOXHFRZ4DKPPD6VUIRQ46RJOC",
  token: "CBMEYDHUGZRLMDI5H6URYGZ2XNBBQDQG7C6Z3JXYRMTADX6F24RXVDW4",
} as const;

/** A placeholder for the Warrant contract an issuer would deploy: a valid address that is nobody's. */
export const PLACEHOLDER_WARRANT = StrKey.encodeContract(createHash("sha256").update("Warrant contract placeholder for the adoption simulation").digest());

export type Arg = { u32: number } | { sym: string } | { addr: string };
export type ReadResult = { value: unknown } | { error: string };
export interface AccountInfo {
  thresholds: { low: number; med: number; high: number };
  signers: { key: string; weight: number }[];
}
export interface SimResult {
  ok: boolean;
  minResourceFee?: string;
  auth?: string[];
  error?: string;
}

/** Everything check-mainnet asks the network; live or recorded. */
export interface MainnetPort {
  passphrase(): Promise<string>;
  latestLedger(): Promise<number>;
  wasmSha256(contract: string): Promise<string | null>;
  read(contract: string, fn: string, args: Arg[]): Promise<ReadResult>;
  account(address: string): Promise<AccountInfo | null>;
  simulateGrant(registry: string, warrant: string, admin: string): Promise<SimResult>;
}

export interface Recording {
  recordedAt: string;
  answers: Record<string, unknown>;
}

const key = {
  read: (c: string, fn: string, args: Arg[]) => `read:${c}:${fn}:${JSON.stringify(args)}`,
  wasm: (c: string) => `wasm:${c}`,
  account: (a: string) => `account:${a}`,
};

export class RecordedPort implements MainnetPort {
  constructor(private readonly r: Recording) {}
  private get<T>(k: string): T {
    if (!(k in this.r.answers)) throw new Error(`no recorded answer for ${k}`);
    return this.r.answers[k] as T;
  }
  passphrase = async () => this.get<string>("passphrase");
  latestLedger = async () => this.get<number>("latestLedger");
  wasmSha256 = async (c: string) => this.get<string | null>(key.wasm(c));
  read = async (c: string, fn: string, args: Arg[]) => this.get<ReadResult>(key.read(c, fn, args));
  account = async (a: string) => this.get<AccountInfo | null>(key.account(a));
  simulateGrant = async () => this.get<SimResult>("simulate:grant_role");
}

const argVal = (a: Arg): xdr.ScVal => ("u32" in a ? nativeToScVal(a.u32, { type: "u32" }) : "sym" in a ? xdr.ScVal.scvSymbol(a.sym) : new Address(a.addr).toScVal());
const NULL_ACCOUNT = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

function plain(v: unknown): unknown {
  if (typeof v === "bigint") return v.toString();
  if (v instanceof Uint8Array) return Buffer.from(v).toString("hex");
  if (Array.isArray(v)) return v.map(plain);
  if (v !== null && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, plain(x)]));
  return v;
}

/** The public mainnet RPC and Horizon, read-only. Unsigned transactions are only simulated. */
export class LivePort implements MainnetPort {
  private readonly server = retrying(new rpc.Server(MAINNET_RPC));
  readonly answers: Record<string, unknown> = {};
  private keep<T>(k: string, v: T): T {
    this.answers[k] = v;
    return v;
  }
  async passphrase(): Promise<string> {
    return this.keep("passphrase", (await this.server.getNetwork()).passphrase);
  }
  async latestLedger(): Promise<number> {
    return this.keep("latestLedger", (await this.server.getLatestLedger()).sequence);
  }
  async wasmSha256(contract: string): Promise<string | null> {
    const k = xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: new Address(contract).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent() }));
    // From the raw entry: a CAP-85 external reference is named ("external-ref"), not a decode error.
    return this.keep(key.wasm(contract), executableLabel(await readExecutable(this.server, k)));
  }
  private unsigned(source: string, op: xdr.Operation) {
    return new TransactionBuilder(new Account(source, "0"), { fee: "100", networkPassphrase: MAINNET }).addOperation(op).setTimeout(60).build();
  }
  async read(contract: string, fn: string, args: Arg[]): Promise<ReadResult> {
    const sim = await this.server.simulateTransaction(this.unsigned(NULL_ACCOUNT, new Contract(contract).call(fn, ...args.map(argVal))));
    const r: ReadResult = rpc.Api.isSimulationError(sim) ? { error: sim.error.split("\n")[0]!.slice(0, 120) } : { value: plain(scValToNative(sim.result!.retval)) };
    return this.keep(key.read(contract, fn, args), r);
  }
  async account(address: string): Promise<AccountInfo | null> {
    const res = await fetch(`${MAINNET_HORIZON}/accounts/${address}`);
    if (!res.ok) return this.keep(key.account(address), null);
    const j = (await res.json()) as { thresholds: { low_threshold: number; med_threshold: number; high_threshold: number }; signers: { key: string; weight: number }[] };
    return this.keep(key.account(address), { thresholds: { low: j.thresholds.low_threshold, med: j.thresholds.med_threshold, high: j.thresholds.high_threshold }, signers: j.signers.map((s) => ({ key: s.key, weight: s.weight })) });
  }
  async simulateGrant(registry: string, warrant: string, admin: string): Promise<SimResult> {
    const op = new Contract(registry).call("grant_role", new Address(warrant).toScVal(), xdr.ScVal.scvSymbol("manager"), new Address(admin).toScVal());
    const sim = await this.server.simulateTransaction(this.unsigned(admin, op));
    let r: SimResult;
    if (rpc.Api.isSimulationError(sim)) r = { ok: false, error: sim.error.split("\n")[0]!.slice(0, 160) };
    else {
      const auth = (sim.result?.auth ?? []).map((a) => {
        const c = a.credentials();
        return c.switch().name === "sorobanCredentialsAddress" ? Address.fromScAddress(c.address().address()).toString() : `${admin} (as the transaction source)`;
      });
      r = { ok: true, minResourceFee: String(sim.minResourceFee), auth };
    }
    return this.keep("simulate:grant_role", r);
  }
}

const xlm = (stroops: string) => {
  const v = BigInt(stroops);
  const frac = (v % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return `${v / 10_000_000n}${frac ? `.${frac}` : ""}`;
};
const mark = { ok: green("ok  "), bad: red("FAIL"), info: dim("info") };

export async function checkMainnet(port: MainnetPort, out: Sink): Promise<number> {
  out(bold("Warrant check-mainnet") + dim(" (read-only: public mainnet RPC and Horizon; nothing is signed or sent)"));
  const pass = await port.passphrase();
  if (pass !== MAINNET) {
    out(red(`the RPC answered for "${pass}", not the mainnet; stopping`));
    return 2;
  }
  out(`network: ${pass}, ledger ${await port.latestLedger()}`);

  out("");
  out(bold("Remura's confidential token on mainnet: are its contracts the bytes in wasm/ (which Remura identifies as OpenZeppelin v0.8.0)?"));
  let code = 0;
  for (const role of ["verifier", "registry", "token"] as const) {
    const want = wasmBytes(role).sha256;
    const got = await port.wasmSha256(REMURA[role]);
    if (got === want) out(`  ${mark.ok} ${role.padEnd(8)} ${REMURA[role]}: wasm sha256 ${got.slice(0, 16)}... matches wasm/ (Remura's bytes, which Remura identifies as v0.8.0; our testnet stack runs them)`);
    else {
      out(`  ${mark.bad} ${role.padEnd(8)} ${REMURA[role]}: wasm ${got ?? "not found"} is NOT the v0.8.0 build (${want.slice(0, 16)}...)`);
      code = 1;
    }
  }
  const vAdmin = await port.read(REMURA.verifier, "get_admin", []);
  out(`  ${mark.info} verifier admin: ${"value" in vAdmin && vAdmin.value === null ? "none (renounced: nobody can change the verification keys)" : "value" in vAdmin ? String(vAdmin.value) : vAdmin.error}`);

  out("");
  out(bold("Who controls the auditor key today"));
  const adminR = await port.read(REMURA.registry, "get_admin", []);
  const admin = "value" in adminR && typeof adminR.value === "string" ? adminR.value : null;
  let adminText = admin ?? "unknown";
  if (admin) {
    const acc = await port.account(admin);
    if (acc) {
      const signers = acc.signers.filter((s) => s.weight > 0);
      const t = acc.thresholds;
      adminText += ` (${signers.length} signers, thresholds ${t.low}/${t.med}/${t.high}${signers.every((s) => s.weight === 1) && t.med > 1 ? `: a ${t.med} of ${signers.length} multisig` : ""})`;
    }
  }
  out(`  registry admin: ${adminText}`);
  const roles = await port.read(REMURA.registry, "get_existing_roles", []);
  const managers: string[] = [];
  if ("value" in roles && Array.isArray(roles.value) && roles.value.includes("manager")) {
    const n = await port.read(REMURA.registry, "get_role_member_count", [{ sym: "manager" }]);
    const count = "value" in n ? Number(n.value) : 0;
    for (let i = 0; i < count; i += 1) {
      const m = await port.read(REMURA.registry, "get_role_member", [{ sym: "manager" }, { u32: i }]);
      if ("value" in m) managers.push(String(m.value));
    }
  }
  out(`  registry managers (may register or rotate auditor keys): ${managers.length ? managers.map((m) => (m === admin ? `${m} (the admin itself)` : m)).join(", ") : "none"}`);
  const none: number[] = [];
  for (let id = 0; id <= 3; id += 1) {
    const k = await port.read(REMURA.registry, "get_key", [{ u32: id }]);
    if ("value" in k) out(`  auditor id ${id}: key ${String(k.value).slice(0, 16)}... (one point; who holds its secret is not visible on chain)`);
    else none.push(id);
  }
  if (none.length) out(`  auditor ids ${none.join(", ")}: no key`);
  const tAdmin = await port.read(REMURA.token, "get_admin", []);
  const tRoles = await port.read(REMURA.token, "get_existing_roles", []);
  const comp = await port.read(REMURA.token, "compliance_config", []);
  const c = "value" in comp ? (comp.value as { policy: unknown; sac_passthrough: boolean }) : null;
  out(`  token admin: ${"value" in tAdmin ? String(tAdmin.value) : tAdmin.error}; roles: ${"value" in tRoles && Array.isArray(tRoles.value) ? tRoles.value.join(", ") : "unknown"}; compliance: ${c ? `${c.policy === null ? "no policy" : "a policy"}, sac_passthrough ${c.sac_passthrough}` : "unknown"}`);

  const A = admin ?? "<registry admin>";
  out("");
  out(bold("What Remura would do to adopt Warrant (a plan; nothing here is executed)"));
  out(yellow("  Warrant is testnet only today: its contract and commands refuse the mainnet, and a mainnet launch needs an external audit first."));
  out(`  1. Three independent guardians each create a key and send a public card (npm run guardian -- init).`);
  out(`  2. Deploy the Warrant contract (no admin) with registry ${REMURA.registry}, the three cards and a profile; anyone can do this.`);
  out(`  3. The registry admin ${A} signs grant_role(<warrant>, "manager", ${A}) on ${REMURA.registry}${adminText.includes("multisig") ? ", with the multisig's threshold of signatures" : ""}.`);
  out(`  4. The guardians run the key ceremony; the third confirmation writes the group key K into the registry, either`);
  out(`     rotate_key(0, K, <warrant>): every holder registered under id 0 is covered from then on, nothing changes for them; or`);
  out(`     register_key(1, K, <warrant>): a new auditor id, for accounts that register under it from then on.`);
  out(`     An account cannot change its id (v0.8.0), so a holder under id 0 would open a new account; and the token lets each`);
  out(`     account pick its id: a rule on who may pick this one needs a hook in the token (Hooks::on_register), not shipped here.`);
  out(`  5. Transfers made before keep their old encryption: the old id 0 key still reads those, and only those.`);
  const holders = managers.length ? managers.map((m) => (m === admin ? `${m}, the admin itself, with renounce_role` : m)).join("; ") : "none";
  out(`  6. To leave the quorum as the only way in, the admin gives up the power to grant roles:`);
  out(`     a. revoke_role(<holder>, "manager") for every manager but the Warrant contract (today: ${holders});`);
  out(`     b. get_role_admin("manager") must be empty, so that no other role can grant it;`);
  out(`     c. renounce_admin. Its manager role alone is not enough: an admin can grant "manager" again and rotate`);
  out(`        the key away (docs/THREAT_MODEL.md, "Registry admin"). This cannot be undone.`);

  out("");
  out(bold("Step 3 simulated on mainnet (unsigned, not sent)"));
  if (admin) {
    const sim = await port.simulateGrant(REMURA.registry, PLACEHOLDER_WARRANT, admin);
    if (sim.ok) {
      out(`  ${mark.ok} grant_role(${PLACEHOLDER_WARRANT} [placeholder], "manager", ${admin}) simulates without error`);
      out(`       resource fee about ${xlm(sim.minResourceFee ?? "0")} XLM; it needs the authorization of ${(sim.auth ?? []).join(", ") || "the source account"}; not signed, not sent`);
    } else out(`  ${mark.info} the simulation did not pass: ${sim.error} (not signed, not sent)`);
  } else out(`  ${mark.info} no registry admin read, nothing to simulate`);
  out("");
  out(dim("nothing was signed or sent."));
  return code;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes("--help")) {
    process.stdout.write("npm run check-mainnet [-- --record <file>]: read-only check of Remura's mainnet deployment\n");
    return;
  }
  const i = argv.indexOf("--record");
  const port = new LivePort();
  try {
    process.exitCode = await checkMainnet(port, (l) => process.stdout.write(`${l}\n`));
  } catch (err) {
    process.stderr.write(`could not read the mainnet: ${errorMessage(err)}\n`);
    process.exitCode = 2;
    return;
  }
  if (i >= 0 && argv[i + 1]) {
    const file = argv[i + 1]!;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify({ recordedAt: new Date().toISOString(), answers: port.answers } satisfies Recording, null, 1)}\n`);
    process.stdout.write(`answers recorded in ${file}\n`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main();
