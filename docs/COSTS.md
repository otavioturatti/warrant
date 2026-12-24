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
  at 16:09 UTC on Dec 20, and the three guardian processes of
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
page gives ranges, not exact numbers. The testnet's rate was 7,727 stroops
per KB at 16:44 UTC on Dec 20, against 4,125 to 4,142 on the morning of Dec 16, and the
current wasm is 34% larger than the one of `warrant-phase4`: most of the
difference between a figure of Dec 16 and one of Dec 20 comes from those two.

## Summary

Testnet: the low end is the lowest fee a run paid; the high end is the
highest a run paid or would pay for the same changes at the testnet's rent
rate of 16:44 UTC on Dec 20. Mainnet: the range of the recomputation (see "How the
mainnet figures are made").

| What | Who pays | Testnet, XLM | Mainnet, XLM | How often |
|---|---|---|---|---|
| Upload the Warrant wasm | anyone | 20.74 to 49.78 | about 110.4 (the upload must offer 126.96) | once per network, shared by every issuer |
| Adopt: deploy an instance from a live wasm, then `grant_role` (v0.8.0 registry) or `bind_auditor` (#983 registry) | issuer | 0.72 to 1.23 | 0.32 to 0.35 | once |
| Create the key: the nine DKG transactions (on Dec 22, 2026 one of them alone paid 707.25 XLM of rent on the testnet: end of this page) | guardians | 1.04 to 4.00 | 0.45 to 0.85 | once per key |
| Proof of possession of the key (#983 registry only): two commitments, two responses | the two signing guardians | 0.61 to 1.02 | 0.23 to 0.33 | once per key |
| Register an authority: its key with a proof of possession, endorsed by two guardians | authority, guardians | 0.46 to 0.90 | 0.11 to 0.12 | once per authority |
| One honest warrant of one transfer: open, two approvals, two deliveries, scope revealed, two publications | authority, guardians | 4.12 to 7.80 | 1.85 to 1.98 | per warrant |
| Move the notice date: the authority's request and two votes | authority, guardians | 0.87 | 0.16 to 0.18 | per extension |
| `challenge_item`: the contract recomputes one published proof | anyone | 0.008 | 0.008 | per challenge |
| Keep an instance alive 30 more days | anyone | 0.22 to 0.40 | 0.05 | every 30 days without calls |
| Keep the Warrant wasm alive 30 more days | anyone | 89.03 to 166.32 | about 27.6 | every 30 days, shared by every instance of that wasm |

The two 30-day rows on the testnet were measured on the wasm of
`warrant-phase4`; for the current wasm, 30 more days at the rate of 16:44 UTC
would cost 213.21 XLM (next section). The mainnet figures of the
wasm are those of the current one.

Who pays, in more detail:

- **The issuer** pays for adoption and, if nobody else does, for keeping its
  instance alive. It pays nothing per warrant.
- **The authority** pays to register once and, per warrant, to open it, reveal
  the scope and publish the deliveries: in the recorded demo about 5.69 of the
  7.79 XLM of an honest warrant, on the mainnet about 0.81 to 0.91 of it.
- **Each guardian** pays for its own DKG transactions, its share of the proof
  of possession, and per warrant its approval and its delivery: about 1.05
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
158.1083275 for the first instance right after it, 1.1028151 for adoption,
3.9941715 for the key and 0.9854554 for the proof of possession, 7.7859503 for
one honest warrant, 0.8699772 for an extension and 0.0078111 for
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
  and 30 more days of it at the rate of 16:44 UTC would cost 213.21. The first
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
| Rent rate, stroops per KB, computed from the settings | 7,727 (16:44 UTC on Dec 20; 7,707 to 7,711 in the recorded demo, 4,125 to 4,142 on the morning of Dec 16) | 1,000 |
| Live state of Soroban contracts (30-sample average) | 6.41 GB | 1.64 GB |
| State size at which the rate reaches 10,000 per KB | 7 GB | 3 GB |
| Minimum lifetime of a new persistent entry, ledgers | 120,960 | 2,073,600 |
| Minimum lifetime of a new temporary entry, ledgers | 720 | 17,280 |
| Maximum lifetime, ledgers | 3,110,400 | 3,110,400 |

The rate per KB rises in a straight line with the state size, from -17,000 at
an empty state to 10,000 at the target, with a floor of 1,000. The testnet,
at 92% of its target, pays 7,727; the mainnet, at 55% of its, is below the
floor and pays 1,000, and stays there until its state reaches 2.0 GB; past
that, each further 100 MB adds 900 stroops per KB until 10,000 at 3 GB.
Validators can also vote new settings. So the mainnet rent of Dec 20 is
a floor price: the same storage costs more if the mainnet state grows or the
settings change.

The testnet rate moves within a day too: on Dec 16 it went from 4,125 in the
morning runs to 4,554 at 15:29; on Dec 20 it was 7,425 at 11:14 UTC and
7,707 to 7,711 in the recorded demo. `npm run costs` reproduces the rent of all 112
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

The `npm run demo -- --full` run of 16:09 UTC on Dec 20 (Warrant contract
`CAN5N2NQ2PRRLRYGJHPOQ3RXD4P2FMJVHSRKZFS52NRCCHTXV7RURGKF`, v0.8.0 registry, build `warrant-dec20`).
A test (`packages/tools/test/costs.test.ts`) fails if a testnet figure here
is not that transaction's fee, rounded, or if the total is not their sum.

### Adoption by the issuer

| Step | Signed by | Testnet, XLM | Mainnet, XLM | Transaction |
|---|---|---|---|---|
| Deploy the Warrant contract (no admin; 3 guardians, 2 needed) | issuer | 1.0763 | 0.2922 | [1c629217](https://stellar.expert/explorer/testnet/tx/1c629217640192ef8da57b580f0a74492590f5e8e2536bede4deee56cd37ae01) |
| `grant_role`: the Warrant contract becomes a manager of the registry | issuer | 0.0265 | 0.0577 | [d4382bba](https://stellar.expert/explorer/testnet/tx/d4382bba81bd31c9c5babd8e922db08879798268fb6188fc89a2b4616fbf54c7) |

The wasm was already on the testnet. With the #983 registry, `bind_auditor`
takes the place of `grant_role`; see
[testnet-pop-guardians-dec20-first.json](../contracts/warrant/evidence/testnet-pop-guardians-dec20-first.json).

### Key creation (guardians)

| Step | Signed by | Testnet, XLM | Mainnet, XLM | Transaction |
|---|---|---|---|---|
| `post_dkg`: commitments and proofs of knowledge | guardian 2 | 0.1410 | 0.0694 to 0.0695 | [991af384](https://stellar.expert/explorer/testnet/tx/991af384625e97fcb33bdcd4b35c5732bc7e99bca5299e61048ea19ad9171b4f) |
| `post_dkg` | guardian 1 | 0.1410 | 0.0694 to 0.0695 | [319e0071](https://stellar.expert/explorer/testnet/tx/319e0071bcce70cb0c68eb1327d0fb88f20c00a77ff0f9f309d93e55679b18d3) |
| `post_dkg` | guardian 3 | 0.1409 | 0.0693 to 0.0694 | [59bc5111](https://stellar.expert/explorer/testnet/tx/59bc51117f12f050612e75814905177767540ead76bbf0e3ed26aafc465c9be2) |
| `post_dkg_shares`: encrypted shares for the others | guardian 1 | 0.1141 | 0.0155 to 0.0537 | [a9d7e7ee](https://stellar.expert/explorer/testnet/tx/a9d7e7eeccccdcbcac77f99813ea14cf230ea1742c6204b4d2b4da9af23a7f27) |
| `post_dkg_shares` | guardian 2 | 0.1141 | 0.0155 to 0.0537 | [4fb24013](https://stellar.expert/explorer/testnet/tx/4fb240137f63412a7e3e4d29c4dfab5fc6f23156b1967a5df9bde5f66c621b9d) |
| `post_dkg_shares` | guardian 3 | 0.1141 | 0.0155 to 0.0537 | [27ff7209](https://stellar.expert/explorer/testnet/tx/27ff7209c243787f76e8af7b560459bf5923fbf31ef782360da07d92ea79807c) |
| `confirm_dkg` | guardian 1 | 0.0160 | 0.0024 to 0.0025 | [a2ce2e48](https://stellar.expert/explorer/testnet/tx/a2ce2e486bd3da7e37ec33242877f90bfbffc51f4f7c40c9c3f7793fd68b9fc4) |
| `confirm_dkg` | guardian 3 | 0.0160 | 0.0024 to 0.0025 | [4214b008](https://stellar.expert/explorer/testnet/tx/4214b00820198238fab4119d9dc2c07efd1c27d5fe9eb59f62b66f79d9c62d72) |
| `confirm_dkg`, the third: the contract writes K into the registry (`rotate_key` of auditor id 0) | guardian 2 | 3.1970 | 0.3993 to 0.4271 | [05e0b422](https://stellar.expert/explorer/testnet/tx/05e0b422cefe67c9a4665767f139741ac24a798b6f49bbb7e519e5138ee5868c) |
| **Total** | | 3.9942 | 0.66 to 0.80 | |

### Warrant 1

| Step | Signed by | Testnet, XLM | Mainnet, XLM | Transaction |
|---|---|---|---|---|
| `propose_authority`: the authority registers its key with a proof of possession (once per authority) | authority | 0.8682 | 0.1166 | [f1db4632](https://stellar.expert/explorer/testnet/tx/f1db46329ac569434ed1baf9716e1a0b6521dd70252f7af7db02be731ff91205) |
| `open_warrant`: scope sealed to the guardians, scope hash and notice date public | authority | 1.7881 | 0.4004 | [6a41a474](https://stellar.expert/explorer/testnet/tx/6a41a474aebfb068e75665aee1c073489cbf7e21ba6f1c72bedfa9586236bde7) |
| `approve_authority` (first warrant of this authority only) | guardian 2 | 0.0160 | 0.0025 to 0.0026 | [cdd376cb](https://stellar.expert/explorer/testnet/tx/cdd376cb9bc0be5c2825bc735c2aa6316365a9935b58b266cd2687dcae17add2) |
| `approve` | guardian 2 | 0.0162 | 0.0025 to 0.0027 | [4874959a](https://stellar.expert/explorer/testnet/tx/4874959ad55b72e45636086038050d07d6f9ffba59963a58fbce2bb3f6d04044) |
| `approve_authority` | guardian 1 | 0.0160 | 0.0025 to 0.0026 | [77175efd](https://stellar.expert/explorer/testnet/tx/77175efd1094a2a28905c2a790a295938e0c7acd1920717d82136436a2f15757) |
| `approve` | guardian 1 | 0.0589 | 0.0248 to 0.0251 | [6fbbdee9](https://stellar.expert/explorer/testnet/tx/6fbbdee99d5908e6ec01ca0096c142000ae6e81bafaed308f690f084f4877087) |
| `deliver`: commitment to an encrypted bundle | guardian 1 | 1.0126 | 0.5202 to 0.5204 | [359546f2](https://stellar.expert/explorer/testnet/tx/359546f2905d2b2f26f26f42a6d3edc7d002e3d8a8ec059daf7ce7b75ed94173) |
| `deliver` (two items: one smuggled) | guardian 2 | 1.0127 | 0.5203 to 0.5206 | [b58bac56](https://stellar.expert/explorer/testnet/tx/b58bac5637f211b79990cd4974158871ddac37057fd5c1882abffcf9ae60c5f4) |
| `request_extension`: the authority asks to move the notice date under a new order | authority | 0.1144 | 0.0596 to 0.0600 | [8991a9e1](https://stellar.expert/explorer/testnet/tx/8991a9e1d009b54e6761fae7064b768ba6295e2640c022b6795a88a76e23025c) |
| `extend`: first vote for the extension | guardian 3 | 0.0520 | 0.0072 to 0.0273 | [61760520](https://stellar.expert/explorer/testnet/tx/61760520446fe8810096497bc22e0ac089bcd3b092ff3e84093a09eee6c40934) |
| `extend`: second vote, the notice date moves | guardian 1 | 0.7035 | 0.0922 to 0.0928 | [bd5e9948](https://stellar.expert/explorer/testnet/tx/bd5e994850900780229c7c72c27ed3af9e0fbe75f1a18447b215b0d5df77862d) |
| `flag_late`: nobody published by the notice date plus grace (anyone may send it) | issuer | 0.0160 | 0.0024 to 0.0025 | [eb32427e](https://stellar.expert/explorer/testnet/tx/eb32427ed961d93f71c046758bafb53157310b554118bdfe9ee90e1e21534298) |
| `reveal_scope` | authority | 0.8337 | 0.1087 to 0.1089 | [d67874d7](https://stellar.expert/explorer/testnet/tx/d67874d76c62cf64d61d0c691526b5233467f2a6e515075e615de1735eccbdda) |
| `publish_delivery` of one guardian (one item) | authority | 1.5319 | 0.1520 to 0.1998 | [52058453](https://stellar.expert/explorer/testnet/tx/520584535ec4fb6c85991cd16c5b94fabf4df1885891fee19e5e6592944fe640) |
| `publish_delivery` of the other (two items; writes the `WrongPoint` violation and the suspension) | authority | 3.4080 | 0.3962 to 0.4445 | [c1c6a893](https://stellar.expert/explorer/testnet/tx/c1c6a8935654c87292359763955d74b734d0758b298168cfe97a9b638d41c911) |
| `challenge_item`: the contract recomputes a published proof (valid: no violation) | Bob, a user | 0.0078 | 0.0078 | [637211be](https://stellar.expert/explorer/testnet/tx/637211be18453716779c5b148c67ddcccbc470c2a96723b65d14d141b30f2457) |
| **Total** | | **11.4561** | 2.42 to 2.53 | |

The honest warrant of the summary is derived from these rows: the authority
already known, no extension, no lateness, no violation, so `open_warrant`, the
two `approve`, the two `deliver`, `reveal_scope` and twice the one-item
`publish_delivery`.

## Where the money goes on the testnet

Between 96.7% and 99.9% of each Warrant fee of the recorded demo is rent, not
computation (`challenge_item`, which writes nothing on a valid proof, is all
computation: 250.6M instructions). The trail (warrants, deliveries once published,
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
| Deploy the auditor registry (OpenZeppelin v0.8.0) | issuer | 0.0593 | [fb3670ab](https://stellar.expert/explorer/testnet/tx/fb3670ab91d30579afc493e855016411c79cb6ad1178a3b48417571163ee72cf) |
| Deploy the confidential token | issuer | 0.0428 | [f23e3fa5](https://stellar.expert/explorer/testnet/tx/f23e3fa55e464efbd0c6c64655f29c03ba03a9750c8d31fcb7f9f92047c4b0dc) |
| `register_key`: auditor id 0, one key held by the issuer | issuer | 0.1477 | [acdbdbda](https://stellar.expert/explorer/testnet/tx/acdbdbda37de78005376731719120c07375920eb15687f7191324c922530a8d9) |
| `register_key`: auditor id 1, the compliance desk | issuer | 0.0126 | [c164ad2e](https://stellar.expert/explorer/testnet/tx/c164ad2e29ec63b926b20357cfda6ee5bf339c477a112941cc595888603cd2c1) |
| A user registers (Alice) | user | 0.0917 | [844df23e](https://stellar.expert/explorer/testnet/tx/844df23ed2a8f803c77cc07abdcdb77801935ad183d836c37b2cdfca4aab0a33) |
| A deposit into a confidential balance (Alice, 50 XLM) | user | 0.2133 | [89bb944f](https://stellar.expert/explorer/testnet/tx/89bb944f6380208ce5bc4bae840ea893fabe31b29e05f5ec29b3d3a532c4325d) |
| A merge into the spendable balance | user | 0.0004 | [d55abedc](https://stellar.expert/explorer/testnet/tx/d55abedcd33232403b19894bec0dff8e7b1d434348f9d43eba8ec86948823602) |
| A confidential transfer (Alice to Bob) | user | 0.0103 | [07470316](https://stellar.expert/explorer/testnet/tx/07470316cf2d37303432795068f1bd716d9cf1d6b60247e6e4670dc02ed36beb) |
| A confidential transfer (Carol to Bob, under the compliance desk's auditor id) | user | 0.1503 | [38b647d7](https://stellar.expert/explorer/testnet/tx/38b647d70acbd7f5913af862d7e98d2468198b8860b4e79fef65d91a0b0dad92) |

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
`npm run costs` computes 213.21 XLM for 30 more days on the testnet at the rate
of 16:44 UTC on Dec 20 and about 27.6 XLM on the mainnet.

On Dec 22, 2026 the testnet's rent for entries kept for months was much
higher. That day the third key confirmation of the reference instance, which
writes entries the contract keeps for months, simulated to a resource fee of
about 748 XLM and charged 707.25 XLM
([7031d319](https://stellar.expert/explorer/testnet/tx/7031d3198cb586676cc36e4bf53b6baf53069c75b52c11d38a87b50b7d4001f9)),
past the 32-bit fee field of a transaction, so the command sent it as a fee
bump from the same signer; the other confirmations paid 2.93 XLM each. The
same day, extending the `warrant-dec20` wasm from 60 to 120 days simulated at
about 98,654 XLM and the reference instance's entry to 180 days at about 360
XLM ([EVIDENCE.md](EVIDENCE.md), section 18). On Dec 23 the same kind of
extension simulated far lower, the wasm to 90 days at 37.9 XLM, because
testnet rent moves with the network's state. These are testnet rates read
from simulations, not recomputed by `npm run costs`, and say nothing of the
mainnet's.
