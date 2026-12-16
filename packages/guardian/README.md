# Warrant guardian command

`npm run guardian` is what a guardian of the Warrant reference instance runs on their own computer. It holds one share of a 2-of-3 auditor key for OpenZeppelin Confidential Tokens on the Stellar **testnet**, and uses it only for warrants the guardian approves.

## Commands

| Command | What it does |
|---|---|
| `npm run guardian` | Interactive mode for people who do not program: shows the status, does what is pending (key rounds, delivery, publication) and, for a warrant waiting for this guardian, shows the review and asks `Aprovar esta ordem? (s/n)` (in English: `Approve this warrant? (y/n)`). Without a terminal it never approves. |
| `npm run guardian -- init [--label X]` | Creates the testnet account (Friendbot), the X25519 key and `~/.warrant`, and prints the guardian card. Run again, it reuses the same identity. |
| `npm run guardian -- status` | The reference instance, this guardian's index, the key generation (DKG) stage and the recent warrants. Says clearly when this address is not one of the three guardians. |
| `npm run guardian -- next [--wait 15m]` | Everything automatic: DKG rounds (`waiting for other guardians`, then `group key created`), the delivery after an approval (`delivery recorded`), the publication at the notice date (`trail published`). Each line has a stellar.expert testnet link. |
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

* **Writes** only in `~/.warrant` (or `WARRANT_HOME`): `identity.json` (testnet account secret, X25519 secret), `instances/<contract>/dkg-epoch<e>.json` (the guardian's DKG polynomial, deleted once the key exists), `instances/<contract>/share.json` (the share `k_i`) and `instances/<contract>/told.json` (which milestones, such as `group key created` and `trail published`, were already shown, so each is said once; nothing secret). `card.txt` is the public card.
* **How the secrets are protected.** By default the secret files are JSON in clear text, protected only by the operating system: on Linux and macOS each file has mode 600 in a folder with mode 700, so only your user can read it; on Windows file modes do not apply (the tests of modes 600 and 700 are skipped there), and the files rely on the default permissions of your user profile, which your own account, administrators and the system can read. Anyone who can act as your user can read your share. Encrypting the secret files with a password (a passphrase, set through `WARRANT_PASSPHRASE_FILE` or `WARRANT_PASSPHRASE`) is optional and off by default<!-- DEPENDS: the passphrase of branch f5-code, described in its section "Optional passphrase for the secret files" -->; without it the command never asks for a password.
* **Reads** `reference/testnet.json` from this repository (which instance; `git pull` updates it). `WARRANT_INSTANCE` points to another file.
* **Network**: only `soroban-testnet.stellar.org` (RPC), `friendbot.stellar.org` (once, at `init`), and the hosts listed in `packages/chain/src/network.ts` (testnet Horizon, and four public drand relays, which the guardian command never contacts: only `npm run doctor` checks that one answers, for information, since the time lock they were listed for was cut from this version). A test (`packages/guardian/test/safety.test.ts`) fails if any other host appears in the sources, if a `package.json` of this repository has an install-time script, or if a print statement touches a secret field.
* It never asks for a password, a wallet or money, and refuses any network that is not the testnet.

## Install-time scripts of dependencies

The project's own `package.json` files have none. `npm ci` still runs the install scripts of three third-party packages: `esbuild` (via `tsx`: checks its platform binary), `msgpackr-extract` (via the proving library of the SDK: optional native speedup) and `fsevents` (macOS only, optional). The guardian command works with `npm ci --ignore-scripts` too.

## Tests

* `npm test`: unit tests and an offline run of three guardians (three homes), an authority and three warrants (one published, one LATE, one with a forged R_e that is refused and rejected) against an in-memory contract (`packages/chain/testing/memory.ts`), with the opening compared to the SDK's `auditTransfer`.
* `npm run test:e2e`: the same on the testnet, each guardian a separate process with its own `WARRANT_HOME` (about 15 minutes). Log in `gate/logs/8-guardian-e2e.log`.
