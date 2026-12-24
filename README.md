# Warrant

Warrant splits the auditor key of a confidential token on Stellar among three guardians, so that two of them, answering a warrant, open only the transfers it names.

**In one minute.**

- **The problem.** OpenZeppelin's Confidential Tokens for Stellar hide transfer amounts from the public, and encrypt every one of them to a single auditor key. Their [specification](https://github.com/OpenZeppelin/stellar-contracts/blob/a3725b841f2209cb686e7597258b71e852c928f1/packages/confidential/docs/selective-disclosure/README.md) says: "The auditor key cannot decrypt one transfer without being able to decrypt all of them. There is no cryptographic enforcement that the auditor disclose only what was asked for."
- **An example** (illustrative). A court asks a fund for the amount of one transfer of its shares. Today the fund can hand over that one amount, but with a key that reads every holder's every transfer, whenever it likes. With Warrant, a law firm and an audit firm check the order and approve, and that one transfer opens: its amount, and the sender's balance right after it. The others stay closed, and the request, the votes and the deliveries stay on the ledger.
- **What the issuer gains.** From then on, no single key, stolen or misused, reads every holder. An order wider than it should be is checked by two outsiders before anything opens. And holders can see on a public ledger how many warrants were filed, by which authority, and how the guardians voted.
- **What it gives up.** Reading those accounts at will, and seizing funds from them (freezing still works). Today that rules out a US payment stablecoin.
- **What it cannot prevent.** Two guardians who collude can open everything. The key is designed never to be assembled, but nobody can prove from outside that it never was.

## Try it

**In your browser, nothing to install:** [open one transfer yourself](https://otavioturatti.github.io/warrant/#try), as the court and two guardians (real cryptography, no chain in that part). The [same page](https://otavioturatti.github.io/warrant/) shows every recorded testnet warrant, each step linked to stellar.expert. Or watch [the video](https://youtu.be/2mzx0N8ev48) (2 min 37 s).

**From a clone:** Node 22.12 or newer, npm and git; no Rust, no Docker, no secret, no wallet.

```
git clone https://github.com/otavioturatti/warrant.git && cd warrant
npm ci
npm run judge             # about a minute, no network: replays and rechecks the recorded run, and says what each check proves
npm run judge -- --live   # adds read-only checks of the testnet and of Remura's mainnet contracts
npm run demo              # 6 to 8 minutes: the whole story on testnet with fresh accounts, a cheating guardian included
npm run verify -- --reference   # read-only: rechecks the instance held by three people
npm test                  # every package, the page and the example, no network
```

On Dec 24, 2026, `npm test` runs 743 tests (775 in the runner's count, with subtests) and `npm run test:repo` runs 68 repository checks; 4 skip on Linux and 9 on Windows, where they need another system's keystore or Unix file modes. `cargo test --release` runs 130 contract tests and ignores 7. Every other command is in [docs/REFERENCE.md](docs/REFERENCE.md).

Built for Stellar Hacks: Full Orbit (December 2026). Testnet only.

## Who it is for

**The issuer of a tokenized real-world asset whose holders are served by regulated intermediaries.** The intermediary (a bank, an exchange, a custodian) builds each customer's transfer, so it already knows the amount, monitors it and keeps the record of who owns what. The issuer needs an amount only when a court, a supervisor or an auditor asks. An issuer that must see every balance itself, for its register of holders or for its rules, should use OpenZeppelin's permissioned profile instead ([docs/MARKET.md](docs/MARKET.md#where-openzeppelin-points-the-other-way)).

- **What adoption takes:** one role grant on the auditor registry, no change to the token's contracts, and three guardians under contract. Replacing the key of the current auditor id covers every account under it. A second id covers only the accounts that register under it: an account cannot change id later, and a rule on who may pick which id needs a hook in the token that Warrant does not ship.
- **What it costs:** mostly the guardians. By the ranges we propose, US$18,000 to 72,000 a year to keep three seats ready, plus US$600 to 3,000 per court order (three reviews). The network adds an estimated 1.85 to 1.98 XLM per warrant on mainnet. Storage rent moves with the network: one transaction of the reference instance's key ceremony paid 707.25 XLM on the testnet, where the others paid 2.93 ([a year, itemized](docs/MARKET.md#what-a-year-costs), [docs/COSTS.md](docs/COSTS.md)). The evidence for all of this, and what counts against it: [docs/MARKET.md](docs/MARKET.md).
- **Who the guardians are:** a law firm, an audit firm, a university lab or a digital-rights group; people outside the issuer's team ([proposed terms](docs/GUARDIAN-TERMS.md), signed by nobody yet).

**No issuer has adopted it, and we have asked none.** Leonardo Grilo, owner of the Brazilian information security consultancy [GCSI](https://www.gcsi.com.br), told us he would split the key's custody, and that compliance "looks by sampling" (translated from Portuguese, cited with his permission; [in full](docs/MARKET.md#what-a-practitioner-told-us)).

## Why now

- **The need is stated by those who build the standard.** SDF's meeting notes summarize Alex Voto's view, SDF's senior product manager of privacy ([Aug 6, 2026](https://developers.stellar.org/meetings/2026/08/06)): the auditor key "should sit unused inside an MPC or TEE custody setup (think Utila or Fireblocks, not a Freighter wallet) and only answer scoped requests when a regulator compels one". Custody protects the key from theft; whoever controls it can still have it read everything. Warrant makes the scope part of the opening.
- **The first deployment plans to open single transfers, with a key that reads all.** Remura's remittance pilot is the only public mainnet deployment we found of these contracts. Its [SCF #44 submission](https://communityfund.stellar.org/submissions/recCJsvZpqeNpRztT), marked as awarded, plans a way to reveal "one specific transfer, and only that one", and also a compliance dashboard that decrypts with the auditor's viewing key. Warrant could stand behind the first; it is at odds with reading at will through the second. Remi, the company, is an operator, not the issuer described above, and has no relationship with us ([what its pilot would gain and give up](docs/MARKET.md#what-remuras-pilot-would-gain-and-give-up)).
- **Earlier is cheaper.** Transfers made before adoption stay readable by the old key. The market is small today: that pilot had two confidential transfers, on Dec 11, 2026.

## What is new

What is new in Warrant is the deployment, not the cryptography: threshold decryption, distributed key generation and warrants with a public record are known, each cited in [docs/PRIOR_ART.md](docs/PRIOR_ART.md). What we did not find elsewhere on Stellar (searched December 2026) is their combination on a token format already live:

- **A quorum as the auditor key of OpenZeppelin's Confidential Tokens**, with openings identical to the SDK's `auditTransfer`, adopted without changing the token, and with no network or chain of its own.
- **One warrant, one scope.** A guardian that slips another transfer into its official delivery is recorded as a violation on chain and suspended once that delivery is published.
- **Guardians replaced, same key.** Two guardians approve, the shares are dealt again, and the contract checks every step ([it happened on the reference instance](#guardians)).
- **Reusable.** A draft [Stellar Ecosystem Proposal](docs/sep/sep-draft-quorum-auditor-key.md) specifies it, and [examples/sealed-records](examples/sealed-records/README.md) runs the same contract as the key of a sealed register of aid beneficiaries (all fictitious).

## Prior art

The closest relatives: **Concordium's privacy guardians** (same social design, to reveal who holds an account), **ARLEAS** (warrants with a public record), **Silent Protocol** (the same mechanism on Ethereum, for a target's whole account), **CipherProtocol** (the same cryptographic core on Stellar, for an encrypted order book) and **MPC custody** (Fireblocks, Utila: a key that signs). Sources and differences: [docs/PRIOR_ART.md](docs/PRIOR_ART.md).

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

Each guardian computes its part from its share, encrypts it to the authority and attaches a proof that it is the right one; anyone can check it. Two parts combine into what opens that transfer, exactly as the SDK's `auditTransfer` opens it with the whole key.

**What an opening reveals:** the amount, the sender's balance right after the transfer with its blinding factor, and the blinding of the transfer commitment. That is OpenZeppelin's auditor format. Transfers made before adoption stay readable by the old key.

**What the violations deter:** using the official delivery to hand over more than the warrant names (`OutOfScope`, `WrongPoint`, `BadProof`). A part or a share leaked through a side channel is undetectable, and a guardian that delivers less than it should brings no violation: `npm run verify` warns of it.

Step by step, with who is blamed in the key ceremony: [docs/REFERENCE.md](docs/REFERENCE.md#how-each-step-works). What is proven and what is not: [docs/PROTOCOL.md](docs/PROTOCOL.md), [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md).

## What runs on testnet today

The current build ran end to end on Dec 20, 2026, on a token, registry and verifier whose wasm is byte-identical to Remura's mainnet contracts, which Remura identifies as OpenZeppelin v0.8.0:

| What | Transaction |
|---|---|
| Three guardians run the DKG; the third confirmation writes the group key into the unmodified registry | [05e0b422...](https://stellar.expert/explorer/testnet/tx/05e0b422cefe67c9a4665767f139741ac24a798b6f49bbb7e519e5138ee5868c) |
| A real confidential transfer (25 XLM) under the quorum key | [07470316...](https://stellar.expert/explorer/testnet/tx/07470316cf2d37303432795068f1bd716d9cf1d6b60247e6e4670dc02ed36beb) |
| The warrant for it; two guardians deliver; the authority's opening equals the sender's wallet and `C_transfer` | open [6a41a474...](https://stellar.expert/explorer/testnet/tx/6a41a474aebfb068e75665aee1c073489cbf7e21ba6f1c72bedfa9586236bde7), deliver [359546f2...](https://stellar.expert/explorer/testnet/tx/359546f2905d2b2f26f26f42a6d3edc7d002e3d8a8ec059daf7ce7b75ed94173), [b58bac56...](https://stellar.expert/explorer/testnet/tx/b58bac5637f211b79990cd4974158871ddac37057fd5c1882abffcf9ae60c5f4) |
| Nobody publishes at the new date: `LATE` recorded by anyone while the scope is still sealed | [eb32427e...](https://stellar.expert/explorer/testnet/tx/eb32427ed961d93f71c046758bafb53157310b554118bdfe9ee90e1e21534298) |
| Scope revealed; guardian 2's extra item becomes a `WrongPoint` violation and suspends it | reveal [d67874d7...](https://stellar.expert/explorer/testnet/tx/d67874d76c62cf64d61d0c691526b5233467f2a6e515075e615de1735eccbdda), publish [c1c6a893...](https://stellar.expert/explorer/testnet/tx/c1c6a8935654c87292359763955d74b734d0758b298168cfe97a9b638d41c911) |

The other steps, 14 claims with the way to check each one alone, and every earlier run: [docs/REFERENCE.md](docs/REFERENCE.md#claims-and-how-to-check-each-one), [docs/EVIDENCE.md](docs/EVIDENCE.md).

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

How a guardian sets up and what each command does: [docs/REFERENCE.md](docs/REFERENCE.md#the-guardian-command), [packages/guardian](packages/guardian/README.md).

## For a regulated issuer

- **Mixed mode.** One token can have several auditor ids. Accounts a regulated intermediary serves go under the Warrant key; self-custodied accounts, which nobody else monitors, stay under the issuer's own key, with continuous monitoring and clawback. When both sides are under Warrant the issuer reads no amount without a warrant; when one side is under its own key, it still reads that transfer. Who sent, who received and when is always public.
- **US payment stablecoins: not today.** The GENIUS Act, in effect no later than Jan 18, 2027, asks for the capability to comply with orders to "seize, freeze, burn, or prevent the transfer" ([Sec. 2(16) and 4(a)(6)(B)](https://www.govinfo.gov/content/pkg/PLAW-119publ27/pdf/PLAW-119publ27.pdf#page=3)), and seizing from one account needs a proof made with the whole key.
- **Tipping off.** The scope and the court order's text stay sealed until the **notice date**, which the authority can move under a new order two guardians approve. A guardian must read the order, so a dishonest one can still warn the target. A regime that forbids ever telling the customer needs an instance without a public trail (`public_trail: false`).
- **An order by account and period** becomes one warrant per 8 transfers; no command splits it yet.

Options, duties, personal data and who answers to the court if the guardians fail: [docs/ISSUERS.md](docs/ISSUERS.md), [docs/ADOPTION.md](docs/ADOPTION.md).

## Limits, stated plainly

1. **Testnet only**, with a fictional authority, and **no external audit**: the internal reviews are in [docs/INTERNAL_REVIEW.md](docs/INTERNAL_REVIEW.md).
2. **Two colluding guardians open anything**, and a leak outside the contract leaves no trace.
3. **A guardian that left keeps an old share**, which still works together with another old one, for good ([docs/KEY_LIFECYCLE.md](docs/KEY_LIFECYCLE.md)).
4. **No clawback and no continuous monitoring** under a Warrant key.
5. **With the v0.8.0 registry, its admin can take the key back** unless it renounces. Our fix is a [draft pull request](https://github.com/OpenZeppelin/stellar-contracts/pull/1066), not reviewed yet ([upstream/openzeppelin-983](upstream/openzeppelin-983/README.md)).

All 14, in full: [docs/REFERENCE.md](docs/REFERENCE.md#limits-stated-plainly).

## Prior work and pre-existing code

All code and documentation here was written from Dec 15, 2026, inside the
event's build period (first commit: 2026-12-15 17:27 UTC). The work started locally on Dec 15 and the first four commits were made together, in one batch; the repository on GitHub was created on Dec 17. Not ours: the
confidential-token SDK, vendored unmodified from `brozorec/stellar-confidential-token-sdk`
at `aad1706` (MIT, a personal repository marked not audited); the OpenZeppelin v0.8.0 wasm, read from Remura's mainnet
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

## License, reuse, security

- Warrant is MIT: [LICENSE](LICENSE).
- What is reused and from where: [REUSE.md](REUSE.md).
- How to report a vulnerability: [SECURITY.md](SECURITY.md).
