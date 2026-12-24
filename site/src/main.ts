/**
 * The page's entry point (bundled into site/app.js). It shows the archive at
 * once, rechecks its proofs in the browser, then reads the testnet live,
 * compares the two and shows what the chain says now. Opened from disk with
 * no network, the archive alone fills the page.
 */

import type { PublishedDocument, SealedDocument } from "../../packages/chain/src/instance.js";

import { eventsOf, parseArchive, type Archive, type InstanceRecord, type Pin } from "./archive.js";
import { compareRecords, eventIdentity } from "./compare.js";
import { replace, useDocument } from "./dom.js";
import { mergeRecord } from "./merge.js";
import { instanceView, type ViewOptions } from "./model.js";
import { namedGuardians } from "../../packages/tools/src/collect.js";
import { readInstances, type ReadOptions } from "./reader.js";
import { PAGE_PINS, recheck } from "./recheck.js";
import { caseOrder, renderCase, renderCaseIndex, renderDocket, renderHero, renderSources, renderSummary, type Entry, type LiveState, type ReferenceState, type Source } from "./render.js";
import { makeRpc, type Rpc } from "./rpc.js";
import { RUNS } from "./runs.js";
import { mountTrial } from "./trial-view.js";

export interface BootOptions {
  document: Document;
  archive: unknown;
  /** The page's own URL (live reads of the reference file need http or https). */
  href: string;
  fetch: typeof fetch | undefined;
  /** Skip the live read (the URL has ?offline, or no fetch). */
  offline: boolean;
  /** Yields between rechecks so the page stays responsive. */
  defer?: (f: () => void) => void;
  /** The wait between tries of a failed RPC call (tests make it instant). */
  sleep?: (ms: number) => Promise<void>;
  /** The URL's fragment now (the browser's location.hash); by default the one of `href`. */
  hash?: () => string;
}

export interface Page {
  entries: Entry[];
  live: LiveState;
  archive: Archive | null;
  /** Resolves when the live read and every recheck are done. */
  done: Promise<void>;
  /** Opens the collapsed parts that hold the URL's fragment; returns the element it names, if any. */
  reveal: () => Element | null;
}

function sourcesOf(archived: InstanceRecord | null, live: InstanceRecord | null): Map<string, Source> {
  const a = new Set(archived ? eventsOf(archived).map(eventIdentity) : []);
  const l = new Set(live ? eventsOf(live).map(eventIdentity) : []);
  const out = new Map<string, Source>();
  for (const k of a) out.set(k, l.has(k) ? "both" : "archive");
  for (const k of l) if (!a.has(k)) out.set(k, "live");
  return out;
}

function readOptionsFor(role: "reference" | "demo", contract: string, file: Record<string, unknown> | null): ReadOptions {
  if (role === "reference" && file) {
    return {
      ...(typeof file.registry === "string" ? { registry: file.registry } : {}),
      ...(typeof file.auditorId === "number" ? { auditorId: file.auditorId } : {}),
      ...(typeof file.token === "string" ? { token: file.token } : {}),
      ...(Array.isArray(file.guardians) ? { guardians: namedGuardians(file.guardians as { index: number; address: string; x25519: string; label?: string }[])! } : {}),
      ...(Array.isArray(file.previousGuardians) ? { previousGuardians: namedGuardians(file.previousGuardians as { index: number; address: string; x25519: string; label?: string }[])! } : {}),
      ...(file.labels ? { labels: file.labels as Record<string, string> } : {}),
      ...(file.documents ? { documents: file.documents as Record<string, string> } : {}),
      ...(file.sealedDocuments ? { sealedDocuments: file.sealedDocuments as Record<string, SealedDocument> } : {}),
      ...(file.publishedDocuments ? { publishedDocuments: file.publishedDocuments as Record<string, PublishedDocument> } : {}),
    };
  }
  const run = RUNS.find((r) => r.contract === contract);
  return {
    ...(run?.token ? { token: run.token } : {}),
    ...(run?.labels ? { labels: run.labels } : {}),
    ...(run?.documents ? { documents: run.documents } : {}),
    ...(run?.sealedDocuments ? { sealedDocuments: run.sealedDocuments } : {}),
    ...(run?.publishedDocuments ? { publishedDocuments: run.publishedDocuments } : {}),
  };
}

/** The view options a record is drawn with: the pins, and what the page knows off chain. */
function viewOptions(pins: Pin[], opts: ReadOptions): ViewOptions {
  return {
    pins,
    ...(opts.labels ? { labels: opts.labels } : {}),
    ...(opts.documents ? { documents: opts.documents } : {}),
    ...(opts.sealedDocuments ? { sealedDocuments: opts.sealedDocuments } : {}),
    ...(opts.publishedDocuments ? { publishedDocuments: opts.publishedDocuments } : {}),
  };
}

export function boot(o: BootOptions): Page {
  useDocument(o.document);
  const defer = o.defer ?? ((f: () => void) => setTimeout(f, 0));
  let archive: Archive | null = null;
  let archiveError: string | null = null;
  try {
    archive = o.archive === undefined ? null : parseArchive(o.archive);
  } catch (err) {
    archiveError = err instanceof Error ? err.message : String(err);
  }
  // The pins built into the page (deployments/warrant-wasm.json at build time), not only those of an archive that may be missing.
  const pins: Pin[] = [...PAGE_PINS];
  let referenceFile: Record<string, unknown> | null = archive?.reference.file ?? null;

  const entries: Entry[] = [];
  const makeEntry = (role: "reference" | "demo", contract: string, archived: InstanceRecord | null): Entry | null => {
    const run = RUNS.find((r) => r.contract === contract) ?? null;
    if (!archived) return null;
    const opts = readOptionsFor(role, contract, referenceFile);
    return {
      contract,
      role,
      run,
      archived,
      live: null,
      liveError: null,
      comparison: null,
      view: instanceView(archived, viewOptions(pins, opts)),
      sources: sourcesOf(archived, null),
      recheck: null,
      recheckTransfersFromArchive: false,
      recheckRunning: false,
    };
  };
  if (archive?.reference.record) {
    const e = makeEntry("reference", archive.reference.record.contract, archive.reference.record);
    if (e) entries.push(e);
  }
  for (const run of RUNS) {
    const e = makeEntry("demo", run.contract, archive?.records[run.contract] ?? null);
    if (e) entries.push(e);
  }

  let live: LiveState = o.offline || !o.fetch ? { state: "off", reason: o.fetch ? "not read (the page was opened with ?offline). Showing the archive." : "this browser offers no fetch. Showing the archive." } : { state: "reading", detail: "starting" };

  const el = (id: string) => o.document.getElementById(id);
  const ordered = () => caseOrder(entries, RUNS[0]?.contract ?? null);
  const hashNow = () => (o.hash ? o.hash() : /#.*$/.exec(o.href)?.[0] ?? "");
  /** A register link or a deep link names a warrant or a case file inside collapsed parts: open them. */
  const reveal = (): Element | null => {
    let id = hashNow().replace(/^#/, "");
    try {
      id = decodeURIComponent(id);
    } catch {
      // A malformed fragment names nothing.
    }
    const target = id ? el(id) : null;
    if (!target) return null;
    const isDetails = (n: Node) => (n as Element).tagName?.toLowerCase() === "details";
    for (let n: Node | null = target; n; n = n.parentNode) if (isDetails(n)) (n as Element).setAttribute("open", "");
    for (const c of Array.from(target.childNodes)) if (isDetails(c)) (c as Element).setAttribute("open", "");
    return target;
  };
  const renderCaseOf = (e: Entry) => {
    const old = el(`case-${e.contract}`);
    const fresh = renderCase(e, archive, ordered().indexOf(e) + 1);
    if (old?.parentNode) old.parentNode.replaceChild(fresh, old);
    reveal();
  };
  const renderAll = () => {
    const state: ReferenceState = entries.some((e) => e.role === "reference") ? "shown" : referenceFile && typeof referenceFile.contract !== "string" ? "not deployed" : "not loaded";
    const sources = el("sources");
    if (sources) replace(sources, renderSources(archive, live), archiveError ? `The archive could not be read: ${archiveError}.` : null);
    const summary = el("summary");
    if (summary) replace(summary, renderSummary(entries, state));
    const reference = el("reference-body");
    if (reference) replace(reference, renderHero(entries, archive, state));
    const docket = el("docket-body");
    if (docket) replace(docket, renderDocket(entries, archive));
    const index = el("case-index");
    if (index) replace(index, renderCaseIndex(ordered()));
    const cases = el("cases");
    if (cases) replace(cases, ordered().map((e, i) => renderCase(e, archive, i + 1)));
    reveal();
  };

  /** Rechecks the shown record of each entry, one at a time. */
  const rechecks = (list: Entry[]) =>
    new Promise<void>((resolve) => {
      const todo = list.filter((e) => (e.live ? displayed(e) : e.archived)?.snapshot);
      for (const e of todo) e.recheckRunning = true;
      for (const e of todo) renderCaseOf(e);
      const next = () => {
        const e = todo.shift();
        if (!e) return resolve();
        defer(() => {
          const rec = e.live ? displayed(e) : e.archived;
          try {
            e.recheck = rec?.snapshot ? recheck(rec.snapshot, pins) : null;
          } catch (err) {
            e.recheck = null;
            e.liveError = e.liveError ?? `the recheck stopped: ${err instanceof Error ? err.message : String(err)}`;
          }
          e.recheckTransfersFromArchive = Boolean(e.live?.snapshot && rec?.snapshot && rec.snapshot.transfers.length > e.live.snapshot.transfers.length);
          e.recheckRunning = false;
          renderCaseOf(e);
          next();
        });
      };
      next();
    });

  const displayedRecords = new Map<string, InstanceRecord>();
  const displayed = (e: Entry): InstanceRecord | null => displayedRecords.get(e.contract) ?? e.archived;

  renderAll();
  const page: Page = { entries, live, archive, done: Promise.resolve(), reveal };

  const goLive = async (fetchImpl: typeof fetch) => {
    const rpc: Rpc = makeRpc({ fetch: fetchImpl, attempts: 3, ...(o.sleep ? { sleep: o.sleep } : {}) });
    // Served over the web: from the repository, the reference file is next to the site folder; on GitHub Pages, where the site
    // folder is the root, pages.yml publishes it inside.
    if (/^https?:/.test(o.href)) {
      try {
        const inRepository = /\/site\/[^/]*$/.test(new URL(o.href).pathname);
        const res = await fetchImpl(new URL(inRepository ? "../reference/testnet.json" : "reference/testnet.json", o.href).toString());
        if (res.ok) referenceFile = (await res.json()) as Record<string, unknown>;
      } catch {
        // Not served from the repository root: the archived copy stands.
      }
    }
    const refContract = typeof referenceFile?.contract === "string" ? referenceFile.contract : null;
    const items: { role: "reference" | "demo"; contract: string }[] = [...(refContract ? [{ role: "reference" as const, contract: refContract }] : []), ...RUNS.map((r) => ({ role: "demo" as const, contract: r.contract }))];
    const firstLedgers = entries.map((e) => (e.archived ? eventsOf(e.archived)[0]?.ledger : undefined)).filter((x): x is number => x !== undefined);
    live = { state: "reading", detail: `${items.length} instance(s)` };
    renderAll();
    const { records, scan } = await readInstances(
      rpc,
      items.map((i) => ({ contract: i.contract, options: readOptionsFor(i.role, i.contract, referenceFile) })),
      firstLedgers.length ? Math.min(...firstLedgers) : null,
      3,
    );
    for (const r of records) {
      const item = items.find((i) => i.contract === r.contract)!;
      let e = entries.find((x) => x.contract === r.contract);
      if (!e) {
        const opts = readOptionsFor(item.role, r.contract, referenceFile);
        e = { contract: r.contract, role: item.role, run: RUNS.find((x) => x.contract === r.contract) ?? null, archived: null, live: null, liveError: null, comparison: null, view: instanceView(r, { pins, ...(opts.labels ? { labels: opts.labels } : {}) }), sources: new Map(), recheck: null, recheckTransfersFromArchive: false, recheckRunning: false };
        if (item.role === "reference") entries.unshift(e);
        else entries.push(e);
      }
      e.live = r;
      const shown = e.archived ? mergeRecord(e.archived, r).record : r;
      displayedRecords.set(e.contract, shown);
      e.comparison = e.archived ? compareRecords(e.archived, r) : null;
      const opts = readOptionsFor(item.role, r.contract, referenceFile);
      e.view = instanceView(shown, viewOptions(pins, opts));
      e.sources = sourcesOf(e.archived, r);
    }
    live = { state: "done", ledger: scan.to, at: records[0]?.readAt.iso ?? new Date().toISOString() };
    page.live = live;
    renderAll();
    await rechecks(entries.filter((e) => e.live));
  };

  page.done = (async () => {
    await rechecks(entries);
    if (live.state === "reading" && o.fetch) {
      try {
        await goLive(o.fetch);
      } catch (err) {
        live = { state: "failed", error: err instanceof Error ? err.message : String(err) };
        page.live = live;
        for (const e of entries) if (!e.live) e.liveError = null;
        renderAll();
        await rechecks(entries);
      }
    }
  })();
  return page;
}

declare global {
  interface Window {
    WARRANT_ARCHIVE?: unknown;
    warrantPage?: Page;
  }
}

if (typeof window !== "undefined" && typeof document !== "undefined" && document.getElementById("cases")) {
  const offline = /[?&]offline\b/.test(window.location.search);
  const page = boot({
    document,
    archive: window.WARRANT_ARCHIVE,
    href: window.location.href,
    fetch: typeof window.fetch === "function" ? window.fetch.bind(window) : undefined,
    offline,
    hash: () => window.location.hash,
  });
  window.warrantPage = page;
  // Making the key takes about a second: only when the visitor is about to see it, and after the "making a key" line is painted.
  const tryBody = document.getElementById("try-body");
  if (tryBody) {
    const mount = () => mountTrial(tryBody, undefined, (f) => void setTimeout(f, 50));
    if (typeof IntersectionObserver === "function") {
      const seen = new IntersectionObserver((es) => {
        if (!es.some((x) => x.isIntersecting)) return;
        seen.disconnect();
        mount();
      }, { rootMargin: "300px" });
      seen.observe(tryBody);
    } else mount();
  }
  // Open what the fragment names and bring it into view: on arrival, on every change, and on a click on a link to the
  // fragment already in the address bar (which fires no hashchange).
  const go = () => page.reveal()?.scrollIntoView();
  window.addEventListener("hashchange", go);
  document.addEventListener("click", (ev) => {
    const a = (ev.target as Element | null)?.closest?.("a[href^='#']");
    if (a && a.getAttribute("href") === window.location.hash) setTimeout(go, 0);
  });
  if (window.location.hash) {
    go();
    void page.done.then(go);
  }
}
