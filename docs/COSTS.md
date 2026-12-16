# What Warrant costs

Measured on 2026-12-16 (UTC) on the Stellar testnet, with the Warrant build
pinned as `warrant-phase2` (sha256 `cde12b2e...`, 63,077 bytes). Every fee
below is the `feeCharged` of a real transaction, read back from the chain; the
ones of the demo come from the run recorded in
[fixtures/demo](../fixtures/demo/README.md), and a test
(`packages/tools/test/costs.test.ts`) fails if this page quotes a fee that
transaction did not pay. 1 XLM is 10,000,000 stroops. Mainnet fees were not
measured: the resource model is the same, but mainnet sets its own rent rates.

## Summary

| What | Who pays | XLM | How often |
|---|---|---|---|
| Upload the Warrant wasm (63,077 bytes) | anyone | 14.8774834 | once per network, shared by every issuer |
| Adopt: deploy the Warrant contract, grant it the manager role of the registry | issuer | 0.5235812 | once |
| Create the quorum key (DKG of three guardians) | guardians | 2.719486 | once per key; about 0.71 each, 0.59 more for whoever confirms last (that call writes the key into the registry) |
| One warrant, as recorded: authority registration, two approvals, two deliveries, `LATE` flag, scope revealed, two publications (one with a violation) | authority, guardians, anyone | **11.2207144** | per warrant |
| One honest warrant of one transfer (derived from the rows below: authority already known, no lateness, no violation) | authority about 3.71, each of two guardians about 3.12 | 9.9368257 | per warrant |
| Keep the Warrant instance alive 30 more days | anyone (the issuer, or `npm run doctor`) | 0.2222529 | every 30 days without calls |
| Keep the Warrant wasm alive 30 more days | anyone | 64.1469847 | every 30 days, shared by every instance of that wasm |

The issuer pays for adoption and for keeping the contract alive. It pays
nothing per warrant: the authority pays to open and publish, the guardians pay
for their votes and deliveries.

## Where the money goes

Between 98.8% and 99.9% of each Warrant fee below is rent, not computation. The contract
extends every persistent entry it writes (dealings, warrants, deliveries,
publications, violations) to the network's maximum TTL on every write
([INTERFACE.md](../contracts/warrant/INTERFACE.md)), so a record is paid for
months ahead the moment it is written:

| Call | Fee (stroops) | Rent (stroops) | Everything else (stroops) |
|---|---|---|---|
| `open_warrant` | 20,622,727 | 20,607,691 | 15,036 |
| `deliver` | 31,070,246 | 31,050,304 | 19,942 |
| `publish_delivery` (two items and a violation) | 14,387,276 | 14,374,073 | 13,203 |
| `post_dkg` | 3,889,177 | 3,843,503 | 45,674 |
| Warrant deploy | 5,093,267 | 5,083,816 | 9,451 |
| third `confirm_dkg` (writes K into the registry) | 5,960,641 | 5,947,749 | 12,892 |

Read from each transaction's metadata (`rentFeeCharged`). A shorter TTL on
those writes would cut the fees roughly in proportion and move the cost to
later renewals; phase 3 made that choice (last section).

## Every transaction of the recorded demo

### Adoption by the issuer

| Step | Signed by | XLM | Transaction |
|---|---|---|---|
| Deploy the Warrant contract (no admin; 3 guardians, 2 needed) | issuer | 0.5093267 | [536a5da6](https://stellar.expert/explorer/testnet/tx/536a5da6eafb9bccb235023728f01c197bbf69d6ec841021d5acb2ffdf2df998) |
| `grant_role`: the Warrant contract becomes a manager of the registry | issuer | 0.0142545 | [87ba002f](https://stellar.expert/explorer/testnet/tx/87ba002fab6825b6540b41e7874cd2c5859e0ad571af34c812f7dd5ba6e49fc8) |

The wasm was already on the testnet. Uploading it the first time cost
14.8774834 XLM ([a5ffcd13](https://stellar.expert/explorer/testnet/tx/a5ffcd1301d7beaf1a9c4492045acbf4fe037e0cb09048dd3fe1e2017ce7f45b),
Dec 16, `contracts/warrant/evidence/testnet-phase2.json`).

### Key creation (guardians)

| Step | Signed by | XLM | Transaction |
|---|---|---|---|
| `post_dkg`: commitments and proofs of knowledge | guardian 3 | 0.3890241 | [cc7dadd5](https://stellar.expert/explorer/testnet/tx/cc7dadd56676ac3e605885c4e52f56288155d2978f804f9084cae2cf1b51ea81) |
| `post_dkg` | guardian 2 | 0.3890261 | [f8979d8c](https://stellar.expert/explorer/testnet/tx/f8979d8cef7c0b3f5ab8d89e8a66b507eb6ed685322d62026efc0d0b6f8a7a67) |
| `post_dkg` | guardian 1 | 0.3889177 | [58966ae7](https://stellar.expert/explorer/testnet/tx/58966ae7b5dd31d91cbd8dc45a7a1fe94f28f88a9f51d8d505ba83bbe277cf52) |
| `post_dkg_shares`: encrypted shares for the others | guardian 1 | 0.3131316 | [8a1f7673](https://stellar.expert/explorer/testnet/tx/8a1f7673a5b048ce1ac6dcc78b73baa576b9c957e0c665243180e255ebb2e752) |
| `post_dkg_shares` | guardian 2 | 0.3131312 | [fa2b42d0](https://stellar.expert/explorer/testnet/tx/fa2b42d0535f2e5c51058f1173cdfabd1e472632dd272e4eb703165f3978bc88) |
| `post_dkg_shares` | guardian 3 | 0.3131328 | [0c0b2322](https://stellar.expert/explorer/testnet/tx/0c0b23221a591da8c9e28e160770b2f55e3efa3ea2598105a4733e19c65337ac) |
| `confirm_dkg` | guardian 3 | 0.0085293 | [3823f614](https://stellar.expert/explorer/testnet/tx/3823f6148fa01fbb63797b397af2432289aa0cdf1f2cc74f7bacfd9a075b5f60) |
| `confirm_dkg` | guardian 1 | 0.0085291 | [afb36eee](https://stellar.expert/explorer/testnet/tx/afb36eeefb8dd7878718fb5a3416fea5e4648d1bba8fad80a7282c20b136c5fa) |
| `confirm_dkg`, the third: the contract writes K into the registry | guardian 2 | 0.5960641 | [c73b99d1](https://stellar.expert/explorer/testnet/tx/c73b99d1cb9743c9a4890e60163dca4fa367a2b55f57e4446220ccde1c160c91) |
| **Total** | | 2.719486 | |

### Warrant 1

| Step | Signed by | XLM | Transaction |
|---|---|---|---|
| `propose_authority`: the authority registers its key with a proof of possession (once per authority) | authority | 0.4245887 | [ad4cf842](https://stellar.expert/explorer/testnet/tx/ad4cf84287d3563216e9dafd8b1500656c33a01d027f83b30f5e9642e81dc6de) |
| `open_warrant`: scope sealed to the guardians, scope hash and notice date public | authority | 2.0622727 | [22758e6e](https://stellar.expert/explorer/testnet/tx/22758e6eb579e320d856389b0b77112c77e66926d694c788efe0ee9387c38332) |
| `approve_authority` (first warrant of this authority only) | guardian 1 | 0.008575 | [e6301a7d](https://stellar.expert/explorer/testnet/tx/e6301a7d45ac6e0f8d6132e7cc85087a31b764cc565c516a9713b7cc1e450cd0) |
| `approve_authority` | guardian 2 | 0.0086199 | [4012bb46](https://stellar.expert/explorer/testnet/tx/4012bb461f0368edaee3df25b78ec4a7e210576bf2851ced857cb09f64e4046a) |
| `approve` | guardian 1 | 0.0085846 | [8dedfb30](https://stellar.expert/explorer/testnet/tx/8dedfb30df9b7a372b8320a6a1f496fa5c11d027868e565ca38870e190aeae5c) |
| `approve` | guardian 2 | 0.0086205 | [f8dd6b52](https://stellar.expert/explorer/testnet/tx/f8dd6b524f7bce10ca4999fb6ae96abda2346cf6571fae50f391b1c8c2bf730f) |
| `deliver`: commitment to an encrypted bundle (two items: one smuggled) | guardian 2 | 3.1070246 | [921a3778](https://stellar.expert/explorer/testnet/tx/921a3778272649fb7b5284e6f7564544d97dcc0f14398e0c856b574f52cd7e62) |
| `deliver` | guardian 1 | 3.1070247 | [78826719](https://stellar.expert/explorer/testnet/tx/788267194da016fc1d2423ecb6c81d8f9eb490252468dba8e13e561bdc4d7baf) |
| `flag_late`: nobody published by the notice date (anyone may send it) | issuer | 0.0085401 | [c6f97be9](https://stellar.expert/explorer/testnet/tx/c6f97be9ff0496378939b64d3cb49ed66debaa0550a1636f27d53eed1983ce45) |
| `reveal_scope` | authority | 0.4329734 | [0a66d2f8](https://stellar.expert/explorer/testnet/tx/0a66d2f87ffc303b05ba00dd5faa92301be7c3bca9686962210a000d8a65d61d) |
| `publish_delivery` of guardian 2 (two items; writes the `WrongPoint` violation and the suspension) | authority | 1.4387276 | [d6ed1528](https://stellar.expert/explorer/testnet/tx/d6ed1528211b656f77f71e26a9362f017b1a937424ba6de267a51ad3cadc629f) |
| `publish_delivery` of guardian 1 (one item) | authority | 0.6051626 | [23c7513f](https://stellar.expert/explorer/testnet/tx/23c7513f2f22d924cacd17b2f83c50279060a00b21b1897c969ac5a128a093dc) |
| **Total** | | **11.2207144** | |

The demo does not extend a notice date or challenge a proof. Those calls ran
on testnet in the phase 2 run, with their instruction counts and fees in
[contracts/warrant/evidence/testnet-phase2.json](../contracts/warrant/evidence/testnet-phase2.json):
`request_extension` 1.28M instructions, each `extend` vote 1.37M to 1.69M,
`challenge_item` 255.2M on a valid proof and 248.0M on an invalid one (which
writes the `BadProof` violation).

### For comparison: what the issuer and its users already pay without Warrant

| Step | Signed by | XLM | Transaction |
|---|---|---|---|
| Deploy the auditor registry (OpenZeppelin v0.8.0) | issuer | 0.0315901 | [22decf67](https://stellar.expert/explorer/testnet/tx/22decf67160838e2f9ab3180a2b51c892c3a814a8f68fb2076597884816dfe62) |
| Deploy the confidential token | issuer | 0.0226482 | [cbc2963b](https://stellar.expert/explorer/testnet/tx/cbc2963b8b428d0246160ba24975aa078c65613b83a0de8cd7da5a69dec7b01a) |
| `register_key`: auditor id 0, one key held by the issuer | issuer | 0.077047 | [a0f2faba](https://stellar.expert/explorer/testnet/tx/a0f2fabaa423f8fdff5efb95f2e0f474619385bda6c430cf9f3d5e5540eb93c1) |
| `register_key`: auditor id 1, the compliance desk | issuer | 0.0068134 | [530d3bdc](https://stellar.expert/explorer/testnet/tx/530d3bdc4eedad646dae87d47e5977a3ea2bc7c7f43d2841c94d1197b95f703f) |
| A user registers (Alice) | user | 0.0523075 | [8d7c7fb2](https://stellar.expert/explorer/testnet/tx/8d7c7fb260f4f2d1f44c3d5ad0ca4d92be4fcca8316db7cf1901d95ee17b327c) |
| A deposit into a confidential balance (Alice, 50 XLM) | user | 0.1115031 | [ee23e373](https://stellar.expert/explorer/testnet/tx/ee23e3732d8d27d5d525f034f7784190b9b366c3e3d072ad73a4391631c5093d) |
| A confidential transfer, the sender's first | user | 0.0829787 | [ffdf4587](https://stellar.expert/explorer/testnet/tx/ffdf4587f8150091fde1b8713c5cab722578ba233f717a66f9f95966c0329e81) |
| A confidential transfer | user | 0.01026 | [7b6da86f](https://stellar.expert/explorer/testnet/tx/7b6da86f997c6f788e8abe2f43af4369181078d05adb88820a0c099cc1e1ffaf) |

Adopting Warrant changes none of these: users register, deposit and transfer
exactly as before, at the same cost.

## Keeping contracts alive (TTL)

Every contract instance and wasm on Stellar has a time to live and must be
extended by someone before it lapses. `npm run doctor` checks it and renews
anything with less than 14 days left, to 30 days.

| What | XLM | Transaction |
|---|---|---|
| Warrant instance of an earlier demo run on the same build, 30 more days (from 30 to 60) | 0.2222529 | [cfba2c18](https://stellar.expert/explorer/testnet/tx/cfba2c184ded2806e38269d22b55886085458a803b105e72af86aafcfdf626f2) |
| Warrant wasm (63,077 bytes), 30 more days (from 30 to 60) | 64.1469847 | [ae309f80](https://stellar.expert/explorer/testnet/tx/ae309f80affbb9695add0fcfb45cf32b34c4ae2ff5a19fcf08229e0aaaabb4ad) |
| An earlier demo's verifier, registry and token instances, from about 7 to 30 days (`npm run doctor`; the issuer's existing setup) | 1.2762184 | [053ee904](https://stellar.expert/explorer/testnet/tx/053ee9045fcfd31b56f18598453805d026eae3ce0b215c77ebe1add6cc63f111) |

The wasm is the expensive entry: its rent grows with its size (the previous
build, 53,128 bytes, cost 52.9029384 XLM for the same 30 days,
[657404db](https://stellar.expert/explorer/testnet/tx/657404db48075c0d803cfb1da5d51bae04693dba61396040b138ebb54584b1d8)), and it is
shared, so one renewal serves every Warrant instance that runs the same build.
The records the contract writes (warrants, deliveries, publications) were
already paid to the network's maximum TTL when they were written.

## Phase 3: storage lifetimes per instance (`npm run demo:pop`)

Measured on testnet with the build pinned as `warrant-phase3` (sha256
`255e2995...`, 84,933 bytes), in the run of `npm run demo:pop`
(contracts/warrant/evidence/testnet-pop.json). The trail keeps the network's
maximum TTL; working data (dealings, envelopes before publication, votes,
proof-of-possession rounds) lives 518,400 ledgers (about 30 days) and is renewed
when used. Fees in XLM, rent in parentheses:

| What | Phase 2 | Phase 3 |
|---|---|---|
| `post_dkg` | 0.3859136 | 0.0761976 (0.0715572) |
| `post_dkg_shares` | 0.3107922 | 0.0602538 (0.0594495) |
| Key creation, all DKG transactions | 2.719486 | 1.0179047 (0.9997286) |
| Proof of possession, both sessions (bound mode only) | not built | 0.7472136 (0.7200357) |
| `open_warrant` | 2.0483677 | 0.9085094 (0.9070093) |
| `deliver` | 3.0860724 | 0.531117 (0.5290997) |
| One warrant, 11 transactions with the authority's registration | about 10 | 4.4772889 (4.4628895) |
| Deploy an instance when the wasm is already alive | 0.5093267 | 0.5323052 |
| Upload the Warrant wasm | 14.8774834 | 19.66293 |
| Keep the Warrant wasm alive 30 more days | 64.1469847 | 84.2268013 |

The writes that only matter until they are used now cost about a fifth of what
they did. The trail costs the same (`publish_delivery` is a little dearer,
because the delivery record moves to the trail lifetime when it is published).
The fixed cost went the other way: the wasm grew by a third with the proof of
possession and the DKG blame, and its rent grows with its size. An expired
working entry is archived, not lost: anyone can restore it.
