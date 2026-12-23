# Key lifecycle

What happens to the quorum's key after the key ceremony: replacing a
guardian, refreshing the shares, backing up a share, losing one or two
shares, a suspended guardian, and the registry admin's choice between
renouncing and keeping the power to recover. For each event: what runs today,
with the real commands, what the code cannot do and why, and what a later
version could do. Testnet only; the guardians were accounts on one machine
in every recorded run except the key ceremonies, the first warrant and the
guardian swap of the reference instance (three people, each on their own computer:
[EVIDENCE.md](EVIDENCE.md), sections 15, 18, 19 and 21).

## What an instance fixes for life

- **One key per instance.** The DKG epoch (`npm run operator -- status`
  prints `dkg epoch <n>`) starts at 1 and moves on only when an epoch fails:
  fewer than two qualified dealers are left, or the shares revealed in answer
  to complaints would let one guardian compute `k` alone (`dkg_failed`); the
  same three guardians then start again with fresh polynomials (contract
  tests in [src/test/dkg.rs](../contracts/warrant/src/test/dkg.rs),
  [src/test/review.rs](../contracts/warrant/src/test/review.rs) and
  [src/test/exposure.rs](../contracts/warrant/src/test/exposure.rs); on
  testnet an epoch started again only on the `warrant-phase2` build, under an
  earlier rule). Once a key is confirmed, nothing opens
  another epoch, and the contract never calls `rotate_key` again
  (`finalize_key` refuses a key already in the registry).
- **Three guardians and a threshold of two.** `__constructor` in
  [contracts/warrant/src/lib.rs](../contracts/warrant/src/lib.rs) sets the
  first three; there is no admin and no upgrade. Who the three are can change
  only by a **redistribution of the shares**, which keeps the key (below).
  Any two current guardians can start one, without the third's consent or
  the issuer's.
- **A suspension has no undo** (`suspend` sets a flag that nothing clears,
  kept by address: a redistribution that names the guardian again keeps it
  suspended), but a redistribution can leave the suspended guardian out of
  the next set.

So replacing guardians keeps the instance and the key; only a new key (after
two lost shares, or by choice) means a new instance with a new key ceremony,
and only the registry can point the auditor id at it.

## At a glance

| Event | What works today | What does not |
|---|---|---|
| Replace a guardian | A redistribution of the shares, same key and instance: proposed with `npm run guardian -- reshare --cards ...`, approved by a second guardian, in both registry modes and after the admin renounced. Ran on testnet on Dec 18 and Dec 20, 2026, the last on the current build `warrant-dec20` | Taking the old share away from the guardian that left |
| Refresh the shares | A redistribution to three new identities of the same guardians: new shares of the same key, out of reach of the old `identity.json` files (with the same three cards: new shares, but not against a stolen `identity.json`) | Making a leaked old share useless unless every old folder is destroyed |
| Back up a share | `npm run guardian -- backup <file>` and `restore <file>`, tested offline | Rebuilding a share from the chain with the guardian command |
| Lose one share | The other two still open every warrant, as 2 of 2, and can redistribute to three again | Getting the old share back without a backup |
| Lose two shares | Nothing opens the old key again; new transfers become readable again only if the admin can still rotate the id | Any recovery of the old key |
| A guardian is suspended | The other two act as 2 of 2, and can redistribute without it | Lifting it; revoking the share it holds |
| The registry admin renounces | Nobody can rotate the key away from the quorum; guardians can still be replaced | Undoing it; recovering from two lost shares |

## Replace a guardian (or all three)

A redistribution gives the same key `K` to three new cards: the current
guardians deal their own shares, the new guardians check what they receive
and confirm, and the contract computes the new verification keys itself
([docs/PROTOCOL.md](PROTOCOL.md), section 15). The registry is not called,
so it works in `V080` and `Bound` mode, with or without the admin, and the
new set opens every transfer made before.

1. The new guardian runs `npm run guardian -- init --label "<name>"` and sends
   its card.
2. A current guardian proposes, with the cards of the three guardians it
   wants (the two that stay and the new one):
   `npm run guardian -- reshare --cards <card> --cards <card> --cards <new card>`.
   Its approval counts, and on its own it holds nothing: warrants open and
   are voted on as usual. The contract refuses while an approved warrant still
   waits for a delivery before its expiry. If nobody approves within a day,
   anyone cancels the proposal, and its proposer cannot propose again for 7
   days (the other two can), unless another guardian's approval was held by
   an approved warrant waiting for a delivery (the proposal records it).
3. The operator may write the new guardians into the instance file and
   publish it (`git pull` for the reference instance):
   `npm run operator -- update-guardians --cards <new card>` (labels from the
   cards given, else from the file). It also keeps the current guardians in
   `previousGuardians`, taken from the file as published (not from its RPC):
   the guardian command takes a file that already lists the new guardians
   only when the network's current guardians are exactly those, so a lying
   RPC cannot pass its own keys off as theirs (verification of Dec 20, N1).
   The commands work with the old file until the redistribution completes,
   and with the new one meanwhile. A guardian that leaves erases its old
   share only with the new file: its command takes the network's word that
   it left only when the file no longer lists it, lists it with its key in
   `previousGuardians`, and lists exactly the network's guardians; with the
   old file it refuses, says why and erases nothing (verification of Dec 20,
   R3), also in a run already under way when the redistribution completes
   (R3b). `update-guardians` run again after the end keeps `previousGuardians`;
   on a file not updated during the redistribution it sets them from the
   file's guardians when `--cards` gives the card of each new guardian (else
   it says so and leaves them out). The next redistribution's file replaces
   them, so a guardian that left runs its command before that file is
   published; `update-guardians` names the ones it no longer covers. A file
   without the field leaves the old share on that guardian's computer and
   its commands refuse: nothing is opened or lost, and a file that has it
   (`update-guardians` with the cards, or the one written during the
   redistribution, in git's history) lets the command finish. If the
   redistribution is cancelled, the
   commands keep working and say so, and the operator runs `update-guardians`
   again, which writes the current guardians back.
4. A second current guardian runs `npm run guardian`, which shows who
   proposed and who approved, who stays, leaves and joins, and each new card
   with its address and X25519 key, whether the instance file names it, and,
   in red, a card that carries another key for an address that has one now,
   then asks "Approve replacing the guardians? (y/n)"
   (`npm run guardian -- reshare <id>` shows the same and asks too; without a
   terminal it approves only with `--confirm` and the code that its screen
   and `status` show, a code that changes if anything on the screen
   changes). Check each new key against the card its holder sent you. A card
   in red is refused unless the guardian of that address confirmed its new
   key by another channel and the command gets `--allow-key-change`. The
   cards shown are recorded on this computer, and its share is dealt only to
   exactly those cards, in the dealing phase that follows the second
   approval; the approval names those cards on chain (`cards_hash`), and the
   contract refuses it for any other cards (`CardsMismatch`). From this
   approval until the
   redistribution ends, no warrant opens and nobody votes on a warrant
   (extensions and endorsements go on); a warrant left undecided when it
   completes is not decided by the new set, and the authority opens it
   again. The hold lasts minutes in practice. At most: five more steps can
   each open a new one-day window (86,400 s), up to three dealings and the
   first two confirmations, so with each step 86,400 s after the one before,
   `reshare_timeout` is accepted 6 × 86,400 + 1 = 518,401 s (six days and
   one second) after the approval, provided someone calls it as soon as a
   window closes. A step that comes later, before anyone has cancelled, is
   still accepted and opens a new window; the guardian command calls
   `reshare_timeout` whenever it runs past a closed window.
5. The proposer deals on its next `npm run guardian -- next` (the contract
   checks that each dealer redistributes its own share); a guardian deals only
   in a redistribution it proposed or approved on that computer, to the cards
   it saw. The current guardian that did not approve does not deal unless it
   agrees: it runs `npm run guardian -- reshare <id>`, which shows the same
   screen, asks as in step 4 (or takes that screen's `--confirm` code),
   records its agreement and deals. It is needed when it stays and one of the
   two approvals is from the guardian being removed: `npm run guardian -- next`
   then says the new guardians wait for its dealing, and `npm run guardian`
   asks it to agree and deal. It is also needed when an approver cannot deal
   (it lost its share). The new guardians take a dealer that leaves only when
   no staying guardian is left to deal: they wait for a staying one for the
   whole window, and only a staying guardian without a share leaves itself
   out (its confirmation then comes first). So a guardian being removed cannot
   stall its removal with a bad subshare while both guardians that stay hold
   their shares and deal within the window, and the first new guardian to
   confirm runs this command (the first confirmation fixes the dealers); when
   one of them lost its share,
   the leaving share is needed and can stall it (`docs/PROTOCOL.md`, section
   15, "Limits"). Each
   new guardian, with its identity and the instance file, runs
   `npm run guardian -- next`: it checks its subshares, computes its share
   and confirms with a proof that it holds that share, which the contract
   checks against the verification key it computed. The third confirmation
   starts the next generation of shares, and each guardian's command then
   replaces its old share with the new one: "guardians replaced, same key".
6. The guardian that left is told so on its next run, and its old share is
   erased from its computer (from generation 2 on, its `identity.json` can
   still recompute it: "What stays behind"). Its `npm run guardian -- next` still publishes
   the trail of the warrants it delivered in its generation at their notice
   date, and says "there is nothing more for you to do on this instance",
   with exit code 3, only when no such trail is left: a scheduler can stop
   running it on that code.
7. `npm run verify` shows each generation, checks each dealer's `b0` against
   its `K_j` and recomputes every new `K_i` from the dealings.

If the redistribution stands still for a day (a guardian does not deal, a
subshare does not check out, or a new guardian does not confirm: all three
must), anyone cancels it (`reshare_timeout`, done by the guardian command)
and the current shares keep working. Each command erases the new share it
computed for a cancelled redistribution, and a new guardian it would have
added is told so. A cancellation revokes nothing, though: two new guardians
that already received good subshares from two dealers hold shares of the
same `k` on a new line, and together they open everything under `K`. Cancel
because of a doubt about a new guardian only before it confirmed, and do not
name the same doubtful card again.

**What stays behind.** The contract cannot erase a share. A guardian that left
and kept its share, together with any other share of the same generation
(another guardian that left, or a current one that kept its old share), still
opens every transfer under `K`, past and future, for good: the key does not
change. The guardian command erases old shares; nobody can check it did. With
two dealers, the third old guardian's share is not used at all, so it is
erased only if that guardian runs its command. An old share and a new share
do not combine. What the departed guardian saw while it was a guardian stays
known to it. From generation 2 on, erasing `share.json` is not enough: the
subshares of every redistribution stay on chain sealed to the X25519 key of
each card, so a guardian's `identity.json` (kept by a guardian that left, to
publish its trails) recomputes its share of every generation it held with
that key, and two such files of guardians of a common generation give `k`
("Refresh the shares" says how to leave old identities behind).

**What erasing means.** The guardian command overwrites a secret file with
zeros, flushes it and removes it; replacing `share.json` with the new share
also zeroes the old bytes on Linux and macOS, not on Windows. That does not
guarantee the bytes are gone: an SSD, a journaling or copy-on-write file
system, a snapshot, a backup, or a synced folder (OneDrive, iCloud Drive,
Dropbox) may keep copies. What protects those copies is the keystore: every
secret file is sealed with the data key of `keystore.json`, which the system
keystore (or the passphrase) holds, so a copy opens only for someone who can
use that keystore, which includes anyone running as this user on this
computer. With `WARRANT_KEYSTORE=off`, which only the demos use, the files are
clear text.

**Evidence.** On Dec 18, 2026 (UTC), three guardian processes made a key in
`Bound` mode on the testnet (instance
`CBDJIMI5VROWOYCUO4O3LXUXC53TD5ADGGWRULPT7D3FCAHZWI2UZVP7`, on the build
pinned since as `warrant-reshare`), a real confidential transfer went
under it, guardian 3 was replaced by a guardian 4 with guardians 1 and 2
dealing, and the third confirmation, with guardian 4's proof that it holds
its share,
[f5a7bae9...](https://stellar.expert/explorer/testnet/tx/f5a7bae966cf358575585964a5d55e66e4f8e5410e460b5202ef07357ec1363c),
started generation 2. The registry key did not change, guardian 3's next run
erased its share, and a warrant on the transfer from before, delivered by
guardians 1 and 4
([9f57fc5c...](https://stellar.expert/explorer/testnet/tx/9f57fc5cec20d266c0d6241cc73789238a8a68e2d2fc4105f41a552297905fb4),
[e321c588...](https://stellar.expert/explorer/testnet/tx/e321c588f88e7526c18a037a811a9c0f4943535db8bc15cd237d8bf014fc45e6)),
opened exactly as the SDK's `auditTransfer` does with the whole key
([evidence/testnet-reshare.json](../contracts/warrant/evidence/testnet-reshare.json)).
The same run was repeated on Dec 20 on `warrant-dec18` (instance
`CCWK5AW5DHHPDXH2F34D5V4GA7IWIOJX2OPYSTAVTZBG6JTSBV4EVXTK`,
[evidence/testnet-reshare-dec18.json](../contracts/warrant/evidence/testnet-reshare-dec18.json))
and on the current build (instance
`CAZGCHWEPMA6OCZCUJSAEUNOMCYKCBVIUIBOWWRSFFVPTY3YWYDCKCEI`,
[evidence/testnet-reshare-dec20.json](../contracts/warrant/evidence/testnet-reshare-dec20.json)),
where the second approval names the cards (`cards_hash`). On Dec 23 the
reference instance replaced its guardian 1, the author, between people on
their own computers ([EVIDENCE.md](EVIDENCE.md), section 21).

**A new key instead.** A new instance and key ceremony remain the way to a
new key, in `V080` mode while the registry admin still holds its role: the
operator deploys it with the three cards
(`npm run operator -- deploy --cards <card> --cards <card> --cards <card> --registry <C...> --auditor-id <id> --token <C...> --out <file>`),
the guardians run `npm run guardian` on the new instance file, and the third
confirmation calls `rotate_key`. Transfers made before stay under the old key,
and a warrant about one of them goes to the old instance. On Dec 15, 2026,
with an earlier build (`npm run gate:cycle`,
[examples/gate](../examples/gate/README.md)), a second instance,
`CAN3VAOH5HXDZZVJRDNJLRWC3G6THOFPAULBQTFYJYUKEGF75KP36TLF`, took auditor id 3
over from a first one, `CA6DZGWFBRY36APSBB7SYZJY2M2ZKQEC26CGB2EFY4OH7LTG3PGSDPMQ`:
its third confirmation,
[6e3f87f9...](https://stellar.expert/explorer/testnet/tx/6e3f87f9c117359587e18b8587a60cff57c967811a64259769f008de6a6ef766),
carries the registry's `auditor_rotated` event. In `Bound` mode, or once the
admin renounced, the key of that id never changes.

## Refresh the shares

The same redistribution with the same three cards
(`npm run guardian -- reshare --cards <card 1> --cards <card 2> --cards <card 3>`)
gives every guardian a new share of the same key, in the spirit of proactive
secret sharing (Herzberg, Jarecki, Krawczyk and Yung, 1995). A share that
leaked before the refresh is then useless only if no other old share can be
had: the guardian command erases `share.json`, which nobody can check from
outside, and from generation 2 on that is not enough with the same cards,
because each `identity.json` recomputes the old shares from the chain (next
paragraph). Against that, refresh to new identities. Tested offline (contract test
`a_proactive_refresh_keeps_the_cards_and_changes_every_share` in
[src/test/reshare.rs](../contracts/warrant/src/test/reshare.rs)); not run on
testnet.

**The same cards do not cover `identity.json`.** Each subshare is sealed to
the X25519 key of the new card and stays on chain with the trail, so from
generation 2 on a guardian's `identity.json`, or a backup of it, recomputes
its share of every generation it held with that key, erased or not. A
refresh with the same cards keeps the same keys: an `identity.json` stolen
before it opens the new subshares too. An address keeps its key (the command
refuses a card with another key for a guardian's address), so a refresh
that helps against that moves each guardian to a new identity, a new address
and a new key, as a replacement of all three:

1. Each guardian makes a new identity in a new folder and keeps the old one:
   `npm run guardian -- init --label "<name>"` with `WARRANT_HOME` set to the
   new folder ([packages/guardian](../packages/guardian/README.md)), and sends
   the new `card.txt` by a channel the others recognize.
2. With the old folders, as in "Replace a guardian": one guardian proposes the
   three new cards, a second checks each new key against the card it
   received and approves; the two deal. Each new identity, run with its
   folder and the instance file, confirms, and adopts its share on its next
   run.
3. Each old folder's `npm run guardian -- next` says the guardian left and
   erases the old share. Once it says "there is nothing more for you to do on
   this instance" (exit code 3: no trail of the old generations left to
   publish), destroy that old folder, `identity.json` included, and every
   backup of it, unless that identity also guards another instance. Back up
   the new folder.

Tested offline: `P4: a refresh to new identities leaves the new shares out
of reach of the old identity.json files`, in
[packages/guardian/test/reshare-new-identities.test.ts](../packages/guardian/test/reshare-new-identities.test.ts);
not run on testnet. The protection starts only when the old folders are
destroyed, not at the redistribution: until then each old `identity.json`
still recomputes its old shares from the chain, and two of them give `k`.
An old folder is destroyed only when it has no trail left to publish, which
can be as late as the farthest notice date of a warrant it delivered for,
because publishing needs its X25519 key: the command opens the sealed scope
and its bundles on chain with that key at the notice date. The guardian
command does not keep them in clear to publish without the key, so the old
X25519 key cannot be erased at the redistribution. What remains: the new
`identity.json` holds every future share of its guardian until the next
refresh of this kind, and destroying a folder is erasure by its owner, which
nobody can check. A key per
redistribution, published on chain by each new guardian and erased after
it, would make the new identities unnecessary; it is a contract change
(below).

## Back up a share

`npm run guardian -- backup <file>`, run after `group key created`, writes
`identity.json` and every instance file, `share.json` included, sealed with a
passphrase (scrypt and ChaCha20-Poly1305).
`npm run guardian -- restore <file>` puts them back on another computer or
account, where that system's keystore protects them
([packages/guardian](../packages/guardian/README.md#backup-and-restore-optional)).
Tested offline in
[packages/guardian/test/backup.test.ts](../packages/guardian/test/backup.test.ts)
(restore on another simulated computer, a wrong passphrase, a newer share
never replaced); no restore on a second machine is recorded. After a
redistribution, a backup made before it holds the old share: make a new one
and destroy the old one (with its passphrase), since the old share it holds,
with one other old share, still opens everything under `K`; the guardian
command cannot erase a copy it does not know about. From generation 2 on,
any backup, old or new, also recomputes its guardian's earlier shares, since
it holds `identity.json` ("Refresh the shares"). A restored old backup
does not match the new `K_i`: the command refuses it and never deals or
delivers with it, so it cannot get its guardian suspended ("Lose one share"
below says how to get a new share).

- **Both files matter.** `identity.json` holds the account secret, which signs
  as the guardian's address, and the X25519 secret, which opens the sealed
  scope. Both are fixed in the guardian's card, so a share without them
  cannot act.
- **A backup is a second copy of the share.** Whoever holds the file and its
  passphrase holds the share: keep them in different places.
- **Without a backup, the guardian command does not rebuild a share from the
  chain.** A generation 1 share sums the guardian's own term `f_i(i)`, which
  lives only in its polynomial file, deleted once the key exists. A share of
  generation 2 or later could be recomputed from the boxes of the
  redistribution with `identity.json`, which the command does not do (the
  same fact is a limit: "Refresh the shares"). The contract accepts a sealed copy for oneself
  in `post_dkg_shares` (test `a_copy_for_oneself_does_not_replace_another_guardians_share`
  in [src/test/reads.rs](../contracts/warrant/src/test/reads.rs)), but the
  guardian command does not post one.

## Lose one share

The guardian command says so ("the group key was created, but this computer
has no share for it", with the way back below), its `review` shows `FAIL` on
the share check, and `approve` refuses.
Any two guardians open a transfer (every pair is tested in
`threshold_equals_sdk`, [packages/core/test/threshold.test.ts](../packages/core/test/threshold.test.ts),
and all three pairs opened a real testnet transfer in `npm run gate:threshold`), so every
warrant still opens, but as **2 of 2**: each remaining guardian can block
alone, and one more loss stops openings.

What to do, in this order:

1. `npm run guardian -- restore <file>` if there is a backup. A backup made
   since the last redistribution brings the share back, and that is all. A
   backup made before it holds an old share: the command refuses it ("your
   stored share does not match K_i on chain", with a pointer to this
   section) and never deals or delivers with it. Go on to step 2.
2. Two guardians that still hold shares redistribute to three again
   (above): a new card for the third guardian, or its old card if its
   identity survived. They are the dealers, and the lost share is not used.
3. With the old card, the guardian that lost its share runs
   `npm run guardian -- next` as usual. If it restored an old backup, its
   command moves that file, unchanged, to `share-unmatched.json` (never
   overwritten: `-2`, `-3`... if the name is taken) and says so in one
   sentence. It deals nothing, confirms as a new guardian, and keeps the new
   share once the redistribution completes; only then is
   `share-unmatched.json` erased. If the redistribution is cancelled, the file
   stays, and the next redistribution that names the guardian again starts
   from step 3.

Tested offline in
[packages/guardian/test/reshare.test.ts](../packages/guardian/test/reshare.test.ts):
`a guardian that lost its share, named again with its own card, gets a new
share` and `a guardian that restored a backup from before a redistribution
gets a new share`.

## Lose two shares

One share alone opens nothing (`single_share_fails`, same test file), and a
redistribution needs two dealers. So:

- **Every transfer already encrypted to that key is unreadable, for good**, to
  everyone: no warrant, no issuer, no guardian opens it again. The token keeps
  working: users keep their funds and their own keys; what is lost is the
  auditor's reading.
- **New transfers stay under the dead key until the registry key changes.**
  In `V080` mode with an admin, a new instance and key ceremony fix that from
  the rotation on. With a renounced admin, or in `Bound` mode, the key of that
  id never changes, so new transfers under it are unreadable too.
- **Accounts cannot move to another id.** In OpenZeppelin v0.8.0, `register`
  refuses an account already registered (`AccountAlreadyRegistered`,
  [storage.rs](https://github.com/OpenZeppelin/stellar-contracts/blob/v0.8.0/packages/confidential/src/storage.rs)).
  Holders would open new accounts under another id, if one can still be
  created: in `Bound` mode the manager can bind a new id; with a renounced
  `V080` admin nobody can. Not tested.

A single auditor key has the same outcome after one loss; the quorum survives
the loss of any one share, and a redistribution restores its margin.

## A suspended guardian

A violation (`OutOfScope`, `WrongPoint`, `BadProof`) suspends its guardian:
on testnet, guardian 2 in the demo
([0eaea068...](https://stellar.expert/explorer/testnet/tx/0eaea068111e35760b6f593a8e0b49a0ffcbdb7bb2b2e17e63dd23661047bb97)).
From then on it cannot vote, endorse, extend, deliver, commit to the proof
of possession, propose, approve or deal in a redistribution, and its earlier
votes stop counting (contract tests
`a_suspended_guardian_cannot_vote_extend_endorse_or_deliver` in
[src/test/warrant.rs](../contracts/warrant/src/test/warrant.rs) and the three
`a_suspended_guardians_earlier_...` tests in
[src/test/review.rs](../contracts/warrant/src/test/review.rs)). The other two
continue as 2 of 2, and can redistribute to a set without it; a suspension
follows the guardian's address, so it stays suspended if it is named in the
new set, now or later. With two guardians suspended, nothing can be
redistributed: proposing, approving and dealing need guardians not
suspended.

- **A suspension does not revoke the share.** It is a flag in the contract.
  The suspended guardian still holds its share, and with one other share of
  the same generation it can open, off chain and without a trace, any
  transfer under that key. A redistribution leaves it out of the next set but
  does not take that share away.
- **Not possible:** lifting a suspension, even one caused by a bug in a
  guardian's software.

## Renounce the registry admin, or keep it

| | `V080`, admin kept | `V080`, admin renounced | `Bound` (our #983 proposal) |
|---|---|---|---|
| Someone can rotate the key away from the quorum | Yes, the admin: a public `auditor_rotated` event that `npm run verify -- --watch` reports | No | No: the manager's own `rotate_key` failed on testnet ([f13099c0...](https://stellar.expert/explorer/testnet/tx/f13099c0a51324b7d28ae2eca0493d876cc12ca1232e2ebf9147be6de4d57b73)) |
| Replace guardians, keeping the key | Yes, a redistribution | Yes, a redistribution | Yes, a redistribution |
| Recover from two lost shares | Yes, a new instance | No | No, for that id |
| Undo | | No: `renounce_admin` is final | No: the binding is permanent |

`npm run check-mainnet` prints the renunciation as step 6 of its adoption plan
and executes nothing: revoke every other `manager`, check that no role can
grant `manager`, then `renounce_admin`
([packages/tools/src/check-mainnet.ts](../packages/tools/src/check-mainnet.ts)).
Whether a binding should be transferable is one of the two questions we asked
OpenZeppelin on the issue ([upstream/openzeppelin-983](../upstream/openzeppelin-983/README.md)).

A middle ground is governance, not code: keep the admin, held by a multisig
whose signers are independent of the issuer (Remura's registry admin is
already a 2-of-3 multisig, per `npm run check-mainnet`). A rotation then needs
that threshold and stays public. Nothing in Warrant enforces it.

Decide before adoption: renouncing buys the guarantee that nobody rotates the
key away, and pays for it with the recovery from two lost shares; replacing
guardians no longer depends on it.

## What a later version could do (not built)

- **A public delay before the dealings.** A fixed wait (for example 7 days)
  between the approval and the dealings, announced by an event, would let
  the guardian being removed and the issuer react off chain; it needs a new
  field in the deployment profile.
- **A complaint round in the redistribution.** Today a subshare that does
  not check out stalls the redistribution for a day and nobody is blamed.
  Revealing the disputed subshare in clear, as `answer_complaint` does in the
  key ceremony, would give every other new guardian that received a subshare
  from the same dealer that dealer's old share (two points of its line), and
  a new guardian that is also an old one `k`; a complaint round needs a proof
  about the sealed box that does not open it.
- **A key per redistribution.** Each new guardian publishes on chain, signed
  by its address, an X25519 key for one redistribution; dealers seal to it,
  and its command erases the secret at adoption or cancellation. A share of
  generation 2 or later would then leave the chain with that erasure, and a
  refresh with the same cards would protect against a stolen `identity.json`.
- **Re-key inside the instance.** A new key ceremony after a confirmed key,
  started by two guardians, with `rotate_key` sent by the contract itself; in
  `Bound` mode with a new proof of possession, which works because the
  contract is the bound address. Past transfers would stay on the old key, so
  a share that leaked stops mattering for new transfers, without relying on
  erasure.
- **Another threshold or size.** The redistribution keeps 2 of 3; the same
  step can move to another threshold or number of guardians (CHURP, Maram et
  al., 2019), which this contract does not offer.
- **A share rebuilt from the chain**, from a sealed copy of the guardian's own
  term, which the contract already accepts.

Each is a contract change: a new pinned build and a new instance. An id
already bound in `Bound` mode stays with the instance it is bound to.
