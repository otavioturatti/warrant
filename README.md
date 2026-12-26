# Warrant

A court asks for the amount of one transfer. On a confidential token, the key that answers can read every transfer of every holder. **Warrant splits that key among three guardians, and two of them, answering a warrant, open only the transfers it names.**

For example (illustrative), a fund's shares are a confidential token on Stellar. A law firm and an audit firm, two of the three guardians, each check the court's order and approve. That transfer opens, the others stay closed, and the request, the votes and the deliveries stay on the ledger.

- **Why it is needed.** OpenZeppelin's Confidential Tokens encrypt every amount to a single auditor key. Their [specification](https://github.com/OpenZeppelin/stellar-contracts/blob/a3725b841f2209cb686e7597258b71e852c928f1/packages/confidential/docs/selective-disclosure/README.md) says: "The auditor key cannot decrypt one transfer without being able to decrypt all of them."
- **What the issuer gains.** No single key, stolen or misused, reads every holder, and holders can see on chain how many warrants were filed and how the guardians voted.
- **What it gives up.** Reading those accounts at will, and seizing funds from them (freezing still works).
- **What it cannot prevent.** Two guardians who collude can open everything. The key is designed never to be assembled, but nobody can prove from outside that it never was.

## Try it

**In your browser, nothing to install:** [open one transfer yourself](https://otavioturatti.github.io/warrant/#try), as the court and two guardians (real cryptography, no chain). The [same page](https://otavioturatti.github.io/warrant/) shows the recorded warrants. [The video](https://youtu.be/2mzx0N8ev48) takes 2 min 37 s.

**From a clone:** Node 22.12 or newer, npm and git; no Rust, Docker, secret or wallet.

```
git clone https://github.com/otavioturatti/warrant.git && cd warrant
npm ci
npm run judge             # about a minute, no network: rechecks the recorded run
npm run demo              # 6 to 8 minutes: the whole story on testnet, a cheating guardian included
npm run verify -- --reference   # read-only: rechecks the instance held by three people
```

`npm test` runs 743 tests, `npm run test:repo` runs 68 repository checks and `cargo test --release` runs 130 contract tests (a few skip by system). Every command, and how to check each claim: [docs/REFERENCE.md](docs/REFERENCE.md).

Built for Stellar Hacks: Full Orbit (December 2026). Testnet only.

## Who it is for

**The issuer of a tokenized real-world asset whose holders are served by regulated intermediaries.** The bank, exchange or custodian already knows its customers' transfers. The issuer needs an amount only when a court, a supervisor or an auditor asks. An issuer that must see every balance should use OpenZeppelin's permissioned profile instead ([docs/MARKET.md](docs/MARKET.md#where-openzeppelin-points-the-other-way)).

- **To adopt it:** one role grant on the auditor registry, no change to the token's contracts, and three guardians from outside the issuer's team, such as a law firm, an audit firm and a university lab ([docs/ADOPTION.md](docs/ADOPTION.md), [proposed terms](docs/GUARDIAN-TERMS.md), signed by nobody yet). Accounts are assigned by auditor id: an account cannot change id later, and a rule on who may pick which id needs a hook in the token that Warrant does not ship.
- **What it costs:** by the ranges we propose, US$18,000 to 72,000 a year for three seats, plus US$600 to 3,000 per court order. The network adds an estimated 1.85 to 1.98 XLM per warrant on mainnet; rent varies: one testnet setup transaction paid 707.25 XLM ([a year, itemized](docs/MARKET.md#what-a-year-costs), [docs/COSTS.md](docs/COSTS.md)).

**Why now.** SDF's meeting notes summarize Alex Voto's view, SDF's senior product manager of privacy ([Aug 6, 2026](https://developers.stellar.org/meetings/2026/08/06)): the auditor key should "only answer scoped requests when a regulator compels one". Warrant makes that scope part of the opening. Today's market is small: Remura's pilot, the only public mainnet deployment we found of these contracts, had two confidential transfers on Dec 11, 2026.

**No issuer has adopted it.** On Dec 26, 2026 we asked four companies that tokenize assets; none has answered yet.

**A security firm offers to be a guardian.** At our request, Leonardo Grilo, owner of the information security consultancy [GCSI](https://www.gcsi.com.br), [commented in public](https://www.linkedin.com/feed/update/urn:li:ugcPost:7541551269056970752?commentUrn=urn%3Ali%3Acomment%3A%28ugcPost%3A7541551269056970752%2C7542563013699014656%29) that shared custody "makes much more sense" than one person holding the key, and that GCSI is available as a guardian. It is an offer, not a contract. He names three things to validate; [our answers](docs/MARKET.md#what-a-practitioner-told-us). For such a firm the seat would be a new paid service, at a [proposed US$500 to 2,000 a month](docs/GUARDIAN-TERMS.md#pay) plus a fee per order. What counts against us: [docs/MARKET.md](docs/MARKET.md).

## What is new

What is new in Warrant is the deployment, not the cryptography. The techniques are known. We did not find them combined elsewhere on Stellar (searched December 2026):

- **A quorum as the auditor key of OpenZeppelin's Confidential Tokens**, with openings identical to the SDK's and no change to the token.
- **One warrant, one scope.** A guardian that slips another transfer into its official delivery is recorded on chain and suspended once that delivery is published.
- **Guardians replaced, same key.** [It happened on the reference instance](#guardians).
- **Reusable.** A draft [Stellar Ecosystem Proposal](docs/sep/sep-draft-quorum-auditor-key.md), and a [second use](examples/sealed-records/README.md) of the same contract.

The closest relatives (Concordium, ARLEAS, Silent Protocol, CipherProtocol, MPC custody): [docs/PRIOR_ART.md](docs/PRIOR_ART.md).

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

**What an opening reveals:** the amount, and also the sender's balance right after the transfer, with the blinding factors. That is OpenZeppelin's auditor format. Transfers made before adoption stay readable by the old key.

**What the violations deter:** using the official delivery to hand over more than the warrant names (`OutOfScope`, `WrongPoint`, `BadProof`). A part or a share leaked through a side channel is undetectable.

[Step by step](docs/REFERENCE.md#how-each-step-works). What is proven and what is not: [docs/PROTOCOL.md](docs/PROTOCOL.md), [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md).

## What runs on testnet today

The current build ran end to end on Dec 20, 2026, on contracts byte-identical to Remura's on mainnet, which Remura identifies as OpenZeppelin v0.8.0:

| What | Transaction |
|---|---|
| The key ceremony ends: the group key enters the unmodified registry | [05e0b422...](https://stellar.expert/explorer/testnet/tx/05e0b422cefe67c9a4665767f139741ac24a798b6f49bbb7e519e5138ee5868c) |
| A real confidential transfer (25 XLM) under the quorum key | [07470316...](https://stellar.expert/explorer/testnet/tx/07470316cf2d37303432795068f1bd716d9cf1d6b60247e6e4670dc02ed36beb) |
| A warrant for it; two guardians deliver, and the amount matches the sender's wallet | open [6a41a474...](https://stellar.expert/explorer/testnet/tx/6a41a474aebfb068e75665aee1c073489cbf7e21ba6f1c72bedfa9586236bde7), deliver [359546f2...](https://stellar.expert/explorer/testnet/tx/359546f2905d2b2f26f26f42a6d3edc7d002e3d8a8ec059daf7ce7b75ed94173), [b58bac56...](https://stellar.expert/explorer/testnet/tx/b58bac5637f211b79990cd4974158871ddac37057fd5c1882abffcf9ae60c5f4) |
| A cheating guardian's extra item becomes a violation and suspends it | [c1c6a893...](https://stellar.expert/explorer/testnet/tx/c1c6a8935654c87292359763955d74b734d0758b298168cfe97a9b638d41c911) |

[Every step](docs/REFERENCE.md#the-recorded-run-of-the-current-build). Every earlier run: [docs/EVIDENCE.md](docs/EVIDENCE.md).

## Guardians

The [reference instance](reference/testnet.json) is held by three different people, each running `npm run guardian` on their own computer with their own testnet account: Sec.Esp, a person from outside the project whom the author invited, and kristen and Arthur, two friends of the author. The three wrote no code for Warrant and are not team members; this is a solo entry. Each posted a signed proof from their GitHub account ([issue 1](https://github.com/otavioturatti/warrant/issues/1), checked by `npm run guardian-proofs`). That proves neither separate computers nor that they are strangers.

| What they did, Dec 22 and 23, 2026 | Transaction |
|---|---|
| Key ceremony between the author, kristen and Arthur | [7031d319...](https://stellar.expert/explorer/testnet/tx/7031d3198cb586676cc36e4bf53b6baf53069c75b52c11d38a87b50b7d4001f9) |
| Warrant 1: two guardians opened one transfer of 42.5 XLM; the amount matched | [docs/EVIDENCE.md](docs/EVIDENCE.md), section 19 |
| The author left the seat to Sec.Esp; same key | [7a90aa37...](https://stellar.expert/explorer/testnet/tx/7a90aa3757e737237b8bd6d8512a67aa14dee829658e0b61629e7dbb2d6330c1) |
| Warrant 2: Sec.Esp and one other opened that same transfer, made before the swap | [6bd1df2c...](https://stellar.expert/explorer/testnet/tx/6bd1df2cfc438ae1ecb41b4d2e966edd02370b83f86c8549c339de3b78368b77) |

How a guardian sets up: [packages/guardian](packages/guardian/README.md).

## For a regulated issuer

- **Mixed mode.** One token can have several auditor ids. Accounts an intermediary serves go under the Warrant key; self-custodied accounts stay under the issuer's own key, with monitoring and clawback. When both sides are under Warrant the issuer reads no amount without a warrant; when one side is under its own key, it still reads that transfer. Sender, receiver and time are always public.
- **US payment stablecoins: not today.** The GENIUS Act asks for the capability to seize, which needs a proof made with the whole key.
- **Tipping off.** The scope and the order's text stay sealed until a **notice date**. A guardian must read the order, so a dishonest one can still warn the target. An instance can also run without a public trail (`public_trail: false`).

Duties, personal data and unresponsive guardians: [docs/ISSUERS.md](docs/ISSUERS.md).

## Limits, stated plainly

1. **Testnet only**, with a fictional authority, and **no external audit** ([internal reviews](docs/INTERNAL_REVIEW.md)).
2. **Two colluding guardians open anything**, and a leak outside the contract leaves no trace.
3. **A guardian that left keeps an old share**, which still works together with another old one, for good ([docs/KEY_LIFECYCLE.md](docs/KEY_LIFECYCLE.md)).
4. **No clawback and no continuous monitoring** under a Warrant key.
5. **With the v0.8.0 registry, its admin can take the key back** unless it renounces. Our fix is a [draft pull request](https://github.com/OpenZeppelin/stellar-contracts/pull/1066), not reviewed yet ([upstream/openzeppelin-983](upstream/openzeppelin-983/README.md)).

All 14, in full: [docs/REFERENCE.md](docs/REFERENCE.md#limits-stated-plainly).

## Prior work and pre-existing code

All code and documentation here was written from Dec 15, 2026, inside the event's build period. Not ours: the confidential-token SDK, vendored unmodified from `brozorec/stellar-confidential-token-sdk` (MIT, a personal repository marked not audited); the OpenZeppelin v0.8.0 wasm, read from Remura's mainnet contracts; and what [REUSE.md](REUSE.md) lists, with how the first commits were made.

Built with an AI coding assistant (Claude), directed and reviewed by the author.

[Mandacaru](https://github.com/otavioturatti/mandacaru/tree/0bb5e4031e8e06ebc8bd5c65eab7b78a3d9479ba), the author's earlier project, won the Zero-Knowledge & Privacy track of the Latam Caatinga Bounties: the [escrow](https://stellar.expert/explorer/public/contract/CC7XCUXD2NHDEAFMQ3NPC5346G25HF6RVR2DZHLB6CUFL33XMQAK23XF) [released the prize](https://stellar.expert/explorer/public/tx/5e65ff24fa5a57e217a99ec38c83a2f359821ada3cf3eef057a4e93c9b52075b) to the author's wallet `GAXU7BFY5HDIBEBUS2E5C3ZXJYMJMOISVDCMGLXTCHK5QZEHMTRWCRW4` (`npm run prior-work-prize` checks it). No code from it is reused (`npm run prior-work-check`).

## License and security

MIT: [LICENSE](LICENSE). How to report a vulnerability: [SECURITY.md](SECURITY.md).
