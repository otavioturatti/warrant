# What Warrant costs

Measured on 2026-12-16 (UTC) on the Stellar testnet. Every fee below is the
`feeCharged` of a real transaction, read back from the chain; the ones of the
demo come from the run recorded in [fixtures/demo](../fixtures/demo/README.md),
and a test (`packages/tools/test/costs.test.ts`) fails if this page quotes a
fee that transaction did not pay. 1 XLM is 10,000,000 stroops. Mainnet fees
were not measured: the resource model is the same, but mainnet sets its own
rent rates.

## Summary

| What | Who pays | XLM | How often |
|---|---|---|---|
| Upload the Warrant wasm (53,128 bytes) | anyone | 11.5689824 | once per network, shared by every issuer |
| Adopt: deploy the Warrant contract, grant it the manager role of the registry | issuer | 0.5203084 | once |
| Create the quorum key (DKG of three guardians) | guardians | 2.705893 | once per key; about 0.70 each, 0.59 more for whoever confirms last (that call writes the key into the registry) |
| One warrant, as recorded: authority registration, two approvals, two deliveries, `LATE` flag, scope revealed, two publications (one with a violation) | authority, guardians, anyone | **11.1730599** | per warrant |
| One honest warrant of one transfer (derived from the rows below: authority already known, no lateness, no violation) | authority about 3.69, each of two guardians about 3.10 | 9.8946435 | per warrant |
| Keep the Warrant instance alive 30 more days | anyone (the issuer, or `npm run doctor`) | 0.2213484 | every 30 days without calls |
| Keep the Warrant wasm alive 30 more days | anyone | 52.9029384 | every 30 days, shared by every instance of that wasm |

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
| `open_warrant` | 20,535,167 | 20,520,141 | 15,026 |
| `deliver` | 30,938,319 | 30,918,384 | 19,935 |
| `publish_delivery` (two items and a violation) | 14,326,211 | 14,313,015 | 13,196 |
| `post_dkg` | 3,870,601 | 3,824,303 | 46,298 |
| Warrant deploy | 5,061,200 | 5,051,781 | 9,419 |
| third `confirm_dkg` (writes K into the registry) | 5,930,920 | 5,918,039 | 12,881 |

Read from each transaction's metadata (`rentFeeCharged`). A shorter TTL on
those writes would cut the fees roughly in proportion and move the cost to
later renewals; that is a choice for the contract, not made here.

## Every transaction of the recorded demo

### Adoption by the issuer

| Step | Signed by | XLM | Transaction |
|---|---|---|---|
| Deploy the Warrant contract (no admin; 3 guardians, 2 needed) | issuer | 0.50612 | [b28b099d](https://stellar.expert/explorer/testnet/tx/b28b099dda483838486053127389e9ed620d15f6abb87637df79e0b99eb89c80) |
| `grant_role`: the Warrant contract becomes a manager of the registry | issuer | 0.0141884 | [412a4756](https://stellar.expert/explorer/testnet/tx/412a4756225db7706530d9a566f89e371e7c7d540c8d86236d1c04ed352c78dc) |

The wasm was already on the testnet. Uploading it the first time cost
11.5689824 XLM ([9a161eaf](https://stellar.expert/explorer/testnet/tx/9a161eaffd4b746871252932826ce9bbfd547f18c8b29dbd8e97d03ed781ff34),
Dec 15, `gate/logs/7-warrant-cycle.log`).

### Key creation (guardians)

| Step | Signed by | XLM | Transaction |
|---|---|---|---|
| `post_dkg`: commitments and proofs of knowledge | guardian 3 | 0.3870601 | [8f6ad496](https://stellar.expert/explorer/testnet/tx/8f6ad4963e60c1bb47c34f432fc958c31fe5ff8aacf6af22432b469c046100bd) |
| `post_dkg` | guardian 2 | 0.3869475 | [f9c75ffd](https://stellar.expert/explorer/testnet/tx/f9c75ffd7d59c9b883d364e699d9904436cc4d9d86cbe222ad4e0f6c724246ff) |
| `post_dkg` | guardian 1 | 0.3871026 | [1abbaeab](https://stellar.expert/explorer/testnet/tx/1abbaeab92f0960c8ac8053b63bd3ea53f57b569f616a33dda9caa674f1ce9af) |
| `post_dkg_shares`: encrypted shares for the others | guardian 3 | 0.3115712 | [1f96791f](https://stellar.expert/explorer/testnet/tx/1f96791fed1501e775a218ed3f97b354a1fd166e6a661ff9b55c1023ba3b6d5b) |
| `post_dkg_shares` | guardian 1 | 0.3115706 | [ba9e92a2](https://stellar.expert/explorer/testnet/tx/ba9e92a28945a518e3f9306483cf524d1180b09bb255a5a8789ac210d8556e90) |
| `post_dkg_shares` | guardian 2 | 0.3115719 | [8565f421](https://stellar.expert/explorer/testnet/tx/8565f421806d5d92a1e38c871816582e9b2c3731a5d30c903ba6baaff6f11bfa) |
| `confirm_dkg` | guardian 1 | 0.0084881 | [f715a652](https://stellar.expert/explorer/testnet/tx/f715a652ed1422a57f706e3cbcca984ef5d5d76e57c614b17086f3b295ec3cb6) |
| `confirm_dkg` | guardian 3 | 0.008489 | [f68af622](https://stellar.expert/explorer/testnet/tx/f68af6228ea457d4e2206fa6cccbeba8643a968f3df3a68a3a10faca388b3c55) |
| `confirm_dkg`, the third: the contract writes K into the registry | guardian 2 | 0.593092 | [e5fd54ed](https://stellar.expert/explorer/testnet/tx/e5fd54eddb2c81df1306026f29336742638e7be73899a348e046327d45df7cc1) |
| **Total** | | 2.705893 | |

### Warrant 1

| Step | Signed by | XLM | Transaction |
|---|---|---|---|
| `propose_authority`: the authority registers its key with a proof of possession (once per authority) | authority | 0.4227599 | [b9dd390e](https://stellar.expert/explorer/testnet/tx/b9dd390e36ac0ac474e194c1f912e1aacb18be73098d2c38ddeb696d5bb9b85d) |
| `open_warrant`: scope sealed to the guardians, scope hash and notice date public | authority | 2.0535167 | [1f6b4ad4](https://stellar.expert/explorer/testnet/tx/1f6b4ad48d418cb5c79c1ea39ff598cf6b94674256c467183e515f8efe66b834) |
| `approve_authority` (first warrant of this authority only) | guardian 1 | 0.0085403 | [cc0956b2](https://stellar.expert/explorer/testnet/tx/cc0956b2bd29591c967d1f256173db4fb8fa426cceb050c20a68101f9d7fbdc1) |
| `approve` | guardian 1 | 0.00855 | [3a881b1b](https://stellar.expert/explorer/testnet/tx/3a881b1bb62c0c0a6372589db903c0773aac733d7c77178ced22f9901f973c04) |
| `approve_authority` | guardian 2 | 0.0085852 | [9792d990](https://stellar.expert/explorer/testnet/tx/9792d990cf195aeb565e00872251ee2f3017dfa42c31e7a589b8888df2baa210) |
| `approve` | guardian 2 | 0.0085858 | [19e44a61](https://stellar.expert/explorer/testnet/tx/19e44a61037e9cecabc5eed06aee49f4abff8d6c847786a09a3e20e914cc04ef) |
| `deliver`: commitment to an encrypted bundle (two items: one smuggled) | guardian 2 | 3.0938319 | [ca9a6b77](https://stellar.expert/explorer/testnet/tx/ca9a6b77a2b200115105129bf7fa4f219881e86f6f38474fad10d9d7c087cb12) |
| `deliver` | guardian 1 | 3.093832 | [9080a8a4](https://stellar.expert/explorer/testnet/tx/9080a8a4281adf2667be804b129e2f1958c42215a004092df4166121e9181e09) |
| `flag_late`: nobody published by the notice date (anyone may send it) | issuer | 0.0085051 | [ed8faf7a](https://stellar.expert/explorer/testnet/tx/ed8faf7aa0267d35ddbb83be63cf4fe3eb31080da8d319ad32693d5d2beaa921) |
| `reveal_scope` | authority | 0.4311367 | [1a179009](https://stellar.expert/explorer/testnet/tx/1a1790099177d389ac980399d9529240791c2dc9d823d3f2af190c34c5a53b12) |
| `publish_delivery` of guardian 2 (two items; writes the `WrongPoint` violation and the suspension) | authority | 1.4326211 | [510d2295](https://stellar.expert/explorer/testnet/tx/510d2295043e8b4caf55e614a8aa036aede5f57f18e56d78262563e0baee2828) |
| `publish_delivery` of guardian 1 (one item) | authority | 0.6025952 | [319501d0](https://stellar.expert/explorer/testnet/tx/319501d0bf67eaa94f37af7219ed2c7238999ed4ad252bef43538f665cae5665) |
| **Total** | | **11.1730599** | |

### For comparison: what the issuer and its users already pay without Warrant

| Step | Signed by | XLM | Transaction |
|---|---|---|---|
| Deploy the auditor registry (OpenZeppelin v0.8.0) | issuer | 0.0314407 | [fc0371e9](https://stellar.expert/explorer/testnet/tx/fc0371e97fcaf834a22a3d7a3b16e36dde33b2e7c1fa9d8b85d89c32a149a77d) |
| Deploy the confidential token | issuer | 0.0225393 | [468a578a](https://stellar.expert/explorer/testnet/tx/468a578a411853ef888fa00580aac9f6cec76ea956171b2137cfba41dfcece95) |
| `register_key`: auditor id 0, one key held by the issuer | issuer | 0.0766655 | [89c3a16e](https://stellar.expert/explorer/testnet/tx/89c3a16ec936203033776c2e0c25bddccc192402418c65c97bfde0a9e4879706) |
| `register_key`: auditor id 1, the compliance desk | issuer | 0.0067823 | [5dc96397](https://stellar.expert/explorer/testnet/tx/5dc96397aefd27f95b5f2b9686b562f2990982f69767db8c79ca14976a3707fe) |
| A user registers (Alice) | user | 0.052094 | [9057be39](https://stellar.expert/explorer/testnet/tx/9057be39f84ffeccf5edb930e98d623337ec9293f2979954b47d233047dfc90e) |
| A deposit into a confidential balance (Alice, 50 XLM) | user | 0.1109533 | [e585ba55](https://stellar.expert/explorer/testnet/tx/e585ba55bf5c0fbe53dc99788bfe36954771107703a7ff92d3d1c83aa006b8b6) |
| A confidential transfer, the sender's first | user | 0.0826707 | [869ef0d9](https://stellar.expert/explorer/testnet/tx/869ef0d998a802f2f8902299e136c07cd90fb0b07b31ab8264c77e457f470662) |
| A confidential transfer | user | 0.0102613 | [41961cb5](https://stellar.expert/explorer/testnet/tx/41961cb5e57e76fa36abc3f6a0522c190d232a83c3c7e3b0244401f32a2c77fe) |

Adopting Warrant changes none of these: users register, deposit and transfer
exactly as before, at the same cost.

## Keeping contracts alive (TTL)

Every contract instance and wasm on Stellar has a time to live and must be
extended by someone before it lapses. `npm run doctor` checks it and renews
anything with less than 14 days left, to 30 days.

| What | XLM | Transaction |
|---|---|---|
| Warrant instance, 30 more days (from 30 to 60) | 0.2213484 | [20d56c56](https://stellar.expert/explorer/testnet/tx/20d56c563e4f40838a75c9edc05eddbb8c62d0abc7ced63e65be608acae18e68) |
| Warrant wasm (53,128 bytes), 30 more days (from 30 to 60) | 52.9029384 | [657404db](https://stellar.expert/explorer/testnet/tx/657404db48075c0d803cfb1da5d51bae04693dba61396040b138ebb54584b1d8) |
| The demo's verifier, registry and token instances, from about 7 to 30 days (`npm run doctor`; the issuer's existing setup) | 1.2762184 | [053ee904](https://stellar.expert/explorer/testnet/tx/053ee9045fcfd31b56f18598453805d026eae3ce0b215c77ebe1add6cc63f111) |

The wasm is the expensive entry: its rent grows with its size, and it is
shared, so one renewal serves every Warrant instance that runs the same build.
The records the contract writes (warrants, deliveries, publications) were
already paid to the network's maximum TTL when they were written.
