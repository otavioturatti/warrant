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
info   = "WARRANT_RECORD_V1" || register id || K || be32(index) || R
key    = HKDF-SHA256(ikm = S, salt = R, info)
sealed = ChaCha20-Poly1305(key, nonce, record padded to 256 bytes, AAD = info)
digest = SHA-256 over the commitment of every sealed record
```

- The organization anchors the digest with one `manage_data` operation from
  its own account (name `warrant-register:<id prefix>`).
- A warrant names record `i` the way it names a transfer event:
  `tx_hash` = the anchor transaction, `event_index` = `i`, `r_e` = `R_i`.
- Each approving guardian delivers `k_i*R`, encrypted to the court's key, with
  the proof the contract can check (`challenge_item`). Two deliveries combine
  into `S = k*R`, which opens record `i`. Every record has its own `r`, so
  that `S` opens no other record.

Code: [src/records.ts](src/records.ts) (seal, open, combine, digest),
[src/anchor.ts](src/anchor.ts) (anchor and the guardians' record check),
[src/record-guardian.ts](src/record-guardian.ts) (review, approve, deliver),
[src/record-authority.ts](src/record-authority.ts) (the court's opening),
[src/beneficiary.ts](src/beneficiary.ts) (the record and the fictitious
data), [src/demo.ts](src/demo.ts) (the testnet run).

## What runs on chain

The recorded run of December 16, 2026 on testnet
([evidence/testnet-records.json](evidence/testnet-records.json)): 28
transactions, 8.2867 XLM in testnet fees, about 4 minutes.

| Step | Transaction |
|---|---|
| The OpenZeppelin v0.8.0 auditor registry (`wasm/`), only because the Warrant contract writes its key there | [489fa789...](https://stellar.expert/explorer/testnet/tx/489fa78955f0c6d6ce5738bb7bd94457fdc84dacfc45c36eca3321b63be90caf) |
| The Warrant contract, the pinned build, public trail | [29182811...](https://stellar.expert/explorer/testnet/tx/29182811b434deee0dec7ccbe81aa0f05a4dbdac2cef3dadd798d5358f777dbc) |
| The DKG, nine transactions of the guardian code; the last confirmation writes the key to the registry | [b6ce1950...](https://stellar.expert/explorer/testnet/tx/b6ce19501b8c22bfc8a66fdfd75dd84138e9ca4ebc2e5c16a31c5f8502050f97) to [af684e8d...](https://stellar.expert/explorer/testnet/tx/af684e8d1449947b274e84b8cfb63a8c86576e23d7ffa99aaccb9ed9e0e0fe7d) |
| The organization anchors the sealed register's digest | [901ff83b...](https://stellar.expert/explorer/testnet/tx/901ff83b22e694b1f38875e2ec93725071815469cbcde4cf3e4256a56a2d114c) |
| The court registers its key, with a proof of possession checked on chain | [21eb0dd0...](https://stellar.expert/explorer/testnet/tx/21eb0dd07f1e71f368bcdbd32b20f8269ace14275a4dec773c4a6584323618bf) |
| Warrant 1, for record 1 (scope sealed to the guardians and the court) | [95375239...](https://stellar.expert/explorer/testnet/tx/95375239264f359b97935531b8d28e7900b24da0958e0d61ab393feffd4e19e5) |
| The auditor endorses the court and approves | [b1607162...](https://stellar.expert/explorer/testnet/tx/b1607162fbd829861271d95f528bd2dc29ca35ef4a34289c79372a4b1328cce1), [2d40bb07...](https://stellar.expert/explorer/testnet/tx/2d40bb07ea76b276689e9b1559d92a351339d1b6446da4e1fbdef399f463d942) |
| The prosecutor endorses the court and approves | [0a80be1c...](https://stellar.expert/explorer/testnet/tx/0a80be1c22d409b6503078f10675cbabb21cf197b2c908b75661e05e8014a8fe), [bf9d9651...](https://stellar.expert/explorer/testnet/tx/bf9d96512d7dd1d78edc3dbc597d59d7f25b3a27cffd16d2c55e2bb47cefb5fa) |
| The auditor delivers; with this one delivery the court's opening is refused | [244bd33d...](https://stellar.expert/explorer/testnet/tx/244bd33de933c011c6e6e9771f24e654e4a10ccd9818917710456693d6479092) |
| The prosecutor delivers; the court opens record 1, and records 0 and 2 stay sealed | [35e52693...](https://stellar.expert/explorer/testnet/tx/35e52693c853fb642da5d8f7fe9caae5fcdaba75d8504469b44e030e40d419ee) |
| At the notice date, `reveal_scope`: one item, the anchor transaction, index 1, `R_1` | [7630752c...](https://stellar.expert/explorer/testnet/tx/7630752cb44d055d6ef458d35a674a5f0edb517390188a6f53e9cfe9b14a9f5b) |
| `publish_delivery` for both guardians | [b5701dc3...](https://stellar.expert/explorer/testnet/tx/b5701dc3b7b7285ebe5b494c60cd82a44722d175d10c5ffffa36e9647e86654d), [c0ef9e21...](https://stellar.expert/explorer/testnet/tx/c0ef9e218026e4aac9f1edcec8b9337759f5403e3413b2e4d0527cb098c3587a) |
| `challenge_item`: the contract checks the auditor's delivery proof: valid (246.2M instructions) | [ec72ad0f...](https://stellar.expert/explorer/testnet/tx/ec72ad0fb1c79b03ab2c5b9ef34d73b15f9a39fb6f6016787b5b34ddf3772e2d) |
| Warrant 2 names record 0 with a point that is not its `R`; the contract accepts it | [5d0b0b12...](https://stellar.expert/explorer/testnet/tx/5d0b0b126a7f0cf511e846fd37dc52dd01c99c575193171a5c63c85bffe0bbc6) |
| The auditor and the prosecutor review it, see the wrong point and reject it | [57b89624...](https://stellar.expert/explorer/testnet/tx/57b8962419d984bec58262398fedc9bafb05bc87ba0835a65c2a83eb79468c48), [2dcd5d56...](https://stellar.expert/explorer/testnet/tx/2dcd5d56b61791f47607cf2e66d1b17f7882eb4e99ab1d6beba1ed6c6a3ac492) |

Warrant 1 ends `Published` with no violation; warrant 2 ends `Rejected`. The
paying organization's guardian took no part in either. `npm run test:examples`
replays the recorded run offline: the register hashes to the anchored digest,
the recorded opening point of record 1 opens it and neither of the others.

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
- **The sealer's choices.** Whoever seals a record picks its `r`. An
  organization that related two records' points (`R_2 = R_1 + t*H`, with `t`
  known to it) could make the opening of one also open the other, and the
  guardians could not tell. The register is only as careful as the
  organization that seals it.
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
