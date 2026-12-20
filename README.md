# Warrant

**The problem.** OpenZeppelin's Confidential Tokens on Stellar encrypt every transfer to one auditor key, and OpenZeppelin's own [specification](https://github.com/OpenZeppelin/stellar-contracts/blob/a3725b841f2209cb686e7597258b71e852c928f1/packages/confidential/docs/selective-disclosure/README.md) says: "The auditor key cannot decrypt one transfer without being able to decrypt all of them."

**The answer.** Warrant holds that auditor key in a 2-of-3 guardian quorum that opens only the transfers a warrant names, and leaves the trail on the token's own ledger. It takes one role grant and changes no contract: on testnet it ran on a token, registry and verifier byte-identical to Remura's mainnet pilot, and the key of its reference instance was made by three people, each on their own computer ([Guardians](#guardians)).

**A judge's 15 minutes.**

1. This screen, [What is new](#what-is-new) and [Prior art](#prior-art): 3 minutes.
2. Open [site/index.html](site/index.html) in a browser, no command: the reference instance and the recorded testnet runs, every warrant and each step linked to stellar.expert: 3 minutes.
3. Clone, `npm ci`, then `npm run demo -- --offline --fast` (the recorded run replayed, every check recomputed, a few seconds) or `npm run demo` (live on testnet, about 5 minutes, then `npm run verify`): 7 minutes. Details in [How to run](#how-to-run).
4. [Claims and how to check each one](#claims-and-how-to-check-each-one) and [Limits, stated plainly](#limits-stated-plainly): 2 minutes.

The key is designed never to be assembled: each guardian computes its part of an opening from its own share, and two parts combine into the one point that opens one transfer. That nobody assembled the key cannot be proven from outside, and two guardians who collude can always assemble it.

Built for Stellar Hacks: Full Orbit (December 2026). Testnet only. The README describes what runs today, on the current build `warrant-dec20`; unfinished parts are marked **Under construction**, and every testnet run, oldest first, is in [docs/EVIDENCE.md](docs/EVIDENCE.md).

## Who it is for

- **A regulated issuer of a confidential stablecoin** on Stellar, such as
  Remura's confidential USDC pilot, that must answer court orders and
  anti-money-laundering requests without a key that reads every customer's
  transfers. It adopts Warrant with one role grant, for the accounts a
  regulated intermediary already monitors.
- **A law firm or an audit firm as a guardian.** It reviews each warrant (who
  asks, the legal basis sealed to it, how many transfers, the dates), votes on
  chain, and its share answers only for the transfers a warrant names.
- **A university lab or a digital-rights group as the independent seat.** It
  checks that each order is authentic and within its terms and refuses what is
  not a valid order; every vote, delivery and refusal is public.

## What is new

What is new in Warrant is the deployment, not the cryptography. Known techniques, each cited to its origin, are put to work on a confidential token that is already live: a 2-of-3 quorum becomes the auditor key of OpenZeppelin's Confidential Tokens on Stellar through one role grant, opens only the transfers a warrant names, and leaves every request, vote, delivery and refusal on the token's own ledger. Close relatives exist elsewhere (Concordium's privacy guardians and Zama's KMS, as their documentation describes; Silent Protocol's compliance committee, documented; Sui's Seal committees, on testnet; see [Prior art](#prior-art)); we found no quorum holding an auditor key under warrants on Stellar or on OpenZeppelin's Stellar contracts (searched December 2026), though CipherProtocol, below, runs threshold decryption on Stellar for another purpose.

- **The techniques, by origin.** Threshold decryption ([Desmedt and Frankel, CRYPTO 1989](https://link.springer.com/chapter/10.1007/0-387-34805-0_28)); Pedersen's key generation with complaints ([EUROCRYPT 1991](https://doi.org/10.1007/3-540-46416-6_47)), which Gennaro, Jarecki, Krawczyk and Rabin call Joint-Feldman; a non-interactive proof that each partial comes from the guardian's public share; a threshold Schnorr proof of possession built on RFC 9591 (FROST), with the registry's own challenge in place of its `H2`; keys released by court order (Micali, 1992); warrants that must leave a public record ([ARLEAS](https://eprint.iacr.org/2021/321), Green, Kaptchuk and Van Laer, 2021).
- **On Stellar, in OpenZeppelin's format.** [CipherProtocol](https://github.com/CiipherProtocol/CipherProtocol) already runs a Joint-Feldman DKG with threshold decryption on Stellar, for an order book. Warrant applies it to OpenZeppelin's Grumpkin auditor format, with openings identical to the SDK's `auditTransfer`, adopted on a live deployment without changing the token; a guardian's deviation inside its official delivery becomes a violation recorded on chain.
- **No network of its own.** [Zama KMS](https://docs.zama.org/protocol/protocol/overview/kms), [Fairblock](https://communityfund.stellar.org/submissions/recJbAw5nnUU1ZUmb) and [Lit Protocol](https://developer.litprotocol.com/) decrypt under on-chain policy with their own node network, chain or enclaves. Warrant needs three guardian accounts and one Soroban contract.
- A draft [Stellar Ecosystem Proposal](docs/sep/sep-draft-quorum-auditor-key.md) specifies the formats, the contract interface (every function, event and error code), the flows and the security limits, so another team can build a compatible quorum from the document alone; `npm run test:repo` checks it against the contract and its deterministic vectors.
- **Guardians replaced, same key.** Redistributing the shares while the public key stays is classic (Desmedt and Jajodia, 1997; [Herzberg et al., 1995](https://doi.org/10.1007/3-540-44750-4_27); [CHURP, 2019](https://eprint.iacr.org/2019/017)) and runs in [drand](https://docs.drand.love/docs/security-model/) and the [Internet Computer](https://docs.internetcomputer.org/concepts/chain-key-cryptography/). Warrant checks it on chain, in Soroban, for the key OpenZeppelin's registry already uses, without calling the registry, so it also works in `Bound` mode and after the admin renounced: two guardians approve, the current ones deal their own shares, and the contract checks each dealer against its verification key, computes the new ones and checks each new guardian's proof that it holds its share ([docs/PROTOCOL.md](docs/PROTOCOL.md), section 15). On testnet guardian 3 was replaced by a guardian 4, and guardians 1 and 4 opened a transfer from before ([third confirmation](https://stellar.expert/explorer/testnet/tx/f5a7bae966cf358575585964a5d55e66e4f8e5410e460b5202ef07357ec1363c); [docs/EVIDENCE.md](docs/EVIDENCE.md), section 14).
- **Not only for money.** [examples/sealed-records](examples/sealed-records/README.md) runs the same contract, unchanged, as the key of a sealed register of aid beneficiaries (all fictitious): a warrant opens one record with two of three guardians, with the same trail on testnet ([opening](https://stellar.expert/explorer/testnet/tx/5a12a712e60846690a53cc8c7fac2f9cd7f0f39c247ecdcda8013265635ea777), [refusal](https://stellar.expert/explorer/testnet/tx/c58a2a79e80ae45e5b162682a998f23f04bac6ca459382ff85ac5874e2a63e2e)).

## How to run

Requirements: Node 22.12 or newer, npm and git. No Rust, no Docker, no secret.

```
git clone https://github.com/otavioturatti/warrant.git
cd warrant
npm ci                    # installs the dependencies, about 100 MB
npm run demo              # the whole story on testnet with fresh accounts, about 5 minutes, resumable
npm run verify            # read-only: recomputes the setup and every warrant of the demo from chain data
```

Without a network, `npm run demo -- --offline` replays the recorded run and
recomputes every check from it (about 25 s; with `--fast`, a few seconds). The
other commands:

```
npm test                  # threshold core, chain client, guardian command, judge tools, the page and the example, no network
npm run typecheck
npm run doctor            # read-only: Node, testnet RPC, Friendbot, our verifier, and the time to live (TTL) of every contract the demo uses
npm run demo -- --full    # the demo plus an extension approved by two guardians and challenge_item, about 6 minutes
npm run report            # writes warrant-report.html, one file that opens offline
npm run check-mainnet     # read-only: Remura's mainnet contracts, who controls their auditor key, the adoption plan
npm run archive           # read-only: saves the token's events beyond the RPC's 7-day window (run it daily)
npm run costs             # read-only: recomputes the recorded testnet fees and estimates the mainnet ones
npm run demo:pop          # the quorum proves possession of its key to the registry of our #983 fix, about 6 minutes
npm run example:records   # the same quorum as the key of a sealed register of aid beneficiaries, no token, about 4 minutes
npm run test:site         # the page's tests, and its archive compared with the testnet live
```

`npm run doctor -- --fix` extends what is about to expire. Times on Linux and
Windows 11: [docs/EVIDENCE.md](docs/EVIDENCE.md), section 10; macOS was not tried.

On Dec 20, 2026, `npm test` runs 670 tests and `npm run test:repo` runs 64
repository checks, run on Linux; 4 skip where they need another system's keystore or Unix file modes;
`cargo test --release` runs 130 contract tests and ignores 7 (the six cost runs in wasm and the vector writer).

**The transparency page.** Open [site/index.html](site/index.html) in a
browser, no command needed: the reference instance and the recorded testnet runs
listed in [site/src/runs.ts](site/src/runs.ts), with every warrant on them (who asked, each guardian's vote, delivery and publication,
violations and `LATE`), each step linked to stellar.expert; the other runs are in [docs/EVIDENCE.md](docs/EVIDENCE.md). It reads the
testnet from your browser and an archive kept in `site/data/` (the RPC forgets
events after about 7 days), and rechecks what `npm run verify` checks; a fact it
could not check shows "Not fully checked" ([docs/THREAT_MODEL.md](docs/THREAT_MODEL.md)).

`npm run demo` tells the story in numbered steps, each transaction linked to
stellar.expert: adoption with one role grant while three guardians run the DKG
with the real `npm run guardian`; a warrant for transfer 1, where guardian 2
adds a partial of transfer 2 on purpose; the opening; `LATE`; publication,
where the contract records guardian 2's `WrongPoint` violation and suspends
it; the verifier and the report. The recorded `--full` run: [fixtures/demo](fixtures/demo/README.md), [docs/report/index.html](docs/report/index.html), [docs/COSTS.md](docs/COSTS.md).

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
warrant names. In this scheme a partial or a share leaked through a side
channel is undetectable; traceable secret sharing and threshold traitor
tracing, which identify parties whose shares end up in a decryption box, are
related work not built here ([Prior art](#prior-art)).

**Who is blamed in the key ceremony.** A guardian whose share does not verify complains
on chain, and the accused dealer must reveal that share. A dealer whose revealed share does
not match its commitments, or that does not answer within a day, is disqualified and the
other two make the key; a revealed share that matches is used and blames nobody. A key that revealed shares would leave to one guardian is refused, and the epoch restarts (builds from `warrant-dec18` on; `npm run verify` fails on such a key made by an earlier build).

With the registry of our fix for OpenZeppelin #983 (`Bound` mode), the guardians also
prove possession of the key with a two-round threshold Schnorr signature that follows RFC 9591
(FROST), with the registry's challenge in place of RFC 9591's `H2` ([docs/PROTOCOL.md](docs/PROTOCOL.md), section 9), run by `npm run guardian` after the key ceremony.
What is proven and what is not: [docs/PROTOCOL.md](docs/PROTOCOL.md), [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md).

## The problem, in the sources' own words

- **OpenZeppelin's selective-disclosure specification** ([README](https://github.com/OpenZeppelin/stellar-contracts/blob/a3725b841f2209cb686e7597258b71e852c928f1/packages/confidential/docs/selective-disclosure/README.md),
  read on Dec 15, 2026), quoted at the top of this page.
- **Remura's confidential USDC pilot**, the only public mainnet deployment we
  found of these contracts ([README](https://github.com/Remi-FZC-LLC/stellar-confidential-token),
  commit `a86d10a`): "Whoever holds its secret (Remura) can decrypt transfer
  amounts and the sender's resulting balance, for all past and future
  transfers made under that key." Two confidential transfers so far, both on
  Dec 11, 2026 (measured with `getEvents`).
- **SDF's developer meeting of Aug 6, 2026** ([notes](https://developers.stellar.org/meetings/2026/08/06)).
  SDF's meeting notes summarize Alex Voto's view (narration, not verbatim) that
  the auditor key should "only answer scoped requests when a regulator compels
  one", and list "scoped audit requests, monitoring, and selective-disclosure
  tooling" as "wide-open design space". Warrant answers the first only.
- **Remi's SCF #44 submission** ([submission](https://communityfund.stellar.org/submissions/recCJsvZpqeNpRztT)),
  among its tranche 2 completion criteria: "Selective disclosure decrypts a
  chosen transfer for an authorized auditor while all other transfers remain
  hidden." In that plan the issuer keeps the viewing key; Warrant splits it.

## What runs on testnet today

The build `warrant-phase4` (see [Terms used here](#terms-used-here)) ran end
to end on Dec 16, 2026 in the recorded `npm run demo -- --full`, contract
`CBIVJ4Q4LIM7O74YQCPVZYXDY6JXA6IUPCHCT6U7KBUH3EP4LWN7TMBW`, on the token,
registry and verifier whose wasm is byte-identical to Remura's mainnet contracts:

| What | Transaction |
|---|---|
| The issuer grants the Warrant contract the registry's `manager` role, its only signature | [62ecb027...](https://stellar.expert/explorer/testnet/tx/62ecb027a7175e8a57cbec55cea8656d6750151cc6c5e198bd90673c5e0d054c) |
| Three guardians run the DKG; the third confirmation writes the group key into the unmodified registry | [5fc4f976...](https://stellar.expert/explorer/testnet/tx/5fc4f976e1c5bb43f37b819d8ceaa985cb475f0357fb54a78c9bdfa6c8fa5883) |
| A real confidential transfer (25 XLM) under the quorum key | [4d5e71eb...](https://stellar.expert/explorer/testnet/tx/4d5e71ebb2819512c9d5db99eb5d90dff255334e7c356e0862b964fd5fc1b053) |
| The warrant for it; two guardians deliver; the authority's opening equals the sender's wallet and `C_transfer` | open [2c92bcf8...](https://stellar.expert/explorer/testnet/tx/2c92bcf842aaf7c6b6c909e341e51d378fc8e3703cb4edb15559759567c491df), deliver [cf737c55...](https://stellar.expert/explorer/testnet/tx/cf737c558852b975bc9cb9051f06e7018b6e8856667595f28c94b1950165f5fc), [8e0be229...](https://stellar.expert/explorer/testnet/tx/8e0be229c25a47948629227bbaf3e59589a509fbaea7be5ab8f9e45fff6dae29) |
| The authority asks to move the notice date under a new order; two guardians vote `extend`, and the second vote applies it | request [769debf9...](https://stellar.expert/explorer/testnet/tx/769debf9cb921d097c9a99ce6e2d95cfe91c80282d760906ab90ba2621c318c4), votes [73850ebe...](https://stellar.expert/explorer/testnet/tx/73850ebed7702fee3e6e5c937fa18ecde29b577bf8010f5fa74b3ae1b667911c), [ba7a63ab...](https://stellar.expert/explorer/testnet/tx/ba7a63ab8e4ac73479f5f95bca3db6706a050fecee3a65ea238bf95b7342736f) |
| Nobody publishes at the new date: `LATE` recorded by anyone | [897d34e9...](https://stellar.expert/explorer/testnet/tx/897d34e9cbf19aec6ead40cc8683f0cf7d57fd7355bcefcdea39ab7d9b67e6b9) |
| Scope revealed; guardian 2's extra item becomes a `WrongPoint` violation and suspends it | reveal [b536ccf3...](https://stellar.expert/explorer/testnet/tx/b536ccf33b2c19ebe837c0f2c14937648d899f0bc2e95d82c4cda7f720edadc9), publish [0eaea068...](https://stellar.expert/explorer/testnet/tx/0eaea068111e35760b6f593a8e0b49a0ffcbdb7bb2b2e17e63dd23661047bb97) |
| The contract checks a published delivery proof (`challenge_item`): valid, 253.7M of the 400M instruction limit | [f5a4f0a5...](https://stellar.expert/explorer/testnet/tx/f5a4f0a5f6ec7d05491c2126dc641017f0c7f34a30f6830c802a82fdad7f6ccc) |

The same build ran `npm run demo:pop` on the registry of our #983 fix
(`Bound` mode), contract `CAX2FGFYRCEFF7M3OW6QZA3UMWXVTHPDMHXKURM6SQXKXMZ2EOFXIBMT`:

| What | Transaction |
|---|---|
| The registry's manager binds auditor id 0 to the Warrant contract | [d1b3f9c7...](https://stellar.expert/explorer/testnet/tx/d1b3f9c726c888ef5fb112278a5b73060db815dc16d52a391894eb474eca5d0c) |
| Guardian 2 sends a wrong partial on purpose: refused and blamed | [8eb36d31...](https://stellar.expert/explorer/testnet/tx/8eb36d3151923154b5d635e1717f4c2a148161331ebc1edaddca31c9a873f82b) |
| Guardians 1 and 3 finish; the registry accepts the threshold proof of possession (269.8M instructions) | [0d944cd0...](https://stellar.expert/explorer/testnet/tx/0d944cd0bc86db807e57397253af2e716ac6e288508cf540ee591ba521c599f4) |
| The registry's manager tries `rotate_key` on id 0 with a proof for a key of its own: fails on chain (simulated first, the registry asks for the bound contract's authorization, which the manager cannot give) | [f13099c0...](https://stellar.expert/explorer/testnet/tx/f13099c0a51324b7d28ae2eca0493d876cc12ca1232e2ebf9147be6de4d57b73) |
| The current build, `warrant-rfc9591` (binding factors of RFC 9591), repeats the run on contract `CANLSU7QNENSVI3XRHEHPQOCLBGB4FWZXYX2WMZ2XOTRQHDZ2QLXZMPQ`: the wrong partial is refused, then the registry accepts the proof (282.9M instructions) | [da7a05fa...](https://stellar.expert/explorer/testnet/tx/da7a05fa157f2126396ed81ae6ae389377906d8e77acb3e25926f862fe9627ae), [3c43f56c...](https://stellar.expert/explorer/testnet/tx/3c43f56cdb5f95983ec3fb962a9950b93fadfc67c9fa113a7fe850928450580b) |

The guardian command ran the proof of possession as three processes, then with
a guardian killed after its commitment and blamed by `pop_restart`, and on
`warrant-rfc9591` both guardian guides from `init` to a published trail ([docs/EVIDENCE.md](docs/EVIDENCE.md), sections 6 to 8).

In every run above the three guardians were three accounts on one machine: that
shows the protocol, not separate operators; the key ceremony in [Guardians](#guardians) is the exception. Earlier runs, including
`OutOfScope` and `BadProof`, are in [docs/EVIDENCE.md](docs/EVIDENCE.md). A fresh `npm run demo` ends with `npm run verify` counting 28 facts (26 ok, the 2
expected warnings: guardian 2 suspended and its `WrongPoint` violation, 0 failed) and `--full` with 29 (27 ok); the recorded `--full` log printed 28, from before the pinned-build check, and its replay counts 29 today.

**Under construction:** the video. **Not in this version:** sunset dates; the
drand time lock for them was cut, and new instances refuse a sunset.

## Claims and how to check each one

| Claim | How to check it alone | Status |
|---|---|---|
| The token, registry and verifier are byte-identical to the wasm of Remura's mainnet pilot, which Remura identifies as OpenZeppelin v0.8.0 | `npm run check-mainnet` prints the wasm hashes on both networks. Nothing here rebuilds them from OpenZeppelin's source | Works (the v0.8.0 label is Remura's) |
| A threshold opening returns exactly what the SDK's `auditTransfer` returns | `npm test`: `threshold_equals_sdk` and three differential tests on real testnet transfers made by the SDK (`brozorec/stellar-confidential-token-sdk`, a personal repository marked not audited) | Works |
| The registry key is the DKG's output, every commitment with a proof of knowledge checked on chain | `npm run verify -- --setup` recomputes the proofs, `K`, each `K_i` and the registry key | Works |
| One opening covers one event; one share opens nothing | Tests `opening_is_per_event`, `single_share_fails` | Works |
| Deliveries are correct without revealing the share | `verifyDelivery`, vectors shared with the Rust code; `npm run verify -- --warrant <id>` | Works |
| Deviations in a delivery become on-chain violations | `WrongPoint` above; `OutOfScope` and `BadProof` in [docs/EVIDENCE.md](docs/EVIDENCE.md); `npm run demo -- --rogue label`; contract tests | Works |
| A trail left unrevealed past its notice date shows on chain as `LATE`; notice moves only by a new order two guardians approve | Transactions above; `npm run demo -- --full` | Works |
| Until the notice date a court order's text is sealed to each guardian, and only a salted commitment is public | `npm run verify` shows it sealed, then checks the published text and salt against the commitment; `orders.test.ts`, `sealed-order.test.ts`; the guide cycle on testnet ([docs/EVIDENCE.md](docs/EVIDENCE.md)) | Works; a guardian can still warn the target ([docs/THREAT_MODEL.md](docs/THREAT_MODEL.md)) |
| Some accounts keep a standing compliance key while others sit behind warrants, in one token | `npm run demo` (Carol under the compliance desk); `testnet-mixed` test | Works |
| The quorum passes the proof of possession of our #983 fix without assembling the key | `npm run demo:pop`; three `npm run guardian` processes on testnet ([docs/EVIDENCE.md](docs/EVIDENCE.md)); `src/test/pop.rs`, `src/test/rfc9591.rs`, `packages/core/test/pop.test.ts`, `packages/guardian/test/pop.test.ts`, vectors `pop-v2.json`, `pop-v1.json` and RFC 9591's own (`rfc9591-e5.json`) | Works |
| A signer that goes silent in the proof of possession is blamed, and the other two finish | `pop_restart` on testnet ([docs/EVIDENCE.md](docs/EVIDENCE.md)); `src/test/review.rs`, `packages/guardian/test/pop.test.ts` | Works |
| A bad or silent DKG dealer is disqualified; the other two make the key | `src/test/dkg.rs`, `src/test/review.rs`, `complaint.test.ts`, `dkg-timeout.test.ts`, `dkg-deadlines.test.ts`; `npm run dkg-failures` on testnet ([docs/EVIDENCE.md](docs/EVIDENCE.md)) | Works (on testnet: a complaint answered and decided, and both one-day deadlines called on Dec 17) |
| The contract's Grumpkin arithmetic agrees with a reference library | `cargo test --release` in `contracts/warrant-diff` (against `ark-grumpkin`) | Works |
| Nobody ever held the whole key | **Not provable from outside.** The protocol never needs it, but nothing public can show that it was never assembled | Stated, not proven |

## For a regulated issuer

**Who monitors.** Anti-money-laundering monitoring is done by the regulated intermediary that builds a customer's transfer (an exchange, a bank, a custodian), which knows the amount whatever the auditor key. Warrant removes the issuer's own reading of amounts and balances, not that monitoring.

**Mixed mode.** One token can have several auditor ids. Accounts a regulated intermediary serves go under the Warrant key; self-custodied accounts, which nobody else monitors, stay under a standing compliance key of the issuer, with continuous monitoring, clawback and the auditor-side disclosure proofs (D-auditor). Under the Warrant key the issuer sees what the chain shows everyone, and the amounts and balances of confidential transfers only through a warrant: continuous monitoring there is not available, by design.

- **Freeze yes, seize no.** Freezing an account is a token role that needs no auditor key; seizing from one account (clawback) needs a proof made with the whole key, so it is not available under the quorum.
- **Orders name an account and a period.** A warrant names up to 8 transfers, so today such an order becomes one warrant per 8 of the account's transfers, each approved by two guardians; no command splits it yet.
- **A guardian checks the order; it does not overrule the judge.** At least two seats should be within reach of the issuer's courts, and a profile can seat the supervisor. All of it, with the options and mainnet costs: [docs/ISSUERS.md](docs/ISSUERS.md).

**Tipping off.** Anti-money-laundering rules in many jurisdictions forbid telling a customer that an investigation concerns them. The scope and the court order's text stay sealed until the **notice date**: each guardian gets the order sealed to its own key, and the chain and the public instance file hold only a salted commitment, checked when the text is published at that date. The authority can move the date under a new order that two guardians approve, up to a cap fixed at deployment.
A guardian must read the order, so a dishonest one can still warn the target: that limit is contractual, not cryptographic ([docs/THREAT_MODEL.md](docs/THREAT_MODEL.md)). A regime that forbids ever telling the customer needs an instance without a public trail (`public_trail: false`, `npm run operator -- deploy ... --profile br_judicial`): the contract then refuses scope reveals, published deliveries, challenges and `LATE` flags. More in [docs/ADOPTION.md](docs/ADOPTION.md) (not legal advice).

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

Warrant is only as good as the independence of its guardians. The reference
instance is for three different people, each running `npm run guardian` on
their own computer with their own testnet account: the author of Warrant and
two friends of the author. The two friends wrote no code for Warrant and are
not team members; this is a solo entry. Guardians 1 to 3: otavioturatti (the
author), kristen and Arthur. [reference/testnet.json](reference/testnet.json)
names their contract, deployed on Dec 18, 2026 with the pinned build
`warrant-rfc9591`, since superseded by `warrant-dec18` and `warrant-dec20`; the transparency page lists it first. Their key ceremony ran
the same day, each guardian on their own computer, with no complaint: the third
confirmation made the key and wrote it into the registry
([transaction](https://stellar.expert/explorer/testnet/tx/fc629415ed25fb0b09d600a971bc71ec970e6e450dfac68cebf3368f0cef8890)),
and `npm run verify -- --reference` checked 11 facts that day, all ok; today it also checks the instance's token, and warns that its build is superseded, naming the fixes it lacks: 12 facts, 11 ok ([docs/EVIDENCE.md](docs/EVIDENCE.md), section 15).

What the guardian command reads, writes and contacts: [packages/guardian](packages/guardian/README.md).
The commands below are the ones in the guides already sent to the guardians.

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

Most submissions to the event are not public. Of those we could see (Vire and
NeonZK, below), none does threshold opening; others may exist that we cannot see.
The first eight rows were read on Dec 17, 2026; quotes are from the linked page.

| Work | What it does | Runs today? | What is the same, and what differs |
|---|---|---|---|
| Concordium's Privacy Guardians ([identity disclosure](https://docs.concordium.com/en/mainnet/learn/identity/identity-disclosure-processes.html), mainnet docs, also [as archived](https://web.archive.org/web/20260313175822/https://docs.concordium.com/en/mainnet/docs/protocol/identity-disclosure-processes.html) Mar 13, 2026; [article](https://www.concordium.com/article/identity-without-surveillance-by-design), Apr 24, 2026) | Guardians that Concordium calls "independent law firms" each decrypt a share of an account's identity reference after a court order from their jurisdiction; at the threshold ("currently 2 out of 3") the Authority reconstructs it and the identity provider names the holder | Described as Concordium's current mainnet process | **The same social design:** independent guardians, 2 of 3, a court order, even the name. Concordium reveals who holds an account (and finds that person's other accounts); the documented process runs between the Authority, the guardians and the identity providers, with no on-chain record of a request that we found. Warrant opens the amounts of named transfers on OpenZeppelin's Stellar token, with each request, vote and delivery on chain and deviations recorded as violations |
| [ARLEAS](https://eprint.iacr.org/2021/321) (Green, Kaptchuk and Van Laer, Eurocrypt 2021) | Lawful access to encrypted messages, formalized in UC: a judge authorizes a warrant, and activating it publishes transparency data on a public ledger, "even in cases where all escrow authorities collude" | Paper | **Warrant-gated access with a public record is this paper's idea.** ARLEAS detects abuse even under full collusion, at the price of new encryption (lossy encryption; extractable witness encryption for past messages). Warrant changes no encryption and opens past transfers, but two colluding guardians open without a trace |
| [Silent Protocol](https://silent-protocol.gitbook.io/silent-protocol-1/the-silent-compliance-stack/silent-compliance-vm), Silent Compliance VM | MPC threshold decryption of "a target user's account state upon a verified third-party request, contingent on consensus from an external jury"; Joint-Feldman DKG with proofs checked by smart contracts | Documented; deployment not checked | **The same mechanism on Ethereum**, in Silent's own encryption, opening a target's account. Warrant opens transfers an order names, on a token already deployed, in OpenZeppelin's format |
| [SeDe](https://arxiv.org/abs/2311.08167) (Chaudhary and Ivey-Law, 2023, revised 2025) | Selective de-anonymization of illicit transactions by traversing linked transactions, decided by several entities "while holding them accountable", with threshold encryption and ZKPs | Paper (abstract read) | Same goal of a shared, accountable opening; SeDe traces linked transactions in a privacy application, Warrant opens the transfers an order names on a confidential token |
| Sui's [Seal](https://docs.sui.io/sui-stack/seal/key-server-committee-ops) (Mysten Labs), decentralized key server | On-chain Move policies decide who may decrypt; a DKG committee of key servers answers, and rotation keeps "the same public key and object ID" | [Testnet](https://www.sui.io/blog/introducing-decentralized-seal-key-server-testnet) since Mar 12, 2026 (3 of 5) | Policy-gated threshold decryption, the family of Zama and Lit, with its own key servers and encryption. Warrant adds no network and opens OpenZeppelin's token in its own format |
| OpenZeppelin's [`ERC7984ObserverAccess`](https://docs.openzeppelin.com/confidential-contracts/api/token) (Confidential Contracts 0.3.0, Zama's fhEVM) | "allows each account to add an observer who is given access to their transfer and balance amounts"; decryption goes through Zama's KMS | Released; OpenZeppelin's [release audit](https://www.openzeppelin.com/news/zama-confidential-contracts-0.3.0-release-audit), Mar 18, 2026 | OpenZeppelin's own answer on another chain: one observer per account, chosen by the holder, that sees all of that account. Warrant: a quorum per auditor id that opens only named transfers under an order |
| StarkWare, [Scalable Compliant Privacy on Starknet](https://eprint.iacr.org/2026/474) (eprint 2026/474); Starknet's [compliance docs](https://docs.starknet.io/build/starknet-privacy/compliance) | Its compliance framework "enables an auditing entity to selectively unshield transactions upon legitimate regulatory request", by decrypting a user's viewing key; the auditing entity "can be implemented as a threshold encryption scheme with multiple parties" (paper, section 9.1) | Paper and docs | Same problem on another chain, with a threshold as the suggested path. That auditor opens a user's whole history through the viewing key; Warrant opens named transfers |
| Li, Feng, Ding and Ma, [arXiv 2608.15276](https://arxiv.org/abs/2608.15276) (Aug 2026) | "a threshold view-key mechanism based on distributed key generation (DKG) restricts that audit access to authorized entities under legal triggers", for cross-chain DeFi | Prototype on Ethereum Sepolia (abstract read) | The same building block, a DKG-held view key under legal triggers, in a cross-chain design of its own; we did not read whether it opens per transfer |
| [EthSystems pattern](https://ethsystems.org/patterns/pattern-regulatory-disclosure-keys-proofs/) (formerly IPTF; iptf.ethereum.org redirects there) "Selective Disclosure (Viewing Keys + Zero-Knowledge Proofs)", last reviewed Oct 21, 2026 | Viewing-key shares across independent operators, a mandate and a policy engine, access log | Document; no open implementation found | **The concept is this.** But its example reconstitutes "a time-limited viewing key" from threshold shares, and the regulator keeps access after the review. Warrant is designed never to reconstitute the key: each opening covers one event |
| [CipherProtocol](https://github.com/CiipherProtocol/CipherProtocol) (Stellar, MIT) | Encrypted-order DEX: Joint-Feldman DKG with complaints, Chaum-Pedersen proofs per share (ristretto255), batch seal on Soroban, decryption off chain | Testnet | **The same cryptographic core already runs on Stellar**, so Warrant does not claim to be first. The difference: OpenZeppelin's Grumpkin auditor format, warrants and the trail |
| Fairblock, [SCF #40](https://communityfund.stellar.org/submissions/recJbAw5nnUU1ZUmb) (awarded) | Threshold identity-based encryption with policy-gated decryption: audit request on chain, shares aggregated off chain; its SCF MVP performs one selective disclosure for a single transaction | Its own chain (FairyRing, through FairyPort); nothing deployed on Stellar that we found | Works on the OpenZeppelin contracts already on Stellar, in their auditor format, with no other chain; every request, vote and delivery is a Soroban event, and a deviation in a delivery is recorded as a violation |
| [Sealmarket](https://github.com/sealmarket-co/sealmarket) (Stellar, MIT) | Sealed bids with drand tlock and BLS beacon checks on chain | Testnet | A time lock was planned only for an optional trail sunset, which is not in this version |
| [Obiba Confidential](https://github.com/Obibalabs/obiba-stellar-confidential) (Stellar testnet, Dec 3, 2026, on OpenZeppelin Confidential Tokens) | "Auditor keys are held under shared custody, and compliance actions go through a public timelock"; one auditor key per pool, with key history; explicitly no "off-chain key committee" or "decryption committee" | Testnet | Not threshold decryption: each Obiba auditor key opens its whole pool. Warrant opens one event at a time from a key designed never to be assembled |
| Arcane, [SCF #42](https://communityfund.stellar.org/submissions/reccH830ZyGpt6aR1) | Disclosure scoped by role, application and time window, with an internal access log | Nothing public on Stellar | Threshold and a public trail |
| [Zama KMS](https://docs.zama.org/protocol/protocol/overview/kms) | Threshold MPC decryption by 13 nodes (the docs' example threshold: 9 of 13); a gateway checks permissions set on chain | Documented as running; the page names no network | Its operations are recorded as events through its gateway. Warrant: three guardians and one contract instead of a node network; per-event openings in OpenZeppelin's Grumpkin format, under warrants, with the trail on the token's ledger |
| [Lit Protocol](https://developer.litprotocol.com/) (v3) | Keys kept inside attested TEEs; code governed on chain decides who may use them | In production | No enclave or chip vendor to trust: the key is split among three guardians and designed never to be assembled |
| [Aptos ACE](https://github.com/aptos-labs/ace) | Contract decides who decrypts; threshold workers | Prototype | Output identical to OpenZeppelin's `auditTransfer`; adoption on a live deployment without changing a contract |
| Traceable secret sharing ([Goyal, Song and Srinivasan, 2021](https://eprint.iacr.org/2021/871); [Boneh, Partap and Rotem, 2024](https://eprint.iacr.org/2024/405)); threshold traitor tracing ([Boneh, Partap and Rotem, 2024](https://eprint.iacr.org/2023/1724)) | Identify the parties whose shares end up in a decryption box | Papers | Not built here: a share or partial leaked by a Warrant guardian is undetectable; this is the related work for that gap |
| MPC custody APIs ([Fireblocks](https://www.fireblocks.com/what-is-mpc/), [Utila](https://utila.io/)) | Threshold signing for custody | In production | They document signing, not decryption on Grumpkin |
| `edenbd1/semaphore-stellar-multisig`, `LazarusProtocol/attestation` | Threshold signatures on Stellar (FROST 2-of-3 in the latter) | Repositories | Threshold decryption, not signing |
| [Vire](https://github.com/eugenennamdi/Vire) (now named Opal), [NeonZK](https://github.com/brdchy/stellar-neon-zk) (same event) | One auditor key: a treasury with an auditor view key; bounty pools with an optional auditor key | Testnet | Single-key designs that could adopt Warrant |
| OpenZeppelin's [demo](https://github.com/brozorec/stellar-confidential-token-demo), its "Institution space" ([commit 2849e41](https://github.com/brozorec/stellar-confidential-token-demo/commit/2849e41)) and permissioned profile; [D-auditor](https://github.com/OpenZeppelin/stellar-contracts/blob/a3725b841f2209cb686e7597258b71e852c928f1/packages/confidential/docs/selective-disclosure/circuits/d-auditor.md) | One auditor key; compliance that monitors and claws back; auditor proves one fact | Yes; D-auditor is a specification | The current state and OpenZeppelin's institutional direction. In D-auditor the auditor still holds the whole key |
| Micali 1992; Kroll, Felten and Boneh 2014; Frankle et al. 2018; PEReDi 2022 | Escrowed keys released by order; accountable warrant execution; MPC and ZK for surveillance accountability | Papers | The origin of the ideas, applied to the OpenZeppelin stack on a public chain |
| `critesjosh/noir-elgamal-grumpkin` | ElGamal threshold decryption on Grumpkin | Library | Cited only; nothing copied |

## Limits, stated plainly

1. **Testnet only**, with a fictional authority; the legal profiles are
   illustrative, not legal advice. Recorded runs used three accounts on one machine, except the key ceremony of the reference instance.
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
6. **A silent DKG guardian costs a day per stalled step** before `dkg_timeout` (it ran on testnet on Dec 17, 2026). Any two guardians can replace the third, keeping the key; that cannot take the old share away: a guardian that left, with another old share, still opens everything under the key, past and future; from generation 2 on, a share also comes back from the chain with the `identity.json` of its guardian, so a refresh that should outlive a stolen `identity.json` moves the guardians to new identities; a stalled redistribution blames nobody; a lost share and the admin's renunciation: [docs/KEY_LIFECYCLE.md](docs/KEY_LIFECYCLE.md).
7. **No clawback, D-auditor or continuous monitoring** under a Warrant key:
   those circuits need one prover with the whole key (use mixed mode). Only
   `Transfer` events are opened.
8. **With the v0.8.0 registry, its admin can re-grant `manager`** unless it
   renounces. Our #983 registry prevents it, but it is our proposal ([offered on the issue](https://github.com/OpenZeppelin/stellar-contracts/issues/983#issuecomment-7744959826)
   on Dec 15, 2026; no pull request yet; [upstream/openzeppelin-983](upstream/openzeppelin-983/README.md)).
9. **The OpenZeppelin stack.** Its diff audit of v0.8.0 covers, per Remura's
   reading, only part of the confidential code; proofs use the non-ZK
   UltraHonk flavour (stellar-contracts#996); the SDK needs `@stellar/stellar-sdk` 14.6.1.
10. **The testnet RPC keeps events for about 7 days**: the issuer runs
    `npm run archive` daily, and a missed day older than a week is a gap.
11. **Publication depends on one honest guardian or the authority**; there is
    no time lock, and `LATE` makes silence visible.
12. **Fees are mostly rent** ([docs/COSTS.md](docs/COSTS.md)), whose rates move
    with each network. An honest warrant of one transfer cost 4.12 to 7.76 XLM
    on the testnet, an estimated 1.85 to 1.98 XLM on the mainnet; keeping the
    current wasm alive 30 more days, shared by every instance of the build,
    would cost 212.05 XLM on the testnet and about 27.6 XLM on the mainnet.
13. **No external review.** The internal adversarial review, not an audit, is
    in [docs/INTERNAL_REVIEW.md](docs/INTERNAL_REVIEW.md); [test-vectors/INSECURE](test-vectors/INSECURE/README.md)
    publishes test secrets on purpose.

## Prior work and pre-existing code

All code and documentation here was written from Dec 15, 2026, inside the
event's build period (first commit: 2026-12-15 17:27 UTC). Not ours: the
confidential-token SDK, vendored unmodified from `brozorec/stellar-confidential-token-sdk`
at `aad1706` (MIT); the OpenZeppelin v0.8.0 wasm, read from Remura's mainnet
contracts and pinned by hash; OpenZeppelin's auditor registry source, which our #983 patches change (`upstream/openzeppelin-983`, built into `wasm/oz-983`); RFC 9591's test vectors; the lockfiles' packages ([REUSE.md](REUSE.md)).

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
docs/                      PROTOCOL, THREAT_MODEL, ADOPTION, ISSUERS, KEY_LIFECYCLE, COSTS, EVIDENCE, INTERNAL_REVIEW, report/, sep/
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
