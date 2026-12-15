# Vendored: stellar-confidential-token-sdk

- Source: https://github.com/brozorec/stellar-confidential-token-sdk
- Commit: aad1706 (full: aad17069714713bcb36fa376d0f2a87743e8e2a7)
- License: MIT (LICENSE in this folder, unchanged).
- Same commit that the Stellar Field Note runbook (kaankacar/stellar-confidential-token-runbook) pins for OpenZeppelin stellar-confidential 0.8.0.
- Copied with `git archive aad1706`. Removed: pnpm-lock.yaml, CLAUDE.md and .github/ (tooling files, not part of the package). No source file changed.
- The verification keys in circuits/vks are byte-identical to OpenZeppelin stellar-contracts v0.8.0 packages/confidential/circuits/vks (sha256 checked in gate/logs).
