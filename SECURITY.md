# Security policy

## Status

Warrant is a hackathon prototype that runs on the Stellar **testnet only**. It
has not been audited. Do not use it to protect real funds, real accounts or
real personal data. The cryptography is ours, built from known techniques and
tested against the confidential-token SDK (`brozorec/stellar-confidential-token-sdk`,
a personal repository marked not audited) and, for the contract's arithmetic,
against arkworks on random inputs (`contracts/warrant-diff`), but no external
cryptographer has reviewed it yet. An internal adversarial review, which is
not an external audit, is recorded in `docs/INTERNAL_REVIEW.md` with each
finding and what was done about it. `docs/THREAT_MODEL.md` lists what Warrant
defends against and what it does not.

## Reporting a vulnerability

Please report privately, not in a public issue:

1. Use GitHub's private vulnerability reporting on this repository: the
   **Security** tab, then **Report a vulnerability**.
2. If that button is not available, open an issue that says only that you have
   a security report and how to reach you, with no details. The maintainer will
   answer with a private channel.

Include what you found, how to reproduce it (testnet transactions, inputs,
commit hash) and what you think the impact is. You will get an answer within
7 days. Fixes land on `main`; there are no released versions to patch.

## In scope

- `contracts/warrant`: the Soroban contract (DKG checks and blame, the
  threshold proof of possession in `Bound` mode, warrants, votes, deliveries,
  extensions, reveals, violations, `challenge_item`, `LATE`, storage
  lifetimes).
- `packages/core`: DKG, proofs, threshold combination, the threshold proof of
  possession, encrypted delivery, sealed envelopes and the opening of
  OpenZeppelin auditor ciphertexts.
- `packages/guardian` (the command each guardian runs, with its allowed hosts,
  file permissions and archive reader), `packages/cli` (`npm run authority`
  and `npm run operator`) and `packages/tools` (`npm run demo`, `verify`,
  `doctor`, `report`, `check-mainnet`, `archive`).
- The encodings shared between Rust and TypeScript (`contracts/warrant/INTERFACE.md`).
- Our patches for OpenZeppelin #983 in `upstream/openzeppelin-983`, as far as
  Warrant relies on them; a flaw in them also belongs upstream once they are
  proposed there.

Especially welcome: a way for fewer than two guardians to open an event, a
delivery that passes `verifyDelivery` or `challenge_item` but carries a wrong
partial, a threshold proof of possession that passes for a key nobody holds
shares of, a scope or bundle that hashes the same in a different way on the
two sides, a path that lets a suspended or disqualified guardian act, a way to
make an archived transfer pass review when it is not the signed one, or
anything that lets a warrant skip the notice date or the `LATE` state.

## Not vulnerabilities

- **`test-vectors/INSECURE/`** publishes test keys and the shares of a test
  group on purpose, so anyone can redo the comparison with the SDK. They
  protect nothing (see the README in that folder).
- **Two guardians colluding outside the contract** can open what they want
  without leaving a trace. This scheme cannot detect it (schemes with tracing
  exist and are future work, see the threat model); it is stated in the
  README and the threat model.
- **The admin of an OpenZeppelin v0.8.0 auditor registry** can grant the
  `manager` role again and rotate the key. This is how that registry works;
  `npm run verify -- --watch` reports the change, and `Bound` mode with our
  proposed fix for OpenZeppelin issue #983 removes it.
- Weaknesses of the OpenZeppelin v0.8.0 stack itself belong upstream:
  https://github.com/OpenZeppelin/stellar-contracts/security
