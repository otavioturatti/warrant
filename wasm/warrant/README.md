# Warrant contract wasm for the demo

`warrant-7b531139.wasm` is the build pinned as `warrant-cycle-2` in
[deployments/warrant-wasm.json](../../deployments/warrant-wasm.json)
(sha256 `7b53113901c88d7514cd7c92a3801deb8e81164e1bbe68bc0f277072d95eabc2`,
53128 bytes, built from commit `a20133f9` with rustc 1.100.1 and stellar-cli 30.0.1).
CI rebuilds every pin from its commit and compares the hash
(`node scripts/check-wasm-pins.mjs`).

The copy is here so that `npm run demo` and `npm run doctor` can deploy the
contract on the testnet without a Rust toolchain: they install it from these
bytes only if the testnet no longer has the code (for example after a testnet
reset), and they check the SHA-256 against the pin before uploading.
