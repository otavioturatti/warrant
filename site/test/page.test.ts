/**
 * The page as a judge opens it: from disk, with no network, the archive
 * alone fills it, and every proof npm run verify checks is checked again by
 * the page's own code. The files it loads are only the two next to it, the
 * bundle is built from the sources in the repository, and the archive holds
 * the reference file and the pins as they are now.
 */

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { bundle } from "../src/build.js";
import { boot } from "../src/main.js";
import { APP_PATH, ARCHIVE_PATH, PAGE_PATH, REPO_ROOT, SITE_DIR } from "../src/paths.js";
import { TESTNET_RPC } from "../src/rpc.js";
import { RUNS } from "../src/runs.js";
import { VERSION, encodeStrKey } from "../src/xdr.js";
import { loadArchive, loadPins, loadReferenceFile } from "../src/snapshot-cli.js";

import { FakeDocument, FakeElement } from "./fake-dom.js";

const archive = loadArchive()!;
const html = readFileSync(PAGE_PATH, "utf8");
const MOUNTS = ["summary", "reference-body", "sources", "docket-body", "cases"];

function pageDocument(): FakeDocument {
  const doc = new FakeDocument();
  for (const id of MOUNTS) {
    assert.match(html, new RegExp(`id="${id}"`), `site/index.html has no #${id}`);
    const el = doc.createElement("div");
    el.setAttribute("id", id);
    doc.body.appendChild(el);
  }
  return doc;
}

const sync = (f: () => void) => f();
const instant = async () => {};

test("opened from disk with no network, the archive alone fills the page and the proofs are rechecked by the page's code", async () => {
  const doc = pageDocument();
  const asked: string[] = [];
  const noNetwork = (async (url: string | URL | Request) => {
    asked.push(String(url));
    throw new TypeError("Failed to fetch");
  }) as typeof fetch;
  const page = boot({ document: doc as unknown as Document, archive: archive, href: "file:///C:/warrant/site/index.html", fetch: noNetwork, offline: false, defer: sync, sleep: instant });
  await page.done;
  assert.equal(page.live.state, "failed");
  assert.ok(asked.length > 0 && asked.every((u) => u === TESTNET_RPC), asked.join(", "));

  const text = doc.body.textContent;
  assert.match(text, /could not be read/);
  assert.match(text, /Archive: read from the testnet on/);
  // Since the key ceremony of Dec 18, 2026 the archive holds the reference instance, and it comes first; since Dec 22, the one on warrant-dec20.
  assert.doesNotMatch(text, /Not yet in service/);
  assert.match(text, /The reference instance, named in reference\/testnet\.json, is listed first/);
  const docket = doc.getElementById("docket-body")!;
  assert.equal(docket.byClass("docket-row").length, 22); // 20 warrants before Dec 23, 2026, plus warrants 1 and 2 of the reference instance
  const cases = doc.getElementById("cases")!.childNodes as FakeElement[];
  assert.equal(cases.length, RUNS.length + 1);
  assert.match(cases[0]!.textContent, /Reference instance\. Named in reference\/testnet\.json/);
  for (const c of cases.slice(1)) assert.match(c.textContent, /Demonstration\. Three guardian accounts on one computer/);

  const counts = Object.fromEntries(page.entries.filter((e) => e.recheck).map((e) => [e.contract.slice(0, 8), [e.recheck!.ok, e.recheck!.warn, e.recheck!.fail]]));
  // The instances that name a token (the reference one, the demo, the two guide cycles, the redistribution) have one more ok: its check (verification of Dec 20, N1).
  // Each of these instances runs warrant-phase4, warrant-rfc9591 or warrant-reshare, which warrant-dec18 superseded: the pinned-build check warns.
  // The redistribution (CBDJIMI5): the run ends after the deliveries, so its warrant also warns LATE.
  // The runs of Dec 20 on the current build warrant-dec20, whose pinned-build check is ok: the demo (CAN5N2NQ) warns on guardian 2's suspension and its
  // WrongPoint violation, as npm run verify does on fixtures/demo (32 facts, 30 ok); the redistribution (CAZGCHWE) warns only LATE.
  // The reference instance changes with every snapshot. It must be rechecked; its key ceremony ended on Dec 22, 2026
  // (contracts/warrant/evidence/testnet-reference-ceremony-dec22.json), so the group key exists and nothing fails or warns.
  const refKey = String((JSON.parse(readFileSync(join(REPO_ROOT, "reference", "testnet.json"), "utf8")) as { contract: unknown }).contract).slice(0, 8);
  const refEntry = page.entries.find((e) => e.contract.startsWith(refKey));
  assert.ok(refEntry?.recheck, `the reference instance ${refKey} is rechecked`);
  const refFails = refEntry!.recheck!.lines.filter((l) => l.verdict === "fail").map((l) => l.text);
  assert.deepEqual(refFails, []);
  assert.equal(refEntry!.recheck!.warn, 0, refEntry!.recheck!.lines.filter((l) => l.verdict === "warn").map((l) => l.text).join("; "));
  assert.doesNotMatch(text, /Waiting for the key ceremony/);
  // Since Dec 23, 2026 the reference instance has its first warrant (docs/EVIDENCE.md, section 19), published with 0 violations, and a second one opened after its guardian 1 was replaced:
  // the hero shows it, not a demonstration warrant, and its case file counts it.
  assert.doesNotMatch(text, /The reference instance has no warrant yet/);
  assert.doesNotMatch(text, /This is a demonstration warrant on a test instance/);
  assert.match(cases[0]!.textContent, /The full case file: contract, rules, 2 warrants and every step on chain/);
  assert.match(cases[0]!.textContent, /Guardian 1: approved, delivered, publishedGuardian 2: no voteGuardian 3: approved, delivered, published/);
  assert.equal(refEntry!.view.warrants.length, 2);
  // The reference warrant's section: the authority's name exactly as it declared it (the demonstrations' requester is
  // spelled one way, the reference instance's is not rewritten), and a Scope row true for a revealed scope.
  const refWarrant = doc.getElementById(`w-${refEntry!.contract}-1`)!;
  assert.match(refWarrant.textContent, /Requested byExample Court, testnet fiction/);
  assert.doesNotMatch(refWarrant.textContent, /Example Court \(testnet fiction\)/);
  assert.match(refWarrant.textContent, /hash committed at opening; the scope was revealed on 2026-12-23 03:43:52 UTC/);
  assert.doesNotMatch(refWarrant.textContent, /stay sealed until the notice date/);
  // Each warrant is named by its id on chain within its instance, as the contract, the README and EVIDENCE name it: the
  // reference's first warrant is warrant 1 in the hero and in the register, never a number counted across instances.
  const caption = doc.body.byClass("seal-caption")[0]!.textContent;
  assert.match(caption, /^Warrant 2 of the reference instance: /);
  assert.doesNotMatch(caption, /Guardians [^.]* has not voted/);
  assert.doesNotMatch(text, /No\. \d+/);
  const refLine = doc.getElementById("docket-body")!.byClass("docket-row").find((r) => r.all().some((x) => x.tagName === "a" && x.getAttribute("href") === `#w-${refEntry!.contract}-1`))!;
  assert.equal(refLine.byClass("reg-no")[0]!.textContent, "1");
  assert.match(refLine.byClass("reg-case")[0]!.textContent, /^Reference warrant 1/);
  // A warrant whose scope was never revealed keeps the old wording.
  assert.match(text, /hash committed at opening; the transfers stay sealed until the notice date/);
  assert.doesNotMatch(text, /the key ceremony is under way/);
  delete counts[refKey];
  assert.deepEqual(counts, { CAN5N2NQ: [30, 2, 0], CAZGCHWE: [24, 1, 0], CBIVJ4Q4: [27, 3, 0], CAX2FGFY: [23, 1, 0], CDHOTIGS: [28, 1, 0], CBTVBT2P: [35, 1, 0], CBDJIMI5: [23, 2, 0], CBFDC27W: [10, 1, 0], CAUKTL2V: [10, 1, 0] });
  // Verification of Dec 20 (round 2), R3: the card names the current build, the end of the supersededBy chain.
  assert.match(text, /superseded \(the current build is warrant-dec20\): it lacks/);
  assert.doesNotMatch(text, /superseded by warrant-dec18/);
  // The sealed-orders run: published legal bases checked against their commitments, and one still sealed.
  assert.match(text, /published at the notice date; with its salt it opens the commitment made at opening/);
  assert.match(text, /sealed: the text is encrypted to each guardian until the notice date; only this salted commitment is public/);
  assert.match(text, /the warrant was not approved: its text stays sealed; only this salted commitment is public/);
  const sealedCase = doc.getElementById("w-CBTVBT2POW5IV336XCRMRYRUPDJI5MJKUZ6FO45AKUJ4YEJCOI65GOC2-3")!;
  assert.doesNotMatch(sealedCase.textContent, /tipoff-3/);
  assert.match(text, /Rechecked here/);
  for (const a of doc.body.all().filter((e) => e.tagName === "a")) {
    const href = a.getAttribute("href")!;
    assert.match(href, /^(#|https:\/\/stellar\.expert\/explorer\/testnet\/|https:\/\/github\.com\/otavioturatti\/warrant\/)/, href);
  }
});

test("with ?offline, or no fetch at all, the page asks the network for nothing", async () => {
  for (const offline of [true, false]) {
    let asked = 0;
    const doc = pageDocument();
    const page = boot({ document: doc as unknown as Document, archive, href: "file:///x/site/index.html", fetch: offline ? ((async () => (asked++, new Response())) as unknown as typeof fetch) : undefined, offline, defer: sync });
    await page.done;
    assert.equal(asked, 0);
    assert.equal(page.live.state, "off");
    assert.equal(doc.getElementById("docket-body")!.byClass("docket-row").length, 22);
  }
});

test("without the archive the page says so instead of breaking", async () => {
  const doc = pageDocument();
  const page = boot({ document: doc as unknown as Document, archive: undefined, href: "file:///x/site/index.html", fetch: undefined, offline: true, defer: sync });
  await page.done;
  assert.match(doc.body.textContent, /Archive: not found next to this page/);
  // A failed load is not a fact about the chain (a judge's reading of Dec 24, 2026: the page said "not deployed yet").
  assert.match(doc.body.textContent, /No warrant could be loaded yet/);
  assert.match(doc.body.textContent, /the archive did not arrive/);
  assert.match(doc.body.textContent, /The reference instance could not be loaded/);
  assert.doesNotMatch(doc.body.textContent, /not deployed yet|No warrant has been opened/);
});

test("a reference file that names no contract is the only case in which the page says it is not deployed", () => {
  const a = structuredClone(archive);
  a.reference = { file: { ...a.reference.file, contract: null }, record: null };
  const doc = pageDocument();
  boot({ document: doc as unknown as Document, archive: a, href: "file:///x/site/index.html", fetch: undefined, offline: true, defer: sync });
  assert.match(doc.body.textContent, /The reference instance is not deployed yet/);
  assert.doesNotMatch(doc.body.textContent, /could not be loaded/);
});

/** A copy of the archive in which the reference file names a contract, archived under that name. */
function withReference(): { archive: typeof archive; contract: string } {
  const a = structuredClone(archive);
  const source = a.records[RUNS[0]!.contract]!;
  const contract = encodeStrKey(VERSION.C, new Uint8Array(32).fill(11));
  const g1 = source.snapshot!.guardians.find((g) => g.index === 1)!;
  a.reference = { file: { ...a.reference.file, contract, guardians: [{ index: 1, address: g1.address, x25519: `x25519:${g1.x25519}`, label: "First guardian" }] }, record: { ...structuredClone(source), contract } };
  return { archive: a, contract };
}

test("once reference/testnet.json names a contract and the archive holds it, the page lists it first, as the reference", async () => {
  const { archive: a, contract } = withReference();
  const doc = pageDocument();
  const page = boot({ document: doc as unknown as Document, archive: a, href: "file:///x/site/index.html", fetch: undefined, offline: true, defer: sync });
  await page.done;
  assert.equal(page.entries[0]!.role, "reference");
  assert.equal(page.entries[0]!.contract, contract);
  const first = doc.getElementById("cases")!.childNodes[0] as FakeElement;
  assert.match(first.getAttribute("class")!, /case-reference/);
  assert.match(first.textContent, /Reference instance\. Named in reference\/testnet\.json/);
  assert.match(first.textContent, /First guardian/);
  assert.doesNotMatch(first.textContent, /Demonstration\./);
  assert.doesNotMatch(doc.body.textContent, /Not yet in service/);
  // The register lists every warrant of the page by when it was opened, the newest on top, so the reference's warrant sits
  // where its date puts it: its line is there, named as the reference's, and links to its case file.
  const rows = doc.getElementById("docket-body")!.byClass("docket-row");
  const refRow = rows.find((r) => r.all().some((x) => x.tagName === "a" && x.getAttribute("href") === `#w-${contract}-1`));
  assert.ok(refRow, "the register has a line for the reference's warrant 1");
  assert.match(refRow.byClass("reg-case")[0]!.textContent, /^Reference warrant 1/);
  const opened = rows.map((r) => r.all().find((x) => x.tagName === "time")!.getAttribute("datetime")!);
  assert.deepEqual(opened, [...opened].sort().reverse(), "the newest warrant is on top");
  // Each line shows the warrant's id on its own instance; the oldest line is the first warrant of its instance.
  assert.equal(rows[rows.length - 1]!.byClass("reg-no")[0]!.textContent, "1");
});

// Audit of Dec 18, F7: a label is shown only on the address the reference file names for it.
test("a guardian label of the reference file is shown only when its address is the chain's guardian", async () => {
  const { archive: a } = withReference();
  const g = (a.reference.file.guardians as { index: number; address: string; label: string }[])[0]!;
  a.reference.file = { ...a.reference.file, guardians: [{ ...g, address: "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7" }] };
  const doc = pageDocument();
  const page = boot({ document: doc as unknown as Document, archive: a, href: "file:///x/site/index.html", fetch: undefined, offline: true, defer: sync });
  await page.done;
  const first = doc.getElementById("cases")!.childNodes[0] as FakeElement;
  assert.doesNotMatch(first.textContent, /First guardian/);
});

// Verification of Dec 20, N12: the page checked the label's address but not its X25519 key, which verify compares.
test("a guardian label of the reference file is shown only when its address and its X25519 key are the chain's guardian's", async () => {
  const { archive: a } = withReference();
  const g = (a.reference.file.guardians as { index: number; address: string; x25519: string; label: string }[])[0]!;
  for (const x25519 of [`x25519:${"00".repeat(32)}`, undefined]) {
    a.reference.file = { ...a.reference.file, guardians: [{ index: g.index, address: g.address, ...(x25519 ? { x25519 } : {}), label: g.label }] };
    const doc = pageDocument();
    const page = boot({ document: doc as unknown as Document, archive: a, href: "file:///x/site/index.html", fetch: undefined, offline: true, defer: sync });
    await page.done;
    const first = doc.getElementById("cases")!.childNodes[0] as FakeElement;
    assert.doesNotMatch(first.textContent, /First guardian/, `x25519 ${x25519 ?? "(none)"}`);
  }
});

test("a copy served over the web reads reference/testnet.json next to it and the named instance live", async () => {
  const contract = encodeStrKey(VERSION.C, new Uint8Array(32).fill(12));
  const asked: string[] = [];
  const fakeNetwork = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    asked.push(u);
    if (u === "https://example.github.io/warrant/reference/testnet.json") return Response.json({ ...loadReferenceFile(), contract });
    assert.equal(u, TESTNET_RPC);
    const { id, method } = JSON.parse(String(init!.body)) as { id: number; method: string };
    const result: Record<string, unknown> = {
      getHealth: { oldestLedger: 1, latestLedger: 100 },
      getEvents: { events: [], cursor: "", latestLedger: 100 },
      getLatestLedger: { sequence: 100, closeTime: "1797400000" },
      getLedgerEntries: { entries: [], latestLedger: 100 },
    };
    return Response.json({ jsonrpc: "2.0", id, result: result[method] });
  }) as typeof fetch;
  const doc = pageDocument();
  const page = boot({ document: doc as unknown as Document, archive, href: "https://example.github.io/warrant/site/index.html", fetch: fakeNetwork, offline: false, defer: sync, sleep: instant });
  await page.done;
  assert.equal(page.live.state, "done");
  assert.equal(asked[0], "https://example.github.io/warrant/reference/testnet.json");
  assert.equal(page.entries[0]!.role, "reference");
  assert.equal(page.entries[0]!.contract, contract);
  assert.equal(page.entries[0]!.live!.format, "unreadable");
  assert.match(doc.body.textContent, /Read live only: the archive does not hold this instance yet/);
});

test("on GitHub Pages, where site/ is the root, the page reads the reference file published inside it", async () => {
  const contract = encodeStrKey(VERSION.C, new Uint8Array(32).fill(12));
  const asked: string[] = [];
  const pages = (async (url: string | URL | Request) => {
    const u = String(url);
    asked.push(u);
    if (u === "https://example.github.io/warrant/reference/testnet.json") return Response.json({ ...loadReferenceFile(), contract });
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  const page = boot({ document: pageDocument() as unknown as Document, archive: undefined, href: "https://example.github.io/warrant/", fetch: pages, offline: false, defer: sync, sleep: instant });
  await page.done;
  assert.ok(asked.includes("https://example.github.io/warrant/reference/testnet.json"), asked.slice(0, 3).join(" "));
  assert.ok(!asked.includes("https://example.github.io/reference/testnet.json"), "that address is outside the project");
  const workflow = readFileSync(join(SITE_DIR, "../.github/workflows/pages.yml"), "utf8");
  assert.match(workflow, /cp reference\/testnet\.json _site\/reference\//);
  assert.match(workflow, /paths: \[.*"reference\/testnet\.json"/);
});

test("the page loads only the archive and the bundle next to it: no CDN, no web font, no remote style", () => {
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(scripts, ["data/archive.js", "app.js"]);
  assert.doesNotMatch(html, /<link\b[^>]*rel="(stylesheet|preload|preconnect|icon)"/);
  assert.doesNotMatch(html, /@import|@font-face|url\(/);
  assert.doesNotMatch(html, /\bsrc="https?:/);
  for (const m of html.matchAll(/href="([^"]+)"/g)) assert.match(m[1]!, /^(#|https:\/\/github\.com\/otavioturatti\/warrant)/, m[1]);
});

test("the page's code reaches only the testnet RPC, and links only to stellar.expert and the repository", () => {
  const hosts = new Set<string>();
  for (const f of readdirSync(join(SITE_DIR, "src"), { recursive: true }).map(String).filter((x) => x.endsWith(".ts"))) {
    // The SVG namespace (dom.ts) names an XML vocabulary; nothing is read from it.
    for (const m of readFileSync(join(SITE_DIR, "src", f), "utf8").replaceAll('"http://www.w3.org/2000/svg"', "").matchAll(/https?:\/\/([a-z0-9.-]+)/g)) hosts.add(m[1]!);
  }
  assert.deepEqual([...hosts].sort(), ["github.com", "soroban-testnet.stellar.org", "stellar.expert"]);
});

test("site/app.js is the bundle of the sources in the repository (run npm run site:build after a change)", async () => {
  assert.ok(existsSync(APP_PATH), "site/app.js is missing: run npm run site:build");
  assert.ok((await bundle()) === readFileSync(APP_PATH, "utf8"), "site/app.js is out of date: run npm run site:build");
});

test("the archive holds reference/testnet.json and the wasm pins as they are now (run npm run site:snapshot after a change)", () => {
  assert.ok(existsSync(ARCHIVE_PATH));
  assert.deepEqual(archive.reference.file, loadReferenceFile(), "reference/testnet.json changed: run npm run site:snapshot");
  const contract = loadReferenceFile().contract;
  if (typeof contract === "string") assert.equal(archive.reference.record?.contract, contract, "the reference instance is not archived: run npm run site:snapshot");
  else assert.equal(archive.reference.record, null);
  assert.deepEqual(archive.pins, loadPins());
  for (const r of RUNS) assert.ok(archive.records[r.contract], `${r.contract} is not archived`);
  assert.equal(archive.network, "testnet");
});

test("every transaction a demonstration lists was recorded by its run, and every evidence link names a real section", () => {
  const recorded = ["docs/EVIDENCE.md", ...readdirSync(join(REPO_ROOT, "contracts/warrant/evidence")).map((f) => `contracts/warrant/evidence/${f}`), "fixtures/demo/snapshot.json", "fixtures/demo/evidence.json"]
    .map((f) => readFileSync(join(REPO_ROOT, f), "utf8"))
    .join("\n");
  const evidence = readFileSync(join(REPO_ROOT, "docs/EVIDENCE.md"), "utf8");
  // GitHub's heading anchors: lower case, punctuation dropped, each space a hyphen.
  const anchors = new Set([...evidence.matchAll(/^#{1,6} (.+)$/gm)].map((m) => m[1]!.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").replace(/ /g, "-")));
  for (const r of RUNS) {
    for (const t of r.recordedTxs) assert.ok(recorded.includes(t.hash), `${r.name}: ${t.hash} is not recorded in the repository`);
    for (const e of r.evidence) {
      const [path, anchor] = e.href.replace("https://github.com/otavioturatti/warrant/blob/main/", "").split("#");
      assert.ok(existsSync(join(REPO_ROOT, path!)), e.href);
      if (path === "docs/EVIDENCE.md") assert.ok(anchor && anchors.has(anchor), `${r.name}: no section #${anchor} in docs/EVIDENCE.md`);
    }
  }
});
