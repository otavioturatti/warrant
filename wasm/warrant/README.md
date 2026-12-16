# Warrant contract wasm for the demo

`warrant-cde12b2e.wasm` is the build pinned as `warrant-phase2` in
[deployments/warrant-wasm.json](../../deployments/warrant-wasm.json)
(sha256 `cde12b2eacc37868ae4a33d21f728cc993bb83625f572735e1415f41efe62623`,
63077 bytes, built from commit `cec059a2` with rustc 1.100.1 and stellar-cli 30.0.1).
CI rebuilds every pin from its commit and compares the hash
(`node scripts/check-wasm-pins.mjs`), and `packages/tools/test/pin.test.ts`
fails if the contract source changed after the last pin or if this build lacks
a function the guardian command calls.

The copy is here so that `npm run demo` and `npm run doctor` can deploy the
contract on the testnet without a Rust toolchain: they install it from these
bytes only if the testnet no longer has the code (for example after a testnet
reset), and they check the SHA-256 against the pin before uploading.
