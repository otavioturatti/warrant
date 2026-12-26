# Reuse statement

What in this repository was written by us, what was reused, under which
license, and where it came from. Warrant itself is MIT (see `LICENSE`).

## Written for this project during the event

All project code and documentation (`contracts/warrant`, `contracts/warrant-diff`,
`contracts/grumpkin-bench`, `packages/`, `examples/`, `test/`, `docs/`,
`upstream/`, the CI workflow) was written from
December 15, 2026, inside the Stellar Hacks: Full Orbit build period. The git
history shows it: the first commit is dated 2026-12-15 17:27 UTC.
The work started locally on Dec 15 and the first four commits were made together,
in one batch; the repository on GitHub was created on Dec 17.

**Nothing is reused from Mandacaru**, an earlier project by the same author.
No code, text, keys or deployments from it are in this repository.
`examples/sealed-records` names it only as the scenario it extends, linked at
a pinned commit, and copies nothing from it either. `npm run prior-work-check`
clones Mandacaru at that commit (`0bb5e40`) and lists every block of 6
consecutive lines the two repositories share: only the MIT license text and
the release profile of Stellar's Soroban contract template.

Mandacaru (public, last commit Dec 12, 2026) pays emergency aid on Stellar with a
Groth16 proof of eligibility. It won the Zero-Knowledge & Privacy track of the
Latam Caatinga Bounties: GrantFox's escrow for the track on mainnet
([contract](https://stellar.expert/explorer/public/contract/CC7XCUXD2NHDEAFMQ3NPC5346G25HF6RVR2DZHLB6CUFL33XMQAK23XF);
its title is the track's name, its description the track's id on GrantFox)
[released its 350 USDC milestone](https://stellar.expert/explorer/public/tx/5e65ff24fa5a57e217a99ec38c83a2f359821ada3cf3eef057a4e93c9b52075b)
on Dec 14, 2026 to the author's wallet
`GAXU7BFY5HDIBEBUS2E5C3ZXJYMJMOISVDCMGLXTCHK5QZEHMTRWCRW4` (348.95 USDC after a
1.05 USDC fee). `npm run prior-work-prize` reads the escrow and the transaction
again and compares them with
[the recorded read](contracts/warrant/evidence/prior-work-prize.json).

## Reused without modification

| What | Where in this repository | Source | License |
|---|---|---|---|
| The confidential contracts' verifier, auditor registry and compliant token (wasm), which Remura's README identifies as OpenZeppelin stellar-contracts v0.8.0 byte for byte; we did not rebuild them from OpenZeppelin's source | `wasm/` | Fetched read-only from Stellar mainnet with `stellar contract fetch`, from the contracts behind Remura's confidential USDC pilot (`CARRN6VURPPLNO2PGHERBD5IMGSBJT4DGECFKBJP7TWOCPOP4SJVIKXF`, `CCS2242HA3OB5F7NBYGEHK63YQWKLKCUOXHFRZ4DKPPD6VUIRQ46RJOC`, `CBMEYDHUGZRLMDI5H6URYGZ2XNBBQDQG7C6Z3JXYRMTADX6F24RXVDW4`). SHA-256 in `wasm/SHA256SUMS`; wasm metadata `rsver 1.99.1`, `rssdkver 28.0.0`, `cliver 28.1.0` | MIT (OpenZeppelin) |
| Confidential-token SDK (TypeScript) for OpenZeppelin's Confidential Tokens, with its circuits and verification keys. A personal repository whose GitHub description reads "(not audited)"; not an OpenZeppelin release | `vendor/confidential-sdk/` | https://github.com/brozorec/stellar-confidential-token-sdk at commit `aad17069714713bcb36fa376d0f2a87743e8e2a7` (`aad1706`), the commit the Stellar Field Note runbook pins for v0.8.0. Copied with `git archive`; no source file changed; only tooling files were left out (listed in `vendor/confidential-sdk/VENDORED.md`). Its verification keys are byte-identical to OpenZeppelin stellar-contracts v0.8.0 `packages/confidential/circuits/vks` | MIT (`vendor/confidential-sdk/LICENSE`, unchanged) |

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

- **npm** (`package-lock.json`, 90 installed packages): direct dependencies are
  `@noble/curves` and `@noble/hashes` (MIT), `@stellar/stellar-sdk` 14.6.1
  (Apache-2.0), and, for development, `tsx` (MIT), `typescript` (Apache-2.0) and
  `@types/node` (MIT). The full tree, including the SDK's `@aztec/bb.js` and
  `@noir-lang/*` prover packages, is under MIT, Apache-2.0, MIT OR Apache-2.0,
  ISC, BSD-3-Clause, 0BSD, MIT AND Zlib and MIT AND BSD-3-Clause, as recorded
  in the lockfile.
- **Rust** (`contracts/*/Cargo.lock`): `soroban-sdk` 30.0.0 (Apache-2.0) for
  the Warrant contract; `soroban-sdk` 28.0.0 (Apache-2.0) and OpenZeppelin
  `stellar-contract-utils` 0.8.0 (MIT) for the cost bench; `serde_json`, `hex`,
  `num-bigint`, `sha2` and `proptest` for tests only (MIT OR Apache-2.0);
  arkworks (`ark-grumpkin`, `ark-ec`, `ark-ff` 0.6, MIT OR Apache-2.0) only in
  the test crate `contracts/warrant-diff`, as the reference the contract's
  arithmetic is compared with.
- **npm override**: `toml` is held at 5.0.1 (MIT) through `overrides` in
  `package.json`, the release with the fixes for the advisories on 5.0.0;
  `@stellar/stellar-sdk` 14.6.1 uses it only to read `stellar.toml` files.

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

## Our patches for OpenZeppelin, and what they build

| What | Where | Source | License |
|---|---|---|---|
| Our fix for OpenZeppelin stellar-contracts issue #983 (auditor binding and proof of possession), three `git format-patch` files | `upstream/openzeppelin-983/` | Written by the project's author during the event, on top of OpenZeppelin stellar-contracts commit `a3725b841f2209cb686e7597258b71e852c928f1`; offered on the issue on Dec 15, 2026; not merged upstream. The context lines of the patches are OpenZeppelin's text | MIT, like the OpenZeppelin code it changes |
| The auditor registry built from those patches (wasm) | `wasm/oz-983/` | `stellar contract build` of OpenZeppelin's auditor example with the patches applied (stellar-cli 30.0.1); sha256 in `wasm/oz-983/SHA256SUMS` | MIT |

The threshold proof of possession that answers that registry follows FROST
(Komlo and Goldberg, 2020) as RFC 9591 specifies it (Connolly, Komlo, Goldberg
and Wood, 2024), with that RFC's binding factors: credited, not copied; the
implementation in `contracts/warrant/src/pop/frost.rs` and
`packages/core/src/pop.ts` is ours. The test vectors of its Appendix E.5 are
copied, with their source, into `packages/core/test/vectors/rfc9591-e5.json`.

Nothing else is planned for reuse. The drand time lock (`tlock-js`) is not
used: sunset dates were cut from this version.
