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
  /** The run's confidential token (from its evidence): the transfers are read from it, and a scope R_e counts as checked only against it. */
  token?: string;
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
    token: "CBUXL5PPMPQFK43P3EDYLGNNFZZ62BCARPITCNEVTBT62WHZLUEBOI3M",
    name: "Full demo, Dec 16",
    title: "The npm run demo -- --full recorded on Dec 16, on the build warrant-phase4",
    summary:
      "One warrant for one real confidential transfer. Guardians 1 and 2 approve and deliver; guardian 2 slips in a partial of another transfer on purpose. The notice date moves under a new order two guardians approve, nobody publishes in time and anyone records LATE; at publication the contract records guardian 2's WrongPoint violation and suspends it, then checks one published proof on request.",
    date: "2026-12-16",
    guardians: `${ONE_COMPUTER}, three separate guardian processes`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 5", href: doc("docs/EVIDENCE.md", "5-dec-16-the-recorded-npm-run-demo------full-on-warrant-phase4") },
      { label: "contracts/warrant/evidence/testnet-demo-live-dec16.json", href: doc("contracts/warrant/evidence/testnet-demo-live-dec16.json") },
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
    token: "CCTVBSRX6M7BVNA3WSKWOZPXT2X5LKLOJNMJZ7QDK7YILGHOSZ35Z52F",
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
    contract: "CBTVBT2POW5IV336XCRMRYRUPDJI5MJKUZ6FO45AKUJ4YEJCOI65GOC2",
    token: "CAJLRWHX4RVEHITRZZ6KEUF7DEPQ2J4MDKH3DMOD4K5JTLWE5CNSBUAF",
    name: "Sealed orders",
    title: "The guardian guides with each court order sealed to the guardians until its notice date",
    summary:
      "The build warrant-rfc9591, with the text of each court order sealed to each guardian: on chain and in the instance file only a salted commitment and the sealed copies. The authority reads each text from a file. Three guardian processes run the commands of both guardian guides in Portuguese; a leaked copy of the text is refused, and an entry that does not open its commitment is set aside. Warrant 1 is approved, delivered and extended under a new sealed order; at the notice date its trail is published, and the authority publishes its texts with their salts, checked against the commitments. Warrant 2 is refused: its text stays sealed after its notice date. Warrant 3 is opened with a notice date 30 days away: its text stays sealed.",
    date: "2026-12-17",
    guardians: `${ONE_COMPUTER}, three separate guardian processes`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 11", href: doc("docs/EVIDENCE.md", "11-dec-17-the-court-order-texts-sealed-to-each-guardian") },
      { label: "contracts/warrant/evidence/testnet-guide-cycle-tipoff.json", href: doc("contracts/warrant/evidence/testnet-guide-cycle-tipoff.json") },
    ],
    labels: { GCEH5NIDX77ZT7CTLBJVQB7KYWLUOBIH2PTQONTIEHMM5KQHOSAZUBKK: "Example Court, testnet fiction" },
    transferLabels: { "ec0b566870a1dd0961289bcc2fa22a804520f94e3b8608ddc52de4b75984862f#0": "the sealed-orders cycle transfer (5.5 XLM)" },
    sealedDocuments: {
      "4a24c20506a2a6a427ab937ffa5f8d125ac980bc19db4502053623143c388842": {
        "kind": "legal-basis",
        "authority": "GCEH5NIDX77ZT7CTLBJVQB7KYWLUOBIH2PTQONTIEHMM5KQHOSAZUBKK",
        "boxes": {
          "0": "1fda54e29712a06dc9fda9f148949a82350f2251570517f7cbd58176aa0d9a54bf7fbc5a8ce5cb9f229f5d3eefa01a91bd13f159ebcb73233197dcdbf83e749d8df435fa489547d1f6e9165a84f862181c84f4975db264a33c3ae0adf9b41752eed47d88d3584439c57f04859b58b5194a9b62914249fd4e1a853ad707b71c48987c763a681e610ae6d322067e30973ec6eb008d9df0aa3594a80acf8d33c1ca06583bf7ebc84f5b7851ce1dd006bd6d63399119c032bed24b62eaaee822ff2a8a06357f1000b17bbe3c4ea615fad9d9b12eab65a0004108c728bfb955aafedebfa78f70a184c5e6e9699be3a9ed026d6e64eabc5d2e7090308eb4bffdc8c658ad4ae43f15a39e0b3639d02252653f3316d090747c9d336d47006296a89f9a1549b92d2b8c6797c7cb63e00333a6449d200e462c4a7a352211ea7f80",
          "1": "634e77d1f1fab7dd3d9197843e209802095ccc3d09247fada8f6d9621245cb40ac7df5a106c9e92e4240cd6edbbb3aa3c6824f0c1ab1add2c521b036c74dffee072ce508f26dbbdd03bda117345a08514453d8431659795fc64299f16ae3d10f99b62b14b9969064bd328d3dc614fb25669921c7db01befa00804735236bdba15d8b09230c872ac4dad589873c86b261f98ab3fef1dae23b28156250badfe1822e3e0544e5eb80874ab4bf49036a17905b3d31b849b2dc38dcc991ce65bdde1233a0ad393e6b407b3e2231fea79d490e40b1b97b9138a4da78516960a8bd15a76b820be8241c6f0a5a47df78fe78c746a8abe622b25353581a11550fcd5000e72170f4cfeb0e96a33a88b6774c64c424d363f08bf47fe356b4a22071c0a2834a106cb378c995f3368a427486d279d89bc543279c69aa7a9b31289a61",
          "2": "2a58f7fde349140f8cb63f8be536b99d633b652b47d370342e200d406e078722142ad8048155d282cb728494783d13ecf6ba047018281e8bb42d66a072ef3f4b2fc609d706f2b33efb56a1541119b5782ae8fb729901b96e41caee4463583aa1ccca5e1e2c4363ea0ed9818339227710ce399c941f92203b02a0d2d7b7b3791a4f8545e81458280292dcf34aa843d176c7cb3d6d448b7b7fd0c4ea71d812b2daf888eaeed558b8475fe1c0bd22278a3dec68ea9e9fa9a35f389667cdfcd267c542c6e104c693dbdaed683adc3a73bf20124e80ae3979d115509c8ab721a8ad538266e4c5311b38100e46e88e6f71512be5a8a6149b41e0b145febab5a1c04ba4d3f0946773f7b0ce0e79b0a1fa012e5ea837bef8ed95b436dce703d01de5d5ed376f3eab8150de0683ffaf1815301722c6d607134e2bf992d36980ac",
          "3": "782ee75ebe3b36374a56b8ae42068147a50db4b66f1104300f25b6bde46dea25cf84825ab5dece5898e322aae3c05f01c400e831134e431009ddbd0a11457f94ad976f18fa6225adabfe5060cb071566723a6c3ba187fc1de9ecb9a3d5b84ee3d918a664ed8037b071a56c1db22c564b1e152d7fafadc2054f6b75b39fa2710b1944d84cce307565e18fc40686c861245410296c14fd2157471f71ff0f1e582603ae4d4e2edce4280c4ea7a9ab502e6141f9bf130da83db2a1f65f9ae2297254187dd7b0fb319146cfb24981814db791d15face2fae988040ef055c4395f50d82366450816e17e4ca0ec41ddf7097932d550ce495aabdf027b27f73cd68b0b1cc7f49c0cb17fa7687595cc6c928acd73990e0874ac5130e4aff36f99cf82f739f350bcd103c145190efb04782dbd2a8500946b4ce983f556a3a30e86"
        }
      },
      "531bac4831eb9c0a5e60594e339fcc13222b0b4f0c87039a7df7d3b932f69f2d": {
        "kind": "legal-basis",
        "authority": "GCEH5NIDX77ZT7CTLBJVQB7KYWLUOBIH2PTQONTIEHMM5KQHOSAZUBKK",
        "boxes": {
          "0": "71331faa5066754ab0cf6156ae2ca1ad992635bef0c0af247c85fcfa68bf816fd584ef5dfbf67db0621ed0b1667ba1a00822acf9d36b73a1cf1d87756b1ddb22fa5d96e8d5d08dbdac16e19e57bd1c340da9311a4005c8d93826610bcd181912dd1be0a3d3ed6f77fc796bdf1f1f0e37bb69521cfaeaa2c82bcc79fbed05739b077c2dd2cda02444ee44b631bb071aed836d2944466bf7063a43d174c46e5532edca57224c871375566dc8b6878fdc18d802aeaa27a88385c8166b44d921eca8fc1c097c6ce1e309ddb57ea6c0dabb5a89d9b1f2c030255373ee28af7204effed4b0e5057da84d38bed972619938bc834e524e30bcc189df59dc4934a0872b5c7235f2e020f2f1e1fe369dd97fb9a6695ff30ee8b27f1b82a1a5d60e1ccfe4c6930e44fe462425c645174cdd59f1a24ef01ab4d8a500bb898682cc22",
          "1": "c6ab8c875c8418c5d67c714b8e0bdfbf5137f505027ebc911f1d1b6a2f7f795dd9b6aaf215def1913a10f92792457fc8202f5557d7fa1bb127dbaf5c7204c680a32210e15cc1a55aaca1f5e97444d53b2794f3c772d71271fa3805643ddd41d74073c212b71c92854bfc5df512f5081f6ad4625ca9064d8ac44c592b28831708d94fdea67276135b6eb3c8c1cafda1cfa88a996766f9154b48a2433377d06d1c070c9d8408ff9c6c45feb9cb1c365d8a009c586425f550aa82a573d6f52a3da5ee38dbbc9f9cd2be600f122e727ff4cb759bf02dc0d94662fb48ce5661196014eda0f7839426c996135d11031954a4896941c8f7bea973a62c8a4e9f80dd40b02ea9c2fd729a265d85fbd5ff5bd5182e990ea01b2a2d5efd4389f0055b458fb12de54a2a14acf9c6d447047a8fc960d900b01734c599614432049aec",
          "2": "5b2d5e18fddeb679c03a3f487f6ebb7d4cf09fe1e8003dcbd99b1c8c4029c0161093372dbf970099a6362a99e05fe449593526f6fc74d2a915b480b7b779eccf5b4777bcb8875e65b88d73956ff00d704fee211fa9913311982c506d13fa94397d34f984ac04c6f33f02b95afd07be2be691b431168de7c6048a71cd275d3261c2913f81f43de6677b959434b590e30274de50c7dca663d9c77afc735fc6c9ef80d9f504fa7953f8a5b8078dfe2fd04d4b47b0edc34e4d57628bdd3e760de6f75f5faac1c4f88c4422d5ff845f50ecd3c2e4ede70ab84f1ff46a048522097e70de3f6303d5b35c4f5405a4e3f0cd74c909d40144e6c69ef20b8847e89d05ef0fe5520c957f055048cb0cd787e782450d59aa0604aeeaeb0c9b0620196b65f95c4d43477791dbae873309c20b3a9f66e80cb7deddf490715af3b80c00",
          "3": "dc2c530a037bfe7764ffe9239d1398bc09e254de19851cf6bdb301f99f99de2993bc5ad59a6f9c1f9d560aef798f8f2950bb9c1a26be105e491e04927b6865d734e8ca0cc708914abd6c3e70fa0773ef356cdc82be41e0633c38d0164800afa6964dede6992ee4191711d41808c4e9f1dae0c69ee06628e575270b10727f4b270f7ca1318ef2885e8ebde24913d9dc80e07bb8671c1a976453b2739c0737226cb3614a347b2f8eddf18452bf8a413b0a2649740aa08c78988637dd4c05843999a1947842ece50d1e036efb06c1d612d9cbdc21d71764d76a6a031eccd4b69c54b3fbf37153d82bf10029ca238acf59883811ec432085f95c1953ddb14459fa7b032d01dd511765c7297c1f6b9bd284a34d11bb1e16355583f5314279a7862d1490024dd37f5a945a75fd1a8a3b3a2c7a82ce356144e4ea7d00e6d3ea"
        }
      },
      "9096f3188a40612c01dd7efbf740794e32ac4ca0e7cf4be501d5bf9746a72257": {
        "kind": "extension-order",
        "authority": "GCEH5NIDX77ZT7CTLBJVQB7KYWLUOBIH2PTQONTIEHMM5KQHOSAZUBKK",
        "boxes": {
          "0": "63d937cf27898f3a85651cf27033c56a20f26d4e07c8ff354623f17126c24f5d36a07ce045566d31af362c03adf00b43967fcabbf34ad4bfc174e6c4c0107b2bb1406faa02f349abe4cdd6347eedcfa294d048a9e376564beb0e938d1fd18c94096bef6c96807cdcdc08e90ece0cbe38e9823546faa80cef1e96eac5f503d6fae918885d8481f2682b9c3fae06b930cea0d72842dfc664986e5ec84ad3d9e4478fd4c6d3932811e20ba077463ef6cb6ca671b3620d4389e2b706c812eb15f308a7b09cf0d50ddb29a908cbfaefc8c91725e21d2be5f6f55d668697ba805879da11d5432e4f2d6c70640be9c9d1b9bdeba1bf3b6fa24066e8376f99e8e34ad54351471262d385001dbcf79ee914bb6757eb9f7f70dab6f1fe97fc331eb2d4768956e567cb604627ea964f580fee6e3c8487daed88cd0cdc2269286215",
          "1": "86fb15da4d865ede85c56b0d975590674c4c58cb88de94d2eb0d5a298be34a6eddc029db6546d776d0a613904068678ed7a3420346b565b6cf358ab731ccfabcf3a1359e311d13efe82c4fe341ab664c06437517f9bb018fc93ccac3a539d4ebb505afc8d4478063c73e4d6236e18722dc0d9ab6349796e09134673e54df329df9150c57495b58aa5b531581a8d4d816adf340eda73c1abd08265c6bbebd755173f9ec81b5774f07c4460d3dc41d1c34a00d887ea91992e02d661cc5062a07650ba9875497d9c61b0ae3d7bf0bc652cc8bb83deb25a302b5385ab9dea1fbc777e15afab233888e8d3cb14d40329493186f6b80899eaf6ec6a17993c331220bb7772962afd7f4583e9b3328fbf842c4988602bfc3778da3d61a7ce1d460f33d4bf8660419b31a457a05483c83ee6dac2cb0fb905f79c4eb1a25ec1244",
          "2": "bf6921db1569057c9cab952420408bc5551fc5d2b9738c61dae1b5738d5cc81f6bf1464bf53346a432a7d563e6c795b1508e1616251c0e3faf91a322fbbcd6c39d8de250c6d2b6907c0253085b736425de3d68b27f464b1a4638c7e083ee7e91814369508a4e6c0347a68a7e83daa403bbf8bc94ae6d8caae01f3d6f38a45256c442b2407d555c6d7fb7c099da3ece5db589e33c664de53adca951bebec31769eac0fb9780cf9b3f873224fa3e59778a54511881b69e0b3b18b66af4bc49a24a11524a7bda222b040a7a06e90628b290d1b7587d2f106d75606522eff0cde6b8951a9ab605b99ccaff33d2b41041b4622491dc6e57c4c9c249c0bf79a5ae23579c30f38f912fabe35d5dcbcaf0349828515b6bc78b3b30311c4ceb9cf49157d8a57d291135b283a05dd461731c42c568ff8298ac12fd024355b0e9fa",
          "3": "4180de2c973c53050b5efbdcc7530d1276cefc073c689098e2d6fecc0ff5af35e2790262e77dfe9c3de2b77a873f65fa8a8a09f3ed70a4e22f853bea655bad2e96dede2b4fa168f2bca7a4acc14e77578ac5af2706567665f2b56842a7778021c19845f51d42614507d88260d479585828f943d1eab51ab3dd0173011b6413709e0bd264d93d59b77c1fd5f592f3a9ba9648f9711b6a0b09ba953111c22e3e9c901b6eee87dd19e5e46445b2806c5720265dfeff50f4262dc2346714fed568673a27754e71f0a074afaa73d6b16a6263909f08e32da0e8d0f7b3f064b684a43bcbe9a5694b83e309141dc477f7986659220051880fb76f0929e06e76dfec5a4461061c20f105caf7886b5115a32435d79707bb6bc9fb51b90c3238f8bec84ebbd4da0657d50ede8ae8418d72cf901b5410e3de961e957272a07e3f47"
        }
      },
      "330f4a59cc362c6d97d6100618b975c91af6f710e17a1cff25c0b8dd5b524702": {
        "kind": "legal-basis",
        "authority": "GCEH5NIDX77ZT7CTLBJVQB7KYWLUOBIH2PTQONTIEHMM5KQHOSAZUBKK",
        "boxes": {
          "0": "bca9ab941accf6e8011b3635e5c9fc5a941a67e2b8c4846ac6069d4f1544131a8d0ec18f22d253a815b7a3b8f1f1c1839659d393d449495646ed87505c7cb38d3ecfac24139484d4c11ba4a90440efb9e14e8a4cbe9bdccb85aaad42b24ae386fd3015781f9bb5aa18d823b024d0e1b2c7d07d32bb0783e998f066380bb142a254e092c10d9fb5fcbd789c4c4699aeb5e3dbfc840f8ac9f0d70fe1878e4d86bff5aa8867091687de21e16330330ac079f21412483bcc81aae3928baab582a9fa82b1722142e7a3f1f3a9a5c51fcebccfd9257a22d1276ed792b975ce2ad281156b28859634cc44823451956831d06cc4567282e489b44789d242195805c92da8ef8e20cb24be99a3849d082bb001e037a8d819d281d4f63eaad3bf39ae708c1f7800929afefef9023b6e35154dfa1382eb1782b551d049a3f5ecf01c",
          "1": "5a7aa973c2b238d429ddf36eed582e48530999a212ecf27fdb797f3736d3700c0279ac24b3006f5bc26d521459d55550342504af0979b575f999a5877a312b1c8cb9f99eb8d6903fdabeb330073db54178104db27adb455904e74ea5e7bb744bc7c2c94832a968588f5c8a5fe4ae7a14c7181e010178ed53e871d64fc3661e66d7cdd9f3c44613bf8b552aa028130f93da0bf60ed32275b7d14dac5ac5fac137cb0643b3c652516de9114005fe4b2f0b2de3def59359446955efbd478a43afd28c08151ff14d90be1500ca9a00ef2fb7e9c7a55a06de862e3135a8bcfbcea75ddc4c48affbecfa3ff3d7288563bfbb8b16b2854462e2bbe1f7ac2829f7a999dbe7abeca6d8bce5c17582ebd8b09743d54b9f405f79d7ddd6170e005178990f1e2c7d5cd4f1236104a8a0d4a734a3227864394b9d48d94e2e0b42c595",
          "2": "2063ebf46cc4bf7c6788875174fb596aced52e5b57a5e39a0b94651344f8805334dd279971676b442b5409fa462d8d3d418aca162a67113e4838cdb5399524934b25e648d83015d5b4b3bb2933eb06d142af23cc21bc45183ed80b54552c0e5956a0bafc23e4a7c4edfb768a256a3f76c5386b56026f5b4927db9b49a1f23dbbb2354bc4c58b616f0b0291c3fc5dc19be78ce5c6b73b1ad80fb668b5a7d2bedfc80c6617325e59595af907d5c628f20b7920ae056f3c93073110cff1f3cadb50f50a3aaa87ec13a7969ce3fb3954d94eaf6fd0e4697bb6398df0d54841e751d1f463fd8300e228cfef60f6b1a0a2562b8a34bcd7f3beb3a3e5c2a4d80c674db30b7a49c6b21ed93f7da367fdeaad80c84fbcd6d9506a6a1dcb6d6d89261248d89426ed192bc2b6c24302640909e7e6d6c61903124bbf89007e0f7e32",
          "3": "518643eb607dc300ca251ec4ede3b4a94a1aa2df42439503f132b4b94cf8a63697ed10b84ddf7173d9fd3ff3e193d9ca267f49c1efbb89bdf98a82c5c5ee37c40f8ef3352f201e05f864d88dee7c7d68109ac52cbc5bdfa7f78d5dcf657aeddf340e1db9711ef7d912ebc95982af639ff08c851d20ccb27ed4bbdf26ce157907da928bfd0dc26dac4767919b2c8f37e638a3980903fdadf63101fc6f0163f583663870c1a1137dada09d836ad61de1b4980a6162435df79dd2b30322063c53020d1c4b808ce08ead5631a5393aff9b02334ef9a227fff4b77848c34b8ac85bd4bb41eb65b27cf1a7dbd6821a62a861de224d0455cd036abfed9073cb9df5d4218e461d0aaf1cbdaff94b389006446bb37843963e71822edf44e7cb30fb56188550a7d802ee609187cbbbc0ab05f9bfcb7964155e094bb2c4d3114102"
        }
      }
    },
    publishedDocuments: {
      "4a24c20506a2a6a427ab937ffa5f8d125ac980bc19db4502053623143c388842": {
        "text": "Example Court, testnet fiction: order 2026-12-17/tipoff-1",
        "salt": "ca899fbec955ad40f92add581864ed724a58e8c28a3230e879adf332f7d785dd"
      },
      "9096f3188a40612c01dd7efbf740794e32ac4ca0e7cf4be501d5bf9746a72257": {
        "text": "Example Court, testnet fiction: order 2026-12-17/tipoff-1, extension of the notice date",
        "salt": "cd5b1fb7272afa393c967c04a80c79c6f8a1f43f137113edb31cfefcada5bd72"
      }
    },
    recordedTxs: [
      { hash: "240298c1cce1d38e2fb1f5e6e9af592878013f6014dce8bf7e73283b529c5a31", what: "npm run operator -- deploy --mode bound deploys the contract" },
      { hash: "8559db2a67ba5167866c415f9f9914d037608580a97678e1babe73ef63f19f6b", what: "The registry binds auditor id 0 to the contract (bind_auditor)" },
    ],
  },
  {
    contract: "CBDJIMI5VROWOYCUO4O3LXUXC53TD5ADGGWRULPT7D3FCAHZWI2UZVP7",
    token: "CCGKGCFCJ5AXPOLOYILH37VIXPOLW33J42RKEGXPYTFFRBKIOFZT3NQI",
    name: "Guardians replaced",
    title: "Guardians replaced, same key, on the build pinned as warrant-reshare",
    summary:
      "Three guardian processes make the key with the commands of the guides and prove possession of it to the registry of the #983 fix; a confidential transfer of 6.6 XLM goes under the key. Guardian 1 proposes replacing guardian 3 by guardian 4, guardian 2 approves in Portuguese, guardians 1 and 2 deal their shares, and guardians 1, 2 and 4 confirm, each proving it holds its new share: generation 2 starts with the same key and the registry unchanged. A warrant on the transfer from before is approved and delivered by guardians 1 and 4 (indices 1 and 3 of generation 2), and the authority opens it; the run ends there and nobody publishes the trail, so the warrant shows LATE.",
    date: "2026-12-18",
    guardians: `${ONE_COMPUTER}, four separate guardian processes`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 14", href: doc("docs/EVIDENCE.md", "14-dec-18-guardians-replaced-same-key") },
      { label: "contracts/warrant/evidence/testnet-reshare.json", href: doc("contracts/warrant/evidence/testnet-reshare.json") },
    ],
    transferLabels: { "a6a8eaca9983a4babec72ff12bdef0193cfabac81a0e2e8d6c83ad4d46b647d5#0": "the transfer made before the replacement (6.6 XLM)" },
    recordedTxs: [
      { hash: "596727f3e47412334b51d139ab5c089e9f778d9d01c763a3ccc35f19fc82251a", what: "The operator deploys the contract in Bound mode" },
      { hash: "d6e2a51820d0f522520f0d6f172712c38891714fd4b640cf93f34316404c01d9", what: "The registry binds auditor id 0 to the contract (bind_auditor)" },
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
