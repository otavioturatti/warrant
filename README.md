# Warrant

**Lawful access to OpenZeppelin Confidential Tokens on Stellar, one transfer at
a time, from a 2-of-3 key designed never to be assembled.**

The protocol never needs the whole key: each guardian computes its part of an
opening from its own share, and two parts combine into the one point that
opens one transfer. That nobody assembled the key cannot be proven from
outside, and two guardians who collude can always assemble it.

Built for Stellar Hacks: Full Orbit (December 2026). Testnet only. This README
separates what already runs on testnet, with transaction hashes, from what is
still being built; every unfinished part is marked **In construction**.

## The problem, in the sources' own words

OpenZeppelin's Confidential Tokens route compliance through an auditor key.
Every transfer is also encrypted to that key, and the key opens everything.

- **OpenZeppelin's selective-disclosure specification** (`main`, read on
  Dec 15, 2026), [packages/confidential/docs/selective-disclosure/README.md](https://github.com/OpenZeppelin/stellar-contracts/blob/main/packages/confidential/docs/selective-disclosure/README.md):
  "**Granularity.** The auditor key cannot decrypt one transfer without being
  able to decrypt all of them. There is no cryptographic enforcement that the
  auditor disclose only what was asked for."
- **Remura's confidential USDC pilot**,
  the only public mainnet deployment we found of these contracts ([README](https://github.com/Remi-FZC-LLC/stellar-confidential-token),
  commit `a86d10a`, Dec 13, 2026): auditor key 0 is registered, and "Whoever
  holds its secret (Remura) can decrypt transfer amounts and the sender's
  resulting balance, for all past and future transfers made under that key."
  Measured on chain with `getEvents` (ledgers 65,934,585 to 66,012,841): a
  pilot with two confidential transfers so far, both on Dec 11, 2026.
- **SDF's developer meeting of Aug 6, 2026** ([meeting notes](https://developers.stellar.org/meetings/2026/08/06)).
  SDF's meeting notes summarize Alex Voto's view (senior product manager of
  privacy at SDF; the notes are the author's narration, not verbatim quotes)
  that the auditor key "should sit unused inside an MPC or TEE custody setup
  (think Utila or Fireblocks, not a Freighter wallet) and only answer scoped
  requests when a regulator compels one", and that "A single auditor address
  does not mean a single person; put real key management on it." The notes
  list "scoped audit requests, monitoring, and selective-disclosure tooling"
  as "wide-open design space". Warrant answers the first of the three only.
- **OpenZeppelin on the Stellar blog** (Boyan Barakov, Sep 24, 2026,
  [Practical confidential stablecoins](https://stellar.org/blog/developers/practical-confidential-stablecoins-an-issuer-controlled-architecture)):
  scoped visibility "without creating a universal key capable of exposing every
  user's financial activity". The post's own answer is a scoped, dual-auditor
  model in which each channel is still one key.
- **Remi's SCF #44 plan** ([submission](https://communityfund.stellar.org/submissions/recCJsvZpqeNpRztT)),
  deliverable 2.5, acceptance criterion: "Selective disclosure decrypts a chosen
  transfer for an authorized auditor while all other transfers remain hidden."
  The same plan also asks for a compliance dashboard with the auditor's viewing
  key (2.2), which is a standing reader, not a warrant.

The remedy the meeting notes name is market custody, MPC **or TEE**. The MPC
custody APIs we checked (Fireblocks, Utila) document signing, not decryption on
the Grumpkin curve. A TEE could do it, but it puts the whole key behind one
operator and one chip vendor.

## What Warrant does

Warrant splits the auditor key 2-of-3 across guardians with an on-chain DKG.
The Warrant contract checks each guardian's proof of knowledge, computes the
group key and writes it into OpenZeppelin's **unmodified** auditor registry as
its `manager`, so a live deployment adopts it with one role grant. An authority
files a warrant with a sealed scope. After two approvals, each guardian sends
its partial for the transfers in scope, encrypted to the authority, with a
proof anyone can check. Two partials open one transfer, field for field what
the SDK's `auditTransfer` returns: the amount, the sender's balance right after
the transfer with its blinding factor, and the blinding of the transfer
commitment. The amount matches the Pedersen commitment on chain. Transfers
made before adoption stay readable by the old key. At the notice date the
trail is published. To move that date, the authority files a new order and two
guardians approve it on chain. A trail nobody publishes shows on chain as
late, naming the guardians whose deliveries are unpublished. When it opens,
any item a guardian committed in its delivery outside the scope, or under
another event's point, becomes an on-chain violation, and that guardian is
suspended. After that, anyone can have the contract check a published delivery
proof; an invalid one becomes a `BadProof` violation. These violations deter a
guardian from using its official delivery to hand over more than the warrant
names; a guardian that leaks its partial through a side channel instead is
undetectable, as in any t-of-n scheme. The token contract does not change. In
the key ceremony, a guardian whose share does not verify complains on chain
and the accused dealer must reveal the share: a dealer whose revealed share
does not match its commitments, or that does not answer within a day, is
disqualified; a revealed share that matches is used and blames nobody. With
the auditor registry from our fix for OpenZeppelin #983, the guardians also
prove to the registry that they hold the key, without assembling it.

Built from known pieces (Feldman DKG, Schnorr and Chaum-Pedersen proofs,
ElGamal on Grumpkin, two-round threshold Schnorr in the style of FROST),
credited in [Prior art](#prior-art). The cryptography is in
[docs/PROTOCOL.md](docs/PROTOCOL.md); the threat model in
[docs/THREAT_MODEL.md](docs/THREAT_MODEL.md); what an issuer needs to decide
(guardians, who pays, clawback, secrecy, the archive, adoption on a live
deployment) in [docs/ADOPTION.md](docs/ADOPTION.md); measured fees in
[docs/COSTS.md](docs/COSTS.md).

## What runs on testnet today

Everything below ran on the Stellar testnet on Dec 15, 2026 (UTC). Every
transaction of those runs, with instruction counts, is listed in
[examples/gate/README.md](examples/gate/README.md); the raw records are in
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

The guardian command (`npm run guardian`) then ran the same cycle with each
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

On Dec 16, 2026 (UTC) the phase 2 build (pin `warrant-phase2` in
[deployments/warrant-wasm.json](deployments/warrant-wasm.json)) ran the parts
the first runs had not reached, on a fresh test instance,
`CCZYXO4H2QNSSOHCOZ3PMCNP7HUJ7QAJMSE5PNGSZSFZGNJVCAINVVJC` (auditor id 13 of the
same registry), with the real guardian, authority and operator commands
(`packages/guardian/test/e2e/network-gaps.e2e.ts`; every hash, instruction count
and fee in
[contracts/warrant/evidence/testnet-phase2.json](contracts/warrant/evidence/testnet-phase2.json)):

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
dishonest guardian's own key. Real transfers are opened in the runs above and
in `npm run demo`.

The current build (pin `warrant-phase4`, 89,194 bytes) is the phase 3 build
(threshold proof of possession, blame in the DKG, storage lifetimes per
instance) with the fixes of the internal review
([docs/INTERNAL_REVIEW.md](docs/INTERNAL_REVIEW.md)): a deadline for the DKG,
blame for a signer that goes silent in the proof of possession, votes of
suspended guardians no longer counted, and checks of X25519 keys. On Dec 16,
2026 (UTC), `npm run demo:pop` ran it against the auditor registry built from
our fix for OpenZeppelin #983 ([wasm/oz-983](wasm/oz-983/README.md), patches in
[upstream/openzeppelin-983](upstream/openzeppelin-983/README.md)), on a fresh
Warrant instance in `Bound` mode,
`CAX2FGFYRCEFF7M3OW6QZA3UMWXVTHPDMHXKURM6SQXKXMZ2EOFXIBMT` (every hash,
instruction count and fee in
[contracts/warrant/evidence/testnet-pop.json](contracts/warrant/evidence/testnet-pop.json);
the same run on the phase 3 build is kept in
[testnet-pop-phase3.json](contracts/warrant/evidence/testnet-pop-phase3.json)):

| What | Evidence |
|---|---|
| The registry's manager binds auditor id 0 to the Warrant contract once (`bind_auditor`); from then on only that contract can register or rotate the key, and only with a proof | [d1b3f9c7...](https://stellar.expert/explorer/testnet/tx/d1b3f9c726c888ef5fb112278a5b73060db815dc16d52a391894eb474eca5d0c) |
| In a threshold Schnorr session (two rounds, FROST style, the contract as message board), guardian 2 sends a wrong partial response on purpose: refused, guardian 2 blamed, a new session opens without it | [8eb36d31...](https://stellar.expert/explorer/testnet/tx/8eb36d3151923154b5d635e1717f4c2a148161331ebc1edaddca31c9a873f82b) |
| Guardians 1 and 3 finish: the contract checks the last partial and the aggregate, then calls the registry's `register_key` with the proof (269.8M instructions); `get_key(0)` returns the group key, which nobody assembled | [0d944cd0...](https://stellar.expert/explorer/testnet/tx/0d944cd0bc86db807e57397253af2e716ac6e288508cf540ee591ba521c599f4) |
| The registry's manager tries `rotate_key` on id 0 with a valid proof for a key of its own: the transaction fails on chain | [f13099c0...](https://stellar.expert/explorer/testnet/tx/f13099c0a51324b7d28ae2eca0493d876cc12ca1232e2ebf9147be6de4d57b73) |

In that run one script drove the three guardians, each reading only its own
share from its own folder; the guardian command has no `pop` step yet.

The recorded run of `npm run demo -- --full` on the current build (contract
`CBIVJ4Q4LIM7O74YQCPVZYXDY6JXA6IUPCHCT6U7KBUH3EP4LWN7TMBW`, Dec 16) is in
[fixtures/demo](fixtures/demo/README.md), with its audit report in
[docs/report/index.html](docs/report/index.html):

| What | Evidence |
|---|---|
| Adoption during the key ceremony: one `grant_role` from the issuer, then the contract writes the group key into the unmodified v0.8.0 registry (`rotate_key` of auditor id 0) | [62ecb027...](https://stellar.expert/explorer/testnet/tx/62ecb027a7175e8a57cbec55cea8656d6750151cc6c5e198bd90673c5e0d054c), [5fc4f976...](https://stellar.expert/explorer/testnet/tx/5fc4f976e1c5bb43f37b819d8ceaa985cb475f0357fb54a78c9bdfa6c8fa5883) |
| A real confidential transfer of the token (25 XLM), opened by the authority from two guardians' deliveries, equal to the sender's wallet and to `C_transfer` | [4d5e71eb...](https://stellar.expert/explorer/testnet/tx/4d5e71ebb2819512c9d5db99eb5d90dff255334e7c356e0862b964fd5fc1b053) |
| The authority asks to move the notice date under a new order; guardians 3 and 1 approve it with `npm run guardian -- extend` | [769debf9...](https://stellar.expert/explorer/testnet/tx/769debf9cb921d097c9a99ce6e2d95cfe91c80282d760906ab90ba2621c318c4) |
| Nobody publishes at the new date: `LATE` recorded by anyone | [897d34e9...](https://stellar.expert/explorer/testnet/tx/897d34e9cbf19aec6ead40cc8683f0cf7d57fd7355bcefcdea39ab7d9b67e6b9) |
| Publication: guardian 2's smuggled item becomes a `WrongPoint` violation and guardian 2 is suspended | [0eaea068...](https://stellar.expert/explorer/testnet/tx/0eaea068111e35760b6f593a8e0b49a0ffcbdb7bb2b2e17e63dd23661047bb97) |
| Bob has the contract check guardian 1's published delivery proof (`challenge_item`): valid, 253.7M instructions | [f5a4f0a5...](https://stellar.expert/explorer/testnet/tx/f5a4f0a5f6ec7d05491c2126dc641017f0c7f34a30f6830c802a82fdad7f6ccc) |

Checking one encrypted-delivery proof on chain first asked for 412,693,039
instructions, above the 400M per-transaction limit (Dec 15). Splitting each
scalar with the GLV endomorphism of Grumpkin brought it to the figures above.
The check runs in `challenge_item`, after the trail is published, and not in
`deliver`: at delivery the scope is still sealed, and checking there would put
the scoped event and its point on chain before the notice date. Until someone
challenges, the authority checks the proofs off chain when it receives them,
and `npm run verify` rechecks every published one.

In those runs the three guardians were three accounts on one machine: driven
by one script in the gate runs, and three separate processes with separate
state folders in the guardian command runs. That shows the protocol, not
separate operators. Separate people on separate computers is what the
[Guardians](#guardians) section is for.

## Run it

Requirements: Node 22.12 or newer and npm. No Rust, no Docker, no secret.

**Works today:**

```
git clone https://github.com/otavioturatti/warrant.git
cd warrant
npm ci                    # a few seconds and 100 MB on our VM
npm test                  # threshold core, chain client, guardian command and judge tools, no network
npm run typecheck
npm run doctor            # read-only: Node, testnet RPC, Friendbot, our verifier, the life (TTL) of every contract the demo uses
npm run demo              # the whole story on testnet with fresh accounts, about 5 minutes, resumable
npm run demo -- --full    # the same, plus an extension approved by two guardians and challenge_item, about 6 minutes
npm run demo -- --offline # no network: replays the recorded --full run (about 17 s; with --fast about 2 s) and recomputes every check
npm run verify            # read-only: recomputes the setup and every warrant of the demo instance from chain data
npm run report            # writes warrant-report.html, one file that opens offline
npm run check-mainnet     # read-only: Remura's mainnet contracts, who controls their auditor key, the adoption plan
npm run archive           # read-only: saves the token's events beyond the RPC's 7-day window (run it daily)
npm run demo:pop          # the quorum proves possession of its key to the registry of our #983 fix, about 6 minutes
```

`npm run doctor` only reads. `npm run doctor -- --fix` renews the life (TTL)
of what is about to expire, or redeploys what is gone, and first prints what it
will sign and with which account (the demo's issuer, testnet XLM).

Measured on Dec 16, 2026 in a fresh clone on our VM (Linux, Node 22.24, 8
cores), on the testnet with fresh accounts: `npm ci` 2 s (npm's cache was
warm), `npm run typecheck` 14 s, `npm test` 22 s, `npm run doctor` 4 s,
`npm run demo` 4 min 42 s, `npm run demo -- --full` 6 min 19 s,
`npm run demo -- --offline` 17 s (it replays the recorded lines at reading
speed; `--fast`: 2 s), `npm run verify` 10 s, `npm run report` 10 s,
`npm run check-mainnet` 6 s and `npm run demo:pop` 6 min 07 s. A finished
`--full` demo run again took 23 s and sent no transaction: it only shows the
result. `npm run archive` took 1 s in that clone but kept 0 events, because it
stopped at the first empty page of the RPC; after the fix it took 4 s over the
whole 7-day window and kept the demo token's 15 events and 3 transfers. Earlier the same day, on the same VM, `npm run demo` took
4 min 57 s, 4 min 43 s and 4 min 32 s, and `--full` 6 min 07 s and 6 min 14 s.
In the default demo the key ceremony takes about 1 min 20 s and the countdown
to the notice date plus its grace about 50 s; in `--full`, the countdown to
the moved notice date takes about 2 min 10 s. On Windows 11 (Node 22.17, npm
11.6, a 10-core laptop), in Windows PowerShell 5.1 with `npm.cmd` and in Git
Bash, the same day: `npm ci` 26 s, `npm run typecheck` 43 s, `npm test` 2 min
03 s (214 pass; the 2 tests of Unix file modes are skipped there),
`npm run doctor` 7 s, `npm run demo` 5 min 06 s,
`npm run demo -- --offline` 25 s and `npm run verify` 14 s; three guardians in
three folders also ran the commands of the guardian guides, in Portuguese, from
`init` to `trail published` on a test instance. macOS was not tried.

What `npm run demo` does, in ten numbered steps with a stellar.expert link for
every transaction: fund fresh accounts; deploy the auditor registry and the
token from the mainnet bytes next to our verifier, with one auditor key held by
the issuer (how Remura runs today) and a compliance desk key for institutional
accounts; register Alice, Bob and Carol; adopt the quorum key with one role
grant and the DKG of three guardians, each running the real `npm run guardian`
commands in its own folder (Alice and Bob do nothing); send three transfers,
the third from Carol under the compliance desk; file a warrant for transfer 1
with guardian 3 offline and guardian 2 smuggling a partial of transfer 2 under
transfer 1's label; open transfer 1 (equal to what Alice's wallet shows) and
fail to open transfer 2 with transfer 1's secret, with the smuggled partial,
or with the issuer's old key, while the compliance desk reads Carol's side of
transfer 3 and nothing else; pass the notice date in silence (a countdown on
the ledger clock, 80 s after the warrant opens) and record `LATE`;
publish the trail, where the contract records guardian 2's `WrongPoint`
violation and suspends it; then recompute everything with the independent
verifier, check the authority's evidence package and write the report. Run it
again after an interruption and it continues where it stopped. With
`npm run demo -- --rogue label`, guardian 2 smuggles an item with an
out-of-scope label instead, and the contract records `OutOfScope`. With
`npm run demo -- --full` (twelve steps), after the opening the authority asks
to move the notice date under a new order, guardian 3 comes online and
approves it with `npm run guardian -- extend`, guardian 1 approves too and the
second vote applies it; after the trail is published, Bob sends
`challenge_item` on guardian 1's published item and the contract recomputes
its delivery proof on chain. Both happen on the same real token transfers as
the rest of the demo (the scope is built from the token's events on the
testnet). The recorded `--full` run, its report and its fees are in
[fixtures/demo](fixtures/demo/README.md),
[docs/report/index.html](docs/report/index.html) and
[docs/COSTS.md](docs/COSTS.md).

`npm run demo:pop` deploys the auditor registry built from our fix for
OpenZeppelin #983 next to a v0.8.0 verifier and token, a Warrant instance in
`Bound` mode, binds auditor id 0 to it, runs the DKG with the guardian code,
then the two-round threshold proof of possession with guardian 2 sending a
wrong partial on purpose (refused and blamed), registers the key through the
registry's own check, shows the registry's manager failing to rotate it, and
runs one warrant to measure fees. It writes its evidence to
`contracts/warrant/evidence/testnet-pop.json`.

`npm test` includes an offline run of three guardians (three state folders),
an authority and three warrants against an in-memory contract that follows
[contracts/warrant/INTERFACE.md](contracts/warrant/INTERFACE.md), with the
opening compared field by field to the SDK's `auditTransfer`. The `gate:*`
scripts in [examples/gate](examples/gate/README.md) rerun the Dec 15 testnet
runs with fresh Friendbot accounts. The contract tests need Rust 1.100.1 and
run with `cargo test --release` in `contracts/warrant`; the differential tests
against arkworks, in `contracts/warrant-diff`.

**In construction:** a `pop` step in the guardian command. Today the threshold
proof of possession runs only in `npm run demo:pop`, where one script drives
the three guardians.

**Not in this version:** sunset dates. The drand time lock that would open a
trail for anyone at a sunset date was cut. New instances refuse a sunset when a
warrant is opened, and `npm run authority -- open` refuses `--sunset`. A trail
nobody publishes shows on chain as `LATE`, naming the guardians whose bundles
are unpublished.

**Still missing** (Dec 16):

- the reference instance run by three guardians who are different people, each
  on their own computer. It is deployed when their cards arrive; until then
  [reference/testnet.json](reference/testnet.json) has no contract, and
  `npm run verify -- --reference` says so;
- the video;
- the `pop` step in the guardian command (**In construction**, above).

## Claims and how to check each one

| Claim | How a judge confirms it alone | Today |
|---|---|---|
| The token, registry and verifier are byte-identical to the wasm of Remura's mainnet confidential USDC pilot, which Remura identifies as OpenZeppelin v0.8.0 | `npm run check-mainnet` (or `npm run gate:mainnet`) prints the wasm hashes from both networks; any explorer shows the same. Nothing here rebuilds them from OpenZeppelin's source | Works (identity with Remura's bytes; the v0.8.0 label is Remura's) |
| Threshold opening returns exactly what the SDK's `auditTransfer` returns | `npm test`: `threshold_equals_sdk` and three differential tests on real testnet transfers produced by the SDK (a reference implementation, not audited) | Works |
| The registry key is the output of the DKG, and every commitment carries a proof of knowledge checked on chain | The `post_dkg` and third `confirm_dkg` transactions above; `npm run verify -- --setup` recomputes the proofs, K, each K_i and the registry key | Works |
| One opening covers one event; one share opens nothing | Tests `opening_is_per_event`, `single_share_fails` | Works |
| Deliveries are correct without revealing the share | `verifyDelivery` in `packages/core`, shared vectors with the Rust code; `npm run verify -- --warrant <id>` rechecks every published item of any warrant | Works |
| An invalid published delivery proof becomes an on-chain violation | `challenge_item` transactions above (one valid, one recorded as `BadProof`); contract tests | Works |
| An out-of-scope item, or an in-scope label with another event's point, becomes an on-chain violation | `WrongPoint` and `OutOfScope` transactions above; `npm run demo` (and `--rogue label`); contract tests for both kinds | Works |
| A trail nobody publishes shows on chain as late | `flag_late` transactions above; `npm run demo` step 9 (step 10 with `--full`) | Works |
| Notice can be extended only by a new order the authority files and two guardians approve, recorded on chain | `request_extension` and the `extend` votes above; `npm run demo -- --full` step 9; contract and command tests | Works |
| Institutional accounts can keep a standing compliance key while retail accounts sit behind warrants, in the same token | Mixed-mode transaction above; `testnet-mixed` test; `npm run demo` steps 5 and 8 (Carol's transfer under the compliance desk) | Works |
| A sunset date is refused, not silently ignored | `npm run authority -- open --sunset ...` refuses; the current contract has no sunset parameter at all (the phase 2 build refused one with `BadTimes`, listed in its evidence) | Works (sunsets themselves are not in this version) |
| The quorum key passes the proof of possession required by our fix for OpenZeppelin #983, and nobody assembles the key for it | `npm run demo:pop` on testnet (the transactions above); contract tests in `src/test/pop.rs`, TypeScript tests in `packages/core/test/pop.test.ts`, shared vectors `pop-v1.json`; [docs/PROTOCOL.md](docs/PROTOCOL.md), section 9 | Works (the guardian command has no `pop` step yet) |
| A dealer whose DKG share does not verify is identified on chain and leaves the key; a guardian that goes silent in the DKG is disqualified after a day and the other two make the key | Contract tests in `src/test/dkg.rs` and `src/test/review.rs` (both complaint outcomes, no answer in a day, `dkg_timeout`), `packages/guardian/test/complaint.test.ts` and `dkg-timeout.test.ts`; [docs/PROTOCOL.md](docs/PROTOCOL.md), section 3 | Works in tests (on testnet only the complaint itself, with the phase 2 build) |
| The contract's own Grumpkin arithmetic agrees with a reference library | `cargo test --release` in `contracts/warrant-diff`: random inputs against arkworks (`ark-grumpkin`) | Works |
| Nobody ever held the whole key | **Not provable from outside.** The protocol never needs it, but nothing public can show that it was never assembled | Stated, not proven |
| The token did not change | The token wasm hash is the one of Remura's mainnet token, which Remura identifies as OpenZeppelin v0.8.0 | Works |

## Guardians

Warrant is only as good as the independence of its guardians, so the reference
instance will be run by three different people, each on their own computer,
with their own testnet account. Names are filled in as each guardian confirms.

| Seat | Guardian | Testnet account |
|---|---|---|
| Guardian 1 | _to be filled_ | _to be filled_ |
| Guardian 2 | _to be filled_ | _to be filled_ |
| Guardian 3 | _to be filled_ | _to be filled_ |

The guardian command lives in [packages/guardian](packages/guardian/README.md),
which lists what it reads, writes and contacts. The commands below are the
ones in the guides already sent to the guardians. The reference instance is
deployed once the three guardian cards arrive; until then
[reference/testnet.json](reference/testnet.json) has no contract and
`npm run guardian` says so.

Set up once (Node 22.12 or newer and git):

```
cd ~
git clone https://github.com/otavioturatti/warrant.git
cd warrant
npm ci
npm run guardian -- init --label "<your name or nickname>"
```

`npm run guardian -- init` also works without `--label`. It creates a testnet
account through Friendbot and an X25519 key, keeps them in `~/.warrant` on your
computer, and prints a guardian card (your `G...` address and your `x25519:...`
public key). The card is public; nothing in `~/.warrant` ever leaves your
machine.

Every later step, when asked:

```
cd ~/warrant
git pull
npm ci
npm run guardian
```

`npm run guardian` with no arguments shows what is pending and does your part.
The same steps, one at a time:

```
npm run guardian -- status                  # the instance, the three guardians, the current stage
npm run guardian -- next --wait 15m         # DKG rounds, then the next step that is due
npm run guardian -- review <warrantId>      # who asked, legal basis hash, how many transfers, dates, automatic checks
npm run guardian -- approve <warrantId>     # vote and deliver your encrypted partial
npm run guardian -- reject <warrantId>
npm run guardian -- next                    # at the notice date: publish what you delivered
npm run guardian -- --help
```

If the authority asks to move a notice date, `npm run guardian` shows the
request, with the new order's text checked against its hash on chain, and asks
"Aprovar esta prorrogação? (s/n)". One step at a time, the same is
`npm run guardian -- review <warrantId>`, then
`npm run guardian -- extend <warrantId>`.

On Windows, if PowerShell refuses to run `npm`, use `npm.cmd` instead of `npm`
in every command. When PowerShell does run `npm`, it drops the `--`: npm then
warns about an unknown config `--label` or `--wait` (and reads `--lang` as its
own one-letter flags), and the command still gets the value. Only `--help` is
lost (npm shows its own help); use `npm.cmd run guardian -- --help` or
`npm run guardian help`. Testnet only: nothing asks for money, a password or a
wallet.

## Prior art

Searches on GitHub on Dec 15, 2026: "threshold auditor stellar" 0 results,
"auditor threshold soroban" 0, "warrant stellar auditor" 0, "confidential token
auditor threshold" 0, "threshold decryption soroban" 1 (CipherProtocol),
"tlock stellar" 1 (Sealmarket). The event's submissions are private, so we
cannot know whether someone else is building the same thing.

| Work | What it does | Runs today? | What Warrant does that it does not |
|---|---|---|---|
| [IPTF pattern](https://ethsystems.org/patterns/pattern-regulatory-disclosure-keys-proofs/) "Selective Disclosure (Viewing Keys + Zero-Knowledge Proofs)", revised Oct 21, 2026 | Viewing-key shares across independent operators, warrant-gated policy, access log | Document; no open implementation found | **The concept is this.** But its example reconstitutes "a time-limited viewing key" from threshold shares, and the regulator keeps access after the review. Warrant is designed never to reconstitute the key: each opening covers one event |
| [CipherProtocol](https://github.com/CiipherProtocol/CipherProtocol) (Stellar, MIT) | Encrypted-order DEX: Joint-Feldman DKG with complaints, Chaum-Pedersen proofs per share (ristretto255), batch seal on Soroban, decryption off chain | Testnet | **The same cryptographic core already runs on Stellar**, so Warrant does not claim to be first. The difference: OpenZeppelin's Grumpkin auditor format, warrants and the trail |
| Fairblock, [SCF #40](https://communityfund.stellar.org/submissions/recJbAw5nnUU1ZUmb) | Threshold IBE with policy-gated decryption, on-chain request, off-chain aggregation; MVP opens one transaction | Own chain; nothing public on Stellar | Uses the OpenZeppelin contracts already deployed, no extra chain; public trail |
| [Sealmarket](https://github.com/sealmarket-co/sealmarket) (Stellar, MIT) | Sealed bids with drand tlock and BLS beacon checks on chain | Testnet | A time lock was planned only for an optional trail sunset, which is not in this version |
| [Obiba Confidential](https://github.com/Obibalabs/obiba-stellar-confidential) (Stellar testnet, Dec 3, 2026, on OpenZeppelin Confidential Tokens) | "Auditor keys are held under shared custody, and compliance actions go through a public timelock"; one auditor key per pool, with key history; explicitly no "off-chain key committee" or "decryption committee" | Testnet | Not threshold decryption: each Obiba auditor key opens its whole pool. Warrant opens one event at a time from a key nobody holds |
| Arcane, [SCF #42](https://communityfund.stellar.org/submissions/reccH830ZyGpt6aR1) | Disclosure scoped by role, application and time window, with an internal access log | Nothing public on Stellar | Threshold and a public trail |
| [Zama KMS](https://docs.zama.org/protocol/protocol/overview/kms) | MPC decryption 9 of 13, permissions checked on chain | Ethereum mainnet | OpenZeppelin's Grumpkin ECDH format, per event, with warrants and a trail |
| Starknet compliance docs | Recommend "threshold encryption for the auditor key" | Recommendation | Builds the threshold |
| Aptos ACE, Lit Protocol | Contract decides who decrypts; threshold workers | ACE prototype; Lit in production | Output identical to OpenZeppelin's `auditTransfer`; adoption on a live deployment without changing a contract |
| Ripple Custody ([simpleXRPL #78](https://github.com/ripple/simpleXRPL/pull/78), Dec 11, 2026) | Custody holds confidential-token keys and proves inside the vault (XRPL) | Merged | Threshold and a regulator role |
| `edenbd1/semaphore-stellar-multisig`, `LazarusProtocol/attestation` | Threshold signatures on Stellar (FROST 2-of-3 in the latter) | Repositories | Threshold decryption, not signing |
| Vire, NeonZK (same event) | Auditor portals with one key | Testnet | Single-key designs that could adopt Warrant |
| OpenZeppelin demo "Institution space" and permissioned profile; D-auditor | One auditor key; compliance that monitors and claws back; auditor proves one fact | Yes; D-auditor is a specification | The current state and OpenZeppelin's institutional direction. In D-auditor the auditor still holds the whole key |
| Micali 1992; Kroll, Felten and Boneh 2014; Frankle et al. 2018; PEReDi 2022 | Escrowed keys released by order; accountable warrant execution; MPC and ZK for surveillance accountability | Papers | The origin of the ideas, applied to the OpenZeppelin stack on a public chain |
| `kaankacar/Drand-Relay`; `critesjosh/noir-elgamal-grumpkin` | drand beacons checked in Soroban; ElGamal threshold decryption on Grumpkin | Yes; library | Cited only; nothing copied |
| WarrantX (Stellar) | Treasury approvals | Yes | Only the name is similar |

**What only Warrant does, among the work we found:**

1. Threshold opening in OpenZeppelin's exact auditor format, identical field by
   field to the SDK's `auditTransfer` (**proven** on real testnet transfers).
2. The key is designed never to be reconstituted, not even for a limited time,
   unlike the IPTF example (**built**; not provable from outside, see the claims
   table).
3. Adoption on a live mainnet deployment without changing a contract
   (**proven** on testnet with byte-identical wasm and the `manager` role), and
   compatibility with the fix we built for OpenZeppelin #983, where the quorum
   produces the proof of possession without assembling the key (**run on
   testnet** with `npm run demo:pop`; the guardian command has no `pop` step
   yet).
4. A guardian's committed deviation inside a delivery becomes a violation
   recorded on chain (**run on testnet** for `WrongPoint`, `OutOfScope` and,
   through `challenge_item`, an invalid proof as `BadProof`). This is public
   proof of misconduct inside the official delivery channel; it deters a
   guardian from using that channel to hand over more than the warrant names,
   and it cannot see a leak through a side channel.
5. A trail with a notice date that can be extended only by a recorded 2-of-3
   approval of the authority's new order, and a `LATE` state on chain (**run on
   testnet**). There is no sunset in this version.

## Limits, stated plainly

1. **Testnet only.** Warrant is not deployed on mainnet. The read-only checks
   against Remura's public mainnet contracts imply no relationship with Remura
   or Remi.
2. **Guardians in the recorded runs and in `npm run demo`** are three accounts
   on one machine: driven by one script in the gate runs, three separate
   processes with separate state folders in the guardian command runs and the
   demo; one script with three state folders in `npm run demo:pop`. Physical
   separation comes from the reference instance and its three guardians, which
   does not exist yet.
3. **The authority is fictional.** Legal profiles will be illustrative, not
   legal advice.
4. **Delivery proofs are not checked at delivery.** Checking there would put
   the scoped event on chain before the notice date. The authority checks them
   off chain when it receives them; after publication, `challenge_item` checks
   any item on chain (253.7M of the 400M instruction limit on the current
   build) and records an
   invalid one as `BadProof`. The contract checks scope labels and points,
   hashes, timing and votes on its own.
5. **Shares or partials sent outside the contract (a side channel) are
   undetectable**, as in any t-of-n scheme. An opening derived from them has no
   on-chain commitment and is not Warrant evidence. The on-chain violations
   only see what a guardian commits in its official delivery.
6. **No proactive share refresh.** A bad DKG share is blamed on chain: the
   dealer is disqualified and leaves the key; a revealed share that verifies
   is used and blames nobody; only with fewer than two qualified dealers does
   the epoch start again. A dealer that sealed an unreadable or wrong share
   but reveals the right one is not caught (the key is still right). A
   guardian that goes silent is disqualified by `dkg_timeout` after a day. The
   answer, the decision and the deadline ran in tests, not yet on testnet.
7. **Clawback, auditor-side disclosure proofs (D-auditor) and continuous
   monitoring are not supported** for accounts under a Warrant key: those
   circuits need one prover holding the whole key. Mixed mode keeps them under
   another auditor id.
8. **OpenZeppelin stack status.** v0.8.0 ships with OpenZeppelin's published
   diff audit; per Remura's reading it covers only part of the confidential
   code. Proofs are the non-ZK UltraHonk flavour (stellar-contracts#996), and
   the upstream change it waits for (rs-soroban-ultrahonk#38) was closed
   unmerged on Dec 1, 2026.
9. **`@stellar/stellar-sdk` is pinned to 14.6.1**, not the 17.x the event
   recommends: OpenZeppelin's confidential SDK fails on 17.x with 19 TypeScript
   errors and `TypeError: v.switch is not a function` at run time (logs in
   `gate/logs/`).
10. **Only `Transfer` events** are opened in v1.
11. **With the v0.8.0 registry, its admin can still re-grant `manager`** and
    rotate the key unless it renounces. With the registry from our #983 fix it
    cannot.
12. **The #983 fix is our proposal, not an OpenZeppelin release.** On Dec 15,
    2026 we [offered the implementation on the issue](https://github.com/OpenZeppelin/stellar-contracts/issues/983#issuecomment-7744959826)
    and asked two design questions, as OpenZeppelin's contributing guide
    requires before a pull request. No pull request is open yet. The three
    patches, their test results (727 passing) and their measured cost are in
    [upstream/openzeppelin-983](upstream/openzeppelin-983/README.md).
13. **Test vectors publish test secrets on purpose** in
    [test-vectors/INSECURE](test-vectors/INSECURE/README.md), so anyone can redo
    the comparison with the SDK. They protect nothing.
14. **Nobody ever held the whole key** cannot be proven from outside.
15. **A guardian's share is a file on its computer.** The guardian command
    writes the share to `share.json` and the account and X25519 secrets to
    `identity.json`, by default as JSON in clear text: readable only by the
    owner on Linux and macOS (mode 600 in a folder with mode 700); on Windows
    the modes do not apply and the files rely on the default permissions of
    the user's profile. Encrypting them with a password is optional
    ([packages/guardian](packages/guardian/README.md)).
16. **An opening reveals more than the amount.** OpenZeppelin's auditor format
    gives, for each opened transfer, the sender's balance right after it and
    the blinding factor of that balance; a balance sums up the sender's whole
    history. Transfers made before adoption stay readable by the old key.
17. **No external review** of the cryptography yet. An internal adversarial
    review, which is not an external audit, lists its 16 findings, one
    observation and two defects known before it, each with what was done:
    [docs/INTERNAL_REVIEW.md](docs/INTERNAL_REVIEW.md). The accepted limits are
    also in [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md), section "Known
    limits": among them, any account can open warrants that the guardians then
    refuse, and a bundle whose envelope nobody can open stays unpublished.
18. **The testnet RPC keeps events for about 7 days.** For older transfers the
    issuer runs `npm run archive` every day: it keeps the token's events and the
    signed envelope of each transfer in a file with its SHA-256 (and the hash of
    its previous version). The guardian's `review` (from
    `reference/archive/<token>.json` or `WARRANT_ARCHIVE`) and
    `npm run verify -- --archive <file>` read it for what the RPC no longer has,
    and check each archived transfer against its signed transaction (it must
    call the token, be signed by the sender, and be older than what the RPC
    keeps). A day without a run, more than a week back, is a gap the archive
    reports and cannot fill.
19. **No drand time lock.** Sunset dates were cut from this version and new
    instances refuse them; on an instance deployed before Dec 16, review
    recommends rejecting a warrant that asks for one. Publication at the
    notice date depends on one honest guardian or the authority; `LATE` makes
    silence visible on chain.
20. **Fees are mostly rent.** Between 94.1% and 99.9% of each Warrant fee
    is rent. The trail is paid to the network's maximum TTL when it is
    written; working data lives about 30 days and is renewed when used. That
    cut an honest warrant of one transfer from 9.9368257 XLM on the phase 2
    build to 4.050902 XLM on the phase 3 build (4.1295639 XLM on the current
    one), but the larger wasm costs more to keep alive: 89.0262706 XLM per 30
    days, shared by every instance of the build
    ([docs/COSTS.md](docs/COSTS.md)).
21. **`npm audit` is clean** since Dec 16: `toml`, which `@stellar/stellar-sdk`
    14.6.1 uses only to read `stellar.toml` files (see limit 9 for why that
    version), is held at 5.0.1, the release with the fixes, by an `overrides`
    entry in `package.json`. Warrant never parses TOML.
22. **Not yet done:** the reference instance with three guardians who are
    different people, the video, and the `pop` step of the guardian command.

## Repository

```
contracts/warrant/         Soroban contract, soroban-sdk 30.0.0 (interface: contracts/warrant/INTERFACE.md;
                           testnet evidence of the Dec 16 run: contracts/warrant/evidence/)
contracts/warrant-diff/    test only: the contract's Grumpkin arithmetic and proofs against arkworks, on random inputs
contracts/grumpkin-bench/  cost bench of Grumpkin with OpenZeppelin v0.8.0 arithmetic
packages/core/             DKG, proofs, threshold combination, encrypted delivery, sealed envelopes, opening
packages/chain/            typed client of the Warrant contract, transaction sending, host allowlist, in-memory contract for tests
packages/guardian/         npm run guardian: the command each guardian runs on their own computer
packages/cli/              npm run authority and npm run operator
packages/tools/            npm run demo, verify, doctor, check-mainnet, report and archive: the judge's tools
fixtures/                  a recorded demo run, recorded mainnet answers and a token event archive, for --offline and the tests
reference/testnet.json     which contract the guardians of the reference instance use
examples/gate/             the Dec 15 testnet runs, with every transaction
examples/pop/              npm run demo:pop: the threshold proof of possession on the #983 registry
upstream/openzeppelin-983/ our patches for OpenZeppelin issue #983, with their status, tests and cost
vendor/confidential-sdk/   OpenZeppelin confidential-token SDK at aad1706, MIT: src/ and circuits/ unchanged; package.json renamed (@warrant/confidential-token-sdk, private) and dist/ versioned, see VENDORED.md
wasm/                      OpenZeppelin v0.8.0 wasm fetched from mainnet, with SHA256SUMS; wasm/warrant/ the pinned Warrant build;
                           wasm/oz-983/ the auditor registry built from our #983 patches
deployments/               every contract wasm we deployed, pinned to its commit
gate/                      logs and deployment records of the testnet runs
test-vectors/INSECURE/     vectors that publish test secrets, on purpose
docs/                      PROTOCOL.md, THREAT_MODEL.md, ADOPTION.md, COSTS.md, report/ (example audit report)
test/                      repository checks (links, recorded hashes, no secrets outside INSECURE)
```

**Reproducible builds.** [deployments/warrant-wasm.json](deployments/warrant-wasm.json)
pins every contract wasm we deployed to the commit it was built from. CI
rebuilds each one with `stellar contract build` (stellar-cli 30.0.1, Rust
1.100.1) from `git archive` of that commit and compares the SHA-256 with the
deployed hash. A documentation comment changes the contract spec and therefore
the wasm hash, which is why deployments are pinned to commits.

**Checks in CI** ([.github/workflows/ci.yml](.github/workflows/ci.yml)). On
Dec 16, before the repository was public, every step of this paragraph except
the testnet job was also run by hand in a fresh clone, with the same commands as
the workflow.
`cargo fmt --check`, `cargo clippy -- -D warnings` and `cargo test` for the
contract, the differential tests and the cost bench; `npm ci`, `tsc`, the Node tests of the core, the chain client and
the guardian command (including its safety checks: allowed hosts only, no
install scripts, no secret printed), the repository checks, and line coverage
of at least 85% on `packages/core`; the offline replay of the recorded demo
with every check recomputed; the rebuild of every pinned wasm, and a test that
the build the demo deploys is the current contract source with every function
the guardian command calls. The testnet runs
(`npm run test:e2e`: the guardian command, and the demo end to end compared
with `auditTransfer` through a test-only key reconstruction) need Friendbot and
run by hand or with the manual `testnet` job of the workflow.

## License, reuse, security

- Warrant is MIT: [LICENSE](LICENSE).
- What is reused and from where: [REUSE.md](REUSE.md).
- How to report a vulnerability: [SECURITY.md](SECURITY.md).
