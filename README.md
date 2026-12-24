# Warrant

Warrant splits the auditor key of a confidential token on Stellar among three guardians, so that two of them, answering a warrant, open only the transfers it names.

**In one minute.**

- **Who it is for.** An issuer of a token built on OpenZeppelin's Confidential Tokens for Stellar. Today every transfer amount is encrypted to one auditor key, and OpenZeppelin's [specification](https://github.com/OpenZeppelin/stellar-contracts/blob/a3725b841f2209cb686e7597258b71e852c928f1/packages/confidential/docs/selective-disclosure/README.md) says: "The auditor key cannot decrypt one transfer without being able to decrypt all of them."
- **What the issuer gains.** Nobody holds that key alone: one guardian's share opens nothing, and a warrant (a request on chain that names up to 8 transfers) is opened only when two guardians approve it, with every request, vote and delivery recorded on the token's ledger. Adopting it takes one role grant and changes no contract.
- **What the issuer gives up.** It no longer reads the amounts of those accounts whenever it wants, and it cannot seize funds from one of them, because OpenZeppelin's clawback needs the whole key. Freezing an account still works. That rules out, today, a US payment stablecoin issuer ([For a regulated issuer](#for-a-regulated-issuer)).
- **What it cannot prevent.** Two guardians who collude can open everything. The key is designed never to be assembled, but nobody can prove from outside that it never was.

**Try it.** Node 22.12 or newer, npm and git; no secret, no wallet.

```
git clone https://github.com/otavioturatti/warrant.git && cd warrant
npm ci                    # installs the dependencies
npm run judge             # no network: replays and rechecks the recorded testnet run, and prints what each check proves
npm run demo              # the whole story live on testnet, with fresh accounts
```

`npm run judge` took about 20 seconds on Linux and about a minute on Windows (measured Dec 23, 2026); `npm run judge -- --live` adds read-only checks of the testnet and of Remura's mainnet contracts. No command at all: [the video](https://youtu.be/2mzx0N8ev48) (2 min 37 s), or [the live page](https://otavioturatti.github.io/warrant/) shows the reference instance, whose three guardians are three people on their own computers, and every recorded testnet warrant, each step linked to stellar.expert. More commands in [How to run](#how-to-run); then [Claims and how to check each one](#claims-and-how-to-check-each-one) and [Limits, stated plainly](#limits-stated-plainly). Words like `LATE`, notice date or pinned build are in [Terms used here](#terms-used-here).

Built for Stellar Hacks: Full Orbit (December 2026). Testnet only. Every testnet run, oldest first, is in [docs/EVIDENCE.md](docs/EVIDENCE.md).

## Who it is for

- **An issuer or operator of a confidential token** on Stellar, such as a tokenized real-world asset or a stablecoin outside the US payment stablecoin rules (below), that has to answer court orders and anti-money-laundering requests, and today can do it only with a key that reads every customer's transfer amounts. Remi, which runs Remura's confidential USDC pilot, is the first such operator we found; it has not adopted Warrant. Adoption is one role grant, for the accounts a regulated intermediary already monitors; what it keeps and gives up: [For a regulated issuer](#for-a-regulated-issuer).
- **A law firm or an audit firm as a guardian.** It reviews each warrant (who asks, the legal basis sealed to it, how many transfers, the dates), votes on chain, and its share answers only for the transfers a warrant names. In our model the issuer pays each guardian, as it pays a custodian or an auditor ([a proposal of terms](docs/GUARDIAN-TERMS.md)).
- **A university lab or a digital-rights group as the third seat.** It checks that each order is authentic and within its terms and refuses what is not a valid order; every vote, delivery and refusal is public.

**What a practitioner told us.** On Dec 22, 2026 we asked Leonardo Grilo, owner of [GCSI](https://www.gcsi.com.br) (Grilo Consultoria em Segurança da Informação, an information security and data protection consultancy in Brazil), who should hold the key and whether compliance could do without reading every transfer. On the key: a split custody, enforced like a smart contract, and not the holder's own wallet. On compliance: "It doesn't need to see everything all the time. It looks by sampling and checks that you are following good practice." (translated from Portuguese, cited with his permission). He is not part of the project.

## Why now

- **SDF and OpenZeppelin describe the custody.** SDF's meeting notes summarize Alex Voto's view (narration, not verbatim), SDF's senior product manager of privacy, at its developer meeting of Aug 6, 2026 ([notes](https://developers.stellar.org/meetings/2026/08/06)): the auditor key "should sit unused inside an MPC or TEE custody setup" and "only answer scoped requests when a regulator compels one"; "A single auditor address does not mean a single person; put real key management on it." The notes list "scoped audit requests, monitoring, and selective-disclosure tooling" as "wide-open design space"; Warrant answers the first only. OpenZeppelin's compliance guide, on its approval gate, says "the designated auditor's decryption key and the admin roles belong in separate custody" ([compliance.md, line 363](https://github.com/OpenZeppelin/stellar-contracts/blob/89e8dc88342989156c62485611f6f27ed7c173b1/packages/confidential/docs/compliance.md#L363)); a separate holder still reads every transfer, and none of the 45 Markdown files under its `packages/confidential` (commit `89e8dc8`) describes splitting the key.
- **The first deployment plans per-transfer opening.** Remura's confidential USDC pilot, the only public mainnet deployment we found of these contracts ([README](https://github.com/Remi-FZC-LLC/stellar-confidential-token), commit `a86d10a`): "Whoever holds its secret (Remura) can decrypt transfer amounts and the sender's resulting balance, for all past and future transfers made under that key." Two confidential transfers so far, both on Dec 11, 2026 (measured with `getEvents`). Remi's SCF #44 submission ([submission](https://communityfund.stellar.org/submissions/recCJsvZpqeNpRztT)) lists among its tranche 2 completion criteria: "Selective disclosure decrypts a chosen transfer for an authorized auditor while all other transfers remain hidden"; the submission does not say how the auditor key is held. On Dec 13, 2026 the pilot's admin account moved to 2-of-3 signing ([transaction](https://stellar.expert/explorer/public/tx/f9bcdd2ba7847c7b2353ddcc289f50846c230ca75b5a06243b1057a1d03cf29b)). Warrant brings 2 of 3 to the auditor key and opens only the transfers a warrant names.
- **Earlier is cheaper.** Transfers made before adoption stay readable by the old key ([Limits, stated plainly](#limits-stated-plainly)), so a quorum key adopted before volume arrives leaves the fewest transfers under the old key.
- **Context, not the market.** About US$5 billion of tokenized real-world assets is distributed on Stellar ([rwa.xyz](https://app.rwa.xyz/networks/stellar), read Dec 22, 2026), and about 427 million [USDC](https://horizon.stellar.org/assets?asset_code=USDC&asset_issuer=GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN) and 102 million [PYUSD](https://horizon.stellar.org/assets?asset_code=PYUSD&asset_issuer=GDQE7IXJ4HUHV6RQHIUPRJSEZE4DRS5WY577O2FY6YQ5LVWZ7JZTU2V5) circulate there (Horizon's balance, contract, pool and claimable totals, read Dec 22, 2026). None of that is Warrant's market: only a confidential version of an asset has an auditor key. Today's market is the issuers of OpenZeppelin's Confidential Tokens on Stellar, and the one we found on mainnet is Remura's pilot, with the two transfers above. `npm run market-reads` reads these amounts and the Dec 13 transaction again and compares them with [the recorded read](contracts/warrant/evidence/market-mainnet-dec22.json).

## What is new

What is new in Warrant is the deployment, not the cryptography. Known techniques, each cited to its origin, are put to work on a confidential token that is already live: a 2-of-3 quorum becomes the auditor key of OpenZeppelin's Confidential Tokens on Stellar through one role grant, opens only the transfers a warrant names, and leaves every request, vote, delivery and refusal on the token's own ledger. Close relatives exist elsewhere (Concordium's privacy guardians and Zama's KMS, as their documentation describes; Silent Protocol's compliance committee, documented; Sui's Seal committees, on testnet; see [Prior art](#prior-art)); we found no quorum holding an auditor key under warrants on Stellar or on OpenZeppelin's Stellar contracts (searched December 2026), though CipherProtocol, below, runs threshold decryption on Stellar for another purpose.

- **The techniques, by origin.** Threshold decryption ([Desmedt and Frankel, CRYPTO 1989](https://link.springer.com/chapter/10.1007/0-387-34805-0_28)); Pedersen's key generation with complaints ([EUROCRYPT 1991](https://doi.org/10.1007/3-540-46416-6_47)), which Gennaro, Jarecki, Krawczyk and Rabin call Joint-Feldman; a non-interactive proof that each partial comes from the guardian's public share; a threshold Schnorr proof of possession built on RFC 9591 (FROST), with the registry's own challenge in place of its `H2`; keys released by court order (Micali, 1992); warrants that must leave a public record ([ARLEAS](https://eprint.iacr.org/2021/321), Green, Kaptchuk and Van Laer, 2021).
- **On Stellar, in OpenZeppelin's format.** [CipherProtocol](https://github.com/CiipherProtocol/CipherProtocol) already runs a Joint-Feldman DKG with threshold decryption on Stellar, for an order book. Warrant applies it to OpenZeppelin's Grumpkin auditor format, with openings identical to the SDK's `auditTransfer`, adopted on a live deployment without changing the token; a guardian's deviation inside its official delivery becomes a violation recorded on chain.
- **No network of its own.** [Zama KMS](https://docs.zama.org/protocol/protocol/overview/kms), [Fairblock](https://communityfund.stellar.org/submissions/recJbAw5nnUU1ZUmb) and [Lit Protocol](https://developer.litprotocol.com/) decrypt under on-chain policy with their own node network, chain or enclaves. Warrant needs three guardian accounts and one Soroban contract.
- A draft [Stellar Ecosystem Proposal](docs/sep/sep-draft-quorum-auditor-key.md) specifies the formats, the contract interface (every function, event and error code), the flows and the security limits, so another team can build a compatible quorum from the document alone; `npm run test:repo` checks it against the contract and its deterministic vectors.
- **Guardians replaced, same key.** Redistributing the shares while the public key stays is classic (Desmedt and Jajodia, 1997; [Herzberg et al., 1995](https://doi.org/10.1007/3-540-44750-4_27); [CHURP, 2019](https://eprint.iacr.org/2019/017)) and runs in [drand](https://docs.drand.love/docs/security-model/) and the [Internet Computer](https://docs.internetcomputer.org/concepts/chain-key-cryptography/). Warrant checks it on chain, in Soroban, for the key OpenZeppelin's registry already uses, without calling the registry, so it also works in `Bound` mode and after the admin renounced: two guardians approve, the current ones deal their own shares, and the contract checks each dealer against its verification key, computes the new ones and checks each new guardian's proof that it holds its share ([docs/PROTOCOL.md](docs/PROTOCOL.md), section 15). On testnet, on the current build, guardian 3 was replaced by a guardian 4 and guardians 1 and 4 opened a transfer from before ([third confirmation](https://stellar.expert/explorer/testnet/tx/9123f7d71dd7a613a21b6e39b27d3e4f163892fa2774a75ed78492a6dc72915e); [docs/EVIDENCE.md](docs/EVIDENCE.md), section 17); on the reference instance, the author's own seat passed to someone outside the project ([Guardians](#guardians)).
- **Not only for money.** [examples/sealed-records](examples/sealed-records/README.md) runs the same contract, unchanged, as the key of a sealed register of aid beneficiaries (all fictitious): a warrant opens one record with two of three guardians, with the same trail on testnet ([opening](https://stellar.expert/explorer/testnet/tx/5a12a712e60846690a53cc8c7fac2f9cd7f0f39c247ecdcda8013265635ea777), [refusal](https://stellar.expert/explorer/testnet/tx/c58a2a79e80ae45e5b162682a998f23f04bac6ca459382ff85ac5874e2a63e2e)).

## How to run

Requirements: Node 22.12 or newer, npm and git. No Rust, no Docker, no secret.

```
git clone https://github.com/otavioturatti/warrant.git
cd warrant
npm ci                    # installs the dependencies, about 100 MB
npm run demo              # the whole story on testnet with fresh accounts, about 6 minutes, resumable
npm run demo -- --fresh   # starts over from zero in a new folder (the old one is kept)
npm run verify            # read-only: recomputes the setup and every warrant of the demo from chain data
```

Without a network, `npm run demo -- --offline` replays the recorded run and
recomputes every check from it (about 25 s; with `--fast`, a few seconds). The
other commands:

```
npm test                  # threshold core, chain client, guardian command, judge tools, the page and the example, no network
npm run typecheck
npm run doctor            # read-only: Node, testnet RPC, Friendbot, our verifier, and the time to live (TTL) of every contract the demo uses
npm run demo -- --full    # the demo plus an extension approved by two guardians and challenge_item, about 9 minutes
npm run report            # writes warrant-report.html, one file that opens offline
npm run check-mainnet     # read-only: Remura's mainnet contracts, who controls their auditor key, the adoption plan
npm run archive           # read-only: saves the token's events beyond the RPC's 7-day window (run it daily)
npm run costs             # read-only: recomputes the recorded testnet fees and estimates the mainnet ones
npm run demo:pop          # the quorum proves possession of its key to the registry of our #983 fix, about 6 minutes
npm run example:records   # the same quorum as the key of a sealed register of aid beneficiaries, no token, about 4 minutes
npm run test:site         # the page's tests, and its archive compared with the testnet live
```

`npm run doctor -- --fix` extends what is about to expire. The demo times
were measured on Linux on Dec 23, 2026 (6 min 15 s, and 8 min 41 s with `--full`); most of it is the
countdown to the notice date, after a 3-minute window (4 with `--full`) for the guardians to approve and deliver.
A run started again after its warrant expired opens a fresh one. Other times on Linux and Windows 11:
[docs/EVIDENCE.md](docs/EVIDENCE.md), sections 10 and 20; macOS was not tried.

On Dec 23, 2026, `npm test` runs 731 tests (763 in the runner's count, with subtests) and `npm run test:repo` runs 67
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
it; the verifier and the report. The recorded `--full` run (Dec 20, on `warrant-dec20`): [fixtures/demo](fixtures/demo/README.md), [docs/report/index.html](docs/report/index.html), [docs/COSTS.md](docs/COSTS.md).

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

The same build ran the threshold proof of possession on the registry of our #983 fix
(`Bound` mode) as three guardian processes, contract `CBKEBEFBST7EUXEHB7LH2KEBD562YTZMGDB6NYI2EAGVFNX5LWNZ2NBQ`: the response that completes it
and writes the key into the registry is [645c1ade...](https://stellar.expert/explorer/testnet/tx/645c1ade0597d8f85553d3d4b555082df5ddd8502b366094617dabb56ee06d9d).
On the earlier build `warrant-phase4`, `npm run demo:pop` also showed a wrong partial refused and
blamed ([8eb36d31...](https://stellar.expert/explorer/testnet/tx/8eb36d3151923154b5d635e1717f4c2a148161331ebc1edaddca31c9a873f82b))
and the registry's manager failing to `rotate_key` a bound id with a proof for a key of its own
([f13099c0...](https://stellar.expert/explorer/testnet/tx/f13099c0a51324b7d28ae2eca0493d876cc12ca1232e2ebf9147be6de4d57b73));
a guardian killed after its commitment and blamed by `pop_restart`, and both guardian guides from
`init` to a published trail, ran on earlier builds too ([docs/EVIDENCE.md](docs/EVIDENCE.md), sections 4 to 8).

In every run above the three guardians were three accounts on one machine: that
shows the protocol, not separate operators; the key ceremony, the first warrant and the guardian swap in [Guardians](#guardians) are the exceptions. Earlier runs, including
`OutOfScope` and `BadProof`, are in [docs/EVIDENCE.md](docs/EVIDENCE.md). The recorded `--full` run ends with `npm run verify` counting 32 facts (30 ok, the 2
expected warnings: guardian 2 suspended and its `WrongPoint` violation, 0 failed), and its offline replay counts the same.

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
| Deviations in a delivery become on-chain violations | `WrongPoint` above; `OutOfScope` and `BadProof` in [docs/EVIDENCE.md](docs/EVIDENCE.md); `npm run demo -- --rogue label`; contract tests | Works |
| A trail left unrevealed past its notice date shows on chain as `LATE`; notice moves only by a new order two guardians approve | Transactions above; `npm run demo -- --full` | Works |
| Until the notice date a court order's text is sealed to each guardian, and only a salted commitment is public | `npm run verify` shows it sealed, then checks the published text and salt against the commitment; `orders.test.ts`, `sealed-order.test.ts`; the guide cycle on testnet ([docs/EVIDENCE.md](docs/EVIDENCE.md)) | Works; a guardian can still warn the target ([docs/THREAT_MODEL.md](docs/THREAT_MODEL.md)) |
| Some accounts keep a standing compliance key while others sit behind warrants, in one token | `npm run demo` (Carol under the compliance desk); `testnet-mixed` test | Works |
| The quorum passes the proof of possession of our #983 fix without assembling the key | `npm run demo:pop`; three `npm run guardian` processes on testnet ([docs/EVIDENCE.md](docs/EVIDENCE.md)); `src/test/pop.rs`, `src/test/rfc9591.rs`, `packages/core/test/pop.test.ts`, `packages/guardian/test/pop.test.ts`, vectors `pop-v2.json`, `pop-v1.json` and RFC 9591's own (`rfc9591-e5.json`) | Works |
| A signer that goes silent in the proof of possession is blamed, and the other two finish | `pop_restart` on testnet ([docs/EVIDENCE.md](docs/EVIDENCE.md)); `src/test/review.rs`, `packages/guardian/test/pop.test.ts` | Works |
| A bad or silent DKG dealer is disqualified; the other two make the key | `src/test/dkg.rs`, `src/test/review.rs`, `complaint.test.ts`, `dkg-timeout.test.ts`, `dkg-deadlines.test.ts`; `npm run dkg-failures` on testnet ([docs/EVIDENCE.md](docs/EVIDENCE.md)) | Works (on testnet: a complaint answered and decided, on the current build too, and both one-day deadlines called on Dec 17 and, on the current build, on Dec 22) |
| The contract's Grumpkin arithmetic agrees with a reference library | `cargo test --release` in `contracts/warrant-diff` (against `ark-grumpkin`) | Works |
| Nobody ever held the whole key | **Not provable from outside.** The protocol never needs it, but nothing public can show that it was never assembled | Stated, not proven |

## For a regulated issuer

**Who monitors.** The regulated intermediary that builds a customer's transfer (an exchange, a bank, a custodian) knows the amount whatever the auditor key, and monitors it. The issuer keeps its own anti-money-laundering duties (the US GENIUS Act has it monitor and report suspicious transactions itself, [Sec. 4(a)(5)(A)(iii)](https://www.govinfo.gov/content/pkg/PLAW-119publ27/pdf/PLAW-119publ27.pdf#page=11)): under the Warrant key it still sees what the chain shows everyone, including the sender and recipient of every transfer, and accounts whose amounts it must watch continuously stay under its standing compliance key (mixed mode, below). Warrant removes the issuer's own reading of amounts and balances on the other accounts, not the intermediary's monitoring.

**Mixed mode.** One token can have several auditor ids. Accounts a regulated intermediary serves go under the Warrant key; self-custodied accounts, which nobody else monitors, stay under a standing compliance key of the issuer, with continuous monitoring, clawback and the auditor-side disclosure proofs (D-auditor). Under the Warrant key the issuer sees what the chain shows everyone, and the amounts and balances of confidential transfers only through a warrant: continuous monitoring there is not available, by design.

- **Freeze yes, seize no.** Freezing an account is a token role that needs no auditor key; seizing from one account or wiping its balance (both through OpenZeppelin's clawback) needs a proof made with the whole key, so it is not available under the quorum.
- **US payment stablecoins: not today.** The US GENIUS Act lets a permitted issuer issue payment stablecoins "only if the issuer has the technological capability to comply, and will comply, with the terms of any lawful order" ([Sec. 4(a)(6)(B)](https://www.govinfo.gov/content/pkg/PLAW-119publ27/pdf/PLAW-119publ27.pdf#page=12)), and a lawful order is one that "requires a person to seize, freeze, burn, or prevent the transfer of payment stablecoins" ([Sec. 2(16)](https://www.govinfo.gov/content/pkg/PLAW-119publ27/pdf/PLAW-119publ27.pdf#page=3)); a foreign issuer whose stablecoin is offered in the US needs the same capability (Sec. 3(b)(2)). Under a Warrant key the issuer can still freeze and block, but not seize or burn from one account, and an order can name any account, so mixed mode does not solve it: such an issuer cannot put accounts under a Warrant key as it stands. The first fit is issuers outside that regime, such as tokenized real-world assets and non-US issuers not offered in the US; whether Remura's pilot is one is a legal question we do not answer. Clawback under a warrant is future work, not designed yet.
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
their own computer with their own testnet account: Sec.Esp, a person from outside
the project whom the author invited, and kristen and Arthur, two friends of the author.
The three wrote no code for Warrant and are not team members; this is a solo entry.
The author held seat 1 until Dec 23, 2026 and holds none now. Each of the three signed, with the guardian account, a text naming their GitHub account, and posted it from there ([issue 1](https://github.com/otavioturatti/warrant/issues/1)): `npm run guardian-proofs` checks both. It does not prove separate computers, nor that they do not know each other. [reference/testnet.json](reference/testnet.json)
names their contract, deployed on Dec 22, 2026 with the pinned build
`warrant-dec20`; the transparency page lists it first. The key ceremony ran
the same day between the author, kristen and Arthur, each on their own computer, with no complaint: the third
confirmation made the key and wrote it into the registry
([transaction](https://stellar.expert/explorer/testnet/tx/7031d3198cb586676cc36e4bf53b6baf53069c75b52c11d38a87b50b7d4001f9)),
and `npm run verify -- --reference` checked 12 facts, all ok ([docs/EVIDENCE.md](docs/EVIDENCE.md), section 18); it checks 49 now, all ok (Dec 23).
The first instance of those three, deployed on Dec 18 with `warrant-rfc9591`, made a key the same way (section 15).
On Dec 23 the instance served its first warrant: an authority of testnet fiction asked for one confidential
transfer of 42.5 XLM made under that key; guardians 1 (then the author) and 3 approved and delivered from their own computers,
the authority's opening matched the 42.5 XLM sent, guardian 1's command published the trail at the notice date,
and `npm run verify` accepts the authority's evidence package with 0 violations ([docs/EVIDENCE.md](docs/EVIDENCE.md), section 19).
Later that day the author left the seat: kristen proposed, Arthur approved, and in 7 min 20 s the shares were dealt again to the three guardians above, with the same key, no registry call and nothing sent by the author ([third confirmation](https://stellar.expert/explorer/testnet/tx/7a90aa3757e737237b8bd6d8512a67aa14dee829658e0b61629e7dbb2d6330c1); section 21). Then Sec.Esp and kristen approved a second warrant ([opening](https://stellar.expert/explorer/testnet/tx/123e012448048c47b18b85d595fd8f3bb747265e531a97b4265c157d4dd1877f)) and opened that same transfer, made before Sec.Esp was a guardian: again 42.5 XLM (section 22). The guardian command erases a departed guardian's old share, but nobody outside can check that it did ([docs/THREAT_MODEL.md](docs/THREAT_MODEL.md)).

What the guardian command reads, writes and contacts: [packages/guardian](packages/guardian/README.md). What a guardian's agreement could say (pay, response times, custody of the share), a proposal nobody has signed: [docs/GUARDIAN-TERMS.md](docs/GUARDIAN-TERMS.md).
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
   illustrative, not legal advice. Recorded runs used three accounts on one machine, except the key ceremonies and the first warrant of the reference instance.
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
   those circuits need one prover with the whole key (use mixed mode). Only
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
    with each network. An honest warrant of one transfer cost 4.12 to 7.80 XLM
    on the testnet, an estimated 1.85 to 1.98 XLM on the mainnet; keeping the
    current wasm alive 30 more days, shared by every instance of the build,
    would cost 213.21 XLM on the testnet and about 27.6 XLM on the mainnet.
    On Dec 22, 2026 testnet rent made the reference instance's last key
    confirmation charge 707.25 XLM, past the 32-bit fee field, so the command
    sends such a call as a fee bump from the same signer; on Dec 23 the wasm
    to 90 days simulated at 37.9 XLM ([docs/EVIDENCE.md](docs/EVIDENCE.md), section 18).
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
