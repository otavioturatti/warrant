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

**Language.** One language per run: `--lang en` or `--lang pt`, else `WARRANT_LANG`, else the system's language (Portuguese when the system is in Portuguese, English otherwise). In Portuguese the English phrases quoted by the assistant guide (the instructions for a guardian who runs the command through an AI assistant, which quote the English output) stay next to the Portuguese ones (`entrega gravada (delivery recorded)`), so both guides keep matching. Both forms also work in PowerShell, where `npm.ps1` drops the `--`: npm then reads `--lang` as its own one-letter flags (`-l -a -n -g`) and hands the value on as a word, which the command takes back.

**Who to tell.** When something needs a person, the messages say "the operator" ("o operador"), followed by `operator_contact` from the instance file when it is set.

**Transfers older than 7 days.** The testnet RPC forgets events after about a week. If the operator commits the token's event archive (`npm run archive`) to `reference/archive/<token>.json`, or `WARRANT_ARCHIVE` points to one, `review` reads older transfers from it, each checked against its signed transaction (the envelope must hash to the transaction the scope names, and the event's `R_e` must be the `r_e_point` the sender signed).

In Windows PowerShell, `npm` runs through `npm.ps1`, which drops the `--`. npm then warns `Unknown cli config "--label"` (or `"--wait"`) and the command recovers the value from npm (`npm_config_label`, `npm_config_wait`), so the card keeps its label and `next --wait 15m` still waits. `--lang en` works too (see Language above). `--help` cannot be recovered (npm prints its own help): use `npm.cmd run guardian -- --help` or `npm run guardian help`.

Every step is decided from the contract's state, so any command can be run again: it continues where it stopped.

## What it touches

* **Writes** only in `~/.warrant` (or `WARRANT_HOME`): `identity.json` (testnet account secret, X25519 secret), `instances/<contract>/dkg-epoch<e>.json` (the guardian's DKG polynomial, deleted once the key exists), `instances/<contract>/pop-epoch<e>.json` (#983 registry only: the two secret nonces of this guardian for the current proof-of-possession session, written before their commitments are sent, used for that session only, deleted once the proof exists), `instances/<contract>/share.json` (the share `k_i`, plain JSON: it is not encrypted, the file mode below is its only protection) and `instances/<contract>/told.json` (which milestones, such as `group key created` and `trail published`, were already shown, so each is said once; nothing secret). All mode 600 in a folder with mode 700 on Linux and macOS; on Windows the folder is in the user's own profile. `card.txt` is the public card.
* **Reads** `reference/testnet.json` from this repository (which instance; `git pull` updates it). `WARRANT_INSTANCE` points to another file.
* **Network**: only `soroban-testnet.stellar.org` (RPC), `friendbot.stellar.org` (once, at `init`), and the hosts listed in `packages/chain/src/network.ts`: testnet Horizon, and the public drand relays, which the guardian command never contacts (this version makes no time-locked copy for a sunset, and `review` tells the guardian to reject a warrant that asks for one). A test (`packages/guardian/test/safety.test.ts`) fails if any other host appears in the sources, if a `package.json` of this repository has an install-time script, or if a print statement touches a secret field.
* It never asks for a password, a wallet or money, and refuses any network that is not the testnet.

## Install-time scripts of dependencies

The project's own `package.json` files have none. `npm ci` still runs the install scripts of three third-party packages: `esbuild` (via `tsx`: checks its platform binary), `msgpackr-extract` (via the proving library of the SDK: optional native speedup) and `fsevents` (macOS only, optional). The guardian command works with `npm ci --ignore-scripts` too.

## Tests

* `npm test`: unit tests and an offline run of three guardians (three homes), an authority and three warrants (one published, one LATE, one with a forged R_e that is refused and rejected) against an in-memory contract (`packages/chain/testing/memory.ts`), with the opening compared to the SDK's `auditTransfer`.
* `npm run test:e2e`: the same on the testnet, each guardian a separate process with its own `WARRANT_HOME` (about 15 minutes). Log in `gate/logs/8-guardian-e2e.log`.
* `packages/guardian/test/pop.test.ts` (in `npm test`): the proof of possession offline, three guardians with three homes against the in-memory contract: the race to fix the signer set, nonces stored before use and never reused across sessions, a silent signer left out after an hour, a registry that does not take the key yet (`key_pending`), both languages.
* `packages/guardian/test/e2e/pop.e2e.ts` (in `npm run test:e2e`, about 3 minutes): on the testnet, three guardian processes with three `WARRANT_HOME` folders run the commands of the guides at the same time (two `next --wait 15m`, one plain `npm run guardian` in Portuguese) against a fresh #983 registry; the registry ends with the group key and its proof. Its run of December 16 is in [contracts/warrant/evidence/testnet-pop-guardians.json](../../contracts/warrant/evidence/testnet-pop-guardians.json).
* `packages/guardian/test/e2e/pop-silent.e2e.ts` (about 70 minutes, only with `WARRANT_E2E_SLOW=1`): on the testnet, a guardian commits and its process is killed; an hour later the other two restart the session, the contract records `pop_silent`, and they finish the proof. The one-hour window is a constant of the contract (`POP_SESSION_TIMEOUT`), and so is the one-day DKG window (`DKG_STEP_WINDOW`), so `dkg_timeout` is covered by offline tests only.

Both testnet files write their evidence to `contracts/warrant/evidence` only with `WARRANT_WRITE_EVIDENCE=1`, and delete their test keys when they finish.
