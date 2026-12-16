# What Warrant costs

Measured on 2026-12-16 (UTC) on the Stellar testnet, with the Warrant build
pinned as `warrant-phase4` (sha256 `a165917f...`, 89,194 bytes). Every fee
below is the `feeCharged` of a real transaction, read back from the chain; the
ones of the demo come from the `npm run demo -- --full` run recorded in
[fixtures/demo](../fixtures/demo/README.md) (Warrant contract
`CBIVJ4Q4LIM7O74YQCPVZYXDY6JXA6IUPCHCT6U7KBUH3EP4LWN7TMBW`), and a test
(`packages/tools/test/costs.test.ts`) fails if this page quotes a fee that
transaction did not pay or a per-warrant total that is not their sum. 1 XLM is
10,000,000 stroops. Mainnet fees were not measured: the resource model is the
same, but mainnet sets its own rent rates. The figures of the phase 2 and
phase 3 builds are kept for comparison in the last section.

## Summary

| What | Who pays | XLM | How often |
|---|---|---|---|
| Upload the Warrant wasm (89,194 bytes) | anyone | 20.7433726 | once per network, shared by every issuer |
| Adopt: deploy the Warrant contract, grant it the manager role of the registry | issuer | 0.5919949 | once |
| Create the quorum key (DKG of three guardians) | guardians | 1.0523448 | once per key; about 0.15 each, 0.61 more for whoever confirms last (that call writes the key into the registry) |
| One warrant, as recorded: authority registration, two approvals, two deliveries, an extension approved by two guardians, `LATE` flag, scope revealed, two publications (one with a violation), one `challenge_item` | authority, guardians, anyone | **5.8991308** | per warrant |
| One honest warrant of one transfer (derived from the rows below: authority already known, no extension, no lateness, no violation) | authority about 3.02, each of two guardians about 0.55 | 4.1295639 | per warrant |
| An extension of the notice date: the authority's request and two votes | authority, guardians | 0.4345613 | per extension |
| `challenge_item`: the contract recomputes one published proof | anyone | 0.0079034 | per challenge |
| Keep the Warrant instance alive 30 more days | anyone (the issuer, or `npm run doctor -- --fix`) | 0.2160146 | every 30 days without calls |
| Keep the Warrant wasm alive 30 more days | anyone | 89.0262706 | every 30 days, shared by every instance of that wasm |

The issuer pays for adoption and for keeping its instance alive. It pays
nothing per warrant: the authority pays to open and publish, the guardians pay
for their votes and deliveries. The wasm upload, the wasm renewal and the
instance renewal were measured in the `npm run demo:pop` run
([contracts/warrant/evidence/testnet-pop.json](../contracts/warrant/evidence/testnet-pop.json)).

If nobody renews the wasm, the contract does it: every write keeps the
instance and its wasm alive, and when they have fewer than 15 days left the
write extends them to 30 days. Whoever sends that write (often a guardian
approving or delivering) then pays the rent of the days added to the wasm, in
proportion to the 30-day figure above. This was not measured separately.

## Where the money goes

Between 94.1% and 99.9% of each Warrant fee below is rent, not computation
(`challenge_item`, which writes nothing on a valid proof, is the exception: it
is all computation). The trail (warrants, deliveries once published,
publications, violations) is extended to the network's maximum TTL when it is
written; working data (DKG dealings, envelopes before publication, votes,
proof of possession rounds) lives 518,400 ledgers, about 30 days, and is
renewed when used ([INTERFACE.md](../contracts/warrant/INTERFACE.md)):

| Call | Fee (stroops) | Rent (stroops) | Everything else (stroops) |
|---|---|---|---|
| `open_warrant` | 9,309,761 | 9,294,759 | 15,002 |
| `deliver` | 5,442,161 | 5,421,991 | 20,170 |
| `publish_delivery` (two items and a violation) | 16,839,430 | 16,824,837 | 14,593 |
| `publish_delivery` (one item) | 8,222,761 | 8,213,793 | 8,968 |
| `reveal_scope` | 4,475,551 | 4,469,424 | 6,127 |
| `propose_authority` | 4,388,857 | 4,344,071 | 44,786 |
| `post_dkg` | 778,494 | 732,178 | 46,316 |
| `post_dkg_shares` | 616,345 | 608,282 | 8,063 |
| Warrant deploy | 5,773,139 | 5,763,896 | 9,243 |
| third `confirm_dkg` (writes K into the registry) | 6,161,274 | 6,148,311 | 12,963 |
| `request_extension` | 619,737 | 613,040 | 6,697 |
| `extend`, the vote that moves the notice date | 3,492,195 | 3,481,981 | 10,214 |
| `challenge_item` (253.7M instructions) | 79,034 | 0 | 79,034 |

Read from each transaction's metadata (`rentFeeCharged`) on Dec 16.

## Every transaction of the recorded demo

### Adoption by the issuer

| Step | Signed by | XLM | Transaction |
|---|---|---|---|
| Deploy the Warrant contract (no admin; 3 guardians, 2 needed) | issuer | 0.5773139 | [fe30b87c](https://stellar.expert/explorer/testnet/tx/fe30b87cd29fdf90ff6d058118e04010778ae32cf741010515c6834b4a2b8b54) |
| `grant_role`: the Warrant contract becomes a manager of the registry | issuer | 0.014681 | [62ecb027](https://stellar.expert/explorer/testnet/tx/62ecb027a7175e8a57cbec55cea8656d6750151cc6c5e198bd90673c5e0d054c) |

The wasm was already on the testnet; uploading it the first time cost
20.7433726 XLM (`contracts/warrant/evidence/testnet-pop.json`).

### Key creation (guardians)

| Step | Signed by | XLM | Transaction |
|---|---|---|---|
| `post_dkg`: commitments and proofs of knowledge | guardian 1 | 0.0778494 | [86d5439d](https://stellar.expert/explorer/testnet/tx/86d5439d11dd7fe85bc588aa3e2699ba73606afd300987fa8a33a613427b62ad) |
| `post_dkg` | guardian 2 | 0.077954 | [bb66d3b7](https://stellar.expert/explorer/testnet/tx/bb66d3b71b2b77cc15258766441e7e0d1aa47115fdbfadad13595a294a6d4a14) |
| `post_dkg` | guardian 3 | 0.0778085 | [328763e2](https://stellar.expert/explorer/testnet/tx/328763e2784d01710cf8946366aa9ac51390786efa6f800ff9eb16bc308060f1) |
| `post_dkg_shares`: encrypted shares for the others | guardian 2 | 0.0616345 | [a0791a21](https://stellar.expert/explorer/testnet/tx/a0791a210294e3f5596fdc18de688fe343e994e6f58e1627e117205569561184) |
| `post_dkg_shares` | guardian 1 | 0.061635 | [fea74192](https://stellar.expert/explorer/testnet/tx/fea741928e094ee8576e9b91218affbf4ed3687987ed82d232002d45e0b30139) |
| `post_dkg_shares` | guardian 3 | 0.0617241 | [914efdb1](https://stellar.expert/explorer/testnet/tx/914efdb1b60cd3bce62ef3d16f5f32dff2651175b08bd15bb681b7492fc850cc) |
| `confirm_dkg` | guardian 2 | 0.0088059 | [94d1c8fa](https://stellar.expert/explorer/testnet/tx/94d1c8fa8be51e99c58274fda925088622858ab6478d8206a9e0214901557690) |
| `confirm_dkg` | guardian 1 | 0.008806 | [71cbd7de](https://stellar.expert/explorer/testnet/tx/71cbd7de26925ea5a633aaffe3fec08f72c929a214a34ba791dbc372590a6d97) |
| `confirm_dkg`, the third: the contract writes K into the registry (`rotate_key` of auditor id 0) | guardian 3 | 0.6161274 | [5fc4f976](https://stellar.expert/explorer/testnet/tx/5fc4f976e1c5bb43f37b819d8ceaa985cb475f0357fb54a78c9bdfa6c8fa5883) |
| **Total** | | 1.0523448 | |

### Warrant 1

| Step | Signed by | XLM | Transaction |
|---|---|---|---|
| `propose_authority`: the authority registers its key with a proof of possession (once per authority) | authority | 0.4388857 | [6b747a3b](https://stellar.expert/explorer/testnet/tx/6b747a3b5938a607836fd6d6c266afb180597c4a418cc4110b2650868a7516eb) |
| `open_warrant`: scope sealed to the guardians, scope hash and notice date public | authority | 0.9309761 | [2c92bcf8](https://stellar.expert/explorer/testnet/tx/2c92bcf842aaf7c6b6c909e341e51d378fc8e3703cb4edb15559759567c491df) |
| `approve_authority` (first warrant of this authority only) | guardian 2 | 0.0088488 | [d7dfe4b4](https://stellar.expert/explorer/testnet/tx/d7dfe4b459bef8588d5012394395886c6643034a8909aacd38b5c11b052f2b53) |
| `approve` | guardian 2 | 0.0090057 | [423349c3](https://stellar.expert/explorer/testnet/tx/423349c3df69533c9ced1fd37b51a3bee2f223faa1d030495e928630665bec80) |
| `approve_authority` | guardian 1 | 0.0088936 | [83da8bb2](https://stellar.expert/explorer/testnet/tx/83da8bb2ff34d1a3c751fbc116311f83fbedfad71db689c44cb033c0d63b7edb) |
| `approve` | guardian 1 | 0.0090413 | [63baca6b](https://stellar.expert/explorer/testnet/tx/63baca6bcd55419bdb6ef51da3a628c58576b152d116c7dafb9f3879782a5776) |
| `deliver`: commitment to an encrypted bundle | guardian 1 | 0.5442161 | [cf737c55](https://stellar.expert/explorer/testnet/tx/cf737c558852b975bc9cb9051f06e7018b6e8856667595f28c94b1950165f5fc) |
| `deliver` (two items: one smuggled) | guardian 2 | 0.5442174 | [8e0be229](https://stellar.expert/explorer/testnet/tx/8e0be229c25a47948629227bbaf3e59589a509fbaea7be5ab8f9e45fff6dae29) |
| `request_extension`: the authority asks to move the notice date under a new order | authority | 0.0619737 | [769debf9](https://stellar.expert/explorer/testnet/tx/769debf9cb921d097c9a99ce6e2d95cfe91c80282d760906ab90ba2621c318c4) |
| `extend`: first vote for the extension | guardian 3 | 0.0233681 | [73850ebe](https://stellar.expert/explorer/testnet/tx/73850ebed7702fee3e6e5c937fa18ecde29b577bf8010f5fa74b3ae1b667911c) |
| `extend`: second vote, the notice date moves | guardian 1 | 0.3492195 | [ba7a63ab](https://stellar.expert/explorer/testnet/tx/ba7a63ab8e4ac73479f5f95bca3db6706a050fecee3a65ea238bf95b7342736f) |
| `flag_late`: nobody published by the notice date plus grace (anyone may send it) | issuer | 0.0088072 | [897d34e9](https://stellar.expert/explorer/testnet/tx/897d34e9cbf19aec6ead40cc8683f0cf7d57fd7355bcefcdea39ab7d9b67e6b9) |
| `reveal_scope` | authority | 0.4475551 | [b536ccf3](https://stellar.expert/explorer/testnet/tx/b536ccf33b2c19ebe837c0f2c14937648d899f0bc2e95d82c4cda7f720edadc9) |
| `publish_delivery` of one guardian (one item) | authority | 0.8222761 | [66a50e50](https://stellar.expert/explorer/testnet/tx/66a50e501503172508a1a7c698e543025376da90767aaf1e0c2e45a8dd386960) |
| `publish_delivery` of the other (two items; writes the `WrongPoint` violation and the suspension) | authority | 1.683943 | [0eaea068](https://stellar.expert/explorer/testnet/tx/0eaea068111e35760b6f593a8e0b49a0ffcbdb7bb2b2e17e63dd23661047bb97) |
| `challenge_item`: the contract recomputes a published proof (valid: no violation) | Bob, a user | 0.0079034 | [f5a4f0a5](https://stellar.expert/explorer/testnet/tx/f5a4f0a5f6ec7d05491c2126dc641017f0c7f34a30f6830c802a82fdad7f6ccc) |
| **Total** | | **5.8991308** | |

### For comparison: what the issuer and its users already pay without Warrant

| Step | Signed by | XLM | Transaction |
|---|---|---|---|
| Deploy the auditor registry (OpenZeppelin v0.8.0) | issuer | 0.0325533 | [692160e0](https://stellar.expert/explorer/testnet/tx/692160e088a405172e3c94568495f3ca87051764bfd26bd022325db4f28d30cc) |
| Deploy the confidential token | issuer | 0.0233505 | [d41e5150](https://stellar.expert/explorer/testnet/tx/d41e5150ae8fcebeffca8179f94167b753c0c14a9154fd40e5780be37f958984) |
| `register_key`: auditor id 0, one key held by the issuer | issuer | 0.0795081 | [87a52399](https://stellar.expert/explorer/testnet/tx/87a523992338549e1ba262881a4ad05e4e47a8a9c3263301ab72824c46846aac) |
| `register_key`: auditor id 1, the compliance desk | issuer | 0.0070141 | [be3102d9](https://stellar.expert/explorer/testnet/tx/be3102d97ee6c83f4be683b086cb5952c5936189e83859283739b7926f1fb0b1) |
| A user registers (Alice) | user | 0.0536796 | [5964c45b](https://stellar.expert/explorer/testnet/tx/5964c45bb1f7d9ee567500b36037448784b6d81697160a3b483dbea44e0e37cd) |
| A deposit into a confidential balance (Alice, 50 XLM) | user | 0.1150472 | [319e4230](https://stellar.expert/explorer/testnet/tx/319e423085f3b44dccfdcd8819d593ab155988bcc2ece23610f1d4c2cf0c67e1) |
| A merge into the spendable balance | user | 0.0004425 | [55a079c9](https://stellar.expert/explorer/testnet/tx/55a079c9117a8b3ee4b65cfdb41c7d47e7a244571d8969f9b78b5f92a2ad6a2b) |
| A confidential transfer (Carol to Bob, under the compliance desk's auditor id) | user | 0.0854466 | [bb90b574](https://stellar.expert/explorer/testnet/tx/bb90b5742e6f978eb7eda44523e665fb37b0021eb27f26116a265721db599a7c) |
| A confidential transfer (Alice to Bob) | user | 0.0102514 | [4d5e71eb](https://stellar.expert/explorer/testnet/tx/4d5e71ebb2819512c9d5db99eb5d90dff255334e7c356e0862b964fd5fc1b053) |

Adopting Warrant changes none of these: users register, deposit and transfer
exactly as before, at the same cost.

## Keeping contracts alive (TTL)

Every contract instance and wasm on Stellar has a time to live and must be
extended by someone before it lapses. `npm run doctor` reports it and
`npm run doctor -- --fix` renews anything with less than 14 days left, to 30
days.

| What | XLM | Measured in |
|---|---|---|
| Warrant instance (phase 4 build), 30 more days | 0.2160146 | `npm run demo:pop`, [067d28a4](https://stellar.expert/explorer/testnet/tx/067d28a4f3134a624309b3d4afa6aa9a6625a3b16430f6601a3fb762e15e48b6) |
| Warrant wasm (89,194 bytes), 30 more days | 89.0262706 | `npm run demo:pop`, [02dce118](https://stellar.expert/explorer/testnet/tx/02dce1187dde8d2270bf4727caa245a0e7badf057285c1f70fcf324cb0f101d6) |
| Warrant wasm of the phase 3 build (84,933 bytes), 30 more days | 84.2268013 | [92e80773](https://stellar.expert/explorer/testnet/tx/92e8077390f8e1206667ebbc05dd46a2b2c26a044dc33caf5e13040fdb0238c8) |
| Warrant wasm of the phase 2 build (63,077 bytes), 30 more days | 64.1469847 | [ae309f80](https://stellar.expert/explorer/testnet/tx/ae309f80affbb9695add0fcfb45cf32b34c4ae2ff5a19fcf08229e0aaaabb4ad) |
| Warrant wasm of an earlier build (53,128 bytes), 30 more days | 52.9029384 | [657404db](https://stellar.expert/explorer/testnet/tx/657404db48075c0d803cfb1da5d51bae04693dba61396040b138ebb54584b1d8) |

The wasm is the expensive entry: its rent grows with its size, and it is
shared, so one renewal serves every Warrant instance that runs the same build.
The trail was already paid to the network's maximum TTL when it was written;
an expired working entry is archived, not lost, and anyone can restore it.

## Phase 2, phase 3 and phase 4 builds compared

Phase 2 is the build pinned as `warrant-phase2` (sha256 `cde12b2e...`, 63,077
bytes), which extended every record it wrote to the network's maximum TTL;
its figures come from its recorded demo and from
[contracts/warrant/evidence/testnet-phase2.json](../contracts/warrant/evidence/testnet-phase2.json).
Phase 3 (`warrant-phase3`, `255e2995...`, 84,933 bytes) added the proof of
possession, blame in the DKG and storage lifetimes; its figures come from
[contracts/warrant/evidence/testnet-pop-phase3.json](../contracts/warrant/evidence/testnet-pop-phase3.json)
and from the recording that was in `fixtures/demo` until commit `58b242e`.
Phase 4 is the current build, with the fixes of the internal review
([INTERNAL_REVIEW.md](INTERNAL_REVIEW.md)); its figures come from
[contracts/warrant/evidence/testnet-pop.json](../contracts/warrant/evidence/testnet-pop.json)
and from this page's recording. Fees in XLM, rent in parentheses where it was
read:

| What | Phase 2 | Phase 3 | Phase 4 |
|---|---|---|---|
| `post_dkg` | 0.3859136 | 0.0761976 (0.0715572) | 0.0777718 (0.0731296) |
| `post_dkg_shares` | 0.3107922 | 0.0602538 (0.0594495) | 0.0615608 (0.0607548) |
| Key creation, all DKG transactions | 2.719486 | 1.0179047 (0.9997286) | 1.0398416 (1.0217266) |
| Proof of possession, both sessions (bound mode only) | not built | 0.7472136 (0.7200357) | 0.7640008 (0.736508) |
| `open_warrant` | 2.0483677 | 0.9085094 (0.9070093) | 0.9296281 (0.9281279) |
| `deliver` | 3.0860724 | 0.531117 (0.5290997) | 0.5434306 (0.5414131) |
| One warrant, 11 transactions with the authority's registration (`npm run demo:pop`) | about 10 | 4.4772889 (4.4628895) | 4.5793295 (4.5652125) |
| One honest warrant of one transfer, derived from the recorded demo | 9.9368257 | 4.050902 | 4.1295639 |
| Deploy an instance when the wasm is already alive | 0.5093267 | 0.5323052 | 0.5789879 |
| Upload the Warrant wasm | 14.8774834 | 19.66293 | 20.7433726 |
| Keep the Warrant wasm alive 30 more days | 64.1469847 | 84.2268013 | 89.0262706 |

From phase 2 to phase 3, the writes that only matter until they are used fell
to about a fifth, and the trail cost the same (`publish_delivery` is a little
dearer, because the delivery record moves to the trail lifetime when it is
published). The fixed cost went the other way: the wasm grew by a third with
the proof of possession and the DKG blame, and its rent grows with its size.
Phase 4 costs about 2% more per call. Calls whose stored data this build did
not change, such as `open_warrant` and `deliver`, rose by the same share, so
the rise does not come from the code; its cause was not isolated. The wasm
grew by 4,261 bytes (5%) for the DKG deadline, the blame of a silent signer,
the vote counting and the key checks, and its upload and rent grew with it.
