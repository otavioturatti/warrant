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
  that grants Warrant the `manager` role.
- **Everyone else**: reads the chain.

## Assumptions

- At most one guardian is malicious. Two colluding guardians are the limit of
  any 2-of-3 scheme (see below).
- Discrete log and computational Diffie-Hellman are hard on Grumpkin; SHA-256
  behaves as a random oracle for Fiat-Shamir.
- The Stellar ledger is the broadcast channel and the clock.
- The OpenZeppelin verifier is correct: the auditor ciphertexts in a transfer
  are well formed, so a threshold opening yields the true amount.
- For the optional sunset seal (planned): the drand network does not open a
  round early.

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
| Guardians and authority sit on the trail | `LATE` state after `notice_at + grace`, recorded by anyone with `flag_late`, naming unpublished guardians | Built, run on testnet | With a sunset, a drand time-locked copy would open it for everyone (planned). Without a public trail, publication depends on an honest guardian |
| Abusive extensions of the notice date | Two guardians must vote the same new date and the same order hash; capped by the profile and the sunset; stored on chain | Built, tested (not on testnet yet) | The order itself stays off chain (only its hash) |
| The authority puts a false `R_e` in the scope | Honest guardians check every `R_e` against the real event before approving | Planned in the guardian command | The contract cannot read past events |
| Two guardians collude outside the contract | Nothing on chain; an opening without an on-chain commitment is not Warrant evidence | Inherent | Undetectable, as in any t-of-n scheme. Mitigation is organizational: guardians in different organizations and machines |
| The registry admin re-grants `manager` and rotates the key back | Visible on chain; a planned `verify --watch` reports drift | v0.8.0 registry limit | Removed by our proposed fix for OpenZeppelin #983 (bound mode, planned in Warrant) |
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
