/**
 * Why a call would fail, from a simulation with authorization enforced.
 *
 * The default simulation records the authorizations a call needs instead of
 * checking them, so a call that needs a signature nobody can give simulates
 * fine and then fails on chain as invokeHostFunctionTrapped, with no reason
 * in the result. Simulating in "enforce" mode makes the host check every
 * require_auth; its error and diagnostic events then say which address
 * refused, in which function, and whether the contract or the host decided.
 */

import { Account, BASE_FEE, Contract, TransactionBuilder, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";

import { TESTNET } from "./network.js";
import { rpcServer } from "./tx.js";

export interface SimulationFailure {
  /** As the host writes it, for example "Error(Auth, InvalidAction)" or "Error(Contract, #3303)". */
  error: string;
  type: string;
  code: string;
  /** The contract's own error number, or null when the host refused (authorization, budget, storage). */
  contractCode: number | null;
  /** The contract function the transaction called. */
  fn: string | null;
  /** The host function that failed, for example require_auth. */
  hostFunction: string | null;
  /** The texts of the error events, for example "Unauthorized function call for address C...". */
  messages: string[];
  /** One line for people. */
  line: string;
}

const text = (v: unknown): string => {
  if (typeof v === "string") return v;
  if (v instanceof Uint8Array) return Buffer.from(v).toString("hex");
  if (Array.isArray(v)) return v.map(text).join(" ");
  return String(v);
};

/** Reads the host error text and the diagnostic events of a failed simulation. */
export function describeSimulationFailure(error: string, events: xdr.DiagnosticEvent[]): SimulationFailure {
  const m = /Error\((\w+), (#?\w+)\)/.exec(error);
  const type = m?.[1] ?? "unknown";
  const code = m?.[2] ?? "unknown";
  const contractCode = type === "Contract" && /^#\d+$/.test(code) ? Number(code.slice(1)) : null;
  let fn: string | null = null;
  let hostFunction: string | null = null;
  const messages: string[] = [];
  for (const e of events) {
    let topics: unknown[];
    let data: unknown;
    try {
      const body = e.event().body().v0();
      topics = body.topics().map((t) => scValToNative(t) as unknown);
      data = scValToNative(body.data()) as unknown;
    } catch {
      continue;
    }
    if (topics[0] === "fn_call" && fn === null && typeof topics[2] === "string") fn = topics[2];
    if (topics[0] !== "error") continue;
    const t = text(data);
    const hf = /failed host function call: (\w+)/.exec(t);
    if (hf) hostFunction = hf[1]!;
    else messages.push(t);
  }
  const where = [fn ? `in ${fn}` : null, hostFunction ? `at ${hostFunction}` : null].filter(Boolean).join(", ");
  const head = m ? m[0] : error.split("\n")[0]!;
  const line = `${head}${where ? ` ${where}` : ""}${messages.length ? `: ${messages.join("; ")}` : ""}`;
  return { error: head, type, code, contractCode, fn, hostFunction, messages, line };
}

export type EnforcedSimulation = { ok: true } | { ok: false; failure: SimulationFailure };

/**
 * Simulates `contractId.method(args)` sent by `source` with authorization
 * enforced. Nothing is signed or sent.
 */
export async function simulateEnforced(
  source: string,
  contractId: string,
  method: string,
  args: xdr.ScVal[],
  port: Pick<rpc.Server, "simulateTransaction"> = rpcServer(),
): Promise<EnforcedSimulation> {
  const tx = new TransactionBuilder(new Account(source, "0"), { fee: BASE_FEE, networkPassphrase: TESTNET.passphrase })
    .addOperation(new Contract(contractId).call(method, ...args))
    .setTimeout(60)
    .build();
  const sim = await port.simulateTransaction(tx, undefined, "enforce");
  if (!rpc.Api.isSimulationError(sim)) return { ok: true };
  return { ok: false, failure: describeSimulationFailure(sim.error, sim.events ?? []) };
}
