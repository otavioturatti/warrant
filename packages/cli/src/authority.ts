/**
 * npm run authority -- <command>
 *
 *   init --label "Example Court, testnet fiction"
 *   register                       propose_authority with the proof of possession
 *   open --tx <hash>[:<index>] [--tx ...] --legal-file <path> [--notice 5m] [--expires 4m] [--record]
 *                                  the order text (from the file) is sealed to each guardian;
 *                                  --record files the sealed copies (never the text) in the
 *                                  instance file. --legal "<text>" also works, for demos: it puts
 *                                  the secret text in the shell history and the process list
 *   extend <id> --notice <5m | 2026-12-30T12:00Z> --order-file <path> [--record]
 *                                  ask to move the notice date; two guardians approve it
 *                                  (--order "<text>" for demos, as above)
 *   result <id>                    open the deliveries, combine, check against C_transfer
 *   publish <id> [--record] [--unapproved]
 *                                  at the notice date: reveal the scope, publish the bundles, and
 *                                  (--record) publish the order texts with their salts; the text of
 *                                  a warrant never approved stays sealed unless --unapproved
 *   status [<id>]
 *
 * Identity in WARRANT_HOME (default ~/.warrant)/authority.json, mode 600.
 * Instance from WARRANT_INSTANCE or reference/testnet.json.
 */

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { RpcTransferLookup, WarrantClient, errorMessage, explorerTx, fundWithFriendbot, instancePath, loadInstance, saveInstance, withPublishedDocuments, type DeployedInstance } from "@warrant/chain";
import { fromHex, pointToBytes, toHex } from "@warrant/core";

import { idArg, one, orderTextOption, parseCommandLine, required } from "./args.js";
import {
  createAuthority,
  loadAuthority,
  openResult,
  openWarrant,
  publishTrail,
  publishableOrders,
  recordOpened,
  recordSealed,
  registerAuthority,
  requestExtension,
  scopeFromTransfers,
  type AuthorityIdentity,
} from "./authority-core.js";
import { warrantHome, writeSecretJson } from "./store.js";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const say = (s = "") => process.stdout.write(`${s}\n`);

const HELP = `Warrant authority (testnet only)
  npm run authority -- init --label "<name>"     identity in ~/.warrant/authority.json (WARRANT_HOME)
  npm run authority -- register                  register the key with its proof of possession
  npm run authority -- open --tx <hash>[:<event index>] [--tx ...] --legal-file <path>
                        [--notice 5m] [--expires 4m] [--record]
                                                 open a warrant scoped to those transfers; the order
                                                 text, read from the file, is sealed to each guardian,
                                                 and --record files the sealed copies (never the text)
                                                 in the instance file. --legal "<text>" also works, for
                                                 demos: it leaves the secret text in the shell history
                                                 and the process list
  npm run authority -- extend <id> --notice <5m | 2026-12-30T12:00Z> --order-file <path> [--record]
                                                 ask to move the notice date under a new order;
                                                 two guardians approve it (npm run guardian -- extend <id>);
                                                 --order "<text>" for demos, as above
  npm run authority -- result <id>               open what the guardians delivered, check C_transfer
  npm run authority -- publish <id> [--record] [--unapproved]
                                                 at the notice date, publish the trail; --record
                                                 publishes the order texts with their salts. The text
                                                 of a warrant never approved (rejected or expired)
                                                 stays sealed; --unapproved publishes it anyway
  npm run authority -- status [<id>]`;

function seconds(text: string): number {
  const m = /^(\d+)([smhd]?)$/.exec(text.trim());
  if (!m) throw new Error(`not a duration: ${text}`);
  return Number(m[1]) * ({ "": 1, s: 1, m: 60, h: 3600, d: 86400 } as Record<string, number>)[m[2]!]!;
}

function dateSeconds(text: string): number {
  const ms = Date.parse(text);
  if (Number.isNaN(ms)) throw new Error(`not a duration (5m, 2h, 3d) nor a date (2026-12-30T12:00Z): ${text}`);
  return Math.floor(ms / 1000);
}

function deployed(): DeployedInstance {
  const path = instancePath(process.env, REPO_ROOT);
  const inst = loadInstance(path);
  if (!inst.deployed) throw new Error(`no deployed instance in ${path}`);
  return inst;
}

function me(): AuthorityIdentity {
  const a = loadAuthority(warrantHome());
  if (!a) throw new Error(`no authority identity in ${warrantHome()}: run npm run authority -- init --label "<name>"`);
  return a;
}

async function main(): Promise<void> {
  const p = parseCommandLine(process.argv.slice(2), ["record", "unapproved"]);
  switch (p.command) {
    case "help":
      say(HELP);
      return;
    case "init": {
      const a = createAuthority(warrantHome(), required(p, "label"));
      const funded = await fundWithFriendbot(a.address);
      say(`authority ${a.address} (${a.label}), testnet account ${funded}`);
      say(`  Grumpkin key A (public): ${toHex(pointToBytes(a.A))}`);
      say(`  X25519 key (public): ${toHex(a.box.publicKey)}`);
      return;
    }
    case "register": {
      const inst = deployed();
      const a = me();
      const chain = new WarrantClient(inst.contract, inst.deployedLedger);
      const tx = await registerAuthority(chain, a);
      say(tx ? `propose_authority: proof of possession checked on chain\n  ${explorerTx(tx.hash)}` : "already registered");
      if (one(p, "record") !== undefined || process.env.WARRANT_RECORD === "1") {
        saveInstance(inst.source, { ...inst.file, labels: { ...inst.labels, [a.address]: a.label } });
        say(`label recorded in ${inst.source}`);
      }
      return;
    }
    case "open": {
      const inst = deployed();
      const a = me();
      const chain = new WarrantClient(inst.contract, inst.deployedLedger);
      const transfers = new RpcTransferLookup(inst.token);
      const refs = (p.opts.tx ?? []).map((t) => {
        const [hash, idx] = t.split(":");
        if (!/^[0-9a-fA-F]{64}$/.test(hash ?? "")) throw new Error(`--tx needs a 64-hex transaction hash: ${t}`);
        return idx === undefined ? { txHash: fromHex(hash!) } : { txHash: fromHex(hash!), eventIndex: Number(idx) };
      });
      if (refs.length === 0) throw new Error("open needs at least one --tx <hash>");
      if (one(p, "sunset") !== undefined) throw new Error("this version has no sunset (it makes no drand time-locked copy): open the warrant without --sunset");
      const items = await scopeFromTransfers(transfers, refs);
      const legal = orderTextOption(p, "legal");
      const noticeIn = seconds(one(p, "notice") ?? "5m");
      const expiresIn = seconds(one(p, "expires") ?? String(Math.max(60, noticeIn - 60)));
      const w = await openWarrant(chain, a, { items, legalText: legal, noticeIn, expiresIn });
      say(`warrant ${w.id} opened: ${items.length} event(s), scope_hash ${toHex(w.scopeHash)}, legal basis commitment ${toHex(w.legalHash)}`);
      say(`  notice at ${new Date(w.noticeAt * 1000).toISOString()}, request expires ${new Date(w.expiresAt * 1000).toISOString()}`);
      say(`  ${explorerTx(w.tx.hash)}`);
      writeSecretJson(join(warrantHome(), "warrants", `${inst.contract}-${w.id}.json`), {
        id: w.id,
        contract: inst.contract,
        items: items.map((i) => ({ tx: toHex(i.event.txHash), eventIndex: i.event.eventIndex, rE: toHex(i.rE) })),
        legal,
        legalSalt: toHex(w.legalSalt),
        legalBasisHash: toHex(w.legalHash),
        sealed: w.legalDocument,
        tx: w.tx.hash,
      });
      if (one(p, "record") !== undefined) {
        saveInstance(inst.source, recordOpened(inst.file, a, w));
        say(`legal basis sealed to each guardian and filed in ${inst.source}: its commitment and the sealed copies, not the text (public only at the notice date)`);
      }
      return;
    }
    case "extend": {
      const inst = deployed();
      const a = me();
      const id = idArg(p, "extend");
      const notice = required(p, "notice");
      const order = orderTextOption(p, "order");
      const chain = new WarrantClient(inst.contract, inst.deployedLedger);
      const at = /^\d+[smhd]?$/.test(notice.trim()) ? { noticeIn: seconds(notice) } : { noticeAt: dateSeconds(notice) };
      const r = await requestExtension(chain, a, id, { orderText: order, ...at });
      say(`extension of warrant ${id} requested: new notice date ${new Date(r.newNoticeAt * 1000).toISOString()}, order commitment ${toHex(r.orderHash)}`);
      say(`  ${explorerTx(r.tx.hash)}`);
      say(`  two guardians approve it with: npm run guardian -- extend ${id}`);
      writeSecretJson(join(warrantHome(), "warrants", `${inst.contract}-${id}-extension-${r.newNoticeAt}.json`), { id, contract: inst.contract, order, orderSalt: toHex(r.orderSalt), orderHash: toHex(r.orderHash), sealed: r.orderDocument, tx: r.tx.hash });
      if (one(p, "record") !== undefined) {
        saveInstance(inst.source, recordSealed(inst.file, a, r.orderHash, r.orderDocument));
        say(`order sealed to each guardian and filed in ${inst.source}: its commitment and the sealed copies, not the text (public only at the notice date)`);
      }
      return;
    }
    case "result": {
      const inst = deployed();
      const a = me();
      const id = idArg(p, "result");
      const chain = new WarrantClient(inst.contract, inst.deployedLedger);
      const r = await openResult(chain, a, new RpcTransferLookup(inst.token), id);
      for (const d of r.deliveries) say(d.unreadable ? `guardian ${d.guardian}: its bundle does not open, or does not match its commitment on chain (not used)` : `guardian ${d.guardian}: ${d.items} item(s), proofs ${d.proofsOk ? "valid" : "INVALID"}`);
      for (const e of r.events) {
        say(`OPENED transfer ${e.txHash} event ${e.event.eventIndex}: amount ${e.amount} stroops (${Number(e.amount) / 1e7} XLM), guardians ${e.used.join(" and ")}`);
        say(`  C_transfer check ${e.cTransferOk ? "OK" : "FAILED"}, channels agree ${e.channelsAgree}${e.invalid.length ? `, invalid deliveries from ${e.invalid.join(", ")}` : ""}`);
        say(`  ${explorerTx(e.txHash)}`);
      }
      for (const u of r.unopened)
        say(`NOT OPENED transfer ${u.txHash} event ${u.event.eventIndex}: two valid deliveries are needed, ${u.from.length ? `only guardian ${u.from.join(", ")} sent one` : "no guardian sent one"}${u.invalid.length ? `; invalid deliveries from ${u.invalid.join(", ")}` : ""}. The third guardian can still deliver before the warrant expires`);
      const out = join(warrantHome(), "results", `${inst.contract}-${id}.json`);
      writeSecretJson(out, r);
      say(`result saved to ${out} (mode 600)`);
      if (r.unopened.length > 0 || r.events.some((e) => !e.cTransferOk)) process.exitCode = 2;
      return;
    }
    case "publish": {
      const inst = deployed();
      const id = idArg(p, "publish");
      const a = me();
      const chain = new WarrantClient(inst.contract, inst.deployedLedger);
      const w = await chain.warrant(id);
      if (!w) throw new Error(`warrant ${id} does not exist`);
      // The order texts: from the authority's own sealed copy, checked against the commitments on chain. Before the
      // notice date this refuses, and nothing is published (neither the texts nor the trail).
      const texts = await publishableOrders(chain, a, inst, id, { unapproved: one(p, "unapproved") !== undefined });
      if (w.decision === "Approved") {
        const txs = await publishTrail(chain, a, id);
        for (const t of txs) say(`  ${explorerTx(t.hash)}`);
        say(`trail of warrant ${id}: ${txs.length} transaction(s)`);
        if (txs.unreadable.length) say(`not published: the bundle of guardian ${txs.unreadable.join(", ")} does not open, or does not match its commitment on chain`);
      } else say(`warrant ${id} is ${w.decision.toLowerCase()}: no trail to publish`);
      for (const d of texts.documents) say(`${d.kind === "legal-basis" ? "legal basis" : "extension order"} ${d.hash.slice(0, 8)}...: "${d.document.text}" (text and salt open the commitment on chain)`);
      for (const h of texts.missing) say(`order ${h.slice(0, 8)}...: no sealed copy for the authority in ${inst.source}, nothing to publish`);
      for (const h of texts.unapproved) say(`order ${h.slice(0, 8)}...: stays sealed, because warrant ${id} was never approved; only its commitment is public (--unapproved publishes it anyway)`);
      if (texts.documents.length > 0 && one(p, "record") !== undefined) {
        saveInstance(inst.source, withPublishedDocuments(inst.file, texts.documents));
        say(`order text(s) published in ${inst.source}: anyone checks them against the commitments on chain (npm run verify)`);
      } else if (texts.documents.length > 0) say(`run npm run authority -- publish ${id} --record to publish them in ${inst.source}`);
      return;
    }
    case "status": {
      const inst = deployed();
      const chain = new WarrantClient(inst.contract, inst.deployedLedger);
      const a = loadAuthority(warrantHome());
      if (a) {
        const rec = await chain.authority(a.address);
        say(`authority ${a.address} (${a.label}): ${rec ? `${rec.state}, endorsed by [${rec.approvals.join(",")}]` : "not registered"}`);
      }
      const n = await chain.warrantCount();
      const ids = p.pos[0] ? [idArg(p, "status")] : Array.from({ length: n }, (_, i) => i + 1);
      for (const id of ids) {
        const s = await chain.status(id);
        say(`#${id} ${s.state} approvals [${s.approvals.join(",")}] delivered [${s.delivered.join(",")}] published [${s.published.join(",")}] violations ${s.violations}`);
      }
      return;
    }
    default:
      throw new Error(`unknown command ${p.command} (npm run authority -- --help)`);
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`error: ${errorMessage(err)}\n`);
  process.exitCode = 1;
});
