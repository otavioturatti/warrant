# Who would adopt Warrant, why now, and at what cost

The evidence behind the README's market sections, with what counts against it. Not legal advice.
No issuer has adopted Warrant and none has told us it would.

## The first customer we have in mind

The issuer of a tokenized real-world asset (a fund share, a bond) on Stellar whose holders are served by
regulated intermediaries, and that wants transfer amounts hidden from the public. The intermediary builds each
of its customers' transfers, so it knows the amounts and monitors them; the issuer needs an amount only when a
court, a supervisor or an auditor asks for one. That is the case Warrant fits. It fits worse:

- **A payment stablecoin offered in the US**, which cannot adopt it as it stands (below).
- **A stablecoin elsewhere.** The FATF's report of Mar 3, 2026 on stablecoins and unhosted wallets lists, among good
  practices, issuers being able "to freeze, burn or withdraw stablecoins in the secondary market"
  ([summary by A&O Shearman](https://finreg.aoshearman.com/fatf-targeted-report-on-stablecoins-and-unhosted-wallets); we
  read summaries, not the report). Freezing works under a Warrant key; burning from one account does not.
- **Self-custodied accounts**, which nobody but the issuer monitors: those stay under the issuer's own key.

## Where OpenZeppelin points the other way

For regulated assets, OpenZeppelin also ships a "permissioned profile": "the configuration for regulated assets whose
issuer must see every balance and may have to enforce rules on them" ([compliance.md, "Permissioned Profile"](https://github.com/OpenZeppelin/stellar-contracts/blob/89e8dc88342989156c62485611f6f27ed7c173b1/packages/confidential/docs/compliance.md#permissioned-profile)).
Its compliance service "holds the designated auditor key and therefore decrypts every operation", every account is bound
to that one auditor, and it requires clawback. That is the opposite of Warrant, and an issuer that needs it should use it.
Warrant is for the issuer that does not want, or may not have, that sight. What such an issuer gives up:

- **Seizing** from one account, and **recovery** of the balance of a holder who lost its key: in that profile the auditor
  builds both proofs with the whole key.
- **Rules on hidden balances** (a holding limit, a payout in proportion to holdings). Addresses stay public, balances do
  not: the intermediaries would have to report them. We have not built or tested that.

How many issuers of real-world assets accept this, we do not know. On Dec 26, 2026 we asked four companies that tokenize assets; none has answered yet.

## Who keeps the register of holders

The first question of a fund or bond issuer: who owns how much, for payouts, votes, holding limits and taxes. Under a
Warrant key the issuer does not see it on the ledger. It works when ownership runs through intermediaries: each one
is a holder of record, keeps the register of its own customers and reports to the issuer or its transfer agent, off
the ledger, as with shares held in a broker's name. **Do not use Warrant** when the issuer or its transfer agent must read the register from the
ledger itself, or when holders keep their own wallets with nobody reporting for them: the permissioned profile above,
or the issuer's own key for those accounts, fits. We have not tested this arrangement with a transfer agent.

## What Remura's pilot would gain and give up

Remura's confidential USDC pilot is the only public mainnet deployment of these contracts we found. Read in
[its README](https://github.com/Remi-FZC-LLC/stellar-confidential-token/blob/a86d10a/README.md) at commit `a86d10a`; Remi has not
adopted Warrant and has no relationship with it.

| | Today | Under a Warrant key on auditor id 0 |
|---|---|---|
| Reading amounts at will | Remura holds the secret of auditor key 0 | Given up, for every account at once: all are under id 0 |
| Seizing a confidential balance | Not possible: the clawback verification key "was never registered, and now cannot be", so "confidential balances cannot be seized" | The same: nothing is lost |
| Freezing an account | Yes, a separate `freezer` key | Kept |
| One stolen or misused key | Reads every transfer made under it, past and future | One share opens nothing; two are needed |
| Transfers made before | Readable by the old key | Still readable by the old key |

The contracts have no upgrade entry point, so a rule on which accounts may pick a second auditor id cannot be
added there: it is every account by rotating id 0, or new accounts only, under a new id.

## Why now, in full

- **SDF and OpenZeppelin describe the custody.** SDF's meeting notes summarize Alex Voto's view (narration, not verbatim), SDF's senior product manager of privacy, at its developer meeting of Aug 6, 2026 ([notes](https://developers.stellar.org/meetings/2026/08/06)): the auditor key "should sit unused inside an MPC or TEE custody setup" and "only answer scoped requests when a regulator compels one"; "A single auditor address does not mean a single person; put real key management on it." The notes list "scoped audit requests, monitoring, and selective-disclosure tooling" as "wide-open design space"; Warrant answers the first only. OpenZeppelin's compliance guide, on the approval gate of its permissioned profile ([above](#where-openzeppelin-points-the-other-way), where one service reads everything), says "the designated auditor's decryption key and the admin roles belong in separate custody" ([compliance.md, line 363](https://github.com/OpenZeppelin/stellar-contracts/blob/89e8dc88342989156c62485611f6f27ed7c173b1/packages/confidential/docs/compliance.md#L363)); a separate holder still reads every transfer, and none of the 45 Markdown files under its `packages/confidential` (commit `89e8dc8`) describes splitting the key.
- **The first deployment plans per-transfer opening, and a dashboard that reads with the same key.** Remura's confidential USDC pilot, the only public mainnet deployment we found of these contracts ([README](https://github.com/Remi-FZC-LLC/stellar-confidential-token), commit `a86d10a`): "Whoever holds its secret (Remura) can decrypt transfer amounts and the sender's resulting balance, for all past and future transfers made under that key." Two confidential transfers so far, both on Dec 11, 2026 (measured with `getEvents`). Remi's SCF #44 submission ([submission](https://communityfund.stellar.org/submissions/recCJsvZpqeNpRztT)) lists among its tranche 2 completion criteria: "Selective disclosure decrypts a chosen transfer for an authorized auditor while all other transfers remain hidden"; the submission does not say how the auditor key is held. Its item 2.5 is a way for an auditor or regulator to reveal "one specific transfer, and only that one". Against us: the same submission, marked as awarded, promises "full regulatory visibility through auditor viewing keys", and its item 2.2 is a dashboard where a compliance officer uses "the auditor's viewing key" to "decrypt specific transactions". A completion criterion like the one above can be met by software over a single key. Warrant fits as the custody behind item 2.5; it is at odds with an officer who reads at will. And Remi runs remittances: it is an operator, not the issuer of a real-world asset we describe above. On Dec 13, 2026 the pilot's admin account moved to 2-of-3 signing ([transaction](https://stellar.expert/explorer/public/tx/f9bcdd2ba7847c7b2353ddcc289f50846c230ca75b5a06243b1057a1d03cf29b)). Warrant brings 2 of 3 to the auditor key and opens only the transfers a warrant names.
- **Earlier is cheaper.** Transfers made before adoption stay readable by the old key ([How it works](../README.md#how-it-works)), so a quorum key adopted before volume arrives leaves the fewest transfers under the old key.
- **Context, not the market.** About US$5 billion of tokenized real-world assets is distributed on Stellar ([rwa.xyz](https://app.rwa.xyz/networks/stellar), read Dec 22, 2026), and about 427 million [USDC](https://horizon.stellar.org/assets?asset_code=USDC&asset_issuer=GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN) and 102 million [PYUSD](https://horizon.stellar.org/assets?asset_code=PYUSD&asset_issuer=GDQE7IXJ4HUHV6RQHIUPRJSEZE4DRS5WY577O2FY6YQ5LVWZ7JZTU2V5) circulate there (Horizon's balance, contract, pool and claimable totals, read Dec 22, 2026). None of that is Warrant's market: only a confidential version of an asset has an auditor key. Today's market is the issuers of OpenZeppelin's Confidential Tokens on Stellar, and the one we found on mainnet is Remura's pilot, with the two transfers above. `npm run market-reads` reads these amounts and the Dec 13 transaction again and compares them with [the recorded read](../contracts/warrant/evidence/market-mainnet-dec22.json).

- **The rules around it are settling.** The US GENIUS Act takes effect no later than Jan 18, 2027 (18 months after enactment,
  [12 USC 5901, note](https://www.law.cornell.edu/uscode/text/12/5901)), the date on which the final rules of the
  [OCC](https://www.federalregister.gov/d/2026-21706)
  and the [FDIC](https://www.federalregister.gov/d/2026-25361) for payment stablecoin issuers do too.

## What a practitioner told us

On Dec 22, 2026 we asked Leonardo Grilo, owner of [GCSI](https://www.gcsi.com.br) (Grilo Consultoria em Segurança da Informação, an information security and data protection consultancy in Brazil), who should hold the key and whether compliance could do without reading every transfer. On the key: a split custody, enforced like a smart contract, and not the holder's own wallet. On compliance: "It doesn't need to see everything all the time. It looks by sampling and checks that you are following good practice." (translated from Portuguese, cited with his permission). He has no part in building Warrant.

On Dec 26, 2026 he [commented in public on LinkedIn](https://www.linkedin.com/feed/update/urn:li:ugcPost:7541551269056970752?commentUrn=urn%3Ali%3Acomment%3A%28ugcPost%3A7541551269056970752%2C7542563013699014656%29), in Portuguese. We asked him for the comment and suggested an outline from the conversation above; the conditions and the offer are his. Translated in full:

> Talking with Otávio about Warrant, we got to the central point: who guards this key. From a risk standpoint, it makes much more sense to work with shared custody than to concentrate this power in a single person. Compliance, in turn, does not need continuous monitoring of everything; it works by sampling. To take this into operation, what I would need to validate in practice is the real segregation of duties, the process for revoking and rotating the key, and how the audit records are protected against alteration. GCSI makes itself available for the development of the project, as guardian of one of the ends of the key, as a security arm in the process.

It is an offer in a comment: no agreement is signed, nobody is paid, and GCSI holds no share today. It speaks to the guardian's side. It is not a statement from an issuer or from an anti-money-laundering officer. What we can show him on each condition, and what is missing:

| He would validate | What exists | What is missing |
|---|---|---|
| Real segregation of duties | One guardian opens nothing; the authority that asks must be endorsed by two guardians, and two must approve each warrant | The contract does not refuse an authority that is also a guardian, and it cannot tell whether two guardians are related: only the agreement can ([GUARDIAN-TERMS.md](GUARDIAN-TERMS.md)). In the reference instance the author chose the three, and two are friends |
| Revoking and rotating the key | Two guardians replace the third and the key stays the same; it ran on the reference instance on Dec 23, 2026 ([EVIDENCE.md](EVIDENCE.md), section 21) | A replaced guardian's old share cannot be revoked: with another old share it still opens everything. A new key needs a new instance and the registry's admin ([KEY_LIFECYCLE.md](KEY_LIFECYCLE.md)) |
| Audit records protected against alteration | Requests, votes and deliveries are transactions on the ledger, and the contract has no admin and no upgrade; `npm run verify` rechecks them | The public RPC forgets events after about 7 days, so someone must run `npm run archive` daily; the testnet itself can be reset |

## What a year costs

The fees on the ledger are small; the guardians are the cost. From the ranges we propose in
[GUARDIAN-TERMS.md](GUARDIAN-TERMS.md), which nobody has signed and which are not measured market prices:

| Per year | Low | High |
|---|---|---|
| Readiness of three seats (US$500 to 2,000 a month each) | US$18,000 | US$72,000 |
| Ten court orders, each reviewed by three guardians (US$200 to 1,000 per review) | US$6,000 | US$30,000 |
| Total for a year with ten orders | US$24,000 | US$102,000 |

The review is priced per order, not per warrant, because real orders name an account and a period: 200 transfers are
25 warrants, and at the same fee per warrant that one order would cost US$15,000 to 75,000 in reviews.

On top, the network: about 110.4 XLM to upload the wasm, once per network; 1.85 to 1.98 XLM per warrant of one
transfer; about 27.6 XLM per 30 days to keep the wasm alive, shared by every instance (mainnet estimates,
[COSTS.md](COSTS.md)). Rent moves with the network's state: on Dec 22, 2026 one transaction of the reference instance's key ceremony
paid 707.25 XLM on the testnet, where the others paid 2.93, so budget a ceiling. For two transfers a month, as in today's pilot, this does not pay.

## The alternative: the issuer proves one amount

An issuer that holds the auditor key can already answer an order with a single amount. OpenZeppelin specifies a proof
for it, [D-auditor](https://github.com/OpenZeppelin/stellar-contracts/blob/a3725b841f2209cb686e7597258b71e852c928f1/packages/confidential/docs/selective-disclosure/circuits/d-auditor.md) (a specification today), and the holder can prove its own transfer with D-sender or
D-recipient. That limits what the court receives. It does not limit what the issuer can read: the key still opens every
transfer, and no reading leaves a trace. Warrant takes that power away. If the court only needs one proven amount and the
holders trust the issuer with the rest, D-auditor is the simpler answer.

## The alternative: one key in MPC or TEE custody

SDF's notes suggest exactly that: "an MPC or TEE custody setup (think Utila or Fireblocks, not a Freighter wallet)".
It protects the key from theft and is a product on sale. We did not price it. What differs:

| | One auditor key in MPC or TEE custody | Warrant |
|---|---|---|
| Who decides an opening | Whoever controls the custody policy, usually the issuer | Two of three guardians outside the issuer's team |
| What one decision opens | Set by the custody policy; the key itself reads every transfer | The transfers the warrant names, enforced by the guardians' partials |
| What the public can check | Nothing on the ledger | Each request, vote and delivery, on the token's ledger |
| Ready for this key | Fireblocks and Utila document signing, not decryption on Grumpkin ([PRIOR_ART.md](PRIOR_ART.md)) | Runs on testnet; no external audit |

An issuer that only fears theft should buy custody. Warrant is for one that must show its holders and its
supervisor that it cannot read them at will.
