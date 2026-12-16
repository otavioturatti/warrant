# Adopting Warrant: a guide for issuers

For an issuer or operator of an OpenZeppelin confidential token who wants to
tell its users "nobody here reads your history alone; a court order opens only
the transfers it names, with two of three guardians, and leaves a trail".
Testnet only today. The profiles below are examples, not legal advice.

## What changes, and for whom

- **Users**: nothing. Same accounts, same SDK, same fees. New transfers are
  encrypted to the quorum's key instead of the issuer's single auditor key.
- **The issuer**: can no longer read transfers under that auditor id alone.
  Accounts that need a standing reader go under another
  auditor id (mixed mode, below).
- **An authority** files a warrant with `npm run authority`, and receives the
  opening of exactly the transfers it names.

## Who can be the guardians

Any two guardians open one transfer under a warrant; one alone opens nothing.
Two guardians who collude outside the contract can read everything without a
trace (`docs/THREAT_MODEL.md`), so the three seats are worth exactly as much as
their independence. Choose three organizations with no reporting line between
them, ideally under different jurisdictions, each on its own computer. One
illustrative arrangement:

| Seat | Example profile | Why this seat |
|---|---|---|
| 1 | The issuer's compliance officer | Knows the accounts and the regulator; alone it opens nothing, so the issuer no longer holds a universal key |
| 2 | An independent custodian or external audit firm | Already runs key ceremonies and keeps keys professionally; answers to its own auditors, not to the issuer |
| 3 | A seat on the users' side: a law firm, a digital-rights organization or a university security lab | No commercial interest in opening; checks the legal basis and the dates before approving |

What a guardian does: creates its card once (`npm run guardian -- init`),
takes part in the key ceremony, and for each warrant reviews it
(`npm run guardian -- review <id>`: who asked, the legal basis, the dates,
and every scoped transfer checked against the chain) before approving or
rejecting. A guardian that slips an item outside the scope into its delivery
is recorded as a violation on chain and suspended; one that publishes an
invalid proof can be challenged by anyone (`challenge_item`) with the same
result.

## Who pays, and how much

Measured on the Stellar testnet on Dec 16, 2026 (every figure, with its
transaction, is in [docs/COSTS.md](COSTS.md)). Mainnet fees were not measured:
the resource model is the same, but mainnet sets its own rent rates.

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

Almost all of each fee is rent for storage. The issuer's recurring cost is
keeping its instance alive; the wasm's rent is shared by every instance of the
same build, so whoever deploys first can carry it and anyone may renew it
(else the first write under 15 days left renews it, paid by its sender).

## Clawback and mixed mode

Accounts under a Warrant key lose three things a single key gives: clawback,
the auditor-side disclosure proofs (D-auditor) and continuous monitoring.
Those OpenZeppelin circuits need one prover holding the whole key, and here
nobody holds it. An issuer that needs them for some accounts registers those
accounts under another auditor id of the same token, with a standing key:
**mixed mode**. Institutional accounts keep a compliance reader; retail
accounts sit behind warrants. It ran on testnet, and `npm run demo` shows it
with a compliance desk that reads its own account's side of a transfer and
nothing else.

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

Regimes that forbid ever telling the customer need an instance without a
public trail. The contract accepts such a profile (`public_trail: false`),
but the operator command does not offer it yet, and without a public trail a
deviation is seen only by the guardians and the authority.

## The daily archive

Guardians check each scoped transfer against the token's events, and the
testnet RPC keeps events for about 7 days. Run `npm run archive` daily
(from cron): it appends the token's new events, with the signed
envelope of each transfer, to a file chained by SHA-256 (for the reference
instance, `reference/archive/<token>.json`, which guardians get with
`git pull`). The guardian's `review` and `npm run verify -- --archive` read it for
older transfers and check each one against its signed transaction. A first
run over one demo token's 7-day window took 4 s (15 events). A day missed
more than a week back is a gap the archive reports and cannot fill.

## Adopting on an existing deployment (the Remura example)

Remura's confidential USDC pilot runs the OpenZeppelin v0.8.0 contracts, byte
for byte the ones Warrant runs on testnet, with auditor key 0 held by Remura.
`npm run check-mainnet` reads them (signing nothing): the wasm hashes, the
registry's 2-of-3 multisig admin, and a simulated `grant_role`.

1. Three guardians send their cards (`npm run guardian -- init`).
2. The operator deploys a Warrant instance for the registry, auditor id 0 and
   the three cards (`npm run operator -- deploy`).
3. The registry admin signs one transaction: `grant_role` of `manager` to the
   Warrant contract. Nothing else of the issuer's setup changes.
4. The guardians run the key ceremony with `npm run guardian`. The last
   confirmation makes the contract call `rotate_key` on auditor id 0 with the
   group key (or `finalize_key` writes it if the role arrives later).
5. From that ledger on, **future transfers** of the accounts under id 0 are
   encrypted to the quorum. Past transfers stay readable by the old key, which
   Remura should retire.
6. Start the daily archive.

With the v0.8.0 registry the admin can still re-grant `manager` and rotate the
key back; `npm run verify -- --watch` reports it, and the admin can renounce.
With the registry from our fix for OpenZeppelin #983
([upstream/openzeppelin-983](../upstream/openzeppelin-983/README.md)), the
manager instead binds the id to the Warrant contract once (`bind_auditor`),
and the quorum proves possession of the key without assembling it
(`npm run demo:pop`). That fix is a proposal, not an OpenZeppelin release.
