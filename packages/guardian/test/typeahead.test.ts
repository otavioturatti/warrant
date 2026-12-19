/**
 * What was typed before a question appears never answers it (audit G7): an
 * "s" typed while the program waited ("is it stuck?") stays in the terminal's
 * buffer, and used to answer the next "Aprovar esta ordem?" the instant it
 * appeared.
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { askYesNo } from "../src/ui.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, "../../..");

const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

/** A terminal in memory: a TTY input that the test types into, and an output it watches. */
function fakeTerminal() {
  const input = Object.assign(new PassThrough(), { isTTY: true, isRaw: false, setRawMode(on: boolean) { input.isRaw = on; return input; } });
  const output = new PassThrough();
  let shown = "";
  const waiters: Array<{ text: string; then: () => void }> = [];
  output.on("data", (c: Buffer) => {
    shown += c.toString();
    for (const w of waiters.splice(0)) {
      if (shown.includes(w.text)) w.then();
      else waiters.push(w);
    }
  });
  const onShown = (text: string, then: () => void) => (shown.includes(text) ? then() : waiters.push({ text, then }));
  return { input, output, onShown };
}

test("ui: an answer typed before the question appears does not answer it (audit G7)", async () => {
  const t = fakeTerminal();
  t.input.write("s\n"); // typed while the program worked, before any question
  t.onShown("Aprovar esta ordem? (s/n)", () => t.input.write("n\n"));
  assert.equal(await askYesNo("Aprovar esta ordem? (s/n)", "pt", { input: t.input, output: t.output }), false, "the answer is the one typed after the question");
});

test("ui: an answer typed after the question counts, whatever was typed before", async () => {
  const t = fakeTerminal();
  t.input.write("n\n");
  t.onShown("Approve this warrant? (y/n)", () => t.input.write("y\n"));
  assert.equal(await askYesNo("Approve this warrant? (y/n)", "en", { input: t.input, output: t.output }), true);
});

/** A real pseudoterminal, as the audit's proof ran: python's pty module, on the systems that have it. */
const python = ["linux", "darwin"].includes(process.platform) ? ["python3", "python"].find((p) => spawnSync(p, ["-c", "import pty"], { stdio: "ignore" }).status === 0) : undefined;

test("ui: in a real terminal, an s typed while the program works does not answer the next question (audit G7)", { skip: python === undefined ? "needs python3 and a pseudoterminal (Linux, macOS)" : false }, () => {
  const dir = mkdtempSync(join(tmpdir(), "warrant-typeahead-"));
  made.push(dir);
  const program = join(dir, "ask-twice.mts"); // an ES module outside the repository
  writeFileSync(
    program,
    [
      `import { askYesNo, say } from ${JSON.stringify(pathToFileURL(join(HERE, "../src/ui.ts")).href)};`,
      `const a1 = await askYesNo("Q1 (s/n)", "pt");`,
      "say(`answer 1: ${a1}`);",
      "// The work between two questions (approveAndDeliver waits up to an hour for a second approval).",
      "await new Promise((r) => setTimeout(r, 1500));",
      `const a2 = await askYesNo("Q2 (s/n)", "pt");`,
      "say(`answer 2: ${a2}`);",
      "process.exit(0);",
    ].join("\n"),
  );
  const driver = [
    "import os, pty, re, select, sys, time",
    "pid, fd = pty.fork()",
    "if pid == 0:",
    "    os.execvp(sys.argv[1], sys.argv[1:])",
    "buf = b''",
    "def until(pattern):",
    "    global buf",
    "    end = time.time() + 60",
    "    while not re.search(pattern, buf):",
    "        r, _, _ = select.select([fd], [], [], max(0, end - time.time()))",
    "        if not r: sys.exit('timeout waiting for %r: %r' % (pattern, buf))",
    "        try: buf += os.read(fd, 4096)",
    "        except OSError: sys.exit('closed before %r: %r' % (pattern, buf))",
    "until(rb'Q1 \\(s/n\\)'); os.write(fd, b's\\r')",
    "until(rb'answer 1: (true|false)'); os.write(fd, b's\\r')  # typed while the program works",
    "until(rb'Q2 \\(s/n\\)'); time.sleep(0.3); os.write(fd, b'n\\r')",
    "until(rb'answer 2: (true|false)')",
    "sys.stdout.write(buf.decode('utf-8', 'replace'))",
  ].join("\n");
  const r = spawnSync(python!, ["-c", driver, process.execPath, "--import", "tsx", program], { cwd: REPO_ROOT, encoding: "utf8", timeout: 90_000 });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /answer 1: true/);
  assert.match(r.stdout, /answer 2: false/, `the s typed before Q2 answered it:\n${r.stdout}`);
});
