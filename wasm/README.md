# The confidential contracts Remura deployed on mainnet (OpenZeppelin v0.8.0, as Remura identifies them)

These three files were downloaded from Stellar mainnet (read-only RPC), from the
contracts behind Remura confidential USDC, which its README states are the
OpenZeppelin v0.8.0 confidential example contracts byte for byte.

That identification is Remura's. No tool in this repository rebuilds these
files from OpenZeppelin's source, so what `npm run check-mainnet` and the
tests show is that they are the bytes Remura deployed. The SDK's verification
keys, byte-identical to those in OpenZeppelin's v0.8.0 tag, are consistent
with the identification; they do not prove it.



| File | Mainnet contract | sha256 |
|---|---|---|
| oz-0.8.0-verifier.wasm | CARRN6VURPPLNO2PGHERBD5IMGSBJT4DGECFKBJP7TWOCPOP4SJVIKXF | f6ca9bcf48d84f421bb487f0b521e3b091c608a1077662423ec951eff239f628 |
| oz-0.8.0-auditor-registry.wasm | CCS2242HA3OB5F7NBYGEHK63YQWKLKCUOXHFRZ4DKPPD6VUIRQ46RJOC | b8b247677b7d8148a4f82fabebf787eb0a43f995373adb6cc6e9d3564952c137 |
| oz-0.8.0-compliant-token.wasm | CBMEYDHUGZRLMDI5H6URYGZ2XNBBQDQG7C6Z3JXYRMTADX6F24RXVDW4 | c8464491d0a9e1d3f0b26ec2d1a7d1fa8aae4601cacad8b732c935711a136cd3 |

Command (stellar-cli 30.0.1):

    stellar contract fetch --id <contract id> --rpc-url https://mainnet.sorobanrpc.com \
      --network-passphrase "Public Global Stellar Network ; September 2015" -o <file>

Check: `sha256sum -c SHA256SUMS`. Wasm meta: rsver 1.99.1, rssdkver 28.0.0, cliver 28.1.0.
License: MIT (OpenZeppelin stellar-contracts). Not modified.
