# Warrant contract wasm for the demo

`warrant-255e2995.wasm` is the build pinned as `warrant-phase3` in
[deployments/warrant-wasm.json](../../deployments/warrant-wasm.json)
(sha256 `255e29956efe2322f34d4284af3f49276207ab3b9bdf4fc0e1d02d3fb7308438`,
84933 bytes, built from commit `e48f51cd` with rustc 1.100.1 and stellar-cli 30.0.1):
the one `npm run demo`, `npm run demo:pop` and `npm run doctor` deploy.
`warrant-cde12b2e.wasm` is the earlier build pinned as `warrant-phase2`
(sha256 `cde12b2eacc37868ae4a33d21f728cc993bb83625f572735e1415f41efe62623`,
63077 bytes, commit `cec059a2`), the one of the recorded demo in fixtures/demo.
CI rebuilds every pin from its commit and compares the hash
(`node scripts/check-wasm-pins.mjs`), and `packages/tools/test/pin.test.ts`
fails if the contract source changed after the last pin or if this build lacks
a function the guardian command calls.

The copy is here so that `npm run demo` and `npm run doctor` can deploy the
contract on the testnet without a Rust toolchain: they install it from these
bytes only if the testnet no longer has the code (for example after a testnet
reset), and they check the SHA-256 against the pin before uploading.
