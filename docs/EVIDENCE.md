# Testnet evidence, run by run

The README shows the current state of Warrant. This page keeps every recorded
testnet run, oldest first, with a stellar.expert link for each transaction. A
repository test (`npm run test:repo`) checks that every transaction hash and
contract address cited here was written down by a run, in `gate/`,
`contracts/warrant/evidence/` or `fixtures/demo/`.

Two words used below:

- **Pinned build.** Each Warrant contract build we deployed is recorded in
  [deployments/warrant-wasm.json](../deployments/warrant-wasm.json) under a
  name, with the SHA-256 of its wasm and the commit it was built from, and CI
  rebuilds it from that commit. `warrant-phase2` to `warrant-phase4`,
  `warrant-rfc9591`, `warrant-reshare` and `warrant-dec18` are earlier
  builds; `warrant-dec20` is the current one (sections 17 and 18). Each pin also says
  what it is for: `npm run verify` and the page call a build `ok` only when it
  is for an instance and no later build superseded it (today only
  `warrant-dec20`); every superseded instance build gives a warning that
  names the fixes it lacks, and the gate skeleton and the cost bench fail.
- **Gate runs.** The first testnet runs, on Dec 15, 2026, made by the scripts
  in [examples/gate](../examples/gate/README.md) to check, before building the
  rest, that the idea works on the real OpenZeppelin contracts.

In every run below but sections 15, 18 and 19, the three guardians were three accounts on one machine:
driven by one script in the gate runs and in `npm run demo:pop`, and
separate processes with separate state folders in the guardian command runs
(sections 2, 6, 7, 8, 11 to 14, 16 and 17) and in `npm run demo`. That shows the protocol, not
separate operators. The fees of these runs are in [COSTS.md](COSTS.md):
`npm run costs` recomputes 112 of their transactions and prices them for the
mainnet, in
[contracts/warrant/evidence/costs-mainnet.json](../contracts/warrant/evidence/costs-mainnet.json).
Sections 15 and 18 are the key ceremonies of the reference instance, on
`warrant-rfc9591` and on the current build, whose three guardians are three
people, each on their own computer; section 19 is the first warrant on that
instance, approved and delivered by two of them from their own computers.

One mainnet read is not about Warrant: the source of what the README says of
Mandacaru, the author's earlier project, in "Prior work and pre-existing
code". `npm run prior-work-prize` reads GrantFox's escrow for the
Zero-Knowledge & Privacy track of the Latam Caatinga Bounties and the
transaction that released its milestone, checks them and records them in
[contracts/warrant/evidence/prior-work-prize.json](../contracts/warrant/evidence/prior-work-prize.json).

The mainnet facts in the README's "Why now" have their read too:
`npm run market-reads` reads from Horizon the Dec 13 transaction that moved the
pilot's admin account to 2-of-3 signing and the USDC and PYUSD totals, and
records them in
[contracts/warrant/evidence/market-mainnet-dec22.json](../contracts/warrant/evidence/market-mainnet-dec22.json).

## 1. Dec 15: the gate runs on the OpenZeppelin contracts

Every transaction of these runs, with instruction counts, is listed in
[examples/gate/README.md](../examples/gate/README.md); the raw records are in
`gate/deployments/` and `gate/logs/`.

| What | Evidence |
|---|---|
| The verifier, auditor registry and token, **byte-identical to Remura's mainnet contracts** (wasm fetched from mainnet, SHA-256 equal on both networks; Remura identifies them as OpenZeppelin v0.8.0), deployed by us | Uploads [b9025b11...](https://stellar.expert/explorer/testnet/tx/b9025b1159843734c4638a392a5657fcfb0c72a9b335794092e7262c875c4d07), [5b15b6b1...](https://stellar.expert/explorer/testnet/tx/5b15b6b121fb71fa7f1e1a794e9b8db9fb982587ad4533189e0fe46fcc0dfbb6), [9897bc23...](https://stellar.expert/explorer/testnet/tx/9897bc239915312d2f9d10c1c0e7df1b0cbd7f4ff96290ca2ead98175eff6efc); `npm run gate:mainnet` compares, read-only |
| The confidential-token SDK (`brozorec/stellar-confidential-token-sdk`, a personal repository marked not audited, vendored with its source unchanged) sends a confidential transfer from Node 22 | [807172ff...](https://stellar.expert/explorer/testnet/tx/807172ffc7bf755e09c43a9dfa398e5f71ddc06ba5cee1bb44deac2822996689) |
| A 2-of-3 DKG key written into the unmodified registry by a plain `manager`, and a transfer the SDK encrypted to it, opened by every pair of guardians exactly as `auditTransfer` opens it with the whole key | [4588c259...](https://stellar.expert/explorer/testnet/tx/4588c259098ae0f084147d092f4fb3ba0592d5da0f94d912d7eae186c281def0), [c59f4d0a...](https://stellar.expert/explorer/testnet/tx/c59f4d0a38052b5ba6979608ec4ae25c9d5d21bde565aa2cc0228efc35142e74); tests in `packages/core/test/testnet-vectors.test.ts` |
| Mixed mode: a standing compliance key for an institutional account and the quorum for a retail account, in the same token; each reads only its side | [74d0e4ae...](https://stellar.expert/explorer/testnet/tx/74d0e4aecb9af0ffe3360536191889bebaacb8977de19aac962473426cb3d059) |
| The full Warrant contract, `CAN3VAOH5HXDZZVJRDNJLRWC3G6THOFPAULBQTFYJYUKEGF75KP36TLF`: DKG with every proof of knowledge checked on chain | [b099a806...](https://stellar.expert/explorer/testnet/tx/b099a8061fbbb5356f8b7163fba5b12e8a84235df99436f70a6075d021093077), [3d46d0db...](https://stellar.expert/explorer/testnet/tx/3d46d0db29b9dd1b7524e7c066251cbfa27226de7abf6939fffebfae023dd735), [30d2126e...](https://stellar.expert/explorer/testnet/tx/30d2126eef853154bfd4672ea0fb49e9a7b8e2d84dedea99f37b7670f3017240) |
| The third confirmation computes `K` on chain and writes it into the registry | [6e3f87f9...](https://stellar.expert/explorer/testnet/tx/6e3f87f9c117359587e18b8587a60cff57c967811a64259769f008de6a6ef766) |
| A real confidential transfer under the quorum key | [88208ee2...](https://stellar.expert/explorer/testnet/tx/88208ee2795276fa8c33514e1cff47c041e4cae9316cf0dd67f9e9e1aa945801) |
| An authority registers its key with a proof of possession checked on chain | [b55039b4...](https://stellar.expert/explorer/testnet/tx/b55039b43c15392026524d7c4a0bce078d055467c539991222cef51a1ab2d648) |
| A warrant with a sealed scope, two approvals and two encrypted deliveries; the authority opened the transfer (12.3 XLM, channels agree, matches `C_transfer`) | open [24934096...](https://stellar.expert/explorer/testnet/tx/24934096f2638720dce1cf3ad172f3a6687a9a06c53d96605cb44654fb5b19a0); approve [6fdacbef...](https://stellar.expert/explorer/testnet/tx/6fdacbefa7cfc0291b604c97bab50ecbd5c66bf4e99fb75f4dc98c17078f5164), [6cf00518...](https://stellar.expert/explorer/testnet/tx/6cf00518f441cf0fe8033ec40ce53abfe92cb02fe94fd4640dd88e9b7542007a); deliver [e9ae8009...](https://stellar.expert/explorer/testnet/tx/e9ae8009aaa1c48837fec1d64deb80ddc7184675677b3b995c1ea46380f9bda8), [f63d707e...](https://stellar.expert/explorer/testnet/tx/f63d707ef19211e06095fd3c48a8d18b1fc76bfd0e6328fd43f2860e2031cb07) |
| At the notice date, the scope is revealed and the deliveries published | reveal [92c9407c...](https://stellar.expert/explorer/testnet/tx/92c9407cac89b395d87adc953376606096ca8c48281cab6e0d959de42e91705e); publish [87a65984...](https://stellar.expert/explorer/testnet/tx/87a65984a6cd3af993b9a4f7da802db6b3295fe7bc31c06842eeecdc3f0c68b8), [a802b35d...](https://stellar.expert/explorer/testnet/tx/a802b35d2b23e5b177348440381cb05b9816eb1174a61cb278db0df05196f99f) |
| A second warrant left silent past notice plus grace is recorded `LATE` by anyone | [edb1728a...](https://stellar.expert/explorer/testnet/tx/edb1728af83273a016ecc30468621356f6f55c101093d44429e4916a4b6ba695) |
| Guardian 2 had labelled an item as the scoped transfer but computed it on another event's point: published, it became a `WrongPoint` violation on chain and guardian 2 was suspended | [7c1ef7e8...](https://stellar.expert/explorer/testnet/tx/7c1ef7e8578b58f2b2b158c188746b793444dacaaf921335d1cacf83acb5bc12) |

## 2. Dec 15: the guardian command, three processes

The guardian command (`npm run guardian`) ran the same cycle with each
guardian as a separate process with its own state folder (`WARRANT_HOME`),
against a fresh contract,
`CA5DGMUEXROFKU52SPAPXDVHXDPEBXM6EJW27MWNCZGIHNLB6P5WNFFN` (`npm run test:e2e`,
log in `gate/logs/8-guardian-e2e.log`, every hash in
`gate/deployments/testnet-guardian-e2e.json`):

| What | Evidence |
|---|---|
| Deployed by `npm run operator -- deploy` from three guardian cards | [361d050f...](https://stellar.expert/explorer/testnet/tx/361d050fdbef53f78af0095913c58dfdbca9c636dcf4979a98a94c7c61faa24d) |
| Three guardian processes ran the DKG; the third confirmation wrote the group key into the registry (`get_key(5)` returns it) | [f491c153...](https://stellar.expert/explorer/testnet/tx/f491c153ebc2338b5ced823d7ff2769f42a55324d7c0d314022434d6848a1d26) |
| Warrant 1 approved by two guardians, who then delivered; `npm run authority -- result 1` opened 77,000,000 stroops, equal to `auditTransfer`, matching `C_transfer` | deliver [c30e82fa...](https://stellar.expert/explorer/testnet/tx/c30e82fa3cf9bd8b68f212cf3d5e84c1bfd90e593b99e2749c4383d26e120a02), [9a9f7fea...](https://stellar.expert/explorer/testnet/tx/9a9f7fea100ddd4ae204baf6e0bd682570df9a1049bf2e6c0e8458a3168da7b5) |
| Warrant 1 trail published at the notice date | [d37ad4f3...](https://stellar.expert/explorer/testnet/tx/d37ad4f3e324becdd451cd08857280d0c0cfc3874fe2c18ff563722408602cb8) |
| Warrant 2 left silent and flagged `LATE` on chain; warrant 3 rejected by two guardians | [d41541a5...](https://stellar.expert/explorer/testnet/tx/d41541a55f1a55d30fe2fa60df4963da61e6a2459aff61e19359dc05e5ea6fdc) |
| The interactive mode in Portuguese: two guardians answered `s` to "Aprovar esta ordem? (s/n)" for warrant 5 and delivered; later the same command, with no input, published the trail | [0c686db7...](https://stellar.expert/explorer/testnet/tx/0c686db77a13da7dbecce918831ecf711da3e8ad20baa89b58869c68617fb9e6) |

## 3. Dec 16: the `warrant-phase2` build

This build ran the parts the first runs had not reached, on a fresh test
instance, `CCZYXO4H2QNSSOHCOZ3PMCNP7HUJ7QAJMSE5PNGSZSFZGNJVCAINVVJC` (auditor id
13 of the same registry), with the real guardian, authority and operator
commands (`packages/guardian/test/e2e/network-gaps.e2e.ts`; every hash,
instruction count and fee in
[contracts/warrant/evidence/testnet-phase2.json](../contracts/warrant/evidence/testnet-phase2.json)):

| What | Evidence |
|---|---|
| A guardian whose DKG share does not verify is named in a complaint (`complain`); in that build the epoch started again; the current build disqualifies a dealer whose revealed share does not match its commitments, and blames nobody when it matches | [7abc484a...](https://stellar.expert/explorer/testnet/tx/7abc484ab4f3588baab147e1ec408dcbf743715d33f22ede991af0f2e4c4015f) |
| The key waits while the contract is not yet a manager of the registry; anyone writes it later (`finalize_key`, `npm run operator -- finalize-key`) | [5584eca3...](https://stellar.expert/explorer/testnet/tx/5584eca3654cf318646ada863d3e9c1547f09d5cf8829b8d5fce9d9130cf917b) |
| The authority asks to move a notice date under a new order (`npm run authority -- extend`); two guardians approve the same date and order hash (`npm run guardian -- extend`), and the second vote applies it | request [a966d71f...](https://stellar.expert/explorer/testnet/tx/a966d71f75b5a4894557cb4a52b848d12b4f10021414f9f2a9ba1503aee844b8); votes [70ea19c6...](https://stellar.expert/explorer/testnet/tx/70ea19c6cb90755a0807b6f5ea30fd8e4c28745a22a8bd08bec2af973f5f265d), [72ed3d54...](https://stellar.expert/explorer/testnet/tx/72ed3d549b58184db3748c2e5d7fdf3212d9e9e347900d879d2bd1240fa6484e) |
| At the new date the scope is revealed; an item outside it becomes an `OutOfScope` violation and that guardian is suspended | reveal [678e6296...](https://stellar.expert/explorer/testnet/tx/678e6296ede0697a8ab462029fdddb6d5ca5ddab6cfc40bde12c76afda713b0d); publish [8662163c...](https://stellar.expert/explorer/testnet/tx/8662163cf7fd79f6d474a5622e38ea7e631864d150660345fcc95417f33c5efa) |
| The contract checks one published delivery proof (`challenge_item`, `npm run operator -- challenge <id>`): 255.2M instructions for a valid proof; an invalid one, 248.0M, is recorded as a `BadProof` violation | [b5dffceb...](https://stellar.expert/explorer/testnet/tx/b5dffceb2ad163f04aa34a20be12301dd1b74ac82a8993f8770ecc6d4371a3d3), [240c0ad3...](https://stellar.expert/explorer/testnet/tx/240c0ad3c8ec132fb9b489d9f74b944a1d70b5b0b8f4f35cd3fb435661e34ed3) |
| Two guardians reject a warrant | [e8433065...](https://stellar.expert/explorer/testnet/tx/e8433065e141cf7c2e6aa072ad188136ef17061614ccb88db0dac3f0901315b5), [4651737e...](https://stellar.expert/explorer/testnet/tx/4651737e38e846484f86a3492dc2034437bf458363351191126a4c7d7209dcfb) |
| A warrant left silent is flagged `LATE` | [f91ecb39...](https://stellar.expert/explorer/testnet/tx/f91ecb39888a1b069cfebd63fa499020ccd4eab939e7aa26d1433a9968c39579) |
| A warrant that asks for a sunset date is refused (`BadTimes`, seen in simulation; new instances forbid sunsets) | no transaction |

In that run the scoped transfers were synthetic: built the way the SDK builds
them, under the group key, but not sent, because the contract never reads the
token. The bad share and the bad bundle were written by the test with the
dishonest guardian's own key. Real transfers are opened in the other runs.

## 4. Dec 16: `warrant-phase4` with the #983 registry (`npm run demo:pop`)

The build `warrant-phase4` (89,194 bytes) is `warrant-phase3`
(threshold proof of possession, blame in the DKG, storage lifetimes per
instance) plus the fixes of the internal review
([INTERNAL_REVIEW.md](INTERNAL_REVIEW.md)): a deadline for the DKG, blame for
a signer that goes silent in the proof of possession, votes of suspended
guardians no longer counted, and checks of X25519 keys. `npm run demo:pop` ran
it against the auditor registry built from our fix for OpenZeppelin #983
([wasm/oz-983](../wasm/oz-983/README.md), patches in
[upstream/openzeppelin-983](../upstream/openzeppelin-983/README.md)), on a
fresh Warrant instance in `Bound` mode,
`CAX2FGFYRCEFF7M3OW6QZA3UMWXVTHPDMHXKURM6SQXKXMZ2EOFXIBMT` (every hash,
instruction count and fee in
[contracts/warrant/evidence/testnet-pop.json](../contracts/warrant/evidence/testnet-pop.json);
the same run on `warrant-phase3` is kept in
[testnet-pop-phase3.json](../contracts/warrant/evidence/testnet-pop-phase3.json)):

| What | Evidence |
|---|---|
| The registry's manager binds auditor id 0 to the Warrant contract once (`bind_auditor`); from then on only that contract can register or rotate the key, and only with a proof | [d1b3f9c7...](https://stellar.expert/explorer/testnet/tx/d1b3f9c726c888ef5fb112278a5b73060db815dc16d52a391894eb474eca5d0c) |
| In a threshold Schnorr session (two rounds, FROST style, the contract as message board), guardian 2 sends a wrong partial response on purpose: refused, guardian 2 blamed, a new session opens without it | [8eb36d31...](https://stellar.expert/explorer/testnet/tx/8eb36d3151923154b5d635e1717f4c2a148161331ebc1edaddca31c9a873f82b) |
| Guardians 1 and 3 finish: the contract checks the last partial and the aggregate, then calls the registry's `register_key` with the proof (269.8M instructions); `get_key(0)` returns the group key, which the protocol never assembled | [0d944cd0...](https://stellar.expert/explorer/testnet/tx/0d944cd0bc86db807e57397253af2e716ac6e288508cf540ee591ba521c599f4) |
| The registry's manager tries `rotate_key` on id 0 with a valid proof for a key of its own: the transaction fails on chain (`invokeHostFunctionTrapped`; the recorded evidence keeps only that result) | [f13099c0...](https://stellar.expert/explorer/testnet/tx/f13099c0a51324b7d28ae2eca0493d876cc12ca1232e2ebf9147be6de4d57b73) |

In that run one script drove the three guardians, each reading only its own
share from its own folder. Since then `npm run demo:pop` writes its log to
`.warrant-demo/pop`, and only `npm run demo:pop -- --record` replaces this
evidence file; simulated before it is sent, the manager's `rotate_key` stops
at the registry's request for the bound contract's authorization.

## 5. Dec 16: the recorded `npm run demo -- --full` on `warrant-phase4`

Contract `CBIVJ4Q4LIM7O74YQCPVZYXDY6JXA6IUPCHCT6U7KBUH3EP4LWN7TMBW`. The run was
the recording in [fixtures/demo](../fixtures/demo/README.md) until Dec 20,
when the run of the current build replaced it (section 17); every line it
printed is kept in
[contracts/warrant/evidence/testnet-demo-live-dec16.json](../contracts/warrant/evidence/testnet-demo-live-dec16.json):

| What | Evidence |
|---|---|
| The issuer deploys the Warrant contract (no admin; three guardians, two needed) | [fe30b87c...](https://stellar.expert/explorer/testnet/tx/fe30b87cd29fdf90ff6d058118e04010778ae32cf741010515c6834b4a2b8b54) |
| Adoption during the key ceremony: one `grant_role` from the issuer, then the third DKG confirmation writes the group key into the unmodified registry (`rotate_key` of auditor id 0) | [62ecb027...](https://stellar.expert/explorer/testnet/tx/62ecb027a7175e8a57cbec55cea8656d6750151cc6c5e198bd90673c5e0d054c), [5fc4f976...](https://stellar.expert/explorer/testnet/tx/5fc4f976e1c5bb43f37b819d8ceaa985cb475f0357fb54a78c9bdfa6c8fa5883) |
| A real confidential transfer of the token (25 XLM) under the quorum key | [4d5e71eb...](https://stellar.expert/explorer/testnet/tx/4d5e71ebb2819512c9d5db99eb5d90dff255334e7c356e0862b964fd5fc1b053) |
| A warrant for that transfer; guardians 1 and 2 approve and deliver (guardian 2 adds, on purpose, a partial of transfer 2 under transfer 1's label); the authority opens transfer 1, equal to the sender's wallet and to `C_transfer` | open [2c92bcf8...](https://stellar.expert/explorer/testnet/tx/2c92bcf842aaf7c6b6c909e341e51d378fc8e3703cb4edb15559759567c491df); deliver [cf737c55...](https://stellar.expert/explorer/testnet/tx/cf737c558852b975bc9cb9051f06e7018b6e8856667595f28c94b1950165f5fc), [8e0be229...](https://stellar.expert/explorer/testnet/tx/8e0be229c25a47948629227bbaf3e59589a509fbaea7be5ab8f9e45fff6dae29) |
| The authority asks to move the notice date under a new order; guardians 3 and 1 approve it with `npm run guardian -- extend` | [769debf9...](https://stellar.expert/explorer/testnet/tx/769debf9cb921d097c9a99ce6e2d95cfe91c80282d760906ab90ba2621c318c4) |
| Nobody publishes at the new date: `LATE` recorded by anyone | [897d34e9...](https://stellar.expert/explorer/testnet/tx/897d34e9cbf19aec6ead40cc8683f0cf7d57fd7355bcefcdea39ab7d9b67e6b9) |
| Publication: the scope is revealed, delivery 1 is published, and guardian 2's smuggled item becomes a `WrongPoint` violation that suspends guardian 2 | reveal [b536ccf3...](https://stellar.expert/explorer/testnet/tx/b536ccf33b2c19ebe837c0f2c14937648d899f0bc2e95d82c4cda7f720edadc9); publish [66a50e50...](https://stellar.expert/explorer/testnet/tx/66a50e501503172508a1a7c698e543025376da90767aaf1e0c2e45a8dd386960), [0eaea068...](https://stellar.expert/explorer/testnet/tx/0eaea068111e35760b6f593a8e0b49a0ffcbdb7bb2b2e17e63dd23661047bb97) |
| Bob has the contract check guardian 1's published delivery proof (`challenge_item`): valid, 253.7M instructions | [f5a4f0a5...](https://stellar.expert/explorer/testnet/tx/f5a4f0a5f6ec7d05491c2126dc641017f0c7f34a30f6830c802a82fdad7f6ccc) |

## 6. Dec 16: the proof of possession inside the guardian command

In `Bound` mode the guardian command runs the threshold proof of possession by
itself, right after the DKG confirms, with the commands of the guides. Three
guardian processes, each with its own `WARRANT_HOME`, ran at the same time on
one machine against a fresh registry of our #983 fix (guardians 1 and 2:
`npm run guardian -- next --wait 15m` in English; guardian 3: plain
`npm run guardian` in Portuguese), on contract
`CBFDC27WDCVCTC62QDWIEKT4CNKBZ7YF6VGW2LWWLS3GPYPQVWJXVACW`
(`packages/guardian/test/e2e/pop.e2e.ts`; every hash, instruction count and fee
in
[contracts/warrant/evidence/testnet-pop-guardians.json](../contracts/warrant/evidence/testnet-pop-guardians.json)):

| What | Evidence |
|---|---|
| `npm run operator -- deploy --mode bound` deploys the instance and binds auditor id 0 of the registry to it (`bind_auditor`) | deploy [73dab67e...](https://stellar.expert/explorer/testnet/tx/73dab67e74aace2ca9c9aaf15354cc681b79fc56b5ce0a740d31ab235ccc37cf); bind [42d1e8e1...](https://stellar.expert/explorer/testnet/tx/42d1e8e1e26b17500aa1c34459e9706f81cd7f7b948ac94c86b0abcc1f03129e) |
| The three processes run the DKG (nine transactions, all in the evidence file); the third confirmation opens the proof of possession | [2d7e9e94...](https://stellar.expert/explorer/testnet/tx/2d7e9e94a4bc5b8e8e55351173d42662d86e3792a267de28fb1b7ef60e1b0705) |
| Guardians 1 and 3 commit their nonces; guardian 2 waits, since two signers are enough | [091ab38a...](https://stellar.expert/explorer/testnet/tx/091ab38a1dd87f1b2d99f3bd2a917eaa7a385b17d24da7b5cf2340267652dd1d), [933e8341...](https://stellar.expert/explorer/testnet/tx/933e834124ec2c3b73cc5f1b8055411bc7552350ee44c79f5b26aea8cd03a039) |
| Guardian 3 responds, then guardian 1: the contract checks both partials and the aggregate and writes the key into the registry, 101 s after the start | [df20999a...](https://stellar.expert/explorer/testnet/tx/df20999a4142875b17a69a744836b8eb8237d24b9085650d703921990b8cd41f), [b56bc37b...](https://stellar.expert/explorer/testnet/tx/b56bc37b68a5d77704773c96db07a7744b58f2847eefed8804c379488241808e) |

The test then read `get_key(0)` (the group key) and the binding of id 0 to the
contract, recomputed the proof off chain, and checked that each guardian's
nonce file was deleted and that `status` shows the proof complete, for the
guardians and for the operator.

## 7. Dec 16: a guardian goes silent during the proof of possession

A proof-of-possession session that nobody finishes within an hour
(`POP_SESSION_TIMEOUT`, a constant of the contract) can be restarted by
anyone, and a signer that committed and did not respond while the other did
is blamed. This ran once, on a short-lived instance (trail and working entries
live 17,280 ledgers), contract
`CAUKTL2VEDPLQUAEFMOFKVTV54PRS2MGT2ZGYSODKMS53EVHFE5NUZ3I`
(`WARRANT_E2E_SLOW=1 node --import tsx --test packages/guardian/test/e2e/pop-silent.e2e.ts`;
every hash in
[contracts/warrant/evidence/testnet-pop-silent.json](../contracts/warrant/evidence/testnet-pop-silent.json)).
The DKG ran with the guardian code inside the test process, each guardian from
its own folder; the proof of possession ran as separate guardian processes:

| What | Evidence |
|---|---|
| Guardian 2's process commits and is killed 6.5 s later | [9f769655...](https://stellar.expert/explorer/testnet/tx/9f7696553f58615a18a399fa348aceb4cba3197f0ee8670a0ddd2027bcbf0bf3) |
| Guardian 1 commits, which fixes the signer set to guardians 1 and 2, and responds; guardian 2 never does | [98a9fa0e...](https://stellar.expert/explorer/testnet/tx/98a9fa0ecdf4c5a4984fad91afe89adab5d7141c5a43f4fbf4e26e82078919e1), [67ccea07...](https://stellar.expert/explorer/testnet/tx/67ccea07871a99d5665418eea7722f2cce0f33e62be61364a5600941476d53e0) |
| An hour of ledger time later, guardian 1's `npm run guardian -- next` calls `pop_restart`: the contract emits `pop_silent` for guardian 2 and opens session 2 | [384bae04...](https://stellar.expert/explorer/testnet/tx/384bae04aeea37afe8f60de4858489f6f2582c23bbedb845916fa110daa843c5) |
| Guardians 1 and 3 commit and respond in session 2; guardian 1's response puts the key in the registry, 44 s after the hour ran out | [1bc69da4...](https://stellar.expert/explorer/testnet/tx/1bc69da4e55e9013747ff649d0925cd2249802b2192ba5de6969b29aea420d24) |
| Guardian 2 comes back: `npm run guardian -- next` tells it that the contract left it out of this proof, and that its share still counts for warrants | no transaction |

The other deadline, `dkg_timeout` for a DKG stalled for a day
(`DKG_STEP_WINDOW`, 86,400 s, also a constant), needed no other build, only a
day of waiting: it ran on testnet on Dec 17, and on the current build on Dec
22, section 13. It is also covered by
`contracts/warrant/src/test/review.rs` and
`packages/guardian/test/dkg-timeout.test.ts`.

## 8. Dec 16: the build with the binding factors of RFC 9591

`warrant-rfc9591` (90,320 bytes, commit `9bf33ffe`) is `warrant-phase4` with
one change in what it computes: the binding factors of the threshold proof of
possession are those of RFC 9591, section 4.4, full-size scalars, instead of
128-bit challenges ([PROTOCOL.md](PROTOCOL.md), section 9). `lib.rs` was also
split into modules, with no change in behavior. Instances of `warrant-phase3`
and `warrant-phase4` keep their 128-bit factors: the guardian command reads
which build an instance runs from its wasm hash and signs with that build's
rule. Three runs on testnet, each on a fresh registry of our #983 fix:

| What | Evidence |
|---|---|
| `npm run demo:pop` on contract `CANLSU7QNENSVI3XRHEHPQOCLBGB4FWZXYX2WMZ2XOTRQHDZ2QLXZMPQ`: guardian 2's wrong partial is refused and blamed (111.7M instructions); guardians 1 and 3 finish in session 2, and the registry accepts the proof (282.9M instructions, 71% of the limit) | [da7a05fa...](https://stellar.expert/explorer/testnet/tx/da7a05fa157f2126396ed81ae6ae389377906d8e77acb3e25926f862fe9627ae), [3c43f56c...](https://stellar.expert/explorer/testnet/tx/3c43f56cdb5f95983ec3fb962a9950b93fadfc67c9fa113a7fe850928450580b); every hash in [testnet-pop-rfc9591.json](../contracts/warrant/evidence/testnet-pop-rfc9591.json) |
| Three guardian processes (`packages/guardian/test/e2e/pop.e2e.ts`, guardians 1 and 2 with `npm run guardian -- next --wait 15m`, guardian 3 with plain `npm run guardian` in Portuguese) on contract `CA272R7J33WYUKMEDFUHY4ZQK36XF7ZSM3X7CJIXFX7EZPNKR3KSJMOI`: guardians 2 and 3 respond, and the key is in the registry 84 s after the start (284.7M instructions for the last response) | [609d36c1...](https://stellar.expert/explorer/testnet/tx/609d36c11a5e0a4d38e10f61333b261f58dc422b409f1752829979ca20d20697), [be0af397...](https://stellar.expert/explorer/testnet/tx/be0af39770a8fb18fc0f700162260b25383c0281c166c1c47e8dd2c64d1138b6); every hash in [testnet-pop-guardians-rfc9591.json](../contracts/warrant/evidence/testnet-pop-guardians-rfc9591.json) |
| The commands of both guardian guides in Portuguese, typed as the guides give them, three `WARRANT_HOME` folders and each command its own process, on contract `CDHOTIGSIWEIR6DKYYEJYCCKBAKCMZK4Y3XTAYQUOXPEDUNKPDWPOPVF`: `init`, the key ceremony and the proof of possession (guardians 1 and 2 sign; the last response took 280.7M instructions), a confidential transfer under the key, warrant 1 approved and delivered by guardians 1 and 2, warrant 2 rejected by guardians 2 and 3 from the plain command, the authority's opening (`C_transfer` check OK), and the trail of warrant 1 published at its notice date with no violation; 13 min 38 s in all | proof [8bfcf731...](https://stellar.expert/explorer/testnet/tx/8bfcf731015b085eed671517ff71bc1b47caff2b21f0d86ab12f00866aeb151b), rejections [feb20d57...](https://stellar.expert/explorer/testnet/tx/feb20d57f9771da23528a5c8b62fa27f87d848fac3febd5815d77f983d9832f7) and [d1082236...](https://stellar.expert/explorer/testnet/tx/d10822365e6364c2ba21221d9137032f022d70b5138ba26dbd221b0b7a3430e1), trail [3233053e...](https://stellar.expert/explorer/testnet/tx/3233053eb7772d21a2232276e1388ee7279db96a8eba0c449ca1c13ab62b39c9); every hash in [testnet-guide-cycle-rfc9591.json](../contracts/warrant/evidence/testnet-guide-cycle-rfc9591.json) |

## 9. Why the delivery proof is checked after publication

Checking one encrypted-delivery proof on chain first asked for 412,693,039
instructions, above the 400M per-transaction limit (Dec 15). Splitting each
scalar with the GLV endomorphism of Grumpkin brought it to the figures above
(`docs/PROTOCOL.md`, section 5). The check runs in `challenge_item`, after the
trail is published, and not in `deliver`: at delivery the scope is still
sealed, and checking there would put the scoped event and its point on chain
before the notice date. Until someone challenges, the authority checks the
proofs off chain when it receives them, and `npm run verify` rechecks every
published one.

## 10. Times measured on Dec 16, 2026

On a Linux VM (Node 22.24, 8 cores), in fresh clones of `main`, on the testnet
with fresh accounts: `npm ci` 7 s (npm's cache was warm), `npm run typecheck`
18 s, `npm test` 27 s, `npm run doctor` 5 s, `npm run demo` 4 min 35 s and
4 min 17 s over two runs, `npm run demo -- --full` 6 min 23 s,
`npm run demo -- --offline` 25 s (it replays the recorded lines at reading
speed; with `--fast`, 6 s), `npm run verify` 10 to 12 s, `npm run report`
10 s, `npm run check-mainnet` 8 s, `npm run costs` 50 s, `npm run archive` 5 s
over the whole 7-day window (the demo token's 15 events and 3 transfers) and
`npm run demo:pop` 6 min 13 s. A finished run started again took 22 s (the
default demo) and 27 s (`--full`) and sent no transaction: it only shows the
result. In the default demo the key ceremony took about 1 min and the
countdown to the notice date plus its grace about 1 min; in `--full`, the
countdown to the moved notice date took about 2 min 05 s. One earlier
`--full` run stopped at the extension vote: the testnet RPC answered
`preflight queue full; retry later`, which the client did not yet count as a
failure worth retrying. It now waits and tries again (commit `230a537`), and
the `--full` run above came after that change.

On Windows 11 (Node 22.17, npm 11.6, a 10-core laptop), in Git Bash, at commit
`230a537`: `npm ci` 25 s, `npm run typecheck` 44 s, `npm test` 4 min 15 s
(288 tests: 286 passed, and the 2 tests of Unix file modes were skipped) and
`npm run test:repo` 15 s (41 checks). An earlier run at commit `f1b402a`, in
Windows PowerShell 5.1 with `npm.cmd` and in Git Bash, also gave
`npm run doctor` 7 s, `npm run demo` 5 min 06 s, `npm run demo -- --offline`
25 s and `npm run verify` 14 s, and three guardians in three folders ran the
commands of the guardian guides there, in Portuguese, on a test instance.
macOS was not tried.

On Linux at commit `230a537`, three guardians in three `WARRANT_HOME` folders,
each command its own process, ran the commands of both guardian guides in
Portuguese on a fresh test instance (auditor id 7 of a demo registry), in
9 min 17 s: `init`, the key ceremony with `next --wait 15m` and with the bare
`npm run guardian`, a real confidential transfer under the new key, `status`,
`review`, `approve` (it waited for the second approval), the bare command
answering `s` at "Aprovar esta ordem? (s/n)", a second warrant refused at the
question, `next` before and after the notice date, `trail published`, and the
authority's opening checked against `C_transfer`. Every phrase the guides
quote appeared as quoted, among them "aguardando a aprovação de outro
guardião para entregar" and "Nada pendente agora. Rode o mesmo comando quando
o operador avisar.", and no output held a secret key.

## 11. Dec 17: the court order texts sealed to each guardian

Before this change the instance file, which is public in the repository,
carried the text of each legal basis in the clear, so a warrant's case could
be read before its notice date (tipping off). Now the authority seals the text
of each court order (the legal basis, and the order behind an extension) to
each guardian and to itself, and the chain and the instance file hold only a
salted commitment and those sealed copies ([PROTOCOL.md](PROTOCOL.md),
section 7). The contract did not change: this ran on the pinned build
`warrant-rfc9591`, with the client code of commit `9315fd90` and the script in
the repository (its SHA-256 is in the evidence).

The commands of both guardian guides, typed as the guides give them, in
Portuguese, three `WARRANT_HOME` folders and each command its own process in a
pseudoterminal, on contract
`CBTVBT2POW5IV336XCRMRYRUPDJI5MJKUZ6FO45AKUJ4YEJCOI65GOC2` (bound mode, a
fresh #983 registry), 16 min 59 s in all. Every hash, check and phrase is in
[contracts/warrant/evidence/testnet-guide-cycle-tipoff.json](../contracts/warrant/evidence/testnet-guide-cycle-tipoff.json),
and every line of output in
[testnet-guide-cycle-tipoff.log](../contracts/warrant/evidence/testnet-guide-cycle-tipoff.log).
The script is
[packages/guardian/test/e2e/guide-cycle-tipoff.ts](../packages/guardian/test/e2e/guide-cycle-tipoff.ts),
run again with `node --import tsx packages/guardian/test/e2e/guide-cycle-tipoff.ts`
from the repository root (`WARRANT_WRITE_EVIDENCE=1` writes the evidence; it
needs the testnet, the stellar CLI and `script`, and deletes its test keys at
the end). An earlier run the same day, on an older client, is replaced by this
one (its files are in the git history).

| What | Evidence |
|---|---|
| `init`, the key ceremony with `next --wait 15m` and the plain `npm run guardian`, the proof of possession, and a confidential transfer of 5.5 XLM under the key | proof of possession [0764c310...](https://stellar.expert/explorer/testnet/tx/0764c310823f4a3fbf1af09f8fc495735437f768dcf9e20e5332dd53a9db39d2), transfer [ec0b5668...](https://stellar.expert/explorer/testnet/tx/ec0b566870a1dd0961289bcc2fa22a804520f94e3b8608ddc52de4b75984862f) |
| `npm run authority -- open ... --legal-file <file> --record` opens warrants 1 and 2, each text read from a file and never on the command line: on chain `legal_basis_hash` is the salted commitment (warrant 1: `4a24c205...`, not the plain SHA-256 of the text, `098f958e...`), and the instance file gets four sealed copies of each text (guardians 1, 2, 3 and the authority) and no text; before the notice date `npm run verify` reports each legal basis as sealed | warrant 1 [854e2a5e...](https://stellar.expert/explorer/testnet/tx/854e2a5ec05880031513ff3035e1cb0da4b261c00b406f66e40ae1cbbf9f3a8e), warrant 2 [232492ae...](https://stellar.expert/explorer/testnet/tx/232492ae8fa8367fafec92d41b3e385f380f6c02dc6ac96ec0acde0f3f66bb6b) |
| Guardian 1's `review 1` opens its copy with its key and shows the text under the hash of the legal basis, with "(lacrado: aberto com a sua chave; só fica público na data de aviso)". On changed copies of the instance file: a copy sealed for guardian 2 in guardian 1's place fails ("não abre com a sua chave"); the text with the authority's real salt, in the clear before the notice date, fails with exit 2 ("isso avisa o alvo antes da hora"); `approve 1` refuses on both, and no vote reaches the chain. A copy whose entry holds the text with a zero salt, which does not open the commitment, is set aside with a note ("aviso ... não abre o compromisso") and the review passes on the guardian's own copy | no transaction |
| Warrant 1 approved and delivered by guardians 1 and 2 (the plain command answers `s`), warrant 2 refused by guardians 2 and 3 (`n`, then `s` to record the refusal), each reading the legal basis from its own sealed copy; the authority opens the transfer and checks `C_transfer` | deliveries [ace9741f...](https://stellar.expert/explorer/testnet/tx/ace9741f20b9375f55eb851a39c2b64df45e6b7019d58343b75f7dbca07c50da), [674b6dfb...](https://stellar.expert/explorer/testnet/tx/674b6dfb109018dedb1c58e75bc499cb8c278138fe19b8281eec20a0ba06e07b); refusals [2dea43a6...](https://stellar.expert/explorer/testnet/tx/2dea43a600b6eed831ce145e7651e0cfa59401d6a575e4e80497d15849fae305), [172de329...](https://stellar.expert/explorer/testnet/tx/172de329ebdb8f7390da4f5a7c4d4be0ec62a206392cd626c2c3873440b94f59) |
| An extension of warrant 1 under a new order read from a file (`--order-file`), sealed the same way (commitment `9096f318...`); guardians 1 and 2 both read it from their own copies, guardian 1 votes with `extend 1`, guardian 2 answers `s` to "Aprovar esta prorrogação? (s/n)", and the notice date moves by 120 s. Before it, `npm run authority -- publish 1` refuses: the texts stay sealed | request [13541aef...](https://stellar.expert/explorer/testnet/tx/13541aefa10ae585fe5e76a3c0ceeb8c72c191c9fd2913043c78344074abda76), applied [cfc97bbf...](https://stellar.expert/explorer/testnet/tx/cfc97bbf18cdc71ebb56ee2fdc8400e96be5563819f33f5e089487c19c9f35ef) |
| At the notice date guardian 1's `next` publishes the trail; `npm run authority -- publish 1 --record` puts the texts and salts of warrant 1's legal basis and extension order in the instance file, and `npm run verify` checks that each opens its commitment (0 failed); a copy with a forged text fails with exit 1 | trail [56f8f245...](https://stellar.expert/explorer/testnet/tx/56f8f245c49c4ac0edf0b786e4aef759b43b435523d9323fac37c4c2435f1480) |
| Warrant 2, refused, after its notice date: `npm run authority -- publish 2 --record` leaves its text sealed ("stays sealed, because warrant 2 was never approved"), and `npm run verify` shows it as a normal state, with no warning. `--unapproved`, tried on a copy of the instance file only, publishes it and the text opens its commitment (`531bac48...`) | no transaction |
| Warrant 3, opened at the end with a notice date 30 days away: nobody reviews it, the instance file holds only its commitment (`330f4a59...`) and sealed copies, and `npm run verify` reports it sealed. Its text is testnet fiction, written in the script, and the log shows a placeholder instead; its salt was deleted with the run's folder, so nobody can confirm the commitment | [e75f045b...](https://stellar.expert/explorer/testnet/tx/e75f045b0eae965b8b83371b0727a6936e08ee504d42d9729ce90a07d51e5c42) |
| The time to live of the warrant contract and of the registry (instance and wasm of each) extended to 841,174 ledgers, so they live until ledger 7,143,271 or later, past 2027-01-31 (about ledger 7,083,269 at 5 s a ledger) | [e44d5694...](https://stellar.expert/explorer/testnet/tx/e44d56945e67485fb766bb2d02a2bb420dce41123b71364a35f8dca01b83b456) |

Every phrase the guides quote appeared as quoted, among them "Aprovar esta
ordem? (s/n)", "Registrar a RECUSA desta ordem na rede? (s/n)", "entrega
gravada", "trilha publicada" and "Nada pendente agora. Rode o mesmo comando
quando o operador avisar."; 41 processes, the 6 that exited with an error
being the refusals above; no output held any of the 15 secrets of the
run's folders (Stellar keys, X25519 and Grumpkin secrets, shares).

## 12. Dec 16: a DKG complaint answered and decided on chain

A guardian whose share from a dealer does not verify complains; the dealer
answers by revealing the share in clear, and the contract checks it against
the dealer's round 1 commitments and decides. This ran on the build `warrant-phase4` in
`Bound` mode, with a fresh #983 registry, on contract
`CAJVPJ4SHX3MADQVHJ7F4WFWNUKDC6V3BUYVPPH2EXA3QBF4UC5BMCHP`
(`npm run dkg-failures -- complaint`,
[packages/guardian/test/e2e/dkg-failures.ts](../packages/guardian/test/e2e/dkg-failures.ts);
every hash, instruction count and fee in
[contracts/warrant/evidence/testnet-dkg-complaint.json](../contracts/warrant/evidence/testnet-dkg-complaint.json)).
Each guardian ran `npm run guardian -- next` as its own process with its own
`WARRANT_HOME`:

| What | Evidence |
|---|---|
| `npm run operator -- deploy --mode bound` deploys the instance and binds auditor id 0 of the registry to it | deploy [8487ce66...](https://stellar.expert/explorer/testnet/tx/8487ce6608d1f345df24c6199f08ae99fe45ea5689c9d2231a8df9ddfe2ed7fd); bind [21e637ff...](https://stellar.expert/explorer/testnet/tx/21e637ff7d8ece2a9a28611249d5a304259b296cfbc3558bff2848608f3385c8) |
| Guardian 3's process posts round 1 and is killed; guardians 1 and 2 post both rounds | guardian 3 [39802abe...](https://stellar.expert/explorer/testnet/tx/39802abe60c85fcc522b32ae617bc82e41a28c02c7ea43d2bf77bfa21a5e62a6); round 2 [d2f8543c...](https://stellar.expert/explorer/testnet/tx/d2f8543cc55943c50b2dc096fc5f38cc4b7ae9bfa9267ef9cbdead2de3758780), [57aba2d5...](https://stellar.expert/explorer/testnet/tx/57aba2d57bba9031bfee3f472776a1c07da5f5ec7e882a57d6569cd89cc01160) |
| Guardian 3's round 2, sent by the script with guardian 3's own key: the share sealed to guardian 1 is f_3(1) + 1, which does not match guardian 3's commitments | [909b9a12...](https://stellar.expert/explorer/testnet/tx/909b9a12451916214032631ea5cf562778ec10d99a0d6ab1bad2ca38fa80e114) |
| Guardian 1's command opens that share, finds that it does not verify, and complains (`complain`) | [af1478db...](https://stellar.expert/explorer/testnet/tx/af1478db324b997b800b315793aac207d67ed70061bad281f31efe945c35c6a4) |
| Guardian 3's command, back, answers by revealing f_3(1) (`answer_complaint`, 118.0M instructions). The share matches guardian 3's commitments, so the contract decides `ShareRevealed`: nobody is disqualified, and guardian 1 uses the revealed share | [cf3bdc9a...](https://stellar.expert/explorer/testnet/tx/cf3bdc9ac42297abeef6bf4c1834497b0e5808186a41e5f62b46ecabc1720e42) |
| The three confirm; the third confirmation computes K over the three dealers and opens the proof of possession | [201a30ae...](https://stellar.expert/explorer/testnet/tx/201a30ae23b4c8896f3d06731d45b3944871bf1a2aa9ac5c1307c2d74c871797), [54de6725...](https://stellar.expert/explorer/testnet/tx/54de67259b858ada0146af8fca3518bb41a56054f6c1c26047186e24d11c5e91), [b0237328...](https://stellar.expert/explorer/testnet/tx/b0237328d175631fe9d84c300a3b9a11b238ea87fe6ae4bf22683eb2d8d27cf9) |
| Guardians 3 and 2 prove possession of K; the second partial puts it in the registry | [2f91225a...](https://stellar.expert/explorer/testnet/tx/2f91225a017f0c9410b96502ad77bd3b2bdec90e3032063dd10cfea71dbf5cc3) |

The script then checked that the revealed share is f_3(1) and that
`share·H == A_30 + A_31` off chain, that K is the sum of the three round 1
commitments, that the registry holds K and the proof of possession recomputes
off chain, and that each guardian's stored share times H is its K_i. The
revealed share is public on chain by design. Writing this run brought up a gap
in the guardian command, closed in the same change: a dealer that had already
confirmed did not answer a complaint filed after its confirmation, and would
have been disqualified a day later; it now answers whenever a complaint
against it is open (`packages/guardian/test/complaint.test.ts`). The same
run was repeated on `warrant-dec18` on Dec 20 (section 16) and on the current
build (section 17).

## 13. Dec 16 and 17: the two one-day deadlines of the DKG

Two windows of the contract last a day and are constants: `DKG_STEP_WINDOW`
for `dkg_timeout` and `DKG_ANSWER_WINDOW` for `resolve_complaint`, 86,400 s
each. They need no other build, only the day. `npm run dkg-failures -- setup`
set up two instances on Dec 16, on one fresh #983 registry (auditor ids 0 and
1), each guardian a separate process with its own `WARRANT_HOME`; the
hashes, the state of each DKG and the second at which each window closes are
in
[contracts/warrant/evidence/testnet-dkg-deadlines-setup.json](../contracts/warrant/evidence/testnet-dkg-deadlines-setup.json),
which `npm run dkg-failures -- finish` reads. The guardians' keys waited outside
the repository for the day, and the finish deleted them.

| What | Evidence |
|---|---|
| Instance T, `CBHKM7L4MVU7PMNPVSKV24IEI4YE7SUHVD7NH2UJN3RWPLHRAXRJFJN6`: guardian 3's process posts round 1 and is killed for good; guardians 1 and 2 post both rounds and wait. The contract accepts `dkg_timeout(1)` once the ledger time is past 2026-12-17 20:26:54 UTC | deploy [fa00b47f...](https://stellar.expert/explorer/testnet/tx/fa00b47fb3c83a36d3681afedcd2db6b508903c2f3afff466f37fc798f97961e); guardian 3's round 1 [036806f1...](https://stellar.expert/explorer/testnet/tx/036806f1e24694d389c8e00de5f80a3813ed8b7640f0b902b31053ce87a0a0ed); the last round 2 [bf5c8f88...](https://stellar.expert/explorer/testnet/tx/bf5c8f888877f2e55f596fe1f1119b3884b9f56937bb760a10fe384d557068c2) |
| Instance R, `CCU75XJQVRRO2PZWGAQ25JQO5TFIOIR7HXMGBF264EO2N5M77X3BVALZ`: as in section 12, guardian 3's round 2 seals a wrong share to guardian 1 and guardian 1's command complains, but guardian 3 never answers. The contract accepts `resolve_complaint(1, 1, 3)` once the ledger time is past 2026-12-17 20:30:59 UTC | deploy [ac03fccc...](https://stellar.expert/explorer/testnet/tx/ac03fccc4dbf4b125db515f2aec0819e569703e9fc05ea467ccf768e2d898614); wrong share [6403a1d4...](https://stellar.expert/explorer/testnet/tx/6403a1d4f477c75353e9370e84a2028f036f62477a2f980d89be40d68d030764); complaint [a63b81ae...](https://stellar.expert/explorer/testnet/tx/a63b81ae1b3d341756aa355db340b93d26d43d0a0a5a03d9d3c263f8417497fa) |

`npm run dkg-failures -- finish` ran on Dec 17 at 20:35 UTC, a few minutes
after both windows closed (before 20:31:00 UTC it says when and sends
nothing). The hashes, both group keys and the checks are in
[contracts/warrant/evidence/testnet-dkg-deadlines.json](../contracts/warrant/evidence/testnet-dkg-deadlines.json),
with its log next to it:

| What | Evidence |
|---|---|
| Instance T: guardian 3 posted round 1 and went silent. A day after the last step (`DKG_STEP_WINDOW`, 86,400 s, a constant of the contract), guardian 1's `npm run guardian -- next` calls `dkg_timeout`: the contract disqualifies guardian 3, and guardians 1 and 2 make the key over their two dealings and prove possession of it to the registry; guardian 3, back, gets its share of K from the boxes of dealers 1 and 2 | [f8d6bdf2...](https://stellar.expert/explorer/testnet/tx/f8d6bdf2a52117764b92b41f85ddb30ca985e99e3c4856494b2fb0ca26d83e79), 495 s after the window closed; key and proof in the registry [b19a0ee5...](https://stellar.expert/explorer/testnet/tx/b19a0ee569065e6f39b8a41197bc9ab4cc15fac64eb4cf639470134d1a9dd807) |
| Instance R: guardian 1 complained against guardian 3, which never answered. A day after the complaint (`DKG_ANSWER_WINDOW`, 86,400 s), guardian 1's `npm run guardian -- next` calls `resolve_complaint`: the contract decides `DealerFault`, disqualifies guardian 3, and guardians 1 and 2 make the key; guardian 3, back, gets its share of K from the boxes of dealers 1 and 2 | [68243afa...](https://stellar.expert/explorer/testnet/tx/68243afa23c87ec99cefcf7a1fd9fa2ea38a5fdec2c0d558199398d9b6c5c8a7), 295 s after the window closed; key and proof in the registry [5c4ea20c...](https://stellar.expert/explorer/testnet/tx/5c4ea20c6ce1962fe2a3f189e3605881b237e12e17647a7bf9725f66cd7b48fa) |

In both instances the key in the registry equals `K` over dealers 1 and 2, the
proof of possession also checks off chain, and every guardian's share matches
its `K_i`, guardian 3's included. The same steps run offline against the
in-memory contract in `packages/guardian/test/dkg-deadlines.test.ts`.

Both deadlines ran again on the current build, `warrant-dec20`: set up on Dec
20 (section 17; instances T
`CDZVGVVC4FDV5UMDJYEV6I6DZNV2DF7AKRERYXA7AW6Q25RRNLMNNBKU` and R
`CDCL4I34BJ4AG3ZLMRTJS4LT2WW3IOIGSFKOWHEVKBF33GQMVFBBP2TP`, in
[testnet-dkg-deadlines-setup-dec20.json](../contracts/warrant/evidence/testnet-dkg-deadlines-setup-dec20.json),
which the finish names by its name before the copy,
`testnet-dkg-deadlines-setup.json`), their windows closed on Dec 21 at
16:25:46 and 16:30:01 UTC, and `npm run dkg-failures -- finish` ran on Dec 22
at 01:15 UTC, on commit `cf07f5d`. The hashes, both group keys and the checks
are in
[testnet-dkg-deadlines-dec20.json](../contracts/warrant/evidence/testnet-dkg-deadlines-dec20.json),
with its log next to it:

| What | Evidence |
|---|---|
| Instance T: guardian 3 went silent in round 2. A day after the last step, guardian 1's `npm run guardian -- next` calls `dkg_timeout`: the contract disqualifies guardian 3, and guardians 1 and 2 make the key over their two dealings and prove possession of it to the registry; guardian 3, back, gets its share of K from the boxes of dealers 1 and 2 | [4615fd38...](https://stellar.expert/explorer/testnet/tx/4615fd38e07c982caea7d67c3bcaeb583e062db4a5533b4e583e99c1de5454fb), 31,811 s after the window closed; key and proof in the registry [eda0c897...](https://stellar.expert/explorer/testnet/tx/eda0c897dcae817216d13245cfd1cd019c8e09293bf2a088cc7f06676824fc7d) |
| Instance R: guardian 1 complained against guardian 3, which never answered. A day after the complaint, guardian 1's `npm run guardian -- next` calls `resolve_complaint`: the contract decides `DealerFault`, disqualifies guardian 3, and guardians 1 and 2 make the key; guardian 3, back, gets its share of K from the boxes of dealers 1 and 2 | [18c75cff...](https://stellar.expert/explorer/testnet/tx/18c75cff56abe254ba30a26bed82559a591c0c615fb87c166a4a6d754b0fa491), 31,616 s after the window closed; key and proof in the registry [5247f2e6...](https://stellar.expert/explorer/testnet/tx/5247f2e6ffd7733531472d370dc135fd97bb6ae6f9318aeaeba28ddc689dc925) |

The same checks hold on both instances: the registry's key equals `K` over
dealers 1 and 2, the proof of possession checks off chain, and every
guardian's share matches its `K_i`.

## 14. Dec 18: guardians replaced, same key

A redistribution of the shares ([PROTOCOL.md](PROTOCOL.md), section 15):
guardian 3 leaves, a guardian 4 joins, and the key, the registry key and every
transfer made before stay as they were. Each new guardian proves on chain
that it holds its new share before the generation starts. It ran on the
local build of the redistribution branch (wasm SHA-256 `36a86125...`, code of
commit `ae406d7e`, after the code review), pinned since as `warrant-reshare`:
rebuilt from that commit, it gives the bytes the instance runs, and
`warrant-dec18` and `warrant-dec20` superseded it. While the run lasted, the
pins file held an entry for it and was put back at the end. Four `WARRANT_HOME` folders, each command
its own process in a pseudoterminal, on contract
`CBDJIMI5VROWOYCUO4O3LXUXC53TD5ADGGWRULPT7D3FCAHZWI2UZVP7` (bound mode, a
fresh #983 registry), 5 min 33 s in all, on Dec 18, 2026 (UTC). Every hash,
check and phrase is in
[contracts/warrant/evidence/testnet-reshare.json](../contracts/warrant/evidence/testnet-reshare.json),
and every line of output in
[testnet-reshare.log](../contracts/warrant/evidence/testnet-reshare.log).
The script is
[packages/guardian/test/e2e/reshare.ts](../packages/guardian/test/e2e/reshare.ts),
run again with `node --import tsx packages/guardian/test/e2e/reshare.ts` from
the repository root after `stellar contract build` in `contracts/warrant`
(`WARRANT_WRITE_EVIDENCE=1` writes the evidence; it deletes its test keys at
the end). The earlier runs (Dec 17, before the proof of possession of the new share,
and Dec 18 before the code review) are replaced by this one (their files are
in the git history).

| What | Evidence |
|---|---|
| Three guardians make the key with the commands of the guides and prove possession of it to the registry; a confidential transfer of 6.6 XLM goes under the key | proof of possession [1ff03acc...](https://stellar.expert/explorer/testnet/tx/1ff03acc5096c166b9aa61797f0434439c42112f7cb154612283f0f59acf8288), transfer [a6a8eaca...](https://stellar.expert/explorer/testnet/tx/a6a8eaca9983a4babec72ff12bdef0193cfabac81a0e2e8d6c83ad4d46b647d5) |
| Guardian 1 proposes replacing guardian 3 by guardian 4 (`npm run guardian -- reshare --cards ... --cards ... --cards ...`); the operator writes the new guardians into the instance file (`npm run operator -- update-guardians`); guardian 4's `status` shows guardian 3 `LEAVES` and guardian 4 `JOINS` | [7631df8e...](https://stellar.expert/explorer/testnet/tx/7631df8eeb28f09033750e19ed0e4f43606311b4ee8dc5a0363a715d3d3a4092) |
| Guardian 2's plain `npm run guardian`, in Portuguese, asks "Aprovar a troca dos guardiões? (s/n)", answered `s`: its approval, then its dealing (the contract checks that its `b0` is its `K_2`) | approval [a83cff77...](https://stellar.expert/explorer/testnet/tx/a83cff77970ef97a61b85ef44b69073289ea7350ad9fc3597d3b8701a004963b), dealing [13483ee3...](https://stellar.expert/explorer/testnet/tx/13483ee35beb4ceb387316835835068a2483ab06338b64d945d5372f0919f16b) |
| Guardian 1's `next` deals; guardians 1, 2 and 4 check their subshares and confirm over dealers 1 and 2, each with a proof of possession of its new share that the contract checks against the `K'_i` it computed: the first confirmation fixes the dealers and computes `K'_i = K + i·B1` (132.1M instructions), the second 129.7M, and the third starts generation 2 (134.0M); each command says "guardians replaced, same key" ("guardiões trocados, mesma chave") | dealing [09950d1a...](https://stellar.expert/explorer/testnet/tx/09950d1a8c8ef0c839e4aa5d0564d846b589d4e14271b9652d24f1b716d8cdf9), confirmations [af7c257f...](https://stellar.expert/explorer/testnet/tx/af7c257f4685ccad62a6ccc3f368cbc8ee6eeed42d492463cb1cee9e55a8d8b2), [286f81dd...](https://stellar.expert/explorer/testnet/tx/286f81dd4228953e9c87ac3a9d400648710b788e004e2e02be93d98a6a37b449), [f5a7bae9...](https://stellar.expert/explorer/testnet/tx/f5a7bae966cf358575585964a5d55e66e4f8e5410e460b5202ef07357ec1363c) |
| `group_key()` keeps `K` and the registry's key for auditor id 0 is unchanged; every `K_i` changed; the new guardians are 1, 2 and 4 and guardian 3 has `departed_at`; guardian 3's next run tells it it left, erases its share and says there is nothing more for it to do, since no trail of its generation is left to publish (exit 3); the new shares of guardians 1 and 4, put together in the test only, give the same `k` | no transaction |
| A warrant on the transfer from before, bound to generation 2, approved and delivered by guardians 1 and 4 (indices 1 and 3 of generation 2); the authority opens the transfer (6.6 XLM, `C_transfer` check OK), exactly as the SDK's `auditTransfer` does with the whole key | deliveries [9f57fc5c...](https://stellar.expert/explorer/testnet/tx/9f57fc5cec20d266c0d6241cc73789238a8a68e2d2fc4105f41a552297905fb4), [e321c588...](https://stellar.expert/explorer/testnet/tx/e321c588f88e7526c18a037a811a9c0f4943535db8bc15cd237d8bf014fc45e6) |
| `npm run verify` checks that dealers 1 and 2 dealt `b0 = K_j` of generation 1, recomputes `K'_1`, `K'_2` and `K'_3` from the dealings, and reports "guardians replaced, same key" with 0 failed | no transaction |

40 checks and 11 phrases, all as expected; 24 processes, the one that exited
with an error being guardian 3's last run (exit 3, as designed); no output
held any of the 23 secrets checked (Stellar keys, X25519 and Grumpkin
secrets, the old and new shares, and `k`). The third confirmation paid
1.86 XLM, almost all of it the rent of the new generation's record, kept for
the trail's lifetime; the proposal and each dealing about 1.2 XLM, the rent
of records also kept with the trail. The redistribution ran again on
`warrant-dec18` on Dec 20 (section 16) and on the current build, whose second
approval names the cards (`cards_hash`) (section 17).

## 15. Dec 18: the key ceremony of the reference instance

The first reference instance, named in [reference/testnet.json](../reference/testnet.json)
until Dec 20, is contract `CAX5XZXMSXRMJ4DKCVSDPFUQ246WFS2UZKYGKOWTOBGVAYSZGMUHMX7Y`, the pinned
build `warrant-rfc9591` in `V080` mode, on auditor id 18 of the registry of the
gate runs (section 1), `CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU`.
Its guardians are three people, each running the commands of the guides on
their own computer with their own testnet account: guardian 1, otavioturatti,
the author (on Windows, its secrets in the DPAPI vault); guardian 2, kristen;
guardian 3, Arthur. The ceremony ran on Dec 18, 2026, from 22:11 to 22:24 UTC,
in epoch 1, with no complaint. After the key was made we read the instance back
from the testnet, read-only, into
[contracts/warrant/evidence/testnet-reference-ceremony.json](../contracts/warrant/evidence/testnet-reference-ceremony.json),
the snapshot that `npm run verify` reads plus the two transactions it does not
read (the grant and the key), with the output of both checks in
[testnet-reference-ceremony.log](../contracts/warrant/evidence/testnet-reference-ceremony.log).

| What | Evidence |
|---|---|
| The operator, also the admin of this registry, deploys the instance with the three guardians' cards and grants it the registry's `manager` role, the only signature the registry needs | deploy [8b59664d...](https://stellar.expert/explorer/testnet/tx/8b59664d841e8fa3fc8defcd597a465e4f55165da8c6ca9f04151470c85d0b25), grant [1d3021c1...](https://stellar.expert/explorer/testnet/tx/1d3021c19c00594ea0141f47425c32d95fb4f446225c0d95823f11299394fdd0) |
| Round 1: each guardian's command posts its commitments with a proof of knowledge, which the contract checks (131M to 136M instructions); guardian 3 first, at 22:11 UTC, then guardian 2 and guardian 1 | guardian 1 [ebfe968b...](https://stellar.expert/explorer/testnet/tx/ebfe968bbb2a4c4f6e3a9faf93defaa48b1efe4a1a31a94da87acbfa7959a441), guardian 2 [f4a367f9...](https://stellar.expert/explorer/testnet/tx/f4a367f91724cda66223e0abc0d0ae4a2fcceab56e290aca62c06a09078f441a), guardian 3 [7431da08...](https://stellar.expert/explorer/testnet/tx/7431da0867b7d4762b6a21263c882686555e228221659497dda55fb274110b65) |
| Round 2: each guardian seals a share to each of the other two | guardian 1 [2d8c753a...](https://stellar.expert/explorer/testnet/tx/2d8c753ae8f82c2310fc8bb8389ae8b50367f71702bbf6dd35d0da1211992898), guardian 2 [45c7fea0...](https://stellar.expert/explorer/testnet/tx/45c7fea043d83670ab6975362bcff2ec27138c5f5990f6d678ddec262cb1f4a5), guardian 3 [c395850f...](https://stellar.expert/explorer/testnet/tx/c395850f1bc56f7831eec1b0fa10f19e9f022ad926b0c026faedada618fc3f24) |
| Each guardian opens its two shares, checks them against the dealers' commitments and confirms, in the order 2, 3, 1. The third confirmation computes `K` over the three dealers and writes it into the registry for auditor id 18 with `rotate_key` (`key_set`, `rotated: true`: the id had a key before) | guardian 2 [5ba55738...](https://stellar.expert/explorer/testnet/tx/5ba55738106f54c89ba2ef6cb6f6fc8bd0c9a42458c6922b17ff8812d45bdb70), guardian 3 [5307d1df...](https://stellar.expert/explorer/testnet/tx/5307d1df11f297ea67ffdb31fe65464f126cc04657f07d3394dad4d34d1060cd), guardian 1, the key [fc629415...](https://stellar.expert/explorer/testnet/tx/fc629415ed25fb0b09d600a971bc71ec970e6e450dfac68cebf3368f0cef8890) |
| `npm run verify -- --reference` and, with no network, `npm run verify -- --snapshot` on the record: 11 facts, 11 ok, 0 warnings, 0 failed. The group key `1405da53...6df94dbc` is `A_10 + A_20 + A_30`, each `K_i` is recomputed from the commitments, and the registry's key for id 18 equals `K` | no transaction |

The third confirmation paid 0.98 XLM, the other steps 0.014 to 0.12 XLM each.
The build `warrant-rfc9591` predates the refusal of a key that revealed
shares would leave to one guardian ([PROTOCOL.md](PROTOCOL.md), section 3).
With no complaint no share was revealed, so that case cannot arise here.
The pins of Dec 20 mark `warrant-rfc9591` as superseded, so, while
reference/testnet.json named this instance, `npm run verify -- --reference`
gave a warning that names what the build lacks, and checked the instance's
token, which it did not read on Dec 18: 12 facts, 11 ok, 1 warning, 0 failed.
On the record of Dec 18, which holds no reading of the token,
`npm run verify -- --snapshot` checks 11 facts (10 ok, the same warning) and
says that the token is not checked. The same three guardians then made a key
on the current build (section 18).

## 16. Dec 20: a rehearsal on `warrant-dec18`

On Dec 20, 2026, from 02:27 to 03:19 UTC, the runs of sections 5, 6, 12, 13
and 14 ran again on the build pinned as `warrant-dec18`, with the fixes of the
audit of Dec 18. The verification of Dec 20 found more to fix the same day,
in the contract and in the clients, and `warrant-dec20` superseded the build
(section 17); these runs stay as the record of `warrant-dec18`. The guardians
were accounts on one machine, each command its own process.

| What | Evidence |
|---|---|
| Three guardian processes make the key and prove possession of it to the registry of the #983 fix, on contract `CDQMVWYQCDACMVXZO2RMDCGYVEZAJCLQA5L7ASRFA22AWN2KW2JNU7YW`; the key is in the registry 79 s after the start | the response that completes the proof [e49f7b6d...](https://stellar.expert/explorer/testnet/tx/e49f7b6de50911956a28eeeba0582f01cff0b666b3b74df2c625ab9265340825); [testnet-pop-guardians-dec18.json](../contracts/warrant/evidence/testnet-pop-guardians-dec18.json) |
| The live `npm run demo -- --full` on contract `CBXHHPQKYB63DKMTTORBULL4TCRIYJPGMGG7UOK6RBN23UGNPR4R3HZH`, the story of section 5: `challenge_item` checks a published proof with 253.7M instructions, and `npm run verify` counts 31 facts, 29 ok and the 2 expected warnings | every line it printed: [testnet-demo-live-dec18.json](../contracts/warrant/evidence/testnet-demo-live-dec18.json) |
| Guardian 3 replaced by guardian 4, same key, on contract `CCWK5AW5DHHPDXH2F34D5V4GA7IWIOJX2OPYSTAVTZBG6JTSBV4EVXTK`; guardians 1 and 4 deliver a warrant on the transfer from before | third confirmation [40741945...](https://stellar.expert/explorer/testnet/tx/407419452ce9553a953b7387e509222590ae03e0c2afb030fb7622914afa8939), deliveries [33d28bad...](https://stellar.expert/explorer/testnet/tx/33d28bada072f2060103e33c02688b0e48f7aebe15772c051945c91d7dbdc697), [41ffb1f7...](https://stellar.expert/explorer/testnet/tx/41ffb1f789f7eb2297612fd0b2d7d583f36476d6458438750dd654d8d2b9f788); [testnet-reshare-dec18.json](../contracts/warrant/evidence/testnet-reshare-dec18.json) |
| A DKG complaint on contract `CBCOLN72LMN356VRRTLCJ6GOTVJKFYEJWU4UXC7GURJT76TENNXRDGCW`: guardian 3 seals a wrong share to guardian 1, guardian 1 complains, guardian 3 reveals the share (119.8M instructions); it matches, no guardian can compute `k` alone from the revealed share, and the key is made | complaint [992772bc...](https://stellar.expert/explorer/testnet/tx/992772bcf9babb5c7b6542781fe9738657fb6a85c8ba557e0d002f70ea2a3cc9), answer [98d8e74d...](https://stellar.expert/explorer/testnet/tx/98d8e74d3c4108cd87a11c18514e6b04e4604acb666d3815f1048dc8d53ed45c); [testnet-dkg-complaint-dec18.json](../contracts/warrant/evidence/testnet-dkg-complaint-dec18.json) |
| The two one-day deadlines set up: on instance T (`CBWYT4Q5KBRLVVYYIQKRBMKGXMIG4CTKAM6OQSG3GXPWMNLKOEKRKMV4`) guardian 3 stays silent in round 2, on instance R (`CDXGF776ZPWNQEXSA2WJSO5DCGFZSAI6C7QVTDWT2NBVMHWWVKA6UOOH`) guardian 1's complaint against guardian 3 stays unanswered; `npm run dkg-failures -- finish` can call `dkg_timeout` and `resolve_complaint` from 2026-12-21T03:02:07Z | the complaint on R [5d310b0f...](https://stellar.expert/explorer/testnet/tx/5d310b0f0bf650350a7299dfdff9095840159a3ef17fc99aa03bdb0d0ec955cf); [testnet-dkg-deadlines-setup-dec18.json](../contracts/warrant/evidence/testnet-dkg-deadlines-setup-dec18.json) |

Every line of output of the guardian runs is in the `.log` file next to each
`.json`.

## 17. Dec 20: the current build, `warrant-dec20`

On Dec 20, 2026, the runs of sections 5, 6, 12, 13 and 14 ran three times on
the build pinned as `warrant-dec20`, the current one, with the same wasm each
time, as the guardian command changed during the day with the fixes of the
verification of Dec 20 ([INTERNAL_REVIEW.md](INTERNAL_REVIEW.md), "Later
passes"). The guardians were accounts on one machine, each command its own
process. The last runs, from 16:06 to 16:31 UTC, ran on commit
`e4424f7`; the commits after it in this version (`e1caa29`, `241f78b`) change
only what the command does with a dealer round it cannot verify, and its
messages, a path these runs do not take:

| What | Evidence |
|---|---|
| Three guardian processes make the key and prove possession of it to the registry of the #983 fix, on contract `CBKEBEFBST7EUXEHB7LH2KEBD562YTZMGDB6NYI2EAGVFNX5LWNZ2NBQ`; the key is in the registry 80 s after the start | the response that completes the proof [645c1ade...](https://stellar.expert/explorer/testnet/tx/645c1ade0597d8f85553d3d4b555082df5ddd8502b366094617dabb56ee06d9d); [testnet-pop-guardians-dec20.json](../contracts/warrant/evidence/testnet-pop-guardians-dec20.json) |
| The live `npm run demo -- --full` on contract `CAN5N2NQ2PRRLRYGJHPOQ3RXD4P2FMJVHSRKZFS52NRCCHTXV7RURGKF`, the story of section 5, recorded in [fixtures/demo](../fixtures/demo/README.md): `challenge_item` checks a published proof with 250.6M instructions, `npm run verify` counts 32 facts, 30 ok and the 2 expected warnings, and the court's evidence package is accepted | every line it printed: [run.json](../fixtures/demo/run.json); the fee of each transaction: [COSTS.md](COSTS.md) |
| Guardian 3 replaced by guardian 4, same key, on contract `CAZGCHWEPMA6OCZCUJSAEUNOMCYKCBVIUIBOWWRSFFVPTY3YWYDCKCEI`; guardians 1 and 4 deliver a warrant on the transfer from before, and the authority opens it (6.6 XLM); 40 of 40 checks pass | third confirmation [9123f7d7...](https://stellar.expert/explorer/testnet/tx/9123f7d71dd7a613a21b6e39b27d3e4f163892fa2774a75ed78492a6dc72915e), deliveries [69479355...](https://stellar.expert/explorer/testnet/tx/69479355e447ec631febc5a6e9e8e1550ec62efdf7640feb6d2cf85d54f3aae1), [4a08824d...](https://stellar.expert/explorer/testnet/tx/4a08824d91cd4daf06c2c0ec2f039c34378d53bb68e4cd3db94eb4c31c55d234); [testnet-reshare-dec20.json](../contracts/warrant/evidence/testnet-reshare-dec20.json) |
| A DKG complaint on contract `CC4Z5TPJCELRBRNVXBUAVAFORL2EPVYGRFVQQKACGZBAHG2G4UJAFV3X`: guardian 3 seals a wrong share to guardian 1, guardian 1 complains, guardian 3 reveals the share (117.7M instructions); it matches, no guardian can compute `k` alone from the revealed share, and the key is made | complaint [1f7b2351...](https://stellar.expert/explorer/testnet/tx/1f7b2351e72c65288c161de5b5f55483fb50fecfdd33f857c739e08dd79a1f75), answer [b27b1728...](https://stellar.expert/explorer/testnet/tx/b27b1728d99ab10beee808bcdb7fbcce2420307aebcebe66522d4726f89ed420); [testnet-dkg-complaint-dec20.json](../contracts/warrant/evidence/testnet-dkg-complaint-dec20.json) |
| The two one-day deadlines set up: on instance T (`CDZVGVVC4FDV5UMDJYEV6I6DZNV2DF7AKRERYXA7AW6Q25RRNLMNNBKU`) guardian 3 stays silent in round 2, on instance R (`CDCL4I34BJ4AG3ZLMRTJS4LT2WW3IOIGSFKOWHEVKBF33GQMVFBBP2TP`) guardian 1's complaint against guardian 3 stays unanswered; `npm run dkg-failures -- finish` can call `dkg_timeout` and `resolve_complaint` from 2026-12-21T16:30:02Z; it called both on Dec 22 (section 13) | the complaint on R [09abca3e...](https://stellar.expert/explorer/testnet/tx/09abca3e2740f7e492fb01f1d4687a66553592c40d5e481237e4bbccb9e6797c); [testnet-dkg-deadlines-setup-dec20.json](../contracts/warrant/evidence/testnet-dkg-deadlines-setup-dec20.json) |

The earlier runs on this build keep their files. From 14:30 to 14:55 UTC,
on commit `14967a4`, before a call authorized in an authorization entry
counted as signed (round 3, S2 and S3):
[testnet-pop-guardians-dec20-second.json](../contracts/warrant/evidence/testnet-pop-guardians-dec20-second.json) (`CAKE7VMJXFQOQJYHXGU4ICI7NWP6HHRTBYXSYO2XGW22BTQNZD6EZVK5`), [testnet-demo-live-dec20-second.json](../contracts/warrant/evidence/testnet-demo-live-dec20-second.json) (`CDNW2TJW7ML4FDCEJV5223DEJMJ5CM4J2G4T2JEU2VRFVUS2DA55PPF5`, 32 facts, 30 ok and 2 expected warnings), [testnet-reshare-dec20-second.json](../contracts/warrant/evidence/testnet-reshare-dec20-second.json) (`CDDGXVDYNTC35KTL4EIX2WAN7YO4V3PT7YH74QZRWWNKE2RY6PYHYWVU`), [testnet-dkg-complaint-dec20-second.json](../contracts/warrant/evidence/testnet-dkg-complaint-dec20-second.json) (`CBGXXY7MPUQGP4NRSAMT2FUYLYK6DF6WW44ZJG7W2N553IKEWOGFLC2Z`) and [testnet-dkg-deadlines-setup-dec20-second.json](../contracts/warrant/evidence/testnet-dkg-deadlines-setup-dec20-second.json) (T `CC4RTSSTJIQ2LXXJAB3YBPUPIDFVG2TKT7GRRX3SHPPQR433HVNMRXKQ`, R `CAFQOGPQKTZZAIHSIFAVLP3PVNNZRDN3UUVXEIYNZN2PDPDDXNOQLRN4`).
From 11:14 to 11:45 UTC, before a DKG complaint was answered
only when the accuser signed it, the first of them uploading this build's wasm
([a27fb5bb...](https://stellar.expert/explorer/testnet/tx/a27fb5bbe66fa4159b699e5ab888fb39142419213539fc38fa5b1bab2bc11734)):
[testnet-pop-guardians-dec20-first.json](../contracts/warrant/evidence/testnet-pop-guardians-dec20-first.json) (`CD6CRFCHYCZ7RZQJD5GC3PI454XG372UR3RYSSWCCTAFNTFCXM2JRRBK`), [testnet-demo-live-dec20-first.json](../contracts/warrant/evidence/testnet-demo-live-dec20-first.json) (`CBAB4GGTDGZOZB4IL6H2KJSLMTGANRE63BEZHMPY7SB76IRACVLRRHUU`, 32 facts, 30 ok and 2 expected warnings), [testnet-reshare-dec20-first.json](../contracts/warrant/evidence/testnet-reshare-dec20-first.json) (`CCUFKFGS54WUQPI6SELBASTU75HXRBUU3IM7O3FVRNXV4JO55NQNZ25A`), [testnet-dkg-complaint-dec20-first.json](../contracts/warrant/evidence/testnet-dkg-complaint-dec20-first.json) (`CAEXZCEK3N6LSLR4NU3VPFDXWDEYD5MAL553S2CDB7HTSVLRQWSGHLMU`) and [testnet-dkg-deadlines-setup-dec20-first.json](../contracts/warrant/evidence/testnet-dkg-deadlines-setup-dec20-first.json) (T `CDSJNC4N2YXKYRY7CKSC5J472XKIXQ4B6SW4R2HJ3SK2U2GW6YMRJ55Q`, R `CBQHVVA62UN5WP4BGQVYJ3RCEMDJGF6E2WOXPBP7IEFCSMHCS6SHKVEE`).

On this build's wasm, the largest bundle a publication accepts emits 16,044
of the 16,384 bytes of events a transaction may carry
([INTERFACE.md](../contracts/warrant/INTERFACE.md), section 10). Every line
of output of the guardian runs is in the `.log` file next to each `.json`.

## 18. Dec 22: the key ceremony of the reference instance on `warrant-dec20`

The three guardians of section 15 made a key again on an instance of the
current build, which [reference/testnet.json](../reference/testnet.json) names
since: contract `CAFPJRJYGR6D45QQ7LWYAJKHOA5NOY5OBACZ3GLJEDBH45A2DM6LLKIX`,
the pinned build `warrant-dec20` in `V080` mode, on auditor id 21 of the
registry of the gate runs (section 1),
`CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU`. Each guardian ran
the commands of the guides on their own computer with their own testnet
account: guardian 1, otavioturatti, the author; guardian 2, kristen; guardian
3, Arthur. The ceremony ran on Dec 22, 2026, from 01:31 to 12:55 UTC, in epoch
1, with no complaint. After the key was made we read the instance back from
the testnet, read-only, into
[contracts/warrant/evidence/testnet-reference-ceremony-dec22.json](../contracts/warrant/evidence/testnet-reference-ceremony-dec22.json),
the snapshot that `npm run verify` reads plus the transactions it does not
read, with the output of both checks in
[testnet-reference-ceremony-dec22.log](../contracts/warrant/evidence/testnet-reference-ceremony-dec22.log).

| What | Evidence |
|---|---|
| The operator deploys the instance with the three guardians' cards and grants it the registry's `manager` role, the only signature the registry needs | deploy [362808fd...](https://stellar.expert/explorer/testnet/tx/362808fdb6fa151abdfe47f898a429356ead0c03055b2d233085b6729f1a3610), grant [8908283b...](https://stellar.expert/explorer/testnet/tx/8908283bfe327a2dd01f36610c8d7405ac60568d0755f8213a428de5691dcae3) |
| Round 1: each guardian's command posts its commitments with a proof of knowledge, which the contract checks (125.8M to 136.1M instructions); guardian 1 first, at 01:31 UTC, then guardian 2 and guardian 3 | guardian 1 [a3fa7b8a...](https://stellar.expert/explorer/testnet/tx/a3fa7b8aff73448e7402c7b12332d079755f4d52fbdd451a8d10af3480b111e9), guardian 2 [ae6d26af...](https://stellar.expert/explorer/testnet/tx/ae6d26af4e1cca32efbc953f31094b3d9d7b133634ec397e6a2e07b26eb61551), guardian 3 [3bace189...](https://stellar.expert/explorer/testnet/tx/3bace189e1a34dea4a962c8776fa266f16d3bf55dd76496bbf159183ec29d4df) |
| Round 2: each guardian seals a share to each of the other two | guardian 1 [1a5e5fa1...](https://stellar.expert/explorer/testnet/tx/1a5e5fa13782f1cb617c424f031a13400e6fd3774528295149695d0dbd3663a5), guardian 2 [0d969a7e...](https://stellar.expert/explorer/testnet/tx/0d969a7ed77a4b7ec797e01f22139e5b2b48d5f7737de17d35dae68c99a9ff41), guardian 3 [a6bdf775...](https://stellar.expert/explorer/testnet/tx/a6bdf7757e19e11438a7fcebc9d839cb8076da4bea792e3147fb6a59f74c8d5f) |
| Each guardian opens its two shares, checks them against the dealers' commitments and confirms, in the order 2, 1, 3. The third confirmation computes `K` over the three dealers and writes it into the registry for auditor id 21 with `register_key` (`key_set`, `rotated: false`: the id was new) | guardian 2 [3e29fad6...](https://stellar.expert/explorer/testnet/tx/3e29fad6332c241ab6f630e175ee7e86047c7bf4ab148375ed7808e9143a163f), guardian 1 [c77433fb...](https://stellar.expert/explorer/testnet/tx/c77433fbbf5d10f4ccc38dbeb669c12516a45b997b631b70b14c539aaa71958a), guardian 3, the key [7031d319...](https://stellar.expert/explorer/testnet/tx/7031d3198cb586676cc36e4bf53b6baf53069c75b52c11d38a87b50b7d4001f9) |
| `npm run verify -- --reference` and, with no network, `npm run verify -- --snapshot` on the record: 12 facts, 12 ok, 0 warnings, 0 failed. The group key `1fa2029d...7d229362` is `A_10 + A_20 + A_30`, each `K_i` is recomputed from the commitments, and the registry's key for id 21 equals `K` | no transaction |

Those 12 facts are the key ceremony's. Since the warrant of section 19,
`npm run verify -- --reference` checks 27 facts on this instance, all ok
(Dec 23, 2026).

The first five ceremony steps paid 0.17 to 22 XLM each and the first two
confirmations 2.93 XLM each. The third confirmation, which made the key and
wrote it into the registry, charged 707.2455292 XLM of test lumens. Its
simulation asked a resource fee of about 748 XLM, more than the 32-bit fee
field of a Stellar transaction can hold (4,294,967,295 stroops, about 429.5
XLM), so guardian 3's command first stopped with `XDR Write Error: invalid u32
value` before sending anything. Commit `8dd4613` changes
`packages/chain/src/tx.ts`: a call whose resource fee passes that field is
sent as a fee bump signed by the same account, whose fee field is 64 bits
(tests in `packages/chain/test/tx.test.ts`). With it, guardian 3's
confirmation went through as the fee bump
[7031d319...](https://stellar.expert/explorer/testnet/tx/7031d3198cb586676cc36e4bf53b6baf53069c75b52c11d38a87b50b7d4001f9),
on Dec 22, 2026 at 12:55:27 UTC.

Most of such a fee is rent, and on Dec 22, 2026 the testnet's rent for entries
kept for months was very high: that day, simulating an extension of the 117 KB
`warrant-dec20` wasm from 60 to 120 days asked about 98,654 XLM, and extending
the reference instance's entry to 180 days about 360 XLM, so a write kept for
months could cost hundreds of XLM of test lumens. On Dec 23 the same kind of
extension simulated far lower, the wasm to 90 days at 37.9 XLM, because
testnet rent moves with the network's state. These are testnet rates, not
mainnet prices ([COSTS.md](COSTS.md)).

This build refuses a key that revealed shares would leave to one guardian
([PROTOCOL.md](PROTOCOL.md), section 3), which the instance of section 15
predates; it stays on the testnet with its key in auditor id 18.

## 19. Dec 23: the first warrant on the reference instance

The first warrant on the reference instance of section 18 (contract
`CAFPJRJYGR6D45QQ7LWYAJKHOA5NOY5OBACZ3GLJEDBH45A2DM6LLKIX`), over a real confidential transfer under auditor id 21,
the guardians' key. Two throwaway accounts made for it (Friendbot) registered
on the instance's token `CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO` under auditor id 21, and one
sent the other 42.5 XLM confidentially: transaction [8e2ba4f0...](https://stellar.expert/explorer/testnet/tx/8e2ba4f0b6d1970fd6fdb8ad91fe568a89891cbc9053880484712fde88a63bca), event 0,
its amount encrypted to the group key and visible on chain only as
ciphertexts. The authority is a fiction made for the test, "Example Court,
testnet fiction" (`GAOIGWODRUGCITOJKLLEMCZ4JHLUPDCGMJ52OGE7EWHY3ZY4W2LZERAQ`); its order, labelled testnet fiction, names that
one transfer. Guardians 1 (otavioturatti) and 3 (Arthur) each reviewed and
approved it with `npm run guardian` on their own computer; guardian 2 did not
take part, as 2 of 3 is enough. The reads after the notice date are in
[contracts/warrant/evidence/testnet-reference-warrant-dec23.json](../contracts/warrant/evidence/testnet-reference-warrant-dec23.json), the
authority's evidence package (amount, `r_transfer` and the deliveries it
combined, no balance, no secret key) in
[testnet-reference-warrant-dec23-evidence.json](../contracts/warrant/evidence/testnet-reference-warrant-dec23-evidence.json), and the output of the checks in
[testnet-reference-warrant-dec23.log](../contracts/warrant/evidence/testnet-reference-warrant-dec23.log).

| What | Evidence |
|---|---|
| The authority registers with a proof of possession of its key, checked on chain, and opens warrant 1 over the one transfer: the scope is sealed under its hash, and the order text is sealed to each guardian under a salted commitment (`legal_basis_hash` `7cff7019...`) | register [97d0a6d7...](https://stellar.expert/explorer/testnet/tx/97d0a6d784a69bcf33a2d6af314afb7d7033a79d08186991d7020d0b6000aa32); open [a93c8e7d...](https://stellar.expert/explorer/testnet/tx/a93c8e7d51bea6cdfddc689dc192592042258b03f3c4ea9979af8df032303c51) |
| Guardian 1's review opens the order and the scope with its own key and checks them; its approval first endorses the pending authority, then votes | endorse [883e4d8a...](https://stellar.expert/explorer/testnet/tx/883e4d8a43c2e30808c2b2f2a6dab44423580d1e7f7e2eb62f7c79d61092c8b7), vote [e9661a91...](https://stellar.expert/explorer/testnet/tx/e9661a915d70dc8ca2b67b5c931243d29b4dcb2daacf3eef714ab995d7211c02) |
| Guardian 3 does the same; its endorsement is the second, which makes the authority `Active`, and its vote approves the warrant (2 of 3) | endorse [e1cc6176...](https://stellar.expert/explorer/testnet/tx/e1cc6176e3e80da663232d5cbc13953f17fd575d6a8eea46a5238f8981a2e29b), vote and approval [d7130ac5...](https://stellar.expert/explorer/testnet/tx/d7130ac51967db574e97d66b04b963cf361991e413a67717d530653c547114fc) |
| Each guardian delivers its encrypted partial for the event with an 80-byte proof, sealed to the authority and the guardians, and commits to it on chain | guardian 3 [250dc5c9...](https://stellar.expert/explorer/testnet/tx/250dc5c936fe20dc30358335ed3bf70dc1ace7d52b6941141a53d7a0ce4590d8), guardian 1 [c26f1403...](https://stellar.expert/explorer/testnet/tx/c26f1403f201f791c52686333b0e6da0be044264628499ff76325d0f42eec09e) |
| `npm run authority -- result 1` opens both deliveries, both proofs valid, and combines guardians 1 and 3: amount 425,000,000 stroops, the 42.5 XLM sent, and `C_transfer` opens with it | no transaction |
| At the notice date, 03:43:42 UTC (00:43:42 in Brasilia), guardian 1's `npm run guardian -- next`, waiting on its computer, reveals the scope and publishes both delivery bundles, 20 s later; the warrant would have been `LATE` after 03:44:42 UTC. The contract checks each item against the revealed scope: no violation. The authority's `npm run authority -- publish 1 --record`, started at 03:43:51 UTC, found the trail published and published the order text with its salt in [reference/testnet.json](../reference/testnet.json), where it opens the commitment on chain | reveal [f99a7778...](https://stellar.expert/explorer/testnet/tx/f99a7778cbd17709bad496cb05d4b6dfef4a9e5a0c415db76cc6c5a7eab70e33) (guardian 1's `next`, 03:43:52 UTC); bundles [b932f978...](https://stellar.expert/explorer/testnet/tx/b932f978db7cd41a9ce4ebf1f8a129301086c5a0a693a0dfc90e1b7a76d5622d) (guardian 1's `next`, 03:43:57 UTC), [195d4477...](https://stellar.expert/explorer/testnet/tx/195d4477e7626b77d28700f8980ab29811db7cfddd70890c38ac9f8daaad0e0f) (guardian 1's `next`, 03:44:02 UTC) |
| `npm run verify -- --reference --evidence` on the evidence package, and with no network `npm run verify -- --snapshot` on the record with the same package: 35 facts, 35 ok, 0 warnings, 0 failed, state `Published`, 0 violations, evidence `ACCEPTED` (the published scope binds the event to warrant 1, and the opening matches `C_transfer`) | no transaction |

The guardians paid 0.0027 to 0.14 XLM a transaction for the endorsements,
votes and deliveries, and guardian 1 0.12 XLM for the reveal and 0.23 XLM for
each bundle; the authority paid 0.12 XLM to register and 0.24 XLM to open.
The transfer and the accounts' registrations cost less than 0.03 XLM each.

## 20. Dec 23: the demo's window, measured again, and the recorded demo kept alive

A judge who ran `npm run demo` on a loaded Windows 11 computer saw it fail
three times out of three: 65 s to approve and deliver was not enough when
guardian 1's `review` alone took about 40 s, the warrant expired, and a run
started again kept the expired warrant and failed the same way. The demo now
gives the guardians 180 s (240 s with `--full`, and 50 s more before the first
notice date for the extension), a run started again opens a fresh warrant when
the saved one expired without two deliveries, and both demo guardians stop at
the expiry with an error instead of waiting to the end of their `--wait`.
Measured on the Linux VM of section 10 (Node 22.24, 8 cores), on the testnet
with fresh accounts; every line the runs printed is in
[testnet-demo-live-dec23.json](../contracts/warrant/evidence/testnet-demo-live-dec23.json),
[testnet-demo-live-dec23-full.json](../contracts/warrant/evidence/testnet-demo-live-dec23-full.json),
[testnet-demo-resume-dec23-interrupted.log](../contracts/warrant/evidence/testnet-demo-resume-dec23-interrupted.log) and
[testnet-demo-resume-dec23.json](../contracts/warrant/evidence/testnet-demo-resume-dec23.json):

| Run | Time | Contract |
|---|---|---|
| `npm run demo -- --fresh` | 6 min 15 s, of which 2 min 55 s is the countdown to the notice date plus its grace | `CASH4HN5SLKQHUOC55I2XXBTVCA3OULG776QFJOYPMBWYTGTNZ7KV2GN` |
| `npm run demo -- --fresh --full` | 8 min 41 s, of which 4 min 51 s is the countdown to the moved notice date plus its grace; `challenge_item` and the court's evidence package as in section 5 | `CDG4JAGKRSB4LESNBELKM76VVD47C5ZDNFW2SC2UI35TQH572DPPGQCD` |
| A run stopped (its process group killed) right after warrant 1 opened, then `npm run demo` again after its expiry | the second run printed "warrant 1 expired with 0 of 2 deliveries: opening a fresh warrant", opened warrant 2 and finished in 3 min 59 s: 34 facts, 32 ok and the 2 expected warnings, evidence `ACCEPTED` | `CAKZ3JZMXT3BA5SEDQKRSQJZ7NKNG2J5QJZCNY6IOO6OJVZCGKDFBHZE`; warrant 1 [524bcede...](https://stellar.expert/explorer/testnet/tx/524bcede71af46fa9a1ea4daa900255cf674e46838b98da462cf2dffd4573cc6), warrant 2 [1bb058ce...](https://stellar.expert/explorer/testnet/tx/1bb058ced5a06b68b1e8766a93039fee6214c7c89c1f8e80fa9f36280426d1c6) |

The token and the registry of the recorded `npm run demo -- --full` of
section 17 (contract `CAN5N2NQ2PRRLRYGJHPOQ3RXD4P2FMJVHSRKZFS52NRCCHTXV7RURGKF`,
token `CAOPNE72G5FWYVXKYCDZSMLBNDOYOWNA5TOWIJQ2DBIB27LWUOSUH7M4`, registry
`CA4TSNPFLJOIBXFIAQCSV6DHORUUMNKFAQQC2DK6KTPUKQ67PHGILIXX`) had about 4 days
left. One `extend_footprint_ttl` on Dec 23, 2026 at 16:34 UTC extended to
about 90 days the three instances and the 29 other persistent entries of those
contracts that the recorded run's 42 transactions touched and that were still
live: [895c7701...](https://stellar.expert/explorer/testnet/tx/895c7701f4d41d8aba4d0dc4db1cdbf0012f749a55dfd2719bbd27f73471614d),
ledger 6404000, simulated at 1.72 XLM and charged 1.4968 XLM, paid by the
issuer of the default demo above ([testnet-demo-ttl-dec23.json](../contracts/warrant/evidence/testnet-demo-ttl-dec23.json)). Their wasm already had 166 to 169 days.
`npm run doctor` on these contracts then gave "live, about 90 days left" for
each instance.

## 21. Dec 23: a guardian of the reference instance replaced, same key

The first redistribution between different people on different computers. On
the reference instance of sections 18 and 19 (contract
`CAFPJRJYGR6D45QQ7LWYAJKHOA5NOY5OBACZ3GLJEDBH45A2DM6LLKIX`), guardian 1,
otavioturatti (the author of Warrant), left, and Sec.Esp, a person from outside
the project whom the author invited, took the seat. Guardians 2 (kristen) and 3 (Arthur)
stayed. The three ran `npm run guardian` on their own computers; the author's
account sent no transaction. The cards had been published first, in
[reference/cards](../reference/cards), and the proposal on chain carries those same three. The state after
the swap is in
[contracts/warrant/evidence/testnet-reference-swap-dec23.json](../contracts/warrant/evidence/testnet-reference-swap-dec23.json).

| Time (UTC) | What | Transaction |
|---|---|---|
| 22:20:53 | Guardian 2 proposes the three cards (`npm run guardian -- reshare --cards ...`) | [b39e8eec...](https://stellar.expert/explorer/testnet/tx/b39e8eecedf068bff905a06abd791f5d36a285eab339ed7fc1df2651bfdd6a13) |
| 22:25:38 | Guardian 3 approves the cards it was shown, the second approval of three | [d4501dd5...](https://stellar.expert/explorer/testnet/tx/d4501dd5a4880fa6862935ed5c561e8808e2e4f27ba8e40e519a88c049497331) |
| 22:25:43 | Guardian 3 deals its share to the three new guardians | [74dc3602...](https://stellar.expert/explorer/testnet/tx/74dc3602d085eace2c00065295eac563c10d4508aad9ef9085433c38a8c4e33a) |
| 22:27:53 | Guardian 2 deals its share | [43350cbb...](https://stellar.expert/explorer/testnet/tx/43350cbbd85aa5bad8c2e11bdad6412a6f9b03757aa4287c034380c6fd5da3c3) |
| 22:27:58 | Guardian 2 confirms its new share with a proof | [f0c75ed0...](https://stellar.expert/explorer/testnet/tx/f0c75ed0fdd35d681ef1ca6987f1ab60c01023104a65f0f166100c8c97a78ad4) |
| 22:28:08 | Guardian 3 confirms | [1ce30445...](https://stellar.expert/explorer/testnet/tx/1ce30445c9c805490fc5080bbe18d95323dfb47eeafed7c1b08c230b0e406823) |
| 22:28:13 | Guardian 1, Sec.Esp, confirms, which starts generation 2. Its first try, in the same seconds as guardian 3's confirmation, failed on chain ([dbc72105...](https://stellar.expert/explorer/testnet/tx/dbc72105661490d254f3c3744a1ff715e1014b94df2069bdacbd7a008b87e808)); its command sent it again | [7a90aa37...](https://stellar.expert/explorer/testnet/tx/7a90aa3757e737237b8bd6d8512a67aa14dee829658e0b61629e7dbb2d6330c1) |

From the proposal to generation 2: 7 min 20 s. The group key and the key in
the registry are the ones of section 18, and the registry was not called.
`npm run verify -- --reference` then checked 34 facts, all ok: among them, that
each dealer redistributed its own share of generation 1, and that the three new
`K_i` recomputed from the dealings equal the contract's.
`npm run verify -- --snapshot contracts/warrant/evidence/testnet-reference-swap-dec23.json`
gives the same 34 with no network.

The three guardians then proved their seats the same evening: each signed, with
the guardian account (`npm run guardian -- prove <github-user>`, SEP-53), a
text naming a GitHub account, and posted it from that account in
[issue 1](https://github.com/otavioturatti/warrant/issues/1): guardian 1 as
[Tiagueira-fr](https://github.com/otavioturatti/warrant/issues/1#issuecomment-8011567244),
guardian 2 as [pavarinekristen](https://github.com/otavioturatti/warrant/issues/1#issuecomment-8011681913),
guardian 3 as [arthurr-arauj](https://github.com/otavioturatti/warrant/issues/1#issuecomment-8011396983).
`npm run guardian-proofs` checks [reference/guardian-proofs.json](../reference/guardian-proofs.json):
the seat on the instance, the signature and who posted it, 9 checks, all ok.
The author's own proof, posted in the same issue before the swap, names the seat the author
has since left, so it is history and not in that file.

What it does not show: that the author's old share is gone. The contract cannot erase it; the guardian command does, with the
instance file that names the author in `previousGuardians`, and nobody outside
can check that. Kept with another old share of generation 1, it would still
open every transfer under this key ([THREAT_MODEL.md](THREAT_MODEL.md)). The
three guardians were all chosen by the author, and two are the author's friends.

## 22. Dec 23: the new guardian opens a transfer from before it joined

The first warrant under generation 2 on the reference instance. The authority
of section 19 (testnet fiction) asked for the transfer of section 19 again,
[8e2ba4f0...](https://stellar.expert/explorer/testnet/tx/8e2ba4f0b6d1970fd6fdb8ad91fe568a89891cbc9053880484712fde88a63bca), sent
when guardian 1 was still the author. Guardians 1 (Sec.Esp, who joined in section 21)
and 2 (kristen) approved it, each with `npm run guardian` on their own computer; guardian 3 did not
take part. The reads after the notice date are in
[contracts/warrant/evidence/testnet-reference-warrant2-dec23.json](../contracts/warrant/evidence/testnet-reference-warrant2-dec23.json)
and the authority's evidence package in
[testnet-reference-warrant2-dec23-evidence.json](../contracts/warrant/evidence/testnet-reference-warrant2-dec23-evidence.json).

| Time (UTC) | What | Transaction |
|---|---|---|
| 22:54:33 | The authority opens warrant 2 over the one transfer | [123e0124...](https://stellar.expert/explorer/testnet/tx/123e012448048c47b18b85d595fd8f3bb747265e531a97b4265c157d4dd1877f) |
| 23:05:33 | Guardian 1 approves | [5e764e1c...](https://stellar.expert/explorer/testnet/tx/5e764e1c22cadfece2254ab4906464b3064671dd464b2dcaa38840224bd8207e) |
| 23:05:38 | Guardian 2 approves, the second approval | [cd93bcbf...](https://stellar.expert/explorer/testnet/tx/cd93bcbf99cd91f19a890c430f32ba75acd57884b42419b8025c77bb18e225e2) |
| 23:05:43 | Guardian 2 delivers its part | [03453a13...](https://stellar.expert/explorer/testnet/tx/03453a13bbd1e2f76312668ae549cb05bc56d81685ea7b192fe60743f160bbf4) |
| 23:05:53 | Guardian 1 delivers its part | [6bd1df2c...](https://stellar.expert/explorer/testnet/tx/6bd1df2cfc438ae1ecb41b4d2e966edd02370b83f86c8549c339de3b78368b77) |
| 23:59:28 | After the notice date (23:59:23) the authority reveals the scope | [422b5495...](https://stellar.expert/explorer/testnet/tx/422b54950f1e56ef057ae6a4c771c7f23ead53fc2e34e6833607026305a78e7d) |
| 23:59:33 | The authority publishes guardian 2's delivery | [9f07fa9b...](https://stellar.expert/explorer/testnet/tx/9f07fa9b8712c8822f8b6890cff5af57816dbc4457b86b44959b9cb3862dc746) |
| 23:59:38 | Guardian 1's command publishes its own; the authority's transaction for the same delivery, at the same second, failed ([20cfa6bb...](https://stellar.expert/explorer/testnet/tx/20cfa6bbd913d004758773a857e0d525a9f4279c271318ab4b2fbf7bd478d650)) | [a33cfac1...](https://stellar.expert/explorer/testnet/tx/a33cfac1ef0c0da4284c8fbb37be731aeb54173fcb4f4b106381f3f9058418d9) |

`npm run authority -- result 2` combined the parts of guardians 1 and 2, both
proofs valid: 425,000,000 stroops, the 42.5 XLM sent, the amount guardians 1
(then the author) and 3 had opened in section 19, and `C_transfer` opens with it. The trail was not
late and has 0 violations. `npm run verify -- --reference` then checked 49
facts, all ok. It is a test between throwaway accounts, not a real order.
