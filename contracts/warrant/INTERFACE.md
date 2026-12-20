# Warrant contract: public interface

Source: `contracts/warrant/src` (soroban-sdk 30.0.0, `#![no_std]`, target `wasm32v1-none`).
Build: `stellar contract build` in `contracts/warrant` (stellar-cli 30.0.1).
Test: `cargo test --release` (130 tests, among them proptest state-machine runs, the GLV checks against num-bigint, the threshold proof of possession against the real #983 registry wasm, the binding factors against RFC 9591's test vectors (Appendix E.5) and a transcript written from RFC 9380 and RFC 9591, and the vectors shared with packages/core; 7 more are ignored by default: the six cost runs in wasm, one of them over many proof-of-possession sessions (`WARRANT_COST_SAMPLES`, 36 by default), one of the redistribution of the shares, one of the largest bundle a publication accepts and one of held approvals joined with the largest bundle, and the vector writer). Differential tests against arkworks: `cargo test --release` in contracts/warrant-diff. `cargo clippy --all-targets -- -D warnings`, `cargo fmt --check`. Costs in wasm, metered as on chain: `stellar contract build`, then `cargo test --release cost -- --ignored --nocapture`. Line coverage of the contract code (test modules excluded), measured with cargo-llvm-cov 0.9.4 at commit 46f5217, before lib.rs was split into modules: 96.2% (pop.rs 97.7%, lib.rs 98.2%) (`cargo llvm-cov --release --ignore-filename-regex "src/test/" --summary-only`); the lines left are derive code in types.rs and defensive branches. Testnet evidence of the current build `warrant-dec20`: three guardian processes and the proof of possession in `evidence/testnet-pop-guardians-dec20.json`, the redistribution in `evidence/testnet-reshare-dec20.json`, a DKG complaint in `evidence/testnet-dkg-complaint-dec20.json` and the setup of both one-day deadlines in `evidence/testnet-dkg-deadlines-setup-dec20.json`, each with its `.log`, and the live `npm run demo -- --full` in `fixtures/demo` (the last runs; the earlier ones of that day end in `-dec20-second` and `-dec20-first`, with their demos in `evidence/testnet-demo-live-dec20-second.json` and `-dec20-first.json`); of `warrant-dec18`, the same names ending in `-dec18`, and the live demo in `evidence/testnet-demo-live-dec18.json`. Testnet evidence of the redistribution of the shares (guardian 3 replaced by a guardian 4, same key, separate processes; on the build pinned as `warrant-reshare`): `evidence/testnet-reshare.json` and `.log`, written by `packages/guardian/test/e2e/reshare.ts`. Testnet evidence of the build `warrant-rfc9591` (binding factors of RFC 9591): `npm run demo:pop` in `evidence/testnet-pop-rfc9591.json` and `.log`, three guardian processes in `evidence/testnet-pop-guardians-rfc9591.json` and `.log`, and the guardian guides in Portuguese from `init` to the published trail in `evidence/testnet-guide-cycle-rfc9591.json` and `.log`. Testnet evidence of the build `warrant-phase4` (the #983 registry, the threshold proof of possession with a blamed guardian, one warrant, costs): `evidence/testnet-pop.json` and `.log`, written by `npm run demo:pop -- --record`; the same run on the phase 3 build: `evidence/testnet-pop-phase3.json` and `.log`. The proof of possession run by three guardian processes with the guardian command: `evidence/testnet-pop-guardians.json` and `.log`; with a signer that goes silent and `pop_restart`: `evidence/testnet-pop-silent.json` and `.log`. Testnet evidence of phase 2 (extension, complaint, finalize_key, OutOfScope, challenge_item, reject, LATE): `evidence/testnet-phase2.json` and `.log`, written by `packages/guardian/test/e2e/network-gaps.e2e.ts`.

The contract has no admin and no upgrade path. Everything below is fixed for the life of an instance, except who the three guardians are: a redistribution of the shares (section 3) gives the same key to a new set, or new shares to the same set.

Shared encodings live on both sides and are checked against each other:

| Rust (contract) | TypeScript (`@warrant/core`) |
|---|---|
| `src/proofs.rs`: contexts, `scope_hash`, `bundle_hash`, Schnorr check | `packages/core/src/wire.ts`, `proofs.ts` (`proveSchnorr`, `provePok`) |
| `src/grumpkin.rs`: point decoding and arithmetic; `src/glv.rs`: GLV split of scalars | `packages/core/src/group.ts` |
| `src/reshare.rs`: Lagrange constants over the dealer set, `K'_i = K + i*B1` | `packages/core/src/reshare.ts`; test `vectors::reshare_vectors_from_typescript` reads `packages/core/test/vectors/reshare-v1.json` |
| (opaque bytes on chain) | `packages/core/src/sealing.ts`: shares and envelopes |
| test `vectors::write_contract_vectors` writes `packages/core/test/vectors/contract-v1.json` | `packages/core/test/wire.test.ts` checks it |

A client can also ask the contract itself: `scope_hash(scope, salt)` and `bundle_hash(id, guardian, items)` are read functions. The testnet cycle (`npm run gate:cycle`) checks every hash it sends this way.

## 1. Constants

| Name | Value | Meaning |
|---|---|---|
| `GUARDIANS` | 3 | guardians per instance, indexed 1, 2, 3 in constructor order |
| `THRESHOLD` | 2 | approvals, rejections, endorsements and extension votes needed |
| `MAX_ITEMS` | 8 | items in a scope (an honest delivery bundle has one item per scope event) |
| `MAX_ENVELOPE` | 16384 | bytes in a scope or delivery envelope |
| `MAX_BUNDLE_ITEMS` | 53 | items in a published delivery bundle: as many 308-byte items as a `MAX_ENVELOPE` envelope carries, so that a bundle larger than any scope is still published and checked |
| `MAX_SHARE_CIPHERTEXT` | 256 | bytes in one encrypted DKG share or redistribution subshare (a sealed 32-byte share is 92) |
| `INSTANCE_TTL` | 518400 ledgers (about 30 days) | every write keeps the instance at least `INSTANCE_TTL_THRESHOLD` (259200, about 15 days) and extends it to this |

Persistent entries have one of two lifetimes, chosen at deployment (`InstanceOptions.ttl`, in ledgers, capped by the network's maximum):

* **trail** (default `u32::MAX`, that is the network maximum): what accountability rests on: the DKG record, the group key and its proof of possession, the generations of shares, the redistributions and their dealings, authorities, warrants, revealed scopes, published deliveries (the published record keeps the bundle hash, not the envelope), violations, applied extensions;
* **working** (default 518,400 ledgers, about 30 days; at least 17,280, about a day, and never above trail): data that only matters until it is used: DKG dealings with their sealed shares, the list of approved warrants with deliveries due, the scope envelope, delivery envelopes before publication, extension requests and pending votes, proof-of-possession sessions and the nonces they used. Every read or write that uses a working entry renews it.

An entry that expires is archived, not deleted: anyone can restore it (`stellar contract restore`), so a short working TTL never loses a record, it only moves the rent to whoever needs the entry again. The instance is extended to `INSTANCE_TTL` on every write (extending it also pays rent for the wasm). Run `stellar contract extend` on the instance if it must outlive 30 days without calls.

## 2. ScVal encodings of the types

Standard `#[contracttype]` rules:

* struct: `ScMap` with `ScSymbol` keys **sorted** by name.
* enum without data: `ScVec([ScSymbol(name)])`, for example `["Optional"]`.
* `Option<T>`: `ScVoid` for `None`, the value itself for `Some`.
* `BytesN<k>` and `Bytes`: `ScBytes`. `u32`: `ScU32`. `u64`: `ScU64`. `Address`: `ScAddress`.

Points are 64 bytes, `be(x) || be(y)` on Grumpkin (the SDK's encoding). The identity and non-canonical or off-curve encodings are refused (`InvalidPoint`).

```
GuardianCard   { address: Address, x25519: BytesN<32> }
Guardian       { address: Address, x25519: BytesN<32>, suspended: bool, suspended_in: Option<u32> }
Profile        { name: Symbol, min_notice: u64, max_notice: u64, max_extension: u64, grace: u64,
                 public_trail: bool }          (durations in seconds)
RegistryMode   = V080 | Bound
TtlConfig      { trail: u32, working: u32 }          (ledgers)
InstanceOptions { mode: RegistryMode, ttl: TtlConfig }
Config         { registry: Address, auditor_id: u32, profile: Profile, mode: RegistryMode, ttl: TtlConfig }

DkgPhase       = Collecting | Confirmed | Failed
EncryptedShare { to: u32, ciphertext: Bytes }
Dealing        { a0: BytesN<64>, a1: BytesN<64>, pok: BytesN<48>, shares: Vec<EncryptedShare> }
ComplaintOutcome = Open | DealerFault | ShareRevealed
Complaint      { by: u32, against: u32, filed_at: u64, outcome: ComplaintOutcome,
                 share: Option<BytesN<32>> }          (share: f_against(by), revealed by the accused)
DkgStatus      { epoch: u32, phase: DkgPhase, posted: Vec<u32>, shared: Vec<u32>, confirmed: Vec<u32>,
                 complaints: Vec<Complaint>, disqualified: Vec<u32>, updated_at: u64 }
                 (updated_at: ledger time of the last change, for `dkg_timeout`)
GroupKey       { epoch: u32, key: BytesN<64>, verification: Vec<BytesN<64>>, in_registry: bool, rotated: bool }
                 (verification[i-1] = K_i)
PopCommitment  { guardian: u32, d: BytesN<64>, e: BytesN<64> }
PopResponse    { guardian: u32, s: BytesN<32> }
PopState       { epoch: u32, session: u32, opened_at: u64, commitments: Vec<PopCommitment>,
                 signers: Vec<u32>, r: Option<BytesN<64>>, c: Option<BytesN<32>>,
                 responses: Vec<PopResponse>, blamed: Vec<u32>, faulted: Vec<u32>, done: bool }
                 (blamed: kept out of this session; faulted: wrong partials on record for the epoch)
KeyProof       { c: BytesN<32>, s: BytesN<32>, r: BytesN<64> }
KeyPossessionProof { c: BytesN<32>, s: BytesN<32> }          (the #983 registry's type)

AuthorityState = Pending | Active
Authority      { key: BytesN<64>, x25519: BytesN<32>, label_hash: BytesN<32>, state: AuthorityState,
                 approvals: Vec<u32>, generation: u32 }
                 (approvals: indices in the set of `generation`; endorsements from an earlier set do not count)

EventRef       { tx_hash: BytesN<32>, event_index: u32 }
ScopeItem      { event: EventRef, r_e: BytesN<64> }
DeliveryItem   { event: EventRef, r_e: BytesN<64>, u: BytesN<64>, v: BytesN<64>, proof: BytesN<80> }
Decision       = Pending | Approved | Rejected
Warrant        { authority: Address, epoch: u32, generation: u32, scope_hash: BytesN<32>, legal_basis_hash: BytesN<32>,
                 opened_at: u64, expires_at: u64, original_notice_at: u64, notice_at: u64,
                 approvals: Vec<u32>,
                 rejections: Vec<u32>, decision: Decision, delivered: Vec<u32>, published: Vec<u32>,
                 revealed_at: Option<u64>, late_flagged_at: Option<u64> }
                 (generation: the generation of shares current at opening; its indices and K_i
                 are the ones votes, deliveries, violations and challenge_item use)
Delivery       { bundle_hash: BytesN<32>, envelope: Bytes, delivered_at: u64 }
RevealedScope  { items: Vec<ScopeItem>, salt: BytesN<32>, revealed_at: u64 }
ViolationKind  = OutOfScope | WrongPoint | BadProof
Violation      { guardian: u32, kind: ViolationKind, event: EventRef, slot: u32, recorded_at: u64 }
Extension      { order_hash: BytesN<32>, previous_notice_at: u64, new_notice_at: u64,
                 approvers: Vec<u32>, recorded_at: u64, generation: u32 }
                 (approvers sorted ascending: indices of generation `generation`, the one
                 current when the extension applied)
ExtensionVote  { guardian: u32, new_notice_at: u64, order_hash: BytesN<32>, generation: u32 }
ExtensionRequest { new_notice_at: u64, order_hash: BytesN<32>, requested_at: u64 }
WarrantState   = Open | Approved | Delivered | Rejected | Expired | Late | Revealed | Published
WarrantStatus  { id: u32, state: WarrantState, decision: Decision, notice_at: u64,
                 late_after: Option<u64>, approvals: Vec<u32>,
                 rejections: Vec<u32>, delivered: Vec<u32>, published: Vec<u32>,
                 unpublished: Vec<u32>, extensions: u32, violations: u32 }

Generation     { generation: u32, guardians: Vec<Guardian>, verification: Vec<BytesN<64>>, started_at: u64,
                 ended_at: Option<u64>, reshare: Option<u32>, dealers: Vec<u32> }
                 (verification[i-1] = K_i of this generation; reshare: the redistribution that
                 made it, None for generation 1; guardians: live for the current generation)
ResharePhase   = Voting | Dealing | Completed | Cancelled
Reshare        { id: u32, generation: u32, new_guardians: Vec<GuardianCard>, phase: ResharePhase,
                 approvals: Vec<u32>, held: bool, dealt: Vec<u32>, dealers: Vec<u32>, confirmed: Vec<u32>,
                 proposed_at: u64, updated_at: u64, verification: Vec<BytesN<64>> }
                 (generation: the one redistributed; dealers: the set D, fixed by the first
                 confirmation; confirmed: indices into new_guardians; verification: K'_1..K'_3
                 over D, computed by the first confirmation, empty before it)
ReshareDealing { b0: BytesN<64>, b1: BytesN<64>, shares: Vec<EncryptedShare> }
                 (b0 = k_j*H = K_j, b1 = c_j*H, shares: s_j(i) sealed to new guardian i)
```

`event_index` is the position of the token's `transfer` event inside its transaction: the last component of the SDK's event id `ledger-txhash-op-event`.

All times are ledger timestamps (Unix seconds, the ledger close time).

## 3. Functions that write

"Auth" names the address whose `require_auth` the call needs. "Guardian" means one of the three constructor addresses; a guardian's index is its 1-based position. Checks run in the order listed, so the first failing one gives the error.

### `__constructor(registry: Address, auditor_id: u32, guardians: Vec<GuardianCard>, profile: Profile, options: InstanceOptions)`

* exactly 3 cards, distinct addresses, distinct X25519 keys that are not zero and not one of the low-order points of Curve25519 (a shared secret with them is fixed or zero, so nobody could seal a share to that guardian), else `BadGuardians` (13);
* `min_notice <= max_notice`, else `BadProfile` (38);
* `ttl.working >= 17280` and `ttl.trail >= ttl.working`, else `BadTtl` (44).
* Starts DKG epoch 1 (`Collecting`) and warrant ids at 1.
* `mode = V080` (the OpenZeppelin v0.8.0 registry): the registry admin must call `registry.grant_role(warrant, "manager", admin)` so the contract may write the key. Until then the last `confirm_dkg` emits `key_pending` and `finalize_key` writes it later.
* `mode = Bound` (the registry with the fix for OpenZeppelin issue #983, wasm/oz-983): the registry's manager calls `registry.bind_auditor(auditor_id, warrant, manager)` once. From then on only this contract can register or rotate the key of that id, and only with a Schnorr proof of possession, which the guardian quorum produces without anyone holding the key (`pop_commit`, `pop_respond`).

There is no sunset and no drand any more: a profile has no sunset policy and `open_warrant` takes no sunset date.

### DKG (Joint-Feldman, 2-of-3, over Grumpkin)

`post_dkg(epoch: u32, guardian: Address, a0: BytesN<64>, a1: BytesN<64>, pok: BytesN<48>)`
Auth `guardian`. Round 1: `A_j0 = a_j0*H`, `A_j1 = a_j1*H`, and the Schnorr proof of knowledge of `a_j0`, **checked on chain** (about 130M instructions; the limit is 400M).
Errors, in the order the code checks them: `NotGuardian` 1, `WrongEpoch` 14 (not the current epoch), `DkgClosed` 15, `AlreadyPosted` 2, `Disqualified` 57 (left out by `dkg_timeout`), `InvalidPoint` 4, `BadProof` 11.
Event `dkg_round1`.

`post_dkg_shares(epoch: u32, guardian: Address, shares: Vec<EncryptedShare>)`
Auth `guardian`. Round 2: `f_j(i)` sealed to guardian `i`'s X25519 key (section 6), one entry for each other guardian; a copy to oneself is allowed (2 or 3 entries). `to` in 1..3, no repeats, ciphertext 1..256 bytes.
Errors: 1, 14, 15, 57, `NotPosted` 16 (round 1 missing), `AlreadyPosted` 2, `BadShares` 18.
Event `dkg_round2`.

`confirm_dkg(epoch: u32, guardian: Address)`
Auth `guardian`. The guardian has read every `dealing(epoch, j)` of a dealer still qualified, opened its share (or taken the one revealed in answer to its complaint), and checked `f_j(i)*H == A_j0 + i*A_j1` (`verifyShare` in core). Nobody confirms while a complaint is open, and a disqualification voids the confirmations made before it. Once every guardian that is not a disqualified dealer has confirmed, the phase becomes `Confirmed` and the contract computes, over the qualified dealers only, `K = sum A_j0` and `K_i = K + i * sum A_j1`. In `V080` mode it writes K to the registry for `auditor_id`: `rotate_key` when the id already has a key (`get_key` succeeds), `register_key` otherwise, with this contract as operator; if the registry refuses, nothing in the registry changes, `key_pending` is emitted, and `finalize_key` retries. In `Bound` mode it stores K and opens proof-of-possession session 1. If the shares revealed in answer to complaints would let one guardian compute k alone (below), no key is made: the phase becomes `Failed`, `dkg_failed` is emitted and epoch + 1 starts.
Errors: 1, 14, 15, `DkgIncomplete` 3 (a guardian not disqualified has not posted round 1 or round 2), `AlreadyConfirmed` 17, `ComplaintOpen` 48.
Events `dkg_confirmed`; on the last, `key_set` or `key_pending` (V080) or `pop_session` (Bound), or `dkg_failed` when the key is refused.

`complain(epoch: u32, guardian: Address, against: u32)`
Auth `guardian`. The share from `against` did not verify (or did not open). One complaint per (by, against) pair and epoch, only after `against` posted round 2 and only before the complainer confirms: a guardian can no longer stall the DKG by complaining again and again. The epoch goes on.
Errors: 1, 14, 15, `NotGuardian` 1 (`against` not 1..3, or oneself), `DkgIncomplete` 3, `AlreadyConfirmed` 17, `AlreadyComplained` 45.
Event `dkg_complaint`.

`answer_complaint(epoch: u32, guardian: Address, by: u32, share: BytesN<32>)`
Auth `guardian` (the accused dealer). Reveals `f_guardian(by)` in clear. The contract checks `share*H == A_0 + by*A_1` against the dealer's round 1 (a share `>= n` counts as wrong). If it holds, the outcome is `ShareRevealed`: the revealed share is the right one, the complainer uses it, and nobody is blamed (the sealed share cannot be checked on chain, so the contract cannot tell an honest complaint about an unreadable or wrong sealed share from a false one). If not, `DealerFault`: the dealer is disqualified and its commitments leave K and every K_i.
Errors: 1, 14, 15, `NoComplaint` 46 (no open complaint for that pair), `NotPosted` 16 (the accused dealer's round 1 is missing; checked after `NoComplaint`).
Event `dkg_blame`; `dkg_failed` when fewer than 2 dealers stay qualified (the epoch fails and epoch + 1 starts).

`resolve_complaint(epoch: u32, by: u32, against: u32)`
No auth. After `DKG_ANSWER_WINDOW` (86,400 s) without an answer, decides the complaint as `DealerFault`.
Errors: 14, 15, `NoComplaint` 46, `AnswerWindowOpen` 47.
Events as `answer_complaint`.

A dealer that sealed an unreadable or wrong share but reveals the right one is not caught: the outcome is `ShareRevealed`, the complainer gets the share in clear and the key is made. The outcome says only that the revealed share verifies; it blames neither side. A share of 0 is a valid share (`0 <= share < n`).

A revealed share is public, and guardian `m` holds its own polynomial and `f_j(m)` from every dealer `j`: a revealed `f_j(i)` with `i != m` gives it the line `f_j`, hence `a_j0`. Before making the key, `confirm_dkg` and `dkg_timeout` refuse it when, for some guardian `m`, every qualified dealer `j != m` has a `ShareRevealed` complaint against it by a guardian other than `m` (then `m` alone holds `k`). With three guardians this happens when a disqualified guardian's complaint was answered by a qualified dealer (the other qualified dealer then holds that guardian's share), or when two guardians complained against each other and both were answered (the third holds `k`). `answer_complaint` and `resolve_complaint` never make the key. A malicious guardian can bring this about on purpose in every epoch, with no limit on the number of epochs, so it can keep the instance from ever having a key; every step is a public complaint, and the remedy is another instance without that guardian.

`dkg_timeout(epoch: u32) -> Vec<u32>`
No auth. A guardian that goes silent must not hold the key back forever: when the epoch has not changed for `DKG_STEP_WINDOW` (86,400 s, measured from `updated_at`) and no complaint is open, it disqualifies the guardians that are holding it up, all at once, and returns them (when that fails the epoch, every one of them is on record in `dkg_status`, `dkg_timeout` and `dkg_failed`, whatever its index). Those are the guardians not disqualified that have not posted round 1; if all posted, those that have not posted round 2; if both rounds are complete, those that have not confirmed, unless two already confirmed, in which case the key is made from the confirmations there are (a disqualified dealer's commitments leave K and every K_i, as with `DealerFault`), or refused as in `confirm_dkg` when the revealed shares would let one guardian compute k alone. With fewer than 2 dealers left the epoch fails and epoch + 1 starts. A guardian disqualified this way can no longer post in that epoch.
Errors: 14, 15, `DkgActive` 56 (the window has not passed), `ComplaintOpen` 48.
Event `dkg_timeout` (silent, key_made); `dkg_failed` when fewer than 2 dealers stay qualified or the key is refused; on a key, the events of the last `confirm_dkg`.

The guardian command recomputes its share over the dealers that are still qualified when the key comes out, so a disqualification that lands between its reading of the status and its `confirm_dkg` does not leave it with a share that does not match K_i.

`finalize_key(epoch: u32) -> BytesN<64>`
No auth. Writes the confirmed key of `epoch` to the registry; registry errors propagate (for example when the `manager` role is still missing). In `Bound` mode the complete proof of possession must exist.
Errors: `DkgIncomplete` 3 (no confirmed key for that epoch), `KeyAlreadySet` 12, `NoPopProof` 55.
Event `key_set`.

### Threshold proof of possession (`Bound` mode)

The #983 registry accepts K only with a Schnorr proof `(c, s)`: `c = SHA-256("openzeppelin/confidential-token/v1:auditor-key-possession" || strkey(registry) || be32(auditor_id) || K || R)` and it recomputes `R = s*H - c*K` (c read as a 256-bit integer). Two guardians produce it in two rounds, FROST style, with this contract as the message board (section 5 has the transcript):

`pop_commit(epoch: u32, guardian: Address, d: BytesN<64>, ee: BytesN<64>)`
Auth `guardian`, not suspended and not kept out of the open session (`blamed`, see `pop_restart`). Round 1: `D_i = d_i*H` (`d`), `E_i = e_i*H` (`ee`, so named in the code because `e` is the contract's `Env`) with fresh secret nonces (the TypeScript signer draws them with `nonce_generate` of RFC 9591, section 4.1); `D_i` and `E_i` must differ. The second commitment fixes the signer set {a, b}, the binding factors `rho_i` of RFC 9591, section 4.4 (full-size scalars: `rho_i = H1(K || H4(msg) || H5(be256(a) || D_a || E_a || be256(b) || D_b || E_b) || be256(i))`, `msg = TAG || strkey(registry) || be32(auditor_id)`, contextString `WARRANT-FROST-grumpkin-SHA256-v1`; docs/PROTOCOL.md, section 9; `warrant-phase3` and `warrant-phase4` used 128-bit factors), `R = sum (D_i + rho_i*E_i)` and the registry challenge `c`; the signers, `R` and `c` are stored in `pop_state`. A nonce point used before (in any session) is refused.
Errors, in the order the code checks them: 1, `Suspended` 22, `WrongMode` 49, `PopNotOpen` 50 (no open session), `Blamed` 53, `PopNotOpen` 50 (the signer set is already fixed), `NotSigner` 51 (this guardian already committed in the session), `InvalidPoint` 4, `NonceReused` 52.
Events `pop_commit`; on the second, `pop_challenge` (signers, R, c).

`pop_respond(epoch: u32, guardian: Address, s: BytesN<32>) -> bool`
Auth `guardian`, one of the two signers. Round 2: `s_i = d_i + rho_i*e_i + lambda_i*c*k_i mod n`, `lambda_i = j/(j - i)`. The contract checks `s_i*H == D_i + rho_i*E_i + c*lambda_i*K_i` (one 6-term MSM over GLV halves). A wrong partial returns `false`, emits `pop_fault`, puts the guardian in `faulted` for the rest of the epoch and opens a new session without it. The second valid partial gives `s = s_a + s_b mod n`; the contract checks `s*H - c*K == R`, stores the proof, and calls `register_key` (or `rotate_key` when the id has a key) on the registry with `KeyPossessionProof { c, s }`.
Errors: 1, 22, 49, 50, `NotSigner` 51 (not a signer of this session, or already answered).
Events `pop_response` or `pop_fault`; on success `pop_complete` and `key_set`.

`pop_restart(epoch: u32)`
No auth. A new session when the current one has not finished after `POP_SESSION_TIMEOUT` (3,600 s, from the session's opening, or from the moment its signer set was fixed). When one signer responded in the session and the other did not, the silent one is blamed (event `pop_silent`) and sits out the next session only: it cannot hold every session, and silence proves nothing for good (it looks the same as an outage, and the second signer chose when the set closed). With no response at all nobody is blamed.
Who may commit in a session (`blamed` lists the others): every guardian except those in `faulted` and a signer silent in the session before, but never so few that fewer than two remain: the silence is dropped first, and when the faults alone would leave one guardian (two wrong partials, so an honest guardian at fault, outside the threat model) nobody is kept out. `faulted` stays on record either way.
Errors: 49, 50, `PopSessionActive` 54.
Events `pop_silent` (per silent signer), `pop_session`. `pop_silent` names every signer that did not answer, also one whose silence the floor above drops (it may commit in the next session); who sits out is `pop_state(epoch).blamed`, not the events.

### Authorities

`propose_authority(authority: Address, key: BytesN<64>, pop: BytesN<48>, x25519: BytesN<32>, label_hash: BytesN<32>)`
Auth `authority`. `key = a*H` is the authority's Grumpkin key (deliveries are encrypted to it); `pop` proves possession of `a`, **checked on chain** (about 129M instructions). `x25519` receives the sealed scopes and bundles. `label_hash` is SHA-256 of a human label kept off chain.
Errors: `AuthorityExists` 20, `InvalidPoint` 4, `BadProof` 11, `BadX25519` 58 (zero or a low-order point: nothing could be sealed to it).
Event `authority_proposed`.

`approve_authority(guardian: Address, authority: Address)`
Auth `guardian`, not suspended. Two endorsements of guardians not suspended make the authority `Active`: the endorsement of a guardian suspended later no longer counts.
Endorsements carry the generation of shares: those of an earlier set do not count. Never held by a redistribution.
Errors: 1, `Suspended` 22, `UnknownAuthority` 19, `AuthorityActive` 39, `AlreadyVoted` 7.
Events `authority_approval`; on the second, `authority_active`.

### Warrants

`open_warrant(authority: Address, scope_hash: BytesN<32>, legal_basis_hash: BytesN<32>, envelope: Bytes, notice_at: u64, expires_at: u64) -> u32`
Auth `authority`, which must be proposed (`Pending` is enough). Returns the warrant id (1, 2, ...).
Rules: `now < expires_at <= notice_at`; `min_notice <= notice_at - now <= max_notice`. The warrant records the current generation of shares.
Nothing about an opened warrant is stored outside its own entries: a warrant enters the list a redistribution reads only when two guardians approve it.
Errors: `UnknownAuthority` 19, `KeyNotSet` 5 (no key in the registry yet), `ReshareActive` 64 (a redistribution approved by two guardians is in progress), `EnvelopeTooLarge` 36, `BadTimes` 23.
Event `warrant_opened`.

`approve(id: u32, guardian: Address)`
Auth `guardian`, not suspended. The guardian must have endorsed the authority (in the current generation of shares), unless the authority is already `Active`. So a guardian's first approval of a new authority's warrant is two transactions: `approve_authority`, then `approve`. Two approvals of guardians not suspended set `decision = Approved`: the vote of a guardian suspended while the warrant was pending no longer counts, so the two guardians left still decide it.
A guardian that has not voted may also approve a warrant that is already `Approved`, until `expires_at`, also after two deliveries: it joins the approvers and may deliver. So an approver that never delivers, or delivers a bundle that opens nothing (the contract cannot tell; the authority checks each partial when it arrives), cannot hold the warrant alone (the warrant was already authorized by two; each delivery still carries its commitment, its proof and its trail). A joining approval emits only `warrant_vote`; while fewer than two guardians delivered, it puts the warrant back in the list of warrants with deliveries due until its delivery (after two deliveries the warrant is served, and a guardian that joins holds no redistribution).
Votes are stored by index and never cross a change of the guardian set: none while an approved redistribution runs (a proposal with one approval holds nothing), and a warrant still undecided when its generation ended is not decided (the authority opens it again for the new set). The second approval puts the warrant in the list of approved warrants with deliveries due; the last delivery due takes it out.
Errors: 1, 22, `UnknownWarrant` 6, `ReshareActive` 64, `EarlierGeneration` 74, `AlreadyDecided` 25 (rejected), `Expired` 24 (now > expires_at), `AlreadyVoted` 7 (approved or rejected before), `AuthorityNotApproved` 21.
Events `warrant_vote` (approve = true); on the second, `warrant_approved`.

`reject(id: u32, guardian: Address)`
Same checks as `approve` except the authority rule; a decided warrant takes no rejection (`AlreadyDecided`). Two rejections of guardians not suspended set `decision = Rejected`.
Events `warrant_vote` (approve = false); on the second, `warrant_rejected`.

`deliver(id: u32, guardian: Address, bundle_hash: BytesN<32>, envelope: Bytes)`
Auth `guardian`, not suspended. Only a guardian that approved (before or after the decision), once, on an approved warrant of the current generation of shares, not after `expires_at`. Two deliveries serve the warrant: it no longer holds a redistribution, even if an approver never delivered. `bundle_hash` commits to the items (section 5); `envelope` is the sealed bundle (section 6). The contract does **not** check the delivery proofs here: the items are sealed, and checking them would need the event and its `R_e` in clear before the notice date. The authority checks them off chain at once; the commitment makes them public at notice, and from then on anyone can check each one on chain with `challenge_item`.
Errors: 1, 22, 6, `NotApproved` 8, `EarlierGeneration` 74 (the warrant was opened in an earlier generation: the guardian now at that index holds a share of another one), `NotApprover` 9, `AlreadyDelivered` 10, `Expired` 24, `EnvelopeTooLarge` 36.
Event `delivery_committed`.

`request_extension(id: u32, new_notice_at: u64, order_hash: BytesN<32>)`
Auth: the warrant's `authority`. The court asks to move the notice date to `new_notice_at` under a new order; `order_hash`, like `legal_basis_hash` in `open_warrant`, is opaque to the contract; the clients put there the salted commitment `SHA-256("WARRANT_ORDER_TEXT_V1" || salt (32) || utf8(text))` of the order's text, which stays off chain, sealed to each guardian until the notice date (section 6). Same bounds as a vote (below). A request with other parameters replaces the pending one and clears its votes; the same request again keeps them.
Never held by a redistribution: a court's extension order stays effective during one.
Errors: `UnknownWarrant` 6, `AlreadyDecided` 25, `Expired` 24, `ExtensionNotAllowed` 27.
Event `extension_requested`.

`extend(id: u32, guardian: Address, new_notice_at: u64, order_hash: BytesN<32>)`
Auth `guardian`, not suspended. Votes for the authority's pending request, repeating its `new_notice_at` and `order_hash`. Two votes from guardians not suspended with the **same** parameters apply it at once; a guardian's new vote replaces its previous pending one; the request and the pending votes are cleared when an extension applies. Allowed only while `now < notice_at`, with `new_notice_at > notice_at`, `new_notice_at <= original_notice_at + max_extension`. A rejected warrant, or a pending one past its expiry, cannot be extended.
Votes carry the generation of shares: a vote of an earlier set does not pair with one of the current set, and is dropped. Never held by a redistribution.
Errors: 1, 22, 6, `AlreadyDecided` 25, `Expired` 24, `ExtensionNotAllowed` 27, `ExtensionNotRequested` 41 (no pending request, or other parameters).
Events `extension_vote` (first vote) or `notice_extended` (second matching vote).

`reveal_scope(id: u32, scope: Vec<ScopeItem>, salt: BytesN<32>)`
No auth: whoever holds the scope (a guardian or the authority). From the effective `notice_at` on, once.
Errors: `NoPublicTrail` 35, 6, `AlreadyRevealed` 28, `NoticeNotReached` 26, `TooManyItems` 30, `ScopeMismatch` 29.
Event `scope_revealed`.

`publish_delivery(id: u32, guardian: u32, items: Vec<DeliveryItem>)`
No auth; `guardian` is an index. After the reveal, once per delivered guardian. `items` must hash to that guardian's `bundle_hash`. Items are never refused for their content: an item whose `event` is not in the revealed scope is an `OutOfScope` violation; an item whose event is in the scope but whose `r_e` differs is a `WrongPoint` violation. Any violation is stored and suspends the guardian (it can no longer vote, endorse, extend or deliver; its votes already cast stay on record but stop counting in decisions still pending). Nor is a bundle refused for its size, up to `MAX_BUNDLE_ITEMS` (what an envelope can carry): a guardian that commits to more items than any scope holds is published and checked item by item, so it cannot make its own bundle unpublishable. Above `MAX_BUNDLE_ITEMS` it can: the envelope is opaque to the contract, so a guardian can commit to more items than an envelope of standard layout carries (54 items, 53 of them copies of one, take about 1.2 KB compressed); such a bundle is refused (`TooManyItems`), any 53 of its items do not match the commitment (`BundleMismatch`), and an out-of-scope item in it is never recorded (verification of Dec 20, N3; section 10). The largest bundle accepted, 53 items all outside an 8-event scope, records 53 violations and emits 16,044 bytes of contract events in the wasm cost test (`joining_held_approvals_and_the_largest_bundle_fit_the_limits_in_wasm`: 16.0M instructions, 41,028 bytes written), against the network's 16,384 a transaction: a margin of 340 bytes, about one item. The event sizes are fixed, so it always fits today; a lower network limit would make exactly that bundle unpublishable (section 10).
Errors: 35, 6, `ScopeNotRevealed` 31, `NoDelivery` 32, `AlreadyPublished` 33, `TooManyItems` 30 (more than `MAX_BUNDLE_ITEMS`), `BundleMismatch` 34.
Events one `scope_violation` per bad item, `guardian_suspended` (first violation of that guardian), `delivery_published`.

`challenge_item(id: u32, guardian: u32, slot: u32) -> bool`
No auth; anyone, once guardian `guardian`'s bundle is published. Checks the delivery proof of item `slot` (section 5) against `K_i` of the warrant's key epoch and generation of shares, the authority's key `A`, and the item's own `R_e` and event. Returns `true` when it verifies. A proof that does not verify is stored as a `BadProof` violation and suspends the guardian, like `OutOfScope` and `WrongPoint`. Cost: about 238M to 246M instructions in the wasm cost test (61% of the 400M limit), with GLV (section 5); 253.7M on testnet for a valid proof in `npm run demo -- --full` (recorded in `fixtures/demo`).
Errors: 35, 6, `NoDelivery` 32 (bundle not published), `NoSuchItem` 42, `AlreadyChallenged` 43 (that item is already a `BadProof` violation).
Events `item_checked` (always); when invalid also `scope_violation` (kind `BadProof`) and `guardian_suspended` (first violation of that guardian).

`flag_late(id: u32)`
No auth. Records once that the warrant is LATE: public trail, approved, scope not revealed and `now > notice_at + grace`.
Errors: 35, 6, `AlreadyFlagged` 40, `NotLate` 37.
Event `warrant_late`: the guardians whose delivery is not published (`unpublished`) and the approvers that never delivered (`undelivered`).

### Redistribution of the shares (same key)

The same `K` goes to a new set of three guardians (or new shares to the same three, a proactive refresh); the registry is not called. Section 15 of docs/PROTOCOL.md gives the reasons.

`propose_reshare(guardian: Address, new_cards: Vec<GuardianCard>) -> u32`
Auth `guardian`, a current guardian, not suspended. Three cards with the constructor's rules. Returns the redistribution id (1, 2, ...); the proposal counts as the proposer's approval and holds nothing until a second guardian approves.
Errors: 1, 22, `KeyNotSet` 5 (no key in the registry yet), `ReshareActive` 64, `ReshareCooldown` 75 (this guardian's last proposal was cancelled with one approval, and no other guardian's approval of it was held by a warrant, less than `RESHARE_COOLDOWN`, 7 days, ago), `BadGuardians` 13, `WarrantsPending` 65 (an approved warrant, not expired, with a delivery still due from an approver not suspended). The contract reads only the warrants two guardians approved, from a persistent list written at the approval: an undecided warrant does not block and is not read, since any account can open one.
Event `reshare_proposed`.

`vote_reshare(guardian: Address, id: u32, cards_hash: BytesN<32>) -> bool`
Auth `guardian`, a current guardian, not suspended. The vote names the cards it approves: `cards_hash = SHA-256("WARRANT_RESHARE_CARDS_V1" || be32(id) || be32(3) || 3 x (strkey(address) || x25519))` over the proposal's cards in order (`reshareCardsHash` in packages/core/src/wire.ts); any other value is refused (`CardsMismatch`), so an approval given for the cards an RPC showed never counts for other cards (verification of Dec 20, N5). Two approvals of guardians not suspended move the redistribution to `Dealing`; from then on `open_warrant`, `approve` and `reject` are refused (`ReshareActive`) until it completes or is cancelled. Approvals are counted at this vote: a later suspension does not undo them. Returns `true` when the approval is recorded. While an approved warrant has a delivery due (the `WarrantsPending` condition of `propose_reshare`), the approval that would start the dealing is not recorded and the call returns `false`: the proposal records only that a second approval was held (`held`), which spares its proposer the cooldown if it is cancelled, and the window of `reshare_timeout` does not move. The guardian approves again once no warrant holds. (Before the verification of Dec 20 this approval was refused with `WarrantsPending` and left no trace, so the cooldown was judged at the cancellation, a moment the caller of `reshare_timeout` chooses.)
Cost in the wasm cost tests: 1.4M instructions for the second approval, 1.5M for one held by a warrant.
Errors: 1, 22, `UnknownReshare` 66, `AlreadyDecided` 25, `ReshareClosed` 67, `CardsMismatch` 76, `AlreadyVoted` 7.
Events `reshare_vote` on every recorded vote; `reshare_approved` on the second counted approval; `reshare_held` for an approval held by a warrant.

`post_reshare_dealing(id: u32, guardian: Address, b0: BytesN<64>, b1: BytesN<64>, shares: Vec<EncryptedShare>)`
Auth `guardian`, a current guardian j, not suspended, once. The dealing is kept with the trail. `b0 = k_j*H` must be `K_j` of the current generation; `b1 = c_j*H`; `shares`: `s_j(i) = k_j + c_j*i mod q` sealed to new guardian i (section 6), one box for each of the three, at most `MAX_SHARE_CIPHERTEXT` bytes.
Errors: 1, 22, 66, `ReshareNotApproved` 73, 67, `AlreadyPosted` 2, `InvalidPoint` 4, `BadDealing` 68, `BadShares` 18.
Event `reshare_dealing` (with b0, b1 and the boxes).

`confirm_reshare(id: u32, new_guardian: Address, dealers: Vec<u32>, pok: BytesN<48>)`
Auth `new_guardian`, one of the three new guardians, once. `dealers`: the set D of current guardians whose subshares it checked (`s_j(i)*H == b0_j + i*b1_j`) and combined, two or three that dealt, any order. The first confirmation fixes D and computes `B1 = sum lambda_j*b1_j` and `K'_i = K + i*B1` for i = 1, 2, 3 (Lagrange coefficients at 0 modulo q; `KeyMismatch` if `sum lambda_j*b0_j != K`, a sanity check, or if B1 or a `K'_i` is the point at infinity); the others must name the same set. `pok` is a Schnorr proof of possession of `k'_i` against `K'_i` (domain `WARRANT_RESHARE_POK_V1`, context in section 5). The third confirmation starts the next generation with those `K'_i` and the new guardians: each guardian that left gets `departed_at`, a suspension follows its address (also one recorded after it left), and `K` and the registry stay unchanged. Measured in the wasm: the first confirmation 130M instructions with D = {1, 2}, 129M with {2, 3}, 132M with {1, 2, 3}, 194M with {1, 3}; the second and third 124M to 130M each.
Errors: 66, 73, 67, `NotNewGuardian` 70, `AlreadyConfirmed` 17, `BadDealerSet` 69, `KeyMismatch` 72, `BadProof` 11.
Events `reshare_confirmed`; on the third, `reshare_completed`.

`reshare_timeout(id: u32)`
No auth. Once the redistribution has not changed for `DKG_STEP_WINDOW` (86,400 s), it is cancelled; the current generation stays. A proposal cancelled with one approval keeps its proposer from proposing again for `RESHARE_COOLDOWN` (604,800 s), unless another guardian's approval of it was held by a warrant with a delivery due (`held`, see `vote_reshare`): then the proposer is not the one keeping the proposal open. The exemption rests on that record only, never on whether a warrant holds at the cancellation, which whoever calls this chooses: a proposer that approves a warrant itself and cancels its own lone proposal while its delivery is due still waits the cooldown.
Errors: 66, 67, `ReshareWindowOpen` 71.
Event `reshare_cancelled`.

## 4. Read functions

| Signature | Returns, errors |
|---|---|
| `config() -> Config` | |
| `guardians() -> Vec<Guardian>` | index i is element i - 1 |
| `epoch() -> u32` | current DKG epoch |
| `dkg_status(epoch: u32) -> DkgStatus` | `WrongEpoch` 14 if the epoch never started |
| `dealing(epoch: u32, dealer: u32) -> Dealing` | `NotPosted` 16 |
| `group_key() -> GroupKey` | key of the last confirmed epoch, with the K_i of the current generation of shares; `KeyNotSet` 5 before any |
| `authority(authority: Address) -> Authority` | `UnknownAuthority` 19 |
| `warrant(id: u32) -> Warrant` | `UnknownWarrant` 6 |
| `warrant_count() -> u32` | ids run 1..=count |
| `envelope(id: u32) -> Bytes` | sealed scope; 6 |
| `status(id: u32) -> WarrantStatus` | phase by the ledger clock, see below; 6 |
| `delivery(id: u32, guardian: u32) -> Delivery` | `NoDelivery` 32 |
| `scope(id: u32) -> RevealedScope` | `ScopeNotRevealed` 31 |
| `published(id: u32, guardian: u32) -> Vec<DeliveryItem>` | `NoDelivery` 32 when not published |
| `violations(id: u32) -> Vec<Violation>` | 6 |
| `extensions(id: u32) -> Vec<Extension>` | 6 |
| `extension_votes(id: u32) -> Vec<ExtensionVote>` | pending votes; 6 |
| `extension_request(id: u32) -> Option<ExtensionRequest>` | the authority's pending request; 6 |
| `scope_hash(scope: Vec<ScopeItem>, salt: BytesN<32>) -> BytesN<32>` | encoding check |
| `bundle_hash(id: u32, guardian: u32, items: Vec<DeliveryItem>) -> BytesN<32>` | encoding check |
| `generation() -> u32` | current generation of shares; 0 before the key |
| `generation_info(generation: u32) -> Generation` | `UnknownGeneration` 63 |
| `reshare_state(id: u32) -> Reshare` | `UnknownReshare` 66 |
| `active_reshare() -> Option<Reshare>` | the redistribution in progress (voting or dealing) |
| `reshare_dealing(id: u32, dealer: u32) -> ReshareDealing` | `NotPosted` 16 |
| `departed_at(who: Address) -> Option<u64>` | when an address left the guardian set in a redistribution |

`status(id).state`:

1. `decision = Rejected`: `Rejected`.
2. `decision = Pending`: `Expired` if `now > expires_at`, else `Open`.
3. `decision = Approved` and revealed: `Published` if at least one delivery exists and all are published, else `Revealed`.
4. `decision = Approved`, not revealed: `Late` if the profile has a public trail and `now > notice_at + grace`; else `Delivered` with 2 deliveries; else `Approved`.

`late_after = notice_at + grace` (absent without public trail). `unpublished` lists delivered guardians whose bundle is not yet published. A delivery that is never published, also one from a guardian that joined after two deliveries (joining stays open until `expires_at`), keeps the warrant `Revealed`, never `Published`; `unpublished` names it, and `flag_late` repeats it in `warrant_late` while the scope is sealed. Nothing opens and nothing is held: two deliveries serve the warrant.

## 5. Proofs, contexts and commitments

All hashes are SHA-256. `be32` is a 4-byte big-endian integer. `strkey` is the 56-character ASCII address (`G...` or `C...`). There are no separators.

```
challenge(domain, ctx, P_1..P_k) = first 16 bytes of
    SHA-256( be32(len(domain)) || domain || be32(len(ctx)) || ctx || P_1 || ... || P_k )

instance  = network_id (32 bytes, SHA-256 of the network passphrase) || strkey(contract)
dkg ctx   = instance || be32(epoch)                     (DkgParams.ctx in core)
pok ctx   = dkg ctx || be32(dealer)                     (core's deal() appends the dealer)
authority = instance || strkey(authority address)
reshare   = instance || be32(redistribution id) || be32(new generation) || be32(new index) || strkey(new guardian)
            (core's reshareCtx)
delivery  = instance || be32(warrant id) || tx_hash || be32(event_index) || R_e
            (the delivery proof appends be32(guardian index), as core's deliverPartial does)
```

Schnorr proof (DKG proof of knowledge, domain `WARRANT_DKG_POK_V1`; authority proof of possession, domain `WARRANT_AUTHORITY_POP_V1`; a new guardian's proof of possession of its share in `confirm_reshare`, domain `WARRANT_RESHARE_POK_V1`, produced by `proveNewShare` in core):
`proof = c (16) || z (32)`, valid iff `z < n` and `c == challenge(domain, ctx, [H, X, z*H - c*X])`. Produce it with `proveSchnorr(domain, x, X, ctx)` or `provePok` in core.

Delivery proof (domain `WARRANT_DELIVERY_V1`, 80 bytes): `U = t*H`, `V = k_i*R_e + t*A`; produced by `deliverPartial(i, k_i, R_e, A, deliveryCtx(...))`, checked by `verifyDelivery` off chain and by `challenge_item` on chain. `proof = c (16) || z1 (32) || z2 (32)`, valid iff `z1, z2 < n` and `c == challenge(domain, ctx, [H, K_i, U, V, R_e, A, T1, T2, T3])` with `T1 = z1*H - c*K_i`, `T2 = z2*H - c*U`, `T3 = z1*R_e + z2*A - c*V`.

On chain each `z` is split with GLV (`src/glv.rs`): Grumpkin's endomorphism `phi(x, y) = (BETA*x, y)` equals multiplication by `LAMBDA` (a cube root of unity mod n), and `z = z' + LAMBDA*z''` with both halves below 2^127. Each `T` is then one multi-scalar multiplication over 128-bit scalars (Straus, one table, one inversion): 3 x 128 doublings instead of 3 x 256. The earlier check without GLV measured 412.7M instructions on testnet, above the limit; this one measures about 246M at most.

Commitments:

```
scope_hash  = SHA-256( "WARRANT_SCOPE_V1" || salt (32) || be32(n)
                       || n x ( tx_hash (32) || be32(event_index) || R_e (64) ) )
bundle_hash = SHA-256( "WARRANT_BUNDLE_V1" || be32(warrant id) || be32(guardian index) || be32(n)
                       || n x ( tx_hash || be32(event_index) || R_e || U (64) || V (64) || proof (80) ) )
```

`n` is the number of real items (padding exists only inside envelopes). In TypeScript: `scopeHash(items, salt)`, `bundleHash(id, guardian, items)`.

## 6. Sealed bytes (off-chain convention, `packages/core/src/sealing.ts`)

The contract stores these as opaque bytes. The format below is what the gate cycle and `@warrant/core` use; the guardian command must use the same.

```
box      = eph_pub (32) || nonce (12) || ChaCha20-Poly1305(ciphertext || tag (16))
           key = HKDF-SHA256(ikm = X25519(eph, recipient), salt = eph_pub || recipient_pub, info), AAD = info
envelope = u8(1) || u8(count) || count x box(data key, 92 bytes) || nonce (12) || ciphertext || tag (16)
```

| What | `info` | Recipients (slot order) | Payload |
|---|---|---|---|
| DKG share from dealer j to i | `"WARRANT_DKG_SHARE_V1" \|\| dkg ctx \|\| be32(j) \|\| be32(i)` | guardian i (single box) | `f_j(i)` as 32 bytes big-endian |
| scope envelope (`open_warrant`) | `"WARRANT_SCOPE_ENVELOPE_V2" \|\| instance \|\| authority strkey \|\| legal_basis_hash \|\| scope_hash` | guardians 1, 2, 3, then the authority | `encodeScope(items, salt)`: `be32(n) \|\| 8 x 100-byte slots \|\| salt` |
| bundle envelope (`deliver`) | `"WARRANT_BUNDLE_ENVELOPE_V1" \|\| instance \|\| be32(id) \|\| be32(guardian)` | the authority, then guardians 1, 2, 3 | `encodeBundle(items)`: `be32(n) \|\| 8 x 308-byte slots` |
| redistribution subshare from dealer j to new guardian i (`post_reshare_dealing`) | `"WARRANT_RESHARE_V1" \|\| instance \|\| be32(id) \|\| be32(new generation) \|\| be32(j) \|\| be32(i)` | new guardian i (single box) | `s_j(i)` as 32 bytes big-endian |
| court order text (off chain: the instance file's `sealedDocuments`) | `"WARRANT_ORDER_TEXT_BOX_V1" \|\| instance \|\| authority strkey \|\| commitment \|\| be32(r)` | one box each: guardian r = 1, 2, 3, and the authority's own copy, r = 0 | `encodeOrderText(salt, text)`: `salt (32) \|\| be32(len) \|\| utf8(text)`, zero-padded to a multiple of 256 bytes |

The scope envelope's info names the warrant's authority and legal basis: an envelope copied into a warrant of another account, or under another legal basis, does not open, and the guardians refuse that warrant. Payloads are padded to 8 slots so envelope sizes do not reveal how many events a warrant covers. Court order texts (the legal basis and extension orders) never go on chain: the contract holds their commitment, and the boxes above, one per recipient, travel in the instance file until the authority publishes text and salt at the notice date (`publishedDocuments`), when anyone recomputes the commitment; the text of a warrant never approved stays sealed unless the authority publishes it on purpose (`--unapproved`). Guardian X25519 keys are in `guardians()`, the authority's in `authority(addr).x25519`. Each bundle is sealed to the authority and the three guardians, but never readable by a guardian together with another guardian's partials before notice: see docs/THREAT_MODEL.md on why bundles are not sealed to the other guardians for opening.

## 7. Events

Topics are `[Symbol(name), topic fields...]`; the data is a map of the remaining fields (sorted symbol keys, as structs).

| Name | Topics after the name | Data |
|---|---|---|
| `dkg_round1` | epoch: u32, dealer: u32 | a0, a1, pok |
| `dkg_round2` | epoch, dealer | shares: Vec<EncryptedShare> |
| `dkg_confirmed` | epoch, guardian: u32 | (empty) |
| `dkg_complaint` | epoch | by, against |
| `dkg_blame` | epoch | by, against, outcome: ComplaintOutcome, share: Option<BytesN<32>> |
| `dkg_failed` | epoch | disqualified: Vec<u32>, next_epoch |
| `dkg_timeout` | epoch | silent: Vec<u32>, key_made: bool |
| `pop_session` | epoch | session, key |
| `pop_commit` | epoch | session, guardian, d, e |
| `pop_challenge` | epoch | session, signers, r, c |
| `pop_response` | epoch | session, guardian, s |
| `pop_fault` | epoch | session, guardian, s |
| `pop_complete` | epoch | session, c, s |
| `pop_silent` | epoch | session, guardian |
| `key_set` | epoch | auditor_id: u32, key: BytesN<64>, rotated: bool |
| `key_pending` | epoch | key |
| `authority_proposed` | authority: Address | key, x25519, label_hash |
| `authority_approval` | authority | guardian: u32 |
| `authority_active` | authority | approvers: Vec<u32> |
| `warrant_opened` | id: u32 | authority, scope_hash, legal_basis_hash, expires_at, notice_at |
| `warrant_vote` | id | guardian, approve: bool |
| `warrant_approved` | id | approvers |
| `warrant_rejected` | id | rejecters |
| `delivery_committed` | id | guardian, bundle_hash |
| `extension_vote` | id | guardian, new_notice_at, order_hash |
| `notice_extended` | id | order_hash, previous_notice_at, new_notice_at, approvers |
| `warrant_late` | id | notice_at, unpublished: Vec<u32>, undelivered: Vec<u32> |
| `scope_revealed` | id | items: u32 |
| `delivery_published` | id | guardian, items: u32, violations: u32 |
| `scope_violation` | id | guardian, kind: ViolationKind, event: EventRef, slot: u32 |
| `extension_requested` | id | new_notice_at, order_hash |
| `item_checked` | id | guardian, slot, valid: bool |
| `guardian_suspended` | guardian: u32 (0: the address has left the set) | address: Address, warrant: u32 |
| `reshare_proposed` | id: u32 | generation, proposer: u32, new_guardians: Vec<Address> |
| `reshare_vote` | id | guardian: u32 |
| `reshare_held` | id | guardian: u32 |
| `reshare_approved` | id | approvers: Vec<u32> |
| `reshare_dealing` | id | dealer: u32, b0, b1, shares: Vec<EncryptedShare> |
| `reshare_confirmed` | id | guardian: u32, dealers: Vec<u32> |
| `reshare_completed` | id | generation, dealers, verification: Vec<BytesN<64>>, departed: Vec<Address> |
| `reshare_cancelled` | id | generation |

## 8. Errors

| Code | Name | Code | Name |
|---|---|---|---|
| 1 | NotGuardian | 21 | AuthorityNotApproved |
| 2 | AlreadyPosted | 22 | Suspended |
| 3 | DkgIncomplete | 23 | BadTimes |
| 4 | InvalidPoint | 24 | Expired |
| 5 | KeyNotSet | 25 | AlreadyDecided |
| 6 | UnknownWarrant | 26 | NoticeNotReached |
| 7 | AlreadyVoted | 27 | ExtensionNotAllowed |
| 8 | NotApproved | 28 | AlreadyRevealed |
| 9 | NotApprover | 29 | ScopeMismatch |
| 10 | AlreadyDelivered | 30 | TooManyItems |
| 11 | BadProof | 31 | ScopeNotRevealed |
| 12 | KeyAlreadySet | 32 | NoDelivery |
| 13 | BadGuardians | 33 | AlreadyPublished |
| 14 | WrongEpoch | 34 | BundleMismatch |
| 15 | DkgClosed | 35 | NoPublicTrail |
| 16 | NotPosted | 36 | EnvelopeTooLarge |
| 17 | AlreadyConfirmed | 37 | NotLate |
| 18 | BadShares | 38 | BadProfile |
| 19 | UnknownAuthority | 39 | AuthorityActive |
| 20 | AuthorityExists | 40 | AlreadyFlagged |
| | | 41 | ExtensionNotRequested |
| | | 42 | NoSuchItem |
| 44 | BadTtl | 43 | AlreadyChallenged |
| 45 | AlreadyComplained | 50 | PopNotOpen |
| 46 | NoComplaint | 51 | NotSigner |
| 47 | AnswerWindowOpen | 52 | NonceReused |
| 48 | ComplaintOpen | 53 | Blamed |
| 49 | WrongMode | 54 | PopSessionActive |
| | | 55 | NoPopProof |
| | | 56 | DkgActive |
| | | 57 | Disqualified |
| | | 58 | BadX25519 |
| 63 | UnknownGeneration | 69 | BadDealerSet |
| 64 | ReshareActive | 70 | NotNewGuardian |
| 65 | WarrantsPending | 71 | ReshareWindowOpen |
| 66 | UnknownReshare | 72 | KeyMismatch |
| 67 | ReshareClosed | 73 | ReshareNotApproved |
| 68 | BadDealing | 74 | EarlierGeneration |
| | | 75 | ReshareCooldown |
| | | 76 | CardsMismatch |

Codes 59 to 62 are left for another extension.

On the wire an error is `ScError::Contract(code)` (`Error(Contract, #code)` in the CLI and RPC diagnostics).

## 9. Guardian command on top of this interface

The guides already sent to guardians (`npm run guardian -- init --label`, `status`, `next --wait 15m`, `review <id>`, `approve <id>`, `reject <id>`) map to:

| Command | Calls |
|---|---|
| `init --label <name>` | creates the Stellar account and the X25519 key locally; prints the card `{address, x25519}` that goes into the constructor |
| `status` | `guardians()`, `epoch()`, `dkg_status(epoch)`, `group_key()`, `warrant_count()` and `status(id)` for recent ids |
| DKG (inside `next` or plain `npm run guardian`) | `post_dkg`, then `post_dkg_shares` once all three posted, then read `dealing(epoch, j)`, open and check the shares, `confirm_dkg` (or `complain`); a complaint against this guardian is answered with `answer_complaint`, its own unanswered complaint is decided with `resolve_complaint` after a day, a DKG stalled for a day by a silent guardian is moved on with `dkg_timeout`, and disqualified dealers are left out of its share (recomputed over the final dealer set when the key comes out) |
| `next --wait 15m` | waits for `warrant_opened` (or polls `warrant_count()`), returns the first warrant in state `Open` this guardian has not voted on |
| `review <id>` | `warrant(id)`, `envelope(id)`, open slot `index - 1` (the envelope is bound to the authority and the legal basis hash, section 6), check `scope_hash` and each `R_e` against the transfer event on chain (or in the event archive, for transfers older than the RPC keeps), the authority's name in the instance file, and the legal basis: its copy sealed to this guardian (section 6) must open and match `legal_basis_hash`; without the name, or with a copy that is missing, does not open or does not match, or with the text in the clear before the notice date, the review is not clean |
| `approve <id>` | if the authority is `Pending` and lacks this guardian's endorsement: `approve_authority`; then `approve`; once the warrant is `Approved`, compute the encrypted partials with the guardian's share, `bundle_hash` and the bundle envelope, and `deliver` |
| `reject <id>` | `reject` |
| `extend <id>` | reads `extension_request(id)`, opens this guardian's sealed copy of the new order and checks it against `order_hash`, and votes `extend` with exactly its parameters |
| `reshare --cards <c> --cards <c> --cards <c>` | `propose_reshare` with the three cards (the operator then writes them into the instance file: `npm run operator -- update-guardians`) |
| plain `npm run guardian` with a redistribution waiting for this guardian | shows who stays, leaves and joins, asks "Approve replacing the guardians? (y/n)", then `vote_reshare` and its dealing; `reshare <id>` shows the same and asks too (without a terminal it acts only with `--confirm` and that screen's code; in the dealing phase its yes records the agreement to deal instead of a vote) |
| redistribution (inside `next` or plain `npm run guardian`) | a current guardian, once it is approved: `post_reshare_dealing` with its share; a new guardian (after `init`, with the instance file): reads `reshare_dealing(id, j)`, opens and checks its subshares, keeps the new share apart (`reshare<id>.json`) and calls `confirm_reshare` with its proof of possession; once `generation()` advances, the new share replaces `share.json` and the old one is gone; a guardian that left has its share erased on its next run; `reshare_timeout` after a day without progress |
| Proof of possession, `Bound` mode (inside `next` or plain `npm run guardian`, once the key is confirmed) | `pop_proof(epoch)` and `pop_state(epoch)`; `pop_commit` with fresh nonces, saved to `pop-epoch<e>.json` before they are sent; `pop_respond` once two commitments fix the signer set; `pop_restart` when a session is older than an hour; a guardian left out by the contract is told so; the nonce file is deleted once the proof exists |

At notice, whoever holds the scope and bundles calls `reveal_scope` and `publish_delivery` for each delivered guardian; anyone may call `flag_late` once a warrant is `Late`, and `challenge_item` on any published item. The authority asks for an extension with `npm run authority -- extend <id> --notice <date or duration> --order-file <path>` (the order text in a file: `--order "<text>"` works for demos, but leaves the secret text in the shell history and the process list); the operator checks every published proof and challenges the invalid ones with `npm run operator -- challenge <id>`.

## 10. Known limits of this version

* 3 guardians, threshold 2, per instance. The guardians can change, keeping the key, by a redistribution of the shares, which any two current guardians can start without the third's consent or the issuer's; no DKG rerun after a key is confirmed (no new key inside an instance). A redistribution cannot erase old shares: a guardian that left and kept its share, with another old share of the same generation, still gives the key, for transfers past and future. No complaint round and no public delay in a redistribution: a bad subshare, or one new guardian offline, stalls it until `reshare_timeout`; with two guardians suspended nothing can be redistributed. An approved redistribution holds new warrants and warrant votes until it ends: at most 6 × 86,400 + 1 = 518,401 s (up to three dealings and two confirmations each open a new window) if someone calls `reshare_timeout` as soon as a window closes; a later step, before anyone has cancelled, is still accepted. A cancelled redistribution revokes nothing: two new guardians that received subshares from two dealers hold the key between them.
* Delivery proofs are checked on chain only after publication, item by item (`challenge_item`), not at `deliver`: at delivery the items are sealed, and checking them would put the event and its `R_e` on chain before the notice date, telling the target which transfer is under a warrant.
* No sunset: nothing opens by itself at a date (no drand time lock). The guardian review still refuses a warrant with a sunset on an instance of an older build.
* The proof of possession in `Bound` mode runs inside the guardian command; a session nobody finishes waits an hour for `pop_restart`.
* A saboteur among the guardians can delay the proof of possession, without forging anything or ever sitting out, while the honest guardians commit and leave without waiting for the set to close: it closes the set after a lone honest commitment and answers, so that honest guardian is blamed and sits out the next session; there it does not commit, the other honest guardian commits alone, nobody is blamed, and the session after is like the first (verification of Dec 20, N4; `a_saboteur_that_pairs_late_only_delays_the_proof_until_two_honest_guardians_commit_in_one_session` in `src/test/review.rs`). The cycle ends when the two honest guardians commit in the same session before it, or when a guardian that commits waits for the set to close and answers (then a silent saboteur sits out the next session and the honest two finish). The contract does not break it: a silent signer looks the same whether it is the saboteur or an honest guardian that left, and the hour already counts from the moment the set closed. The guardian command does, for a run that waits (`next --wait`): it commits only within its wait, stays past it while its commitment stands alone and answers when the set closes, and when the session window ends with nobody else committed it restarts the session itself, which withdraws the commitment (nobody answered, so nobody is blamed); tested in `packages/guardian/test/pop.test.ts`. A run with no wait still commits and leaves; its next run answers.
* A bundle of more than `MAX_BUNDLE_ITEMS` (53) items is never published (`publish_delivery`): the commitment covers the whole bundle, so a guardian that commits to 54 or more items, with repeated items in a compressed envelope, keeps its out-of-scope items from ever being recorded, like a bundle whose envelope opens nothing; `status` and `warrant_late` list it as unpublished, and one partial alone opens nothing for the authority (verification of Dec 20, N3; `a_bundle_of_more_items_than_publication_accepts_is_never_published_and_records_nothing` in `src/test/trail.rs`). Raising the limit moves it without removing it (the real ceiling would be the transaction size, which compression passes too); removing it takes a commitment each item can be proven against alone, such as a Merkle tree, a format change left for a later version.
* Two limits are close or outside the threat model (verification of Dec 20, N6). The largest bundle a publication accepts emits 16,044 of the 16,384 bytes of events a transaction may carry (340 bytes to spare); the instance cannot be upgraded, so a lower network limit would make that bundle unpublishable. `Violations(id)` is one contract entry, at most 65,536 bytes: one malicious guardian fills at most 106 entries (53 at publication, 53 `BadProof`), about 26 KB; three delivered bundles of 53 bad items, all challenged, would need 318 entries, about 78,000 bytes (13,280 bytes for 54 entries in the wasm measurement), and the last writes would fail. That takes three malicious guardians.
* Encodings are explicit byte strings (section 5), not XDR of the Soroban types.
