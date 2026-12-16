# Threat model

Short version of what Warrant defends against and what it does not. The
cryptography is in `docs/PROTOCOL.md`. "Built" means implemented and tested in
this repository; "planned" means specified but not built yet.

## Assets and parties

- **Asset**: the amounts, balances and blindings that the OpenZeppelin auditor
  channels hide in each confidential transfer, readable with `S = k·R_e`.
- **Guardians** (3): each holds one share `k_i`. Two can open one event.
- **Authority**: registers a key with a proof of possession, files warrants,
  receives encrypted deliveries.
- **Registry admin**: the admin of the OpenZeppelin v0.8.0 auditor registry
  that grants Warrant the `manager` role, or, in bound mode, the manager of the
  registry with the fix for OpenZeppelin #983 that binds the auditor id to the
  Warrant contract once.
- **Everyone else**: reads the chain.

## Assumptions

- At most one guardian is malicious. Two colluding guardians are the limit of
  any 2-of-3 scheme (see below).
- Discrete log and computational Diffie-Hellman are hard on Grumpkin; SHA-256
  behaves as a random oracle for Fiat-Shamir.
- The Stellar ledger is the broadcast channel and the clock.
- The OpenZeppelin verifier is correct: the auditor ciphertexts in a transfer
  are well formed, so a threshold opening yields the true amount.

## Threats

| Threat | What Warrant does | Status | What remains |
|---|---|---|---|
| One party reads every transfer with one key | The key is split 2-of-3 by a DKG; the contract checks each proof of knowledge and writes `K` itself; no code sums the shares | Built, run on testnet | Not provable from outside that no one held the whole key |
| A guardian forges the group key in the DKG (rogue key) | Proof of knowledge of `a_j0` checked on chain in `post_dkg` | Built, run on testnet | Joint-Feldman bias of `K`, without effect on the secrecy of `k` |
| Someone registers another person's key as an authority | Proof of possession checked on chain in `propose_authority`; two guardian endorsements | Built, run on testnet | |
| One guardian opens an event alone | One partial is not `k·R_e`; combination needs two valid partials | Built, tested | |
| An opening for one event is reused on another | Fresh `r_e` per operation; proofs bound to the event, warrant and guardian | Built, tested | |
| A guardian delivers an item outside the scope, or labels another event's point as an event in scope | Committed bundle; at publication the contract records `OutOfScope` or `WrongPoint` and suspends the guardian | Built; `WrongPoint` run on testnet | Recorded, not prevented at delivery time |
| A guardian delivers a wrong partial with an invalid proof | The authority's `verifyDelivery` fails before combining | Built (off chain) | On-chain record needs `challenge_item` (planned); one on-chain check costs 412.7M instructions, above the 400M limit |
| Guardians and authority sit on the trail | `LATE` state after `notice_at + grace`, recorded by anyone with `flag_late`, naming unpublished guardians; every bundle envelope has a slot for each guardian, so one honest guardian can publish the bundles of the others | Built, run on testnet | Without a public trail, publication depends on an honest guardian. No sunset: nothing opens by itself at a date |
| Abusive extensions of the notice date | Two guardians must vote the same new date and the same order hash; capped by the profile; stored on chain | Built, tested (not on testnet yet) | The order itself stays off chain (only its hash) |
| The authority puts a false `R_e` in the scope | Honest guardians check every `R_e` against the real event before approving | Planned in the guardian command | The contract cannot read past events |
| Two guardians collude outside the contract | Nothing on chain; an opening without an on-chain commitment is not Warrant evidence | Inherent | Undetectable, as in any t-of-n scheme. Mitigation is organizational: guardians in different organizations and machines |
| The registry admin re-grants `manager` and rotates the key back | Visible on chain; a planned `verify --watch` reports drift | v0.8.0 registry limit | Removed in bound mode (below) |
| The registry manager swaps the auditor key (#983) | Bound mode: the registry with the #983 fix binds the id to the Warrant contract, and accepts a key only with a Schnorr proof of possession. The guardian quorum produces that proof in two rounds (FROST style) without anyone forming `k`; the contract checks every partial and the aggregate before `register_key` | Built, run on testnet (`npm run demo:pop`: a wrong partial blamed on its guardian, then the key registered; the manager's `rotate_key` with a valid proof of its own key failed on chain) | The #983 fix is not in an OpenZeppelin release yet; with the v0.8.0 registry the row above still applies |
| A guardian stalls the DKG with complaints | One complaint per pair and epoch, only before confirming; the accused reveals the share and the contract checks it against the Feldman commitments: the dealer is disqualified if it does not match, the complaint is ruled false if it does; an unanswered complaint goes against the dealer after a day | Built, tested | A dealer that sealed an unreadable share but reveals the right one is not caught (the complaint is ruled false, the key is still made) |
| A nonce reused in the proof of possession leaks a share | The contract refuses any nonce point it has seen before in the epoch; the TypeScript signer marks nonces used and refuses a second response | Built, tested | The signer must keep nonces secret and use a CSPRNG |
| Static Diffie-Hellman oracle on a guardian's share | Answers only for `R_e` of events in an approved warrant, at most 8 per warrant | Built | Argument, not a formal proof |
| Metadata of a warrant | Scope and number of events are sealed (padded to 8) until the notice date | Built | Existence, authority and timing of a warrant are public on purpose |
| Test secrets in the repository | Only in `test-vectors/INSECURE/`, for a test group that protects nothing | By design | |

## Out of scope

- Weaknesses of the OpenZeppelin v0.8.0 stack itself (its audit coverage and
  the non-ZK UltraHonk flavour, stellar-contracts#996).
- Transfers encrypted to an old single key before adoption: they stay readable
  by whoever holds that key.
- Clawback and auditor-side disclosure proofs for accounts under a Warrant key
  (they need one prover holding `k`); mixed mode keeps them under another
  `auditor_id`.
- Legal validity of a warrant. Profiles are illustrative, not legal advice.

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
