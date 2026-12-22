# Internal review, December 2026

This is an **internal adversarial review, not an external audit**. It was done
by the project itself on December 16, 2026, with two separate passes that
tried to break the design: one on the cryptography (DKG, threshold proof of
possession, sealed envelopes, delivery proofs) and one on the contract and the
tools around it (votes, publication, the event archive, deployment). Each
finding below came with a concrete scenario; most were reproduced as a failing
test before anything changed. No external cryptographer or auditing firm has
reviewed Warrant (see [SECURITY.md](../SECURITY.md)). Finding C8 came from a
later pass, on December 17, over the published build (`warrant-rfc9591`), and
is recorded here in the same form. The passes of December 18 and 20, over
what changed after them, are summarized in "Later passes", below.

## Scope

- `contracts/warrant` at commit `58b242e` (the `warrant-phase3` build) and the
  #983 registry it binds to in `Bound` mode, as far as Warrant uses it.
- `packages/core`, `packages/chain` (with its in-memory contract used by the
  tests), `packages/guardian`, `packages/cli` and `packages/tools`.
- The documents that make security claims: README, `docs/PROTOCOL.md`,
  `docs/THREAT_MODEL.md`, `contracts/warrant/INTERFACE.md`.

Not in scope: the OpenZeppelin v0.8.0 contracts and circuits, the UltraHonk
verifier, the Stellar network itself, and the machines and habits of the people
who will run the guardians.

## Method

For each finding rated critical, high or medium, a test that reproduces the
scenario was written first and run to see it fail. A finding whose test could
not be made to fail would have been recorded as refuted, with no code change;
none was. Then the smallest change that makes the test pass was made, and the
whole suite (TypeScript tests, repository tests, `cargo test`, `clippy`,
`fmt`) was run before each commit. Low findings were fixed when the fix was
small and safe; the others are accepted and listed in
[THREAT_MODEL.md](THREAT_MODEL.md), section "Known limits".

The contract changed, so it was rebuilt and pinned as `warrant-phase4` in
[deployments/warrant-wasm.json](../deployments/warrant-wasm.json) (sha256
`a165917f1c39594b6aa1a4d1b2fbd260b37e1bc09d4dbb7babd01101fde5306e`, built from
commit `ed0f3bf`), and `npm run demo:pop` and `npm run demo -- --full` were run
again on testnet with it (commit `4010b22`). The `--full` run ended with 28
facts checked (26 ok, the 2 expected warnings, 0 failed) and the evidence
package ACCEPTED; `npm run verify` on the `demo:pop` instance found 24 facts,
all ok. These counts are those of that run; later commits added checks, so
`npm run verify` reports more facts today. Evidence in
`contracts/warrant/evidence/testnet-pop.json` and
`contracts/warrant/evidence/testnet-demo-live-dec16.json`, costs in
[COSTS.md](COSTS.md). Read again on Dec 20 with `npm run verify -- --snapshot
fixtures/demo/snapshot.json`, before the recording of that day replaced it in
`fixtures/demo`, that run gave 29 facts (27 ok, the same 2 warnings, 0
failed): the extra fact is the check that the instance runs a pinned build.

## Summary

| Id | Severity | Finding | Decision |
|---|---|---|---|
| C1 | High | A sealed scope copied into another account's warrant was opened for that account | Fixed |
| A1 | High | The event archive accepted a transfer that never entered a ledger | Fixed |
| A2 | High | One silent guardian blocked the proof of possession, and the DKG, forever | Fixed |
| C8 | High | Shares revealed in answer to complaints could leave the key to one guardian, and the contract still made it | Fixed (pinned from `warrant-dec18` on) |
| C2 | Medium | A share of zero was valid on chain and refused by the guardian, which blocked the DKG | Fixed |
| C3 | Medium | A guardian that disappears in the middle of the DKG blocked the key forever | Fixed |
| A3 | Medium | The earlier vote of a guardian suspended later still decided a pending warrant | Fixed |
| A4 | Medium | One unreadable delivery envelope stopped publication of the whole trail | Fixed, with a residual limit |
| A5 | Medium | Nothing checked that an instance runs a pinned build | Fixed |
| C4 | Low | In the proof of possession, a signer that commits and never answers was never blamed | Fixed (with A2) |
| C5 | Low | A disqualification between a share computation and its confirmation left a wrong stored share | Fixed |
| C6 | Low | The complaint outcome named "FalseComplaint" blamed a complainer it could not prove wrong | Fixed |
| C7 | Low | Low-order X25519 keys were accepted for guardians and authorities | Fixed |
| M1 | Low | A review was clean for an unnamed authority with no legal text | Fixed (with C1) |
| A6 | Low | An authority nobody endorsed can open warrants without limit | Accepted risk |
| M2 | Low | The rent of the code falls on whoever makes an ordinary call | Accepted risk |
| M3 | Low | Publication over entries the network archived was never exercised | Accepted risk |
| M4 | Observation | The scope of a rejected or expired warrant can be revealed | Accepted, documented |
| Known (a) | Medium | `operator deploy` took any local build, even an old one | Fixed (with A5) |
| Known (b) | Low | A complaint about an unreadable share answered with the right share came out "false" | Fixed (with C6) |

No finding was refuted: every scenario rated medium or above reproduced as a
failing test.

## Findings

### C1. Sealed scope not bound to its authority (high): fixed

**Scenario.** Any account proposes itself as an authority, copies
`scope_hash`, `legal_basis_hash` and the sealed scope of an existing warrant
from the chain, and opens a warrant of its own. The scope envelope's `info`
named only the instance and the scope hash, so the copy opened for the
guardians, every automatic check passed, and the guardian command endorsed the
unknown authority as part of `approve`. Two approvals would deliver partials
encrypted to the copier's key, which could then read the transfers the real
authority asked about.

**Fix.** The scope envelope is sealed with
`info = "WARRANT_SCOPE_ENVELOPE_V2" || instance || strkey(authority) ||
legal_basis_hash || scope_hash`, so a copy under another authority or another
legal basis does not open. The review is clean only when the authority has a
name in the instance file and the legal basis text in the instance file
matches the hash on chain (M1).

**Commit** `f52ec0a`. **Tests** `packages/guardian/test/flow.test.ts`
("another account copies a warrant's scope_hash, legal basis and sealed scope
into a warrant of its own; the guardians refuse it"), and
`packages/core/test/wire.test.ts` (`scopeEnvelopeInfo`).

### A1. Archive accepted a phantom transfer (high): fixed

**Scenario.** The archive stores each transfer's signed transaction envelope,
and the transaction hash does not cover the signatures. An authority could
take the envelope of a real transfer Y, change the fee, drop the signatures,
append an event with the new hash, and reseal the file's SHA-256. The guardian
used the archive for any hash the RPC did not know, checked only that the
envelope hashed to the cited hash and carried the cited `R_e`, and reported
"R_e matches the transfer on chain". Y would be opened while the trail cites a
transaction that never existed.

**Fix.** An archived transfer is accepted only when its transaction calls the
token contract, its source account is the sender of the transfer, and it
carries a valid signature of that source. The archive is consulted only for a
ledger older than the oldest one the RPC keeps, so a recent transfer must come
from the RPC. The review says when a transfer came from the archive.

**Residual.** The archive still cannot prove inclusion in a ledger: a sender
could sign a second copy of its own transfer. The sender already knows its own
amounts, so such a copy does not open anything the sender could not disclose
itself. With an archive written by someone working with the sender, though,
the signed transfer need not copy anything: it can carry any `r_e_point`,
since the guardian checks neither its proof nor its result, and the answer is
then a static Diffie-Hellman query on a point of the sender's choice
(`docs/PROTOCOL.md`, section 13).

**Commit** `7a5de7a`. **Tests** `packages/guardian/test/archive.test.ts`
(four "review A1" cases: a copy that never entered a ledger, a copy re-signed
by another account, a transaction to another contract, and an archived
transaction inside the RPC window).

### A2 and C4. A silent guardian blocked the proof of possession and the DKG (high, low): fixed

**Scenario.** In `Bound` mode, a guardian commits first in every
proof-of-possession session and never answers; `pop_restart` reopened the
session with nobody blamed, forever. In the DKG, a guardian that does not post
round 2, or does not confirm, kept `confirm_dkg` at `DkgIncomplete` forever,
with no way to complain or move on. In `Bound` mode the auditor id is bound
before the DKG and cannot be bound again, so the id would stay without a key.

**Fix.** `pop_restart` blames a signer that did not answer while the other
signer did (event `pop_silent`); a blamed guardian cannot commit again in that
epoch, and the other two finish. For the DKG, see C3 (`dkg_timeout`).
Changed after the audit of Dec 18 (C1): when the blamed guardian was honest
and the saboteur was one of the other two, the instance could not finish at
all. Silence now keeps a guardian out of the next session only, a wrong
partial still keeps it out for the epoch (`faulted`), and no session keeps
out so many guardians that fewer than two may commit.

**Commits** `ed0f3bf` (contract), `344d321` (guardian command).
**Tests** `contracts/warrant/src/test/review.rs`
(`a_signer_that_commits_and_never_answers_is_blamed_when_the_session_restarts`,
`two_silent_signers_restart_without_blame`, and the DKG tests listed under C3).

### C8. A share revealed in answer to a complaint left the key to one guardian (high): fixed

Found on December 17, after this review, on the published build.

**Scenario.** A share revealed by `answer_complaint` is public, and each
guardian holds its own polynomial and the share every dealer sent it. Each
polynomial is a line, so one revealed `f_j(i)` gives every guardian other
than `i` the whole of `f_j`, and its `a_j0`. Guardian 3 complains against
dealers 1 and 2, both reveal the right share, and guardian 3 is then
disqualified (a wrong answer to a complaint against it, a day without
answering, or no round 2). The contract made the key over dealers 1 and 2,
and `k_3 = f_1(3) + f_2(3)` was public: guardian 1 or 2 alone computed `k`
with Lagrange on {its own index, 3}. Writing the tests showed two more cases:
one revealed share is enough (guardian 3 complains against dealer 1 only and
is then disqualified: guardian 2 knows `f_2(3)` itself), and no
disqualification is needed (guardians 2 and 3 complain against each other and
both are answered: guardian 1 holds `k`, and the key came out with no sign).
The usual argument for Joint-Feldman still holds against the adversary, which
learns nothing it did not already know; what leaks goes to honest guardians,
so one compromise, or a fault followed by one compromise, opened everything,
against the two this scheme states.

**Test that failed first.** `contracts/warrant/src/test/exposure.rs`, on the
contract of the published build: seven of its eight tests failed with "the
contract made the key of epoch 1 (in the registry: true), and guardian(s)
[1, 2] compute its k alone from their own secrets and the shares revealed on
chain" (guardian 2 alone with one revealed share, guardian 1 alone in the
case of the two guardians that complained against each other). The eighth,
an answered complaint whose complainer stays a dealer, passed before and
after.

**Fix.** Before making the key, `complete_dkg` (called by `confirm_dkg` and
`dkg_timeout`; answering or resolving a complaint never makes the key) checks
whether some guardian `m` knows `a_j0` for every qualified dealer `j != m`,
that is, whether each such dealer has a `ShareRevealed` complaint against it
by a guardian other than `m`. If so, no key is made: the epoch fails with
`dkg_failed` and the next one starts. The in-memory contract mirrors the
rule. `npm run verify` fails on a key made this way and names the guardian
that could open it alone; a read-only scan on December 17 of every instance
cited in [EVIDENCE.md](EVIDENCE.md), the ones with complaints being in
sections 3, 12 and 13, found none affected. Liveness cost: one malicious
guardian can force a failed epoch each time, visibly on chain; in the case of
two guardians that complained against each other, the chain shows the pair
but not which of the two lied. The change is in the pinned builds from
`warrant-dec18` on; the instances deployed before them, the reference
instance of Dec 18 among them, predate it, and none had a complaint that
could set it off.

**Commits** `6fb4799` (the tests, failing), `c219cea`, `d518c8f`, `aaf9f5a`.
**Tests** `contracts/warrant/src/test/exposure.rs`
(`a_disqualified_guardian_whose_share_every_dealer_revealed_gets_no_key_made`,
`the_same_when_the_guardian_is_disqualified_for_not_answering`,
`the_same_when_the_guardian_is_disqualified_by_dkg_timeout`,
`dkg_timeout_does_not_make_such_a_key_either`,
`one_revealed_share_of_a_disqualified_guardian_lets_the_other_dealer_open_alone`,
`two_guardians_that_complained_against_each_other_leave_the_key_to_the_third`,
`the_same_through_dkg_timeout`,
`an_answered_complaint_whose_complainer_stays_qualified_still_makes_the_key`),
`packages/guardian/test/complaint.test.ts` ("guardians 2 and 3 cannot open
each other's box") and `packages/tools/test/checks.test.ts` ("shares revealed
in answer to complaints that leave k to one guardian fail").

### C2. A share of zero blocked the DKG (medium): fixed

**Scenario.** A dishonest dealer picks `a0 = -a1`, so its share to guardian 1
is 0. The contract accepts 0 as a share; the guardian's `verifyShare` refused
it, complained, the dealer revealed 0, the contract ruled against the honest
complainer, and the guardian then refused the revealed share again and got
`AlreadyComplained` on every run. It never confirmed, so the key never came
out.

**Fix.** `verifyShare` accepts `0 <= share < n`, like the contract. After an
answered complaint the guardian uses the revealed share and never complains
twice against the same dealer.

**Commit** `c9f644e`. **Tests** `packages/core/test/dkg.test.ts` ("a share of
zero that matches the commitments verifies") and
`packages/guardian/test/complaint.test.ts` ("a dealer whose share to guardian 1
is zero").

### C3. A guardian that disappears blocked the key forever (medium): fixed

**Scenario.** A guardian posts round 1 and disappears, or posts everything and
never confirms. The other two wait forever; `complain` gives `DkgIncomplete`;
the contract has no admin and no upgrade, so only a new instance would help.

**Fix.** A new function `dkg_timeout(epoch)`, callable by anyone once the
epoch has not changed for `DKG_STEP_WINDOW` (one day) and no complaint is
open. It disqualifies the guardians holding the DKG up: first those that have
not posted round 1, else round 2, else, with both rounds complete, those that
have not confirmed, unless two have confirmed, in which case the key is made
from those two confirmations. A disqualified dealer's commitments leave K and
every K_i. The guardian command calls it by itself and computes its share over
the final dealer set. `npm run verify` recomputes the key over the dealers
that were not disqualified.

**Commits** `ed0f3bf`, `344d321`, `8487018`. **Tests**
`contracts/warrant/src/test/review.rs`
(`a_guardian_that_never_posts_round_one_is_disqualified_after_the_window_and_the_other_two_make_the_key`,
`a_guardian_that_never_posts_round_two_is_disqualified_after_the_window`,
`a_guardian_that_never_confirms_does_not_block_the_key_and_one_confirmation_is_not_enough`,
`a_timeout_waits_for_open_complaints_and_for_the_window_after_the_last_step`),
`packages/guardian/test/dkg-timeout.test.ts` (three "review C3" cases) and
`packages/tools/test/checks.test.ts` ("a key made without a disqualified
dealer is recomputed over the dealers left").

### A3. A suspended guardian's earlier vote still counted (medium): fixed

**Scenario.** Guardian 2 approves pending warrant 2, then is suspended for a
violation in warrant 1. Guardian 1 approves warrant 2: two approvals, so it
became `Approved`, but guardian 2 can no longer deliver and guardian 3 can no
longer approve. The warrant could never be opened. Rejections behaved the
same.

**Fix.** `approve`, `reject` and `approve_authority` count only votes of
guardians that are not suspended, as `extend` already did. `npm run verify`
counts the same way.

**Commits** `ed0f3bf`, `8487018`. **Tests**
`contracts/warrant/src/test/review.rs`
(`a_suspended_guardians_earlier_approval_does_not_decide_a_pending_warrant`,
`a_suspended_guardians_earlier_rejection_does_not_close_a_pending_warrant`,
`a_suspended_guardians_earlier_endorsement_does_not_activate_an_authority`)
and `packages/tools/test/checks.test.ts` ("the earlier approval of a guardian
suspended since does not count").

### A4. One unreadable envelope stopped the trail (medium): fixed, with a residual limit

**Scenario.** A dishonest guardian approves and delivers first, with a 3-byte
envelope. At the notice date the honest guardian's command revealed the scope
and then failed on the bad envelope, never publishing its own bundle, on every
run, and the same error stopped its other warrants. The authority's tools
failed at the same point.

**Fix.** A guardian publishes its own bundle first. A bundle of another
guardian that does not open, or whose items do not match the `bundle_hash`
committed on chain, is reported and skipped, and the guardian goes on with the
rest of the trail and with its other warrants. The authority's tools skip such
a bundle too and say so.

**Residual.** A bundle that nobody can open is never published, so a violation
inside it is never recorded on chain. If its guardian is one of the two
approvers, the authority cannot open the warrant: this costs availability, not
secrecy. Listed in the threat model.

**Commit** `2a5ee4e`. **Tests** `packages/guardian/test/publish.test.ts` (two
"review A4" cases).

### A5 and known defect (a). No check that an instance runs a pinned build (medium): fixed

**Scenario.** `npm run operator -- deploy` without `--wasm` took any build
found in `contracts/warrant/target`, even one of an old commit, and nothing
downstream noticed: the guardians ran normally and `npm run verify` said
ACCEPTED, because neither read the code hash of the instance.

**Fix.** `operator deploy` deploys the last pinned build by default (from
`wasm/warrant/`, checked against its pin) and refuses a local build with
another hash unless `--local-build` is given. The guardian command reads the
wasm hash of the instance from its ledger entry and stops when it is not one
of the pins in `deployments/warrant-wasm.json`. `npm run verify` reads the same
hash from the chain (not from the instance file) and fails on the same
condition.

**Commit** `785b6a0`. **Tests** `packages/guardian/test/operator-wasm.test.ts`
("a local build that is not the pinned build is refused, unless asked for
explicitly", "a local build equal to the pin is the pinned build"),
`packages/guardian/test/flow.test.ts` ("a guardian refuses an instance whose
contract runs a wasm that is not a pinned build") and
`packages/tools/test/checks.test.ts` ("verify reads the instance's wasm from
the chain and fails when it is not a pinned build").

### C5. A share computed over an outdated dealer set (low): fixed

**Scenario.** A guardian reads the DKG status, computes its share over three
dealers and sends `confirm_dkg`; before that transaction lands, a complaint is
decided against a dealer. The confirmation then counts for the new dealer set,
and the stored share no longer matches K_i.

**Fix.** When the key comes out, the guardian command recomputes its share
over the dealers that are still qualified and stores that one.

**Commit** `344d321`. **Test** `packages/guardian/test/dkg-timeout.test.ts`
("the dealer set changes between a guardian's share computation and its
confirmation: the share is computed again over the final set").

### C6 and known defect (b). "FalseComplaint" blamed an honest complainer (low): fixed

**Scenario.** A dealer seals an unreadable share, or a readable wrong one, and
reveals the right share when the honest guardian complains. The contract saw
only that the revealed share verifies and recorded `FalseComplaint`, which the
documents read as "the complainer is blamed". The sealed box is not verifiable
on chain, so the contract cannot know who was right.

**Fix.** The outcome is now `ShareRevealed`: the revealed share verifies, the
complainer uses it, and nobody is blamed. The documents say that this case
does not catch the dealer.

**Commit** `ed0f3bf`. **Tests** `contracts/warrant/src/test/dkg.rs`
(`a_complaint_answered_with_the_right_share_blames_nobody_and_the_epoch_goes_on`),
`contracts/warrant/src/test/review.rs`
(`a_complaint_answered_with_a_matching_share_blames_nobody`) and
`packages/guardian/test/complaint.test.ts`.

### C7. Low-order X25519 keys (low): fixed

**Scenario.** A guardian card with a low-order X25519 point passed the
constructor; nobody could then seal a DKG share to that guardian. An authority
with such a key made every delivery fail. Denial of service only.

**Fix.** The constructor (`BadGuardians`) and `propose_authority`
(`BadX25519`, error 58) refuse zero and the low-order points of Curve25519.

**Commit** `ed0f3bf`. **Test** `contracts/warrant/src/test/review.rs`
(`low_order_x25519_keys_are_refused_for_guardians_and_authorities`).

### M1. Clean review for an unnamed authority (low): fixed with C1

The review now fails its `authority-label` check when the instance file has no
name for the authority, and has a `legal-basis` check that needs the legal
text in the instance file with the SHA-256 on chain. **Commit** `f52ec0a`.
**Test** `packages/guardian/test/flow.test.ts` ("a warrant whose legal basis
text is not in the instance file is not approved").

### A6. Unendorsed authorities open warrants without limit (low): accepted risk

Any account can propose itself and open warrants; on testnet that is free.
The guardians refuse them (C1 and M1), but `next` reads every warrant on each
run and `status` shows only the last 10. Requiring an endorsed authority in
`open_warrant` changes who can start the first warrant of a new authority,
which is a design change for a later version, not a small fix. Listed in the
threat model.

### M2. Rent of the code paid by an ordinary call (low): accepted risk

Every write keeps the instance and its wasm alive for 30 days once they fall
under 15; the call that crosses the threshold pays the rent of the code. This
is how Soroban rent works for a contract with no admin. Documented in the
threat model and in `docs/COSTS.md`.

### M3. Publication over archived entries not exercised (low): accepted risk

The scope envelope and the sealed deliveries live 30 days after their last
use, while a notice date can be 120 days away in the deployment profile. Any
entry the network archived can be restored by anyone, but this path was not
run on testnet. Listed in the threat model.

### M4. Revealing a rejected or expired warrant (observation): accepted, documented

`reveal_scope` does not look at the decision, as the design allows: whoever
holds the scope may reveal it after the notice date. The threat model now says
that the trail can show refused requests too.

## Later passes: the audit of Dec 18 and the verification of Dec 20

The findings above are those of Dec 16 and 17. Two later passes, internal and
adversarial like this one and not an external audit, went over what changed
after them, above all the redistribution of shares
([PROTOCOL.md](PROTOCOL.md), section 15) and the guardian command around it.
The other documents cite their findings as "audit of Dec 18, P1" or
"verification of Dec 20, N1"; the numbering restarts in each part's report, so
each citation says what the finding was. The method was the one above: a
concrete scenario for each finding, and for the serious ones a test that
failed before the change.

| Pass | Code reviewed | Parts, one reviewer each | Findings |
|---|---|---|---|
| Audit of Dec 18 | commit `a3d317a` | contract C1 to C5, cryptography K1 to K5, protocol P1 to P6, guardian command G1 to G10, tools F1 to F15; and the documents against the code, D1 to D15 | 41 in code: 12 critical, 18 important, 11 minor |
| Verification of Dec 20, round 1 | `b5c0f40`, with the fixes of Dec 18 | the same five parts, each finding of Dec 18 checked again (closed, partly closed or declared), and new ones: contract N1 to N7, cryptography N1 to N5, protocol N1 to N6, guardian command V1 to V7, tools N1 to N14 | 39 new: 5 high, 4 medium, 17 low, 13 informational |
| Round 2 | `5b41c70`, with the fixes of round 1 | the same five parts | 16: 2 high (protocol R1 and R3), 3 medium, 3 low, 8 informational |
| Round 3 | `14967a4`, with the fixes of round 2 | cryptography, protocol, guardian command | 12: 1 high (protocol S2), 3 medium, 3 low, 5 informational |
| Round 4 | `acde487` to `241f78b`, the fix of S2 and S3 | protocol | 7: 1 high (T1), 2 low (T2 and U1), 4 informational |

The high finding of round 3 was in how the command read a signature: a
guardian that sent its DKG calls through another account, authorized in an
authorization entry, went unseen as having signed them, so its bad share to
an honest guardian never became a complaint, and its complaints against both
honest dealers went unanswered and failed the epoch (protocol S2 and S3).
The command now takes both forms Soroban authorizes, and a round authorized
in a form it cannot verify stops the ceremony with a warning that names
the dealer (`acde487`,
`ad17e26`, `e5dc8d8`). The others fixed: `approve` and `extend` without a
code, after a first reading that skipped the question, no longer vote what no
screen showed (cryptography R3-1 and R3-2, `e90b9be`, `ae3862c`); `update-guardians` keeps `previousGuardians` after a
redistribution (protocol S1, guardian command R3-1, `cc98122`); and a
departure read after a run had started erases nothing without the instance
file (R3b, found while writing these documents, `7792653`). Three points of
the tools' round 2 followed: `npm run verify` and the page name the current
build of a superseded one's chain and read `previousGuardians` (`f245977`,
`5a49a76`, `eaa31b7`).

Round 4 looked at that fix. A dealer that used its own key in a form the
command did not read, a muxed `M...` source or a call from inside a contract
of its own, was neither taken as signed nor warned about (T1): a muxed
source now counts as its base account, and any other transaction behind a
dealer's round is unverified, with the named warning (`e1caa29`, which also
states the residue in full, T2). Because a lying RPC can show an honest
dealer's round that way, the warning names the RPC too and says to check
the dealer's rounds through another RPC or Horizon first (`241f78b`). U1 is
open: a call whose target is a muxed contract address stops the command
with a raw error instead of the named warning.

What was fixed is in the code and its tests, and in the documents that
describe it: the guardian command hands over no share, point of a polynomial
or nonce on what the RPC says alone (audit K1 to K3 and P2; verification N1,
R1 and R3; [THREAT_MODEL.md](THREAT_MODEL.md), "Assumptions"); a
confirmation is bound to the screen that computer showed (verification,
cryptography N2); `npm run verify` no longer counts what it did not check as
a success, and reads the instance's code, registry and token from the chain
(audit F1 to F3, F9 and F10; verification, tools N1). The contract's fixes are in the builds pinned as
`warrant-dec18` and `warrant-dec20`
([deployments/warrant-wasm.json](../deployments/warrant-wasm.json));
`npm run verify` warns on an instance of an earlier build and names the
fixes it lacks, as it does for the first reference instance
([EVIDENCE.md](EVIDENCE.md), section 15).

What stays is stated where it applies:

- From generation 2 on, a share comes back from the chain with
  `identity.json` (audit P4): [THREAT_MODEL.md](THREAT_MODEL.md), "Known
  limits".
- The contract does not tie a card's X25519 key to the owner of its address;
  the guardian command checks it (audit P1): THREAT_MODEL, "Threats".
- What still rests on the RPC: two cases of a hidden extension or a rejected
  warrant shown approved, and the liveness a lying RPC can cost, also in a DKG
  complaint: transactions it hides, or no longer keeps after about 7 days, and
  a dealer's round it makes look authorized in a form the command cannot
  verify, which stops the ceremony (audit K2; verification N1 and R2; round
  3, O1 and S2): THREAT_MODEL, "Assumptions", and
  [PROTOCOL.md](PROTOCOL.md), section 3.
- One RPC endpoint for the three guardians and the tools (audit F15), and the
  secrets of the authority and the operator in plain files (audit F13):
  THREAT_MODEL, "Assumptions" and "What the verifier and the page trust".
- The name of an authority in the instance file is its own claim (audit G4):
  THREAT_MODEL, "Threats".
- A bundle of more than 53 items is never published (verification, contract
  N3): PROTOCOL, section 6; a guardian can delay the proof of possession
  without ever sitting out (verification, contract N4): both in
  [INTERFACE.md](../contracts/warrant/INTERFACE.md), section 10.
- The date voted for in an extension stays recorded on that computer if the
  vote fails, and that computer publishes only from it (round 3, protocol
  I12): PROTOCOL, section 7.
- The command checks a signature against the testnet's network passphrase,
  written in its code, so on another network it would refuse every complaint
  (round 3, cryptography R3-3); it refuses any network other than the testnet
  ([packages/guardian/README.md](../packages/guardian/README.md)).

Running the redistribution and the guardian command on testnet, on Dec 18 and
Dec 20, found three more defects, each fixed with a test: the end-to-end
script did not answer the approval question that now names the endorsement
(`3dd8ab9`); a redistribution that completed between two reads of one run
was adopted only on the next run (`3124e3e`); and the command refused to
approve and deliver as a third approver once two guardians had delivered,
which the contract allows until the warrant expires (`892ad3b`).

## Left out

- No external audit or formal verification. The DKG, the threshold proof of
  possession and the delivery proofs rest on arguments in
  [PROTOCOL.md](PROTOCOL.md), tests, shared vectors and differential tests
  against arkworks, not on proofs.
- `dkg_timeout` ran in tests only for this review: its window is a day. It
  ran on testnet later, on Dec 17, together with `resolve_complaint`
  (`contracts/warrant/evidence/testnet-dkg-deadlines.json`), and both again
  on the current build on Dec 22
  (`contracts/warrant/evidence/testnet-dkg-deadlines-dec20.json`). The
  `pop_silent` blame ran in tests for this review, and later the same day on
  testnet (`contracts/warrant/evidence/testnet-pop-silent.json`).
- The machines, key storage and operational security of the people who will
  run the guardians.
- The OpenZeppelin v0.8.0 stack and the #983 registry patches beyond the calls
  Warrant makes.

## Designs reviewed and dropped (Dec 17, 2026)

Two mechanisms designed for the next version were dropped on Dec 17, 2026,
after an internal adversarial review of the idea, before any code reached the
main branch. Neither is in the contract.

**Bonded share reports** (planned as "provable share compromise"). Each
guardian would lock a bond, and anyone who proved knowledge of a guardian's
share, with a Schnorr proof bound to the reporter's address, would have that
guardian suspended and collect its bond. Dropped because:

- a report cannot attribute a leak: in 2-of-3, any two shares interpolate the
  third, so two guardians can report the honest one and take its bond;
- a guardian that means to leave or sell its share reports itself through a
  friend's address and gets its bond back at once, and the share still works;
- selling the whole key goes unpunished: two guardians who compute `k`
  jointly and sell it lose nothing, and a report of the whole key names
  nobody;
- a buyer's counter-bond neutralizes it: "any whistleblowing mechanism that
  collects a whistleblowing deposit D can be rendered ineffective by some
  retaliation mechanism collecting a deposit (t - 1) D" (Kelkar, Ganesh,
  Partap, Bonneau and Weinberg, "Breaking Omertà", ACM CCS 2025,
  [eprint 2025/1582](https://eprint.iacr.org/2025/1582));
- the mechanism is folklore: Chiang, David, Frederiksen, Mondal and Yeniaras
  ([eprint 2024/794](https://eprint.iacr.org/2024/794), note 5) describe the
  "folk-lore approach of an 'ante-contract'", a stake that can be "partially
  retrieved through proving knowledge of the party's secret key share";
- a bond held in XLM would keep away the institutional guardians an issuer
  is most likely to name.

**Tripwire transfers.** A named watchdog would make real confidential
transfers and publish a hash of each one's opening secret, and whoever
revealed such an opening outside every published warrant would trigger an
on-chain alarm and collect a bounty. Dropped because:

- whoever decrypts a transfer can recompute the public tripwire hash from its
  own opening, recognize the tripwire and withhold it;
- any account can void an alarm with a sham warrant: it proposes itself as an
  authority, opens a warrant whose scope covers the tripwire, and reveals that
  scope at the notice date, which needs no approval (M4 above);
- the watchdog knows each tripwire's secret by construction, so an alarm is
  only as credible as the watchdog's word;
- the idea exists as the Sting Framework (Kelkar, Li, Jean-Louis, Ortega
  Pérez, Babel, Miller and Juels,
  [eprint 2024/1676](https://eprint.iacr.org/2024/1676)), which uses a trusted
  enclave to make its bait because a verifier that makes the bait itself
  "only convinces V, and not any public party".

The third design of the same review, replacing a guardian while the key
stays, was kept: [PROTOCOL.md](PROTOCOL.md), section 15, and its testnet run
in [EVIDENCE.md](EVIDENCE.md), section 14.
