/* Written by npm run site:snapshot from the Stellar testnet; read by site/index.html. Do not edit by hand. */
window.WARRANT_ARCHIVE = {
 "kind": "warrant-transparency-archive",
 "version": 1,
 "network": "testnet",
 "takenAt": "2026-12-17T18:35:39.000Z",
 "ledger": 6301776,
 "rpc": "https://soroban-testnet.stellar.org",
 "rpcWindow": {
  "oldestLedger": 6180817,
  "latestLedger": 6301776
 },
 "reference": {
  "file": {
   "network": "testnet",
   "networkPassphrase": "Test SDF Network ; September 2015",
   "contract": null,
   "note": "The reference instance is deployed once the three guardian cards arrive (around Dec 18, 2026). Run git pull when the operator says it is ready, then npm run guardian.",
   "operator_contact": null
  },
  "record": null
 },
 "records": {
  "CBIVJ4Q4LIM7O74YQCPVZYXDY6JXA6IUPCHCT6U7KBUH3EP4LWN7TMBW": {
   "contract": "CBIVJ4Q4LIM7O74YQCPVZYXDY6JXA6IUPCHCT6U7KBUH3EP4LWN7TMBW",
   "readAt": {
    "ledger": 6301777,
    "ledgerTime": 1797532539,
    "iso": "2026-12-17T18:35:39.000Z"
   },
   "wasmSha256": "a165917f1c39594b6aa1a4d1b2fbd260b37e1bc09d4dbb7babd01101fde5306e",
   "liveUntilLedger": 6794809,
   "eventsFrom": 6163581,
   "format": "current",
   "mode": "V080",
   "snapshot": {
    "version": 1,
    "network": "testnet",
    "takenAt": "2026-12-17T18:35:39.000Z",
    "ledger": 6301777,
    "ledgerTime": 1797532539,
    "contract": "CBIVJ4Q4LIM7O74YQCPVZYXDY6JXA6IUPCHCT6U7KBUH3EP4LWN7TMBW",
    "wasmSha256": "a165917f1c39594b6aa1a4d1b2fbd260b37e1bc09d4dbb7babd01101fde5306e",
    "registry": "CD6FB75G5XYMLBIYHLBLJFZ6WL44TBQG5GKMACCVYWGMK63QX2A7VE67",
    "auditorId": 0,
    "token": "",
    "profile": {
     "name": "transparency",
     "minNotice": 60,
     "maxNotice": 7776000,
     "maxExtension": 2592000,
     "grace": 10,
     "sunset": "Forbidden",
     "publicTrail": true
    },
    "guardians": [
     {
      "index": 1,
      "address": "GBWZ4CUELJ5XQXNYRQAQPM56EOB5DTM4HV2REFC3GDGYAP5FLZBRLJES",
      "x25519": "002db608d9322b941fdc69c15315bd3ae18da4e01b28c1d7a4c8b3eee54c3d2b",
      "suspended": false,
      "suspendedIn": null
     },
     {
      "index": 2,
      "address": "GDWHMLLLNYSPVZ5RCKGJ7O3Z67QDQCZSN23E4K6KZOY5U4ZVPVUMVNV6",
      "x25519": "f6a7ce099b8cdb14fd8638051fdbcd910fafe6c5bbee209afb5fb3a09b6d1411",
      "suspended": true,
      "suspendedIn": 1
     },
     {
      "index": 3,
      "address": "GAZNQZ3LPOEOX23BXQIAE6OYEDZLPZ37WLRZFIGBFWECKE444OBWOK7U",
      "x25519": "3154089fd81fe20dfc90a2e10f0b14ea84757eee7487b8878c6e65ecf125235b",
      "suspended": false,
      "suspendedIn": null
     }
    ],
    "epoch": 1,
    "dkg": [
     {
      "epoch": 1,
      "phase": "Confirmed",
      "posted": [
       1,
       2,
       3
      ],
      "shared": [
       2,
       1,
       3
      ],
      "confirmed": [
       2,
       1,
       3
      ],
      "complaints": [],
      "disqualified": [],
      "updatedAt": 1797405774,
      "dealings": [
       {
        "dealer": 1,
        "a0": "0e799d79981d85956254153216d07bb795495bd3ad28564791bce3f2e886f82b125b7c29d65fcf359d4c29e3832e1a69fb9488bc282b2081cbecee6e2a337b34",
        "a1": "2f81f47b6f9ac488978532f2280faa7e30cb1e8fe024dc1cc3ef2d6254342f1d25e33131ebf71692a690b0a1cce9d8cc4837a010962aca818acb686bef795c8d",
        "pok": "673bbb7297a41577c1ce68cbc6d767280ab56aa71ed764f5ef56dd902c609684afea22206822815375a81a301fbb41c5",
        "shares": 2
       },
       {
        "dealer": 2,
        "a0": "05df2720e98e95e96269ad224806acef4ae15fcf07e38b89323d94197ec1e9601e025b59bdaebe75c431a55cb3570779a160bf74e7ec86e6da87cb4bcc07f113",
        "a1": "22852d679f1f04b89a3637519aef762ae76c53f32ff89c1f46b68caff549fa8b07982785cc04133b1d3ec0dc2e36bd453b4b890017b560941c84c9d3491dd63e",
        "pok": "4fd5ec839d94df974cb3c61d98b89b6d1fcd81b3ba290acfb9d51324e3f7ad5c56f2a41c2e926746ea5596a63531fdb7",
        "shares": 2
       },
       {
        "dealer": 3,
        "a0": "1d5fecac250e440e8edd974628dffacfe54ee937979d04f58bd6acb0aba9034e024074b1a5358b8df44e27bb63c78b6a967cb96147c3ebf0d012f6a9a1027128",
        "a1": "0b4b158fcdbd50fff55ade92520d8a03f532d72c18f2a2d313ba303fffe931910472276bb810ecb982ea423184755e3df534602272bb255a0410e5ccc905fa17",
        "pok": "39b66df3def14212f119d73349e355330b81cfdcf18ad7097ac3ae6198b13254eac136458c8010da04ede4c67442312a",
        "shares": 2
       }
      ]
     }
    ],
    "groupKey": {
     "epoch": 1,
     "key": "2a0c73fa4a1dcf6cdab03f860422a5e74db1167160bbf335b3c85d35f699478c021fedd200866f55584be8cf622dd316e579b021f74aa1e7df8004ea7b0f53fd",
     "verification": [
      "1379a3a238ac5a38348886ada4d565f24e59333765b51ef99f24b9bf2df21fae27695255e75f809a89d82bd3b8ccc320ac7504fbbce4c947e1dc95b9d8c2d28a",
      "29fe645aa347d20a206e58a1ada80c9cec5c5826be1b7eaf945b538035c862610b41544e065845d98b7ff129adba3fb4ac7b001567098f86b58e56e9ac5fd95e",
      "18c8fcde768b2309be1791d6cb431a2cf59586bd693bb2502061af4e5ed5720a0e7a36520ff9c2badd1edf8581c57b452e9a2cc0d71d61888feb7afbb56c2036"
     ],
     "inRegistry": true,
     "rotated": true
    },
    "registryKey": "2a0c73fa4a1dcf6cdab03f860422a5e74db1167160bbf335b3c85d35f699478c021fedd200866f55584be8cf622dd316e579b021f74aa1e7df8004ea7b0f53fd",
    "authorities": [
     {
      "address": "GCLQL24F55WG2AUXJEAYY76EQ5DLZTK2OUTHK367DTJL43C66AUOPVBZ",
      "key": "0ddbe8b4626f432ca4b9492c469d7c0358e36f3f49a85e952d68f090071664e327c302b0d6100125c55339447c88ba55e34e6f40e70fd9fc835ab6e777ff5b1b",
      "x25519": "94af82d854b4c52672827b82c717c0483e17327e6a3442c85ba308fc7fb6ce7e",
      "labelHash": "e864dd37d0aa04787d20c90b1051d8bf36c42c593bd342f7b36854df84f1cd5f",
      "state": "Active",
      "approvals": [
       2,
       1
      ],
      "label": "Example Court (testnet fiction)"
     }
    ],
    "warrants": [
     {
      "id": 1,
      "warrant": {
       "authority": "GCLQL24F55WG2AUXJEAYY76EQ5DLZTK2OUTHK367DTJL43C66AUOPVBZ",
       "epoch": 1,
       "scopeHash": "5b0d245b5a80bf578953114b95352cdce684bf06fbd61d36834068c4c508f6bb",
       "legalBasisHash": "23737ec6b67edbcd2235dc4f7ee955d4745a56dec87e5504e52545ff1d67d25f",
       "openedAt": 1797405809,
       "expiresAt": 1797405904,
       "originalNoticeAt": 1797405924,
       "noticeAt": 1797405969,
       "sunsetAt": null,
       "approvals": [
        2,
        1
       ],
       "rejections": [],
       "decision": "Approved",
       "delivered": [
        1,
        2
       ],
       "published": [
        1,
        2
       ],
       "revealedAt": 1797405994,
       "lateFlaggedAt": 1797405989
      },
      "status": {
       "id": 1,
       "state": "Published",
       "decision": "Approved",
       "noticeAt": 1797405969,
       "lateAfter": 1797405979,
       "sunsetAt": null,
       "approvals": [
        2,
        1
       ],
       "rejections": [],
       "delivered": [
        1,
        2
       ],
       "published": [
        1,
        2
       ],
       "unpublished": [],
       "extensions": 1,
       "violations": 1
      },
      "deliveries": [
       {
        "guardian": 1,
        "bundleHash": "9be528c3644629f7a6d6e893a314b9e9289c9b0d2fd202c43937038a96a333cb",
        "envelope": "",
        "deliveredAt": 1797405839
       },
       {
        "guardian": 2,
        "bundleHash": "0915b8b96363063165783f7905653f47b5d65bc354eaef1e93e6ca4db3aa4feb",
        "envelope": "",
        "deliveredAt": 1797405849
       }
      ],
      "scope": {
       "items": [
        {
         "event": {
          "txHash": "4d5e71ebb2819512c9d5db99eb5d90dff255334e7c356e0862b964fd5fc1b053",
          "eventIndex": 0
         },
         "rE": "25e3ce00f8b3c6ae82979151aa08b73273434265c58c03dc54ccb4a5d9dc970a19c16f6eff5bda8302093975a72a6116f8004d47ecb8745b9ca38577fef1bb51"
        }
       ],
       "salt": "4341d3b19c8123e6320f68d2a3171969eff631be78c44ce5eeac60c7e5d10481",
       "revealedAt": 1797405994
      },
      "published": [
       {
        "guardian": 1,
        "items": [
         {
          "event": {
           "txHash": "4d5e71ebb2819512c9d5db99eb5d90dff255334e7c356e0862b964fd5fc1b053",
           "eventIndex": 0
          },
          "rE": "25e3ce00f8b3c6ae82979151aa08b73273434265c58c03dc54ccb4a5d9dc970a19c16f6eff5bda8302093975a72a6116f8004d47ecb8745b9ca38577fef1bb51",
          "u": "2dddeef8b108d5e507e4e94133be52d421430aefd5809f52e803cc83ca4c70a41b35f8dc1e325cb9afbfc094e61d6e583d293669c9637474d6bb56f6cfdb9126",
          "v": "1e6ec72c8aeb08b3e6bba1fb0436628ea35644de36046eb5b2d06691b947370d0ce6174cd6c05dac67fc6ea9de7fcc0e5becc29d2fec0b36310a86e6be1a936d",
          "proof": "5c8a045d22de331ecc7974410c3ab36918fb7dfbff2e84c00b7abceba4c9cf6b1516fce9a59b9bfd63a2e63b332de901118d69c3c3fb7570ac9fad6d6cdeb6a6eeb3047f0d50aba5af404166b1e8d403"
         }
        ]
       },
       {
        "guardian": 2,
        "items": [
         {
          "event": {
           "txHash": "4d5e71ebb2819512c9d5db99eb5d90dff255334e7c356e0862b964fd5fc1b053",
           "eventIndex": 0
          },
          "rE": "25e3ce00f8b3c6ae82979151aa08b73273434265c58c03dc54ccb4a5d9dc970a19c16f6eff5bda8302093975a72a6116f8004d47ecb8745b9ca38577fef1bb51",
          "u": "01aadcf19e1138e5e134325548e25b0f4a8926cc23248b27d77b70a392fc0b591e8d7de3643cb5d3a3129fda14f593ff2246fbcc48e1b77b1a55ad602b722d3e",
          "v": "1b288e1c72c1975b12756ac44a20ec3b2a63f16f9d0dc0b9ffd2ed7a1c41291b233cd3017e53100c796b219e5d96ef699b0257ec5d786ee06b22cf41056a24a0",
          "proof": "162c26831496985b23e9b3b976d36c9a08b5cc095104014786204054c7e4977f90be9c38fc45a0ba508ff87ee432612316a11d1339dba210ac3529bf938391df51a537b7b47c0badce341d9e7d2f6553"
         },
         {
          "event": {
           "txHash": "4d5e71ebb2819512c9d5db99eb5d90dff255334e7c356e0862b964fd5fc1b053",
           "eventIndex": 0
          },
          "rE": "128d4e79ccdf3cc62ebce230a8bfc7957dd189d4fea2eaaa01bfef02d76c0198214caa9519baed3ec66a7b27ebcd0c0defa48b031b32fdac14e53aab23b92c45",
          "u": "166f002c721b480c76156a88d1042992158d900756d9e32ffec8fd7351f5dd230850eaa0ce438cda95f52b095ba8befdaf868bb8dd1a59ca72b389a0306f7736",
          "v": "2ec8efc9151d16af7ce40d3fed5ff690a55a8d09fe79f687032285c75e062d6b149067515ea04b675d198364d18db139982ae29c97b616df2bb48980fe145009",
          "proof": "ae53aa06b3d69fb106a598f30844e3b91c891b272b0e5963d0f84e0f1a53a360b8aff81a4d4dcc71a66399fae6d9c6991919ca40067f765870f9d44056f69c67cf4167ea2276495ca4ff9c6326c3ea64"
         }
        ]
       }
      ],
      "violations": [
       {
        "guardian": 2,
        "kind": "WrongPoint",
        "event": {
         "txHash": "4d5e71ebb2819512c9d5db99eb5d90dff255334e7c356e0862b964fd5fc1b053",
         "eventIndex": 0
        },
        "slot": 1,
        "recordedAt": 1797406004
       }
      ],
      "extensions": [
       {
        "orderHash": "a851f39608dea57ce803946527e5ed9289d6af777dfba4afd18cc27b6abea1d3",
        "previousNoticeAt": 1797405924,
        "newNoticeAt": 1797405969,
        "approvers": [
         1,
         3
        ],
        "recordedAt": 1797405879
       }
      ],
      "legalText": "Example Court (testnet fiction), order 0001/2026: disclose the amount of transfer 1 between Alice and Bob. Demo only, not a real order."
     }
    ],
    "transfers": [
     {
      "event": {
       "txHash": "4d5e71ebb2819512c9d5db99eb5d90dff255334e7c356e0862b964fd5fc1b053",
       "eventIndex": 0
      },
      "ledger": 6276427,
      "transfer": {
       "ledger": 6276427,
       "txHash": "4d5e71ebb2819512c9d5db99eb5d90dff255334e7c356e0862b964fd5fc1b053",
       "from": "GCGA5QQJIIVMY7AIBDDTXCEZL6BPGVKG565XXEIZ3F3TFOLZGZWRDBBH",
       "to": "GCBYW5ZNBRSN4QGCL4CDBUU4KAJ7HUKF2M2UZPTQWYNNZGAJQV4LFALT",
       "rE": "25e3ce00f8b3c6ae82979151aa08b73273434265c58c03dc54ccb4a5d9dc970a19c16f6eff5bda8302093975a72a6116f8004d47ecb8745b9ca38577fef1bb51",
       "vTilde": "26113e15ed7dd48d810830328ab5533b8c1b65b3f117ec8a8af05774ef370349",
       "sigma": "2ead6d564866cc8c4d257e40127b16453c1e8a98dd06ac0372a1c9c7b2dbf053",
       "bTilde": "0c1092f6b209556fcf745ae8d01351550a1eb95a5149115ae5c92adf4c663867",
       "vAudR": "19b8f0e78639444b9e0de62595def2a6e9468f409d769e1de92be69d9fb3c800",
       "rAudR": "1ba8ca981064f7fa576f49085958c18bac90e9484ea65df961fbf1f7d68eaad5",
       "vAudS": "1021b048d81fc09060372cd9de8e047c43ffe0aa2d422ae30ad11e90eb24ea1e",
       "bAudS": "0e0b0b53cc595190ff901dd36ce73871d02f2490cf06c49a7da927ada9c23f4f",
       "rAudS": "1f98018e656ff96d0a79203262ca2b1b3af4e8efeb26a1341d458269523bc3fc"
      },
      "cTransfer": "083fa6f27ed2645e3bc000e73d38dcbec1fa4a4d1a9fa91e8ff4c8ff14e859931aab182131b7650b7e5966425f2ef6d9da6f036d7387bb29e54e56331324175a",
      "cSpendNew": "0c2944036d12e095c14c59bcc6b5fbc7103450d4571ecd20fa135070257adb9f1f0d989c7eb8067b1dc0e71c7ff35edd5989f79e245dfcb1f3124682564a261f",
      "label": "transfer 1 (Alice to Bob, 25 XLM)"
     }
    ],
    "events": [
     {
      "name": "dkg_round1",
      "txHash": "86d5439d11dd7fe85bc588aa3e2699ba73606afd300987fa8a33a613427b62ad",
      "ledger": 6276410,
      "closedAt": "2026-12-16T07:21:44Z",
      "topics": [
       1,
       1
      ],
      "data": {
       "a0": "0e799d79981d85956254153216d07bb795495bd3ad28564791bce3f2e886f82b125b7c29d65fcf359d4c29e3832e1a69fb9488bc282b2081cbecee6e2a337b34",
       "a1": "2f81f47b6f9ac488978532f2280faa7e30cb1e8fe024dc1cc3ef2d6254342f1d25e33131ebf71692a690b0a1cce9d8cc4837a010962aca818acb686bef795c8d",
       "pok": "673bbb7297a41577c1ce68cbc6d767280ab56aa71ed764f5ef56dd902c609684afea22206822815375a81a301fbb41c5"
      }
     },
     {
      "name": "dkg_round1",
      "txHash": "bb66d3b71b2b77cc15258766441e7e0d1aa47115fdbfadad13595a294a6d4a14",
      "ledger": 6276412,
      "closedAt": "2026-12-16T07:21:54Z",
      "topics": [
       1,
       2
      ],
      "data": {
       "a0": "05df2720e98e95e96269ad224806acef4ae15fcf07e38b89323d94197ec1e9601e025b59bdaebe75c431a55cb3570779a160bf74e7ec86e6da87cb4bcc07f113",
       "a1": "22852d679f1f04b89a3637519aef762ae76c53f32ff89c1f46b68caff549fa8b07982785cc04133b1d3ec0dc2e36bd453b4b890017b560941c84c9d3491dd63e",
       "pok": "4fd5ec839d94df974cb3c61d98b89b6d1fcd81b3ba290acfb9d51324e3f7ad5c56f2a41c2e926746ea5596a63531fdb7"
      }
     },
     {
      "name": "dkg_round1",
      "txHash": "328763e2784d01710cf8946366aa9ac51390786efa6f800ff9eb16bc308060f1",
      "ledger": 6276414,
      "closedAt": "2026-12-16T07:22:04Z",
      "topics": [
       1,
       3
      ],
      "data": {
       "a0": "1d5fecac250e440e8edd974628dffacfe54ee937979d04f58bd6acb0aba9034e024074b1a5358b8df44e27bb63c78b6a967cb96147c3ebf0d012f6a9a1027128",
       "a1": "0b4b158fcdbd50fff55ade92520d8a03f532d72c18f2a2d313ba303fffe931910472276bb810ecb982ea423184755e3df534602272bb255a0410e5ccc905fa17",
       "pok": "39b66df3def14212f119d73349e355330b81cfdcf18ad7097ac3ae6198b13254eac136458c8010da04ede4c67442312a"
      }
     },
     {
      "name": "dkg_round2",
      "txHash": "a0791a210294e3f5596fdc18de688fe343e994e6f58e1627e117205569561184",
      "ledger": 6276415,
      "closedAt": "2026-12-16T07:22:09Z",
      "topics": [
       1,
       2
      ],
      "data": {
       "shares": [
        {
         "ciphertext": "8f31c073e9bdd40fa5ecd8dc1f053850c2b731b34511a1e39feb198a3b8e1133d9feb8fe40827cdf662e635ce4dfe2cbade588eb49126b89bf4bcd1465494fd25060bca6a7f10531aa085a0205bafa04dff0d427377cdf494c68a90a",
         "to": 1
        },
        {
         "ciphertext": "fd9bad430f1c4c0f0bdebbf90db4f49c3a76a6c2e5a7ca0b1fc4e8fe276cf438aafaa288d7379b3614aba65e1382d365af7cfb2e8bbffd75b4e55a0ee53bda42d2de7c87bb62957bacdd010e87bc2fa38f1d4f40b3d56cfdf35fa979",
         "to": 3
        }
       ]
      }
     },
     {
      "name": "dkg_round2",
      "txHash": "fea741928e094ee8576e9b91218affbf4ed3687987ed82d232002d45e0b30139",
      "ledger": 6276416,
      "closedAt": "2026-12-16T07:22:14Z",
      "topics": [
       1,
       1
      ],
      "data": {
       "shares": [
        {
         "ciphertext": "2ce09e3908f10f078e6f6d4025f18d2713481f2b3d4b2472cc67c7b4eccb034564872dfbddab1a4e5672367941f91a2b7a33764361bd55a528d05cf3dd3faed0479d33d92833fa3edfff5f9786862c59acdcb86c394ba9b07354ec56",
         "to": 2
        },
        {
         "ciphertext": "95aae88ea23542ff13457631302d74ae55256f194072b066f6fa726a0b4a337a4700c6b5be76acd22cbc744c49130ba4ef27afa7738f83f1605d7090f14d90443696007e78f6878cb0bfa64caa19bc04ef8eadbf12fc190d65e59052",
         "to": 3
        }
       ]
      }
     },
     {
      "name": "dkg_round2",
      "txHash": "914efdb1b60cd3bce62ef3d16f5f32dff2651175b08bd15bb681b7492fc850cc",
      "ledger": 6276419,
      "closedAt": "2026-12-16T07:22:29Z",
      "topics": [
       1,
       3
      ],
      "data": {
       "shares": [
        {
         "ciphertext": "cbb2a0b2925b546bf1f0980f5a2991e2d26fd9145fedc9d29f2c7d6c76ba48345de5044b121b3f7921c74cc8e526b23a6c4b1e62f4867a714937f9f385a8f17abad9762a520c5ccfb052f75d61fb543c71606a39dd112896f71b1059",
         "to": 1
        },
        {
         "ciphertext": "4170e509fc8b164ca2f9be405afd961ea06a571a52d8e66e2ee6e1dfc2638c10b7e351309c402d806c2aead5ad48dd6e326a9701c2e83b7a6b90f5c5be5b0544683b1cd3e23d8add452b8ec0ae7eef80e7ac05095ddaf3109dae4c43",
         "to": 2
        }
       ]
      }
     },
     {
      "name": "dkg_confirmed",
      "txHash": "94d1c8fa8be51e99c58274fda925088622858ab6478d8206a9e0214901557690",
      "ledger": 6276420,
      "closedAt": "2026-12-16T07:22:34Z",
      "topics": [
       1,
       2
      ],
      "data": {}
     },
     {
      "name": "dkg_confirmed",
      "txHash": "71cbd7de26925ea5a633aaffe3fec08f72c929a214a34ba791dbc372590a6d97",
      "ledger": 6276421,
      "closedAt": "2026-12-16T07:22:39Z",
      "topics": [
       1,
       1
      ],
      "data": {}
     },
     {
      "name": "dkg_confirmed",
      "txHash": "5fc4f976e1c5bb43f37b819d8ceaa985cb475f0357fb54a78c9bdfa6c8fa5883",
      "ledger": 6276424,
      "closedAt": "2026-12-16T07:22:54Z",
      "topics": [
       1,
       3
      ],
      "data": {}
     },
     {
      "name": "key_set",
      "txHash": "5fc4f976e1c5bb43f37b819d8ceaa985cb475f0357fb54a78c9bdfa6c8fa5883",
      "ledger": 6276424,
      "closedAt": "2026-12-16T07:22:54Z",
      "topics": [
       1
      ],
      "data": {
       "auditor_id": 0,
       "key": "2a0c73fa4a1dcf6cdab03f860422a5e74db1167160bbf335b3c85d35f699478c021fedd200866f55584be8cf622dd316e579b021f74aa1e7df8004ea7b0f53fd",
       "rotated": true
      }
     },
     {
      "name": "authority_proposed",
      "txHash": "6b747a3b5938a607836fd6d6c266afb180597c4a418cc4110b2650868a7516eb",
      "ledger": 6276430,
      "closedAt": "2026-12-16T07:23:24Z",
      "topics": [
       "GCLQL24F55WG2AUXJEAYY76EQ5DLZTK2OUTHK367DTJL43C66AUOPVBZ"
      ],
      "data": {
       "key": "0ddbe8b4626f432ca4b9492c469d7c0358e36f3f49a85e952d68f090071664e327c302b0d6100125c55339447c88ba55e34e6f40e70fd9fc835ab6e777ff5b1b",
       "label_hash": "e864dd37d0aa04787d20c90b1051d8bf36c42c593bd342f7b36854df84f1cd5f",
       "x25519": "94af82d854b4c52672827b82c717c0483e17327e6a3442c85ba308fc7fb6ce7e"
      }
     },
     {
      "name": "warrant_opened",
      "txHash": "2c92bcf842aaf7c6b6c909e341e51d378fc8e3703cb4edb15559759567c491df",
      "ledger": 6276431,
      "closedAt": "2026-12-16T07:23:29Z",
      "topics": [
       1
      ],
      "data": {
       "authority": "GCLQL24F55WG2AUXJEAYY76EQ5DLZTK2OUTHK367DTJL43C66AUOPVBZ",
       "expires_at": 1797405904,
       "legal_basis_hash": "23737ec6b67edbcd2235dc4f7ee955d4745a56dec87e5504e52545ff1d67d25f",
       "notice_at": 1797405924,
       "scope_hash": "5b0d245b5a80bf578953114b95352cdce684bf06fbd61d36834068c4c508f6bb"
      }
     },
     {
      "name": "authority_approval",
      "txHash": "d7dfe4b459bef8588d5012394395886c6643034a8909aacd38b5c11b052f2b53",
      "ledger": 6276433,
      "closedAt": "2026-12-16T07:23:39Z",
      "topics": [
       "GCLQL24F55WG2AUXJEAYY76EQ5DLZTK2OUTHK367DTJL43C66AUOPVBZ"
      ],
      "data": {
       "guardian": 2
      }
     },
     {
      "name": "warrant_vote",
      "txHash": "423349c3df69533c9ced1fd37b51a3bee2f223faa1d030495e928630665bec80",
      "ledger": 6276434,
      "closedAt": "2026-12-16T07:23:44Z",
      "topics": [
       1
      ],
      "data": {
       "approve": true,
       "guardian": 2
      }
     },
     {
      "name": "authority_approval",
      "txHash": "83da8bb2ff34d1a3c751fbc116311f83fbedfad71db689c44cb033c0d63b7edb",
      "ledger": 6276435,
      "closedAt": "2026-12-16T07:23:49Z",
      "topics": [
       "GCLQL24F55WG2AUXJEAYY76EQ5DLZTK2OUTHK367DTJL43C66AUOPVBZ"
      ],
      "data": {
       "guardian": 1
      }
     },
     {
      "name": "authority_active",
      "txHash": "83da8bb2ff34d1a3c751fbc116311f83fbedfad71db689c44cb033c0d63b7edb",
      "ledger": 6276435,
      "closedAt": "2026-12-16T07:23:49Z",
      "topics": [
       "GCLQL24F55WG2AUXJEAYY76EQ5DLZTK2OUTHK367DTJL43C66AUOPVBZ"
      ],
      "data": {
       "approvers": [
        2,
        1
       ]
      }
     },
     {
      "name": "warrant_vote",
      "txHash": "63baca6bcd55419bdb6ef51da3a628c58576b152d116c7dafb9f3879782a5776",
      "ledger": 6276436,
      "closedAt": "2026-12-16T07:23:54Z",
      "topics": [
       1
      ],
      "data": {
       "approve": true,
       "guardian": 1
      }
     },
     {
      "name": "warrant_approved",
      "txHash": "63baca6bcd55419bdb6ef51da3a628c58576b152d116c7dafb9f3879782a5776",
      "ledger": 6276436,
      "closedAt": "2026-12-16T07:23:54Z",
      "topics": [
       1
      ],
      "data": {
       "approvers": [
        2,
        1
       ]
      }
     },
     {
      "name": "delivery_committed",
      "txHash": "cf737c558852b975bc9cb9051f06e7018b6e8856667595f28c94b1950165f5fc",
      "ledger": 6276437,
      "closedAt": "2026-12-16T07:23:59Z",
      "topics": [
       1
      ],
      "data": {
       "bundle_hash": "9be528c3644629f7a6d6e893a314b9e9289c9b0d2fd202c43937038a96a333cb",
       "guardian": 1
      }
     },
     {
      "name": "delivery_committed",
      "txHash": "8e0be229c25a47948629227bbaf3e59589a509fbaea7be5ab8f9e45fff6dae29",
      "ledger": 6276439,
      "closedAt": "2026-12-16T07:24:09Z",
      "topics": [
       1
      ],
      "data": {
       "bundle_hash": "0915b8b96363063165783f7905653f47b5d65bc354eaef1e93e6ca4db3aa4feb",
       "guardian": 2
      }
     },
     {
      "name": "extension_requested",
      "txHash": "769debf9cb921d097c9a99ce6e2d95cfe91c80282d760906ab90ba2621c318c4",
      "ledger": 6276441,
      "closedAt": "2026-12-16T07:24:19Z",
      "topics": [
       1
      ],
      "data": {
       "new_notice_at": 1797405969,
       "order_hash": "a851f39608dea57ce803946527e5ed9289d6af777dfba4afd18cc27b6abea1d3"
      }
     },
     {
      "name": "extension_vote",
      "txHash": "73850ebed7702fee3e6e5c937fa18ecde29b577bf8010f5fa74b3ae1b667911c",
      "ledger": 6276443,
      "closedAt": "2026-12-16T07:24:29Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 3,
       "new_notice_at": 1797405969,
       "order_hash": "a851f39608dea57ce803946527e5ed9289d6af777dfba4afd18cc27b6abea1d3"
      }
     },
     {
      "name": "notice_extended",
      "txHash": "ba7a63ab8e4ac73479f5f95bca3db6706a050fecee3a65ea238bf95b7342736f",
      "ledger": 6276445,
      "closedAt": "2026-12-16T07:24:39Z",
      "topics": [
       1
      ],
      "data": {
       "approvers": [
        1,
        3
       ],
       "new_notice_at": 1797405969,
       "order_hash": "a851f39608dea57ce803946527e5ed9289d6af777dfba4afd18cc27b6abea1d3",
       "previous_notice_at": 1797405924
      }
     },
     {
      "name": "warrant_late",
      "txHash": "897d34e9cbf19aec6ead40cc8683f0cf7d57fd7355bcefcdea39ab7d9b67e6b9",
      "ledger": 6276467,
      "closedAt": "2026-12-16T07:26:29Z",
      "topics": [
       1
      ],
      "data": {
       "notice_at": 1797405969,
       "unpublished": [
        1,
        2
       ]
      }
     },
     {
      "name": "scope_revealed",
      "txHash": "b536ccf33b2c19ebe837c0f2c14937648d899f0bc2e95d82c4cda7f720edadc9",
      "ledger": 6276468,
      "closedAt": "2026-12-16T07:26:34Z",
      "topics": [
       1
      ],
      "data": {
       "items": 1
      }
     },
     {
      "name": "delivery_published",
      "txHash": "66a50e501503172508a1a7c698e543025376da90767aaf1e0c2e45a8dd386960",
      "ledger": 6276469,
      "closedAt": "2026-12-16T07:26:39Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 1,
       "items": 1,
       "violations": 0
      }
     },
     {
      "name": "scope_violation",
      "txHash": "0eaea068111e35760b6f593a8e0b49a0ffcbdb7bb2b2e17e63dd23661047bb97",
      "ledger": 6276470,
      "closedAt": "2026-12-16T07:26:44Z",
      "topics": [
       1
      ],
      "data": {
       "event": {
        "event_index": 0,
        "tx_hash": "4d5e71ebb2819512c9d5db99eb5d90dff255334e7c356e0862b964fd5fc1b053"
       },
       "guardian": 2,
       "kind": [
        "WrongPoint"
       ],
       "slot": 1
      }
     },
     {
      "name": "guardian_suspended",
      "txHash": "0eaea068111e35760b6f593a8e0b49a0ffcbdb7bb2b2e17e63dd23661047bb97",
      "ledger": 6276470,
      "closedAt": "2026-12-16T07:26:44Z",
      "topics": [
       2
      ],
      "data": {
       "warrant": 1
      }
     },
     {
      "name": "delivery_published",
      "txHash": "0eaea068111e35760b6f593a8e0b49a0ffcbdb7bb2b2e17e63dd23661047bb97",
      "ledger": 6276470,
      "closedAt": "2026-12-16T07:26:44Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 2,
       "items": 2,
       "violations": 1
      }
     },
     {
      "name": "item_checked",
      "txHash": "f5a4f0a5f6ec7d05491c2126dc641017f0c7f34a30f6830c802a82fdad7f6ccc",
      "ledger": 6276471,
      "closedAt": "2026-12-16T07:26:49Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 1,
       "slot": 0,
       "valid": true
      }
     }
    ],
    "txs": [],
    "labels": {
     "GCLQL24F55WG2AUXJEAYY76EQ5DLZTK2OUTHK367DTJL43C66AUOPVBZ": "Example Court (testnet fiction)"
    },
    "gaps": []
   },
   "gaps": []
  },
  "CAX2FGFYRCEFF7M3OW6QZA3UMWXVTHPDMHXKURM6SQXKXMZ2EOFXIBMT": {
   "contract": "CAX2FGFYRCEFF7M3OW6QZA3UMWXVTHPDMHXKURM6SQXKXMZ2EOFXIBMT",
   "readAt": {
    "ledger": 6301777,
    "ledgerTime": 1797532539,
    "iso": "2026-12-17T18:35:39.000Z"
   },
   "wasmSha256": "a165917f1c39594b6aa1a4d1b2fbd260b37e1bc09d4dbb7babd01101fde5306e",
   "liveUntilLedger": 7313141,
   "eventsFrom": 6163581,
   "format": "current",
   "mode": "Bound",
   "boundTo": "CAX2FGFYRCEFF7M3OW6QZA3UMWXVTHPDMHXKURM6SQXKXMZ2EOFXIBMT",
   "snapshot": {
    "version": 1,
    "network": "testnet",
    "takenAt": "2026-12-17T18:35:39.000Z",
    "ledger": 6301777,
    "ledgerTime": 1797532539,
    "contract": "CAX2FGFYRCEFF7M3OW6QZA3UMWXVTHPDMHXKURM6SQXKXMZ2EOFXIBMT",
    "wasmSha256": "a165917f1c39594b6aa1a4d1b2fbd260b37e1bc09d4dbb7babd01101fde5306e",
    "registry": "CCJTDHO3VZ6MXF7L3DZCOCDX7GABC73BGSZBB3MARMPWJSNP6B7VSWSV",
    "auditorId": 0,
    "token": "",
    "profile": {
     "name": "transparency",
     "minNotice": 60,
     "maxNotice": 7776000,
     "maxExtension": 2592000,
     "grace": 30,
     "sunset": "Forbidden",
     "publicTrail": true
    },
    "guardians": [
     {
      "index": 1,
      "address": "GABTAST6TUCPKRNTNKLUBN7IWFFPNHO7GS544JIZUYNO363PSF2T3DU3",
      "x25519": "4ff9be692679f8c848006c270701c608d67da298ecb3fc50bfde1694f15b4a17",
      "suspended": false,
      "suspendedIn": null
     },
     {
      "index": 2,
      "address": "GANFUYVPHZIDHBGWPAPBKNVIR3645JTEKQQZQ22QANELFGWNHQSZ2WQW",
      "x25519": "d181249831f61291046055464fa66134cfe23f55c34470b05dc2c5abc11b9b7e",
      "suspended": false,
      "suspendedIn": null
     },
     {
      "index": 3,
      "address": "GCOBYCSV2YPJOIKQHB7UKTQNDNXHV36TB6LJRDJKEUPEBVB27GLIO7IO",
      "x25519": "49bc45fe7abe931ac212d13fb8fe1c0764c442c2087f9a7eeade7db108191b74",
      "suspended": false,
      "suspendedIn": null
     }
    ],
    "epoch": 1,
    "dkg": [
     {
      "epoch": 1,
      "phase": "Confirmed",
      "posted": [
       1,
       2,
       3
      ],
      "shared": [
       1,
       2,
       3
      ],
      "confirmed": [
       1,
       2,
       3
      ],
      "complaints": [],
      "disqualified": [],
      "updatedAt": 1797405399,
      "dealings": [
       {
        "dealer": 1,
        "a0": "2ef441f333366b3c604e76941b09d6832743f3d28438e440c27f902d6b98459f1ffcaab955b90d544c448ca5c9189c2675ba671efd751e8aa0c33a5899a1e145",
        "a1": "17aeea669c4240659590c9191c16e1b4351b8dd7563e8421fb84627902e178ad0f5e025e45b6eb84472fa3c705b1c3f9f4b13c5de090d96eb27b15cdf80d9d27",
        "pok": "35f8ec900bfcd6361297d462dee37b6c0f4e4edc62d724fc21ed09b7cd8a4e361d98c837b59765bb2647906cd7bd7bad",
        "shares": 2
       },
       {
        "dealer": 2,
        "a0": "29ab5b9049336ea524edbf0b0c4cf252ba23eda712c8b986360685dcfed879691b0669fa9c3382d43f7215bddaf72217b99111e55f41b1fa6ab1c7f8d939136a",
        "a1": "0fb6cf37d4a6c0fdc5932a8d61af146190f9bc80a6a0b1cb959aca8b9a3ac42e03bcb74cfa0489e6f0f435395f76c0be719a80b19a556c171b59bed7f2c11117",
        "pok": "efc067429044591f1c6ad5f2543204531c2896323c20741ad9785989825cae51f5aadf3a3e2bd0d93b212e8dc93c126f",
        "shares": 2
       },
       {
        "dealer": 3,
        "a0": "0bd4a53e4a518abe20d6d6f28f39c25858e85725cd811e06aca09dfc32f7713023595631057818b25f04167c3d8158c47655a16ff3db61aaaaa0deb1f5ee6a6d",
        "a1": "10eb5027dd33a0ae89542b84e9606f6643bbb795d8987394a4eb06f5860d1e1216aaf919242a0a0df468d84ddd96890df5db532c138c4d63ae5686c3a10fafb1",
        "pok": "4a49a03068dfd021ebc53bd43e26362c2701bc37800128f245568e4942b27c6b95e6527c4d9629b80e5d0e6dad52a57a",
        "shares": 2
       }
      ]
     }
    ],
    "groupKey": {
     "epoch": 1,
     "key": "0b57af850be955375915e5f99b7b956b1bb33b1ec84b29665951c560a290a6c81b453d32c6fdb8b0a058384d28a99f97349100af313b252d847cc53019ab8f19",
     "verification": [
      "19219a88ac0ed1ca738595dc708bb3d281c54f118b9b2dee5002eb598ea1713e184c2dbb3a26ed7930871d697a324f8ba61123b3fc3b5df6df7006d305d735bc",
      "06520623ec5042c3325ac98fe49550c00470e539bd7f485d6672653b160ff80104e05e16402b9b4fa710bada04598ba85b0b2b6dd9d9efcfef900d0feb68cbcd",
      "1f05ae5dab22aabc4dead5da4a4d4b6704cad2968e334a620500a426598de779132394834dce2ac93beadb6fc940e051bf48cba68e0a05a29305491ddf416af7"
     ],
     "inRegistry": true,
     "rotated": false
    },
    "registryKey": "0b57af850be955375915e5f99b7b956b1bb33b1ec84b29665951c560a290a6c81b453d32c6fdb8b0a058384d28a99f97349100af313b252d847cc53019ab8f19",
    "authorities": [
     {
      "address": "GBAOGL6HFDPJ7LVCKSYHUTGFHY7TP65GADXABN27R67PSTFWU2W5FSDR",
      "key": "280e85c76e46abf69ac1c1d3cb1f7ae30ce57983648f853c1dd947488912ed96295cba19d303f4ee1da6f4b1250a0761aa0e39c383affe0ec218589209a1543c",
      "x25519": "dd9546634e9415a93836704af2f01249a24754e6dfad28eea6faa1a475f12b6c",
      "labelHash": "618e6e31791b8ff5e7a1645aacdd257d041f57c9e6baa7ee7f02a1d8bd4a4a3c",
      "state": "Active",
      "approvals": [
       1,
       3
      ]
     }
    ],
    "warrants": [
     {
      "id": 1,
      "warrant": {
       "authority": "GBAOGL6HFDPJ7LVCKSYHUTGFHY7TP65GADXABN27R67PSTFWU2W5FSDR",
       "epoch": 1,
       "scopeHash": "470365fb472a0a58b9469a2b24d7bc6ac0e286ecad8c68d72ef5b9b5955e9e46",
       "legalBasisHash": "7cac75923297dd6d7fa49921ee545d4f1bd631f3339e0060df76d75f6e865e6f",
       "openedAt": 1797405494,
       "expiresAt": 1797405569,
       "originalNoticeAt": 1797405579,
       "noticeAt": 1797405579,
       "sunsetAt": null,
       "approvals": [
        1,
        3
       ],
       "rejections": [],
       "decision": "Approved",
       "delivered": [
        3,
        1
       ],
       "published": [
        3,
        1
       ],
       "revealedAt": 1797405629,
       "lateFlaggedAt": null
      },
      "status": {
       "id": 1,
       "state": "Published",
       "decision": "Approved",
       "noticeAt": 1797405579,
       "lateAfter": 1797405609,
       "sunsetAt": null,
       "approvals": [
        1,
        3
       ],
       "rejections": [],
       "delivered": [
        3,
        1
       ],
       "published": [
        3,
        1
       ],
       "unpublished": [],
       "extensions": 0,
       "violations": 0
      },
      "deliveries": [
       {
        "guardian": 3,
        "bundleHash": "1095b2125f916a9abe2e6cebf2f1cca59bc7fb664b4196563fbe2f861f2a0e67",
        "envelope": "",
        "deliveredAt": 1797405519
       },
       {
        "guardian": 1,
        "bundleHash": "af4a46dd6e5cc1350f0bc0726b31b0273fd1016d3099b60d5b67cde6d8f4e1c2",
        "envelope": "",
        "deliveredAt": 1797405524
       }
      ],
      "scope": {
       "items": [
        {
         "event": {
          "txHash": "134276bca9674f204d0cb031179957c345630ac6d04df02ac29ab5fc1a04769f",
          "eventIndex": 0
         },
         "rE": "188fd51d1692319d915486151b7f09ad030f3dde3fb5091e79c703958e0978b201e4ed516c91dd7f3dce3ce3e1aed515387a8af30493edfb82523298dc53a400"
        }
       ],
       "salt": "f80c4656b54445e1afd99bda6b3879c189a000998aa0271f361d1eb0bd29ea77",
       "revealedAt": 1797405629
      },
      "published": [
       {
        "guardian": 3,
        "items": [
         {
          "event": {
           "txHash": "134276bca9674f204d0cb031179957c345630ac6d04df02ac29ab5fc1a04769f",
           "eventIndex": 0
          },
          "rE": "188fd51d1692319d915486151b7f09ad030f3dde3fb5091e79c703958e0978b201e4ed516c91dd7f3dce3ce3e1aed515387a8af30493edfb82523298dc53a400",
          "u": "1de7723f93a7f1cb89fd45f76b61399a88bc470849c3b65bd8b2ae7fb59d168821d9f17cbf8f6cce97c70960da944d9f6fc5e3e4ebbd12a96137a237e6ff9463",
          "v": "1bea449d7b3d90a39dbd57370cea378f875a654aec865a1d8436e71b57e1c541070c719da2144ee848d7e0781e4508a4ef73d7c8ffba5467abc4e95c36d279d4",
          "proof": "a3745c6d7acc6396d0bcd51057a45be70e4aceb22f7a36af57de6a33359d76b296acd1ee668f216470a36bde37fcad7b0426d614fbe1487f4d8679ac52addf0a86ec9d982dc13cae966659b14c8c0bc6"
         }
        ]
       },
       {
        "guardian": 1,
        "items": [
         {
          "event": {
           "txHash": "134276bca9674f204d0cb031179957c345630ac6d04df02ac29ab5fc1a04769f",
           "eventIndex": 0
          },
          "rE": "188fd51d1692319d915486151b7f09ad030f3dde3fb5091e79c703958e0978b201e4ed516c91dd7f3dce3ce3e1aed515387a8af30493edfb82523298dc53a400",
          "u": "2eaa7e44df5c1f3bb84ee6349814b0a72be483a9d754ae7a7b8aca79d80addce091ac68f9186434c7966d46ee123a6b4af00ba6e58540d9c873286b6ea3f11ad",
          "v": "1702309456787ea6743a9695931fb2f3169f53afdc95a8b6e7555b16a752dcdb2f723c08445427dd333c9a1d744ddf551a90c5fb686daecfc73f48f1fe78016d",
          "proof": "5cee88cee48cb71b68563175579acd921b9a13e5733d7c5be05996dda3087a6c895e639bd30d1c0c92e81e8d0b47bd1e09a7f1f6d4bcbbcf8b9252ebaf33f8968bc696a1a49e28965fff498a333142bc"
         }
        ]
       }
      ],
      "violations": [],
      "extensions": []
     }
    ],
    "transfers": [],
    "events": [
     {
      "name": "dkg_round1",
      "txHash": "912e7f1d05db5be1d9e5381d1e8c9aac806bad9890f4eaedfc971211bc3d9d8f",
      "ledger": 6276341,
      "closedAt": "2026-12-16T07:15:59Z",
      "topics": [
       1,
       1
      ],
      "data": {
       "a0": "2ef441f333366b3c604e76941b09d6832743f3d28438e440c27f902d6b98459f1ffcaab955b90d544c448ca5c9189c2675ba671efd751e8aa0c33a5899a1e145",
       "a1": "17aeea669c4240659590c9191c16e1b4351b8dd7563e8421fb84627902e178ad0f5e025e45b6eb84472fa3c705b1c3f9f4b13c5de090d96eb27b15cdf80d9d27",
       "pok": "35f8ec900bfcd6361297d462dee37b6c0f4e4edc62d724fc21ed09b7cd8a4e361d98c837b59765bb2647906cd7bd7bad"
      }
     },
     {
      "name": "dkg_round1",
      "txHash": "a052de0fb9052d0ff47b223a901d861302c0e40d43af60a23590ca1bade9b768",
      "ledger": 6276342,
      "closedAt": "2026-12-16T07:16:04Z",
      "topics": [
       1,
       2
      ],
      "data": {
       "a0": "29ab5b9049336ea524edbf0b0c4cf252ba23eda712c8b986360685dcfed879691b0669fa9c3382d43f7215bddaf72217b99111e55f41b1fa6ab1c7f8d939136a",
       "a1": "0fb6cf37d4a6c0fdc5932a8d61af146190f9bc80a6a0b1cb959aca8b9a3ac42e03bcb74cfa0489e6f0f435395f76c0be719a80b19a556c171b59bed7f2c11117",
       "pok": "efc067429044591f1c6ad5f2543204531c2896323c20741ad9785989825cae51f5aadf3a3e2bd0d93b212e8dc93c126f"
      }
     },
     {
      "name": "dkg_round1",
      "txHash": "63ecbda07203e6dc72112003fb592f56de02a375394d06e00756694005b4b1b3",
      "ledger": 6276343,
      "closedAt": "2026-12-16T07:16:09Z",
      "topics": [
       1,
       3
      ],
      "data": {
       "a0": "0bd4a53e4a518abe20d6d6f28f39c25858e85725cd811e06aca09dfc32f7713023595631057818b25f04167c3d8158c47655a16ff3db61aaaaa0deb1f5ee6a6d",
       "a1": "10eb5027dd33a0ae89542b84e9606f6643bbb795d8987394a4eb06f5860d1e1216aaf919242a0a0df468d84ddd96890df5db532c138c4d63ae5686c3a10fafb1",
       "pok": "4a49a03068dfd021ebc53bd43e26362c2701bc37800128f245568e4942b27c6b95e6527c4d9629b80e5d0e6dad52a57a"
      }
     },
     {
      "name": "dkg_round2",
      "txHash": "93d1862c1126388762eadcc0de4b3708f1678ab30b6226d70eb3aa24424d47b6",
      "ledger": 6276344,
      "closedAt": "2026-12-16T07:16:14Z",
      "topics": [
       1,
       1
      ],
      "data": {
       "shares": [
        {
         "ciphertext": "3168c6ded52b3cf51fac4c942b7c100ddb177c9e47eebe23dee66fc7f7869e12b0a1fbddeeeb13314d64278f1405454aed964d785159b67e0b2af7a233c41cf9741617ab81211145a91ed4c3909927ea11ee7603058becf2d372b412",
         "to": 2
        },
        {
         "ciphertext": "99724b0b8b32a44bc3887988546ffebcc69b56a3d5abcbc9e0e8a5b5ab127a555a02bf8daba09fefdf705c5dc816518fcc750697a673a09b067f49357f98fcbfb7aa70a813ce5903c1405f7b4357fed715c6459c721e451bcb052269",
         "to": 3
        }
       ]
      }
     },
     {
      "name": "dkg_round2",
      "txHash": "da730f6fc4a7ec9c18c7ae1d3b75fd0d5cb7f5586c0b0aefe49b13bbeed2f4b5",
      "ledger": 6276345,
      "closedAt": "2026-12-16T07:16:19Z",
      "topics": [
       1,
       2
      ],
      "data": {
       "shares": [
        {
         "ciphertext": "560aae21f6dc48be1617c32fafba454022c66bb360447b1bd123b591d001340684bfff872c3d47f9d8949787e207e5bfeb3339e4604b4323034360a5cdb2643644a2115ec29a7aa0243c8f6c11ed069966b3c42634712206686095be",
         "to": 1
        },
        {
         "ciphertext": "e1de369bfc988e4245862b3058a757b5dd8b02f0276cba18e604c9a137ce6b42f606a9b354bd9ce60b9a4c9c84b465b0b8df70bf4165ee4dbc5bedf86716bd1e44b8c3957aede37380d79bdfe096f38944b077ea79d6fd8f7a482e98",
         "to": 3
        }
       ]
      }
     },
     {
      "name": "dkg_round2",
      "txHash": "c0a83a94cad6b7a6b9a9d5940261e3fef2ff8b224a6509f87100c670aeb2cb0b",
      "ledger": 6276346,
      "closedAt": "2026-12-16T07:16:24Z",
      "topics": [
       1,
       3
      ],
      "data": {
       "shares": [
        {
         "ciphertext": "cbbaaa3da54f9855fe87c7329d077192210137a29224b5974ec975a6790ff66ff2e80d52ca98964ba09be4526cf924d2363537a368c5831a5278e323c5f21a69bbe11584552c275de816bba19042d2d99db20a5bfe8c17bbe46dc724",
         "to": 1
        },
        {
         "ciphertext": "d4025d8eeab313f9f4e6c048aaa6fa106d5c6d44f2d5a156cfbae4908fb1125341d11a969b9a6623ee5863545f16184fe15c1bf232803c1a6ccd136d8cdf588fcb719e7d6f26ecd8e8519c4f69de6307d01594023b57ec0d8efbfcef",
         "to": 2
        }
       ]
      }
     },
     {
      "name": "dkg_confirmed",
      "txHash": "d7428329785eb520894087b8314acb02e64e1afe73534f15159298e4dd2f466b",
      "ledger": 6276347,
      "closedAt": "2026-12-16T07:16:29Z",
      "topics": [
       1,
       1
      ],
      "data": {}
     },
     {
      "name": "dkg_confirmed",
      "txHash": "849abfd37bd06c87de19ab1f6219ccf3dc7e9d4bcbc82da45c7f4abcae2e0c6a",
      "ledger": 6276348,
      "closedAt": "2026-12-16T07:16:34Z",
      "topics": [
       1,
       2
      ],
      "data": {}
     },
     {
      "name": "dkg_confirmed",
      "txHash": "fc5a134446f74c4d01b07bc7f6da2b5728e19e767bbbbb98d49144c949e5f16b",
      "ledger": 6276349,
      "closedAt": "2026-12-16T07:16:39Z",
      "topics": [
       1,
       3
      ],
      "data": {}
     },
     {
      "name": "pop_session",
      "txHash": "fc5a134446f74c4d01b07bc7f6da2b5728e19e767bbbbb98d49144c949e5f16b",
      "ledger": 6276349,
      "closedAt": "2026-12-16T07:16:39Z",
      "topics": [
       1
      ],
      "data": {
       "key": "0b57af850be955375915e5f99b7b956b1bb33b1ec84b29665951c560a290a6c81b453d32c6fdb8b0a058384d28a99f97349100af313b252d847cc53019ab8f19",
       "session": 1
      }
     },
     {
      "name": "pop_commit",
      "txHash": "309c862c193d358871063d3cf9fde3da29487b652e5d4265da13fb21400d1823",
      "ledger": 6276350,
      "closedAt": "2026-12-16T07:16:44Z",
      "topics": [
       1
      ],
      "data": {
       "d": "2b8320ac342711ad83177fbe0d3087f45d4be184cac9b037304c828fac1154c1025fec8c41eaaf3ebd1e404bb98b8cdc2358c7663f2794c8502f3822d3d7ffcf",
       "e": "00e9c895a49ce7723082f6aca652a2bdc17af6372a8a26c7c39d7848bce077090652571842483b8499a2bab9c130cebf4c03bd388d5537073d633daeefe3d722",
       "guardian": 1,
       "session": 1
      }
     },
     {
      "name": "pop_commit",
      "txHash": "ffc0d75e256944b91f36f3cd66695c12128f5a425b306488b52ce2a278be6a93",
      "ledger": 6276351,
      "closedAt": "2026-12-16T07:16:49Z",
      "topics": [
       1
      ],
      "data": {
       "d": "1d8588e76dc3d3d3cd7cad23ed28e6d643ccd4db010003bdf771e3ff353d65f81b54205e01fd989b3605f3f13ae122133847acb2e1d2f07a9119a34204dca490",
       "e": "0a58866840f97e1285461e646d4cd3e40ebcb38cdea8de240c67f8a6e25acf301745050a1be023d4b00fd169345c72ab57e311986f40b7eef940e432c13609cc",
       "guardian": 2,
       "session": 1
      }
     },
     {
      "name": "pop_challenge",
      "txHash": "ffc0d75e256944b91f36f3cd66695c12128f5a425b306488b52ce2a278be6a93",
      "ledger": 6276351,
      "closedAt": "2026-12-16T07:16:49Z",
      "topics": [
       1
      ],
      "data": {
       "c": "4240c6b8dac8d2f3bd0184d804aff70f61404b0c6752aaeb690a5959b2ee8450",
       "r": "2cd5654dc901f950b338173092a66ca321dedd3647f9b5364db88bf92ed6c9721612cc0ff1f6f723e514ac6ca4cad02686981175b96cd00ba9a9d0568ce0fffe",
       "session": 1,
       "signers": [
        1,
        2
       ]
      }
     },
     {
      "name": "pop_response",
      "txHash": "c49f0a24dcd3a5c3d335728211634defe964e52c9691ec50a460256ee015ee3b",
      "ledger": 6276352,
      "closedAt": "2026-12-16T07:16:54Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 1,
       "s": "251989acc863ac35a5270474f025315cb0d072744182d94df800b0b22fb9d652",
       "session": 1
      }
     },
     {
      "name": "pop_fault",
      "txHash": "8eb36d3151923154b5d635e1717f4c2a148161331ebc1edaddca31c9a873f82b",
      "ledger": 6276353,
      "closedAt": "2026-12-16T07:16:59Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 2,
       "s": "0040831df2340d90dcb38fe3825087fed9fb0e614680a3dadde3f4149a1b4d8e",
       "session": 1
      }
     },
     {
      "name": "pop_session",
      "txHash": "8eb36d3151923154b5d635e1717f4c2a148161331ebc1edaddca31c9a873f82b",
      "ledger": 6276353,
      "closedAt": "2026-12-16T07:16:59Z",
      "topics": [
       1
      ],
      "data": {
       "key": "0b57af850be955375915e5f99b7b956b1bb33b1ec84b29665951c560a290a6c81b453d32c6fdb8b0a058384d28a99f97349100af313b252d847cc53019ab8f19",
       "session": 2
      }
     },
     {
      "name": "pop_commit",
      "txHash": "0dcb2c6f5e49d88986e314eb503d49d19861a88936656b5c2a0857a9a8100d8e",
      "ledger": 6276354,
      "closedAt": "2026-12-16T07:17:04Z",
      "topics": [
       1
      ],
      "data": {
       "d": "0b79546b5bf6d986cfec97fd32738b168bcdb311c937285497f1acb3a72d8387273cc2c6675c491369c45e375f01bc762a539fe923a2420cabda7ee4001145b8",
       "e": "00d0b666accdd378ce6b5195c7c3f7e8e732483256394628a40c68112264684d1bdfdafec67e6257689f0947c6e701a4232b700dd3c731d54561494c5845eeae",
       "guardian": 1,
       "session": 2
      }
     },
     {
      "name": "pop_commit",
      "txHash": "1aaa63759b2802b2a7762af493d0b0c1c820fa33d33c3325ad2464fc0ebada53",
      "ledger": 6276355,
      "closedAt": "2026-12-16T07:17:09Z",
      "topics": [
       1
      ],
      "data": {
       "d": "2e78255d1f6818e012b1bc82ba42f202c64cdff36acc208b65f91d8d7aafc54c1fbf998a51cce72f4f61937d2d1504d8765cbb56a46a910c3510827b3928f33f",
       "e": "226cdb35665036030ced8f532d20fa98d6717d981471557d92cc9129b617465b2cb7b00b89f209ef5194fb8887dbb3a5c138cfaed8730b1adf589d0da14a44c8",
       "guardian": 3,
       "session": 2
      }
     },
     {
      "name": "pop_challenge",
      "txHash": "1aaa63759b2802b2a7762af493d0b0c1c820fa33d33c3325ad2464fc0ebada53",
      "ledger": 6276355,
      "closedAt": "2026-12-16T07:17:09Z",
      "topics": [
       1
      ],
      "data": {
       "c": "4b90e099cf993dbd16ea4111e0fdd437e481e273ba7d669f810ebf637dbb751b",
       "r": "1ee94160ce045f893e7e9a421672e3b54b39b02cca0b585e86af8416c49d9b9f042c5a5dc5445fe8d18d21def463469cda55849cde5274364974f9c2b69c6c53",
       "session": 2,
       "signers": [
        1,
        3
       ]
      }
     },
     {
      "name": "pop_response",
      "txHash": "edb1607b6b8f2e96491ef67c2a8cac451b29733fb37a09db0540f7bb3d36ee72",
      "ledger": 6276356,
      "closedAt": "2026-12-16T07:17:14Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 1,
       "s": "2c42a8d01f3025f242757bb34563c6ba424ec469a71ef6dfab021cd4b5babf85",
       "session": 2
      }
     },
     {
      "name": "pop_response",
      "txHash": "0d944cd0bc86db807e57397253af2e716ac6e288508cf540ee591ba521c599f4",
      "ledger": 6276357,
      "closedAt": "2026-12-16T07:17:19Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 3,
       "s": "011333214b34c0b1a14f76f014877089c13c8fdf5dc31fb1ed7a9061c19f28e6",
       "session": 2
      }
     },
     {
      "name": "pop_complete",
      "txHash": "0d944cd0bc86db807e57397253af2e716ac6e288508cf540ee591ba521c599f4",
      "ledger": 6276357,
      "closedAt": "2026-12-16T07:17:19Z",
      "topics": [
       1
      ],
      "data": {
       "c": "4b90e099cf993dbd16ea4111e0fdd437e481e273ba7d669f810ebf637dbb751b",
       "s": "2d55dbf16a64e6a3e3c4f2a359eb3744038b544904e21691987cad367759e86b",
       "session": 2
      }
     },
     {
      "name": "key_set",
      "txHash": "0d944cd0bc86db807e57397253af2e716ac6e288508cf540ee591ba521c599f4",
      "ledger": 6276357,
      "closedAt": "2026-12-16T07:17:19Z",
      "topics": [
       1
      ],
      "data": {
       "auditor_id": 0,
       "key": "0b57af850be955375915e5f99b7b956b1bb33b1ec84b29665951c560a290a6c81b453d32c6fdb8b0a058384d28a99f97349100af313b252d847cc53019ab8f19",
       "rotated": false
      }
     },
     {
      "name": "authority_proposed",
      "txHash": "523175d2b35a9d8e80469fb849c25cd519af4408c70f93cf6c4c6a6f1aae7b22",
      "ledger": 6276367,
      "closedAt": "2026-12-16T07:18:09Z",
      "topics": [
       "GBAOGL6HFDPJ7LVCKSYHUTGFHY7TP65GADXABN27R67PSTFWU2W5FSDR"
      ],
      "data": {
       "key": "280e85c76e46abf69ac1c1d3cb1f7ae30ce57983648f853c1dd947488912ed96295cba19d303f4ee1da6f4b1250a0761aa0e39c383affe0ec218589209a1543c",
       "label_hash": "618e6e31791b8ff5e7a1645aacdd257d041f57c9e6baa7ee7f02a1d8bd4a4a3c",
       "x25519": "dd9546634e9415a93836704af2f01249a24754e6dfad28eea6faa1a475f12b6c"
      }
     },
     {
      "name": "warrant_opened",
      "txHash": "377d639af6d5104c43829ae3269c21e5f125ef4a0ab46006c54fb266f171f1b0",
      "ledger": 6276368,
      "closedAt": "2026-12-16T07:18:14Z",
      "topics": [
       1
      ],
      "data": {
       "authority": "GBAOGL6HFDPJ7LVCKSYHUTGFHY7TP65GADXABN27R67PSTFWU2W5FSDR",
       "expires_at": 1797405569,
       "legal_basis_hash": "7cac75923297dd6d7fa49921ee545d4f1bd631f3339e0060df76d75f6e865e6f",
       "notice_at": 1797405579,
       "scope_hash": "470365fb472a0a58b9469a2b24d7bc6ac0e286ecad8c68d72ef5b9b5955e9e46"
      }
     },
     {
      "name": "authority_approval",
      "txHash": "3843f03776f3a520793c8e48bcd40119046f95c9f1074fc98dcc7718a4a54428",
      "ledger": 6276369,
      "closedAt": "2026-12-16T07:18:19Z",
      "topics": [
       "GBAOGL6HFDPJ7LVCKSYHUTGFHY7TP65GADXABN27R67PSTFWU2W5FSDR"
      ],
      "data": {
       "guardian": 1
      }
     },
     {
      "name": "warrant_vote",
      "txHash": "c579e8e4d52f925a56fdd5d5d7eeefeeb577b6c5ea086cc3cf0a4ff57cdd7aa8",
      "ledger": 6276370,
      "closedAt": "2026-12-16T07:18:24Z",
      "topics": [
       1
      ],
      "data": {
       "approve": true,
       "guardian": 1
      }
     },
     {
      "name": "authority_approval",
      "txHash": "0d20f2a852871f75ac7190dc60f22f164b1a58d37e7e2bf303201bc0f3f35ffb",
      "ledger": 6276371,
      "closedAt": "2026-12-16T07:18:29Z",
      "topics": [
       "GBAOGL6HFDPJ7LVCKSYHUTGFHY7TP65GADXABN27R67PSTFWU2W5FSDR"
      ],
      "data": {
       "guardian": 3
      }
     },
     {
      "name": "authority_active",
      "txHash": "0d20f2a852871f75ac7190dc60f22f164b1a58d37e7e2bf303201bc0f3f35ffb",
      "ledger": 6276371,
      "closedAt": "2026-12-16T07:18:29Z",
      "topics": [
       "GBAOGL6HFDPJ7LVCKSYHUTGFHY7TP65GADXABN27R67PSTFWU2W5FSDR"
      ],
      "data": {
       "approvers": [
        1,
        3
       ]
      }
     },
     {
      "name": "warrant_vote",
      "txHash": "14761710008b31e3e597d796f0e93a12302e9be0a3ca2080dbea891ac96864d1",
      "ledger": 6276372,
      "closedAt": "2026-12-16T07:18:34Z",
      "topics": [
       1
      ],
      "data": {
       "approve": true,
       "guardian": 3
      }
     },
     {
      "name": "warrant_approved",
      "txHash": "14761710008b31e3e597d796f0e93a12302e9be0a3ca2080dbea891ac96864d1",
      "ledger": 6276372,
      "closedAt": "2026-12-16T07:18:34Z",
      "topics": [
       1
      ],
      "data": {
       "approvers": [
        1,
        3
       ]
      }
     },
     {
      "name": "delivery_committed",
      "txHash": "91ceeb915796871214a60100e88e0c28e98911b3b765342fe5937204abd6a903",
      "ledger": 6276373,
      "closedAt": "2026-12-16T07:18:39Z",
      "topics": [
       1
      ],
      "data": {
       "bundle_hash": "1095b2125f916a9abe2e6cebf2f1cca59bc7fb664b4196563fbe2f861f2a0e67",
       "guardian": 3
      }
     },
     {
      "name": "delivery_committed",
      "txHash": "f8bafec6eed49d52f5d34d1eab9e25f76f2bbb491b8468bb58bf6ddd5e489022",
      "ledger": 6276374,
      "closedAt": "2026-12-16T07:18:44Z",
      "topics": [
       1
      ],
      "data": {
       "bundle_hash": "af4a46dd6e5cc1350f0bc0726b31b0273fd1016d3099b60d5b67cde6d8f4e1c2",
       "guardian": 1
      }
     },
     {
      "name": "scope_revealed",
      "txHash": "ceadc9dd3a18391dab6edd6b5261d7bcdf8d2526b8243fade7d782a0b0aec52d",
      "ledger": 6276395,
      "closedAt": "2026-12-16T07:20:29Z",
      "topics": [
       1
      ],
      "data": {
       "items": 1
      }
     },
     {
      "name": "delivery_published",
      "txHash": "042efdd7af581b2b2fabf448e0fc8a82b9936a2f04f2be879ca60eb1295d8e02",
      "ledger": 6276396,
      "closedAt": "2026-12-16T07:20:34Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 3,
       "items": 1,
       "violations": 0
      }
     },
     {
      "name": "delivery_published",
      "txHash": "67fdcd0f96b23a23f112ca1af625e2d235a59720fddd6f075f1f5b72c6732e6f",
      "ledger": 6276397,
      "closedAt": "2026-12-16T07:20:39Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 1,
       "items": 1,
       "violations": 0
      }
     }
    ],
    "txs": [],
    "gaps": [
     "transfer 134276bca9674f204d0cb031179957c345630ac6d04df02ac29ab5fc1a04769f#0 not readable (older than the RPC window?)"
    ]
   },
   "gaps": []
  },
  "CDHOTIGSIWEIR6DKYYEJYCCKBAKCMZK4Y3XTAYQUOXPEDUNKPDWPOPVF": {
   "contract": "CDHOTIGSIWEIR6DKYYEJYCCKBAKCMZK4Y3XTAYQUOXPEDUNKPDWPOPVF",
   "readAt": {
    "ledger": 6301778,
    "ledgerTime": 1797532544,
    "iso": "2026-12-17T18:35:44.000Z"
   },
   "wasmSha256": "088fd0054f916a82dfc1528abd29fbfae8daa8d65dc0b5fea411791745c4e208",
   "liveUntilLedger": 6805052,
   "eventsFrom": 6165925,
   "format": "current",
   "mode": "Bound",
   "boundTo": "CDHOTIGSIWEIR6DKYYEJYCCKBAKCMZK4Y3XTAYQUOXPEDUNKPDWPOPVF",
   "snapshot": {
    "version": 1,
    "network": "testnet",
    "takenAt": "2026-12-17T18:35:44.000Z",
    "ledger": 6301778,
    "ledgerTime": 1797532544,
    "contract": "CDHOTIGSIWEIR6DKYYEJYCCKBAKCMZK4Y3XTAYQUOXPEDUNKPDWPOPVF",
    "wasmSha256": "088fd0054f916a82dfc1528abd29fbfae8daa8d65dc0b5fea411791745c4e208",
    "registry": "CAEXJGNJV2MW7XXTWA5J5VSDBD6ZJBBM7LYICWF6FIGHFR3G7Q5WZFLU",
    "auditorId": 0,
    "token": "",
    "profile": {
     "name": "transparency",
     "minNotice": 60,
     "maxNotice": 7776000,
     "maxExtension": 2592000,
     "grace": 60,
     "sunset": "Forbidden",
     "publicTrail": true
    },
    "guardians": [
     {
      "index": 1,
      "address": "GAO2RBF6W5WM5RV4DME4PXBN7LRSU6MF2PSXL3RJIOFBCUGPMYJ74XPN",
      "x25519": "461206837a1ef22fef179e159a6b3dcd358cda0c31f33fb07bc2b60f8f36b00b",
      "suspended": false,
      "suspendedIn": null
     },
     {
      "index": 2,
      "address": "GBFRDNASQZ4AHM6T5FCLSTGTXJ2BTU74I2ZE266UVU42YWADU6OM6HCM",
      "x25519": "8dc4a1a51cfce168ae592cc929c4d2c54aa4d3a0d2e7de2915036d50b3b01e76",
      "suspended": false,
      "suspendedIn": null
     },
     {
      "index": 3,
      "address": "GAVLC7G3NITM7ANLINUP4GWYX7MNDPZ3ZD6AB7TWAJL3WGLYSHO7DAUU",
      "x25519": "a049d0eca21e57f771712f5f26005af944427f426fc5a22dec3add4676d36a7a",
      "suspended": false,
      "suspendedIn": null
     }
    ],
    "epoch": 1,
    "dkg": [
     {
      "epoch": 1,
      "phase": "Confirmed",
      "posted": [
       3,
       1,
       2
      ],
      "shared": [
       3,
       1,
       2
      ],
      "confirmed": [
       3,
       1,
       2
      ],
      "complaints": [],
      "disqualified": [],
      "updatedAt": 1797456974,
      "dealings": [
       {
        "dealer": 1,
        "a0": "0fe04cc7af7cc3a7b3a2fa8f9c4c819c24cbbd4a009fe190d139493e1bf580f30dbd7bcc50468a38255dcd1d40151cb102381dde16709421ae6857fc5dbec9a4",
        "a1": "0d82e3f7e6248bd80771c3df0ae3cf6b347f423262a657c1f908bf508cc4552208fdcf1857866bb1f4467204338984ed8f8c6695deead56f8c208dfda1ed77cb",
        "pok": "831bddaff55b7dab2711383fb4f65ed92793c70fe75ee58cbed79f9400d309938041695defc0fc149a66985c0b05602d",
        "shares": 2
       },
       {
        "dealer": 2,
        "a0": "1126314f0ed2b3a3051932806bb5f055d600795d1323cfc145a3051e263c28432fa9321de601697ee4cd38130e83c40d79bd4c42e2e947ffd68ab33c2e8e0dd1",
        "a1": "2797a10822242dfcdd586ab3e49d0d4cbd92d79fc58455effa6763ba80d5fb841ccb65dcf31e77682dcc751675596c39fd3887e3fe114f6d3d944c2a9f7dd06e",
        "pok": "16d42d07017e4d26d020ae8fd9da31a415413c8eabc34b42d4a0129af7ae630ca0f96ecffbbfecc8c4aa333c34108e4f",
        "shares": 2
       },
       {
        "dealer": 3,
        "a0": "26d7f39c865afc87cd3f1a6888bd5d18497435ab64c24327e1fa159790acee11280fb62a68e0b8ad1706f63ab1ebdb8db8b7dcbf2b382cd345485b497e599c70",
        "a1": "20db81a194cf7d040e4c84025c06dedb626c8aa837f2f2cbc2661a98d25a5eea18bf474f079a6aaa4ae29a89d9533eb16a7f578f9aff73dfa3512c1eb0ffa8a7",
        "pok": "3c692b30dbfe66e574f1e8726ddb5a881badc365240d8082cf97a97f48527cf886686affe7a5366aa704857328957d01",
        "shares": 2
       }
      ]
     }
    ],
    "groupKey": {
     "epoch": 1,
     "key": "2db2e92934cd8fcdfba35db1cba75bf8e878c6654effba077398b556f53e497d254a08a505bd76604086764f8768c5ac27fc41b112d06b6458010af3e1b7b441",
     "verification": [
      "0bc1861ea583ec233a705e12d30d48a9bfc5f855e3d102c178a70ccd03eb90341ab650bbadda1c9fbdf44c45ddf99c5b2aa44a1d8f19cddd02b7dfeb3fd5e7bf",
      "2c5c8d22b1c37f0205996c3ee92c16275a72f62351c2a8adbf6029905c975b111085a8e861a6ef07da51cb3f1f370c7b14a55d0e4e0dd48fe59da7d648b87f62",
      "0319790c04af34b7e1589155f42a8ba4d70ece86b5a7e770ff739f00b0bacf932f268e58127514986ac2e311341d794ea11efac7e110cfde7d962b79e529a1bd"
     ],
     "inRegistry": true,
     "rotated": false
    },
    "registryKey": "2db2e92934cd8fcdfba35db1cba75bf8e878c6654effba077398b556f53e497d254a08a505bd76604086764f8768c5ac27fc41b112d06b6458010af3e1b7b441",
    "authorities": [
     {
      "address": "GAYE5AJ7Q5CR2KC2PEW6HV2EONKU4ZYPTX77KGI5FJ7O4GZOABU4I6RL",
      "key": "0dfd0fac437efbc43d960f7e7417ca2eef5814749f3bff27835d3f38a9102314043d0245b25bea9f17ede32907d70749a25a0f89da76f9bcbbe682edadd9fe48",
      "x25519": "cfb2a0ec7efa5f304a4f848684806f64477dc348a736341b2eb262e6f716227b",
      "labelHash": "618e6e31791b8ff5e7a1645aacdd257d041f57c9e6baa7ee7f02a1d8bd4a4a3c",
      "state": "Active",
      "approvals": [
       1,
       2
      ],
      "label": "Example Court, testnet fiction"
     }
    ],
    "warrants": [
     {
      "id": 1,
      "warrant": {
       "authority": "GAYE5AJ7Q5CR2KC2PEW6HV2EONKU4ZYPTX77KGI5FJ7O4GZOABU4I6RL",
       "epoch": 1,
       "scopeHash": "3ab62cd8dd19a32a444becbd9574e06d3df6997766d5531e8fb14ed3e69fb8c2",
       "legalBasisHash": "44b8df805e7dbd5e52fca2e2fe7546ed559306d0d16420ba24ebde9966e85c9f",
       "openedAt": 1797457059,
       "expiresAt": 1797457624,
       "originalNoticeAt": 1797457654,
       "noticeAt": 1797457654,
       "sunsetAt": null,
       "approvals": [
        1,
        2
       ],
       "rejections": [],
       "decision": "Approved",
       "delivered": [
        1,
        2
       ],
       "published": [
        1,
        2
       ],
       "revealedAt": 1797457669,
       "lateFlaggedAt": null
      },
      "status": {
       "id": 1,
       "state": "Published",
       "decision": "Approved",
       "noticeAt": 1797457654,
       "lateAfter": 1797457714,
       "sunsetAt": null,
       "approvals": [
        1,
        2
       ],
       "rejections": [],
       "delivered": [
        1,
        2
       ],
       "published": [
        1,
        2
       ],
       "unpublished": [],
       "extensions": 0,
       "violations": 0
      },
      "deliveries": [
       {
        "guardian": 1,
        "bundleHash": "1128ef71698a22e1c1698ba7cc1415e2f6ba02d4295dea75bb6305d06f3df2de",
        "envelope": "",
        "deliveredAt": 1797457119
       },
       {
        "guardian": 2,
        "bundleHash": "12d10758b2f6bcd74754548a0c7d863f647b647320fbeb6513acb36ea75c6a95",
        "envelope": "",
        "deliveredAt": 1797457124
       }
      ],
      "scope": {
       "items": [
        {
         "event": {
          "txHash": "d925ba72d0724792fa881b53014d199e7dc9baa34f5ebe66c5d5237a7911d147",
          "eventIndex": 0
         },
         "rE": "098a0ff7950ef055dc1c1dc7a42e19fa19fe80273eeedc2d4bdee44dea56cafd1a082f12f7b92d7135c157e50c082849b849b8a0b3cbdff50cbbd8afe2a9c512"
        }
       ],
       "salt": "441ba4750c39446448d85d7d5305a2cf7b59c741904d7d848780d8bf0ba4be33",
       "revealedAt": 1797457669
      },
      "published": [
       {
        "guardian": 1,
        "items": [
         {
          "event": {
           "txHash": "d925ba72d0724792fa881b53014d199e7dc9baa34f5ebe66c5d5237a7911d147",
           "eventIndex": 0
          },
          "rE": "098a0ff7950ef055dc1c1dc7a42e19fa19fe80273eeedc2d4bdee44dea56cafd1a082f12f7b92d7135c157e50c082849b849b8a0b3cbdff50cbbd8afe2a9c512",
          "u": "1f316097014b39c9ed8aa7a037f0a6348b5e6b915ad8c493e49594f4f87efc0e00282d75de9461836c4d2563d40d8bccf78c9b967fe0508995c6b05219fe35c0",
          "v": "22c44e32a35269b69d89576985453a699fce6c30bcab8c51c9ff944d0593b7f10d7cdac35f716a7c02b0c0caae998f0a053ea90572c30dd855e9ae1b73101fb5",
          "proof": "8ebeda1e05d19566ee4fcc6e9d5f49651e29ff99691380881aff27a3e1e13b4c749d085cc8a6d13585061d5250f07e77012e55e033e7e82e3b382e70f401ecc0d7f731d37a49d5619ad101f3c0dd6a09"
         }
        ]
       },
       {
        "guardian": 2,
        "items": [
         {
          "event": {
           "txHash": "d925ba72d0724792fa881b53014d199e7dc9baa34f5ebe66c5d5237a7911d147",
           "eventIndex": 0
          },
          "rE": "098a0ff7950ef055dc1c1dc7a42e19fa19fe80273eeedc2d4bdee44dea56cafd1a082f12f7b92d7135c157e50c082849b849b8a0b3cbdff50cbbd8afe2a9c512",
          "u": "0ce6a0465680a404b43fd58e615dfc397f746b51e900d2ea9826a03c202d404102baef897c14bd8d28bfab63507b1a9731519f96fe32e6d10bbb821cdfada1f1",
          "v": "274e1a8f3036ce40867a03d40b3dfad900a1c6f377638624e6e630320ccbf0e71200cdf46809474ca6d84d47ae8a240451a3834019761a0e30d3eeffd79fee7f",
          "proof": "61b8705588fdaf00571727ffe991fa690875271ce0e23cf53780f23effd2ec0361e4dd15766fe8e9ccedb1bd469f43a4025ed700c1e746d7b4730fa29aa005c5d801662481caebc2c7545dec8cc1d609"
         }
        ]
       }
      ],
      "violations": [],
      "extensions": [],
      "legalText": "Example Court, testnet fiction: order 2026-12-16/guide-1"
     },
     {
      "id": 2,
      "warrant": {
       "authority": "GAYE5AJ7Q5CR2KC2PEW6HV2EONKU4ZYPTX77KGI5FJ7O4GZOABU4I6RL",
       "epoch": 1,
       "scopeHash": "b5000f2041aba7f9ca35d6149a837f2cfda07d24f04c8b9f7bb4540d8d76d21b",
       "legalBasisHash": "5e88d0a23cf3fff48e0e7a448ef9cb5ef145694b21a52e334b10ae60bb48b474",
       "openedAt": 1797457064,
       "expiresAt": 1797457929,
       "originalNoticeAt": 1797457959,
       "noticeAt": 1797457959,
       "sunsetAt": null,
       "approvals": [],
       "rejections": [
        2,
        3
       ],
       "decision": "Rejected",
       "delivered": [],
       "published": [],
       "revealedAt": null,
       "lateFlaggedAt": null
      },
      "status": {
       "id": 2,
       "state": "Rejected",
       "decision": "Rejected",
       "noticeAt": 1797457959,
       "lateAfter": 1797458019,
       "sunsetAt": null,
       "approvals": [],
       "rejections": [
        2,
        3
       ],
       "delivered": [],
       "published": [],
       "unpublished": [],
       "extensions": 0,
       "violations": 0
      },
      "deliveries": [],
      "scope": null,
      "published": [],
      "violations": [],
      "extensions": [],
      "legalText": "Example Court, testnet fiction: order 2026-12-16/guide-2"
     }
    ],
    "transfers": [
     {
      "event": {
       "txHash": "d925ba72d0724792fa881b53014d199e7dc9baa34f5ebe66c5d5237a7911d147",
       "eventIndex": 0
      },
      "ledger": 6286678,
      "transfer": {
       "ledger": 6286678,
       "txHash": "d925ba72d0724792fa881b53014d199e7dc9baa34f5ebe66c5d5237a7911d147",
       "from": "GDJ4RDFFBVVB7B42LHZXKY3262KL2KIMZP6XAZJDQOC5VH76EQXXVY5K",
       "to": "GCOYGRZJDODCACNWJZI2PM2UQHGMGSBI5OSYWNLQUOS7HG7VSSJ2XDA2",
       "rE": "098a0ff7950ef055dc1c1dc7a42e19fa19fe80273eeedc2d4bdee44dea56cafd1a082f12f7b92d7135c157e50c082849b849b8a0b3cbdff50cbbd8afe2a9c512",
       "vTilde": "03023df20f1c3b8b76e6b714a559e46c8af7d26c57e67573f7de7cf566ba90dc",
       "sigma": "00030e61596f290d272d9a24c2447c6214b69195219c09cd807221d62eab5b9b",
       "bTilde": "0384d252dd6fe61827f2c1e60beb561dbfa2b0e84dcdfb6664ebdb0ec510ec91",
       "vAudR": "0690fee1e1e3ac825ca572b593681af1b61b5f5ec89e5b1da816f96d5171f8ec",
       "rAudR": "1116b74e67d3b1757edda0c5de42e5749181178ca99cea2af103b68ea95f4778",
       "vAudS": "017df7d4ea283a9dff291ed24bb5d2ca8dc9165689c044482fc64ed0b10b003b",
       "bAudS": "02a1a2c3e89684b1ebc29362dc9ff69a66412fe39e61ea25be2cb28ffb0396cc",
       "rAudS": "2baa7adbe0fd7dae19c190282fc840bcd529d44705d32e9f88d8d194ec41742d"
      },
      "cTransfer": "24ddbdf8c4311787cfee4703513fb1a6f39659a85b55e7a3f65c61adf05b929b2cb9ec74c9de1e7f2d56edbce9adbdf4148e36aaeca5b2d4d174d5b6f14f5d5e",
      "cSpendNew": "2d15e0bb5ec65829b6709cc6df3dd63b1c33f37c41648d72ee15014e326f8b93274990248a3c47cf0a54a399e70662fb44ddb4b72640e5e003ee476847fff03d",
      "label": "the guide cycle transfer (5.5 XLM)"
     }
    ],
    "events": [
     {
      "name": "dkg_round1",
      "txHash": "1eb931977cf591e02b7bdf59bcc77d994172f3783f91ffec1b5f584e4b9995d0",
      "ledger": 6286655,
      "closedAt": "2026-12-16T21:35:29Z",
      "topics": [
       1,
       3
      ],
      "data": {
       "a0": "26d7f39c865afc87cd3f1a6888bd5d18497435ab64c24327e1fa159790acee11280fb62a68e0b8ad1706f63ab1ebdb8db8b7dcbf2b382cd345485b497e599c70",
       "a1": "20db81a194cf7d040e4c84025c06dedb626c8aa837f2f2cbc2661a98d25a5eea18bf474f079a6aaa4ae29a89d9533eb16a7f578f9aff73dfa3512c1eb0ffa8a7",
       "pok": "3c692b30dbfe66e574f1e8726ddb5a881badc365240d8082cf97a97f48527cf886686affe7a5366aa704857328957d01"
      }
     },
     {
      "name": "dkg_round1",
      "txHash": "dc6e5dec90b524a42ca631fa14b5f5213efb181e1a87d8988f6c84dacf95c390",
      "ledger": 6286656,
      "closedAt": "2026-12-16T21:35:34Z",
      "topics": [
       1,
       1
      ],
      "data": {
       "a0": "0fe04cc7af7cc3a7b3a2fa8f9c4c819c24cbbd4a009fe190d139493e1bf580f30dbd7bcc50468a38255dcd1d40151cb102381dde16709421ae6857fc5dbec9a4",
       "a1": "0d82e3f7e6248bd80771c3df0ae3cf6b347f423262a657c1f908bf508cc4552208fdcf1857866bb1f4467204338984ed8f8c6695deead56f8c208dfda1ed77cb",
       "pok": "831bddaff55b7dab2711383fb4f65ed92793c70fe75ee58cbed79f9400d309938041695defc0fc149a66985c0b05602d"
      }
     },
     {
      "name": "dkg_round1",
      "txHash": "bc644529241cc3103d51aa7bffdb958fe94edfb5bb10de14dad999b2920d3938",
      "ledger": 6286657,
      "closedAt": "2026-12-16T21:35:39Z",
      "topics": [
       1,
       2
      ],
      "data": {
       "a0": "1126314f0ed2b3a3051932806bb5f055d600795d1323cfc145a3051e263c28432fa9321de601697ee4cd38130e83c40d79bd4c42e2e947ffd68ab33c2e8e0dd1",
       "a1": "2797a10822242dfcdd586ab3e49d0d4cbd92d79fc58455effa6763ba80d5fb841ccb65dcf31e77682dcc751675596c39fd3887e3fe114f6d3d944c2a9f7dd06e",
       "pok": "16d42d07017e4d26d020ae8fd9da31a415413c8eabc34b42d4a0129af7ae630ca0f96ecffbbfecc8c4aa333c34108e4f"
      }
     },
     {
      "name": "dkg_round2",
      "txHash": "2af7510b392fc152be27660d7e3bfb12fac39c056939e6093e29f526de59e526",
      "ledger": 6286658,
      "closedAt": "2026-12-16T21:35:44Z",
      "topics": [
       1,
       3
      ],
      "data": {
       "shares": [
        {
         "ciphertext": "90b9f120dfdc88f28d4ebab2211cf7e0861dca1e886cfcd5b2672b7fbc6ce4780bfff9d0d405038cb81b513022671c92414801a6b661bef77b14391f49fa5837b5d07dd98dae45b996bc55f26113e060d10b5d3520ae777b87f62131",
         "to": 1
        },
        {
         "ciphertext": "9e2bc608992c502bd4713fb3805daa8ed6dd9527ffaf92df93f288dd7a763108c8c35b52c8b576e5efafdf0bb0517cc5e961af9c365fead69743ff64bfa5d319072132fd6d26d896cdcaafab62eb487b4730b9f0d46e63e048e58709",
         "to": 2
        }
       ]
      }
     },
     {
      "name": "dkg_round2",
      "txHash": "61845c15f7fbd48e750f5f9d60bcebfee4872dd88d761af069a70ccc331b19e5",
      "ledger": 6286659,
      "closedAt": "2026-12-16T21:35:49Z",
      "topics": [
       1,
       1
      ],
      "data": {
       "shares": [
        {
         "ciphertext": "d227d2c29258b639c1d7cbf55660c28fe5d0281306fe051453bc2302ccbf8e6f7cdf7c4a471095cad23539ff975651750b33c8474e2670506b6379d22efeb06b2937f246cef4395f962ba932fdc54efde2a34f416fb009c54e8e6a86",
         "to": 2
        },
        {
         "ciphertext": "09dd0fae8f0f7d3081a81971c828c6f2c3c12958bfc2e9a76e813d22d21f4d6e08d32cc3767c930b59ac40614fd7b3aa1b8b7fb5d0052dea7b7c540b7e5bf0f4310a9b80f50358f2255bfce0d751fca2489fadf6ffc381f6953412c3",
         "to": 3
        }
       ]
      }
     },
     {
      "name": "dkg_round2",
      "txHash": "f8bfb83b60e724bf07d5208b78bbb2895d59d9232f1cf4605c7b6becef0e05b3",
      "ledger": 6286660,
      "closedAt": "2026-12-16T21:35:54Z",
      "topics": [
       1,
       2
      ],
      "data": {
       "shares": [
        {
         "ciphertext": "cc481dfba0b12c792efddf36a30744ff60a85ce8e04cdb4e5ec6eee771d11f0e3fe9385689062157347d2b13995920396ef7f7b04055afb5f22c22d6ea7f4ddf064ceec213eb7edce02c186098409f14a1169a2dd6214c066f3bbe6f",
         "to": 1
        },
        {
         "ciphertext": "6229da24a908510f69036e235ed38215c548b967ba3784dc594dce59e5af911de335ae175410ff9101355672e9a38a57951c18457879619dbf839063e15fd6df58ab602c25d65e552676fb2dd3af982e86bfb0b96e53c7f40c18131c",
         "to": 3
        }
       ]
      }
     },
     {
      "name": "dkg_confirmed",
      "txHash": "678ecb49530351d2617b5d7dc8d9076f443b289984f266010110fe9d1d4a69e4",
      "ledger": 6286661,
      "closedAt": "2026-12-16T21:35:59Z",
      "topics": [
       1,
       3
      ],
      "data": {}
     },
     {
      "name": "dkg_confirmed",
      "txHash": "92a4863fab69d4061312127ed1bcfb5bcdfc0984965facbb90f1622727534337",
      "ledger": 6286662,
      "closedAt": "2026-12-16T21:36:04Z",
      "topics": [
       1,
       1
      ],
      "data": {}
     },
     {
      "name": "dkg_confirmed",
      "txHash": "d199963b63a0834a1ef204689050b3bc2fa73525947ae358f870c660dad1919a",
      "ledger": 6286664,
      "closedAt": "2026-12-16T21:36:14Z",
      "topics": [
       1,
       2
      ],
      "data": {}
     },
     {
      "name": "pop_session",
      "txHash": "d199963b63a0834a1ef204689050b3bc2fa73525947ae358f870c660dad1919a",
      "ledger": 6286664,
      "closedAt": "2026-12-16T21:36:14Z",
      "topics": [
       1
      ],
      "data": {
       "key": "2db2e92934cd8fcdfba35db1cba75bf8e878c6654effba077398b556f53e497d254a08a505bd76604086764f8768c5ac27fc41b112d06b6458010af3e1b7b441",
       "session": 1
      }
     },
     {
      "name": "pop_commit",
      "txHash": "ed8ecc4f0e129949bb9866dac7288aa0ae6ab5c4e5092d122763f32a95d4b3f6",
      "ledger": 6286665,
      "closedAt": "2026-12-16T21:36:19Z",
      "topics": [
       1
      ],
      "data": {
       "d": "1200c8376b53d0d60980496921eb2b82cb47010961b2a6dad82c0e11dd2d8cbb19c0b8562f739c878ec17802bd59790d275eb2bc239ef6fe464d3acbaba8ad23",
       "e": "0df41194820186ac784c9512a8d450c48ace6fa29b40e5d5dffd1926c59522052aa8a89136aadcba7b2a8b142b080d821728462b2140eb8e035ae9e60b91274b",
       "guardian": 2,
       "session": 1
      }
     },
     {
      "name": "pop_commit",
      "txHash": "8f51af4bfad89b1e5f807a598974448b2fec07bdeb97e7f1daf583d20788c81f",
      "ledger": 6286666,
      "closedAt": "2026-12-16T21:36:24Z",
      "topics": [
       1
      ],
      "data": {
       "d": "0f16b7b7abef47b2134d5081fb76f79603f7a4b0ab9c3449ca7400724676dbf713ff33992875ab1fddc83f872e6cc37079e0011991eb501a4ca7ec8ff3403606",
       "e": "0ee9a3a7237cb2592dadb51e2510beb4fe2a2e93a13de133533849d2e50928a01a688ff04ed5d061b483e2aed9f6b663dedfbf9afe9ecd266708c0d416079150",
       "guardian": 1,
       "session": 1
      }
     },
     {
      "name": "pop_challenge",
      "txHash": "8f51af4bfad89b1e5f807a598974448b2fec07bdeb97e7f1daf583d20788c81f",
      "ledger": 6286666,
      "closedAt": "2026-12-16T21:36:24Z",
      "topics": [
       1
      ],
      "data": {
       "c": "1c578022fbf0bfb57f696c52769113014f82f4deeebf25488b5e2115d76dbe76",
       "r": "2b5a618d517d56badc400cc4916f521fe39adccad1fcc6fde21526c64d21ff7527ca5a3df3a9c776cfceaeaebe69c9b1e1823d0f050600100d33bc0560d6eef8",
       "session": 1,
       "signers": [
        1,
        2
       ]
      }
     },
     {
      "name": "pop_response",
      "txHash": "db9dcd2997e0e83aa80d3eb95b38248282e94d8e0c97d00f5b05d2bdd2f30b70",
      "ledger": 6286667,
      "closedAt": "2026-12-16T21:36:29Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 1,
       "s": "3058db6115f42f009afa25697490110e776c0eae2db09881d03071feaf043193",
       "session": 1
      }
     },
     {
      "name": "pop_response",
      "txHash": "8bfcf731015b085eed671517ff71bc1b47caff2b21f0d86ab12f00866aeb151b",
      "ledger": 6286668,
      "closedAt": "2026-12-16T21:36:34Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 2,
       "s": "0e036cd3bf3ff9c480caf1044c77235e260786c2701f01b42fd8a70191ed7199",
       "session": 1
      }
     },
     {
      "name": "pop_complete",
      "txHash": "8bfcf731015b085eed671517ff71bc1b47caff2b21f0d86ab12f00866aeb151b",
      "ledger": 6286668,
      "closedAt": "2026-12-16T21:36:34Z",
      "topics": [
       1
      ],
      "data": {
       "c": "1c578022fbf0bfb57f696c52769113014f82f4deeebf25488b5e2115d76dbe76",
       "s": "0df7f9c1f402889b6374d0b73f85dc0f05f22adf355dcfa8c3e88ce96874a5e5",
       "session": 1
      }
     },
     {
      "name": "key_set",
      "txHash": "8bfcf731015b085eed671517ff71bc1b47caff2b21f0d86ab12f00866aeb151b",
      "ledger": 6286668,
      "closedAt": "2026-12-16T21:36:34Z",
      "topics": [
       1
      ],
      "data": {
       "auditor_id": 0,
       "key": "2db2e92934cd8fcdfba35db1cba75bf8e878c6654effba077398b556f53e497d254a08a505bd76604086764f8768c5ac27fc41b112d06b6458010af3e1b7b441",
       "rotated": false
      }
     },
     {
      "name": "authority_proposed",
      "txHash": "bb539897993adb68cf102bffdeff8f15eee66a9c3f1ea87c36f633548dd7bd08",
      "ledger": 6286680,
      "closedAt": "2026-12-16T21:37:34Z",
      "topics": [
       "GAYE5AJ7Q5CR2KC2PEW6HV2EONKU4ZYPTX77KGI5FJ7O4GZOABU4I6RL"
      ],
      "data": {
       "key": "0dfd0fac437efbc43d960f7e7417ca2eef5814749f3bff27835d3f38a9102314043d0245b25bea9f17ede32907d70749a25a0f89da76f9bcbbe682edadd9fe48",
       "label_hash": "618e6e31791b8ff5e7a1645aacdd257d041f57c9e6baa7ee7f02a1d8bd4a4a3c",
       "x25519": "cfb2a0ec7efa5f304a4f848684806f64477dc348a736341b2eb262e6f716227b"
      }
     },
     {
      "name": "warrant_opened",
      "txHash": "d29cc493a55f16ef96217bd6554312bf251a28a8c99531da24afd8c62f6bba2e",
      "ledger": 6286681,
      "closedAt": "2026-12-16T21:37:39Z",
      "topics": [
       1
      ],
      "data": {
       "authority": "GAYE5AJ7Q5CR2KC2PEW6HV2EONKU4ZYPTX77KGI5FJ7O4GZOABU4I6RL",
       "expires_at": 1797457624,
       "legal_basis_hash": "44b8df805e7dbd5e52fca2e2fe7546ed559306d0d16420ba24ebde9966e85c9f",
       "notice_at": 1797457654,
       "scope_hash": "3ab62cd8dd19a32a444becbd9574e06d3df6997766d5531e8fb14ed3e69fb8c2"
      }
     },
     {
      "name": "warrant_opened",
      "txHash": "207cfc5e1d5f4f17dfb54ad13e29b9c51660403f545e5f6a7982646c5b203e3b",
      "ledger": 6286682,
      "closedAt": "2026-12-16T21:37:44Z",
      "topics": [
       2
      ],
      "data": {
       "authority": "GAYE5AJ7Q5CR2KC2PEW6HV2EONKU4ZYPTX77KGI5FJ7O4GZOABU4I6RL",
       "expires_at": 1797457929,
       "legal_basis_hash": "5e88d0a23cf3fff48e0e7a448ef9cb5ef145694b21a52e334b10ae60bb48b474",
       "notice_at": 1797457959,
       "scope_hash": "b5000f2041aba7f9ca35d6149a837f2cfda07d24f04c8b9f7bb4540d8d76d21b"
      }
     },
     {
      "name": "authority_approval",
      "txHash": "d34f3e743515b8945f45f3ad928b1076e48aee1833e49088958834edf269e535",
      "ledger": 6286685,
      "closedAt": "2026-12-16T21:37:59Z",
      "topics": [
       "GAYE5AJ7Q5CR2KC2PEW6HV2EONKU4ZYPTX77KGI5FJ7O4GZOABU4I6RL"
      ],
      "data": {
       "guardian": 1
      }
     },
     {
      "name": "warrant_vote",
      "txHash": "519f00bb0d5f97443bccfe7d3edb516c1e8f1283e40914a5b8f1dbc320ef179b",
      "ledger": 6286686,
      "closedAt": "2026-12-16T21:38:04Z",
      "topics": [
       1
      ],
      "data": {
       "approve": true,
       "guardian": 1
      }
     },
     {
      "name": "authority_approval",
      "txHash": "310236bc1293664687a03bf6ffdcb774c41983b6ef716f784e3a96899fc6a391",
      "ledger": 6286691,
      "closedAt": "2026-12-16T21:38:29Z",
      "topics": [
       "GAYE5AJ7Q5CR2KC2PEW6HV2EONKU4ZYPTX77KGI5FJ7O4GZOABU4I6RL"
      ],
      "data": {
       "guardian": 2
      }
     },
     {
      "name": "authority_active",
      "txHash": "310236bc1293664687a03bf6ffdcb774c41983b6ef716f784e3a96899fc6a391",
      "ledger": 6286691,
      "closedAt": "2026-12-16T21:38:29Z",
      "topics": [
       "GAYE5AJ7Q5CR2KC2PEW6HV2EONKU4ZYPTX77KGI5FJ7O4GZOABU4I6RL"
      ],
      "data": {
       "approvers": [
        1,
        2
       ]
      }
     },
     {
      "name": "warrant_vote",
      "txHash": "d1f7647b555e7a641f061c0fda1bc43da1f077407c8da3d078388fcaeb59bc4e",
      "ledger": 6286692,
      "closedAt": "2026-12-16T21:38:34Z",
      "topics": [
       1
      ],
      "data": {
       "approve": true,
       "guardian": 2
      }
     },
     {
      "name": "warrant_approved",
      "txHash": "d1f7647b555e7a641f061c0fda1bc43da1f077407c8da3d078388fcaeb59bc4e",
      "ledger": 6286692,
      "closedAt": "2026-12-16T21:38:34Z",
      "topics": [
       1
      ],
      "data": {
       "approvers": [
        1,
        2
       ]
      }
     },
     {
      "name": "delivery_committed",
      "txHash": "3f4993e696fc081a4b2f4d8466382ff3450f88ad293bf36de285cdf1b2bd280e",
      "ledger": 6286693,
      "closedAt": "2026-12-16T21:38:39Z",
      "topics": [
       1
      ],
      "data": {
       "bundle_hash": "1128ef71698a22e1c1698ba7cc1415e2f6ba02d4295dea75bb6305d06f3df2de",
       "guardian": 1
      }
     },
     {
      "name": "delivery_committed",
      "txHash": "f8d88b88917283081a8221591a509672c54b1352edf470ba8a6b770f72953db7",
      "ledger": 6286694,
      "closedAt": "2026-12-16T21:38:44Z",
      "topics": [
       1
      ],
      "data": {
       "bundle_hash": "12d10758b2f6bcd74754548a0c7d863f647b647320fbeb6513acb36ea75c6a95",
       "guardian": 2
      }
     },
     {
      "name": "warrant_vote",
      "txHash": "feb20d57f9771da23528a5c8b62fa27f87d848fac3febd5815d77f983d9832f7",
      "ledger": 6286695,
      "closedAt": "2026-12-16T21:38:49Z",
      "topics": [
       2
      ],
      "data": {
       "approve": false,
       "guardian": 2
      }
     },
     {
      "name": "warrant_vote",
      "txHash": "d10822365e6364c2ba21221d9137032f022d70b5138ba26dbd221b0b7a3430e1",
      "ledger": 6286698,
      "closedAt": "2026-12-16T21:39:04Z",
      "topics": [
       2
      ],
      "data": {
       "approve": false,
       "guardian": 3
      }
     },
     {
      "name": "warrant_rejected",
      "txHash": "d10822365e6364c2ba21221d9137032f022d70b5138ba26dbd221b0b7a3430e1",
      "ledger": 6286698,
      "closedAt": "2026-12-16T21:39:04Z",
      "topics": [
       2
      ],
      "data": {
       "rejecters": [
        2,
        3
       ]
      }
     },
     {
      "name": "scope_revealed",
      "txHash": "7cb385938ad23594f8eb331576be0b418d1b1ff389f6e596af3c201a4fe367a2",
      "ledger": 6286803,
      "closedAt": "2026-12-16T21:47:49Z",
      "topics": [
       1
      ],
      "data": {
       "items": 1
      }
     },
     {
      "name": "delivery_published",
      "txHash": "5bce4eceb339a28b3ad4ec3f3cdbef879f6f71e1feb05769eb34106bb8491977",
      "ledger": 6286804,
      "closedAt": "2026-12-16T21:47:54Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 1,
       "items": 1,
       "violations": 0
      }
     },
     {
      "name": "delivery_published",
      "txHash": "3233053eb7772d21a2232276e1388ee7279db96a8eba0c449ca1c13ab62b39c9",
      "ledger": 6286805,
      "closedAt": "2026-12-16T21:47:59Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 2,
       "items": 1,
       "violations": 0
      }
     }
    ],
    "txs": [],
    "labels": {
     "GAYE5AJ7Q5CR2KC2PEW6HV2EONKU4ZYPTX77KGI5FJ7O4GZOABU4I6RL": "Example Court, testnet fiction"
    },
    "gaps": []
   },
   "gaps": []
  },
  "CCCM55IDLPA7WAWUBNM2GWFHEYT5XIE7WDXEORFVXJ4SYDRN5OLJJUHH": {
   "contract": "CCCM55IDLPA7WAWUBNM2GWFHEYT5XIE7WDXEORFVXJ4SYDRN5OLJJUHH",
   "readAt": {
    "ledger": 6301778,
    "ledgerTime": 1797532544,
    "iso": "2026-12-17T18:35:44.000Z"
   },
   "wasmSha256": "088fd0054f916a82dfc1528abd29fbfae8daa8d65dc0b5fea411791745c4e208",
   "liveUntilLedger": 6819184,
   "eventsFrom": 6180067,
   "format": "current",
   "mode": "Bound",
   "boundTo": "CCCM55IDLPA7WAWUBNM2GWFHEYT5XIE7WDXEORFVXJ4SYDRN5OLJJUHH",
   "snapshot": {
    "version": 1,
    "network": "testnet",
    "takenAt": "2026-12-17T18:35:44.000Z",
    "ledger": 6301778,
    "ledgerTime": 1797532544,
    "contract": "CCCM55IDLPA7WAWUBNM2GWFHEYT5XIE7WDXEORFVXJ4SYDRN5OLJJUHH",
    "wasmSha256": "088fd0054f916a82dfc1528abd29fbfae8daa8d65dc0b5fea411791745c4e208",
    "sealedOrders": true,
    "registry": "CBETYWOGN3OOSO4F5XHQAMHK3BFYE4JMDOUFTKS7SQ4FBOK2RPMTEHSX",
    "auditorId": 0,
    "token": "",
    "profile": {
     "name": "transparency",
     "minNotice": 60,
     "maxNotice": 7776000,
     "maxExtension": 2592000,
     "grace": 60,
     "sunset": "Forbidden",
     "publicTrail": true
    },
    "guardians": [
     {
      "index": 1,
      "address": "GAQMSGYOZ57DZDM4FMEQHWUKK6U2JOBAW4A5ITGIKU2BY7U266LEDYPM",
      "x25519": "a35941da6952cb45019d4cd9743258b6af5ca97c6ea5fc2c5cb015a4a2713c2c",
      "suspended": false,
      "suspendedIn": null
     },
     {
      "index": 2,
      "address": "GDFQAEMYCY73DJ6VIBF5J62RFNTU23LDNZR6LFYGYR23JNHNZGB72QK6",
      "x25519": "04ab3709888f2004f039a1994847c5ef91ea902989b169affb2f014c93625b7b",
      "suspended": false,
      "suspendedIn": null
     },
     {
      "index": 3,
      "address": "GDR66KD2TVI2UTT7IE5Q3PZ7LP5A63D2GYYJYHUDKPPNVFAIKCXWNZZF",
      "x25519": "555bd438352894f759eec1a1c64748e79d9d5d5bb448ea9f3fa0f9b269887563",
      "suspended": false,
      "suspendedIn": null
     }
    ],
    "epoch": 1,
    "dkg": [
     {
      "epoch": 1,
      "phase": "Confirmed",
      "posted": [
       2,
       3,
       1
      ],
      "shared": [
       1,
       2,
       3
      ],
      "confirmed": [
       3,
       2,
       1
      ],
      "complaints": [],
      "disqualified": [],
      "updatedAt": 1797527634,
      "dealings": [
       {
        "dealer": 1,
        "a0": "30608dcc1ce4b25d8c877de7f8551400015d87bb0ba5f691445252c962ba5f852c0cdd4ad5a1d35b03cbf21cc2e3d6c8ce723777dcfd275d9078678b8cf9aeb1",
        "a1": "217433a78e580b512500853766a066b05172506075069c7d32a3002bf6c3ad90044b65dd20a9374cc67570d6d5f8e694486dd608381289d0f55ca05404645d71",
        "pok": "fef4de2fe1297d0701199a55a1d953262738a226470a21f98e44db23ed5ce554e13455e40751ecbf5fcddf18920d069e",
        "shares": 2
       },
       {
        "dealer": 2,
        "a0": "300b1a798110c84d479ee4886a9d06125c0ee1bc7b60f29a6c3836829ebd19c9150e0abb7cb8a35bf040e869b1217f8898fd3e67448c01b1a03bc59a5dd1a414",
        "a1": "069623cd06b1bb9339a429b0ad6ded68e9ef7072504922b6dde2c7b6eda2cb370dd06f014073f23742f89b5188feb7dead91380263139466fbcb3b181219c34e",
        "pok": "f4fda632866a879bf507bae862bfc295016c399a9930784cfb528a8567e5c771e66b28b548474fcd5ed89234b964f0c8",
        "shares": 2
       },
       {
        "dealer": 3,
        "a0": "1c7d4cb57e29007952309483ac0d28b8933f79e647ace0298660f0d68b1b9490057c106e2ee14c1ab55b2f82b6b16b224f1ebea5c5e3dd163bf53b8155ba1647",
        "a1": "19c56a99ec529cd978bb8fcd32bb1a211d91993b55434150317fa65fd9edfd092d3d76501e5d2a25ae9727c159499488dccbd57bf1da4a8d11b8600b71927f3b",
        "pok": "fbf7dcc3f723f6f44530c7a6043842822eefd9728b7c206f8dcc39c1b6473d2d47f4676b0cfd205cf4dc65f66e9795b4",
        "shares": 2
       }
      ]
     }
    ],
    "groupKey": {
     "epoch": 1,
     "key": "01c356e9d40a790070801a7ad2fa4e40e45a4392f908e69f540801649fd38c8a06c6d91c0c458e910de405862bc8865a45da78abe82c35b37b4e860c68efc9dc",
     "verification": [
      "093dbd5d2752e100d701c14cd6aef55676d46198589684b3d92cc93de840ff3f2efecb4631e28bfa047597696745e1a2dd6158d519493f215f2161f6116681ed",
      "17d105bffc395a9648b4ffe94f757032e81c4ac80c69be0dfdfb666bb360253619e029c5719cc6f69f0c6ee387e9a71b985290971d4a1bc7073bf04b4e3e3e0e",
      "1b4e216f8968b3b09dcabdeb7bfe1ebe654cd1b7d9c95966cd2dc1b4614fbd111096ce7aa74a4c52c52c64064d4e6777358859a4899cf8490fbf7e8853e5e72b"
     ],
     "inRegistry": true,
     "rotated": false
    },
    "registryKey": "01c356e9d40a790070801a7ad2fa4e40e45a4392f908e69f540801649fd38c8a06c6d91c0c458e910de405862bc8865a45da78abe82c35b37b4e860c68efc9dc",
    "authorities": [
     {
      "address": "GAEK3T7V5WGKAOT2IBH3WGNVE7YRUWY64MBI7DHQFVRYD65IUDBUCQNE",
      "key": "2e0efe17cfb486f9a75984136df639fc3e668f6b5b1096c467a5e0a86316f8a517e9cd6e03b4876acd8f0b9b667520f306524eefc6514cc9e52d963ae8ec953f",
      "x25519": "179b60c570e38a1813c2e427922f5cf75e706e739f85464f1589aeb218bfb55f",
      "labelHash": "618e6e31791b8ff5e7a1645aacdd257d041f57c9e6baa7ee7f02a1d8bd4a4a3c",
      "state": "Active",
      "approvals": [
       1,
       2
      ],
      "label": "Example Court, testnet fiction"
     }
    ],
    "warrants": [
     {
      "id": 1,
      "warrant": {
       "authority": "GAEK3T7V5WGKAOT2IBH3WGNVE7YRUWY64MBI7DHQFVRYD65IUDBUCQNE",
       "epoch": 1,
       "scopeHash": "571fbab718334dba3b241be802b5bfebae67fd79cb8594d6de298c132b7a89c3",
       "legalBasisHash": "744c6376377e7f00d588ab76662aa902fbd22f0c8ec712c83a72cd36f409cf53",
       "openedAt": 1797527729,
       "expiresAt": 1797528289,
       "originalNoticeAt": 1797528319,
       "noticeAt": 1797528439,
       "sunsetAt": null,
       "approvals": [
        1,
        2
       ],
       "rejections": [],
       "decision": "Approved",
       "delivered": [
        1,
        2
       ],
       "published": [
        1,
        2
       ],
       "revealedAt": 1797528454,
       "lateFlaggedAt": null
      },
      "status": {
       "id": 1,
       "state": "Published",
       "decision": "Approved",
       "noticeAt": 1797528439,
       "lateAfter": 1797528499,
       "sunsetAt": null,
       "approvals": [
        1,
        2
       ],
       "rejections": [],
       "delivered": [
        1,
        2
       ],
       "published": [
        1,
        2
       ],
       "unpublished": [],
       "extensions": 1,
       "violations": 0
      },
      "deliveries": [
       {
        "guardian": 1,
        "bundleHash": "08d2cf118358606836264def988ff5aec5a9667632df0ed430a77c434068b7d1",
        "envelope": "",
        "deliveredAt": 1797527804
       },
       {
        "guardian": 2,
        "bundleHash": "6d070c31b25e243ea8ea0c32926f7b8069540293cef6bf5ca0bfd44313a13208",
        "envelope": "",
        "deliveredAt": 1797527809
       }
      ],
      "scope": {
       "items": [
        {
         "event": {
          "txHash": "14cb2e33d1ba1be6926dfbccac35ab9fe6350a9b79f679505ddfddcfa97b11b6",
          "eventIndex": 0
         },
         "rE": "0a6932371bfd09d19c490e82eb15cde80f22f7cf1b1f806afc2a5e044c08eb731af797413d2a717e3ad5ee07dd6b066e2b809ff43ee4d09572e17d14a622b867"
        }
       ],
       "salt": "c3a0fa3dcc3f7a9896ea854f99abad0d22f07d9d46b5266423d07cac03142a07",
       "revealedAt": 1797528454
      },
      "published": [
       {
        "guardian": 1,
        "items": [
         {
          "event": {
           "txHash": "14cb2e33d1ba1be6926dfbccac35ab9fe6350a9b79f679505ddfddcfa97b11b6",
           "eventIndex": 0
          },
          "rE": "0a6932371bfd09d19c490e82eb15cde80f22f7cf1b1f806afc2a5e044c08eb731af797413d2a717e3ad5ee07dd6b066e2b809ff43ee4d09572e17d14a622b867",
          "u": "1a7c21cf2bc0c36e27123fd7cbe3846cf357e92e7550a0ca54df23db3ab5e02d0e94e40ea931d4b1c33781fc8369c31e60b8d3829b238ed7618f19990a3193be",
          "v": "04330fd0ae53235e928bd2ba137f437f25b9545e6109a95c9f571ad34ce65a5011da9a51510f6aaad8288bc4ef13a42c8623ba5ce7a7a9cdc431811c0581e5a0",
          "proof": "1c7cc277d45c62b9902bc305d3d4ada82be9f2f2c538d162a44f1e51395eb5eedbcb420cc1a8c0b719dfc745f2b58954232e4317f3b1ef4b2ddfe290a835c3b4fbd1c724a2d999e82ec2fc11244d6a85"
         }
        ]
       },
       {
        "guardian": 2,
        "items": [
         {
          "event": {
           "txHash": "14cb2e33d1ba1be6926dfbccac35ab9fe6350a9b79f679505ddfddcfa97b11b6",
           "eventIndex": 0
          },
          "rE": "0a6932371bfd09d19c490e82eb15cde80f22f7cf1b1f806afc2a5e044c08eb731af797413d2a717e3ad5ee07dd6b066e2b809ff43ee4d09572e17d14a622b867",
          "u": "063a7a05a1ceaceec8894a386e8a82721c15ccbe503ef7aa0d134d4cbf47183f2425b9180edb85132650674d46544ec8e965f727ce3d24e5fc6e03720c9379c9",
          "v": "1a314f6799ca8cb9f9528b8e4b6b0860cd2e858d4cefd76b9225e82a673377b92985bf66e191b084a71dec68322247b84521c4d3ae2857178963ab1e197439df",
          "proof": "c72bfa56d12b3985a742f0a47fb6ffea27e8a298572acfb93dfdac192cb93e3e2c6a0e13ca3dd2decdfcfd2fad13970b0c2b013aadf36717983e4f42c2b282382d5f58684e9369ce7592e764fe36114c"
         }
        ]
       }
      ],
      "violations": [],
      "extensions": [
       {
        "orderHash": "a3ff1ecf9460a51b35a022797ae2273d8ec9f7866ad8bde75b2671936019569e",
        "previousNoticeAt": 1797528319,
        "newNoticeAt": 1797528439,
        "approvers": [
         1,
         2
        ],
        "recordedAt": 1797527864,
        "orderText": "Example Court, testnet fiction: order 2026-12-17/tipoff-1, extension of the notice date",
        "orderSalt": "cfac2d392e190fc050a0f7d4da39bb4f928e9929a5bae89ccf941da35b9deaca",
        "orderSealedFor": [
         1,
         2,
         3
        ]
       }
      ],
      "legalText": "Example Court, testnet fiction: order 2026-12-17/tipoff-1",
      "legalSalt": "5e8ed74183db94fcbc22f34928366e8d7af52ac61f33d75c8b59021f2525a50e",
      "legalSealedFor": [
       1,
       2,
       3
      ]
     },
     {
      "id": 2,
      "warrant": {
       "authority": "GAEK3T7V5WGKAOT2IBH3WGNVE7YRUWY64MBI7DHQFVRYD65IUDBUCQNE",
       "epoch": 1,
       "scopeHash": "4d4a2e866609c8977b8fc1f6a7761f8b3e5c9423cea77640ffefaf392e5edea8",
       "legalBasisHash": "cf1e95017120f240480ee03147338ff4a771bacc2b713171e78618fc9deb8e5f",
       "openedAt": 1797527734,
       "expiresAt": 1797528359,
       "originalNoticeAt": 1797528389,
       "noticeAt": 1797528389,
       "sunsetAt": null,
       "approvals": [],
       "rejections": [
        2,
        3
       ],
       "decision": "Rejected",
       "delivered": [],
       "published": [],
       "revealedAt": null,
       "lateFlaggedAt": null
      },
      "status": {
       "id": 2,
       "state": "Rejected",
       "decision": "Rejected",
       "noticeAt": 1797528389,
       "lateAfter": 1797528449,
       "sunsetAt": null,
       "approvals": [],
       "rejections": [
        2,
        3
       ],
       "delivered": [],
       "published": [],
       "unpublished": [],
       "extensions": 0,
       "violations": 0
      },
      "deliveries": [],
      "scope": null,
      "published": [],
      "violations": [],
      "extensions": [],
      "legalText": "Example Court, testnet fiction: order 2026-12-17/tipoff-2",
      "legalSalt": "7ccf1e61810cf91ef003a325d04a4002245e5db14a9b8cef3c268fb99aecbd0d",
      "legalSealedFor": [
       1,
       2,
       3
      ]
     },
     {
      "id": 3,
      "warrant": {
       "authority": "GAEK3T7V5WGKAOT2IBH3WGNVE7YRUWY64MBI7DHQFVRYD65IUDBUCQNE",
       "epoch": 1,
       "scopeHash": "a44d8d5b5879ef1074bdd1b24c333079525cf9e1f48c1ca74625fabebbf492ec",
       "legalBasisHash": "134c3f9bc3bd3787ada63dcda1095d8ea62be09f86205739b2139c27c34f26f3",
       "openedAt": 1797528529,
       "expiresAt": 1800034119,
       "originalNoticeAt": 1800120519,
       "noticeAt": 1800120519,
       "sunsetAt": null,
       "approvals": [],
       "rejections": [],
       "decision": "Pending",
       "delivered": [],
       "published": [],
       "revealedAt": null,
       "lateFlaggedAt": null
      },
      "status": {
       "id": 3,
       "state": "Open",
       "decision": "Pending",
       "noticeAt": 1800120519,
       "lateAfter": 1800120579,
       "sunsetAt": null,
       "approvals": [],
       "rejections": [],
       "delivered": [],
       "published": [],
       "unpublished": [],
       "extensions": 0,
       "violations": 0
      },
      "deliveries": [],
      "scope": null,
      "published": [],
      "violations": [],
      "extensions": [],
      "legalSealedFor": [
       1,
       2,
       3
      ]
     }
    ],
    "transfers": [
     {
      "event": {
       "txHash": "14cb2e33d1ba1be6926dfbccac35ab9fe6350a9b79f679505ddfddcfa97b11b6",
       "eventIndex": 0
      },
      "ledger": 6300811,
      "transfer": {
       "ledger": 6300811,
       "txHash": "14cb2e33d1ba1be6926dfbccac35ab9fe6350a9b79f679505ddfddcfa97b11b6",
       "from": "GD7OQHWC2U4WMALECCELT2LQCE7RATRALAEAIZG2TKA2VWX4XQHANMBV",
       "to": "GBNWQAV53Z67ZZYGITO4T7X6HZ7CZT6E6HC2D2LOOF2BD3H6CMOYDG4I",
       "rE": "0a6932371bfd09d19c490e82eb15cde80f22f7cf1b1f806afc2a5e044c08eb731af797413d2a717e3ad5ee07dd6b066e2b809ff43ee4d09572e17d14a622b867",
       "vTilde": "155a52cfb6d0a253d3d6f8c4b1a2fb2cfb8059cb093c115f299bb8b849f78049",
       "sigma": "16fcd90ab956a22f5853225118f2a61efd900ef319735c33cb03f1697817b249",
       "bTilde": "2b26c43123a060dbc7bdebb0771ff5ebc9e3f24d7737ab3739f76117ba0cd246",
       "vAudR": "1792f166de5ed7338f92dece62d894828323f28edb2c9e3e0836440725b7a0cd",
       "rAudR": "074958f01b3ee4edd675e908193758c47d3916cd3fc53c4019a7911604506870",
       "vAudS": "0aa52eae7526a594f0062ad8fbf6cd717342731e28cd8c6a06cc488bd5406836",
       "bAudS": "0a0d700f4243d25633385d315b4c7d53c556c8b7689555a32f64ed6fb310d9b0",
       "rAudS": "0ee171618f9f3460c886ef56b4fb0ba1f5eca39adf27dd4742f5490b796309d4"
      },
      "cTransfer": "260b71b7f0e0043292c493011b51fcd88612d99290a83d2fa739be7bd8a8d87d03ca46abea38c69f76eecd01944599c7e5ec38af27d61ad6a5e85997fd93199f",
      "cSpendNew": "259cacf321b03b2263a9d3f5c1ee77be5556822bb028abf1baf38dd3e196dd810352d2bf90a3fc891e9337f36a8f402bd9610cf8011c4778857230a25c43526c",
      "label": "the sealed-orders cycle transfer (5.5 XLM)"
     }
    ],
    "events": [
     {
      "name": "dkg_round1",
      "txHash": "3528cd8935fda6fd697b695ba9eb22ecdb7003515642f1f83f62dfc574ca365c",
      "ledger": 6300787,
      "closedAt": "2026-12-17T17:13:09Z",
      "topics": [
       1,
       2
      ],
      "data": {
       "a0": "300b1a798110c84d479ee4886a9d06125c0ee1bc7b60f29a6c3836829ebd19c9150e0abb7cb8a35bf040e869b1217f8898fd3e67448c01b1a03bc59a5dd1a414",
       "a1": "069623cd06b1bb9339a429b0ad6ded68e9ef7072504922b6dde2c7b6eda2cb370dd06f014073f23742f89b5188feb7dead91380263139466fbcb3b181219c34e",
       "pok": "f4fda632866a879bf507bae862bfc295016c399a9930784cfb528a8567e5c771e66b28b548474fcd5ed89234b964f0c8"
      }
     },
     {
      "name": "dkg_round1",
      "txHash": "cf1172b8b42ec4f68644cfc917ae9b3497b2c99a93740b06e0209c8bc73067b0",
      "ledger": 6300788,
      "closedAt": "2026-12-17T17:13:14Z",
      "topics": [
       1,
       3
      ],
      "data": {
       "a0": "1c7d4cb57e29007952309483ac0d28b8933f79e647ace0298660f0d68b1b9490057c106e2ee14c1ab55b2f82b6b16b224f1ebea5c5e3dd163bf53b8155ba1647",
       "a1": "19c56a99ec529cd978bb8fcd32bb1a211d91993b55434150317fa65fd9edfd092d3d76501e5d2a25ae9727c159499488dccbd57bf1da4a8d11b8600b71927f3b",
       "pok": "fbf7dcc3f723f6f44530c7a6043842822eefd9728b7c206f8dcc39c1b6473d2d47f4676b0cfd205cf4dc65f66e9795b4"
      }
     },
     {
      "name": "dkg_round1",
      "txHash": "afc938ca5b1c3e99b5b71502dc375f4044b5a6db051ea981287b55aa9fa19f1f",
      "ledger": 6300790,
      "closedAt": "2026-12-17T17:13:24Z",
      "topics": [
       1,
       1
      ],
      "data": {
       "a0": "30608dcc1ce4b25d8c877de7f8551400015d87bb0ba5f691445252c962ba5f852c0cdd4ad5a1d35b03cbf21cc2e3d6c8ce723777dcfd275d9078678b8cf9aeb1",
       "a1": "217433a78e580b512500853766a066b05172506075069c7d32a3002bf6c3ad90044b65dd20a9374cc67570d6d5f8e694486dd608381289d0f55ca05404645d71",
       "pok": "fef4de2fe1297d0701199a55a1d953262738a226470a21f98e44db23ed5ce554e13455e40751ecbf5fcddf18920d069e"
      }
     },
     {
      "name": "dkg_round2",
      "txHash": "c0180751e793df64fb35a7f9bb2349f40509ca99394837677926b6b7fccfca6b",
      "ledger": 6300791,
      "closedAt": "2026-12-17T17:13:29Z",
      "topics": [
       1,
       1
      ],
      "data": {
       "shares": [
        {
         "ciphertext": "83b58bd390e0a91b986016a5f3fda1f8671761343ab93eed3ba1d336d9def8461337a7f54bb3c5e714d6648542cf63c4fa8db49cedfbd816d987ec31bbe761dc0c9d3066d9408628315ecf11534b62c7764d369f976e06908ab442c2",
         "to": 2
        },
        {
         "ciphertext": "8dbe25a69ec0b7707d87773247bbaa1ec490e57191e487c6e04f15dfee0f2c3fd53448e31616b5a4cdb11bd8084106ed0a2ccf9d23bdc58e635afd31ea1e29639aa648c91619be8730a62472f1a689e56ccb806d599917a04c823590",
         "to": 3
        }
       ]
      }
     },
     {
      "name": "dkg_round2",
      "txHash": "ed898a06c75024c139628e5d4e09dac9810246889080b4d0f8d400a02c5234dd",
      "ledger": 6300792,
      "closedAt": "2026-12-17T17:13:34Z",
      "topics": [
       1,
       2
      ],
      "data": {
       "shares": [
        {
         "ciphertext": "69ede6d1ea7bcc2544de5184ef09d804bc9b9cf28a803826f642d20836055f6d55bfed93924934aad532302c287b86575d47f898c1fd1d0f73f62b283fa7f25c1e5ecf8c2ca480ff313b963d011402fcaab833f23512b717584f6262",
         "to": 1
        },
        {
         "ciphertext": "c08345093f754b2e3ea649d018e0e2ac8d908fddcbe9d8921f3d7c847d07572dcbb40adb8442c94dfad6c01543f9cb5aad8fb9686a3904339ee7b71f25a6b9ddae2714f53f8e4684d0f726932c0d27eb75fc70cecc597c2c58ad0341",
         "to": 3
        }
       ]
      }
     },
     {
      "name": "dkg_round2",
      "txHash": "a8c2f40e69e04735f1dcf7b03a06a6099965801022a0c2a5fe380c64066b7680",
      "ledger": 6300793,
      "closedAt": "2026-12-17T17:13:39Z",
      "topics": [
       1,
       3
      ],
      "data": {
       "shares": [
        {
         "ciphertext": "1c9c33401fc587292a1e0ce7dad10b51c51a1f96845da53ad1928b12aaa6c74ba5331a3b6e18500379447a10826d34047eb70d9019c0b9e758ab865625a186a7959ce76c0c4b529cdeb8eebc28969d648c6f47772bd8e51905639b53",
         "to": 1
        },
        {
         "ciphertext": "e00a5d69aca36fbcd37747e78cabe104f100e717de48cf54f99cebd7f4617949f877efdfbd45ea99971f4168ad00486a7465e4b50e460c93835be218cf82d10e10510379534498bab5120de87526331df6c1c4533f733a0c89d6882b",
         "to": 2
        }
       ]
      }
     },
     {
      "name": "dkg_confirmed",
      "txHash": "5529deb82984ebd06a5ed365a36e7ac6e9dfde7f78757e84dce91b693b434d1f",
      "ledger": 6300794,
      "closedAt": "2026-12-17T17:13:44Z",
      "topics": [
       1,
       3
      ],
      "data": {}
     },
     {
      "name": "dkg_confirmed",
      "txHash": "581ad73914335edc9effb8d4db568b15d8ceda1afbbba7c331e42173ab43ae67",
      "ledger": 6300795,
      "closedAt": "2026-12-17T17:13:49Z",
      "topics": [
       1,
       2
      ],
      "data": {}
     },
     {
      "name": "dkg_confirmed",
      "txHash": "7dbea435d8c9990858f5ac592f05986103ca4ddff45dde273fc59136041dd3c6",
      "ledger": 6300796,
      "closedAt": "2026-12-17T17:13:54Z",
      "topics": [
       1,
       1
      ],
      "data": {}
     },
     {
      "name": "pop_session",
      "txHash": "7dbea435d8c9990858f5ac592f05986103ca4ddff45dde273fc59136041dd3c6",
      "ledger": 6300796,
      "closedAt": "2026-12-17T17:13:54Z",
      "topics": [
       1
      ],
      "data": {
       "key": "01c356e9d40a790070801a7ad2fa4e40e45a4392f908e69f540801649fd38c8a06c6d91c0c458e910de405862bc8865a45da78abe82c35b37b4e860c68efc9dc",
       "session": 1
      }
     },
     {
      "name": "pop_commit",
      "txHash": "509b3e358c82d6a3cc7550ba0077a70538b65fef284ebfbfabb5c6c12fd3a105",
      "ledger": 6300797,
      "closedAt": "2026-12-17T17:13:59Z",
      "topics": [
       1
      ],
      "data": {
       "d": "27feb74036ede3f69ebccc6186a98efdc4d89a188d268e09f5d8e009010177e51644faad3b0dfd4b2a53ec8d62795884d7bf00669f3a2d901ae808ad39dc645a",
       "e": "0e452869abb38848a06ac11b00e61ad6c16dd390aa31599f24476109a7f2d9e905c77a72a4491e8205fa3fb52ac858125ab99a2edf98e38a4cc5ea3d62ab3f4d",
       "guardian": 1,
       "session": 1
      }
     },
     {
      "name": "pop_commit",
      "txHash": "f5bfeeefb84bc05368c5a6f3daec77ae77c3cc6fd27bcaf721117254df8c587b",
      "ledger": 6300798,
      "closedAt": "2026-12-17T17:14:04Z",
      "topics": [
       1
      ],
      "data": {
       "d": "0f2a1d9efdc8d594552ad2dfdec4ce568c702a292135517634c78c1532a9b5450958f726179ba3abc4f9ce3f2cadf8d71b638b376fc370ebde0caadf1d24b1a8",
       "e": "001efd00c052fc179507d2242ce504c7d32535bcb4ce4ee45ad5129c3109b951297a9845a719b41ae7f09b2c7a89f538af405459511079a04c214b4aa37a2880",
       "guardian": 2,
       "session": 1
      }
     },
     {
      "name": "pop_challenge",
      "txHash": "f5bfeeefb84bc05368c5a6f3daec77ae77c3cc6fd27bcaf721117254df8c587b",
      "ledger": 6300798,
      "closedAt": "2026-12-17T17:14:04Z",
      "topics": [
       1
      ],
      "data": {
       "c": "e22c63c27c485c371340f05f50ca059f41fcb76e6684ee9d08e8466fd54afc31",
       "r": "0a156bc7bb602fe1097a19d1e2b88bceed468bcc79c016f285857eefcfce6da0090f2ceb5b7c87900b659ff33326610ae3eac92fca77c8767b0c207f654616ed",
       "session": 1,
       "signers": [
        1,
        2
       ]
      }
     },
     {
      "name": "pop_response",
      "txHash": "2ff5bfde7c652413355698a290d2172998b0866f856e761ada4c4bde5c4cca55",
      "ledger": 6300799,
      "closedAt": "2026-12-17T17:14:09Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 2,
       "s": "00240c20a46001a85523d56164e89fcc297d3fd4f7a2da49e92f7060f65ebb48",
       "session": 1
      }
     },
     {
      "name": "pop_response",
      "txHash": "41ff57f96f622ca2a65dd27a649b10b7341482e0f71ae0332558f9e93624a6fc",
      "ledger": 6300801,
      "closedAt": "2026-12-17T17:14:19Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 1,
       "s": "008dff859097eb99b445882e0053336dc9f769f7fe4acda9472bb64962794891",
       "session": 1
      }
     },
     {
      "name": "pop_complete",
      "txHash": "41ff57f96f622ca2a65dd27a649b10b7341482e0f71ae0332558f9e93624a6fc",
      "ledger": 6300801,
      "closedAt": "2026-12-17T17:14:19Z",
      "topics": [
       1
      ],
      "data": {
       "c": "e22c63c27c485c371340f05f50ca059f41fcb76e6684ee9d08e8466fd54afc31",
       "s": "00b20ba634f7ed4209695d8f653bd339f374a9ccf5eda7f3305b26aa58d803d9",
       "session": 1
      }
     },
     {
      "name": "key_set",
      "txHash": "41ff57f96f622ca2a65dd27a649b10b7341482e0f71ae0332558f9e93624a6fc",
      "ledger": 6300801,
      "closedAt": "2026-12-17T17:14:19Z",
      "topics": [
       1
      ],
      "data": {
       "auditor_id": 0,
       "key": "01c356e9d40a790070801a7ad2fa4e40e45a4392f908e69f540801649fd38c8a06c6d91c0c458e910de405862bc8865a45da78abe82c35b37b4e860c68efc9dc",
       "rotated": false
      }
     },
     {
      "name": "authority_proposed",
      "txHash": "3831fb75f67b9faa248fbda933dc3b95ddcd0290d5383463cfac0e34ec39501e",
      "ledger": 6300813,
      "closedAt": "2026-12-17T17:15:19Z",
      "topics": [
       "GAEK3T7V5WGKAOT2IBH3WGNVE7YRUWY64MBI7DHQFVRYD65IUDBUCQNE"
      ],
      "data": {
       "key": "2e0efe17cfb486f9a75984136df639fc3e668f6b5b1096c467a5e0a86316f8a517e9cd6e03b4876acd8f0b9b667520f306524eefc6514cc9e52d963ae8ec953f",
       "label_hash": "618e6e31791b8ff5e7a1645aacdd257d041f57c9e6baa7ee7f02a1d8bd4a4a3c",
       "x25519": "179b60c570e38a1813c2e427922f5cf75e706e739f85464f1589aeb218bfb55f"
      }
     },
     {
      "name": "warrant_opened",
      "txHash": "f3e606beec1749a83152bdd174a9efa984b8bd9ee06bcd57bdc56f508b4ab401",
      "ledger": 6300815,
      "closedAt": "2026-12-17T17:15:29Z",
      "topics": [
       1
      ],
      "data": {
       "authority": "GAEK3T7V5WGKAOT2IBH3WGNVE7YRUWY64MBI7DHQFVRYD65IUDBUCQNE",
       "expires_at": 1797528289,
       "legal_basis_hash": "744c6376377e7f00d588ab76662aa902fbd22f0c8ec712c83a72cd36f409cf53",
       "notice_at": 1797528319,
       "scope_hash": "571fbab718334dba3b241be802b5bfebae67fd79cb8594d6de298c132b7a89c3"
      }
     },
     {
      "name": "warrant_opened",
      "txHash": "3ffe85d4bbe922f67a331872d0e48947f39dac49f13021f920fc135bdfc33bd7",
      "ledger": 6300816,
      "closedAt": "2026-12-17T17:15:34Z",
      "topics": [
       2
      ],
      "data": {
       "authority": "GAEK3T7V5WGKAOT2IBH3WGNVE7YRUWY64MBI7DHQFVRYD65IUDBUCQNE",
       "expires_at": 1797528359,
       "legal_basis_hash": "cf1e95017120f240480ee03147338ff4a771bacc2b713171e78618fc9deb8e5f",
       "notice_at": 1797528389,
       "scope_hash": "4d4a2e866609c8977b8fc1f6a7761f8b3e5c9423cea77640ffefaf392e5edea8"
      }
     },
     {
      "name": "authority_approval",
      "txHash": "ec48865b78fc7b40353fa5b6b00dd4ed29cb2a456f7f6b87aa5d7f79c551be57",
      "ledger": 6300824,
      "closedAt": "2026-12-17T17:16:14Z",
      "topics": [
       "GAEK3T7V5WGKAOT2IBH3WGNVE7YRUWY64MBI7DHQFVRYD65IUDBUCQNE"
      ],
      "data": {
       "guardian": 1
      }
     },
     {
      "name": "warrant_vote",
      "txHash": "563a3cdb8fea5fe9374086c462df4525c119063927ddf4c01a56659d3af5e27b",
      "ledger": 6300825,
      "closedAt": "2026-12-17T17:16:19Z",
      "topics": [
       1
      ],
      "data": {
       "approve": true,
       "guardian": 1
      }
     },
     {
      "name": "authority_approval",
      "txHash": "7201480327b9cda27504427ccd3bad5e237d4e0d026823fa1a93541a70e62f1d",
      "ledger": 6300828,
      "closedAt": "2026-12-17T17:16:34Z",
      "topics": [
       "GAEK3T7V5WGKAOT2IBH3WGNVE7YRUWY64MBI7DHQFVRYD65IUDBUCQNE"
      ],
      "data": {
       "guardian": 2
      }
     },
     {
      "name": "authority_active",
      "txHash": "7201480327b9cda27504427ccd3bad5e237d4e0d026823fa1a93541a70e62f1d",
      "ledger": 6300828,
      "closedAt": "2026-12-17T17:16:34Z",
      "topics": [
       "GAEK3T7V5WGKAOT2IBH3WGNVE7YRUWY64MBI7DHQFVRYD65IUDBUCQNE"
      ],
      "data": {
       "approvers": [
        1,
        2
       ]
      }
     },
     {
      "name": "warrant_vote",
      "txHash": "1bbe5a2e0e0f6dcd554f22137ab658fed1573abc7d482268a9460d90ffca97c6",
      "ledger": 6300829,
      "closedAt": "2026-12-17T17:16:39Z",
      "topics": [
       1
      ],
      "data": {
       "approve": true,
       "guardian": 2
      }
     },
     {
      "name": "warrant_approved",
      "txHash": "1bbe5a2e0e0f6dcd554f22137ab658fed1573abc7d482268a9460d90ffca97c6",
      "ledger": 6300829,
      "closedAt": "2026-12-17T17:16:39Z",
      "topics": [
       1
      ],
      "data": {
       "approvers": [
        1,
        2
       ]
      }
     },
     {
      "name": "delivery_committed",
      "txHash": "a0509295bfc310bede97440b9dff9b4cbf4fa2d7600a7fb8a8ea7bf068afc62b",
      "ledger": 6300830,
      "closedAt": "2026-12-17T17:16:44Z",
      "topics": [
       1
      ],
      "data": {
       "bundle_hash": "08d2cf118358606836264def988ff5aec5a9667632df0ed430a77c434068b7d1",
       "guardian": 1
      }
     },
     {
      "name": "delivery_committed",
      "txHash": "a369f886d136e153b14e0e0a4d3eac8a599f9c8c734eee84ff89c0ed0f6df67a",
      "ledger": 6300831,
      "closedAt": "2026-12-17T17:16:49Z",
      "topics": [
       1
      ],
      "data": {
       "bundle_hash": "6d070c31b25e243ea8ea0c32926f7b8069540293cef6bf5ca0bfd44313a13208",
       "guardian": 2
      }
     },
     {
      "name": "warrant_vote",
      "txHash": "daa3e24616c3a497c54d4d38311ac1e51d5c0113afda6285ad7aa2239d91fb23",
      "ledger": 6300832,
      "closedAt": "2026-12-17T17:16:54Z",
      "topics": [
       2
      ],
      "data": {
       "approve": false,
       "guardian": 2
      }
     },
     {
      "name": "warrant_vote",
      "txHash": "6d616388cb2c5040307c8a371d38c0f575d1eee45fa2122c590343af8cfd5811",
      "ledger": 6300835,
      "closedAt": "2026-12-17T17:17:09Z",
      "topics": [
       2
      ],
      "data": {
       "approve": false,
       "guardian": 3
      }
     },
     {
      "name": "warrant_rejected",
      "txHash": "6d616388cb2c5040307c8a371d38c0f575d1eee45fa2122c590343af8cfd5811",
      "ledger": 6300835,
      "closedAt": "2026-12-17T17:17:09Z",
      "topics": [
       2
      ],
      "data": {
       "rejecters": [
        2,
        3
       ]
      }
     },
     {
      "name": "extension_requested",
      "txHash": "a405a2fa510e16c6aca3f49c901fd03ff2a4030ef21eefab735d69ee7c16a64e",
      "ledger": 6300837,
      "closedAt": "2026-12-17T17:17:19Z",
      "topics": [
       1
      ],
      "data": {
       "new_notice_at": 1797528439,
       "order_hash": "a3ff1ecf9460a51b35a022797ae2273d8ec9f7866ad8bde75b2671936019569e"
      }
     },
     {
      "name": "extension_vote",
      "txHash": "45d54fc27a1aea58b855f9fa595cea31d8ff1d67fdebb62508de45488aa7c74d",
      "ledger": 6300839,
      "closedAt": "2026-12-17T17:17:29Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 1,
       "new_notice_at": 1797528439,
       "order_hash": "a3ff1ecf9460a51b35a022797ae2273d8ec9f7866ad8bde75b2671936019569e"
      }
     },
     {
      "name": "notice_extended",
      "txHash": "f1b098c7b4a5c5c42c82400dd6ffe9213ee9abc1a98982de36d212a193ccac7d",
      "ledger": 6300842,
      "closedAt": "2026-12-17T17:17:44Z",
      "topics": [
       1
      ],
      "data": {
       "approvers": [
        1,
        2
       ],
       "new_notice_at": 1797528439,
       "order_hash": "a3ff1ecf9460a51b35a022797ae2273d8ec9f7866ad8bde75b2671936019569e",
       "previous_notice_at": 1797528319
      }
     },
     {
      "name": "scope_revealed",
      "txHash": "c538bfb725ece9a34c0ae1b28f4a368199240d94a283c9e675a51a51f9833acc",
      "ledger": 6300960,
      "closedAt": "2026-12-17T17:27:34Z",
      "topics": [
       1
      ],
      "data": {
       "items": 1
      }
     },
     {
      "name": "delivery_published",
      "txHash": "aaa3c8592605513eac07f40a122cc01bff56165d73acb81cf78449ca3d493765",
      "ledger": 6300961,
      "closedAt": "2026-12-17T17:27:39Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 1,
       "items": 1,
       "violations": 0
      }
     },
     {
      "name": "delivery_published",
      "txHash": "1ae1bf01afd60b8c97347df2be63a8b7bcebd54a94e51ea927a3bef2eb3c05b8",
      "ledger": 6300962,
      "closedAt": "2026-12-17T17:27:44Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 2,
       "items": 1,
       "violations": 0
      }
     },
     {
      "name": "warrant_opened",
      "txHash": "2bd936dda6f235caa3ca855f973d472473a207918d1918b6986a0e8cc60154ca",
      "ledger": 6300975,
      "closedAt": "2026-12-17T17:28:49Z",
      "topics": [
       3
      ],
      "data": {
       "authority": "GAEK3T7V5WGKAOT2IBH3WGNVE7YRUWY64MBI7DHQFVRYD65IUDBUCQNE",
       "expires_at": 1800034119,
       "legal_basis_hash": "134c3f9bc3bd3787ada63dcda1095d8ea62be09f86205739b2139c27c34f26f3",
       "notice_at": 1800120519,
       "scope_hash": "a44d8d5b5879ef1074bdd1b24c333079525cf9e1f48c1ca74625fabebbf492ec"
      }
     }
    ],
    "txs": [],
    "labels": {
     "GAEK3T7V5WGKAOT2IBH3WGNVE7YRUWY64MBI7DHQFVRYD65IUDBUCQNE": "Example Court, testnet fiction"
    },
    "gaps": []
   },
   "gaps": []
  },
  "CBFDC27WDCVCTC62QDWIEKT4CNKBZ7YF6VGW2LWWLS3GPYPQVWJXVACW": {
   "contract": "CBFDC27WDCVCTC62QDWIEKT4CNKBZ7YF6VGW2LWWLS3GPYPQVWJXVACW",
   "readAt": {
    "ledger": 6301779,
    "ledgerTime": 1797532549,
    "iso": "2026-12-17T18:35:49.000Z"
   },
   "wasmSha256": "a165917f1c39594b6aa1a4d1b2fbd260b37e1bc09d4dbb7babd01101fde5306e",
   "liveUntilLedger": 6800661,
   "eventsFrom": 6163581,
   "format": "current",
   "mode": "Bound",
   "boundTo": "CBFDC27WDCVCTC62QDWIEKT4CNKBZ7YF6VGW2LWWLS3GPYPQVWJXVACW",
   "snapshot": {
    "version": 1,
    "network": "testnet",
    "takenAt": "2026-12-17T18:35:49.000Z",
    "ledger": 6301779,
    "ledgerTime": 1797532549,
    "contract": "CBFDC27WDCVCTC62QDWIEKT4CNKBZ7YF6VGW2LWWLS3GPYPQVWJXVACW",
    "wasmSha256": "a165917f1c39594b6aa1a4d1b2fbd260b37e1bc09d4dbb7babd01101fde5306e",
    "registry": "CBEYYBGEW3FBYXG6OJJXQ3WMTOBSNVUNDDJU3REJF3LNXIUEEHFXTM56",
    "auditorId": 0,
    "token": "",
    "profile": {
     "name": "transparency",
     "minNotice": 60,
     "maxNotice": 7776000,
     "maxExtension": 2592000,
     "grace": 60,
     "sunset": "Forbidden",
     "publicTrail": true
    },
    "guardians": [
     {
      "index": 1,
      "address": "GBNJ3GKHBEMSSRCW4OOMBPGCXY5MBYKE33NLDWYW7JAIICBSY7E2M6MR",
      "x25519": "7ae51503fac6a0336090cd5d88bebfe3e6bbf00b666c136957b9cd94c14af640",
      "suspended": false,
      "suspendedIn": null
     },
     {
      "index": 2,
      "address": "GAMGYPOQQ4OBPONY4JELO7YOBNATSFCWVAJ4PQED62EFH5NMK6RHYLKI",
      "x25519": "8bd0d4abaf83fd262fbe8f567d12eb7b317e4724b39c51ac3c4c4ceaf42d6e4e",
      "suspended": false,
      "suspendedIn": null
     },
     {
      "index": 3,
      "address": "GD7YNA7RKASPSQLTZCYA4QBJMEILXLHB3FMWJHWKLYFFTVDCAUZUUHVW",
      "x25519": "bfaffa74b9d4f07c6ee4a35a6e8ebcf6f046af872c845e82242cfa15a998ab47",
      "suspended": false,
      "suspendedIn": null
     }
    ],
    "epoch": 1,
    "dkg": [
     {
      "epoch": 1,
      "phase": "Confirmed",
      "posted": [
       3,
       2,
       1
      ],
      "shared": [
       3,
       1,
       2
      ],
      "confirmed": [
       2,
       3,
       1
      ],
      "complaints": [],
      "disqualified": [],
      "updatedAt": 1797435034,
      "dealings": [
       {
        "dealer": 1,
        "a0": "1e53c39cb1956f1f04b830dff7ee987cee6bc1321f7b8b6b8bf6673f35e6e9132b002594c852a967b86a096df762e289108750ba7c5a8d6dc3c789c304651c65",
        "a1": "23357b28de6a9ae9be286aed86fe41066487ead79c8f610dd3a6257c4c71db3c155b11fee9522fe5903e2ac172a73be17923a178bbc461218ac257b5d6aab25b",
        "pok": "22ef2fe508a79703d6935ac1d41ecd0719ec981de49d411adac4c9392a8282e06bc8593d8e3385778d93b2652c9ac9d4",
        "shares": 2
       },
       {
        "dealer": 2,
        "a0": "30605b246a1851391c87c65a33ec4095fa2588e86068169e4cd5f4b49b764c9d0ef5a0ba9eb0cb7012c189f0b0fafe7ad7cd6a7831d1091b306232e76556e0d1",
        "a1": "18e5ce89ad8a36c7d5deeec1cc42ac06f3dd1f26994f47e315789bfb6a20d5d11d11717c0709ed508b54ccdf6ce9eedb7024ca2cad5bd737ee8c313366460510",
        "pok": "442cf42f2c21012303ca56f67920f3462070cf9854bdc079c880bf228776983b3e818165a50862a5f5a2212d0ebc9a37",
        "shares": 2
       },
       {
        "dealer": 3,
        "a0": "0a48f4af7729c534095e1d98bc78e9b3e74656957cc58c8921f063434260427f2f86658fab016306a576d35ea183b847a930f8e6e01806ebf00b35a881c7578e",
        "a1": "0f291fb64e989b5f1b8e9eaf58b779757abad836a6e97946bbd7f9d5224fd2da217feb72bcb76c181253a0f71cd64debe4e65c3b86f64cafa52fcdeccbcabd98",
        "pok": "87775ceea1bce60ea56b9477dd7b0f9b11955caf386a8fbf0e57d61c370b45181455bb02d4542da6f07fc8c5d8042dbd",
        "shares": 2
       }
      ]
     }
    ],
    "groupKey": {
     "epoch": 1,
     "key": "0def177478bf39546a5c8d5461b5157d539b40bf6411cd2559dc2b5c56cf2dcc1d6cfdf593a474b8e4fbecd21f4c926635472265c612d4de0355eab6438f042f",
     "verification": [
      "01e951933b24b0ec33a2205efdc9e08867b891cda7800b8e20311d6d772e62530fea30e4a34c942ebd1e6e8029404e141805891bb38fac52c8fd1281afa0fcfd",
      "202248fbdf96bd8219d5e7d50aedaefdd979334f984b8929bc445368640b0b382f46f06ebe3b09a6000ff0514a12f849e9c1739a0a6271b6cd9c284ed24981e4",
      "0536a3654faa1fde1253502a66bb0d203911e3d140972ffd74faefd9ab612ae003413aecca9b43525f4cd3c967a12e4df8ae163b0f0380825f661bd5a148fc13"
     ],
     "inRegistry": true,
     "rotated": false
    },
    "registryKey": "0def177478bf39546a5c8d5461b5157d539b40bf6411cd2559dc2b5c56cf2dcc1d6cfdf593a474b8e4fbecd21f4c926635472265c612d4de0355eab6438f042f",
    "authorities": [],
    "warrants": [],
    "transfers": [],
    "events": [
     {
      "name": "dkg_round1",
      "txHash": "bcb90483b4cc1a0c36d40a8e613d74c9dfc227117fa51ffb53b1e6cecdec508c",
      "ledger": 6282264,
      "closedAt": "2026-12-16T15:29:34Z",
      "topics": [
       1,
       3
      ],
      "data": {
       "a0": "0a48f4af7729c534095e1d98bc78e9b3e74656957cc58c8921f063434260427f2f86658fab016306a576d35ea183b847a930f8e6e01806ebf00b35a881c7578e",
       "a1": "0f291fb64e989b5f1b8e9eaf58b779757abad836a6e97946bbd7f9d5224fd2da217feb72bcb76c181253a0f71cd64debe4e65c3b86f64cafa52fcdeccbcabd98",
       "pok": "87775ceea1bce60ea56b9477dd7b0f9b11955caf386a8fbf0e57d61c370b45181455bb02d4542da6f07fc8c5d8042dbd"
      }
     },
     {
      "name": "dkg_round1",
      "txHash": "130f2a93773a04eb065cbe470962d99662f4f5ab41f3943e83da3bbea8ac5fb2",
      "ledger": 6282266,
      "closedAt": "2026-12-16T15:29:44Z",
      "topics": [
       1,
       2
      ],
      "data": {
       "a0": "30605b246a1851391c87c65a33ec4095fa2588e86068169e4cd5f4b49b764c9d0ef5a0ba9eb0cb7012c189f0b0fafe7ad7cd6a7831d1091b306232e76556e0d1",
       "a1": "18e5ce89ad8a36c7d5deeec1cc42ac06f3dd1f26994f47e315789bfb6a20d5d11d11717c0709ed508b54ccdf6ce9eedb7024ca2cad5bd737ee8c313366460510",
       "pok": "442cf42f2c21012303ca56f67920f3462070cf9854bdc079c880bf228776983b3e818165a50862a5f5a2212d0ebc9a37"
      }
     },
     {
      "name": "dkg_round1",
      "txHash": "2f4a40db0f7045308b719d83d0e5c6fc20013db47669c853c26a4b5b131f94ef",
      "ledger": 6282268,
      "closedAt": "2026-12-16T15:29:54Z",
      "topics": [
       1,
       1
      ],
      "data": {
       "a0": "1e53c39cb1956f1f04b830dff7ee987cee6bc1321f7b8b6b8bf6673f35e6e9132b002594c852a967b86a096df762e289108750ba7c5a8d6dc3c789c304651c65",
       "a1": "23357b28de6a9ae9be286aed86fe41066487ead79c8f610dd3a6257c4c71db3c155b11fee9522fe5903e2ac172a73be17923a178bbc461218ac257b5d6aab25b",
       "pok": "22ef2fe508a79703d6935ac1d41ecd0719ec981de49d411adac4c9392a8282e06bc8593d8e3385778d93b2652c9ac9d4"
      }
     },
     {
      "name": "dkg_round2",
      "txHash": "ba727cd472d56d0db0d0e30ce87ad79db0338f226a8fb04566d1c98e6ba6ea7a",
      "ledger": 6282269,
      "closedAt": "2026-12-16T15:29:59Z",
      "topics": [
       1,
       3
      ],
      "data": {
       "shares": [
        {
         "ciphertext": "9dbfc289a39bae24c061e9a7d6c93def53cbf088152810a332a3a7b2d9064c3b148021261ae7fb259cc8061354a2a8c997a6a46604cb49dc26d9cf1ba4a75b82a4f861de8fc56e4548430496c6d73bc1eb254342b4c958d06845aadd",
         "to": 1
        },
        {
         "ciphertext": "c82f1faba791b736ba25490fcd3074d8a93fd56fe44d2c10d7fee2a398317b0554a9783c521c53000bb6dec2ce1cdc177760187420cff3cbff1565c91217b298bde4c91cdf7ef4811dd3eeed3b60fcdddde94abcfb182fff8664311e",
         "to": 2
        }
       ]
      }
     },
     {
      "name": "dkg_round2",
      "txHash": "412e1add0e479cd6662a07d10ccc1ae1c4c5a97a88c2fc0d255010c5972e1cde",
      "ledger": 6282270,
      "closedAt": "2026-12-16T15:30:04Z",
      "topics": [
       1,
       1
      ],
      "data": {
       "shares": [
        {
         "ciphertext": "7417e0acf7580dbb180f129604b57d1b2c83ae305622239f6fca1463835b8f0e127cdd01a0c08fba72c352f34f790a436d2415c7ec89889d034d8fe6e6f5d5322b8640374820ac27bd460dd5fd32f3aaa443ec03934d87f2e5573839",
         "to": 2
        },
        {
         "ciphertext": "3df8c834de3b43f5b36e4177190b9a01b887b9def3b6e518f03df53ab3038775af046644ab7c9a5bacd1643c4247f7cbcac410ff795418693c47e0ece03b6785871a3fd06a132e287e15eb19cfc93e44f0e5d7b0bcae8f3884de6040",
         "to": 3
        }
       ]
      }
     },
     {
      "name": "dkg_round2",
      "txHash": "cfb8977be0578c2ef83373bded28774e4ab46c25a380608008860624dc06f5c5",
      "ledger": 6282271,
      "closedAt": "2026-12-16T15:30:09Z",
      "topics": [
       1,
       2
      ],
      "data": {
       "shares": [
        {
         "ciphertext": "16459036f1de3db4f56f6e88b2c3a3034a2ae8a59cd51ab94c1c77c633172b26e6add29ca32648741fc507e7d334807da5046345801d8389b054e0373494464a7a86d2f002200faaea4c2a8f7acbbc7a850fb8aaf7bdf3630f7c0845",
         "to": 1
        },
        {
         "ciphertext": "cae686838937e2537ade7c85551f3e833feea6d7d388126215506ea04dfcdd7c4d78665c1076e203936d2b394c712903986da1a911fc9b7bcb839d73f5e287edb62c43f77e36a60e784e79ef9ba7af54d5864a1882d118fb2e2442f3",
         "to": 3
        }
       ]
      }
     },
     {
      "name": "dkg_confirmed",
      "txHash": "32e27188c3dfcb1daefeb0025e64f6c0130c84b697c034f3d7644ac76e99f48f",
      "ledger": 6282272,
      "closedAt": "2026-12-16T15:30:14Z",
      "topics": [
       1,
       2
      ],
      "data": {}
     },
     {
      "name": "dkg_confirmed",
      "txHash": "54c1e58f6d769f77511aeabdafd45f48d46bebc7f599a9b6e1f26fbbfab7c2e1",
      "ledger": 6282274,
      "closedAt": "2026-12-16T15:30:24Z",
      "topics": [
       1,
       3
      ],
      "data": {}
     },
     {
      "name": "dkg_confirmed",
      "txHash": "2d7e9e94a4bc5b8e8e55351173d42662d86e3792a267de28fb1b7ef60e1b0705",
      "ledger": 6282276,
      "closedAt": "2026-12-16T15:30:34Z",
      "topics": [
       1,
       1
      ],
      "data": {}
     },
     {
      "name": "pop_session",
      "txHash": "2d7e9e94a4bc5b8e8e55351173d42662d86e3792a267de28fb1b7ef60e1b0705",
      "ledger": 6282276,
      "closedAt": "2026-12-16T15:30:34Z",
      "topics": [
       1
      ],
      "data": {
       "key": "0def177478bf39546a5c8d5461b5157d539b40bf6411cd2559dc2b5c56cf2dcc1d6cfdf593a474b8e4fbecd21f4c926635472265c612d4de0355eab6438f042f",
       "session": 1
      }
     },
     {
      "name": "pop_commit",
      "txHash": "091ab38a1dd87f1b2d99f3bd2a917eaa7a385b17d24da7b5cf2340267652dd1d",
      "ledger": 6282277,
      "closedAt": "2026-12-16T15:30:39Z",
      "topics": [
       1
      ],
      "data": {
       "d": "19b0019ad407dce27d9e62b318d3bdc3b4bfc95ed003c588b93878c601dfc629013c9cfc7e5e2010292075e40524ff9956157479108d3a3834ba5a782a0c4935",
       "e": "257d3b915841efe43cfe42736e6ee8a3df016a168cdb0f0b113449442f012b201e34acbe2c36d2a6cc56fb37990673971ee97e9431cc80f2c6190abad86a3ae4",
       "guardian": 1,
       "session": 1
      }
     },
     {
      "name": "pop_commit",
      "txHash": "933e834124ec2c3b73cc5f1b8055411bc7552350ee44c79f5b26aea8cd03a039",
      "ledger": 6282278,
      "closedAt": "2026-12-16T15:30:44Z",
      "topics": [
       1
      ],
      "data": {
       "d": "1eb1c9cc9b7cb9c5aa890b624ac9ac27d424d3206603f2b6b9fbb544fb8920620c29343113105637a12a173a40e42bcb3091c42f13e72cc3b5c73271711207e9",
       "e": "2f8c17cf672b8651ea2d39238b0ee20f4cca6f9ff399feb269ad0e9529653ca82f3ebaaa313af17816b64dc585d37b98b9c16dc82eaf5905dfa478248c845437",
       "guardian": 3,
       "session": 1
      }
     },
     {
      "name": "pop_challenge",
      "txHash": "933e834124ec2c3b73cc5f1b8055411bc7552350ee44c79f5b26aea8cd03a039",
      "ledger": 6282278,
      "closedAt": "2026-12-16T15:30:44Z",
      "topics": [
       1
      ],
      "data": {
       "c": "02451ff4b437ccd1550a25eef373903218d5c73004c59bbd984d995e9a093b66",
       "r": "0bcfbcc39372231cba0232583460796eb3a032c048410a6c216d20d062066d532a66ae4e993e7de1fbbdb52af485496945c3e1a95ccb04e03454469028089ca7",
       "session": 1,
       "signers": [
        1,
        3
       ]
      }
     },
     {
      "name": "pop_response",
      "txHash": "df20999a4142875b17a69a744836b8eb8237d24b9085650d703921990b8cd41f",
      "ledger": 6282279,
      "closedAt": "2026-12-16T15:30:49Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 3,
       "s": "16969cb69ea5cc09d4cf9f7b3e71cb7173ba9f1c5a9440982ed9d7bf7f83def0",
       "session": 1
      }
     },
     {
      "name": "pop_response",
      "txHash": "b56bc37b68a5d77704773c96db07a7744b58f2847eefed8804c379488241808e",
      "ledger": 6282281,
      "closedAt": "2026-12-16T15:30:59Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 1,
       "s": "05857c8537a57329d8e51006cb651492ba669b4b6a019c4d04782421ebeb5663",
       "session": 1
      }
     },
     {
      "name": "pop_complete",
      "txHash": "b56bc37b68a5d77704773c96db07a7744b58f2847eefed8804c379488241808e",
      "ledger": 6282281,
      "closedAt": "2026-12-16T15:30:59Z",
      "topics": [
       1
      ],
      "data": {
       "c": "02451ff4b437ccd1550a25eef373903218d5c73004c59bbd984d995e9a093b66",
       "s": "1c1c193bd64b3f33adb4af8209d6e0042e213a67c495dce53351fbe16b6f3553",
       "session": 1
      }
     },
     {
      "name": "key_set",
      "txHash": "b56bc37b68a5d77704773c96db07a7744b58f2847eefed8804c379488241808e",
      "ledger": 6282281,
      "closedAt": "2026-12-16T15:30:59Z",
      "topics": [
       1
      ],
      "data": {
       "auditor_id": 0,
       "key": "0def177478bf39546a5c8d5461b5157d539b40bf6411cd2559dc2b5c56cf2dcc1d6cfdf593a474b8e4fbecd21f4c926635472265c612d4de0355eab6438f042f",
       "rotated": false
      }
     }
    ],
    "txs": [],
    "gaps": []
   },
   "gaps": []
  },
  "CAUKTL2VEDPLQUAEFMOFKVTV54PRS2MGT2ZGYSODKMS53EVHFE5NUZ3I": {
   "contract": "CAUKTL2VEDPLQUAEFMOFKVTV54PRS2MGT2ZGYSODKMS53EVHFE5NUZ3I",
   "readAt": {
    "ledger": 6301779,
    "ledgerTime": 1797532549,
    "iso": "2026-12-17T18:35:49.000Z"
   },
   "wasmSha256": "a165917f1c39594b6aa1a4d1b2fbd260b37e1bc09d4dbb7babd01101fde5306e",
   "liveUntilLedger": 6800730,
   "eventsFrom": 6163581,
   "format": "current",
   "mode": "Bound",
   "boundTo": "CAUKTL2VEDPLQUAEFMOFKVTV54PRS2MGT2ZGYSODKMS53EVHFE5NUZ3I",
   "snapshot": {
    "version": 1,
    "network": "testnet",
    "takenAt": "2026-12-17T18:35:49.000Z",
    "ledger": 6301779,
    "ledgerTime": 1797532549,
    "contract": "CAUKTL2VEDPLQUAEFMOFKVTV54PRS2MGT2ZGYSODKMS53EVHFE5NUZ3I",
    "wasmSha256": "a165917f1c39594b6aa1a4d1b2fbd260b37e1bc09d4dbb7babd01101fde5306e",
    "registry": "CBPRDZUPSNQBTU2BOPNGENQPF4HBTZFFQL5YNAHF3WGDRMYRFTBDPWXE",
    "auditorId": 0,
    "token": "",
    "profile": {
     "name": "transparency",
     "minNotice": 60,
     "maxNotice": 7776000,
     "maxExtension": 2592000,
     "grace": 60,
     "sunset": "Forbidden",
     "publicTrail": true
    },
    "guardians": [
     {
      "index": 1,
      "address": "GCSYIGMKE4MLCIFG3WEMJCNBEXIYZAR2FHFS6AT77PRIKQG3RHBZPMW6",
      "x25519": "3ceb0e597b0f423d70ba1fce982284cab6ee4ad833d16a1118f983c4428aa562",
      "suspended": false,
      "suspendedIn": null
     },
     {
      "index": 2,
      "address": "GBGKAVYJXHVRVRUOINMMZ3XUTYZTNJ3TUV37CII7ZGZAH2JHJNGQZLNS",
      "x25519": "66d3d68eb77fb757007c2cc98b12c0803be0e310f29c7dd17ffc9bfd7458e82b",
      "suspended": false,
      "suspendedIn": null
     },
     {
      "index": 3,
      "address": "GA3FYBLYYUUQCDFNGIBM5VJ2QBERVC5CCJPDK3QDH5CJYSG5M4XSSTAN",
      "x25519": "0d459a5706f0b3574caa5c764cacd08c888514773cfa58e06afbe9cc03824542",
      "suspended": false,
      "suspendedIn": null
     }
    ],
    "epoch": 1,
    "dkg": [
     {
      "epoch": 1,
      "phase": "Confirmed",
      "posted": [
       1,
       2,
       3
      ],
      "shared": [
       1,
       2,
       3
      ],
      "confirmed": [
       1,
       2,
       3
      ],
      "complaints": [],
      "disqualified": [],
      "updatedAt": 1797435354,
      "dealings": [
       {
        "dealer": 1,
        "a0": "09e2a4e84d18f0af5c08c6ba2ae8006e44d61aa9e31021fe43a5916bcbb1fcd91868c853d3bc435cea2e05bcafd71c0e43000505ce3affa4829ca5b3e221ee48",
        "a1": "2d151c7c6d58fc110ed83bb7ed90f578cdbf3b8170abc2ef0e451873c840fc7f2cfdbd662a3d46b925d4c2a0d61ecceabf2441d187edd19ec9683637bb092bb6",
        "pok": "d6c003bbf96468a219c655b5ff9160760c15de11c758ba73d16805682ae73c890cf3c62fb1fbdda06b6beac00339280a",
        "shares": 2
       },
       {
        "dealer": 2,
        "a0": "29993d19160c5e629adbd9d06b18c96a15b0f0aee64982252618127295f3bbb11c8e3fab9bcc13733ad6da24024fbe1748134a365a3a17a82e031e83ee3f2f26",
        "a1": "1330235cf1ea83516b4b53cb01143130c1854a78b0d2af72c4e203c7cbf5fd670dd6f24ebc8150ffee264302442346b8a8c165b6167b6c4a19a15d0f13731e90",
        "pok": "9eef85f7bbe6c0de421e37c503366357295ad5b2cb82e159dbdf36b228ffb28fb80ec8aa02a8d557d890dd002852c543",
        "shares": 2
       },
       {
        "dealer": 3,
        "a0": "2d396dffdeda637fd4fd812ca1b20e483a1c359a40404c85e64468ad56cbb90812bb679dd532cb217881e54753a66eba08eddbf3d9d9f55072d22c7d4ada8da1",
        "a1": "23512da1ac63c0cd606b0360676ae2bb09a2eee9157117a207d625d516bfd25f19a823199872de7bccb447923b8790c7303f8ae1f73a45215c0f66746db8f6f0",
        "pok": "873ef7e3d6152021a57afcad7dc50a5327fac17d3e66d73d0f87537ea855e42d157f782710ce0f6f990f99416d6de5ad",
        "shares": 2
       }
      ]
     }
    ],
    "groupKey": {
     "epoch": 1,
     "key": "2996307cbda72138d1d13d08fa5ef96689ab86a07f40a27ef490854c0eb36f8d2bd340ff31f9601d30f23a87481843092cb52901a1cf24db459ea3a8ddeab6fb",
     "verification": [
      "24f3ac60bad1788f5ff95d4897dac030516104d51eecbe9540b2372f4ef0d53113c2f59dfad257c6f196b124ce14dfa755d09a7fa8362978c402cbb20e95b3d8",
      "2bb8d5b259b9913e9ef44bb8cf4928379ab1d083382c2ad04e061a770cff13ef01bcd2fbd6fbf9fc90c5b31953e9a3d04a573645317975328f7f4952840b0e8b",
      "2a7b5cf45e629b2a89bdd49846c57cb8f7bbc6de7802d603b55a3b1dc20b4f8309b9cf8d81adc7308660a0c728df3e8d8ae97c636f118fa4f0ef8bcb7e9d29ec"
     ],
     "inRegistry": true,
     "rotated": false
    },
    "registryKey": "2996307cbda72138d1d13d08fa5ef96689ab86a07f40a27ef490854c0eb36f8d2bd340ff31f9601d30f23a87481843092cb52901a1cf24db459ea3a8ddeab6fb",
    "authorities": [],
    "warrants": [],
    "transfers": [],
    "events": [
     {
      "name": "dkg_round1",
      "txHash": "c5271a220b82c72b7a31a1fa513f765ef1c42589ef0cc011adb9dad0d7a42f1b",
      "ledger": 6282332,
      "closedAt": "2026-12-16T15:35:14Z",
      "topics": [
       1,
       1
      ],
      "data": {
       "a0": "09e2a4e84d18f0af5c08c6ba2ae8006e44d61aa9e31021fe43a5916bcbb1fcd91868c853d3bc435cea2e05bcafd71c0e43000505ce3affa4829ca5b3e221ee48",
       "a1": "2d151c7c6d58fc110ed83bb7ed90f578cdbf3b8170abc2ef0e451873c840fc7f2cfdbd662a3d46b925d4c2a0d61ecceabf2441d187edd19ec9683637bb092bb6",
       "pok": "d6c003bbf96468a219c655b5ff9160760c15de11c758ba73d16805682ae73c890cf3c62fb1fbdda06b6beac00339280a"
      }
     },
     {
      "name": "dkg_round1",
      "txHash": "adcec97caddb0b66b82081c5680536bd92cce31f099e944d5678675ca97485b9",
      "ledger": 6282333,
      "closedAt": "2026-12-16T15:35:19Z",
      "topics": [
       1,
       2
      ],
      "data": {
       "a0": "29993d19160c5e629adbd9d06b18c96a15b0f0aee64982252618127295f3bbb11c8e3fab9bcc13733ad6da24024fbe1748134a365a3a17a82e031e83ee3f2f26",
       "a1": "1330235cf1ea83516b4b53cb01143130c1854a78b0d2af72c4e203c7cbf5fd670dd6f24ebc8150ffee264302442346b8a8c165b6167b6c4a19a15d0f13731e90",
       "pok": "9eef85f7bbe6c0de421e37c503366357295ad5b2cb82e159dbdf36b228ffb28fb80ec8aa02a8d557d890dd002852c543"
      }
     },
     {
      "name": "dkg_round1",
      "txHash": "a986a3fa856b631e12ceb8ba53671a98ebd86a5fccb696b11faebc47e2423345",
      "ledger": 6282334,
      "closedAt": "2026-12-16T15:35:24Z",
      "topics": [
       1,
       3
      ],
      "data": {
       "a0": "2d396dffdeda637fd4fd812ca1b20e483a1c359a40404c85e64468ad56cbb90812bb679dd532cb217881e54753a66eba08eddbf3d9d9f55072d22c7d4ada8da1",
       "a1": "23512da1ac63c0cd606b0360676ae2bb09a2eee9157117a207d625d516bfd25f19a823199872de7bccb447923b8790c7303f8ae1f73a45215c0f66746db8f6f0",
       "pok": "873ef7e3d6152021a57afcad7dc50a5327fac17d3e66d73d0f87537ea855e42d157f782710ce0f6f990f99416d6de5ad"
      }
     },
     {
      "name": "dkg_round2",
      "txHash": "47ccaf697ff4a71b3daf0fde50ac40de9d0953d5df5330f502f37882808261f1",
      "ledger": 6282335,
      "closedAt": "2026-12-16T15:35:29Z",
      "topics": [
       1,
       1
      ],
      "data": {
       "shares": [
        {
         "ciphertext": "abdd37690bf0e79cc79a235f797626348eb11c18c2d6c1a052fd6c38e9a8a249bfac44da5231372a527a399df59f20b53436ad93422cd6f68e617b8d459fc729bb7cc7fc8fbe8747af1b0cf837d79a6a31b03335ca32e0a46943d482",
         "to": 2
        },
        {
         "ciphertext": "0eb35863a17259cb14efe3702264aa35e4a60400f28f6997a381c14c28f4af72af331f988732cc097a15c1f7b04aca4913b3b0a20ba5a4182a1c94f8efbdfc20f672fa89c02e7ad92bc72a8b29f7e3c92ab2f8f623d4cd8b7bf266be",
         "to": 3
        }
       ]
      }
     },
     {
      "name": "dkg_round2",
      "txHash": "59530b2e63b6c85cca0e418ebf4020bed2adbaada5fb982151caf070e6934306",
      "ledger": 6282336,
      "closedAt": "2026-12-16T15:35:34Z",
      "topics": [
       1,
       2
      ],
      "data": {
       "shares": [
        {
         "ciphertext": "1c0513faab5462858c5eea98347e6a997c5689bfd39b57b719baa814fd32d90010f0a263ace048eba423a91dcd47fd415559aaeec7155197fba0e2f336146b154dcc381d110fdc093db3a89b60599d20f16eb25f9441fc8002adbc81",
         "to": 1
        },
        {
         "ciphertext": "9d007edda2f5da4a5d3adbd155c1eab9ceae65a2358f47156d25b236503f8d468c9fa3def207f00fe5f9d1c3da6cacd789bd26f8605076a09d96bd5d90a8a3f29c2c026d598a5688e19b4e83c9f56b5d8073ce94d7fbcb9303c175a8",
         "to": 3
        }
       ]
      }
     },
     {
      "name": "dkg_round2",
      "txHash": "9c78ebc89355c2bb97d66686545771d505cefb2ddc6469b1debfbe9adf00a233",
      "ledger": 6282337,
      "closedAt": "2026-12-16T15:35:39Z",
      "topics": [
       1,
       3
      ],
      "data": {
       "shares": [
        {
         "ciphertext": "9f474b35ef7618f34dbc2f88d369767de0983064ca0dd8a1e97a6c591457ea09af17440e804f16d325711bee71fd4d939169a7eba2cb666bb1e8d38702a92c8f8cc7a009cdf71cb5c6b47c79ab6a03b6987081b29a94b5250b4d1ccc",
         "to": 1
        },
        {
         "ciphertext": "419ccdec19c12a7f4415a21dc9233eceaa0e12e2c4873db8000cdfeb7f3caf4b2cbbcb3b112b3d8163f34301f1607074765d50d14b724b49e6a48522bc769aa448d8296932dcd113d8c52fb4432fa42627c25dbcc58f4a7b79656fb0",
         "to": 2
        }
       ]
      }
     },
     {
      "name": "dkg_confirmed",
      "txHash": "a12365dbc7b55f4ad64637e9ac588b5151bf1f4056c6143ff274290f1b4f446c",
      "ledger": 6282338,
      "closedAt": "2026-12-16T15:35:44Z",
      "topics": [
       1,
       1
      ],
      "data": {}
     },
     {
      "name": "dkg_confirmed",
      "txHash": "b677a8af3927adb13452252bf2d4682c1c299d4dc67cb1af482a6ac0cccfd958",
      "ledger": 6282339,
      "closedAt": "2026-12-16T15:35:49Z",
      "topics": [
       1,
       2
      ],
      "data": {}
     },
     {
      "name": "dkg_confirmed",
      "txHash": "f3c32468c2f97306f334b9a09525e0dd91a162251ef58915305f4ec0be0a41cf",
      "ledger": 6282340,
      "closedAt": "2026-12-16T15:35:54Z",
      "topics": [
       1,
       3
      ],
      "data": {}
     },
     {
      "name": "pop_session",
      "txHash": "f3c32468c2f97306f334b9a09525e0dd91a162251ef58915305f4ec0be0a41cf",
      "ledger": 6282340,
      "closedAt": "2026-12-16T15:35:54Z",
      "topics": [
       1
      ],
      "data": {
       "key": "2996307cbda72138d1d13d08fa5ef96689ab86a07f40a27ef490854c0eb36f8d2bd340ff31f9601d30f23a87481843092cb52901a1cf24db459ea3a8ddeab6fb",
       "session": 1
      }
     },
     {
      "name": "pop_commit",
      "txHash": "9f7696553f58615a18a399fa348aceb4cba3197f0ee8670a0ddd2027bcbf0bf3",
      "ledger": 6282342,
      "closedAt": "2026-12-16T15:36:04Z",
      "topics": [
       1
      ],
      "data": {
       "d": "29d71882a8339ee8c153e23168d8d9090d62165d63285eee0751e0746d6711690b732a71e8848813b20287cff106454e108c70cba1fdc9ad45d1c81b57bd5ee3",
       "e": "092838ff5dbb859331937ac1101d32cf2111932a567430b3b7471c7ccfb93b18043b6bda5f9cf2c00c4206d3801da3922ab4574a3e614e9d77ec09c97a8f24e5",
       "guardian": 2,
       "session": 1
      }
     },
     {
      "name": "pop_commit",
      "txHash": "98a9fa0ecdf4c5a4984fad91afe89adab5d7141c5a43f4fbf4e26e82078919e1",
      "ledger": 6282343,
      "closedAt": "2026-12-16T15:36:09Z",
      "topics": [
       1
      ],
      "data": {
       "d": "0ec03386ae55a0d0c3e86e8b29821a1e60ca9985b2503008b4140aac7e344b300ed365edd87de10b33897c2e72c055b9a259dc4ef91d10b4415fc9f9db5c7eb9",
       "e": "190f13ba98e211205d78b3a8a4a4fefe77ff0a060bf9bd593dbbef8a72f9d94d2ac57154bcca5a5cdcf23e82d139bd8ae99df6dd7d8181b0780ceafeae53a269",
       "guardian": 1,
       "session": 1
      }
     },
     {
      "name": "pop_challenge",
      "txHash": "98a9fa0ecdf4c5a4984fad91afe89adab5d7141c5a43f4fbf4e26e82078919e1",
      "ledger": 6282343,
      "closedAt": "2026-12-16T15:36:09Z",
      "topics": [
       1
      ],
      "data": {
       "c": "a364f43affd6609c4f3ee9188df13521af338d7a28e6a7bae775b7b998e8a117",
       "r": "0d89fca0cad639ab48c43be91a8e4de3d54a1248079f311cbf898b7f91dce89907177a9f1c39caf45a51e8bf0751be5df96b53d2b7ebe69e8aa94b7c7295e7bc",
       "session": 1,
       "signers": [
        1,
        2
       ]
      }
     },
     {
      "name": "pop_response",
      "txHash": "67ccea07871a99d5665418eea7722f2cce0f33e62be61364a5600941476d53e0",
      "ledger": 6282344,
      "closedAt": "2026-12-16T15:36:14Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 1,
       "s": "19f779337d8cf1438520fbfaf3cf6ce22efcd695dd59ef03d41cb658139d4a47",
       "session": 1
      }
     },
     {
      "name": "pop_silent",
      "txHash": "384bae04aeea37afe8f60de4858489f6f2582c23bbedb845916fa110daa843c5",
      "ledger": 6283070,
      "closedAt": "2026-12-16T16:36:44Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 2,
       "session": 1
      }
     },
     {
      "name": "pop_session",
      "txHash": "384bae04aeea37afe8f60de4858489f6f2582c23bbedb845916fa110daa843c5",
      "ledger": 6283070,
      "closedAt": "2026-12-16T16:36:44Z",
      "topics": [
       1
      ],
      "data": {
       "key": "2996307cbda72138d1d13d08fa5ef96689ab86a07f40a27ef490854c0eb36f8d2bd340ff31f9601d30f23a87481843092cb52901a1cf24db459ea3a8ddeab6fb",
       "session": 2
      }
     },
     {
      "name": "pop_commit",
      "txHash": "6f75628ede1e1424c2498d9433bd4b6c60834142bf959392032e0e6c6ea9448b",
      "ledger": 6283071,
      "closedAt": "2026-12-16T16:36:49Z",
      "topics": [
       1
      ],
      "data": {
       "d": "2bf8dede69149f94ad817bed786f7bb2afa683e63ef726538474b6da6a4273bd2a611b9d81e8c062bcd67f88ac1b1e6ca3c8d39e395f47c12baf3c6fcf07a166",
       "e": "2664d6b55b6b40615ceec31d80127e7ae1fc4cec9a9e1c52975617c77b3aec3e2333f0488aa274b64b9bde0282cc08d0b3efd6cc9f14831df37e6405c8c04612",
       "guardian": 1,
       "session": 2
      }
     },
     {
      "name": "pop_commit",
      "txHash": "ec5fb9c270491401fdf018a2c74fecf0f65ee0806b1b0a2f8bacbd33915358cf",
      "ledger": 6283073,
      "closedAt": "2026-12-16T16:36:59Z",
      "topics": [
       1
      ],
      "data": {
       "d": "2b193938167a1484d9e5674d5a76109eb5310de9e739b960013f56a9246423b01a7b1b6f6a8f0432633f18813083a54eb0db7f29a9fe2660d53fda2b049f33c0",
       "e": "034d1a56b2fb99a00c8f6d4cfc1f21534912e545b6be66d3be18e9b18495fd46165bd5816148d10360160bf6583af79a8d4513560fc70bfbbd7e26ed9c4e5447",
       "guardian": 3,
       "session": 2
      }
     },
     {
      "name": "pop_challenge",
      "txHash": "ec5fb9c270491401fdf018a2c74fecf0f65ee0806b1b0a2f8bacbd33915358cf",
      "ledger": 6283073,
      "closedAt": "2026-12-16T16:36:59Z",
      "topics": [
       1
      ],
      "data": {
       "c": "91c6b9cf600a3d20b26fa65b595db37274b020efa8bbb106acc7de3638b4a9e5",
       "r": "1017f2dd329328f22e79c5d8fdd601cbf7c909b867a13a77f41ee475aa1388c92fb2792f77cb11ccc0174ad7f9af0a47bad8565918b6d5ea5b32c23fd79c8693",
       "session": 2,
       "signers": [
        1,
        3
       ]
      }
     },
     {
      "name": "pop_response",
      "txHash": "ea90a996db4f45cbe81d139dd2f359404a4b53ed829106fb7de2225e81a4275f",
      "ledger": 6283074,
      "closedAt": "2026-12-16T16:37:04Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 3,
       "s": "2e1db28958e9db3c95d1547fdb8df9a21d0f4ba011b863696bc17db552adc108",
       "session": 2
      }
     },
     {
      "name": "pop_response",
      "txHash": "1bc69da4e55e9013747ff649d0925cd2249802b2192ba5de6969b29aea420d24",
      "ledger": 6283076,
      "closedAt": "2026-12-16T16:37:14Z",
      "topics": [
       1
      ],
      "data": {
       "guardian": 1,
       "s": "122c4334c628774137407c70e19ba94fb4c7611fdf2423a030d9c7ce9bfd2c33",
       "session": 2
      }
     },
     {
      "name": "pop_complete",
      "txHash": "1bc69da4e55e9013747ff649d0925cd2249802b2192ba5de6969b29aea420d24",
      "ledger": 6283076,
      "closedAt": "2026-12-16T16:37:14Z",
      "topics": [
       1
      ],
      "data": {
       "c": "91c6b9cf600a3d20b26fa65b595db37274b020efa8bbb106acc7de3638b4a9e5",
       "s": "0fe5a74b3de0b25414c18b3a3ba84a943a55422e886abc7c607ab96d162deff4",
       "session": 2
      }
     },
     {
      "name": "key_set",
      "txHash": "1bc69da4e55e9013747ff649d0925cd2249802b2192ba5de6969b29aea420d24",
      "ledger": 6283076,
      "closedAt": "2026-12-16T16:37:14Z",
      "topics": [
       1
      ],
      "data": {
       "auditor_id": 0,
       "key": "2996307cbda72138d1d13d08fa5ef96689ab86a07f40a27ef490854c0eb36f8d2bd340ff31f9601d30f23a87481843092cb52901a1cf24db459ea3a8ddeab6fb",
       "rotated": false
      }
     }
    ],
    "txs": [],
    "gaps": []
   },
   "gaps": []
  },
  "CCZYXO4H2QNSSOHCOZ3PMCNP7HUJ7QAJMSE5PNGSZSFZGNJVCAINVVJC": {
   "contract": "CCZYXO4H2QNSSOHCOZ3PMCNP7HUJ7QAJMSE5PNGSZSFZGNJVCAINVVJC",
   "readAt": {
    "ledger": 6301779,
    "ledgerTime": 1797532549,
    "iso": "2026-12-17T18:35:49.000Z"
   },
   "wasmSha256": "cde12b2eacc37868ae4a33d21f728cc993bb83625f572735e1415f41efe62623",
   "liveUntilLedger": 6790380,
   "eventsFrom": 6163581,
   "format": "older",
   "mode": "V080",
   "older": {
    "registry": "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU",
    "auditorId": 13,
    "profileName": "transparency",
    "publicTrail": true,
    "grace": 60,
    "guardians": [
     {
      "index": 1,
      "address": "GDWXJHHU5HXLWPJ2N5LEGLJL6IPDW5U2VNNTGCMA23HZQGSWMMYIKHOP",
      "suspended": false,
      "suspendedIn": null
     },
     {
      "index": 2,
      "address": "GCWWQEWHXO5YHIDD4ZD6X2DR6V6ZNGB4EDGZ5GNUL7X3IVIG67JSUBXX",
      "suspended": true,
      "suspendedIn": 1
     },
     {
      "index": 3,
      "address": "GCAS52K6HPBR3WQHMDRDEEB4HPLBTMYJFCTYO5EW74NXTGVHU7BFDJT2",
      "suspended": false,
      "suspendedIn": null
     }
    ],
    "groupKey": "2a17eb1df869d01a3d7221422c21e66fe7c123db98e4ab80a18e882034816bc108855766c50214bf5c30170bacaeabe822c0197c33f1ef7058197eac8885b58c",
    "registryKey": "2a17eb1df869d01a3d7221422c21e66fe7c123db98e4ab80a18e882034816bc108855766c50214bf5c30170bacaeabe822c0197c33f1ef7058197eac8885b58c",
    "warrants": [
     {
      "id": 1,
      "authority": "GC6OAIAKG4ZBJIEK2VOISDTWXWF3GHQRCVQKJQOL6W2QXP36SZV6JMRJ",
      "scopeHash": "dd4f49f6914bd297f80b62089ef62340fd45405db2d94ddc4576eb61e36d3ed3",
      "legalBasisHash": "1302cb4b483aeccc6e25879d9094803e853587e6338b7e9ab96d11928295ab4b",
      "openedAt": 1797383693,
      "expiresAt": 1797383923,
      "noticeAt": 1797384223,
      "originalNoticeAt": 1797383983,
      "approvals": [
       1,
       2
      ],
      "rejections": [],
      "decision": "Approved",
      "delivered": [
       1,
       2
      ],
      "published": [
       1,
       2
      ],
      "revealedAt": 1797384233,
      "lateFlaggedAt": null,
      "state": "Published",
      "violations": [
       {
        "guardian": 2,
        "kind": "OutOfScope",
        "event": {
         "txHash": "bb583bb11b7073b4fa50c98b170cc65084b1ce8f424f6b03a32aa86b430eb272",
         "eventIndex": 0
        },
        "slot": 1,
        "recordedAt": 1797384243
       },
       {
        "guardian": 2,
        "kind": "BadProof",
        "event": {
         "txHash": "58ff8528407385f0ef036616a34234de08ecc7cc980267089604101a0da264cf",
         "eventIndex": 0
        },
        "slot": 0,
        "recordedAt": 1797384263
       }
      ]
     },
     {
      "id": 2,
      "authority": "GC6OAIAKG4ZBJIEK2VOISDTWXWF3GHQRCVQKJQOL6W2QXP36SZV6JMRJ",
      "scopeHash": "02bf58eeb9480edb26166b5b777900ec75ff8a1ac03787a8537c3487b032a729",
      "legalBasisHash": "2a99c2363e371591b26fb734600b7574ab8c1468cdedc0f6e2d5a087033f179a",
      "openedAt": 1797383758,
      "expiresAt": 1797383993,
      "noticeAt": 1797384053,
      "originalNoticeAt": 1797384053,
      "approvals": [],
      "rejections": [
       3,
       1
      ],
      "decision": "Rejected",
      "delivered": [],
      "published": [],
      "revealedAt": null,
      "lateFlaggedAt": null,
      "state": "Rejected",
      "violations": []
     },
     {
      "id": 3,
      "authority": "GC6OAIAKG4ZBJIEK2VOISDTWXWF3GHQRCVQKJQOL6W2QXP36SZV6JMRJ",
      "scopeHash": "e9e1aec05300a3fb791cb8e9345dd7f4a4a2e1911c508f183876dccd8fd4b4ec",
      "legalBasisHash": "54ef6c54e6041bb8607a4213d494545d35d662d5de33ce3a036ecf22972e1bd9",
      "openedAt": 1797383773,
      "expiresAt": 1797383848,
      "noticeAt": 1797383858,
      "originalNoticeAt": 1797383858,
      "approvals": [
       1,
       3
      ],
      "rejections": [],
      "decision": "Approved",
      "delivered": [
       3,
       1
      ],
      "published": [],
      "revealedAt": null,
      "lateFlaggedAt": 1797383933,
      "state": "Late",
      "violations": []
     }
    ]
   },
   "events": [
    {
     "name": "dkg_round1",
     "txHash": "fee111156dcd9601f6b068fb516dba6513a69d4582a4ffb9087cb3045e8734db",
     "ledger": 6271981,
     "closedAt": "2026-12-16T01:12:38Z",
     "topics": [
      1,
      3
     ],
     "data": {
      "a0": "260d716dfed4de55daa5cd88d976300482ec49e6b6a86a3a2a40307b29f010c815c91186ea6fb0ca17836781731c930c5cd0d59aab958d4b0d55c626b5a6a65f",
      "a1": "1dda64cac919f21ba4b342fc30d2dd18df64be6b3fe6f6241308837fc6f593c9149d26968fc30ff97e781ffbd62e3abf0b8b59c7e2be094ee816ccc7115164c8",
      "pok": "4c479c8a178fc7cacfd4d5eb9ae43d512254a6bdb1de7c4ec7202d360f0440775fafa9fa5e2df507f97216856a284f12"
     }
    },
    {
     "name": "dkg_round2",
     "txHash": "67b0499ab0a2793f07c6e04c6017023c44894b7c8e5d9c543979e619df9d91ed",
     "ledger": 6271982,
     "closedAt": "2026-12-16T01:12:43Z",
     "topics": [
      1,
      3
     ],
     "data": {
      "shares": [
       {
        "ciphertext": "6f4a0f65b551c7bee666aa0d7f6d66f03d210136c2f24cf3a02f39ad54fa3023094c6b44fb0e32e272313efef1cb0589d83f765e960153eb66170014c48c7f0c69972ca52152f9f7fd09d1cd753292bf716024abf5be10538bd37518",
        "to": 1
       },
       {
        "ciphertext": "28777950fab279b54817b4a431c2418c38fd27396f21e6ac50968c7e01ab00067a9286ab6cfd972f26d28d3336f7ffd3859ada5d5b5483fe719ae262a0fe3b51599d54cb2c819633a6f1fd79ad306d64c63005937170aed7884f4fec",
        "to": 2
       }
      ]
     }
    },
    {
     "name": "dkg_round1",
     "txHash": "9c78b1f70a955146689bafb5597b21ab179952f360982c5aec32dbffcc09f797",
     "ledger": 6271984,
     "closedAt": "2026-12-16T01:12:53Z",
     "topics": [
      1,
      1
     ],
     "data": {
      "a0": "0ac99801e3b87cc57c60136ab0b68ec5c74985134837f0b34243d5f6f1871d7704536438188d65692e7f3e37462ce7405d2a104aa6531fd8022060f2431b038a",
      "a1": "2cb77f9b136ae9d352e6e47fd5728398de183fef4aa027d9a1210cd418fb85091e76f787ab8943a179af424b3b5ff94a6e88a49f8fbc63d14e9699479ff13ed8",
      "pok": "7dbdd4e262abf736aa8047bf15f8774c18a11a0a4b541494e400386e3d202351ce9c84b0610cf1d27ff00bdecbea8b62"
     }
    },
    {
     "name": "dkg_round1",
     "txHash": "69ca560940f740828dbd7598c068a49e5aec7713eb7554261efaa3d8ddf9a058",
     "ledger": 6271986,
     "closedAt": "2026-12-16T01:13:03Z",
     "topics": [
      1,
      2
     ],
     "data": {
      "a0": "24cbf9c17e0c43b5ee0f0c1235890cfee360b995689453bf147d46da5467544027bbc0686ef7a577e8a4b864824a6ac945c7e64277b4ce478f0f48a2d4062cbe",
      "a1": "1b4e10b0cbf92b7444a57f39fb0cf81f6e2f877ba58bda45f7bad0ec0572ec7a2b417fee1b452c610f62eeba301aa1cdb933e72abbe6281a96fc20d33cb9c662",
      "pok": "5abcde6f423484835b1e3411183eea2504cb7d7e2762433039a587224ac0e10090bc309f37de9b98f101d7e64cdb48b5"
     }
    },
    {
     "name": "dkg_round2",
     "txHash": "4e6cf2526b004f5d8a2873906197f25d3ef7af166cad5a02702bce2f708bc909",
     "ledger": 6271987,
     "closedAt": "2026-12-16T01:13:08Z",
     "topics": [
      1,
      2
     ],
     "data": {
      "shares": [
       {
        "ciphertext": "768c5199a0ced7746555c6462208759784fe4f137a94e9f4aa2b36d0bc149a4997a9f53552a078bc45c07d086c9fb77ac468800031719683a440fb63aaa473c062ce842086ceb5d5482509b3a3bee898a8723bb7729595118238c4dd",
        "to": 1
       },
       {
        "ciphertext": "d9a6bea69f13aabe0563344c61f2acb723e613f73f16641f4bba762307d80e69edb04ff3bfba5928dc0333e0780dbdca68fa0ff786d981d39bbfca957786757e083f2eeac5b3b6f278c43d18fb54d950bb8b966c1b79a670a03df376",
        "to": 3
       }
      ]
     }
    },
    {
     "name": "dkg_round2",
     "txHash": "6f530c4dc0c1ab9698590a9b0ab9e45e6e3098d9f50495abe95f489b598001c1",
     "ledger": 6271989,
     "closedAt": "2026-12-16T01:13:18Z",
     "topics": [
      1,
      1
     ],
     "data": {
      "shares": [
       {
        "ciphertext": "09ec516f1d33195badea85c3d6b8cfbbeed74612e53ca955bfc1016a819eee747a86bda2e1d2ad55f031304581755069bf498424a7e10aa4ba2cd69f59a32a0a5ba10790a12dfdd6be1f8c7124d88564c816595d7b156fd224340648",
        "to": 2
       },
       {
        "ciphertext": "c7199f543942102524b83a36e63184629e39a9840cd755b0c382093b240dd25555459bf383646674981689ee5dee96e55ad43f690d5ec2ef8789c182c5eadb08d8aee31667d91fb86bf9546dd9d4356a4eb23583f791dd78abc3de10",
        "to": 3
       }
      ]
     }
    },
    {
     "name": "dkg_complaint",
     "txHash": "7abc484ab4f3588baab147e1ec408dcbf743715d33f22ede991af0f2e4c4015f",
     "ledger": 6271990,
     "closedAt": "2026-12-16T01:13:23Z",
     "topics": [
      1
     ],
     "data": {
      "against": 3,
      "by": 1,
      "next_epoch": 2
     }
    },
    {
     "name": "dkg_round1",
     "txHash": "2eace397e48b40a79e080f3120968e10d30d6b2edd25a2a7adc0296ac698af30",
     "ledger": 6271991,
     "closedAt": "2026-12-16T01:13:28Z",
     "topics": [
      2,
      1
     ],
     "data": {
      "a0": "186917c4ff23d6fab5e4f9a73ad13b8eceb123791ecd077e7f2c8e125296e63b2579fc59c889690a072ea57249f71f1e7a397082b38b9cc42494d7d1ca69e2a2",
      "a1": "225b1014b6f51dc35886898dc5f0f5fddd1a28f6c41eee260500c9bc5439a14426811233caeff01a31a80c7591c4cce2711e557a09a37f8573a56f804693b2ba",
      "pok": "765968535939a3b04552c55bd17b4c9627a8a20e8fae04dfb3407416f5417c79e1554507d375e7d7607fede24d25a407"
     }
    },
    {
     "name": "dkg_round1",
     "txHash": "f0f4e6bdd6967aee58e66b03471ff7ee9a2036cd52a7f75162482e6f1603a1b9",
     "ledger": 6271993,
     "closedAt": "2026-12-16T01:13:38Z",
     "topics": [
      2,
      3
     ],
     "data": {
      "a0": "2ec2941b60499282510feb7c905285e8ea982f792277d57f2619c042f0c012b208091a19f3cd26dfff01a3441dfe5b56e1d24adbc8ebc4d75da9b09249f84e5e",
      "a1": "0674b8466cf59928d8febc3808480f1092c385cfbf3c5610e5a89a2e144f568a2f23d7b5e501792328a2bfa100f406d96708412d8111948d2d2fc444990a3536",
      "pok": "a14183a2590069e2719c23c5e25ac79514cc71124a07b33f1101e95a6c5d16098f8193bbfb5c640dc8b5337810b0e849"
     }
    },
    {
     "name": "dkg_round1",
     "txHash": "217af2bf231a81b387ce30e1bf02e13481fd7e32729c8ed5dacbc87dd41fa6f9",
     "ledger": 6271994,
     "closedAt": "2026-12-16T01:13:43Z",
     "topics": [
      2,
      2
     ],
     "data": {
      "a0": "0e0d7a4f14c4bf47511ab9b979ac2da12c828efb2a7e66c8a6555dd6d86041a70f3a424d7d6230f22edaa4557e12e2716a778f6bac5f80c9b05ea77ad5a2dc3b",
      "a1": "14a2be9edfa577277a4c244a36d72a5665a858bfcb96b5efea94840e594df0f70bf23a10c82bdf93ff1627cf15d06fed280fdcb7125faf322c9b4aa46224d538",
      "pok": "658789baeb829969deb6dc00455503fc08e08614cc9159441047bc93783819181ecb4b1ec17b459801438334dbfae185"
     }
    },
    {
     "name": "dkg_round2",
     "txHash": "4074ebc4d01848dba066b60190818da819dda43b9f3c8cb8c61517b66139ac4d",
     "ledger": 6271995,
     "closedAt": "2026-12-16T01:13:48Z",
     "topics": [
      2,
      2
     ],
     "data": {
      "shares": [
       {
        "ciphertext": "21509ff5b5e24f2251f60626b8a17127e6734af7b075985d6bb77d9a0c3e0f19ee86062b018efc674d2af7e6b2d73250758ebff22a5ce144843c77b8ba21e6bade66d1bc68b83783af728fe18d6888258943e6ac8eadf7b4e0154edd",
        "to": 1
       },
       {
        "ciphertext": "3ab63dc1083727989ff3cfd31553f908a16cc2cb7b1acdb21f0093e7a7473c73c7b296e894552a27756d462664387cf51a5c7ce6fb1d44c36288071ffe9d75b5abac6c0bb1b9d4d408fa6fa72db8b55d1b8af2bc5caae64964b49f0c",
        "to": 3
       }
      ]
     }
    },
    {
     "name": "dkg_round2",
     "txHash": "46f8d28016d8441eb2ace2abc62bab674f1555e2c71a7de3a7cff3ab77bf6c57",
     "ledger": 6271996,
     "closedAt": "2026-12-16T01:13:53Z",
     "topics": [
      2,
      3
     ],
     "data": {
      "shares": [
       {
        "ciphertext": "592036de91f777e6c08e38da945ba1016d95a12760aa65e149605dc290722d76f2a2ef3f2c302d9e4aff9c7a86bdf8e71b531ca6762adaeb21f6af2d20331b6efc315cd926ae4363c7bf9486b9b262655eeb4692e19949e06a0c2d1f",
        "to": 1
       },
       {
        "ciphertext": "1a2956042afd80dd4c1f4ab9d37f2c82ef92ccaf54f75fcc328a53a65a73a1048c29a700c7f6d9f0cfe37fba3ed2cc07d7920b5a9274d6229b49d582c6a9eb91158d178ff46e0cdad929b3a3e486978c9e2f00a697c03be36365e41e",
        "to": 2
       }
      ]
     }
    },
    {
     "name": "dkg_round2",
     "txHash": "56ee70ed196e4312715ea3a319b9d8ad1d50d87eb292d7aa31da9647edde539f",
     "ledger": 6271997,
     "closedAt": "2026-12-16T01:13:58Z",
     "topics": [
      2,
      1
     ],
     "data": {
      "shares": [
       {
        "ciphertext": "df07ac339e884113647a71b565b29fce911ae33417a1e4195e4214e392ed41669be1b20ceb14b8e189aaae7dadfb441dba3d2618e79a49c190946562659972b79ce786c0f58a1f5eb6c82b45e914b4e4556205ffa60f76a1179fd357",
        "to": 2
       },
       {
        "ciphertext": "0ef860bb5e39df1f11943004b2418e73bacf4a7240b2b880f845be9713ada30af5f196c00db6882aedbcd4c8ab4b9851de9135ccb4550f0f65b671b84effb1df50111b3a8372ebc7c4d33a793076f79b56b6dcfb6cdf3cf9fb2ef761",
        "to": 3
       }
      ]
     }
    },
    {
     "name": "dkg_confirmed",
     "txHash": "3bcf0ff01a54ecf6e564dfb75c6d7280ddddf53b1ae49070dcd14616d98e5f9a",
     "ledger": 6271998,
     "closedAt": "2026-12-16T01:14:03Z",
     "topics": [
      2,
      1
     ],
     "data": {}
    },
    {
     "name": "dkg_confirmed",
     "txHash": "f6950b920493a14909fd44de02aa7ddf5a543b4e013f6bbed97809d881442165",
     "ledger": 6271999,
     "closedAt": "2026-12-16T01:14:08Z",
     "topics": [
      2,
      3
     ],
     "data": {}
    },
    {
     "name": "dkg_confirmed",
     "txHash": "5023454a6f14d7a5a296cb089c5a9dda42c06d42c6887ad3713dd30bc96554c9",
     "ledger": 6272001,
     "closedAt": "2026-12-16T01:14:18Z",
     "topics": [
      2,
      2
     ],
     "data": {}
    },
    {
     "name": "key_pending",
     "txHash": "5023454a6f14d7a5a296cb089c5a9dda42c06d42c6887ad3713dd30bc96554c9",
     "ledger": 6272001,
     "closedAt": "2026-12-16T01:14:18Z",
     "topics": [
      2
     ],
     "data": {
      "key": "2a17eb1df869d01a3d7221422c21e66fe7c123db98e4ab80a18e882034816bc108855766c50214bf5c30170bacaeabe822c0197c33f1ef7058197eac8885b58c"
     }
    },
    {
     "name": "key_set",
     "txHash": "5584eca3654cf318646ada863d3e9c1547f09d5cf8829b8d5fce9d9130cf917b",
     "ledger": 6272004,
     "closedAt": "2026-12-16T01:14:33Z",
     "topics": [
      2
     ],
     "data": {
      "auditor_id": 13,
      "key": "2a17eb1df869d01a3d7221422c21e66fe7c123db98e4ab80a18e882034816bc108855766c50214bf5c30170bacaeabe822c0197c33f1ef7058197eac8885b58c",
      "rotated": false
     }
    },
    {
     "name": "authority_proposed",
     "txHash": "f48e88a349506e9f21852383de4204a6ead944f5a84e5535a92c9e81759b7eeb",
     "ledger": 6272006,
     "closedAt": "2026-12-16T01:14:43Z",
     "topics": [
      "GC6OAIAKG4ZBJIEK2VOISDTWXWF3GHQRCVQKJQOL6W2QXP36SZV6JMRJ"
     ],
     "data": {
      "key": "1ccdd132468d99823874a165fce06c71144c42db3d5a2e984cfdc916f0315c47169d49250e791c7ff9e7445a30bb8d702e2ba70e304215e3d44c69315ebec5f6",
      "label_hash": "618e6e31791b8ff5e7a1645aacdd257d041f57c9e6baa7ee7f02a1d8bd4a4a3c",
      "x25519": "27af05c85bde7e1c0fcced162c0f2989c6ebfde0dd73b0363edc1612d54bfc3a"
     }
    },
    {
     "name": "warrant_opened",
     "txHash": "fa0606c1b020a739de398e4539adedc54697a62e04aecad3ce6def4cf596ceb6",
     "ledger": 6272008,
     "closedAt": "2026-12-16T01:14:53Z",
     "topics": [
      1
     ],
     "data": {
      "authority": "GC6OAIAKG4ZBJIEK2VOISDTWXWF3GHQRCVQKJQOL6W2QXP36SZV6JMRJ",
      "expires_at": 1797383923,
      "legal_basis_hash": "1302cb4b483aeccc6e25879d9094803e853587e6338b7e9ab96d11928295ab4b",
      "notice_at": 1797383983,
      "scope_hash": "dd4f49f6914bd297f80b62089ef62340fd45405db2d94ddc4576eb61e36d3ed3"
     }
    },
    {
     "name": "authority_approval",
     "txHash": "ba2f238b21d895607876f7d52e60d1a6144893df2a0cfb6881dc9523cd364581",
     "ledger": 6272009,
     "closedAt": "2026-12-16T01:14:58Z",
     "topics": [
      "GC6OAIAKG4ZBJIEK2VOISDTWXWF3GHQRCVQKJQOL6W2QXP36SZV6JMRJ"
     ],
     "data": {
      "guardian": 1
     }
    },
    {
     "name": "warrant_vote",
     "txHash": "b44494257743af0e64a9df1a46532d04cd2f5f1aff25b17b51c849710a2a7996",
     "ledger": 6272010,
     "closedAt": "2026-12-16T01:15:03Z",
     "topics": [
      1
     ],
     "data": {
      "approve": true,
      "guardian": 1
     }
    },
    {
     "name": "authority_approval",
     "txHash": "8bfd5a8f3cdedb04f09275fb82be13569cc8b06b48fc30a7ab983993bae3ed23",
     "ledger": 6272011,
     "closedAt": "2026-12-16T01:15:08Z",
     "topics": [
      "GC6OAIAKG4ZBJIEK2VOISDTWXWF3GHQRCVQKJQOL6W2QXP36SZV6JMRJ"
     ],
     "data": {
      "guardian": 2
     }
    },
    {
     "name": "authority_active",
     "txHash": "8bfd5a8f3cdedb04f09275fb82be13569cc8b06b48fc30a7ab983993bae3ed23",
     "ledger": 6272011,
     "closedAt": "2026-12-16T01:15:08Z",
     "topics": [
      "GC6OAIAKG4ZBJIEK2VOISDTWXWF3GHQRCVQKJQOL6W2QXP36SZV6JMRJ"
     ],
     "data": {
      "approvers": [
       1,
       2
      ]
     }
    },
    {
     "name": "warrant_vote",
     "txHash": "0d077385071fbc1989bb0e1e379301707f9895d37930ac1bc580de24785c7fa4",
     "ledger": 6272012,
     "closedAt": "2026-12-16T01:15:13Z",
     "topics": [
      1
     ],
     "data": {
      "approve": true,
      "guardian": 2
     }
    },
    {
     "name": "warrant_approved",
     "txHash": "0d077385071fbc1989bb0e1e379301707f9895d37930ac1bc580de24785c7fa4",
     "ledger": 6272012,
     "closedAt": "2026-12-16T01:15:13Z",
     "topics": [
      1
     ],
     "data": {
      "approvers": [
       1,
       2
      ]
     }
    },
    {
     "name": "delivery_committed",
     "txHash": "ead82b3d8625fb57f5ad417b7130618543fd86795996141e54225fa297b28232",
     "ledger": 6272013,
     "closedAt": "2026-12-16T01:15:18Z",
     "topics": [
      1
     ],
     "data": {
      "bundle_hash": "4f3e1b36fbaaff361bf5e5516260903981df74e14cd19cd0e66e9d89d13193d2",
      "guardian": 1
     }
    },
    {
     "name": "delivery_committed",
     "txHash": "137c9e4890857c9f00b2b0aa7ab7ac737404efb01ae2e1be33a638c89a5e7e0e",
     "ledger": 6272014,
     "closedAt": "2026-12-16T01:15:23Z",
     "topics": [
      1
     ],
     "data": {
      "bundle_hash": "23599df7a5352aa46e758b3ae33bee57646fd914e31159c121c52cec59b1852d",
      "guardian": 2
     }
    },
    {
     "name": "extension_requested",
     "txHash": "a966d71f75b5a4894557cb4a52b848d12b4f10021414f9f2a9ba1503aee844b8",
     "ledger": 6272015,
     "closedAt": "2026-12-16T01:15:28Z",
     "topics": [
      1
     ],
     "data": {
      "new_notice_at": 1797384223,
      "order_hash": "93598d2f07218c7fa7466a0441bd1c60af4dce72431cc10c470a0999974cc076"
     }
    },
    {
     "name": "extension_vote",
     "txHash": "70ea19c6cb90755a0807b6f5ea30fd8e4c28745a22a8bd08bec2af973f5f265d",
     "ledger": 6272018,
     "closedAt": "2026-12-16T01:15:43Z",
     "topics": [
      1
     ],
     "data": {
      "guardian": 3,
      "new_notice_at": 1797384223,
      "order_hash": "93598d2f07218c7fa7466a0441bd1c60af4dce72431cc10c470a0999974cc076"
     }
    },
    {
     "name": "notice_extended",
     "txHash": "72ed3d549b58184db3748c2e5d7fdf3212d9e9e347900d879d2bd1240fa6484e",
     "ledger": 6272020,
     "closedAt": "2026-12-16T01:15:53Z",
     "topics": [
      1
     ],
     "data": {
      "approvers": [
       1,
       3
      ],
      "new_notice_at": 1797384223,
      "order_hash": "93598d2f07218c7fa7466a0441bd1c60af4dce72431cc10c470a0999974cc076",
      "previous_notice_at": 1797383983
     }
    },
    {
     "name": "warrant_opened",
     "txHash": "55228e5e011811e763a966659ea751bbd8239d2346e4bdb0b88a4d3d342040ca",
     "ledger": 6272021,
     "closedAt": "2026-12-16T01:15:58Z",
     "topics": [
      2
     ],
     "data": {
      "authority": "GC6OAIAKG4ZBJIEK2VOISDTWXWF3GHQRCVQKJQOL6W2QXP36SZV6JMRJ",
      "expires_at": 1797383993,
      "legal_basis_hash": "2a99c2363e371591b26fb734600b7574ab8c1468cdedc0f6e2d5a087033f179a",
      "notice_at": 1797384053,
      "scope_hash": "02bf58eeb9480edb26166b5b777900ec75ff8a1ac03787a8537c3487b032a729"
     }
    },
    {
     "name": "warrant_vote",
     "txHash": "e8433065e141cf7c2e6aa072ad188136ef17061614ccb88db0dac3f0901315b5",
     "ledger": 6272022,
     "closedAt": "2026-12-16T01:16:03Z",
     "topics": [
      2
     ],
     "data": {
      "approve": false,
      "guardian": 3
     }
    },
    {
     "name": "warrant_vote",
     "txHash": "4651737e38e846484f86a3492dc2034437bf458363351191126a4c7d7209dcfb",
     "ledger": 6272023,
     "closedAt": "2026-12-16T01:16:08Z",
     "topics": [
      2
     ],
     "data": {
      "approve": false,
      "guardian": 1
     }
    },
    {
     "name": "warrant_rejected",
     "txHash": "4651737e38e846484f86a3492dc2034437bf458363351191126a4c7d7209dcfb",
     "ledger": 6272023,
     "closedAt": "2026-12-16T01:16:08Z",
     "topics": [
      2
     ],
     "data": {
      "rejecters": [
       3,
       1
      ]
     }
    },
    {
     "name": "warrant_opened",
     "txHash": "b65f175612c460cecf5031feabae08375cdc8000aa8aeec62dd2b9b98de05a04",
     "ledger": 6272024,
     "closedAt": "2026-12-16T01:16:13Z",
     "topics": [
      3
     ],
     "data": {
      "authority": "GC6OAIAKG4ZBJIEK2VOISDTWXWF3GHQRCVQKJQOL6W2QXP36SZV6JMRJ",
      "expires_at": 1797383848,
      "legal_basis_hash": "54ef6c54e6041bb8607a4213d494545d35d662d5de33ce3a036ecf22972e1bd9",
      "notice_at": 1797383858,
      "scope_hash": "e9e1aec05300a3fb791cb8e9345dd7f4a4a2e1911c508f183876dccd8fd4b4ec"
     }
    },
    {
     "name": "warrant_vote",
     "txHash": "ece51782dc4ff3a796c5276955dbb8990755238b6f730533e86278ab2f726978",
     "ledger": 6272025,
     "closedAt": "2026-12-16T01:16:18Z",
     "topics": [
      3
     ],
     "data": {
      "approve": true,
      "guardian": 1
     }
    },
    {
     "name": "warrant_vote",
     "txHash": "2cd9a5726577de1abf10eb49f3a03876156b24e34df654aff616e74b821d6c1d",
     "ledger": 6272026,
     "closedAt": "2026-12-16T01:16:23Z",
     "topics": [
      3
     ],
     "data": {
      "approve": true,
      "guardian": 3
     }
    },
    {
     "name": "warrant_approved",
     "txHash": "2cd9a5726577de1abf10eb49f3a03876156b24e34df654aff616e74b821d6c1d",
     "ledger": 6272026,
     "closedAt": "2026-12-16T01:16:23Z",
     "topics": [
      3
     ],
     "data": {
      "approvers": [
       1,
       3
      ]
     }
    },
    {
     "name": "delivery_committed",
     "txHash": "5bd711f19e1226fc8d7e87c05a22293799134c6af82458f15a1bb25c7621407e",
     "ledger": 6272027,
     "closedAt": "2026-12-16T01:16:28Z",
     "topics": [
      3
     ],
     "data": {
      "bundle_hash": "75460135583002fc47190439000e3a4d9ea3ec766b02cc953c4771f596b6be32",
      "guardian": 3
     }
    },
    {
     "name": "delivery_committed",
     "txHash": "cf0efffd3d4eaa13e091e3b5eb5ffaf1ea356e3bf5c817c101f476a3fcbaeade",
     "ledger": 6272028,
     "closedAt": "2026-12-16T01:16:33Z",
     "topics": [
      3
     ],
     "data": {
      "bundle_hash": "198a1941a2c59b9fad2b2acdd0e53e4a85c0e01a22899545719e86f38c194576",
      "guardian": 1
     }
    },
    {
     "name": "warrant_late",
     "txHash": "f91ecb39888a1b069cfebd63fa499020ccd4eab939e7aa26d1433a9968c39579",
     "ledger": 6272056,
     "closedAt": "2026-12-16T01:18:53Z",
     "topics": [
      3
     ],
     "data": {
      "notice_at": 1797383858,
      "unpublished": [
       3,
       1
      ]
     }
    },
    {
     "name": "scope_revealed",
     "txHash": "678e6296ede0697a8ab462029fdddb6d5ca5ddab6cfc40bde12c76afda713b0d",
     "ledger": 6272116,
     "closedAt": "2026-12-16T01:23:53Z",
     "topics": [
      1
     ],
     "data": {
      "items": 1
     }
    },
    {
     "name": "delivery_published",
     "txHash": "2379a34f6f34bfd26a68c682a1d99bdbce70fa8ccbb7b430fe89dd21f70752c5",
     "ledger": 6272117,
     "closedAt": "2026-12-16T01:23:58Z",
     "topics": [
      1
     ],
     "data": {
      "guardian": 1,
      "items": 1,
      "violations": 0
     }
    },
    {
     "name": "scope_violation",
     "txHash": "8662163cf7fd79f6d474a5622e38ea7e631864d150660345fcc95417f33c5efa",
     "ledger": 6272118,
     "closedAt": "2026-12-16T01:24:03Z",
     "topics": [
      1
     ],
     "data": {
      "event": {
       "event_index": 0,
       "tx_hash": "bb583bb11b7073b4fa50c98b170cc65084b1ce8f424f6b03a32aa86b430eb272"
      },
      "guardian": 2,
      "kind": [
       "OutOfScope"
      ],
      "slot": 1
     }
    },
    {
     "name": "guardian_suspended",
     "txHash": "8662163cf7fd79f6d474a5622e38ea7e631864d150660345fcc95417f33c5efa",
     "ledger": 6272118,
     "closedAt": "2026-12-16T01:24:03Z",
     "topics": [
      2
     ],
     "data": {
      "warrant": 1
     }
    },
    {
     "name": "delivery_published",
     "txHash": "8662163cf7fd79f6d474a5622e38ea7e631864d150660345fcc95417f33c5efa",
     "ledger": 6272118,
     "closedAt": "2026-12-16T01:24:03Z",
     "topics": [
      1
     ],
     "data": {
      "guardian": 2,
      "items": 2,
      "violations": 1
     }
    },
    {
     "name": "item_checked",
     "txHash": "b5dffceb2ad163f04aa34a20be12301dd1b74ac82a8993f8770ecc6d4371a3d3",
     "ledger": 6272120,
     "closedAt": "2026-12-16T01:24:13Z",
     "topics": [
      1
     ],
     "data": {
      "guardian": 1,
      "slot": 0,
      "valid": true
     }
    },
    {
     "name": "scope_violation",
     "txHash": "240c0ad3c8ec132fb9b489d9f74b944a1d70b5b0b8f4f35cd3fb435661e34ed3",
     "ledger": 6272122,
     "closedAt": "2026-12-16T01:24:23Z",
     "topics": [
      1
     ],
     "data": {
      "event": {
       "event_index": 0,
       "tx_hash": "58ff8528407385f0ef036616a34234de08ecc7cc980267089604101a0da264cf"
      },
      "guardian": 2,
      "kind": [
       "BadProof"
      ],
      "slot": 0
     }
    },
    {
     "name": "item_checked",
     "txHash": "240c0ad3c8ec132fb9b489d9f74b944a1d70b5b0b8f4f35cd3fb435661e34ed3",
     "ledger": 6272122,
     "closedAt": "2026-12-16T01:24:23Z",
     "topics": [
      1
     ],
     "data": {
      "guardian": 2,
      "slot": 0,
      "valid": false
     }
    }
   ],
   "gaps": [
    "the reads of this build have older shapes than the verifier's (expected a struct): the page shows its trail and the fields it can pick"
   ]
  },
  "CA5DGMUEXROFKU52SPAPXDVHXDPEBXM6EJW27MWNCZGIHNLB6P5WNFFN": {
   "contract": "CA5DGMUEXROFKU52SPAPXDVHXDPEBXM6EJW27MWNCZGIHNLB6P5WNFFN",
   "readAt": {
    "ledger": 6301779,
    "ledgerTime": 1797532549,
    "iso": "2026-12-17T18:35:49.000Z"
   },
   "wasmSha256": "7b53113901c88d7514cd7c92a3801deb8e81164e1bbe68bc0f277072d95eabc2",
   "liveUntilLedger": 6787714,
   "eventsFrom": 6163581,
   "format": "older",
   "mode": "V080",
   "older": {
    "registry": "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU",
    "auditorId": 5,
    "profileName": "transparency",
    "publicTrail": true,
    "grace": 60,
    "guardians": [
     {
      "index": 1,
      "address": "GAGMUBDUTR26OZJOHXHMAUPA4LD2JLN33N57QJIUEFDKRQO5GLIBOWUL",
      "suspended": false,
      "suspendedIn": null
     },
     {
      "index": 2,
      "address": "GB4KM6J7HSBLXGHHUFF3NDAKNEC7S47MANDTGNTML7OGMQ7JGQXYVD6M",
      "suspended": false,
      "suspendedIn": null
     },
     {
      "index": 3,
      "address": "GCRFLX5AB3CXCIQSVANEFWOQYXD6IJJ7SX246ZB3NF7WLJMQVO6EXX75",
      "suspended": false,
      "suspendedIn": null
     }
    ],
    "groupKey": "0721097501e927804aa65e2d3a8174cc7ad5de1f27ce142ce52151903072b9e20ebeeab5fce8f6e8187a151e20bc264c56242d1f5c760720f0384fba528ae3b8",
    "registryKey": "09f391a40a71b18866d82957c9bcc2126c6c3d0aa972d9281928a9f6add87b7819661c8fe07f8bcf62f462f66bc86e828492a6922753a59cb61b8dc05e757280",
    "warrants": [
     {
      "id": 1,
      "authority": "GATFV2ZJBXLJEMBARFGN2LXM7NTTFY3YD3VR3GP2GPKCX53IXBZGT3GM",
      "scopeHash": "b0e2bd4eae1161768db8991086fed069fb464023156ae23cebab869764c7aaf6",
      "legalBasisHash": "199262eb25dec0e96b136b11370b442533dd0ac96aa7209a5fac2287660b7dd9",
      "openedAt": 1797370403,
      "expiresAt": 1797370693,
      "noticeAt": 1797370723,
      "originalNoticeAt": 1797370723,
      "approvals": [
       2,
       1
      ],
      "rejections": [],
      "decision": "Approved",
      "delivered": [
       1,
       2
      ],
      "published": [
       1,
       2
      ],
      "revealedAt": 1797370738,
      "lateFlaggedAt": null,
      "state": "Published",
      "violations": []
     },
     {
      "id": 2,
      "authority": "GATFV2ZJBXLJEMBARFGN2LXM7NTTFY3YD3VR3GP2GPKCX53IXBZGT3GM",
      "scopeHash": "a11e9100252845d75bdba8dd85196d5cc085319a1b80e666cec5849fa6ba731f",
      "legalBasisHash": "fcbe938994d479c18c6dc056f3a7875e6185a0dcf5ffce4f4167f76296946a6a",
      "openedAt": 1797370413,
      "expiresAt": 1797370823,
      "noticeAt": 1797370853,
      "originalNoticeAt": 1797370853,
      "approvals": [
       1,
       3
      ],
      "rejections": [],
      "decision": "Approved",
      "delivered": [
       1,
       3
      ],
      "published": [
       1,
       3
      ],
      "revealedAt": 1797370943,
      "lateFlaggedAt": 1797370933,
      "state": "Published",
      "violations": []
     },
     {
      "id": 3,
      "authority": "GATFV2ZJBXLJEMBARFGN2LXM7NTTFY3YD3VR3GP2GPKCX53IXBZGT3GM",
      "scopeHash": "9effe7d3e8d1812abd631010ba2d3906a6dc214be5f0b178b2cfa88630d4b452",
      "legalBasisHash": "5ddf8d2346a38f50b665fdd5a00e903db8ff4c328cf8da8cc48a11855b8c491a",
      "openedAt": 1797370423,
      "expiresAt": 1797370863,
      "noticeAt": 1797370893,
      "originalNoticeAt": 1797370893,
      "approvals": [],
      "rejections": [
       2,
       3
      ],
      "decision": "Rejected",
      "delivered": [],
      "published": [],
      "revealedAt": null,
      "lateFlaggedAt": null,
      "state": "Rejected",
      "violations": []
     },
     {
      "id": 4,
      "authority": "GATFV2ZJBXLJEMBARFGN2LXM7NTTFY3YD3VR3GP2GPKCX53IXBZGT3GM",
      "scopeHash": "445c6cc4a52d3f1e0a3c7f623edfedfcc2c8231ba4c4b6f43426a4e88468da8c",
      "legalBasisHash": "c83d87aaac6dea8a118a472b7308d371ba7c33ad6028fc49581078f9e8c5d9fc",
      "openedAt": 1797371298,
      "expiresAt": 1797371558,
      "noticeAt": 1797371588,
      "originalNoticeAt": 1797371588,
      "approvals": [
       1
      ],
      "rejections": [],
      "decision": "Pending",
      "delivered": [],
      "published": [],
      "revealedAt": null,
      "lateFlaggedAt": null,
      "state": "Expired",
      "violations": []
     },
     {
      "id": 5,
      "authority": "GATFV2ZJBXLJEMBARFGN2LXM7NTTFY3YD3VR3GP2GPKCX53IXBZGT3GM",
      "scopeHash": "a332b1671e6f3793d6220c48c7c9ddfef73672eff91519bfdcc8cc4174a0021f",
      "legalBasisHash": "875b7104502ac85611a621661c5b06eee365c8d20bef8bcdd440be05577848cf",
      "openedAt": 1797371923,
      "expiresAt": 1797372188,
      "noticeAt": 1797372218,
      "originalNoticeAt": 1797372218,
      "approvals": [
       1,
       2
      ],
      "rejections": [],
      "decision": "Approved",
      "delivered": [
       2,
       1
      ],
      "published": [
       2,
       1
      ],
      "revealedAt": 1797372233,
      "lateFlaggedAt": null,
      "state": "Published",
      "violations": []
     }
    ]
   },
   "events": [
    {
     "name": "dkg_round1",
     "txHash": "40ff5a581072bfa0d2756b7e4f22f64d9f76a2de0839deaee1f44308902d338f",
     "ledger": 6269319,
     "closedAt": "2026-12-15T21:30:48Z",
     "topics": [
      1,
      3
     ],
     "data": {
      "a0": "1e75a2c8f8618e09152a44e6b9a4be9b3ab09c8aa85c9588e3b66f11a3c765b50897781b548d469ae8adcf4554a3aa8504e7b45695537b9e7e11cfd252ea6d32",
      "a1": "0df0878b6027f64da3a74c953b8094fb488a82fbcabc272780afd5b176ee799b121c586d63bed779ae543b8ffdd721331cdf5584a06149348a7161485b71ce7b",
      "pok": "18c88a0ca8263347879e331f8292c75d02c8f33a3df0f6ca2c9da6a33ed962c71b4baa226c368daf731abe1581c4d7e9"
     }
    },
    {
     "name": "dkg_round1",
     "txHash": "c6334f29038cf58dbbfbd5d3a2bb716d70b1b85b1d85d91a9c17192d35bb7206",
     "ledger": 6269320,
     "closedAt": "2026-12-15T21:30:53Z",
     "topics": [
      1,
      2
     ],
     "data": {
      "a0": "157f765d16bb6c00636c9ede8980b63e9888a709b9e60a00aad6f531a110f5b1242eb6f583debb7b218ec54ac3b17894f294230e5efbd5f1897035bb0039844f",
      "a1": "1b21cd0f7f3abbc607fce9d0388d22717771db62404b290d95718d48012313c9291b9a68a002725c2e257674607a10e0976f53c6e33ab57ae209c492f8c60465",
      "pok": "7d418ed8fc41f3c3ae4245cffd28e0c1162db8a4dd5f86c0118ea17191b619a51a23320b66d15fc086bcbd927e2d9a7c"
     }
    },
    {
     "name": "dkg_round1",
     "txHash": "674421b5d9fcb05e83759ebe80ba0ef07e82be9dcc1f90a18edf080df56143f1",
     "ledger": 6269323,
     "closedAt": "2026-12-15T21:31:08Z",
     "topics": [
      1,
      1
     ],
     "data": {
      "a0": "019713c924bb04d0244d71c8a1b4cd2baa1db39353cf20ff79e090ca02ab456f0d565d6840efaafb53037176d7dbfa31aae99afe67a9b5fa88842bdee809bbaf",
      "a1": "16ac50c00fdb4c26aa0cf5df9cc8961392445cc964d9c09050b00dfda3c7cd65159f149655280768dcb08424e9daf01d84257ca6dcc81ffca717f2a8da2e93de",
      "pok": "a7e41fd5710ef39296ad939ea688d86b017554c5e518e988d952b2edfe209940f1ccd755e092740ca43a6ef0b5850904"
     }
    },
    {
     "name": "dkg_round2",
     "txHash": "76a5f438aec90e381ed0d8b0eca9716a9d2f45bc76e2ada3aa70bef69947b860",
     "ledger": 6269324,
     "closedAt": "2026-12-15T21:31:13Z",
     "topics": [
      1,
      3
     ],
     "data": {
      "shares": [
       {
        "ciphertext": "7e21de9bbb9cafe4bf7aa5635ef80681225d4ef9ddcf058963bead9ce350373db4f7b3a137456ac519c7b0d1c889193b3480868ff42e3edec4c7b0f0c941ffb6addf0694a56b9dc7827f1fbb19546250f299222fcd496b50f15e7a16",
        "to": 1
       },
       {
        "ciphertext": "3741a55e97d937dd7e3364b47a30ba42bd132f061aa96050ac1a90deab28564af9d8bbd8ae527b2ac3cd73ce64096708d29edd1ea3cb6454865ee4048aa0f754f88d7f7ab590ee3a34c2eb4a3fa8dcaaf977b6720638dec01b002523",
        "to": 2
       }
      ]
     }
    },
    {
     "name": "dkg_round2",
     "txHash": "7a4db57e42a50165eb6e5041af53b85d7113204feece88dd57af255b0dcab0e8",
     "ledger": 6269325,
     "closedAt": "2026-12-15T21:31:18Z",
     "topics": [
      1,
      2
     ],
     "data": {
      "shares": [
       {
        "ciphertext": "28a01b3465b29bbaf4e4d07e52d3566426a55b56cae406264388a3df82deed0c3bd9d570791f2fb09acf53fd8e5b9ca8b998a59a36bbe31590d388ccf887906b7e9c3b8437331f8310c84794c1d01d66cf6993572a2dbecc01300dca",
        "to": 1
       },
       {
        "ciphertext": "0ae586f39ef3102128624460ac0d9d787bc709580d3de6d7330ad332400dfa10cde8a74ee73f162ae7e7ab55cf1e35eaf5a3eb9c7da2f1e2633c13d8ce22eba1a32e939c21974c2739c05fa73e0f5f0e9a824a557e88f2cf23a40685",
        "to": 3
       }
      ]
     }
    },
    {
     "name": "dkg_round2",
     "txHash": "1a42464d2d978fd3809e4491fa897a568d77897d35f7e592d87afcef52656a3f",
     "ledger": 6269328,
     "closedAt": "2026-12-15T21:31:33Z",
     "topics": [
      1,
      1
     ],
     "data": {
      "shares": [
       {
        "ciphertext": "2a8834eeed74eac16e94589044e9cbd6a00a1324ea718cbbd6a3389bfab7060a44a5ed4584a3289adf7497e895aaadd283b4623e3cccbfa3f0e803e92fe2a860a9f6f997d4eb8cabd384d24ff7517cc8ae6e4665c27d977f6d4ddd6b",
        "to": 2
       },
       {
        "ciphertext": "1d19a34c61ac042c534609559c34a0122cd2ecaa9e3d4e1dcf788fa21287314fdbce45a0fff089dffc006cdb97bfaa6e15680642ec0727b8b61251bcf40bd74a5fc202a12ffedfb1ad939f2c387a64ca4c1267655498050946419986",
        "to": 3
       }
      ]
     }
    },
    {
     "name": "dkg_confirmed",
     "txHash": "2d1c4d82226be2fbfce948ff8b7e2a47f4933c7e64a2c11dc2547e3d2f2cc52c",
     "ledger": 6269329,
     "closedAt": "2026-12-15T21:31:38Z",
     "topics": [
      1,
      3
     ],
     "data": {}
    },
    {
     "name": "dkg_confirmed",
     "txHash": "c558b09e7f9fc17ead1f9b61bf619b637e866f2ab509aa0a8aec87f072fdc657",
     "ledger": 6269330,
     "closedAt": "2026-12-15T21:31:43Z",
     "topics": [
      1,
      2
     ],
     "data": {}
    },
    {
     "name": "dkg_confirmed",
     "txHash": "f491c153ebc2338b5ced823d7ff2769f42a55324d7c0d314022434d6848a1d26",
     "ledger": 6269332,
     "closedAt": "2026-12-15T21:31:53Z",
     "topics": [
      1,
      1
     ],
     "data": {}
    },
    {
     "name": "key_set",
     "txHash": "f491c153ebc2338b5ced823d7ff2769f42a55324d7c0d314022434d6848a1d26",
     "ledger": 6269332,
     "closedAt": "2026-12-15T21:31:53Z",
     "topics": [
      1
     ],
     "data": {
      "auditor_id": 5,
      "key": "0721097501e927804aa65e2d3a8174cc7ad5de1f27ce142ce52151903072b9e20ebeeab5fce8f6e8187a151e20bc264c56242d1f5c760720f0384fba528ae3b8",
      "rotated": true
     }
    },
    {
     "name": "authority_proposed",
     "txHash": "d90c0befd3d8b1a600dd65b89eae055b7000eb2dd323a002dceb92e4df06c5f3",
     "ledger": 6269348,
     "closedAt": "2026-12-15T21:33:13Z",
     "topics": [
      "GATFV2ZJBXLJEMBARFGN2LXM7NTTFY3YD3VR3GP2GPKCX53IXBZGT3GM"
     ],
     "data": {
      "key": "2b302f6a3a2fa5d7a9d5d22712534904a7e386ce9db5213fd841d108357a4e681d0c2a3608438fa7ea2426e239d45832cc53d935df7aebe4deddd0a9964e4860",
      "label_hash": "618e6e31791b8ff5e7a1645aacdd257d041f57c9e6baa7ee7f02a1d8bd4a4a3c",
      "x25519": "113968528aced47cbee2d1e0e7bc2595ccbc3f2897a519bc46a6aa0af555d93f"
     }
    },
    {
     "name": "warrant_opened",
     "txHash": "e08cfe7724c6263492a43785bb1f23c25a0106201708053b2d72e055aa483a22",
     "ledger": 6269350,
     "closedAt": "2026-12-15T21:33:23Z",
     "topics": [
      1
     ],
     "data": {
      "authority": "GATFV2ZJBXLJEMBARFGN2LXM7NTTFY3YD3VR3GP2GPKCX53IXBZGT3GM",
      "expires_at": 1797370693,
      "legal_basis_hash": "199262eb25dec0e96b136b11370b442533dd0ac96aa7209a5fac2287660b7dd9",
      "notice_at": 1797370723,
      "scope_hash": "b0e2bd4eae1161768db8991086fed069fb464023156ae23cebab869764c7aaf6"
     }
    },
    {
     "name": "warrant_opened",
     "txHash": "12b661b026d364a44a08cf7f9e78319a6b9765fa087bf7600579f9c41456724f",
     "ledger": 6269352,
     "closedAt": "2026-12-15T21:33:33Z",
     "topics": [
      2
     ],
     "data": {
      "authority": "GATFV2ZJBXLJEMBARFGN2LXM7NTTFY3YD3VR3GP2GPKCX53IXBZGT3GM",
      "expires_at": 1797370823,
      "legal_basis_hash": "fcbe938994d479c18c6dc056f3a7875e6185a0dcf5ffce4f4167f76296946a6a",
      "notice_at": 1797370853,
      "scope_hash": "a11e9100252845d75bdba8dd85196d5cc085319a1b80e666cec5849fa6ba731f"
     }
    },
    {
     "name": "warrant_opened",
     "txHash": "2627f6d47c4c113cb76c3b5538ab7da1f69d76cf36b3d5437f58202808494216",
     "ledger": 6269354,
     "closedAt": "2026-12-15T21:33:43Z",
     "topics": [
      3
     ],
     "data": {
      "authority": "GATFV2ZJBXLJEMBARFGN2LXM7NTTFY3YD3VR3GP2GPKCX53IXBZGT3GM",
      "expires_at": 1797370863,
      "legal_basis_hash": "5ddf8d2346a38f50b665fdd5a00e903db8ff4c328cf8da8cc48a11855b8c491a",
      "notice_at": 1797370893,
      "scope_hash": "9effe7d3e8d1812abd631010ba2d3906a6dc214be5f0b178b2cfa88630d4b452"
     }
    },
    {
     "name": "authority_approval",
     "txHash": "09c806aa16ab0858e6c1914bdc403daf180f7be04909367275ab3c9e22b30085",
     "ledger": 6269356,
     "closedAt": "2026-12-15T21:33:53Z",
     "topics": [
      "GATFV2ZJBXLJEMBARFGN2LXM7NTTFY3YD3VR3GP2GPKCX53IXBZGT3GM"
     ],
     "data": {
      "guardian": 2
     }
    },
    {
     "name": "authority_approval",
     "txHash": "38ac4c68f9ba38003e19b3dbfa76e2f4f8b42378920d04980060ccad4943c662",
     "ledger": 6269357,
     "closedAt": "2026-12-15T21:33:58Z",
     "topics": [
      "GATFV2ZJBXLJEMBARFGN2LXM7NTTFY3YD3VR3GP2GPKCX53IXBZGT3GM"
     ],
     "data": {
      "guardian": 1
     }
    },
    {
     "name": "authority_active",
     "txHash": "38ac4c68f9ba38003e19b3dbfa76e2f4f8b42378920d04980060ccad4943c662",
     "ledger": 6269357,
     "closedAt": "2026-12-15T21:33:58Z",
     "topics": [
      "GATFV2ZJBXLJEMBARFGN2LXM7NTTFY3YD3VR3GP2GPKCX53IXBZGT3GM"
     ],
     "data": {
      "approvers": [
       2,
       1
      ]
     }
    },
    {
     "name": "warrant_vote",
     "txHash": "99f6f745471ec956e0f854fd3ec46a9f96de815e8d96196642710c3b7e66c9b2",
     "ledger": 6269357,
     "closedAt": "2026-12-15T21:33:58Z",
     "topics": [
      1
     ],
     "data": {
      "approve": true,
      "guardian": 2
     }
    },
    {
     "name": "warrant_vote",
     "txHash": "46e15dc5dd3ae3f7bada102215109493392144991cdca79196df68ce7381d776",
     "ledger": 6269358,
     "closedAt": "2026-12-15T21:34:03Z",
     "topics": [
      1
     ],
     "data": {
      "approve": true,
      "guardian": 1
     }
    },
    {
     "name": "warrant_approved",
     "txHash": "46e15dc5dd3ae3f7bada102215109493392144991cdca79196df68ce7381d776",
     "ledger": 6269358,
     "closedAt": "2026-12-15T21:34:03Z",
     "topics": [
      1
     ],
     "data": {
      "approvers": [
       2,
       1
      ]
     }
    },
    {
     "name": "delivery_committed",
     "txHash": "c30e82fa3cf9bd8b68f212cf3d5e84c1bfd90e593b99e2749c4383d26e120a02",
     "ledger": 6269359,
     "closedAt": "2026-12-15T21:34:08Z",
     "topics": [
      1
     ],
     "data": {
      "bundle_hash": "7f58d7a14f1dfccd8a9231a6577b2312b7e853d60e70f663921b4c0c29b31ca0",
      "guardian": 1
     }
    },
    {
     "name": "delivery_committed",
     "txHash": "9a9f7fea100ddd4ae204baf6e0bd682570df9a1049bf2e6c0e8458a3168da7b5",
     "ledger": 6269360,
     "closedAt": "2026-12-15T21:34:13Z",
     "topics": [
      1
     ],
     "data": {
      "bundle_hash": "d7f1e2cf89e72eace984ee47794d25bd4d4bf5aad472b6e85a2b4925a5f3ef5b",
      "guardian": 2
     }
    },
    {
     "name": "warrant_vote",
     "txHash": "1c6d76b86245d72e9ba61e5c9277d0161a08c4ad98ee431bfc3d5aa2b9f0456b",
     "ledger": 6269362,
     "closedAt": "2026-12-15T21:34:23Z",
     "topics": [
      2
     ],
     "data": {
      "approve": true,
      "guardian": 1
     }
    },
    {
     "name": "warrant_vote",
     "txHash": "19a4844fda612b9f223433060ddbd2e44dd45e285d7c92cfc5b110293918578f",
     "ledger": 6269364,
     "closedAt": "2026-12-15T21:34:33Z",
     "topics": [
      2
     ],
     "data": {
      "approve": true,
      "guardian": 3
     }
    },
    {
     "name": "warrant_approved",
     "txHash": "19a4844fda612b9f223433060ddbd2e44dd45e285d7c92cfc5b110293918578f",
     "ledger": 6269364,
     "closedAt": "2026-12-15T21:34:33Z",
     "topics": [
      2
     ],
     "data": {
      "approvers": [
       1,
       3
      ]
     }
    },
    {
     "name": "delivery_committed",
     "txHash": "d81c74b0d33ee9bdf083d32009f56519ba6502bb507a8e5174ce6b1a4aa9343d",
     "ledger": 6269365,
     "closedAt": "2026-12-15T21:34:38Z",
     "topics": [
      2
     ],
     "data": {
      "bundle_hash": "25b15dd4f8fba8e8318683c11ec9bec1f74c0c03e0859f7b6439d5bacd4367a1",
      "guardian": 1
     }
    },
    {
     "name": "delivery_committed",
     "txHash": "782f285e52f19c98ca3655261a413076d20531c3c09c2dae52a85275e0b9685e",
     "ledger": 6269366,
     "closedAt": "2026-12-15T21:34:43Z",
     "topics": [
      2
     ],
     "data": {
      "bundle_hash": "1e7e9f98c05f7f00ba870977279ccd627a0a1e1b581d9a39ad2868cc8f3bf110",
      "guardian": 3
     }
    },
    {
     "name": "warrant_vote",
     "txHash": "917541fc1dc83ab988e73ac5ab478a7fa8dc1d51b2475e72ecbd845837d5c1bd",
     "ledger": 6269367,
     "closedAt": "2026-12-15T21:34:48Z",
     "topics": [
      3
     ],
     "data": {
      "approve": false,
      "guardian": 2
     }
    },
    {
     "name": "warrant_vote",
     "txHash": "a141e767d8c7f44387733e1fdf03d83a737328ccf7efab5cfa674117326e4c8b",
     "ledger": 6269368,
     "closedAt": "2026-12-15T21:34:53Z",
     "topics": [
      3
     ],
     "data": {
      "approve": false,
      "guardian": 3
     }
    },
    {
     "name": "warrant_rejected",
     "txHash": "a141e767d8c7f44387733e1fdf03d83a737328ccf7efab5cfa674117326e4c8b",
     "ledger": 6269368,
     "closedAt": "2026-12-15T21:34:53Z",
     "topics": [
      3
     ],
     "data": {
      "rejecters": [
       2,
       3
      ]
     }
    },
    {
     "name": "scope_revealed",
     "txHash": "dadf547c315107e3296ad0e3e6139c9cbea94aa858a9d799f22e55c234626713",
     "ledger": 6269417,
     "closedAt": "2026-12-15T21:38:58Z",
     "topics": [
      1
     ],
     "data": {
      "items": 1
     }
    },
    {
     "name": "delivery_published",
     "txHash": "07b06000fe4e753cd396bb4cb3c9fe194d4a34d0cd78719df9ebf2e55f10aa35",
     "ledger": 6269418,
     "closedAt": "2026-12-15T21:39:03Z",
     "topics": [
      1
     ],
     "data": {
      "guardian": 1,
      "items": 1,
      "violations": 0
     }
    },
    {
     "name": "delivery_published",
     "txHash": "d37ad4f3e324becdd451cd08857280d0c0cfc3874fe2c18ff563722408602cb8",
     "ledger": 6269419,
     "closedAt": "2026-12-15T21:39:08Z",
     "topics": [
      1
     ],
     "data": {
      "guardian": 2,
      "items": 1,
      "violations": 0
     }
    },
    {
     "name": "warrant_late",
     "txHash": "d41541a55f1a55d30fe2fa60df4963da61e6a2459aff61e19359dc05e5ea6fdc",
     "ledger": 6269456,
     "closedAt": "2026-12-15T21:42:13Z",
     "topics": [
      2
     ],
     "data": {
      "notice_at": 1797370853,
      "unpublished": [
       1,
       3
      ]
     }
    },
    {
     "name": "scope_revealed",
     "txHash": "e715437b6f8ecdd127add13e3c2547b5aeb037b20ef53e39088652b19c0e25d8",
     "ledger": 6269458,
     "closedAt": "2026-12-15T21:42:23Z",
     "topics": [
      2
     ],
     "data": {
      "items": 1
     }
    },
    {
     "name": "delivery_published",
     "txHash": "283fba4b49f53558bae56cb26fd79c132f707a840d83d6931040c9947a5b72e2",
     "ledger": 6269459,
     "closedAt": "2026-12-15T21:42:28Z",
     "topics": [
      2
     ],
     "data": {
      "guardian": 1,
      "items": 1,
      "violations": 0
     }
    },
    {
     "name": "delivery_published",
     "txHash": "ba07234f68761f46eaaf79065a7a7a040f66d3b3bd0271b707d7b05780f924a0",
     "ledger": 6269460,
     "closedAt": "2026-12-15T21:42:33Z",
     "topics": [
      2
     ],
     "data": {
      "guardian": 3,
      "items": 1,
      "violations": 0
     }
    },
    {
     "name": "warrant_opened",
     "txHash": "ab279cbee8766f30a6aebe552a52ddbf8807d9187863dc34c77d101f31ffacc1",
     "ledger": 6269529,
     "closedAt": "2026-12-15T21:48:18Z",
     "topics": [
      4
     ],
     "data": {
      "authority": "GATFV2ZJBXLJEMBARFGN2LXM7NTTFY3YD3VR3GP2GPKCX53IXBZGT3GM",
      "expires_at": 1797371558,
      "legal_basis_hash": "c83d87aaac6dea8a118a472b7308d371ba7c33ad6028fc49581078f9e8c5d9fc",
      "notice_at": 1797371588,
      "scope_hash": "445c6cc4a52d3f1e0a3c7f623edfedfcc2c8231ba4c4b6f43426a4e88468da8c"
     }
    },
    {
     "name": "warrant_vote",
     "txHash": "02679e02e06fe2088942e71db0dc296a7f2bb86d388e61e824f3e0f99ec7ada2",
     "ledger": 6269536,
     "closedAt": "2026-12-15T21:48:53Z",
     "topics": [
      4
     ],
     "data": {
      "approve": true,
      "guardian": 1
     }
    },
    {
     "name": "warrant_opened",
     "txHash": "c5fba7b9d3d4ef50a43e759f65393947cff21da229dcbfb9e9426f8f9e164f1b",
     "ledger": 6269654,
     "closedAt": "2026-12-15T21:58:43Z",
     "topics": [
      5
     ],
     "data": {
      "authority": "GATFV2ZJBXLJEMBARFGN2LXM7NTTFY3YD3VR3GP2GPKCX53IXBZGT3GM",
      "expires_at": 1797372188,
      "legal_basis_hash": "875b7104502ac85611a621661c5b06eee365c8d20bef8bcdd440be05577848cf",
      "notice_at": 1797372218,
      "scope_hash": "a332b1671e6f3793d6220c48c7c9ddfef73672eff91519bfdcc8cc4174a0021f"
     }
    },
    {
     "name": "warrant_vote",
     "txHash": "2f193836dcf7dc97eb4d27ca938912c547f42c4f64e595e13227553511f71be3",
     "ledger": 6269659,
     "closedAt": "2026-12-15T21:59:08Z",
     "topics": [
      5
     ],
     "data": {
      "approve": true,
      "guardian": 1
     }
    },
    {
     "name": "warrant_vote",
     "txHash": "fa22959bd3c96608a0e39120b2abae96997dae751debc56cfd88041e6b449b9a",
     "ledger": 6269661,
     "closedAt": "2026-12-15T21:59:18Z",
     "topics": [
      5
     ],
     "data": {
      "approve": true,
      "guardian": 2
     }
    },
    {
     "name": "warrant_approved",
     "txHash": "fa22959bd3c96608a0e39120b2abae96997dae751debc56cfd88041e6b449b9a",
     "ledger": 6269661,
     "closedAt": "2026-12-15T21:59:18Z",
     "topics": [
      5
     ],
     "data": {
      "approvers": [
       1,
       2
      ]
     }
    },
    {
     "name": "delivery_committed",
     "txHash": "c79735f5785e36d56307656b8ba0e46b229cc13ff28a2dc700a072915b1b3d5f",
     "ledger": 6269662,
     "closedAt": "2026-12-15T21:59:23Z",
     "topics": [
      5
     ],
     "data": {
      "bundle_hash": "6a28023910b91d252374d9f6f284a2943e09d6b4f6162009115d54dcb008d545",
      "guardian": 2
     }
    },
    {
     "name": "delivery_committed",
     "txHash": "3c868079e58a90d6312f3e623eeed39259ecaf68d6415cf365bde897d7ec4a15",
     "ledger": 6269664,
     "closedAt": "2026-12-15T21:59:33Z",
     "topics": [
      5
     ],
     "data": {
      "bundle_hash": "0144fe6f3c8f5f01252d790e0b8add8592c7047befcff704fb0c8af855c6b183",
      "guardian": 1
     }
    },
    {
     "name": "scope_revealed",
     "txHash": "0305036c868ff09cc9a60a0b31b569120c49520f581a723824a991d1735fa310",
     "ledger": 6269716,
     "closedAt": "2026-12-15T22:03:53Z",
     "topics": [
      5
     ],
     "data": {
      "items": 1
     }
    },
    {
     "name": "delivery_published",
     "txHash": "797b24a559510a1f1a48d4a1450a42f4d2dfc7b2123f88365809b34b2d1b4fb2",
     "ledger": 6269717,
     "closedAt": "2026-12-15T22:03:58Z",
     "topics": [
      5
     ],
     "data": {
      "guardian": 2,
      "items": 1,
      "violations": 0
     }
    },
    {
     "name": "delivery_published",
     "txHash": "0c686db77a13da7dbecce918831ecf711da3e8ad20baa89b58869c68617fb9e6",
     "ledger": 6269718,
     "closedAt": "2026-12-15T22:04:03Z",
     "topics": [
      5
     ],
     "data": {
      "guardian": 1,
      "items": 1,
      "violations": 0
     }
    }
   ],
   "gaps": [
    "the reads of this build have older shapes than the verifier's (expected a struct): the page shows its trail and the fields it can pick"
   ]
  },
  "CAN3VAOH5HXDZZVJRDNJLRWC3G6THOFPAULBQTFYJYUKEGF75KP36TLF": {
   "contract": "CAN3VAOH5HXDZZVJRDNJLRWC3G6THOFPAULBQTFYJYUKEGF75KP36TLF",
   "readAt": {
    "ledger": 6301780,
    "ledgerTime": 1797532554,
    "iso": "2026-12-17T18:35:54.000Z"
   },
   "wasmSha256": "7b53113901c88d7514cd7c92a3801deb8e81164e1bbe68bc0f277072d95eabc2",
   "liveUntilLedger": 6787102,
   "eventsFrom": 6163581,
   "format": "older",
   "mode": "V080",
   "older": {
    "registry": "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU",
    "auditorId": 3,
    "profileName": "transparency",
    "publicTrail": true,
    "grace": 60,
    "guardians": [
     {
      "index": 1,
      "address": "GCCGIOBC6VPPR4PX3LERCMGWO2PLOA7AK7LYKCKRPFKUT75FBBRE6XOS",
      "suspended": false,
      "suspendedIn": null
     },
     {
      "index": 2,
      "address": "GCBUK5RNQJCVC6YDOCRGICLP3DFDCGWJF2DCQOVGRJYQHAWTVQD2M3BH",
      "suspended": true,
      "suspendedIn": 2
     },
     {
      "index": 3,
      "address": "GDM4WA5DZDMAS2IXW5RDXE4QCXYE5HRD6XUZTQOSXYKWBCUY53D2R66K",
      "suspended": false,
      "suspendedIn": null
     }
    ],
    "groupKey": "1861755c2c1ff8327211c8736eed3719306502a8e9c83e42a7d492f7f6d227e8250e6f1505fec8b617eb34f6cbb548a0c2dc31c73c7d280e92c8420818556452",
    "registryKey": "1861755c2c1ff8327211c8736eed3719306502a8e9c83e42a7d492f7f6d227e8250e6f1505fec8b617eb34f6cbb548a0c2dc31c73c7d280e92c8420818556452",
    "warrants": [
     {
      "id": 1,
      "authority": "GDTIPNSGASMIFLIWBYW7EETWOUAJJ55242O5TBPITDVAA47CDSYG6LVL",
      "scopeHash": "b6715af9c3193dab053be69f662307a0479229193ad356efbbf27f9be1af64fd",
      "legalBasisHash": "3ad5b5e19f484ac39ca33fde67dbdce7fca0f07d1bc2538fa873b5031c818a64",
      "openedAt": 1797367243,
      "expiresAt": 1797367435,
      "noticeAt": 1797367475,
      "originalNoticeAt": 1797367475,
      "approvals": [
       1,
       2
      ],
      "rejections": [],
      "decision": "Approved",
      "delivered": [
       1,
       2
      ],
      "published": [
       1,
       2
      ],
      "revealedAt": 1797367488,
      "lateFlaggedAt": null,
      "state": "Published",
      "violations": []
     },
     {
      "id": 2,
      "authority": "GDTIPNSGASMIFLIWBYW7EETWOUAJJ55242O5TBPITDVAA47CDSYG6LVL",
      "scopeHash": "99c5dfc96fcd9dc60c1943ccfa3d666cdf55b74a02ff7921165b3f745dff7423",
      "legalBasisHash": "3ad5b5e19f484ac39ca33fde67dbdce7fca0f07d1bc2538fa873b5031c818a64",
      "openedAt": 1797367248,
      "expiresAt": 1797367435,
      "noticeAt": 1797367475,
      "originalNoticeAt": 1797367475,
      "approvals": [
       1,
       2
      ],
      "rejections": [],
      "decision": "Approved",
      "delivered": [
       1,
       2
      ],
      "published": [
       1,
       2
      ],
      "revealedAt": 1797367553,
      "lateFlaggedAt": 1797367548,
      "state": "Published",
      "violations": [
       {
        "guardian": 2,
        "kind": "WrongPoint",
        "event": {
         "txHash": "88208ee2795276fa8c33514e1cff47c041e4cae9316cf0dd67f9e9e1aa945801",
         "eventIndex": 0
        },
        "slot": 0,
        "recordedAt": 1797367563
       }
      ]
     }
    ]
   },
   "events": [
    {
     "name": "dkg_round1",
     "txHash": "b099a8061fbbb5356f8b7163fba5b12e8a84235df99436f70a6075d021093077",
     "ledger": 6268704,
     "closedAt": "2026-12-15T20:39:33Z",
     "topics": [
      1,
      1
     ],
     "data": {
      "a0": "0d1cead2d710735c4d4abf54696ba07f7fdfff17e93e9bbef4b43487687131222a88c0881059883d52558b1cab9557d8e7ad23c7353700082bf7902aa47dcc96",
      "a1": "17a4b6c0caa256a20bef395e85d86ccc9dfcc037d901ed365b0e1809f9426c941961fe627b49ecb628b6eb3d5e2f61e0c793516633d8a0972f531abb94faf641",
      "pok": "57e89ed5beaa114c696dbef98ceb2e57247e9ea282ff858e536c31802ff5c8f15b3823d3e68aeb290559b8d388f054e7"
     }
    },
    {
     "name": "dkg_round1",
     "txHash": "3d46d0db29b9dd1b7524e7c066251cbfa27226de7abf6939fffebfae023dd735",
     "ledger": 6268705,
     "closedAt": "2026-12-15T20:39:38Z",
     "topics": [
      1,
      2
     ],
     "data": {
      "a0": "279a9769c49bdb370c6309311b24db9a143fa91930c0afc9c996eb147b64d3890744a10376b102dc81846b3c6dfc546b764372ec78ac20326323dc2c1954775f",
      "a1": "2257d8dc83ac3e3d0cb95355285372a206fd49a2faa183e910a7ccd135cd56db03ebb4b7af5152c3765828de86e7cf0823ed886f2f7846cf033ca7112da726b3",
      "pok": "9a3c6de117cd15dfea974340c75265170be9fade69018a1a5175b681791297a0ca365b6347f21eddb75f9426703fba7f"
     }
    },
    {
     "name": "dkg_round1",
     "txHash": "30d2126eef853154bfd4672ea0fb49e9a7b8e2d84dedea99f37b7670f3017240",
     "ledger": 6268706,
     "closedAt": "2026-12-15T20:39:43Z",
     "topics": [
      1,
      3
     ],
     "data": {
      "a0": "15ee89a119b53e39cd57841d939e4f72d6e30e07f539258ad22e5803fa6b750b0692576c68b2734a9da86a7cebbfb309b4d62f0c43bd6ec4dd59a1624cf1eaf7",
      "a1": "0e6b790b2ac7850714ffdf6128f581b34500c194eebece8daf1019d8be438fd323ce6ba7060a3ca179d7b4e093df51a5e6c9a68ff8aca83a5e2d49603c79dc81",
      "pok": "e7c87108ce14c1a212f7b7afc151cb8503f3960dc02583af6215024a69981c5eef34af94c40696aaa543c6104e8d0b94"
     }
    },
    {
     "name": "dkg_round2",
     "txHash": "0ead9dfdc81c850290f342ad94f833b5bf93cf912cf806f76d68c45982cb060d",
     "ledger": 6268707,
     "closedAt": "2026-12-15T20:39:48Z",
     "topics": [
      1,
      1
     ],
     "data": {
      "shares": [
       {
        "ciphertext": "d292d49e7d7f69648ff1eaf6c19c02d6cfe5b5bc0cd4d727fdc707a778277776aae6c47256fe4046dbe66a1663e60e8024bbe2107594408afda68c11cd2a48217eb75be0a8bed73ff51c9104eac379c62a77b94e28eefd78a89d7445",
        "to": 2
       },
       {
        "ciphertext": "dea3a5d68e16d06ba0de1ee891ff6845a42ca72153f27d1f6b396e70816e9958106610020af3602f2ff991f5e83e4a575c49876d94482ea1e897ae2836a96fd03e93639c6e999cadf932493596364daed28532d7db3baa4b589e2a76",
        "to": 3
       }
      ]
     }
    },
    {
     "name": "dkg_round2",
     "txHash": "26cb13d45aaf364e72d67d74ee0d4d04751193ebd35b565208891b43ae5f1b44",
     "ledger": 6268708,
     "closedAt": "2026-12-15T20:39:53Z",
     "topics": [
      1,
      2
     ],
     "data": {
      "shares": [
       {
        "ciphertext": "deec7ea8bb3e699ecaa70b4d7fdf5b38c38439d50e5602f86e8f7de62b387f0a7bfbc201af3c1e8364bc08bb03278407c411ec27b2aac7ae696ed073204eaacc287b36163572a54e478f1178d0b2f5fc96b200ffc32da2cbd6a52a2b",
        "to": 1
       },
       {
        "ciphertext": "5d1edf91e1d148fff6a824c5c383a1e0c1acfd45f01378063ef0386e9a5e92170f7926c2e352d55610bdcafb94fa3aa570d0c3c6cd60eea0b4edb4411c8d8a286ba6218e1cbf63e6d87024c00c7e9f732077a8472a7152343ae981b7",
        "to": 3
       }
      ]
     }
    },
    {
     "name": "dkg_round2",
     "txHash": "93a7fbdd0bea0f5c39548a98987d0a917a75902a8f1091d959daa1a0ba7d33e4",
     "ledger": 6268709,
     "closedAt": "2026-12-15T20:39:58Z",
     "topics": [
      1,
      3
     ],
     "data": {
      "shares": [
       {
        "ciphertext": "7cf2ca82b69076a18cf75e6e920c304fac010f80599c79e46ba1d9467552915e57b6e7549be0b444d43bf3fe45bfa5969f2e6769c5708c20d60f1503a0936da12227c5fd128f981ac22bb17595121df03026730003b4a978e495347e",
        "to": 1
       },
       {
        "ciphertext": "78cf0dd00ec31b49f6d618159814e97c9cff27e4b47da46ccfd2e1b96bff5a4fc6455962f009963874f7915dbc558bff79e233a1b1b1b0300895d2c2deebbde9273cff1b7887564cd5e4374383babac9948cd54820795d730bcd5fa5",
        "to": 2
       }
      ]
     }
    },
    {
     "name": "dkg_confirmed",
     "txHash": "50627ab0f98aef7917a235ea8bad9c2c29a3f5ead1e9c071270ad0f2e3e49f9a",
     "ledger": 6268710,
     "closedAt": "2026-12-15T20:40:03Z",
     "topics": [
      1,
      1
     ],
     "data": {}
    },
    {
     "name": "dkg_confirmed",
     "txHash": "309c7b80a0f5a9c23e81915bc13fcb0a65b9003be8dfc920a1f37738df998b8c",
     "ledger": 6268711,
     "closedAt": "2026-12-15T20:40:08Z",
     "topics": [
      1,
      2
     ],
     "data": {}
    },
    {
     "name": "dkg_confirmed",
     "txHash": "6e3f87f9c117359587e18b8587a60cff57c967811a64259769f008de6a6ef766",
     "ledger": 6268712,
     "closedAt": "2026-12-15T20:40:13Z",
     "topics": [
      1,
      3
     ],
     "data": {}
    },
    {
     "name": "key_set",
     "txHash": "6e3f87f9c117359587e18b8587a60cff57c967811a64259769f008de6a6ef766",
     "ledger": 6268712,
     "closedAt": "2026-12-15T20:40:13Z",
     "topics": [
      1
     ],
     "data": {
      "auditor_id": 3,
      "key": "1861755c2c1ff8327211c8736eed3719306502a8e9c83e42a7d492f7f6d227e8250e6f1505fec8b617eb34f6cbb548a0c2dc31c73c7d280e92c8420818556452",
      "rotated": true
     }
    },
    {
     "name": "authority_proposed",
     "txHash": "b55039b43c15392026524d7c4a0bce078d055467c539991222cef51a1ab2d648",
     "ledger": 6268715,
     "closedAt": "2026-12-15T20:40:28Z",
     "topics": [
      "GDTIPNSGASMIFLIWBYW7EETWOUAJJ55242O5TBPITDVAA47CDSYG6LVL"
     ],
     "data": {
      "key": "154d7d5e73c792ed29e0a5d24b7ecb620d626260aad8c6267b7f05e1f3f34ebd217b9a057c381c7aea8a34d210060bfe809589af1f9778f3c124b2f88a2e2070",
      "label_hash": "618e6e31791b8ff5e7a1645aacdd257d041f57c9e6baa7ee7f02a1d8bd4a4a3c",
      "x25519": "a01409e5f06ac35cd4c6c522ae99312b769d5bcb97b43909d0fadbc9b52f6671"
     }
    },
    {
     "name": "authority_approval",
     "txHash": "f8ee8de861e80005531b92516258f1dccba37e85eb4667cecbba38dadc6095eb",
     "ledger": 6268716,
     "closedAt": "2026-12-15T20:40:33Z",
     "topics": [
      "GDTIPNSGASMIFLIWBYW7EETWOUAJJ55242O5TBPITDVAA47CDSYG6LVL"
     ],
     "data": {
      "guardian": 1
     }
    },
    {
     "name": "authority_approval",
     "txHash": "86804ad2d25fea99afa320442517af32ad73dfce3163b00940221411f9a139ae",
     "ledger": 6268717,
     "closedAt": "2026-12-15T20:40:38Z",
     "topics": [
      "GDTIPNSGASMIFLIWBYW7EETWOUAJJ55242O5TBPITDVAA47CDSYG6LVL"
     ],
     "data": {
      "guardian": 2
     }
    },
    {
     "name": "authority_active",
     "txHash": "86804ad2d25fea99afa320442517af32ad73dfce3163b00940221411f9a139ae",
     "ledger": 6268717,
     "closedAt": "2026-12-15T20:40:38Z",
     "topics": [
      "GDTIPNSGASMIFLIWBYW7EETWOUAJJ55242O5TBPITDVAA47CDSYG6LVL"
     ],
     "data": {
      "approvers": [
       1,
       2
      ]
     }
    },
    {
     "name": "warrant_opened",
     "txHash": "24934096f2638720dce1cf3ad172f3a6687a9a06c53d96605cb44654fb5b19a0",
     "ledger": 6268718,
     "closedAt": "2026-12-15T20:40:43Z",
     "topics": [
      1
     ],
     "data": {
      "authority": "GDTIPNSGASMIFLIWBYW7EETWOUAJJ55242O5TBPITDVAA47CDSYG6LVL",
      "expires_at": 1797367435,
      "legal_basis_hash": "3ad5b5e19f484ac39ca33fde67dbdce7fca0f07d1bc2538fa873b5031c818a64",
      "notice_at": 1797367475,
      "scope_hash": "b6715af9c3193dab053be69f662307a0479229193ad356efbbf27f9be1af64fd"
     }
    },
    {
     "name": "warrant_opened",
     "txHash": "01cb5e0884622e301eb8061ade2979a05e184ca228c23cce2bfc0a7566eacd64",
     "ledger": 6268719,
     "closedAt": "2026-12-15T20:40:48Z",
     "topics": [
      2
     ],
     "data": {
      "authority": "GDTIPNSGASMIFLIWBYW7EETWOUAJJ55242O5TBPITDVAA47CDSYG6LVL",
      "expires_at": 1797367435,
      "legal_basis_hash": "3ad5b5e19f484ac39ca33fde67dbdce7fca0f07d1bc2538fa873b5031c818a64",
      "notice_at": 1797367475,
      "scope_hash": "99c5dfc96fcd9dc60c1943ccfa3d666cdf55b74a02ff7921165b3f745dff7423"
     }
    },
    {
     "name": "warrant_vote",
     "txHash": "6fdacbefa7cfc0291b604c97bab50ecbd5c66bf4e99fb75f4dc98c17078f5164",
     "ledger": 6268720,
     "closedAt": "2026-12-15T20:40:53Z",
     "topics": [
      1
     ],
     "data": {
      "approve": true,
      "guardian": 1
     }
    },
    {
     "name": "warrant_vote",
     "txHash": "6cf00518f441cf0fe8033ec40ce53abfe92cb02fe94fd4640dd88e9b7542007a",
     "ledger": 6268721,
     "closedAt": "2026-12-15T20:40:58Z",
     "topics": [
      1
     ],
     "data": {
      "approve": true,
      "guardian": 2
     }
    },
    {
     "name": "warrant_approved",
     "txHash": "6cf00518f441cf0fe8033ec40ce53abfe92cb02fe94fd4640dd88e9b7542007a",
     "ledger": 6268721,
     "closedAt": "2026-12-15T20:40:58Z",
     "topics": [
      1
     ],
     "data": {
      "approvers": [
       1,
       2
      ]
     }
    },
    {
     "name": "warrant_vote",
     "txHash": "7629f55b9649828e8aa9edf0d2f2b76f136e4693801ea658210af0c723070832",
     "ledger": 6268722,
     "closedAt": "2026-12-15T20:41:03Z",
     "topics": [
      2
     ],
     "data": {
      "approve": true,
      "guardian": 1
     }
    },
    {
     "name": "warrant_vote",
     "txHash": "e267e5b865f9f392b73c8b5e8f04fe9bd43a869b913bee98087bb371169a7253",
     "ledger": 6268723,
     "closedAt": "2026-12-15T20:41:08Z",
     "topics": [
      2
     ],
     "data": {
      "approve": true,
      "guardian": 2
     }
    },
    {
     "name": "warrant_approved",
     "txHash": "e267e5b865f9f392b73c8b5e8f04fe9bd43a869b913bee98087bb371169a7253",
     "ledger": 6268723,
     "closedAt": "2026-12-15T20:41:08Z",
     "topics": [
      2
     ],
     "data": {
      "approvers": [
       1,
       2
      ]
     }
    },
    {
     "name": "delivery_committed",
     "txHash": "e9ae8009aaa1c48837fec1d64deb80ddc7184675677b3b995c1ea46380f9bda8",
     "ledger": 6268724,
     "closedAt": "2026-12-15T20:41:13Z",
     "topics": [
      1
     ],
     "data": {
      "bundle_hash": "cb1959f79af3ebf56f1245081fa4f1dfb8ffbffdcb1c54a5d6d1859c1a42ef9b",
      "guardian": 1
     }
    },
    {
     "name": "delivery_committed",
     "txHash": "f63d707ef19211e06095fd3c48a8d18b1fc76bfd0e6328fd43f2860e2031cb07",
     "ledger": 6268725,
     "closedAt": "2026-12-15T20:41:18Z",
     "topics": [
      1
     ],
     "data": {
      "bundle_hash": "ba4c2786c30f82373802c8627389c4109dd03a78780506f984173c969c5b300d",
      "guardian": 2
     }
    },
    {
     "name": "delivery_committed",
     "txHash": "bb882653a57852500f6520d71789844165e4cfafc3522732aaf700f1f06adc4d",
     "ledger": 6268726,
     "closedAt": "2026-12-15T20:41:23Z",
     "topics": [
      2
     ],
     "data": {
      "bundle_hash": "867b40e3d1f37134a354a35aa28e6595598161695f6af6d96655eac60fd9d2b3",
      "guardian": 1
     }
    },
    {
     "name": "delivery_committed",
     "txHash": "3feae7b45bb49925954ae44c14bed61c8ffb5371da5e92b90898858c0d50318c",
     "ledger": 6268727,
     "closedAt": "2026-12-15T20:41:28Z",
     "topics": [
      2
     ],
     "data": {
      "bundle_hash": "931d4b1be1afb5de79feae37711bea9e324e03c123ed4769972e29a71477ca79",
      "guardian": 2
     }
    },
    {
     "name": "scope_revealed",
     "txHash": "92c9407cac89b395d87adc953376606096ca8c48281cab6e0d959de42e91705e",
     "ledger": 6268767,
     "closedAt": "2026-12-15T20:44:48Z",
     "topics": [
      1
     ],
     "data": {
      "items": 1
     }
    },
    {
     "name": "delivery_published",
     "txHash": "87a65984a6cd3af993b9a4f7da802db6b3295fe7bc31c06842eeecdc3f0c68b8",
     "ledger": 6268768,
     "closedAt": "2026-12-15T20:44:53Z",
     "topics": [
      1
     ],
     "data": {
      "guardian": 1,
      "items": 1,
      "violations": 0
     }
    },
    {
     "name": "delivery_published",
     "txHash": "a802b35d2b23e5b177348440381cb05b9816eb1174a61cb278db0df05196f99f",
     "ledger": 6268769,
     "closedAt": "2026-12-15T20:44:58Z",
     "topics": [
      1
     ],
     "data": {
      "guardian": 2,
      "items": 1,
      "violations": 0
     }
    },
    {
     "name": "warrant_late",
     "txHash": "edb1728af83273a016ecc30468621356f6f55c101093d44429e4916a4b6ba695",
     "ledger": 6268779,
     "closedAt": "2026-12-15T20:45:48Z",
     "topics": [
      2
     ],
     "data": {
      "notice_at": 1797367475,
      "unpublished": [
       1,
       2
      ]
     }
    },
    {
     "name": "scope_revealed",
     "txHash": "5c782b4ccfe3117fa4ef7bb0b2073e1b5d712998720ea9398dd319b31468257b",
     "ledger": 6268780,
     "closedAt": "2026-12-15T20:45:53Z",
     "topics": [
      2
     ],
     "data": {
      "items": 1
     }
    },
    {
     "name": "delivery_published",
     "txHash": "7d57832f91a625f6e713d480a1c2f67f8401bdcd46af9d45c3e28520f5bebb38",
     "ledger": 6268781,
     "closedAt": "2026-12-15T20:45:58Z",
     "topics": [
      2
     ],
     "data": {
      "guardian": 1,
      "items": 1,
      "violations": 0
     }
    },
    {
     "name": "scope_violation",
     "txHash": "7c1ef7e8578b58f2b2b158c188746b793444dacaaf921335d1cacf83acb5bc12",
     "ledger": 6268782,
     "closedAt": "2026-12-15T20:46:03Z",
     "topics": [
      2
     ],
     "data": {
      "event": {
       "event_index": 0,
       "tx_hash": "88208ee2795276fa8c33514e1cff47c041e4cae9316cf0dd67f9e9e1aa945801"
      },
      "guardian": 2,
      "kind": [
       "WrongPoint"
      ],
      "slot": 0
     }
    },
    {
     "name": "guardian_suspended",
     "txHash": "7c1ef7e8578b58f2b2b158c188746b793444dacaaf921335d1cacf83acb5bc12",
     "ledger": 6268782,
     "closedAt": "2026-12-15T20:46:03Z",
     "topics": [
      2
     ],
     "data": {
      "warrant": 2
     }
    },
    {
     "name": "delivery_published",
     "txHash": "7c1ef7e8578b58f2b2b158c188746b793444dacaaf921335d1cacf83acb5bc12",
     "ledger": 6268782,
     "closedAt": "2026-12-15T20:46:03Z",
     "topics": [
      2
     ],
     "data": {
      "guardian": 2,
      "items": 1,
      "violations": 1
     }
    }
   ],
   "gaps": [
    "the reads of this build have older shapes than the verifier's (expected a struct): the page shows its trail and the fields it can pick"
   ]
  }
 },
 "pins": [
  {
   "name": "warrant-skeleton",
   "sha256": "d2444136fff4f37c5adcce48010320c2b49e75022ed69bafd9cd13c0cdd69d8b",
   "commit": "60c8019df0211f54ce74ce5b90d9beaa403a5259"
  },
  {
   "name": "warrant-proof-bench",
   "sha256": "00180c9a235e9fc74ed9d141bdcbf26243a8ac730d95dddb0f9331285cc7bdaa",
   "commit": "2658744c67e7ae69a64260d43f7b7e3c477cfa88"
  },
  {
   "name": "warrant-cycle-1",
   "sha256": "eef33ea7ccdb876be45b8d78b7cbbb285faf74151ab37109a2f4036fce803039",
   "commit": "153b7688cb8c535b45c186fabc93207ab1b09846"
  },
  {
   "name": "warrant-cycle-2",
   "sha256": "7b53113901c88d7514cd7c92a3801deb8e81164e1bbe68bc0f277072d95eabc2",
   "commit": "a20133f923e78f8f150aa1179671be76d52fac66"
  },
  {
   "name": "warrant-phase2",
   "sha256": "cde12b2eacc37868ae4a33d21f728cc993bb83625f572735e1415f41efe62623",
   "commit": "cec059a2d14708ebb6493cc3e95e179ef35912ca"
  },
  {
   "name": "warrant-phase3",
   "sha256": "255e29956efe2322f34d4284af3f49276207ab3b9bdf4fc0e1d02d3fb7308438",
   "commit": "e48f51cd3ec0daacfe9cc52497405e88974c1f6a"
  },
  {
   "name": "warrant-phase4",
   "sha256": "a165917f1c39594b6aa1a4d1b2fbd260b37e1bc09d4dbb7babd01101fde5306e",
   "commit": "ed0f3bf43973ee8f8f0c4b3182c54bbb88d7887f"
  },
  {
   "name": "warrant-rfc9591",
   "sha256": "088fd0054f916a82dfc1528abd29fbfae8daa8d65dc0b5fea411791745c4e208",
   "commit": "9bf33ffe1c6a897959fa6ee918e4abb05924e71d"
  }
 ]
};
