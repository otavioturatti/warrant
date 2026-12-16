# Warrant contract wasm for the demo

`warrant-a165917f.wasm` is the build pinned as `warrant-phase4` in
[deployments/warrant-wasm.json](../../deployments/warrant-wasm.json)
(sha256 `a165917f1c39594b6aa1a4d1b2fbd260b37e1bc09d4dbb7babd01101fde5306e`,
89194 bytes, built from commit `ed0f3bf4` with rustc 1.100.1 and stellar-cli 30.0.1):
the one `npm run demo`, `npm run demo:pop`, `npm run doctor` and
`npm run operator -- deploy` deploy, and the one of the recorded demo in
fixtures/demo. It is the phase 3 build with the fixes of the internal review
([docs/INTERNAL_REVIEW.md](../../docs/INTERNAL_REVIEW.md)).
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
