# examples/gate: the testnet runs of December 15, 2026

These scripts are how Warrant was first proven on the Stellar testnet, on
December 15, 2026 (UTC), inside the Stellar Hacks: Full Orbit build period.
They are kept as runnable examples and as the source of the recorded data in
`gate/deployments/` (contract ids, every transaction) and `gate/logs/` (one log
per step). They used to live in `packages/gate`; the logs still show that path.

Every script talks to the testnet only, funds fresh accounts through Friendbot,
and keeps test keys in `.state/` (mode 600, ignored by git). Mainnet is only
read, never written. The scripts resume: steps already recorded in
`gate/deployments/testnet.json` are skipped.


## What each script proves

### `npm run gate:stack`: the OpenZeppelin v0.8.0 stack on testnet, from mainnet bytes

`src/deploy-stack.ts` checks `wasm/` against `wasm/SHA256SUMS` (bytes fetched
from Remura's mainnet deployment), uploads the three wasm files to testnet,
deploys a verifier with the five verification keys Remura registered and then
renounces its manager role and admin, deploys the auditor registry and a
compliant token over native XLM, and registers a single auditor key under id 0,
as Remura does today. Log: `gate/logs/1-deploy-stack.log`.

| Step | Transaction |
|---|---|
| Upload verifier wasm (`f6ca9bcf...`) | [b9025b11...](https://stellar.expert/explorer/testnet/tx/b9025b1159843734c4638a392a5657fcfb0c72a9b335794092e7262c875c4d07) |
| Upload registry wasm (`b8b24767...`) | [5b15b6b1...](https://stellar.expert/explorer/testnet/tx/5b15b6b121fb71fa7f1e1a794e9b8db9fb982587ad4533189e0fe46fcc0dfbb6) |
| Upload token wasm (`c8464491...`) | [9897bc23...](https://stellar.expert/explorer/testnet/tx/9897bc239915312d2f9d10c1c0e7df1b0cbd7f4ff96290ca2ead98175eff6efc) |
| Deploy verifier `CAEYQ5TWWCWHX74KDVMBLUVQY3ZHT7SYXKYVGXWKUQ6VI2FDDAS5HZXS` | [49cdefe8...](https://stellar.expert/explorer/testnet/tx/49cdefe86d421568e41ea503f672132f231f791c38aabf8526f427875db6ec92) |
| Verifier renounces the manager role | [af3f940e...](https://stellar.expert/explorer/testnet/tx/af3f940e68e7f0bff94d2c72920670f9ebc282b178ef01c9f5c414f45e7bdadf) |
| Verifier renounces its admin | [c996dcda...](https://stellar.expert/explorer/testnet/tx/c996dcdacc2475782af6b7aa142d4b1da4d8c54af3e770bf9efbf07835d0ba25) |
| Deploy registry `CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU` | [080cc72c...](https://stellar.expert/explorer/testnet/tx/080cc72c11a69d7a81bdb3cd7c09ca7a81d3c62543aab261619e0d12f544a5ba) |
| `register_key(0, single key)`, the situation on mainnet today | [b7cdf9a1...](https://stellar.expert/explorer/testnet/tx/b7cdf9a151b6f9608b004feda9e5d8f248e6663c2d2a47452c189b3a8b2a2b1e) |
| Deploy token `CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO` | [af4914d4...](https://stellar.expert/explorer/testnet/tx/af4914d47d98c0a0276a8024aed11b6c8140714448f7ec1e1b5920f4fc14378b) |

### `npm run gate:mainnet`: read-only identity check against Remura's mainnet pilot

`src/check-mainnet.ts` fetches the wasm of Remura's three mainnet contracts over
public RPC and compares SHA-256 with `wasm/` and with our testnet contracts. It
writes nothing to any network. Log: `gate/logs/1b-wasm-identity.log`.

| Contract | SHA-256 | Mainnet (Remura) | Testnet (ours) |
|---|---|---|---|
| Verifier | `f6ca9bcf48d84f421bb487f0b521e3b091c608a1077662423ec951eff239f628` | `CARRN6VURPPLNO2PGHERBD5IMGSBJT4DGECFKBJP7TWOCPOP4SJVIKXF` | `CAEYQ5TWWCWHX74KDVMBLUVQY3ZHT7SYXKYVGXWKUQ6VI2FDDAS5HZXS` |
| Auditor registry | `b8b247677b7d8148a4f82fabebf787eb0a43f995373adb6cc6e9d3564952c137` | `CCS2242HA3OB5F7NBYGEHK63YQWKLKCUOXHFRZ4DKPPD6VUIRQ46RJOC` | `CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU` |
| Compliant token | `c8464491d0a9e1d3f0b26ec2d1a7d1fa8aae4601cacad8b732c935711a136cd3` | `CBMEYDHUGZRLMDI5H6URYGZ2XNBBQDQG7C6Z3JXYRMTADX6F24RXVDW4` | `CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO` |

### `npm run gate:flow`: the unmodified SDK flow in Node 22

`src/flow.ts` registers two accounts, deposits, merges and sends a confidential
transfer with the vendored confidential-token SDK (`brozorec/stellar-confidential-token-sdk`,
not audited; `@stellar/stellar-sdk` 14.6.1;
17.x fails, see `gate/logs/npm-install-override-sdk17.log` and
`gate/logs/stellar-sdk17-runtime-check.log`). The SDK's own `auditTransfer`
opened the transfer: 250,000,000 stroops, channels agree, and the opening
matches `C_transfer`. Log: `gate/logs/2-sdk-flow.log`.

| Step | Transaction |
|---|---|
| Alice registers (id 0) | [0a509167...](https://stellar.expert/explorer/testnet/tx/0a50916786fcd2f02103189995d8dbb934edb314f7b8b9929aec1e05d2ac26bf) |
| Bob registers (id 0) | [acd47826...](https://stellar.expert/explorer/testnet/tx/acd478263d36f8dfd67d6d95a4360c3a6a309cdff6be5ced430cd300cb8c0db7) |
| Alice deposits 100 XLM | [6df4d6c8...](https://stellar.expert/explorer/testnet/tx/6df4d6c82fe876253e7488bd528dd6dca75ad56ed01c141bb3f1c34015646fe8) |
| Alice merges | [f020e639...](https://stellar.expert/explorer/testnet/tx/f020e639ef6adce22c934fb811f36fd069620b6ef3176d9f5bdcdf4eb4a4286e) |
| Alice sends 25 XLM to Bob, confidential | [807172ff...](https://stellar.expert/explorer/testnet/tx/807172ffc7bf755e09c43a9dfa398e5f71ddc06ba5cee1bb44deac2822996689) |

Caveat: `flow.ts` was refactored after this run and has not run again. It now
refuses on purpose, because auditor id 0 holds the quorum key.

### `npm run gate:threshold`: a 2-of-3 key in the registry, a transfer opened by any two guardians

`src/threshold.ts` runs a Feldman DKG with three guardians in one process,
rotates the group key into the registry as `manager`, sends a transfer that the
unmodified SDK encrypts to that key, and opens it from partial decryptions.
Pairs 1+2, 1+3 and 2+3 all give 175,000,000 stroops with the opening matching
`C_transfer`; one guardian alone is refused ("need 2 valid partial
decryptions, have 1"); a forged partial is dropped. Log:
`gate/logs/4-threshold-id0.log`.

| Step | Transaction |
|---|---|
| `rotate_key(0, K)` by a plain `manager` | [4588c259...](https://stellar.expert/explorer/testnet/tx/4588c259098ae0f084147d092f4fb3ba0592d5da0f94d912d7eae186c281def0) |
| Alice sends 17.5 XLM to Bob under the quorum key | [c59f4d0a...](https://stellar.expert/explorer/testnet/tx/c59f4d0a38052b5ba6979608ec4ae25c9d5d21bde565aa2cc0228efc35142e74) |

### `npm run gate:mixed`: a standing compliance key and the quorum in the same token

`src/mixed.ts` registers a single compliance key under auditor id 1 next to the
quorum under id 0. Carol (institutional, id 1) pays Bob (retail, id 0). The
compliance key alone opens Carol's side (99,000,000 stroops, Carol's balance
after 901,000,000); guardians 2 and 3 open Bob's side (99,000,000, matching
`C_transfer`); neither reads the other's side. Log: `gate/logs/6-mixed-mode.log`.

| Step | Transaction |
|---|---|
| `register_key(1, compliance key)` | [cbf0df6f...](https://stellar.expert/explorer/testnet/tx/cbf0df6f4d794cf5ce7c179ee2c69fb410576c7a81efb173bb5dad5528f4aa97) |
| Carol registers under id 1 | [7dfa4102...](https://stellar.expert/explorer/testnet/tx/7dfa4102207100a145bf0d236656dff06fe556756521c55a23fab4057fd3cbd0) |
| Carol deposits | [48f070ad...](https://stellar.expert/explorer/testnet/tx/48f070ad3b8b3557ccbe74501e59eef3e2230c7f501f0cdf0ff9f8587debc944) |
| Carol merges | [210a4ae8...](https://stellar.expert/explorer/testnet/tx/210a4ae82363b8a5b2cd945a988191aca28d8a26ef99c320809060565ee7c053) |
| Carol sends 9.9 XLM to Bob | [74d0e4ae...](https://stellar.expert/explorer/testnet/tx/74d0e4aecb9af0ffe3360536191889bebaacb8977de19aac962473426cb3d059) |

### `npm run gate:bench`: what Grumpkin costs with OpenZeppelin v0.8.0 arithmetic

`src/bench.ts` deploys `contracts/grumpkin-bench` (soroban-sdk 28,
stellar-contract-utils 0.8.0) and measures, with real transactions, the curve
operations a proof check would need. Conclusion: with OpenZeppelin's
arithmetic one DLEQ check takes 99% of the 400M instruction limit. Log:
`gate/logs/5a-grumpkin-bench.log`.

| Call | Transaction | Instructions |
|---|---|---|
| Upload the bench wasm | [fc577630...](https://stellar.expert/explorer/testnet/tx/fc577630c5a695f3f7a48fa28a0fc462919807bfdb14ad6549d4c86387e8e2be) | |
| Deploy the bench | [f052fc4a...](https://stellar.expert/explorer/testnet/tx/f052fc4aeb71f3be0ef0ed0d6f61217c48c46ac4870b110d8dfa91fa304b312f) | |
| `Grumpkin::mul(P, u128::MAX)` | [9b1000b4...](https://stellar.expert/explorer/testnet/tx/9b1000b4dd5f5ed844c260d8ebc182665f09ab2ee024e3f21c9f4bf59ee3b4df) | 69.0M |
| 256-bit multiplication from four `mul(u128)` | [3d4f8eec...](https://stellar.expert/explorer/testnet/tx/3d4f8eece8414752cb34e82a50303c732ba3e9ea1e9500450aeee63c7121da75) | 144.4M |
| 256-bit multiplication by double and add | [894d5d3d...](https://stellar.expert/explorer/testnet/tx/894d5d3d440f7f9e365dc62d49ef26702e29950166c0b67bc88865d2380a09bd) | 183.8M |
| Valid DLEQ check, returned true | [1ac74313...](https://stellar.expert/explorer/testnet/tx/1ac743137f7a970e9043039b2a387347d5a0f4b747592ea36cae821f4d5032ef) | 396.6M |
| Forged DLEQ (`D + H`), returned false | [b79bca9c...](https://stellar.expert/explorer/testnet/tx/b79bca9c043ee646e69b06781e6dac5510f5bf90c5c5fc0ff4a1a8d1e291075f) | 396.6M |

### `npm run gate:warrant`: the first contract skeleton writes the quorum key itself

Historical: `src/warrant.ts` drives the skeleton built from commit `60c8019`
(wasm `d2444136...`), not the contract at HEAD. It showed that a soroban-sdk 30
contract holding the registry's `manager` role can compute `K` on chain and
write it into the unmodified v0.8.0 registry (soroban-sdk 28). It also
published two partial decryptions in the clear, which is why the product
encrypts them. Log: `gate/logs/5b-warrant-testnet-id2.log`.

| Step | Transaction | Instructions |
|---|---|---|
| Upload the skeleton wasm | [cf66ac5e...](https://stellar.expert/explorer/testnet/tx/cf66ac5ecf173a57ff5ba02ef58cc98e84a87629551895ab0171be31e4c959bf) | 13.7M |
| Deploy `CDQSZRJLUIHVSVQPTXSKE6BVWEVHGKHPEB5B37NDQFN24EHPIUO4MDYY` for auditor id 2 | [3ee1d656...](https://stellar.expert/explorer/testnet/tx/3ee1d6566319bae5b961b8103f1828fb78e1ed293ca182c5c5faffc701eff1ca) | 1.1M |
| Registry admin grants `manager` to the contract | [979516e4...](https://stellar.expert/explorer/testnet/tx/979516e481e504d6e93c0a9527f40952f33ddb94bb2cbc3115596da2d61e4b77) | 0.9M |
| `post_dkg`, guardians 1, 2, 3 | [b8b63c98...](https://stellar.expert/explorer/testnet/tx/b8b63c98f5939d2d1188386fc4404113e1a671b5fd9eecf7655e0be22a7094b4), [9a5aced0...](https://stellar.expert/explorer/testnet/tx/9a5aced099f207cf4694ad33bf16a9b3f2807d6ef955b3429739098b99516072), [4dc78048...](https://stellar.expert/explorer/testnet/tx/4dc780489a008059e5a8d39ba9e3eacb9c2b4852832ae5f57e124076ce08f96e) | 0.9M each |
| `finalize_key`: `K` and `K_i` on chain, then `register_key(2, K)` as `manager` | [489991b4...](https://stellar.expert/explorer/testnet/tx/489991b44e928cb0c052abbdcdde1ef7a4f38301788b5d1311e071884dab57be) | 13.4M |
| `open_warrant` | [aa88c0bd...](https://stellar.expert/explorer/testnet/tx/aa88c0bd9a1c912a7539aa642bea24371ed621677fc38791593cc89af47c1424) | 0.8M |
| `approve`, guardians 1 and 2 | [2b0682ed...](https://stellar.expert/explorer/testnet/tx/2b0682edc7c3bf2fc813d4353af47007af6c3af82e19abb0355fdf856829bf87), [eded5fd9...](https://stellar.expert/explorer/testnet/tx/eded5fd9939a50675d38e58e838d9086198637a26c473bb5d378f8d01cf266ba) | 0.8M each |
| `deliver`, DLEQ checked on chain against `K_1` and `K_2` | [d3d2bbd6...](https://stellar.expert/explorer/testnet/tx/d3d2bbd618bb5a55ec47fad244f0e930eb98038553c458d3e9028e7db8ca29f7), [098a7dbd...](https://stellar.expert/explorer/testnet/tx/098a7dbdd919faed8a0cae61be69795307a6b81eb604e5a983acff229f03b8c5) | 262.5M, 271.5M |

### `npm run gate:proof-costs`: the encrypted delivery proof does not fit in one transaction

Historical: `src/delivery-cost.ts` drives a stateless instance built from
commit `2658744` (wasm `00180c9a...`). A clear DLEQ check fits (268.7M), but
the encrypted delivery proof the product needs asks for 412,693,039
instructions in simulation, above the 400M limit, and the submission was
refused with `txSOROBAN_INVALID`. That is why delivery proofs are checked off
chain and the contract records scope violations instead. Log:
`gate/logs/5c-proof-check-costs.log`.

| Step | Transaction | Instructions |
|---|---|---|
| Upload | [cf92d700...](https://stellar.expert/explorer/testnet/tx/cf92d700052e5c6a84db3b2411895afeb3afa8665df5093c605a76563c250ae6) | |
| Deploy `CA3GHMIO2ZXWSPHYXCSAW5KX27WZYAFWIAOIWCFDKG62ZFFLZH42UXUH` | [dcaedb20...](https://stellar.expert/explorer/testnet/tx/dcaedb201529c407f12f5b0dab3f8ebe934925a717df79035cf0157a0535f960) | |
| `check_dleq` (clear partial), returned true | [37859b74...](https://stellar.expert/explorer/testnet/tx/37859b74220c2690d55f0d800adec16ded51dd582d8f0e6d9426dba10401e357) | 268.7M |
| `check_delivery` (encrypted partial) | no transaction: refused | 412.7M, above the limit |

### `npm run gate:cycle`: the full Warrant contract, end to end

`src/cycle.ts` deploys `contracts/warrant` (built with `stellar contract build`
first) for auditor id 3 of our registry and runs a whole cycle: DKG over the
network with each proof of knowledge checked on chain, the group key written
into the registry by the third confirmation, a real confidential transfer
encrypted to it, an authority with a proof of possession checked on chain, an
honest warrant and a warrant where guardian 2 hides another event's point
under the scoped label, sealed deliveries, the authority opening the transfer
(123,000,000 stroops, channels agree, matches `C_transfer`), the notice date,
`LATE`, and the on-chain `WrongPoint` violation that suspends guardian 2. Log:
`gate/logs/7-warrant-cycle.log`; summary: `gate/deployments/testnet-cycle.json`.

Second run, contract `CAN3VAOH5HXDZZVJRDNJLRWC3G6THOFPAULBQTFYJYUKEGF75KP36TLF`,
wasm `7b53113901c88d7514cd7c92a3801deb8e81164e1bbe68bc0f277072d95eabc2`
(53,128 bytes, commit `a20133f`; CI rebuilds it and compares the hash):

| Step | Transaction | Instructions |
|---|---|---|
| Upload the wasm | [9a161eaf...](https://stellar.expert/explorer/testnet/tx/9a161eaffd4b746871252932826ce9bbfd547f18c8b29dbd8e97d03ed781ff34) | 45.8M |
| Deploy | [2733008e...](https://stellar.expert/explorer/testnet/tx/2733008ed3a29844ca5b95d352281fa9c6ea5a6af989e2b9861ea2f3ecf971cb) | 1.9M |
| Registry admin grants `manager` | [89af8036...](https://stellar.expert/explorer/testnet/tx/89af80369e24b09f6430c20ee8858a04fc04c345c1547bf45bd2e97195f8865a) | 0.9M |
| `post_dkg`, proof of knowledge checked on chain, guardians 1, 2, 3 | [b099a806...](https://stellar.expert/explorer/testnet/tx/b099a8061fbbb5356f8b7163fba5b12e8a84235df99436f70a6075d021093077), [3d46d0db...](https://stellar.expert/explorer/testnet/tx/3d46d0db29b9dd1b7524e7c066251cbfa27226de7abf6939fffebfae023dd735), [30d2126e...](https://stellar.expert/explorer/testnet/tx/30d2126eef853154bfd4672ea0fb49e9a7b8e2d84dedea99f37b7670f3017240) | 131.4M, 131.9M, 125.7M |
| `post_dkg_shares`, sealed shares, guardians 1, 2, 3 | [0ead9dfd...](https://stellar.expert/explorer/testnet/tx/0ead9dfdc81c850290f342ad94f833b5bf93cf912cf806f76d68c45982cb060d), [26cb13d4...](https://stellar.expert/explorer/testnet/tx/26cb13d45aaf364e72d67d74ee0d4d04751193ebd35b565208891b43ae5f1b44), [93a7fbdd...](https://stellar.expert/explorer/testnet/tx/93a7fbdd0bea0f5c39548a98987d0a917a75902a8f1091d959daa1a0ba7d33e4) | 1.3M each |
| Third `confirm_dkg`: `K` computed on chain and written to the registry | [6e3f87f9...](https://stellar.expert/explorer/testnet/tx/6e3f87f9c117359587e18b8587a60cff57c967811a64259769f008de6a6ef766) | 6.7M |
| Confidential transfer of 12.3 XLM under the quorum key | [88208ee2...](https://stellar.expert/explorer/testnet/tx/88208ee2795276fa8c33514e1cff47c041e4cae9316cf0dd67f9e9e1aa945801) | 89.8M |
| `propose_authority`, proof of possession checked on chain | [b55039b4...](https://stellar.expert/explorer/testnet/tx/b55039b43c15392026524d7c4a0bce078d055467c539991222cef51a1ab2d648) | 129.5M |
| `open_warrant` 1 and 2, sealed scopes | [24934096...](https://stellar.expert/explorer/testnet/tx/24934096f2638720dce1cf3ad172f3a6687a9a06c53d96605cb44654fb5b19a0), [01cb5e08...](https://stellar.expert/explorer/testnet/tx/01cb5e0884622e301eb8061ade2979a05e184ca228c23cce2bfc0a7566eacd64) | 1.6M each |
| `deliver` for warrant 1, guardians 1 and 2 | [e9ae8009...](https://stellar.expert/explorer/testnet/tx/e9ae8009aaa1c48837fec1d64deb80ddc7184675677b3b995c1ea46380f9bda8), [f63d707e...](https://stellar.expert/explorer/testnet/tx/f63d707ef19211e06095fd3c48a8d18b1fc76bfd0e6328fd43f2860e2031cb07) | 1.5M each |
| `deliver` for warrant 2 by the rogue guardian 2 | [3feae7b4...](https://stellar.expert/explorer/testnet/tx/3feae7b45bb49925954ae44c14bed61c8ffb5371da5e92b90898858c0d50318c) | 1.5M |
| `reveal_scope` for warrant 1 at the notice date | [92c9407c...](https://stellar.expert/explorer/testnet/tx/92c9407cac89b395d87adc953376606096ca8c48281cab6e0d959de42e91705e) | 1.3M |
| `publish_delivery` for warrant 1, no violation | [87a65984...](https://stellar.expert/explorer/testnet/tx/87a65984a6cd3af993b9a4f7da802db6b3295fe7bc31c06842eeecdc3f0c68b8), [a802b35d...](https://stellar.expert/explorer/testnet/tx/a802b35d2b23e5b177348440381cb05b9816eb1174a61cb278db0df05196f99f) | 1.8M each |
| `flag_late` for warrant 2, by anyone | [edb1728a...](https://stellar.expert/explorer/testnet/tx/edb1728af83273a016ecc30468621356f6f55c101093d44429e4916a4b6ba695) | 1.2M |
| `publish_delivery` for warrant 2, guardian 2: `WrongPoint`, guardian 2 suspended | [7c1ef7e8...](https://stellar.expert/explorer/testnet/tx/7c1ef7e8578b58f2b2b158c188746b793444dacaaf921335d1cacf83acb5bc12) | 2.1M |

The first run (wasm `eef33ea7...`, commit `153b768`, contract
`CA6DZGWFBRY36APSBB7SYZJY2M2ZKQEC26CGB2EFY4OH7LTG3PGSDPMQ`) gave the same
result; the second run rotated auditor id 3 to its own key.

Not run on testnet yet, only in `cargo test`: `reject`, `extend`, a warrant
with a sunset, `complain`, the deferred `finalize_key` path and an
`OutOfScope` violation.

## Instruction counts

The numbers are the instructions declared in each transaction, which is the
budget the simulation reserved. Actual consumption is usually a few percent
lower (not confirmed for this RPC). `cargo test` prints much smaller numbers
because it runs the contract natively, without wasm metering; for what fits on
chain, the testnet numbers are the ones that count.
