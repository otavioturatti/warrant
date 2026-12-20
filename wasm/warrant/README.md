# Warrant contract wasm for the demo

`warrant-a5717a36.wasm` is the build pinned as `warrant-dec20` in
[deployments/warrant-wasm.json](../../deployments/warrant-wasm.json)
(sha256 `a5717a3635d6e7a557902ba7db95d5293c50e7622ebeca2cb332845fc6d5a880`,
119638 bytes, built from commit `892ad3b9` with rustc 1.100.1 and stellar-cli 30.0.1):
the one `npm run demo`, `npm run demo:pop`, `npm run doctor` and
`npm run operator -- deploy` deploy. It is the `warrant-dec18` build with
the fixes of the verification of Dec 20 (the pin's note lists them).
`warrant-01ec874a.wasm` is the build pinned as `warrant-dec18`
(sha256 `01ec874a029f5d400e4187913d916d55e6c813a35456357c7445141bdd44abe4`,
117890 bytes, commit `fd93135e`), superseded by `warrant-dec20`: the
`warrant-rfc9591` build with the redistribution of the shares with the same
key and the fixes of the reviews of Dec 17 and Dec 18.
`warrant-088fd005.wasm` is the build pinned as `warrant-rfc9591`
(sha256 `088fd0054f916a82dfc1528abd29fbfae8daa8d65dc0b5fea411791745c4e208`,
90320 bytes, commit `9bf33ffe`), superseded by `warrant-dec18`: the
`warrant-phase4` build with the binding factors of RFC 9591 in the threshold
proof of possession ([docs/PROTOCOL.md](../../docs/PROTOCOL.md), section 9)
and `lib.rs` split into modules.
`warrant-a165917f.wasm` is the build pinned as `warrant-phase4`
(sha256 `a165917f1c39594b6aa1a4d1b2fbd260b37e1bc09d4dbb7babd01101fde5306e`,
89194 bytes, commit `ed0f3bf4`), the one of the demo recorded on Dec 16
(`contracts/warrant/evidence/testnet-demo-live-dec16.json`): the phase 3 build with the fixes of the internal review
([docs/INTERNAL_REVIEW.md](../../docs/INTERNAL_REVIEW.md)). To deploy it
instead, pass `--wasm wasm/warrant/warrant-a165917f.wasm` to
`npm run operator -- deploy`; its guardians sign with its 128-bit binding
factors, which the guardian command reads from the pin.
`warrant-255e2995.wasm` is the earlier build pinned as `warrant-phase3`
(sha256 `255e29956efe2322f34d4284af3f49276207ab3b9bdf4fc0e1d02d3fb7308438`,
84933 bytes, commit `e48f51cd`), and `warrant-cde12b2e.wasm` the one pinned as
`warrant-phase2` (sha256 `cde12b2eacc37868ae4a33d21f728cc993bb83625f572735e1415f41efe62623`,
63077 bytes, commit `cec059a2`); they are kept so their recorded runs can be
checked against the bytes.
CI rebuilds every pin from its commit and compares the hash
(`node scripts/check-wasm-pins.mjs`), and `packages/tools/test/pin.test.ts`
fails if the contract source changed after the last pin or if this build lacks
a function the guardian command calls.

The copy is here so that `npm run demo`, `npm run doctor` and
`npm run operator -- deploy` can deploy the contract on the testnet without a
Rust toolchain: they install it from these bytes only if the testnet no longer
has the code (for example after a testnet reset), and they check the SHA-256
against the pin before uploading. The guardian command and `npm run verify`
refuse an instance whose wasm is not one of the pins.
