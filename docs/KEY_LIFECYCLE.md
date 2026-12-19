# Key lifecycle

What happens to the quorum's key after the key ceremony: replacing a
guardian, refreshing the shares, backing up a share, losing one or two
shares, a suspended guardian, and the registry admin's choice between
renouncing and keeping the power to recover. For each event: what runs today,
with the real commands, what the code cannot do and why, and what a later
version could do. Testnet only; in every recorded run the guardians were
accounts on one machine.

## What an instance fixes for life

- **One key per instance.** The DKG epoch (`npm run operator -- status`
  prints `dkg epoch <n>`) starts at 1 and moves on only when an epoch fails
  with fewer than two qualified dealers; the same three guardians then start
  again with fresh polynomials (contract tests in
  [src/test/dkg.rs](../contracts/warrant/src/test/dkg.rs) and
  [src/test/review.rs](../contracts/warrant/src/test/review.rs); not run on
  testnet with the current build). Once a key is confirmed, nothing opens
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
| Replace a guardian | A redistribution of the shares, same key and instance: proposed with `npm run guardian -- reshare --cards ...`, approved by a second guardian, in both registry modes and after the admin renounced. Ran on testnet on Dec 18, 2026 | Taking the old share away from the guardian that left |
| Refresh the shares | The same redistribution with the same three cards: new shares of the same key | Making a leaked old share useless unless every old share is erased |
| Back up a share | `npm run guardian -- backup <file>` and `restore <file>`, tested offline | Rebuilding a share from the chain |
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
   days (the other two can).
3. The operator may write the new guardians into the instance file and
   publish it (`git pull` for the reference instance):
   `npm run operator -- update-guardians --cards <new card>` (labels from the
   cards given, else from the file). The commands work with the old file
   until the redistribution completes, and with the new one meanwhile; if the
   redistribution is cancelled, the commands keep working and say so, and the
   operator runs `update-guardians` again, which writes the current guardians
   back.
4. A second current guardian runs `npm run guardian`, which shows who stays,
   leaves and joins and asks "Approve replacing the guardians? (y/n)"
   (`npm run guardian -- reshare <id>` shows the same and asks too; without a
   terminal it approves only with `--confirm` and the code that `status`
   shows). Its share is
   dealt to the new guardians right away. From this approval until the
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
5. The other current guardians deal on their next `npm run guardian -- next`
   (the contract checks that each dealer redistributes its own share). Each
   new guardian, with its identity and the instance file, runs
   `npm run guardian -- next`: it checks its subshares, computes its share
   and confirms with a proof that it holds that share, which the contract
   checks against the verification key it computed. The third confirmation
   starts the next generation of shares, and each guardian's command then
   replaces its old share with the new one: "guardians replaced, same key".
6. The guardian that left is told so on its next run, and its old share is
   erased from its computer. Its `npm run guardian -- next` still publishes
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
known to it.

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
`CBDJIMI5VROWOYCUO4O3LXUXC53TD5ADGGWRULPT7D3FCAHZWI2UZVP7`, the local build of
the redistribution branch, not pinned yet), a real confidential transfer went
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
leaked before the refresh is then useless only if the other old shares are
erased, which is the guardian command's job and cannot be checked from
outside. Tested offline (contract test
`a_proactive_refresh_keeps_the_cards_and_changes_every_share` in
[src/test/reshare.rs](../contracts/warrant/src/test/reshare.rs)); not run on
testnet.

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
command cannot erase a copy it does not know about. A restored old backup
does not match the new `K_i`: the command refuses it and never deals or
delivers with it, so it cannot get its guardian suspended ("Lose one share"
below says how to get a new share).

- **Both files matter.** `identity.json` holds the account secret, which signs
  as the guardian's address, and the X25519 secret, which opens the sealed
  scope. Both are fixed in the guardian's card, so a share without them
  cannot act.
- **A backup is a second copy of the share.** Whoever holds the file and its
  passphrase holds the share: keep them in different places.
- **Without a backup, a share cannot be rebuilt from the chain.** A share sums
  the guardian's own term `f_i(i)`, which lives only in its polynomial file,
  deleted once the key exists. The contract accepts a sealed copy for oneself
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
  not check out stalls the redistribution for a day and nobody is blamed. The
  disputed subshare could be revealed in clear and checked against `b0` and
  `b1` on chain, as `answer_complaint` does in the key ceremony.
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
