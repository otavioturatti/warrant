/**
 * `reshare <id>` decides only after its screen, in both phases (audit G7,
 * joined with the redistribution screen of audit G6). In the voting phase the
 * yes is a vote; in the dealing phase it is the agreement to deal this
 * guardian's share. At a terminal the command asks; without one it acts only
 * with `--confirm` and the code of that screen, a code that changes with
 * anything the screen shows about the proposal.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { parseInstance, x25519ToText, type DeployedInstance, type ReshareState } from "@warrant/chain";
import { toHex, x25519Keypair } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant } from "../../chain/testing/memory.js";
import { parseArgs } from "../src/args.js";
import { approveReshare, dkgStep, guardianContext, proposeReshare, reviewReshare, runNext, type GuardianContext } from "../src/guardian.js";
import { initIdentity } from "../src/identity.js";
import { type GuardianEvent } from "../src/messages.js";
import { saveConsent } from "../src/secrets.js";

const made: string[] = [];
const fresh = (): string => {
  const d = mkdtempSync(join(tmpdir(), "warrant-reshare-confirm-"));
  made.push(d);
  return join(d, "home");
};
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

async function setup() {
  const homes = [fresh(), fresh(), fresh()];
  const ids = (await Promise.all(homes.map((h, i) => initIdentity(h, { label: `g${i + 1}`, fund: async () => "funded" })))).map((r) => r.identity);
  const chain = new MemoryWarrant(ids.map((id) => ({ address: id.address, x25519: id.box.publicKey })));
  const transfers = new MemoryTransfers();
  const instance = parseInstance(
    {
      network: "testnet",
      contract: chain.contractId,
      registry: "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU",
      auditorId: 0,
      token: "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO",
      guardians: ids.map((id, i) => ({ index: i + 1, address: id.address, x25519: `x25519:${toHex(id.box.publicKey)}`, label: `g${i + 1}` })),
      labels: {},
      documents: {},
    },
    "memory",
  ) as DeployedInstance;
  const ctxs: GuardianContext[] = [];
  for (const [i, id] of ids.entries()) ctxs.push(await guardianContext({ home: homes[i]!, identity: id, instance, chain, transfers }));
  for (let round = 0; round < 12; round += 1) {
    const outs = [];
    for (const c of ctxs) outs.push(await dkgStep(c));
    if (outs.every((o) => o.kind === "done")) break;
  }
  const refresh = ids.map((id) => ({ address: id.address, x25519: id.box.publicKey }));
  return { homes, ids, chain, transfers, instance, ctxs, refresh };
}

/** A guardian's terminal in a test: what it shows and asks, in order, and the answers given. */
function asker(o: { tty: boolean; answers?: boolean[] }) {
  const log: string[] = [];
  const asked: string[] = [];
  const answers = [...(o.answers ?? [])];
  return {
    log,
    asked,
    io: {
      tty: o.tty,
      say: (l = "") => void log.push(l),
      ask: async (q: string) => {
        asked.push(q);
        log.push(`? ${q}`);
        return answers.shift() ?? false;
      },
    },
    text: () => log.join("\n"),
  };
}

const codeIn = (text: string, id: number): string => {
  const m = text.match(new RegExp(`npm run guardian -- reshare ${id} --confirm ([0-9a-f]{8})`));
  assert.ok(m, `the screen shows how to confirm reshare ${id}:\n${text}`);
  return m[1]!;
};

const collect = () => {
  const events: GuardianEvent[] = [];
  return { events, emit: (e: GuardianEvent) => void events.push(e) };
};

test("args: reshare <id> takes --confirm with the 8-character code, alone or with --allow-key-change; anything else is refused", () => {
  assert.deepEqual(parseArgs(["reshare", "2", "--confirm", "AB12cd34"]), { command: "reshare", id: 2, confirm: "ab12cd34" });
  assert.deepEqual(parseArgs(["reshare", "2", "--confirm=ab12cd34"]), { command: "reshare", id: 2, confirm: "ab12cd34" });
  assert.deepEqual(parseArgs(["reshare", "2", "--allow-key-change", "--confirm", "ab12cd34"]), { command: "reshare", id: 2, allowKeyChange: true, confirm: "ab12cd34" });
  assert.deepEqual(parseArgs(["reshare", "2", "--confirm", "ab12cd34", "--allow-key-change"]), { command: "reshare", id: 2, allowKeyChange: true, confirm: "ab12cd34" });
  // Without it, the commands are the ones of the guides.
  assert.deepEqual(parseArgs(["reshare", "2"]), { command: "reshare", id: 2 });
  assert.deepEqual(parseArgs(["reshare", "2", "--allow-key-change"]), { command: "reshare", id: 2, allowKeyChange: true });
  // PowerShell's npm.ps1 drops the --: npm keeps --confirm and --allow-key-change as its own settings and hands the code on as a word.
  assert.deepEqual(parseArgs(["reshare", "2", "ab12cd34"], { npm_config_confirm: "true" }), { command: "reshare", id: 2, confirm: "ab12cd34" });
  assert.deepEqual(parseArgs(["reshare", "2", "ab12cd34"], { npm_config_confirm: "true", npm_config_allow_key_change: "true" }), { command: "reshare", id: 2, allowKeyChange: true, confirm: "ab12cd34" });
  // A proposal takes no code: it is not a decision on something shown.
  assert.throws(() => parseArgs(["reshare", "--cards", "a", "--cards", "b", "--cards", "c", "--confirm", "ab12cd34"]), /reshare needs three guardian cards/);
  assert.throws(() => parseArgs(["reshare", "2", "--confirm", "x"]), /--confirm needs the 8-character code/);
  assert.throws(() => parseArgs(["reshare", "2", "--confirm"]), /--confirm needs a value/);
});
