/**
 * Recorded RPC answers for the tests: record.ts writes them from the
 * testnet, replay() answers the same requests offline. A request is keyed by
 * its method and parameters; getLatestLedger and simulateTransaction answers
 * keep only what the reader reads.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Rpc } from "../src/rpc.js";
import { invokeEnvelope, u32 } from "../src/xdr.js";

export const FIXTURES = join(import.meta.dirname, "fixtures");

export interface Recording {
  note: string;
  contract: string;
  recordedAt: string;
  calls: Record<string, unknown>;
}

export const callKey = (method: string, params?: Record<string, unknown>): string => `${method} ${params ? JSON.stringify(params) : ""}`;

export function trim(method: string, result: unknown): unknown {
  if (result === null || typeof result !== "object") return result;
  if (method === "getLatestLedger") {
    const l = result as { sequence: number; closeTime?: string; protocolVersion?: number };
    return { sequence: l.sequence, closeTime: l.closeTime, protocolVersion: l.protocolVersion };
  }
  if (method !== "simulateTransaction") return result;
  const r = result as { error?: string; results?: { xdr: string }[]; latestLedger?: number };
  return { latestLedger: r.latestLedger, ...(r.error !== undefined ? { error: r.error } : {}), ...(r.results ? { results: r.results.map((x) => ({ xdr: x.xdr })) } : {}) };
}

export function recording(rpc: Rpc, calls: Record<string, unknown>): Rpc {
  return async (method, params) => {
    const result = await rpc(method, params);
    calls[callKey(method, params)] = trim(method, result);
    return result;
  };
}

export function loadRecording(name: string): Recording {
  return JSON.parse(readFileSync(join(FIXTURES, name), "utf8")) as Recording;
}

/** Answers from a recording; a request it does not hold fails the test. */
/**
 * The recorded instances run builds from before the redistribution of the
 * shares: the testnet answers a call to a function such a build does not
 * export with this simulation error, which is what the reader reads there.
 */
const NO_SUCH_FUNCTION = { error: "HostError: Error(WasmVm, MissingValue)\nEvent log (newest first):\n   0: [Diagnostic Event] topics:[error, Error(WasmVm, MissingValue)], data:\"trying to invoke non-existent contract function\"" };
const readsAddedLater = (contract: string) => new Set([invokeEnvelope(contract, "generation", []), invokeEnvelope(contract, "generation_info", [u32(1)])]);

export function replay(rec: Recording): Rpc {
  const later = readsAddedLater(rec.contract);
  return async (method, params) => {
    const k = callKey(method, params);
    if (!(k in rec.calls) && method === "simulateTransaction" && later.has(String(params?.transaction))) return structuredClone(NO_SUCH_FUNCTION);
    if (!(k in rec.calls)) throw new Error(`not recorded: ${k.slice(0, 160)}`);
    return structuredClone(rec.calls[k]);
  };
}

/** Every XDR value a recording holds: event topics and values, simulation results. */
export function recordedXdr(rec: Recording): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(rec.calls)) {
    if (k.startsWith("getEvents ")) for (const e of (v as { events: { topic: string[]; value: string }[] }).events) out.push(...e.topic, e.value);
    if (k.startsWith("simulateTransaction ")) for (const r of (v as { results?: { xdr: string }[] }).results ?? []) out.push(r.xdr);
  }
  return out;
}
