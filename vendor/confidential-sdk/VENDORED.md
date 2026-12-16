# Vendored: stellar-confidential-token-sdk

- Source: https://github.com/brozorec/stellar-confidential-token-sdk
- Commit: aad1706 (full: aad17069714713bcb36fa376d0f2a87743e8e2a7)
- License: MIT (LICENSE in this folder, unchanged).
- Status: a personal repository whose GitHub description reads "(not audited)"; it is not an OpenZeppelin release.
- Same commit that the Stellar Field Note runbook (kaankacar/stellar-confidential-token-runbook) pins for OpenZeppelin stellar-confidential 0.8.0.
- Copied with `git archive aad1706`. Removed: pnpm-lock.yaml, .github/ and one Markdown notes file for development tools at the root (tooling files, not part of the package). No source file changed.
- The verification keys in circuits/vks are byte-identical to OpenZeppelin stellar-contracts v0.8.0 packages/confidential/circuits/vks (sha256 checked in gate/logs).

## Changes for installation without scripts (Dec 15, 2026)

- package.json: the `prepare` script (`tsc -p tsconfig.json`) was removed, so `npm ci` runs no build step for this package. `npm run build -w @warrant/confidential-token-sdk` still rebuilds it.
- dist/ is now versioned (it was ignored upstream). It is the output of `tsc -p tsconfig.json` on the unchanged src/ of commit aad1706 (TypeScript from this repository's lockfile). A fresh build into another folder gives byte-identical .js and .d.ts files; only the source maps differ, by their relative paths.
- No file in src/ or circuits/ changed.

## Package name (Dec 16, 2026)

- package.json: `name` is `@warrant/confidential-token-sdk` (upstream: `stellar-confidential-token-sdk`, MIT) and `"private": true` was added. The upstream name belongs to another publisher on the public npm registry; our own private scope removes any chance that npm fetches that package instead of this folder. Nothing else changed.
