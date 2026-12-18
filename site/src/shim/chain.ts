/**
 * Stands in for @warrant/chain in the page's bundle: the verifier's checks
 * (packages/tools/src/checks.ts) need only the network constants and the
 * words for an executable that is not a plain Wasm hash. The rest
 * of the chain package is the testnet client of the commands, built on the
 * Stellar SDK.
 */

export { TESTNET, explorerTx, explorerContract, explorerAccount } from "../../../packages/chain/src/network.js";
export { NOT_PLAIN_WASM, notPlainWasm, wasmOf, type Executable } from "../../../packages/chain/src/executable.js";
