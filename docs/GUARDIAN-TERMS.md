# Guardian terms: a proposal

**This is a proposal for discussion. No guardian has signed it, and no
guardian of any Warrant instance is paid.** It sketches what an agreement
between an issuer and each of its three guardians could say. The figures are
ranges we propose as a starting point, not market prices we measured. Not
legal advice.

## Who can be a guardian

- A person or an organization outside the issuer's team, with no stake in the
  issuer, its token or the project that built the instance.
- No reporting line to the issuer or to another guardian, and not in the same
  corporate group as another guardian. Two guardians who collude can open
  everything ([THREAT_MODEL.md](THREAT_MODEL.md)), so the three seats are
  worth what their separation is worth.
- At least two seats within reach of the courts of the issuer's country
  ([ISSUERS.md](ISSUERS.md), "Seats within reach of the issuer's courts").
- Free to take the seat under its own professional rules. An audit firm that
  audits the issuer may not be; we have not checked those rules.
- Able to run `npm run guardian` on a computer it controls, and to read a
  court order in the issuer's language.

The reference instance on testnet had the author of Warrant as guardian 1
until Dec 23, 2026, when a person from outside the project took the seat
([EVIDENCE.md](EVIDENCE.md), section 21). The author chose the three guardians, and two of
them are the author's friends: it shows three people on three computers, not
this agreement.

## What a guardian does

Once: create its card (`npm run guardian -- init`) and take part in the key
ceremony. For each warrant: `review` it (who asks, the order sealed to it, the
scoped transfers, the dates), then `approve` or `reject` (an opening shows the
amount and the sender's balance right after the transfer), deliver its partial
when it approves, and publish its delivery at the notice date. Now and then:
vote on a notice date extension, or on a replacement of the guardians.

## Pay

A review means reading an order, checking that the authority is the one the
instance names, that the scope matches the order and that the dates fit, then
voting. We assume one to three hours of a compliance professional's time per
court order. The fee is per order, not per warrant: an order that names an
account over a long period becomes one warrant per 8 transfers
([ISSUERS.md](ISSUERS.md)), but its text is read once. From that assumption:

| Item | Proposed range | Why |
|---|---|---|
| Readiness fee, per seat, monthly | US$500 to 2,000 | Keeps the computer, the keystore and the backup in order, and someone reachable within the response times below, even in a month with no warrant |
| Fee per court order reviewed, per seat | US$200 to 1,000 | One to three hours at a professional rate, whether the guardian approves or refuses, and however many warrants the order becomes; hours beyond three at the same rate |
| Key ceremony or replacement of guardians | one to two order fees | A few steps over a day or two |
| Network fees | paid by the issuer | About 0.53 XLM per guardian for one warrant on the mainnet, estimated ([COSTS.md](COSTS.md)) |

**What these ranges rest on.** They began as our estimate. On Dec 26, 2026 we compared the
monthly fee with public prices for holding one part of a multi-party key, the closest paid
role we found:

| Who | Per person, per month |
|---|---|
| Signers of SSV's multisig committee ([2022](https://forum.ssv.network/t/multisig-committee-formation/781)) | US$1,000, in tokens |
| Signers in Compound's proposal 510 ([Oct 2025 to end of 2026](https://tally.xyz/gov/compound/proposal/510)); two firms gave up theirs | US$1,500 |
| Members of Arbitrum's Security Council ([2025](https://forum.arbitrum.foundation/t/discussion-improving-the-arbitrum-security-council/29907)) | US$5,000, in tokens |

A service that only stores something costs far less: software escrow starts at US$1,595 a
year ([EscrowTech](https://www.escrowtech.com/software-escrow-fees/)). These signers approve
transactions; none of them reads a court order. For the fee per order we found no
comparable price: it is still only our assumption of hours.

The issuer pays, as it pays a custodian or an auditor. The fee must not depend
on the decision: a guardian paid more for approving has a reason to approve.

## Response times

The contract already sets the windows; the agreement only has to fit inside
them.

| Step | What the contract does | Proposed duty |
|---|---|---|
| Review and vote on a warrant | Votes and deliveries are refused after the warrant's `expires_at`, which the authority sets | Vote and deliver within two business days, or within `expires_at` if it is sooner; say at once when it cannot |
| Key ceremony and replacement steps | Each step has a one-day window (`DKG_STEP_WINDOW`, `DKG_ANSWER_WINDOW`); a silent guardian can be disqualified or the replacement cancelled | Act within 12 hours of each step |
| Publication at the notice date | After `notice_at` plus the grace fixed at deployment, anyone can record the warrant as `LATE`, naming the guardians that did not publish | Publish before the grace ends; `npm run guardian -- next`, left waiting, does it |
| Extension of a notice date | Two guardians must approve the same new date and order | Same as a warrant |

## Liability and insurance

- The contract records some failures objectively: an item outside the scope
  (`OutOfScope`), under another transfer's point (`WrongPoint`) or with a bad
  proof (`BadProof`) becomes a violation on chain and suspends the guardian.
  The agreement can tie a penalty or termination to such a record.
- A leak through a side channel (a share or a partial handed over outside the
  contract) leaves no trace, and warning the target of an investigation is
  stopped only by contract ([THREAT_MODEL.md](THREAT_MODEL.md)). Those duties
  need confidentiality clauses and their own evidence.
- A guardian checks an order; it does not overrule a judge. Refusing a valid
  order can be an offence ([ISSUERS.md](ISSUERS.md)). The agreement should
  say what the guardian checks and that refusing an invalid order is not a
  breach.
- Proposed: liability capped at a multiple of the yearly fees, except for
  intent or gross negligence, and professional indemnity or cyber insurance
  for each seat. Whether insurers cover a key share is an open question.

## Custody of the share

What the repository does today ([packages/guardian](../packages/guardian/README.md)):

- The share and the guardian's identity are encrypted at rest, with the data
  key held by the system keystore (Windows DPAPI, the macOS keychain, the
  Linux Secret Service) or a passphrase where none answers.
- `npm run guardian -- backup <file>` writes a copy sealed with a passphrase,
  and `restore` moves it to another computer.

What is missing, and what the agreement could ask for once it exists:

- A protector backed by a hardware security module or a cloud key service for
  the data key. The interface for it exists; no such protector is built. Even
  with one, the share is used in the computer's memory when a partial is
  computed.
- A written backup policy: a copy offline, the passphrase kept apart from it,
  and a test restore once a year.
- A dedicated computer or account for the guardian command. Malware running
  as the guardian's own account can read the share
  ([REFERENCE.md](REFERENCE.md#limits-stated-plainly), item 4).

## Change and exit

- Any two guardians can replace the third while the key stays the same: the
  current guardians deal their shares to the new set, and the contract checks
  each dealer and each new guardian's proof that it holds its share
  ([PROTOCOL.md](PROTOCOL.md), section 15).
- Proposed: 60 days' notice to leave, and taking part in the replacement
  before the last payment.
- A guardian that left still holds its old share, and with another old share
  it can open everything under the key ([KEY_LIFECYCLE.md](KEY_LIFECYCLE.md)).
  The agreement can require it to delete the share and say so in writing;
  nobody can verify the deletion.

## Conflict of interest

- Declare, before joining, any relationship with the issuer, the other
  guardians or an authority that files warrants, and update it.
- Abstain from a warrant that concerns itself, a client or a related party.
  Abstaining is not voting; the other two guardians must then both approve.
- No trading in the token, or in assets whose price an investigation could
  move, while a warrant it has seen is sealed.
