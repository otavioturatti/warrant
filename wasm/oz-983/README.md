# Auditor registry with the fix for OpenZeppelin issue #983

`auditor-registry-26551acc.wasm` is the auditor registry of OpenZeppelin
stellar-contracts (examples/confidential/auditor) with the fix for issue #983:
`bind_auditor(id, auditor, operator)` binds an auditor id to one contract, and
`register_key` / `rotate_key` accept a key only with a Schnorr proof of
possession over Grumpkin:

    c = SHA-256("openzeppelin/confidential-token/v1:auditor-key-possession"
                || strkey(registry) || be32(auditor_id) || K || R)
    the registry recomputes R' = s*H - c*K and requires c to match.

The fix was written by the project's author (patches in
upstream/openzeppelin-983, applied on OpenZeppelin commit
a3725b841f2209cb686e7597258b71e852c928f1; branch feat/auditor-key-binding-pop,
commit 3f10043840a73fbfe613e498dc83b9bb1da6674b). It is not part of an
OpenZeppelin release.

Build (rustc 1.100.1, stellar-cli 30.0.1), from a checkout of that branch:

    stellar contract build --package confidential-auditor-example

sha256 26551acce3d4dfcbe8273dcb8a00867d141e954ba14e21d461d64d6430af5185,
25,771 bytes. Two independent builds gave the same hash. Check:
`sha256sum -c SHA256SUMS` in this folder.

Warrant uses it in bound mode (`npm run demo:pop`): the guardian quorum
produces the proof of possession of the group key with a two-round threshold
Schnorr signature, and the Warrant contract checks the aggregate before it
calls `register_key` or `rotate_key`. The protocol never assembles the key.
