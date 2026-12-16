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
- **The issuer**: can no longer read new transfers under that auditor id.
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
them, ideally under different jurisdictions, each on its own computer. One
illustrative arrangement:

| Seat | Example profile | Why this seat |
|---|---|---|
| 1 | The issuer's compliance officer | Knows the accounts and the regulator; alone it opens nothing |
| 2 | An independent custodian or external audit firm | Runs key ceremonies professionally; answers to its own auditors, not to the issuer |
| 3 | A seat on the users' side: a law firm, a digital-rights organization or a university security lab | No commercial interest in opening; checks the legal basis and the dates before approving |

What a guardian does: creates its card once (`npm run guardian -- init`),
takes part in the key ceremony, and for each warrant reviews it
(`npm run guardian -- review <id>`: who asked, the legal basis, the dates,
and every scoped transfer checked against the chain) before approving or
rejecting. A guardian that slips an item outside the scope into its delivery
is recorded as a violation on chain and suspended; one that publishes an
invalid proof can be challenged by anyone (`challenge_item`) with the same
result. Only the official delivery is covered: a leak through a side channel
is not seen. The share is a file on the guardian's computer
(`packages/guardian/README.md`).

## Who pays, and how much

Measured on the testnet on Dec 16, 2026 ([docs/COSTS.md](COSTS.md) has each
transaction). Mainnet fees were not measured; mainnet sets its own rent rates.

<!-- NUMBERS:costs -->
| What | Who pays | XLM on testnet | How often |
|---|---|---|---|
| Upload the Warrant wasm, if nobody on the network has yet | anyone | 20.7433726 | once per network |
| Deploy the Warrant contract and grant it the manager role | issuer | 0.5919949 | once |
| Create the quorum key | the three guardians | 1.0523448 | once per key |
| One warrant of one transfer, no extension, no violation | authority about 3.02, each of two guardians about 0.55 | 4.1295639 | per warrant |
| Move the notice date: the request and two votes | authority and two guardians | 0.4345613 | per extension |
| `challenge_item` on one published proof | anyone | 0.0079034 | per challenge |
| Keep the instance alive 30 more days | issuer (anyone may) | 0.2160146 | every 30 days without calls |
| Keep the wasm alive 30 more days | anyone; shared by every instance of the build | 89.0262706 | every 30 days |
<!-- /NUMBERS -->

Almost all of each fee is storage rent. The wasm's rent is shared by every
instance of the build; anyone may renew it, else the first write under 15
days left pays it.

## Clawback and mixed mode

Accounts under a Warrant key lose clawback and the auditor-side disclosure
proofs (D-auditor), whose circuits need one prover holding the whole key, and
continuous monitoring, which needs a standing reader. An issuer that needs
them registers those accounts under another auditor id of the same token,
with a standing key: **mixed mode**. Institutional accounts keep a compliance reader; retail
accounts sit behind warrants. `npm run demo` shows it with a compliance
desk.

## Judicial secrecy: notice date and extension

Each warrant carries a **notice date**, within the bounds the instance fixes
at deployment (`min_notice`, `max_notice`). Until then the scope stays sealed:
the chain shows only that a warrant exists, the hash of its legal basis, its
dates and the votes. If the investigation needs more time, the authority asks
for an **extension** under a new order (`npm run authority -- extend`); only
the order's hash goes on chain, two guardians must approve the same new date
and hash, and the total is capped by `max_extension`. At the notice date the
scope and the deliveries are published, and the contract records any
violation. If nobody publishes, anyone can record the warrant as `LATE`.

Regimes whose tipping-off rules forbid ever telling the customer need an
instance without a public trail (`public_trail: false`):
`npm run operator -- deploy ... --profile br_judicial`<!--DEPENDS:f5-code-->.
The contract then refuses scope reveals, published deliveries, challenges and
`LATE` flags, so a deviation is seen only by the guardians and the authority.

## The daily archive

Guardians check each scoped transfer against the token's events, and the
testnet RPC keeps events for about 7 days. Run `npm run archive` daily
(from cron): it appends the token's new events, with the signed
envelope of each transfer, to a file chained by SHA-256 (for the reference
instance, `reference/archive/<token>.json`, fetched by `git pull`). The guardian's `review` and `npm run verify -- --archive` read it for
older transfers and check each one against its signed transaction. A day
missed more than a week back is a gap the archive reports and cannot fill.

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
key back; `npm run verify -- --watch` reports it, and the admin can renounce.
With the registry from our fix for OpenZeppelin #983
([upstream/openzeppelin-983](../upstream/openzeppelin-983/README.md)), the
manager instead binds the id to the Warrant contract once (`bind_auditor`),
and the quorum proves possession of the key without assembling it
(`npm run demo:pop`). That fix is a proposal, not an OpenZeppelin release.
