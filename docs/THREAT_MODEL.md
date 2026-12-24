# Threat model

What Warrant defends against and what it does not. The cryptography is in
`docs/PROTOCOL.md`. "Built" means implemented and tested in this repository;
"run on testnet" means a recorded transaction shows it.

## Assets and parties

- **Asset**: the amounts, balances and blindings that the OpenZeppelin auditor
  channels hide in each confidential transfer, readable with `S = k·R_e`.
- **Guardians** (3): each holds one share `k_i`. Two can open one event.
- **Authority**: registers a key with a proof of possession, files warrants,
  asks for extensions, receives encrypted deliveries.
- **Registry admin**: the admin of the OpenZeppelin v0.8.0 auditor registry
  that grants Warrant the `manager` role, or, in `Bound` mode, the manager of
  the registry with our fix for OpenZeppelin #983, which binds the auditor id
  to the Warrant contract once.
- **Issuer**: deploys the token and adopts Warrant; keeps the event archive.
- **Everyone else**: reads the chain.

## Assumptions

- At most one guardian is malicious. Two colluding guardians are the limit of
  any 2-of-3 scheme (below).
- **Grumpkin.** The discrete log problem is hard (Schnorr and Chaum-Pedersen
  proofs, DKG commitments, delivery proofs), and so is the computational
  Diffie-Hellman problem: from `R_e`, `K` and one partial `k_i·R_e` with the
  public `K_i`, nobody computes `k·R_e` (that would give `k_j·R_e` for
  another guardian `j`, a computational Diffie-Hellman instance in `K_j` and
  `R_e`). The static Diffie-Hellman question
  is argued in `docs/PROTOCOL.md`, section 13.
- **Fiat-Shamir.** SHA-256, truncated to 128 bits, is modeled as a random
  oracle; the proofs are argued in the random oracle model, with soundness
  counted per hash query (`docs/PROTOCOL.md`, section 2), not in the standard
  model.
- **Sealed boxes and envelopes.** X25519 gives a shared secret (Diffie-Hellman
  on Curve25519), HKDF-SHA256 derives a uniform key from it, and
  ChaCha20-Poly1305 is a secure AEAD under that key, with a fresh ephemeral
  key and a random nonce for every box. ChaCha20-Poly1305 is not
  key-committing, so an envelope with several recipients could open to
  different plaintexts for different readers. Warrant does not depend on key
  commitment: every reader compares what it opened with a hash on chain
  (`scope_hash` for a scope, `bundle_hash` for a bundle, the salted
  commitment `legal_basis_hash` or `order_hash` for a court order text), and
  a DKG share with the dealer's public commitments.
- **Randomness.** Secret scalars, nonces and ephemeral keys come from the
  operating system's cryptographic random number generator.
- The Stellar ledger is the broadcast channel and the clock.
- **The RPC is not trusted with secrets.** Each guardian command reads the
  ledger through an RPC endpoint it does not authenticate (the one endpoint in
  `packages/chain/src/network.ts`, the same for the three guardians) and sends
  its transactions through it. A lying RPC could show a redistribution, a DKG
  complaint, a proof-of-possession session, other X25519 keys for the
  guardians, or an approval of a warrant that is not on chain, and keep the
  answer to itself (audit of Dec 18, K1 to K3 and P2; verification of Dec 20,
  N1). So the command hands over no share, point of a polynomial or nonce on
  what the RPC says alone: it deals its share only to a redistribution
  proposed, approved or agreed to on that computer, with the cards the person
  saw; it seals round 2 of the DKG and every delivery envelope only to the
  guardian keys of the instance file (the repository's), refuses when the
  network shows other guardians, and refuses a redistribution the network
  reports before the key exists; it delivers its partials only for a warrant
  approved on that computer, to the authority keys that review read; it
  reveals a point of its DKG polynomial only for a complaint whose
  call the accuser signed (as the transaction's source, or in an
  authorization entry), at most one per epoch, never for a
  complaint by itself, and complains against a dealer only when the rounds
  that dealer signed fail its check; a proof-of-possession nonce pair answers one
  challenge, written down before the answer goes out; it erases its share
  for a departure only when the instance file says so too (it no longer
  lists the guardian, lists it with that computer's key in
  `previousGuardians`, and lists exactly the network's guardians), since a
  lying RPC that showed a departure used to erase the share, and with one
  endpoint for the three guardians `k` with the three shares (verification of
  Dec 20, R3; also in a run whose context was built before the RPC showed the
  departure, R3b); and it publishes a warrant's scope and bundles only for a
  warrant approved on that computer (its approval record), and only when both
  the ledger time the RPC reports and this computer's clock have passed the
  latest notice date that computer knows of: the one its approval screen
  showed, an extension voted on it, or the network's when later, since an
  extension only moves the date later (an RPC that reported a later time, an
  earlier notice date, or a rejected warrant as approved used to receive the
  revealing transaction early: the contract refuses it, but the RPC has read
  which events the warrant names; verification of Dec 20, R2). Two cases
  remain on the RPC: an extension voted by the two other guardians and
  hidden by the RPC, whose scope it then receives between the original date
  and the new one, and a warrant approved on that computer but rejected by
  the other two and shown approved, whose scope it receives at the notice
  date. Three changes to the share files still follow the network alone, at a
  cost of availability (a guardian left without a usable share) and without
  revealing anything: a new share replaces the old one once the network shows
  its redistribution completed with that share's `K'_i` (computable from the
  public dealings); a new share not yet adopted is erased once the network
  shows its redistribution cancelled; and the DKG polynomials of other epochs
  are erased once the network shows an epoch confirmed (R3b). The instance
  file cannot anchor them, since the operator may list the new guardians while
  the redistribution runs. What
  still rests on the RPC is in the rows "A lying RPC" below and in the review
  of warrants, which checks transfers through it and reads the authority's
  keys from it (the instance file names authorities, not their keys); the
  RPC can also hide or delay what is on chain, which costs liveness, not
  secrets. A deployment for real use needs RPC providers chosen by each
  guardian.
- **The guardian's computer clock is right.** It is the second clock of the
  notice date: a computer whose clock runs ahead, together with a lying RPC,
  publishes a scope before its notice date. A clock more than five minutes
  behind the ledger at a notice date is reported (the command publishes
  nothing and says the RPC may be lying); a clock that runs behind only
  delays the publication.
- The OpenZeppelin verifier is correct: the auditor ciphertexts in a transfer
  are well formed, so a threshold opening yields the true amount, and the
  transfer proof binds `R_e = r_e·H` to an `r_e` the sender knows.
- The history recorded for the pinned verifiers is the chain's. A verifier is
  read only as it is now: one that runs the pinned code and holds the SDK's
  keys today could have held other keys when the transfers were made, or keep
  a manager who can swap them. So the token check accepts only the verifiers
  of `deployments/confidential-token.json` (four on testnet: the shared one,
  `CAEYQ5...HZXS`, and the three of the pop runs), each with the record of its
  whole life, read from the testnet RPC on Dec 20, 2026 (ledgers 6221390 to
  6342299): deployed from the pinned code by one account with that account as
  admin and manager (the constructor's arguments, read from the deployment
  transaction), the five keys of the SDK bundle registered once each, then the
  manager role and the admin renounced; eight events in all, none updating a
  key. From the renunciation on, the pinned code lets no one change a key (no
  upgrade function, `update_verification_key` only for a manager, no admin to
  grant that role, and a key registered once cannot be registered again);
  before it, no key other than the SDK's was ever registered, and a circuit
  with no key yet refuses every proof. The check also reads, on every run,
  that the verifier has no admin and no account in any role. That also closes
  the verifier's two-step admin handover (`transfer_admin_role`, then
  `accept_admin_transfer`): after the renunciation nobody can start one, one
  started before it would be an `admin_transfer_initiated` event in the
  record, which has none, and an accepted one would leave an admin, which
  that reading finds. What is trusted
  is that one reading: that the RPC listed every event of those contracts, and
  that OpenZeppelin v0.8.0's verifier emits an event for every key it writes
  and keeps `ExistingRoles` as its code reads. The RPC keeps about seven days,
  so the record is checked from now on against the archive or an explorer
  (stellar.expert), not the RPC. A token wired to any other verifier,
  including a new one from `deployVerifier` (the doctor, or the demo when the
  shared verifier is down), is refused until its record is added.
- The SDK is a correct reference. Openings are compared with the
  `auditTransfer` of `brozorec/stellar-confidential-token-sdk`, a personal
  repository marked not audited, and the OpenZeppelin circuits it carries.

## Threats

| Threat | What Warrant does | Status | What remains |
|---|---|---|---|
| One party reads every transfer with one key | The key is split 2-of-3 by a DKG; the contract checks each proof of knowledge and computes `K` itself; no code sums the shares | Built, run on testnet | Not provable from outside that no one held the whole key |
| A guardian forges the group key in the DKG (rogue key) | Proof of knowledge of `a_j0` checked on chain in `post_dkg` | Built, run on testnet | Joint-Feldman bias of `K`, without effect on the secrecy of `k` |
| A guardian deals a bad share | Complaint, then the accused reveals the share and the contract checks it against the Feldman commitments: a bad dealer is disqualified and leaves the key; a share that verifies is used by the complainer and blames nobody (`ShareRevealed`); no answer in a day goes against the dealer | Built, run on testnet: a complaint answered and decided `ShareRevealed` ([EVIDENCE.md](EVIDENCE.md), section 12), and an unanswered one decided `DealerFault` a day later (section 13, on `warrant-phase4` and again on the current build) | A dealer that sealed an unreadable or wrong share but reveals the right one is not caught; the key is still made correctly |
| A share revealed in answer to a complaint leaves the key to one guardian (found in the review of Dec 17: guardian 3 complains against both dealers, both reveal, guardian 3 is then disqualified, and `k_3 = f_1(3) + f_2(3)` is public, so guardian 1 or 2 alone computes `k`) | Each guardian holds its own polynomial and the shares sent to it, so one revealed `f_j(i)` gives every guardian other than `i` the whole line `f_j`. Before making the key, `confirm_dkg` and `dkg_timeout` check whether some guardian could compute `k` from that alone (a disqualified guardian's complaint answered by a dealer still in the key, or two guardians that complained against each other and were both answered); if so, no key is made, the epoch fails and the next one starts. `npm run verify` fails on a key made this way by an earlier build and names the guardian that could open it alone (none of the instances in [EVIDENCE.md](EVIDENCE.md) is affected) | Built, tested (`src/test/exposure.rs`, `complaint.test.ts`, `checks.test.ts`), in the pinned builds from `warrant-dec18` on; the reference instance of Dec 18, on `warrant-rfc9591`, predates it and had no complaint. On testnet a complaint answered on `warrant-dec18` and on the current build passed the check and made the key (`evidence/testnet-dkg-complaint-dec18.json`, `evidence/testnet-dkg-complaint-dec20.json`); no epoch has been refused by it on testnet | Liveness: one malicious guardian can force a failed epoch each time (complaints it files, a box it seals unreadable, an answer it withholds), and so delay the key. Every step is a public complaint, so the delay is visible on chain; when the pattern is two guardians that complained against each other, the chain shows the pair but not which of the two lied. Each refused epoch is also one more restart for the known Joint-Feldman bias of `K` (`docs/PROTOCOL.md`, section 3) |
| A guardian stalls the DKG with complaints | One complaint per pair and epoch, only before the complainer confirms | Built, tested | A pattern of answered complaints that would leave the key to one guardian fails the epoch (row above), and a malicious guardian can repeat it every epoch |
| A guardian goes silent in the DKG (never posts a round, never confirms) | After a day without progress anyone calls `dkg_timeout`: the silent guardian is disqualified and the key is made by the other two (the guardian command does it by itself) | Built, run on testnet: the guardian command called it a day after the last step, on `warrant-phase4` on Dec 17 and on the current build on Dec 22 ([EVIDENCE.md](EVIDENCE.md), section 13) | One day per stalled step. The silent guardian still received the others' shares, so the key stays 2-of-3; if a dealer still in the key revealed a share to it in answer to its complaint, the key is refused instead (row above) |
| A guardian holds the proof of possession (commits in every session, never answers) | After the session hour, `pop_restart` blames a signer that did not answer while the other did (`pop_silent`), and it sits out the next session; a wrong partial keeps its guardian out for the rest of the epoch. Silence is never held for good (an honest guardian can be the silent one: the second signer chooses when the set closes), and no session keeps out so many guardians that fewer than two may commit (audit of Dec 18, C1) | Built, run on testnet (`testnet-pop-silent.json`, an earlier build that kept a silent signer out for the epoch); the one-session rule tested in `src/test/review.rs` and `pop.test.ts` | When neither signer answers, nobody is blamed. A saboteur can still delay the proof, never forge it: while the honest guardians commit and leave, it closes the set after a lone honest commitment and answers (that guardian is blamed for one session), then stays away from the next session (the other commits alone, nobody is blamed), and repeats (verification of Dec 20, N4; tested in `src/test/review.rs`). The cycle ends when the two honest guardians commit in the same session before it, or when one that commits waits for the set to close and answers, which the guardian command does in a run that waits (`next --wait`: it stays past its wait while its commitment stands alone, and withdraws it by restarting the session when the window ends; `pop.test.ts`). A run with no wait still commits and leaves |
| A guardian or authority card with a zero or low-order X25519 key (nothing can be sealed to it) | Refused by the constructor and by `propose_authority` | Built, tested | |
| Someone registers another person's key as an authority | Proof of possession checked on chain in `propose_authority`; two guardian endorsements | Built, run on testnet | |
| An account registers itself under a court's name, records that name into the instance file with `npm run authority -- open --record`, and the operator publishes the file with its sealed documents (audit G4) | The name in the instance file is the authority's own claim, and `review` says so: its check only confirms that the name is the one whose hash the authority put on chain ("this checks the spelling, not who the authority is"), and no screen says that anyone vouched for it. What vouches for an authority is the guardians' endorsement on chain: the review shows who endorsed it, and while it is pending and this guardian has not endorsed it, the review and the question say that approving also endorses it, as the guardian's own statement about who it is, to confirm through a channel of the guardian's own. `approve` with an answer that did not include that endorsement is refused and writes nothing | Built, tested (`endorse.test.ts`) | Nothing in the program checks who an authority is: a guardian who endorses without checking vouches for an impostor, and two such guardians make it active. An operator's signed list of authorities would be a second voice, not built |
| A guardian approves what it did not read: `approve 8` typed for `approve 7`, an AI assistant that runs `approve` on its own, or a key pressed while the program waited that answers the next question (audit G7) | `approve <id>`, `extend <id>` and `reshare <id>` show what they decide on first (`approve` also when it would make this guardian the third approver of a warrant two others approved, however many delivered: the contract takes that vote until the warrant expires, and it hands the authority one more partial). At a terminal they ask, after dropping whatever was typed before the question appeared (every question does that); without one they write nothing unless `--confirm` carries the 8-character code that screen shows (`review` shows it for a warrant, `status` for a redistribution), bound to the instance, the warrant or redistribution and what was shown, so another warrant's code, or one read before the warrant changed, does nothing. The 8 characters only name the screen (32 bits: with about 2^32 hashes, seconds of work, a lying RPC could find another state, with cards of its own, that has the code the person read), so each screen that shows a code records on this computer the full SHA-256 of what it showed, and `--confirm` acts only when what the command shows now has that digest: a code this computer never showed does nothing, and a code that two different screens showed is spent. At a terminal the answer takes a person's time, so after a yes the command reads the warrant or redistribution again and does nothing if it changed meanwhile. For an extension the code covers the whole request (the new date, the commitment of the order, which binds its text and its salt, and when it was asked), and the vote carries the request the screen showed: the authority can swap its pending request at any moment, with no lying RPC, and a request swapped in after the screen is not voted. For `approve` the code also covers where the partials go (the authority's key `A` and X25519 key, the key epoch and the generation), and the yes is to the warrant of that screen: it is recorded on this computer when the person answers, and the vote happens only while a new reading of the network is still that screen (verification of Dec 20, round 2: a lying RPC that showed the confirmed warrant with another one's scope after the code got the partial of an event nobody saw). `approve <id>` run again to resume a delivery does not replace that record, and a vote this computer holds no screen for is delivered from here only after its review and code. For a redistribution the code covers everything its screen shows (the phase, who proposed and who approved, the current guardians, each new card with its X25519 key, and the names and keys the instance file gives them), and the same question guards both phases: the vote, and the agreement to deal of a guardian that did not approve. A computer that agreed to other cards than the ones shown is asked again | Built, tested (`confirm.test.ts`, `reshare-confirm.test.ts`, `confirm-bound.test.ts`, which gives two screens one code without searching for it; `typeahead.test.ts`, also in a real pseudoterminal) | The code is not a secret: an assistant that runs `review` and then `approve --confirm` without asking still approves. It shows that the screen was printed, not that a person read it; the guide for assistants tells them to ask first |
| Another account copies a warrant's sealed scope into a warrant of its own | The scope envelope is sealed with an `info` that names the instance, the authority and the legal basis commitment, so the copy does not open; so are the sealed copies of the legal basis, whose `info` names the authority too; `review` is clean only for an authority whose name is in the instance file (the authority's own claim, row above) and a legal basis whose copy sealed to the guardian opens and matches its commitment on chain | Built, tested | Any account can still propose itself and open warrants that the guardians then see and refuse (section "Known limits") |
| A guardian suspended while a warrant is pending | Only votes and endorsements of guardians not suspended count, so the two guardians left still decide | Built, tested | |
| One guardian opens an event alone | One partial is not `k·R_e`; combination needs two valid partials | Built, tested | |
| An opening for one event is reused on another | Each event's `R_e = r_e·H` comes from the sender's wallet, which draws a fresh `r_e` per operation (the SDK does); delivery proofs are bound to the event, the warrant and the guardian | Built, tested | A fresh `r_e` is the sender's wallet's responsibility: Warrant does not check that two events carry different `R_e` (neither the contract nor `review` compares them). A wallet that reused `r_e` would make the opening of one of its events open the other |
| The authority puts a false `R_e` in the scope, or cites a transfer that never entered a ledger | Each guardian's `review` checks every `R_e` against the transfer event of the token. The token is not taken from the instance file alone: the guardian reads on chain that it runs the pinned code of OpenZeppelin's confidential token (`wasm/SHA256SUMS`), that it is wired to the registry of the Warrant contract's own `config()`, and that its verifier is one pinned by address with the record of its whole history (`deployments/confidential-token.json`), runs the pinned verifier code, has no admin and no account in any role, and holds the SDK's verification keys; the file's registry and auditor id must match that config. A transfer is read from the RPC or, only when it is older than the RPC keeps, from the archive, where the entry must be a `confidential_transfer` to the token, signed by the sender, whose event carries the `r_e_point`, the recipient and the ciphertexts the sender signed, and which the testnet's Horizon confirms as successful, at the same ledger, with the same envelope; the review says which source it used | Built, run on testnet (the RPC path); token and archive checks tested offline, and the token check read against the reference instance's token | The contract itself cannot read the token. What the token's verifier held in the past rests on the recorded history of the pinned verifiers (the assumption above). The archive path trusts the SDF's Horizon as the RPC path trusts the SDF's RPC; if Horizon forgets a transaction, the transfer is refused, never accepted |
| A guardian delivers an item outside the scope, or labels another event's point as an event in scope | Committed bundle; at publication the contract records `OutOfScope` or `WrongPoint` and suspends the guardian | Built, run on testnet (both kinds) | Recorded at publication, not prevented at delivery. This deters misuse of the official delivery channel only: a guardian that sends its partial through a side channel instead is undetectable (section "Collusion") |
| A guardian delivers a wrong partial with an invalid proof | The authority's `verifyDelivery` fails before combining; after publication anyone sends `challenge_item` and the contract records `BadProof` and suspends the guardian | Built, run on testnet | Not checked at delivery, on purpose (it would reveal the event before the notice date) |
| Guardians and authority sit on the trail | `LATE` after `notice_at + grace` while the scope is sealed, recorded by anyone with `flag_late`, naming the guardians whose bundles are unpublished and the approvers that never delivered; any one guardian can publish every bundle it can open | Built, run on testnet | Section "LATE" below |
| A guardian delivers an envelope nobody can open, to block publication | A guardian publishes its own bundle first; a bundle that does not open, or does not match its commitment, is reported and skipped by guardians and by the authority's tools, and the rest of the trail is published | Built, tested | That bundle is never published, so a violation inside it is never recorded. The same holds for a bundle of more than `MAX_BUNDLE_ITEMS` (53) items, which publication refuses: the envelope is opaque to the contract, and 54 items with 53 repeated fit in about 1.2 KB compressed (verification of Dec 20, N3; tested in `src/test/trail.rs`). One partial alone opens nothing: the authority still needs a second guardian's. If its guardian is one of the two approvers, the authority opens the warrant only once the third guardian joins it and delivers (allowed until the expiry, also after two deliveries: verification of Dec 20, N1); if the third guardian refused the warrant, the warrant does not open (availability, not secrecy) |
| An instance runs code that is not this repository's | `operator deploy` uploads the pinned build by default and refuses another local build unless asked; the guardian command and `npm run verify` read the wasm hash of the instance from the chain and refuse one that is not pinned in `deployments/warrant-wasm.json` | Built, tested | A pin says which commit built the wasm, not that the commit is correct |
| The code of an instance is replaced after the checks (since Protocol 28, [CAP-85](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0085.md), an executable can be an external reference that its owner repoints: [Stellar security notice](https://github.com/orgs/stellar/discussions/2092)) | The contract has no upgrade path and never calls `executable()`; the guardian command and `npm run verify` read the executable from the raw ledger entry on every run and accept only a plain Wasm hash that is pinned: an external reference, a Stellar asset or an unknown type is refused and named, and an SDK decode that meets an unknown type fails with a message that says so | Built, tested | |
| Abusive extensions of the notice date | The authority files a request with the salted commitment of a new order and seals its text to each guardian; two guardians must open their copy, check it and vote the same date and commitment; capped by the profile; stored on chain; the text is published at the notice date and checked by `npm run verify` | Built, run on testnet | Only the commitment is on chain; the text depends on the authority publishing it |
| The text of a court order tips off the target before the notice date (it names the case and often the person) | The text is sealed to each guardian (X25519 boxes bound to the instance, the authority, the commitment and the recipient); on chain and in the public instance file there are only a salted commitment and the sealed copies; for an approved warrant it becomes public with its salt at the notice date (`npm run authority -- publish <id> --record`; still sealed by then is a warning), and `npm run verify`, the report and the page check it against the commitment. The text of a warrant never approved stays sealed after the notice date too, a normal state (`--unapproved` publishes it on purpose). A guardian's `review` refuses to approve when its copy is missing, does not open or does not match, and flags a text in the clear that opens the commitment before the notice date (an entry that does not open it is set aside with a note) | Built. Run on testnet (`testnet-guide-cycle-tipoff.json`): the texts read from files (`--legal-file`, `--order-file`), the sealed copies, each guardian's review of its own copy, the refusal (review and approve) of a copy sealed for another guardian and of the text leaked with its real salt, an entry that does not open its commitment set aside with a note, the publication at the notice date, the refused warrant's text kept sealed after its notice date (`--unapproved` tried on a copy of the instance file) and `npm run verify`'s checks. Unit tests only: the warnings for an authorized order left unpublished, and an extension of a warrant never approved | Section "Tipping off" below: a guardian must read the order, so a dishonest guardian can still warn the target |
| A guardian warns the target of a warrant it reviewed | Nothing cryptographic: the guardian must read the order and the scope to review them | Inherent | Section "Tipping off" below |
| Two guardians collude outside the contract | Nothing on chain can see it | Inherent | Section "Collusion" below |
| The registry admin re-grants `manager` and rotates the key | `npm run verify` fails on a registry key that is not the group key, and `npm run verify -- --watch` reports the change when it happens | v0.8.0 registry limit | Section "Registry admin" below |
| The registry manager swaps the auditor key (#983) | `Bound` mode: the fixed registry binds the id to the Warrant contract and accepts a key only with a proof of possession, which the quorum produces without forming `k` | Built, run on testnet (`npm run demo:pop`, and three guardian processes with `npm run guardian`) | The fix is not in an OpenZeppelin release |
| A nonce reused in the proof of possession leaks a share | The contract refuses any nonce point it has seen before in the epoch; the guardian command writes each response, with the session and signer set it answers, into the nonce file and erases the nonces in the same atomic write before the response goes out, so a nonce pair answers one challenge, also across runs and whatever the RPC shows (audit of Dec 18, K3) | Built, tested | The signer must keep nonces secret; each nonce hashes 32 fresh random bytes with the share (RFC 9591, section 4.1), so a weak random generator alone does not repeat or expose one |
| A signer steers the group commitment of the proof of possession (the last to commit, or many sessions at once: Drijvers et al., ROS) | Binding factors of RFC 9591, section 4.4, full size, over `K`, the message and every commitment; one session at a time | Built, run on testnet (`warrant-rfc9591`) | The challenge is the registry's, not RFC 9591's `H2`, and no proof covers that change; instances of `warrant-phase3` and `warrant-phase4` keep 128-bit binding factors (`docs/PROTOCOL.md`, section 9) |
| Static Diffie-Hellman oracle on a guardian's share | Answers only for `R_e` of real transfers in an approved warrant, at most 8 per warrant; every such `R_e` has a logarithm `r_e` its sender knows (the transfer proof binds it), so the sender could compute `k_i·R_e = r_e·K_i` itself | Built | Argument from the knowledge soundness of the transfer proof and the correctness of the on-chain verifier, not a formal proof. It holds on the RPC path and on the archive path, where Horizon must confirm that the transaction succeeded (so the token's verifier accepted its proof), for a token whose code, registry and verifier the guardian checked on chain; the sealed-records example has no proof of knowledge of `r`. Grumpkin's `q - 1` has divisors that help these attacks, but they need one approved warrant per chained query (`docs/PROTOCOL.md`, section 13) |
| The RPC forgets a transfer before a guardian reviews it | `npm run archive` keeps the token's events and signed envelopes; `review` and `verify -- --archive` read it | Built, tested (the archive-only path with a fake RPC) | Section "RPC window" below |
| Metadata of a warrant | Scope and number of events are sealed (padded to 8), and so are the texts of the court orders (padded to 256-byte buckets), until the notice date | Built | Existence, authority and timing of a warrant are public on purpose (section "Tipping off") |
| A guardian's computer is lost, stolen or copied, or its folder leaks (a backup, a synced folder, a disk image) | The secret files (`share.json`, `identity.json`) are encrypted at rest by default. The data key is held by the system keystore of the guardian's account: Windows DPAPI, the macOS keychain, the Linux Secret Service, or a passphrase where none answers (`docs/PROTOCOL.md`, section 14). The guardian's encrypted files in a copy of `~/.warrant` open only in that account on that computer (the authority's and the operator's files, when the same folder holds them, are plain JSON: see "The secrets of the authority and the operator are not encrypted"). Someone who can only write to the folder (another account with inherited rights, a mounted or synced folder) cannot plant a file in clear text for the command to use, such as proof-of-possession nonces they know: once `keystore.json` exists, a clear secret file stops the command and is left unread | Built, tested (DPAPI run on Windows, the Secret Service run on Linux; the keychain has a real test in the CI matrix, not run by hand) | Malware running as the guardian's account can ask the keystore for the data key, as the guardian command does, and read the share; so can whoever uses that account while it is unlocked. Two such compromises open everything (section "Collusion") |
| A guardian loses its folder (a broken disk, a reinstalled system, a copy taken to another computer) | With 2 of 3 the two other guardians still open every warrant; an optional backup (`npm run guardian -- backup`, sealed with a passphrase) restores the folder on another computer or account | Built, tested | Without a backup that share is gone and the instance runs with two guardians and no margin |
| A guardian must leave the set, or a share may have leaked | A redistribution of the shares: two current guardians approve, the current guardians deal their shares to three new cards, the new guardians check their subshares and confirm, and `K` stays (no registry call, so it works in `Bound` mode and after the admin renounced); `docs/PROTOCOL.md`, section 15 | Built, run on testnet: guardian 3 replaced by guardian 4 on `warrant-reshare` (`evidence/testnet-reshare.json`), on `warrant-dec18` (`evidence/testnet-reshare-dec18.json`) and on the current build, whose approval names the cards (`evidence/testnet-reshare-dec20.json`) | The contract cannot erase a share: a guardian that left and kept its share, with any other old share of the same generation that was not erased, still gives `k` and opens every transfer under `K`, past and future, for good. The guardian command erases old shares, which nobody can check; it erases a departed guardian's share only with an instance file that `update-guardians` wrote during the redistribution (with `previousGuardians`), so an operator who writes the file only after it completed leaves that share in place until the earlier file is published again. From generation 2 on, erasing `share.json` does not erase a share: it comes back from the chain with the guardian's `identity.json` (section "Known limits"). What a departed guardian saw stays known to it |
| Two guardians replace the third without its consent | Nothing prevents it: any two current guardians propose and approve a redistribution. Both steps are public events (`reshare_proposed`, `reshare_vote`, `reshare_approved`) | By design, declared | Before this version the set was fixed for the life of the instance. No public delay between the approval and the dealings in which the guardian being removed, or the issuer, could react off chain. Two guardians that collude already open everything (section "Collusion"); with a redistribution they can also hand the third seat to an accomplice |
| A proposal names a staying guardian's address with another X25519 key (found in the audit of Dec 18, P1: one malicious guardian proposes a "refresh" with guardian 1's key swapped for one of its own; one honest approval and the dealings that follow give it two points of each honest dealer's line, hence `k`) | The contract does not tie a card's key to the owner of its address. The guardian command shows every new card with its X25519 key and whether the instance file names it, flags in red a card that carries another key for an address that has one, and refuses to propose, approve or deal with such a card unless told `--allow-key-change`; a guardian whose own address appears with another key is told so | Built, tested (`reshare-consent.test.ts`) | A card for a new address carries whatever key its holder sent: the person who approves checks it against the card received by another channel. A guardian client without this check is still exposed |
| A lying RPC shows a redistribution that is not on chain, or swaps its cards, to receive a guardian's subshares (audit of Dec 18, K1 and P2) | The command deals only in a redistribution this computer proposed, approved or agreed to (`npm run guardian -- reshare <id>` in the dealing phase), recorded with the cards the person saw (`consent-reshare<id>.json`), and only when the cards on chain are exactly those; a guardian that did not approve does not deal (G6). The approval screen shows who proposed and who approved. The vote itself names the cards shown (`cards_hash`): the contract refuses it for any other cards (`CardsMismatch`), so a lying RPC cannot make an approval count for a real proposal with other cards (verification of Dec 20, N5) | Built, tested (`reshare-consent.test.ts`; `a_vote_names_the_cards_it_approves` in `src/test/reshare.rs`) | A lying RPC can still show a proposal that is not on chain and ask for an approval: the person checks each new card on the screen. A dealing sealed to cards the person approved opens only for those cards' holders |
| A lying RPC shows its own X25519 keys for the other guardians, with a redistribution (in progress or cancelled) whose cards are the instance file's, to receive round 2 of the DKG (verification of Dec 20, N1: two points of each line, hence `k`, with no complaint on chain) | Round 2 and every delivery envelope are sealed only to the instance file's keys, and nothing is sealed when the network's guardians differ. A redistribution reported before the key exists is refused (the contract refuses one then). A file that already lists a redistribution's new guardians is taken only once the key exists and when it keeps the current ones in `previousGuardians`, which must be the network's; `npm run operator -- update-guardians` writes them from the file as published, not from its RPC | Built, tested (`rpc-guardian-keys.test.ts`) | The instance file is the reference: a wrong file published by the operator (or a repository it does not control) is trusted as much as before |
| A lying RPC shows a warrant as approved by this guardian, or the authority with its own keys, to receive partials `k_i·R_e` for events it chooses (verification of Dec 20, `deliverWarrant`: with one endpoint for the three guardians, two partials of the same `R_e` open that transfer, with no approval by anyone) | `approve` writes `approval-warrant<id>.json` on that computer from the screen the person said yes to: scope hash, authority, its key `A` and X25519 key, epoch, generation. A later reading never replaces it, and the vote waits until the network matches it. The network's word that this guardian already voted never becomes a record (verification of Dec 20, round 2, R1): `approve <id>` then shows the review and asks, and the screen says to answer yes only for an approval of one's own, made on another computer or with an earlier version; a guardian that rejected the warrant gets no record. With no screen and no record of one, `approve` votes and writes nothing, whatever a first reading said (round 3, R3-1), and `extend` votes only the request of its screen (R3-2). `next` delivers only with that record, when the warrant and the authority on the network still match it, and encrypts to the recorded keys | Built, tested (`deliver-rpc.test.ts`, `approve-seen.test.ts`) | The authority's keys are what the RPC showed at the review: one that lies already then, about the authority of a warrant the person approves, receives the partials of that warrant's events (the amounts the authority would have opened; not `k_i`, not other events). The instance file names authorities by address and label, not by key |
| A lying RPC invents DKG complaints, or leads an honest guardian to complain, to collect revealed points (audit of Dec 18, K2: two points of each dealer's line give `k`; verification of Dec 20: with one malicious guardian, which holds the other point of each line, one invented complaint per honest dealer was enough) | A dealer answers only a complaint whose call the accuser signed: it reads the transaction behind the `dkg_complaint` event and checks that it is one call to `complain` on this contract with this epoch, the accuser's address in the instance file and this dealer, and that this address authorized it for this network either way the contract's `require_auth` takes: as the source that signed the transaction (a source written as a muxed `M...` account counts as its base account: round 4, T1), or in an authorization entry with its address credentials (`ADDRESS`, or CAP-71's `ADDRESS_V2` and `ADDRESS_WITH_DELEGATES`, which the command teaches the pinned SDK: `xdr-cap71.ts`) whose root invocation is that very call, not expired at the transaction's ledger, signed by the address's own key (verification of Dec 20, round 3, S2 and S3: before, a guardian that sent its calls through another account went unseen as having signed them). A guardian complains only when the round 1 and round 2 the dealer signed (the transactions behind `dkg_round1` and `dkg_round2`, checked the same way) fail its check too. When they verify, the RPC showed something else: nothing is filed and the command stops and says so; when it finds none, nothing is filed and it looks again on its next pass. A dealer also reveals at most one point of its polynomial per epoch, writes down whom it revealed to before the answer goes out, and never answers a complaint by itself. A second complaint against it in the same epoch, or one no signed transaction backs, goes unanswered; when it is on chain, the contract decides it against the dealer after a day | Built, tested (`dkg-reveal.test.ts`, `dkg-complaint-signed.test.ts`, `dkg-complaint-backed.test.ts`, `dkg-auth-entry.test.ts`, `dkg-auth-forged.test.ts`, `dkg-dealer-unverified.test.ts`, `signed-call.test.ts`, `xdr-cap71.test.ts`; the format checked on testnet transactions, read only, on Dec 20) | An honest dealer never signs a bad round, so an honest guardian never complains against it, and a dealer reveals only to a guardian that signed a complaint: a lying RPC with one malicious guardian gets the point that guardian already holds, nothing about `k`. What still rests on the RPC is liveness: one that hides the signed transactions keeps a real complaint from being answered (the dealer leaves the key a day later) or from being filed (with a malicious dealer, the honest guardian it cheated may end without a share of the key), and it serves them only within its window, about 7 days. A malicious guardian that authorizes in any form this client cannot verify (another signer it added to its account, a call through a contract, a format newer than the pinned SDK reads) is taken as not having signed (which keys sign for an account is account state the RPC reports): its complaints go unanswered, so one against each honest dealer fails the epoch, and it can do so again every epoch until it is taken out of the instance; against its bad round the honest guardian it cheated files no complaint and does not confirm, and says once, in red, naming that guardian, that its round is on the network but cannot be verified as signed by its own key and that a key made without this computer must not be used; since it is that guardian or the RPC that cheats, the warning says to check that guardian's round transactions on another RPC or on Horizon before redeploying the instance without it (round 3d). The contract can still make the key with the other two after a day, with no share for the cheated guardian, whose "no share" error then names that guardian too: that warning is what stands between such a key and its use. A lying RPC can raise the same warning against an honest dealer, which costs availability, not confidentiality. An honest dealer that receives two real complaints is disqualified instead of answering both; the key is made by the other two |
| New guardians confirm without holding shares of the new generation (wrong software, another dealer set, bad intent), and the old shares are erased | Each confirmation carries a Schnorr proof of possession of `k'_i`, checked on chain against the `K'_i` the contract computed; the generation starts only after all three, and only then do the guardian commands erase the old shares | Built, tested | |
| A dealer in a redistribution shifts the key (deals `k_j + delta`), or makes every new share `k` | The contract refuses a dealing whose `b0` is not the dealer's `K_j` of the current generation, computes every `K'_i = K + i·B1` itself from public points, and refuses `B1` or a `K'_i` at infinity | Built, tested | |
| A dealer in a redistribution sends a bad subshare, or a `b1` it cannot open; a new guardian stays offline | The new guardian checks `s_j(i)·H == b0_j + i·b1_j` and does not confirm with that dealer; the old generation keeps working; anyone cancels the redistribution after a day without progress (`reshare_timeout`) | Built, tested | No complaint round: nobody is blamed for a stalled redistribution, and a dealer can stall one again and again. The first confirmation fixes the dealer set: a dealer that sends a good subshare to the first new guardian to confirm and a bad one to another gets into it, with no accomplice needed. The guardian command builds the set from the dealers that stay when two of them check out, and waits for a staying guardian that has not dealt for the whole window (audit of Dec 18, P3; verification of Dec 20, N2, which found that an earlier fallback after 12 hours let the guardian being removed in). A guardian being removed cannot stall its own removal this way while both guardians that stay hold their shares and deal within the window, and the first new guardian to confirm runs this command; when it cast the second approval itself, the staying guardian that did not approve is told the new guardians wait for it and asked to agree and deal. It still can when a guardian that stays lost its share (nothing completes without the leaving share then), and a staying guardian that does not deal gets the redistribution cancelled. A malicious guardian that stays (a refresh, or the replacement of another guardian) still can stall each attempt; all three new guardians must confirm |
| Anyone blocks every redistribution, or every new warrant, by opening warrants (any account can register as an authority) | Only an approved warrant with a delivery still due, not expired, refuses a proposal (`WarrantsPending`) or keeps its second approval from counting (`vote_reshare` returns `false` and the proposal records `held`). The contract reads only the warrants two guardians approved, from a persistent list written at the approval and emptied by the deliveries (an expired entry never counts); nothing about warrants an authority merely opens is stored in the instance or read by a proposal. Test: 500 warrants of an authority nobody endorsed, then a full redistribution under the network's limits, each opening writing as many bytes as the first | Built, tested (code review C1) | A guardian that approves warrants and does not deliver delays a redistribution until the third guardian joins and delivers (two deliveries serve a warrant: audit of Dec 18, C2), or else until each warrant's expiry |
| One guardian freezes warrants, votes and extensions by proposing redistributions it knows nobody approves | A proposal with one approval holds nothing. Only after a second guardian approves are `open_warrant`, `approve` and `reject` refused (`ReshareActive`); extension requests, extension votes and endorsements are never held. A proposal cancelled with one approval keeps its proposer from proposing again for 7 days (`ReshareCooldown`), unless another guardian's approval of it was held by an approved warrant with a delivery due, which the proposal records (`held`; audit of Dec 18, P6, and verification of Dec 20, N2: the exemption no longer depends on the moment of the cancellation, which the proposer could choose); every vote is an event (`reshare_vote`, or `reshare_held` for an approval a warrant held) | Built, tested (code review C2) | An approved redistribution holds new warrants and warrant votes until it completes or is cancelled: minutes in practice, at most 6 × 86,400 + 1 = 518,401 s (six days and one second: after the approval, up to three dealings and two confirmations each open a new one-day window), provided someone calls `reshare_timeout` as soon as a window closes; a later step, before anyone has cancelled, is still accepted and opens a new window. Two guardians decide that, as they decide everything else |
| A vote stored under an index counts for whoever holds that index after a redistribution; an honest guardian is suspended for a proof checked against another generation's `K_i` | Once a redistribution is approved, `open_warrant`, `approve` and `reject` are refused (`ReshareActive`); afterwards a warrant of an earlier generation can no longer be voted on or delivered (`EarlierGeneration`), and endorsements and extension votes of an earlier set do not count (each carries its generation; old extension votes are dropped). A warrant's deliveries are made, and checked by `challenge_item`, with the shares of its own generation; an applied extension records the generation of its approvers | Built, tested | |
| A redistribution is cancelled after new guardians received their subshares | Each guardian command erases the new share it computed as soon as it sees the redistribution cancelled (overwritten with zeros, then removed), and a guardian that left loses every pending share with its old one; a new guardian that would have joined is told so | Built, tested (code review I1) | Nothing is revoked: two new guardians that received good subshares from two dealers hold shares of the same `k` on a new line, cancelled or not, and their subshares stay on chain sealed to their cards' X25519 keys (section "Known limits"). Erasure only helps on honest computers, and even there it is a best effort: an SSD, a snapshot, a backup or a synced folder (OneDrive, iCloud Drive) may keep a copy. The copy stays sealed with the data key of `keystore.json`, so it opens only for someone who can use this user's keystore: that protection, not the overwrite, is what holds |
| The guardians that left were the only ones able to publish a warrant's trail (all three replaced while a delivered warrant waits for its notice date) | A guardian that left keeps the trail duties of its generations: its `next` and plain command reveal the scope and publish the deliveries at the notice date, and it is told there is nothing more to do only when no such trail is left | Built, tested (code review I4) | If the guardians that left never run their command, only the authority can reveal, and the warrant shows LATE |
| A redistribution lifts a suspension (the suspended guardian named again in the new set) | A suspension is kept by address: the guardian comes back suspended, also when it left and is named again later, or when its violation was published after it left | Built, tested | With two guardians suspended, nothing can be redistributed: proposing, approving and dealing need guardians not suspended |
| Test secrets in the repository | Only in `test-vectors/INSECURE/`, for a test group that protects nothing | By design | |

## Collusion

Two guardians who send each other their shares, or their partials, outside the
contract can open any transfer under the key, and nothing on chain can see it.
In this scheme such a side channel is undetectable. Schemes with tracing
exist: traceable secret sharing (Goyal, Song and Srinivasan, CRYPTO 2021,
[eprint 2021/871](https://eprint.iacr.org/2021/871); Boneh, Partap and Rotem,
CRYPTO 2024, [eprint 2024/405](https://eprint.iacr.org/2024/405)) and
threshold traitor tracing (Boneh, Partap and Rotem, CRYPTO 2024,
[eprint 2023/1724](https://eprint.iacr.org/2023/1724)) identify parties whose
shares end up in a decryption box. They are future work here, not built.
What Warrant adds is narrower: an opening that did not go
through a warrant has no on-chain commitment, no approval and no trail, so it
is not Warrant evidence, and a court can ask for the trail.

The on-chain violations (`OutOfScope`, `WrongPoint`, `BadProof`) do not change
this. They are public, attributable proof of misconduct inside the official
delivery channel: what a guardian committed in its delivery before the notice
date. They deter a guardian from using that channel to hand the authority more
than the warrant names, and they expose a guardian whose software or key is
wrong. They do not catch a guardian that leaks through a side channel. With at
most one malicious guardian, such a leak opens nothing on its own; with two,
nothing on chain can see it. The mitigation is organizational: guardians in different
organizations and on different machines, with no reporting line between
them (`docs/ADOPTION.md`; `docs/ISSUERS.md` says why at least two seats should
be within reach of the issuer's courts, and what that costs). The demo and the recorded runs use three accounts on
one machine, except the key ceremonies, the first warrant and the guardian swap of the
reference instance (three people, each on their own computer; two of them
approved and delivered that warrant, and the author's seat then passed to a person from outside the project);
they show the protocol, not that separation.

## Tipping off

Before the notice date the target must not learn of the warrant. The scope
(which transfers) and the court order texts (the legal basis, and the order
behind any extension) are sealed until then: the texts reach each guardian
in a box sealed to its X25519 key, and the chain and the public instance file
hold only a salted commitment (`docs/PROTOCOL.md`, section 7). The salt keeps
the commitment from being checked against guesses of a formulaic order.

What stays public before the notice date, on purpose: that a warrant exists;
its authority (address and label); when it was opened, its expiry and its
notice date, and every extension request and vote; the guardians' votes and
deliveries; the scope commitment, the legal basis commitment and any order
commitment; the size of the envelopes and boxes (the scope is padded to 8
items and an order text to 256-byte buckets); and that each guardian has a
sealed copy. A target that watches the instance learns that some warrant was
opened by some authority, not which transfers or which case.

After the notice date the text of an approved warrant, and of each applied
extension, is published and checked against its commitment. The text of a
warrant never approved (refused, or expired without a quorum) stays sealed:
its commitment and the votes already show that it was asked for and who
refused it, and publishing its text would expose a person with no authorized
basis. Whoever must check it (a court, an auditor) gets a copy from the
authority, which keeps its own sealed copy, and compares it with the
commitment. The authority can still publish it on purpose
(`npm run authority -- publish <id> --record --unapproved`), and a published
text that opens its commitment is accepted for any warrant. An extension
follows its warrant: one applied while the warrant was pending stays sealed
with it if the warrant is never approved.

The authority gives each order text to its command in a file
(`--legal-file`, `--order-file`). `--legal "<text>"` and `--order "<text>"`
still work, for the demos, but they leave the secret text in the shell
history and, while the command runs, in the process list of the authority's
computer, where other users of that computer can read it before the notice
date.

What the cryptography cannot stop: a guardian must read the order and the
scope to review them, so a dishonest guardian can still warn the target, and
so can the authority. Nothing on chain can see that. The mitigation is the
choice of guardians and their duties: contracts and the law that binds each
guardian to secrecy (as banks are bound not to tip off a customer), guardians
in different organizations with no tie to the people whose transfers they
review (`docs/ADOPTION.md`), and the trail, which shows afterwards who
approved each warrant.

## LATE

The notice date is a promise the contract cannot force: there is no time lock,
so nothing opens by itself. If the authority and the guardians stay silent,
anyone can call `flag_late` after `notice_at + grace` while the scope is still
sealed; the warrant then shows `LATE` on chain, with the guardians whose
delivered bundles are unpublished and the approvers that never delivered.
Once the scope is revealed the status is Revealed or Published again, and the
record of the flag stays (`npm run verify` reports it).
`LATE` makes silence visible; it does not publish anything. One honest
guardian, or the authority, is enough to publish every bundle it can open. A
bundle whose envelope does not open for anyone is reported and stays
unpublished.

The attribution is partial. `flag_late` names the guardians whose delivered
bundles are unpublished and the approvers that never delivered; it does not
name the authority, although the
authority holds the scope and has a slot in every bundle envelope, so it could
have published the whole trail itself. A `LATE` warrant shows that the named
guardians and the authority all stayed silent, not which of them is to blame.

## Why a bundle is not sealed so that other guardians can read the partials

A reviewer asked to seal each guardian's bundle for the other guardians too, so
that an honest guardian can publish a dishonest one's bundle. The envelope
already has a slot for each guardian, and the guardian command already
publishes the bundles of the others at the notice date. What a guardian cannot
read inside is the partial itself: each item carries `V = k_i·R_e + t·A`,
encrypted to the authority's key `A`. That is deliberate. If guardian `j`'s
partial `k_j·R_e` were readable by guardian `i`, then `i` would combine it with
its own `k_i·R_e` (Lagrange) and open the transfer alone, before the authority
and before the notice date: after the first delivery, 2-of-3 would become
1-of-3. So the partials stay encrypted to the authority, and only the sealed
items travel to the other guardians.

## RPC window

The contract never reads the token, so a guardian checks each `R_e` against
the transfer event through the RPC, which keeps events for about 7 days. A
warrant about an older transfer could not be reviewed. `npm run archive` reads
the window the RPC still has and appends the token's events, with the signed
envelope of each transfer, to a file that carries its SHA-256 and the hash of
its previous version. The guardian's `review` and
`npm run verify -- --archive <file>` read it for what the RPC no longer has,
and check each archived transfer against its signed transaction: a tampered or
swapped entry fails, and so does an entry whose transaction is not a
`confidential_transfer` to the token, is not signed by the sender of the
transfer, or whose event does not carry the `r_e_point`, the recipient and the
ciphertexts the sender signed. A transfer a sponsor paid for comes inside a
fee bump: its events and the archive carry the fee bump's hash, and these
checks read the inner transaction, the one the sender signed (the sponsor's
signature does not count). The file's own SHA-256 is computed by whoever
writes it, so none of that proves that the transaction entered a ledger: the
guardian then asks the testnet's Horizon, a source outside the file, and uses
the entry only if Horizon knows the transaction, says it succeeded (the token's
verifier accepted its proof), at the ledger the archive says, with the same
envelope, as the transaction that entered the ledger (Horizon also answers for
the hash of the transaction inside a fee bump; such an entry is refused). That
ledger, Horizon's, is the one that decides "older than the RPC
window": an archived transaction inside the window that the RPC does not know
is refused (the RPC is asked first, and the file is never used for a recent
transfer). What the archive cannot do: prove it is complete (an
omitted event only gives "not found", never a false match), or fill a day
nobody ran it, more than a week back; it reports such a gap. There is no
external anchor of its hash yet, and someone (the issuer, or the operator of
an instance) has to run it every day.

## Registry admin

With the OpenZeppelin v0.8.0 registry, adoption is a `grant_role` of `manager`
to the Warrant contract. The registry's admin keeps the power to re-grant
`manager` to anyone and have them rotate the key of the id away from the
quorum, unless it renounces its admin role. Future transfers would then be
encrypted to the new key. This cannot be prevented from Warrant's side. It is
visible: the rotation is an on-chain event, `npm run verify` fails when the
registry key is not the group key, and `npm run verify -- --watch` prints the
change as it happens. Transfers made before the rotation stay under the
quorum key.

Our fix for OpenZeppelin #983 removes this in `Bound` mode: the manager binds
the id to the Warrant contract once (`bind_auditor`), after which only that
contract can register or rotate the key, and only with a proof of possession.
On testnet the manager's own `rotate_key`, with a valid proof for a key it
holds, was refused (`npm run demo:pop`): the registry asks for the bound
contract's authorization, which the manager cannot give. Until OpenZeppelin ships such a fix,
the v0.8.0 limit applies to every live deployment. What renouncing costs in recovery, and what each lost share leaves: [KEY_LIFECYCLE.md](KEY_LIFECYCLE.md).

**The token's admin.** The confidential token keeps its own admin, the
issuer's: OpenZeppelin v0.8.0's token exports `freeze` and `unfreeze`,
`set_compliance_config`, `grant_role` and `clawback`, and a two-step admin
handover. Those powers are the issuer's and outside what Warrant guarantees,
which is who can read the amounts under its auditor id. None of them rewires
the token's auditor or verifier (its code has no setter for either and no
upgrade), and `clawback` takes a proof whose private witness is the whole
auditor secret key (constraint CB1 of OpenZeppelin v0.8.0's clawback
circuit, `K_aud = k_aud·H`, with `K_aud` read from the registry under the
account's auditor id), which no one holds under the quorum, so it is not
available under a Warrant key ([ISSUERS.md](ISSUERS.md), "Freeze yes, seize
no").

## What the verifier and the page trust

`npm run verify` and the transparency page recompute what can be recomputed:
every proof of knowledge, `K` as the sum of the dealers' commitments, each
`K_i`, each delivery proof against the revealed scope. Everything else they
read from the contract's storage through one RPC, the public testnet RPC
(`https://soroban-testnet.stellar.org`, the page and the command alike):
votes, deliveries, violations, the group key, the registry's key, the events,
the hash of the wasm, and the time of the latest ledger. An RPC that answers
with a whole, coherent and false instance passes the recomputation, which only
shows that the data agree with each other. This version has no option to read
a second provider and compare; for a decision that matters, read the same
contract through another RPC or a node of your own.

What a dishonest or broken RPC can no longer turn into an `ok` (audit of Dec
18, 2026, fixed on Dec 19):

- **The code.** The executable is read only from a persistent instance entry
  of the contract asked for; an entry of another contract is an unknown
  executable, which fails. Only a build of `deployments/warrant-wasm.json` for
  an instance that no later build superseded is an `ok`; an earlier build
  gives a warning that names what it lacks, and the gate skeleton or a cost
  bench fails. The page carries the pins it was built with, so it fails an
  unpinned build even when the archive it reads has no pin list.
- **The time.** The states (Approved, Delivered, `LATE`, the notice date) are
  recomputed from the close time of the latest ledger. With no close time from
  the RPC the read fails; the local clock is never used.
- **What it could not read.** A fact the verifier had to check and could not
  (a scope's `R_e` whose transfer it cannot read, the code compared with no
  pin, a bundle listed as published whose items did not come back, the
  redistributions with no event to date them) is a SKIP line, never an `ok`:
  `npm run verify` then exits with 3, and the page says "Not fully checked"
  instead of "Rechecked here". With `--evidence` the setup and the warrant are
  checked too: a failure gives REJECTED, a SKIP at most PENDING, and PENDING
  (a SKIP, or a scope still sealed) exits with 3, never 0. Without
  `--token` (or `--instance`) the transfer behind an `R_e` is read from
  whatever contract its transaction called, so that check is a SKIP.
- **The token.** A token named by `--token` or by the instance file is not
  taken as the confidential token (verification of Dec 20, N1): `npm run
  verify` and the page read what it runs and is wired to and judge it with
  the rules of the guardians' review (`packages/chain/src/token-rules.ts`):
  the pinned code of OpenZeppelin's confidential token, wired to the
  contract's own registry and to a verifier pinned by address, with no admin,
  no account in any role and the SDK's keys. A token that is not fails the
  setup, the scope's `R_e` and the opening of an evidence package (REJECTED).
  A token that could not be read, a snapshot taken before that reading
  existed, or a run outside a checkout with no pins is a SKIP (the page
  carries the pins it was built with). The reading goes through the same RPC
  as everything else.
- **The instance file.** The registry and the auditor id come from the
  contract's `config()`; a file that names another registry, id, guardian
  address or X25519 key fails, and a guardian's label is shown only on the
  chain's guardian with that address.
- **A sponsored transfer.** A transfer sent inside a fee-bump envelope is read
  from its inner transaction, and a transfer that cannot be read is a gap with
  its reason; one such transfer no longer stops the run. The guardian's event
  archive (`packages/guardian/src/archive.ts`) reads it the same way: the
  entry is kept under the fee bump's hash, the one its events carry, the
  checks read the inner transaction, and only the sender's signature on it
  counts (the archive section above). So a sponsored transfer older than the
  RPC's window is read from the archive like any other.
- **A malformed published item.** A point a guardian published that does not
  decode is a failed delivery proof (`BadProof`), in the verifier, the page
  and the authority's opening, not an exception that stops them.
- **The event archive.** `npm run archive` asks again for a transfer whose
  transaction the RPC did not return, ends with a WARNING and exit code 1 when
  one is still missing, and asks for it again on every later run while the
  RPC may still have it. Once its ledger is older than the RPC's window it is
  lost for good: named in a plain line, not asked for, no exit code 1 (a cron
  job that stayed red for ever would be ignored); the archive still lacks it.

**The secrets of the authority and the operator are not encrypted.** The
guardian's keystore covers only the guardian's folder. The authority's and
the operator's files under `~/.warrant` (or `WARRANT_HOME`) are plain JSON
with mode 600 on Linux and macOS and no protection of their own on Windows:
`authority.json` (the Grumpkin secret `a`, which opens every partial the
guardians deliver to it, and the X25519 secret that opens the sealed scope and
the order texts before the notice date), `operator.json` (a Stellar secret,
which with `--import-secret-env` can be the registry admin's), `warrants/`
(the order texts and their salts, secret until the notice date) and
`results/` (the amounts opened). A copy of that folder (a backup, a synced
folder, a disk image) gives all of it. Keep it out of synced folders, on an
encrypted disk, and on testnet only; moving these files into the guardian's
keystore is planned, not built.

**The operator's deploy.** `npm run operator -- deploy` checks its options,
shows what it will do (wasm and pin, registry, auditor id, token, guardians,
profile, the registry role it gives, the file it writes) and asks before it
touches the network (`--yes` in a script). It does not replace an instance
file that names a deployed contract without `--force`, and gives the
registry's role only to the current pinned build unless `--grant-unpinned`.

## Known limits

Found in the internal review of December 2026 ([INTERNAL_REVIEW.md](INTERNAL_REVIEW.md))
and accepted for this version:

- **Warrants of an authority nobody endorsed.** Any account can propose itself
  as an authority and open warrants (on testnet this costs nothing). The
  guardians refuse them, because the authority has no name in the instance
  file, but each run of `npm run guardian -- next` reads every warrant, and
  `status` lists only the last 10, so a flood slows the guardian and hides real
  warrants from `status`. An instance for real use would require an endorsed
  authority in `open_warrant`; that is a contract change for a later version.
- **A delivery with less than the scope.** The contract checks each item a
  guardian publishes, not that every transfer of the scope is among them, so
  a guardian can approve, deliver fewer items or none that are right for one of
  them, and the warrant still reads `Published` with no violation. `npm run
  verify` and the page warn and name the missing transfers, and the authority's
  command opens the others and names the ones that stay closed; the third
  guardian can deliver in its place before the warrant expires.
- **Rent of the code.** Every write keeps the instance and its wasm alive for
  30 days; when the code falls under 15 days left, whoever makes the next call
  (often a guardian) pays the rent of about 120 KB of wasm (119,638 bytes on
  `warrant-dec20`). `docs/COSTS.md` has
  the measured fees; the rent is not split.
- **Working entries and long notice dates.** The scope envelope and the sealed
  deliveries live 30 days after their last use, and a notice date can be up to
  120 days away in the deployment profile. Publication then reads entries the
  network has archived; anyone can restore them (`stellar contract restore`),
  but this path has not been run on testnet: every run used notice dates of
  minutes.
- **Revealing a rejected or expired warrant.** `reveal_scope` is allowed for
  any warrant at its notice date, as the design says (whoever holds the scope
  after the notice date), so the authority or a guardian can make public which
  transfers a refused warrant asked about. The trail then shows refused
  requests too; whether a jurisdiction wants that is a policy choice this
  version does not offer.

- **A share is as safe as the guardian's account.** The encryption at rest
  protects the guardian's files in copies of `~/.warrant` and from other
  accounts, not malware or another
  person acting as the guardian's own account, which can ask the same keystore
  for the data key. The folder is bound to one account on one computer; the
  backup is the way to move it. On a computer where no system keystore answers
  the command asks for a passphrase at a terminal, or stops; it writes clear
  text only with `WARRANT_KEYSTORE=off`, which the demos use.

- **Old shares after a redistribution.** A redistribution changes who can
  act from then on. It does not take a share away from a guardian that left:
  that share and any other share of the same generation, kept by a second
  departed guardian or by a current one that did not erase it, still open
  every transfer under `K`, past and future, for good, since `K` does not
  change. The guardian command erases the old share when the generation
  advances and a departed guardian's share on its next run; nothing on chain
  can show that it happened, and overwriting a file does not guarantee the
  bytes are gone (an SSD, a snapshot, a backup or a synced folder may keep
  them, still sealed by the guardian's keystore, which is what protects them). With two dealers, the third old share is not
  even used, and is erased only if its guardian runs its command.
  Generations do not mix: an old share and a new share do not combine.
- **From generation 2 on, a share comes back from the chain with
  `identity.json`** (audit of Dec 18, P4). Each dealer seals `s_j(i)` to the
  X25519 key of new guardian `i`'s card, and the boxes stay on chain with the
  trail (`reshare_dealing` events and `ReshareDealing` entries). A share of
  generation 2 or later is a combination of those subshares, so whoever holds
  a guardian's `identity.json`, or a backup of it, recomputes that guardian's
  share of every generation it held with that key, whether `share.json` was
  erased or not; a guardian that left keeps its `identity.json` (it publishes
  its trails with it). The key is permanent (`init` reuses the identity) and a
  refresh with the same cards keeps it, so such a refresh protects against a
  stolen `share.json`, not against a stolen `identity.json`: two
  `identity.json` files of guardians that held shares of a common generation
  from 2 on, taken at any two times, give `k`. Generation 1 is not affected:
  a DKG share includes the guardian's own term `f_i(i)`, which is never
  sealed. This version's answer is a refresh to new identities, each old
  folder destroyed once its command has nothing more to do
  ([KEY_LIFECYCLE.md](KEY_LIFECYCLE.md), "Refresh the shares"); a key per
  redistribution, published on chain by each new guardian and erased after,
  would make that unnecessary, and is a contract change.
- **Any two guardians can replace the third.** The set is no longer fixed for
  the life of the instance by whoever deployed it: two current guardians
  choose the next set, without the third's consent or the issuer's. The
  proposal and the approval are public, but this version has no public delay
  before the dealings.
- **A cancelled redistribution revokes nothing.** Once two new guardians
  received good subshares from two dealers, they hold `k` between them; a
  cancellation, and the erasure the guardian command does, change that only
  on honest computers.

## Out of scope

- Weaknesses of the OpenZeppelin v0.8.0 stack itself (its audit coverage and
  the non-ZK UltraHonk flavour, stellar-contracts#996).
- Transfers encrypted to an old single key before adoption: they stay readable
  by whoever holds that key.
- Clawback and auditor-side disclosure proofs for accounts under a Warrant key
  (they need one prover holding `k`); mixed mode keeps them under another
  `auditor_id`.
- Legal validity of a warrant. Profiles are illustrative, not legal advice.
