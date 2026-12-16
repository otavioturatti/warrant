/**
 * Stands in for @warrant/chain in the page's bundle: the verifier's checks
 * (packages/tools/src/checks.ts) need only the network constants. The rest
 * of the chain package is the testnet client of the commands, built on the
 * Stellar SDK.
 */

export { TESTNET, explorerTx, explorerContract, explorerAccount } from "../../../packages/chain/src/network.js";
