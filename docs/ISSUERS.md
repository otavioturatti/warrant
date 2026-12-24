# Warrant for a regulated issuer

**The short answer.** Anti-money-laundering monitoring of a customer's
transfers is done by the regulated intermediary that builds them: the
exchange, bank or custodian that runs the customer's wallet knows the amounts
whatever the auditor key. Warrant removes the issuer's own reading of the
amounts and balances of confidential transfers for the accounts under the
quorum, so the issuer cannot monitor those transfers continuously; it does not
remove the intermediary's monitoring. So put under the quorum the accounts
such an intermediary serves, and keep a standing reader of the issuer's own
for self-custodied accounts (mixed mode). That loss of the issuer's view is
what Warrant is for, not a gap a later version will close. It also loses
seizure from one account, which rules out, today, an issuer of US payment
stablecoins (below). Testnet only; this page is not legal advice.

## Which accounts go under the quorum

| | Accounts a regulated intermediary serves | Self-custodied accounts |
|---|---|---|
| Who builds the transfers, and so knows the amounts | The intermediary, which has its own anti-money-laundering duties | The holder only |
| Who monitors them if the issuer cannot | The intermediary | Nobody: the auditor key is the only other reader |
| Suggested auditor id | The Warrant id | The issuer's own id, with a standing reader |

This inverts the split this page suggested before (retail under the quorum,
institutions under the issuer's key). A risk-based approach keeps the standing
reader where nobody else watches, and an intermediary's customers, including
retail ones, are watched by the intermediary. The recorded runs still label
the account under the issuer's key "institutional" (Carol) and the accounts
under the quorum "retail" (Alice, Bob), from the earlier split; the mechanism
is the same, only the choice of accounts changes.

The token lets each account choose its id when it registers, and
OpenZeppelin's specification says a deployment that must restrict that choice
does it in its `Hooks::on_register`
([register](https://github.com/OpenZeppelin/stellar-contracts/blob/v0.8.0/packages/confidential/docs/protocol/operations/register.md)).
A rule that only intermediary-served accounts may pick the Warrant id needs
such a hook, reading a list the issuer keeps; Warrant ships no hook. An
account's id is fixed when it registers (v0.8.0 refuses a second `register`),
so an account that leaves its intermediary for self-custody opens a new
account under the issuer's id.

## What mixed mode keeps, and what it loses

One token can have several auditor ids, and each account picks one when it
registers. The issuer keeps its own key under one id and gives another id to
the quorum.

| | Accounts under the issuer's own id | Accounts under the Warrant id |
|---|---|---|
| Amounts and balances of every confidential transfer, continuously | Yes | No: only the transfers a warrant names, up to 8 per warrant, with two guardians' approval |
| Clawback and the auditor-side disclosure proofs (D-auditor) | Yes: they need one prover holding the whole key | No ([PROTOCOL.md](PROTOCOL.md), section 11) |
| Freezing the account | Yes | Yes: a token role, no auditor key (below) |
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
(in the recorded run, [38b647d7...](https://stellar.expert/explorer/testnet/tx/38b647d70acbd7f5913af862d7e98d2468198b8860b4e79fef65d91a0b0dad92)),
and the test "testnet mixed transfer" in
[packages/core/test/testnet-vectors.test.ts](../packages/core/test/testnet-vectors.test.ts)
checks it on the recorded transfer.

**What it loses:** the issuer's own view of transfers where both sides are
under the Warrant id. There the issuer asks case by case, by design, and the
intermediaries keep monitoring their customers.

## Freeze yes, seize no

What a lawful order can still get from the token for an account under the
Warrant id, read in OpenZeppelin's
[compliance specification](https://github.com/OpenZeppelin/stellar-contracts/blob/a3725b841f2209cb686e7597258b71e852c928f1/packages/confidential/docs/compliance.md)
(commit `a3725b8`, read on Dec 17, 2026):

| The order asks to | Under the Warrant id | Why |
|---|---|---|
| Freeze an account | Yes | `freeze` and `unfreeze` are gated by the token's access control and name only the account; a frozen account "cannot send, receive, deposit, or withdraw". No auditor key is involved |
| Screen addresses (sanctions lists) | Yes | The optional policy contract is asked `is_authorized` for each named account; addresses are public |
| Read the account's transfers | Per warrant | Up to 8 transfers per warrant, two guardians approve (next section) |
| Seize from one account (clawback), or burn its balance | No | Clawback needs a proof made with the auditor's secret key (the circuit's constraint CB1, "auditor key ownership"): "Neither party can act alone: the admin cannot produce the proof, and the auditor cannot pass the admin gate." Nobody holds the quorum's key, and a clawback at the underlying asset "drains the pool as a whole and debits every holder" |

These are the token admin's powers, the issuer's, outside what Warrant
guarantees ([THREAT_MODEL.md](THREAT_MODEL.md), "Registry admin").

Freezing needs the compliance configuration set at deployment and a holder of
the freezer role; Remura's mainnet token lists the roles `freezer` and
`config_manager` in the read `npm run check-mainnet` recorded on Dec 16, 2026
([fixtures/mainnet/remura.json](../fixtures/mainnet/remura.json)).

## US payment stablecoins: not today

The US GENIUS Act lets a permitted issuer issue payment stablecoins "only if
the issuer has the technological capability to comply, and will comply, with
the terms of any lawful order"
([Sec. 4(a)(6)(B)](https://www.govinfo.gov/content/pkg/PLAW-119publ27/pdf/PLAW-119publ27.pdf#page=12)),
and defines a lawful order as one that "requires a person to seize, freeze,
burn, or prevent the transfer of payment stablecoins issued by the person" and
"specifies the payment stablecoins or accounts subject to blocking with
reasonable particularity"
([Sec. 2(16)](https://www.govinfo.gov/content/pkg/PLAW-119publ27/pdf/PLAW-119publ27.pdf#page=3)).
A foreign issuer whose stablecoin is offered in the United States needs the
same capability (Sec. 3(b)(2) and Sec. 8(a)(1)). The FinCEN and OFAC
[proposed rule of Apr 10, 2026](https://www.govinfo.gov/content/pkg/FR-2026-04-10/html/2026-06963.htm)
restates it.

Under a Warrant id the issuer keeps the freeze and the transfer block (table
above), but loses seizure and the burning of one account's balance, which go
through the clawback proof only the whole key can make. A lawful order can
name any account, so keeping some accounts under the issuer's own id (mixed
mode) does not cover the others. As Warrant stands, an issuer under the Act
cannot put accounts under a Warrant id.

The first fit is issuers outside that regime: tokenized real-world assets,
and issuers outside the United States whose tokens are not offered there.
Remura's pilot is the first deployment we found; whether it falls under the
Act is a legal question this page does not answer. Clawback under a warrant,
two guardians making the proof without assembling the key, is future work and
is not designed yet.

## Orders name an account and a period

An order for financial records usually names an account and a period, not a
list of transfers. A warrant names up to 8 transfers (`MAX_ITEMS` in
[types.rs](../contracts/warrant/src/types.rs)). What works today: who
transacts and when is public, so the authority lists that account's transfers
in the period from the token's events (the daily archive keeps them past the
RPC's 7 days) and opens one warrant per 8 of them
(`npm run authority -- open --tx <hash> --tx ...`), each with the same order
text sealed to the guardians. Two guardians review and approve each one, and
each costs its own fees (one transfer: an estimated 1.85 to 1.98 XLM on the
mainnet), so six months of an active account can mean dozens of warrants. In
`review` a guardian sees each scoped transfer's ledger, sender and recipient
next to the order text; nothing checks automatically that the scope is
exactly that account's transfers in that period.

Not built: a command that splits an order by account and period into
warrants, and a review check that the scope matches the order. A later
contract version could take a scope defined by account and period, which the
guardians would check against the archive; that is a new build and a new
instance.

## Options, and what each changes

1. **Split by who monitors**, as above: accounts a regulated intermediary
   serves under the Warrant id, self-custodied accounts under the issuer's id.
   A threshold can only use what the issuer sees (the customer's
   intermediary at onboarding, public deposits and withdrawals), since the
   confidential volume of an account under the quorum is hidden from it.
2. **The issuer takes one of the three seats.** This departs from the seats in
   [ADOPTION.md](ADOPTION.md) and the terms in [GUARDIAN-TERMS.md](GUARDIAN-TERMS.md),
   which ask for three guardians outside the issuer's team. It votes on every warrant and, like every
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
5. **A seat for the supervisor.** The three guardian cards are chosen at
   deployment, so an instance can seat the issuer's compliance officer (with the cost of option 2), the
   supervisor and one independent organization, with the default profile and
   no code change; it was not run. Neither the issuer nor the supervisor alone
   opens anything; the two together open a transfer through a warrant, which
   matches access the law may already give a supervisor (in Brazil, bank
   secrecy "não pode ser oposto ao Banco Central do Brasil", cannot be
   invoked against the central bank, when it supervises:
   [Complementary Law 105 of 2001](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp105.htm),
   art. 2, paragraph 1). The independent seat reads every warrant filed
   through the contract and its trail. What it cannot see: like any two
   guardians, the issuer and the supervisor can also combine their shares off
   chain and read everything without a trace.

**Tipping off, in either profile.** With the default profile the scope stays
sealed until the notice date, which the authority can move under a new order
that two guardians approve (deployments by `npm run operator` allow a notice
up to 90 days and extensions up to 30 more). The existence and timing of a
warrant are public on purpose; on a token with few transfers, timing alone
can narrow the candidates. The guardians read the scope before approving, so
they know which transfers are under investigation, and nothing in the
protocol stops one from warning the target: that duty has to be in each
guardian's contract.

## What a guardian checks, and where guardians sit

**A guardian checks an order; it does not overrule a judge.** Its `review`
shows who asks, the order text sealed to it, the scoped transfers and the
dates, and it should refuse what is not a valid order: an authority it cannot
identify, a text that does not match its commitment, a scope beyond the order,
dates outside it. Refusing a valid order is not its role, and in many places
it is an offence (in Brazil, disobeying a legal order of a public official,
[Penal Code](https://www.planalto.gov.br/ccivil_03/decreto-lei/del2848compilado.htm),
art. 330). Two guardians who refuse a valid order block it on chain, and that
refusal is public.

**Seats within reach of the issuer's courts.** Guardians in different
jurisdictions are harder to compel together, but then every valid order needs
cooperation between courts; Concordium's documentation, for example, has the
authority obtain "a court order from the legal jurisdiction of the Privacy
Guardian"
([identity disclosure](https://docs.concordium.com/en/mainnet/learn/identity/identity-disclosure-processes.html);
[archived copy](https://web.archive.org/web/20260313175822/https://docs.concordium.com/en/mainnet/docs/protocol/identity-disclosure-processes.html)).
Independence comes from separate organizations with no reporting line between
them. Keep at least two seats within reach of the courts of the issuer's
country, so that two guardians can answer an order there, and say the cost:
two guardians under one jurisdiction can be compelled together, and can also
collude.

## If the guardians do not answer

The court's order binds the issuer, which under a Warrant key can no longer answer it alone. If one guardian fails, the
third can approve and deliver in its place before the warrant expires, and any two can replace it. If two fail, nobody
opens anything under that key: not the issuer, and not the court. What is left is the holder's own wallet, which reads
its own transfers, and the intermediary's records. So the issuer should have the duty to answer, the response times
and the penalties in the guardians' contracts ([GUARDIAN-TERMS.md](GUARDIAN-TERMS.md)), and should tell its supervisor before adopting. No
such contract has been signed or tested.

## Personal data in the trail

In the default profile an approved warrant ends in public: at the notice date the scope (which transfers) goes on
the ledger for good, and the text of the order, with its salt, goes in the instance file, outside the contract. An order
often names the case and the person. Under data protection law (the GDPR, Brazil's LGPD) that is a real problem: a
ledger cannot erase, and the scope ties an account to an order. What an issuer can do today:

- File a text that identifies the order (court, number, date) and no person; send the order itself to the
  guardians by another channel. The contract holds only a salted commitment of the text.
- Deploy with `public_trail: false`: no scope and no text are published. The price is the public penalty: a guardian's
  deviation is then not recorded on chain.

Not built: publishing a redacted text that still opens the commitment. No lawyer has reviewed any of this.

## What regulation usually asks

General and not legal advice; the obligations depend on the jurisdiction and
on whether the issuer is itself a virtual asset service provider (VASP).

- **The FATF Recommendations**
  ([text](https://www.fatf-gafi.org/en/publications/Fatfrecommendations/Fatf-recommendations.html);
  [guidance for virtual assets, 2021](https://www.fatf-gafi.org/content/dam/fatf-gafi/guidance/Updated-Guidance-VA-VASP.pdf)).
  Recommendation 15 and its interpretive note put VASPs under the preventive
  measures of Recommendations 10 to 21.
- **Recommendation 10, customer due diligence**, includes ongoing due
  diligence: scrutiny of transactions over the business relationship. For an
  account an intermediary serves, that scrutiny is the intermediary's, and it
  continues under Warrant; what Warrant removes is the issuer's own
  continuous view. For self-custodied accounts, keep the issuer's reader:
  nobody else sees their amounts. The split is a risk-based choice the issuer
  has to justify to its supervisor.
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

Estimates by `npm run costs` for Dec 20, 2026: the testnet transactions
repriced with the mainnet's settings of that day, nothing signed on the
mainnet ([COSTS.md](COSTS.md),
[costs-mainnet.json](../contracts/warrant/evidence/costs-mainnet.json)). Most
of each fee is rent, whose rate follows the network's state.

| What | Who pays | Mainnet, XLM |
|---|---|---|
| Upload the Warrant wasm, once per network, shared by every issuer | anyone | about 110.4 |
| Deploy an instance, then grant the role or bind the id, once | issuer | 0.32 to 0.35 |
| Create the key, once | guardians | 0.45 to 0.85 |
| Proof of possession (#983 registry only), once per key | two guardians | 0.23 to 0.33 |
| Register an authority, once | authority, guardians | 0.11 to 0.12 |
| One warrant of one transfer, no extension or violation | the authority about 0.81 to 0.91, each guardian about 0.53 | 1.85 to 1.98 |
| Move a notice date | authority, guardians | 0.16 to 0.18 |
| Keep the instance alive 30 more days | anyone | 0.05 |
| Keep the wasm alive 30 more days, shared by every instance | anyone | about 27.6 |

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
