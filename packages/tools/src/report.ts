/**
 * The audit report: one HTML file, CSS inside, no script, no font or image
 * from anywhere, so it opens offline and can be published as a static page.
 * Everything comes from a snapshot (collect.ts) and the verifier's checks
 * (checks.ts), so the report says only what anyone can recompute.
 */

import { sha256 } from "@noble/hashes/sha2";
import { fromHex, publishedOrderMatches, toHex } from "@warrant/core";

import type { TokenPins } from "@warrant/chain";

import { setupChecks, warrantChecks, isoTime, type CheckLine, type Pinned } from "./checks.js";
import type { EventJson, Snapshot, TxJson, WarrantJson } from "./snapshot.js";

const EXPLORER = "https://stellar.expert/explorer/testnet";

export function esc(v: unknown): string {
  return String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const shortHex = (h: string, n = 16) => (h.length > n + 6 ? `${h.slice(0, n)}...` : h);
const shortAddr = (a: string) => `${a.slice(0, 6)}...${a.slice(-6)}`;
const txLink = (hash: string, text = shortHex(hash, 10)) => `<a class="mono" href="${EXPLORER}/tx/${esc(hash)}">${esc(text)}</a>`;
const acctLink = (a: string, text = shortAddr(a)) => `<a class="mono" href="${EXPLORER}/${a.startsWith("C") ? "contract" : "account"}/${esc(a)}">${esc(text)}</a>`;
const mono = (s: string) => `<span class="mono">${esc(s)}</span>`;
const time = (t: number | null | undefined) => (t ? esc(isoTime(t).replace("T", " ").replace("Z", " UTC")) : "not yet");

export function xlmText(stroops: bigint): string {
  const neg = stroops < 0n;
  const v = neg ? -stroops : stroops;
  const frac = (v % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${v / 10_000_000n}${frac ? `.${frac}` : ""}`;
}

function who(s: Snapshot, address: string): string {
  const g = s.guardians.find((x) => x.address === address);
  if (g) return `guardian ${g.index}`;
  const a = s.authorities.find((x) => x.address === address);
  if (a) return a.label ?? "authority";
  return s.labels?.[address] ?? shortAddr(address);
}

const STATE_TONE: Record<string, string> = {
  Published: "good",
  // Revealed: the scope is public and a delivery is not (all published reads Published).
  Revealed: "warn",
  Delivered: "neutral",
  Approved: "neutral",
  Open: "neutral",
  Late: "warn",
  Rejected: "muted",
  Expired: "muted",
};

const badge = (text: string, tone: string) => `<span class="badge ${tone}">${esc(text)}</span>`;

function verdictBlock(lines: CheckLine[]): string {
  const n = { ok: 0, warn: 0, fail: 0, unchecked: 0, info: 0 };
  for (const l of lines) n[l.verdict] += 1;
  const facts = lines.length - n.info - n.unchecked;
  const tone = n.fail > 0 ? "fail" : n.warn > 0 || n.unchecked > 0 ? "warn" : "ok";
  const head = n.fail > 0 ? "Inconsistent records found" : n.unchecked > 0 ? "Not fully checked" : n.warn > 0 ? "Records consistent; misbehaviour on record" : "Records consistent";
  const skipped = n.unchecked > 0 ? ` ${n.unchecked} NOT checked (data that could not be read; the lines marked SKIP say what): this is not a success.` : "";
  return `<div class="verdict ${tone}"><div class="verdict-head">${esc(head)}</div><div class="verdict-body"><strong>${facts} facts checked</strong> from public chain data: ${n.ok} ok, ${n.warn} ${n.warn === 1 ? "warning" : "warnings"} (misbehaviour or lateness, correctly recorded by the contract, or a superseded build), ${n.fail} failed.${esc(skipped)}</div></div>`;
}

function checkList(lines: CheckLine[]): string {
  const mark: Record<CheckLine["verdict"], string> = { ok: "ok", fail: "FAIL", warn: "WARN", unchecked: "SKIP", info: "note" };
  return `<ul class="checks">${lines.map((l) => `<li class="${l.verdict}"><span class="mark">${mark[l.verdict]}</span><span>${esc(l.text)}${l.tx ? ` ${txLink(l.tx)}` : ""}</span></li>`).join("")}</ul>`;
}

// ---------------------------------------------------------------- timeline

interface Entry {
  t: number | null;
  ledger?: number;
  text: string;
  tone: "" | "warn" | "bad" | "good";
  tx?: string;
}

const num = (v: unknown): number => Number(v);
const field = (e: EventJson, k: string): unknown => (e.data !== null && typeof e.data === "object" ? (e.data as Record<string, unknown>)[k] : undefined);
const list = (v: unknown): string => (Array.isArray(v) ? v.map(num).join(", ") : "");

function eventEntry(s: Snapshot, w: WarrantJson, e: EventJson): Entry | null {
  const id = w.id;
  const top = e.topics[0];
  const t = Math.floor(Date.parse(e.closedAt) / 1000) || null;
  const base = { t, ledger: e.ledger, tx: e.txHash };
  const forThis = num(top) === id;
  switch (e.name) {
    case "authority_proposed":
      return top === w.warrant.authority ? { ...base, text: `authority ${who(s, String(top))} registered with a proof of possession of its key`, tone: "" } : null;
    case "authority_approval":
      return top === w.warrant.authority ? { ...base, text: `guardian ${num(field(e, "guardian"))} endorsed the authority`, tone: "" } : null;
    case "authority_active":
      return top === w.warrant.authority ? { ...base, text: `authority active (endorsed by guardians ${list(field(e, "approvers"))})`, tone: "" } : null;
    case "warrant_opened":
      return forThis ? { ...base, text: `warrant opened by ${who(s, w.warrant.authority)}: sealed scope, notice date ${time(w.warrant.originalNoticeAt)}`, tone: "" } : null;
    case "warrant_vote":
      return forThis ? { ...base, text: `guardian ${num(field(e, "guardian"))} voted ${field(e, "approve") ? "yes" : "no"}`, tone: "" } : null;
    case "warrant_approved":
      return forThis ? { ...base, text: `approved (guardians ${list(field(e, "approvers"))}; 2 of 3 needed)`, tone: "good" } : null;
    case "warrant_rejected":
      return forThis ? { ...base, text: `rejected (guardians ${list(field(e, "rejecters"))})`, tone: "" } : null;
    case "delivery_committed":
      return forThis ? { ...base, text: `guardian ${num(field(e, "guardian"))} delivered its sealed partial (commitment ${shortHex(String(field(e, "bundle_hash")))})`, tone: "" } : null;
    case "extension_requested":
      return forThis ? { ...base, text: `the authority asked to move the notice date to ${time(num(field(e, "new_notice_at")))} (court order ${shortHex(String(field(e, "order_hash")))})`, tone: "" } : null;
    case "item_checked": {
      if (!forThis) return null;
      const valid = field(e, "valid") === true;
      return { ...base, text: `guardian ${num(field(e, "guardian"))}'s item ${num(field(e, "slot"))} checked on chain: ${valid ? "the proof verifies" : "the proof does NOT verify (BadProof)"}`, tone: valid ? "good" : "bad" };
    }
    case "extension_vote":
      return forThis ? { ...base, text: `guardian ${num(field(e, "guardian"))} voted to extend the notice date to ${time(num(field(e, "new_notice_at")))}`, tone: "" } : null;
    case "notice_extended":
      return forThis ? { ...base, text: `notice date extended from ${time(num(field(e, "previous_notice_at")))} to ${time(num(field(e, "new_notice_at")))} (court order ${shortHex(String(field(e, "order_hash")))})`, tone: "warn" } : null;
    case "warrant_late":
      return forThis ? { ...base, text: `LATE: the notice date passed and deliveries of guardians ${list(field(e, "unpublished"))} were not published`, tone: "warn" } : null;
    case "scope_revealed":
      return forThis ? { ...base, text: `scope revealed (${num(field(e, "items"))} event(s)); it matches the scope_hash committed at opening`, tone: "good" } : null;
    case "delivery_published": {
      if (!forThis) return null;
      const v = num(field(e, "violations"));
      return { ...base, text: `guardian ${num(field(e, "guardian"))}'s delivery published (${num(field(e, "items"))} item(s), ${v} violation(s))`, tone: v > 0 ? "bad" : "good" };
    }
    case "scope_violation":
      return forThis ? { ...base, text: `violation: ${String(field(e, "kind"))} by guardian ${num(field(e, "guardian"))} (item ${num(field(e, "slot"))})`, tone: "bad" } : null;
    case "guardian_suspended":
      if (num(field(e, "warrant")) !== id) return null;
      // Index 0: the guardian had left the set; the suspension follows its address if it is named again.
      return num(top) === 0
        ? { ...base, text: `a guardian that left (${shortAddr(String(field(e, "address")))}) suspended by address: if it is named again, it comes back suspended`, tone: "bad" }
        : { ...base, text: `guardian ${num(top)} suspended: it can no longer vote, endorse or deliver`, tone: "bad" };
    default:
      return null;
  }
}

function recordEntries(s: Snapshot, w: WarrantJson): Entry[] {
  const r = w.warrant;
  const out: Entry[] = [{ t: r.openedAt, text: `warrant opened by ${who(s, r.authority)}: sealed scope, notice date ${time(r.originalNoticeAt)}`, tone: "" }];
  if (r.decision === "Approved") out.push({ t: null, text: `approved (guardians ${r.approvals.join(", ")}; 2 of 3 needed)`, tone: "good" });
  if (r.decision === "Rejected") out.push({ t: null, text: `rejected (guardians ${r.rejections.join(", ")})`, tone: "" });
  for (const d of w.deliveries) out.push({ t: d.deliveredAt, text: `guardian ${d.guardian} delivered its sealed partial (commitment ${shortHex(d.bundleHash)})`, tone: "" });
  for (const x of w.extensions) out.push({ t: x.recordedAt, text: `notice date extended from ${time(x.previousNoticeAt)} to ${time(x.newNoticeAt)}`, tone: "warn" });
  if (r.lateFlaggedAt) out.push({ t: r.lateFlaggedAt, text: "LATE recorded: the notice date passed before the trail was published", tone: "warn" });
  if (w.scope) out.push({ t: w.scope.revealedAt, text: `scope revealed (${w.scope.items.length} event(s)); it matches the scope_hash committed at opening`, tone: "good" });
  for (const p of w.published) {
    const v = w.violations.filter((x) => x.guardian === p.guardian).length;
    out.push({ t: w.scope?.revealedAt ?? null, text: `guardian ${p.guardian}'s delivery published (${p.items.length} item(s), ${v} violation(s))`, tone: v > 0 ? "bad" : "good" });
  }
  for (const v of w.violations) out.push({ t: v.recordedAt, text: `violation: ${v.kind} by guardian ${v.guardian} (item ${v.slot})`, tone: "bad" });
  for (const g of s.guardians) if (g.suspended && g.suspendedIn === w.id) out.push({ t: w.violations.find((v) => v.guardian === g.index)?.recordedAt ?? null, text: `guardian ${g.index} suspended: it can no longer vote, endorse or deliver`, tone: "bad" });
  return out;
}

function timeline(s: Snapshot, w: WarrantJson): { entries: Entry[]; fromEvents: boolean } {
  const fromEvents = s.events.map((e) => eventEntry(s, w, e)).filter((x): x is Entry => x !== null);
  if (fromEvents.some((e) => e.text.startsWith("warrant opened"))) return { entries: fromEvents, fromEvents: true };
  const rec = recordEntries(s, w);
  return { entries: [...rec, ...fromEvents.filter((e) => !rec.some((r) => r.text === e.text))], fromEvents: false };
}

// ---------------------------------------------------------------- sections

function instanceSection(s: Snapshot): string {
  const p = s.profile;
  const dur = (sec: number) => (sec % 86400 === 0 ? `${sec / 86400} days` : sec % 3600 === 0 ? `${sec / 3600} h` : `${sec} s`);
  const rows: [string, string][] = [
    ["Warrant contract", `${acctLink(s.contract, s.contract)}`],
    ["Wasm (sha256)", s.executable ? esc(`not a plain Wasm hash: it is ${s.executable}`) : s.wasmSha256 ? `${mono(s.wasmSha256)}${s.wasmFrom ? " (from the instance file, not read from the ledger)" : ""}` : "not recorded"],
    ["Deployed", s.deployTx ? `ledger ${s.deployedLedger ?? "?"}, ${txLink(s.deployTx)}` : s.deployedLedger ? `ledger ${s.deployedLedger}` : "not recorded"],
    ["Auditor registry", `${acctLink(s.registry, s.registry)}, auditor id ${s.auditorId}`],
    ["Confidential token", acctLink(s.token, s.token)],
    ["Profile", `${esc(p.name)}: notice ${dur(p.minNotice)} to ${dur(p.maxNotice)}, extensions up to ${dur(p.maxExtension)}, grace ${dur(p.grace)}, public trail ${p.publicTrail ? "required" : "not required"}, sunset ${esc(p.sunset.toLowerCase())}`],
    ["Admin", "none: the contract has no admin and no upgrade function"],
  ];
  return `<section id="instance"><h2><span class="num">1</span>Instance</h2><dl class="facts">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join("")}</dl></section>`;
}

function guardiansSection(s: Snapshot): string {
  const confirmed = new Set(s.dkg.at(-1)?.confirmed ?? []);
  const rows = s.guardians
    .map((g) => {
      const state = g.suspended ? badge(`suspended (warrant ${g.suspendedIn})`, "bad") : badge("active", "good");
      return `<tr><td class="c">${g.index}</td><td>${esc(g.label ?? "")}</td><td>${acctLink(g.address, g.address)}</td><td>${confirmed.has(g.index) ? "yes" : "no"}</td><td>${state}</td></tr>`;
    })
    .join("");
  return `<section id="guardians"><h2><span class="num">2</span>Guardians</h2><p>Three independent people hold one share each of the auditor key. Any two can open a transfer named by an approved warrant; one alone can open nothing.</p><table><thead><tr><th class="c">#</th><th>Name</th><th>Account</th><th>Confirmed the key</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></section>`;
}

function keySection(s: Snapshot, lines: CheckLine[]): string {
  const last = s.dkg.at(-1);
  const dealers = (last?.dealings ?? []).map((d) => `<tr><td class="c">${d.dealer}</td><td>${mono(shortHex(d.a0, 24))}</td><td>${mono(shortHex(d.a1, 24))}</td><td>${d.shares}</td></tr>`).join("");
  const keyTx = s.events.find((e) => e.name === "key_set");
  const gk = s.groupKey;
  return `<section id="key"><h2><span class="num">3</span>Key creation</h2>
<p>The key was created by a distributed key generation (Joint-Feldman on Grumpkin): each guardian dealt a random polynomial, proved knowledge of its constant term on chain, and sent sealed shares to the other two. The group key is the sum of the three constant commitments; the protocol never computes its secret, and that nobody ever held it cannot be shown from public data.</p>
<dl class="facts"><dt>Epoch</dt><dd>${s.epoch} (${esc(last?.phase ?? "not started")}, confirmed by guardians ${esc((last?.confirmed ?? []).join(", ") || "none")})</dd>
<dt>Group key K</dt><dd>${gk ? mono(gk.key) : "not set"}</dd>
<dt>In the registry</dt><dd>${s.registryKey === null ? "auditor id has no key" : s.registryKey === gk?.key ? `get_key(${s.auditorId}) equals K${keyTx ? `, written in ${txLink(keyTx.txHash)}` : ""}` : `<span class="bad-text">get_key(${s.auditorId}) is NOT K</span>`}</dd></dl>
<table><thead><tr><th class="c">Dealer</th><th>A_j0 (commitment to the constant)</th><th>A_j1</th><th>Sealed shares</th></tr></thead><tbody>${dealers}</tbody></table>
<h4>What the verifier recomputed</h4>${checkList(lines)}</section>`;
}

/** The legal basis: its commitment, and the text only once it is public and checked against that commitment. */
function legalBasisCell(commitment: string, noticeAt: number, now: number, w: WarrantJson, sealedFormat: boolean): string {
  const head = `commitment ${mono(shortHex(commitment, 24))}`;
  if (w.legalText === undefined) {
    const r = w.warrant;
    const sealed = (w.legalSealedFor?.length ?? 0) > 0;
    const unapproved = r.decision === "Rejected" ? "rejected" : r.decision === "Pending" && now > r.expiresAt ? "never approved (it expired)" : null;
    // The text of a warrant never approved stays sealed: a normal state, not a delay.
    if (unapproved !== null && sealed) return `${head} <span class="muted">(the warrant was ${unapproved}: its text stays sealed; only this salted commitment is public)</span>`;
    if (now < noticeAt) return `${head} <span class="muted">(the text is sealed to the guardians until the notice date; only this salted commitment is public)</span>`;
    if (r.decision === "Approved" && sealed) return `${head} <span class="bad">the warrant was approved and the notice date passed, but the authority has not published the text</span>`;
    if (r.decision === "Approved" && sealedFormat) return `${head} <span class="bad">the warrant was approved and the notice date passed, but the instance file has neither a sealed copy nor the published text</span>`;
    return `${head} <span class="muted">(only its hash is on chain; the text was not made public)</span>`;
  }
  let matches = false;
  try {
    matches = w.legalSalt !== undefined ? publishedOrderMatches(fromHex(commitment), w.legalText, fromHex(w.legalSalt)) : toHex(sha256(new TextEncoder().encode(w.legalText))) === commitment;
  } catch {
    matches = false;
  }
  const status = !matches
    ? `<span class="bad">the published text does NOT match its commitment</span>`
    : now < noticeAt
      ? `<span class="bad">public before the notice date: it tips off the target</span>`
      : w.legalSalt === undefined
        ? `<span class="muted">(kept in the clear by an older run; it matches its plain SHA-256)</span>`
        : `<span class="muted">(published at the notice date; with its salt it opens the commitment)</span>`;
  return `${head} ${status}<blockquote>${esc(w.legalText)}</blockquote>`;
}

function warrantArticle(s: Snapshot, w: WarrantJson, token: TokenPins | undefined): string {
  const r = w.warrant;
  const auth = s.authorities.find((a) => a.address === r.authority);
  const state = w.status.state;
  const facts: [string, string][] = [
    ["Authority", `${esc(auth?.label ?? "unnamed")} ${acctLink(r.authority)}`],
    ["Legal basis", legalBasisCell(r.legalBasisHash, r.noticeAt, s.ledgerTime, w, s.sealedOrders === true)],
    ["Opened", time(r.openedAt)],
    ["Deliveries due by", time(r.expiresAt)],
    ["Notice date", `${time(r.noticeAt)}${r.noticeAt !== r.originalNoticeAt ? ` (originally ${time(r.originalNoticeAt)})` : ""}`],
    ["Votes", `approved by ${r.approvals.length ? r.approvals.join(", ") : "nobody"}; rejected by ${r.rejections.length ? r.rejections.join(", ") : "nobody"}`],
    ["Scope commitment", mono(r.scopeHash)],
  ];
  const scopeRows = (w.scope?.items ?? [])
    .map((it, i) => {
      const t = s.transfers.find((x) => x.event.txHash === it.event.txHash && x.event.eventIndex === it.event.eventIndex);
      return `<tr><td class="c">${i}</td><td>${esc(t?.label ?? "transfer")}</td><td>${txLink(it.event.txHash)}#${it.event.eventIndex}</td><td>${mono(shortHex(it.rE))}</td></tr>`;
    })
    .join("");
  const scope = w.scope ? `<table><thead><tr><th class="c">#</th><th>Transfer</th><th>Event</th><th>R_e</th></tr></thead><tbody>${scopeRows}</tbody></table>` : `<p class="muted">Sealed: the scope stays encrypted to the guardians and the authority until the notice date. Its commitment is above.</p>`;
  const delRows = w.deliveries
    .map((d) => {
      const pub = w.published.find((p) => p.guardian === d.guardian);
      const v = w.violations.filter((x) => x.guardian === d.guardian);
      return `<tr><td class="c">${d.guardian}</td><td>${time(d.deliveredAt)}</td><td>${mono(shortHex(d.bundleHash))}</td><td>${pub ? `${pub.items.length} item(s)` : "not yet"}</td><td>${v.length ? badge(v.map((x) => x.kind).join(", "), "bad") : pub ? badge("none", "good") : "unknown until published"}</td></tr>`;
    })
    .join("");
  const viol = w.violations.length
    ? `<div class="callout bad"><strong>Violations recorded by the contract.</strong> ${w.violations
        .map((v) => {
          const t = s.transfers.find((x) => x.event.txHash === v.event.txHash && x.event.eventIndex === v.event.eventIndex);
          return `Guardian ${v.guardian}, item ${v.slot}: ${esc(v.kind)}${v.kind === "WrongPoint" ? " (labelled as an event in scope, but carrying the point of another transfer)" : " (an event outside the scope)"}${t?.label ? `, ${esc(t.label)}` : ""}.`;
        })
        .join(" ")} A violating guardian is suspended on chain; one smuggled partial opens nothing by itself.</div>`
    : "";
  const tl = timeline(s, w);
  tl.entries.sort((a, b) => (a.t ?? Number.MAX_SAFE_INTEGER) - (b.t ?? Number.MAX_SAFE_INTEGER) || (a.ledger ?? 0) - (b.ledger ?? 0));
  const items = tl.entries.map((e) => `<li class="${e.tone}"><span class="when">${e.t ? time(e.t) : ""}</span><span class="what">${esc(e.text).replace(/^LATE/, "<strong>LATE</strong>")}${e.tx ? ` ${txLink(e.tx)}` : ""}</span></li>`).join("");
  const lines = warrantChecks(s, w.id, token);
  return `<article class="warrant" id="warrant-${w.id}"><header><h3>Warrant ${w.id}</h3>${badge(state, STATE_TONE[state] ?? "neutral")}</header>
<dl class="facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join("")}</dl>
<h4>Scope</h4>${scope}
<h4>Deliveries</h4>${w.deliveries.length ? `<table><thead><tr><th class="c">Guardian</th><th>Delivered</th><th>Commitment</th><th>Published</th><th>Violations</th></tr></thead><tbody>${delRows}</tbody></table>` : `<p class="muted">No delivery.</p>`}
${viol}
<h4>Timeline</h4><p class="muted small">${tl.fromEvents ? "From the contract's events, in ledger order." : "From the contract's records (events older than the RPC window are not available); entries without a time were recorded without one."}</p><ol class="timeline">${items}</ol>
<details><summary>What the verifier recomputed for warrant ${w.id} (${lines.length} lines)</summary>${checkList(lines)}</details></article>`;
}

const GROUP_ORDER = ["Issuer's existing setup (not part of Warrant)", "Adoption by the issuer", "Key creation (guardians)", "Token use (not part of Warrant)", "Warrants", "Other"];

export function costGroup(t: TxJson): string {
  const label = t.label ?? "";
  if (/^(post_dkg|post_dkg_shares|confirm_dkg|complain|finalize_key)$/.test(t.fn)) return "Key creation (guardians)";
  if (t.fn === "grant_role" || ((t.fn === "create contract" || t.fn === "upload wasm") && /warrant/i.test(label))) return "Adoption by the issuer";
  if (/^(propose_authority|approve_authority|open_warrant|approve|reject|deliver|vote_extension|request_extension|extend|challenge_item|reveal_scope|publish_delivery|flag_late)$/.test(t.fn)) return "Warrants";
  if (/^(register|deposit|merge|confidential_transfer|transfer|withdraw)$/.test(t.fn)) return "Token use (not part of Warrant)";
  if (/^(create contract|upload wasm|register_key|rotate_key|createAccount.*)$/.test(t.fn)) return "Issuer's existing setup (not part of Warrant)";
  return "Other";
}

function costsSection(s: Snapshot): string {
  if (s.txs.length === 0) return `<section id="costs"><h2><span class="num">5</span>Costs</h2><p class="muted">No transaction details in this snapshot.</p></section>`;
  const byGroup = new Map<string, TxJson[]>();
  for (const t of s.txs) byGroup.set(costGroup(t), [...(byGroup.get(costGroup(t)) ?? []), t]);
  let total = 0n;
  let body = "";
  for (const [g, txs] of [...byGroup.entries()].sort((a, b) => GROUP_ORDER.indexOf(a[0]) - GROUP_ORDER.indexOf(b[0]))) {
    let sub = 0n;
    body += `<tr class="group"><th colspan="5">${esc(g)}</th></tr>`;
    for (const t of txs) {
      const fee = BigInt(t.feeCharged);
      sub += fee;
      const payer = t.who ?? who(s, t.source);
      body += `<tr><td class="nw">${t.closedAt ? esc(t.closedAt.replace("T", " ").replace(/\.\d+Z$|Z$/, "")) : ""}</td><td${payer.length <= 12 ? ' class="nw"' : ""}>${esc(payer)}</td><td>${esc(t.label ?? t.fn)}</td><td class="r mono">${xlmText(fee)}</td><td>${txLink(t.hash)}</td></tr>`;
    }
    total += sub;
    body += `<tr class="sub"><td colspan="3">Subtotal</td><td class="r mono">${xlmText(sub)}</td><td></td></tr>`;
  }
  return `<section id="costs"><h2><span class="num">5</span>Costs</h2><p>Fees actually charged on the testnet (XLM), read from each transaction. Mainnet fees follow the same resource model.</p>
<table class="costs"><thead><tr><th>Time (UTC)</th><th>Who</th><th>What</th><th class="r">Fee (XLM)</th><th>Transaction</th></tr></thead><tbody>${body}<tr class="total"><td colspan="3">Total</td><td class="r mono">${xlmText(total)}</td><td></td></tr></tbody></table></section>`;
}

const CSS = `
:root{--ink:#1d2228;--soft:#5b6570;--line:#d9dde2;--paper:#fff;--bg:#f3f1ec;--accent:#23415f;--good:#1f6b45;--good-bg:#e6f2eb;--warn:#8a5a00;--warn-bg:#fbf1dc;--bad:#9b2226;--bad-bg:#f9e5e4;--muted-bg:#eef0f2}
*{box-sizing:border-box}
html{background:var(--bg)}
body{margin:0 auto;max-width:980px;padding:40px 48px 64px;background:var(--paper);color:var(--ink);font:15px/1.55 -apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;box-shadow:0 0 0 1px var(--line)}
h1,h2,h3{font-family:"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;font-weight:600;color:var(--ink)}
h1{font-size:30px;line-height:1.2;margin:6px 0 10px}
h2{font-size:22px;margin:44px 0 12px;padding-bottom:6px;border-bottom:2px solid var(--ink)}
h2 .num{display:inline-block;min-width:28px;color:var(--accent)}
h3{font-size:19px;margin:0}
h4{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--soft);margin:22px 0 8px}
p{margin:8px 0}
a{color:var(--accent);text-decoration:none;border-bottom:1px solid #b9c6d3}
a:hover{border-bottom-color:var(--accent)}
.mono{font-family:ui-monospace,"SF Mono",Menlo,Consolas,"Liberation Mono",monospace;font-size:12.5px;word-break:break-all}
.kicker{font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:var(--soft);margin:0}
.meta{color:var(--soft);font-size:13.5px}
.muted{color:var(--soft)} .small{font-size:12.5px} .bad{color:var(--bad);font-weight:600}
.verdict{margin:22px 0;border:1px solid var(--line);border-left:6px solid var(--good);background:var(--good-bg);padding:14px 18px}
.verdict.warn{border-left-color:var(--warn);background:var(--warn-bg)} .verdict.fail{border-left-color:var(--bad);background:var(--bad-bg)}
.verdict-head{font-family:"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;font-size:18px;font-weight:600;margin-bottom:4px}
nav ol{margin:6px 0 0;padding-left:20px;columns:2;font-size:14px}
dl.facts{display:grid;grid-template-columns:190px 1fr;gap:6px 18px;margin:10px 0}
dl.facts dt{color:var(--soft);font-size:13.5px} dl.facts dd{margin:0}
blockquote{margin:6px 0 0;padding:6px 12px;border-left:3px solid var(--line);color:#38414a;font-style:italic}
table{width:100%;border-collapse:collapse;margin:8px 0 4px;font-size:13.5px}
th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line);vertical-align:top}
thead th{font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:var(--soft);border-bottom:1.5px solid var(--ink)}
td.c,th.c{text-align:center;width:48px} td.r,th.r{text-align:right} td.r.mono,td.nw{white-space:nowrap;word-break:normal}
tr.group th{background:var(--muted-bg);font-size:12.5px;text-transform:none;letter-spacing:0;color:var(--ink)}
tr.sub td{color:var(--soft);font-style:italic} tr.total td{font-weight:700;border-top:1.5px solid var(--ink)}
.badge{display:inline-block;padding:1px 9px;border-radius:10px;font-size:12px;font-weight:600;border:1px solid transparent;white-space:nowrap}
.badge.good{color:var(--good);background:var(--good-bg);border-color:#bcdcc9} .badge.warn{color:var(--warn);background:var(--warn-bg);border-color:#ecd39c}
.badge.bad{color:var(--bad);background:var(--bad-bg);border-color:#ebb9b6} .badge.neutral{color:var(--accent);background:#e8eef4;border-color:#c5d3e0} .badge.muted{color:var(--soft);background:var(--muted-bg)}
.bad-text{color:var(--bad);font-weight:600}
article.warrant{border:1px solid var(--line);padding:18px 22px;margin:18px 0}
article.warrant>header{display:flex;align-items:center;gap:12px;margin-bottom:6px}
.callout{margin:14px 0;padding:10px 14px;border-left:4px solid var(--bad);background:var(--bad-bg);font-size:14px}
ol.timeline{list-style:none;margin:6px 0;padding:0 0 0 14px;border-left:2px solid var(--line)}
ol.timeline li{position:relative;display:grid;grid-template-columns:200px 1fr;gap:12px;padding:5px 0 5px 10px;font-size:13.5px}
ol.timeline li::before{content:"";position:absolute;left:-21px;top:11px;width:10px;height:10px;border-radius:50%;background:var(--paper);border:2px solid var(--soft)}
ol.timeline li.good::before{border-color:var(--good)} ol.timeline li.warn::before{border-color:var(--warn);background:var(--warn-bg)} ol.timeline li.bad::before{border-color:var(--bad);background:var(--bad)}
ol.timeline .when{color:var(--soft);font-size:12.5px;font-variant-numeric:tabular-nums}
ul.checks{list-style:none;padding:0;margin:6px 0;font-size:13px}
ul.checks li{display:grid;grid-template-columns:46px 1fr;gap:8px;padding:3px 0;border-bottom:1px dotted var(--line)}
ul.checks .mark{font-weight:700;font-size:11.5px;letter-spacing:.04em}
ul.checks li.ok .mark{color:var(--good)} ul.checks li.warn .mark{color:var(--warn)} ul.checks li.fail .mark{color:var(--bad)} ul.checks li.info .mark{color:var(--soft)}
details{margin-top:12px} summary{cursor:pointer;color:var(--accent);font-size:13.5px}
pre{background:var(--muted-bg);padding:10px 14px;overflow-x:auto;font-size:12.5px}
footer{margin-top:48px;padding-top:12px;border-top:1px solid var(--line);color:var(--soft);font-size:12.5px}
@media (max-width:720px){body{padding:24px 18px}dl.facts{grid-template-columns:1fr}ol.timeline li{grid-template-columns:1fr}nav ol{columns:1}}
@media print{html{background:#fff}body{box-shadow:none;padding:0;max-width:none}a{border:0;color:var(--ink)}details{display:block}article.warrant{break-inside:avoid}}
`;

/** `pinned` and `token`: the pinned builds and the token's pins (facts.ts, chain/token.ts), so the report counts the same facts as npm run verify. */
export function renderReport(s: Snapshot, pinned?: readonly Pinned[], token?: TokenPins): string {
  const setup = setupChecks(s, pinned, token);
  const all = [...setup, ...s.warrants.flatMap((w) => warrantChecks(s, w.id, token))];
  const warrants = s.warrants.length ? s.warrants.map((w) => warrantArticle(s, w, token)).join("\n") : `<p class="muted">No warrant yet.</p>`;
  const gaps = s.gaps.length ? `<p><strong>Not available:</strong> ${s.gaps.map(esc).join("; ")}.</p>` : "";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Warrant audit report: ${esc(s.contract)}</title>
<style>${CSS}</style>
</head>
<body>
<header>
<p class="kicker">Warrant audit report, Stellar testnet</p>
<h1>Instance ${esc(shortAddr(s.contract))}</h1>
<p class="meta">Read from the chain at ledger ${s.ledger} (${time(s.ledgerTime)}). Every statement below comes from public chain data and was recomputed by the independent verifier (<span class="mono">npm run verify</span>); nothing here needs a secret.</p>
${verdictBlock(all)}
<nav><strong>Contents</strong><ol><li><a href="#instance">Instance</a></li><li><a href="#guardians">Guardians</a></li><li><a href="#key">Key creation</a></li><li><a href="#warrants">Warrants (${s.warrants.length})</a></li><li><a href="#costs">Costs</a></li><li><a href="#check">Check it yourself</a></li></ol></nav>
</header>
${instanceSection(s)}
${guardiansSection(s)}
${keySection(s, setup)}
<section id="warrants"><h2><span class="num">4</span>Warrants</h2>
<p>A warrant names the transfers an authority may open. Two of three guardians must approve; each then delivers a partial bound to those transfers, sealed to the authority. At the notice date the scope and every delivery become public, and the contract itself checks each delivered item against the scope.</p>
${warrants}</section>
${costsSection(s)}
<section id="check"><h2><span class="num">6</span>Check it yourself</h2>
<p>From a copy of the repository, with Node 22:</p>
<pre>npm ci
npm run verify -- --contract ${esc(s.contract)} --setup
${s.warrants.map((w) => `npm run verify -- --contract ${esc(s.contract)} --warrant ${w.id}`).join("\n")}</pre>
<p>The verifier reads the same public data from a testnet RPC and recomputes every line of this report: proofs of knowledge, the group key, the registry key, each scope hash, each delivery proof and each violation.</p></section>
<footer>${gaps}<p>Snapshot format ${s.version}, taken ${esc(s.takenAt)}. Generated by <span class="mono">npm run report</span>. Testnet only.</p></footer>
</body>
</html>
`;
}
