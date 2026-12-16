# Fix for OpenZeppelin stellar-contracts issue #983

[Issue #983](https://github.com/OpenZeppelin/stellar-contracts/issues/983) asks
that the confidential auditor registry stop letting its operator register or
rotate any auditor key without the auditor, and that a new key come with a
proof that someone can actually decrypt with it. This folder holds our
implementation, as three `git format-patch` files on top of OpenZeppelin
stellar-contracts commit `a3725b841f2209cb686e7597258b71e852c928f1`:

| Patch | What it does |
|---|---|
| `0001-feat-contract-utils-add-Grumpkin-double-scalar-multi.patch` | `Grumpkin::double_scalar_mul` and `Grumpkin::is_canonical_scalar` in `stellar-contract-utils`, one implementation of the group law, tests against the circuit vectors |
| `0002-feat-confidential-bind-auditor-ids-and-require-proof.patch` | `bind_auditor(auditor_id, auditor, operator)` binds each id once to its auditor's address; `register_key` and `rotate_key` then need that address's auth and a Schnorr proof of possession `KeyPossessionProof { c, s }` (new errors 3304, 3305, 3306) |
| `0003-docs-confidential-document-auditor-binding-and-key-p.patch` | the specification, the domain separator of the proof and the migration of existing ids |

Apply them with `git am upstream/openzeppelin-983/*.patch` on that commit. The
text is kept byte for byte as it was offered upstream, so it keeps
OpenZeppelin's own punctuation in the lines it touches.

## Status upstream

On Dec 15, 2026 we
[offered this implementation on the issue](https://github.com/OpenZeppelin/stellar-contracts/issues/983#issuecomment-7744959826)
and asked two design questions (should a binding be transferable, and is the
migration of existing ids by the `manager` acceptable), as OpenZeppelin's
contributing guide asks before a pull request. No pull request is open, and no
maintainer had answered when this folder was written. It is our proposal, not
an OpenZeppelin release.

## Tests

On the patched tree: **727 tests passing, 0 failing**, in the 8 packages the
change touches (`stellar-contract-utils` 399, `stellar-confidential` 248, and
the confidential examples: permissioned token 25, compliant token 22, auditor
16, factory 7, allowlist policy 5, verifier 5). Also clean: OpenZeppelin's
`check_error_codes.py`, `cargo +nightly fmt --all --check`, `cargo clippy
-D warnings`, `cargo doc -D warnings` and `stellar contract build` of the
auditor example (stellar-cli 30.0.1). Not measured: coverage with `llvm-cov`
and the link checker of OpenZeppelin's docs CI.

## Cost

In OpenZeppelin's test environment (soroban-sdk 30.0.0, soroban-env-host
30.0.1), on a full-width secret and nonce:

| Call | CPU instructions |
|---|---|
| `verify_key_possession` (native) | 55.4M |
| `register_key` on the example wasm before the fix | 0.63M |
| `register_key` on the example wasm with the fix | 81.0M (about 20% of the 400M limit) |
| `rotate_key` on the example wasm with the fix | 81.0M |
| `bind_auditor` | 0.60M |

`get_key`, the only registry call on the token's hot path, costs the same as
before.

On the Stellar testnet, `npm run demo:pop` deployed the built registry
([wasm/oz-983](../../wasm/oz-983/README.md), sha256 `26551acc...`, 25,771 bytes)
and let a Warrant guardian quorum register its group key through it, with a
threshold proof nobody assembled the key for. Every hash, instruction count
and fee of that run is in
[contracts/warrant/evidence/testnet-pop.json](../../contracts/warrant/evidence/testnet-pop.json)
(the run on the current Warrant build; the earlier run on the phase 3 build is
in [testnet-pop-phase3.json](../../contracts/warrant/evidence/testnet-pop-phase3.json)):

| Step | Instructions | Fee (XLM) |
|---|---|---|
| `bind_auditor(0, Warrant contract, manager)` | 0.77M | 0.0782664 |
| The last partial response: the Warrant contract checks it and the aggregate, then calls `register_key` with `{c, s}` | 269.8M for the whole transaction, the registry's own check included | 0.3502987 |
| The registry's manager tries `rotate_key` on id 0 with a valid proof for a key of its own | refused on chain: only the bound auditor may | |
