# Reuse statement

What in this repository was written by us, what was reused, under which
license, and where it came from. Warrant itself is MIT (see `LICENSE`).

## Written for this project during the event

All project code and documentation (`contracts/warrant`, `contracts/grumpkin-bench`,
`packages/`, `examples/`, `test/`, `docs/`, the CI workflow) was written from
December 15, 2026, inside the Stellar Hacks: Full Orbit build period. The git
history shows it: the first commit is dated 2026-12-15 17:27 UTC.

**Nothing is reused from Mandacaru**, an earlier project by the same author.
No code, text, keys or deployments from it are in this repository.

## Reused without modification

| What | Where in this repository | Source | License |
|---|---|---|---|
| OpenZeppelin stellar-contracts v0.8.0 confidential contracts: verifier, auditor registry, compliant token (wasm) | `wasm/` | Fetched read-only from Stellar mainnet with `stellar contract fetch`, from the contracts behind Remura's confidential USDC pilot (`CARRN6VURPPLNO2PGHERBD5IMGSBJT4DGECFKBJP7TWOCPOP4SJVIKXF`, `CCS2242HA3OB5F7NBYGEHK63YQWKLKCUOXHFRZ4DKPPD6VUIRQ46RJOC`, `CBMEYDHUGZRLMDI5H6URYGZ2XNBBQDQG7C6Z3JXYRMTADX6F24RXVDW4`). SHA-256 in `wasm/SHA256SUMS`; wasm metadata `rsver 1.99.1`, `rssdkver 28.0.0`, `cliver 28.1.0` | MIT (OpenZeppelin) |
| OpenZeppelin confidential-token SDK (TypeScript), with its circuits and verification keys | `vendor/confidential-sdk/` | https://github.com/brozorec/stellar-confidential-token-sdk at commit `aad17069714713bcb36fa376d0f2a87743e8e2a7` (`aad1706`), the commit the Stellar Field Note runbook pins for v0.8.0. Copied with `git archive`; no source file changed; only tooling files were left out (listed in `vendor/confidential-sdk/VENDORED.md`). Its verification keys are byte-identical to OpenZeppelin stellar-contracts v0.8.0 `packages/confidential/circuits/vks` | MIT (`vendor/confidential-sdk/LICENSE`, unchanged) |

The vendored SDK is installed under our own private name,
`@warrant/confidential-token-sdk` 0.3.0 (`"private": true` in its
`package.json`, so it can never be published). Its upstream package name was
`stellar-confidential-token-sdk`, MIT, which on the public npm registry belongs
to another publisher; with the rename no `package.json` of this repository
names that package any more, so npm cannot fetch it by mistake. The `@warrant/`
packages are all workspace folders of this repository, none is published, and
the registry answered 404 for `@warrant/confidential-token-sdk` on Dec 16, 2026.
Only `package.json` changed for this (name and `private`); `src/`, `dist/` and
`circuits/` are as before, so their comments still say the upstream name.

What our code takes from the SDK, by import and not by copy: the Grumpkin
curve and its 64-byte point encoding, the generator `H`, Poseidon2 with the
SDK's domains and sponges, and the commitment function. `packages/core/src/open.ts`
mirrors the SDK's `src/auditor/decrypt.ts` step by step, calling those exported
functions, and the differential tests check that the output is identical to the
SDK's `auditTransfer`.

## Dependencies

- **npm** (`package-lock.json`, 86 installed packages): direct dependencies are
  `@noble/curves` and `@noble/hashes` (MIT), `@stellar/stellar-sdk` 14.6.1
  (Apache-2.0), and, for development, `tsx` (MIT), `typescript` (Apache-2.0) and
  `@types/node` (MIT). The full tree, including the SDK's `@aztec/bb.js` and
  `@noir-lang/*` prover packages, is under MIT, Apache-2.0, MIT OR Apache-2.0,
  ISC, BSD-3-Clause, 0BSD, MIT AND Zlib and MIT AND BSD-3-Clause, as recorded
  in the lockfile.
- **Rust** (`contracts/*/Cargo.lock`): `soroban-sdk` 30.0.0 (Apache-2.0) for
  the Warrant contract; `soroban-sdk` 28.0.0 (Apache-2.0) and OpenZeppelin
  `stellar-contract-utils` 0.8.0 (MIT) for the cost bench; `serde_json`, `hex`,
  `num-bigint`, `sha2` and `proptest` for tests only (MIT OR Apache-2.0).

## Not copied, on purpose

- The OpenZeppelin confidential-token demo (`brozorec/stellar-confidential-token-demo`)
  has no license. Nothing is copied from it. Its public testnet contracts were
  only read, to confirm that their verifier and registry wasm match mainnet.
- `kaankacar/Drand-Relay` has no license. Nothing is copied from it; it is cited
  as prior art.
- Known techniques are credited, not copied: Feldman verifiable secret sharing,
  the Joint-Feldman DKG and its bias analysis (Gennaro, Jarecki, Krawczyk,
  Rabin), Schnorr and Chaum-Pedersen proofs with Fiat-Shamir, ElGamal on
  elliptic curves, and X25519 with HKDF and ChaCha20-Poly1305. Every
  implementation of them here is ours (see `docs/PROTOCOL.md`).

## Planned reuse (not in the repository yet)

- `tlock-js` (Apache-2.0 OR MIT) for the optional drand sunset seal. If it ships,
  its IBE encryption function will be copied with the randomness `sigma` as a
  parameter, marked as a modified copy, and listed here.
- Our proposed fix for OpenZeppelin issue #983 (auditor binding and proof of
  possession) is our own work on OpenZeppelin's MIT code. It is developed in a
  separate clone, not in this repository; the README states its status.
