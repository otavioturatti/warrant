# packages/cli: the authority and the operator

`npm run authority` and `npm run operator` (testnet only). Their help
(`npm run authority -- --help`, `npm run operator -- --help`) lists every
command; this page says what they keep on disk and what the operator's deploy
asks before it acts.

## What they keep, and how

The files live under `~/.warrant`, or the folder `WARRANT_HOME` names:

| File | What it holds |
|---|---|
| `authority.json` | the authority's Stellar secret, its Grumpkin secret `a` (it opens every partial the guardians deliver to the authority) and its X25519 secret (it opens the sealed scope and the order texts before the notice date) |
| `operator.json` | the operator's Stellar secret; with `init --import-secret-env NAME`, the key in that variable, which can be the registry admin's |
| `warrants/` | the order texts and their salts, secret until the notice date |
| `results/` | the amounts and blindings an opening found |

**These files are not encrypted.** They are plain JSON with mode 600 in a
folder with mode 700 on Linux and macOS; on Windows the modes do nothing. The
guardian's keystore (DPAPI, the macOS keychain, the Secret Service or a
passphrase: [packages/guardian](../guardian/README.md)) protects only the
guardian's own folder. Anyone who gets a copy of this folder (a backup, a
synced folder such as OneDrive, a disk image) can open every delivered
partial, read the sealed orders before their notice date and sign as the
operator. Keep the folder out of synced folders and on an encrypted disk, and
use these commands on testnet only. Moving these files into the guardian's
keystore is planned, not built ([docs/THREAT_MODEL.md](../../docs/THREAT_MODEL.md),
"What the verifier and the page trust").

## The operator's deploy

`npm run operator -- deploy` checks everything before it touches the network:

- an unknown option or a stray argument is an error (a mistyped `--out` used
  to be ignored, and the deploy then replaced `reference/testnet.json`);
- `--auditor-id` must be a whole number from 0 to 4294967295;
- an instance file that already names a deployed contract is replaced only
  with `--force` (it holds the sealed copies of the orders and the published
  texts); give `--out <file>` for a new instance;
- the registry's role (`manager` in v080, `bind_auditor` in bound mode) goes
  only to the current pinned build of `deployments/warrant-wasm.json`, unless
  `--grant-unpinned` asks for it.

It then prints a summary (wasm and pin, registry, auditor id, token, the three
guardians, profile, the role it gives, the file it writes) and asks; type
`yes` to deploy. Without a terminal, `--yes` is required.
