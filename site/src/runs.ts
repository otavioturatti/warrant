/**
 * The instances the page lists. The reference instance comes from
 * reference/testnet.json (no contract until its three guardians, three
 * different people, run it). Every other instance is a recorded
 * demonstration from docs/EVIDENCE.md: its three guardians were three
 * accounts on one computer, so it shows the protocol, not separate
 * operators. The page says so on every one of them.
 */

import type { PublishedDocument, SealedDocument } from "../../packages/chain/src/instance.js";

export const REPO_URL = "https://github.com/otavioturatti/warrant";
const doc = (path: string, anchor = ""): string => `${REPO_URL}/blob/main/${path}${anchor ? `#${anchor}` : ""}`;

/** A transaction a run recorded that is not an event of the Warrant contract (its deployment, the registry's grant or binding). */
export interface RecordedTx {
  hash: string;
  what: string;
}

export interface Run {
  contract: string;
  /** Short name, for the docket. */
  name: string;
  title: string;
  /** What the run shows, as recorded in docs/EVIDENCE.md. */
  summary: string;
  date: string;
  /** How the guardians ran. */
  guardians: string;
  evidence: { label: string; href: string }[];
  /** Labels known off chain (the contract stores only hashes): authority labels by address, transfer labels by "txhash#index". */
  labels?: Record<string, string>;
  transferLabels?: Record<string, string>;
  /** Older runs: legal basis texts by their plain SHA-256, when the run recorded them. */
  documents?: Record<string, string>;
  /** Court orders sealed to the guardians, by their commitment: what the run's instance file holds before the notice date. */
  sealedDocuments?: Record<string, SealedDocument>;
  /** Court order texts the authority published at the notice date, with their salts, by their commitment. */
  publishedDocuments?: Record<string, PublishedDocument>;
  recordedTxs: RecordedTx[];
}

const ONE_COMPUTER = "Three guardian accounts on one computer";

export const RUNS: Run[] = [
  {
    contract: "CBIVJ4Q4LIM7O74YQCPVZYXDY6JXA6IUPCHCT6U7KBUH3EP4LWN7TMBW",
    name: "Full demo",
    title: "The recorded npm run demo -- --full",
    summary:
      "One warrant for one real confidential transfer. Guardians 1 and 2 approve and deliver; guardian 2 slips in a partial of another transfer on purpose. The notice date moves under a new order two guardians approve, nobody publishes in time and anyone records LATE; at publication the contract records guardian 2's WrongPoint violation and suspends it, then checks one published proof on request.",
    date: "2026-12-16",
    guardians: `${ONE_COMPUTER}, three separate guardian processes`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 5", href: doc("docs/EVIDENCE.md", "5-dec-16-the-recorded-npm-run-demo------full-on-warrant-phase4") },
      { label: "fixtures/demo", href: doc("fixtures/demo/README.md") },
    ],
    labels: { GCLQL24F55WG2AUXJEAYY76EQ5DLZTK2OUTHK367DTJL43C66AUOPVBZ: "Example Court (testnet fiction)" },
    transferLabels: {
      "4d5e71ebb2819512c9d5db99eb5d90dff255334e7c356e0862b964fd5fc1b053#0": "transfer 1 (Alice to Bob, 25 XLM)",
      "ba4a02b1a94bfdbd40393e2adf0ee568f7f81774760a8d20b152c4e40a190174#0": "transfer 2 (Alice to Bob, 17.5 XLM)",
      "bb90b5742e6f978eb7eda44523e665fb37b0021eb27f26116a265721db599a7c#0": "transfer 3 (Carol, institutional, to Bob, 9.9 XLM)",
    },
    documents: {
      "23737ec6b67edbcd2235dc4f7ee955d4745a56dec87e5504e52545ff1d67d25f": "Example Court (testnet fiction), order 0001/2026: disclose the amount of transfer 1 between Alice and Bob. Demo only, not a real order.",
    },
    recordedTxs: [
      { hash: "fe30b87cd29fdf90ff6d058118e04010778ae32cf741010515c6834b4a2b8b54", what: "The issuer deploys the Warrant contract (no admin; three guardians, two needed)" },
      { hash: "62ecb027a7175e8a57cbec55cea8656d6750151cc6c5e198bd90673c5e0d054c", what: "The issuer grants the contract the registry's manager role, its only signature" },
    ],
  },
  {
    contract: "CAX2FGFYRCEFF7M3OW6QZA3UMWXVTHPDMHXKURM6SQXKXMZ2EOFXIBMT",
    name: "Proof of possession",
    title: "npm run demo:pop on the registry of the #983 fix",
    summary:
      "The registry binds auditor id 0 to this contract. In the threshold proof of possession guardian 2 sends a wrong partial on purpose and is blamed; guardians 1 and 3 finish and the registry accepts the key. The registry's manager then fails to rotate the key on its own. One warrant follows, with a synthetic scope.",
    date: "2026-12-16",
    guardians: `${ONE_COMPUTER}, driven by one script`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 4", href: doc("docs/EVIDENCE.md", "4-dec-16-warrant-phase4-with-the-983-registry-npm-run-demopop") },
      { label: "contracts/warrant/evidence/testnet-pop.json", href: doc("contracts/warrant/evidence/testnet-pop.json") },
    ],
    recordedTxs: [
      { hash: "cdf4b2971027c5da0961de7c5ebd2c6da96f103df40b5502bc1559a9cb35f022", what: "The issuer deploys the Warrant contract in Bound mode" },
      { hash: "d1b3f9c726c888ef5fb112278a5b73060db815dc16d52a391894eb474eca5d0c", what: "The registry's manager binds auditor id 0 to the contract (bind_auditor)" },
      { hash: "f13099c0a51324b7d28ae2eca0493d876cc12ca1232e2ebf9147be6de4d57b73", what: "The registry's manager tries rotate_key on id 0 with a key of its own: fails on chain" },
    ],
  },
  {
    contract: "CDHOTIGSIWEIR6DKYYEJYCCKBAKCMZK4Y3XTAYQUOXPEDUNKPDWPOPVF",
    name: "Guardian guides",
    title: "The guardian guides in Portuguese on the build with the binding factors of RFC 9591",
    summary:
      "The build warrant-rfc9591, whose threshold proof of possession uses the binding factors of RFC 9591. Three guardian processes, each with its own state folder, run the commands of both guardian guides in Portuguese: the key ceremony and the proof of possession on the registry of the #983 fix, a real confidential transfer under the key, warrant 1 approved and delivered by guardians 1 and 2, warrant 2 rejected by guardians 2 and 3, and the trail of warrant 1 published at its notice date.",
    date: "2026-12-16",
    guardians: `${ONE_COMPUTER}, three separate guardian processes`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 8", href: doc("docs/EVIDENCE.md", "8-dec-16-the-build-with-the-binding-factors-of-rfc-9591") },
      { label: "contracts/warrant/evidence/testnet-guide-cycle-rfc9591.json", href: doc("contracts/warrant/evidence/testnet-guide-cycle-rfc9591.json") },
    ],
    labels: { GAYE5AJ7Q5CR2KC2PEW6HV2EONKU4ZYPTX77KGI5FJ7O4GZOABU4I6RL: "Example Court, testnet fiction" },
    transferLabels: { "d925ba72d0724792fa881b53014d199e7dc9baa34f5ebe66c5d5237a7911d147#0": "the guide cycle transfer (5.5 XLM)" },
    documents: {
      "44b8df805e7dbd5e52fca2e2fe7546ed559306d0d16420ba24ebde9966e85c9f": "Example Court, testnet fiction: order 2026-12-16/guide-1",
      "5e88d0a23cf3fff48e0e7a448ef9cb5ef145694b21a52e334b10ae60bb48b474": "Example Court, testnet fiction: order 2026-12-16/guide-2",
    },
    recordedTxs: [
      { hash: "2152a8c561cdf14a056c9ffad0c0f1d99c69dadaa0777483d0ea06a7a9ab6bb1", what: "npm run operator -- deploy --mode bound deploys the contract" },
      { hash: "177792f9bc931914567eb00b317cbb861bd4406bbe7e2989d6ab539b30fcce50", what: "The registry binds auditor id 0 to the contract (bind_auditor)" },
    ],
  },
  {
    contract: "CBFDC27WDCVCTC62QDWIEKT4CNKBZ7YF6VGW2LWWLS3GPYPQVWJXVACW",
    name: "Guardian processes",
    title: "The proof of possession inside the guardian command",
    summary:
      "Three guardian processes, each with its own state folder, run the key ceremony and the threshold proof of possession with the commands of the guardian guides; the key is in the registry 101 s after the start. No warrant.",
    date: "2026-12-16",
    guardians: `${ONE_COMPUTER}, three separate guardian processes`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 6", href: doc("docs/EVIDENCE.md", "6-dec-16-the-proof-of-possession-inside-the-guardian-command") },
      { label: "contracts/warrant/evidence/testnet-pop-guardians.json", href: doc("contracts/warrant/evidence/testnet-pop-guardians.json") },
    ],
    recordedTxs: [
      { hash: "73dab67e74aace2ca9c9aaf15354cc681b79fc56b5ce0a740d31ab235ccc37cf", what: "npm run operator -- deploy --mode bound deploys the contract" },
      { hash: "42d1e8e1e26b17500aa1c34459e9706f81cd7f7b948ac94c86b0abcc1f03129e", what: "The registry binds auditor id 0 to the contract (bind_auditor)" },
    ],
  },
  {
    contract: "CAUKTL2VEDPLQUAEFMOFKVTV54PRS2MGT2ZGYSODKMS53EVHFE5NUZ3I",
    name: "Silent guardian",
    title: "A guardian goes silent during the proof of possession",
    summary:
      "Guardian 2's process commits and is killed. An hour later pop_restart blames it (pop_silent) and guardians 1 and 3 finish. A short-lived instance: its records were set to live about a day on the ledger, so later reads of its state come from this archive. No warrant.",
    date: "2026-12-16",
    guardians: `${ONE_COMPUTER}, the proof of possession as separate guardian processes`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 7", href: doc("docs/EVIDENCE.md", "7-dec-16-a-guardian-goes-silent-during-the-proof-of-possession") },
      { label: "contracts/warrant/evidence/testnet-pop-silent.json", href: doc("contracts/warrant/evidence/testnet-pop-silent.json") },
    ],
    recordedTxs: [{ hash: "974f8a729b436da37c6c04a756c18ff67917e5fb878bb4df66f1a98690602b71", what: "The operator deploys the short-lived contract in Bound mode" }],
  },
  {
    contract: "CCZYXO4H2QNSSOHCOZ3PMCNP7HUJ7QAJMSE5PNGSZSFZGNJVCAINVVJC",
    name: "Phase 2 build",
    title: "The warrant-phase2 build: the paths the first runs had not reached",
    summary:
      "A complaint in the key ceremony, a key written later with finalize_key, a notice date moved by two guardians, an OutOfScope violation at publication, a BadProof violation found by challenge_item, a warrant rejected by two guardians and a LATE flag. The scoped transfers were synthetic.",
    date: "2026-12-16",
    guardians: `${ONE_COMPUTER}, the real guardian, authority and operator commands`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 3", href: doc("docs/EVIDENCE.md", "3-dec-16-the-warrant-phase2-build") },
      { label: "contracts/warrant/evidence/testnet-phase2.json", href: doc("contracts/warrant/evidence/testnet-phase2.json") },
    ],
    recordedTxs: [
      { hash: "08f3027483f099e4038f9dda607bb3ee05ce177069d541a95d6e121e7fb01df7", what: "The operator deploys the contract" },
      { hash: "8464ee82a9139a54c34e0b97cf9bbb72191ee15f8eab198a3a32eb8c1488fb22", what: "The registry admin grants the contract the manager role, after the key ceremony" },
    ],
  },
  {
    contract: "CA5DGMUEXROFKU52SPAPXDVHXDPEBXM6EJW27MWNCZGIHNLB6P5WNFFN",
    name: "Guardian command",
    title: "The guardian command, three processes",
    summary:
      "Each guardian is a separate process with its own state folder. Warrant 1 is approved, delivered and published at its notice date; warrant 2 is published only after anyone flagged it LATE; warrant 3 is rejected by two guardians; warrant 4 expires with one approval; for warrant 5 two guardians approve in the command's interactive mode, in Portuguese, and the trail is published.",
    date: "2026-12-15",
    guardians: `${ONE_COMPUTER}, three separate guardian processes`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 2", href: doc("docs/EVIDENCE.md", "2-dec-15-the-guardian-command-three-processes") },
      { label: "gate/deployments/testnet-guardian-e2e.json", href: doc("gate/deployments/testnet-guardian-e2e.json") },
    ],
    recordedTxs: [{ hash: "361d050fdbef53f78af0095913c58dfdbca9c636dcf4979a98a94c7c61faa24d", what: "npm run operator -- deploy, from three guardian cards" }],
  },
  {
    contract: "CAN3VAOH5HXDZZVJRDNJLRWC3G6THOFPAULBQTFYJYUKEGF75KP36TLF",
    name: "Gate cycle",
    title: "The gate run on the OpenZeppelin contracts",
    summary:
      "The first full cycle: a key ceremony with every proof of knowledge checked on chain, a warrant opened, delivered and published, a second warrant flagged LATE, and guardian 2's WrongPoint violation recorded at publication.",
    date: "2026-12-15",
    guardians: `${ONE_COMPUTER}, driven by one script`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 1", href: doc("docs/EVIDENCE.md", "1-dec-15-the-gate-runs-on-the-openzeppelin-contracts") },
      { label: "gate/deployments/testnet-cycle.json", href: doc("gate/deployments/testnet-cycle.json") },
    ],
    recordedTxs: [],
  },
];

export const explorerTx = (hash: string): string => `https://stellar.expert/explorer/testnet/tx/${hash}`;
export const explorerContract = (id: string): string => `https://stellar.expert/explorer/testnet/contract/${id}`;
export const explorerAccount = (id: string): string => `https://stellar.expert/explorer/testnet/account/${id}`;
export const docLink = doc;
