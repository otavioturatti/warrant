/**
 * npm run site:build: bundles the page's code (site/src/main.ts, with the
 * verifier's checks and the Grumpkin code of packages/core) into one file,
 * site/app.js, that a plain script tag loads, also from file://. No CDN, no
 * network at build time. The bundle is committed, so opening the page needs
 * no command; test/site-build.test.ts checks it is up to date.
 */

import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { build, type BuildOptions } from "esbuild";

import { APP_PATH, REPO_ROOT } from "./paths.js";

export function buildOptions(root = REPO_ROOT): BuildOptions {
  const shim = (f: string) => resolve(root, "site/src/shim", f);
  return {
    absWorkingDir: root,
    entryPoints: ["site/src/main.ts"],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: ["es2022"],
    charset: "utf8",
    legalComments: "inline",
    write: false,
    logLevel: "silent",
    alias: {
      "@stellar/stellar-sdk": shim("stellar-sdk.ts"),
      "@warrant/chain": shim("chain.ts"),
      "@warrant/confidential-token-sdk": resolve(root, "vendor/confidential-sdk/dist/crypto/index.js"),
      "node:crypto": shim("node-crypto.ts"),
    },
    inject: [shim("buffer.ts")],
    banner: { js: "/* Warrant transparency page: built by npm run site:build from site/src (MIT). Third-party code keeps its license comments. */" },
  };
}

/** The bundle as text, built in memory. */
export async function bundle(root = REPO_ROOT): Promise<string> {
  const r = await build(buildOptions(root));
  const out = r.outputFiles?.[0];
  if (!out) throw new Error("esbuild produced no output");
  // The SDK's comments, and one of its error messages, use long dashes; this repository's own files use none (test/repo.test.ts).
  return out.text.replace(/[\u2013\u2014]/g, "-");
}

async function main(): Promise<void> {
  const text = await bundle();
  writeFileSync(APP_PATH, text);
  process.stdout.write(`Wrote site/app.js (${Math.round(text.length / 1024)} KB).\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    process.stderr.write(`error: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  });
}
