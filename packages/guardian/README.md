# Warrant guardian command

`npm run guardian` is what a guardian of the Warrant reference instance runs on their own computer. It holds one share of a 2-of-3 auditor key for OpenZeppelin Confidential Tokens on the Stellar **testnet**, and uses it only for warrants the guardian approves.

## Commands

| Command | What it does |
|---|---|
| `npm run guardian` | Interactive mode for people who do not program: shows the status, does what is pending (key rounds, the proof of possession of the key when the instance uses the #983 registry, delivery, publication) and, for a warrant waiting for this guardian, shows the review and asks `Aprovar esta ordem? (s/n)` (in English: `Approve this warrant? (y/n)`). Without a terminal it never approves. |
| `npm run guardian -- init [--label X]` | Creates the testnet account (Friendbot), the X25519 key and `~/.warrant`, and prints the guardian card. Run again, it reuses the same identity. |
| `npm run guardian -- status` | The reference instance, this guardian's index, the key generation (DKG) stage, the proof of possession (#983 registry only) and the recent warrants. Says clearly when this address is not one of the three guardians. |
| `npm run guardian -- next [--wait 15m]` | Everything automatic: DKG rounds (`waiting for other guardians`, then `group key created`), the delivery after an approval (`delivery recorded`), the publication at the notice date (`trail published`). Each line has a stellar.expert testnet link. With the #983 registry (an instance deployed with `npm run operator -- deploy --mode bound`), `group key created` comes only after the threshold proof of possession of the key: the first two guardians to run the command post their nonce commitments (round 1) and then their partial responses (round 2), each checked by the contract against the guardian's public share; the registry takes the key only with that proof. If a session stands still for an hour because a signer committed and went silent, the next guardian to run the command restarts it, and the contract leaves the silent one out of that proof (its share still counts for warrants). |
| `npm run guardian -- review <id>` | Authority, legal basis hash, scope size, dates, and the automatic checks, each `ok` or `FAIL` (red): the sealed scope opens and matches its hash, every `R_e` matches the transfer event on chain, the seal has no unsupported time lock, the authority is registered with a proof of possession checked on chain (and its name matches its hash when the instance file has it), the dates, and that this computer holds the share for the warrant's key. |
| `npm run guardian -- approve <id> [--wait 15m]` | Refuses if any check fails. Otherwise endorses a new authority if needed, votes, waits for a second approval, then delivers: for each event, `U = t·H`, `V = k_i·R_e + t·A` and an 80-byte proof, sealed to the authority and the guardians, with its hash committed on chain. |
| `npm run guardian -- reject <id>` | Votes no. |
| `npm run guardian -- extend <id>` | Approves the authority's request to move the notice date under a new order (`review <id>` shows the new date and checks the order text against its hash). Two votes apply it. |
| `npm run guardian -- --help` | The list above. |

**Language.** One language per run: `--lang en` or `--lang pt`, else `WARRANT_LANG`, else the system's language (Portuguese when the system is in Portuguese, English otherwise). In Portuguese the English phrases quoted by the guide written for a guardian's AI coding assistant (one of the two guides sent to the guardians) stay next to the Portuguese ones (`entrega gravada (delivery recorded)`), so both guides keep matching. Both forms also work in PowerShell, where `npm.ps1` drops the `--`: npm then reads `--lang` as its own one-letter flags (`-l -a -n -g`) and hands the value on as a word, which the command takes back.

**Who to tell.** When something needs a person, the messages say "the operator" ("o operador"), followed by `operator_contact` from the instance file when it is set.

**Transfers older than 7 days.** The testnet RPC forgets events after about a week. If the operator commits the token's event archive (`npm run archive`) to `reference/archive/<token>.json`, or `WARRANT_ARCHIVE` points to one, `review` reads older transfers from it, each checked against its signed transaction (the envelope must hash to the transaction the scope names, and the event's `R_e` must be the `r_e_point` the sender signed).

In Windows PowerShell, `npm` runs through `npm.ps1`, which drops the `--`. npm then warns `Unknown cli config "--label"` (or `"--wait"`) and the command recovers the value from npm (`npm_config_label`, `npm_config_wait`), so the card keeps its label and `next --wait 15m` still waits. `--lang en` works too (see Language above). `--help` cannot be recovered (npm prints its own help): use `npm.cmd run guardian -- --help` or `npm run guardian help`.

Every step is decided from the contract's state, so any command can be run again: it continues where it stopped.

## What it touches

* **Writes** only in `~/.warrant` (or `WARRANT_HOME`): `identity.json` (testnet account secret, X25519 secret), `instances/<contract>/dkg-epoch<e>.json` (the guardian's DKG polynomial, deleted once the key exists), `instances/<contract>/pop-epoch<e>.json` (#983 registry only: the two secret nonces of this guardian for the current proof-of-possession session, written before their commitments are sent, used for that session only, deleted once the proof exists), `instances/<contract>/share.json` (the share `k_i`) and `instances/<contract>/told.json` (which milestones, such as `group key created` and `trail published`, were already shown, so each is said once; nothing secret). `card.txt` is the public card.
* **How the secrets are protected.** By default the secret files are JSON in clear text, protected only by the operating system: on Linux and macOS each file has mode 600 in a folder with mode 700, so only your user can read it; on Windows file modes do not apply (the tests of modes 600 and 700 are skipped there), and the files rely on the default permissions of your user profile, which your own account, administrators and the system can read. Anyone who can act as your user can read your share. Encrypting the secret files with a password (a passphrase, set through `WARRANT_PASSPHRASE_FILE` or `WARRANT_PASSPHRASE`) is optional and off by default (see "Optional passphrase for the secret files" below); without it the command never asks for a password.
* **Reads** `reference/testnet.json` from this repository (which instance; `git pull` updates it). `WARRANT_INSTANCE` points to another file.
* **Network**: only `soroban-testnet.stellar.org` (RPC), `friendbot.stellar.org` (once, at `init`), and testnet Horizon: the hosts listed in `packages/chain/src/network.ts`. A test (`packages/guardian/test/safety.test.ts`) fails if any other host appears in the sources, if a `package.json` of this repository has an install-time script, or if a print statement touches a secret field.
* It never asks for a password (the optional passphrase below is set through a variable), a wallet or money, and refuses any network that is not the testnet.

## Optional passphrase for the secret files

Off by default, so the commands of the guardian guides do not change and nothing asks for a password. To turn it on, set one of these variables before every `npm run guardian` command:

* `WARRANT_PASSPHRASE_FILE`: the path of a file that holds the passphrase (one final newline is ignored). Keep that file outside `~/.warrant`, for example on a removable drive.
* `WARRANT_PASSPHRASE`: the passphrase itself. To type it without showing it or leaving it in the shell history:
  * bash or zsh: `read -rs WARRANT_PASSPHRASE && export WARRANT_PASSPHRASE`
  * PowerShell: `$env:WARRANT_PASSPHRASE = [System.Net.NetworkCredential]::new('', (Read-Host -AsSecureString 'passphrase')).Password`

With a passphrase set (8 characters or more), every secret file the command writes (`identity.json`, `share.json`, `dkg-epoch<e>.json`, `pop-epoch<e>.json`, `told.json`) is sealed: scrypt (N = 2^17, r = 8, p = 1, random 16-byte salt) turns the passphrase into a 32-byte key, and ChaCha20-Poly1305 (random 12-byte nonce) encrypts the JSON and authenticates it together with the format, the scrypt parameters and the salt. A clear-text file read while a passphrase is set is sealed in place, so turning encryption on later needs no extra step. `init` says when it is on. The command never prints the passphrase. The code is `packages/guardian/src/passphrase.ts`; the tests are `packages/guardian/test/passphrase.test.ts`.

Without the passphrase, a sealed file stops the command with `<file> is encrypted with a passphrase: set WARRANT_PASSPHRASE_FILE ...`; with a wrong one, `<file> does not open with this passphrase`. There is no recovery: a forgotten passphrase is a lost share (two of the three guardians still work; tell the operator). The files of `npm run authority` and `npm run operator` are not covered: they stay clear text with mode 600.

What it protects: a copy of `~/.warrant` without the passphrase (a backup, a synced folder, a lost disk). What it does not: malware running as your user while the command runs, which can read the variable, the passphrase file or the process memory.

**Windows.** File modes do not apply there, and the command does not change permissions by itself. To leave only your own account on the folder (no inherited access for the Administrators group or the system), run once in PowerShell:

```powershell
icacls "$env:USERPROFILE\.warrant" /inheritance:r /grant:r "$($env:USERNAME):(OI)(CI)F"
```

Use your `WARRANT_HOME` instead if you set one. Files already in the folder and new ones inherit that rule. An administrator can still take ownership of the folder, and backup tools that run as the system can no longer read it; the passphrase is what protects the files from the first.

## Install-time scripts of dependencies

The project's own `package.json` files have none. `npm ci` still runs the install scripts of three third-party packages: `esbuild` (via `tsx`: checks its platform binary), `msgpackr-extract` (via the proving library of the SDK: optional native speedup) and `fsevents` (macOS only, optional). The guardian command works with `npm ci --ignore-scripts` too.

## Tests

* `npm test`: unit tests and an offline run of three guardians (three homes), an authority and three warrants (one published, one LATE, one with a forged R_e that is refused and rejected) against an in-memory contract (`packages/chain/testing/memory.ts`), with the opening compared to the SDK's `auditTransfer`.
* `npm run test:e2e`: the same on the testnet, each guardian a separate process with its own `WARRANT_HOME` (about 15 minutes). Log in `gate/logs/8-guardian-e2e.log`.
* `packages/guardian/test/pop.test.ts` (in `npm test`): the proof of possession offline, three guardians with three homes against the in-memory contract: the race to fix the signer set, nonces stored before use and never reused across sessions, a silent signer left out after an hour, a registry that does not take the key yet (`key_pending`), both languages.
* `packages/guardian/test/e2e/pop.e2e.ts` (in `npm run test:e2e`, about 3 minutes): on the testnet, three guardian processes with three `WARRANT_HOME` folders run the commands of the guides at the same time (two `next --wait 15m`, one plain `npm run guardian` in Portuguese) against a fresh #983 registry; the registry ends with the group key and its proof. Its run of December 16 is in [contracts/warrant/evidence/testnet-pop-guardians.json](../../contracts/warrant/evidence/testnet-pop-guardians.json).
* `packages/guardian/test/e2e/pop-silent.e2e.ts` (about 70 minutes, only with `WARRANT_E2E_SLOW=1`): on the testnet, a guardian commits and its process is killed; an hour later the other two restart the session, the contract records `pop_silent`, and they finish the proof. The one-hour window is a constant of the contract (`POP_SESSION_TIMEOUT`), and so is the one-day DKG window (`DKG_STEP_WINDOW`): `dkg_timeout` runs on the testnet with `npm run dkg-failures` (below), set up one day and finished the next.
* `packages/guardian/test/dkg-deadlines.test.ts` (in `npm test`): the finish of the two one-day DKG deadlines offline, three guardians with three homes against the in-memory contract in bound mode: a day after the last step guardian 1's command calls `dkg_timeout`, a day after an unanswered complaint it calls `resolve_complaint` (`DealerFault`), and in both guardians 1 and 2 make the key without guardian 3, which gets its share when it comes back; before the window it refuses and sends nothing.
* `npm run dkg-failures -- complaint`, `setup`, `status`, `finish` (`packages/guardian/test/e2e/dkg-failures.ts`): the DKG failure paths on the testnet, each guardian a separate process with its own `WARRANT_HOME`. `complaint` (a few minutes): a share that does not verify, a complaint, the dealer's answer and the contract's `ShareRevealed` decision, then the key. `setup` and, a day later, `finish`: `dkg_timeout` for a guardian that went silent after round 1, and `resolve_complaint` for a complaint never answered; `status` says when each window closes. Evidence in `contracts/warrant/evidence/testnet-dkg-*.json`; between setup and finish the guardians' keys stay outside the repository (`--keys`, default `~/.warrant-dkg-failures`).

Both testnet files write their evidence to `contracts/warrant/evidence` only with `WARRANT_WRITE_EVIDENCE=1`, and delete their test keys when they finish. `npm run dkg-failures` always writes its evidence there, refuses to write over a recorded run, and deletes the keys once its run is recorded.
