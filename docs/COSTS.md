# What Warrant costs

Measured on 2026-12-16 (UTC) on the Stellar testnet, with the Warrant build
pinned as `warrant-phase3` (sha256 `255e2995...`, 84,933 bytes). Every fee
below is the `feeCharged` of a real transaction, read back from the chain; the
ones of the demo come from the `npm run demo -- --full` run recorded in
[fixtures/demo](../fixtures/demo/README.md) (Warrant contract
`CDDFHVSCXTJGKJ5TV2CL3FJGGQEWSYRTGFTMBBF2VEK2RHUDOFWEKOJ5`), and a test
(`packages/tools/test/costs.test.ts`) fails if this page quotes a fee that
transaction did not pay or a per-warrant total that is not their sum. 1 XLM is
10,000,000 stroops. Mainnet fees were not measured: the resource model is the
same, but mainnet sets its own rent rates. The phase 2 build's figures are kept
for comparison in the last section.

## Summary

| What | Who pays | XLM | How often |
|---|---|---|---|
| Upload the Warrant wasm (84,933 bytes) | anyone | 19.66293 | once per network, shared by every issuer |
| Adopt: deploy the Warrant contract, grant it the manager role of the registry | issuer | 0.5487074 | once |
| Create the quorum key (DKG of three guardians) | guardians | 1.0327321 | once per key; about 0.15 each, 0.60 more for whoever confirms last (that call writes the key into the registry) |
| One warrant, as recorded: authority registration, two approvals, two deliveries, an extension approved by two guardians, `LATE` flag, scope revealed, two publications (one with a violation), one `challenge_item` | authority, guardians, anyone | **5.7869793** | per warrant |
| One honest warrant of one transfer (derived from the rows below: authority already known, no extension, no lateness, no violation) | authority about 2.97, each of two guardians about 0.54 | 4.050902 | per warrant |
| An extension of the notice date: the authority's request and two votes | authority, guardians | 0.4263304 | per extension |
| `challenge_item`: the contract recomputes one published proof | anyone | 0.0078846 | per challenge |
| Keep the Warrant instance alive 30 more days | anyone (the issuer, or `npm run doctor -- --fix`) | 0.210954 | every 30 days without calls |
| Keep the Warrant wasm alive 30 more days | anyone | 84.2268013 | every 30 days, shared by every instance of that wasm |

The issuer pays for adoption and for keeping its instance alive. It pays
nothing per warrant: the authority pays to open and publish, the guardians pay
for their votes and deliveries. The wasm upload, the wasm renewal and the
instance renewal were measured in the `npm run demo:pop` run
([contracts/warrant/evidence/testnet-pop.json](../contracts/warrant/evidence/testnet-pop.json)).

## Where the money goes

Between 94.0% and 99.9% of each Warrant fee below is rent, not computation
(`challenge_item`, which writes nothing on a valid proof, is the exception: it
is all computation). The trail (warrants, deliveries once published,
publications, violations) is extended to the network's maximum TTL when it is
written; working data (DKG dealings, envelopes before publication, votes,
proof of possession rounds) lives 518,400 ledgers, about 30 days, and is
renewed when used ([INTERFACE.md](../contracts/warrant/INTERFACE.md)):

| Call | Fee (stroops) | Rent (stroops) | Everything else (stroops) |
|---|---|---|---|
| `open_warrant` | 9,132,273 | 9,117,273 | 15,000 |
| `deliver` | 5,338,670 | 5,318,501 | 20,169 |
| `publish_delivery` (two items and a violation) | 16,518,163 | 16,503,571 | 14,592 |
| `publish_delivery` (one item) | 8,065,946 | 8,056,979 | 8,967 |
| `reveal_scope` | 4,390,230 | 4,384,104 | 6,126 |
| `propose_authority` | 4,305,674 | 4,261,121 | 44,553 |
| `post_dkg` | 764,588 | 718,751 | 45,837 |
| `post_dkg_shares` | 605,181 | 597,133 | 8,048 |
| Warrant deploy | 5,342,777 | 5,333,555 | 9,222 |
| third `confirm_dkg` (writes K into the registry) | 6,043,885 | 6,030,947 | 12,938 |
| `request_extension` | 608,140 | 601,443 | 6,697 |
| `extend`, the vote that moves the notice date | 3,425,830 | 3,415,618 | 10,212 |
| `challenge_item` (253.1M instructions) | 78,846 | 0 | 78,846 |

Read from each transaction's metadata (`rentFeeCharged`) on Dec 16.

## Every transaction of the recorded demo

### Adoption by the issuer

| Step | Signed by | XLM | Transaction |
|---|---|---|---|
| Deploy the Warrant contract (no admin; 3 guardians, 2 needed) | issuer | 0.5342777 | [3537fc29](https://stellar.expert/explorer/testnet/tx/3537fc29aa0ef05924950d8ba19371a6be38f7cfe47b1253575b216120887b24) |
| `grant_role`: the Warrant contract becomes a manager of the registry | issuer | 0.0144297 | [e25ce3c2](https://stellar.expert/explorer/testnet/tx/e25ce3c2ccfb1789f89342472a694c4852fac559053c2f45598b01fbc7c2f869) |

The wasm was already on the testnet; uploading it the first time cost 19.66293
XLM (`contracts/warrant/evidence/testnet-pop.json`).

### Key creation (guardians)

| Step | Signed by | XLM | Transaction |
|---|---|---|---|
| `post_dkg`: commitments and proofs of knowledge | guardian 1 | 0.0764588 | [e2a5b9cc](https://stellar.expert/explorer/testnet/tx/e2a5b9ccd4054add2c0024b6d90e347660c5b4e49c15d91b5e28853e613f4dd7) |
| `post_dkg` | guardian 2 | 0.0765141 | [6b122361](https://stellar.expert/explorer/testnet/tx/6b12236184d4655c9e1af189576a8554d73a85dc7b2a6484489e59d658ee6ff7) |
| `post_dkg` | guardian 3 | 0.0765359 | [c4f46cef](https://stellar.expert/explorer/testnet/tx/c4f46cef1dda33f193ef8df2cdb5b3989d3f099cde651fd821114d9978266bf0) |
| `post_dkg_shares`: encrypted shares for the others | guardian 3 | 0.0605181 | [734aec21](https://stellar.expert/explorer/testnet/tx/734aec21c18932ac37b6d9a87d70ca39180552764776b31d7b9a3c9f6b7ffd78) |
| `post_dkg_shares` | guardian 1 | 0.0605184 | [5293767f](https://stellar.expert/explorer/testnet/tx/5293767f4b6d83410f25ef517a06d5c8c269759522bdede3fdb35f789f9765c5) |
| `post_dkg_shares` | guardian 2 | 0.0605194 | [9b936def](https://stellar.expert/explorer/testnet/tx/9b936def9b3ebaafbdadc4254ec0dda0e4c56871568f58e51cd42025ae4bf9e0) |
| `confirm_dkg` | guardian 1 | 0.0086391 | [d86b515c](https://stellar.expert/explorer/testnet/tx/d86b515c70f1a46d8a5d09db1a967357dfd3b34aa9c9b9ce6ad69bbf7104561b) |
| `confirm_dkg` | guardian 2 | 0.0086398 | [7dcdf064](https://stellar.expert/explorer/testnet/tx/7dcdf0641860df65cd280e8ea3a246931cc221ef57d2fa3858ba5bb36872c320) |
| `confirm_dkg`, the third: the contract writes K into the registry (`rotate_key` of auditor id 0) | guardian 3 | 0.6043885 | [3854f371](https://stellar.expert/explorer/testnet/tx/3854f37162781a8ec3ceed2f2a27f707b93c5b52d4615680c3f1caa4b058a2fa) |
| **Total** | | 1.0327321 | |

### Warrant 1

| Step | Signed by | XLM | Transaction |
|---|---|---|---|
| `propose_authority`: the authority registers its key with a proof of possession (once per authority) | authority | 0.4305674 | [29f9647a](https://stellar.expert/explorer/testnet/tx/29f9647a2d50085293291b944b16981efd07bba2cdd33f9fe6a2e2762cb294dd) |
| `open_warrant`: scope sealed to the guardians, scope hash and notice date public | authority | 0.9132273 | [a2975e3b](https://stellar.expert/explorer/testnet/tx/a2975e3b5d702dcf661a2aa6d02ab1ebf6dd6d98b2d7adaca570c687efbc9636) |
| `approve_authority` (first warrant of this authority only) | guardian 2 | 0.0086897 | [27d166c6](https://stellar.expert/explorer/testnet/tx/27d166c6033c20ddb355b5ed5a6d36bf551bf8a54ca3a271b8fd722f53c2b2ef) |
| `approve` | guardian 2 | 0.0088466 | [63c2b361](https://stellar.expert/explorer/testnet/tx/63c2b361bfec747c25ea2a172dd025b348dd79f83e0fefdcd490aa0609d97674) |
| `approve_authority` | guardian 1 | 0.0087341 | [6e18720b](https://stellar.expert/explorer/testnet/tx/6e18720ba08a684f71c20285525eb50642ca58da7f54af29e8026a7302dd34fc) |
| `approve` | guardian 1 | 0.0088812 | [85947de3](https://stellar.expert/explorer/testnet/tx/85947de3382f647899d3569e76679b6d30387dd36cc999e208630bd1a67cb947) |
| `deliver`: commitment to an encrypted bundle | guardian 1 | 0.533867 | [fb45ccdc](https://stellar.expert/explorer/testnet/tx/fb45ccdcf8d3cd0a3d17fa9e5294b8dc1a6b76c05f416ac5e1d8d97e3c339838) |
| `deliver` (two items: one smuggled) | guardian 2 | 0.5338677 | [becf1843](https://stellar.expert/explorer/testnet/tx/becf1843641bcb390a709dd2097f86afeb97af4eaa19bf99111430509d6536df) |
| `request_extension`: the authority asks to move the notice date under a new order | authority | 0.060814 | [a1b9a965](https://stellar.expert/explorer/testnet/tx/a1b9a965576b978b731fbbc254bb546842c3a7929cbd3d7945453fb0a707077d) |
| `extend`: first vote for the extension | guardian 3 | 0.0229334 | [49fe42b9](https://stellar.expert/explorer/testnet/tx/49fe42b93326b70ba975456dc04e797103e899f81e880d4a0cdcc61d2fcb9e22) |
| `extend`: second vote, the notice date moves | guardian 1 | 0.342583 | [382b6eca](https://stellar.expert/explorer/testnet/tx/382b6eca9b45158e015d9052a588ce0c5ea999761bf8cb5c49211b7cad1d4955) |
| `flag_late`: nobody published by the notice date plus grace (anyone may send it) | issuer | 0.0086494 | [3bad97c7](https://stellar.expert/explorer/testnet/tx/3bad97c7598e4faa4d5f168fcd0210532e5535a89e5d1881667246597fa99717) |
| `reveal_scope` | authority | 0.439023 | [b14ccbf2](https://stellar.expert/explorer/testnet/tx/b14ccbf28175178ab08643e21f2b66fefce1a01f8d41eddde6919e31dd303ad4) |
| `publish_delivery` of one guardian (one item) | authority | 0.8065946 | [88e54595](https://stellar.expert/explorer/testnet/tx/88e5459517a784aeaec712ff303b17c059d4289bcf932b06eb9484157e91cc39) |
| `publish_delivery` of the other (two items; writes the `WrongPoint` violation and the suspension) | authority | 1.6518163 | [715a84e8](https://stellar.expert/explorer/testnet/tx/715a84e8d303b707efe7a25a7d9c5d967e12bb29e5d7898e5f8779d39e514f60) |
| `challenge_item`: the contract recomputes a published proof (valid: no violation) | Bob, a user | 0.0078846 | [cd7770ce](https://stellar.expert/explorer/testnet/tx/cd7770ce9db2d1fd2374a24891b2081ec84df90247a6a1d987caad09a0008d8b) |
| **Total** | | **5.7869793** | |

### For comparison: what the issuer and its users already pay without Warrant

| Step | Signed by | XLM | Transaction |
|---|---|---|---|
| Deploy the auditor registry (OpenZeppelin v0.8.0) | issuer | 0.0319858 | [d6cd7272](https://stellar.expert/explorer/testnet/tx/d6cd7272a7587d7627bf34ccc1f519cdcac5c70a931154032a1c220511ba7069) |
| Deploy the confidential token | issuer | 0.0229367 | [11dcbf28](https://stellar.expert/explorer/testnet/tx/11dcbf28e935c84d47794733ae422de693f2bc97df7f0d2775b2e900ea6f2b16) |
| `register_key`: auditor id 0, one key held by the issuer | issuer | 0.0780582 | [29f6d789](https://stellar.expert/explorer/testnet/tx/29f6d7890cf36019d529add34dab9ecc56d44d8e7f14fc022f50cb80d0a925fd) |
| `register_key`: auditor id 1, the compliance desk | issuer | 0.0068959 | [878ca620](https://stellar.expert/explorer/testnet/tx/878ca620796a2a13a10577f5d4b21c08d03b2929d5a24347aeb54f9cce9ded34) |
| A user registers (Alice) | user | 0.0528713 | [b25d253b](https://stellar.expert/explorer/testnet/tx/b25d253b1e85653115933c21be0083bac2559cd3da9df9efea7b5fbd4bf1b229) |
| A deposit into a confidential balance (Alice, 50 XLM) | user | 0.0749944 | [e4de007e](https://stellar.expert/explorer/testnet/tx/e4de007ee75d2b6b6100645ae603f3e35094ee38ada55bb4b786b45549f0d95b) |
| A merge into the spendable balance | user | 0.0004425 | [3950341a](https://stellar.expert/explorer/testnet/tx/3950341a3bfd541b86807855b82bfc8b73d68208a95dc551dec1c2e58642a3cb) |
| A confidential transfer (Carol to Bob, the first of the run on chain) | user | 0.0840135 | [17ad20d8](https://stellar.expert/explorer/testnet/tx/17ad20d857abbd323a0ac55b488343c7e70bb45c8ebcb3f0d9d366a380c63f4c) |
| A confidential transfer (Alice to Bob) | user | 0.0102516 | [f44e0c17](https://stellar.expert/explorer/testnet/tx/f44e0c17852fbbce219039256cb0a60cc25e0c8a929669ff9afae567b2726980) |

Adopting Warrant changes none of these: users register, deposit and transfer
exactly as before, at the same cost.

## Keeping contracts alive (TTL)

Every contract instance and wasm on Stellar has a time to live and must be
extended by someone before it lapses. `npm run doctor` reports it and
`npm run doctor -- --fix` renews anything with less than 14 days left, to 30
days.

| What | XLM | Measured in |
|---|---|---|
| Warrant instance (phase 3 build), 30 more days | 0.210954 | `npm run demo:pop`, [daa64264](https://stellar.expert/explorer/testnet/tx/daa64264aca1f325c1c72377069a9a0657e0b20a89617c61150303263aa11175) |
| Warrant wasm (84,933 bytes), 30 more days | 84.2268013 | `npm run demo:pop`, [92e80773](https://stellar.expert/explorer/testnet/tx/92e8077390f8e1206667ebbc05dd46a2b2c26a044dc33caf5e13040fdb0238c8) |
| Warrant wasm of the phase 2 build (63,077 bytes), 30 more days | 64.1469847 | [ae309f80](https://stellar.expert/explorer/testnet/tx/ae309f80affbb9695add0fcfb45cf32b34c4ae2ff5a19fcf08229e0aaaabb4ad) |
| Warrant wasm of an earlier build (53,128 bytes), 30 more days | 52.9029384 | [657404db](https://stellar.expert/explorer/testnet/tx/657404db48075c0d803cfb1da5d51bae04693dba61396040b138ebb54584b1d8) |

The wasm is the expensive entry: its rent grows with its size, and it is
shared, so one renewal serves every Warrant instance that runs the same build.
The trail was already paid to the network's maximum TTL when it was written;
an expired working entry is archived, not lost, and anyone can restore it.

## Phase 2 and phase 3 builds compared

Phase 2 is the build pinned as `warrant-phase2` (sha256 `cde12b2e...`, 63,077
bytes), which extended every record it wrote to the network's maximum TTL;
its figures come from its recorded demo and from
[contracts/warrant/evidence/testnet-phase2.json](../contracts/warrant/evidence/testnet-phase2.json).
Phase 3 figures come from `npm run demo:pop`
([contracts/warrant/evidence/testnet-pop.json](../contracts/warrant/evidence/testnet-pop.json))
and from this page's recording. Fees in XLM, rent in parentheses where it was
read:

| What | Phase 2 | Phase 3 |
|---|---|---|
| `post_dkg` | 0.3859136 | 0.0761976 (0.0715572) |
| `post_dkg_shares` | 0.3107922 | 0.0602538 (0.0594495) |
| Key creation, all DKG transactions | 2.719486 | 1.0179047 (0.9997286) |
| Proof of possession, both sessions (bound mode only) | not built | 0.7472136 (0.7200357) |
| `open_warrant` | 2.0483677 | 0.9085094 (0.9070093) |
| `deliver` | 3.0860724 | 0.531117 (0.5290997) |
| One warrant, 11 transactions with the authority's registration (`npm run demo:pop`) | about 10 | 4.4772889 (4.4628895) |
| One honest warrant of one transfer, derived from the recorded demo | 9.9368257 | 4.050902 |
| Deploy an instance when the wasm is already alive | 0.5093267 | 0.5323052 |
| Upload the Warrant wasm | 14.8774834 | 19.66293 |
| Keep the Warrant wasm alive 30 more days | 64.1469847 | 84.2268013 |

The writes that only matter until they are used now cost about a fifth of what
they did. The trail costs the same (`publish_delivery` is a little dearer,
because the delivery record moves to the trail lifetime when it is published).
The fixed cost went the other way: the wasm grew by a third with the proof of
possession and the DKG blame, and its rent grows with its size.
