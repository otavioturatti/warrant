# Key lifecycle

What happens to the quorum's key after the key ceremony: replacing a
guardian, backing up a share, losing one or two shares, a suspended guardian,
and the registry admin's choice between renouncing and keeping the power to
recover. For each event: what runs today, with the real commands, what the
code cannot do and why, and what a later version could do. Testnet only; in
every recorded run the three guardians were three accounts on one machine.

## What an instance fixes for life

- **Three guardians, set in the constructor.** `__constructor` in
  [contracts/warrant/src/lib.rs](../contracts/warrant/src/lib.rs) says it:
  "Fixed for the life of the instance: no admin, no upgrade." No function
  adds, removes or replaces a guardian.
- **One key per instance.** The DKG epoch (`npm run operator -- status`
  prints `dkg epoch <n>`) starts at 1 and moves on only when an epoch fails
  with fewer than two qualified dealers; the same three guardians then start
  again with fresh polynomials (contract tests in
  [src/test/dkg.rs](../contracts/warrant/src/test/dkg.rs) and
  [src/test/review.rs](../contracts/warrant/src/test/review.rs); not run on
  testnet with the current build). Once a key is confirmed, nothing opens
  another epoch, and the contract never calls `rotate_key` again
  (`finalize_key` refuses a key already in the registry).
- **A suspension has no undo** (`suspend` sets a flag that nothing clears).

So every change below means a **new instance with a new key ceremony**, and
only the registry can point the auditor id at the new key.

## At a glance

| Event | What works today | What does not |
|---|---|---|
| Replace a guardian | A new instance and key ceremony; the registry admin points the id at it (`V080` mode). Ran on testnet with an earlier build | Keeping the same key; doing it after the admin renounced, or in `Bound` mode |
| Back up a share | `npm run guardian -- backup <file>` and `restore <file>`, tested offline | Rebuilding a share from the chain |
| Lose one share | The other two still open every warrant, as 2 of 2 | Getting it back without a backup |
| Lose two shares | Nothing opens the old key again; new transfers become readable again only if the admin can still rotate the id | Any recovery of the old key |
| A guardian is suspended | The other two act as 2 of 2 | Lifting it; revoking the suspended guardian's share |
| The registry admin renounces | Nobody can rotate the key away from the quorum | Undoing it; recovering the id |

## Replace a guardian (or all three)

Today, in `V080` mode, while the registry admin still holds its role:

1. The new guardian runs `npm run guardian -- init` and sends its card.
2. The operator deploys a new instance with the three cards:
   `npm run operator -- deploy --cards <card> --cards <card> --cards <new card> --registry <C...> --auditor-id <id> --token <C...> --out <file>`.
   Run by the registry admin, it also grants the instance the `manager`
   role; otherwise it prints the `grant_role` call the admin must sign.
3. The guardians run `npm run guardian` on the new instance file (`git pull`
   for the reference instance, or `WARRANT_INSTANCE=<file>`). The third
   confirmation calls `rotate_key`: from that ledger on, new transfers under
   the id are encrypted to the new key.
4. Each authority registers again on the new instance
   (`npm run authority -- register`, two guardian endorsements).
5. `npm run verify -- --setup` checks the new key; `npm run verify -- --watch`
   reports any later change of the registry key.

**What stays behind.** Transfers made before the rotation stay under the old
key. A warrant about one of them goes to the old instance and needs two of its
guardians with their old shares, so they keep those shares (and the old
instance alive) as long as such warrants can come. `npm run verify` on the old
instance then reports the registry key as drift, which is expected after a
rotation ([packages/tools/src/checks.ts](../packages/tools/src/checks.ts)).
The admin can also take the old contract's `manager` role back with the
registry's own `revoke_role`; no Warrant command does it, and the old contract
cannot write a key again anyway.

**Evidence.** On Dec 15, 2026, with an earlier build (`npm run gate:cycle`,
[examples/gate](../examples/gate/README.md)), a second instance,
`CAN3VAOH5HXDZZVJRDNJLRWC3G6THOFPAULBQTFYJYUKEGF75KP36TLF`, took auditor id 3
over from a first one, `CA6DZGWFBRY36APSBB7SYZJY2M2ZKQEC26CGB2EFY4OH7LTG3PGSDPMQ`:
its third confirmation,
[6e3f87f9...](https://stellar.expert/explorer/testnet/tx/6e3f87f9c117359587e18b8587a60cff57c967811a64259769f008de6a6ef766),
carries the registry's `auditor_rotated` event, whose old point is the first
instance's group key (read from the testnet RPC on Dec 16). For the current
build: the contract test `an_existing_registry_key_is_rotated`
([src/test/dkg.rs](../contracts/warrant/src/test/dkg.rs)), and the demo,
whose key ceremony rotates id 0 away from the issuer's own key
([5fc4f976...](https://stellar.expert/explorer/testnet/tx/5fc4f976e1c5bb43f37b819d8ceaa985cb475f0357fb54a78c9bdfa6c8fa5883)).
**Not run anywhere:** a warrant on an old instance after a rotation.

**Not possible today.** Replacing a guardian while keeping the key (the
contract has no resharing step). Any replacement once the admin has renounced
(nobody can grant `manager`). Any replacement in `Bound` mode: our #983
registry binds the id once to one Warrant contract, the binding cannot change,
and that contract never rotates after its key.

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
never replaced); no restore on a second machine is recorded.

- **Both files matter.** `identity.json` holds the account secret, which signs
  as the guardian's address, and the X25519 secret, which opens the sealed
  scope. Both are fixed in the instance at deployment, so a share without them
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
has no share for it. Tell the operator of the instance; 2 of 3 guardians still
work."), its `review` shows `FAIL` on the share check, and `approve` refuses.
Any two guardians open a transfer (every pair is tested in
`threshold_equals_sdk`, [packages/core/test/threshold.test.ts](../packages/core/test/threshold.test.ts),
and all three pairs opened a real testnet transfer in `npm run gate:threshold`), so every
warrant still opens, but as **2 of 2**: each remaining guardian can block
alone, and one more loss stops openings.

What to do: `restore` the backup if there is one. Otherwise replace the
guardian (above) while two shares still exist; the two old shares stay needed
for transfers made before the rotation. With a renounced admin or in `Bound`
mode the instance stays at 2 of 2 for good.

## Lose two shares

One share alone opens nothing (`single_share_fails`, same test file), and two
shares are needed to compute any opening. So:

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
the loss of any one share.

## A suspended guardian

A violation (`OutOfScope`, `WrongPoint`, `BadProof`) suspends its guardian
for the life of the instance: on testnet, guardian 2 in the demo
([0eaea068...](https://stellar.expert/explorer/testnet/tx/0eaea068111e35760b6f593a8e0b49a0ffcbdb7bb2b2e17e63dd23661047bb97)).
From then on it cannot vote, endorse, extend, deliver or commit to the proof
of possession, and its earlier votes stop counting (contract tests
`a_suspended_guardian_cannot_vote_extend_endorse_or_deliver` in
[src/test/warrant.rs](../contracts/warrant/src/test/warrant.rs) and the three
`a_suspended_guardians_earlier_...` tests in
[src/test/review.rs](../contracts/warrant/src/test/review.rs)). The other two
continue as 2 of 2.

- **A suspension does not revoke the share.** It is a flag in the contract.
  The suspended guardian still holds its share, and with one other share it
  can open, off chain and without a trace, any transfer under that key until
  the key is replaced; after a replacement, still every transfer made before
  it.
- **Not possible:** lifting a suspension, even one caused by a bug in a
  guardian's software. The way out is a new instance (above).

## Renounce the registry admin, or keep it

| | `V080`, admin kept | `V080`, admin renounced | `Bound` (our #983 proposal) |
|---|---|---|---|
| Someone can rotate the key away from the quorum | Yes, the admin: a public `auditor_rotated` event that `npm run verify -- --watch` reports | No | No: the manager's own `rotate_key` failed on testnet ([f13099c0...](https://stellar.expert/explorer/testnet/tx/f13099c0a51324b7d28ae2eca0493d876cc12ca1232e2ebf9147be6de4d57b73)) |
| Replace guardians, or recover from two lost shares | Yes, a new instance | No | No, for that id |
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
key away, and pays for it with every way to recover.

## What a later version could do (not built)

- **Re-key inside the instance.** A new key ceremony after a confirmed key,
  started by two guardians, with `rotate_key` sent by the contract itself; in
  `Bound` mode with a new proof of possession, which works because the
  contract is the bound address. The same vote could change the guardian set.
  Past transfers would stay on the old key.
- **Replace a guardian and keep the key.** Verifiable redistribution of
  shares (Desmedt and Jajodia, 1997; Wong, Wang and Wing, 2002; CHURP, Maram
  et al., 2019): two current guardians deal subshares to the new set, and the
  contract checks the new verification keys against the same `K`. No registry
  call, so it works with a renounced admin and in `Bound` mode, and the new
  set opens past transfers too. It removes a guardian only if the old shares
  are erased: a removed guardian that kept its share can still combine it with
  another kept old share.
- **Proactive refresh** (Herzberg, Jarecki, Krawczyk and Yung, 1995): new
  shares of the same key at intervals, so a share that leaked is useless
  after the next refresh, under the same erasure assumption.
- **A share rebuilt from the chain**, from a sealed copy of the guardian's own
  term, which the contract already accepts.

Each is a contract change: a new pinned build and a new instance. An id
already bound in `Bound` mode stays with the instance it is bound to.
