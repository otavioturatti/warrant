# Warrant guardian command

`npm run guardian` is what a guardian of the Warrant reference instance runs on their own computer. It holds one share of a 2-of-3 auditor key for OpenZeppelin Confidential Tokens on the Stellar **testnet**, and uses it only for warrants the guardian approves.

## Commands

| Command | What it does |
|---|---|
| `npm run guardian` | Interactive mode for people who do not program: shows the status, does what is pending (key rounds, the proof of possession of the key when the instance uses the #983 registry, delivery, publication) and, for a warrant waiting for this guardian, shows the review and asks `Aprovar esta ordem? (s/n)` (in English: `Approve this warrant? (y/n)`). Without a terminal it never approves. |
| `npm run guardian -- init [--label X]` | Creates the testnet account (Friendbot), the X25519 key and `~/.warrant`, and prints the guardian card. Run again, it reuses the same identity. |
| `npm run guardian -- status` | The reference instance, this guardian's index, the key generation (DKG) stage, the proof of possession (#983 registry only) and the recent warrants. Says clearly when this address is not one of the three guardians. |
| `npm run guardian -- next [--wait 15m]` | Everything automatic: DKG rounds (`waiting for other guardians`, then `group key created`), the delivery after an approval (`delivery recorded`), the publication at the notice date (`trail published`). Each line has a stellar.expert testnet link. With the #983 registry (an instance deployed with `npm run operator -- deploy --mode bound`), `group key created` comes only after the threshold proof of possession of the key: the first two guardians to run the command post their nonce commitments (round 1) and then their partial responses (round 2), each checked by the contract against the guardian's public share; the registry takes the key only with that proof. If a session stands still for an hour because a signer committed and went silent, the next guardian to run the command restarts it, and the contract leaves the silent one out of that proof (its share still counts for warrants). |
| `npm run guardian -- review <id>` | Authority, the legal basis (its hash on chain, and its text opened from the copy sealed to this guardian), scope size, dates, and the automatic checks, each `ok` or `FAIL` (red): the legal basis sealed to this guardian opens with its key and matches its hash on chain (it is public only from the notice date; a text found in the clear before that date fails, since it would tip off the target), the sealed scope opens and matches its hash, every `R_e` matches the transfer event on chain, the seal has no unsupported time lock, the authority is registered with a proof of possession checked on chain (and its name matches its hash when the instance file has it), the dates, and that this computer holds the share for the warrant's key. |
| `npm run guardian -- approve <id> [--wait 15m]` | Refuses if any check fails. Otherwise endorses a new authority if needed, votes, waits for a second approval, then delivers: for each event, `U = t·H`, `V = k_i·R_e + t·A` and an 80-byte proof, sealed to the authority and the guardians, with its hash committed on chain. |
| `npm run guardian -- reject <id>` | Votes no. |
| `npm run guardian -- extend <id>` | Approves the authority's request to move the notice date under a new order (`review <id>` shows the new date, opens the order text sealed to this guardian and checks it against its hash). Two votes apply it. |
| `npm run guardian -- backup <file>` / `restore <file>` | Optional: a copy of the secret sealed with a passphrase, and putting it back on another computer or account (see "Backup and restore" below). Not part of the guides. |
| `npm run guardian -- --help` | The list above. |

**Language.** One language per run: `--lang en` or `--lang pt`, else `WARRANT_LANG`, else the system's language (Portuguese when the system is in Portuguese, English otherwise). In Portuguese the English phrases quoted by the guide written for a guardian's AI coding assistant (one of the two guides sent to the guardians) stay next to the Portuguese ones (`entrega gravada (delivery recorded)`), so both guides keep matching. Both forms also work in PowerShell, where `npm.ps1` drops the `--`: npm then reads `--lang` as its own one-letter flags (`-l -a -n -g`) and hands the value on as a word, which the command takes back.

**Who to tell.** When something needs a person, the messages say "the operator" ("o operador"), followed by `operator_contact` from the instance file when it is set.

**Transfers older than 7 days.** The testnet RPC forgets events after about a week. If the operator commits the token's event archive (`npm run archive`) to `reference/archive/<token>.json`, or `WARRANT_ARCHIVE` points to one, `review` reads older transfers from it, each checked against its signed transaction (the envelope must hash to the transaction the scope names, and the event's `R_e` must be the `r_e_point` the sender signed).

In Windows PowerShell, `npm` runs through `npm.ps1`, which drops the `--`. npm then warns `Unknown cli config "--label"` (or `"--wait"`) and the command recovers the value from npm (`npm_config_label`, `npm_config_wait`), so the card keeps its label and `next --wait 15m` still waits. `--lang en` works too (see Language above). `--help` cannot be recovered (npm prints its own help): use `npm.cmd run guardian -- --help` or `npm run guardian help`.

Every step is decided from the contract's state, so any command can be run again: it continues where it stopped.

## What it touches

* **Writes** only in `~/.warrant` (or `WARRANT_HOME`): `identity.json` (testnet account secret, X25519 secret), `instances/<contract>/dkg-epoch<e>.json` (the guardian's DKG polynomial, deleted once the key exists), `instances/<contract>/pop-epoch<e>.json` (#983 registry only: the two secret nonces of this guardian for the current proof-of-possession session, written before their commitments are sent, used for that session only, deleted once the proof exists), `instances/<contract>/share.json` (the share `k_i`) and `instances/<contract>/told.json` (which milestones, such as `group key created` and `trail published`, were already shown, so each is said once). These five are encrypted (see "How the secret is kept" below). `keystore.json` says which key protector holds the data key that encrypts them (on Windows it also holds the DPAPI blob of that key). All mode 600 in a folder with mode 700 on Linux and macOS; on Windows the folder is in the user's own profile. `card.txt` is the public card.
* **The system keystore.** On macOS and on a Linux desktop the command also keeps one entry in the user's keychain or keyring: the data key (32 random bytes), under the service name `warrant-guardian`. On Windows nothing is written outside `~/.warrant`: DPAPI only encrypts the data key, and the blob stays in `keystore.json`.
* **Programs it starts**, only to reach that keystore: on Windows `powershell.exe` (Windows PowerShell 5.1 from System32, with `-NoProfile -NonInteractive`), running one fixed line that calls DPAPI (`System.Security.Cryptography.ProtectedData`); on macOS `/usr/bin/security`; on Linux `secret-tool` (libsecret). The key goes to them on standard input, never as an argument, and none of them uses the network. Nothing is started with `WARRANT_KEYSTORE=off`, nor with a passphrase on a folder that uses one. The code is `packages/guardian/src/keystore/`; a test (`packages/guardian/test/safety.test.ts`) fails if any other file starts a program, if a program is started through a shell, or if a program other than these three appears.
* **Reads** `reference/testnet.json` from this repository (which instance; `git pull` updates it). `WARRANT_INSTANCE` points to another file.
* **Network**: only `soroban-testnet.stellar.org` (RPC), `friendbot.stellar.org` (once, at `init`), and testnet Horizon: the hosts listed in `packages/chain/src/network.ts`. A test (`packages/guardian/test/safety.test.ts`) fails if any other host appears in the sources, if a `package.json` of this repository has an install-time script, or if a print statement touches a secret field.
* It never asks for a wallet or money, and refuses any network that is not the testnet. On Windows, on macOS and on a Linux desktop it asks for nothing: the system keystore of your session opens the data key. Only on a computer where no system keystore answers (a Linux server without a desktop session, for example) does it ask, at a terminal, for a passphrase (see below). `backup <file>` writes the file you name, and only when you run it.

## How the secret is kept

By default the secret files are encrypted at rest, with nothing to type and no extra command. The first command that writes a secret (`init`, or any command run on an older folder) makes a random 32-byte data key and encrypts each secret file with it: ChaCha20-Poly1305 with a random 12-byte nonce, authenticating the format, the key id and the cipher together with the content. Only the data key goes to a key protector, and the protector is chosen by the system:

| System | Key protector used | What it protects | What it does not protect | To use the portable passphrase instead |
|---|---|---|---|---|
| Windows | DPAPI, scope CurrentUser, with a fixed Warrant entropy. `keystore.json` keeps the blob, which only this Windows account on this computer opens | A copy of `~/.warrant` (a backup, a synced folder such as OneDrive, a lost or stolen disk), other Windows accounts on the computer, an administrator who copies or takes the folder | Malware or a person running as your Windows account (it can ask DPAPI as you). If an administrator resets your password, instead of you changing it, DPAPI may stop opening the blob: restore the backup | `WARRANT_KEYSTORE=passphrase`, or `WARRANT_PASSPHRASE_FILE` |
| macOS | The login keychain (a generic password: service `warrant-guardian`, account the key id), through `/usr/bin/security` | A copy of `~/.warrant`, a lost or stolen disk (the keychain is encrypted with your login password), other users of the Mac | Malware or a person running as your user while the keychain is unlocked | same |
| Linux with a desktop | The Secret Service of the session (GNOME Keyring, KWallet, KeePassXC), through `secret-tool` (package `libsecret-tools` on Debian and Ubuntu) | A copy of `~/.warrant`, a lost or stolen disk (the keyring is encrypted with your login password), other users | Malware or a person running as your user while the session is unlocked | same |
| Linux server, or any system where none of the above answers | The portable passphrase: scrypt (N = 2^17, r = 8, p = 1, random 16-byte salt) turns it into the key that wraps the data key. Asked at a terminal (8 characters or more, not shown, twice when created), or read from `WARRANT_PASSPHRASE_FILE` | A copy of `~/.warrant` without the passphrase | Malware or a person running as your user while the command runs, who can read the passphrase file or the process memory. A forgotten passphrase is a lost share, unless you have a backup | it is already the portable passphrase |

**How the protector is chosen**, in this order:

1. `WARRANT_KEYSTORE`, when set: `dpapi`, `keychain`, `secret-service`, `passphrase` or `off`. A forced protector that does not work on this computer stops the command.
2. A passphrase set through `WARRANT_PASSPHRASE_FILE` or `WARRANT_PASSPHRASE`, as in the previous version: the portable passphrase.
3. The folder's own `keystore.json`: the protector that already holds its data key.
4. This system's keystore (Windows DPAPI, the macOS keychain, the Linux Secret Service), tried with a full round trip (store, read back) before anything is written.
5. None answers: at a terminal, the command asks you to create a passphrase. Without a terminal it stops, writes nothing, and lists the choices: `WARRANT_PASSPHRASE_FILE`, a terminal, or `WARRANT_KEYSTORE=off`. A guardian's secret is never written in clear text by surprise.

Run with another protector (another `WARRANT_KEYSTORE`, or a passphrase) on a folder already encrypted, the command wraps the same data key with the new protector, removes the entry from the old one and says so once; the files are not rewritten.

**Clear text, on purpose.** `WARRANT_KEYSTORE=off` keeps the files as JSON in clear text, mode 600 on Linux and macOS, as before this version, and needs no keystore. The demos (`npm run demo`, `npm run demo:pop`) and the test suites set it for the temporary folders they create and delete. A real guardian should not use it. It is refused on a folder already encrypted: make a backup and restore it into a new folder with `WARRANT_KEYSTORE=off`.

**Older folders.** A folder written by an earlier version is encrypted on the next run of any guardian command: every file is read and checked first, then `keystore.json` is written, then each file is replaced (written to a temporary file, flushed, renamed over the old one; on Linux and macOS the old bytes are overwritten with zeros first). The command says it once (`The secret files in ... are now encrypted with ...`). Files in clear text go to the system keystore; files sealed with the passphrase of the previous version keep the passphrase. The zeros do not reach old copies: a backup or a synced copy made before, and blocks that SSDs, journaling or copy-on-write file systems keep, may still hold the clear files.

**Bound to one account on one computer.** The data key lives in the keystore of the account and the computer that created it. A copy of `~/.warrant` taken to another computer or account does not open: the command stops with `the secret in ... is protected by the system keystore (...) of another system account or another computer`, and changes nothing. To move a guardian, use the backup below. With 2 of 3, losing one guardian's folder (a broken disk, a reinstalled system, a forgotten passphrase) does not lose the key: the other two guardians still open every warrant; tell the operator.

**Servers, later.** The protectors share one interface (`packages/guardian/src/keystore/protector.ts`): `protect` hands over the data key and returns a record for `keystore.json`, `unprotect` gets the key back, `forget` deletes what the service keeps. A server keystore fits the same interface (for example systemd-creds sealing to a TPM2, a HashiCorp Vault transit key, or a cloud KMS); no such protector is part of this version.

The command never prints a key or a passphrase. The files of `npm run authority` and `npm run operator` are not covered: they stay clear text with mode 600.

**The passphrase variables.** To use the portable passphrase without typing it each time, set one of these before every `npm run guardian` command:

* `WARRANT_PASSPHRASE_FILE`: the path of a file that holds the passphrase (one final newline is ignored). Keep that file outside `~/.warrant`, for example on a removable drive.
* `WARRANT_PASSPHRASE`: the passphrase itself. To type it without showing it or leaving it in the shell history:
  * bash or zsh: `read -rs WARRANT_PASSPHRASE && export WARRANT_PASSPHRASE`
  * PowerShell: `$env:WARRANT_PASSPHRASE = [System.Net.NetworkCredential]::new('', (Read-Host -AsSecureString 'passphrase')).Password`

Without the passphrase, a folder that uses one stops the command with `... is encrypted with a passphrase: set WARRANT_PASSPHRASE_FILE ...` (at a terminal it asks instead, three tries); with a wrong one, `... does not open with this passphrase`.

**Windows.** File modes do not apply there, and the command does not change permissions by itself. To leave only your own account on the folder (no inherited access for the Administrators group or the system), run once in PowerShell:

```powershell
icacls "$env:USERPROFILE\.warrant" /inheritance:r /grant:r "$($env:USERNAME):(OI)(CI)F"
```

Use your `WARRANT_HOME` instead if you set one. Files already in the folder and new ones inherit that rule. An administrator can still take ownership of the folder, but the files are encrypted and the DPAPI blob opens only in your account. Backup tools that run as the system can no longer read the folder.

The code is `packages/guardian/src/keystore/` and `packages/guardian/src/passphrase.ts`; the tests are `packages/guardian/test/keystore-backends.test.ts` (each protector with a fake process runner), `vault.test.ts` (the choice, migration, switching, a folder from another account), `keystore-session.test.ts` (the prompts), `passphrase.test.ts`, `backup.test.ts`, and `keystore-real.test.ts`, which runs the keystore of the system it is on for real and skips the others (the CI runs it on Ubuntu, Windows and macOS).

## Backup and restore (optional)

The system keystore keeps the secret on one account and one computer. To move a guardian, or to keep a copy against a broken disk:

* `npm run guardian -- backup <file>` writes `<file>` (never over a file that exists) with `identity.json` and every instance file, sealed with a passphrase you choose (8 characters or more, typed twice, not shown): scrypt (N = 2^17, r = 8, p = 1) and ChaCha20-Poly1305. Without the passphrase only the guardian's public address can be read from it.
* `npm run guardian -- restore <file>`, on the new computer or account, asks the passphrase (three tries), writes the files into `~/.warrant` (or `WARRANT_HOME`), where this computer's keystore protects them, and writes `card.txt`. It never replaces another guardian's identity, nor a file the folder already has (a newer share stays as it is).
* Without a terminal, `WARRANT_BACKUP_PASSPHRASE_FILE` names a file that holds the backup's passphrase. It is separate from `WARRANT_PASSPHRASE_FILE`, which would also move the folder itself to the passphrase protector.

Make the backup after `group key created`, when the share exists (a backup made right after `init` holds only the identity). Keep the file and its passphrase in different places: whoever has both holds your share. These commands are not part of the guardian guides, and the guides do not need them.

## Install-time scripts of dependencies

The project's own `package.json` files have none. `npm ci` still runs the install scripts of three third-party packages: `esbuild` (via `tsx`: checks its platform binary), `msgpackr-extract` (via the proving library of the SDK: optional native speedup) and `fsevents` (macOS only, optional). The guardian command works with `npm ci --ignore-scripts` too.

## Tests

* `npm test`: unit tests and an offline run of three guardians (three homes), an authority and three warrants (one published, one LATE, one with a forged R_e that is refused and rejected) against an in-memory contract (`packages/chain/testing/memory.ts`), with the opening compared to the SDK's `auditTransfer`.
* `npm run test:e2e`: the same on the testnet, each guardian a separate process with its own `WARRANT_HOME` (about 15 minutes). Log in `gate/logs/8-guardian-e2e.log`.
* `packages/guardian/test/pop.test.ts` (in `npm test`): the proof of possession offline, three guardians with three homes against the in-memory contract: the race to fix the signer set, nonces stored before use and never reused across sessions, a silent signer left out after an hour, a registry that does not take the key yet (`key_pending`), both languages.
* `packages/guardian/test/e2e/pop.e2e.ts` (in `npm run test:e2e`, about 3 minutes): on the testnet, three guardian processes with three `WARRANT_HOME` folders run the commands of the guides at the same time (two `next --wait 15m`, one plain `npm run guardian` in Portuguese) against a fresh #983 registry; the registry ends with the group key and its proof. Its run of December 16 is in [contracts/warrant/evidence/testnet-pop-guardians.json](../../contracts/warrant/evidence/testnet-pop-guardians.json).
* `packages/guardian/test/e2e/pop-silent.e2e.ts` (about 70 minutes, only with `WARRANT_E2E_SLOW=1`): on the testnet, a guardian commits and its process is killed; an hour later the other two restart the session, the contract records `pop_silent`, and they finish the proof. The one-hour window is a constant of the contract (`POP_SESSION_TIMEOUT`), and so is the one-day DKG window (`DKG_STEP_WINDOW`): `dkg_timeout` runs on the testnet with `npm run dkg-failures` (below), set up one day and finished the next (it ran on Dec 16 and 17, 2026).
* `packages/guardian/test/dkg-deadlines.test.ts` (in `npm test`): the finish of the two one-day DKG deadlines offline, three guardians with three homes against the in-memory contract in bound mode: a day after the last step guardian 1's command calls `dkg_timeout`, a day after an unanswered complaint it calls `resolve_complaint` (`DealerFault`), and in both guardians 1 and 2 make the key without guardian 3, which gets its share when it comes back; before the window it refuses and sends nothing.
* `npm run dkg-failures -- complaint`, `setup`, `status`, `finish` (`packages/guardian/test/e2e/dkg-failures.ts`): the DKG failure paths on the testnet, each guardian a separate process with its own `WARRANT_HOME`. `complaint` (a few minutes): a share that does not verify, a complaint, the dealer's answer and the contract's `ShareRevealed` decision, then the key. `setup` and, a day later, `finish`: `dkg_timeout` for a guardian that went silent after round 1, and `resolve_complaint` for a complaint never answered; `status` says when each window closes. Evidence in `contracts/warrant/evidence/testnet-dkg-*.json`; between setup and finish the guardians' keys stay outside the repository (`--keys`, default `~/.warrant-dkg-failures`).

Both testnet files write their evidence to `contracts/warrant/evidence` only with `WARRANT_WRITE_EVIDENCE=1`, and delete their test keys when they finish. `npm run dkg-failures` always writes its evidence there, refuses to write over a recorded run, and deletes the keys once its run is recorded.
