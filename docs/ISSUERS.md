# Warrant for a regulated issuer

**The short answer.** For the accounts under the Warrant key, the issuer no
longer reads the amounts and balances of their confidential transfers, so it
cannot monitor those transfers continuously. That is what Warrant is for, not
a gap a later version will close. What an issuer can choose is which accounts
sit under the quorum, a standing reader of its own for the others (mixed
mode), and how it asks for openings. Testnet only; this page is not legal
advice.

## What mixed mode keeps, and what it loses

One token can have several auditor ids, and each account picks one when it
registers. The issuer keeps its own key under one id and gives another id to
the quorum.

| | Accounts under the issuer's own id | Accounts under the Warrant id |
|---|---|---|
| Amounts and balances of every confidential transfer, continuously | Yes | No: only the transfers a warrant names, up to 8 per warrant, with two guardians' approval |
| Clawback and the auditor-side disclosure proofs (D-auditor) | Yes: they need one prover holding the whole key | No ([PROTOCOL.md](PROTOCOL.md), section 11) |
| Who transacts, when, and the amounts of deposits and withdrawals | Yes: public on chain | Yes: public on chain |
| Who else can read | Whoever holds the issuer's key | Nobody alone; two colluding guardians can |

A transfer between the two groups is read by the issuer's key on its own
side: the auditor ciphertexts of each side are keyed by that side's auditor
id. On testnet, in `npm run gate:mixed`
([examples/gate](../examples/gate/README.md)), Carol, under a compliance key
registered as auditor id 1
([cbf0df6f...](https://stellar.expert/explorer/testnet/tx/cbf0df6f4d794cf5ce7c179ee2c69fb410576c7a81efb173bb5dad5528f4aa97)),
paid Bob, under the quorum
([74d0e4ae...](https://stellar.expert/explorer/testnet/tx/74d0e4aecb9af0ffe3360536191889bebaacb8977de19aac962473426cb3d059)):
the compliance key alone opened Carol's side (the amount and her balance after
it), two guardians opened Bob's side, and neither read the other's. Only that
direction ran; the reverse follows from the same format. `npm run demo`
repeats it with a compliance desk
([bb90b574...](https://stellar.expert/explorer/testnet/tx/bb90b5742e6f978eb7eda44523e665fb37b0021eb27f26116a265721db599a7c)),
and the test "testnet mixed transfer" in
[packages/core/test/testnet-vectors.test.ts](../packages/core/test/testnet-vectors.test.ts)
checks it on the recorded transfer.

**What it loses:** transfers where both sides are under the Warrant id.
Monitoring there is case by case, by design.

## Options, and what each changes

1. **Split by tier.** Retail accounts under the Warrant id; institutional,
   high-volume or higher-risk accounts under the issuer's id. The token lets
   each account choose its id at registration, and OpenZeppelin's
   specification says a deployment that must restrict that choice does it in
   its `Hooks::on_register`
   ([register](https://github.com/OpenZeppelin/stellar-contracts/blob/v0.8.0/packages/confidential/docs/protocol/operations/register.md)).
   Warrant ships no such hook. Two limits: a threshold can only use what the
   issuer sees (the customer's tier at onboarding, public deposits and
   withdrawals), since the confidential volume of a retail account is hidden
   from it; and an account's id is fixed when it registers (v0.8.0 refuses a
   second `register`), so an account that outgrows retail opens a new account
   under the issuer's id.
2. **The issuer takes one of the three seats**, as seat 1 in
   [ADOPTION.md](ADOPTION.md). It votes on every warrant and, like every
   guardian, reads each scope before approving. It does not get continuous
   monitoring. The guarantee changes: the issuer plus any one other guardian
   can open every transfer off chain, without a trace. "No single party
   reads" still holds; "the issuer cannot read without an independent party"
   holds only if the other two seats are independent of the issuer and of
   each other.
3. **The compliance desk as an authority.** Any account can register as an
   authority with a proof of possession (`npm run authority -- register`);
   two guardian endorsements activate it, and the guardians' `review` accepts
   only an authority the instance file names. The desk then files warrants on
   alerts it raises from public data (`npm run authority -- open`), each
   approved by two guardians and kept in the trail. Monitoring becomes a
   request per case, priced below.
4. **No public trail, where tipping-off rules forbid telling the customer
   ever.** `npm run operator -- deploy ... --profile br_judicial` sets
   `public_trail: false`: the contract refuses scope reveals, published
   deliveries, challenges and `LATE` flags, so a guardian's deviation is seen
   only by the guardians and the authority. Still public: that a warrant
   exists, who asked, the commitment of the legal basis, the dates, the votes and
   the delivery commitments. Tested
   (`a_profile_without_public_trail_keeps_everything_off_chain`,
   [src/test/trail.rs](../contracts/warrant/src/test/trail.rs)); not run on
   testnet.

**Tipping off, in either profile.** With the default profile the scope stays
sealed until the notice date, which the authority can move under a new order
that two guardians approve (deployments by `npm run operator` allow a notice
up to 90 days and extensions up to 30 more). The existence and timing of a
warrant are public on purpose; on a token with few transfers, timing alone
can narrow the candidates. The guardians read the scope before approving, so
they know which transfers are under investigation, and nothing in the
protocol stops one from warning the target: that duty has to be in each
guardian's contract.

## What regulation usually asks

General and not legal advice; the obligations depend on the jurisdiction and
on whether the issuer is itself a virtual asset service provider (VASP).

- **The FATF Recommendations**
  ([text](https://www.fatf-gafi.org/en/publications/Fatfrecommendations/Fatf-recommendations.html);
  [guidance for virtual assets, 2021](https://www.fatf-gafi.org/content/dam/fatf-gafi/guidance/Updated-Guidance-VA-VASP.pdf)).
  Recommendation 15 and its interpretive note put VASPs under the preventive
  measures of Recommendations 10 to 21.
- **Recommendation 10, customer due diligence**, includes ongoing due
  diligence: scrutiny of transactions over the business relationship. That is
  the continuous monitoring Warrant removes for accounts under the quorum. An
  issuer would rely on mixed mode, onboarding checks and public data for
  those accounts, a risk-based choice it has to justify to its supervisor.
- **Recommendations 20 and 21**: suspicious transaction reports, and the ban
  on tipping off the customer about them. Hence the notice date, extensions
  and `br_judicial` above.
- **Recommendation 16, the travel rule**
  ([revised in June 2025](https://www.fatf-gafi.org/en/publications/Fatfrecommendations/update-Recommendation-16-payment-transparency-june-2025.html)):
  originator and beneficiary information travels between the providers that
  serve each side, off chain. Warrant changes the auditor channel on chain,
  not that exchange, and a provider that runs a customer's wallet builds that
  customer's transfers, so it still knows them.
- **Recommendation 11, record keeping, and Recommendation 31, the powers of
  authorities to obtain records**: under Warrant the ledger keeps the records
  encrypted, and an authority obtains them per order through two guardians,
  with a trail. Whether that is fast enough is a question for the supervisor.

## What it costs on the mainnet

Estimates by `npm run costs` for Dec 16, 2026: the testnet transactions
repriced with the mainnet's settings of that day, nothing signed on the
mainnet ([COSTS.md](COSTS.md),
[costs-mainnet.json](../contracts/warrant/evidence/costs-mainnet.json)). Most
of each fee is rent, whose rate follows the network's state.

| What | Who pays | Mainnet, XLM |
|---|---|---|
| Upload the Warrant wasm, once per network, shared by every issuer | anyone | about 86.1 |
| Deploy an instance, then grant the role or bind the id, once | issuer | 0.32 to 0.35 |
| Create the key, once | guardians | 0.39 to 0.57 |
| Proof of possession (#983 registry only), once per key | two guardians | 0.23 to 0.33 |
| Register an authority, once | authority, guardians | 0.11 |
| One warrant of one transfer, no extension or violation | the authority about 0.81 to 0.90, each guardian about 0.52 | 1.85 to 1.95 |
| Move a notice date | authority, guardians | 0.15 to 0.17 |
| Keep the instance alive 30 more days | anyone | 0.05 |
| Keep the wasm alive 30 more days, shared by every instance | anyone | about 21.5 |

Users pay what they paid before: registering, depositing and transferring do
not change with Warrant.

## How to adopt

1. Read [ADOPTION.md](ADOPTION.md): the steps on an existing deployment, with
   Remura's pilot as the example, who the guardians can be, and the daily
   archive.
2. Run `npm run check-mainnet`: it reads Remura's mainnet contracts and
   simulates the one `grant_role` adoption needs, signing nothing.
3. Decide two things before that grant: which accounts go under the quorum
   (the options above), and whether the registry admin renounces, which
   rules out recovering from two lost shares; guardians can still be
   replaced, keeping the key ([KEY_LIFECYCLE.md](KEY_LIFECYCLE.md)).

Warrant runs on testnet only; `npm run check-mainnet` says that a mainnet
launch needs an external audit first.
