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
| Adopt: deploy the Warrant contract, grant it the manager role of the registry | issuer | 0.5225219 | once |
| Create the quorum key (DKG of three guardians) | guardians | 2.717587 | once per key; about 0.71 each, 0.59 more for whoever confirms last (that call writes the key into the registry) |
| One warrant, as recorded: authority registration, two approvals, two deliveries, `LATE` flag, scope revealed, two publications (one with a violation) | authority, guardians, anyone | **11.215196** | per warrant |
| One honest warrant of one transfer (derived from the rows below: authority already known, no lateness, no violation) | authority about 3.70, each of two guardians about 3.11 | 9.9318635 | per warrant |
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
| `open_warrant` | 20,612,425 | 20,597,391 | 15,034 |
| `deliver` | 31,054,726 | 31,034,784 | 19,942 |
| `publish_delivery` (two items and a violation) | 14,380,091 | 14,366,890 | 13,201 |
| `post_dkg` | 3,886,744 | 3,840,623 | 46,121 |
| Warrant deploy | 5,082,773 | 5,073,342 | 9,431 |
| third `confirm_dkg` (writes K into the registry) | 5,957,670 | 5,944,780 | 12,890 |

Read from each transaction's metadata (`rentFeeCharged`). A shorter TTL on
those writes would cut the fees roughly in proportion and move the cost to
later renewals; that is a choice for the contract, not made here.

## Every transaction of the recorded demo

### Adoption by the issuer

| Step | Signed by | XLM | Transaction |
|---|---|---|---|
| Deploy the Warrant contract (no admin; 3 guardians, 2 needed) | issuer | 0.5082773 | [a3ea51c3](https://stellar.expert/explorer/testnet/tx/a3ea51c31daea55fb68b4084e3393fc14aadcf87877b6cd1a69463c3991d437f) |
| `grant_role`: the Warrant contract becomes a manager of the registry | issuer | 0.0142446 | [ab3fe557](https://stellar.expert/explorer/testnet/tx/ab3fe5572a7ee7d53a6d25bd221283ba121abdfca2604c81eeca11467acee991) |

The wasm was already on the testnet. Uploading it the first time cost
14.8774834 XLM ([a5ffcd13](https://stellar.expert/explorer/testnet/tx/a5ffcd1301d7beaf1a9c4492045acbf4fe037e0cb09048dd3fe1e2017ce7f45b),
Dec 16, `contracts/warrant/evidence/testnet-phase2.json`).

### Key creation (guardians)

| Step | Signed by | XLM | Transaction |
|---|---|---|---|
| `post_dkg`: commitments and proofs of knowledge | guardian 3 | 0.3886744 | [0c8d7447](https://stellar.expert/explorer/testnet/tx/0c8d74476a6bc73e08e7c922ca90631e22113ff40fd1c2726b2a3c4a8ac76447) |
| `post_dkg` | guardian 2 | 0.3888751 | [25a2e525](https://stellar.expert/explorer/testnet/tx/25a2e5251ef08eedaf1efee17b7e07e33137eab284b74f32c4510d31825e46b7) |
| `post_dkg` | guardian 1 | 0.3884478 | [9136b229](https://stellar.expert/explorer/testnet/tx/9136b22939f9099f7d57d8aee4a407e3cd1fd3ed7ec9da0c51ea110105bb3783) |
| `post_dkg_shares`: encrypted shares for the others | guardian 1 | 0.3128969 | [8ca0655e](https://stellar.expert/explorer/testnet/tx/8ca0655e99d90ee0ffbc5659953bfcf61485e3f188a74a216168af487c4770bd) |
| `post_dkg_shares` | guardian 2 | 0.312898 | [b7c4131c](https://stellar.expert/explorer/testnet/tx/b7c4131cc6d97929e02e1ccb595bce4b7fc99a7c3bdff474bff9364490a711a0) |
| `post_dkg_shares` | guardian 3 | 0.3129774 | [a00bd780](https://stellar.expert/explorer/testnet/tx/a00bd7804e88cdb53a4fded55f3d9e8273d2193f8d770dfe7a25d40bbc538c41) |
| `confirm_dkg` | guardian 3 | 0.0085253 | [5f0863ec](https://stellar.expert/explorer/testnet/tx/5f0863ec5495e758df0e022b067452eccded0965c9feac89e8ee384940e56401) |
| `confirm_dkg` | guardian 1 | 0.0085251 | [a424c4b8](https://stellar.expert/explorer/testnet/tx/a424c4b848cae5114b1d552834b7adb32129e51798f80ba056f17078b4bf2852) |
| `confirm_dkg`, the third: the contract writes K into the registry | guardian 2 | 0.595767 | [a2aa8ac3](https://stellar.expert/explorer/testnet/tx/a2aa8ac3a62e7f7d180c0abdf06a72360fced0fdcf99a1ace6a107e95e68b6ae) |
| **Total** | | 2.717587 | |

### Warrant 1

| Step | Signed by | XLM | Transaction |
|---|---|---|---|
| `propose_authority`: the authority registers its key with a proof of possession (once per authority) | authority | 0.4244612 | [132b6573](https://stellar.expert/explorer/testnet/tx/132b657364415ab98747548a21bb6aae355e8efd036ed0557f91f7decef998e3) |
| `open_warrant`: scope sealed to the guardians, scope hash and notice date public | authority | 2.0612425 | [707a0be9](https://stellar.expert/explorer/testnet/tx/707a0be941f383975fa88190b0d62088e3a0a76fca059472881ac57b29e37f24) |
| `approve_authority` (first warrant of this authority only) | guardian 1 | 0.008571 | [65ea4a77](https://stellar.expert/explorer/testnet/tx/65ea4a770153423d50e0898e6e3a603fd9618bb47ea530088eaf76bf4bc1ab26) |
| `approve_authority` | guardian 2 | 0.0086159 | [12097c38](https://stellar.expert/explorer/testnet/tx/12097c38c1cead5c009f3db44483a1fcebe47ad88144dd68fa1eddfc44d4dc6c) |
| `approve` | guardian 1 | 0.0085806 | [a19c9717](https://stellar.expert/explorer/testnet/tx/a19c9717965f0d02dcd71aef1c8e4ca4f9b2c7681bcbafb7d2027f29d2b87af8) |
| `approve` | guardian 2 | 0.0086165 | [c48a92e2](https://stellar.expert/explorer/testnet/tx/c48a92e2632a2e0779d70c7f6a6addab331902fe54873bd282d6cc70d7219589) |
| `deliver`: commitment to an encrypted bundle (two items: one smuggled) | guardian 2 | 3.1054726 | [c21caec8](https://stellar.expert/explorer/testnet/tx/c21caec8d9fa9e6ec1ff702472b086f980e66c0a4f4cd317a006a1b1df030b4a) |
| `deliver` | guardian 1 | 3.1054727 | [34041a27](https://stellar.expert/explorer/testnet/tx/34041a270c2943ac161a130466153b59e69a19d2a58c57fdd0500875bdcdb693) |
| `flag_late`: nobody published by the notice date (anyone may send it) | issuer | 0.0085359 | [478f6ba3](https://stellar.expert/explorer/testnet/tx/478f6ba3ee5e227467788d335c871f172777f0ca7c1d383f0fd41339e5538c50) |
| `reveal_scope` | authority | 0.4327574 | [db9de03d](https://stellar.expert/explorer/testnet/tx/db9de03dbd5dbe9c85d1491eea3c3f815f204f737afa40562aeebe0e8db0e244) |
| `publish_delivery` of guardian 2 (two items; writes the `WrongPoint` violation and the suspension) | authority | 1.4380091 | [cc313af4](https://stellar.expert/explorer/testnet/tx/cc313af4f69d5a98be91ea4419e9e7c8a697f6ee8b37a120006c1c1a18886b49) |
| `publish_delivery` of guardian 1 (one item) | authority | 0.6048606 | [d2101edf](https://stellar.expert/explorer/testnet/tx/d2101edfea74389431855ef3824a288ab468a4c5f9103635342f5a4c52170aa4) |
| **Total** | | **11.215196** | |

The demo does not extend a notice date or challenge a proof. Those calls ran
on testnet in the phase 2 run, with their instruction counts and fees in
[contracts/warrant/evidence/testnet-phase2.json](../contracts/warrant/evidence/testnet-phase2.json):
`request_extension` 1.28M instructions, each `extend` vote 1.37M to 1.69M,
`challenge_item` 255.2M on a valid proof and 248.0M on an invalid one (which
writes the `BadProof` violation).

### For comparison: what the issuer and its users already pay without Warrant

| Step | Signed by | XLM | Transaction |
|---|---|---|---|
| Deploy the auditor registry (OpenZeppelin v0.8.0) | issuer | 0.0315677 | [6e943a1f](https://stellar.expert/explorer/testnet/tx/6e943a1fcea2cabdbfda4400e986ead9d92251a0d754547762d7675dbf408c68) |
| Deploy the confidential token | issuer | 0.0226318 | [8796ec25](https://stellar.expert/explorer/testnet/tx/8796ec25c97710d386027b48130961a9dc6d375f79fb4a5187727c38a588a308) |
| `register_key`: auditor id 0, one key held by the issuer | issuer | 0.0769898 | [07cab7f5](https://stellar.expert/explorer/testnet/tx/07cab7f562e13035e993c8d129440be275f1ea65462afdac419de4b062362378) |
| `register_key`: auditor id 1, the compliance desk | issuer | 0.0068088 | [db5e464b](https://stellar.expert/explorer/testnet/tx/db5e464b8623fde2a890c328554dade96c74433c5b0606442789da283e907379) |
| A user registers (Alice) | user | 0.052276 | [717fb672](https://stellar.expert/explorer/testnet/tx/717fb6722b13f25c99719f5e4f0dd74cc35563d0475d95515ae13e000f589440) |
| A deposit into a confidential balance (Alice, 50 XLM) | user | 0.1114207 | [ada64586](https://stellar.expert/explorer/testnet/tx/ada645868fb9ff334cb5bb5033fa85c00dfdc7c69c1d8b923149470ae07b034f) |
| A confidential transfer, the sender's first | user | 0.0829442 | [f9b4e577](https://stellar.expert/explorer/testnet/tx/f9b4e577ccba5d0cdb24dfa880b3b40423815cfd5c6959b9446fa9b08e038332) |
| A confidential transfer | user | 0.0102624 | [7463eb9c](https://stellar.expert/explorer/testnet/tx/7463eb9c23cac0e9c3d01b0cc8c601fc938bb62250b4e3901ede9fbd11af5586) |

Adopting Warrant changes none of these: users register, deposit and transfer
exactly as before, at the same cost.

## Keeping contracts alive (TTL)

Every contract instance and wasm on Stellar has a time to live and must be
extended by someone before it lapses. `npm run doctor` checks it and renews
anything with less than 14 days left, to 30 days.

| What | XLM | Transaction |
|---|---|---|
| Warrant instance of the recorded demo, 30 more days (from 30 to 60) | 0.2222529 | [cfba2c18](https://stellar.expert/explorer/testnet/tx/cfba2c184ded2806e38269d22b55886085458a803b105e72af86aafcfdf626f2) |
| Warrant wasm (63,077 bytes), 30 more days (from 30 to 60) | 64.1469847 | [ae309f80](https://stellar.expert/explorer/testnet/tx/ae309f80affbb9695add0fcfb45cf32b34c4ae2ff5a19fcf08229e0aaaabb4ad) |
| An earlier demo's verifier, registry and token instances, from about 7 to 30 days (`npm run doctor`; the issuer's existing setup) | 1.2762184 | [053ee904](https://stellar.expert/explorer/testnet/tx/053ee9045fcfd31b56f18598453805d026eae3ce0b215c77ebe1add6cc63f111) |

The wasm is the expensive entry: its rent grows with its size (the previous
build, 53,128 bytes, cost 52.9029384 XLM for the same 30 days,
[657404db](https://stellar.expert/explorer/testnet/tx/657404db48075c0d803cfb1da5d51bae04693dba61396040b138ebb54584b1d8)), and it is
shared, so one renewal serves every Warrant instance that runs the same build.
The records the contract writes (warrants, deliveries, publications) were
already paid to the network's maximum TTL when they were written.
