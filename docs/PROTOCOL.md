# Warrant protocol

This document describes the cryptography of Warrant as it is implemented in
`packages/core` (TypeScript) and `contracts/warrant` (Rust, Soroban), and marks
what is specified but not built yet. Byte layouts of every on-chain type,
event and error are in `contracts/warrant/INTERFACE.md`; this document gives
the reasons behind them.

Status words used below: **implemented** (code and tests in this repository),
**run on testnet** (a recorded transaction exists, see `examples/gate/README.md`),
**specified** (not built yet).

## 1. Notation and the OpenZeppelin auditor format

- BN254 has base-field prime `p` and scalar-field prime `r`, with `r < p`.
- **Grumpkin** is the curve `y² = x³ - 17` over `F_r`. Its group of points has
  prime order `q = p`. The SDK calls it `FP_MODULUS`; `packages/core/src/group.ts`
  calls it `N`. Secret shares, polynomial coefficients, Lagrange coefficients
  and proof responses all live modulo `q`.
- `H` is the SDK's generator. Points are 64 bytes on the wire, `be(x) || be(y)`.
  The identity and non-canonical or off-curve encodings are refused on both sides.
- `be32(n)` is a 4-byte big-endian integer. `strkey(a)` is the 56-character
  ASCII form of a Stellar address (`G...` or `C...`). `||` is concatenation.

**What the OpenZeppelin auditor does with its key** (checked against the SDK at
commit `aad1706` and the v0.8.0 specification). The auditor key is `K = k·H`.
For each operation the prover draws a fresh `r_e` and publishes `R_e = r_e·H`
in the event. Both parties derive the same point `S = k·R_e = r_e·K` and

```
s = Poseidon2(ECDH_SHARED_SECRET, S.x, S.y)
sender channel:    spongeSqueeze3(AUDITOR_SENDER, s, sigma)    masks (amount, sender balance after, sender blinding)
recipient channel: spongeSqueeze2(AUDITOR_RECIPIENT, s, sigma) masks (amount, r_transfer)
```

A `Transfer` event carries `rE, vTilde, sigma, bTilde, vAudR, rAudR, vAudS,
bAudS, rAudS`; `C_transfer` is in the invocation arguments. An opening is
checked by `commit(amount, r_transfer) == C_transfer`, the Pedersen commitment
the on-chain UltraHonk verifier already accepted.

The key observation: **everything the auditor needs from `k` is `S = k·R_e`,
which is linear in `k`.** It can be computed from shares of `k` by Lagrange
interpolation in the exponent, so `k` itself never has to exist.

## 2. Fiat-Shamir challenge

All proofs below use one challenge function (implemented, identical in
`packages/core/src/proofs.ts` and `contracts/warrant/src/proofs.rs`):

```
challenge(domain, ctx, P_1..P_k) = first 16 bytes, as a big-endian integer, of
    SHA-256( be32(len(domain)) || domain || be32(len(ctx)) || ctx || P_1 || ... || P_k )
```

Challenges are 128 bits. A cheating prover passes with probability about
`2^-128` per proof, and a 128-bit challenge halves the cost of the `c·X`
multiplications when a proof is checked on chain. Since `c < 2^128 < q`, two
distinct challenges always differ modulo `q`, which is what special soundness
needs (section 5).

Domains in use: `WARRANT_DKG_POK_V1`, `WARRANT_AUTHORITY_POP_V1`,
`WARRANT_DLEQ_V1`, `WARRANT_DELIVERY_V1`.

## 3. Distributed key generation (implemented, run on testnet)

Joint-Feldman DKG, threshold `t = 2`, `n = 3` guardians indexed 1, 2, 3, over
the ledger as the broadcast channel.

**Context.** `instance = SHA-256(network passphrase) || strkey(contract)`, and
`dkg ctx = instance || be32(epoch)`. Every proof of an epoch is bound to the
network, the contract and the epoch.

**Round 1, `post_dkg`.** Guardian `j` samples `a_j0, a_j1` uniformly in
`[1, q)` (64 bytes from the OS CSPRNG reduced modulo `q`, bias below `2^-256`)
and posts `A_j0 = a_j0·H`, `A_j1 = a_j1·H` and a Schnorr proof of knowledge of
`a_j0`:

```
ctx_j = dkg ctx || be32(j)
T = w·H,  c = challenge(WARRANT_DKG_POK_V1, ctx_j, [H, A_j0, T]),  z = w + c·a_j0 mod q
wire: c (16 bytes) || z (32 bytes)
check: z < q and c == challenge(WARRANT_DKG_POK_V1, ctx_j, [H, A_j0, z·H - c·A_j0])
```

**The contract checks this proof on chain** before storing the dealing
(125.7M to 132.9M instructions measured on testnet, a third of the 400M
limit). Without it, a guardian who posts last could choose
`A_j0 = X - Σ A_others` for a point `X` of its choice and own the group key.
With it, that guardian would have to know the discrete log of its `A_j0`.

**Round 2, `post_dkg_shares`.** Guardian `j` seals `f_j(i) = a_j0 + a_j1·i mod q`
to guardian `i`'s X25519 key (section 8) and posts the sealed boxes.

**Confirmation, `confirm_dkg`.** Guardian `i` opens each share from chain,
checks `f_j(i)·H == A_j0 + i·A_j1`, keeps `k_i = Σ_j f_j(i) mod q` encrypted at
rest, and confirms. A share that does not verify leads to `complain`: the epoch
fails and the next one starts from round 1. This version assigns no blame.

**Group key.** On the third confirmation the contract computes, from public
data only,

```
K   = Σ_j A_j0                       (= k·H, with k = Σ_j a_j0 never computed)
K_i = Σ_j (A_j0 + i·A_j1)            (= k_i·H, the verification key of guardian i)
```

and writes `K` into the OpenZeppelin v0.8.0 auditor registry with
`register_key` or `rotate_key`, as the registry's `manager`. The registry is
not modified; the contract only needs the `manager` role. Third confirmation
on testnet: 6.7M instructions.

**Nobody computes `k`.** No production function interpolates or sums the final
shares `k_i`; a test scans the source of `packages/core/src` for such a
function. The test helpers that rebuild `k` to compare with the SDK live in
`packages/core/test/helpers.ts` and are named `...TestOnly`.

**Known bias.** Joint-Feldman lets a participant bias the distribution of `K`
(Gennaro, Jarecki, Krawczyk and Rabin), here by forcing restarts until `K` has
some property. It does not reveal `k`. We accept it and state it.

## 4. Partial decryption and threshold combination (implemented)

For an event with point `R_e`, guardian `i` computes the partial
`D_i = k_i·R_e`. Any two partials combine to the auditor's point:

```
λ_i = Π_{j in I, j != i} j / (j - i)   mod q          (Lagrange at 0)
S   = Σ_{i in I} λ_i·D_i = (Σ λ_i·k_i)·R_e = k·R_e
```

and `S` opens the event with the SDK's own functions (`packages/core/src/open.ts`
mirrors the SDK's `src/auditor/decrypt.ts` and differs only in where `S` comes
from). The test `threshold_equals_sdk` and three differential tests on real
testnet transfers (`packages/core/test/testnet-vectors.test.ts`, vectors in
`test-vectors/INSECURE/`) check, field by field with `assert.deepEqual`, that
every pair of guardians returns exactly what the SDK's `auditTransfer` returns
with the whole key.

**One opening covers one event.** Every operation draws a fresh `r_e`, so `S`
for one event says nothing about another (test `opening_is_per_event`). One
partial alone is not `k·R_e` and opens nothing (test `single_share_fails`).

**DLEQ form.** A partial can carry a Chaum-Pedersen proof that
`log_H(K_i) == log_{R_e}(D_i)`:

```
ctx_i = SHA-256("warrant/event/v1|" + passphrase + "|" + token + "|" + lowercase(event id)) || be32(i)
a1 = w·H,  a2 = w·R_e,  c = challenge(WARRANT_DLEQ_V1, ctx_i, [H, K_i, R_e, D_i, a1, a2]),  z = w + c·k_i mod q
wire: c (16) || z (32) = 48 bytes
```

`combinePartials` drops any partial whose proof fails and refuses to combine
fewer than two valid ones. **The product never publishes a partial in the
clear**, because two clear partials let anyone open the event. The DLEQ form
is used in tests, in the differential checks and by the first contract
skeleton, which did publish two clear partials on testnet and so showed the
problem (see `examples/gate/README.md`, `gate:warrant`).

## 5. Encrypted delivery with a public proof (implemented; checked off chain)

**Authority key.** An authority registers a Grumpkin key `A = a·H` with a
Schnorr proof of possession of `a` under domain `WARRANT_AUTHORITY_POP_V1` and
`ctx = instance || strkey(authority)`. **The contract checks it on chain** in
`propose_authority` (128.7M to 129.5M instructions measured), so nobody can
register someone else's key as an authority. Two guardians endorse it.

**Delivery.** Guardian `i` delivers `D_i` to the authority as an ElGamal
ciphertext on Grumpkin, with a proof:

```
U = t·H,   V = k_i·R_e + t·A                    (the authority recovers D_i = V - a·U)

ctx   = instance || be32(warrant id) || tx_hash (32) || be32(event_index) || R_e (64) || be32(i)
T1 = w1·H,  T2 = w2·H,  T3 = w1·R_e + w2·A
c  = challenge(WARRANT_DELIVERY_V1, ctx, [H, K_i, U, V, R_e, A, T1, T2, T3])
z1 = w1 + c·k_i mod q,   z2 = w2 + c·t mod q
wire: c (16) || z1 (32) || z2 (32) = 80 bytes

check: c < 2^128, z1 < q, z2 < q, all points valid and not the identity, and
       c == challenge(..., [H, K_i, U, V, R_e, A, z1·H - c·K_i, z2·H - c·U, z1·R_e + z2·A - c·V])
```

The statement is: there exist `k_i` and `t` with `K_i = k_i·H`, `U = t·H` and
`V = k_i·R_e + t·A`. Anyone can check that `(U, V)` is guardian `i`'s correct
partial for that event and that authority, without learning `D_i`. The
context binds the proof to the network, the contract, the warrant, the event,
its `R_e` and the guardian, so a proof cannot be replayed elsewhere.

- **Completeness**: direct substitution.
- **Special soundness**: two accepting transcripts with the same `T1, T2, T3`
  and challenges `c != c'` give `k_i = (z1 - z1')/(c - c')` and
  `t = (z2 - z2')/(c - c') mod q`, and these satisfy the three equations.
  `c - c'` is invertible because `0 < |c - c'| < 2^128 < q`.
- **Honest-verifier zero knowledge**: pick `c, z1, z2` at random and set
  `T1, T2, T3` from the check equations; the distribution matches a real
  proof.

Rust and TypeScript implementations agree on the shared vectors
(`packages/core/test/vectors/delivery-v1.json`, read by both test suites).

**Why the contract does not check it.** One on-chain check of this proof asks
for 412,693,039 instructions in simulation, above the 400M limit; the
submission was refused on testnet. The contract therefore stores a commitment
to each delivery and checks scope labels and points when the trail is
published (section 6). The authority checks every proof before combining, and
a planned `verify` command will let anyone recheck them. A multi-step
on-chain challenge (`challenge_item`) is specified, not built.

## 6. Scopes, bundles and on-chain violations (implemented, run on testnet)

A warrant names its events in a sealed **scope**: up to 8 items
`ScopeItem { event: (tx_hash, event_index), r_e }` and a 32-byte salt. A
guardian's **bundle** has one `DeliveryItem { event, r_e, U, V, proof }` per
event it delivers. On chain only commitments and envelopes are stored:

```
scope_hash  = SHA-256("WARRANT_SCOPE_V1" || salt || be32(n) || n x (tx_hash || be32(event_index) || R_e))
bundle_hash = SHA-256("WARRANT_BUNDLE_V1" || be32(warrant id) || be32(guardian) || be32(n)
                      || n x (tx_hash || be32(event_index) || R_e || U || V || proof))
```

These are explicit byte strings, not XDR, so the `no_std` contract and
TypeScript compute them the same way (`packages/core/src/wire.ts`,
`contracts/warrant/src/proofs.rs`, vectors in `contract-v1.json`). The sealed
payloads are padded to 8 slots, so an envelope's size does not reveal how
many events a warrant covers.

Before approving, each guardian should open the scope and check every `R_e`
against the real event on chain, because the contract cannot read past
events. The guardian command's `review` does this (in construction).

At the notice date, `reveal_scope` checks the scope against `scope_hash`, and
`publish_delivery` checks each published bundle against its `bundle_hash`.
Then, item by item, **without ever refusing the bundle for its content**:

- an item whose event is not in the revealed scope is an `OutOfScope` violation;
- an item whose event is in the scope but whose `r_e` differs from the scope's
  `r_e` for that event is a `WrongPoint` violation.

Both are stored and suspend the guardian, who can no longer vote, endorse,
extend or deliver. `WrongPoint` catches the realistic disguise: a guardian
labels an item as an event in scope but computes it on the point of another
event, so the authority would open something the warrant does not name. On
testnet, guardian 2 did exactly that in the second warrant of `gate:cycle` and
was suspended by `publish_delivery`.

What publication does not catch on chain: an item with the right label and
point but an invalid proof. The authority sees it at once, because
`verifyDelivery` fails before combining; recording it on chain is the job of
the planned `challenge_item`.

## 7. Notice, extensions, LATE (implemented)

Every warrant has a notice date. Before it, nothing is revealed on chain. Two
guardians can extend it, both voting for the same new date and the same hash of
a new court order, within the profile's limit and never past the sunset; each
extension is stored with the order hash. If the profile has a public trail and
`notice_at + grace` passes with no reveal, the warrant's status is `LATE`, and
anyone can record that with `flag_late`. The optional sunset stores the drand
round of the sunset date; the time-locked copy of the envelopes is
**specified, not built** (`sealing.ts` has no drand code yet).

## 8. Sealed boxes and envelopes (implemented)

`packages/core/src/sealing.ts`, used for DKG round-2 shares and for the scope
and bundle envelopes, which the contract stores as opaque bytes:

```
box      = eph_pub (32) || nonce (12) || ChaCha20-Poly1305(plaintext) || tag (16)
           key = HKDF-SHA256(ikm = X25519(eph, recipient), salt = eph_pub || recipient_pub, info), AAD = info
envelope = u8(1) || u8(count) || count x box(data key) || nonce (12) || ChaCha20-Poly1305(payload) || tag (16)
```

`info` binds each box to its place (contract, epoch, dealer and recipient for
DKG shares; contract and scope hash for a scope; contract, warrant and guardian
for a bundle), so a box moved elsewhere does not open. Exact `info` strings and
slot orders are in `contracts/warrant/INTERFACE.md`, section 6.

## 9. Threshold proof of possession for the fixed registry (specified, not built)

Our proposed fix for OpenZeppelin issue #983 binds each `auditor_id` to an
auditor address and makes `register_key` and `rotate_key` require a Schnorr
proof of possession of the key:

```
R = n·H
c = SHA-256("openzeppelin/confidential-token/v1:auditor-key-possession" || strkey(registry) || be32(auditor_id) || K || R)
s = n + c·k mod q,   s < q
check: s·H == R + c·K
```

The quorum can produce this proof without assembling `k`, in three rounds over
the ledger and one session at a time (a two-guardian set `I`):

1. each guardian `i` in `I` commits `h_i = SHA-256(R_i)` with `R_i = n_i·H`;
2. each reveals `R_i`; the contract checks it against `h_i` and sets `R = Σ R_i`;
3. the contract computes `c`; each guardian sends `s_i = n_i + c·λ_i·k_i mod q`;
   the contract sums `s = Σ s_i mod q` and calls `register_key(id, K, {c, s})`
   as the bound auditor.

`s·H = Σ n_i·H + c·(Σ λ_i·k_i)·H = R + c·K`, so the registry accepts it. A bad
`s_i` is identified by `s_i·H == R_i + c·λ_i·K_i`. Committing to the nonces
before revealing them, and running one session at a time, avoids the known
attacks on concurrent threshold Schnorr sessions; there is no formal proof in
this version. The fixed registry's own check measured 81.0M instructions in
OpenZeppelin's test environment, not on testnet.

## 10. Why the group key cannot be the witness of D-auditor or clawback

The OpenZeppelin circuits for auditor-side disclosure proofs (D-auditor) and
for clawback take the auditor's secret key as a **private witness of one
prover's proof**. An earlier version of our design said that Warrant's group
key cannot serve there "because `k` lives modulo `q` and not below `r`". That
reason was wrong. A uniform `k` modulo `q` is at least `r` with probability
`(q - r)/q`, and `q - r = 147946756881789318990833708069417712966`, about
`1.48 x 10^38`, against `q` about `2.19 x 10^76`: a probability of about
`2^-127`. In practice the group key is below `r`.

**The real reason is that nobody has `k`.** A circuit that takes `k` as a
witness needs one prover holding `k`. Producing that proof would require
either reconstructing `k`, which Warrant refuses by design, or a multi-party
prover for an UltraHonk circuit, which is out of scope. So clawback and
auditor-side D-auditor proofs are not supported for accounts under a Warrant
key. Mixed mode keeps them available under another `auditor_id` of the same
token, with a standing key (run on testnet, see `gate:mixed`).

## 11. What is not proven

- That nobody ever held the whole key. No production code path sums shares
  (test plus source scan), but this cannot be shown from outside.
- Formal security of the threshold proof of possession (section 9) and of the
  static Diffie-Hellman oracle a guardian offers: each answer `k_i·X` is only
  given for an `X` that is the `R_e` of a real event named in an approved
  warrant, at most 8 per warrant. A malicious sender chooses its own `R_e`,
  but needs an approved warrant to get an answer. This is an argument, not a
  proof.
- Delivery proofs on chain (section 5) and the drand sunset copy (section 7).
- An external review of any of the above.

## Threshold proof of possession for the #983 registry (bound mode)

The auditor registry with the fix for OpenZeppelin issue #983
(wasm/oz-983, upstream/openzeppelin-983) accepts a key `K` for a bound auditor
id only with a Schnorr proof `(c, s)`:

    c = SHA-256("openzeppelin/confidential-token/v1:auditor-key-possession"
                || strkey(registry) (56 ASCII bytes) || be32(auditor_id) || K || R)
    the registry checks s < n and c == SHA-256(... || s·H - c·K)

with `c` read as a 256-bit big-endian integer. Nobody has `k`, so the
guardians sign in two rounds, FROST style, with the Warrant contract as the
message board (contracts/warrant/src/pop.rs, packages/core/src/pop.ts):

1. Each of two signers posts `D_i = d_i·H` and `E_i = e_i·H` (`pop_commit`). With
   the signer set `{a, b}`, `a < b`, fixed, everyone derives the 128-bit binding
   factors

       rho_i = challenge("WARRANT_POP_BINDING_V1", ctx_i, [K, D_a, E_a, D_b, E_b])
       ctx_i = instance || be32(epoch) || be32(session) || strkey(registry)
               || be32(auditor_id) || be32(i) || be32(a) || be32(b)

   and `R = (D_a + rho_a·E_a) + (D_b + rho_b·E_b)`, then `c` as above.
2. Each signer posts `s_i = d_i + rho_i·e_i + lambda_i·c·k_i mod n`, with
   `lambda_i = j / (j - i)` (`pop_respond`). The contract checks
   `s_i·H == D_i + rho_i·E_i + c·lambda_i·K_i` (after multiplying by `j - i`, one
   five-term MSM with GLV halves). A wrong partial is blamed on its guardian and
   a new session starts without it. With both partials, `s = s_a + s_b mod n`,
   and `s·H - c·K = R`: the contract checks that, then calls `register_key`
   (or `rotate_key`) with `(c, s)`.

The binding factor ties each nonce pair to the whole set of commitments, the
session and the key, so a signer cannot choose its nonce after seeing the
other's (the attack that two-round FROST prevents). A nonce point seen before
is refused on chain, and the TypeScript signer refuses to answer twice with the
same nonces. Shared vectors: packages/core/test/vectors/pop-v1.json, checked by
both the TypeScript tests and the contract tests. Costs in wasm: the partial
check about 93M instructions, the last response with the aggregate check and
the registry call about 257M.

## Verifiable blame in the DKG

A complaint `(by, against)` is filed once per pair and epoch. The accused
reveals `f_against(by)` in clear (`answer_complaint`); the contract checks
`share·H == A_0 + by·A_1` (about 114M instructions). If it matches the complaint
is false and the complainer uses the revealed share; if not, the dealer is
disqualified and the key is made over the remaining dealers (QUAL). After a day
without an answer anyone decides it against the dealer (`resolve_complaint`).
With fewer than two qualified dealers the epoch fails and a new one starts.

## Differential tests

contracts/warrant-diff links the contract as a library and compares, on random
inputs (proptest), its Jacobian doubling and addition, double-and-add, Straus
MSM, GLV split and endomorphism with arkworks (`ark-grumpkin` 0.6), and checks
that DLEQ, Schnorr and threshold possession proofs made by a prover written on
arkworks with an independent SHA-256 transcript pass the contract's verifiers.
