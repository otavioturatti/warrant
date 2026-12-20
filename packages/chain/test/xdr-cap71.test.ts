/**
 * Offline (verification of Dec 20, round 3, S2 and S3): the network already
 * takes transactions the stellar-base this repository pins (14.1) cannot read:
 * CAP-71's ADDRESS_V2 and ADDRESS_WITH_DELEGATES credentials, a muxed contract
 * address, an executable tag value. A guardian that sent its DKG round or its
 * complaint in one went unseen as having signed it. The fixtures are testnet
 * transactions read on Dec 20, 2026 (read only), one of each kind, the shortest
 * found; xdr-cap71.ts teaches the SDK the arms, so they read back byte for byte.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { Address, FeeBumpTransaction, Keypair, TransactionBuilder, xdr } from "@stellar/stellar-sdk";

import { signedInvocation } from "../testing/memory.js";
import { TESTNET, signedCall, u32Val } from "../src/index.js";

const CONTRACT = "CAJVPJ4SHX3MADQVHJ7F4WFWNUKDC6V3BUYVPPH2EXA3QBF4UC5BMCHP";

const fixtures = [
  {
    what: "SorobanCredentialsType 2 (address_v2)",
    hash: "d2edbe49a25d3232097f94c42c051955fa016f898ea98c9c5330e87b7f4703ab",
    ledger: 6349808,
    envelope:
      "AAAAAgAAAACmGDQU+m8vNPpXqhYyCXy45r6viyUw4QyvJM1+IkoezwABu10AX+i4AAAAvAAAAAEAAAAAAAAAAAAAAABrJ9XRAAAAAAAAAAEAAAAAAAAAGAAAAAAAAAAByCkr43aPE8FASwEwtcLnn1NTTqsCDKW21ORI0FTEr5gAAAAHZGVjbGFyZQAAAAABAAAAAwAAACIAAAABAAAAAgAAAAAAAAAAoCje6mZkTDsgdsaZI5qMOZIRnuql5JBJkQOisNisuPNAoYDCVgQkWwBg5LcAAAAQAAAAAQAAAAEAAAARAAAAAQAAAAIAAAAPAAAACnB1YmxpY19rZXkAAAAAAA0AAAAgoCje6mZkTDsgdsaZI5qMOZIRnuql5JBJkQOisNisuPMAAAAPAAAACXNpZ25hdHVyZQAAAAAAAA0AAABAqbcX/1+H1J/Nmz60evaorrs1FhSdts30se/IwVH+w8R12pqK3So1ke621Z6UokgvwcUv9X7eNzRo0aw+RA7tDQAAAAAAAAAByCkr43aPE8FASwEwtcLnn1NTTqsCDKW21ORI0FTEr5gAAAAHZGVjbGFyZQAAAAABAAAAAwAAACIAAAAAAAAAAQAAAAAAAAAEAAAAAAAAAACgKN7qZmRMOyB2xpkjmow5khGe6qXkkEmRA6Kw2Ky48wAAAAYAAAAByCkr43aPE8FASwEwtcLnn1NTTqsCDKW21ORI0FTEr5gAAAAQAAAAAQAAAAIAAAAPAAAABUdyb3VwAAAAAAAAAwAAACIAAAABAAAABgAAAAHIKSvjdo8TwUBLATC1wuefU1NOqwIMpbbU5EjQVMSvmAAAABQAAAABAAAABz95o49alAqXc+Sp04GqEGE3FSKP4coeRflurdg3ZeDSAAAAAgAAAAYAAAAAAAAAAKAo3upmZEw7IHbGmSOajDmSEZ7qpeSQSZEDorDYrLjzAAAAFUChgMJWBCRbAAAAAAAAAAYAAAAByCkr43aPE8FASwEwtcLnn1NTTqsCDKW21ORI0FTEr5gAAAAQAAAAAQAAAAIAAAAPAAAAB1BheW1lbnQAAAAAAwAAACIAAAABABp34AAAAJAAAAHsAAAAAAAANL0AAAABIkoezwAAAEAT5rk1aPRfr2I6jckj9kZKHPZzKRfU5wVc9pTJevyj92NneIpxiDJWntfkzm+DOUq/kbcI5muwbvGatWdTqIEI",
  },
  {
    what: "ScValType 22 (executable_tag)",
    hash: "3d5ba6bf277a82d756b6e32375d0873a0cb627f6060782c28deca87ec05d1bac",
    ledger: 6349861,
    envelope:
      "AAAAAgAAAAB/OxnkQv5+RqXbSkGzqP50xE1z5gXKLmakCGyajx4aQAAAT6gAX4qwAAAAMQAAAAEAAAAAAAAAAAAAAABrJ9cWAAAAAAAAAAEAAAAAAAAAGAAAAAAAAAABonfWrhzMd+GuQmJN8MzSN7nOSxa+JZbUzWti8+PI1EcAAAAEc3dhcAAAAAUAAAASAAAAAAAAAAB/OxnkQv5+RqXbSkGzqP50xE1z5gXKLmakCGyajx4aQAAAAAMAAAABAAAAAwAAAAAAAAAJAAAAAAAAAAAAAAAAGtLbSQAAAAkAAAAAAAAAAAAAAAAdcVQLAAAAAQAAAAAAAAAAAAAAAaJ31q4czHfhrkJiTfDM0je5zksWviWW1M1rYvPjyNRHAAAABHN3YXAAAAAFAAAAEgAAAAAAAAAAfzsZ5EL+fkal20pBs6j+dMRNc+YFyi5mpAhsmo8eGkAAAAADAAAAAQAAAAMAAAAAAAAACQAAAAAAAAAAAAAAABrS20kAAAAJAAAAAAAAAAAAAAAAHXFUCwAAAAEAAAAAAAAAAVG8ZLMWCgDn4C7xXRc0VsWuF6rrbGrx3GyL44lRn6oKAAAACHRyYW5zZmVyAAAAAwAAABIAAAAAAAAAAH87GeRC/n5GpdtKQbOo/nTETXPmBcouZqQIbJqPHhpAAAAAEgAAAAGid9auHMx34a5CYk3wzNI3uc5LFr4lltTNa2Lz48jURwAAAAoAAAAAAAAAAAAAAAAa0ttJAAAAAAAAAAEAAAAAAAAABQAAAAYAAAABUEXNXsBymnaP1a0CUFhS308Cjc6DDlrFIgm6SEg7LwEAAAAUAAAAAQAAAAYAAAABUbxksxYKAOfgLvFdFzRWxa4XqutsavHcbIvjiVGfqgoAAAAUAAAAAQAAAAYAAAABx7N5mkySu4cLxxvrLtWmlh7Qz5KK7ua8Z4LMQx3vYeIAAAAWAAAADGFtbS5jb25zdGFudAAAAAEAAAAHCyX6NIn2RlKk/B9lNTeswI56q2SHdYyVR1Kpw9VulKIAAAAHvJZk5m9Nc+3bJleWXmT6TpnTzBRVwU+Jvu57oKCGWGsAAAAFAAAAAQAAAAB/OxnkQv5+RqXbSkGzqP50xE1z5gXKLmakCGyajx4aQAAAAAFVU0RDAAAAAEI+fQXy7K+/7BkrIVo/G+lq7bjY5wJUq+NBPgIH3layAAAABgAAAAFQRc1ewHKado/VrQJQWFLfTwKNzoMOWsUiCbpISDsvAQAAABAAAAABAAAAAgAAAA8AAAAHQmFsYW5jZQAAAAASAAAAAaJ31q4czHfhrkJiTfDM0je5zksWviWW1M1rYvPjyNRHAAAAAQAAAAYAAAABUbxksxYKAOfgLvFdFzRWxa4XqutsavHcbIvjiVGfqgoAAAAQAAAAAQAAAAIAAAAPAAAAB0JhbGFuY2UAAAAAEgAAAAAAAAAAfzsZ5EL+fkal20pBs6j+dMRNc+YFyi5mpAhsmo8eGkAAAAABAAAABgAAAAFRvGSzFgoA5+Au8V0XNFbFrheq62xq8dxsi+OJUZ+qCgAAABAAAAABAAAAAgAAAA8AAAAHQmFsYW5jZQAAAAASAAAAAaJ31q4czHfhrkJiTfDM0je5zksWviWW1M1rYvPjyNRHAAAAAQAAAAYAAAABonfWrhzMd+GuQmJN8MzSN7nOSxa+JZbUzWti8+PI1EcAAAAUAAAAAQBHt6IAAAB0AAAJ6AAAAAAAAE9EAAAAAY8eGkAAAABAEqMshEcGooKuvCtczfFVLPrTn11y1t2IOSSK1SKViVQwXFq59CJLTuTizWqdH7I8mHLbJpEq/lJUTEAZBwzVAg==",
  },
  {
    what: "ScAddressType 5 (muxed_contract)",
    hash: "764e9210db8d774c256c255a13264a8e29eb3bee1f8bf8a963b0f6df5512e765",
    ledger: 6349739,
    envelope:
      "AAAAAgAAAAAUf6jL+MYIz/HxxcvqNADgMGwB7qcLhBdvsJEaHe1IXwAb2RkAYOOiAAAAAwAAAAEAAAAAAAAAAAAAAABrJ9SzAAAAAAAAAAEAAAAAAAAAGAAAAAAAAAAB15KLcsJwPM/q9+uf9O9NUEpVqLl5/JtFDqLIQrTRzmEAAAAIdHJhbnNmZXIAAAADAAAAEgAAAAAAAAAAFH+oy/jGCM/x8cXL6jQA4DBsAe6nC4QXb7CRGh3tSF8AAAASAAAABYAAAAEAAAABpon6A+rzlVjCAALCk8reGMfGOUDfJjsgW3bZhmW0vHIAAAAKAAAAAAAAAAAAAAAAB3NZQAAAAAEAAAAAAAAAAAAAAAHXkotywnA8z+r365/0701QSlWouXn8m0UOoshCtNHOYQAAAAh0cmFuc2ZlcgAAAAMAAAASAAAAAAAAAAAUf6jL+MYIz/HxxcvqNADgMGwB7qcLhBdvsJEaHe1IXwAAABIAAAAFgAAAAQAAAAGmifoD6vOVWMIAAsKTyt4Yx8Y5QN8mOyBbdtmGZbS8cgAAAAoAAAAAAAAAAAAAAAAHc1lAAAAAAAAAAAEAAAAAAAAAAQAAAAYAAAAB15KLcsJwPM/q9+uf9O9NUEpVqLl5/JtFDqLIQrTRzmEAAAAUAAAAAQAAAAIAAAAAAAAAABR/qMv4xgjP8fHFy+o0AOAwbAHupwuEF2+wkRod7UhfAAAABgAAAAHXkotywnA8z+r365/0701QSlWouXn8m0UOoshCtNHOYQAAABAAAAABAAAAAgAAAA8AAAAHQmFsYW5jZQAAAAASAAAAAaaJ+gPq85VYwgACwpPK3hjHxjlA3yY7IFt22YZltLxyAAAAAQAD3ycAAACQAAABcAAAAAAADJbZAAAAAR3tSF8AAABAt4r7XmvsDoawaJft4TcB64qXZ8ZVRqKW3sTNkxPw3Q/GaPSd/NWDT7HM5jzl8vfpLxTRESlOk/0rgTTwcTPUDg==",
  },
];

test("the pinned SDK reads testnet envelopes of the current protocol byte for byte: the transaction hash is the network's", () => {
  for (const f of fixtures) {
    const tx = TransactionBuilder.fromXDR(f.envelope, TESTNET.passphrase);
    assert.equal(tx.toEnvelope().toXDR("base64"), f.envelope, f.what);
    assert.equal(tx.hash().toString("hex"), f.hash, f.what);
  }
});

test("an ADDRESS_V2 entry of a real testnet transaction, by an account and for the operation's own call, verifies with signedCall", () => {
  const f = fixtures[0]!;
  const tx = TransactionBuilder.fromXDR(f.envelope, TESTNET.passphrase);
  const inner = tx instanceof FeeBumpTransaction ? tx.innerTransaction : tx;
  const op = inner.operations[0] as { func: xdr.HostFunction; auth?: xdr.SorobanAuthorizationEntry[] };
  const call = op.func.invokeContract();
  const v2 = (op.auth ?? []).map((e) => (e.credentials() as unknown as { addressV2(): xdr.SorobanAddressCredentials }).addressV2());
  const who = Address.fromScAddress(v2[0]!.address()).toString();
  assert.match(who, /^G/);
  const q = { passphrase: TESTNET.passphrase, contract: Address.fromScAddress(call.contractAddress()).toString(), method: call.functionName().toString(), signer: who, ledger: f.ledger };
  assert.equal(signedCall(f.envelope, q).length, call.args().length);
  assert.throws(() => signedCall(f.envelope, { ...q, ledger: v2[0]!.signatureExpirationLedger() + 1 }), /no authorization entry of it verifies/, "expired");
  assert.throws(() => signedCall(f.envelope, { ...q, passphrase: "Public Global Stellar Network ; September 2015" }), /./, "another network");
});

test("a call relayed with the signer's ADDRESS_V2 entry, whose footprint names a muxed contract and an executable tag, is still read and taken", () => {
  const kp = Keypair.random();
  const args = [u32Val(1), new Address(kp.publicKey()).toScVal(), u32Val(3)];
  const X = xdr as unknown as {
    ScVal: { scvExecutableTag(t: string): xdr.ScVal };
    ScAddress: { scAddressTypeMuxedContract(m: unknown): xdr.ScAddress };
  };
  const muxed = xdr.ScVal.scvAddress(
    X.ScAddress.scAddressTypeMuxedContract(
      new (xdr.ScAddress as unknown as { _arms: Record<string, new (a: Record<string, unknown>) => unknown> })._arms["muxedContract"]!({ id: xdr.Uint64.fromString("7"), contractId: Address.fromString(CONTRACT).toScAddress().contractId() }),
    ),
  );
  const key = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({ contract: Address.fromString(CONTRACT).toScAddress(), key: xdr.ScVal.scvVec([X.ScVal.scvExecutableTag("wasm"), muxed]), durability: xdr.ContractDataDurability.persistent() }),
  );
  const env = signedInvocation(Keypair.random(), CONTRACT, "complain", args, { auth: { by: kp, kind: "address_v2" }, footprint: [key] });
  assert.equal(TransactionBuilder.fromXDR(env, TESTNET.passphrase).toEnvelope().toXDR("base64"), env);
  assert.equal(signedCall(env, { passphrase: TESTNET.passphrase, contract: CONTRACT, method: "complain", signer: kp.publicKey(), ledger: 1 }).length, 3);
});
