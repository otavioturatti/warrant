## Preamble

```
SEP: To Be Assigned
Title: Quorum-Held Auditor Keys for Confidential Tokens
Author: @otavioturatti
Status: Draft
Created: 2026-12-16
Updated: 2026-12-20
Version: 0.0.5
Discussion: TBA
```

## Simple Summary

OpenZeppelin's Confidential Tokens on Stellar encrypt every transfer to an
auditor key, and whoever holds that one key can read every transfer made under
it, past and future. This proposal holds the auditor key in a quorum of three
guardians instead, so that the protocol never needs the whole key anywhere.
Any two guardians can open one named transfer for an authority that presents a
warrant, and the ledger keeps the trail: who asked, who approved, what each
guardian committed to deliver and, after a notice date, which transfers were
opened.

## Dependencies

- **OpenZeppelin Confidential Tokens** (`stellar-contracts` v0.8.0): the
  auditor ciphertexts of each operation and the auditor key registry, as
  specified in
  [packages/confidential/docs](https://github.com/OpenZeppelin/stellar-contracts/blob/a3725b841f2209cb686e7597258b71e852c928f1/packages/confidential/docs/README.md)
  (read at commit `a3725b8`, Dec 14, 2026), in particular
  [protocol/auditing.md](https://github.com/OpenZeppelin/stellar-contracts/blob/a3725b841f2209cb686e7597258b71e852c928f1/packages/confidential/docs/protocol/auditing.md)
  and
  [protocol/primitives.md](https://github.com/OpenZeppelin/stellar-contracts/blob/a3725b841f2209cb686e7597258b71e852c928f1/packages/confidential/docs/protocol/primitives.md).
  This SEP changes neither the token, nor its verifier, nor the registry.
- **[CAP-0080](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0080.md)**
  (host functions for efficient ZK BN254 use cases): the BN254 scalar-field
  arithmetic on which a quorum contract implements Grumpkin.
- **[SEP-0048](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0048.md)**
  (Contract Interface Specification): the contract interface below is given
  as Soroban contract types, which a conforming contract publishes in its
  Wasm.
- **Optional, `Bound` mode only:** an auditor registry that binds an
  `auditor_id` to one auditor address and accepts its key only with a proof of
  possession, as requested in
  [OpenZeppelin stellar-contracts issue #983](https://github.com/OpenZeppelin/stellar-contracts/issues/983)
  (open on Dec 16, 2026). The patches that the reference implementation uses
  for it are not an OpenZeppelin release.

## Motivation

The OpenZeppelin Confidential Token hides amounts and balances from everyone
except the account holders and an auditor. Each account binds one `auditor_id`
of a shared registry at registration, and every transfer carries ciphertexts
that the auditor key of that id opens. The sources say what this costs:

- OpenZeppelin's own selective-disclosure specification
  ([selective-disclosure/README.md](https://github.com/OpenZeppelin/stellar-contracts/blob/a3725b841f2209cb686e7597258b71e852c928f1/packages/confidential/docs/selective-disclosure/README.md),
  "Granularity"): "The auditor key cannot decrypt one transfer without being
  able to decrypt all of them. There is no cryptographic enforcement that the
  auditor disclose only what was asked for."
- OpenZeppelin's system model
  ([protocol/system-model.md](https://github.com/OpenZeppelin/stellar-contracts/blob/a3725b841f2209cb686e7597258b71e852c928f1/packages/confidential/docs/protocol/system-model.md)):
  "The auditor is trusted to protect its decryption key and exercise access
  only upon legitimate regulatory request."
- OpenZeppelin's permissioned profile for regulated assets
  ([compliance.md](https://github.com/OpenZeppelin/stellar-contracts/blob/a3725b841f2209cb686e7597258b71e852c928f1/packages/confidential/docs/compliance.md),
  "Permissioned Profile"): the issuer's compliance service "holds the
  designated auditor key and therefore decrypts every operation".
- Remura's confidential USDC pilot, a public mainnet deployment of these
  contracts
  ([README at commit a86d10a](https://github.com/Remi-FZC-LLC/stellar-confidential-token/blob/a86d10a46f080b6d60848331e017f9e3a923e851/README.md)):
  "Whoever holds its secret (Remura) can decrypt transfer amounts and the
  sender's resulting balance, for all past and future transfers made under
  that key."
- SDF's developer meeting of Aug 6, 2026
  ([notes](https://developers.stellar.org/meetings/2026/08/06); the notes are
  the author's narration, not verbatim quotes) summarize SDF's product view
  that the auditor key "should sit unused inside an MPC or TEE custody setup"
  and "only answer scoped requests when a regulator compels one", and list
  "scoped audit requests, monitoring, and selective-disclosure tooling" as
  "wide-open design space".

No existing Stellar standard covers the custody of a decryption key on
Grumpkin. A search of the `stellar/stellar-protocol` issues and pull requests
on Dec 16, 2026 for "confidential", "viewing key", "auditor" and "threshold
decryption" found no SEP, CAP or proposal about confidential tokens or their
auditor keys. [SEP-0030](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0030.md)
spreads the recovery of a Stellar account across several servers, and
[SEP-0052](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0052.md)
splits a mnemonic with Shamir's scheme; both protect a signing key that
someone eventually reassembles or uses whole. OpenZeppelin's selective
disclosure (D-auditor) lets the auditor prove one fact, but the auditor still
holds the whole key. A TEE or an MPC custody service can keep the key away
from the issuer's staff, but nothing on the ledger then constrains which
events it opens, and nothing records it.

This SEP proposes a standard way to hold an OpenZeppelin auditor key in a
quorum, so that:

1. the protocol never needs the whole key: each guardian holds a share, and
   two of three shares are needed for any opening;
2. one opening covers one named event, and its output is exactly what the
   OpenZeppelin auditor computes with the whole key;
3. every warrant, vote, delivery commitment and extension is on the same
   ledger as the token, and a guardian that uses its official delivery to hand
   over something the warrant does not name is recorded on chain;
4. an issuer adopts it on a live deployment without changing the token; and
5. jurisdictions that forbid tipping off a customer keep the scope sealed
   until a notice date, or deploy without a public trail.

A common standard lets wallets, issuers, guardian operators and indexers
interoperate: a guardian can run any conforming guardian client against any
conforming quorum contract, and anyone can verify a trail with an
independent verifier.

## Abstract

A quorum contract on Soroban holds the auditor key `K` of one `auditor_id` of
an OpenZeppelin auditor registry. Three guardians generate `K` with a
Joint-Feldman distributed key generation on Grumpkin, using the ledger as the
broadcast channel; the contract checks each dealer's proof of knowledge,
resolves complaints, and computes `K` and each guardian's verification key
`K_i` from public data. It then writes `K` to the registry, either as the
registry's `manager` (`V080` mode, the unmodified v0.8.0 registry) or with a
threshold Schnorr proof of possession that two guardians produce in two rounds
(`Bound` mode, a registry with the fix for OpenZeppelin issue #983).

Because the OpenZeppelin auditor needs only `S = k*R_e` for an event with
ephemeral point `R_e`, and `S` is linear in `k`, two guardians can produce
partials `k_i*R_e` that combine by Lagrange interpolation into `S` without
anyone holding `k`. An authority registers a key with a proof of possession
and opens a warrant that commits to a sealed scope. Two guardians approve and
commit to encrypted deliveries, each with an 80-byte proof that anyone can
check. At the notice date the scope and the deliveries are published; items
outside the scope or computed on another event's point become on-chain
violations, and an approved warrant whose scope stays unrevealed past its
notice date shows as `LATE`.

## Specification

### Conventions

The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD",
"SHOULD NOT", "RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" in this
document are to be interpreted as described in BCP 14 (RFC 2119 and RFC 8174)
when, and only when, they appear in all capitals, as shown here.

Notation: `||` is byte concatenation; `be32(n)` is a 4-byte big-endian
unsigned integer; `strkey(a)` is the 56-character ASCII form of a Stellar
address (`G...` or `C...`); `x*P` is scalar multiplication of point `P`;
`SHA-256` is FIPS 180-4; `[a..b]` is a byte range. Domain strings are ASCII.
All times are ledger timestamps in Unix seconds; durations are seconds.

### Roles

- **Token:** an OpenZeppelin Confidential Token. It emits, for each
  `Transfer`, the ephemeral point `R_e` and the auditor ciphertexts.
- **Registry:** the OpenZeppelin auditor registry the token reads keys from.
- **Quorum contract:** the contract specified here, one instance per
  `auditor_id`.
- **Guardians:** three accounts, indexed 1, 2, 3 in constructor order. Each
  holds one share `k_i` and an X25519 key.
- **Authority:** an account that registers a Grumpkin key `A = a*H` and an
  X25519 key, opens warrants, asks for extensions and receives deliveries.
- **Registry manager or admin:** grants the quorum contract the `manager` role
  (`V080` mode) or binds the `auditor_id` to it (`Bound` mode).
- **Anyone:** reads the chain, checks the trail, and may call the functions
  that need no authorization.

### Conformance

This SEP defines four conformance classes. An implementation names the
classes it conforms to.

| Class | Requirements |
|---|---|
| Quorum contract | Cryptographic suite; Contract interface; Contract functions; Read functions; Warrant states and deadlines |
| Guardian client | Cryptographic suite; Key ceremony; Threshold proof of possession (`Bound` mode); Guardian review; Delivery; Publication |
| Authority client | Cryptographic suite; Authorities; Opening a warrant; Opening an event; Publication |
| Verifier | Cryptographic suite; Verifying a trail |

This version fixes `n = 3` guardians and threshold `t = 2`. A future version
MAY generalize to `t`-of-`n`; it will use new domain strings.

### Cryptographic suite

#### Group

All public keys, commitments and partials are points of Grumpkin, the curve
`y^2 = x^3 - 17` over the BN254 scalar field `F_r`. Its group of points has
prime order `q`, which equals the BN254 base-field prime.

```
r = 0x30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001
q = 0x30644e72e131a029b85045b68181585d97816a916871ca8d3c208c16d87cfd47
H.x = 0x054aa86a73cb8a34525e5bbed6e43ba1198e860f5f3950268f71df4591bde402
H.y = 0x209dcfbf2cfb57f9f6046f44d71ac6faf87254afc7407c04eb621a6287cac126
```

`H` is the generator that the OpenZeppelin SDK exports as `H` and on which
auditor keys are defined (`K = k*H`). Secret shares, polynomial coefficients,
Lagrange coefficients and proof responses live modulo `q`.

- A point is encoded in 64 bytes as `be(x) || be(y)`, each coordinate in 32
  bytes big-endian, which is OpenZeppelin's encoding. 64 zero bytes encode the
  identity.
- Every party MUST refuse, as an input point, the identity, an encoding with
  a coordinate not below `r`, and a point not on the curve. The contract
  refuses them with `InvalidPoint`.
- A scalar is encoded in 32 bytes big-endian. A proof response MUST be below
  `q`; a verifier MUST reject a proof whose response is not.
- Secret scalars and nonces MUST be uniform in `[1, q)` and come from a
  cryptographically secure random source. Reducing 64 random bytes modulo `q`
  and rejecting 0 is sufficient (bias below `2^-256`).

#### Fiat-Shamir challenge

Every proof of this SEP is a Sigma protocol made non-interactive with one
challenge function:

```
challenge(domain, ctx, P_1, ..., P_k) =
    the first 16 bytes, read as a big-endian integer, of
    SHA-256( be32(len(domain)) || domain || be32(len(ctx)) || ctx
             || enc(P_1) || ... || enc(P_k) )
```

`enc(P)` is the 64-byte encoding. Challenges are 128 bits; since
`c < 2^128 < q`, two distinct challenges differ modulo `q`. The transcript
covers the domain, the context and every point of the statement and of the
commitment.

| Domain | Context `ctx` | Points, in order | Used for |
|---|---|---|---|
| `WARRANT_DKG_POK_V1` | `dkg_ctx(e) \|\| be32(j)` | `H, A_j0, T` | proof of knowledge of a dealer's `a_j0` |
| `WARRANT_AUTHORITY_POP_V1` | `authority_ctx` | `H, A, T` | an authority's proof of possession of `a` |
| `WARRANT_RESHARE_POK_V1` | `reshare_ctx` | `H, K'_i, T` | a new guardian's proof of possession of its share `k'_i` |
| `WARRANT_DELIVERY_V1` | `delivery_ctx \|\| be32(i)` | `H, K_i, U, V, R_e, A, T1, T2, T3` | delivery proof |
| `WARRANT_DLEQ_V1` | `event_ctx \|\| be32(i)` | `H, K_i, R_e, D_i, a1, a2` | OPTIONAL DLEQ form of a partial |

#### Contexts

```
network_id      = SHA-256(network passphrase)                          32 bytes
instance        = network_id || strkey(quorum contract)                88 bytes
dkg_ctx(e)      = instance || be32(e)                                  e: DKG epoch
authority_ctx   = instance || strkey(authority)
reshare_ctx     = instance || be32(redistribution id) || be32(new generation) || be32(i) || strkey(new guardian)
delivery_ctx    = instance || be32(warrant id) || tx_hash (32) || be32(event_index) || R_e (64)
event_ctx       = SHA-256("warrant/event/v1|" || passphrase || "|" || strkey(token) || "|" || lowercase(event_id))
```

`network_id` is what `env.ledger().network_id()` returns on chain. An event is
named by `EventRef { tx_hash, event_index }`: `tx_hash` is the hash of the
transaction that emitted the token's `transfer` event, and `event_index` is
the position of that event in the transaction, the last component of the
event id `ledger-txhash-op-event` that the OpenZeppelin SDK uses. `event_ctx`
uses that id.

#### Proofs

**Schnorr proof** (`WARRANT_DKG_POK_V1`, `WARRANT_AUTHORITY_POP_V1`, `WARRANT_RESHARE_POK_V1`), for
`X = x*H`:

```
prove:  T = w*H,  c = challenge(domain, ctx, H, X, T),  z = w + c*x mod q
wire:   c (16 bytes) || z (32 bytes)                                  48 bytes
verify: z < q, X valid and not the identity, and
        c == challenge(domain, ctx, H, X, z*H - c*X)
```

**Delivery proof** (`WARRANT_DELIVERY_V1`). Guardian `i` with share `k_i`
(`K_i = k_i*H`) encrypts its partial `D_i = k_i*R_e` to the authority key `A`
(ElGamal on Grumpkin) and proves it:

```
U = t*H,  V = k_i*R_e + t*A                     the authority recovers D_i = V - a*U
T1 = w1*H,  T2 = w2*H,  T3 = w1*R_e + w2*A
c  = challenge(WARRANT_DELIVERY_V1, delivery_ctx || be32(i), H, K_i, U, V, R_e, A, T1, T2, T3)
z1 = w1 + c*k_i mod q,  z2 = w2 + c*t mod q
wire:   c (16) || z1 (32) || z2 (32)                                   80 bytes
verify: z1 < q, z2 < q, K_i, R_e, A, U, V valid and not the identity, and
        c == challenge(..., H, K_i, U, V, R_e, A, z1*H - c*K_i, z2*H - c*U, z1*R_e + z2*A - c*V)
```

The statement is: there exist `k_i` and `t` with `K_i = k_i*H`, `U = t*H` and
`V = k_i*R_e + t*A`. The proof shows that `(U, V)` is guardian `i`'s correct
partial for that event and that authority, without revealing `D_i`.

**DLEQ form** (`WARRANT_DLEQ_V1`, OPTIONAL). A Chaum-Pedersen proof that
`log_H(K_i) == log_{R_e}(D_i)` for a partial in the clear:

```
a1 = w*H,  a2 = w*R_e,  c = challenge(WARRANT_DLEQ_V1, event_ctx || be32(i), H, K_i, R_e, D_i, a1, a2)
z = w + c*k_i mod q;  wire: c (16) || z (32)
```

A guardian MUST NOT publish a partial in the clear: two clear partials of one
event let anyone open it. The DLEQ form exists for tests and audits.

**Threshold proof of possession** (`Bound` mode). The #983 registry accepts
`K` for `auditor_id` only with `KeyPossessionProof { c, s }`, where

```
c = SHA-256("openzeppelin/confidential-token/v1:auditor-key-possession"
            || strkey(registry) || be32(auditor_id) || enc(K) || enc(R))     32 bytes
the registry checks s < q and c == SHA-256(... || enc(s*H - c*K)), with c read as a 256-bit integer
```

Two guardians `a < b` produce it in two rounds with FROST as RFC 9591
specifies it, the quorum contract acting as the Coordinator:

```
round 1: signer i draws nonces d_i, e_i and posts D_i = d_i*H, E_i = e_i*H
         msg    = "openzeppelin/confidential-token/v1:auditor-key-possession"
                  || strkey(registry) || be32(auditor_id)
         list   = be256(a) || enc(D_a) || enc(E_a) || be256(b) || enc(D_b) || enc(E_b)   RFC 9591, 4.3
         rho_i  = H1(enc(K) || H4(msg) || H5(list) || be256(i))                         RFC 9591, 4.4
         R = (D_a + rho_a*E_a) + (D_b + rho_b*E_b)                                       RFC 9591, 4.5
round 2: lambda_i = j / (j - i) mod q, where j is the other signer
         s_i = d_i + rho_i*e_i + lambda_i*c*k_i mod q                       32 bytes   RFC 9591, 5.2
         partial check: s_i*H == D_i + rho_i*E_i + c*lambda_i*K_i                      RFC 9591, 5.4
         s = s_a + s_b mod q;  aggregate check: s*H - c*K == R                         RFC 9591, 5.3
```

`be256(i)` is the identifier as a 32-byte big-endian scalar. The hash
functions are those of FROST(secp256k1, SHA-256) (RFC 9591, section 6.5) with
the context string `WARRANT-FROST-grumpkin-SHA256-v1`:

```
H1(m) = hash_to_field(m, 1) of RFC 9380, section 5.2: expand_message_xmd with SHA-256,
        DST = contextString || "rho", L = 48 bytes, the 48 bytes read big-endian and reduced mod q
H4(m) = SHA-256(contextString || "msg" || m)
H5(m) = SHA-256(contextString || "com" || m)
```

Each `rho_i` is a full-size scalar below `q`. The challenge `c` is the
registry's, above, in place of RFC 9591's `H2`. A signer SHOULD draw `d_i`
and `e_i` with `nonce_generate` of RFC 9591, section 4.1, which hashes 32
fresh random bytes with its share, `H3(random || be256(k_i))`, where `H3` is
`H1` above with `DST = contextString || "nonce"`; the reference
implementation does. The Warrant builds deployed
before this version of the draft derived 128-bit binding factors instead, as
`challenge(WARRANT_POP_BINDING_V1, ctx_i, K, D_a, E_a, D_b, E_b)` with
`ctx_i = instance || be32(epoch) || be32(session) || strkey(registry) ||
be32(auditor_id) || be32(i) || be32(a) || be32(b)`; a guardian of one of those
instances MUST sign with that rule, which its contract checks.

#### Commitments

```
scope_hash  = SHA-256( "WARRANT_SCOPE_V1" || salt (32) || be32(n)
                       || n x ( tx_hash (32) || be32(event_index) || R_e (64) ) )
bundle_hash = SHA-256( "WARRANT_BUNDLE_V1" || be32(warrant id) || be32(guardian index) || be32(n)
                       || n x ( tx_hash || be32(event_index) || R_e || U (64) || V (64) || proof (80) ) )
```

`n` is the number of real items: at most `MAX_ITEMS` in a scope, and one per
scope event in an honest bundle; a published bundle may hold up to
`MAX_BUNDLE_ITEMS` (what an envelope carries), so that a larger one is still
checked item by item. These are explicit byte
strings, not XDR. The contract exposes both as read functions so that a client
can check its own encoding.

```
order_commitment = SHA-256( "WARRANT_ORDER_TEXT_V1" || salt (32) || utf8(text) )
```

`legal_basis_hash` (`open_warrant`) and `order_hash` (`request_extension`)
are order commitments: the text of the court order (at most 4096 bytes of
UTF-8) under a fresh 32-byte salt. The contract stores them as opaque 32
bytes and never sees a text. A plain hash of a formulaic order could be
checked against guesses; the salt makes the commitment hiding until the
authority publishes text and salt.

#### Sealed boxes and envelopes

The contract stores sealed data as opaque bytes; guardians and authorities
MUST use this format so that any conforming client opens what another sealed.

```
box      = eph_pub (32) || nonce (12) || ChaCha20-Poly1305(key, nonce, plaintext, aad = info) || tag (16)
           key = HKDF-SHA256(ikm = X25519(eph_secret, recipient_pub),
                             salt = eph_pub || recipient_pub, info = info, length = 32)
envelope = u8(1) || u8(count) || count x box(data_key) || nonce (12) || ChaCha20-Poly1305(data_key, nonce, payload, aad = info) || tag (16)
```

Each box uses a fresh ephemeral X25519 key and a fresh random nonce; each
envelope uses a fresh 32-byte data key, sealed in one box (92 bytes) per
recipient, in slot order.

| Sealed item | `info` | Recipients, in slot order | Plaintext or payload |
|---|---|---|---|
| DKG share from dealer `j` to guardian `i` | `"WARRANT_DKG_SHARE_V1" \|\| dkg_ctx(e) \|\| be32(j) \|\| be32(i)` | guardian `i` (one box) | `f_j(i)`, 32 bytes big-endian |
| Scope envelope (`open_warrant`) | `"WARRANT_SCOPE_ENVELOPE_V2" \|\| instance \|\| strkey(authority) \|\| legal_basis_hash \|\| scope_hash` | guardians 1, 2, 3, then the authority | scope payload |
| Bundle envelope (`deliver`) | `"WARRANT_BUNDLE_ENVELOPE_V1" \|\| instance \|\| be32(warrant id) \|\| be32(guardian index)` | the authority, then guardians 1, 2, 3 | bundle payload |
| Court order text (off chain), to recipient `r` | `"WARRANT_ORDER_TEXT_BOX_V1" \|\| instance \|\| strkey(authority) \|\| order_commitment \|\| be32(r)` | guardian `r` (1, 2, 3), or the authority's own copy (`r` = 0); one box each | order payload |
| Subshare from dealer `j` to new guardian `i` (`post_reshare_dealing`) | `"WARRANT_RESHARE_V1" \|\| instance \|\| be32(redistribution id) \|\| be32(new generation) \|\| be32(j) \|\| be32(i)` | new guardian `i` (one box) | `s_j(i)`, 32 bytes big-endian |

```
scope payload  = be32(n) || 8 x 100-byte slots || salt (32)           836 bytes
                 slot = tx_hash (32) || be32(event_index) || R_e (64), zeros when empty
bundle payload = be32(n) || 8 x 308-byte slots                        2468 bytes
                 slot = tx_hash || be32(event_index) || R_e || U || V || proof, zeros when empty
order payload  = salt (32) || be32(len) || utf8(text) || zeros to a multiple of 256 bytes
```

Payloads are padded to `MAX_ITEMS` slots so that an envelope's size does not
reveal how many events a warrant covers. ChaCha20-Poly1305 is not
key-committing: a reader MUST compare what it opened with the on-chain
commitment (`scope_hash`, `bundle_hash`, `order_commitment`, the dealer's
Feldman commitments for a share, or `b0 + i*b1` for a subshare) before acting on it. Order boxes stay off
chain (the reference implementation files them in its public instance file);
the order payload is padded so that a box shows only the 256-byte bucket of
its text.

### Contract interface

The types, functions, events and errors below are normative. They use the
standard Soroban encodings: a struct is an `ScMap` with symbol keys sorted by
name; an enum without data is `ScVec([ScSymbol(name)])`; `Option<T>` is
`ScVoid` or the value; `BytesN<k>` and `Bytes` are `ScBytes`. An error is
`ScError::Contract(code)`. Argument names are informative: Soroban
invocations are positional. The contract has no admin and no upgrade entry
point; everything is fixed for the life of an instance.

#### Constants

```rust
pub const GUARDIANS: u32 = 3;
pub const THRESHOLD: u32 = 2;
pub const MAX_ITEMS: u32 = 8;
pub const MAX_ENVELOPE: u32 = 16_384;
pub const MAX_BUNDLE_ITEMS: u32 = 53;
pub const MAX_SHARE_CIPHERTEXT: u32 = 256;
pub const INSTANCE_TTL: u32 = 518_400;
pub const INSTANCE_TTL_THRESHOLD: u32 = 259_200;
pub const DEFAULT_TRAIL_TTL: u32 = u32::MAX;
pub const DEFAULT_WORKING_TTL: u32 = 518_400;
pub const MIN_WORKING_TTL: u32 = 17_280;
pub const DKG_ANSWER_WINDOW: u64 = 86_400;
pub const POP_SESSION_TIMEOUT: u64 = 3_600;
pub const DKG_STEP_WINDOW: u64 = 86_400;
pub const RESHARE_COOLDOWN: u64 = 7 * 86_400;
```

`GUARDIANS`, `THRESHOLD`, `MAX_ITEMS`, `MAX_ENVELOPE`, `MAX_BUNDLE_ITEMS`, `MAX_SHARE_CIPHERTEXT`,
`MIN_WORKING_TTL`, `DKG_ANSWER_WINDOW`, `POP_SESSION_TIMEOUT`,
`DKG_STEP_WINDOW` and `RESHARE_COOLDOWN` are REQUIRED values. The other TTL constants are the
reference implementation's storage policy, which a conforming contract SHOULD
follow:

- **trail** entries (`TtlConfig.trail`, default the network maximum): the DKG
  record, the group key and its proof of possession, the generations of
  shares, the redistributions and their dealings, authorities, warrants,
  revealed scopes, published deliveries, violations and applied extensions;
- **working** entries (`TtlConfig.working`, default 518,400 ledgers, at least
  `MIN_WORKING_TTL`): DKG dealings with their sealed shares, the list of
  approved warrants with deliveries due, the scope envelope,
  delivery envelopes before publication, extension requests and pending votes,
  proof-of-possession sessions and the nonce points they used. Every read or
  write that uses a working entry renews it.

An entry that expires is archived by the network, not deleted, and anyone can
restore it.

#### Types

```rust
#[contracttype]
pub struct GuardianCard { pub address: Address, pub x25519: BytesN<32> }

#[contracttype]
pub struct Guardian { pub address: Address, pub x25519: BytesN<32>, pub suspended: bool, pub suspended_in: Option<u32> }

#[contracttype]
pub struct Profile {
    pub name: Symbol,
    pub min_notice: u64,
    pub max_notice: u64,
    pub max_extension: u64,
    pub grace: u64,
    pub public_trail: bool,
}

#[contracttype]
pub enum RegistryMode { V080, Bound }

#[contracttype]
pub struct TtlConfig { pub trail: u32, pub working: u32 }

#[contracttype]
pub struct InstanceOptions { pub mode: RegistryMode, pub ttl: TtlConfig }

#[contracttype]
pub struct Config { pub registry: Address, pub auditor_id: u32, pub profile: Profile, pub mode: RegistryMode, pub ttl: TtlConfig }

#[contracttype]
pub enum DkgPhase { Collecting, Confirmed, Failed }

#[contracttype]
pub struct EncryptedShare { pub to: u32, pub ciphertext: Bytes }

#[contracttype]
pub struct Dealing { pub a0: BytesN<64>, pub a1: BytesN<64>, pub pok: BytesN<48>, pub shares: Vec<EncryptedShare> }

#[contracttype]
pub enum ComplaintOutcome { Open, DealerFault, ShareRevealed }

#[contracttype]
pub struct Complaint { pub by: u32, pub against: u32, pub filed_at: u64, pub outcome: ComplaintOutcome, pub share: Option<BytesN<32>> }

#[contracttype]
pub struct DkgStatus {
    pub epoch: u32,
    pub phase: DkgPhase,
    pub posted: Vec<u32>,
    pub shared: Vec<u32>,
    pub confirmed: Vec<u32>,
    pub complaints: Vec<Complaint>,
    pub disqualified: Vec<u32>,
    pub updated_at: u64,
}

#[contracttype]
pub struct GroupKey { pub epoch: u32, pub key: BytesN<64>, pub verification: Vec<BytesN<64>>, pub in_registry: bool, pub rotated: bool }

#[contracttype]
pub enum AuthorityState { Pending, Active }

#[contracttype]
pub struct Authority { pub key: BytesN<64>, pub x25519: BytesN<32>, pub label_hash: BytesN<32>, pub state: AuthorityState, pub approvals: Vec<u32>, pub generation: u32 }

#[contracttype]
pub struct EventRef { pub tx_hash: BytesN<32>, pub event_index: u32 }

#[contracttype]
pub struct ScopeItem { pub event: EventRef, pub r_e: BytesN<64> }

#[contracttype]
pub struct DeliveryItem { pub event: EventRef, pub r_e: BytesN<64>, pub u: BytesN<64>, pub v: BytesN<64>, pub proof: BytesN<80> }

#[contracttype]
pub enum Decision { Pending, Approved, Rejected }

#[contracttype]
pub struct Warrant {
    pub authority: Address,
    pub epoch: u32,
    pub generation: u32,
    pub scope_hash: BytesN<32>,
    pub legal_basis_hash: BytesN<32>,
    pub opened_at: u64,
    pub expires_at: u64,
    pub original_notice_at: u64,
    pub notice_at: u64,
    pub approvals: Vec<u32>,
    pub rejections: Vec<u32>,
    pub decision: Decision,
    pub delivered: Vec<u32>,
    pub published: Vec<u32>,
    pub revealed_at: Option<u64>,
    pub late_flagged_at: Option<u64>,
}

#[contracttype]
pub struct Delivery { pub bundle_hash: BytesN<32>, pub envelope: Bytes, pub delivered_at: u64 }

#[contracttype]
pub struct RevealedScope { pub items: Vec<ScopeItem>, pub salt: BytesN<32>, pub revealed_at: u64 }

#[contracttype]
pub enum ViolationKind { OutOfScope, WrongPoint, BadProof }

#[contracttype]
pub struct Violation { pub guardian: u32, pub kind: ViolationKind, pub event: EventRef, pub slot: u32, pub recorded_at: u64 }

#[contracttype]
pub struct Extension { pub order_hash: BytesN<32>, pub previous_notice_at: u64, pub new_notice_at: u64, pub approvers: Vec<u32>, pub recorded_at: u64, pub generation: u32 }

#[contracttype]
pub struct ExtensionVote { pub guardian: u32, pub new_notice_at: u64, pub order_hash: BytesN<32>, pub generation: u32 }

#[contracttype]
pub struct ExtensionRequest { pub new_notice_at: u64, pub order_hash: BytesN<32>, pub requested_at: u64 }

#[contracttype]
pub enum WarrantState { Open, Approved, Delivered, Rejected, Expired, Late, Revealed, Published }

#[contracttype]
pub struct WarrantStatus {
    pub id: u32,
    pub state: WarrantState,
    pub decision: Decision,
    pub notice_at: u64,
    pub late_after: Option<u64>,
    pub approvals: Vec<u32>,
    pub rejections: Vec<u32>,
    pub delivered: Vec<u32>,
    pub published: Vec<u32>,
    pub unpublished: Vec<u32>,
    pub extensions: u32,
    pub violations: u32,
}

#[contracttype]
pub struct PopCommitment { pub guardian: u32, pub d: BytesN<64>, pub e: BytesN<64> }

#[contracttype]
pub struct PopResponse { pub guardian: u32, pub s: BytesN<32> }

#[contracttype]
pub struct PopState {
    pub epoch: u32,
    pub session: u32,
    pub opened_at: u64,
    pub commitments: Vec<PopCommitment>,
    pub signers: Vec<u32>,
    pub r: Option<BytesN<64>>,
    pub c: Option<BytesN<32>>,
    pub responses: Vec<PopResponse>,
    pub blamed: Vec<u32>,
    pub faulted: Vec<u32>,
    pub done: bool,
}

#[contracttype]
pub struct KeyProof { pub c: BytesN<32>, pub s: BytesN<32>, pub r: BytesN<64> }

#[contracttype]
pub struct KeyPossessionProof { pub c: BytesN<32>, pub s: BytesN<32> }

#[contracttype]
pub struct Generation {
    pub generation: u32,
    pub guardians: Vec<Guardian>,
    pub verification: Vec<BytesN<64>>,
    pub started_at: u64,
    pub ended_at: Option<u64>,
    pub reshare: Option<u32>,
    pub dealers: Vec<u32>,
}

#[contracttype]
pub enum ResharePhase { Voting, Dealing, Completed, Cancelled }

#[contracttype]
pub struct Reshare {
    pub id: u32,
    pub generation: u32,
    pub new_guardians: Vec<GuardianCard>,
    pub phase: ResharePhase,
    pub approvals: Vec<u32>,
    pub held: bool,
    pub dealt: Vec<u32>,
    pub dealers: Vec<u32>,
    pub confirmed: Vec<u32>,
    pub proposed_at: u64,
    pub updated_at: u64,
    pub verification: Vec<BytesN<64>>,
}

#[contracttype]
pub struct ReshareDealing { pub b0: BytesN<64>, pub b1: BytesN<64>, pub shares: Vec<EncryptedShare> }
```

`GroupKey.verification[i - 1]` is `K_i` of the current generation of shares,
and `Generation.verification` the same for any generation. `Authority.approvals`,
`Warrant.approvals` and its other guardian indices, and `ExtensionVote.guardian`
are indices in the set of their `generation`. `KeyPossessionProof` is the #983
registry's type. Points are `BytesN<64>` and scalars `BytesN<32>` in the
encodings above.

#### Functions

```rust
pub trait QuorumAuditorKey {
    fn __constructor(e: Env, registry: Address, auditor_id: u32, guardians: Vec<GuardianCard>, profile: Profile, options: InstanceOptions);

    // Key ceremony.
    fn post_dkg(e: Env, epoch: u32, guardian: Address, a0: BytesN<64>, a1: BytesN<64>, pok: BytesN<48>);
    fn post_dkg_shares(e: Env, epoch: u32, guardian: Address, shares: Vec<EncryptedShare>);
    fn confirm_dkg(e: Env, epoch: u32, guardian: Address);
    fn complain(e: Env, epoch: u32, guardian: Address, against: u32);
    fn answer_complaint(e: Env, epoch: u32, guardian: Address, by: u32, share: BytesN<32>);
    fn resolve_complaint(e: Env, epoch: u32, by: u32, against: u32);
    fn dkg_timeout(e: Env, epoch: u32) -> Vec<u32>;
    fn finalize_key(e: Env, epoch: u32) -> BytesN<64>;

    // Threshold proof of possession, Bound mode.
    fn pop_commit(e: Env, epoch: u32, guardian: Address, d: BytesN<64>, ee: BytesN<64>);
    fn pop_respond(e: Env, epoch: u32, guardian: Address, s: BytesN<32>) -> bool;
    fn pop_restart(e: Env, epoch: u32);
    fn pop_state(e: Env, epoch: u32) -> PopState;
    fn pop_proof(e: Env, epoch: u32) -> KeyProof;

    // Authorities.
    fn propose_authority(e: Env, authority: Address, key: BytesN<64>, pop: BytesN<48>, x25519: BytesN<32>, label_hash: BytesN<32>);
    fn approve_authority(e: Env, guardian: Address, authority: Address);

    // Warrants.
    fn open_warrant(e: Env, authority: Address, scope_hash: BytesN<32>, legal_basis_hash: BytesN<32>, envelope: Bytes, notice_at: u64, expires_at: u64) -> u32;
    fn approve(e: Env, id: u32, guardian: Address);
    fn reject(e: Env, id: u32, guardian: Address);
    fn deliver(e: Env, id: u32, guardian: Address, bundle_hash: BytesN<32>, envelope: Bytes);
    fn request_extension(e: Env, id: u32, new_notice_at: u64, order_hash: BytesN<32>);
    fn extend(e: Env, id: u32, guardian: Address, new_notice_at: u64, order_hash: BytesN<32>);

    // Notice and trail.
    fn reveal_scope(e: Env, id: u32, scope: Vec<ScopeItem>, salt: BytesN<32>);
    fn publish_delivery(e: Env, id: u32, guardian: u32, items: Vec<DeliveryItem>);
    fn challenge_item(e: Env, id: u32, guardian: u32, slot: u32) -> bool;
    fn flag_late(e: Env, id: u32);

    // Redistribution of the shares, with the same key.
    fn propose_reshare(e: Env, guardian: Address, new_cards: Vec<GuardianCard>) -> u32;
    fn vote_reshare(e: Env, guardian: Address, id: u32, cards_hash: BytesN<32>) -> bool;
    fn post_reshare_dealing(e: Env, id: u32, guardian: Address, b0: BytesN<64>, b1: BytesN<64>, shares: Vec<EncryptedShare>);
    fn confirm_reshare(e: Env, id: u32, new_guardian: Address, dealers: Vec<u32>, pok: BytesN<48>);
    fn reshare_timeout(e: Env, id: u32);

    // Reads.
    fn config(e: Env) -> Config;
    fn guardians(e: Env) -> Vec<Guardian>;
    fn epoch(e: Env) -> u32;
    fn dkg_status(e: Env, epoch: u32) -> DkgStatus;
    fn dealing(e: Env, epoch: u32, dealer: u32) -> Dealing;
    fn group_key(e: Env) -> GroupKey;
    fn authority(e: Env, authority: Address) -> Authority;
    fn warrant(e: Env, id: u32) -> Warrant;
    fn warrant_count(e: Env) -> u32;
    fn envelope(e: Env, id: u32) -> Bytes;
    fn status(e: Env, id: u32) -> WarrantStatus;
    fn delivery(e: Env, id: u32, guardian: u32) -> Delivery;
    fn scope(e: Env, id: u32) -> RevealedScope;
    fn published(e: Env, id: u32, guardian: u32) -> Vec<DeliveryItem>;
    fn violations(e: Env, id: u32) -> Vec<Violation>;
    fn extensions(e: Env, id: u32) -> Vec<Extension>;
    fn extension_votes(e: Env, id: u32) -> Vec<ExtensionVote>;
    fn extension_request(e: Env, id: u32) -> Option<ExtensionRequest>;
    fn scope_hash(e: Env, scope: Vec<ScopeItem>, salt: BytesN<32>) -> BytesN<32>;
    fn bundle_hash(e: Env, id: u32, guardian: u32, items: Vec<DeliveryItem>) -> BytesN<32>;
    fn generation(e: Env) -> u32;
    fn generation_info(e: Env, generation: u32) -> Generation;
    fn reshare_state(e: Env, id: u32) -> Reshare;
    fn active_reshare(e: Env) -> Option<Reshare>;
    fn reshare_dealing(e: Env, id: u32, dealer: u32) -> ReshareDealing;
    fn departed_at(e: Env, who: Address) -> Option<u64>;
}
```

The reference implementation names the second nonce point of `pop_commit`
`ee`, because `e` is its environment; the event `pop_commit` calls it `e`.

The calls the quorum contract makes into the registry:

```rust
pub trait AuditorRegistry {
    fn get_key(e: Env, auditor_id: u32) -> BytesN<64>;
    fn register_key(e: Env, auditor_id: u32, point: BytesN<64>, operator: Address);
    fn rotate_key(e: Env, auditor_id: u32, new_point: BytesN<64>, operator: Address);
}

pub trait BoundAuditorRegistry {
    fn get_key(e: Env, auditor_id: u32) -> BytesN<64>;
    fn register_key(e: Env, auditor_id: u32, point: BytesN<64>, proof: KeyPossessionProof);
    fn rotate_key(e: Env, auditor_id: u32, new_point: BytesN<64>, proof: KeyPossessionProof);
}
```

`AuditorRegistry` is OpenZeppelin's v0.8.0 registry (`V080` mode);
`BoundAuditorRegistry` is a registry with the #983 fix (`Bound` mode).

#### Events

The first topic is the event name; fields marked `#[topic]` follow it in
order; the remaining fields form the data map.

```rust
#[contractevent(topics = ["dkg_round1"])]
pub struct DkgRound1 { #[topic] pub epoch: u32, #[topic] pub dealer: u32, pub a0: BytesN<64>, pub a1: BytesN<64>, pub pok: BytesN<48> }

#[contractevent(topics = ["dkg_round2"])]
pub struct DkgRound2 { #[topic] pub epoch: u32, #[topic] pub dealer: u32, pub shares: Vec<EncryptedShare> }

#[contractevent(topics = ["dkg_confirmed"])]
pub struct DkgConfirmed { #[topic] pub epoch: u32, #[topic] pub guardian: u32 }

#[contractevent(topics = ["dkg_complaint"])]
pub struct DkgComplaint { #[topic] pub epoch: u32, pub by: u32, pub against: u32 }

#[contractevent(topics = ["dkg_blame"])]
pub struct DkgBlame { #[topic] pub epoch: u32, pub by: u32, pub against: u32, pub outcome: ComplaintOutcome, pub share: Option<BytesN<32>> }

#[contractevent(topics = ["dkg_timeout"])]
pub struct DkgTimeout { #[topic] pub epoch: u32, pub silent: Vec<u32>, pub key_made: bool }

#[contractevent(topics = ["dkg_failed"])]
pub struct DkgFailed { #[topic] pub epoch: u32, pub disqualified: Vec<u32>, pub next_epoch: u32 }

#[contractevent(topics = ["key_set"])]
pub struct KeySet { #[topic] pub epoch: u32, pub auditor_id: u32, pub key: BytesN<64>, pub rotated: bool }

#[contractevent(topics = ["key_pending"])]
pub struct KeyPending { #[topic] pub epoch: u32, pub key: BytesN<64> }

#[contractevent(topics = ["authority_proposed"])]
pub struct AuthorityProposed { #[topic] pub authority: Address, pub key: BytesN<64>, pub x25519: BytesN<32>, pub label_hash: BytesN<32> }

#[contractevent(topics = ["authority_approval"])]
pub struct AuthorityApproval { #[topic] pub authority: Address, pub guardian: u32 }

#[contractevent(topics = ["authority_active"])]
pub struct AuthorityActive { #[topic] pub authority: Address, pub approvers: Vec<u32> }

#[contractevent(topics = ["warrant_opened"])]
pub struct WarrantOpened { #[topic] pub id: u32, pub authority: Address, pub scope_hash: BytesN<32>, pub legal_basis_hash: BytesN<32>, pub expires_at: u64, pub notice_at: u64 }

#[contractevent(topics = ["warrant_vote"])]
pub struct WarrantVote { #[topic] pub id: u32, pub guardian: u32, pub approve: bool }

#[contractevent(topics = ["warrant_approved"])]
pub struct WarrantApproved { #[topic] pub id: u32, pub approvers: Vec<u32> }

#[contractevent(topics = ["warrant_rejected"])]
pub struct WarrantRejected { #[topic] pub id: u32, pub rejecters: Vec<u32> }

#[contractevent(topics = ["delivery_committed"])]
pub struct DeliveryCommitted { #[topic] pub id: u32, pub guardian: u32, pub bundle_hash: BytesN<32> }

#[contractevent(topics = ["extension_requested"])]
pub struct ExtensionRequested { #[topic] pub id: u32, pub new_notice_at: u64, pub order_hash: BytesN<32> }

#[contractevent(topics = ["extension_vote"])]
pub struct ExtensionVoted { #[topic] pub id: u32, pub guardian: u32, pub new_notice_at: u64, pub order_hash: BytesN<32> }

#[contractevent(topics = ["notice_extended"])]
pub struct NoticeExtended { #[topic] pub id: u32, pub order_hash: BytesN<32>, pub previous_notice_at: u64, pub new_notice_at: u64, pub approvers: Vec<u32> }

#[contractevent(topics = ["warrant_late"])]
pub struct WarrantLate { #[topic] pub id: u32, pub notice_at: u64, pub unpublished: Vec<u32>, pub undelivered: Vec<u32> }

#[contractevent(topics = ["scope_revealed"])]
pub struct ScopeRevealed { #[topic] pub id: u32, pub items: u32 }

#[contractevent(topics = ["delivery_published"])]
pub struct DeliveryPublished { #[topic] pub id: u32, pub guardian: u32, pub items: u32, pub violations: u32 }

#[contractevent(topics = ["scope_violation"])]
pub struct ScopeViolation { #[topic] pub id: u32, pub guardian: u32, pub kind: ViolationKind, pub event: EventRef, pub slot: u32 }

#[contractevent(topics = ["guardian_suspended"])]
pub struct GuardianSuspended { #[topic] pub guardian: u32, pub address: Address, pub warrant: u32 }

#[contractevent(topics = ["item_checked"])]
pub struct ItemChecked { #[topic] pub id: u32, pub guardian: u32, pub slot: u32, pub valid: bool }

#[contractevent(topics = ["pop_session"])]
pub struct PopSession { #[topic] pub epoch: u32, pub session: u32, pub key: BytesN<64> }

#[contractevent(topics = ["pop_commit"])]
pub struct PopCommitted { #[topic] pub epoch: u32, pub session: u32, pub guardian: u32, pub d: BytesN<64>, pub e: BytesN<64> }

#[contractevent(topics = ["pop_challenge"])]
pub struct PopChallenge { #[topic] pub epoch: u32, pub session: u32, pub signers: Vec<u32>, pub r: BytesN<64>, pub c: BytesN<32> }

#[contractevent(topics = ["pop_response"])]
pub struct PopResponded { #[topic] pub epoch: u32, pub session: u32, pub guardian: u32, pub s: BytesN<32> }

#[contractevent(topics = ["pop_fault"])]
pub struct PopFault { #[topic] pub epoch: u32, pub session: u32, pub guardian: u32, pub s: BytesN<32> }

#[contractevent(topics = ["pop_silent"])]
pub struct PopSilent { #[topic] pub epoch: u32, pub session: u32, pub guardian: u32 }

#[contractevent(topics = ["pop_complete"])]
pub struct PopComplete { #[topic] pub epoch: u32, pub session: u32, pub c: BytesN<32>, pub s: BytesN<32> }

#[contractevent(topics = ["reshare_proposed"])]
pub struct ReshareProposed { #[topic] pub id: u32, pub generation: u32, pub proposer: u32, pub new_guardians: Vec<Address> }

#[contractevent(topics = ["reshare_vote"])]
pub struct ReshareVote { #[topic] pub id: u32, pub guardian: u32 }

#[contractevent(topics = ["reshare_held"])]
pub struct ReshareHeld { #[topic] pub id: u32, pub guardian: u32 }

#[contractevent(topics = ["reshare_approved"])]
pub struct ReshareApproved { #[topic] pub id: u32, pub approvers: Vec<u32> }

#[contractevent(topics = ["reshare_dealing"])]
pub struct ReshareDealt { #[topic] pub id: u32, pub dealer: u32, pub b0: BytesN<64>, pub b1: BytesN<64>, pub shares: Vec<EncryptedShare> }

#[contractevent(topics = ["reshare_confirmed"])]
pub struct ReshareConfirmed { #[topic] pub id: u32, pub guardian: u32, pub dealers: Vec<u32> }

#[contractevent(topics = ["reshare_completed"])]
pub struct ReshareCompleted { #[topic] pub id: u32, pub generation: u32, pub dealers: Vec<u32>, pub verification: Vec<BytesN<64>>, pub departed: Vec<Address> }

#[contractevent(topics = ["reshare_cancelled"])]
pub struct ReshareCancelled { #[topic] pub id: u32, pub generation: u32 }
```

#### Errors

```rust
#[contracterror]
pub enum Error {
    NotGuardian = 1,
    AlreadyPosted = 2,
    DkgIncomplete = 3,
    InvalidPoint = 4,
    KeyNotSet = 5,
    UnknownWarrant = 6,
    AlreadyVoted = 7,
    NotApproved = 8,
    NotApprover = 9,
    AlreadyDelivered = 10,
    BadProof = 11,
    KeyAlreadySet = 12,
    BadGuardians = 13,
    WrongEpoch = 14,
    DkgClosed = 15,
    NotPosted = 16,
    AlreadyConfirmed = 17,
    BadShares = 18,
    UnknownAuthority = 19,
    AuthorityExists = 20,
    AuthorityNotApproved = 21,
    Suspended = 22,
    BadTimes = 23,
    Expired = 24,
    AlreadyDecided = 25,
    NoticeNotReached = 26,
    ExtensionNotAllowed = 27,
    AlreadyRevealed = 28,
    ScopeMismatch = 29,
    TooManyItems = 30,
    ScopeNotRevealed = 31,
    NoDelivery = 32,
    AlreadyPublished = 33,
    BundleMismatch = 34,
    NoPublicTrail = 35,
    EnvelopeTooLarge = 36,
    NotLate = 37,
    BadProfile = 38,
    AuthorityActive = 39,
    AlreadyFlagged = 40,
    ExtensionNotRequested = 41,
    NoSuchItem = 42,
    AlreadyChallenged = 43,
    BadTtl = 44,
    AlreadyComplained = 45,
    NoComplaint = 46,
    AnswerWindowOpen = 47,
    ComplaintOpen = 48,
    WrongMode = 49,
    PopNotOpen = 50,
    NotSigner = 51,
    NonceReused = 52,
    Blamed = 53,
    PopSessionActive = 54,
    NoPopProof = 55,
    DkgActive = 56,
    Disqualified = 57,
    BadX25519 = 58,
    UnknownGeneration = 63,
    ReshareActive = 64,
    WarrantsPending = 65,
    UnknownReshare = 66,
    ReshareClosed = 67,
    BadDealing = 68,
    BadDealerSet = 69,
    NotNewGuardian = 70,
    ReshareWindowOpen = 71,
    KeyMismatch = 72,
    ReshareNotApproved = 73,
    EarlierGeneration = 74,
    ReshareCooldown = 75,
    CardsMismatch = 76,
}
```

### Contract functions

For each function, "Auth" names the address whose `require_auth` the call
needs; "guardian" means one of the three constructor addresses, and a
guardian's index is its 1-based position. A conforming contract MUST run the
checks in the order listed, so that the first failing check gives the error,
and MUST emit the listed events. "Not suspended" means the call fails with
`Suspended` when the guardian is suspended. Unless stated otherwise, the
votes, endorsements and extension votes that count toward `THRESHOLD` are
those of guardians not suspended at the time of counting.

#### `__constructor`

- Errors, in order: `BadGuardians`, `BadProfile`, `BadTtl`.

`guardians` MUST hold exactly 3 cards with distinct addresses and distinct
X25519 keys, none of which is zero or a low-order point of Curve25519
(compared with the top bit cleared); `profile.min_notice <= profile.max_notice`;
`options.ttl.working >= MIN_WORKING_TTL` and `options.ttl.trail >=
options.ttl.working`. The constructor stores the configuration, starts DKG
epoch 1 in phase `Collecting`, and starts warrant ids at 1. A profile has no
sunset date, and nothing opens by itself at a date.

#### `post_dkg`

- Auth: `guardian`.
- Errors, in order: `NotGuardian`, `WrongEpoch`, `DkgClosed`, `AlreadyPosted`, `Disqualified`, `InvalidPoint`, `BadProof`.
- Events: `dkg_round1`.

Round 1 of the key ceremony. `epoch` MUST be the current epoch, still
`Collecting`. The contract MUST verify `pok`, the Schnorr proof of knowledge
of `a_j0` for `A_j0 = a0` under `WARRANT_DKG_POK_V1` and `dkg_ctx(epoch) ||
be32(j)`, before it stores the dealing.

#### `post_dkg_shares`

- Auth: `guardian`.
- Errors, in order: `NotGuardian`, `WrongEpoch`, `DkgClosed`, `Disqualified`, `NotPosted`, `AlreadyPosted`, `BadShares`.
- Events: `dkg_round2`.

Round 2. `shares` MUST have 2 or 3 entries, with `to` in 1..3, no repeats,
an entry for every other guardian, and each `ciphertext` of 1 to
`MAX_SHARE_CIPHERTEXT` bytes; a copy to oneself is allowed. The contract
cannot check the sealed shares.

#### `confirm_dkg`

- Auth: `guardian`.
- Errors, in order: `NotGuardian`, `WrongEpoch`, `DkgClosed`, `DkgIncomplete`, `AlreadyConfirmed`, `ComplaintOpen`.
- Events: `dkg_confirmed`; on the last confirmation, `key_set` or `key_pending` in V080 mode, or `pop_session` in Bound mode, or `dkg_failed` when the key is refused.

`DkgIncomplete` when a guardian not disqualified has not posted both rounds.
Once every guardian that is not a disqualified dealer has confirmed, the phase
becomes `Confirmed` and the contract computes, over the qualified dealers
QUAL, `K = sum A_j0` and `K_i = K + i * sum A_j1`. In `V080` mode it writes
`K` with `rotate_key` when `get_key(auditor_id)` succeeds and `register_key`
otherwise, naming itself as operator; if the registry refuses, nothing in the
registry changes, it emits `key_pending`, and `finalize_key` retries. In
`Bound` mode it stores `K` and opens proof-of-possession session 1.

A revealed share is public, and guardian `m` holds its own polynomial and
`f_j(m)` from every dealer `j`: one revealed `f_j(i)` with `i != m` gives it
the line `f_j`, hence `a_j0`. Before making the key the contract MUST refuse
it when, for some guardian `m`, every qualified dealer `j != m` has a
`ShareRevealed` complaint against it by a guardian other than `m` (then `m`
alone holds `k`). The phase becomes `Failed`, it emits `dkg_failed`, and
epoch + 1 starts. With three guardians this happens when a disqualified
guardian's complaint was answered by a qualified dealer, or when two guardians
complained against each other and both were answered.

#### `complain`

- Auth: `guardian`.
- Errors, in order: `NotGuardian`, `WrongEpoch`, `DkgClosed`, `NotGuardian`, `DkgIncomplete`, `AlreadyConfirmed`, `AlreadyComplained`.
- Events: `dkg_complaint`.

The second `NotGuardian` is for `against` outside 1..3 or equal to the
complainer. A complaint is allowed once per pair `(by, against)` and epoch,
only after `against` posted round 2 and only before the complainer confirms.
The epoch goes on while the complaint is open, but nobody can confirm.

#### `answer_complaint`

- Auth: `guardian`, the accused dealer.
- Errors, in order: `NotGuardian`, `WrongEpoch`, `DkgClosed`, `NoComplaint`, `NotPosted`.
- Events: `dkg_blame`, and `dkg_failed` when fewer than 2 dealers stay qualified.

`NoComplaint` when there is no open complaint by `by` against the caller. The
dealer reveals `f_dealer(by)` in clear. The contract checks
`share*H == A_0 + by*A_1` against the dealer's round 1; a share not below `q`
counts as wrong. If the check holds the outcome is `ShareRevealed`: the
complainer uses the revealed share and nobody is blamed. Otherwise the outcome
is `DealerFault`: the dealer is disqualified and its commitments leave `K` and
every `K_i`. A disqualification voids the confirmations made before it. With
fewer than 2 qualified dealers the epoch fails and epoch + 1 starts.

#### `resolve_complaint`

- Errors, in order: `WrongEpoch`, `DkgClosed`, `NoComplaint`, `AnswerWindowOpen`.
- Events: `dkg_blame`, and `dkg_failed` when fewer than 2 dealers stay qualified.

No auth. After `DKG_ANSWER_WINDOW` seconds without an answer, anyone decides
the complaint as `DealerFault`, with the effects of `answer_complaint`.

#### `dkg_timeout`

- Errors, in order: `WrongEpoch`, `DkgClosed`, `DkgActive`, `ComplaintOpen`.
- Events: `dkg_timeout`, `dkg_failed` when fewer than 2 dealers stay qualified or the key is refused, and, when the key is made, the events of the last confirmation.

No auth. When the epoch has not changed for `DKG_STEP_WINDOW` seconds
(measured from `DkgStatus.updated_at`) and no complaint is open, the contract
disqualifies the guardians holding the ceremony up and returns them: the
guardians not disqualified that have not posted round 1; if all posted, those
that have not posted round 2; if both rounds are complete, those that have
not confirmed, unless two confirmed already, in which case the key is made
from the confirmations there are, or refused as in `confirm_dkg`. The
contract MUST disqualify all of them at once, before the epoch fails, so
that the return value, both events and `DkgStatus.disqualified` name the
same guardians, whatever their indices.

#### `finalize_key`

- Errors, in order: `DkgIncomplete`, `KeyAlreadySet`, `NoPopProof`.
- Events: `key_set`.

No auth. Writes the confirmed key of `epoch` to the registry; registry errors
propagate. In `Bound` mode the complete proof of possession MUST exist.

#### `pop_commit`

- Auth: `guardian`, not suspended, not in the session's `blamed`.
- Errors, in order: `NotGuardian`, `Suspended`, `WrongMode`, `PopNotOpen`, `Blamed`, `PopNotOpen`, `NotSigner`, `InvalidPoint`, `NonceReused`.
- Events: `pop_commit`, and on the second commitment `pop_challenge`.

Round 1 of the proof of possession. The first `PopNotOpen` is for no open
session or a finished proof; the second for a session whose signer set is
already fixed. `NotSigner` is for a guardian that already committed in the
session; `InvalidPoint` also covers `d == ee`. The contract MUST refuse a
nonce point it has accepted before. The second commitment fixes the signer set
`{a, b}`; the contract computes the binding factors `rho_a`, `rho_b`, `R` and
the registry challenge `c`, stores the signers, `R` and `c` in `PopState`, and
the signers' time counts from there. If `R` is the identity, a new session opens.

#### `pop_respond`

- Auth: `guardian`, not suspended.
- Errors, in order: `NotGuardian`, `Suspended`, `WrongMode`, `PopNotOpen`, `NotSigner`.
- Events: `pop_response`, or `pop_fault` followed by `pop_session`; on the second valid response `pop_complete`, then `key_set` or `key_pending`.

Round 2. `NotSigner` is for a guardian outside the signer set or one that
already responded. The contract MUST check the partial against `K_i`. A
partial that fails returns `false`, emits `pop_fault`, records the guardian in
`faulted` for the rest of the epoch and opens a new session without it. The second valid
partial gives `s = s_a + s_b mod q`; the contract checks `s*H - c*K == R`,
stores `KeyProof`, and calls `register_key` or `rotate_key` of the bound
registry with `KeyPossessionProof { c, s }`.

#### `pop_restart`

- Errors, in order: `WrongMode`, `PopNotOpen`, `PopSessionActive`.
- Events: `pop_silent` for each silent signer, then `pop_session`.

No auth. Opens a new session when the current one has not finished
`POP_SESSION_TIMEOUT` seconds after it opened or after its signer set was
fixed. When one signer responded and the other did not, the silent one is
blamed and sits out the next session only; with no response, nobody is
blamed. Silence proves nothing (it looks the same as an outage, and the
second signer chose when the set closed), so it MUST NOT keep a guardian out
for good. A session's `blamed` lists the guardians in `faulted` and a signer
silent in the session before, but MUST leave at least `THRESHOLD` guardians
who may commit: the silence is dropped first, and when the faults alone would
leave fewer (two wrong partials, outside the threat model) nobody is kept out;
`faulted` stays on record either way. `pop_silent` names every signer that
did not answer, also one whose silence the floor drops: `blamed` in
`pop_state`, not the event, says who sits out. These rules let a saboteur delay the
proof, never forge it: it can close the set after a lone honest commitment
and answer (the honest signer, gone, is blamed), then stay away from the
next session (the other honest signer commits alone, nobody is blamed), and
repeat. A guardian client SHOULD stay in the session while its commitment
stands alone and answer when the set closes; when the session window ends
first, it SHOULD withdraw the commitment with `pop_restart` (nobody
answered, so nobody is blamed) and leave without making a new one. A
saboteur then pairs only with a guardian that is there to answer, and a
silent saboteur sits out the next session. A client that commits and leaves
at once does not end the cycle (the reference client does this in a run
with no wait; its runs that wait do the above); two honest guardians that
commit in the same session end it too.

#### `propose_authority`

- Auth: `authority`.
- Errors, in order: `AuthorityExists`, `InvalidPoint`, `BadX25519`, `BadProof`.
- Events: `authority_proposed`.

`key` is the authority's Grumpkin key `A`; `pop` is its Schnorr proof of
possession under `WARRANT_AUTHORITY_POP_V1` and `authority_ctx`, which the
contract MUST verify. `x25519` receives sealed scopes and bundles and MUST NOT
be zero or a low-order point. `label_hash` is the SHA-256 of a label kept off
chain.

#### `approve_authority`

- Auth: `guardian`, not suspended.
- Errors, in order: `NotGuardian`, `Suspended`, `UnknownAuthority`, `AuthorityActive`, `AlreadyVoted`.
- Events: `authority_approval`, and on the second counted endorsement `authority_active`.

Endorsements carry the generation of shares; those of an earlier set MUST NOT
count. A redistribution MUST NOT hold them.

#### `open_warrant`

- Auth: `authority`, which MUST have been proposed (`Pending` is enough).
- Errors, in order: `UnknownAuthority`, `KeyNotSet`, `ReshareActive`, `EnvelopeTooLarge`, `BadTimes`.
- Events: `warrant_opened`.

Returns the warrant id (1, 2, ...). `KeyNotSet` until the group key is in the
registry, and `ReshareActive` while a redistribution approved by two
guardians is in progress (a proposal with one approval MUST NOT hold
anything). The contract MUST NOT keep, outside the warrant's own entries,
anything that grows with the warrants an authority opens. The times MUST satisfy `now < expires_at <= notice_at` and
`min_notice <= notice_at - now <= max_notice`. The warrant is bound to the
key epoch and the generation of shares current at opening.

#### `approve`

- Auth: `guardian`, not suspended.
- Errors, in order: `NotGuardian`, `Suspended`, `UnknownWarrant`, `ReshareActive`, `EarlierGeneration`, `AlreadyDecided`, `Expired`, `AlreadyVoted`, `AuthorityNotApproved`.
- Events: `warrant_vote` (approve true), and on the second counted approval `warrant_approved`.

A guardian that has not voted MAY also approve a warrant already `Approved`,
until `expires_at`, also after two deliveries: it joins the approvers and may
deliver, so that an approver that never delivers, or delivers a bundle that
opens nothing (which the contract cannot tell), cannot hold the warrant alone.
The warrant was already authorized by two; a joining approval emits only
`warrant_vote` and, while fewer than two guardians delivered, puts the warrant
back in the list of deliveries due until its delivery.

The guardian MUST have endorsed the authority, unless the authority is
already `Active`. `Expired` when `now > expires_at`. Votes are stored by
index and MUST NOT cross a change of the guardian set: `ReshareActive` while
an approved redistribution is in progress, and `EarlierGeneration` for a
warrant opened in an earlier generation (it is no longer decided; the
authority opens it again for the new set). The second counted approval puts
the warrant in a persistent list of approved warrants with deliveries due,
which the last delivery due empties; an expired entry MUST NOT count.

#### `reject`

- Auth: `guardian`, not suspended.
- Errors, in order: `NotGuardian`, `Suspended`, `UnknownWarrant`, `ReshareActive`, `EarlierGeneration`, `AlreadyDecided`, `Expired`, `AlreadyVoted`.
- Events: `warrant_vote` (approve false), and on the second counted rejection `warrant_rejected`.

#### `deliver`

- Auth: `guardian`, not suspended.
- Errors, in order: `NotGuardian`, `Suspended`, `UnknownWarrant`, `NotApproved`, `EarlierGeneration`, `NotApprover`, `AlreadyDelivered`, `Expired`, `EnvelopeTooLarge`.
- Events: `delivery_committed`.

Only a guardian that approved (before or after the decision), once, on an
approved warrant of the current generation of shares (`EarlierGeneration`
otherwise: after a redistribution
the guardian at an index holds a share of another generation), not after
`expires_at`. The contract stores `bundle_hash` and the sealed envelope. It
does not check the delivery proofs here: the items are sealed, and checking
them would put the event and its `R_e` on chain before the notice date.

#### `request_extension`

- Auth: the warrant's `authority`.
- Errors, in order: `UnknownWarrant`, `AlreadyDecided`, `Expired`, `ExtensionNotAllowed`.
- Events: `extension_requested`.

A redistribution MUST NOT hold an extension request or vote: a court's order
to move the notice date stays effective during one.

`order_hash` is the order commitment of the new order's text, which stays
off chain, sealed to each guardian, until the notice date. The bounds are
those of `extend`. A request with other parameters replaces the
pending one and clears its votes; the same request again keeps them.

#### `extend`

- Auth: `guardian`, not suspended.
- Errors, in order: `NotGuardian`, `Suspended`, `UnknownWarrant`, `AlreadyDecided`, `Expired`, `ExtensionNotAllowed`, `ExtensionNotRequested`.
- Events: `extension_vote` for a first vote, or `notice_extended` for the second matching vote.

Votes carry the generation of shares; a vote of an earlier generation MUST NOT
pair with one of the current set and is dropped. An applied `Extension`
records the generation of its approvers' indices.

A vote repeats the pending request's `new_notice_at` and `order_hash`.
`AlreadyDecided` for a rejected warrant and `Expired` for a pending one past
its expiry. `ExtensionNotAllowed` unless `now < notice_at`,
`new_notice_at > notice_at` and `new_notice_at <= original_notice_at +
max_extension`. Two votes of guardians not suspended with the same parameters
apply the extension at once, store an `Extension` with the approvers sorted
ascending, and clear the request and the pending votes; a guardian's new vote
replaces its previous one.

#### `reveal_scope`

- Errors, in order: `NoPublicTrail`, `UnknownWarrant`, `AlreadyRevealed`, `NoticeNotReached`, `TooManyItems`, `ScopeMismatch`.
- Events: `scope_revealed`.

No auth: whoever holds the scope. Once, from the effective `notice_at` on,
for any warrant. The scope MUST hash to `scope_hash`.

#### `publish_delivery`

- Errors, in order: `NoPublicTrail`, `UnknownWarrant`, `ScopeNotRevealed`, `NoDelivery`, `AlreadyPublished`, `TooManyItems`, `BundleMismatch`.
- Events: `scope_violation` for each bad item, `guardian_suspended` on a guardian's first violation, then `delivery_published`.

No auth; `guardian` is an index. Once per delivered guardian, after the
reveal. `items` MUST hash to that guardian's `bundle_hash`. The contract MUST
NOT refuse items for their content. For each item, in slot order: an item
whose `event` is not in the revealed scope is an `OutOfScope` violation; an
item whose event is in the scope with another `r_e` is a `WrongPoint`
violation. A violation is stored and suspends the guardian, which can no
longer vote, endorse, extend or deliver; its votes already cast stand, but
stop counting. The contract MUST NOT refuse a bundle for its size up to
`MAX_BUNDLE_ITEMS` (`TooManyItems` above it): a bundle larger than any scope
is checked item by item like any other, so a guardian cannot make its own
bundle unpublishable by committing to more items. Above `MAX_BUNDLE_ITEMS`
it can, and this draft accepts that limit: the commitment covers the whole
bundle and the envelope is opaque, so a bundle of more items (repeated
items compress) is never published and an out-of-scope item in it is never
recorded, as with a bundle whose envelope opens nothing. A commitment each
item can be proven against alone (a Merkle tree) would remove it. Publication stores the
items and drops the sealed copy; the commitment stays in the trail.

#### `challenge_item`

- Errors, in order: `NoPublicTrail`, `UnknownWarrant`, `NoDelivery`, `NoSuchItem`, `AlreadyChallenged`.
- Events: `item_checked`, and for an invalid proof also `scope_violation` (kind BadProof) and `guardian_suspended` on a first violation.

No auth. Once guardian `guardian`'s bundle is published, the contract MUST
verify the delivery proof of item `slot` against `K_i` of the warrant's key
epoch and generation of shares, the authority's key `A` and the item's own event and `R_e`. It returns
whether the proof verifies; an invalid proof is stored as a `BadProof`
violation and suspends the guardian. `AlreadyChallenged` when that item is
already a `BadProof` violation.

#### `flag_late`

- Errors, in order: `NoPublicTrail`, `UnknownWarrant`, `AlreadyFlagged`, `NotLate`.
- Events: `warrant_late`.

No auth. Records once that the warrant is late: public trail, approved, scope
not revealed and `now > notice_at + grace`. The event names the delivered
guardians whose bundles are unpublished, and the approvers that never
delivered.

#### `propose_reshare`

- Auth: `guardian`, a current guardian, not suspended.
- Errors, in order: `NotGuardian`, `Suspended`, `KeyNotSet`, `ReshareActive`, `ReshareCooldown`, `BadGuardians`, `WarrantsPending`.
- Events: `reshare_proposed`.

Proposes to redistribute the shares of `K` to `new_cards`, which MUST be
valid as the constructor's cards (the same three cards make a proactive
refresh). `KeyNotSet` until the key is in the registry; `ReshareActive`
while another redistribution is in progress; `ReshareCooldown` within
`RESHARE_COOLDOWN` of this guardian's last proposal cancelled with one
approval; `WarrantsPending` while a warrant is approved, not expired,
delivered by fewer than two guardians, with a delivery still due from an
approver not suspended. An undecided warrant MUST
NOT block, and the check MUST read only the warrants two guardians approved:
any account can open warrants. The proposal counts as the proposer's
approval and holds nothing on its own. Returns the redistribution id (1, 2,
...).

#### `vote_reshare`

- Auth: `guardian`, a current guardian, not suspended.
- Errors, in order: `NotGuardian`, `Suspended`, `UnknownReshare`, `AlreadyDecided`, `ReshareClosed`, `CardsMismatch`, `AlreadyVoted`.
- Events: `reshare_vote` on every recorded vote; `reshare_approved` on the second counted approval; `reshare_held` for an approval held by a warrant.

`AlreadyDecided` once approved, `ReshareClosed` once completed or
cancelled. The vote names the cards it approves, and the contract MUST
refuse it with `CardsMismatch` unless

```
cards_hash = SHA-256( "WARRANT_RESHARE_CARDS_V1" || be32(id) || be32(3)
                      || 3 x ( strkey(address) (56) || x25519 (32) ) )
```

over the proposal's cards, in order: an approval a client gave for the
cards it showed (which an RPC may have changed) never counts for others.
A client MUST compute it from the cards it showed and recorded, not from a
second read. Two counted approvals move the redistribution to `Dealing`; from
then on `open_warrant`, `approve` and `reject` MUST refuse with
`ReshareActive` until it completes or is cancelled. Approvals are counted at
this vote. The function returns whether the approval was recorded. While the
`WarrantsPending` condition of `propose_reshare` holds, the approval that
would start the dealing MUST NOT be recorded: the call returns `false`, sets
`held` on the proposal, emits `reshare_held` and leaves `updated_at` as it
is. The transaction succeeds, so the record stays.

#### `post_reshare_dealing`

- Auth: `guardian`, a current guardian, not suspended.
- Errors, in order: `NotGuardian`, `Suspended`, `UnknownReshare`, `ReshareNotApproved`, `ReshareClosed`, `AlreadyPosted`, `InvalidPoint`, `BadDealing`, `BadShares`.
- Events: `reshare_dealing`.

Guardian `j` deals its share `k_j`: `b0 = k_j*H`, `b1 = c_j*H` for a
fresh scalar `c_j`, and `s_j(i) = k_j + c_j*i mod q` sealed to new
guardian `i` (one box each, `to` in 1 to 3, at most
`MAX_SHARE_CIPHERTEXT` bytes). The contract MUST refuse `b0` unless it
equals `K_j` of the current generation (`BadDealing`): this pins the
constant term of the dealt polynomial to the dealer's own share.

#### `confirm_reshare`

- Auth: `new_guardian`, one of the redistribution's new guardians.
- Errors, in order: `UnknownReshare`, `ReshareNotApproved`, `ReshareClosed`, `NotNewGuardian`, `AlreadyConfirmed`, `BadDealerSet`, `KeyMismatch`, `BadProof`.
- Events: `reshare_confirmed`, and on the third confirmation `reshare_completed`.

New guardian `i` names the dealer set `D` it used: two or three guardians
that dealt, in any order. The first confirmation fixes `D` and MUST compute
`B1 = sum lambda_j*b1_j` and `K'_i = K + i*B1` for `i` = 1 to 3, with the
Lagrange coefficients at 0 modulo `q`; it MUST refuse (`KeyMismatch`) when
`sum lambda_j*b0_j != K`, or when `B1` or a `K'_i` is the identity. The
others MUST name the same set. `pok` is a Schnorr proof under
`WARRANT_RESHARE_POK_V1` and `reshare_ctx` that the new guardian knows
`k'_i` with `k'_i*H = K'_i`; the contract MUST check it (`BadProof`), so
that the generation never starts while a new guardian lacks its share. The
third confirmation MUST start the next generation with the new guardians and
`K'_1, K'_2, K'_3`, record `departed_at` for each guardian that left, keep
every suspension with its address (including one recorded after the guardian
left), and leave `K` and the registry unchanged.

#### `reshare_timeout`

- Errors, in order: `UnknownReshare`, `ReshareClosed`, `ReshareWindowOpen`.
- Events: `reshare_cancelled`.

No auth. Once the redistribution has not changed for `DKG_STEP_WINDOW`
seconds, it is cancelled and the current generation stays as it is. A
proposal cancelled with one approval MUST keep its proposer from proposing
again for `RESHARE_COOLDOWN` seconds, unless it is `held` (another
guardian's approval of it was held by a warrant): then the proposer is not
the one keeping the proposal open. The exemption MUST NOT depend on whether a
warrant holds at the cancellation, a moment whoever cancels chooses.

### Read functions

| Signature | Returns | Error |
|---|---|---|
| `config() -> Config` | the instance configuration | |
| `guardians() -> Vec<Guardian>` | guardian `i` at position `i - 1` | |
| `epoch() -> u32` | the current DKG epoch | |
| `dkg_status(epoch: u32) -> DkgStatus` | the epoch's ceremony | `WrongEpoch` |
| `dealing(epoch: u32, dealer: u32) -> Dealing` | round 1 and round 2 of a dealer | `NotPosted` |
| `group_key() -> GroupKey` | the key of the last confirmed epoch, with the current generation's `K_i` | `KeyNotSet` |
| `pop_state(epoch: u32) -> PopState` | the proof-of-possession session | `PopNotOpen` |
| `pop_proof(epoch: u32) -> KeyProof` | the aggregated proof of possession | `NoPopProof` |
| `authority(authority: Address) -> Authority` | a proposed authority | `UnknownAuthority` |
| `warrant(id: u32) -> Warrant` | a warrant | `UnknownWarrant` |
| `warrant_count() -> u32` | ids run from 1 to this | |
| `envelope(id: u32) -> Bytes` | the sealed scope | `UnknownWarrant` |
| `status(id: u32) -> WarrantStatus` | the state by the ledger clock | `UnknownWarrant` |
| `delivery(id: u32, guardian: u32) -> Delivery` | a delivery commitment | `NoDelivery` |
| `scope(id: u32) -> RevealedScope` | the revealed scope | `ScopeNotRevealed` |
| `published(id: u32, guardian: u32) -> Vec<DeliveryItem>` | a published bundle | `NoDelivery` |
| `violations(id: u32) -> Vec<Violation>` | violations of a warrant | `UnknownWarrant` |
| `extensions(id: u32) -> Vec<Extension>` | applied extensions | `UnknownWarrant` |
| `extension_votes(id: u32) -> Vec<ExtensionVote>` | pending votes | `UnknownWarrant` |
| `extension_request(id: u32) -> Option<ExtensionRequest>` | the pending request | `UnknownWarrant` |
| `scope_hash(scope: Vec<ScopeItem>, salt: BytesN<32>) -> BytesN<32>` | the commitment of a scope | |
| `bundle_hash(id: u32, guardian: u32, items: Vec<DeliveryItem>) -> BytesN<32>` | the commitment of a bundle | |
| `generation() -> u32` | the current generation of shares, 0 before the key | |
| `generation_info(generation: u32) -> Generation` | a generation: guardians, `K_i`, dates, dealers | `UnknownGeneration` |
| `reshare_state(id: u32) -> Reshare` | a redistribution | `UnknownReshare` |
| `active_reshare() -> Option<Reshare>` | the redistribution in progress | |
| `reshare_dealing(id: u32, dealer: u32) -> ReshareDealing` | a dealer's `b0`, `b1` and sealed subshares | `NotPosted` |
| `departed_at(who: Address) -> Option<u64>` | when an address left the guardian set | |

### Warrant states and deadlines

`status(id).state` MUST be derived, by the ledger clock, as follows:

1. `decision = Rejected`: `Rejected`.
2. `decision = Pending`: `Expired` if `now > expires_at`, else `Open`.
3. `decision = Approved` and the scope revealed: `Published` if at least one
   delivery exists and every delivered bundle is published, else `Revealed`.
4. `decision = Approved`, not revealed: `Late` if the profile has a public
   trail and `now > notice_at + grace`; else `Delivered` with at least 2
   deliveries; else `Approved`.

`late_after = notice_at + grace` with a public trail, and absent without.
`unpublished` lists delivered guardians whose bundle is not published.

| Deadline | Value | After it |
|---|---|---|
| `expires_at` | set by the authority, `now < expires_at <= notice_at` | no vote and no delivery |
| `notice_at` | within `[min_notice, max_notice]` of opening | the scope may be revealed; no extension |
| `original_notice_at + max_extension` | profile | no later notice date |
| `notice_at + grace` | profile | `Late`, recordable with `flag_late` |
| `DKG_ANSWER_WINDOW` after a complaint | 86,400 s | `resolve_complaint` |
| `DKG_STEP_WINDOW` after the last ceremony change | 86,400 s | `dkg_timeout` |
| `POP_SESSION_TIMEOUT` after a session opened or its signers were fixed | 3,600 s | `pop_restart` |
| `DKG_STEP_WINDOW` after the last change of a redistribution | 86,400 s | `reshare_timeout` |
| `RESHARE_COOLDOWN` after a proposal cancelled with one approval, no warrant pending | 604,800 s | its proposer proposes again |

### Protocol

#### Deployment and adoption

1. The issuer deploys a quorum contract with the registry, the
   `auditor_id`, the three guardian cards (address and X25519 public key), a
   profile and the options.
2. In `V080` mode the registry admin grants the contract the registry's
   `manager` role. Until then the last confirmation emits `key_pending`, and
   `finalize_key` writes the key afterwards.
3. In `Bound` mode the registry's manager calls `bind_auditor(auditor_id,
   quorum contract, manager)` once; from then on only the quorum contract can
   register or rotate that id's key, and only with a proof of possession.
4. Accounts registered under `auditor_id` are audited by the quorum from the
   moment its key is in the registry. Transfers made before stay under the
   previous key.

#### Key ceremony

Each guardian `j`:

1. draws `a_j0` and `a_j1`, computes `A_j0 = a_j0*H` and `A_j1 = a_j1*H`, and
   calls `post_dkg` with the Schnorr proof of knowledge of `a_j0`. It MUST
   keep `a_j0, a_j1` secret and SHOULD store them before sending, so that it
   can finish round 2 after a restart;
2. once all three posted round 1, computes `f_j(i) = a_j0 + a_j1*i mod q` for
   each other guardian `i`, seals it with the DKG share `info`, and calls
   `post_dkg_shares`;
3. reads every `dealing(epoch, dealer)` of a qualified dealer, opens its share
   and MUST check `f_dealer(j)*H == A_dealer0 + j*A_dealer1`. If a share does
   not open or does not verify, it MUST NOT call `complain` on what the RPC
   shows alone: it reads the transactions behind the dealer's `dkg_round1` and
   `dkg_round2` events and takes a round only if it is one call to `post_dkg`
   or `post_dkg_shares` on this contract with this epoch and the dealer's
   address as the client knows it without the RPC (the reference client takes
   it from its instance file), authorized by that address for this network in
   either form `require_auth` takes: as the transaction's source, which signed
   it (a muxed source, `M...`, counts as its base account), or in an
   authorization entry with that address's credentials (`ADDRESS`,
   or CAP-71's `ADDRESS_V2` and `ADDRESS_WITH_DELEGATES`) whose root invocation
   is that very call, not expired at the transaction's ledger, signed by the
   address's own key over this network's Soroban authorization preimage. A
   client MUST accept both forms: any account may submit a call another
   address authorized, and a client that took only the source would never
   complain against a dealer that posts its rounds through another account.
   It calls `complain` only when the same check fails on those authorized
   rounds. When they verify, the RPC showed something else and nothing is
   filed; when it finds none, it files nothing and looks again later. When a
   transaction behind the dealer's round carries that address's authority in
   any form the client cannot verify (another signer of the dealer's account,
   a call made through a contract, a newer format), it MUST NOT complain and
   MUST NOT confirm, and MUST tell its
   operator, naming that dealer, that a key made without this guardian must
   not be used: the other two can still make the key after
   `DKG_STEP_WINDOW`, with no share for this guardian. Since either that
   dealer or the RPC is cheating (an RPC can show an honest dealer's round
   that way), the operator checks the dealer's round transactions through
   another RPC or Horizon before deploying the instance again without that
   dealer. Otherwise, and with no complaint open, it calls `confirm_dkg`;
4. answers a complaint against it with `answer_complaint`, and MAY call
   `resolve_complaint` and `dkg_timeout` when their windows pass. Two revealed
   points of its line give `a_j0`, and the complaints it reads may come from
   an RPC it does not authenticate, so it MUST NOT answer a complaint unless
   the accuser authorized it: it reads the transaction behind the
   `dkg_complaint` event and checks that it is one call to `complain` on this
   contract with this epoch, the accuser's address as the client knows it
   without the RPC and this dealer, authorized by that address in either form
   of step 3. A client that took only the source would leave a real complaint
   sent through another account unanswered, and the dealer would be decided
   against after `DKG_ANSWER_WINDOW`: a malicious guardian could disqualify
   both honest dealers that way in every epoch. It MUST NOT answer a
   complaint whose complainer is itself, and SHOULD reveal at most one point
   per epoch, recorded before the answer is sent. A second complaint, and one
   the accuser did not authorize in a form the client verifies, go
   unanswered; one that is on chain goes against the dealer after
   `DKG_ANSWER_WINDOW`. So a malicious guardian that files, in a form the
   client cannot verify, one complaint against each honest dealer makes the
   epoch fail, and can do it again every epoch until it is removed from the
   instance;
5. when the key is made, computes `k_j = sum f_dealer(j) mod q` over the
   dealers of the final QUAL and MUST check `k_j*H == K_j`.

The protocol never needs `k = sum a_j0`, and a conforming guardian client MUST
NOT compute it. Anyone recomputes `K` and every `K_i` from the dealings.

#### Threshold proof of possession

In `Bound` mode, once the key is confirmed, two guardians that the session does not keep out (`blamed`):

1. draw fresh nonces `d_i, e_i`, MUST store them before sending, and call
   `pop_commit`;
2. when the signer set is fixed, compute `s_i` and call `pop_respond`. A
   signer MUST NOT respond to two different challenges with the same nonces,
   also across restarts and whatever its view of the chain: it SHOULD write
   the response, with the session and signer set it answers, and erase
   `d_i, e_i` in one atomic write before sending, then send only that same
   response again; it MUST delete the nonces once the proof exists;
3. call `pop_restart` when a session is older than `POP_SESSION_TIMEOUT`.

#### Authorities

An authority draws `a`, computes `A = a*H`, and calls `propose_authority`
with its proof of possession, an X25519 public key and the hash of its label.
Guardians that recognize it off chain endorse it with `approve_authority`.

#### Opening a warrant

The authority:

1. lists up to `MAX_ITEMS` scope items `(EventRef, R_e)`, each the `R_e` of a
   real `transfer` event of the token, and draws a 32-byte salt;
2. computes `scope_hash`, draws a second salt, and computes
   `legal_basis_hash`, the order commitment of the legal basis text;
3. seals the scope payload in a scope envelope to guardians 1, 2, 3 and
   itself, and calls `open_warrant` with a notice date and an expiry;
4. seals the order payload of the legal basis in one box per guardian and
   one for itself, and hands the boxes to the guardians off chain. It MUST
   NOT publish the text, nor give it to anyone but the guardians, before the
   notice date: the text names the target and the case, and would tip the
   target off.

#### Guardian review

Before approving, each guardian MUST:

1. open its slot `index - 1` of the scope envelope and check the scope against
   `scope_hash`;
2. check every `R_e` against the `transfer` event it names, from the RPC or,
   for a transfer older than the RPC keeps, from an archive whose entry is a
   transaction that calls the token and is signed by the transfer's sender;
3. open its own box of the legal basis (recipient `r` = its index) and check
   the text and salt against `legal_basis_hash`; a box that is missing, does
   not open, or does not match MUST NOT lead to an approval, nor MUST a text
   that opens the commitment and is already public before the notice date (an
   entry that does not open it is not the order and is set aside); and check
   the authority's identity against its own records.

It then calls `approve` (after `approve_authority` when the authority is not
yet `Active` and lacks its endorsement) or `reject`.

#### Delivery

Once the warrant is approved, each approving guardian `i`, for every scope
item:

1. computes `U`, `V` and the delivery proof for `D_i = k_i*R_e` under
   `delivery_ctx` of that warrant and item;
2. builds the bundle, computes `bundle_hash`, seals the bundle payload in a
   bundle envelope to the authority and guardians 1, 2, 3, and calls
   `deliver`.

A guardian MUST NOT deliver a partial in the clear, nor encrypt it to anyone
but the authority's `A`. The other guardians' slots in a bundle envelope
let them publish the bundle at the notice date; the partials inside stay
encrypted to `A`.

#### Opening an event

The authority, for each delivered bundle:

1. opens slot 0 of the bundle envelope and checks the bundle against the
   `bundle_hash` on chain;
2. MUST verify every delivery proof and discard an item whose proof fails;
3. recovers `D_i = V - a*U`;
4. with two valid partials from guardians `i` and `j`, computes
   `lambda_i = j / (j - i)`, `lambda_j = i / (i - j)` modulo `q`, and
   `S = lambda_i*D_i + lambda_j*D_j`, which equals `k*R_e`;
5. opens the event exactly as OpenZeppelin's auditor does with `S`:
   `s = Poseidon2(ECDH_SHARED_SECRET, S.x, S.y)`, then the sender and
   recipient auditor channels of
   [protocol/auditing.md](https://github.com/OpenZeppelin/stellar-contracts/blob/a3725b841f2209cb686e7597258b71e852c928f1/packages/confidential/docs/protocol/auditing.md);
6. MUST check that the recovered amount and blinding open `C_transfer`, the
   commitment the token's verifier accepted.

One partial alone is not `k*R_e` and opens nothing.

#### Publication

From the notice date, on an instance with a public trail, whoever holds the
scope calls `reveal_scope`, and whoever can open a bundle calls
`publish_delivery` for each delivered guardian. A guardian SHOULD publish its
own bundle first, then every other bundle it can open; a bundle that does not
open or does not match its commitment is reported and skipped. Anyone MAY call
`challenge_item` on any published item and `flag_late` on a late warrant. The
authority asks for an extension with `request_extension` and seals the new
order to each guardian as above; guardians that opened their box and checked
the text against `order_hash` vote with `extend`. From the notice date the
authority SHOULD publish the text and the salt of each order behind an
approved warrant (its legal basis and each applied extension; an extension
follows its warrant, so one applied while the warrant was pending is
published only if the warrant is approved); anyone
recomputes the order commitment and compares it with `legal_basis_hash` or
`order_hash` on chain, and a verifier SHOULD warn when such a text is still
sealed after the notice date. The text of a warrant never approved (refused,
or expired without a quorum) SHOULD stay sealed after the notice date: its
commitment and the votes already show that it was requested and who refused
it, and its text would expose a person with no authorized basis. The
authority keeps its own box to show the text to whoever must check it; it MAY
publish it, and a verifier accepts any published text that opens its
commitment.

#### Verifying a trail

A verifier MUST be able to check, from chain data alone:

1. every dealing's proof of knowledge, `K = sum A_j0` and every `K_i` over
   QUAL, that every share revealed in answer to a complaint matches its
   dealer's commitments and leaves `k` to no single guardian, and that the
   registry's key for `auditor_id` equals `K`;
2. in `Bound` mode, that `KeyProof` passes the registry's check;
3. every authority's proof of possession;
4. after publication, every published bundle against its `bundle_hash`,
   every delivery proof, and every violation the contract recorded;
5. for every generation after the first, that each dealer's `b0` is its
   `K_j` of the generation before, that `K'_i = K + i*B1` over the dealer
   set gives the generation's `K_i`, that `K` never changed, and each
   warrant against the `K_i` of its own generation.

#### Redistribution of the shares

Two current guardians can give the shares of `K` to a new set of three, or
refresh their own, without changing `K` or calling the registry; this works
in both modes and after the registry admin renounced, and the new set opens
every transfer made before.

1. A current guardian calls `propose_reshare` with three cards; a second
   approves with `vote_reshare`. No approved warrant may wait for a
   delivery. From the second approval until the redistribution ends, no
   warrant opens and nobody votes on one; endorsements and extensions go on.
2. Each current guardian `j` that deals draws a fresh `c_j`, posts
   `b0 = K_j` and `b1 = c_j*H`, and seals `s_j(i) = k_j + c_j*i` to each
   new guardian under `WARRANT_RESHARE_V1`. It MUST keep its current share
   until the redistribution completes. It SHOULD deal only in a
   redistribution it proposed, approved or explicitly agreed to after its
   operator saw the cards, and only to exactly those cards as they stand on
   chain, and SHOULD refuse a card that names a current guardian's address
   with another X25519 key unless that guardian confirmed the new key out of
   band: whoever holds that key opens the subshares sealed to it.
3. Each new guardian `i` opens its subshares and MUST check
   `s_j(i)*H == b0_j + i*b1_j` for each dealer it uses; it computes
   `k'_i = sum lambda_j*s_j(i) mod q` over the dealer set `D` and confirms
   naming `D`, with its proof of possession of `k'_i`. The first to confirm
   fixes `D`, and SHOULD choose the dealers that stay in the new set when two
   of them check out, so that a dealer that leaves cannot stall its own
   removal with one bad subshare. It SHOULD keep
   `k'_i` apart from its current share until the third confirmation, so that
   a cancelled redistribution leaves the current share in place, and MUST
   erase `k'_i` once it sees the redistribution cancelled.
4. The third confirmation starts the next generation. Every guardian SHOULD
   then erase its share of the generation before, and a guardian that left
   SHOULD erase its share; it keeps publishing the trail of the warrants of
   its generations at their notice date. From generation 2 on, erasing a
   share does not erase it while its guardian keeps the X25519 key of its
   card: the boxes stay on chain and that key opens them again.
5. A redistribution that stands still for `DKG_STEP_WINDOW` can be cancelled
   by anyone with `reshare_timeout`; nothing changes.

### Optional features

- **No public trail.** With `Profile.public_trail = false` the contract MUST
  refuse `reveal_scope`, `publish_delivery`, `challenge_item` and `flag_late`
  with `NoPublicTrail`, `status` never returns `Late`, and `late_after` is
  absent. The chain then keeps only the warrants' existence, votes,
  commitments and extensions; a deviation inside a delivery is seen only by
  the guardians and the authority, off chain.
- **Profiles.** `Profile` is normative; profile names and values are a
  deployment choice. The reference deployment tool offers two, for testnet:
  `transparency` (public trail; `max_notice` 90 days, `max_extension` 30 days)
  and `br_judicial` (no public trail, same bounds). These are examples, not
  legal advice.
- **`Bound` mode** needs a registry with the #983 fix; `V080` mode works with
  the unmodified OpenZeppelin v0.8.0 registry.
- **DLEQ form** of a partial, for tests and audits only.
- **Mixed mode.** A token can bind some accounts to an `auditor_id` with a
  standing key (for example self-custodied accounts, which no regulated
  intermediary monitors) and others to an `auditor_id` held by a quorum (for
  example accounts whose transfers a regulated intermediary builds); nothing
  in this SEP changes for either.

## Design Rationale

**Open one event, never the key.** Everything the OpenZeppelin auditor needs
from its key is `S = k*R_e` for an event's `R_e`, and `S` is linear in `k`.
Partials `k_i*R_e` therefore combine in the exponent, and `k` is never needed.
The EthSystems (formerly IPTF) pattern
["Selective Disclosure (Viewing Keys + Zero-Knowledge Proofs)"](https://ethsystems.org/patterns/pattern-regulatory-disclosure-keys-proofs/)
describes viewing-key shares held by independent operators under a mandate
and a policy engine, but its example reconstitutes a time-limited viewing key,
after which the regulator keeps access. Opening per
event keeps each opening as narrow as the warrant.

**Output identical to the OpenZeppelin auditor.** The authority opens the
event with OpenZeppelin's own derivation from `S`. No token, verifier or
circuit changes; an issuer adopts the quorum with one role grant (`V080`) or
one binding (`Bound`).

**Joint-Feldman DKG over the ledger, with the proof of knowledge checked on
chain.** Without the check, the last dealer could choose
`A_j0 = X - sum A_others` and own the key. The bias of Joint-Feldman on the
distribution of `K` (Gennaro, Jarecki, Krawczyk and Rabin) does not reveal
`k` and is accepted. Complaints are answered by revealing the share in clear,
which the contract checks against the commitments; a matching share blames
nobody, because the contract cannot see inside a sealed box. A key that the
revealed shares would leave to one guardian is refused and the epoch
restarts; the cost is that one malicious guardian can force a failed epoch
each time, and every step of it is a public complaint. A silent
guardian cannot hold the ceremony back past `DKG_STEP_WINDOW`.

**Three guardians, threshold two.** It is the smallest quorum where one
guardian can refuse and one can fail. Fixing `n` and `t` keeps the contract's
loops and storage bounded; a `t`-of-`n` version is a natural extension.

**128-bit challenges and explicit byte strings.** A 128-bit challenge halves
the cost of the `c*X` multiplications on chain and gives 128-bit security in
the usual time-over-success measure, as a 128-bit key does; Pollard's rho on
the group costs about `2^126.6` operations, but at a fixed budget its success
grows with the square of the work, while guessing a challenge grows linearly.
With GLV and a Straus multi-scalar
multiplication, the reference contract checks a delivery proof on chain in
253.7M of the 400M instruction limit (testnet, recorded); the first attempt,
before the GLV split, asked for 412,693,039 instructions in simulation and was
refused.
Commitments are explicit byte strings rather than XDR so that a `no_std`
contract and any client compute them identically.

**Commit at delivery, prove at notice.** Checking the proof at `deliver` would
put the event and its `R_e` on chain before the notice date and tell the
target which transfer is under a warrant. The contract stores a commitment
instead; the authority checks every proof on receipt, and after publication
anyone can make the contract check one.

**Partials encrypted to the authority only.** If a guardian could read another
guardian's partial of an event, it could combine it with its own and open the
event alone, so after the first delivery 2-of-3 would become 1-of-3. Bundle
envelopes have slots for the other guardians only so that one honest guardian
can publish the whole trail.

**Record violations, never refuse content.** At publication an item outside
the scope (`OutOfScope`) or computed on another event's point (`WrongPoint`)
is recorded and suspends its guardian. Refusing the bundle instead would let a
guardian block publication of its own misconduct.

**`LATE` instead of a time lock.** A time lock (for example drand) could open
the trail by itself, but it adds an external dependency and a second way to
open a warrant. This SEP records silence instead: after `notice_at + grace`,
while the scope is unrevealed, anyone can mark the warrant `LATE`, naming the
guardians whose bundles are unpublished and the approvers that never
delivered.

**Threshold proof of possession in the style of FROST.** Nobody has `k`, so a
registry that demands a proof of possession needs a threshold signature.
Binding factors stop the last signer from steering `R`, and the contract runs
one session at a time and refuses reused nonce points, which excludes the
concurrent-session attacks (Drijvers et al., 2019; Benhamouda et al., 2021).
The commitment list, binding factors, group commitment, signature shares,
aggregation and share checks are those of RFC 9591 (sections 4.3 to 4.5 and
5.2 to 5.4), with a ciphersuite built as its section 6.6 asks, except for the
challenge (below): Grumpkin, and the hashes of FROST(secp256k1, SHA-256) under
a context string of its own;
the contract is the Coordinator and blames a wrong or silent signer, as
identifiable abort allows. The one change to the protocol is the challenge:
the registry's own, because the registry checks the final proof. It hashes
an injective encoding of the message, `K` and `R`, as `H2` does, but it is
read as a 256-bit integer rather than reduced to a uniform scalar: since
`2^256` is about `5.3*q`, `c mod q` keeps about 253.4 bits of min-entropy but
is at statistical distance about 0.039 from uniform, so it does not meet the
first requirement of RFC 9591's section 6.6 (outputs close to uniform), and
no published proof covers it (Security Concerns).

**Related work.** [CipherProtocol](https://github.com/CiipherProtocol/CipherProtocol)
already runs a Joint-Feldman DKG with Chaum-Pedersen proofs and threshold
decryption on Stellar, for an encrypted order book; this SEP applies the same
core to OpenZeppelin's auditor format, with warrants and a trail.
[Zama's KMS](https://docs.zama.org/protocol/protocol/overview/kms) decrypts by
threshold MPC among 13 nodes after a gateway checks permissions set on chain;
[Fairblock](https://communityfund.stellar.org/submissions/recJbAw5nnUU1ZUmb)
proposes threshold identity-based decryption gated by policy, with the shares
aggregated off chain and its own chain; [Lit Protocol](https://developer.litprotocol.com/)
keeps keys in attested enclaves whose use code on chain governs. This SEP
needs three accounts and one contract on the same ledger as the token, and
opens events in OpenZeppelin's own format. Traceable secret sharing
([Goyal, Song and Srinivasan, 2021](https://eprint.iacr.org/2021/871);
[Boneh, Partap and Rotem, 2024](https://eprint.iacr.org/2024/405)) and
threshold traitor tracing ([Boneh, Partap and Rotem, 2024](https://eprint.iacr.org/2023/1724))
identify parties whose shares end up in a decryption box; this SEP does not
provide tracing. Escrowed keys released by court order go back to Micali
(1992), and accountable warrant execution to Kroll, Felten and Boneh (2014)
and Frankle et al. (2018). The redistribution of the shares is not new: it
follows Desmedt and Jajodia (1997) with the verification of Wong, Wang and
Wing (2002); proactive refresh (Herzberg, Jarecki, Krawczyk and Yung, 1995),
CHURP ([Maram et al., 2019](https://eprint.iacr.org/2019/017)) and Groth's
non-interactive resharing ([2021](https://eprint.iacr.org/2021/339)) do the
same step for an unchanged or a changed set. drand
([security model](https://docs.drand.love/docs/security-model/)) and the
Internet Computer ([chain-key cryptography](https://docs.internetcomputer.org/concepts/chain-key-cryptography/))
run it in production with the public key unchanged; Obol offers it as an alpha
command ([replace-operator](https://docs.obol.org/run-a-dv/editing/replace-operator))
and SSV in its DKG client ([reshare](https://docs.ssv.network/stakers/tools/ssv-dkg-client/change-operator-set-and-reshare-validator-key-shares/)).
What this SEP adds is the check in
the quorum contract, for a key the confidential-token registry already uses,
with no call to the registry: OpenZeppelin's June 2026 audit of privacy
contracts on Starknet notes that after an auditor key rotation "Full audit
coverage requires access to both old and new auditor keys"
([privacy contracts audit](https://www.openzeppelin.com/news/privacy-contracts-audit)).

**Close relatives elsewhere** (each source read on Dec 17, 2026). Concordium's
identity disclosure process
([mainnet documentation](https://docs.concordium.com/en/mainnet/learn/identity/identity-disclosure-processes.html),
also [as archived](https://web.archive.org/web/20260313175822/https://docs.concordium.com/en/mainnet/docs/protocol/identity-disclosure-processes.html)
on Mar 13, 2026) has the same social design: Privacy Guardians,
which Concordium describes as "independent law firms"
([article](https://www.concordium.com/article/identity-without-surveillance-by-design)),
each decrypt a share of an account's identity reference after a court order
from their jurisdiction, and at the threshold ("currently 2 out of 3") the
Authority reconstructs it and the identity provider names the account holder.
It reveals who holds an account, not the amounts of chosen transfers, and the
documented process has no on-chain record of a request. ARLEAS (Green,
Kaptchuk and Van Laer, Eurocrypt 2021, [eprint 2021/321](https://eprint.iacr.org/2021/321))
formalizes lawful access in which activating a judge's warrant publishes
transparency data on a public ledger, "even in cases where all escrow
authorities collude"; it gets there with new encryption, which this SEP does
not change, and this SEP does not detect two colluding guardians. Silent
Protocol's [Compliance VM](https://silent-protocol.gitbook.io/silent-protocol-1/the-silent-compliance-stack/silent-compliance-vm)
decrypts "a target user's account state upon a verified third-party request,
contingent on consensus from an external jury", with a Joint-Feldman DKG
checked by smart contracts. SeDe (Chaudhary and Ivey-Law,
[arXiv 2311.08167](https://arxiv.org/abs/2311.08167)) spreads selective
de-anonymization across several entities "while holding them accountable".
Sui's [Seal](https://docs.sui.io/sui-stack/seal/key-server-committee-ops)
gates threshold key servers with on-chain policies, and its committee keeps
"the same public key and object ID" across rotations (on testnet since March
2026). OpenZeppelin's own
[`ERC7984ObserverAccess`](https://docs.openzeppelin.com/confidential-contracts/api/token),
on Zama's fhEVM, lets each account "add an observer who is given access to
their transfer and balance amounts". StarkWare's privacy protocol for
Starknet ([eprint 2026/474](https://eprint.iacr.org/2026/474)) lets an
auditing entity decrypt a user's viewing key "upon legitimate regulatory
request", and its auditing entity "can be implemented as a threshold
encryption scheme with multiple parties" (section 9.1). Li, Feng, Ding and Ma
([arXiv 2608.15276](https://arxiv.org/abs/2608.15276)) describe "a threshold
view-key mechanism based on distributed key generation (DKG)" under legal
triggers, with a prototype on Ethereum Sepolia. What this SEP adds is a
deployment, not a primitive: these known techniques applied to OpenZeppelin's
auditor format on Stellar, adoptable on a live token without changing it,
with the trail on the token's own ledger.

## Security Concerns

The assumptions are: at most one malicious guardian; the discrete logarithm
and computational Diffie-Hellman problems are hard on Grumpkin; SHA-256
truncated to 128 bits is modeled as a random oracle, so the proofs are argued
in the random oracle model with soundness counted per hash query; X25519,
HKDF-SHA256 and ChaCha20-Poly1305 are secure with fresh ephemeral keys and
nonces; secrets come from a cryptographic random source; the ledger is the
broadcast channel and the clock; and the OpenZeppelin verifier is correct, so
that the auditor ciphertexts of an accepted transfer are well formed and its
proof binds `R_e = r_e*H` to an `r_e` its sender knows.

- **The RPC.** A guardian client reads the ledger through an RPC it may not
  authenticate. It MUST NOT release secret material (a dealing, a revealed
  DKG point, a proof-of-possession response) on the RPC's word alone: a
  lying RPC can show a redistribution, a complaint or a session that is not
  on chain and keep the answer. A conforming client answers only a DKG
  complaint the accuser authorized and complains only when the rounds the
  dealer authorized fail its check, taking as the signer both the
  transaction's source and an authorization entry with address credentials
  (Key ceremony, steps 3 and 4): an RPC can make up an event, not a
  guardian's signature, so a lying RPC together with one malicious guardian
  gets only the point that guardian already holds. The reference client also
  records the operator's approval with the cards it saw, reveals at most one
  point per epoch, and records each response before sending it. What still
  rests on the RPC is liveness: one that hides the authorized transactions
  keeps a real complaint from being answered (the dealer is decided against a
  day later) or from being filed (the honest guardian a malicious dealer
  cheated may end without a share of the key); an RPC serves transactions
  only within its retention window (about 7 days); and an account's signers
  are state the RPC reports, so a client that checks the address's own key
  takes a call authorized by another signer as unverified, and a lying RPC
  can make an honest dealer's round look that way: the ceremony stops
  (step 3), and nothing is revealed.
- **Collusion.** Two guardians who exchange shares or partials outside the
  contract can open every event under the key, and nothing on chain can see
  it; this SEP has no tracing (see Related work). Guardians SHOULD be separate
  organizations, with no reporting line between them, on separate machines.
  Guardians in different jurisdictions are harder to compel together, but
  every valid order then needs cooperation between courts; a deployment
  chooses which of the two risks it prefers.
- **Nobody holding the whole key cannot be proven from outside.** The protocol
  never needs `k`, but no public data shows that two guardians did not
  combine their shares.
- **Violations deter only the official channel.** `OutOfScope`, `WrongPoint`
  and `BadProof` are public, attributable records of what a guardian committed
  in its delivery. In this SEP a partial or a share leaked through a side
  channel is undetectable.
- **What an opening reveals.** This is OpenZeppelin's auditor format, not a
  choice of this SEP. The sender's channel gives the amount, the sender's
  balance right after the transfer and its new blinding; the recipient's
  channel gives the amount and the blinding of the transfer commitment. A
  balance sums up the sender's history. When sender and recipient are bound to
  the same `auditor_id`, one `S` opens both channels.
- **Reused `R_e`.** `S` opens every event that carries the same `R_e`.
  Wallets MUST draw a fresh `r_e` per operation, as the OpenZeppelin SDK does;
  neither the contract nor the reference review compares `R_e` across events.
- **Static Diffie-Hellman oracle.** A partial is `k_i*X` for a point `X`.
  Guardians answer only for the `R_e` of real transfers named in an approved
  warrant, at most 8 per warrant, and the sender of each such transfer knows
  `r_e` and could compute `k_i*R_e = r_e*K_i` alone. This is an argument from
  the knowledge soundness (extractability) of the transfer proof and the
  correctness of the on-chain verifier, not a proof: every point has a
  logarithm, so plain soundness would not be enough. It holds when the
  transfer is read from the RPC; a transfer read from an archive is checked
  for the sender's signature and `r_e_point` but not for its proof or result.
  Grumpkin's `q - 1` has divisors that help the attacks of Brown and Gallant
  (2004) and Cheon (2006), but they need chained queries, one approved
  warrant per step: about `2^121.8` operations with 1,000 warrants, against
  `2^126.6` for Pollard's rho.
- **Registry admin.** With the v0.8.0 registry the admin can re-grant
  `manager` and rotate the key away from the quorum, unless it renounces; the
  rotation is a public event, and a verifier MUST report a registry key that
  is not `K`. `Bound` mode removes this, but the #983 fix is not in an
  OpenZeppelin release. Transfers made before adoption stay readable by the
  old key.
- **Threshold proof of possession.** Its rounds and binding factors are those
  of RFC 9591, whose security rests on the published analyses of FROST (RFC
  9591, section 7), in the random oracle model, the 2022 one under the
  algebraic one-more discrete logarithm assumption; no proof covers the
  registry's challenge in place of `H2`,
  and instances of builds before this version keep 128-bit binding factors,
  which no proof covers. A nonce used twice reveals the share.
- **Sealed boxes.** ChaCha20-Poly1305 is not key-committing; every reader
  compares what it opened with an on-chain commitment.
- **Availability.** Publication depends on one honest guardian or the
  authority; `LATE` makes silence visible but publishes nothing. A bundle whose
  envelope opens for nobody is never published, so a violation inside it is
  never recorded.
- **Event retention.** The contract never reads the token. Guardians check
  each `R_e` through an RPC, which keeps events for a limited window (about 7
  days on testnet), so the issuer SHOULD archive the token's events with their
  signed transactions. An archive cannot prove that it is complete.
- **Open authority registration.** Any account can propose itself and open
  warrants that guardians then refuse; a flood slows guardian clients.
- **Revealing refused warrants.** `reveal_scope` is allowed for any warrant at
  its notice date, so a refused request can be made public.
- **Tipping off.** Before the notice date the order texts are sealed to the
  guardians and the authority, but a guardian must read the order to review
  it, so a dishonest guardian can still warn the target; no cryptography
  prevents that. The mitigation is the choice of guardians and their
  contractual and legal duties of secrecy. What stays public before the notice
  date: that a warrant exists, its authority, its timing (opened, expiry,
  notice date and any extension), the votes and deliveries, `scope_hash`,
  `legal_basis_hash` and `order_hash`, the sizes of the envelopes and boxes
  (the order payload is padded to 256-byte buckets), and that the boxes exist.
  After the notice date the text of a warrant never approved stays sealed; its
  commitment and votes still show that it was requested and who refused it.
- **Storage expiry.** Working entries expire after their TTL; publication
  after a long notice date may need `stellar contract restore` first.
- **Shares at rest.** A share is only as safe as its guardian's machine.
  Guardian clients SHOULD encrypt shares at rest.
- **Redistribution.** The contract cannot erase a share: a guardian that left
  and kept its share, with any other share of the same generation that was
  not erased, still gives `k` and opens every transfer under `K`, past and
  future, since `K` does not change; the protocol only asks guardians to
  erase old shares, and erasing a file is a best effort (an SSD, a snapshot,
  a backup or a synced folder may keep a copy): an implementation SHOULD keep
  shares encrypted at rest, so that such copies stay sealed. Any two current guardians can replace the third without
  its consent or the issuer's; the proposal and the approval are public
  events, but this version has no public delay before the dealings. A
  cancelled redistribution revokes nothing: two new guardians that received
  good subshares from two dealers hold `k` between them. An approved
  redistribution holds new warrants and warrant votes until it ends: after
  the second approval, up to three dealings and two confirmations each open a
  new window, so the hold is at most `6 * DKG_STEP_WINDOW + 1` seconds
  (518,401 s) if someone calls `reshare_timeout` as soon as a window closes;
  a later step, before anyone has cancelled, is still accepted. With two guardians suspended
  nothing can be redistributed. The first confirmation
  fixes `D`, so a dealer that sends a good subshare to the first new
  guardian to confirm and a bad one to another can stall each attempt, with
  no accomplice; choosing dealers that stay keeps a leaving dealer from
  doing it, not a staying one; all three new guardians must confirm. The
  contract does not tie a card's X25519 key to its address: a client that
  deals to a card naming a current guardian with another key hands two
  points of its line to whoever holds that key. The subshares stay on chain
  sealed to the cards' keys, so from generation 2 on a guardian's X25519
  secret recomputes its share of every generation it held with that key, and
  a refresh with the same cards does not protect against its theft. A wrong
  subshare stalls a redistribution and cannot change `K`, since the contract
  computes every `K'_i` from the checked `b0` and the public `b1`; there
  is no complaint round, so a stalled redistribution blames nobody and ends by
  `reshare_timeout`. There is no proof of knowledge of `c_j`: a `b1` whose
  logarithm the dealer does not know only stalls the redistribution. What a
  departed guardian saw while in the set stays known to it.
- **Not covered.** Clawback and auditor-side disclosure proofs (D-auditor)
  take the auditor key as a private witness of one prover, so they are not
  available under a quorum key; mixed mode keeps them under another
  `auditor_id`. The reference implementation has had an internal adversarial
  review, not an external audit.

## Test Vectors

Every vector below is in the reference implementation's repository. The
deterministic files come from fixed public seeds; the testnet files come from
real testnet transfers encrypted by the OpenZeppelin SDK. Where both the Rust
contract tests and the TypeScript tests read a file, they read the same
bytes. The files are in the
[Warrant repository](https://github.com/otavioturatti/warrant/tree/main/test-vectors).

| File | Content | Checked by |
|---|---|---|
| [`test-vectors/INSECURE/sep-v1.json`](https://github.com/otavioturatti/warrant/blob/main/test-vectors/INSECURE/sep-v1.json) | Seed `warrant/sep-v1`: the four challenge transcripts with their preimages, a full DKG (coefficients, commitments, proofs of knowledge, sealed shares with their ephemeral keys and nonces, `K`, `K_i`, shares), Lagrange coefficients, partials and `S` from every pair, the authority key and proof, deliveries, a scope (hash, payload, envelope), a bundle (hash, payload, envelope), and a threshold proof of possession (the message, the RFC 9591 binding factors, `R`, `c`, the partials and `s`) | `test/sep/sep-draft.test.ts` |
| [`packages/core/test/vectors/contract-v1.json`](https://github.com/otavioturatti/warrant/blob/main/packages/core/test/vectors/contract-v1.json) | the contract's byte encodings (contexts, proof of knowledge, authority proof, `scope_hash`, `bundle_hash`), written by the contract's Rust test kit | Rust and TypeScript tests |
| [`packages/core/test/vectors/dleq-v1.json`](https://github.com/otavioturatti/warrant/blob/main/packages/core/test/vectors/dleq-v1.json) | scalar multiplications, and DLEQ proofs (one valid, six invalid) | Rust and TypeScript tests |
| [`packages/core/test/vectors/delivery-v1.json`](https://github.com/otavioturatti/warrant/blob/main/packages/core/test/vectors/delivery-v1.json) | the delivery proof alone, over an arbitrary 32-byte context: one valid case and five invalid ones | Rust and TypeScript tests |
| [`packages/core/test/vectors/pop-v2.json`](https://github.com/otavioturatti/warrant/blob/main/packages/core/test/vectors/pop-v2.json) | the RFC 9591 binding factors, `R`, the #983 challenge, partial responses (valid and invalid) and the aggregate | Rust and TypeScript tests |
| [`packages/core/test/vectors/rfc9591-e5.json`](https://github.com/otavioturatti/warrant/blob/main/packages/core/test/vectors/rfc9591-e5.json) | RFC 9591's own vectors for `compute_binding_factors` (Appendix E.5, FROST(secp256k1, SHA-256)), which the same code reproduces given that ciphersuite's context string, encodings and order | Rust and TypeScript tests |
| [`packages/core/test/vectors/pop-v1.json`](https://github.com/otavioturatti/warrant/blob/main/packages/core/test/vectors/pop-v1.json) | the same for the 128-bit binding factors of the builds before this version | Rust and TypeScript tests |
| [`packages/core/test/vectors/reshare-v1.json`](https://github.com/otavioturatti/warrant/blob/main/packages/core/test/vectors/reshare-v1.json) | a redistribution of the shares of a fixed key: its `K_i`, and for each dealer set the dealers' `b0` and `b1` with the `K'_i` the contract computes (a case whose `b0` do not interpolate `K`, and one whose `B1` is the identity, are refused); the seal `info` of a subshare; a new guardian's proof of possession of its share with its `reshare_ctx` | Rust and TypeScript tests |
| [`test-vectors/INSECURE/testnet-quorum-key-id0.json`](https://github.com/otavioturatti/warrant/blob/main/test-vectors/INSECURE/testnet-quorum-key-id0.json) | a real testnet transfer encrypted by the OpenZeppelin SDK to a DKG key; every pair of shares opens it exactly as the SDK's `auditTransfer` does with the whole key | TypeScript differential tests; Rust contract tests |
| [`test-vectors/INSECURE/testnet-single-key.json`](https://github.com/otavioturatti/warrant/blob/main/test-vectors/INSECURE/testnet-single-key.json) | a single auditor key split 2-of-3; every pair opens a real transfer as `auditTransfer` does | TypeScript differential tests |
| [`test-vectors/INSECURE/testnet-mixed.json`](https://github.com/otavioturatti/warrant/blob/main/test-vectors/INSECURE/testnet-mixed.json) | mixed mode: a compliance key opens only its side of a transfer | TypeScript differential tests |

Files under `test-vectors/INSECURE` publish test secrets on purpose; no key in
them protects anything. `sep-v1.json` is deterministic: running
`npx tsx packages/core/scripts/make-sep-vectors.ts` writes the same bytes, and
the generator is
[`packages/core/test/sep-vectors.ts`](https://github.com/otavioturatti/warrant/blob/main/packages/core/test/sep-vectors.ts).
`npm run test:sep` checks that the committed file is what it writes, verifies
every value in it with the implementation, and checks that every function,
type, event, error, constant and domain string in this document matches the
contract.

Values to check an implementation against, from `sep-v1.json`:

```
network_id (testnet passphrase)
  cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd472
WARRANT_DKG_POK_V1 challenge of dealer 1          aa6240be599d64600b7c24b81218cde0
WARRANT_DELIVERY_V1 challenge of guardian 1       831b17ed26cdaa8c7a06f1d232a2266a
lambda_1 for {1, 3}
  183227397098d014dc2822db40c0ac2ecbc0b548b438e5469e10460b6c3e7ea5
K
  1d0ffad8399c6b791a813011eeb0931601fbfdfe5c1831e5bfa0229afaf9a8c412e0b1a2b45833bf5c84a2fe25fc630fbf457a9ae9e52812d27193203a767d53
S, from any pair
  1fe40a2f22bc3024d763d1e86677d9792c164458496e83eb87bc8fce2321a020265aaa80ab3dd888472094063eecaa929fdd260f03d31b7a378532aab77781d8
scope_hash (2 items)
  04e5a891042edd24b0cd673a0cba1a24b539ec8b13fab70ba3770d002e51a272
bundle_hash (warrant 1, guardian 1)
  86a7a3867af529265254859abc474ddc93b54968675575e229465a6f8f196b77
rho_1, rho_3 of the proof of possession (signers {1, 3})
  2f47ad2b7a0787ccc4b0ca3f4de51143d7c9957b1357563dfccd91cee213b001
  0aad9e536f8b67af42f9eb3b3a883e4f93b4a8ae38dd15534da76e2790334113
R of the proof of possession
  24fe1ff5dd6a1eb4eba92793f08640063a4b28ee0e141e961894075e77e0594115d0b2d4c11aac8b21ab2b8b8a8d41bf38c3d1be67cf168a153c1ed7ecf1c762
```

## Implementations

- **Warrant** (reference implementation, MIT):
  [github.com/otavioturatti/warrant](https://github.com/otavioturatti/warrant).
  The quorum contract is `contracts/warrant` (soroban-sdk 30.0.0), deployed
  from the pinned build `warrant-dec20`: commit
  `892ad3b98304b891a829207dd5eeec6608b63d3f`, wasm SHA-256
  `a5717a3635d6e7a557902ba7db95d5293c50e7622ebeca2cb332845fc6d5a880`
  (`deployments/warrant-wasm.json`; CI rebuilds it from the commit and
  compares the hash). The guardian, authority and verifier clients are
  TypeScript (`packages/core`, `packages/guardian`, `packages/cli`,
  `packages/tools`).
- A testnet instance of that build, in `Bound` mode on a registry of the
  #983 fix: `CBKEBEFBST7EUXEHB7LH2KEBD562YTZMGDB6NYI2EAGVFNX5LWNZ2NBQ` (three
  guardian processes make the key and its threshold proof of possession; the
  response that completes the proof and writes `K` to the registry is
  [645c1ade...](https://stellar.expert/explorer/testnet/tx/645c1ade0597d8f85553d3d4b555082df5ddd8502b366094617dabb56ee06d9d)).
  The same build ran on testnet the `V080` mode on a token, registry and
  verifier byte-identical to Remura's mainnet wasm, with a full warrant, an
  extension, `LATE`, a `WrongPoint` violation and `challenge_item` checking a
  delivery proof on chain
  (`CAN5N2NQ2PRRLRYGJHPOQ3RXD4P2FMJVHSRKZFS52NRCCHTXV7RURGKF`), and a
  redistribution of the shares
  (`CAZGCHWEPMA6OCZCUJSAEUNOMCYKCBVIUIBOWWRSFFVPTY3YWYDCKCEI`); earlier
  builds ran the proof of possession with a blamed guardian and a key
  ceremony through a published trail. Those runs are in the repository's
  `docs/EVIDENCE.md`.
- The reference instance of that build, in `V080` mode on auditor id 21:
  `CAFPJRJYGR6D45QQ7LWYAJKHOA5NOY5OBACZ3GLJEDBH45A2DM6LLKIX`, whose key
  three people made, each on their own computer
  ([7031d319...](https://stellar.expert/explorer/testnet/tx/7031d3198cb586676cc36e4bf53b6baf53069c75b52c11d38a87b50b7d4001f9)).
- Status: testnet only. In every recorded run but the key ceremonies, the
  first warrant and the guardian swap of the reference instance, whose three guardians are three
  people on their own computers, the three guardians were three accounts on
  one machine, so the runs show the protocol, not independent operators. No
  external audit.

## Changelog

- `v0.0.1`: Initial draft, with Warrant as the reference implementation.
- `v0.0.2`: The threshold proof of possession takes the binding factors of
  RFC 9591, section 4.4, full size (hash functions of FROST(secp256k1,
  SHA-256), context string `WARRANT-FROST-grumpkin-SHA256-v1`), instead of
  128-bit challenges under `WARRANT_POP_BINDING_V1`; `sep-v1.json` follows
  (four transcripts, 32-byte `rho`), and the reference implementation is the
  build that does it. Nonces SHOULD come from `nonce_generate` of RFC 9591,
  section 4.1, as the reference signer's do.
- `v0.0.3`: `legal_basis_hash` and `order_hash` are order commitments under
  `WARRANT_ORDER_TEXT_V1` with a fresh salt, no longer the plain SHA-256 of
  the text; the texts reach the guardians in boxes under
  `WARRANT_ORDER_TEXT_BOX_V1`, one per guardian and one for the authority,
  and those of an approved warrant become public with their salts at the
  notice date; the text of a warrant never approved stays sealed. A guardian approves
  only after its own box opens and matches. The contract is unchanged: both
  values were always opaque 32 bytes.
- `v0.0.4`: Redistribution of the shares with the same key:
  `propose_reshare`, `vote_reshare`, `post_reshare_dealing` (with
  `b0` equal to the dealer's `K_j`), `confirm_reshare` and
  `reshare_timeout`; generations of shares (`generation`,
  `generation_info`, `departed_at`), warrants, endorsements and extension
  votes bound to their generation; subshares sealed under
  `WARRANT_RESHARE_V1`, bound to the new generation; each confirmation
  proves possession of the new share (`WARRANT_RESHARE_POK_V1`); no warrant
  opening or vote once a redistribution is approved (a proposal with one
  approval holds nothing; extensions and endorsements are never held), and a
  warrant of an earlier generation is no longer decided; only approved
  warrants with a delivery due block a proposal or its second approval, read
  from a list written at the approval; `RESHARE_COOLDOWN` after a proposal
  cancelled with one approval; suspensions kept by address, with an event
  for an address that left; extensions record their generation; errors 63
  to 75 (59 to 62 are left for another extension). `confirm_dkg` and
  `dkg_timeout` refuse a key that the shares revealed in answer to
  complaints would leave to one guardian (`dkg_failed`, and epoch + 1
  starts), and a verifier checks the revealed shares.
- `v0.0.5`: Changes from the audit of Dec 18 and the verification of Dec 20.
  In the contract: silence in
  the proof of possession keeps a signer out of the next session only, a
  wrong partial stays on record in `PopState.faulted`, and a session never
  keeps out so many guardians that fewer than `THRESHOLD` may commit. A
  guardian that has not voted may join an approved warrant until its expiry
  (also after two deliveries, one of which may open nothing), two deliveries
  serve a warrant (it no longer blocks a redistribution), and `warrant_late` names the approvers that never
  delivered (`undelivered`). `dkg_timeout` disqualifies the silent guardians
  at once. `publish_delivery` accepts a bundle up to `MAX_BUNDLE_ITEMS` and
  checks it item by item. Every redistribution vote is an event
  (`reshare_vote`), and a proposal whose second approval, by another
  guardian, was held by a warrant with a delivery due costs its proposer no
  `RESHARE_COOLDOWN`: `vote_reshare` returns `false` and records only that
  (`Reshare.held`, event `reshare_held`), so the exemption no longer depends
  on the moment of the cancellation. A redistribution vote names the cards
  it approves (`cards_hash`, under `WARRANT_RESHARE_CARDS_V1`; error
  `CardsMismatch`, 76). A bundle of more than `MAX_BUNDLE_ITEMS` items stays
  unpublishable, a limit stated in `publish_delivery`, and a saboteur can
  delay the proof of possession, a limit stated in `pop_restart`. For
  guardian clients: stay in a proof-of-possession session while one's
  commitment stands alone, answer when the set closes, and withdraw the
  commitment with `pop_restart` when the window ends first; deal only in a
  redistribution its operator proposed, approved or agreed to, to exactly
  the cards it saw, and refuse a card that
  gives a current guardian's address another X25519 key; answer a DKG
  complaint only when the accuser authorized it (as the transaction's source
  or in an authorization entry with address credentials), never one of one's
  own, and reveal at most one point per epoch; complain only when the round 1
  and round 2 the dealer authorized, in either form, fail the check too, and
  against a round authorized in a form the client cannot verify neither
  complain nor confirm, and say, naming the dealer, that a key made without
  this guardian must not be used;
  record each
  proof-of-possession response, with its session and signer set, and erase
  the nonces before sending it; the first confirmation of a redistribution
  chooses dealers that stay. Security Concerns gain the RPC a client does not
  authenticate, and the shares from generation 2 on, which the X25519 key of
  a guardian's card opens again. The reference implementation changed too,
  without changing this specification: its guardian client checks the
  instance's token, registry and auditor id against the chain, stays in a
  proof-of-possession session, in a run that waits, while its commitment
  stands alone and withdraws it by restarting the session when the window
  ends, confirms an archived transfer on Horizon (also one sent inside a
  fee bump), refuses a
  secret file in clear text in an encrypted folder, and shows what it
  decides on and asks before it approves a warrant, an extension or a
  redistribution by command; its verifier no longer counts a fact it
  could not check as `ok`, and fails unpinned, gate and bench builds; the
  sealed-records example proves knowledge of each record's `r`.
