# Warrant protocol

This document describes the cryptography of Warrant as it is implemented in
`packages/core` (TypeScript) and `contracts/warrant` (Rust, Soroban). Byte
layouts of every on-chain type, event and error are in
`contracts/warrant/INTERFACE.md`; this document gives the reasons behind them.

Status words used below: **implemented** (code and tests in this repository),
**run on testnet** (a recorded transaction exists: `examples/gate/README.md`,
`contracts/warrant/evidence/` or the recorded demo in `fixtures/demo/`). Every
mechanism below is implemented; the ones not run on testnet say so.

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

All of Warrant's own proofs use one challenge function (implemented, identical
in `packages/core/src/proofs.ts` and `contracts/warrant/src/proofs.rs`):

```
challenge(domain, ctx, P_1..P_k) = first 16 bytes, as a big-endian integer, of
    SHA-256( be32(len(domain)) || domain || be32(len(ctx)) || ctx || P_1 || ... || P_k )
```

Challenges are 128 bits, which halves the cost of the `c·X` multiplications
when a proof is checked on chain. Since `c < 2^128 < q`, two distinct
challenges always differ modulo `q`, which is what special soundness needs
(section 5).

**Security model.** Each of these proofs is a Sigma protocol made
non-interactive with the Fiat-Shamir transform, and its security is argued in
the random oracle model, with the truncated SHA-256 above as the oracle. The
hash covers a domain, a context and every point of the statement and of the
commitment (the "strong" Fiat-Shamir transform), which rules out the attacks
on the weak form that hashes the commitment alone (Bernhard, Pereira and
Warinschi, 2012). Soundness is counted per hash query, not per proof: for a
false statement and a given commitment at most one challenge can be answered,
so a cheating prover that evaluates the oracle `Q` times succeeds with
probability at most about `Q·2^-128`; `2^-128` is the soundness error of the
interactive protocol with a uniform 128-bit challenge. With `Q = 2^64` hash
evaluations that is `2^-64`. For proofs of knowledge, an extractor follows
from special soundness by the forking lemma (Pointcheval and Stern), with the
usual loss in tightness. The 128-bit challenge is a deliberate trade. It gives
128-bit security in the usual sense of time over success probability, as a
128-bit key does: a cheating prover with `T` hash evaluations succeeds with
probability about `T·2^-128`, while Pollard's rho, about `2^126.6` operations for a discrete log
on this curve of prime order near `2^254`, succeeds with about `T^2/q` after
`T` steps. It also keeps the challenge below `2^128`: with the responses split
by GLV, the on-chain delivery check is then a set of multi-scalar
multiplications over 128-bit scalars, which stays under the 400M instruction
limit (`proofs.rs`).

Domains in use: `WARRANT_DKG_POK_V1`, `WARRANT_AUTHORITY_POP_V1`,
`WARRANT_RESHARE_POK_V1` (a new guardian's proof of possession of its share
in a redistribution, section 15), `WARRANT_DLEQ_V1` and
`WARRANT_DELIVERY_V1`. The threshold proof of possession
(section 9) does not use this function: its binding factors are those of
RFC 9591, full size, and its challenge is the registry's, a full 256-bit
SHA-256. Its older builds `warrant-phase3` and `warrant-phase4` derived 128-bit
binding factors with `challenge()` under the domain `WARRANT_POP_BINDING_V1`.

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
(125.3M to 138.6M instructions in the recorded testnet runs, about a third
of the 400M limit). Without it, a guardian who posts last could choose
`A_j0 = X - Σ A_others` for a point `X` of its choice and own the group key.
With it, that guardian would have to know the discrete log of its `A_j0`.

**Round 2, `post_dkg_shares`.** Guardian `j` seals `f_j(i) = a_j0 + a_j1·i mod q`
to guardian `i`'s X25519 key (section 8) and posts the sealed boxes.

**Confirmation, `confirm_dkg`.** Guardian `i` opens each share from chain,
checks `f_j(i)·H == A_j0 + i·A_j1`, keeps `k_i = Σ_j f_j(i) mod q` (over the
qualified dealers) encrypted at rest (section 14), and confirms.

**Blame, `complain`, `answer_complaint`, `resolve_complaint` (implemented and
run on testnet: a complaint answered and decided `ShareRevealed` on
`warrant-phase4`, [EVIDENCE.md](EVIDENCE.md), section 12, and again on
`warrant-dec18` and on the current build, sections 16 and 17; an unanswered
one decided `DealerFault` by `resolve_complaint` a day later, on
`warrant-phase4` and again on the current build, section 13).**
A share that does not verify, or does not open, leads to a complaint
`(by, against)`, filed once per pair and epoch and only before the complainer
confirms, so a guardian cannot stall the DKG by complaining again and again.
The accused reveals `f_against(by)` in clear; the contract checks
`share·H == A_0 + by·A_1` against the accused's round 1 (118.0M
instructions on `warrant-phase4`, 117.7M on the current build):

- if it holds (`ShareRevealed`), the revealed share is the right one and the
  complainer uses it. Nobody is blamed: the sealed share is not verifiable on
  chain, so the contract cannot tell an honest complaint about an unreadable or
  wrong box from a false one;
- if not, the dealer is disqualified and leaves the key: `K` and every `K_i`
  are computed over the remaining dealers (QUAL);
- after `DKG_ANSWER_WINDOW` (one day) without an answer, anyone decides the
  complaint against the dealer.

A disqualification voids the confirmations made before it (a share confirmed
with the old set no longer holds), and a disqualified dealer does not have to
confirm. With fewer than two qualified dealers the epoch fails and the next one
starts from round 1. One case is not caught: a dealer that sealed an unreadable
or wrong share but reveals the right one is not disqualified. The key still
comes out right, and the outcome blames nobody. A share of 0 is a valid share.

**Revealed shares and the key (found in the review of Dec 17).** A share
revealed by `answer_complaint` is public. Guardian `m` holds its own
polynomial and `f_j(m)` from every dealer `j`; since `f_j` has degree 1, a
revealed `f_j(i)` with `i ≠ m` gives `m` the line `f_j`, hence `a_j0`. If that
holds for every qualified dealer `j ≠ m`, then `m` alone holds
`k = Σ_{j in QUAL} a_j0`. With three guardians, two patterns lead there:

- a disqualified guardian `d` complained and a qualified dealer `j` revealed
  `f_j(d)`. The other qualified dealer knows its own `f_m(d)`, so it holds
  `k_d = Σ_{j in QUAL} f_j(d)` and, with its own `k_m`, `k`. When every
  qualified dealer revealed, `k_d` is public and either of them can. This is
  the case the review found: guardian 3 complains against dealers 1 and 2,
  both reveal, guardian 3 is then disqualified (a wrong answer to a
  complaint against it, or a day of silence), and
  `k = λ_1·k_1 + λ_3·k_3` with Lagrange coefficients on `{1, 3}`;
- two guardians complained against each other and both revealed the right
  share: the third one holds `k`, whether or not it is disqualified.

So before computing `K`, `confirm_dkg` and `dkg_timeout` check
(`one_guardian_holds_k` in `dkg.rs`):

```
for some m in {1, 2, 3}: every j in QUAL with j ≠ m has a ShareRevealed complaint (i, j) with i ≠ m
```

If it holds, no key is made: the phase becomes `Failed`, `dkg_failed` is
emitted and the next epoch starts from round 1, as with fewer than two
dealers (tested in `src/test/exposure.rs`; no epoch has been refused by it on
testnet). `answer_complaint` and `resolve_complaint` never make the key. One
answered complaint, or several by one complainer that stays a dealer and is
not complained against, never triggers it: the complainer's own `f_i(i)` is
never revealed. In the usual argument for Joint-Feldman a revealed share
teaches the adversary nothing new, since either the complainer is the
adversary (it already holds the share) or the accused dealer is (it wrote the
share). What the reveal gives away goes to honest guardians: one of them
would hold `k` alone, so one later compromise of that guardian, or a
disqualification without fault (a day offline) followed by one compromise,
would be enough, against the two this scheme states.

**Liveness cost of that check.** A malicious guardian can bring the pattern
about on purpose: it files complaints, seals a box that does not open so that
it is complained against, and answers wrongly or not at all. One malicious
guardian can thus force a failed epoch each time, and so delay the key. Every step is a
public complaint and every refused epoch a `dkg_failed` event, so the delay
is visible on chain; in the pattern of two guardians that complained against
each other, the chain shows the pair but not which one lied. The guardian
command moves to the next epoch by itself. `npm run verify` fails on a key
that an earlier build made under either pattern.

**What the guardian command reveals (audit of Dec 18, verification of Dec
20).** The command reads the complaints through an RPC it does not
authenticate, and the answer goes out in a transaction that a lying RPC could
keep to itself; two revealed points of one line give `a_j0`. So the command
answers only a complaint the accuser signed: it reads the transaction behind
the `dkg_complaint` event (`getEvents`, then `getTransaction`) and checks that
it is one call to `complain` on this contract with this epoch, the accuser's
address in the instance file and this dealer, and that this address
authorized it for this network either way the contract's `require_auth`
takes: as the source that signed the transaction (its hash covers the
passphrase; a source written as a muxed `M...` account counts as its base
account), or in an authorization entry with its address credentials whose
root invocation is that very call, not expired at the transaction's ledger,
signed by the address's own key over the Soroban authorization preimage
(network id, nonce, expiration, invocation; with the address too for CAP-71's
`ADDRESS_V2` and `ADDRESS_WITH_DELEGATES`, which the command teaches the
pinned SDK). An RPC can make up a complaint and its event, not a guardian's
signature. Before the authorization entries counted (verification of Dec 20,
round 3, S2 and S3), a malicious guardian that sent its calls through another
account went unseen as having signed them: its complaints against both honest
dealers went unanswered and failed the epoch, and its bad round to an honest
guardian went without a complaint. The command also reveals at most one point of its
polynomial per epoch, writes down whom it revealed to (`dkg-epoch<e>.json`)
before the answer goes out, never answers a complaint whose complainer is
itself or not one of 1, 2, 3, and only sends that same answer again (a send
that did not land). A second complaint against it in the same epoch, and one
no signed transaction backs, go unanswered; one that is on chain the contract
decides against the dealer after a day (`DealerFault`), and the key comes out
of the other two. That is the contract's rule above seen from the dealer: one revealed
point teaches nothing about `a_j0` to a guardian that does not hold a second
one. Before the signature check, a lying RPC together with one malicious
guardian learned `k` by inventing, for each honest dealer, a complaint by the
other honest guardian, while the malicious guardian held the other point of
each line (the share each dealer sealed to it). The RPC could then still lead
an honest guardian to complain for real, by showing it a round 1 or a sealed
share the dealer did not post. So the command also complains only when the
round 1 and round 2 the dealer signed (the transactions behind `dkg_round1`
and `dkg_round2`, checked the same way: the dealer's address in the instance
file, this network, this contract, this epoch) fail its check too. When they
verify, the RPC showed something else: nothing is filed and the command stops
and says so; when it finds none (a round just posted the RPC has not indexed
yet, or a lie), nothing is filed and it looks again on its next pass. An honest dealer
never signs a bad round, so an honest guardian never complains against it,
and a dealer reveals only to a guardian that signed a complaint: a lying RPC
with one malicious guardian gets the point that guardian already holds. What
remains is liveness: an RPC that hides the signed transactions keeps a real
complaint from being answered or filed, and it serves them only within its
window (about 7 days). A malicious guardian that authorizes in any form this client
cannot verify (another signer it added to its account, a call through a
contract, a format newer than the pinned SDK reads) is taken as not having
signed (the account's signers are state the RPC reports): its complaints go
unanswered, so one against each honest dealer fails the epoch, and it can do so
again every epoch until it is taken out of the instance; against its bad round the cheated guardian
neither complains nor confirms, and says once, in red, naming that guardian,
that its round is on the network but cannot be verified as signed by its own
key and that a key made without this computer must not be used; since it is
that guardian or the RPC that cheats, it says to check that guardian's round
transactions on another RPC or on Horizon before redeploying the instance
without it (`dkg-dealer-unverified`). The contract can
still make the key with the other two after a day, with no share for the
cheated guardian, whose "no share" error then names that guardian too; the
warning is what stands between that key and its use. A lying RPC can raise the same warning
against an honest dealer: availability, not confidentiality.

**Deadline, `dkg_timeout` (implemented and run on testnet on `warrant-phase4`:
set up on Dec 16, called by guardian 1's command on Dec 17,
[EVIDENCE.md](EVIDENCE.md), section 13; set up again on the current build on
Dec 20 and called by guardian 1's command on Dec 22, sections 13 and 17).** A
guardian that stops answering must not hold the key back. When the epoch has
not changed for `DKG_STEP_WINDOW` (one day) and no complaint is open, anyone
can call `dkg_timeout`: it disqualifies the guardians that have not posted
round 1, or else round 2, or else (with both rounds complete) have not
confirmed, all at once (so that, when the epoch fails, the record names every
silent guardian whatever its index); with two confirmations already there, it
makes the key from them.
A dealer disqualified this way leaves the key as after `DealerFault`. The
guardian command calls it by itself when the DKG has been stalled for a day,
and it recomputes its share over the final dealer set when the key comes out.

**Group key.** Once every guardian that is not a disqualified dealer has
confirmed (and the check on revealed shares above passes), the contract
computes, from public data only,

```
K   = Σ_{j in QUAL} A_j0                    (= k·H, with k = Σ a_j0 never computed)
K_i = Σ_{j in QUAL} (A_j0 + i·A_j1)         (= k_i·H, the verification key of guardian i)
```

In `V080` mode it writes `K` into the OpenZeppelin v0.8.0 auditor registry
with `register_key` or `rotate_key`, as the registry's `manager`. The registry
is not modified; the contract only needs the `manager` role, and if the role
arrives later `finalize_key` writes the key then (run on testnet). In `Bound`
mode it opens the threshold proof of possession of section 9 instead.

**Nobody computes `k`.** The protocol never needs `k`: every operation uses a
share `k_i` and public points. The functions that rebuild `k` from shares, to
compare with the SDK in tests, live in `packages/core/test/helpers.ts` and are
named `...TestOnly`. That is a property of the code we wrote, not a
cryptographic guarantee: nothing public can show that no one assembled `k`
(section 13).

**Known bias.** Pedersen's DKG (1991), which Gennaro, Jarecki, Krawczyk and
Rabin call Joint-Feldman, lets a participant bias the distribution of `K`, as
they showed. Here a malicious guardian that posts round 1 last has seen the
others' `A_j0` (event `DkgRound1`) and can try values of its own `a_j0` until `K`
falls in a set of its choice; it can leave `K` without its contribution by not
posting round 2 (`dkg_timeout`); and, through the check on revealed shares
above, it can make an epoch fail and start again with fresh contributions. It
cannot set `K` to a chosen value, cancel the others' contributions (the proof
of knowledge of `a_j0`) or learn `k`. We accept it and state it.

**After the key.** The key is fixed for the life of an instance; the guardians can change, keeping it, by a redistribution of the shares (section 15). Replacing a guardian, a lost share and a suspension are in [KEY_LIFECYCLE.md](KEY_LIFECYCLE.md).

## 4. Partial decryption and threshold combination (implemented, run on testnet)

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

**One opening covers one event.** `S = k·R_e` for one event says nothing
about an event with another `R_e` (test `opening_is_per_event`). A fresh
`r_e` per operation is the sender's wallet's job (the SDK derives it from the
sender's viewing key and a random `sigma`); Warrant does not check it, and two
events that shared an `R_e` would open together. One partial alone is not
`k·R_e` and opens nothing (test `single_share_fails`).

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

## 5. Encrypted delivery with a public proof (implemented, run on testnet)

**Authority key.** An authority registers a Grumpkin key `A = a·H` with a
Schnorr proof of possession of `a` under domain `WARRANT_AUTHORITY_POP_V1` and
`ctx = instance || strkey(authority)`. **The contract checks it on chain** in
`propose_authority` (123.8M to 135.5M instructions in the recorded testnet runs), so nobody can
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
- **Zero knowledge**: the interactive protocol is special honest-verifier
  zero knowledge: pick `c, z1, z2` at random and set `T1, T2, T3` from the
  check equations; the transcript has the distribution of a real one. The
  proof Warrant uses is non-interactive, and with Fiat-Shamir in the random
  oracle model it is non-interactive zero knowledge (NIZK): the simulator
  produces `(c, z1, z2)` as above and programs the oracle to answer `c` on
  that input, which fails only if the input was queried before, with
  negligible probability because `T1, T2, T3` are uniform.
- **Soundness of the non-interactive proof**: by special soundness and the
  forking lemma, a prover that convinces the verifier knows `k_i` and `t`; a
  cheating prover succeeds with probability about `Q·2^-128` after `Q` oracle
  queries (section 2).

Rust and TypeScript implementations agree on the shared vectors
(`packages/core/test/vectors/delivery-v1.json`, read by both test suites).

**Where the proof is checked.** The authority checks every proof before
combining (`verifyDelivery`), and `npm run verify -- --warrant <id>` rechecks
every published one off chain. On chain, `challenge_item(id, guardian, slot)`
lets anyone have the contract check one published item; an invalid proof is
stored as a `BadProof` violation and suspends the guardian. The first on-chain
attempt asked for 412,693,039 instructions in simulation, above the 400M
limit, and was refused on testnet. Splitting each scalar with the GLV
endomorphism of Grumpkin (`contracts/warrant/src/glv.rs`) and one Straus
multi-scalar multiplication brought it down. Measured on testnet:
`challenge_item` took 255.2M (valid) and 248.0M (`BadProof`) on the phase 2 build;
`challenge_item` took 253.1M on a valid proof on the phase 3 build and 253.7M on `warrant-phase4`, 63% of the limit, in `npm run demo -- --full`, and 250.6M on the current build `warrant-dec20` in the run recorded in `fixtures/demo` (Dec 20).

**Why not at delivery.** At `deliver` the items are sealed. Checking the proof
there would put the event and its `R_e` on chain before the notice date and
tell the target which transfer is under a warrant. So `deliver` stores a
commitment (section 6) and the proof is checkable on chain only after
publication.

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

Before approving, each guardian opens the scope and checks every `R_e` against
the real event on chain, because the contract cannot read past events. The
guardian command's `review` does this ("R_e matches the transfer on chain"),
from the RPC or, for transfers older than the RPC keeps, from the archive that
`npm run archive` writes (section 10). The scope envelope is sealed with an
`info` that names the instance, the authority and the legal basis commitment
(section 8), so a scope copied into another account's warrant does not open.
The review is clean only when the instance file names the authority and holds
a copy of the legal basis sealed to this guardian that opens with its key and
matches the commitment on chain (section 7).

At the notice date, `reveal_scope` checks the scope against `scope_hash`, and
`publish_delivery` checks each published bundle against its `bundle_hash`.
Then, item by item, **without ever refusing the bundle for its content**:

- an item whose event is not in the revealed scope is an `OutOfScope` violation;
- an item whose event is in the scope but whose `r_e` differs from the scope's
  `r_e` for that event is a `WrongPoint` violation.

Both are stored and suspend the guardian, who can no longer vote, endorse,
extend or deliver. A bundle is not refused for its size either, up to
`MAX_BUNDLE_ITEMS` (53 items of 308 bytes, what a 16 KB envelope carries
uncompressed): one with more items than any scope is checked item by item,
so a guardian cannot make its own bundle unpublishable by committing to a
ninth item outside the scope. Above 53 items it can: the envelope is opaque
to the contract, 54 items with 53 repeated fit in about 1.2 KB compressed,
and such a bundle is never published, so its violation is never recorded
(verification of Dec 20, N3). `WrongPoint` catches the realistic disguise: a guardian
labels an item as an event in scope but computes it on the point of another
event, so the authority would open something the warrant does not name. On
testnet, guardian 2 does exactly that in `npm run demo` and is suspended by
`publish_delivery`. Publication stores the items and drops the sealed copy of
the bundle; the commitment stays in the trail.

What publication does not catch: an item with the right label and point but
an invalid proof. The authority sees it at once, because `verifyDelivery`
fails before combining, and `challenge_item` records it on chain as `BadProof`
(section 5).

## 7. Notice, extensions, LATE (implemented, run on testnet)

Every warrant has a notice date, within the instance profile's
`[min_notice, max_notice]`. Before it, nothing about the scope or the court
order is revealed: on chain only the scope hash, the salted commitment of the
legal basis, the dates and the votes.

**Court order texts are sealed until the notice date.** The legal basis names
the case and often the person, so publishing it early would tip off the
target. The authority draws a fresh 32-byte salt and puts on chain only

```
legal_basis_hash = SHA-256("WARRANT_ORDER_TEXT_V1" || salt (32) || utf8(text))
```

(`packages/core/src/orders.ts`). The contract stores it as opaque bytes, as it
always did. The text and the salt are sealed in one box per guardian and one
for the authority (section 8), and `npm run authority -- open ... --record`
files the boxes under the commitment in the instance file's
`sealedDocuments`: the public file holds the commitment and the sealed copies,
never the text. A guardian's `review` opens its own copy with its X25519 key,
shows the text, and checks it against the commitment; a copy that is missing,
does not open, or does not match blocks the approval, and so does a text in
the clear that opens the commitment before the notice date (an entry that does
not open it is not the order: the review sets it aside with a note and reads
the guardian's own box). From the notice date the authority
publishes the text and salt of an approved warrant
(`npm run authority -- publish <id> --record` writes them to
`publishedDocuments`), and `npm run verify`, the report and the page
recompute the commitment: before the notice date they show the legal basis as
sealed, after it as published and matching, or fail on a text that does not
match; an approved warrant whose text is still sealed after its notice date,
or that has neither a sealed copy nor a published text in an instance file
that seals its texts, is a warning (exit code 0). The text of a warrant never approved (refused, or
expired without a quorum) stays sealed after the notice date too, and the
verifier, the report and the page show that as a normal state: its commitment
and the votes already show that it was asked for and who refused it, and its
text would expose a person with no authorized basis. Whoever must check it
gets a copy from the authority, which keeps its own box, and compares it with
the commitment. `publish <id> --record --unapproved` publishes it on purpose,
and a published text that opens its commitment is accepted for any warrant.
Runs from before this change kept the text in the clear under its plain
SHA-256 (`documents`); they are still read and marked as such once their
notice date has passed (before it, such a text is public too early, a
warning). What stays
public before the notice date, and what no cryptography prevents (a guardian
must read the order, so a dishonest one can still warn the target), is in
`docs/THREAT_MODEL.md`, section "Tipping off".

**Extension.** The authority asks to move the notice date under a new court
order with `request_extension(id, new_notice_at, order_hash)`; `order_hash`
is the same salted commitment of the order's text, which is sealed to each
guardian like the legal basis and, once the extension is applied, follows its
warrant: published at the notice date if the warrant was approved (still
sealed by then: a warning), sealed for good with it if the warrant never was.
The authority passes each text in a file (`--legal-file`, `--order-file`). Two guardians
that are not suspended vote `extend` with exactly the same date and
commitment, after opening their copy and checking it; the second matching
vote applies it. The
new date must be later than the current one and at most
`original notice + max_extension`, and an extension is only possible before
the current notice date. Each applied extension is stored with its order hash.
`npm run demo -- --full` runs this on testnet.

**LATE.** If the profile has a public trail and `notice_at + grace` passes with
no reveal, the warrant's status is `LATE` until the scope is revealed, and
anyone can record that with `flag_late`, which names the guardians whose
delivered bundles are unpublished and the approvers that never delivered; the
record stays after the reveal, and `npm run verify` reports it.

**No sunset.** There is no sunset date and no time lock in this version: the
contract has no sunset policy, `open_warrant` takes no sunset date, and
nothing opens by itself. Publication at the notice date depends on one honest
guardian or the authority; `LATE` makes silence visible. The guardian command
publishes only a warrant approved on its computer, and only when both the
ledger time its RPC reports and its computer's clock have passed the latest
notice date that computer knows of (the one its approval screen showed, an
extension voted there, or the network's when later): the revealing
transaction carries the scope in clear, and an RPC that reported a later
time, an earlier notice date or a rejected warrant as approved would read it
early, even though the contract refuses it (verification of Dec 20, R2). The
date voted for in an extension is recorded on that computer before the vote
is sent and kept if the vote fails or the extension is never applied; that
computer then publishes only from that date, while the commands of the other
guardians that delivered publish its bundle from the date they know. A guardian publishes
its own bundle first, and a bundle of another guardian that does not open for
it, or does not match its commitment, is reported and skipped, so one
unreadable envelope does not stop the rest of the trail.

## 8. Sealed boxes and envelopes (implemented)

`packages/core/src/sealing.ts`, used for DKG round-2 shares and for the scope
and bundle envelopes, which the contract stores as opaque bytes:

```
box      = eph_pub (32) || nonce (12) || ChaCha20-Poly1305(plaintext) || tag (16)
           key = HKDF-SHA256(ikm = X25519(eph, recipient), salt = eph_pub || recipient_pub, info), AAD = info
envelope = u8(1) || u8(count) || count x box(data key) || nonce (12) || ChaCha20-Poly1305(payload) || tag (16)
```

`info` binds each box to its place (contract, epoch, dealer and recipient for
DKG shares; contract, authority, legal basis commitment and scope hash for a
scope; contract, warrant and guardian for a bundle; contract, authority, order
commitment and recipient for a court order text; contract, redistribution,
dealer and new guardian for a subshare, section 15), so a box moved elsewhere does not open. Exact `info` strings and
slot orders are in `contracts/warrant/INTERFACE.md`, section 6.

Every bundle envelope has a slot for each guardian and one for the authority,
so any guardian can publish the bundles of the others at the notice date. The
partials inside stay encrypted to the authority: a guardian who could read
another guardian's `k_j·R_e` would combine it with its own and open the event
alone (`docs/THREAT_MODEL.md`).

## 9. Threshold proof of possession for the #983 registry (implemented, run on testnet)

Our proposed fix for OpenZeppelin issue #983
([upstream/openzeppelin-983](../upstream/openzeppelin-983/README.md), built as
`wasm/oz-983`) binds each `auditor_id` to one auditor address and accepts a key
`K` for it only with a Schnorr proof `(c, s)`:

```
c = SHA-256("openzeppelin/confidential-token/v1:auditor-key-possession"
            || strkey(registry) (56 ASCII bytes) || be32(auditor_id) || K || R)
the registry checks s < q and c == SHA-256(... || s·H - c·K), c read as a 256-bit integer
```

In `Bound` mode the registry's manager calls `bind_auditor(auditor_id,
warrant, manager)` once, and from then on only the Warrant contract can
register or rotate that id's key. Nobody has `k`, so two guardians sign in two
rounds, in the style of FROST (Komlo and Goldberg), with the contract as the
message board (`contracts/warrant/src/pop.rs` and `pop/frost.rs`, `packages/core/src/pop.ts`):

1. **`pop_commit`.** Each of two signers posts `D_i = d_i·H` and `E_i = e_i·H`,
   the hiding and binding nonce commitments of RFC 9591 (section 5.1), with
   `d_i` and `e_i` each drawn by `nonce_generate` (section 4.1):
   `H3(32 fresh random bytes || be256(k_i))`, where
   `H3(m) = hash_to_field(m, 1)` with `DST = contextString || "nonce"`, like
   `H1` below. Mixing the share in hedges against a weak random number
   generator; the guardian writes the nonces to its folder before posting the
   commitments. With the signer set `{a, b}`, `a < b`, fixed by the second
   commitment, everyone derives the binding factors of RFC 9591, section 4.4,
   and the group commitment of section 4.5:

   ```
   msg    = "openzeppelin/confidential-token/v1:auditor-key-possession"
            || strkey(registry) || be32(auditor_id)        what the registry's challenge signs besides K and R
   list   = be256(a) || D_a || E_a || be256(b) || D_b || E_b             encode_group_commitment_list, section 4.3
   prefix = K || H4(msg) || H5(list)
   rho_i  = H1(prefix || be256(i))                                       compute_binding_factors, section 4.4
   R      = (D_a + rho_a·E_a) + (D_b + rho_b·E_b)                        compute_group_commitment, section 4.5
   ```

   with the hash functions of the FROST(secp256k1, SHA-256) ciphersuite
   (section 6.5) and the context string
   `contextString = "WARRANT-FROST-grumpkin-SHA256-v1"`:
   `H1(m) = hash_to_field(m, 1)` of RFC 9380 (section 5.2) with
   `expand_message_xmd` and SHA-256 (section 5.3.1), `DST = contextString || "rho"`,
   `p = q` (Grumpkin's group order) and `L = ceil((254 + 128) / 8) = 48`
   bytes, so each `rho_i` is a full-size scalar below `q`;
   `H4(m) = SHA-256(contextString || "msg" || m)` and
   `H5(m) = SHA-256(contextString || "com" || m)`. Points are serialized as
   the 64 bytes `x || y` and scalars as 32 bytes big-endian, as everywhere in
   this document. `c` is the registry's challenge above. The contract stores
   `R` and `c`.
2. **`pop_respond`.** Each signer posts `s_i = d_i + rho_i·e_i + λ_i·c·k_i mod q`,
   with `λ_i = j / (j - i)` (sign, section 5.2). The contract checks
   `s_i·H == D_i + rho_i·E_i + c·λ_i·K_i` (verify_signature_share, section 5.4;
   multiplied through by `j - i` to keep every coefficient a small integer: one
   six-term multi-scalar multiplication over the GLV halves of `s_i`, `rho_i`
   and `c`). A wrong partial is blamed on its guardian (on record in
   `faulted` for the rest of the epoch), and new sessions start without it. With both partials, `s = s_a + s_b mod q` (aggregate,
   section 5.3); the contract checks `s·H - c·K == R`, then calls
   `register_key` (or `rotate_key`) with `(c, s)`, and the registry runs its
   own check.

`s·H = Σ (d_i + rho_i·e_i)·H + c·(Σ λ_i·k_i)·H = R + c·K`, so the registry
accepts it.

**Why the binding factors.** In a two-round threshold Schnorr signature
without them, the signer who posts its commitment last has seen the other's
and can shift `R` by a value of its choice, and an attacker who runs many
sessions at once can combine them into a forgery (Drijvers et al., 2019; the
ROS attack of Benhamouda et al., 2021). A binding factor hashes the group key,
the message and the whole commitment list. The second signer still chooses
its own nonces after seeing the first commitment, but any change to its
`(D_i, E_i)` changes both `rho_a` and `rho_b`, and with them `R`, in a way it
cannot predict, so choosing late gives it no control over `R`. In addition,
the contract runs one session at a time and refuses any nonce point seen
before in the epoch, and the guardian command answers one challenge per
nonce pair, ever: before the response goes out it writes the response, with
the session and the signer set it answers, into the nonce file and erases
`d_i` and `e_i` in the same atomic write; afterwards it sends that same
response again only for the same session and set, and never offers an
answered pair for a new commitment, whatever the RPC shows (audit of Dec 18,
K3: three answers to different challenges with one pair give the share).
Like RFC 9591, the transcript has no session number: each
session has fresh commitments, and `K` differs from one instance or epoch to
the next.

**What follows RFC 9591 and what does not.** The signing protocol follows FROST
as RFC 9591 specifies it in these parts, with this contract as the
Coordinator: commitment
list (section 4.3), binding factors (section 4.4), group commitment
(section 4.5), signature shares (section 5.2), aggregation (section 5.3) and
the check of each share with identifiable abort (section 5.4). The
ciphersuite follows section 6.6 except in the challenge: a prime-order group
(Grumpkin, order `q`), the hashes of section 6.5 with a context string of its
own, and `H1` mapping to the scalar field with RFC 9380's `hash_to_field` and
128 bits of extra length, so the bias of `rho_i` modulo `q` is below
`2^-128`; the registry's challenge, used in place of `H2`, does not meet the
first requirement of section 6.6 (outputs "close to (indistinguishable from)
the uniform distribution"), see below. RFC 9591 (sections 3.2 and 7) points to
the published analyses of FROST (Komlo and Goldberg, 2020; Bellare, Crites,
Komlo, Maller, Tessaro and Zhu, 2022), with the hash modeled as a random
oracle. Komlo and Goldberg prove an interactive variant under the discrete
logarithm assumption and extend the argument to FROST heuristically; the 2022
analysis proves FROST under the algebraic one-more discrete logarithm
assumption (AOMDL), as Crites, Komlo and Maller (2023) summarize it. One
difference remains, outside what those proofs state:

- The challenge `c` is the registry's own Schnorr challenge from our #983
  patch, not RFC 9591's `H2`, because the registry, not Warrant, checks the
  final proof. Like `H2`, it is SHA-256 over an injective encoding of the
  message, the group key and `R` (fixed-length fields). Unlike `H2`, it is not
  reduced to a uniform scalar: the registry reads the 32 bytes as an integer,
  and since `2^256` is about `5.3·q`, `c mod q` is not uniform. Each value
  modulo `q` has at most 6 preimages, so it keeps at least `256 - log2(6)`,
  about 253.4, bits of min-entropy, but it is at statistical distance about
  0.039 from uniform, so it cannot simply replace `H2` in a proof. Our
  argument: model SHA-256 as a random oracle onto 256-bit strings and use
  `c mod q` in the algebra. The signing simulation of Komlo and Goldberg's
  proof is then unchanged, because the values it programs are fresh oracle
  outputs, and the fork loses at most `5·2^-256` more, since at most 6 strings
  share a value modulo `q`. We have not checked every step of the 2022 proof.

We have not written a proof that covers this adaptation, and no one outside
the project has reviewed the construction (section 13). The contract cannot
see how nonces were drawn, so the nonces of section 4.1 need no new build:
the TypeScript signer uses `nonce_generate` on the instances of every build,
`warrant-phase3` and `warrant-phase4` included.

**Checked against the specification.** The same code that derives the binding
factors on chain and in TypeScript, given the secp256k1 ciphersuite's context
string, 33-byte encodings and group order, reproduces the binding factor
inputs and binding factors of RFC 9591's own test vectors (Appendix E.5,
`packages/core/test/vectors/rfc9591-e5.json`). `expand_message_xmd`, the
384-bit reduction and the Grumpkin binding factors are also checked on random
inputs against a transcript written from RFC 9380 and RFC 9591 with the
`sha2` crate and `num-bigint` (`src/test/rfc9591.rs`), and in
`contracts/warrant-diff` with the reduction done by arkworks. arkworks' own
`DefaultFieldHasher` (ark-ff 0.6) is not used as a reference: it pads
`expand_message_xmd` with `L = 48` zero bytes instead of SHA-256's block size
of 64, so its output differs from RFC 9380's.

**Cost.** The full-size factors cost about 15M instructions more per partial
check and about 10M more in the second `pop_commit` than the 128-bit ones
(the `rho_i·E_i` term becomes a full-size scalar multiplication, and
`hash_to_field` adds three SHA-256 calls and a 384-bit reduction per factor).
Over 300 sessions in the contract's wasm, metered as on
chain, the heaviest call, the last response with the aggregate check and the
registry's `register_key`, took at most 275.5M instructions (mean 270.7M);
on testnet the same call declared 282.9M, 71% of the 400M limit
(`contracts/warrant/evidence/testnet-pop-rfc9591.json`).

A session nobody finishes within an hour can be restarted by anyone (`pop_restart`); when one signer responded and the
other did not, the silent signer is blamed (`pop_silent`) and sits out the
next session, so a guardian that commits and never answers cannot hold every
session (the blame ran on testnet on an earlier build, which kept the silent
signer out for the rest of the epoch, below; the one-session rule is tested
in `src/test/review.rs` and `pop.test.ts`). Silence keeps a guardian out of one
session only: it proves nothing (an outage looks the same), and the second
signer chooses when the set closes, so a saboteur could otherwise time its
commitment after an honest guardian left, get it blamed, then stay silent
itself and leave one guardian able to commit, for good (audit of Dec 18, C1).
A saboteur can still delay the proof, never forge it: it closes the set after
a lone honest commitment and answers, then stays away from the next session
(verification of Dec 20, N4); a guardian run that waits (`next --wait`) stays
while its commitment stands alone, which ends the cycle.
No session keeps out so many guardians that fewer than two may commit: the
silence is dropped first, and when two wrong partials are on record (an
honest guardian at fault, outside the threat model) nobody is kept out. Shared vectors, checked by both test suites:
`packages/core/test/vectors/pop-v2.json` (this construction) and
`pop-v1.json` (the 128-bit binding factors of `warrant-phase3` and
`warrant-phase4`, whose instances keep them: the guardian reads which build
an instance runs from its wasm hash, and `deployments/warrant-wasm.json`
records the binding factors of each build as `popBinding`).

**On testnet, with the build `warrant-rfc9591`** (`npm run demo:pop`, every
hash in `contracts/warrant/evidence/testnet-pop-rfc9591.json`): the same run as
below, with the binding factors of RFC 9591; the wrong partial of guardian 2
was refused and blamed (111.7M instructions), and the last response took
282.9M. Three guardian processes made the key and the proof
(`testnet-pop-guardians-rfc9591.json`), and the guardian guides in Portuguese
ran on it from `init` to the published trail
(`testnet-guide-cycle-rfc9591.json`).

**On testnet, with the build `warrant-phase4`** (`npm run demo:pop`, every hash in
`contracts/warrant/evidence/testnet-pop.json`): guardian 2 sent a wrong partial
on purpose and the contract refused it and blamed guardian 2 (96.9M
instructions); guardians 1 and 3 finished session 2; the last response, with
the partial check, the aggregate check and the registry's `register_key`, took
269.8M instructions, 67% of the limit (260.0M on the phase 3 build, in
`testnet-pop-phase3.json`); `get_key(0)` returns `K`; and the
registry's manager, trying `rotate_key` with a valid proof of a key of its own,
was refused on chain; simulated first with authorization enforced, the call
stops at the registry's `require_auth` for the bound Warrant contract, a host
error rather than one of the registry's own error codes
(`fixtures/simulation/rotate-key-enforced.json`). In that run one script
drove the three guardians, each reading only its own share from its own
folder.

**In the guardian command.** In `Bound` mode, `npm run guardian` and
`npm run guardian -- next` run these rounds by themselves once the key is
confirmed: `pop_commit`, with the two nonces written to
`pop-epoch<e>.json` before the commitment is sent and deleted once the proof
exists; `pop_respond` when the signer set is fixed; and `pop_restart` after
the hour. Three guardian processes ran it on testnet, the key reaching the
registry 101 s after the start
(`contracts/warrant/evidence/testnet-pop-guardians.json`), and a second run
killed guardian 2 after its commitment: an hour later `pop_restart` blamed it
and guardians 1 and 3 finished
(`contracts/warrant/evidence/testnet-pop-silent.json`).

## 10. Storage lifetimes and the RPC window (implemented, run on testnet)

Every persistent entry the contract writes has one of two lifetimes, chosen at
deployment (`InstanceOptions.ttl`, in ledgers, capped by the network maximum):

- **trail** (default: the network maximum): what accountability rests on, the
  DKG record, the group key and its proof of possession, authorities,
  warrants, revealed scopes, published deliveries, violations and applied
  extensions;
- **working** (default 518,400 ledgers, about 30 days; at least 17,280, about a
  day): data that only matters until it is used, the dealings with their sealed
  shares, the scope envelope, delivery envelopes before publication, extension
  requests and pending votes, and the proof-of-possession sessions. Every read
  or write that uses a working entry renews it.

An entry that expires is archived by the network, not deleted, and anyone can
restore it, so a short working lifetime moves rent to whoever needs the entry
again and never loses a record. Measured effect on fees: `docs/COSTS.md`.

The contract never reads the token. Guardians and verifiers read transfer
events from the RPC, which keeps them for about 7 days. `npm run archive`
copies the token's events, and the signed envelope of each transfer, into a
file with its SHA-256 and the hash of its previous version; the guardian's
`review` and `npm run verify -- --archive <file>` use it for what the RPC no
longer has, and check every archived transfer against its signed transaction:
the transaction calls the token, is signed by the sender of the transfer, is
older than the oldest ledger the RPC keeps (a transfer the RPC should still
know is never taken from the file), and the testnet's Horizon confirms that it
succeeded, at the ledger and with the envelope the file gives.

## 11. Why the group key cannot be the witness of D-auditor or clawback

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
token, with a standing key (run on testnet, see `gate:mixed`; `npm run demo`
shows it with a compliance desk).

## 12. Testing the arithmetic against a reference library

The contract has its own Grumpkin arithmetic (Jacobian coordinates, GLV, Straus
multi-scalar multiplication), because the OpenZeppelin utilities did not fit
the instruction limit. `contracts/warrant-diff`, a test-only crate, links the
contract as a library and compares it on random inputs (proptest) with
arkworks (`ark-grumpkin` 0.6): doubling and addition in Jacobian coordinates
(including `P + P` and `P + (-P)`), double-and-add, the Straus MSM, the GLV
split and the endomorphism. It also checks that DLEQ, Schnorr and threshold
possession proofs made by a prover written on arkworks, with a SHA-256
transcript written from this document (and, for the threshold proof, the
binding factors of RFC 9591 rebuilt from the specification and reduced by
arkworks), pass the contract's verifiers and fail when altered. Run: `cargo test --release` in `contracts/warrant-diff`.

## 13. What is not proven

- That nobody ever held the whole key. The protocol never needs it, but no
  public data can show that two guardians did not combine their shares.
- Formal security of the threshold proof of possession (section 9) as built:
  its binding factors, rounds and share checks are those of RFC 9591
  (sections 4.3 to 4.5 and 5.2 to 5.4), whose security rests on the published
  proofs of FROST, and its nonces are drawn as section 4.1 asks, but its
  challenge is the registry's (not uniform modulo `q`), and no proof covers
  that adaptation. Instances of `warrant-phase3` and
  `warrant-phase4` keep their 128-bit binding factors, which no proof covers.
- The static Diffie-Hellman oracle a guardian offers. A partial is `k_i·X` for
  a point `X`, and someone who could obtain `k_i·X` for points of its choice
  would hold a static Diffie-Hellman oracle on `k_i`, which helps compute the
  discrete log faster than generic attacks when `q - 1` has a divisor of the
  right size, best near `q^(1/3)` (Brown and Gallant, 2004; Cheon, 2006).
  Grumpkin's `q - 1` has such divisors (its smooth part has about 120 bits),
  so the protection is which `X` a guardian answers for. Two facts limit it
  here. First, a guardian answers only for an `X` that is the `R_e` of a real
  transfer named in an approved warrant, checked against the chain by
  `review`, at most 8 per warrant. Second, every such `R_e` comes from a
  transfer that the token's verifier accepted (one the review checks by
  address against `deployments/confidential-token.json`: verification of Dec
  20, V1), and the transfer circuit takes
  `r_e` as a private input and proves `R_e = r_e·H`; so its sender knows `r_e`
  and can already compute the answer, `k_i·R_e = r_e·K_i`, from the public
  `K_i`. An answer gives the sender nothing it could not compute alone, and a
  sender cannot get a transfer accepted with an `R_e` whose logarithm it does
  not know. This is an argument from the knowledge soundness (extractability)
  of the transfer proof and the correctness of the on-chain verifier, not a
  proof: every point has a logarithm, so plain soundness would not be enough.
  It holds on the RPC path. For a transfer read from the archive, the guardian
  checks the sender's signature and the signed `r_e_point`, and the testnet's
  Horizon must confirm that the transaction succeeded, at the ledger and with
  the envelope the archive gives, so the token's verifier accepted its proof;
  there the bound also rests on Horizon. In the sealed-records example each
  record carries a Schnorr proof of knowledge of its `r` instead. Even without
  that bound, these attacks need chained queries, one approved
  warrant per step: with `d` chained steps, `d` dividing `q - 1`, the discrete
  log costs about `sqrt(q/d)`, `2^121.8` with 1,000 warrants (`d = 983`)
  against `2^126.6` for rho.
- The security of the sealed boxes and envelopes (section 8) rests on X25519,
  HKDF-SHA256 and ChaCha20-Poly1305 as standard primitives. ChaCha20-Poly1305
  is not key-committing: a sender can build an envelope that opens to
  different plaintexts under different recipients' keys. Warrant does not
  rely on the AEAD for that: every party compares what it opened with a hash
  committed on chain (`scope_hash` for the scope, `bundle_hash` for a bundle),
  and a DKG share is checked against the dealer's public commitments, so a box
  or envelope that opens differently for different readers is caught.
- An external review of any of the above.

## 14. Secret storage on the guardian's computer (implemented)

The guardian command keeps its secrets in `~/.warrant` (or `WARRANT_HOME`):
the Stellar account secret and the X25519 secret (`identity.json`), the DKG
polynomial while the key is being made (`instances/<contract>/dkg-epoch<e>.json`),
the nonces of the current proof-of-possession session in `Bound` mode
(`instances/<contract>/pop-epoch<e>.json`, section 9), and the share `k_i`
(`instances/<contract>/share.json`). Nothing here is on
chain or part of the threshold scheme; it decides what a copy of a guardian's
disk reveals. The code is `packages/guardian/src/keystore/`.

**Envelope encryption.** A random 32-byte data key `D`, with a random 16-byte
key id, encrypts every secret file:

```
aad  = "warrant-sealed:1|keystore:" + keyId + "|chacha20-poly1305"
file = { warrantSealed: 1, key: { name: "keystore", id: keyId }, cipher: "chacha20-poly1305",
         nonce (12 random bytes), ciphertext, tag }   ChaCha20-Poly1305 under D, with aad
```

Only `D` goes to a key protector. `keystore.json` records which one, with what
it needs to give `D` back (never `D` in clear):
`{ warrantKeystore: 1, backend, keyId, createdAt, record }`.

| Protector | System | `record` | Where `D` is |
|---|---|---|---|
| `dpapi` | Windows | `{ blob, scope: "CurrentUser" }` | `blob` = DPAPI `Protect(D, entropy "warrant/guardian/keystore/v1", CurrentUser)`, by Windows PowerShell 5.1 |
| `keychain` | macOS | `{ service: "warrant-guardian" }` | a generic password in the login keychain, account `keyId`, by `/usr/bin/security -i` |
| `secret-service` | Linux | `{ service: "warrant-guardian" }` | an item of the session's Secret Service with attributes `service warrant-guardian` and `key <keyId>`, by `secret-tool` |
| `passphrase` | any | `{ wrapped }` | `D` sealed with a key from scrypt(passphrase, 16-byte salt, N = 2^17, r = 8, p = 1) and ChaCha20-Poly1305 (the format of the previous version) |

A program is started only for the first three, with no shell, `D` on standard
input and never in an argument. Before a new folder is written, the chosen
protector makes a full round trip (protect, then unprotect and compare).

**Choice.** `WARRANT_KEYSTORE` forces one (`dpapi`, `keychain`,
`secret-service`, `passphrase`, or `off` for clear JSON, which the demos and
tests use); otherwise a passphrase set in the environment, then the protector
already in `keystore.json`, then this system's keystore, then a passphrase
typed at a terminal. With none of these the command stops before writing.
Changing the protector wraps the same `D` again and deletes the old entry.

**Binding.** DPAPI CurrentUser, the login keychain and the Secret Service all
belong to one account on one computer: a copy of the folder elsewhere does
not open, and the command says so. `npm run guardian -- backup <file>` exports
the secret files sealed with a passphrase (the same scrypt and AEAD), and
`restore <file>` writes them into a folder protected by the keystore of the
new computer. Losing one guardian's folder loses one share of three; the
other two still open every warrant.

**Room for server keystores.** A protector is `protect(D, keyId) → record`,
`unprotect(record, keyId) → D`, `forget(record, keyId)`. A server keystore
fits that interface (systemd-creds sealing to a TPM2, a Vault transit key, a
cloud KMS); none is part of this version.

**What it does not change.** Malware running as the guardian's own account
can ask the same keystore for `D`, as the guardian command does, and read the
share. The protection is against copies of the folder (backups, synced
folders, lost or stolen disks) and other accounts.

## 15. Redistribution of the shares with the same key (implemented, run on testnet)

Three guardians can hand the key over to a new set of three, or refresh their
own shares, without changing `K`: the registry is not called, so it works in
`Bound` mode and after the registry admin renounced, and the new set opens
every transfer made before. The code is `contracts/warrant/src/reshare.rs`
and `packages/core/src/reshare.ts`; the guardian command runs it
(`npm run guardian -- reshare`; the calls are in INTERFACE.md, section 3).
Run on testnet on Dec 18, 2026 (`warrant-reshare`), and again on Dec 20 on
`warrant-dec18` and on the current build, whose approval names the cards:
guardian 3 replaced by a guardian 4, a transfer from before opened by
guardians 1 and 4 ([EVIDENCE.md](EVIDENCE.md), sections 14, 16 and 17).

**Prior art.** The mechanism is not new. Redistributing a threshold secret to
a new set while the public key stays is the secret redistribution of Desmedt
and Jajodia (1997), made verifiable with Feldman commitments by Wong, Wang and
Wing (2002); proactive secret sharing (Herzberg, Jarecki, Krawczyk and Yung,
1995) is the same step with the same set; CHURP (Maram et al., 2019,
[eprint 2019/017](https://eprint.iacr.org/2019/017)) and Groth's
non-interactive resharing ([eprint 2021/339](https://eprint.iacr.org/2021/339))
treat changing committees. With the public key unchanged, it runs in
production in drand ([security model](https://docs.drand.love/docs/security-model/))
and the Internet Computer ([chain-key cryptography](https://docs.internetcomputer.org/concepts/chain-key-cryptography/));
Obol offers it as an alpha command, `charon alpha edit replace-operator`
([replacing operators](https://docs.obol.org/run-a-dv/editing/replace-operator)),
and SSV in its DKG client
([reshare](https://docs.ssv.network/stakers/tools/ssv-dkg-client/change-operator-set-and-reshare-validator-key-shares/);
[specification](https://github.com/ssvlabs/dkg-spec)).
What this section adds is where it is checked: in a Soroban contract, for a
key that OpenZeppelin's confidential-token registry already uses, with no call
to the registry. Why that matters here: OpenZeppelin's June 2026 audit of
privacy contracts on Starknet notes that after an auditor key rotation "Full
audit coverage requires access to both old and new auditor keys"
([openzeppelin.com/news/privacy-contracts-audit](https://www.openzeppelin.com/news/privacy-contracts-audit));
replacing guardians this way leaves one key for the whole history.

**Generations.** The shares of `K` come in generations. Generation 1 starts
at the third DKG confirmation; each later one starts when a redistribution
completes. A generation records its three guardians, its `K_1, K_2, K_3`,
when it started and ended, the redistribution that made it and its dealers
(`generation_info`). `group_key()` reports the `K_i` of the current
generation and the same `K`. A warrant records the generation it was opened
in: its votes, deliveries, `challenge_item`, publication and violations
belong to that generation and are checked against its `K_i`.

**The redistribution.** With `k` the secret, `k_j` guardian `j`'s share
of the current generation `g`, `K_j = k_j·H`:

```
propose_reshare      a current guardian names three cards (the same three: a refresh)
vote_reshare         a second current guardian approves the cards it names   Voting -> Dealing
                     cards_hash = SHA-256("WARRANT_RESHARE_CARDS_V1" || be32(id) || be32(3) || 3 x (strkey || x25519))
post_reshare_dealing dealer j samples c_j, s_j(x) = k_j + c_j·x,
                     posts b0_j = k_j·H, b1_j = c_j·H and seals s_j(i) to new guardian i
                     info = "WARRANT_RESHARE_V1" || instance || be32(id) || be32(g + 1) || be32(j) || be32(i)
confirm_reshare      new guardian i opens s_j(i) for j in D, checks s_j(i)·H == b0_j + i·b1_j,
                     keeps k'_i = sum over j in D of lambda_j·s_j(i) mod q, confirms naming D
                     with a proof of possession of k'_i
first confirmation   fixes D; B1 = sum lambda_j·b1_j, K'_i = K + i·B1 for i = 1, 2, 3
each confirmation    the contract checks the proof against K'_i
third confirmation   generation g + 1 starts with K'_1, K'_2, K'_3
reshare_timeout      anyone, after one day (DKG_STEP_WINDOW) without progress: cancelled
```

The dealings (`b0_j`, `b1_j` and the boxes) are kept with the trail, so anyone
can recompute each generation's `K'_i` for as long as the trail lives.

`lambda_j` are the Lagrange coefficients at 0 over the dealer set `D`, two
or three of `{1, 2, 3}`: `(2, -1)` for `{1, 2}`, `(3/2, -1/2)` for
`{1, 3}`, `(3, -2)` for `{2, 3}`, `(3, -3, 1)` for `{1, 2, 3}`, all
modulo `q` (the contract multiplies by `(q + 1)/2` for the halves).

**Why `b0_j == K_j` pins the constant term.** The contract refuses a dealing
whose `b0` is not the dealer's `K_j` of the current generation
(`BadDealing`). So the polynomial dealer `j` deals has the constant term
`k_j`, its own share, and not a value of its choosing. The new share is then

```
k'_i = sum lambda_j·(k_j + c_j·i) = sum lambda_j·k_j + i·sum lambda_j·c_j = k + i·c
```

because the `k_j` lie on the old line through `k` and two or three of them
interpolate it. The new shares lie on a new line through the same `k`, with
a new slope `c` that no single dealer chooses alone. Without the check a
dealer could deal `k_j + delta` and move the key by `lambda_j·delta`. The
contract also checks `sum lambda_j·b0_j == K` (`KeyMismatch`); it always
holds once every `b0_j` is a `K_j` (the `K_j` lie on a line), so it is a
sanity check, not a security one. It refuses `B1` at infinity, which would
make every new share `k` itself, and a `K'_i` at infinity.

**The Lagrange step on chain.** The contract computes `B1` and every
`K'_i = K + i·B1` itself from the public `b1_j`; no guardian reports a
verification key. A new guardian that checked its subshares against
`b0_j + i·b1_j` holds a `k'_i` with `k'_i·H = K'_i`, because the same
linear combination of the checked points gives `K + i·B1`.

**The proof of possession of the new share.** A confirmation is not only a
statement. Each new guardian `i` sends a Schnorr proof of knowledge of
`k'_i` (the proof of section 2, domain `WARRANT_RESHARE_POK_V1`), over

```
ctx = instance || be32(redistribution id) || be32(g + 1) || be32(i) || strkey(new guardian)
```

and the contract checks it against the `K'_i` it computed at the first
confirmation (`BadProof`). Without it, two new guardians with wrong software
(another `D`, a wrong `lambda`, a subshare of another dealer) or bad intent
could confirm without holding shares of the new line; the old guardians'
commands would then erase their old shares when the generation advances, and
nothing would open again under `K`, which in `Bound` mode stays bound to the
auditor id. With the proof, the next generation starts only once all three
new guardians showed that they hold a share of it, and the old shares are
erased only then. Measured in the wasm
(`redistribution_fits_the_transaction_limit_in_wasm`): the first
confirmation costs 130M instructions with `D = {1, 2}`, 129M with `{2, 3}`,
132M with `{1, 2, 3}` and 194M with `{1, 3}` (the scalar multiplication by
`(q + 1)/2`); the second and the third 124M to 130M each (the proof); a
proposal 1.6M, an approval 1.4M (1.5M when a warrant holds it and the
contract records `held`), a dealing 1.6M, a cancellation 1.2M, all below
the 400M limit. A warrant approval costs 1.4M to 1.6M, a joining one
included (`joining_held_approvals_and_the_largest_bundle_fit_the_limits_in_wasm`).

**What the contract checks.** The proposer and the approver are current,
non-suspended guardians (the proposer's approval counts at the second vote
only if it is not suspended then; once dealing started, a later suspension
does not undo an approval); the three cards are valid and distinct, as for
the constructor (nothing ties a card's X25519 key to the owner of its
address: a proposal can name a guardian's address with another key, and
whoever holds that key opens the subshares sealed to it; the guardian
command refuses such a card, below); no approved warrant still waits for a delivery before its
expiry from an approver not suspended: `WarrantsPending` at the proposal; at
the second approval the vote is not counted and the proposal records `held`
(below); two deliveries serve a warrant,
whoever made them. The contract reads for this only
the warrants two guardians approved: a persistent list written when a warrant
reaches two approvals and emptied by its deliveries, where an expired entry
never counts. An undecided warrant does not block and is not read: any
account can register as an authority and open warrants, so counting them, or
keeping a list of them in the contract's instance, would let anyone block
every redistribution and, past about 2,000 warrants, every new warrant.

A proposal with one approval holds nothing. Once a second guardian approved,
`open_warrant`, `approve` and `reject` are refused (`ReshareActive`) until the
redistribution completes or is cancelled, so that no warrant vote crosses the
change and no approval leaves a delivery the old set could no longer make.
Extension requests, extension votes and endorsements are never held: a
judge's extension order stays effective during a redistribution; their votes
carry the generation, and votes of an earlier generation are dropped. A
proposal cancelled with one approval keeps its proposer from proposing again
for `RESHARE_COOLDOWN` (7 days; `ReshareCooldown`), so one guardian cannot
keep a proposal open to stop the other two from proposing. Not when another
guardian's approval was held by an approved warrant with a delivery due: such
an approval is not counted (`vote_reshare` returns `false`), but the proposal
records it (`held`, event `reshare_held`; tested, not run on testnet), so a guardian that approves a
warrant after the proposal and never delivers does not put an honest
proposer in cooldown. The exemption rests on that record, never on whether a
warrant holds at the cancellation: the caller of `reshare_timeout` chooses
that moment, so judging it there gave the cooldown back to an honest
proposer whose held warrant expired or was delivered first, and spared a
malicious proposer that approved a warrant itself and cancelled its own lone
proposal while its delivery was due (verification of Dec 20, N2). Every vote is an event: `reshare_vote`, also one that
does not reach two counted approvals because the proposer was suspended since, or `reshare_held` for an approval a warrant held. Each dealer deals once,
with valid points, `b0 == K_j` and one box of at most 256 bytes for each new
guardian; only the three new guardians confirm, each once, over a set of at
least two dealers that dealt, every confirmation names the set the first one
fixed (`BadDealerSet`) and proves possession of its share. At completion:

- the guardians who left get `departed_at`;
- a warrant still undecided can no longer be decided (`approve` and `reject`
  refuse it with `EarlierGeneration`): its scope is sealed to the old set,
  and an approval stored under index 3 must not count for the new guardian 3.
  The authority opens it again for the new set;
- `deliver` refuses a warrant of an earlier generation (`EarlierGeneration`),
  since the guardian now at that index holds a share of another generation;
- endorsements of authorities still pending and extension votes of the old
  set no longer count (each carries its generation). An extension of a warrant
  of an earlier generation needs two current guardians, and its order text is
  sealed to the old set: in practice the guardians who stayed. An applied
  extension records the generation of its approvers' indices;
- a suspension is kept by address: a suspended guardian that stays, or that
  leaves and is later named again, is suspended in the new set (a
  redistribution is not a way to lift a suspension). A violation published
  after its guardian left marks the address the same way, with a
  `guardian_suspended` event (index 0, the address);
- a guardian that left keeps the trail duties of its generations: its command
  still reveals the scope and publishes the deliveries of those warrants at
  their notice date, and says there is nothing more to do only when no such
  trail is left.

**What the guardian command deals to (audit of Dec 18).** The command reads
the redistribution through an RPC it does not authenticate, so it never deals
on what the RPC says alone. Approving, or agreeing to deal
(`npm run guardian -- reshare <id>` in the dealing phase), first records on
that computer the cards the person saw (`consent-reshare<id>.json`), and
proposing records them right after the proposal is sent; the
command deals only in a redistribution with such a record whose cards on
chain are exactly those (address and key, in order), and stops with an error
when they differ. A guardian that did not approve does not deal unless it
agrees that way; in the flows of [KEY_LIFECYCLE.md](KEY_LIFECYCLE.md) the
two approvers are the dealers. The approval screen shows who proposed and who
approved, who stays and who leaves, and each new card with its address and
X25519 key, whether the instance file names it, and, in red, a card that
carries another key for an address that has one now; such a card is refused
for proposing, approving and dealing unless the person passes
`--allow-key-change` after the guardian of that address confirmed the new
key by another channel (a "refresh" with one key swapped would otherwise
give the proposer two points of each honest dealer's line, after one honest
approval). What stays with the person: a lying RPC can show a proposal that
is not on chain, and the screen is what the person checks it against.

The first new guardian to confirm fixes `D`, and every other one must then
check out against all of `D`. The command builds `D` from the dealers that
stay in the new set when two of them check out for it, and takes a dealer
that leaves only when no staying guardian is left to deal: one that has not
dealt is awaited for the whole window, however late (each step opens a new
one), and only a staying guardian that knows it has no share leaves itself
out, so that its own confirmation fixes `D` with the dealer that leaves. A
guardian being removed that deals good subshares to two new guardians and a
bad one to the third therefore gets into `D` through an honest first
confirmation only when a staying guardian has no share. An earlier version
took the leaving dealer after half the window, 12 hours, without the staying
ones; the verification of Dec 20 (N2) showed that this let the guardian being
removed in whenever a staying guardian was late, or had not approved because
the one being removed cast the second approval first. In that last case the
staying guardian that did not approve is needed: `npm run guardian -- next`
tells it that the new guardians wait for its dealing, and
`npm run guardian` asks it to agree and deal (as `reshare <id>` does).

**Limits.**

- **An old share kept by a departed guardian opens everything under `K`,
  past and future.** `K` does not change, so a departed guardian that kept
  its share and any other old share of the same generation that was not
  erased (a second departed guardian, or a current one that kept its old
  share) still give `k`, for the transfers made before and after the
  redistribution, for good. The guardian command erases the old share when
  the generation advances, and a departed guardian's own command erases its
  share on its next run with the instance file that confirms the departure
  (the network's word alone erases nothing: verification of Dec 20, R3 and
  R3b; the file is one `update-guardians` wrote during or after the
  redistribution, which keeps `previousGuardians` until the file of the next
  redistribution replaces them);
  that is erasure by software, which nobody can check (CHURP requires the
  same: "members of the old committee C delete their old full shares"), and
  a best effort even on an
  honest computer: overwriting a file does not reach the copies an SSD, a
  snapshot, a backup or a synced folder may keep. Those copies stay sealed by
  the guardian's keystore, which is what protects them
  ([KEY_LIFECYCLE.md](KEY_LIFECYCLE.md), "What erasing means"). With two dealers, the third
  old guardian's share is not even used: if it is leaving and never runs its
  command, it is never erased, and the safety of `K` rests on the two who
  stay erasing theirs. An old share and a new share do not combine: they lie
  on different lines.
- **From generation 2 on, a share is not erasable while its guardian keeps
  its X25519 key.** Each dealer seals `s_j(i)` to the X25519 key on new
  guardian `i`'s card, its own included, and the boxes stay on chain with the
  trail (event `reshare_dealing` and the `ReshareDealing` entry). A share of
  generation 2 or later is `k'_i = sum lambda_j·s_j(i)` over those boxes, so
  whoever holds guardian `i`'s `identity.json` (the X25519 secret), or any
  backup of it, recomputes its share of every generation it held with that
  key, whether `share.json` was erased or not; the same holds for the
  subshares of a cancelled redistribution. The X25519 key is permanent
  (`init` reuses the identity) and a refresh with the same cards keeps it, so
  such a refresh gives no proactive security against a stolen
  `identity.json`: two `identity.json` files of guardians that held shares of
  a common generation from 2 on, taken at any two times, give `k`. A guardian
  that left keeps its `identity.json` (it publishes its trails with it), and
  with it its old shares. Generation 1 is not affected: a DKG share includes
  the guardian's own term `f_i(i)`, which is never sealed. This version's
  answer is a refresh to new identities (new addresses and keys), each old
  folder destroyed once its command has nothing more to do
  ([KEY_LIFECYCLE.md](KEY_LIFECYCLE.md), "Refresh the shares"). The fix is a
  key per redistribution: each new guardian publishes on chain, signed by its
  address, an X25519 key for that redistribution only, dealers seal to it,
  and its command erases the secret at adoption or cancellation; that is a
  new call and a new step in the contract, not in this version.
- **Any two current guardians can replace the third**, without its consent or
  the issuer's. Before, the set was fixed for the life of the instance by
  whoever deployed it. The proposal and the approvals are public events
  (`reshare_proposed`, `reshare_vote`, `reshare_approved`), but dealing starts at once: this
  version has no public delay between the approval and the dealings in which
  the guardian being removed, or the issuer, could react off chain.
- **An approved redistribution holds new warrants and warrant votes for up to
  six days and one second, if someone cancels it on time.** From the second
  approval to completion or cancellation, no warrant opens and nobody votes on
  one. Five more steps can each open a new window of `DKG_STEP_WINDOW`
  (86,400 s): up to three dealings and the first two confirmations (the third
  completes it). With each step 86,400 s after the one before,
  `reshare_timeout` is accepted 86,401 s after the last, so the hold is at most
  6 × 86,400 + 1 = 518,401 s, provided someone calls `reshare_timeout` as soon
  as a window closes: a step that comes later, before anyone has cancelled, is
  still accepted and opens a new window (the guardian command cancels whenever
  it runs past a closed window). In practice it is minutes. Extensions are not
  held.
- **A cancelled redistribution revokes nothing.** Two new guardians that
  received good subshares from two dealers hold shares on a new line through
  the same `k`, and the two together give `k`, cancelled or not. The guardian
  command erases every new share it sees cancelled (and a guardian it would
  have added is told so), which only narrows this on honest computers.
- **A bad subshare stalls but cannot corrupt.** `K'_i` comes from public
  points the contract checked, so a dealer cannot make the new guardians hold
  shares of another key. A box that does not open, or a subshare that does not
  match `b0_j + i·b1_j`, keeps that new guardian from confirming over a set
  with that dealer; when the dealer set is already fixed, the redistribution
  stands still and `reshare_timeout` cancels it after a day; the old
  generation keeps working throughout.
- **The first confirmation fixes `D`, so a dealer that stays can stall each
  attempt.** A dealer that sends a good subshare to the first new guardian to
  confirm and a bad one to another gets into `D` and keeps that other one
  from confirming until the timeout; no accomplice is needed, an honest first
  confirmer does it (audit of Dec 18, P3). The guardian command builds `D`
  from the dealers that stay (above), so a guardian being removed cannot do
  it while both guardians that stay hold their shares and deal within the
  window, and the first new guardian to confirm runs this command. It still
  can when a guardian that stays lost its share (`k` is then in the two other
  shares, the leaving one's among them, and nothing completes without it),
  or when a client without this rule confirms first. A staying guardian that
  does not deal within the window gets the redistribution cancelled, without
  the leaving dealer. A malicious guardian that stays, as in a refresh or the
  replacement of another guardian, still can stall each attempt. This is denial of service only; the proof of
  possession needs a fixed `D`. The contract was not changed: letting a new
  guardian object to a dealer and fix `D` again would not help when the
  malicious guardian stays, since in a refresh it is also a new guardian and
  could object to the honest dealers.
- **All three new guardians must confirm.** One new guardian that stays
  offline vetoes the redistribution until the timeout; there is no completion
  with two, as there is in the DKG.
- **No complaint round in this version.** A subshare is sealed, so the
  contract cannot tell an honest complaint from a false one, and nobody is
  blamed for a stalled redistribution. Revealing the disputed subshare in
  clear, as `answer_complaint` does in the DKG (section 3), would not do:
  `s_j(i)` and the subshare `s_j(i')` any other new guardian `i'` received
  are two points of dealer `j`'s line, so the reveal would give `i'` the
  dealer's old share `k_j`, and a new guardian that is also an old one `k`.
  A complaint round needs a proof about the sealed box that does not open it.
- **No proof of knowledge of `c_j`.** `b1_j` changes only the slope: a
  dealer that posts a `b1` whose logarithm it does not know cannot open
  subshares that match it, so it only stalls the redistribution.
- **With two guardians suspended, nothing can be redistributed.** Proposing,
  approving and dealing need guardians not suspended, so two suspensions (two
  violations, or one honest guardian blamed and one guilty) leave the instance
  without a way to change its set, even with the third guardian honest.
- **An approver that does not deliver, or delivers a bundle that opens
  nothing, no longer holds a warrant.** Two approvals fix who must deliver
  only until someone else steps in: a guardian that has not voted may join an
  approved warrant until its expiry, also after two deliveries (tested, not
  run on testnet), and two deliveries serve it, so the guardian that votes first and never delivers, or
  delivers junk, neither vetoes the opening nor holds the redistribution that
  would remove it (audit of Dec 18, C2; verification of Dec 20, N1). It still
  delays the opening until the third guardian joins and delivers (only the
  authority can tell that a partial is useless, and the guardians learn it
  from the authority), and a junk bundle is never published, so it is never
  recorded as a violation and the warrant stays `Revealed`, never
  `Published`: `npm run verify` reports it as not published, and
  `warrant_late` lists it only if nobody revealed the scope by
  `notice_at + grace`. If the third guardian refused the warrant, the warrant
  waits for its approver or its `expires_at`, as before. The order matters:
  the third guardian cannot join while a redistribution is in its dealing
  phase (`ReshareActive`), nor after it, in a later generation
  (`EarlierGeneration`). So two guardians that approve removing the one who
  delivered junk before the third joins that warrant lose it, and the
  authority must open it again in the new generation, with new approvals and
  dates; it is a delay, and nothing opens. Serve the warrants the authority
  reported first, then vote to remove the guardian it reported (verification
  of Dec 20, round 2).
- **What the old guardians knew stays known.** A guardian that left saw every
  warrant of its generations; a redistribution changes who can act from now
  on, not the past.
