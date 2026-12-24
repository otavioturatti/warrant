# Reference

The detail behind the [README](../README.md): how each step works, every claim with the way to check it, every command,
the terms, and the limits in full.

## Claims and how to check each one

| Claim | How to check it alone | Status |
|---|---|---|
| The token, registry and verifier are byte-identical to the wasm of Remura's mainnet pilot, which Remura identifies as OpenZeppelin v0.8.0 | `npm run check-mainnet` prints the wasm hashes on both networks. Nothing here rebuilds them from OpenZeppelin's source | Works (the v0.8.0 label is Remura's) |
| A threshold opening returns exactly what the SDK's `auditTransfer` returns | `npm test`: `threshold_equals_sdk` and three differential tests on real testnet transfers made by the SDK (`brozorec/stellar-confidential-token-sdk`, a personal repository marked not audited) | Works |
| The registry key is the DKG's output, every commitment with a proof of knowledge checked on chain | `npm run verify -- --setup` recomputes the proofs, `K`, each `K_i` and the registry key | Works |
| One opening covers one event; one share opens nothing | Tests `opening_is_per_event`, `single_share_fails` | Works |
| Deliveries are correct without revealing the share | `verifyDelivery`, vectors shared with the Rust code; `npm run verify -- --warrant <id>` | Works |
| Deviations in a published delivery become on-chain violations; a delivery nobody can publish brings none | `WrongPoint` above; `OutOfScope` and `BadProof` in [docs/EVIDENCE.md](EVIDENCE.md); `npm run demo -- --rogue label`; contract tests | Works |
| A trail left unrevealed past its notice date shows on chain as `LATE`; notice moves only by a new order two guardians approve | Transactions above; `npm run demo -- --full` | Works |
| Until the notice date a court order's text is sealed to each guardian, and only a salted commitment is public | `npm run verify` shows it sealed, then checks the published text and salt against the commitment; `orders.test.ts`, `sealed-order.test.ts`; the guide cycle on testnet ([docs/EVIDENCE.md](EVIDENCE.md)) | Works; a guardian can still warn the target ([docs/THREAT_MODEL.md](THREAT_MODEL.md)) |
| Some accounts keep a standing compliance key while others sit behind warrants, in one token | `npm run demo` (Carol under the compliance desk); `testnet-mixed` test | Works |
| The quorum passes the proof of possession of our #983 fix without assembling the key | `npm run demo:pop`; three `npm run guardian` processes on testnet ([docs/EVIDENCE.md](EVIDENCE.md)); `src/test/pop.rs`, `src/test/rfc9591.rs`, `packages/core/test/pop.test.ts`, `packages/guardian/test/pop.test.ts`, vectors `pop-v2.json`, `pop-v1.json` and RFC 9591's own (`rfc9591-e5.json`) | Works |
| A signer that goes silent in the proof of possession is blamed, and the other two finish | `pop_restart` on testnet ([docs/EVIDENCE.md](EVIDENCE.md)); `src/test/review.rs`, `packages/guardian/test/pop.test.ts` | Works |
| A bad or silent DKG dealer is disqualified; the other two make the key | `src/test/dkg.rs`, `src/test/review.rs`, `complaint.test.ts`, `dkg-timeout.test.ts`, `dkg-deadlines.test.ts`; `npm run dkg-failures` on testnet ([docs/EVIDENCE.md](EVIDENCE.md)) | Works (on testnet: a complaint answered and decided, on the current build too, and both one-day deadlines called on Dec 17 and, on the current build, on Dec 22) |
| The contract's Grumpkin arithmetic agrees with a reference library | `cargo test --release` in `contracts/warrant-diff` (against `ark-grumpkin`) | Works |
| Nobody ever held the whole key | **Not provable from outside.** The protocol never needs it, but nothing public can show that it was never assembled | Stated, not proven |

## Commands

```
npm run judge -- --live   # the judge's path plus read-only checks of the testnet and of Remura's mainnet contracts
npm run demo              # the whole story on testnet with fresh accounts, 6 to 8 minutes, resumable
npm run demo -- --fresh   # starts over from zero in a new folder (the old one is kept)
npm run demo -- --offline # no network: replays the recorded run and recomputes every check
npm run demo -- --full    # adds an extension approved by two guardians and challenge_item, about 9 minutes
npm run verify            # read-only: recomputes the setup and every warrant of the demo from chain data
npm run verify -- --reference   # the same for the instance held by three people
npm run guardian-proofs   # each guardian's account signed its GitHub name, and posted it from there
npm test                  # every package, the page and the example, no network
npm run typecheck
npm run doctor            # read-only: Node, testnet RPC, Friendbot, our verifier, and the time to live (TTL) of every contract the demo uses
npm run check-mainnet     # read-only: Remura's mainnet contracts, who controls their auditor key, the adoption plan
npm run report            # writes warrant-report.html, one file that opens offline
npm run archive           # read-only: saves the token's events beyond the RPC's 7-day window (run it daily)
npm run costs             # read-only: recomputes the recorded testnet fees and estimates the mainnet ones
npm run demo:pop          # the quorum proves possession of its key to the registry of our #983 fix, about 6 minutes
npm run example:records   # the same quorum as the key of a sealed register, no token, about 4 minutes
npm run test:site         # the page's tests, and its archive compared with the testnet live
```

On Dec 24, 2026, `npm test` runs 740 tests (772 in the runner's count, with subtests) and `npm run test:repo` runs 68
repository checks; a few skip where they need another system's keystore or Unix file modes (4 on Linux, 9 on Windows).
`cargo test --release` runs 130 contract tests and ignores 7 (the six cost runs in wasm and the vector writer).
Measured times by system: [docs/EVIDENCE.md](EVIDENCE.md), sections 10 and 20; macOS was not tried by hand.

[site/index.html](../site/index.html) opens in a browser with no command. It reads the testnet from your browser and an
archive kept in `site/data/`, and rechecks what `npm run verify` checks.

## How each step works

Each guardian computes its partial `k_i·R_e` from its share and the
transfer's ephemeral point `R_e`, encrypts it to the authority (ElGamal on
Grumpkin) and attaches an 80-byte proof, a Sigma protocol made
non-interactive, that the ciphertext holds `k_i·R_e` for the `k_i` of the
public `K_i`; anyone can check it. Two partials combine, with Lagrange coefficients,
into `k·R_e`, which opens the transfer exactly as the SDK's `auditTransfer`
opens it with the whole key.

**What an opening reveals.** The amount, the sender's balance right after the
transfer with its blinding factor, and the blinding of the transfer
commitment: that is OpenZeppelin's auditor format, and a balance sums up the
sender's whole history. Transfers made before adoption stay readable by the
old key; Warrant cannot change that.

**What the violations deter.** At publication, an item a guardian committed
in its delivery outside the scope (`OutOfScope`) or under another event's
point (`WrongPoint`) becomes a violation on chain and suspends that guardian;
anyone can then have the contract check a delivery proof (`BadProof`). This
deters a guardian from using its official delivery to hand over more than the
warrant names. A partial or a share leaked through a side
channel is undetectable; tracing schemes exist and are not built here ([docs/PRIOR_ART.md](PRIOR_ART.md)).

**Who is blamed in the key ceremony.** A guardian whose share does not verify complains
on chain, and the accused dealer must reveal that share. A dealer whose revealed share does
not match its commitments, or that does not answer within a day, is disqualified and the
other two make the key; a revealed share that matches is used and blames nobody. A key that revealed shares would leave to one guardian is refused, and the epoch restarts (builds from `warrant-dec18` on; `npm run verify` fails on such a key made by an earlier build).

With the registry of our fix for OpenZeppelin #983 (`Bound` mode), the guardians also
prove possession of the key with a two-round threshold Schnorr signature that follows RFC 9591
(FROST), with the registry's challenge in place of RFC 9591's `H2` ([docs/PROTOCOL.md](PROTOCOL.md), section 9), run by `npm run guardian` after the key ceremony.
What is proven and what is not: [docs/PROTOCOL.md](PROTOCOL.md), [docs/THREAT_MODEL.md](THREAT_MODEL.md).

## The recorded run of the current build

The current build, `warrant-dec20` (see [Terms used here](#terms-used-here)), ran end
to end on Dec 20, 2026 in the recorded `npm run demo -- --full`, contract
`CAN5N2NQ2PRRLRYGJHPOQ3RXD4P2FMJVHSRKZFS52NRCCHTXV7RURGKF`, on a token, registry and verifier whose wasm is byte-identical to Remura's mainnet contracts:

| What | Transaction |
|---|---|
| The issuer grants the Warrant contract the registry's `manager` role, its only signature | [d4382bba...](https://stellar.expert/explorer/testnet/tx/d4382bba81bd31c9c5babd8e922db08879798268fb6188fc89a2b4616fbf54c7) |
| Three guardians run the DKG; the third confirmation writes the group key into the unmodified registry | [05e0b422...](https://stellar.expert/explorer/testnet/tx/05e0b422cefe67c9a4665767f139741ac24a798b6f49bbb7e519e5138ee5868c) |
| A real confidential transfer (25 XLM) under the quorum key | [07470316...](https://stellar.expert/explorer/testnet/tx/07470316cf2d37303432795068f1bd716d9cf1d6b60247e6e4670dc02ed36beb) |
| The warrant for it; two guardians deliver; the authority's opening equals the sender's wallet and `C_transfer` | open [6a41a474...](https://stellar.expert/explorer/testnet/tx/6a41a474aebfb068e75665aee1c073489cbf7e21ba6f1c72bedfa9586236bde7), deliver [359546f2...](https://stellar.expert/explorer/testnet/tx/359546f2905d2b2f26f26f42a6d3edc7d002e3d8a8ec059daf7ce7b75ed94173), [b58bac56...](https://stellar.expert/explorer/testnet/tx/b58bac5637f211b79990cd4974158871ddac37057fd5c1882abffcf9ae60c5f4) |
| The authority asks to move the notice date under a new order; two guardians vote `extend`, and the second vote applies it | request [8991a9e1...](https://stellar.expert/explorer/testnet/tx/8991a9e1d009b54e6761fae7064b768ba6295e2640c022b6795a88a76e23025c), votes [61760520...](https://stellar.expert/explorer/testnet/tx/61760520446fe8810096497bc22e0ac089bcd3b092ff3e84093a09eee6c40934), [bd5e9948...](https://stellar.expert/explorer/testnet/tx/bd5e994850900780229c7c72c27ed3af9e0fbe75f1a18447b215b0d5df77862d) |
| Nobody publishes at the new date: `LATE` recorded by anyone while the scope is still sealed | [eb32427e...](https://stellar.expert/explorer/testnet/tx/eb32427ed961d93f71c046758bafb53157310b554118bdfe9ee90e1e21534298) |
| Scope revealed; guardian 2's extra item becomes a `WrongPoint` violation and suspends it | reveal [d67874d7...](https://stellar.expert/explorer/testnet/tx/d67874d76c62cf64d61d0c691526b5233467f2a6e515075e615de1735eccbdda), publish [c1c6a893...](https://stellar.expert/explorer/testnet/tx/c1c6a8935654c87292359763955d74b734d0758b298168cfe97a9b638d41c911) |
| The contract checks a published delivery proof (`challenge_item`): valid, 250.6M of the 400M instruction limit | [637211be...](https://stellar.expert/explorer/testnet/tx/637211be18453716779c5b148c67ddcccbc470c2a96723b65d14d141b30f2457) |

The key ceremony, the two warrants and the guardian swap of the reference instance ran between three people
([Guardians](../README.md#guardians)); in every other run the three guardians were three accounts on one machine, which shows the
protocol, not separate operators. The proof of possession, complaints and timeouts in the key ceremony, `OutOfScope`,
`BadProof` and every earlier run, oldest first: [docs/EVIDENCE.md](EVIDENCE.md).

**Not in this version:** sunset dates; the
drand time lock for them was cut, and new instances refuse a sunset.

## The guardian command

Set up once (Node 22.12 or newer and git):

```
cd ~
git clone https://github.com/otavioturatti/warrant.git
cd warrant
npm ci
npm run guardian -- init --label "<your name or nickname>"
```

`npm run guardian -- init` also works without `--label`. It creates a testnet
account through Friendbot and an X25519 key, keeps them in `~/.warrant`
encrypted by your system's keystore (Windows DPAPI, the macOS keychain, the
Linux Secret Service, or a passphrase where none answers), and prints your
public guardian card. Details and `backup`: [packages/guardian](../packages/guardian/README.md).

Every later step, when asked:

```
cd ~/warrant
git pull
npm ci
npm run guardian
```

`npm run guardian` with no arguments shows what is pending and does your part
(on an instance for the #983 registry, that includes the proof of possession).
The same steps, one at a time:

```
npm run guardian -- status                  # the instance, the three guardians, the current stage
npm run guardian -- next --wait 15m         # DKG rounds, then the next step that is due
npm run guardian -- review <warrantId>      # who asked, the legal basis sealed to you, how many transfers, dates, checks
npm run guardian -- approve <warrantId>     # shows the review, asks, then votes and delivers your encrypted partial
npm run guardian -- reject <warrantId>
npm run guardian -- next                    # at the notice date: publish what you delivered
npm run guardian -- --help
```

If the authority asks to move a notice date, `npm run guardian` shows the
request, with the new order (sealed to you) checked against its hash on chain, and asks
"Approve this extension? (y/n)". One step at a time: `npm run guardian -- review <warrantId>`,
then `npm run guardian -- extend <warrantId>`. `approve`, `extend` and `reshare <id>` ask before writing anything;
without a terminal they act only with `--confirm <code>`, the code their screen and `review` (`status` for `reshare`) show, and only on the screen this computer showed it with.

On Windows, if PowerShell refuses to run `npm`, use `npm.cmd` instead of `npm`
in every command; [packages/guardian](../packages/guardian/README.md) explains
what PowerShell does to `--`. Testnet only: nothing asks for money or a wallet.

## Terms used here

- **Remi and Remura.** Remi FZC LLC is the company; Remura is its confidential
  USDC product, whose pilot runs OpenZeppelin's Confidential Tokens on Stellar
  mainnet. Warrant has no relationship with either; it reads their contracts.
- **Guardian card.** The public part of a guardian: its testnet `G...` address
  and X25519 public key, printed by `npm run guardian -- init`.
- **Notice date.** When an approved warrant's scope, deliveries and court order texts become public; a warrant never approved keeps its order text sealed.
- **`LATE`.** What anyone can record when an approved warrant's scope is still unrevealed at its
  notice date plus a grace period. It names the guardians whose deliveries are unpublished and the approvers that never delivered,
  not the authority, which also holds the scope; the flag stays on record after the scope is revealed, and `npm run verify` reports it.
- **`V080` mode and `Bound` mode.** In `V080` mode the contract is a `manager`
  of OpenZeppelin's unmodified v0.8.0 registry and writes the key with
  `rotate_key`. In `Bound` mode the registry of our #983 fix binds the auditor
  id to the contract, which writes the key only with a proof of possession.
- **Pinned build.** Each Warrant build we deployed, in [deployments/warrant-wasm.json](../deployments/warrant-wasm.json)
  with its wasm SHA-256 and commit; `npm run verify` passes only `warrant-dec20` (the
  current one), warns on older instance builds, fails the gate skeleton and cost bench; a warning names the fixes that build lacks, and CI rebuilds and compares each.
- **Gate runs.** The first testnet runs, on Dec 15, 2026, by the `gate:*`
  scripts in [examples/gate](../examples/gate/README.md).

## Limits, stated plainly

1. **Testnet only**, with a fictional authority; the legal profiles are
   illustrative, not legal advice. Recorded runs used three accounts on one machine, except the key ceremonies, the warrants and the guardian swap of the reference instance.
2. **An opening reveals more than the amount** (the sender's balance after the
   transfer and its blinding), and transfers made before adoption stay
   readable by the old key.
3. **In this scheme a side channel is undetectable**, and two colluding guardians can open
   anything. Violations see only what a guardian commits in its delivery; tracing is future work.
4. **A share is as safe as the guardian's account.** `share.json` and
   `identity.json` are encrypted at rest by default, the data key held by
   Windows DPAPI, the macOS keychain, the Linux Secret Service or a
   passphrase: not against malware running as the guardian's own account.
   The keychain has a real test in the CI matrix; nobody ran it on a Mac by hand.
5. **A guardian that delivers less than the scope brings no violation**: the contract checks each item it
   receives, not that every transfer is there. `npm run verify` warns of it, and the authority's command opens the others and names the one that stays closed.
6. **Delivery proofs are checked on chain only when challenged**, after
   publication; at delivery the scope is still sealed. The authority checks
   them off chain on receipt.
7. **A silent DKG guardian costs a day per stalled step** before `dkg_timeout` (it ran on testnet on Dec 17, 2026, and on the current build on Dec 22). Any two guardians can replace the third, keeping the key; that cannot take the old share away: a guardian that left, with another old share, still opens everything under the key, past and future; from generation 2 on, a share also comes back from the chain with the `identity.json` of its guardian, so a refresh that should outlive a stolen `identity.json` moves the guardians to new identities; a stalled redistribution blames nobody; a lost share and the admin's renunciation: [docs/KEY_LIFECYCLE.md](KEY_LIFECYCLE.md).
8. **No clawback, D-auditor or continuous monitoring** under a Warrant key:
   those circuits need one prover with the whole key (use mixed mode, whose choice of accounts needs a hook in the token). Only
   `Transfer` events are opened.
9. **With the v0.8.0 registry, its admin can re-grant `manager`** unless it
   renounces. Our #983 registry prevents it, but it is our proposal ([offered on the issue](https://github.com/OpenZeppelin/stellar-contracts/issues/983#issuecomment-7744959826)
   on Dec 15, 2026; draft pull request [#1066](https://github.com/OpenZeppelin/stellar-contracts/pull/1066) since Dec 22, 2026, not reviewed yet: a maintainer answered that the review waits for the holidays; [upstream/openzeppelin-983](../upstream/openzeppelin-983/README.md)).
10. **The OpenZeppelin stack.** Its diff audit of v0.8.0 covers, per Remura's
   reading, only part of the confidential code; proofs use the non-ZK
   UltraHonk flavour (stellar-contracts#996); the SDK needs `@stellar/stellar-sdk` 14.6.1.
11. **The testnet RPC keeps events for about 7 days**: the issuer runs
    `npm run archive` daily, and a missed day older than a week is a gap.
12. **Publication depends on one honest guardian or the authority**; there is
    no time lock, and `LATE` makes silence visible.
13. **Fees are mostly rent** ([docs/COSTS.md](COSTS.md)), whose rates move
    with each network. A warrant of one transfer cost 4.12 to 7.80 XLM
    on the testnet, an estimated 1.85 to 1.98 XLM on the mainnet; keeping the
    wasm alive 30 more days, shared by every instance of the build, would cost 213.21 XLM
    on the testnet and about 27.6 XLM on the mainnet.
    The guardians' fees are far larger ([docs/MARKET.md](MARKET.md)).
14. **No external review.** The internal adversarial reviews of Dec 16, Dec 18
    and Dec 20, not an audit, with what each fixed and what stays a stated
    limit, are in [docs/INTERNAL_REVIEW.md](INTERNAL_REVIEW.md); [test-vectors/INSECURE](../test-vectors/INSECURE/README.md)
    publishes test secrets on purpose.

## Repository

```
contracts/warrant/         the Soroban contract (interface: INTERFACE.md; testnet evidence: evidence/)
contracts/warrant-diff/    the contract's Grumpkin arithmetic tested against arkworks (and grumpkin-bench/, a cost bench)
packages/core/             DKG, proofs, threshold combination, encrypted delivery, sealed boxes, opening
packages/chain/            client of the Warrant contract, transactions, host allowlist, in-memory contract
packages/guardian/         npm run guardian, the command each guardian runs on their own computer
packages/cli/              npm run authority and npm run operator
packages/tools/            npm run demo, verify, doctor, check-mainnet, report, archive and costs
examples/gate/, gate/      the gate runs of Dec 15, with their logs and deployment records; examples/pop/: npm run demo:pop
examples/sealed-records/   npm run example:records: a sealed register opened one record per warrant
site/, scripts/            the transparency page and its testnet archive; the build check, npm run prior-work-check and prior-work-prize
upstream/openzeppelin-983/ our patches for OpenZeppelin issue #983; wasm/oz-983/ the registry built from them
vendor/confidential-sdk/   brozorec/stellar-confidential-token-sdk at aad1706, MIT, not audited (VENDORED.md)
wasm/                      the wasm of Remura's mainnet contracts, with SHA256SUMS; wasm/warrant/ the pinned build
deployments/               every Warrant build we deployed, pinned to its commit
fixtures/, reference/      a recorded demo run and archives; the reference instance
docs/                      REFERENCE, PROTOCOL, THREAT_MODEL, MARKET, PRIOR_ART, ADOPTION, ISSUERS, KEY_LIFECYCLE, COSTS, EVIDENCE, INTERNAL_REVIEW, report/, sep/
```

**Reproducible builds and CI** ([.github/workflows/ci.yml](../.github/workflows/ci.yml)):
every pinned wasm rebuilt from its commit and compared with the deployed hash;
`cargo fmt`, `clippy` and `cargo test`; the Node tests and repository checks
(with the page, the example and the proposal); 85% line coverage on
`packages/core`; the offline replay of the recorded demo. The testnet runs
(`npm run test:e2e`) need Friendbot and run by hand.
