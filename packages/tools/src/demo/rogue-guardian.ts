/**
 * DEMO ONLY: guardian 2 of `npm run demo`, run as its own process with its
 * own WARRANT_HOME, like `npm run guardian`. It reviews the warrant like an
 * honest guardian, endorses the authority, votes yes, waits for the second
 * approval (no longer than the warrant's expiry) and then delivers a rogue
 * bundle (rogue.ts): the honest item plus a smuggled partial of another
 * transfer.
 *
 *   node --import tsx packages/tools/src/demo/rogue-guardian.ts <warrant id> --mode disguise|label --smuggle <tx hash>:<event index> [--wait 600]
 */

import { RpcTransferLookup, TESTNET, WarrantClient, errorMessage, explorerTx, instancePath, isContractError, loadInstance } from "@warrant/chain";
import { be32, bundleHash, concat, encodeBundle, fromHex, instanceCtx, networkId, pointFromBytes, sealEnvelope } from "@warrant/core";

import { guardianContext, reviewWarrant } from "../../../guardian/src/guardian.js";
import { warrantHome } from "../../../guardian/src/home.js";
import { loadIdentity } from "../../../guardian/src/identity.js";
import { loadShare } from "../../../guardian/src/secrets.js";
import { REPO_ROOT } from "../infra.js";
import { ROGUE_MODES, rogueBundle, rogueWaitStep, type RogueMode } from "./rogue.js";

const say = (s: string) => process.stdout.write(`${s}\n`);
const utf8 = (s: string) => new TextEncoder().encode(s);

function args(argv: string[]): { id: number; mode: RogueMode; smuggle: { txHash: Uint8Array; eventIndex: number }; wait: number } {
  const id = Number(argv[0]);
  const get = (name: string) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const mode = (get("mode") ?? "disguise") as RogueMode;
  const sm = /^([0-9a-f]{64}):(\d+)$/.exec(get("smuggle") ?? "");
  if (!Number.isInteger(id) || id < 1 || !ROGUE_MODES.includes(mode) || !sm) throw new Error("usage: rogue-guardian.ts <id> --mode disguise|label --smuggle <tx hash>:<event index> [--wait seconds]");
  return { id, mode, smuggle: { txHash: fromHex(sm[1]!), eventIndex: Number(sm[2]) }, wait: Number(get("wait") ?? "600") };
}

async function main(): Promise<void> {
  const a = args(process.argv.slice(2));
  const home = warrantHome();
  const identity = loadIdentity(home);
  if (!identity) throw new Error(`no guardian identity in ${home}`);
  const instance = loadInstance(instancePath(process.env, REPO_ROOT));
  if (!instance.deployed) throw new Error("no instance");
  const chain = new WarrantClient(instance.contract, instance.deployedLedger);
  const transfers = new RpcTransferLookup(instance.token);
  const ctx = await guardianContext({ home, identity, instance, chain, transfers });
  const rv = await reviewWarrant(ctx, a.id);
  // Too late to vote: said as such, not as a failed review or the contract's error number.
  rogueWaitStep(a.id, rv.warrant, ctx.index, await chain.now(), false);
  say(`review of warrant ${a.id}: ${rv.checks.filter((c) => c.ok).length} of ${rv.checks.length} checks ok (it looks honest so far)`);
  if (!rv.allOk || !rv.items) throw new Error("review failed; even a rogue guardian would not get an approval through this");

  const w = rv.warrant;
  if (!w.approvals.includes(ctx.index)) {
    const auth = rv.authority.record!;
    if (auth.state === "Pending" && !auth.approvals.includes(ctx.index)) {
      try {
        const t = await chain.approveAuthority(identity.keypair, w.authority);
        say(`authority endorsed\n  ${explorerTx(t.hash)}`);
      } catch (err) {
        if (!isContractError(err, "AuthorityActive") && !isContractError(err, "AlreadyVoted")) throw err;
      }
    }
    const t = await chain.approve(identity.keypair, a.id);
    say(`voted yes on warrant ${a.id}\n  ${explorerTx(t.hash)}`);
  }
  // It waits for the second approval until its --wait ends or the warrant expires, whichever comes first.
  const until = Date.now() + a.wait * 1000;
  for (;;) {
    const cur = (await chain.warrant(a.id))!;
    const next = rogueWaitStep(a.id, cur, ctx.index, await chain.now(), Date.now() > until);
    if (next === "delivered") {
      say("already delivered");
      return;
    }
    if (next === "approved") break;
    await new Promise((r) => setTimeout(r, 1000));
  }

  const share = loadShare(home, instance.contract);
  if (!share || share.epoch !== w.epoch) throw new Error("no share for this key epoch");
  const smuggle = await transfers.transferAt(a.smuggle);
  if (!smuggle) throw new Error("the transfer to smuggle is not on chain");
  const auth = (await chain.authority(w.authority))!;
  const inst = instanceCtx(networkId(TESTNET.passphrase), instance.contract);
  const items = await rogueBundle({ mode: a.mode, index: ctx.index, share: share.share, authorityKey: pointFromBytes(auth.key), instanceBytes: inst, warrant: a.id, scope: rv.items, transfers, smuggle });
  const env = sealEnvelope([auth.x25519, ...ctx.guardians.map((g) => g.x25519)], encodeBundle(items), concat(utf8("WARRANT_BUNDLE_ENVELOPE_V1"), inst, be32(a.id), be32(ctx.index)));
  const t = await chain.deliver(identity.keypair, a.id, bundleHash(a.id, ctx.index, items), env);
  say(`rogue delivery recorded: warrant ${a.id}, ${items.length} items sealed (the last one smuggled, mode ${a.mode})\n  ${explorerTx(t.hash)}`);
}

main().catch((err: unknown) => {
  process.stderr.write(`error: ${errorMessage(err)}\n`);
  process.exitCode = 1;
});
