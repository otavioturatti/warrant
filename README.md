# Warrant

Warrant splits the auditor key of a confidential token on Stellar among three guardians, so that two of them, answering a warrant, open only the transfers it names.

**In one minute.**

- **The problem.** OpenZeppelin's Confidential Tokens for Stellar hide transfer amounts from the public, and encrypt every one of them to a single auditor key. Their [specification](https://github.com/OpenZeppelin/stellar-contracts/blob/a3725b841f2209cb686e7597258b71e852c928f1/packages/confidential/docs/selective-disclosure/README.md) says: "The auditor key cannot decrypt one transfer without being able to decrypt all of them."
- **An example** (illustrative). A fund's shares trade on Stellar as a confidential token, and a court asks for the amount of one transfer. Today the issuer can hand over that one amount, but with a key that reads every holder's every transfer, whenever it likes. With Warrant nobody holds that power alone: the authority files a warrant naming the transfer, a law firm and an audit firm check the order and approve, and that transfer opens (its amount, and the sender's balance right after it). The others stay closed, and the request, the votes and the deliveries stay on the ledger.
- **What the issuer gives up.** Reading those accounts at will, and seizing funds from them: OpenZeppelin's clawback needs the whole key. Freezing still works. Today that rules out a US payment stablecoin ([For a regulated issuer](#for-a-regulated-issuer)).
- **What it cannot prevent.** Two guardians who collude can open everything. The key is designed never to be assembled, but nobody can prove from outside that it never was.

**Try it.** Node 22.12 or newer, npm and git; no secret, no wallet.

```
git clone https://github.com/otavioturatti/warrant.git && cd warrant
npm ci                    # installs the dependencies
npm run judge             # no network: replays and rechecks the recorded testnet run, and prints what each check proves
npm run demo              # the whole story live on testnet, with fresh accounts
```

`npm run judge` takes about a minute, `npm run demo` 6 to 7. Nothing to install: [the video](https://youtu.be/2mzx0N8ev48) (2 min 37 s) or [the live page](https://otavioturatti.github.io/warrant/), where you [open one transfer yourself](https://otavioturatti.github.io/warrant/#try) as the court and two guardians (real cryptography in your browser, no chain). It also shows the reference instance, held by three people, and every recorded testnet warrant, each step linked to stellar.expert.

Built for Stellar Hacks: Full Orbit (December 2026). Testnet only.

## Who it is for

**The issuer of a tokenized real-world asset whose holders are served by regulated intermediaries.** The intermediary (a bank, an exchange, a custodian) builds each customer's transfer, so it already knows the amount and monitors it. The issuer needs an amount only when a court, a supervisor or an auditor asks. It gets a key nobody can use alone, and a public record that shows its holders so. The issuer must also not want, or not be allowed, to see every balance: one that must should use OpenZeppelin's permissioned profile instead ([docs/MARKET.md](docs/MARKET.md#where-openzeppelin-points-the-other-way)).

- **What adoption takes:** one role grant on the auditor registry, no change to the token's contracts, and three guardians under contract. Replacing the key of the current auditor id covers every account under it. A second id covers only the accounts that register under it: an account cannot change id later, and a rule on who may pick which id needs a hook in the token that Warrant does not ship.
- **What it costs:** mostly the guardians. By the ranges we propose, US$18,000 to 72,000 a year to keep three seats ready, plus US$600 to 3,000 per warrant (three reviews); the network adds an estimated 1.85 to 1.98 XLM per warrant on mainnet ([the full sum, and the comparison with MPC custody](docs/MARKET.md#what-a-year-costs)).
- **Who the guardians are:** a law firm, an audit firm, a university lab or a digital-rights group; people outside the issuer's team ([proposed terms](docs/GUARDIAN-TERMS.md), signed by nobody yet).

**No issuer has adopted it.** The one operator we found on mainnet is Remi, with Remura's confidential USDC pilot. Leonardo Grilo, owner of the Brazilian information security consultancy [GCSI](https://www.gcsi.com.br), told us he would split the key's custody, and that compliance "looks by sampling" (translated from Portuguese, cited with his permission; [in full](docs/MARKET.md#what-a-practitioner-told-us)).

## Why now

- **The need is stated by those who build the standard.** SDF's meeting notes summarize Alex Voto's view, SDF's senior product manager of privacy ([Aug 6, 2026](https://developers.stellar.org/meetings/2026/08/06)): the auditor key "should sit unused inside an MPC or TEE custody setup (think Utila or Fireblocks, not a Freighter wallet) and only answer scoped requests when a regulator compels one". Custody protects the key from theft; whoever controls it can still have it read everything. Warrant makes the scope part of the opening.
- **The first deployment is moving the same way.** In Remura's pilot, the only public mainnet deployment we found of these contracts, Remura holds the auditor secret. Its [SCF #44 submission](https://communityfund.stellar.org/submissions/recCJsvZpqeNpRztT) lists among its completion criteria "Selective disclosure decrypts a chosen transfer for an authorized auditor while all other transfers remain hidden", and on Dec 13, 2026 its admin account moved to 2-of-3 signing. The pilot already cannot seize balances; what it would give up is reading at will ([gains and losses](docs/MARKET.md#what-remuras-pilot-would-gain-and-give-up)).
- **Earlier is cheaper.** Transfers made before adoption stay readable by the old key. The market is small today: that pilot had two confidential transfers, on Dec 11, 2026.

Sources, figures and what counts against us: [docs/MARKET.md](docs/MARKET.md); `npm run market-reads` reads the mainnet figures again.

## What is new

What is new in Warrant is the deployment, not the cryptography. Threshold decryption, distributed key generation and warrants with a public record are known, each cited in [docs/PRIOR_ART.md](docs/PRIOR_ART.md). What we did not find elsewhere on Stellar (searched December 2026) is their combination on a token format already live:

- **A quorum as the auditor key of OpenZeppelin's Confidential Tokens**, with openings identical to the SDK's `auditTransfer`, adopted without changing the token, and with no network or chain of its own.
- **One warrant, one scope.** A guardian that slips another transfer into its official delivery is recorded as a violation on chain and suspended once that delivery is published.
- **Guardians replaced, same key.** Two guardians approve, the shares are dealt again, and the contract checks every step. On the reference instance the author's own seat passed to someone outside the project, who then helped open a transfer made before joining, the one warrant 1 had opened ([Guardians](#guardians)).
- **Reusable.** A draft [Stellar Ecosystem Proposal](docs/sep/sep-draft-quorum-auditor-key.md) specifies it, and [examples/sealed-records](examples/sealed-records/README.md) runs the same contract as the key of a sealed register of aid beneficiaries (all fictitious).

## How to run

Requirements: Node 22.12 or newer, npm and git. No Rust, no Docker, no secret.

```
npm run judge -- --live   # the judge's path plus read-only checks of the testnet and of Remura's mainnet contracts
npm run demo              # the whole story on testnet with fresh accounts, 6 to 7 minutes, resumable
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
Measured times by system: [docs/EVIDENCE.md](docs/EVIDENCE.md), sections 10 and 20; macOS was not tried by hand.

[site/index.html](site/index.html) opens in a browser with no command. It reads the testnet from your browser and an
archive kept in `site/data/`, and rechecks what `npm run verify` checks.

## How it works

```mermaid
sequenceDiagram
    participant G as Guardians 1, 2, 3
    participant W as Warrant contract
    participant R as OpenZeppelin registry and token
    participant A as Authority
    participant X as Anyone
    Note over G,W: Key ceremony (DKG), once
    G->>W: post_dkg: commitments, proof of knowledge
    G->>W: post_dkg_shares: each share sealed to its guardian
    G->>W: confirm_dkg: shares checked against the commitments
    W->>R: third confirmation: rotate_key writes the group key K
    Note over R: every transfer is encrypted to K, as before
    Note over A,W: One warrant
    A->>W: propose_authority, endorsed by two guardians
    A->>W: open_warrant: scope_hash, legal basis commitment, notice date
    G->>W: approve (two of three)
    G->>W: deliver: bundle_hash and a box only the authority opens
    A->>A: two partials k_i·R_e open the named transfer
    Note over W,X: At the notice date
    A->>W: reveal_scope: checked against scope_hash
    G->>W: publish_delivery: checked against bundle_hash, violations recorded
    X->>W: challenge_item checks one delivery proof, flag_late records LATE
```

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
channel is undetectable; tracing schemes exist and are not built here ([docs/PRIOR_ART.md](docs/PRIOR_ART.md)).

**Who is blamed in the key ceremony.** A guardian whose share does not verify complains
on chain, and the accused dealer must reveal that share. A dealer whose revealed share does
not match its commitments, or that does not answer within a day, is disqualified and the
other two make the key; a revealed share that matches is used and blames nobody. A key that revealed shares would leave to one guardian is refused, and the epoch restarts (builds from `warrant-dec18` on; `npm run verify` fails on such a key made by an earlier build).

With the registry of our fix for OpenZeppelin #983 (`Bound` mode), the guardians also
prove possession of the key with a two-round threshold Schnorr signature that follows RFC 9591
(FROST), with the registry's challenge in place of RFC 9591's `H2` ([docs/PROTOCOL.md](docs/PROTOCOL.md), section 9), run by `npm run guardian` after the key ceremony.
What is proven and what is not: [docs/PROTOCOL.md](docs/PROTOCOL.md), [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md).

## What runs on testnet today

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
([Guardians](#guardians)); in every other run the three guardians were three accounts on one machine, which shows the
protocol, not separate operators. The proof of possession, complaints and timeouts in the key ceremony, `OutOfScope`,
`BadProof` and every earlier run, oldest first: [docs/EVIDENCE.md](docs/EVIDENCE.md).

**Not in this version:** sunset dates; the
drand time lock for them was cut, and new instances refuse a sunset.

## Claims and how to check each one

| Claim | How to check it alone | Status |
|---|---|---|
| The token, registry and verifier are byte-identical to the wasm of Remura's mainnet pilot, which Remura identifies as OpenZeppelin v0.8.0 | `npm run check-mainnet` prints the wasm hashes on both networks. Nothing here rebuilds them from OpenZeppelin's source | Works (the v0.8.0 label is Remura's) |
| A threshold opening returns exactly what the SDK's `auditTransfer` returns | `npm test`: `threshold_equals_sdk` and three differential tests on real testnet transfers made by the SDK (`brozorec/stellar-confidential-token-sdk`, a personal repository marked not audited) | Works |
| The registry key is the DKG's output, every commitment with a proof of knowledge checked on chain | `npm run verify -- --setup` recomputes the proofs, `K`, each `K_i` and the registry key | Works |
| One opening covers one event; one share opens nothing | Tests `opening_is_per_event`, `single_share_fails` | Works |
| Deliveries are correct without revealing the share | `verifyDelivery`, vectors shared with the Rust code; `npm run verify -- --warrant <id>` | Works |
| Deviations in a published delivery become on-chain violations; a delivery nobody can publish brings none | `WrongPoint` above; `OutOfScope` and `BadProof` in [docs/EVIDENCE.md](docs/EVIDENCE.md); `npm run demo -- --rogue label`; contract tests | Works |
| A trail left unrevealed past its notice date shows on chain as `LATE`; notice moves only by a new order two guardians approve | Transactions above; `npm run demo -- --full` | Works |
| Until the notice date a court order's text is sealed to each guardian, and only a salted commitment is public | `npm run verify` shows it sealed, then checks the published text and salt against the commitment; `orders.test.ts`, `sealed-order.test.ts`; the guide cycle on testnet ([docs/EVIDENCE.md](docs/EVIDENCE.md)) | Works; a guardian can still warn the target ([docs/THREAT_MODEL.md](docs/THREAT_MODEL.md)) |
| Some accounts keep a standing compliance key while others sit behind warrants, in one token | `npm run demo` (Carol under the compliance desk); `testnet-mixed` test | Works |
| The quorum passes the proof of possession of our #983 fix without assembling the key | `npm run demo:pop`; three `npm run guardian` processes on testnet ([docs/EVIDENCE.md](docs/EVIDENCE.md)); `src/test/pop.rs`, `src/test/rfc9591.rs`, `packages/core/test/pop.test.ts`, `packages/guardian/test/pop.test.ts`, vectors `pop-v2.json`, `pop-v1.json` and RFC 9591's own (`rfc9591-e5.json`) | Works |
| A signer that goes silent in the proof of possession is blamed, and the other two finish | `pop_restart` on testnet ([docs/EVIDENCE.md](docs/EVIDENCE.md)); `src/test/review.rs`, `packages/guardian/test/pop.test.ts` | Works |
| A bad or silent DKG dealer is disqualified; the other two make the key | `src/test/dkg.rs`, `src/test/review.rs`, `complaint.test.ts`, `dkg-timeout.test.ts`, `dkg-deadlines.test.ts`; `npm run dkg-failures` on testnet ([docs/EVIDENCE.md](docs/EVIDENCE.md)) | Works (on testnet: a complaint answered and decided, on the current build too, and both one-day deadlines called on Dec 17 and, on the current build, on Dec 22) |
| The contract's Grumpkin arithmetic agrees with a reference library | `cargo test --release` in `contracts/warrant-diff` (against `ark-grumpkin`) | Works |
| Nobody ever held the whole key | **Not provable from outside.** The protocol never needs it, but nothing public can show that it was never assembled | Stated, not proven |

## For a regulated issuer

**Mixed mode.** One token can have several auditor ids. Accounts a regulated intermediary serves go under the Warrant key; self-custodied accounts, which nobody else monitors, stay under the issuer's own key, with continuous monitoring and clawback. Each side of a transfer is encrypted to that side's auditor. So when both sides are under Warrant the issuer reads no amount without a warrant; when one side is under its own key, it still reads that transfer. Who sent, who received and when is always public.

- **Freeze yes, seize no.** Freezing is a token role that needs no auditor key. Seizing from one account needs a proof made with the whole key.
- **US payment stablecoins: not today.** The GENIUS Act, in effect no later than Jan 18, 2027, asks for the capability to comply with orders to "seize, freeze, burn, or prevent the transfer" ([Sec. 2(16) and 4(a)(6)(B)](https://www.govinfo.gov/content/pkg/PLAW-119publ27/pdf/PLAW-119publ27.pdf#page=3)); a foreign issuer offered in the US needs it too. Clawback under a warrant is future work, not designed yet. Elsewhere, the FATF points stablecoin issuers the same way ([docs/MARKET.md](docs/MARKET.md)), which is why the first fit is a tokenized real-world asset.
- **Orders name an account and a period.** A warrant names up to 8 transfers, so such an order becomes one warrant per 8 of the account's transfers; no command splits it yet.
- **A guardian checks the order; it does not overrule the judge.** Options, seats and duties: [docs/ISSUERS.md](docs/ISSUERS.md).

**Tipping off.** The scope and the court order's text stay sealed until the **notice date**, which the authority can move under a new order two guardians approve. A guardian must read the order, so a dishonest one can still warn the target ([docs/THREAT_MODEL.md](docs/THREAT_MODEL.md)). A regime that forbids ever telling the customer needs an instance without a public trail (`public_trail: false`). More in [docs/ADOPTION.md](docs/ADOPTION.md).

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
- **Pinned build.** Each Warrant build we deployed, in [deployments/warrant-wasm.json](deployments/warrant-wasm.json)
  with its wasm SHA-256 and commit; `npm run verify` passes only `warrant-dec20` (the
  current one), warns on older instance builds, fails the gate skeleton and cost bench; a warning names the fixes that build lacks, and CI rebuilds and compares each.
- **Gate runs.** The first testnet runs, on Dec 15, 2026, by the `gate:*`
  scripts in [examples/gate](examples/gate/README.md).

## Guardians

Warrant is only as good as the independence of its guardians. The [reference instance](reference/testnet.json) is held by three different people, each running `npm run guardian` on
their own computer with their own testnet account: Sec.Esp, a person from outside the project whom the author invited, and kristen and Arthur, two friends of the author.
The three wrote no code for Warrant and are not team members; this is a solo entry. Each signed a text naming their GitHub account and posted it from there ([issue 1](https://github.com/otavioturatti/warrant/issues/1), checked by `npm run guardian-proofs`). That does not prove separate computers, nor that they do not know each other.

| What it did | When | Transaction |
|---|---|---|
| Key ceremony between the author, kristen and Arthur, no complaint | Dec 22, 2026 | [7031d319...](https://stellar.expert/explorer/testnet/tx/7031d3198cb586676cc36e4bf53b6baf53069c75b52c11d38a87b50b7d4001f9) |
| Warrant 1: two guardians opened one transfer of 42.5 XLM; the amount matched | Dec 23 | [docs/EVIDENCE.md](docs/EVIDENCE.md), section 19 |
| The author left the seat to Sec.Esp; same key, nothing sent by the author | Dec 23 | [7a90aa37...](https://stellar.expert/explorer/testnet/tx/7a90aa3757e737237b8bd6d8512a67aa14dee829658e0b61629e7dbb2d6330c1) |
| Warrant 2 ([filed](https://stellar.expert/explorer/testnet/tx/123e012448048c47b18b85d595fd8f3bb747265e531a97b4265c157d4dd1877f)): Sec.Esp and one other opened the same transfer again, made before the swap | Dec 23 | [6bd1df2c...](https://stellar.expert/explorer/testnet/tx/6bd1df2cfc438ae1ecb41b4d2e966edd02370b83f86c8549c339de3b78368b77), Sec.Esp's delivery |

`npm run verify -- --reference` checks 49 facts on it, all ok on Dec 24. The guardian command erases a departed guardian's old share, but nobody outside can check that it did ([docs/THREAT_MODEL.md](docs/THREAT_MODEL.md)).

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
public guardian card. Details and `backup`: [packages/guardian](packages/guardian/README.md).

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
in every command; [packages/guardian](packages/guardian/README.md) explains
what PowerShell does to `--`. Testnet only: nothing asks for money or a wallet.

## Prior art

The closest relatives, all read in December 2026; the full table, with sources and differences, is in [docs/PRIOR_ART.md](docs/PRIOR_ART.md).

- **Concordium's privacy guardians** have the same social design (law firms, 2 of 3, a court order), to reveal who holds an account. Warrant opens the amounts of named transfers and leaves the trail on chain.
- **ARLEAS** (Eurocrypt 2021) is where warrants with a public record come from.
- **Silent Protocol** documents the same mechanism on Ethereum, in its own encryption, for a target's whole account.
- **CipherProtocol** already runs the same cryptographic core on Stellar, for an encrypted order book.
- **MPC custody** (Fireblocks, Utila) guards a key that signs; we found no decryption of this auditor format there.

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
5. **Delivery proofs are checked on chain only when challenged**, after
   publication; at delivery the scope is still sealed. The authority checks
   them off chain on receipt.
6. **A silent DKG guardian costs a day per stalled step** before `dkg_timeout` (it ran on testnet on Dec 17, 2026, and on the current build on Dec 22). Any two guardians can replace the third, keeping the key; that cannot take the old share away: a guardian that left, with another old share, still opens everything under the key, past and future; from generation 2 on, a share also comes back from the chain with the `identity.json` of its guardian, so a refresh that should outlive a stolen `identity.json` moves the guardians to new identities; a stalled redistribution blames nobody; a lost share and the admin's renunciation: [docs/KEY_LIFECYCLE.md](docs/KEY_LIFECYCLE.md).
7. **No clawback, D-auditor or continuous monitoring** under a Warrant key:
   those circuits need one prover with the whole key (use mixed mode, whose choice of accounts needs a hook in the token). Only
   `Transfer` events are opened.
8. **With the v0.8.0 registry, its admin can re-grant `manager`** unless it
   renounces. Our #983 registry prevents it, but it is our proposal ([offered on the issue](https://github.com/OpenZeppelin/stellar-contracts/issues/983#issuecomment-7744959826)
   on Dec 15, 2026; draft pull request [#1066](https://github.com/OpenZeppelin/stellar-contracts/pull/1066) since Dec 22, 2026, not reviewed yet: a maintainer answered that the review waits for the holidays; [upstream/openzeppelin-983](upstream/openzeppelin-983/README.md)).
9. **The OpenZeppelin stack.** Its diff audit of v0.8.0 covers, per Remura's
   reading, only part of the confidential code; proofs use the non-ZK
   UltraHonk flavour (stellar-contracts#996); the SDK needs `@stellar/stellar-sdk` 14.6.1.
10. **The testnet RPC keeps events for about 7 days**: the issuer runs
    `npm run archive` daily, and a missed day older than a week is a gap.
11. **Publication depends on one honest guardian or the authority**; there is
    no time lock, and `LATE` makes silence visible.
12. **Fees are mostly rent** ([docs/COSTS.md](docs/COSTS.md)), whose rates move
    with each network. A warrant of one transfer cost 4.12 to 7.80 XLM
    on the testnet, an estimated 1.85 to 1.98 XLM on the mainnet; keeping the
    wasm alive 30 more days, shared by every instance of the build, would cost 213.21 XLM
    on the testnet and about 27.6 XLM on the mainnet.
    The guardians' fees are far larger ([docs/MARKET.md](docs/MARKET.md)).
13. **No external review.** The internal adversarial reviews of Dec 16, Dec 18
    and Dec 20, not an audit, with what each fixed and what stays a stated
    limit, are in [docs/INTERNAL_REVIEW.md](docs/INTERNAL_REVIEW.md); [test-vectors/INSECURE](test-vectors/INSECURE/README.md)
    publishes test secrets on purpose.

## Prior work and pre-existing code

All code and documentation here was written from Dec 15, 2026, inside the
event's build period (first commit: 2026-12-15 17:27 UTC). The work started locally on Dec 15 and the first four commits were made together, in one batch; the repository on GitHub was created on Dec 17. Not ours: the
confidential-token SDK, vendored unmodified from `brozorec/stellar-confidential-token-sdk`
at `aad1706` (MIT); the OpenZeppelin v0.8.0 wasm, read from Remura's mainnet
contracts and pinned by hash; OpenZeppelin's auditor registry source, which our #983 patches change (`upstream/openzeppelin-983`, built into `wasm/oz-983`); RFC 9591's test vectors; the lockfiles' packages ([REUSE.md](REUSE.md)).

AI assistance: the project was built with the help of an AI coding assistant (Claude), directed and reviewed by the author; every claim in this README is tied to a test, a command or a testnet transaction a reader can check.

[Mandacaru](https://github.com/otavioturatti/mandacaru/tree/0bb5e4031e8e06ebc8bd5c65eab7b78a3d9479ba),
public, last commit Dec 12, 2026, is the author's earlier project (emergency aid
on Stellar paid with a Groth16 proof of eligibility). It won the Zero-Knowledge &
Privacy track of the Latam Caatinga Bounties: GrantFox's escrow for the track on mainnet ([contract](https://stellar.expert/explorer/public/contract/CC7XCUXD2NHDEAFMQ3NPC5346G25HF6RVR2DZHLB6CUFL33XMQAK23XF); its title is the track's name, its description the track's id on GrantFox)
[released its 350 USDC milestone](https://stellar.expert/explorer/public/tx/5e65ff24fa5a57e217a99ec38c83a2f359821ada3cf3eef057a4e93c9b52075b) on Dec 14, 2026 to the author's wallet `GAXU7BFY5HDIBEBUS2E5C3ZXJYMJMOISVDCMGLXTCHK5QZEHMTRWCRW4` (348.95 USDC after a 1.05 USDC fee);
`npm run prior-work-prize` reads the escrow and the transaction again and compares them with [the recorded read](contracts/warrant/evidence/prior-work-prize.json).
It solves another problem; no code from it is reused, and [examples/sealed-records](examples/sealed-records/README.md) uses it only as a scenario.
`npm run prior-work-check` clones it at that commit and lists every block of 6 consecutive lines the two repositories share: only the MIT license text and the release profile of Stellar's Soroban contract template.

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
docs/                      PROTOCOL, THREAT_MODEL, MARKET, PRIOR_ART, ADOPTION, ISSUERS, KEY_LIFECYCLE, COSTS, EVIDENCE, INTERNAL_REVIEW, report/, sep/
```

**Reproducible builds and CI** ([.github/workflows/ci.yml](.github/workflows/ci.yml)):
every pinned wasm rebuilt from its commit and compared with the deployed hash;
`cargo fmt`, `clippy` and `cargo test`; the Node tests and repository checks
(with the page, the example and the proposal); 85% line coverage on
`packages/core`; the offline replay of the recorded demo. The testnet runs
(`npm run test:e2e`) need Friendbot and run by hand.

## License, reuse, security

- Warrant is MIT: [LICENSE](LICENSE).
- What is reused and from where: [REUSE.md](REUSE.md).
- How to report a vulnerability: [SECURITY.md](SECURITY.md).
