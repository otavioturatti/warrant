# What Warrant costs

Measured on 2026-12-20 (UTC) on the Stellar testnet, and estimated the same day
for the mainnet, read-only. The current build is the one pinned as
`warrant-dec20` (sha256 `a5717a36...`, 119,638 bytes). Not every step has
been measured on it yet: each run below names its build, and the figures of the
builds measured on other days stay in their evidence files. 1 XLM is
10,000,000 stroops.

- **Testnet, measured.** Every testnet figure is the `feeCharged` of a real
  transaction, read back from the chain. On `warrant-dec20`: the
  `npm run demo -- --full` run recorded in [fixtures/demo](../fixtures/demo/README.md)
  at 14:33 UTC on Dec 20, and the three guardian processes of
  [testnet-pop-guardians-dec20-first.json](../contracts/warrant/evidence/testnet-pop-guardians-dec20-first.json) at 11:14 UTC on
  Dec 20, in which the operator uploaded this build's wasm, deployed a first
  instance, and the guardians made the key and proved possession of it. On
  `warrant-phase4` (sha256 `a165917f...`, 89,194 bytes), on Dec 16, 2026: the
  `npm run demo:pop` run
  ([contracts/warrant/evidence/testnet-pop.json](../contracts/warrant/evidence/testnet-pop.json))
  at about 07:20 UTC, the three guardian processes of
  [testnet-pop-guardians.json](../contracts/warrant/evidence/testnet-pop-guardians.json)
  at 15:29 UTC, and the silent guardian of
  [testnet-pop-silent.json](../contracts/warrant/evidence/testnet-pop-silent.json)
  from 15:34 to 16:37 UTC; they are what this page has for a warrant in
  `Bound` mode, for 30 more days of an instance and of the wasm, and for
  `pop_restart`.
- **Mainnet, simulated.** `npm run costs` reads the fee settings of both
  networks, recomputes each of those 112 testnet transactions from its
  resources and storage changes (the rent of all 112 comes out to the stroop),
  and prices the same changes with the mainnet's settings; it also simulates
  on the public mainnet RPC, unsigned, the upload of the current pinned wasm
  and the `grant_role` that adoption needs on Remura's registry. Nothing was
  signed or sent on the mainnet. Its output, with every transaction, is
  [contracts/warrant/evidence/costs-mainnet.json](../contracts/warrant/evidence/costs-mainnet.json).

Fees on Stellar are not fixed prices: most of a Warrant fee is rent, and the
rent rate follows the size of each network's state (next sections). So this
page gives ranges, not exact numbers. The testnet's rate was 7,685 stroops
per KB at 15:36 UTC on Dec 20, against 4,125 to 4,142 on the morning of Dec 16, and the
current wasm is 34% larger than the one of `warrant-phase4`: most of the
difference between a figure of Dec 16 and one of Dec 20 comes from those two.

## Summary

Testnet: the low end is the lowest fee a run paid; the high end is the
highest a run paid or would pay for the same changes at the testnet's rent
rate of 15:36 UTC on Dec 20. Mainnet: the range of the recomputation (see "How the
mainnet figures are made").

| What | Who pays | Testnet, XLM | Mainnet, XLM | How often |
|---|---|---|---|---|
| Upload the Warrant wasm | anyone | 20.74 to 49.51 | about 110.4 (the upload must offer 126.96) | once per network, shared by every issuer |
| Adopt: deploy an instance from a live wasm, then `grant_role` (v0.8.0 registry) or `bind_auditor` (#983 registry) | issuer | 0.72 to 1.22 | 0.32 to 0.35 | once |
| Create the key: the nine DKG transactions | guardians | 1.04 to 3.98 | 0.45 to 0.85 | once per key |
| Proof of possession of the key (#983 registry only): two commitments, two responses | the two signing guardians | 0.61 to 1.02 | 0.23 to 0.33 | once per key |
| Register an authority: its key with a proof of possession, endorsed by two guardians | authority, guardians | 0.46 to 0.90 | 0.11 to 0.12 | once per authority |
| One honest warrant of one transfer: open, two approvals, two deliveries, scope revealed, two publications | authority, guardians | 4.12 to 7.76 | 1.85 to 1.98 | per warrant |
| Move the notice date: the authority's request and two votes | authority, guardians | 0.86 to 0.87 | 0.16 to 0.18 | per extension |
| `challenge_item`: the contract recomputes one published proof | anyone | 0.008 | 0.008 | per challenge |
| Keep an instance alive 30 more days | anyone | 0.22 to 0.40 | 0.05 | every 30 days without calls |
| Keep the Warrant wasm alive 30 more days | anyone | 89.03 to 165.42 | about 27.6 | every 30 days, shared by every instance of that wasm |

The two 30-day rows on the testnet were measured on the wasm of
`warrant-phase4`; for the current wasm, 30 more days at the rate of 15:36 UTC
would cost 212.05 XLM (next section). The mainnet figures of the
wasm are those of the current one.

Who pays, in more detail:

- **The issuer** pays for adoption and, if nobody else does, for keeping its
  instance alive. It pays nothing per warrant.
- **The authority** pays to register once and, per warrant, to open it, reveal
  the scope and publish the deliveries: in the recorded demo about 5.64 of the
  7.72 XLM of an honest warrant, on the mainnet about 0.81 to 0.91 of it.
- **Each guardian** pays for its own DKG transactions, its share of the proof
  of possession, and per warrant its approval and its delivery: about 1.04
  XLM per warrant in the recorded demo, about 0.53 on the mainnet. If a signer of
  the proof goes silent, the guardian who restarts the session after the hour
  pays for `pop_restart` (0.0004 XLM on the testnet), and the two others then
  run a new session.
- **Anyone** may upload the wasm, renew the instance or the wasm
  (`npm run doctor -- --fix` renews what has less than 14 days left), or send
  `challenge_item`. Every write to the contract also extends the instance and
  its wasm to 30 days when they have fewer than 15 days left, so whoever sends
  that write pays for the days it adds.
- **Users of the token** pay what they paid before: registering, depositing
  and transferring do not change with Warrant (last section).

To the stroop, on `warrant-dec20`: 47.8382931 XLM for the upload,
158.1083275 for the first instance right after it, 1.0938183 for adoption,
3.9631984 for the key and 0.9854554 for the proof of possession, 7.7214277 for
one honest warrant, 0.8627878 for an extension and 0.0079491 for
`challenge_item`. On `warrant-phase4`, on Dec 16: 20.7433726 for the upload,
0.2160146 for 30 more days of the instance and 89.0262706 for 30 more days
of the wasm.

## Why 30 days of wasm cost more than its upload on the testnet, and less on the mainnet

Rent is size times rate times ledgers. For the size, the host bills a code
entry as its XDR bytes plus the memory of the parsed module, and charges a
third of the rent of a data entry of that size: the Warrant code entry of
`warrant-dec20` is billed as 1,986,646 bytes, the one of `warrant-phase4` as
1,549,773, figures `npm run costs` solves from each testnet upload and
checks on the other transactions that touch that entry.

The ledgers are the difference. An upload pays for the network's minimum
lifetime of a persistent entry, read from each network's settings:

- **Testnet: 120,960 ledgers, about 7 days.** Thirty days are 518,400
  ledgers, 4.29 times as many, so 30 days of rent cost about 4.3 times the
  upload: on `warrant-phase4`, 89.03 XLM against 20.74, both nearly all
  rent. The upload of `warrant-dec20` paid 47.84 XLM at 7,425 stroops per KB,
  and 30 more days of it at the rate of 15:36 UTC would cost 212.05. The first
  instance deployed right after that upload paid 158.11 XLM, because its
  constructor extends the instance and the wasm to 30 days, about 23 more days
  of wasm rent.
- **Mainnet: 2,073,600 ledgers, about 120 days.** The upload pays for 120
  days, so it costs about four times a 30-day renewal: about 110.4 XLM against
  about 27.6. For the same reason, an instance deployed within the following
  three months does not extend the wasm and costs about 0.29 XLM; deployed
  when the wasm has fewer than 15 days left, it also pays for the days it adds
  to the wasm (21.45 XLM for the 23 days of the testnet case).

## Why the two networks and the runs differ

Every per-unit fee is the same on both networks on Dec 20: instructions,
reads, writes, transaction size, events and history.

| Setting | Testnet | Mainnet |
|---|---|---|
| Rent rate, stroops per KB, computed from the settings | 7,685 (15:36 UTC on Dec 20; 7,644 to 7,647 in the recorded demo, 4,125 to 4,142 on the morning of Dec 16) | 1,000 |
| Live state of Soroban contracts (30-sample average) | 6.40 GB | 1.63 GB |
| State size at which the rate reaches 10,000 per KB | 7 GB | 3 GB |
| Minimum lifetime of a new persistent entry, ledgers | 120,960 | 2,073,600 |
| Minimum lifetime of a new temporary entry, ledgers | 720 | 17,280 |
| Maximum lifetime, ledgers | 3,110,400 | 3,110,400 |

The rate per KB rises in a straight line with the state size, from -17,000 at
an empty state to 10,000 at the target, with a floor of 1,000. The testnet,
at 91% of its target, pays 7,685; the mainnet, at 54% of its, is below the
floor and pays 1,000, and stays there until its state reaches 2.0 GB; past
that, each further 100 MB adds 900 stroops per KB until 10,000 at 3 GB.
Validators can also vote new settings. So the mainnet rent of Dec 20 is
a floor price: the same storage costs more if the mainnet state grows or the
settings change.

The testnet rate moves within a day too: on Dec 16 it went from 4,125 in the
morning runs to 4,554 at 15:29; on Dec 20 it was 7,425 at 11:14 UTC and
7,644 to 7,647 in the recorded demo. `npm run costs` reproduces the rent of all 112
transactions to the stroop with the sizes of their own storage changes and
one rate per transaction, so the same calls on different days differ by the
rate and by what each build writes, which this page does not separate.

## How the mainnet figures are made

- **Upload: simulated, then corrected for the simulation's margin.** The
  mainnet RPC simulates the upload of the current wasm at 126.96 XLM. A
  simulation asks for the refundable part of the fee (rent and events) with a
  margin, and the network refunds what is not used: in the 51 testnet
  transactions with at least 0.1 XLM of refundable fee, the fee declared from
  the simulation was 1.150 to 1.154 times the refundable fee charged.
  The upload must therefore offer 126.96 XLM; the charge, computed
  from the billed size at the mainnet rate for 2,073,600 ledgers, is about 110.4 XLM.
- **`grant_role`: simulated, and a cross-check.** On Remura's mainnet
  registry it simulates at 0.0667 XLM; the recomputation of the testnet
  `grant_role` of the recorded demo with mainnet settings gives 0.0577.
- **Everything else: recomputed.** The Warrant wasm is not on the mainnet, so
  a deploy or a call cannot be simulated there. `npm run costs` takes each
  testnet transaction, keeps its non-refundable fee and events fee (the same
  per-unit fees on both networks, so the same amounts) and reprices its rent
  with the mainnet rate and lifetimes
  ([packages/tools/src/fees.ts](../packages/tools/src/fees.ts), tested against
  testnet transactions in `packages/tools/test/fees.test.ts`). A new entry
  pays at least the mainnet's minimum lifetime of 2,073,600 ledgers, against
  518,400 for a working entry on the testnet: working data (DKG dealings,
  votes, envelopes before publication) costs about the same on both networks,
  because a quarter of the rate pays four times the ledgers, while the trail,
  kept for the maximum lifetime on both, costs about a quarter. The low end
  leaves out the extensions of older entries (on the mainnet they start with
  that longer lifetime and need none for months); the high end keeps them and
  tops up growing entries for the longest lifetime they can have.
- **Not included:** surge pricing (the inclusion fee is 100 stroops per
  transaction when the network is not congested), and the price of XLM.

## Every Warrant transaction of the recorded demo

The `npm run demo -- --full` run of 14:33 UTC on Dec 20 (Warrant contract
`CDNW2TJW7ML4FDCEJV5223DEJMJ5CM4J2G4T2JEU2VRFVUS2DA55PPF5`, v0.8.0 registry, build `warrant-dec20`).
A test (`packages/tools/test/costs.test.ts`) fails if a testnet figure here
is not that transaction's fee, rounded, or if the total is not their sum.

### Adoption by the issuer

| Step | Signed by | Testnet, XLM | Mainnet, XLM | Transaction |
|---|---|---|---|---|
| Deploy the Warrant contract (no admin; 3 guardians, 2 needed) | issuer | 1.0675 | 0.2922 | [418eac59](https://stellar.expert/explorer/testnet/tx/418eac59b8ad7cb6c69cba2b1a1f21851100fc6b9d6072011e0c8f3757d7e35f) |
| `grant_role`: the Warrant contract becomes a manager of the registry | issuer | 0.0263 | 0.0577 | [8fc58d04](https://stellar.expert/explorer/testnet/tx/8fc58d0477466edba6c60daa0aa255c108d61b3f3829abc67f56c50af36fdccc) |

The wasm was already on the testnet. With the #983 registry, `bind_auditor`
takes the place of `grant_role`; see
[testnet-pop-guardians-dec20-first.json](../contracts/warrant/evidence/testnet-pop-guardians-dec20-first.json).

### Key creation (guardians)

| Step | Signed by | Testnet, XLM | Mainnet, XLM | Transaction |
|---|---|---|---|---|
| `post_dkg`: commitments and proofs of knowledge | guardian 1 | 0.1400 | 0.0695 to 0.0696 | [aca5534c](https://stellar.expert/explorer/testnet/tx/aca5534c884a61d5f064bfaca1fa5b8985d06b054f209caa25e121c35500a88e) |
| `post_dkg` | guardian 2 | 0.1399 | 0.0694 to 0.0695 | [75f4b18f](https://stellar.expert/explorer/testnet/tx/75f4b18f04a5f49e4d5f7dc281a3a4920f1d145291332431df431525567dd68a) |
| `post_dkg` | guardian 3 | 0.1400 | 0.0695 to 0.0696 | [7ba2cd09](https://stellar.expert/explorer/testnet/tx/7ba2cd0930932efd06b924e43b5514f33860df182df3b4f23fc53a3c71857484) |
| `post_dkg_shares`: encrypted shares for the others | guardian 1 | 0.1132 | 0.0155 to 0.0537 | [0d45d600](https://stellar.expert/explorer/testnet/tx/0d45d600f94d44787ef0db55971e45516b32c56691845e720deaad2a0dc5a0e4) |
| `post_dkg_shares` | guardian 3 | 0.1132 | 0.0155 to 0.0537 | [34e49cb2](https://stellar.expert/explorer/testnet/tx/34e49cb2a9ce9b2888218b1324705152887e30b27de1fca0390e219309124432) |
| `post_dkg_shares` | guardian 2 | 0.1132 | 0.0155 to 0.0537 | [e920d6c4](https://stellar.expert/explorer/testnet/tx/e920d6c43033829a88a81f3b2ea2e520af9659a47b38d67b8681736f963297a0) |
| `confirm_dkg` | guardian 3 | 0.0158 | 0.0024 to 0.0025 | [768694d5](https://stellar.expert/explorer/testnet/tx/768694d5a7d1f35488aa68cbdf4025c0f450fd7c3e4b5208656dbf47ef8de73e) |
| `confirm_dkg` | guardian 1 | 0.0158 | 0.0024 to 0.0025 | [4e1eb265](https://stellar.expert/explorer/testnet/tx/4e1eb26524bb78369526b20b694dfa43b95c8797a6b99f6a795824c3dae74e7b) |
| `confirm_dkg`, the third: the contract writes K into the registry (`rotate_key` of auditor id 0) | guardian 2 | 3.1722 | 0.3993 to 0.4271 | [b753e5ac](https://stellar.expert/explorer/testnet/tx/b753e5ac23455da18cf1f798ae85d7e526419a4d664669aff5ba7dc647096970) |
| **Total** | | 3.9632 | 0.66 to 0.80 | |

### Warrant 1

| Step | Signed by | Testnet, XLM | Mainnet, XLM | Transaction |
|---|---|---|---|---|
| `propose_authority`: the authority registers its key with a proof of possession (once per authority) | authority | 0.8611 | 0.1166 | [478ad477](https://stellar.expert/explorer/testnet/tx/478ad477db4809ec3e9a4a1d46faef0b9b4bf16f3f513ee9ee8662fdcbf0396a) |
| `open_warrant`: scope sealed to the guardians, scope hash and notice date public | authority | 1.7733 | 0.4004 | [15440a01](https://stellar.expert/explorer/testnet/tx/15440a01fe4fa962116ea4b0a0ab2591c7e2c844b5bbdda007d339745bf28dde) |
| `approve_authority` (first warrant of this authority only) | guardian 2 | 0.0159 | 0.0025 to 0.0026 | [f860c796](https://stellar.expert/explorer/testnet/tx/f860c7969bb28a970f8000a6ab69fa19d362eccc534e0a04a0e5d0f3d3982919) |
| `approve_authority` | guardian 1 | 0.0159 | 0.0025 to 0.0026 | [2e3c83da](https://stellar.expert/explorer/testnet/tx/2e3c83da0705f8d64af711cd6386c28f1644c06ded5e1f37fac4abcbe126cc51) |
| `approve` | guardian 2 | 0.0160 | 0.0025 to 0.0027 | [eba81aac](https://stellar.expert/explorer/testnet/tx/eba81aac5dbcc10e66e62032d6e0df09bfbdc7dea79bc4b6684304df9e633702) |
| `approve` | guardian 1 | 0.0584 | 0.0248 to 0.0251 | [2cc3e125](https://stellar.expert/explorer/testnet/tx/2cc3e1252deebcfd70df3fb0278b3957fa89a46947fe7383e5373e6521c67292) |
| `deliver`: commitment to an encrypted bundle | guardian 1 | 1.0042 | 0.5202 to 0.5204 | [18f113b8](https://stellar.expert/explorer/testnet/tx/18f113b89a5d29040aa36bd3db510bd312baa82599da79ce12c75714ff61b57c) |
| `deliver` (two items: one smuggled) | guardian 2 | 1.0043 | 0.5203 to 0.5206 | [7d08107c](https://stellar.expert/explorer/testnet/tx/7d08107c549e676629f22622d897e6adfd92628d9715f046134e1027ad9e1e41) |
| `request_extension`: the authority asks to move the notice date under a new order | authority | 0.1135 | 0.0596 to 0.0600 | [05bd7cea](https://stellar.expert/explorer/testnet/tx/05bd7ceaa64acdcd743c89c4c8e89bf8324e33c1f9de6b57893a2ebf4607543c) |
| `extend`: first vote for the extension | guardian 3 | 0.0516 | 0.0072 to 0.0273 | [8c0b9497](https://stellar.expert/explorer/testnet/tx/8c0b9497305763c3d1a96e93511e7f0b4c094c01f213f5e0778dfc58b4b8dec7) |
| `extend`: second vote, the notice date moves | guardian 1 | 0.6977 | 0.0922 to 0.0928 | [99ea3e11](https://stellar.expert/explorer/testnet/tx/99ea3e113076d83d37e69f8b42b641532744bf5b1a3afd973ace0d8b72f66b29) |
| `flag_late`: nobody published by the notice date plus grace (anyone may send it) | issuer | 0.0158 | 0.0024 to 0.0025 | [63bbef50](https://stellar.expert/explorer/testnet/tx/63bbef509a3922e86b6d8aa56475672eaf485fae0ec099bca3c95fc0e427ae30) |
| `reveal_scope` | authority | 0.8267 | 0.1087 to 0.1089 | [1e419305](https://stellar.expert/explorer/testnet/tx/1e419305b6d93bad9fb59def2b138d618c4994f5378a0fc1d8b688e9913d53ca) |
| `publish_delivery` of one guardian (one item) | authority | 1.5192 | 0.1520 to 0.1998 | [168ba6f0](https://stellar.expert/explorer/testnet/tx/168ba6f06ea3072655af54be81185e62380da0a1c697cb9eba7364577f0b7ad0) |
| `publish_delivery` of the other (two items; writes the `WrongPoint` violation and the suspension) | authority | 3.3797 | 0.3962 to 0.4445 | [3376f19a](https://stellar.expert/explorer/testnet/tx/3376f19a917cb1c2a2a161af9ef6186308fa605340be05b54d31f8d7b38f8e2c) |
| `challenge_item`: the contract recomputes a published proof (valid: no violation) | Bob, a user | 0.0079 | 0.0079 | [838a5b19](https://stellar.expert/explorer/testnet/tx/838a5b198f4c2e4e55de5879469da91bda95a07a5e023e0e06963a170f456bda) |
| **Total** | | **11.3614** | 2.42 to 2.53 | |

The honest warrant of the summary is derived from these rows: the authority
already known, no extension, no lateness, no violation, so `open_warrant`, the
two `approve`, the two `deliver`, `reveal_scope` and twice the one-item
`publish_delivery`.

## Where the money goes on the testnet

Between 96.6% and 99.9% of each Warrant fee of the recorded demo is rent, not
computation (`challenge_item`, which writes nothing on a valid proof, is all
computation: 255.2M instructions). The trail (warrants, deliveries once published,
publications, violations) is extended to the network's maximum lifetime when
it is written; working data (DKG dealings, envelopes before publication,
votes, proof of possession rounds) lives 518,400 ledgers on the testnet,
about 30 days, and is renewed when used
([INTERFACE.md](../contracts/warrant/INTERFACE.md)). On the mainnet working
data lives at least 2,073,600 ledgers from the start. Every transaction's
split into non-refundable fee, events and rent is in
[costs-mainnet.json](../contracts/warrant/evidence/costs-mainnet.json).

## For comparison: what the issuer and its users already pay without Warrant

Testnet only, from the same recorded demo; these are not Warrant
transactions and `npm run costs` does not reprice them.

| Step | Signed by | Testnet, XLM | Transaction |
|---|---|---|---|
| Deploy the auditor registry (OpenZeppelin v0.8.0) | issuer | 0.0588 | [637b3c77](https://stellar.expert/explorer/testnet/tx/637b3c77a82957f3e5e1b09825716f5770a908d358b7fb96583af433876b8e9c) |
| Deploy the confidential token | issuer | 0.0425 | [bbc791de](https://stellar.expert/explorer/testnet/tx/bbc791dec056a006ef0c92aed0a07e84654f882cda95d3d5416018d39cdd3da1) |
| `register_key`: auditor id 0, one key held by the issuer | issuer | 0.1465 | [729b4560](https://stellar.expert/explorer/testnet/tx/729b4560eb1f4194b13182f138b5a301fd54c99b91cc06db9aa7e020dc30ef21) |
| `register_key`: auditor id 1, the compliance desk | issuer | 0.0125 | [79cbd4ee](https://stellar.expert/explorer/testnet/tx/79cbd4ee9ef5eaa97468363f3b9f84103415e31397ef778d522979b9378c2158) |
| A user registers (Alice) | user | 0.0910 | [41119bf4](https://stellar.expert/explorer/testnet/tx/41119bf4995a61ccb571ebd526699d91aee90f6ef5e9413b5f21bbdf744ec82d) |
| A deposit into a confidential balance (Alice, 50 XLM) | user | 0.2116 | [3e504b9a](https://stellar.expert/explorer/testnet/tx/3e504b9ad2498e55baa6218834873cb1f2205fc4b3a9dd4ecd8e5f0960ce2f12) |
| A merge into the spendable balance | user | 0.0004 | [25b9b78e](https://stellar.expert/explorer/testnet/tx/25b9b78ec2cd040beb8d5ee6cd43cf602770818f17b2b15b59a6ef7a84f7dcaf) |
| A confidential transfer (Carol to Bob, under the compliance desk's auditor id) | user | 0.1492 | [654ef127](https://stellar.expert/explorer/testnet/tx/654ef127fe57871f521ebcc02de78749218afa34e62f5c246942ae13eb3a3945) |
| A confidential transfer (Alice to Bob) | user | 0.0103 | [8041836d](https://stellar.expert/explorer/testnet/tx/8041836d416d0650b49e2d3b959126eb8fd979269df8d35b8e0e5f31a998c178) |

Adopting Warrant changes none of these: users register, deposit and transfer
exactly as before, at the same cost.

## Keeping contracts alive

Every contract instance and wasm on Stellar has a time to live and must be
extended by someone before it lapses. `npm run doctor` reports it and
`npm run doctor -- --fix` renews anything with less than 14 days left, to 30
days. The trail was paid to the network's maximum lifetime when it was
written; an expired working entry is archived, not lost, and anyone can
restore it. The 30-day figures of the summary were measured on `warrant-phase4`
in the `npm run demo:pop` run of Dec 16:
[067d28a4](https://stellar.expert/explorer/testnet/tx/067d28a4f3134a624309b3d4afa6aa9a6625a3b16430f6601a3fb762e15e48b6)
for the instance and
[02dce118](https://stellar.expert/explorer/testnet/tx/02dce1187dde8d2270bf4727caa245a0e7badf057285c1f70fcf324cb0f101d6)
for the wasm. For the wasm of `warrant-dec20`, billed as 1,986,646 bytes,
`npm run costs` computes 212.05 XLM for 30 more days on the testnet at the rate
of 15:36 UTC on Dec 20 and about 27.6 XLM on the mainnet.
