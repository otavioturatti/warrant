# INSECURE test vectors: these files publish secret keys on purpose

**Never use any key in this folder to protect anything.** Every secret here is
public, forever, because it is committed to a public repository.

| File | Secret it publishes | Why |
|---|---|---|
| `testnet-single-key.json` | `singleKeySecret`: the single auditor key that auditor id 0 of our testnet registry held before the quorum key replaced it | The test splits it 2-of-3 and checks that every pair opens the transfer exactly as the SDK's `auditTransfer` does with the whole key |
| `testnet-quorum-key-id0.json` | `sharesTestOnly`: the three guardian shares of the test DKG whose group key sits under auditor id 0 of our testnet registry | Anyone can recombine the partial decryptions and compare them with the SDK, and the contract tests use the same dealings |
| `testnet-mixed.json` | `complianceKeySecret`: the single compliance key under auditor id 1 of our testnet registry | Mixed-mode test: this key opens Carol's side of the transfer, and only that side |
| `sep-v1.json` | Every secret behind the vectors of the standard proposal, in fields named `...TestOnly`: DKG coefficients and shares, the guardians' and the authority's keys, and the ephemeral keys of the sealed boxes. All are derived from the public seed `warrant/sep-v1` | Another implementation of `docs/sep/sep-draft-quorum-auditor-key.md` can reproduce every step, byte for byte. `packages/core/scripts/make-sep-vectors.ts` writes the file; `npm run test:sep` checks that it is what the generator writes and that it verifies |

What this means:

- The test group and the two compliance keys protect nothing. Every transfer
  they cover is a testnet transfer between throwaway accounts, and anyone can
  open them. That is the point: you can redo every comparison with the SDK
  yourself.
- No Stellar account secret is here or anywhere in the repository. Accounts
  are created through Friendbot on every run and their keys stay in `.state/`,
  which git ignores.
- A real Warrant deployment never writes a share to a file like this. In the
  product each guardian keeps only its own share, in a file on its own
  computer (`share.json`, see `packages/guardian/README.md` for how it is
  protected), and no production code path combines the shares into the key.

The three testnet vectors were written by the testnet runs in `examples/gate`
(`npm run gate:flow`, `npm run gate:threshold`, `npm run gate:mixed`) and are
read by `packages/core/test/testnet-vectors.test.ts` and by the contract tests
in `contracts/warrant/src/test/vectors.rs`.

The deterministic vectors in `packages/core/test/vectors/` (`dleq-v1.json`,
`delivery-v1.json`, `contract-v1.json`) hold public values only.
