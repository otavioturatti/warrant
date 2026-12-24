# Adopting Warrant: a guide for issuers

For an issuer of an OpenZeppelin confidential token that wants to tell its
users: no single party here reads new transfers, and a court order opens only
the transfers it names, with two of three guardians, and leaves a trail. Each
opening also reveals the sender's balance right after the transfer, with its
blinding factor, and transfers made before adoption stay readable by the old
key. Testnet only. The profiles below are examples, not legal advice.

## What changes, and for whom

- **Users**: nothing. Same accounts, same SDK, same fees. New transfers are
  encrypted to the quorum's key instead of the issuer's single auditor key.
- **The issuer**: can no longer read new transfers between accounts under that id.
  Accounts that need a standing reader go under another auditor id (mixed
  mode).
- **An authority** files a warrant with `npm run authority`, and receives,
  for each transfer it names and no other, what OpenZeppelin's auditor format
  holds: the amount, the sender's balance right after it with its blinding,
  and the blinding of the transfer commitment.

## Who can be the guardians

Any two guardians open one transfer under a warrant; one alone opens nothing.
Two guardians who collude outside the contract can read everything without a
trace (`docs/THREAT_MODEL.md`), so the three seats are worth exactly as much as
their independence. Choose three organizations with no reporting line between
them or to the issuer ([GUARDIAN-TERMS.md](GUARDIAN-TERMS.md)), and at least two within reach of the issuer's
courts, so a valid order needs no foreign court; two seats under one
jurisdiction can also be compelled, or collude, together. A guardian checks an
order's authenticity; it does not overrule a judge ([ISSUERS.md](ISSUERS.md)).
For example:

| Seat | Example profile | Why this seat |
|---|---|---|
| 1 | A law firm in the issuer's country, not its counsel | Reads orders for a living |
| 2 | An independent custodian or external audit firm | Runs key ceremonies professionally; answers to its own auditors, not to the issuer |
| 3 | A seat on the users' side: a digital-rights organization or a university security lab | No commercial interest in opening; checks the order's authenticity, scope and dates |

What a guardian does: creates its card once (`npm run guardian -- init`),
takes part in the key ceremony, and for each warrant reviews it
(`npm run guardian -- review <id>`: who asked, the legal basis, the dates,
and every scoped transfer checked against the chain) before approving or
rejecting. A guardian that slips an item outside the scope into its delivery
is recorded as a violation at publication and suspended; one that publishes an
invalid proof can be challenged by anyone (`challenge_item`) with the same
result. Only the official delivery is covered: a leak through a side channel
is not seen. The share is a file on the guardian's computer
(`packages/guardian/README.md`).

## Who pays, and how much

Testnet fees paid on Dec 16 and 20, 2026, and the mainnet estimate of
`npm run costs` for Dec 20, signing nothing ([docs/COSTS.md](COSTS.md)).
Most of each fee is storage rent, whose rate follows each network's state.

| What | Who pays | Testnet, XLM | Mainnet, XLM |
|---|---|---|---|
| Upload the wasm, once per network | anyone | 20.74 to 49.78 | about 110.4 |
| Deploy, then grant the role or bind, once | issuer | 0.72 to 1.23 | 0.32 to 0.35 |
| Create the key, once | guardians | 1.04 to 4.00 (once 707.25) | 0.45 to 0.85 |
| One warrant of one transfer, no extension or violation | authority, two guardians | 4.12 to 7.80 | 1.85 to 1.98 |
| Move a notice date | authority, two guardians | 0.87 | 0.16 to 0.18 |
| `challenge_item` | anyone | 0.008 | 0.008 |
| Instance alive 30 more days without calls | issuer (anyone may) | 0.22 to 0.40 | 0.05 |
| Wasm alive 30 more days, shared by every instance | anyone | 213.21 (computed, current wasm) | about 27.6 |

Per honest warrant in the Dec 20 demo, the authority paid about 5.69 XLM,
each guardian about 1.05 XLM.

## Clawback and mixed mode

Accounts under a Warrant key lose clawback and the auditor-side disclosure
proofs (D-auditor), whose circuits need one prover holding the whole key, and
continuous monitoring, which needs a standing reader. An issuer that needs
them registers those accounts under another auditor id of the same token,
with a standing key: **mixed mode**. Self-custodied accounts keep a compliance reader;
accounts that a regulated intermediary serves and monitors sit behind
warrants. Freezing needs no auditor key. `npm run demo` shows it
with a compliance desk ([ISSUERS.md](ISSUERS.md)).

## Judicial secrecy: notice date and extension

Each warrant carries a **notice date**, within the bounds the instance fixes
at deployment (`min_notice`, `max_notice`). Until then the scope and the
order's text stay sealed to the guardians: the chain shows only that a
warrant exists, a salted commitment of its legal basis, its dates and the
votes. For more time the authority asks for an **extension** under a new
order (`npm run authority -- extend`); two guardians must approve the same
new date and order commitment, capped by `max_extension`. At the notice date
the scope, the deliveries and the order texts are published, and the
contract records any violation. A dishonest guardian can still warn the
target ([THREAT_MODEL.md](THREAT_MODEL.md)). If nobody publishes, anyone can record the warrant as `LATE`.

Regimes whose tipping-off rules forbid ever telling the customer need an
instance without a public trail (`public_trail: false`):
`npm run operator -- deploy ... --profile br_judicial`.
The contract then refuses scope reveals, published deliveries, challenges and
`LATE` flags, so a deviation is seen only by the guardians and the authority.

## The daily archive

Guardians check each scoped transfer against the token's events, and the
testnet RPC keeps events for about 7 days. Run `npm run archive` daily (from
cron): it appends the token's new events, each with its signed envelope, to a
file chained by SHA-256 (`reference/archive/<token>.json` for the reference
instance), which `review` and `npm run verify -- --archive` read for older
transfers. A day missed more than a week back is a gap it cannot fill.

## Adopting on an existing deployment (the Remura example)

Remura, the confidential USDC pilot of the company Remi, runs contracts that
its README identifies as OpenZeppelin v0.8.0; Warrant's testnet stack uses the
same bytes. Auditor key 0 is held by Remura.
`npm run check-mainnet` reads them (signing nothing): the wasm hashes, the
registry's 2-of-3 multisig admin, and a simulated `grant_role`.

1. Three guardians send their cards (`npm run guardian -- init`).
2. The operator deploys a Warrant instance for the registry, auditor id 0 and
   the three cards (`npm run operator -- deploy`).
3. The registry admin signs one transaction: `grant_role` of `manager` to the
   Warrant contract.
4. The guardians run the key ceremony with `npm run guardian`. The last
   confirmation makes the contract call `rotate_key` on auditor id 0 with the
   group key (or `finalize_key` writes it if the role arrives later).
5. From that ledger on, **future transfers** of the accounts under id 0 are
   encrypted to the quorum. Transfers made before adoption stay readable by the
   old key, which Remura should retire; Warrant cannot change that.
6. Start the daily archive.

With the v0.8.0 registry the admin can still re-grant `manager` and rotate the
key back; `npm run verify -- --watch` reports it, and the admin can renounce ([KEY_LIFECYCLE.md](KEY_LIFECYCLE.md)).
With the registry from our fix for OpenZeppelin #983
([upstream/openzeppelin-983](../upstream/openzeppelin-983/README.md)), a
proposal, not an OpenZeppelin release, the manager instead binds the id to the
Warrant contract once (`bind_auditor`) and the guardians prove possession of
the key without assembling it.
