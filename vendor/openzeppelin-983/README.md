# Fix for OpenZeppelin stellar-contracts issue #983 (patches)

Three commits by the project's author, as `git format-patch` files, on top of
OpenZeppelin stellar-contracts commit a3725b841f2209cb686e7597258b71e852c928f1:

1. Grumpkin double scalar multiplication in contract utils.
2. The auditor registry binds each auditor id to one contract
   (`bind_auditor`) and requires a Schnorr proof of possession for
   `register_key` and `rotate_key`.
3. Documentation of the binding and of the proof.

Apply with `git am vendor/openzeppelin-983/patches/*.patch` on that commit.
The built registry is wasm/oz-983/auditor-registry-26551acc.wasm. The text of
these patches is kept byte for byte (MIT, OpenZeppelin stellar-contracts).
