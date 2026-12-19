# Sealed register of beneficiaries

**The Warrant quorum as the key of a register of aid beneficiaries, with no
token at all: each record is sealed to the guardians' key, two of the three
guardians open one record per warrant, and the ledger keeps the trail.**

Warrant was built for the auditor key of OpenZeppelin's Confidential Tokens.
The mechanism underneath is not tied to money: a key split among three
guardians by a DKG, a warrant that names one ciphertext by a reference and a
point `R`, encrypted deliveries of `k_i*R` with proofs, and a public trail.
In this example the ciphertext is one person's record in the register of an
aid programme instead of a transfer. The Warrant contract is the same pinned
build, unchanged.

## The scenario

An organization pays an emergency benefit, for example after a flood or a
drought, and must keep who receives it: name, CPF (the Brazilian taxpayer
number), address. A readable spreadsheet of that is what leaks, gets sold and
gets misused. Here the organization keeps no readable copy. It seals each
record, when it enrolls the person, to the key of three guardians: the paying
organization itself, an external auditor and the Public Prosecutor's Office
(Ministerio Publico). When there is a suspicion of fraud, such as a duplicate
payment, a court asks for one record. Two of the three guardians approve and
open that record and no other, and the ledger keeps the same trail as for a
transfer: who asked, the hash of the legal basis, who approved, the encrypted
deliveries and, at the notice date, which record was opened and every
delivery proof, which anyone can check.

This speaks to principles of Brazil's data protection law, the LGPD (Law
13,709/2018, article 6): necessity (the register is read one record at a
time, under an order), security (a leak of the stored register leaks only
ciphertext) and accountability (every opening is counted on a public ledger).
This is not legal advice.

The organization still sees each record once, when it enrolls the person.
Paying needs only the payment's destination, which this example does not
model; Mandacaru (below) does.

## Run it

```
npm run example:records              # testnet, fresh accounts from Friendbot, about 4 minutes
npm run example:records -- --record  # the same, and replaces evidence/ with the new run
npm run test:examples                # no network: the library, and the whole flow on the in-memory contract
```

A run prints a stellar.expert link for every transaction and writes
`testnet-records.json` and `.log` to `.warrant-demo/records`, which git
ignores. The recorded run is in [evidence/](evidence/testnet-records.log).

## How a record is sealed and named

```
r random,  R = r*H,  S = r*K                      (K: the quorum's group key)
pok    = Schnorr proof of knowledge of r, domain "WARRANT_RECORD_POK_V1",
         context register id || K || be32(index)
info   = "WARRANT_RECORD_V1" || register id || K || be32(index) || R
key    = HKDF-SHA256(ikm = S, salt = R, info)
sealed = ChaCha20-Poly1305(key, nonce, record padded to 256 bytes, AAD = info)
digest = SHA-256 over the commitment of every sealed record (R, pok, nonce, sealed)
```

- The organization anchors the digest with one `manage_data` operation from
  its own account (name `warrant-register:<id prefix>`).
- A warrant names record `i` the way it names a transfer event:
  `tx_hash` = the anchor transaction, `event_index` = `i`, `r_e` = `R_i`.
- Each approving guardian delivers `k_i*R`, encrypted to the court's key, with
  the proof the contract can check (`challenge_item`). Two deliveries combine
  into `S = k*R`, which opens record `i`. Every record has its own `r`, so
  that `S` opens no other record, as long as no record's `R` is related to
  another's. The guardians check what they can of that before they approve
  and before they deliver: the record's `R` repeats no other record's, is
  not `H` or `K`, and carries a valid proof that the organization knew its
  `r`, bound to the register, `K` and the record's index. What they cannot
  check is in "The sealer's choices" below.

Code: [src/records.ts](src/records.ts) (seal, open, combine, digest),
[src/anchor.ts](src/anchor.ts) (anchor and the guardians' record check),
[src/record-guardian.ts](src/record-guardian.ts) (review, approve, deliver),
[src/record-authority.ts](src/record-authority.ts) (the court's opening),
[src/beneficiary.ts](src/beneficiary.ts) (the record and the fictitious
data), [src/demo.ts](src/demo.ts) (the testnet run).

## What runs on chain

The recorded run of December 19, 2026 (UTC) on testnet
([evidence/testnet-records.json](evidence/testnet-records.json)): 32
transactions, 12.9688 XLM in testnet fees, about 4 minutes.

| Step | Transaction |
|---|---|
| The OpenZeppelin v0.8.0 auditor registry (`wasm/`), only because the Warrant contract writes its key there | [8db3c918...](https://stellar.expert/explorer/testnet/tx/8db3c918e0287e4c54c3caed943bbb6222c03ebdbaf9f48ac0d5f27c0aafe06f) |
| The Warrant contract, the pinned build, public trail | [c4b767ee...](https://stellar.expert/explorer/testnet/tx/c4b767eefcf8e52347ab64f42eb038c9a05e64de5161164c003e73b4f837b8a4) |
| The DKG, nine transactions of the guardian code; the last confirmation writes the key to the registry | [7e3fa052...](https://stellar.expert/explorer/testnet/tx/7e3fa052089a40707b79f5b2b2699d9abfae68e405674d830a86cd6e43d728cf) to [186c104f...](https://stellar.expert/explorer/testnet/tx/186c104ff76ef1a3561a0e4289338e6f41e4170d6b96d244445260ab43e743d9) |
| The organization anchors the sealed register's digest (each record with its proof of knowledge of `r`) | [aef5e223...](https://stellar.expert/explorer/testnet/tx/aef5e223ffda6e807593eaaf308bbb9fa82e78d2ac53b393ba044ac49f6a1521) |
| The court registers its key, with a proof of possession checked on chain | [2c812b40...](https://stellar.expert/explorer/testnet/tx/2c812b40d71c9d46d2f98473182f719cb378b4f57ca44b128083ffc3bfd70e51) |
| Warrant 1, for record 1 (scope sealed to the guardians and the court) | [383cd528...](https://stellar.expert/explorer/testnet/tx/383cd5281124e17370c1e3ab11b8acf29fdad099aa8b0f799fb43b3a1c8099c4) |
| The auditor endorses the court and approves | [b929adaf...](https://stellar.expert/explorer/testnet/tx/b929adaf2ebbb5b8d8ed04d0f3c9e01e98850b76617b8d1340baaa5acece89e4), [46cca511...](https://stellar.expert/explorer/testnet/tx/46cca5110bbf4c1a80a0c009c039cccf3d6aaed6c3caf94174460d24533f654a) |
| The prosecutor endorses the court and approves | [3496a520...](https://stellar.expert/explorer/testnet/tx/3496a520c701d348d5053df2492e466677f8836364a54ca8588e0f8bc0796ca3), [29c53e04...](https://stellar.expert/explorer/testnet/tx/29c53e0433ab03d2129e9675b3e74a8ebce1db9d7bdc9f07af9ba2534231665f) |
| The auditor delivers; with this one delivery the court's opening is refused | [a56eb593...](https://stellar.expert/explorer/testnet/tx/a56eb593fe8805190ff8e388a880bb56154a92a1380293be21025a6de92f2063) |
| The prosecutor delivers; the court opens record 1, and records 0 and 2 stay sealed | [5a12a712...](https://stellar.expert/explorer/testnet/tx/5a12a712e60846690a53cc8c7fac2f9cd7f0f39c247ecdcda8013265635ea777) |
| At the notice date, `reveal_scope`: one item, the anchor transaction, index 1, `R_1` | [fcb54efb...](https://stellar.expert/explorer/testnet/tx/fcb54efb0918b1dc59a3531620dcda971a89eca3d1e690960cf815b02d8368c6) |
| `publish_delivery` for both guardians | [627d8038...](https://stellar.expert/explorer/testnet/tx/627d80385d463af1b954c13ba840f5efb29e79f69470a4e7e5f65c74831f7c81), [78468c74...](https://stellar.expert/explorer/testnet/tx/78468c74cc8bb2306b6943ae54098e7dad0cec8d47e7b426cbc38f4435bc0b16) |
| `challenge_item`: the contract checks the auditor's delivery proof: valid (253.6M instructions) | [4c35f57b...](https://stellar.expert/explorer/testnet/tx/4c35f57b67f5a2a1d922a201bc96d091e8761d8351d85b14d0b4761182a0b431) |
| Warrant 2 names record 0 with a point that is not its `R`; the contract accepts it | [ebddcf44...](https://stellar.expert/explorer/testnet/tx/ebddcf4405999e0d08f243aaf8e7c3740f4910330adb22f129c362f446ddb7fb) |
| The auditor and the prosecutor review it, see the wrong point and reject it | [93686507...](https://stellar.expert/explorer/testnet/tx/936865078accf01afd5f52cdfe7fec4b33f311f18134b3a84aecd551c4fd29b4), [c58a2a79...](https://stellar.expert/explorer/testnet/tx/c58a2a79e80ae45e5b162682a998f23f04bac6ca459382ff85ac5874e2a63e2e) |
| The organization anchors a later version of the register with a record 3 whose `R` is `R_1 + t*H`, reusing record 1's proof (it no longer knows `r_1`) | [e98cfe43...](https://stellar.expert/explorer/testnet/tx/e98cfe432a64a89a72d59fd8e71276c5b384f5ba1396a51d026c7b4c690fa373) |
| Warrant 3 names record 3 of that version; the contract accepts it | [843dd3e5...](https://stellar.expert/explorer/testnet/tx/843dd3e59f9dd11bb7e7911021d1706d37ba86da2a70215d0bc9a7a6c3d457dc) |
| The auditor and the prosecutor review it, find no valid proof of knowledge of its `r` and reject it | [2db06679...](https://stellar.expert/explorer/testnet/tx/2db066798be1c59cff312d302d85ad0135235f452ca811848c4278038c09c265), [3719aac9...](https://stellar.expert/explorer/testnet/tx/3719aac97b0e88e07ff32f1453ee5604305b8ae9f6ca0f0220a7d75533d38758) |

Warrant 1 ends `Published` with no violation; warrants 2 and 3 end
`Rejected`. The paying organization's guardian took no part in any of them.
Had the guardians approved warrant 3, its opening `S' = k*R'` would have
given `S' - t*K`, the opening of record 1. `npm run test:examples` replays
the recorded run offline: the register hashes to the anchored digest, every
record's proof of knowledge of `r` verifies, the recorded opening point of
record 1 opens it and neither of the others, and record 3 of the later
version is `R_1 + t*H` with no valid proof.

## What does not run on chain

- **Sealing and opening.** The organization seals off chain; the court
  combines two deliveries and decrypts off chain. The same holds for a
  transfer.
- **The link between a scope item and the register.** The contract never
  reads the register, as it never reads the token: its scope items are a
  32-byte reference, an index and a point
  ([INTERFACE.md](../../contracts/warrant/INTERFACE.md)). The guardians check,
  before they approve and before they deliver, that the reference is the
  organization's anchor, that the register they were shown hashes to the
  anchored digest, and that the point is that record's `R`. Warrant 2 shows
  the difference: the contract accepted it, the guardians refused it.
- **The sealer's choices.** A guardian multiplies by its share whatever point
  a record of the anchored register carries. Without more, an organization
  could make the opening of one record open another in two ways. While it
  seals, it could relate two points (`R_2 = R_1 + t*H`, with `t` known to
  it). Or, after sealing carefully and deleting every `r`, it could anchor a
  later version of the register with an extra record `R' = R_1 + t*H` (or a
  copy of `R_1`): a warrant for the extra record gives `S' = k*R'`, and
  `S' - t*K` opens record 1, while the public trail says the extra record was
  opened. The organization is one of the three guardians here, so one more
  guardian that approves is enough. The proof of knowledge of `r` stops the
  second way: the organization no longer knows `log_H R' = r_1 + t`, and
  step 9 of the recorded run shows the guardians rejecting such a warrant.
  The check that no two records share an `R` stops the copy. It cannot stop
  the first way: an organization that relates two points while it still
  knows both `r` can prove both. There, the register is only as careful as
  the organization that seals it.
- **The register itself.** Only its digest is on chain. The organization keeps
  the sealed register; it holds no secret, so it may publish it (the recorded
  run includes it).
- **The guardian command.** `npm run guardian` does not review record
  warrants: its review looks for a token transfer. Here the three guardians
  run the guardian code (its DKG, and its review with the record check in
  place of the transfer check) from separate home folders, in one process.
- **Old anchors.** The anchor is read through the RPC, which keeps
  transactions for about 7 days. The `manage_data` entry stays in the
  organization's account as ledger state, but this example does not read it
  from there, so a review after that window needs a copy of the anchor
  transaction.
- **What the trail reveals.** The revealed scope tells the public which
  record index was opened, not what the record holds. The demo prints the
  opened record because it is fictitious; in practice only the court sees it.
- **One instance per register.** If a register shared its key with a token's
  auditor key, the organization could write a transfer's `R_e` into a record,
  and a warrant for that record would open the transfer. Each register gets
  its own Warrant instance, as here.
- Testnet only, not audited, and every record is fictitious.

## Fictitious data

Three invented beneficiaries, each marked `fictitious` and named so, each
with a CPF that fails the CPF check digits on purpose, so it cannot be a real
person's number. `assertFictitious` refuses any other record, and the demo
calls it before sealing; `npm run test:examples` checks every CPF written in
this folder, the recorded run included.

## Prior work: Mandacaru

[Mandacaru, at commit 0bb5e40](https://github.com/otavioturatti/mandacaru/tree/0bb5e4031e8e06ebc8bd5c65eab7b78a3d9479ba),
is an earlier project by the same author, finished before this event (its
last commit is dated December 12, 2026): emergency aid on Stellar testnet,
paid to a fresh wallet with a Groth16 proof (Circom, BLS12-381) that the
claimant is an eligible family of the campaign, without revealing which
family. It was the author's entry to the Zero-Knowledge & Privacy track of
the Latam Caatinga Bounties. This example uses it only as the scenario and as
a reference: no code, text, keys or deployments come from it, and Mandacaru
was not changed; `npm run prior-work-check` lists every block of text the two
repositories share.

## Next step: the full version

Mandacaru makes each payment anonymous; this example makes the identity
behind a payment openable, one record per warrant. The full version would
join them: each payment would carry its beneficiary's identity sealed to the
quorum key, and the claim's proof would also prove that this ciphertext seals
the same identity the family's registry leaf commits to. Payments would stay
anonymous to everyone, and a warrant would open who received one payment,
with the same trail. That needs a new circuit and a new ceremony: Grumpkin,
the curve of the Warrant key, has native arithmetic in circuits over BN254
(the curve of the confidential token's own Noir circuits), not in
Mandacaru's Circom circuit over BLS12-381. It is not built here.
