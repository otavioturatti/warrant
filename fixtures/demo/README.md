# A recorded run of `npm run demo -- --full`

`npm run demo -- --offline` uses these files when there is no network or no
Friendbot. They come from one real run of `npm run demo -- --full` on the
Stellar testnet on Dec 20, 2026, on the build `warrant-dec20` (the default
story plus an extension approved by two guardians and a `challenge_item`; the
date is in `run.json`), copied with `npm run demo -- --record`. The earlier
recordings are kept in `contracts/warrant/evidence/`: of Dec 16 on
`warrant-phase4` (`testnet-demo-live-dec16.json`), of `warrant-dec18`
(`testnet-demo-live-dec18.json`), and the two earlier ones of Dec 20
(`testnet-demo-live-dec20-first.json` and `-dec20-second.json`).

| File | What it is |
|---|---|
| `run.json` | every line the run printed, in order; each stellar.expert link points at the real transaction |
| `snapshot.json` | all public data of the demo instance, read from the chain at the end of the run: guardians, DKG dealings and proofs, group key and registry key, the authority, the warrant with its deliveries, revealed scope, published items and violations, the transfers in scope, contract events and the fee of every transaction |
| `evidence.json` | the evidence package the authority keeps for warrant 1: the transfer, its amount and `r_transfer` (a full opening of `C_transfer`), and the deliveries combined |

The offline replay does not take the recording's results on trust: it
recomputes, on the judge's machine, every check of `npm run verify` from
`snapshot.json` (proofs of knowledge, the group key, each verification key, the
scope hash, every delivery proof, the violations) and checks `evidence.json`
against it. CI does the same on every push. An inconsistent file fails: a
proof, hash or key that does not match the rest. This is internal consistency
only. A snapshot forged consistently, for example a whole run made with other
keys, would also pass; to compare the recording with the chain, run
`npm run verify -- --contract <contract> --token <token>` with the contract and
token named in `snapshot.json`.

`snapshot.json` also holds what its token is wired to (`tokenWiring`), which
the checks judge against the pins (verification of Dec 20, 2026, N1). The
run read it at the end, with the rest of the snapshot (ledger 6351920). None of
it can change after the fact: the token sets its registry and verifier only in
its constructor, neither contract can be upgraded, and the verifier's admin
and manager were renounced before the token existed
(`deployments/confidential-token.json`).

Nothing here is secret. The demo's keys, the guardians' shares and the
authority's key stay in `.warrant-demo/`, which git ignores. The demo runs its
guardians with `WARRANT_KEYSTORE=off`: their folders in `.warrant-demo/` stay
clear text and need no system keystore (`npm run demo:pop` and the test suites
do the same for their temporary folders). `evidence.json` opens one testnet
transfer on purpose: its amount is what the demo prints.

To refresh: `npm run demo -- --fresh --full`, then `npm run demo -- --record`, which
also rewrites the example report [docs/report/index.html](../../docs/report/index.html).
The code is in [packages/tools/src/demo](../../packages/tools/src/demo/main.ts).
