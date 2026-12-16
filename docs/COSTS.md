# What Warrant costs

Measured on 2026-12-16 (UTC) on the Stellar testnet, and estimated the same
day for the mainnet, read-only, for the Warrant build pinned as
`warrant-phase4` (sha256 `a165917f...`, 89,194 bytes). 1 XLM is 10,000,000
stroops. The newer build `warrant-rfc9591` (sha256 `088fd005...`, 90,320
bytes) differs only in the binding factors of the proof of possession: its
`npm run demo:pop` run
([testnet-pop-rfc9591.json](../contracts/warrant/evidence/testnet-pop-rfc9591.json))
charged 0.8787 XLM for the proof of possession and 1.1969 XLM for the DKG
(0.7640 and 1.0398 XLM in the `warrant-phase4` run that morning; the DKG code
is the same in both builds, so most of the difference is the rent rate, which
moved during the day), and the heaviest call, the last response, declared
282.9M instructions, 71% of the limit.

- **Testnet, measured.** Every testnet figure is the `feeCharged` of a real
  transaction, read back from the chain: the `npm run demo -- --full` run
  recorded in [fixtures/demo](../fixtures/demo/README.md) and the
  `npm run demo:pop` run
  ([contracts/warrant/evidence/testnet-pop.json](../contracts/warrant/evidence/testnet-pop.json)),
  both at about 07:20 UTC, the three guardian processes of
  [testnet-pop-guardians.json](../contracts/warrant/evidence/testnet-pop-guardians.json)
  at 15:29 UTC, and the silent guardian of
  [testnet-pop-silent.json](../contracts/warrant/evidence/testnet-pop-silent.json)
  from 15:34 to 16:37 UTC.
- **Mainnet, simulated.** `npm run costs` reads the fee settings of both
  networks, recomputes each of those 96 testnet transactions from its
  resources and storage changes (the rent of all 96 comes out to the stroop),
  and prices the same changes with the mainnet's settings; it also simulates
  on the public mainnet RPC, unsigned, the upload of the pinned wasm and the
  `grant_role` that adoption needs on Remura's registry. Nothing was signed or
  sent on the mainnet. Its output, with every transaction, is
  [contracts/warrant/evidence/costs-mainnet.json](../contracts/warrant/evidence/costs-mainnet.json).

Fees on Stellar are not fixed prices: most of a Warrant fee is rent, and the
rent rate follows the size of each network's state (next sections). So this
page gives ranges, not exact numbers.

## Summary

Testnet: the low end is what the transactions paid; the high end adds the
same transactions repriced at the testnet's rent rate of 16:49 UTC, 13% above
the morning's. Mainnet: the range of the recomputation (see "How the mainnet
figures are made").

| What | Who pays | Testnet, XLM | Mainnet, XLM | How often |
|---|---|---|---|---|
| Upload the Warrant wasm | anyone | 20.74 to 23.39 | about 86.1 (the upload must offer 99.04) | once per network, shared by every issuer |
| Adopt: deploy an instance from a live wasm, then `grant_role` (v0.8.0 registry) or `bind_auditor` (#983 registry) | issuer | 0.59 to 0.74 | 0.32 to 0.35 | once |
| Create the key: the nine DKG transactions | guardians | 1.04 to 1.18 | 0.39 to 0.57 | once per key |
| Proof of possession of the key (#983 registry only): two commitments, two responses | the two signing guardians | 0.61 to 0.62 | 0.23 to 0.33 | once per key |
| Register an authority: its key with a proof of possession, endorsed by two guardians | authority, guardians | 0.46 to 0.51 | 0.11 | once per authority |
| One honest warrant of one transfer: open, two approvals, two deliveries, scope revealed, two publications | authority, guardians | 4.12 to 4.64 | 1.85 to 1.95 | per warrant |
| Move the notice date: the authority's request and two votes | authority, guardians | 0.43 to 0.49 | 0.15 to 0.17 | per extension |
| `challenge_item`: the contract recomputes one published proof | anyone | 0.008 | 0.008 | per challenge |
| Keep an instance alive 30 more days | anyone | 0.22 to 0.24 | 0.05 | every 30 days without calls |
| Keep the Warrant wasm alive 30 more days | anyone | 89.03 to 100.13 | about 21.5 | every 30 days, shared by every instance of that wasm |

Who pays, in more detail:

- **The issuer** pays for adoption and, if nobody else does, for keeping its
  instance alive. It pays nothing per warrant.
- **The authority** pays to register once and, per warrant, to open it, reveal
  the scope and publish the deliveries: on the testnet about 3.02 of the 4.12
  XLM of an honest warrant, on the mainnet about 0.81 to 0.90 of it.
- **Each guardian** pays for its own DKG transactions, its share of the proof
  of possession, and per warrant its approval and its delivery: about 0.55
  XLM per warrant on the testnet, about 0.52 on the mainnet. If a signer of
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

To the stroop, the morning testnet runs paid: 20.7433726 XLM for the upload,
0.5919949 for adoption, 1.0523448 for the key, 4.1295639 for one honest
warrant, 0.4345613 for an extension, 0.0079034 for `challenge_item`,
0.2160146 for 30 more days of the instance and 89.0262706 for 30 more days
of the wasm.

## Why 30 days of wasm cost more than its upload on the testnet, and less on the mainnet

Rent is size times rate times ledgers. For the size, the host bills a code
entry as its XDR bytes plus the memory of the parsed module, and charges a
third of the rent of a data entry of that size: the Warrant code entry is
billed as 1,549,773 bytes (89,288 XDR bytes plus the module), a figure
`npm run costs` solves from the testnet upload and checks on the three other
transactions that touch that entry.

The ledgers are the difference. An upload pays for the network's minimum
lifetime of a persistent entry, read from each network's settings:

- **Testnet: 120,960 ledgers, about 7 days.** Thirty days are 518,400
  ledgers, 4.29 times as many, so 30 days of rent cost about 4.3 times the
  upload: 89.03 XLM against 20.74, both nearly all rent (518,400 ledgers at
  4,136 stroops per KB against 120,960 at 4,125). The first
  instance deployed right after that upload paid 68.65 XLM, because its
  constructor extends the instance and the wasm to 30 days, about 23 more days
  of wasm rent.
- **Mainnet: 2,073,600 ledgers, about 120 days.** The upload pays for 120
  days, so it costs about four times a 30-day renewal: about 86.1 XLM against
  about 21.5. For the same reason, an instance deployed within the following
  three months does not extend the wasm and costs about 0.29 XLM; deployed
  when the wasm has fewer than 15 days left, it also pays for the days it adds
  to the wasm (16.80 XLM for the 23 days of the testnet case).

## Why the two networks and two runs differ

Every per-unit fee is the same on both networks on December 16: instructions,
reads, writes, transaction size, events and history.

| Setting | Testnet | Mainnet |
|---|---|---|
| Rent rate, stroops per KB, computed from the settings | 4,652 (16:49 UTC; 4,125 at 07:20) | 1,000 |
| Live state of Soroban contracts (30-sample average) | 5.61 GB | 1.71 GB |
| State size at which the rate reaches 10,000 per KB | 7 GB | 3 GB |
| Minimum lifetime of a new persistent entry, ledgers | 120,960 | 2,073,600 |
| Minimum lifetime of a new temporary entry, ledgers | 720 | 17,280 |
| Maximum lifetime, ledgers | 3,110,400 | 3,110,400 |

The rate per KB rises in a straight line with the state size, from -17,000 at
an empty state to 10,000 at the target, with a floor of 1,000. The testnet,
at 80% of its target, pays 4,652; the mainnet, at 57% of its, is below the
floor and pays 1,000, and stays there until its state reaches 2.0 GB; past
that, each further 100 MB adds 900 stroops per KB until 10,000 at 3 GB.
Validators can also vote new settings. So the mainnet rent of December 16 is
a floor price: the same storage costs more if the mainnet state grows by a
sixth or the settings change.

The testnet rate rose by 13% in nine and a half hours on December 16, from
4,125 to 4,652 stroops per KB, and the same calls cost about 10% more in the
afternoon run than in the morning ones. The rate accounts for that difference:
`npm run costs` reproduces the rent of all 96 transactions to the stroop with
the sizes of their own storage changes and one rate per transaction (4,125 to
4,142 in the morning runs, 4,554 in the guardian processes at 15:29). For
example, `post_dkg_shares` writes entries of the same sizes in both runs and
paid 608,282 stroops of rent at 4,130 and 670,472 at 4,554: set aside the
2,541 stroops for writing the two lifetimes it extends, a fixed cost, and the ratio
is the ratio of the rates, 1.1027. Builds measured on other days paid other
rates; their figures stay in their evidence files and are not compared here.

## How the mainnet figures are made

- **Upload: simulated, then corrected for the simulation's margin.** The
  mainnet RPC simulates the upload at 99.04 XLM. A simulation asks for the
  refundable part of the fee (rent and events) with a margin, and the network
  refunds what is not used: in the 31 testnet transactions with at least 0.1
  XLM of refundable fee, the fee declared from the simulation was 1.150 to
  1.153 times the refundable fee charged. The upload must therefore offer
  99.04 XLM; the charge, computed from the billed size at the mainnet rate for
  2,073,600 ledgers, is about 86.1 XLM.
- **`grant_role`: simulated, and a cross-check.** On Remura's mainnet
  registry it simulates at 0.0667 XLM, about 0.058 without that margin; the
  recomputation of the testnet `grant_role` with mainnet settings gives
  0.0577.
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

The `npm run demo -- --full` run of 07:21 UTC (Warrant contract
`CBIVJ4Q4LIM7O74YQCPVZYXDY6JXA6IUPCHCT6U7KBUH3EP4LWN7TMBW`, v0.8.0 registry).
A test (`packages/tools/test/costs.test.ts`) fails if a testnet figure here
is not that transaction's fee, rounded, or if the total is not their sum.

### Adoption by the issuer

| Step | Signed by | Testnet, XLM | Mainnet, XLM | Transaction |
|---|---|---|---|---|
| Deploy the Warrant contract (no admin; 3 guardians, 2 needed) | issuer | 0.5773 | 0.2922 | [fe30b87c](https://stellar.expert/explorer/testnet/tx/fe30b87cd29fdf90ff6d058118e04010778ae32cf741010515c6834b4a2b8b54) |
| `grant_role`: the Warrant contract becomes a manager of the registry | issuer | 0.0147 | 0.0577 | [62ecb027](https://stellar.expert/explorer/testnet/tx/62ecb027a7175e8a57cbec55cea8656d6750151cc6c5e198bd90673c5e0d054c) |

The wasm was already on the testnet. With the #983 registry, `bind_auditor`
takes the place of `grant_role`; see
[testnet-pop-guardians.json](../contracts/warrant/evidence/testnet-pop-guardians.json).

### Key creation (guardians)

| Step | Signed by | Testnet, XLM | Mainnet, XLM | Transaction |
|---|---|---|---|---|
| `post_dkg`: commitments and proofs of knowledge | guardian 1 | 0.0778 | 0.0694 to 0.0696 | [86d5439d](https://stellar.expert/explorer/testnet/tx/86d5439d11dd7fe85bc588aa3e2699ba73606afd300987fa8a33a613427b62ad) |
| `post_dkg` | guardian 2 | 0.0780 | 0.0695 to 0.0697 | [bb66d3b7](https://stellar.expert/explorer/testnet/tx/bb66d3b71b2b77cc15258766441e7e0d1aa47115fdbfadad13595a294a6d4a14) |
| `post_dkg` | guardian 3 | 0.0778 | 0.0694 to 0.0695 | [328763e2](https://stellar.expert/explorer/testnet/tx/328763e2784d01710cf8946366aa9ac51390786efa6f800ff9eb16bc308060f1) |
| `post_dkg_shares`: encrypted shares for the others | guardian 2 | 0.0616 | 0.0155 to 0.0537 | [a0791a21](https://stellar.expert/explorer/testnet/tx/a0791a210294e3f5596fdc18de688fe343e994e6f58e1627e117205569561184) |
| `post_dkg_shares` | guardian 1 | 0.0616 | 0.0155 to 0.0537 | [fea74192](https://stellar.expert/explorer/testnet/tx/fea741928e094ee8576e9b91218affbf4ed3687987ed82d232002d45e0b30139) |
| `post_dkg_shares` | guardian 3 | 0.0617 | 0.0155 to 0.0537 | [914efdb1](https://stellar.expert/explorer/testnet/tx/914efdb1b60cd3bce62ef3d16f5f32dff2651175b08bd15bb681b7492fc850cc) |
| `confirm_dkg` | guardian 2 | 0.0088 | 0.0024 to 0.0025 | [94d1c8fa](https://stellar.expert/explorer/testnet/tx/94d1c8fa8be51e99c58274fda925088622858ab6478d8206a9e0214901557690) |
| `confirm_dkg` | guardian 1 | 0.0088 | 0.0024 to 0.0025 | [71cbd7de](https://stellar.expert/explorer/testnet/tx/71cbd7de26925ea5a633aaffe3fec08f72c929a214a34ba791dbc372590a6d97) |
| `confirm_dkg`, the third: the contract writes K into the registry (`rotate_key` of auditor id 0) | guardian 3 | 0.6161 | 0.1329 to 0.1547 | [5fc4f976](https://stellar.expert/explorer/testnet/tx/5fc4f976e1c5bb43f37b819d8ceaa985cb475f0357fb54a78c9bdfa6c8fa5883) |
| **Total** | | 1.0523 | 0.39 to 0.53 | |

### Warrant 1

| Step | Signed by | Testnet, XLM | Mainnet, XLM | Transaction |
|---|---|---|---|---|
| `propose_authority`: the authority registers its key with a proof of possession (once per authority) | authority | 0.4389 | 0.1096 | [6b747a3b](https://stellar.expert/explorer/testnet/tx/6b747a3b5938a607836fd6d6c266afb180597c4a418cc4110b2650868a7516eb) |
| `open_warrant`: scope sealed to the guardians, scope hash and notice date public | authority | 0.9310 | 0.3934 | [2c92bcf8](https://stellar.expert/explorer/testnet/tx/2c92bcf842aaf7c6b6c909e341e51d378fc8e3703cb4edb15559759567c491df) |
| `approve_authority` (first warrant of this authority only) | guardian 2 | 0.0088 | 0.0024 to 0.0026 | [d7dfe4b4](https://stellar.expert/explorer/testnet/tx/d7dfe4b459bef8588d5012394395886c6643034a8909aacd38b5c11b052f2b53) |
| `approve` | guardian 2 | 0.0090 | 0.0025 to 0.0027 | [423349c3](https://stellar.expert/explorer/testnet/tx/423349c3df69533c9ced1fd37b51a3bee2f223faa1d030495e928630665bec80) |
| `approve_authority` | guardian 1 | 0.0089 | 0.0025 to 0.0026 | [83da8bb2](https://stellar.expert/explorer/testnet/tx/83da8bb2ff34d1a3c751fbc116311f83fbedfad71db689c44cb033c0d63b7edb) |
| `approve` | guardian 1 | 0.0090 | 0.0025 to 0.0028 | [63baca6b](https://stellar.expert/explorer/testnet/tx/63baca6bcd55419bdb6ef51da3a628c58576b152d116c7dafb9f3879782a5776) |
| `deliver`: commitment to an encrypted bundle | guardian 1 | 0.5442 | 0.5201 to 0.5204 | [cf737c55](https://stellar.expert/explorer/testnet/tx/cf737c558852b975bc9cb9051f06e7018b6e8856667595f28c94b1950165f5fc) |
| `deliver` (two items: one smuggled) | guardian 2 | 0.5442 | 0.5201 to 0.5204 | [8e0be229](https://stellar.expert/explorer/testnet/tx/8e0be229c25a47948629227bbaf3e59589a509fbaea7be5ab8f9e45fff6dae29) |
| `request_extension`: the authority asks to move the notice date under a new order | authority | 0.0620 | 0.0596 to 0.0600 | [769debf9](https://stellar.expert/explorer/testnet/tx/769debf9cb921d097c9a99ce6e2d95cfe91c80282d760906ab90ba2621c318c4) |
| `extend`: first vote for the extension | guardian 3 | 0.0234 | 0.0060 to 0.0226 | [73850ebe](https://stellar.expert/explorer/testnet/tx/73850ebed7702fee3e6e5c937fa18ecde29b577bf8010f5fa74b3ae1b667911c) |
| `extend`: second vote, the notice date moves | guardian 1 | 0.3492 | 0.0851 to 0.0858 | [ba7a63ab](https://stellar.expert/explorer/testnet/tx/ba7a63ab8e4ac73479f5f95bca3db6706a050fecee3a65ea238bf95b7342736f) |
| `flag_late`: nobody published by the notice date plus grace (anyone may send it) | issuer | 0.0088 | 0.0024 to 0.0025 | [897d34e9](https://stellar.expert/explorer/testnet/tx/897d34e9cbf19aec6ead40cc8683f0cf7d57fd7355bcefcdea39ab7d9b67e6b9) |
| `reveal_scope` | authority | 0.4476 | 0.1087 to 0.1089 | [b536ccf3](https://stellar.expert/explorer/testnet/tx/b536ccf33b2c19ebe837c0f2c14937648d899f0bc2e95d82c4cda7f720edadc9) |
| `publish_delivery` of one guardian (one item) | authority | 0.8223 | 0.1520 to 0.1998 | [66a50e50](https://stellar.expert/explorer/testnet/tx/66a50e501503172508a1a7c698e543025376da90767aaf1e0c2e45a8dd386960) |
| `publish_delivery` of the other (two items; writes the `WrongPoint` violation and the suspension) | authority | 1.6839 | 0.3609 to 0.4091 | [0eaea068](https://stellar.expert/explorer/testnet/tx/0eaea068111e35760b6f593a8e0b49a0ffcbdb7bb2b2e17e63dd23661047bb97) |
| `challenge_item`: the contract recomputes a published proof (valid: no violation) | Bob, a user | 0.0079 | 0.0079 | [f5a4f0a5](https://stellar.expert/explorer/testnet/tx/f5a4f0a5f6ec7d05491c2126dc641017f0c7f34a30f6830c802a82fdad7f6ccc) |
| **Total** | | **5.8991** | 2.34 to 2.45 | |

The honest warrant of the summary is derived from these rows: the authority
already known, no extension, no lateness, no violation, so `open_warrant`, the
two `approve`, the two `deliver`, `reveal_scope` and twice the one-item
`publish_delivery`.

## Where the money goes on the testnet

Between 93.9% and 99.9% of each Warrant fee is rent, not computation
(`challenge_item`, which writes nothing on a valid proof, is all computation:
253.7M instructions). The trail (warrants, deliveries once published,
publications, violations) is extended to the network's maximum lifetime when
it is written; working data (DKG dealings, envelopes before publication,
votes, proof of possession rounds) lives 518,400 ledgers on the testnet,
about 30 days, and is renewed when used
([INTERFACE.md](../contracts/warrant/INTERFACE.md)). On the mainnet working
data lives at least 2,073,600 ledgers from the start. Every transaction's
split into non-refundable fee, events and rent is in
[costs-mainnet.json](../contracts/warrant/evidence/costs-mainnet.json).

## For comparison: what the issuer and its users already pay without Warrant

Testnet only; these are not Warrant transactions and `npm run costs` does not
reprice them.

| Step | Signed by | Testnet, XLM | Transaction |
|---|---|---|---|
| Deploy the auditor registry (OpenZeppelin v0.8.0) | issuer | 0.0326 | [692160e0](https://stellar.expert/explorer/testnet/tx/692160e088a405172e3c94568495f3ca87051764bfd26bd022325db4f28d30cc) |
| Deploy the confidential token | issuer | 0.0234 | [d41e5150](https://stellar.expert/explorer/testnet/tx/d41e5150ae8fcebeffca8179f94167b753c0c14a9154fd40e5780be37f958984) |
| `register_key`: auditor id 0, one key held by the issuer | issuer | 0.0795 | [87a52399](https://stellar.expert/explorer/testnet/tx/87a523992338549e1ba262881a4ad05e4e47a8a9c3263301ab72824c46846aac) |
| `register_key`: auditor id 1, the compliance desk | issuer | 0.0070 | [be3102d9](https://stellar.expert/explorer/testnet/tx/be3102d97ee6c83f4be683b086cb5952c5936189e83859283739b7926f1fb0b1) |
| A user registers (Alice) | user | 0.0537 | [5964c45b](https://stellar.expert/explorer/testnet/tx/5964c45bb1f7d9ee567500b36037448784b6d81697160a3b483dbea44e0e37cd) |
| A deposit into a confidential balance (Alice, 50 XLM) | user | 0.1150 | [319e4230](https://stellar.expert/explorer/testnet/tx/319e423085f3b44dccfdcd8819d593ab155988bcc2ece23610f1d4c2cf0c67e1) |
| A merge into the spendable balance | user | 0.0004 | [55a079c9](https://stellar.expert/explorer/testnet/tx/55a079c9117a8b3ee4b65cfdb41c7d47e7a244571d8969f9b78b5f92a2ad6a2b) |
| A confidential transfer (Carol to Bob, under the compliance desk's auditor id) | user | 0.0854 | [bb90b574](https://stellar.expert/explorer/testnet/tx/bb90b5742e6f978eb7eda44523e665fb37b0021eb27f26116a265721db599a7c) |
| A confidential transfer (Alice to Bob) | user | 0.0103 | [4d5e71eb](https://stellar.expert/explorer/testnet/tx/4d5e71ebb2819512c9d5db99eb5d90dff255334e7c356e0862b964fd5fc1b053) |

Adopting Warrant changes none of these: users register, deposit and transfer
exactly as before, at the same cost.

## Keeping contracts alive

Every contract instance and wasm on Stellar has a time to live and must be
extended by someone before it lapses. `npm run doctor` reports it and
`npm run doctor -- --fix` renews anything with less than 14 days left, to 30
days. The trail was paid to the network's maximum lifetime when it was
written; an expired working entry is archived, not lost, and anyone can
restore it. The 30-day figures of the summary were measured in the
`npm run demo:pop` run:
[067d28a4](https://stellar.expert/explorer/testnet/tx/067d28a4f3134a624309b3d4afa6aa9a6625a3b16430f6601a3fb762e15e48b6)
for the instance and
[02dce118](https://stellar.expert/explorer/testnet/tx/02dce1187dde8d2270bf4727caa245a0e7badf057285c1f70fcf324cb0f101d6)
for the wasm.
