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
    contract: "CCCM55IDLPA7WAWUBNM2GWFHEYT5XIE7WDXEORFVXJ4SYDRN5OLJJUHH",
    name: "Sealed orders",
    title: "The guardian guides with each court order sealed to the guardians until its notice date",
    summary:
      "The build warrant-rfc9591, with the text of each court order sealed to each guardian: on chain and in the instance file only a salted commitment and the sealed copies. Three guardian processes run the commands of both guardian guides in Portuguese. Warrant 1 is approved, delivered and extended under a new sealed order; at the notice date its trail is published, and the authority publishes the texts with their salts, checked against the commitments. Warrant 2 is refused; this run published its text at its notice date, before the rule that keeps the text of a warrant never approved sealed (today that takes --unapproved). Warrant 3 is opened with a notice date 30 days away: its text stays sealed.",
    date: "2026-12-17",
    guardians: `${ONE_COMPUTER}, three separate guardian processes`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 11", href: doc("docs/EVIDENCE.md", "11-dec-17-the-court-order-texts-sealed-to-each-guardian") },
      { label: "contracts/warrant/evidence/testnet-guide-cycle-tipoff.json", href: doc("contracts/warrant/evidence/testnet-guide-cycle-tipoff.json") },
    ],
    labels: { GAEK3T7V5WGKAOT2IBH3WGNVE7YRUWY64MBI7DHQFVRYD65IUDBUCQNE: "Example Court, testnet fiction" },
    transferLabels: { "14cb2e33d1ba1be6926dfbccac35ab9fe6350a9b79f679505ddfddcfa97b11b6#0": "the sealed-orders cycle transfer (5.5 XLM)" },
    sealedDocuments: {
      "744c6376377e7f00d588ab76662aa902fbd22f0c8ec712c83a72cd36f409cf53": {
        "kind": "legal-basis",
        "authority": "GAEK3T7V5WGKAOT2IBH3WGNVE7YRUWY64MBI7DHQFVRYD65IUDBUCQNE",
        "boxes": {
          "0": "a7f4ab4234d7b21b624ac8fed99f2f3aae3b6918f2ebf3dcb3e8bd557572c3484757ff4db0a8adc266863d58b099569c1f02db20522e4f0d3d2f291b607fb873d22f3eefe9027c01d33fe21e7338a1bb70b3cde17285d77d19a67d5c2aa5e5082eca39bc123de3683354f046e3066f85f1efa7c201fee76d4c66d6e8f766c6fb2a3dff7983f35451997e3aa1d95beaf8a10bdc929be26b8bb4a162a62209d5a479a8934a200bef0f7e663a7badab1a811beb0f56a330830c242944e2c79c9e4c2a17f7dc462d36e49c82cef7b9a31ac30fc72eb685dd942b41a4bc79ea9f51ac732c7050196e204360452de1a0ac376ad7670f1a7e0068a8c1935992a5dd0bef5f0c05d5429200268acd05ca505c206734c5bdf17c7dfcfed60222541d8e8ac181a42c76c5ec6551b691de6bb507a6ed67ac4075a7c8c8763791672d",
          "1": "4d19ac1e9f159ebd0f60d71782432897f119e04e0aa9c28d2df7270a30b0ba2396a27a3498cd0dff5bba4c834d1c1854e371d722550285e14bb7794171192f3b81d6801ce4e22562678daee50fba565d50f97346a3fa19470eb283e58ac60350517acaf6bac6ae1d7f5edead7d477a6d3275918edec80b177d54322d9505d209232b5cd049a04173350f2ffb3ebb0772b5c9c6d9243a376bacf8f1da97a3bcbe49c34fc18b2db43ecafac7c08e9670d5ce18a8af2bdd2468740370a931bcdfd22cdf25426594303b7935af3e2f315c4ca513560c7b7174af546770ead855d5dc87c71827edcc750363f0757a3e28fc6f550076d2008cd4ea163bd6f9714f963c5bd22984341f1ac2617cd2623cc8fb3cf59f9d55a474be14f98dde85611bc055162f8b785da54ce7f357eeebbd15d8ce97ce7d2c577ed8e13e8c113c",
          "2": "86837e4a8bdba3e85f7f3fa3804449e055c0d7a98a0baf9b3fb1fac1a19e223bfc7c3bcdd021bed0b68dd4be184e646a67c0016e68409cc1366b86fe895be6376194cbb3671908c3c10e67954055d7d9eaa97944337f9f10728a1defb9237e1a557863bf412a8e28ae1312b552032c6ab33680514713e07073210e4fec7673fe7e107654b320ef3928721582fd5c944789911c4c94556b792ab1305fad987f44c9b56fcea4b4da9933911d318baa22d48a89cacf41cc516846ef3bac26447811a378c67124dd61eedbdf627e25bb3eaadfcb1e9e0eb76a21a9163f339419910acc2826529a1d114e46d905fa08f2a95d5deadc0a03a3320446aff0c14107bcad316971c4c1cae4736ae988a22483a041673b06e9c64a8a6776995475dd07a1194f18a184e85fb1b9f61c1c91698820aee5602c7c13f7ea5fac6b2b23",
          "3": "961fbb65f4241ac006312138baaff03b11692e5f7a7c2dfc06e96c1c97ac8a46ce0991f27a5c6c68ae11d1b8f4d088b863cff6d01251f247ce0c11d904cdbe3f34ce252126a994e88433fdbca626110d548c36b643e4a1c1f2d6529edb2813a883f5ec5e8ee3a80157e64923056e1a45e5f6427e163c82bdb727133f7aa9e492f5d8d54f8003830ac7d398848b0ee42415d19116916cdb6d2eee40c5da3e17b2f7eb6b0da43234ee8a2c8a5d5d95befe9568f40067c1de3a200405efda753f9401e56db130a358779f85f4336d4bc41582ce426d85e1088926406933be0db05ee2905161a9f3f172a250c935ed989e86880e4eb710e48578709e88d9c0e4f2b287f4b64890daed8257429527404cd29f7c7a28b8a805ca173efeb90a0928917539d67c6ef41585c70a1fc00fca69374f286acbc1ae3c8d9d419f8c8a"
        }
      },
      "cf1e95017120f240480ee03147338ff4a771bacc2b713171e78618fc9deb8e5f": {
        "kind": "legal-basis",
        "authority": "GAEK3T7V5WGKAOT2IBH3WGNVE7YRUWY64MBI7DHQFVRYD65IUDBUCQNE",
        "boxes": {
          "0": "f7d7c2fe1bf006e89022ae6f23ffcb7382e132740d43c029c55a1b2cccc123029c438e992b46cbf6d5466cf6f73e3ca002a01bdb9c55a850103b0cdaaa1f4082efae25f6eaf3fd59b99b83e9be2424080820af09645b3e23855aa63b9c97dd61bf1d89380373bda8e2ec230ae86ec33a7a25bc903e24e990a5ef3df6d9e1a7cec37aeebd2fd7f00d70ce310d4fce986286e7a172ee3f09f18b079ac11b1f37a11ffa1f9cea425bbfb2883a359cd22723655588a15f1139a7393e3212b09f9524024a53eb5ff51807eb21b377606153b0e0885aeebca674596237bb620f08c46883cb8c640f5678aae8ad26e168ea9347e7964cbca10490be79691456d1ece81430d6ba5047691b97870c0a7085dac1465798db53df02ffed5f72fb830bc8ff08c14a228d3b0e29bb894f736ce37ea726bafd92e0ec6eb32ab83acef3",
          "1": "b0f96cc1e77a2cb2b75928bf28e4cad94893767b245f1e625ab330f895dd830456028a4cc66ec2ddb28f15174299846db6e53f9bf5aa225ba1bf3f440d7d93205f92b0a847edacf21f0791b87addca82f914806117751a4829590a58db092d37d1b7dc95022428368e8cc846c5707f75842698da6dc10e87077e821d86ffbb99dde04ffbfcf598f149dc351fbe287ebfe23867c6e0080ac2ef2b47d9ad5c999dff435b1c249419fece950df0914ada8b8fe984a5eeca64870699d76933ed7cb5c1fd688d75ea9f7cab94f4b587865411795a0a3139edd864ee3a724d6df0709c641c18c406fc5e90f38e41176bd51279365ac444d0b00ac9176722fe0231164ca6090a002769cc0a2d6c8de3b66f8dfe88c277ef8b17d157eaba9863d08270205a01776e246106a1b894f714e232a7fbfeb5f0224a00e6848969bc87",
          "2": "58055ee3d04f8ef069cf553e567d98b4bd184f6ab0ce5950a23d75558ae7be0cbf792985e08cef57253ab6242c6a869b1a8238bf58905f81c3ce66ccc7fb5cb4f53959e2ff07a1b8b6fec9d636977a31056968af8ac03b1f3da4c21cc7f85b8720d33f47516c0b50acd84424cb824769f829be7ba45dfd165d3d5ece6b0cc6a6c154330adc5f9d4e3d463bf29244e3246e8a700ce7517c515d73001869dc21ce526fa5ce336774ce2b095dbbb90b1241387a1495fc41b479239a72388264eb26715df6003295d3686624a63f2429d45a8ac6829839819eee530de377f85c80502d27c6fc6a24f9b8f04080f6d9b9589bfdbf7c5ff8cef51867e5c8eeb99ffa1b7bd38ef546d15421ae3a881af7e77f6de783c8f9c5cd262852a5301ee1ffe484c3c8a3690c429ca72b1248d3fafaefc6edcee85e080c7122b334a630",
          "3": "6ae28ba7dc7f3b382befdb6051941f3d688199d3cf05a247660008e713022900c3359963f78be73d5befaea221a6079cec53e27566b3f4d8e6793a9489f8ec008398f718497625b10b04fa0e6485d2c6dbd03184bf09891d0d80d4d535506808b10ca0e8bc010ae79eb31d5c32115691e5e165ac01413aff1e28383912184024b31dad2ee0dd84cf9547ea99d45e95fe26a12f02d67baf9e6fdc2ed4c8a36b1e86b599e7bfd15b87cb26528589c6fc8f33bc73dd3138d476c3659d6707ff95a97e23de5fd26e1e1edbdd7298344a84eecf93ce020e42a6024cade1ddede32fa7611995856766739aee8d58d8f8296000730c413d112d52014ea4962bffd55f6d5bbcfaa0e0d701d83e2dc5534237bdc98d1aeae6ca675a5d590369751ff028a464e8d24fe46cd208171773ec1f4ded1f7c8ff2e1558bb64b2a8453e0"
        }
      },
      "a3ff1ecf9460a51b35a022797ae2273d8ec9f7866ad8bde75b2671936019569e": {
        "kind": "extension-order",
        "authority": "GAEK3T7V5WGKAOT2IBH3WGNVE7YRUWY64MBI7DHQFVRYD65IUDBUCQNE",
        "boxes": {
          "0": "f30109683fccbe71c8a07a59761648e6694a3d6dba32e5dc77056bfffdaf5a067b315c61b7bdacad04df40a414a1a82ffb6cfbdab4f1d7f8e17896efa3face804d9e6c6a50a75c4bfb6488f88b133357e9121950c34e7ab56ec03085ce1bf2610665de521cc85fe5f50e89fc9c7a1a94de616befbc8ad206dca27a6bfec6b2bf9ac20a015a6c4a2b42dfca4a8f1af59daaab7e928681da47b1ea45669caf8ad6827fc0cb8cac1bdf09c5ea0bd04ec69a5dbefd5de14315f679b8b109fe1fc04aa791e58fc0d01a9967b4c16d34cc52b86590e1b39a501eb8dbe125b55f9e2a39cee8243e5f3c932944a5b5d83c224447c28d23ce3d963e722215fc4efaf967e08ee1e106a6b99efe85b01e9f5cb2bc330d653a137935031a729dd643413e6c4cc260abcfb6f4c111aaa243c28d3c4716b8c43bce605c7452908a72b8",
          "1": "e5af521e28257418ead175c5084eaa3c92946755ccb9eafd840dfba2f237bf0c445abc7933270be183c7012b1e7f342eca47aad8aaf62feecd12d9469b40c85310ee379a67825d7be0876bd398ecdc785a52d103942ac6fca1fb35ec9a5e4b953ba4479a937633ee5d55864c751f1163daf6e14a3d53a7ebb840b4fc7fecdfb81bbd6d3e36cf7964331847bf46f92a0c91cdd40d72b2c68d3b97ad2f7177317e19fabb2dd904e3ac68b1887b6b6f23097c72bebe17df9d6569c65489bef9333e9bbf707fd0a4eefae37a2be712e2b5e79b64376c587627241e5ef65b130502a2cfa23bfe08cbf91ff5783f703df2d62c51aa10f6d595e5a0929c09d1d050cd3d3a10e21328d97b5476dffcd0695fd4d63a2a19538e783bd9c4b66dee531e2f17ebf1157e82b9f34522e163abe2f936a245f6dfc1feb9485e37f60e6d",
          "2": "964f0eff505eddc09f97b83716700c59f70e7557e80102e43d299545e9c37352eb9bc1db0137b2ae3ad6297ab37cac1ddbc9a42013b108a4e21e1e4cb739b0adc8a0ddc8db7e33cd55079052b3f61d59822c34572bcf99fcf9f09e95c9d4cd13a991ddb7ab71e9175071a133877e0c52e5588fd877b6c79727fab78c548ca044408fb51d476732ddc66ebd3afc5508bbf1237886942cda6a0082365eaab5b394a1bf6fa13c251d98c584c9a541382807982272ba2cbaf7839b415b7684b84f1364634f5a1e51a15c638164a6843884ff8d84f9e24901b24361158a03e94d35af326fa467433c9fd5f620f31349c47cebfb6bd4e812b9be8719f5c7053903771779f042c82976c13f4a7681de0360b297998d40fd924db4de8d8e7c46aeedfe7129e6c26cfb2db6b535d2a31dee732e3d242ca820371af1c652381b61",
          "3": "c973f36f7e3e7f6cadda2a0f2afaf8ebccb0851dbd16eea42958b9fb8fbf1e3a4ab6ed35d053ba612b0ec0a4480faaba9bbbddcd88af76d03d5c06a5fa3a60d35d0a2920cca2a7bdd38b1f8308844ee6310201e5e3956eb9a1dfef7923164803ceabe960aa19405900df6cbe25f270e90505696a4ccf56524d62384f196efa255f258eb4f58a3608ccf10e709b05ce1e2c93821b4757a359c7f7c7a03f9f0519f54f2e197cb4cf9d7c0eb0188a4a54e17e90d9b0a3695066a648964c35807f01ae76f2af96f75543f21aa9f61471d70fb84e30ab6f933bfd0f9b877ab7b5aca62a8f47f1dbfb1a0b2634a8bcdb9fbf4768fd7b763479274ea67ed7fecaec3808e091396710dda0a0efb499ec0904c1f8e2d8ccf9d7f6c9a049df83bd4e60e0fc4f1bb2a2b77a03c466e005ba9e40ef7dfbd7eee3a461ee7151686f65"
        }
      },
      "134c3f9bc3bd3787ada63dcda1095d8ea62be09f86205739b2139c27c34f26f3": {
        "kind": "legal-basis",
        "authority": "GAEK3T7V5WGKAOT2IBH3WGNVE7YRUWY64MBI7DHQFVRYD65IUDBUCQNE",
        "boxes": {
          "0": "f66b35d2af8d619d8bf5d532d14f4247e7739829ab545b707b2b601559df47463d3f29acf28a096d4fe8173fb2fbd168976fc16e0984b5e04b57f2dc67b903043b981831954cc6d0c00f56f51e23fd3106a7d5f3084eef45e6bb5a11a997b8e14ac06be3dd45cf101738a9e906ddf56d50571ba5a4403b4221a4865d1703d31e3593fc666d6cb7eea17949104c5bf9be1b29a444fb6d36780c10e7e17b6acbb7e63b8119731102beb19a2b6a8ccc00cf3e053e4d60e5ea299be25649a286c5da9672f2dab57013a843fe25cd83895d05ff6af7ff3a7602888a68cb00bd23ceb5f5ae523c3d0eca53e8051830c09f09c279ec592faabb2ceedec747edb4817afd0516b81081e1e65b5ef5bf3e3fbb83071ff1db6c776f4bc57f0d098f054c90a881383e2c1f1a81a6d8acd185d233338169033f41ab167601c48eef3d",
          "1": "1ec4d01179ca0764877a5a5edfcea7ad5710864d94e1ddd32e31f5a1b7f74314e4489cf5b17fa47f37b4d46ea5cd9c9260a2beb37572f36d3185a32fa98e344a5bb654043a3e324b8fbafb0204f008720edc4f6048c3a0ee5563ea6776ba144fb00c612aa01707088ca026ff9f32f6660c6ac7d3715b24b3bcf7a9e2bb5b8334e8b325fa353ca71596ea75f6cb8de9f1f1a9ab493d4a0f8fc803cf596defa91cdc487e9cbe02aa5d23d2096d63766d8f219020184d23ba47bf5c6854a6015e1f9df6745afaf4504aff3f75cc1009f11793a7375cb3c559662a57c6b36e0e3d85331e07a97f5e5126604b8deab23991d361c09a65cceb41ac97ffea596104bf260d941b424a9b498dc07482480668e2044f932ba3ced41666eb1f3ec40c0d9162b30658a4283383aa340d6f2e752209679162593cb4e2d1eac1d3861f",
          "2": "b1224446166a555af223c423456642ca498ecf48f30728bad7abb6b537cf2f479c5f8b35309ae08fd4837a20f442ad17b090db0d856f396fec37aa926e045d64dc1127fd1c1a9dcf58a9e0934221f15205aa907cb7efaabf7875cb06240c3db7c49ef45a10cc7ea57c0e26fa657b2785842cdf9d9201d339634a323071d14fb0aa3988edd1696ba985b6323782b8cca8b663afa411024da0b06cb6c602c2651f4ee5ecd4d80117cd6977521d2911db72d5fb8c70aacf9acfd1b971712f8fe6eda1e2d2b677c3aacf1e09540db4187c3a8b82758013a680a295776137acaaee2f5f6bb8434e211e3793758e0c0e05967d276f5d00e22a0fc7cbf50ca0961a25d57fcc918c2b4c2f3a2ed8c15696ee1906856b2b8836b3f3ee012be4467ab9d53672df6d44d08b3cc237a39adf414b0ada511e4274b3197f9dd7d0174b",
          "3": "71e8e06aa4d837d93b616a6adf8171b6f43328ade9e9a85293a2dfbc8f166b793894d2c65d2e73ce086e6e048e480539621c7831e6fb722b7b859170e3cc8e2fe9b98f9592958d76296343669a1f044e746193b87d5090198359ea2d93b3f160be6b13f7882eba209aeec0305659df8cd4e96eb5b29b6ed4a9aa1479cd5e0354a4b7f52d988e7fdf2278313b00d5042e8505357c61c940a33af33e0ae5efbe3d5c4f011e91a0bc8de6f28f9ca2da5208830fa1bf356363d31fb7aaa877ff768bdf212830bcaf55e6f77cbcbf213135417db2419d21871ccc6c0f0b26ea9fde24f2da569759f63c13df7b5c8c5af34d4df611206619dc3b03c3db092437b16b596fcfa5fe92494a12fbb17472b3a5f5069f7e5f460dd7a0cbc70b375cbe194878db0a80fdb5fab8ea88fd24f5023c18e45d51797be27f84b24d688871"
        }
      }
    },
    publishedDocuments: {
      "744c6376377e7f00d588ab76662aa902fbd22f0c8ec712c83a72cd36f409cf53": {
        "text": "Example Court, testnet fiction: order 2026-12-17/tipoff-1",
        "salt": "5e8ed74183db94fcbc22f34928366e8d7af52ac61f33d75c8b59021f2525a50e"
      },
      "a3ff1ecf9460a51b35a022797ae2273d8ec9f7866ad8bde75b2671936019569e": {
        "text": "Example Court, testnet fiction: order 2026-12-17/tipoff-1, extension of the notice date",
        "salt": "cfac2d392e190fc050a0f7d4da39bb4f928e9929a5bae89ccf941da35b9deaca"
      },
      "cf1e95017120f240480ee03147338ff4a771bacc2b713171e78618fc9deb8e5f": {
        "text": "Example Court, testnet fiction: order 2026-12-17/tipoff-2",
        "salt": "7ccf1e61810cf91ef003a325d04a4002245e5db14a9b8cef3c268fb99aecbd0d"
      }
    },
    recordedTxs: [
      { hash: "c3ab4993e8248c6f80a144d2fd43bce0dbd1914680a0e183fdfe36809bace66e", what: "npm run operator -- deploy --mode bound deploys the contract" },
      { hash: "051aeb11eaf833c568b9d361bb56e3890fafb65aa20c8af5893c76c3d65a7968", what: "The registry binds auditor id 0 to the contract (bind_auditor)" },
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
