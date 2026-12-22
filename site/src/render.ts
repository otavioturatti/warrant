/**
 * The page's sections, built from the view model (model.ts) with the small
 * DOM helper (dom.ts). Every row that the chain wrote links to its
 * transaction on stellar.expert, and every instance says where its data
 * came from: the live testnet, the archive in the repository, or both.
 */

import { namedKeyHex } from "../../packages/tools/src/collect.js";

import type { Archive, InstanceRecord } from "./archive.js";
import type { Comparison } from "./compare.js";
import { h, s, type Child } from "./dom.js";
import { shortHash, utc, type InstanceView, type Step, type Tone, type WarrantView } from "./model.js";
import type { Recheck } from "./recheck.js";
import { REPO_URL, docLink, explorerAccount, explorerContract, explorerTx, type Run } from "./runs.js";

export type Source = "archive" | "live" | "both";

export interface Entry {
  contract: string;
  role: "reference" | "demo";
  run: Run | null;
  archived: InstanceRecord | null;
  live: InstanceRecord | null;
  liveError: string | null;
  comparison: Comparison | null;
  view: InstanceView;
  /** Where each step's event was read, by step key. */
  sources: Map<string, Source>;
  recheck: Recheck | null;
  /** The recheck ran on a live read whose transfers came from the archive. */
  recheckTransfersFromArchive: boolean;
  recheckRunning: boolean;
}

export type LiveState =
  | { state: "off"; reason: string }
  | { state: "reading"; detail: string }
  | { state: "done"; ledger: number; at: string }
  | { state: "failed"; error: string };

// ---------------------------------------------------------------- small pieces

const tx = (hash: string | null | undefined, label?: string): Child =>
  hash ? h("a", { class: "tx", href: explorerTx(hash), rel: "noopener", target: "_blank" }, label ?? `tx ${hash.slice(0, 8)}`) : null;

const account = (address: string, label?: string | null): Child =>
  h("a", { class: "addr", href: explorerAccount(address), rel: "noopener", target: "_blank", title: address }, label ? `${label} ` : "", h("span", { class: "mono" }, shortHash(address)));

const contractLink = (id: string): Child => h("a", { class: "addr", href: explorerContract(id), rel: "noopener", target: "_blank", title: id }, h("span", { class: "mono" }, id));

const hash = (value: string | null, title: string): Child => (value ? h("span", { class: "mono hash", title: `${title}: ${value}` }, shortHash(value)) : h("span", { class: "muted" }, "not read"));

const when = (t: number | null): Child => (t === null ? h("span", { class: "muted" }, "not read") : h("time", { class: "mono", datetime: new Date(t * 1000).toISOString() }, utc(t)));

export const STAMP_TEXT: Record<string, string> = {
  Open: "Open",
  Approved: "Approved",
  Delivered: "Delivered",
  Rejected: "Refused",
  Expired: "Expired",
  Late: "Late",
  Revealed: "Revealed",
  Published: "Published",
};

/** An outcome in words, in the colour of what it says: green published and checked, amber late or a warning, red wrong, ink the rest. */
function stamp(text: string, tone: Tone, extra = ""): HTMLElement {
  return h("span", { class: `tag tag-${tone}${extra ? ` ${extra}` : ""}` }, text);
}

const stateTone = (state: string): Tone => (state === "Late" ? "warn" : state === "Published" || state === "Revealed" ? "ok" : "neutral");

/** Every fact of a warrant's outcome, in order: its state, LATE, then each guardian caught. */
function outcomeParts(w: WarrantView): { text: string; tone: Tone }[] {
  const out = [{ text: STAMP_TEXT[w.state] ?? w.state, tone: stateTone(w.state) }];
  if (w.late && w.state !== "Late") out.push({ text: "Was late", tone: "warn" });
  const byGuardian = new Map<number, string[]>();
  for (const v of w.violations) byGuardian.set(v.guardian, [...(byGuardian.get(v.guardian) ?? []), v.kind]);
  for (const [g, kinds] of [...byGuardian].sort((a, b) => a[0] - b[0])) out.push({ text: `Guardian ${g} caught: ${kinds.join(", ")}`, tone: "bad" });
  return out;
}

const RANK: Record<Tone, number> = { neutral: 0, ok: 1, warn: 2, bad: 3 };
/** The colour of the gravest fact. */
const gravest = (parts: { tone: Tone }[]): Tone => parts.reduce<Tone>((a, p) => (RANK[p.tone] > RANK[a] ? p.tone : a), "neutral");

function stamps(w: WarrantView): Child[] {
  const parts = outcomeParts(w);
  return parts.map((p, i) => [i ? " " : "", stamp(`${p.text}.`, p.tone)]);
}

const SOURCE_TEXT: Record<Source, string> = { archive: "archive only", live: "new, live", both: "archive and live agree" };

/**
 * The steps worth a mark: once the chain was read live, the ones only the
 * archive holds (past the RPC's window) and the ones newer than the archive.
 * Steps both hold, and every step of a page shown from the archive alone,
 * carry no mark: the case file's provenance line says it once.
 */
function marked(e: Entry): Map<string, Source> {
  if (!e.live) return new Map();
  return new Map([...e.sources].filter(([, s]) => s !== "both"));
}

function sourceTag(s: Source | undefined): Child {
  if (!s) return null;
  return h("span", { class: `src src-${s}`, title: s === "archive" ? "Read from the archive in the repository; older than what the RPC still serves, or the page is offline" : s === "live" ? "Read live from the testnet; newer than the archive" : "In the archive and on the live testnet, identical" }, SOURCE_TEXT[s]);
}

function custody(steps: Step[], sources: Map<string, Source>): HTMLElement {
  return h(
    "ol",
    { class: "custody" },
    steps.map((s) =>
      h(
        "li",
        { class: `step step-${s.tone}` },
        h("time", { class: "mono step-time", datetime: s.at }, s.at.replace("T", " ").replace(/Z$/, " UTC")),
        h("span", { class: "step-text" }, s.text),
        h("span", { class: "step-links" }, tx(s.txHash), sourceTag(sources.get(s.key))),
      ),
    ),
  );
}

// ---------------------------------------------------------------- sources bar

export function renderSources(archive: Archive | null, live: LiveState): HTMLElement {
  const arch = archive
    ? h("p", null, h("strong", null, "Archive: "), `read from the testnet on ${archive.takenAt.replace("T", " ").replace(/\.\d+Z$|Z$/, " UTC")} at ledger ${archive.ledger}, kept in the repository as `, h("span", { class: "mono" }, "site/data/archive.js"), ". The public RPC keeps events for about 7 days; the archive keeps them after that.")
    : h("p", null, h("strong", null, "Archive: "), "not found next to this page (site/data/archive.js). Only the live testnet can be shown.");
  let liveLine: HTMLElement;
  switch (live.state) {
    case "off":
      liveLine = h("p", null, h("strong", null, "Live: "), live.reason);
      break;
    case "reading":
      liveLine = h("p", { "aria-live": "polite" }, h("strong", null, "Live: "), `reading the testnet from your browser (${live.detail})...`);
      break;
    case "done":
      liveLine = h("p", { "aria-live": "polite" }, h("strong", null, "Live: "), `read from the testnet RPC by your browser at ledger ${live.ledger} (${live.at.replace("T", " ").replace(/\.\d+Z$|Z$/, " UTC")}). Each case file says whether the archive and the chain agree.`);
      break;
    case "failed":
      liveLine = h("p", { "aria-live": "polite" }, h("strong", null, "Live: "), `the testnet could not be read (${live.error}). Showing the archive only.`);
      break;
  }
  return h("div", { class: "sources-inner" }, arch, liveLine);
}

// ---------------------------------------------------------------- summary sentence

export function renderSummary(entries: Entry[], referenceDeployed: boolean): HTMLElement {
  const demos = entries.filter((e) => e.role === "demo");
  const ws = entries.flatMap((e) => e.view.warrants);
  const violations = ws.reduce((a, w) => a + w.violations.length, 0);
  const late = ws.filter((w) => w.late).length;
  const rejected = ws.filter((w) => w.state === "Rejected").length;
  const parts = [
    `${demos.length} demonstration instance${demos.length === 1 ? "" : "s"} on the testnet`,
    `${ws.length} warrant${ws.length === 1 ? "" : "s"}`,
    `${violations} guardian violation${violations === 1 ? "" : "s"} caught and recorded by the contract`,
    `${late} LATE flag${late === 1 ? "" : "s"}`,
    `${rejected} warrant${rejected === 1 ? "" : "s"} refused by two guardians`,
  ];
  return h(
    "p",
    { class: "summary" },
    `On this register: ${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}. `,
    referenceDeployed ? "The reference instance, named in reference/testnet.json, is listed first." : "The reference instance is not deployed yet: reference/testnet.json names no contract.",
  );
}

// ---------------------------------------------------------------- reference and its seal

/**
 * The reference file's labels, by address. The file's label for guardian i shows only if the chain's guardian i has the
 * address and the X25519 key the file names, the two things npm run verify compares (verification of Dec 20, N12).
 */
export function referenceLabels(e: Entry, archive: Archive | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (e.role !== "reference") return out;
  const gs = (archive?.reference.file.guardians as { index: number; address?: string; x25519?: string; label?: string }[] | undefined) ?? [];
  for (const g of gs) {
    const key = namedKeyHex(g.x25519);
    if (g.label && g.address && key !== "" && e.view.guardians.some((x) => x.index === g.index && x.address === g.address && x.x25519 === key)) out[g.address] = g.label;
  }
  return out;
}

const andList = (xs: number[]): string => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const guardiansText = (xs: number[]): string => (xs.length === 0 ? "none yet" : xs.length === 1 ? `guardian ${xs[0]}` : `guardians ${andList(xs)}`);

interface Seat {
  index: number;
  name: string;
  /** Filled: the guardian confirmed the group key on chain and is not suspended. */
  filled: boolean;
  /** Why the part is filled or not, in words (one or two lines). */
  why: string[];
}

/** The key ceremony epoch the instance is in now: the newest one on record. */
function currentEpoch(e: Entry) {
  const dkg = (e.live?.snapshot ?? e.archived?.snapshot)?.dkg ?? [];
  return dkg.reduce<(typeof dkg)[number] | null>((a, d) => (a && a.epoch >= d.epoch ? a : d), null);
}

/** The ceremony is collecting rounds and no key of that epoch exists yet. */
function keyBeingMade(e: Entry): boolean {
  const cur = currentEpoch(e);
  return cur !== null && cur.phase === "Collecting" && (e.view.keyEpoch === null || cur.epoch > e.view.keyEpoch);
}

function seatsOf(e: Entry | null, labels: Record<string, string>): Seat[] {
  return [1, 2, 3].map((index) => {
    if (!e) return { index, name: `Guardian ${index}`, filled: false, why: ["seat open"] };
    const v = e.view;
    const g = v.guardians.find((x) => x.index === index);
    const name = (g && labels[g.address]) || `Guardian ${index}`;
    const cur = currentEpoch(e);
    if (g?.suspended) return { index, name, filled: false, why: ["suspended"] };
    if (v.keyEpoch !== null && v.confirmedBy.includes(index)) return { index, name, filled: true, why: g?.popBlamed ? ["proof of possession", "blamed"] : ["key confirmed"] };
    if (g?.popBlamed) return { index, name, filled: false, why: ["proof of possession", "blamed"] };
    if (cur?.disqualified.includes(index)) return { index, name, filled: false, why: ["disqualified"] };
    if (keyBeingMade(e)) return { index, name, filled: false, why: ["key being made"] };
    return { index, name, filled: false, why: ["not confirmed"] };
  });
}

/** A point on the seal's circle; 0 degrees is the top, clockwise. */
const xy = (deg: number, r: number): [number, number] => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [Number((150 + r * Math.cos(a)).toFixed(1)), Number((150 + r * Math.sin(a)).toFixed(1))];
};
const at = (deg: number, r: number): string => xy(deg, r).join(" ");

/**
 * The seal: a circle in three parts, one per guardian seat, drawn from the data. A part is filled only when the
 * chain says its guardian confirmed the key; otherwise it is hollow, with the word that says why.
 */
export function seal(e: Entry | null, labels: Record<string, string>, small = false): Element {
  const seats = seatsOf(e, labels);
  const making = e !== null && keyBeingMade(e);
  const R = 126;
  const desc = `${e ? "Seal of the reference instance" : "Seal with no contract named yet"}, split in three: ${seats.map((x) => `${x.name !== `Guardian ${x.index}` ? `Guardian ${x.index}, ${x.name}` : x.name}, ${x.why.join(" ")}`).join("; ")}.`;
  const id = `seal-${small ? "s" : "l"}-${e ? e.contract.slice(0, 8) : "none"}`;
  return s(
    "svg",
    { class: `seal${small ? " seal-small" : ""}${making ? " seal-making" : ""}`, viewBox: "0 0 300 300", role: "img", "aria-labelledby": id },
    s("title", { id }, desc),
    s("circle", { class: "seal-ring", cx: 150, cy: 150, r: 140 }),
    seats.map((x, i) => {
      const a0 = i * 120;
      const a1 = a0 + 120;
      const mid = a0 + 60;
      const [lx, ly] = xy(mid, R * 0.58);
      return s(
        "g",
        { class: `seal-part ${x.filled ? "is-filled" : "is-hollow"}${x.filled && i === 1 ? " is-second" : ""}`, style: `--i: ${i}` },
        s("path", { d: `M150 150 L${at(a0, R)} A${R} ${R} 0 0 1 ${at(a1, R)} Z` }),
        small
          ? null
          : s(
              "text",
              { x: lx, y: ly - x.why.length * 6, "text-anchor": "middle" },
              s("tspan", { class: "seal-name", x: lx, dy: 0 }, x.name),
              x.why.map((line) => s("tspan", { class: "seal-why", x: lx, dy: 14 }, line)),
            ),
      );
    }),
    [0, 120, 240].map((deg) => {
      const [x2, y2] = xy(deg, R + 2);
      return s("line", { class: "seal-crack", x1: 150, y1: 150, x2, y2 });
    }),
    s("circle", { class: "seal-hub", cx: 150, cy: 150, r: 28 }),
    s("circle", { class: "seal-key", cx: 150, cy: 144, r: 6.5 }),
    s("path", { class: "seal-key", d: "M147 147 h6 l2 14 h-10 z" }),
  );
}

/** What the reference instance's key ceremony has on chain so far, in one sentence. */
function ceremonyLine(e: Entry): Child {
  const v = e.view;
  const cur = currentEpoch(e);
  if (keyBeingMade(e) && cur)
    return `Key ceremony in progress, epoch ${cur.epoch}: commitments from ${guardiansText(cur.posted)}; sealed shares from ${guardiansText(cur.shared)}; confirmations from ${guardiansText(cur.confirmed)}${cur.disqualified.length ? `; disqualified: ${guardiansText(cur.disqualified)}` : ""}.`;
  if (v.keyEpoch !== null) return `Group key made in key ceremony epoch ${v.keyEpoch}${v.confirmedBy.length ? `, confirmed by ${guardiansText(v.confirmedBy)}` : ""}.`;
  return null;
}

export function renderReference(entry: Entry | null, archive: Archive | null = null): HTMLElement {
  if (entry) {
    const line = ceremonyLine(entry);
    return h(
      "div",
      { class: "reference-inner" },
      seal(entry, referenceLabels(entry, archive)),
      h("p", { class: "seal-rule" }, "Two of the three open one named transfer, and the chain records it."),
      line ? h("p", { class: "seal-state" }, line) : null,
      h("p", null, "The instance named in reference/testnet.json, the one meant for guardians who are different people, each on their own computer. Its case file comes first below."),
      h("p", null, h("a", { href: `#case-${entry.contract}` }, "Open the reference case file")),
    );
  }
  return h(
    "div",
    { class: "reference-inner" },
    seal(null, {}),
    h("p", { class: "seal-rule" }, "Two of the three open one named transfer, and the chain records it."),
    h("h3", { class: "seal-none" }, "No contract named yet"),
    h(
      "p",
      null,
      "The reference instance is the one meant for three guardians who are different people, each on their own computer. Until it is deployed, ",
      h("span", { class: "mono" }, "reference/testnet.json"),
      " names no contract, and every case file on this page is a demonstration whose three guardians were accounts on one computer.",
    ),
    h("p", { class: "muted" }, "When the file names a contract, ", h("span", { class: "mono" }, "npm run site:snapshot"), " adds the instance to the archive and this page lists it first; a copy of the page served over the web also reads the file and the instance live."),
  );
}

// ---------------------------------------------------------------- docket

const VOTE_TEXT = { approved: "approved", rejected: "refused" } as const;

/** One guardian on one warrant, in words: its vote, what it delivered and published, what it was caught at. */
function guardianWords(g: WarrantView["guardians"][number]): string {
  const did = [g.vote ? VOTE_TEXT[g.vote] : "no vote", g.delivered ? "delivered" : "", g.published ? "published" : ""].filter(Boolean);
  return `Guardian ${g.index}: ${did.join(", ")}${g.violations.length ? `; caught: ${g.violations.join(", ")}` : ""}`;
}

/** The three votes as dots: filled approved, empty no vote, struck through refused (a legitimate vote, not an error). */
function dots(w: WarrantView): Child {
  return h(
    "span",
    { class: "dots", "aria-hidden": "true" },
    w.guardians.map((g) => h("span", { class: `dot dot-${g.vote ?? "none"}`, title: guardianWords(g) })),
  );
}

function voteCount(w: WarrantView): string {
  if (w.state === "Rejected") return "refused";
  const yes = w.guardians.filter((g) => g.vote === "approved").length;
  const no = w.guardians.filter((g) => g.vote === "rejected").length;
  return `${yes} of 3 approved${no ? `, ${no} refused` : ""}`;
}

/**
 * The register: one line per warrant on the page, the newest on top, numbered by the order in which they were opened
 * (the oldest is No. 1).
 */
export function renderDocket(entries: Entry[]): HTMLElement {
  const all = entries.flatMap((e, order) => e.view.warrants.map((w) => ({ e, order, w })));
  all.sort((a, b) => (a.w.openedAt ?? Infinity) - (b.w.openedAt ?? Infinity) || a.order - b.order || a.w.id - b.w.id);
  if (all.length === 0) return h("p", { class: "muted register-empty" }, "No warrant has been opened on any listed instance yet.");
  const rows = all
    .map(({ e, w }, i) => {
      const parts = outcomeParts(w);
      return h(
        "li",
        { class: `docket-row tone-${gravest(parts)}` },
        h("span", { class: "reg-no" }, `No. ${i + 1}`),
        h(
          "div",
          { class: "reg-case" },
          h("a", { href: `#w-${e.contract}-${w.id}` }, e.run?.name ?? "Reference", " ", h("span", { class: "nowrap" }, `warrant ${w.id}`)),
          e.role === "demo" ? h("span", { class: "demo-chip" }, "demo") : null,
          h("span", { class: "reg-who" }, "Requested by ", w.authorityLabel ?? (w.authority ? h("span", { class: "mono" }, shortHash(w.authority)) : "not read")),
        ),
        h("div", { class: "reg-votes" }, dots(w), h("span", { class: "reg-count" }, voteCount(w)), h("span", { class: "visually-hidden" }, `. ${w.guardians.map(guardianWords).join(". ")}.`)),
        w.openedAt !== null ? h("time", { class: "reg-date", datetime: new Date(w.openedAt * 1000).toISOString() }, `${utc(w.openedAt).slice(0, 16)} UTC`) : h("span", { class: "reg-date muted" }, "not read"),
        h("p", { class: "reg-outcome" }, parts.map((p, j) => [j ? " " : "", h("span", { class: `tag tag-${p.tone}` }, `${p.text}.`)])),
      );
    })
    .reverse();
  return h("ol", { class: "register", "aria-label": "Every warrant on this page, the newest first" }, rows);
}

// ---------------------------------------------------------------- case file

function field(label: string, ...value: Child[]): Child[] {
  return [h("dt", null, label), h("dd", null, ...value)];
}

function modeText(v: InstanceView): Child {
  if (v.mode === "Bound")
    return [
      "Bound: the registry of the OpenZeppelin #983 fix binds auditor id ",
      String(v.auditorId ?? "?"),
      " to this contract, which sets the key only with a proof of possession. ",
      v.boundToThis === true ? h("span", { class: "yes" }, "Read on chain: the registry binds the id to this contract.") : v.boundToThis === false ? h("span", { class: "no" }, "Read on chain: the registry binds the id to another address.") : null,
    ];
  if (v.mode === "V080") return ["V080: the contract is a manager of OpenZeppelin's unmodified v0.8.0 auditor registry and writes the key itself (auditor id ", String(v.auditorId ?? "?"), ")."];
  return h("span", { class: "muted" }, "not read");
}

function provenance(e: Entry): HTMLElement {
  const v = e.view;
  const lines: Child[] = [];
  if (e.live && e.archived && e.comparison) {
    const c = e.comparison;
    if (c.agreement === "differs") {
      lines.push(h("p", { class: "agree agree-bad" }, stamp("Differs", "bad"), ` The live chain contradicts the archive on ${c.differences.length} point(s):`), h("ul", { class: "diffs" }, c.differences.map((d) => h("li", null, d))));
    } else {
      const facts = c.factsCompared ? `${c.factsMatched} of ${c.factsCompared} permanent facts` : "no state (the instance entry cannot be read now)";
      lines.push(
        h(
          "p",
          { class: "agree agree-ok" },
          stamp("Archive = chain", "ok"),
          ` ${facts} and ${c.events.matched} event(s) read the same live as in the archive`,
          c.events.archiveOnly ? `; ${c.events.archiveOnly} older event(s) are past the RPC's window, so only the archive has them` : "",
          c.events.newSinceArchive ? `; ${c.events.newSinceArchive} event(s) are newer than the archive` : "",
          ".",
        ),
      );
    }
    if (c.changed.length) lines.push(h("p", { class: "muted" }, "Changed since the archive: ", c.changed.join("; "), "."));
  } else if (e.live && !e.archived) {
    lines.push(h("p", null, "Read live only: the archive does not hold this instance yet."));
  } else if (e.archived) {
    lines.push(h("p", null, `From the archive (state read at ledger ${e.archived.readAt.ledger}, ${e.archived.readAt.iso.replace("T", " ").replace(/\.\d+Z$|Z$/, " UTC")}).`, e.liveError ? ` Live read failed: ${e.liveError}.` : ""));
  }
  if (v.stateFrom) lines.push(h("p", { class: "muted" }, `The instance's entries are no longer live on the ledger; its state is the one read on ${v.stateFrom.slice(0, 10)}. The trail of events and the links stay.`));

  let check: Child;
  if (e.recheckRunning) check = h("p", { "aria-live": "polite" }, "Rechecking the proofs in your browser...");
  else if (e.recheck) {
    const r = e.recheck;
    check = h(
      "details",
      { class: "recheck" },
      h(
        "summary",
        null,
        stamp(r.fail ? "Check failed" : r.unchecked ? "Not fully checked" : "Rechecked here", r.fail ? "bad" : r.unchecked ? "warn" : "ok"),
        ` In your browser, the checks of npm run verify: ${r.ok} ok, ${r.warn} warning(s) (misbehaviour the contract recorded), ${r.fail} failed${r.unchecked ? `, ${r.unchecked} not checked (data the page could not read: npm run verify checks them)` : ""}, in ${r.ms} ms.`,
        e.recheckTransfersFromArchive ? " The transfers' points come from the archive: the browser does not read the token." : "",
      ),
      h(
        "ul",
        { class: "check-lines" },
        r.lines.map((l) =>
          h("li", { class: `check check-${l.verdict}` }, h("span", { class: "verdict" }, l.verdict === "ok" ? "ok" : l.verdict === "warn" ? "warning" : l.verdict === "fail" ? "failed" : l.verdict === "unchecked" ? "not checked" : "note"), " ", l.text, " ", l.tx && /^[0-9a-f]{64}$/.test(l.tx) ? tx(l.tx) : null),
        ),
      ),
    );
  } else if (v.format === "older")
    check = h("p", { class: "muted" }, "The checks of npm run verify read the current contract format, and this build predates it: the page shows its trail and the fields it can read. The run is in docs/EVIDENCE.md.");
  else check = null;
  return h("div", { class: "provenance" }, lines, check);
}

/** `labels`: by address, from the reference file; a label goes only on the address the file names for it. */
function guardianCopies(v: InstanceView, labels: Record<string, string>): HTMLElement {
  return h(
    "ol",
    { class: "seats", "aria-label": "Guardians" },
    v.guardians.map((g) =>
      h(
        "li",
        { class: `seat${g.suspended ? " is-suspended" : ""}` },
        h("span", { class: "seat-no", "aria-hidden": "true" }, String(g.index)),
        h(
          "div",
          { class: "seat-body" },
          h("span", { class: "seat-name" }, `Guardian ${g.index}`, labels[g.address] || g.label ? h("span", { class: "seat-label" }, ` ${labels[g.address] ?? g.label}`) : null),
          account(g.address),
          g.suspended ? stamp(`Suspended in warrant ${g.suspendedIn ?? "?"}`, "bad") : null,
          g.popBlamed ? stamp("Blamed in the proof of possession", "warn") : null,
          !g.suspended && !g.popBlamed ? h("span", { class: "seat-state" }, "in good standing") : null,
        ),
      ),
    ),
  );
}

/** The legal basis: its commitment on chain, and its text only once public, checked against that commitment. */
function legalBasis(w: WarrantView): Child[] {
  const commitment = hash(w.legalBasisHash, w.legalState === "legacy" ? "SHA-256 of the legal basis (an older run)" : "Salted commitment to the legal basis");
  const quote = w.legalText !== null ? h("span", { class: "legal-text" }, ` "${w.legalText}"`) : null;
  switch (w.legalState) {
    case "sealed":
      return [commitment, h("span", { class: "muted" }, " (sealed: the text is encrypted to each guardian until the notice date; only this salted commitment is public)")];
    case "published":
      return [commitment, quote, h("span", { class: "muted" }, " (published at the notice date; with its salt it opens the commitment made at opening)")];
    case "mismatch":
      return [commitment, quote, h("span", { class: "o-bad" }, " (this published text does NOT open the commitment on chain)")];
    case "early":
      return [commitment, quote, h("span", { class: "o-warn" }, " (public before the notice date: it tips off the target)")];
    case "legacy":
      return [commitment, quote, h("span", { class: "muted" }, " (an older run kept the text in the clear; it matches the SHA-256 on chain)")];
    case "unpublished":
      return [commitment, h("span", { class: "o-warn" }, " (the warrant was approved and the notice date passed, but the authority has not published the text)")];
    case "unapproved":
      return [commitment, h("span", { class: "muted" }, " (the warrant was not approved: its text stays sealed; only this salted commitment is public)")];
    default:
      return [commitment, h("span", { class: "muted" }, " (only its hash is on chain; the text stays off chain)")];
  }
}

function warrantSection(e: Entry, w: WarrantView): HTMLElement {
  const notice: Child[] = [when(w.noticeAt)];
  if (w.originalNoticeAt !== null && w.noticeAt !== null && w.originalNoticeAt !== w.noticeAt) notice.push(h("span", { class: "muted" }, ` (first set to ${utc(w.originalNoticeAt)})`));
  const outcome: Child[] = [];
  if (w.state === "Rejected") outcome.push(h("li", null, "Two guardians refused it: nothing was delivered, nothing can be opened."));
  if (w.openable) outcome.push(h("li", null, "Two guardians delivered their encrypted partials: enough for the authority to open the named transfer. The opening itself happens off chain; the chain records the deliveries."));
  else if (w.state !== "Rejected") outcome.push(h("li", null, "Fewer than two deliveries: the transfer cannot be opened."));
  for (const x of w.extensions) outcome.push(h("li", null, `Notice date moved from ${utc(x.from)} to ${utc(x.to)} under a new order, approved by guardians ${x.approvers.join(" and ")}. `, tx(x.txHash)));
  if (w.late) outcome.push(h("li", { class: "o-warn" }, `LATE${w.late.flaggedAt !== null ? ` recorded on ${utc(w.late.flaggedAt)}` : ""}: the trail was not published by the notice date plus its grace. `, tx(w.late.txHash)));
  if (w.revealedAt !== null) outcome.push(h("li", null, `Scope revealed on ${utc(w.revealedAt)}${w.scopeItems !== null ? `: ${w.scopeItems} transfer(s)` : ""}, checked by the contract against the hash committed at opening.`));
  for (const v of w.violations) outcome.push(h("li", { class: "o-bad" }, `${v.kind} by guardian ${v.guardian}, item ${v.slot}: ${v.explanation}. The guardian was suspended. `, tx(v.txHash)));
  for (const c of w.checks) outcome.push(h("li", { class: c.valid ? "" : "o-bad" }, `Anyone may ask the contract to check a published delivery proof: guardian ${c.guardian}'s item ${c.slot} was ${c.valid ? "valid" : "invalid (BadProof)"}. `, tx(c.txHash)));

  return h(
    "section",
    { class: `warrant tone-${w.tone}`, id: `w-${e.contract}-${w.id}`, "aria-labelledby": `wh-${e.contract}-${w.id}` },
    h("header", { class: "warrant-head" }, h("h4", { id: `wh-${e.contract}-${w.id}` }, `Warrant ${w.id}`), h("div", { class: "stamps" }, stamps(w))),
    h(
      "dl",
      { class: "fields" },
      field("Requested by", w.authority ? account(w.authority, w.authorityLabel) : h("span", { class: "muted" }, "not read")),
      field("Legal basis", ...legalBasis(w)),
      field("Scope", hash(w.scopeHash, "Scope hash committed at opening"), h("span", { class: "muted" }, " (hash committed at opening; the transfers stay sealed until the notice date)")),
      field("Opened", when(w.openedAt)),
      field("Votes and deliveries close", when(w.expiresAt)),
      field("Notice date", ...notice),
      w.lateAfter !== null ? field("LATE after", when(w.lateAfter)) : null,
    ),
    h(
      "div",
      { class: "votes-scroll" },
      h(
        "table",
        { class: "votes" },
        h("caption", { class: "visually-hidden" }, `What each guardian did on warrant ${w.id}`),
        h("thead", null, h("tr", null, h("th", { scope: "col" }, "Guardian"), h("th", { scope: "col" }, "Vote"), h("th", { scope: "col" }, "Delivered"), h("th", { scope: "col" }, "Published"), h("th", { scope: "col" }, "Violation"))),
        h(
          "tbody",
          null,
          w.guardians.map((g) =>
            h(
              "tr",
              null,
              h("th", { scope: "row" }, `Guardian ${g.index}`),
              h("td", { class: g.vote === "rejected" ? "vote-refused" : "" }, g.vote ? VOTE_TEXT[g.vote] : "no vote"),
              h("td", null, g.delivered ? "yes" : "no"),
              h("td", null, g.published ? "yes" : "no"),
              h("td", { class: g.violations.length ? "no" : "" }, g.violations.length ? g.violations.join(", ") : "none"),
            ),
          ),
        ),
      ),
    ),
    h("ul", { class: "outcome-list" }, outcome),
    h("details", { class: "custody-box", open: true }, h("summary", null, `Chain of custody: ${w.steps.length} step(s), each with its transaction`), custody(w.steps, marked(e))),
  );
}

export function renderCase(e: Entry, archive: Archive | null, no: number | null = null): HTMLElement {
  const v = e.view;
  const run = e.run;
  const guardianLabels = referenceLabels(e, archive);
  const liveUntil = v.liveUntilLedger !== null ? `ledger ${v.liveUntilLedger} (around ${new Date((v.readAt.ledgerTime + (v.liveUntilLedger - v.readAt.ledger) * 5) * 1000).toISOString().slice(0, 10)}), extended by every write` : "not live now";
  return h(
    "article",
    { class: `case case-${e.role}`, id: `case-${e.contract}`, "aria-labelledby": `ch-${e.contract}` },
    h("p", { class: "case-tab" }, no !== null ? h("span", { class: "case-no" }, `Case file ${no}`) : null, e.role === "reference" ? "Reference instance" : `Demonstration, ${run?.date ?? ""}`),
    h(
      "header",
      { class: "case-head" },
      e.role === "reference" ? seal(e, guardianLabels, true) : null,
      h("h3", { id: `ch-${e.contract}` }, run?.title ?? "The reference instance"),
      e.role === "demo"
        ? h("p", { class: "demo-banner" }, h("strong", null, "Demonstration. "), `${run?.guardians ?? "Three guardian accounts on one computer"}. It shows the protocol at work, not three independent operators.`)
        : h("p", { class: "ref-banner" }, h("strong", null, "Reference instance. "), "Named in reference/testnet.json; meant for guardians who are different people, each on their own computer."),
      run ? h("p", { class: "case-summary" }, run.summary) : null,
    ),
    h(
      "dl",
      { class: "fields" },
      field("Contract", contractLink(v.contract)),
      field("Code", v.build.name ? [`pinned build ${v.build.name}`, h("span", { class: "muted" }, ` (built from commit ${v.build.commit?.slice(0, 7)}; wasm `), hash(v.build.sha256, "SHA-256 of the wasm the instance runs"), h("span", { class: "muted" }, ")"), v.build.caveat ? h("span", { class: "no" }, ` ${v.build.caveat}`) : null] : v.build.sha256 ? ["wasm ", hash(v.build.sha256, "SHA-256"), h("span", { class: "no" }, " (not a build pinned in deployments/warrant-wasm.json)")] : h("span", { class: "muted" }, "not read")),
      field("Threshold", "2 of 3 guardians, fixed in the contract"),
      field("Registry", modeText(v)),
      field("Auditor key", v.registryHoldsGroupKey === true ? h("span", { class: "yes" }, `The registry's key for auditor id ${v.auditorId} is the guardians' group key${v.keyEpoch !== null ? ` (key ceremony epoch ${v.keyEpoch}${v.confirmedBy.length ? `, confirmed by guardians ${v.confirmedBy.join(", ")}` : ""})` : ""}. `) : v.registryHoldsGroupKey === false ? h("span", { class: "no" }, "The registry's key is not the guardians' group key. ") : h("span", { class: "muted" }, "not read. "), tx(v.keySetTx, "key written")),
      v.generations.length
        ? field(
            "Guardians",
            v.generations.map((g) => [
              h("span", { class: "yes" }, `guardians replaced, same key: generation ${g.generation}`),
              ` (redistribution ${g.reshare ?? "?"}, dealt by guardians ${g.dealers.join(" and ")}${g.left.length ? `; left: ${g.left.map((a) => `${a.slice(0, 6)}...${a.slice(-4)}`).join(", ")}; joined: ${g.joined.map((a) => `${a.slice(0, 6)}...${a.slice(-4)}`).join(", ")}` : "; the same guardians, shares refreshed"}). The group key and the registry's key did not change; earlier transfers stay openable by the new guardians. `,
              tx(g.txHash, "completed"),
            ]),
          )
        : null,
      field("Public trail", v.publicTrail === true ? `On (profile ${v.profileName ?? "?"}): at the notice date the scope and the deliveries become public, and violations are recorded on chain${v.grace !== null ? `; LATE after ${v.grace} s of grace` : ""}.` : v.publicTrail === false ? `Off (profile ${v.profileName ?? "?"}): nothing is revealed on chain; deviations are seen only by the guardians and the authority.` : h("span", { class: "muted" }, "not read")),
      field("Record", `instance entry live until ${liveUntil}.`),
    ),
    guardianCopies(v, guardianLabels),
    provenance(e),
    v.warrants.length ? h("div", { class: "warrants" }, v.warrants.map((w) => warrantSection(e, w))) : h("p", { class: "no-warrants" }, "No warrant on this instance: it shows the key ceremony and the proof of possession."),
    h("details", { class: "custody-box" }, h("summary", null, `Key ceremony, proof of possession and authorities: ${v.ceremony.length} step(s)`), custody(v.ceremony, marked(e))),
    run && run.recordedTxs.length
      ? h("details", { class: "custody-box" }, h("summary", null, `Transactions the run recorded outside the contract's events: ${run.recordedTxs.length}`), h("ul", { class: "recorded" }, run.recordedTxs.map((t) => h("li", null, t.what, " ", tx(t.hash)))))
      : null,
    v.gaps.length ? h("p", { class: "muted gaps" }, "Not available: ", v.gaps.join("; "), ".") : null,
    run ? h("p", { class: "evidence" }, "Recorded in ", run.evidence.map((x, i) => [i ? " and " : "", h("a", { href: x.href, rel: "noopener", target: "_blank" }, x.label)]), ".") : null,
  );
}

export const footerLinks = { repo: REPO_URL, evidence: docLink("docs/EVIDENCE.md"), verify: docLink("README.md", "claims-and-how-to-check-each-one") };
