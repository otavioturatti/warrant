/**
 * A simulation with authorization enforced says why a call would fail
 * before it is sent. The default simulation records authorization instead
 * of checking it, so a call that needs a signature nobody can give
 * simulates fine and then fails on chain as invokeHostFunctionTrapped,
 * without a reason. The fixture is a real testnet answer (npm run demo:pop,
 * step 5: the registry's manager tries rotate_key on an auditor id bound to
 * the Warrant contract).
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { Keypair, rpc, xdr, type Transaction } from "@stellar/stellar-sdk";

import { describeSimulationFailure, simulateEnforced, u32Val } from "../src/index.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const FIX = JSON.parse(readFileSync(join(ROOT, "fixtures/simulation/rotate-key-enforced.json"), "utf8")) as { error: string; events: string[] };
const events = () => FIX.events.map((e) => xdr.DiagnosticEvent.fromXDR(e, "base64"));
const REGISTRY = "CCJTDHO3VZ6MXF7L3DZCOCDX7GABC73BGSZBB3MARMPWJSNP6B7VSWSV";
const WARRANT = "CAX2FGFYRCEFF7M3OW6QZA3UMWXVTHPDMHXKURM6SQXKXMZ2EOFXIBMT";

test("the recorded refusal of rotate_key reads as the host's authorization error at require_auth, naming the bound Warrant contract", () => {
  const f = describeSimulationFailure(FIX.error, events());
  assert.equal(f.error, "Error(Auth, InvalidAction)");
  assert.equal(f.type, "Auth");
  assert.equal(f.code, "InvalidAction");
  assert.equal(f.contractCode, null, "no contract error code: the registry did not decide this, the host did");
  assert.equal(f.fn, "rotate_key");
  assert.equal(f.hostFunction, "require_auth");
  assert.deepEqual(f.messages, [`Unauthorized function call for address ${WARRANT}`]);
  assert.equal(f.line, `Error(Auth, InvalidAction) in rotate_key, at require_auth: Unauthorized function call for address ${WARRANT}`);
});

test("a contract error reads with its number", () => {
  const f = describeSimulationFailure("HostError: Error(Contract, #3303)\n\nEvent log (newest first): ...", []);
  assert.equal(f.type, "Contract");
  assert.equal(f.code, "#3303");
  assert.equal(f.contractCode, 3303);
  assert.equal(f.line, "Error(Contract, #3303)");
});

test("simulateEnforced asks the RPC for enforce mode and returns the reason; a call that passes returns ok", async () => {
  const modes: unknown[] = [];
  const port = {
    simulateTransaction: async (_tx: Transaction, _r?: unknown, mode?: unknown) => {
      modes.push(mode);
      return { id: "1", latestLedger: 1, error: FIX.error, events: events(), _parsed: true } as unknown as rpc.Api.SimulateTransactionResponse;
    },
  };
  const manager = Keypair.random().publicKey();
  const r = await simulateEnforced(manager, REGISTRY, "rotate_key", [u32Val(0)], port);
  assert.deepEqual(modes, ["enforce"]);
  assert.equal(r.ok, false);
  assert.equal(r.ok === false && r.failure.hostFunction, "require_auth");
  const okPort = { simulateTransaction: async () => ({ id: "1", latestLedger: 1, events: [], _parsed: true, transactionData: {}, minResourceFee: "1", cost: {} }) as unknown as rpc.Api.SimulateTransactionResponse };
  assert.deepEqual(await simulateEnforced(manager, REGISTRY, "rotate_key", [u32Val(0)], okPort), { ok: true });
});
