/* Warrant transparency page: built by npm run site:build from site/src (MIT). Third-party code keeps its license comments. */
"use strict";
(() => {
  // site/src/shim/buffer.ts
  var HexBuffer = class _HexBuffer extends Uint8Array {
    static from(value, encoding) {
      if (typeof value === "string") {
        if (encoding !== "hex") throw new Error("only hex strings are supported here");
        const out2 = new _HexBuffer(value.length / 2);
        for (let i = 0; i < out2.length; i += 1) out2[i] = parseInt(value.slice(2 * i, 2 * i + 2), 16);
        return out2;
      }
      const bytes2 = value;
      const out = new _HexBuffer(bytes2.length);
      out.set(bytes2);
      return out;
    }
    static isBuffer(v) {
      return v instanceof _HexBuffer;
    }
    toString(encoding) {
      if (encoding === "hex") return Array.from(this, (x) => x.toString(16).padStart(2, "0")).join("");
      return super.toString();
    }
  };

  // site/src/archive.ts
  var ARCHIVE_KIND = "warrant-transparency-archive";
  var ARCHIVE_VERSION = 1;
  function eventsOf(r) {
    return r.snapshot?.events ?? r.events ?? [];
  }
  function parseArchive(value) {
    const a = value;
    if (!a || typeof a !== "object" || a.kind !== ARCHIVE_KIND) throw new Error("not a Warrant transparency archive");
    if (a.version !== ARCHIVE_VERSION) throw new Error(`archive version ${String(a.version)}, expected ${ARCHIVE_VERSION}`);
    if (a.network !== "testnet") throw new Error("not a testnet archive");
    if (!a.records || typeof a.records !== "object" || !a.reference) throw new Error("archive without records");
    return a;
  }

  // site/src/compare.ts
  function canonical(v) {
    if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
    if (v !== null && typeof v === "object") {
      const o = v;
      return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
    }
    return JSON.stringify(v) ?? "null";
  }
  var eventIdentity = (e) => `${e.txHash}|${e.name}|${canonical(e.topics)}|${canonical(e.data)}`;
  function compareEvents(archived, archivedFrom, archivedTo, live, liveFrom) {
    const lo = Math.max(archivedFrom, liveFrom);
    const liveCount = /* @__PURE__ */ new Map();
    for (const e of live) if (e.ledger >= lo && e.ledger <= archivedTo) liveCount.set(eventIdentity(e), (liveCount.get(eventIdentity(e)) ?? 0) + 1);
    const archCount = /* @__PURE__ */ new Map();
    for (const e of archived) if (e.ledger >= lo && e.ledger <= archivedTo) archCount.set(eventIdentity(e), (archCount.get(eventIdentity(e)) ?? 0) + 1);
    let matched = 0;
    let archiveOnly = 0;
    const missingOnChain = [];
    const left = new Map(liveCount);
    for (const e of archived) {
      if (e.ledger < liveFrom) {
        archiveOnly += 1;
        continue;
      }
      if (e.ledger > archivedTo) continue;
      const k = eventIdentity(e);
      const n2 = left.get(k) ?? 0;
      if (n2 > 0) {
        left.set(k, n2 - 1);
        matched += 1;
      } else missingOnChain.push(e);
    }
    const archLeft = new Map(archCount);
    const missingInArchive = [];
    for (const e of live) {
      if (e.ledger < lo || e.ledger > archivedTo) continue;
      const k = eventIdentity(e);
      const n2 = archLeft.get(k) ?? 0;
      if (n2 > 0) archLeft.set(k, n2 - 1);
      else missingInArchive.push(e);
    }
    return { matched, archiveOnly, newSinceArchive: live.filter((e) => e.ledger > archivedTo).length, missingOnChain, missingInArchive };
  }
  function permanentFacts(r) {
    const f = /* @__PURE__ */ new Map();
    const put = (k, v) => {
      if (v !== null && v !== void 0) f.set(k, typeof v === "string" ? v : canonical(v));
    };
    put("wasm", r.wasmSha256);
    put("mode", r.mode);
    if (r.boundTo !== void 0) put("registry binds the auditor id to", r.boundTo);
    const s2 = r.snapshot;
    if (s2) {
      put("registry", s2.registry);
      put("auditor id", s2.auditorId);
      put("profile", { ...s2.profile, sunset: void 0 });
      const current = s2.generations?.at(-1)?.generation ?? 1;
      const shares2 = (generation, guardians2, verification) => {
        const of = generation === 1 ? "" : `generation ${generation} `;
        for (const g of guardians2) {
          put(`${of}guardian ${g.index} address`, g.address);
          put(`${of}guardian ${g.index} X25519 key`, g.x25519);
          if (g.suspended) put(`${of}guardian ${g.index} suspended in warrant`, g.suspendedIn);
        }
        verification.forEach((k, i) => put(`${of}verification key K_${i + 1}`, k));
      };
      for (const g of s2.generations ?? []) shares2(g.generation, g.guardians, g.verification);
      shares2(current, s2.guardians, s2.groupKey?.verification ?? []);
      for (const d2 of s2.dkg) {
        put(`key ceremony epoch ${d2.epoch} disqualified`, d2.phase === "Collecting" ? null : d2.disqualified);
        for (const x of d2.dealings) put(`key ceremony epoch ${d2.epoch} dealer ${x.dealer}`, { a0: x.a0, a1: x.a1, pok: x.pok });
        if (d2.phase !== "Collecting") put(`key ceremony epoch ${d2.epoch} outcome`, d2.phase);
      }
      if (s2.groupKey) put("group key", { epoch: s2.groupKey.epoch, key: s2.groupKey.key });
      for (const a of s2.authorities) {
        put(`authority ${a.address} key`, { key: a.key, x25519: a.x25519, labelHash: a.labelHash });
        if (a.state === "Active") put(`authority ${a.address} active`, true);
        for (const g of a.approvals) put(`authority ${a.address} endorsed by guardian ${g}`, true);
      }
      for (const wj of s2.warrants) {
        const w = wj.warrant;
        const p = `warrant ${wj.id}`;
        put(`${p} request`, { authority: w.authority, epoch: w.epoch, scopeHash: w.scopeHash, legalBasisHash: w.legalBasisHash, openedAt: w.openedAt, expiresAt: w.expiresAt, originalNoticeAt: w.originalNoticeAt });
        for (const g of w.approvals) put(`${p} approved by guardian ${g}`, true);
        for (const g of w.rejections) put(`${p} rejected by guardian ${g}`, true);
        if (w.decision !== "Pending") put(`${p} decision`, w.decision);
        for (const d2 of wj.deliveries) put(`${p} delivery of guardian ${d2.guardian}`, { bundleHash: d2.bundleHash, deliveredAt: d2.deliveredAt });
        for (const pub of wj.published) put(`${p} published bundle of guardian ${pub.guardian}`, pub.items);
        if (wj.scope) put(`${p} revealed scope`, wj.scope);
        if (w.lateFlaggedAt !== null) put(`${p} LATE recorded at`, w.lateFlaggedAt);
        wj.violations.forEach((v, i) => put(`${p} violation ${i + 1}`, v));
        wj.extensions.forEach((e, i) => put(`${p} extension ${i + 1}`, { orderHash: e.orderHash, previousNoticeAt: e.previousNoticeAt, newNoticeAt: e.newNoticeAt, approvers: e.approvers, recordedAt: e.recordedAt }));
      }
    } else if (r.older) {
      const o = r.older;
      put("registry", o.registry);
      put("auditor id", o.auditorId);
      put("public trail", o.publicTrail);
      for (const g of o.guardians) {
        put(`guardian ${g.index} address`, g.address);
        if (g.suspended) put(`guardian ${g.index} suspended in warrant`, g.suspendedIn);
      }
      put("group key", o.groupKey);
      for (const w of o.warrants) {
        const p = `warrant ${w.id}`;
        put(`${p} request`, { authority: w.authority, scopeHash: w.scopeHash, legalBasisHash: w.legalBasisHash, openedAt: w.openedAt, expiresAt: w.expiresAt, originalNoticeAt: w.originalNoticeAt });
        for (const g of w.approvals) put(`${p} approved by guardian ${g}`, true);
        for (const g of w.rejections) put(`${p} rejected by guardian ${g}`, true);
        if (w.decision && w.decision !== "Pending") put(`${p} decision`, w.decision);
        for (const g of w.delivered) put(`${p} delivery of guardian ${g}`, true);
        for (const g of w.published) put(`${p} published bundle of guardian ${g}`, true);
        if (w.revealedAt !== null) put(`${p} revealed at`, w.revealedAt);
        if (w.lateFlaggedAt !== null) put(`${p} LATE recorded at`, w.lateFlaggedAt);
        w.violations.forEach((v, i) => put(`${p} violation ${i + 1}`, v));
      }
    }
    return f;
  }
  var shortValue = (v) => v.length > 40 ? `${v.slice(0, 18)}...${v.slice(-12)}` : v;
  function compareRecords(archived, live) {
    const events = compareEvents(eventsOf(archived), archived.eventsFrom, archived.readAt.ledger, eventsOf(live), live.eventsFrom);
    const differences = [];
    for (const e of events.missingOnChain) differences.push(`event ${e.name} in transaction ${e.txHash.slice(0, 8)}... (ledger ${e.ledger}) is archived but not on chain`);
    for (const e of events.missingInArchive) differences.push(`event ${e.name} in transaction ${e.txHash.slice(0, 8)}... (ledger ${e.ledger}) is on chain but not in the archive`);
    const newFacts = [];
    const changed = [];
    let factsCompared = 0;
    let factsMatched = 0;
    const stateLive = live.format !== "unreadable";
    if (stateLive && archived.format !== "unreadable") {
      const a = permanentFacts(archived);
      const l = permanentFacts(live);
      for (const [k, v] of a) {
        factsCompared += 1;
        const w = l.get(k);
        if (w === v) factsMatched += 1;
        else differences.push(w === void 0 ? `${k}: archived as ${shortValue(v)}, missing on chain` : `${k}: archived as ${shortValue(v)}, chain says ${shortValue(w)}`);
      }
      for (const k of l.keys()) if (!a.has(k)) newFacts.push(k);
      const ak = archived.snapshot?.registryKey ?? archived.older?.registryKey ?? null;
      const lk = live.snapshot?.registryKey ?? live.older?.registryKey ?? null;
      if (ak !== lk) changed.push(`registry key: ${ak ? shortValue(ak) : "none"} in the archive, ${lk ? shortValue(lk) : "none"} now`);
      const states = (r) => new Map(r.snapshot?.warrants.map((w) => [w.id, w.status.state]) ?? r.older?.warrants.map((w) => [w.id, w.state ?? "?"]) ?? []);
      const as = states(archived);
      for (const [id, st] of states(live)) if (as.has(id) && as.get(id) !== st) changed.push(`warrant ${id}: ${as.get(id)} in the archive, ${st} now`);
    }
    const agreement = differences.length > 0 ? "differs" : stateLive && archived.format !== "unreadable" ? "match" : "events-only";
    return { agreement, factsCompared, factsMatched, differences, newFacts, changed, events };
  }

  // site/src/dom.ts
  var doc = null;
  function useDocument(d2) {
    doc = d2;
  }
  function d() {
    if (!doc) throw new Error("no document");
    return doc;
  }
  function append(parent, children) {
    if (children === null || children === void 0 || children === false) return;
    if (Array.isArray(children)) {
      for (const c of children) append(parent, c);
      return;
    }
    parent.appendChild(typeof children === "string" || typeof children === "number" ? d().createTextNode(String(children)) : children);
  }
  function h(tag, attrs = null, ...children) {
    const el = d().createElement(tag);
    for (const [k, v] of Object.entries(attrs ?? {})) {
      if (v === null || v === void 0 || v === false) continue;
      if (typeof v === "function") el.addEventListener(k.replace(/^on/, ""), v);
      else el.setAttribute(k, v === true ? "" : String(v));
    }
    append(el, children);
    return el;
  }
  var SVG_NS = "http://www.w3.org/2000/svg";
  function s(tag, attrs = null, ...children) {
    const el = d().createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs ?? {})) {
      if (v === null || v === void 0 || v === false || typeof v === "function") continue;
      el.setAttribute(k, v === true ? "" : String(v));
    }
    append(el, children);
    return el;
  }
  function replace(parent, ...children) {
    while (parent.firstChild) parent.removeChild(parent.firstChild);
    append(parent, children);
  }

  // site/src/shim/node-crypto.ts
  function randomBytes(n2) {
    const out = new Uint8Array(n2);
    globalThis.crypto.getRandomValues(out);
    return out;
  }
  var unavailable = (what) => () => {
    throw new Error(`${what} is not part of the transparency page`);
  };
  var createCipheriv = unavailable("createCipheriv");
  var createDecipheriv = unavailable("createDecipheriv");
  var hkdfSync = unavailable("hkdfSync");
  var createHash = unavailable("createHash");

  // vendor/confidential-sdk/dist/crypto/constants.js
  var FR_MODULUS = 0x30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001n;
  var FP_MODULUS = 0x30644e72e131a029b85045b68181585d97816a916871ca8d3c208c16d87cfd47n;
  var G_X = 0x083e7911d835097629f0067531fc15cafd79a89beecb39903f69572c636f4a5an;
  var G_Y = 0x1a7f5efaad7f315c25a918f30cc8d7333fccab7ad7c90f14de81bcc528f9935dn;
  var H_X = 0x054aa86a73cb8a34525e5bbed6e43ba1198e860f5f3950268f71df4591bde402n;
  var H_Y = 0x209dcfbf2cfb57f9f6046f44d71ac6faf87254afc7407c04eb621a6287cac126n;
  var POSEIDON2_IV_BASE = 1n << 64n;
  var DOMAIN = {
    /** address_to_field(a) = Poseidon2(ADDRESS, lo, hi). */
    ADDRESS: 1n,
    /** vk = Poseidon2(VIEWING_KEY, sk, addr_f). */
    VIEWING_KEY: 2n,
    /** dvk = Poseidon2(DELEGATION_VIEWING_KEY, vk, op_i). */
    DELEGATION_VIEWING_KEY: 3n,
    /** r' = Poseidon2(SPEND_RANDOMNESS, vk, sigma). */
    SPEND_RANDOMNESS: 4n,
    /** r_transfer = Poseidon2(TRANSFER_BLINDING, s, sigma). */
    TRANSFER_BLINDING: 5n,
    /** v_tilde = v_transfer + Poseidon2(TRANSFER_AMOUNT, s, sigma). */
    TRANSFER_AMOUNT: 6n,
    /** b_tilde = v_new + Poseidon2(ENCRYPTED_BALANCE, vk, sigma). */
    ENCRYPTED_BALANCE: 7n,
    /** a_tilde = v_a + Poseidon2(ENCRYPTED_ALLOWANCE, dvk, sigma_a). */
    ENCRYPTED_ALLOWANCE: 8n,
    /** r_a = Poseidon2(ALLOWANCE_RANDOMNESS, dvk, sigma_a). */
    ALLOWANCE_RANDOMNESS: 9n,
    /** escrowed_dvk = dvk + Poseidon2(ESCROWED_DELEGATION_VIEWING_KEY, s, op_i). */
    ESCROWED_DELEGATION_VIEWING_KEY: 10n,
    /**
     * Sender / owner-auditor channel tag - the only tag squeezed three-wide:
     * lane 0 amount mask, lane 1 balance/allowance checkpoint mask, lane 2 the
     * escrow of the blinding the operation writes (W_a3 / T_a6 / S_a3 / O_a6).
     */
    AUDITOR_SENDER: 11n,
    /** Recipient-auditor channel tag, squeezed two-wide (T_a2 / O_a2). */
    AUDITOR_RECIPIENT: 12n,
    /**
     * ECDH shared-secret scalar extraction: `s = Poseidon2(ECDH_SHARED_SECRET,
     * S.x, S.y)` where `S = scalar · P`.
     *
     * Absorbing `S.y` (rather than taking `S.x` alone, as the previous revision
     * did) removes the negation invariance of an x-only extraction: `P` and
     * `-P = (P.x, -P.y)` share an x-coordinate, so `(scalar · P).x` mapped a key
     * and its negation - itself a valid, canonical registration - to the same
     * shared secret for every scalar. See {@link ecdh}.
     */
    ECDH_SHARED_SECRET: 13n,
    /**
     * Wallet-side deterministic ephemeral scalar:
     * `r_e = Poseidon2(EPHEMERAL_KEY, vk, sigma)` (`delta_eph`).
     *
     * Absorbed neither in a circuit nor on-chain - `r_e` is a free private
     * witness there (only `R_e = r_e·H` and `r_e ≠ 0` are constrained) - so this
     * is not part of the on-chain wire contract. It IS part of the CROSS-CLIENT
     * contract: two wallets serving the same account must derive the same `r_e`
     * or transfers sent from one are not disclosable from the other. The value
     * is therefore fixed by the protocol, not chosen locally.
     */
    EPHEMERAL_KEY: 14n,
    /**
     * Disclosure ciphertext to the disclosure recipient, aggregate variant
     * (`delta_disc_bind`, selective-disclosure/circuits/aggregate.md). Not yet
     * used: this SDK implements no aggregate disclosure.
     */
    DISCLOSURE_BIND: 15n,
    /**
     * Off-chain selective-disclosure ciphertext to a disclosure recipient:
     * `v_tilde_disc = v_transfer + Poseidon2(DISCLOSURE, s_disc, nu)` with
     * `s_disc = ecdh(r_disc, P_R)` (`delta_disc`). Value fixed by
     * docs/protocol/domain-separators.md; absorbed by
     * `circuits/disclosure/noir/*` (`DISCLOSURE`).
     *
     * 16 rather than 13: the circuit library uses 13 for {@link DOMAIN.ECDH_SHARED_SECRET},
     * and the disclosure circuits call `ecdh()` themselves - a shared tag would put
     * two unrelated two-input Poseidon calls on one domain inside a single circuit,
     * making a disclosure pad collide with an ECDH scalar.
     */
    DISCLOSURE: 16n,
    /**
     * Allowance-blinding escrow to the owner's auditor (S14):
     * `r_a_tilde_aud_s = r_a + Poseidon2(ESCROWED_ALLOWANCE_BLINDING_AUDITOR,
     * s_a_s, op_i)`. Absorbed inside the set_spender circuit, so it is on-chain
     * wire format.
     */
    ESCROWED_ALLOWANCE_BLINDING_AUDITOR: 17n
  };

  // vendor/confidential-sdk/dist/crypto/field.js
  function frMod(x) {
    const m = x % FR_MODULUS;
    return m < 0n ? m + FR_MODULUS : m;
  }
  function frAdd(a, b) {
    return frMod(a + b);
  }
  function toBytes32BE(x) {
    if (x < 0n || x >= 1n << 256n) {
      throw new RangeError(`value out of 256-bit range: ${x}`);
    }
    const out = new Uint8Array(32);
    let v = x;
    for (let i = 31; i >= 0; i--) {
      out[i] = Number(v & 0xffn);
      v >>= 8n;
    }
    return out;
  }
  function fromBytesBE(b) {
    let v = 0n;
    for (const byte of b)
      v = v << 8n | BigInt(byte);
    return v;
  }
  function toHex32(x) {
    return "0x" + frMod(x).toString(16).padStart(64, "0");
  }
  function rejectionSample(bytes32, nonzero = true) {
    if (bytes32.length !== 32) {
      throw new Error(`rejectionSample expects 32 bytes, got ${bytes32.length}`);
    }
    const masked = new Uint8Array(bytes32);
    masked[0] &= 63;
    const v = fromBytesBE(masked);
    if (v >= FR_MODULUS)
      return null;
    if (nonzero && v === 0n)
      return null;
    return v;
  }
  function randomScalar() {
    for (; ; ) {
      const bytes2 = new Uint8Array(32);
      crypto.getRandomValues(bytes2);
      const v = rejectionSample(bytes2);
      if (v !== null)
        return v;
    }
  }

  // node_modules/@noble/curves/node_modules/@noble/hashes/esm/utils.js
  /*! noble-hashes - MIT License (c) 2022 Paul Miller (paulmillr.com) */
  function isBytes(a) {
    return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array";
  }
  function anumber(n2) {
    if (!Number.isSafeInteger(n2) || n2 < 0)
      throw new Error("positive integer expected, got " + n2);
  }
  function abytes(b, ...lengths) {
    if (!isBytes(b))
      throw new Error("Uint8Array expected");
    if (lengths.length > 0 && !lengths.includes(b.length))
      throw new Error("Uint8Array expected of length " + lengths + ", got length=" + b.length);
  }
  var hasHexBuiltin = /* @__PURE__ */ (() => (
    // @ts-ignore
    typeof Uint8Array.from([]).toHex === "function" && typeof Uint8Array.fromHex === "function"
  ))();
  var hexes = /* @__PURE__ */ Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
  function bytesToHex(bytes2) {
    abytes(bytes2);
    if (hasHexBuiltin)
      return bytes2.toHex();
    let hex3 = "";
    for (let i = 0; i < bytes2.length; i++) {
      hex3 += hexes[bytes2[i]];
    }
    return hex3;
  }
  var asciis = { _0: 48, _9: 57, A: 65, F: 70, a: 97, f: 102 };
  function asciiToBase16(ch) {
    if (ch >= asciis._0 && ch <= asciis._9)
      return ch - asciis._0;
    if (ch >= asciis.A && ch <= asciis.F)
      return ch - (asciis.A - 10);
    if (ch >= asciis.a && ch <= asciis.f)
      return ch - (asciis.a - 10);
    return;
  }
  function hexToBytes(hex3) {
    if (typeof hex3 !== "string")
      throw new Error("hex string expected, got " + typeof hex3);
    if (hasHexBuiltin)
      return Uint8Array.fromHex(hex3);
    const hl = hex3.length;
    const al = hl / 2;
    if (hl % 2)
      throw new Error("hex string expected, got unpadded hex of length " + hl);
    const array = new Uint8Array(al);
    for (let ai = 0, hi = 0; ai < al; ai++, hi += 2) {
      const n1 = asciiToBase16(hex3.charCodeAt(hi));
      const n2 = asciiToBase16(hex3.charCodeAt(hi + 1));
      if (n1 === void 0 || n2 === void 0) {
        const char = hex3[hi] + hex3[hi + 1];
        throw new Error('hex string expected, got non-hex character "' + char + '" at index ' + hi);
      }
      array[ai] = n1 * 16 + n2;
    }
    return array;
  }
  function concatBytes(...arrays) {
    let sum = 0;
    for (let i = 0; i < arrays.length; i++) {
      const a = arrays[i];
      abytes(a);
      sum += a.length;
    }
    const res = new Uint8Array(sum);
    for (let i = 0, pad = 0; i < arrays.length; i++) {
      const a = arrays[i];
      res.set(a, pad);
      pad += a.length;
    }
    return res;
  }

  // node_modules/@noble/curves/esm/utils.js
  /*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
  var _0n = /* @__PURE__ */ BigInt(0);
  var _1n = /* @__PURE__ */ BigInt(1);
  function _abool2(value, title = "") {
    if (typeof value !== "boolean") {
      const prefix = title && `"${title}"`;
      throw new Error(prefix + "expected boolean, got type=" + typeof value);
    }
    return value;
  }
  function _abytes2(value, length, title = "") {
    const bytes2 = isBytes(value);
    const len = value?.length;
    const needsLen = length !== void 0;
    if (!bytes2 || needsLen && len !== length) {
      const prefix = title && `"${title}" `;
      const ofLen = needsLen ? ` of length ${length}` : "";
      const got = bytes2 ? `length=${len}` : `type=${typeof value}`;
      throw new Error(prefix + "expected Uint8Array" + ofLen + ", got " + got);
    }
    return value;
  }
  function hexToNumber(hex3) {
    if (typeof hex3 !== "string")
      throw new Error("hex string expected, got " + typeof hex3);
    return hex3 === "" ? _0n : BigInt("0x" + hex3);
  }
  function bytesToNumberBE(bytes2) {
    return hexToNumber(bytesToHex(bytes2));
  }
  function bytesToNumberLE(bytes2) {
    abytes(bytes2);
    return hexToNumber(bytesToHex(Uint8Array.from(bytes2).reverse()));
  }
  function numberToBytesBE(n2, len) {
    return hexToBytes(n2.toString(16).padStart(len * 2, "0"));
  }
  function numberToBytesLE(n2, len) {
    return numberToBytesBE(n2, len).reverse();
  }
  function ensureBytes(title, hex3, expectedLength) {
    let res;
    if (typeof hex3 === "string") {
      try {
        res = hexToBytes(hex3);
      } catch (e) {
        throw new Error(title + " must be hex string or Uint8Array, cause: " + e);
      }
    } else if (isBytes(hex3)) {
      res = Uint8Array.from(hex3);
    } else {
      throw new Error(title + " must be hex string or Uint8Array");
    }
    const len = res.length;
    if (typeof expectedLength === "number" && len !== expectedLength)
      throw new Error(title + " of length " + expectedLength + " expected, got " + len);
    return res;
  }
  function bitLen(n2) {
    let len;
    for (len = 0; n2 > _0n; n2 >>= _1n, len += 1)
      ;
    return len;
  }
  var bitMask = (n2) => (_1n << BigInt(n2)) - _1n;
  function _validateObject(object, fields, optFields = {}) {
    if (!object || typeof object !== "object")
      throw new Error("expected valid options object");
    function checkField(fieldName, expectedType, isOpt) {
      const val = object[fieldName];
      if (isOpt && val === void 0)
        return;
      const current = typeof val;
      if (current !== expectedType || val === null)
        throw new Error(`param "${fieldName}" is invalid: expected ${expectedType}, got ${current}`);
    }
    Object.entries(fields).forEach(([k, v]) => checkField(k, v, false));
    Object.entries(optFields).forEach(([k, v]) => checkField(k, v, true));
  }
  function memoized(fn) {
    const map = /* @__PURE__ */ new WeakMap();
    return (arg, ...args) => {
      const val = map.get(arg);
      if (val !== void 0)
        return val;
      const computed = fn(arg, ...args);
      map.set(arg, computed);
      return computed;
    };
  }

  // node_modules/@noble/curves/esm/abstract/modular.js
  /*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
  var _0n2 = BigInt(0);
  var _1n2 = BigInt(1);
  var _2n = /* @__PURE__ */ BigInt(2);
  var _3n = /* @__PURE__ */ BigInt(3);
  var _4n = /* @__PURE__ */ BigInt(4);
  var _5n = /* @__PURE__ */ BigInt(5);
  var _7n = /* @__PURE__ */ BigInt(7);
  var _8n = /* @__PURE__ */ BigInt(8);
  var _9n = /* @__PURE__ */ BigInt(9);
  var _16n = /* @__PURE__ */ BigInt(16);
  function mod(a, b) {
    const result = a % b;
    return result >= _0n2 ? result : b + result;
  }
  function invert(number, modulo) {
    if (number === _0n2)
      throw new Error("invert: expected non-zero number");
    if (modulo <= _0n2)
      throw new Error("invert: expected positive modulus, got " + modulo);
    let a = mod(number, modulo);
    let b = modulo;
    let x = _0n2, y = _1n2, u = _1n2, v = _0n2;
    while (a !== _0n2) {
      const q = b / a;
      const r = b % a;
      const m = x - u * q;
      const n2 = y - v * q;
      b = a, a = r, x = u, y = v, u = m, v = n2;
    }
    const gcd = b;
    if (gcd !== _1n2)
      throw new Error("invert: does not exist");
    return mod(x, modulo);
  }
  function assertIsSquare(Fp2, root, n2) {
    if (!Fp2.eql(Fp2.sqr(root), n2))
      throw new Error("Cannot find square root");
  }
  function sqrt3mod4(Fp2, n2) {
    const p1div4 = (Fp2.ORDER + _1n2) / _4n;
    const root = Fp2.pow(n2, p1div4);
    assertIsSquare(Fp2, root, n2);
    return root;
  }
  function sqrt5mod8(Fp2, n2) {
    const p5div8 = (Fp2.ORDER - _5n) / _8n;
    const n22 = Fp2.mul(n2, _2n);
    const v = Fp2.pow(n22, p5div8);
    const nv = Fp2.mul(n2, v);
    const i = Fp2.mul(Fp2.mul(nv, _2n), v);
    const root = Fp2.mul(nv, Fp2.sub(i, Fp2.ONE));
    assertIsSquare(Fp2, root, n2);
    return root;
  }
  function sqrt9mod16(P) {
    const Fp_ = Field(P);
    const tn = tonelliShanks(P);
    const c1 = tn(Fp_, Fp_.neg(Fp_.ONE));
    const c2 = tn(Fp_, c1);
    const c3 = tn(Fp_, Fp_.neg(c1));
    const c4 = (P + _7n) / _16n;
    return (Fp2, n2) => {
      let tv1 = Fp2.pow(n2, c4);
      let tv2 = Fp2.mul(tv1, c1);
      const tv3 = Fp2.mul(tv1, c2);
      const tv4 = Fp2.mul(tv1, c3);
      const e1 = Fp2.eql(Fp2.sqr(tv2), n2);
      const e2 = Fp2.eql(Fp2.sqr(tv3), n2);
      tv1 = Fp2.cmov(tv1, tv2, e1);
      tv2 = Fp2.cmov(tv4, tv3, e2);
      const e3 = Fp2.eql(Fp2.sqr(tv2), n2);
      const root = Fp2.cmov(tv1, tv2, e3);
      assertIsSquare(Fp2, root, n2);
      return root;
    };
  }
  function tonelliShanks(P) {
    if (P < _3n)
      throw new Error("sqrt is not defined for small field");
    let Q = P - _1n2;
    let S = 0;
    while (Q % _2n === _0n2) {
      Q /= _2n;
      S++;
    }
    let Z = _2n;
    const _Fp = Field(P);
    while (FpLegendre(_Fp, Z) === 1) {
      if (Z++ > 1e3)
        throw new Error("Cannot find square root: probably non-prime P");
    }
    if (S === 1)
      return sqrt3mod4;
    let cc = _Fp.pow(Z, Q);
    const Q1div2 = (Q + _1n2) / _2n;
    return function tonelliSlow(Fp2, n2) {
      if (Fp2.is0(n2))
        return n2;
      if (FpLegendre(Fp2, n2) !== 1)
        throw new Error("Cannot find square root");
      let M = S;
      let c = Fp2.mul(Fp2.ONE, cc);
      let t = Fp2.pow(n2, Q);
      let R = Fp2.pow(n2, Q1div2);
      while (!Fp2.eql(t, Fp2.ONE)) {
        if (Fp2.is0(t))
          return Fp2.ZERO;
        let i = 1;
        let t_tmp = Fp2.sqr(t);
        while (!Fp2.eql(t_tmp, Fp2.ONE)) {
          i++;
          t_tmp = Fp2.sqr(t_tmp);
          if (i === M)
            throw new Error("Cannot find square root");
        }
        const exponent = _1n2 << BigInt(M - i - 1);
        const b = Fp2.pow(c, exponent);
        M = i;
        c = Fp2.sqr(b);
        t = Fp2.mul(t, c);
        R = Fp2.mul(R, b);
      }
      return R;
    };
  }
  function FpSqrt(P) {
    if (P % _4n === _3n)
      return sqrt3mod4;
    if (P % _8n === _5n)
      return sqrt5mod8;
    if (P % _16n === _9n)
      return sqrt9mod16(P);
    return tonelliShanks(P);
  }
  var FIELD_FIELDS = [
    "create",
    "isValid",
    "is0",
    "neg",
    "inv",
    "sqrt",
    "sqr",
    "eql",
    "add",
    "sub",
    "mul",
    "pow",
    "div",
    "addN",
    "subN",
    "mulN",
    "sqrN"
  ];
  function validateField(field2) {
    const initial = {
      ORDER: "bigint",
      MASK: "bigint",
      BYTES: "number",
      BITS: "number"
    };
    const opts = FIELD_FIELDS.reduce((map, val) => {
      map[val] = "function";
      return map;
    }, initial);
    _validateObject(field2, opts);
    return field2;
  }
  function FpPow(Fp2, num2, power) {
    if (power < _0n2)
      throw new Error("invalid exponent, negatives unsupported");
    if (power === _0n2)
      return Fp2.ONE;
    if (power === _1n2)
      return num2;
    let p = Fp2.ONE;
    let d2 = num2;
    while (power > _0n2) {
      if (power & _1n2)
        p = Fp2.mul(p, d2);
      d2 = Fp2.sqr(d2);
      power >>= _1n2;
    }
    return p;
  }
  function FpInvertBatch(Fp2, nums2, passZero = false) {
    const inverted = new Array(nums2.length).fill(passZero ? Fp2.ZERO : void 0);
    const multipliedAcc = nums2.reduce((acc, num2, i) => {
      if (Fp2.is0(num2))
        return acc;
      inverted[i] = acc;
      return Fp2.mul(acc, num2);
    }, Fp2.ONE);
    const invertedAcc = Fp2.inv(multipliedAcc);
    nums2.reduceRight((acc, num2, i) => {
      if (Fp2.is0(num2))
        return acc;
      inverted[i] = Fp2.mul(acc, inverted[i]);
      return Fp2.mul(acc, num2);
    }, invertedAcc);
    return inverted;
  }
  function FpLegendre(Fp2, n2) {
    const p1mod2 = (Fp2.ORDER - _1n2) / _2n;
    const powered = Fp2.pow(n2, p1mod2);
    const yes = Fp2.eql(powered, Fp2.ONE);
    const zero = Fp2.eql(powered, Fp2.ZERO);
    const no = Fp2.eql(powered, Fp2.neg(Fp2.ONE));
    if (!yes && !zero && !no)
      throw new Error("invalid Legendre symbol result");
    return yes ? 1 : zero ? 0 : -1;
  }
  function nLength(n2, nBitLength) {
    if (nBitLength !== void 0)
      anumber(nBitLength);
    const _nBitLength = nBitLength !== void 0 ? nBitLength : n2.toString(2).length;
    const nByteLength = Math.ceil(_nBitLength / 8);
    return { nBitLength: _nBitLength, nByteLength };
  }
  function Field(ORDER, bitLenOrOpts, isLE = false, opts = {}) {
    if (ORDER <= _0n2)
      throw new Error("invalid field: expected ORDER > 0, got " + ORDER);
    let _nbitLength = void 0;
    let _sqrt = void 0;
    let modFromBytes = false;
    let allowedLengths = void 0;
    if (typeof bitLenOrOpts === "object" && bitLenOrOpts != null) {
      if (opts.sqrt || isLE)
        throw new Error("cannot specify opts in two arguments");
      const _opts = bitLenOrOpts;
      if (_opts.BITS)
        _nbitLength = _opts.BITS;
      if (_opts.sqrt)
        _sqrt = _opts.sqrt;
      if (typeof _opts.isLE === "boolean")
        isLE = _opts.isLE;
      if (typeof _opts.modFromBytes === "boolean")
        modFromBytes = _opts.modFromBytes;
      allowedLengths = _opts.allowedLengths;
    } else {
      if (typeof bitLenOrOpts === "number")
        _nbitLength = bitLenOrOpts;
      if (opts.sqrt)
        _sqrt = opts.sqrt;
    }
    const { nBitLength: BITS, nByteLength: BYTES } = nLength(ORDER, _nbitLength);
    if (BYTES > 2048)
      throw new Error("invalid field: expected ORDER of <= 2048 bytes");
    let sqrtP;
    const f = Object.freeze({
      ORDER,
      isLE,
      BITS,
      BYTES,
      MASK: bitMask(BITS),
      ZERO: _0n2,
      ONE: _1n2,
      allowedLengths,
      create: (num2) => mod(num2, ORDER),
      isValid: (num2) => {
        if (typeof num2 !== "bigint")
          throw new Error("invalid field element: expected bigint, got " + typeof num2);
        return _0n2 <= num2 && num2 < ORDER;
      },
      is0: (num2) => num2 === _0n2,
      // is valid and invertible
      isValidNot0: (num2) => !f.is0(num2) && f.isValid(num2),
      isOdd: (num2) => (num2 & _1n2) === _1n2,
      neg: (num2) => mod(-num2, ORDER),
      eql: (lhs, rhs) => lhs === rhs,
      sqr: (num2) => mod(num2 * num2, ORDER),
      add: (lhs, rhs) => mod(lhs + rhs, ORDER),
      sub: (lhs, rhs) => mod(lhs - rhs, ORDER),
      mul: (lhs, rhs) => mod(lhs * rhs, ORDER),
      pow: (num2, power) => FpPow(f, num2, power),
      div: (lhs, rhs) => mod(lhs * invert(rhs, ORDER), ORDER),
      // Same as above, but doesn't normalize
      sqrN: (num2) => num2 * num2,
      addN: (lhs, rhs) => lhs + rhs,
      subN: (lhs, rhs) => lhs - rhs,
      mulN: (lhs, rhs) => lhs * rhs,
      inv: (num2) => invert(num2, ORDER),
      sqrt: _sqrt || ((n2) => {
        if (!sqrtP)
          sqrtP = FpSqrt(ORDER);
        return sqrtP(f, n2);
      }),
      toBytes: (num2) => isLE ? numberToBytesLE(num2, BYTES) : numberToBytesBE(num2, BYTES),
      fromBytes: (bytes2, skipValidation = true) => {
        if (allowedLengths) {
          if (!allowedLengths.includes(bytes2.length) || bytes2.length > BYTES) {
            throw new Error("Field.fromBytes: expected " + allowedLengths + " bytes, got " + bytes2.length);
          }
          const padded = new Uint8Array(BYTES);
          padded.set(bytes2, isLE ? 0 : padded.length - bytes2.length);
          bytes2 = padded;
        }
        if (bytes2.length !== BYTES)
          throw new Error("Field.fromBytes: expected " + BYTES + " bytes, got " + bytes2.length);
        let scalar = isLE ? bytesToNumberLE(bytes2) : bytesToNumberBE(bytes2);
        if (modFromBytes)
          scalar = mod(scalar, ORDER);
        if (!skipValidation) {
          if (!f.isValid(scalar))
            throw new Error("invalid field element: outside of range 0..ORDER");
        }
        return scalar;
      },
      // TODO: we don't need it here, move out to separate fn
      invertBatch: (lst) => FpInvertBatch(f, lst),
      // We can't move this out because Fp6, Fp12 implement it
      // and it's unclear what to return in there.
      cmov: (a, b, c) => c ? b : a
    });
    return Object.freeze(f);
  }

  // node_modules/@noble/curves/esm/abstract/curve.js
  /*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
  var _0n3 = BigInt(0);
  var _1n3 = BigInt(1);
  function negateCt(condition, item) {
    const neg = item.negate();
    return condition ? neg : item;
  }
  function normalizeZ(c, points) {
    const invertedZs = FpInvertBatch(c.Fp, points.map((p) => p.Z));
    return points.map((p, i) => c.fromAffine(p.toAffine(invertedZs[i])));
  }
  function validateW(W, bits) {
    if (!Number.isSafeInteger(W) || W <= 0 || W > bits)
      throw new Error("invalid window size, expected [1.." + bits + "], got W=" + W);
  }
  function calcWOpts(W, scalarBits) {
    validateW(W, scalarBits);
    const windows = Math.ceil(scalarBits / W) + 1;
    const windowSize = 2 ** (W - 1);
    const maxNumber = 2 ** W;
    const mask = bitMask(W);
    const shiftBy = BigInt(W);
    return { windows, windowSize, mask, maxNumber, shiftBy };
  }
  function calcOffsets(n2, window2, wOpts) {
    const { windowSize, mask, maxNumber, shiftBy } = wOpts;
    let wbits = Number(n2 & mask);
    let nextN = n2 >> shiftBy;
    if (wbits > windowSize) {
      wbits -= maxNumber;
      nextN += _1n3;
    }
    const offsetStart = window2 * windowSize;
    const offset = offsetStart + Math.abs(wbits) - 1;
    const isZero = wbits === 0;
    const isNeg = wbits < 0;
    const isNegF = window2 % 2 !== 0;
    const offsetF = offsetStart;
    return { nextN, offset, isZero, isNeg, isNegF, offsetF };
  }
  function validateMSMPoints(points, c) {
    if (!Array.isArray(points))
      throw new Error("array expected");
    points.forEach((p, i) => {
      if (!(p instanceof c))
        throw new Error("invalid point at index " + i);
    });
  }
  function validateMSMScalars(scalars, field2) {
    if (!Array.isArray(scalars))
      throw new Error("array of scalars expected");
    scalars.forEach((s2, i) => {
      if (!field2.isValid(s2))
        throw new Error("invalid scalar at index " + i);
    });
  }
  var pointPrecomputes = /* @__PURE__ */ new WeakMap();
  var pointWindowSizes = /* @__PURE__ */ new WeakMap();
  function getW(P) {
    return pointWindowSizes.get(P) || 1;
  }
  function assert0(n2) {
    if (n2 !== _0n3)
      throw new Error("invalid wNAF");
  }
  var wNAF = class {
    // Parametrized with a given Point class (not individual point)
    constructor(Point, bits) {
      this.BASE = Point.BASE;
      this.ZERO = Point.ZERO;
      this.Fn = Point.Fn;
      this.bits = bits;
    }
    // non-const time multiplication ladder
    _unsafeLadder(elm, n2, p = this.ZERO) {
      let d2 = elm;
      while (n2 > _0n3) {
        if (n2 & _1n3)
          p = p.add(d2);
        d2 = d2.double();
        n2 >>= _1n3;
      }
      return p;
    }
    /**
     * Creates a wNAF precomputation window. Used for caching.
     * Default window size is set by `utils.precompute()` and is equal to 8.
     * Number of precomputed points depends on the curve size:
     * 2^(𝑊−1) * (Math.ceil(𝑛 / 𝑊) + 1), where:
     * - 𝑊 is the window size
     * - 𝑛 is the bitlength of the curve order.
     * For a 256-bit curve and window size 8, the number of precomputed points is 128 * 33 = 4224.
     * @param point Point instance
     * @param W window size
     * @returns precomputed point tables flattened to a single array
     */
    precomputeWindow(point, W) {
      const { windows, windowSize } = calcWOpts(W, this.bits);
      const points = [];
      let p = point;
      let base = p;
      for (let window2 = 0; window2 < windows; window2++) {
        base = p;
        points.push(base);
        for (let i = 1; i < windowSize; i++) {
          base = base.add(p);
          points.push(base);
        }
        p = base.double();
      }
      return points;
    }
    /**
     * Implements ec multiplication using precomputed tables and w-ary non-adjacent form.
     * More compact implementation:
     * https://github.com/paulmillr/noble-secp256k1/blob/47cb1669b6e506ad66b35fe7d76132ae97465da2/index.ts#L502-L541
     * @returns real and fake (for const-time) points
     */
    wNAF(W, precomputes, n2) {
      if (!this.Fn.isValid(n2))
        throw new Error("invalid scalar");
      let p = this.ZERO;
      let f = this.BASE;
      const wo = calcWOpts(W, this.bits);
      for (let window2 = 0; window2 < wo.windows; window2++) {
        const { nextN, offset, isZero, isNeg, isNegF, offsetF } = calcOffsets(n2, window2, wo);
        n2 = nextN;
        if (isZero) {
          f = f.add(negateCt(isNegF, precomputes[offsetF]));
        } else {
          p = p.add(negateCt(isNeg, precomputes[offset]));
        }
      }
      assert0(n2);
      return { p, f };
    }
    /**
     * Implements ec unsafe (non const-time) multiplication using precomputed tables and w-ary non-adjacent form.
     * @param acc accumulator point to add result of multiplication
     * @returns point
     */
    wNAFUnsafe(W, precomputes, n2, acc = this.ZERO) {
      const wo = calcWOpts(W, this.bits);
      for (let window2 = 0; window2 < wo.windows; window2++) {
        if (n2 === _0n3)
          break;
        const { nextN, offset, isZero, isNeg } = calcOffsets(n2, window2, wo);
        n2 = nextN;
        if (isZero) {
          continue;
        } else {
          const item = precomputes[offset];
          acc = acc.add(isNeg ? item.negate() : item);
        }
      }
      assert0(n2);
      return acc;
    }
    getPrecomputes(W, point, transform) {
      let comp = pointPrecomputes.get(point);
      if (!comp) {
        comp = this.precomputeWindow(point, W);
        if (W !== 1) {
          if (typeof transform === "function")
            comp = transform(comp);
          pointPrecomputes.set(point, comp);
        }
      }
      return comp;
    }
    cached(point, scalar, transform) {
      const W = getW(point);
      return this.wNAF(W, this.getPrecomputes(W, point, transform), scalar);
    }
    unsafe(point, scalar, transform, prev) {
      const W = getW(point);
      if (W === 1)
        return this._unsafeLadder(point, scalar, prev);
      return this.wNAFUnsafe(W, this.getPrecomputes(W, point, transform), scalar, prev);
    }
    // We calculate precomputes for elliptic curve point multiplication
    // using windowed method. This specifies window size and
    // stores precomputed values. Usually only base point would be precomputed.
    createCache(P, W) {
      validateW(W, this.bits);
      pointWindowSizes.set(P, W);
      pointPrecomputes.delete(P);
    }
    hasCache(elm) {
      return getW(elm) !== 1;
    }
  };
  function mulEndoUnsafe(Point, point, k1, k2) {
    let acc = point;
    let p1 = Point.ZERO;
    let p2 = Point.ZERO;
    while (k1 > _0n3 || k2 > _0n3) {
      if (k1 & _1n3)
        p1 = p1.add(acc);
      if (k2 & _1n3)
        p2 = p2.add(acc);
      acc = acc.double();
      k1 >>= _1n3;
      k2 >>= _1n3;
    }
    return { p1, p2 };
  }
  function pippenger(c, fieldN, points, scalars) {
    validateMSMPoints(points, c);
    validateMSMScalars(scalars, fieldN);
    const plength = points.length;
    const slength = scalars.length;
    if (plength !== slength)
      throw new Error("arrays of points and scalars must have equal length");
    const zero = c.ZERO;
    const wbits = bitLen(BigInt(plength));
    let windowSize = 1;
    if (wbits > 12)
      windowSize = wbits - 3;
    else if (wbits > 4)
      windowSize = wbits - 2;
    else if (wbits > 0)
      windowSize = 2;
    const MASK = bitMask(windowSize);
    const buckets = new Array(Number(MASK) + 1).fill(zero);
    const lastBits = Math.floor((fieldN.BITS - 1) / windowSize) * windowSize;
    let sum = zero;
    for (let i = lastBits; i >= 0; i -= windowSize) {
      buckets.fill(zero);
      for (let j = 0; j < slength; j++) {
        const scalar = scalars[j];
        const wbits2 = Number(scalar >> BigInt(i) & MASK);
        buckets[wbits2] = buckets[wbits2].add(points[j]);
      }
      let resI = zero;
      for (let j = buckets.length - 1, sumI = zero; j > 0; j--) {
        sumI = sumI.add(buckets[j]);
        resI = resI.add(sumI);
      }
      sum = sum.add(resI);
      if (i !== 0)
        for (let j = 0; j < windowSize; j++)
          sum = sum.double();
    }
    return sum;
  }
  function createField(order, field2, isLE) {
    if (field2) {
      if (field2.ORDER !== order)
        throw new Error("Field.ORDER must match order: Fp == p, Fn == n");
      validateField(field2);
      return field2;
    } else {
      return Field(order, { isLE });
    }
  }
  function _createCurveFields(type, CURVE, curveOpts = {}, FpFnLE) {
    if (FpFnLE === void 0)
      FpFnLE = type === "edwards";
    if (!CURVE || typeof CURVE !== "object")
      throw new Error(`expected valid ${type} CURVE object`);
    for (const p of ["p", "n", "h"]) {
      const val = CURVE[p];
      if (!(typeof val === "bigint" && val > _0n3))
        throw new Error(`CURVE.${p} must be positive bigint`);
    }
    const Fp2 = createField(CURVE.p, curveOpts.Fp, FpFnLE);
    const Fn = createField(CURVE.n, curveOpts.Fn, FpFnLE);
    const _b = type === "weierstrass" ? "b" : "d";
    const params = ["Gx", "Gy", "a", _b];
    for (const p of params) {
      if (!Fp2.isValid(CURVE[p]))
        throw new Error(`CURVE.${p} must be valid field element of CURVE.Fp`);
    }
    CURVE = Object.freeze(Object.assign({}, CURVE));
    return { CURVE, Fp: Fp2, Fn };
  }

  // node_modules/@noble/curves/esm/abstract/weierstrass.js
  /*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
  var divNearest = (num2, den) => (num2 + (num2 >= 0 ? den : -den) / _2n2) / den;
  function _splitEndoScalar(k, basis, n2) {
    const [[a1, b1], [a2, b2]] = basis;
    const c1 = divNearest(b2 * k, n2);
    const c2 = divNearest(-b1 * k, n2);
    let k1 = k - c1 * a1 - c2 * a2;
    let k2 = -c1 * b1 - c2 * b2;
    const k1neg = k1 < _0n4;
    const k2neg = k2 < _0n4;
    if (k1neg)
      k1 = -k1;
    if (k2neg)
      k2 = -k2;
    const MAX_NUM = bitMask(Math.ceil(bitLen(n2) / 2)) + _1n4;
    if (k1 < _0n4 || k1 >= MAX_NUM || k2 < _0n4 || k2 >= MAX_NUM) {
      throw new Error("splitScalar (endomorphism): failed, k=" + k);
    }
    return { k1neg, k1, k2neg, k2 };
  }
  var _0n4 = BigInt(0);
  var _1n4 = BigInt(1);
  var _2n2 = BigInt(2);
  var _3n2 = BigInt(3);
  var _4n2 = BigInt(4);
  function _normFnElement(Fn, key) {
    const { BYTES: expected } = Fn;
    let num2;
    if (typeof key === "bigint") {
      num2 = key;
    } else {
      let bytes2 = ensureBytes("private key", key);
      try {
        num2 = Fn.fromBytes(bytes2);
      } catch (error) {
        throw new Error(`invalid private key: expected ui8a of size ${expected}, got ${typeof key}`);
      }
    }
    if (!Fn.isValidNot0(num2))
      throw new Error("invalid private key: out of range [1..N-1]");
    return num2;
  }
  function weierstrassN(params, extraOpts = {}) {
    const validated = _createCurveFields("weierstrass", params, extraOpts);
    const { Fp: Fp2, Fn } = validated;
    let CURVE = validated.CURVE;
    const { h: cofactor, n: CURVE_ORDER } = CURVE;
    _validateObject(extraOpts, {}, {
      allowInfinityPoint: "boolean",
      clearCofactor: "function",
      isTorsionFree: "function",
      fromBytes: "function",
      toBytes: "function",
      endo: "object",
      wrapPrivateKey: "boolean"
    });
    const { endo } = extraOpts;
    if (endo) {
      if (!Fp2.is0(CURVE.a) || typeof endo.beta !== "bigint" || !Array.isArray(endo.basises)) {
        throw new Error('invalid endo: expected "beta": bigint and "basises": array');
      }
    }
    const lengths = getWLengths(Fp2, Fn);
    function assertCompressionIsSupported() {
      if (!Fp2.isOdd)
        throw new Error("compression is not supported: Field does not have .isOdd()");
    }
    function pointToBytes2(_c, point, isCompressed) {
      const { x, y } = point.toAffine();
      const bx = Fp2.toBytes(x);
      _abool2(isCompressed, "isCompressed");
      if (isCompressed) {
        assertCompressionIsSupported();
        const hasEvenY = !Fp2.isOdd(y);
        return concatBytes(pprefix(hasEvenY), bx);
      } else {
        return concatBytes(Uint8Array.of(4), bx, Fp2.toBytes(y));
      }
    }
    function pointFromBytes2(bytes2) {
      _abytes2(bytes2, void 0, "Point");
      const { publicKey: comp, publicKeyUncompressed: uncomp } = lengths;
      const length = bytes2.length;
      const head = bytes2[0];
      const tail = bytes2.subarray(1);
      if (length === comp && (head === 2 || head === 3)) {
        const x = Fp2.fromBytes(tail);
        if (!Fp2.isValid(x))
          throw new Error("bad point: is not on curve, wrong x");
        const y2 = weierstrassEquation(x);
        let y;
        try {
          y = Fp2.sqrt(y2);
        } catch (sqrtError) {
          const err = sqrtError instanceof Error ? ": " + sqrtError.message : "";
          throw new Error("bad point: is not on curve, sqrt error" + err);
        }
        assertCompressionIsSupported();
        const isYOdd = Fp2.isOdd(y);
        const isHeadOdd = (head & 1) === 1;
        if (isHeadOdd !== isYOdd)
          y = Fp2.neg(y);
        return { x, y };
      } else if (length === uncomp && head === 4) {
        const L = Fp2.BYTES;
        const x = Fp2.fromBytes(tail.subarray(0, L));
        const y = Fp2.fromBytes(tail.subarray(L, L * 2));
        if (!isValidXY(x, y))
          throw new Error("bad point: is not on curve");
        return { x, y };
      } else {
        throw new Error(`bad point: got length ${length}, expected compressed=${comp} or uncompressed=${uncomp}`);
      }
    }
    const encodePoint = extraOpts.toBytes || pointToBytes2;
    const decodePoint = extraOpts.fromBytes || pointFromBytes2;
    function weierstrassEquation(x) {
      const x2 = Fp2.sqr(x);
      const x3 = Fp2.mul(x2, x);
      return Fp2.add(Fp2.add(x3, Fp2.mul(x, CURVE.a)), CURVE.b);
    }
    function isValidXY(x, y) {
      const left = Fp2.sqr(y);
      const right = weierstrassEquation(x);
      return Fp2.eql(left, right);
    }
    if (!isValidXY(CURVE.Gx, CURVE.Gy))
      throw new Error("bad curve params: generator point");
    const _4a3 = Fp2.mul(Fp2.pow(CURVE.a, _3n2), _4n2);
    const _27b2 = Fp2.mul(Fp2.sqr(CURVE.b), BigInt(27));
    if (Fp2.is0(Fp2.add(_4a3, _27b2)))
      throw new Error("bad curve params: a or b");
    function acoord(title, n2, banZero = false) {
      if (!Fp2.isValid(n2) || banZero && Fp2.is0(n2))
        throw new Error(`bad point coordinate ${title}`);
      return n2;
    }
    function aprjpoint(other) {
      if (!(other instanceof Point))
        throw new Error("ProjectivePoint expected");
    }
    function splitEndoScalarN(k) {
      if (!endo || !endo.basises)
        throw new Error("no endo");
      return _splitEndoScalar(k, endo.basises, Fn.ORDER);
    }
    const toAffineMemo = memoized((p, iz) => {
      const { X, Y, Z } = p;
      if (Fp2.eql(Z, Fp2.ONE))
        return { x: X, y: Y };
      const is0 = p.is0();
      if (iz == null)
        iz = is0 ? Fp2.ONE : Fp2.inv(Z);
      const x = Fp2.mul(X, iz);
      const y = Fp2.mul(Y, iz);
      const zz = Fp2.mul(Z, iz);
      if (is0)
        return { x: Fp2.ZERO, y: Fp2.ZERO };
      if (!Fp2.eql(zz, Fp2.ONE))
        throw new Error("invZ was invalid");
      return { x, y };
    });
    const assertValidMemo = memoized((p) => {
      if (p.is0()) {
        if (extraOpts.allowInfinityPoint && !Fp2.is0(p.Y))
          return;
        throw new Error("bad point: ZERO");
      }
      const { x, y } = p.toAffine();
      if (!Fp2.isValid(x) || !Fp2.isValid(y))
        throw new Error("bad point: x or y not field elements");
      if (!isValidXY(x, y))
        throw new Error("bad point: equation left != right");
      if (!p.isTorsionFree())
        throw new Error("bad point: not in prime-order subgroup");
      return true;
    });
    function finishEndo(endoBeta, k1p, k2p, k1neg, k2neg) {
      k2p = new Point(Fp2.mul(k2p.X, endoBeta), k2p.Y, k2p.Z);
      k1p = negateCt(k1neg, k1p);
      k2p = negateCt(k2neg, k2p);
      return k1p.add(k2p);
    }
    class Point {
      /** Does NOT validate if the point is valid. Use `.assertValidity()`. */
      constructor(X, Y, Z) {
        this.X = acoord("x", X);
        this.Y = acoord("y", Y, true);
        this.Z = acoord("z", Z);
        Object.freeze(this);
      }
      static CURVE() {
        return CURVE;
      }
      /** Does NOT validate if the point is valid. Use `.assertValidity()`. */
      static fromAffine(p) {
        const { x, y } = p || {};
        if (!p || !Fp2.isValid(x) || !Fp2.isValid(y))
          throw new Error("invalid affine point");
        if (p instanceof Point)
          throw new Error("projective point not allowed");
        if (Fp2.is0(x) && Fp2.is0(y))
          return Point.ZERO;
        return new Point(x, y, Fp2.ONE);
      }
      static fromBytes(bytes2) {
        const P = Point.fromAffine(decodePoint(_abytes2(bytes2, void 0, "point")));
        P.assertValidity();
        return P;
      }
      static fromHex(hex3) {
        return Point.fromBytes(ensureBytes("pointHex", hex3));
      }
      get x() {
        return this.toAffine().x;
      }
      get y() {
        return this.toAffine().y;
      }
      /**
       *
       * @param windowSize
       * @param isLazy true will defer table computation until the first multiplication
       * @returns
       */
      precompute(windowSize = 8, isLazy = true) {
        wnaf.createCache(this, windowSize);
        if (!isLazy)
          this.multiply(_3n2);
        return this;
      }
      // TODO: return `this`
      /** A point on curve is valid if it conforms to equation. */
      assertValidity() {
        assertValidMemo(this);
      }
      hasEvenY() {
        const { y } = this.toAffine();
        if (!Fp2.isOdd)
          throw new Error("Field doesn't support isOdd");
        return !Fp2.isOdd(y);
      }
      /** Compare one point to another. */
      equals(other) {
        aprjpoint(other);
        const { X: X1, Y: Y1, Z: Z1 } = this;
        const { X: X2, Y: Y2, Z: Z2 } = other;
        const U1 = Fp2.eql(Fp2.mul(X1, Z2), Fp2.mul(X2, Z1));
        const U2 = Fp2.eql(Fp2.mul(Y1, Z2), Fp2.mul(Y2, Z1));
        return U1 && U2;
      }
      /** Flips point to one corresponding to (x, -y) in Affine coordinates. */
      negate() {
        return new Point(this.X, Fp2.neg(this.Y), this.Z);
      }
      // Renes-Costello-Batina exception-free doubling formula.
      // There is 30% faster Jacobian formula, but it is not complete.
      // https://eprint.iacr.org/2015/1060, algorithm 3
      // Cost: 8M + 3S + 3*a + 2*b3 + 15add.
      double() {
        const { a, b } = CURVE;
        const b3 = Fp2.mul(b, _3n2);
        const { X: X1, Y: Y1, Z: Z1 } = this;
        let X3 = Fp2.ZERO, Y3 = Fp2.ZERO, Z3 = Fp2.ZERO;
        let t0 = Fp2.mul(X1, X1);
        let t1 = Fp2.mul(Y1, Y1);
        let t2 = Fp2.mul(Z1, Z1);
        let t3 = Fp2.mul(X1, Y1);
        t3 = Fp2.add(t3, t3);
        Z3 = Fp2.mul(X1, Z1);
        Z3 = Fp2.add(Z3, Z3);
        X3 = Fp2.mul(a, Z3);
        Y3 = Fp2.mul(b3, t2);
        Y3 = Fp2.add(X3, Y3);
        X3 = Fp2.sub(t1, Y3);
        Y3 = Fp2.add(t1, Y3);
        Y3 = Fp2.mul(X3, Y3);
        X3 = Fp2.mul(t3, X3);
        Z3 = Fp2.mul(b3, Z3);
        t2 = Fp2.mul(a, t2);
        t3 = Fp2.sub(t0, t2);
        t3 = Fp2.mul(a, t3);
        t3 = Fp2.add(t3, Z3);
        Z3 = Fp2.add(t0, t0);
        t0 = Fp2.add(Z3, t0);
        t0 = Fp2.add(t0, t2);
        t0 = Fp2.mul(t0, t3);
        Y3 = Fp2.add(Y3, t0);
        t2 = Fp2.mul(Y1, Z1);
        t2 = Fp2.add(t2, t2);
        t0 = Fp2.mul(t2, t3);
        X3 = Fp2.sub(X3, t0);
        Z3 = Fp2.mul(t2, t1);
        Z3 = Fp2.add(Z3, Z3);
        Z3 = Fp2.add(Z3, Z3);
        return new Point(X3, Y3, Z3);
      }
      // Renes-Costello-Batina exception-free addition formula.
      // There is 30% faster Jacobian formula, but it is not complete.
      // https://eprint.iacr.org/2015/1060, algorithm 1
      // Cost: 12M + 0S + 3*a + 3*b3 + 23add.
      add(other) {
        aprjpoint(other);
        const { X: X1, Y: Y1, Z: Z1 } = this;
        const { X: X2, Y: Y2, Z: Z2 } = other;
        let X3 = Fp2.ZERO, Y3 = Fp2.ZERO, Z3 = Fp2.ZERO;
        const a = CURVE.a;
        const b3 = Fp2.mul(CURVE.b, _3n2);
        let t0 = Fp2.mul(X1, X2);
        let t1 = Fp2.mul(Y1, Y2);
        let t2 = Fp2.mul(Z1, Z2);
        let t3 = Fp2.add(X1, Y1);
        let t4 = Fp2.add(X2, Y2);
        t3 = Fp2.mul(t3, t4);
        t4 = Fp2.add(t0, t1);
        t3 = Fp2.sub(t3, t4);
        t4 = Fp2.add(X1, Z1);
        let t5 = Fp2.add(X2, Z2);
        t4 = Fp2.mul(t4, t5);
        t5 = Fp2.add(t0, t2);
        t4 = Fp2.sub(t4, t5);
        t5 = Fp2.add(Y1, Z1);
        X3 = Fp2.add(Y2, Z2);
        t5 = Fp2.mul(t5, X3);
        X3 = Fp2.add(t1, t2);
        t5 = Fp2.sub(t5, X3);
        Z3 = Fp2.mul(a, t4);
        X3 = Fp2.mul(b3, t2);
        Z3 = Fp2.add(X3, Z3);
        X3 = Fp2.sub(t1, Z3);
        Z3 = Fp2.add(t1, Z3);
        Y3 = Fp2.mul(X3, Z3);
        t1 = Fp2.add(t0, t0);
        t1 = Fp2.add(t1, t0);
        t2 = Fp2.mul(a, t2);
        t4 = Fp2.mul(b3, t4);
        t1 = Fp2.add(t1, t2);
        t2 = Fp2.sub(t0, t2);
        t2 = Fp2.mul(a, t2);
        t4 = Fp2.add(t4, t2);
        t0 = Fp2.mul(t1, t4);
        Y3 = Fp2.add(Y3, t0);
        t0 = Fp2.mul(t5, t4);
        X3 = Fp2.mul(t3, X3);
        X3 = Fp2.sub(X3, t0);
        t0 = Fp2.mul(t3, t1);
        Z3 = Fp2.mul(t5, Z3);
        Z3 = Fp2.add(Z3, t0);
        return new Point(X3, Y3, Z3);
      }
      subtract(other) {
        return this.add(other.negate());
      }
      is0() {
        return this.equals(Point.ZERO);
      }
      /**
       * Constant time multiplication.
       * Uses wNAF method. Windowed method may be 10% faster,
       * but takes 2x longer to generate and consumes 2x memory.
       * Uses precomputes when available.
       * Uses endomorphism for Koblitz curves.
       * @param scalar by which the point would be multiplied
       * @returns New point
       */
      multiply(scalar) {
        const { endo: endo2 } = extraOpts;
        if (!Fn.isValidNot0(scalar))
          throw new Error("invalid scalar: out of range");
        let point, fake;
        const mul2 = (n2) => wnaf.cached(this, n2, (p) => normalizeZ(Point, p));
        if (endo2) {
          const { k1neg, k1, k2neg, k2 } = splitEndoScalarN(scalar);
          const { p: k1p, f: k1f } = mul2(k1);
          const { p: k2p, f: k2f } = mul2(k2);
          fake = k1f.add(k2f);
          point = finishEndo(endo2.beta, k1p, k2p, k1neg, k2neg);
        } else {
          const { p, f } = mul2(scalar);
          point = p;
          fake = f;
        }
        return normalizeZ(Point, [point, fake])[0];
      }
      /**
       * Non-constant-time multiplication. Uses double-and-add algorithm.
       * It's faster, but should only be used when you don't care about
       * an exposed secret key e.g. sig verification, which works over *public* keys.
       */
      multiplyUnsafe(sc) {
        const { endo: endo2 } = extraOpts;
        const p = this;
        if (!Fn.isValid(sc))
          throw new Error("invalid scalar: out of range");
        if (sc === _0n4 || p.is0())
          return Point.ZERO;
        if (sc === _1n4)
          return p;
        if (wnaf.hasCache(this))
          return this.multiply(sc);
        if (endo2) {
          const { k1neg, k1, k2neg, k2 } = splitEndoScalarN(sc);
          const { p1, p2 } = mulEndoUnsafe(Point, p, k1, k2);
          return finishEndo(endo2.beta, p1, p2, k1neg, k2neg);
        } else {
          return wnaf.unsafe(p, sc);
        }
      }
      multiplyAndAddUnsafe(Q, a, b) {
        const sum = this.multiplyUnsafe(a).add(Q.multiplyUnsafe(b));
        return sum.is0() ? void 0 : sum;
      }
      /**
       * Converts Projective point to affine (x, y) coordinates.
       * @param invertedZ Z^-1 (inverted zero) - optional, precomputation is useful for invertBatch
       */
      toAffine(invertedZ) {
        return toAffineMemo(this, invertedZ);
      }
      /**
       * Checks whether Point is free of torsion elements (is in prime subgroup).
       * Always torsion-free for cofactor=1 curves.
       */
      isTorsionFree() {
        const { isTorsionFree } = extraOpts;
        if (cofactor === _1n4)
          return true;
        if (isTorsionFree)
          return isTorsionFree(Point, this);
        return wnaf.unsafe(this, CURVE_ORDER).is0();
      }
      clearCofactor() {
        const { clearCofactor } = extraOpts;
        if (cofactor === _1n4)
          return this;
        if (clearCofactor)
          return clearCofactor(Point, this);
        return this.multiplyUnsafe(cofactor);
      }
      isSmallOrder() {
        return this.multiplyUnsafe(cofactor).is0();
      }
      toBytes(isCompressed = true) {
        _abool2(isCompressed, "isCompressed");
        this.assertValidity();
        return encodePoint(Point, this, isCompressed);
      }
      toHex(isCompressed = true) {
        return bytesToHex(this.toBytes(isCompressed));
      }
      toString() {
        return `<Point ${this.is0() ? "ZERO" : this.toHex()}>`;
      }
      // TODO: remove
      get px() {
        return this.X;
      }
      get py() {
        return this.X;
      }
      get pz() {
        return this.Z;
      }
      toRawBytes(isCompressed = true) {
        return this.toBytes(isCompressed);
      }
      _setWindowSize(windowSize) {
        this.precompute(windowSize);
      }
      static normalizeZ(points) {
        return normalizeZ(Point, points);
      }
      static msm(points, scalars) {
        return pippenger(Point, Fn, points, scalars);
      }
      static fromPrivateKey(privateKey) {
        return Point.BASE.multiply(_normFnElement(Fn, privateKey));
      }
    }
    Point.BASE = new Point(CURVE.Gx, CURVE.Gy, Fp2.ONE);
    Point.ZERO = new Point(Fp2.ZERO, Fp2.ONE, Fp2.ZERO);
    Point.Fp = Fp2;
    Point.Fn = Fn;
    const bits = Fn.BITS;
    const wnaf = new wNAF(Point, extraOpts.endo ? Math.ceil(bits / 2) : bits);
    Point.BASE.precompute(8);
    return Point;
  }
  function pprefix(hasEvenY) {
    return Uint8Array.of(hasEvenY ? 2 : 3);
  }
  function getWLengths(Fp2, Fn) {
    return {
      secretKey: Fn.BYTES,
      publicKey: 1 + Fp2.BYTES,
      publicKeyUncompressed: 1 + 2 * Fp2.BYTES,
      publicKeyHasPrefix: true,
      signature: 2 * Fn.BYTES
    };
  }

  // node_modules/@zkpassport/poseidon2/dist/esm/core/field.js
  var F1Field = class {
    constructor(prime) {
      this.zero = BigInt(0);
      this.one = BigInt(1);
      this.prime = prime;
    }
    e(x) {
      if (typeof x === "bigint") {
        return x % this.prime;
      } else {
        return BigInt(x) % this.prime;
      }
    }
    add(x, y) {
      return (x + y) % this.prime;
    }
    sub(x, y) {
      return (this.prime + x - y) % this.prime;
    }
    mul(x, y) {
      return x * y % this.prime;
    }
    square(x) {
      return x * x % this.prime;
    }
    div(x, y) {
      return x / y % this.prime;
    }
  };

  // node_modules/@zkpassport/poseidon2/dist/esm/core/poseidon2.js
  var Poseidon2 = class {
    constructor(params, primeField) {
      this.params = params;
      this.primeField = primeField;
    }
    getT() {
      return this.params.t;
    }
    sbox(input) {
      return input.map((x) => this.sboxP(x));
    }
    sboxP(input) {
      const input2 = this.primeField.square(input);
      if (this.params.d == 3) {
        return this.primeField.mul(input2, input);
      } else if (this.params.d == 5) {
        return this.primeField.mul(this.primeField.square(input2), input);
      } else if (this.params.d == 7) {
        return this.primeField.mul(this.primeField.square(input2), this.primeField.mul(input2, input));
      } else {
        throw new Error("Invalid d paramter, must be 3, 5 or 7");
      }
    }
    matmulExternal(input) {
      const t = this.params.t;
      if (t == 2) {
        const sum = this.primeField.add(input[0], input[1]);
        input[0] = this.primeField.add(input[0], sum);
        input[1] = this.primeField.add(input[1], sum);
      } else if (t == 3) {
        const sum = this.primeField.add(this.primeField.add(input[0], input[1]), input[2]);
        input[0] = this.primeField.add(input[0], sum);
        input[1] = this.primeField.add(input[1], sum);
        input[2] = this.primeField.add(input[2], sum);
      } else if (t == 4 || t == 8 || t == 12 || t == 16 || t == 20 || t == 24) {
        const t4 = t / 4;
        for (let i = 0; i < t4; i++) {
          const startIndex = i * 4;
          let t_0 = input[startIndex];
          t_0 = this.primeField.add(t_0, input[startIndex + 1]);
          let t_1 = input[startIndex + 2];
          t_1 = this.primeField.add(t_1, input[startIndex + 3]);
          let t_2 = input[startIndex + 1];
          t_2 = this.primeField.add(t_2, t_2);
          t_2 = this.primeField.add(t_2, t_1);
          let t_3 = input[startIndex + 3];
          t_3 = this.primeField.add(t_3, t_3);
          t_3 = this.primeField.add(t_3, t_0);
          let t_4 = t_1;
          t_4 = this.primeField.add(t_4, t_4);
          t_4 = this.primeField.add(t_4, t_4);
          t_4 = this.primeField.add(t_4, t_3);
          let t_5 = t_0;
          t_5 = this.primeField.add(t_5, t_5);
          t_5 = this.primeField.add(t_5, t_5);
          t_5 = this.primeField.add(t_5, t_2);
          let t_6 = t_3;
          t_6 = this.primeField.add(t_6, t_5);
          let t_7 = t_2;
          t_7 = this.primeField.add(t_7, t_4);
          input[startIndex] = t_6;
          input[startIndex + 1] = t_5;
          input[startIndex + 2] = t_7;
          input[startIndex + 3] = t_4;
        }
        if (t > 4) {
          const stored = [
            this.primeField.zero,
            this.primeField.zero,
            this.primeField.zero,
            this.primeField.zero
          ];
          for (let l = 0; l < 4; l++) {
            stored[l] = input[l];
            for (let j = 1; j < t4; j++) {
              stored[l] = this.primeField.add(stored[l], input[4 * j + l]);
            }
          }
          for (let i = 0; i < input.length; i++) {
            input[i] = this.primeField.add(input[i], stored[i % 4]);
          }
        }
      } else {
        throw new Error("Invalid t parameter, must be 2, 3, 4, 8, 12, 16, 20 or 24");
      }
      return input;
    }
    matmulInternal(input) {
      const t = this.params.t;
      if (t == 2) {
        const sum = this.primeField.add(input[0], input[1]);
        input[0] = this.primeField.add(input[0], sum);
        input[1] = this.primeField.add(this.primeField.add(input[1], input[1]), sum);
      } else if (t == 3) {
        const sum = this.primeField.add(this.primeField.add(input[0], input[1]), input[2]);
        input[0] = this.primeField.add(input[0], sum);
        input[1] = this.primeField.add(input[1], sum);
        input[2] = this.primeField.add(this.primeField.add(input[2], input[2]), sum);
      } else if (t == 4 || t == 8 || t == 12 || t == 16 || t == 20 || t == 24) {
        let sum = input[0];
        for (let i = 1; i < t; i++) {
          sum = this.primeField.add(sum, input[i]);
        }
        for (let i = 0; i < input.length; i++) {
          input[i] = this.primeField.add(this.primeField.mul(this.params.mat_internal_diag_m_1[i], input[i]), sum);
        }
      } else {
        throw new Error("Invalid t parameter, must be 2, 3, 4, 8, 12, 16, 20 or 24");
      }
      return input;
    }
    permute(input) {
      const t = this.params.t;
      if (input.length != t) {
        throw new Error("Invalid input length");
      }
      let current_state = input;
      this.matmulExternal(current_state);
      for (let r = 0; r < this.params.rounds_f_beginning; r++) {
        current_state = this.addRc(current_state, this.params.round_constants[r]);
        current_state = this.sbox(current_state);
        this.matmulExternal(current_state);
      }
      const p_end = this.params.rounds_f_beginning + this.params.rounds_p;
      for (let r = this.params.rounds_f_beginning; r < p_end; r++) {
        current_state[0] = this.primeField.add(current_state[0], this.params.round_constants[r][0]);
        current_state[0] = this.sboxP(current_state[0]);
        this.matmulInternal(current_state);
      }
      for (let r = p_end; r < this.params.rounds; r++) {
        current_state = this.addRc(current_state, this.params.round_constants[r]);
        current_state = this.sbox(current_state);
        this.matmulExternal(current_state);
      }
      return current_state;
    }
    addRc(input, rc) {
      return input.map((a, i) => this.primeField.add(a, rc[i]));
    }
  };

  // node_modules/@zkpassport/poseidon2/dist/esm/core/poseidon2params.js
  function getPoseidon2Params(t, d2, rounds_f, rounds_p, mat_internal_diag_m_1, mat_internal, round_constants) {
    const r = rounds_f / 2;
    const rounds = rounds_f + rounds_p;
    return {
      t,
      d: d2,
      rounds_f_beginning: r,
      rounds_p,
      rounds_f_end: r,
      rounds,
      mat_internal_diag_m_1,
      _mat_internal: mat_internal,
      round_constants
    };
  }

  // node_modules/@zkpassport/poseidon2/dist/esm/bn254/constants.js
  var MAT_DIAG4_M_1 = [
    BigInt("0x10dc6e9c006ea38b04b1e03b4bd9490c0d03f98929ca1d7fb56821fd19d3b6e7"),
    BigInt("0x0c28145b6a44df3e0149b3d0a30b3bb599df9756d4dd9b84a86b38cfb45a740b"),
    BigInt("0x00544b8338791518b2c7645a50392798b21f75bb60e3596170067d00141cac15"),
    BigInt("0x222c01175718386f2e2e82eb122789e352e105a3b8fa852613bc534433ee428b")
  ];
  var MAT_INTERNAL4 = [
    [
      BigInt("0x10dc6e9c006ea38b04b1e03b4bd9490c0d03f98929ca1d7fb56821fd19d3b6e8"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001")
    ],
    [
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001"),
      BigInt("0x0c28145b6a44df3e0149b3d0a30b3bb599df9756d4dd9b84a86b38cfb45a740c"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001")
    ],
    [
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001"),
      BigInt("0x00544b8338791518b2c7645a50392798b21f75bb60e3596170067d00141cac16"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001")
    ],
    [
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001"),
      BigInt("0x222c01175718386f2e2e82eb122789e352e105a3b8fa852613bc534433ee428c")
    ]
  ];
  var RC4 = [
    [
      BigInt("0x19b849f69450b06848da1d39bd5e4a4302bb86744edc26238b0878e269ed23e5"),
      BigInt("0x265ddfe127dd51bd7239347b758f0a1320eb2cc7450acc1dad47f80c8dcf34d6"),
      BigInt("0x199750ec472f1809e0f66a545e1e51624108ac845015c2aa3dfc36bab497d8aa"),
      BigInt("0x157ff3fe65ac7208110f06a5f74302b14d743ea25067f0ffd032f787c7f1cdf8")
    ],
    [
      BigInt("0x2e49c43c4569dd9c5fd35ac45fca33f10b15c590692f8beefe18f4896ac94902"),
      BigInt("0x0e35fb89981890520d4aef2b6d6506c3cb2f0b6973c24fa82731345ffa2d1f1e"),
      BigInt("0x251ad47cb15c4f1105f109ae5e944f1ba9d9e7806d667ffec6fe723002e0b996"),
      BigInt("0x13da07dc64d428369873e97160234641f8beb56fdd05e5f3563fa39d9c22df4e")
    ],
    [
      BigInt("0x0c009b84e650e6d23dc00c7dccef7483a553939689d350cd46e7b89055fd4738"),
      BigInt("0x011f16b1c63a854f01992e3956f42d8b04eb650c6d535eb0203dec74befdca06"),
      BigInt("0x0ed69e5e383a688f209d9a561daa79612f3f78d0467ad45485df07093f367549"),
      BigInt("0x04dba94a7b0ce9e221acad41472b6bbe3aec507f5eb3d33f463672264c9f789b")
    ],
    [
      BigInt("0x0a3f2637d840f3a16eb094271c9d237b6036757d4bb50bf7ce732ff1d4fa28e8"),
      BigInt("0x259a666f129eea198f8a1c502fdb38fa39b1f075569564b6e54a485d1182323f"),
      BigInt("0x28bf7459c9b2f4c6d8e7d06a4ee3a47f7745d4271038e5157a32fdf7ede0d6a1"),
      BigInt("0x0a1ca941f057037526ea200f489be8d4c37c85bbcce6a2aeec91bd6941432447")
    ],
    [
      BigInt("0x0c6f8f958be0e93053d7fd4fc54512855535ed1539f051dcb43a26fd926361cf"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x123106a93cd17578d426e8128ac9d90aa9e8a00708e296e084dd57e69caaf811"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x26e1ba52ad9285d97dd3ab52f8e840085e8fa83ff1e8f1877b074867cd2dee75"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x1cb55cad7bd133de18a64c5c47b9c97cbe4d8b7bf9e095864471537e6a4ae2c5"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x1dcd73e46acd8f8e0e2c7ce04bde7f6d2a53043d5060a41c7143f08e6e9055d0"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x011003e32f6d9c66f5852f05474a4def0cda294a0eb4e9b9b12b9bb4512e5574"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x2b1e809ac1d10ab29ad5f20d03a57dfebadfe5903f58bafed7c508dd2287ae8c"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x2539de1785b735999fb4dac35ee17ed0ef995d05ab2fc5faeaa69ae87bcec0a5"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x0c246c5a2ef8ee0126497f222b3e0a0ef4e1c3d41c86d46e43982cb11d77951d"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x192089c4974f68e95408148f7c0632edbb09e6a6ad1a1c2f3f0305f5d03b527b"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x1eae0ad8ab68b2f06a0ee36eeb0d0c058529097d91096b756d8fdc2fb5a60d85"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x179190e5d0e22179e46f8282872abc88db6e2fdc0dee99e69768bd98c5d06bfb"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x29bb9e2c9076732576e9a81c7ac4b83214528f7db00f31bf6cafe794a9b3cd1c"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x225d394e42207599403efd0c2464a90d52652645882aac35b10e590e6e691e08"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x064760623c25c8cf753d238055b444532be13557451c087de09efd454b23fd59"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x10ba3a0e01df92e87f301c4b716d8a394d67f4bf42a75c10922910a78f6b5b87"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x0e070bf53f8451b24f9c6e96b0c2a801cb511bc0c242eb9d361b77693f21471c"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x1b94cd61b051b04dd39755ff93821a73ccd6cb11d2491d8aa7f921014de252fb"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x1d7cb39bafb8c744e148787a2e70230f9d4e917d5713bb050487b5aa7d74070b"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x2ec93189bd1ab4f69117d0fe980c80ff8785c2961829f701bb74ac1f303b17db"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x2db366bfdd36d277a692bb825b86275beac404a19ae07a9082ea46bd83517926"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x062100eb485db06269655cf186a68532985275428450359adc99cec6960711b8"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x0761d33c66614aaa570e7f1e8244ca1120243f92fa59e4f900c567bf41f5a59b"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x20fc411a114d13992c2705aa034e3f315d78608a0f7de4ccf7a72e494855ad0d"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x25b5c004a4bdfcb5add9ec4e9ab219ba102c67e8b3effb5fc3a30f317250bc5a"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x23b1822d278ed632a494e58f6df6f5ed038b186d8474155ad87e7dff62b37f4b"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x22734b4c5c3f9493606c4ba9012499bf0f14d13bfcfcccaa16102a29cc2f69e0"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x26c0c8fe09eb30b7e27a74dc33492347e5bdff409aa3610254413d3fad795ce5"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x070dd0ccb6bd7bbae88eac03fa1fbb26196be3083a809829bbd626df348ccad9"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x12b6595bdb329b6fb043ba78bb28c3bec2c0a6de46d8c5ad6067c4ebfd4250da"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x248d97d7f76283d63bec30e7a5876c11c06fca9b275c671c5e33d95bb7e8d729"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x1a306d439d463b0816fc6fd64cc939318b45eb759ddde4aa106d15d9bd9baaaa"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x28a8f8372e3c38daced7c00421cb4621f4f1b54ddc27821b0d62d3d6ec7c56cf"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x0094975717f9a8a8bb35152f24d43294071ce320c829f388bc852183e1e2ce7e"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x04d5ee4c3aa78f7d80fde60d716480d3593f74d4f653ae83f4103246db2e8d65"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x2a6cf5e9aa03d4336349ad6fb8ed2269c7bef54b8822cc76d08495c12efde187"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x2304d31eaab960ba9274da43e19ddeb7f792180808fd6e43baae48d7efcba3f3"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x03fd9ac865a4b2a6d5e7009785817249bff08a7e0726fcb4e1c11d39d199f0b0"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x00b7258ded52bbda2248404d55ee5044798afc3a209193073f7954d4d63b0b64"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x159f81ada0771799ec38fca2d4bf65ebb13d3a74f3298db36272c5ca65e92d9a"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x1ef90e67437fbc8550237a75bc28e3bb9000130ea25f0c5471e144cf4264431f"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x1e65f838515e5ff0196b49aa41a2d2568df739bc176b08ec95a79ed82932e30d"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x2b1b045def3a166cec6ce768d079ba74b18c844e570e1f826575c1068c94c33f"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x0832e5753ceb0ff6402543b1109229c165dc2d73bef715e3f1c6e07c168bb173"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x02f614e9cedfb3dc6b762ae0a37d41bab1b841c2e8b6451bc5a8e3c390b6ad16"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x0e2427d38bd46a60dd640b8e362cad967370ebb777bedff40f6a0be27e7ed705"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x0493630b7c670b6deb7c84d414e7ce79049f0ec098c3c7c50768bbe29214a53a"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x22ead100e8e482674decdab17066c5a26bb1515355d5461a3dc06cc85327cea9"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x25b3e56e655b42cdaae2626ed2554d48583f1ae35626d04de5084e0b6d2a6f16"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x1e32752ada8836ef5837a6cde8ff13dbb599c336349e4c584b4fdc0a0cf6f9d0"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x2fa2a871c15a387cc50f68f6f3c3455b23c00995f05078f672a9864074d412e5"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x2f569b8a9a4424c9278e1db7311e889f54ccbf10661bab7fcd18e7c7a7d83505"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x044cb455110a8fdd531ade530234c518a7df93f7332ffd2144165374b246b43d"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x227808de93906d5d420246157f2e42b191fe8c90adfe118178ddc723a5319025"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x02fcca2934e046bc623adead873579865d03781ae090ad4a8579d2e7a6800355"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x0ef915f0ac120b876abccceb344a1d36bad3f3c5ab91a8ddcbec2e060d8befac"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x1797130f4b7a3e1777eb757bc6f287f6ab0fb85f6be63b09f3b16ef2b1405d38"),
      BigInt("0x0a76225dc04170ae3306c85abab59e608c7f497c20156d4d36c668555decc6e5"),
      BigInt("0x1fffb9ec1992d66ba1e77a7b93209af6f8fa76d48acb664796174b5326a31a5c"),
      BigInt("0x25721c4fc15a3f2853b57c338fa538d85f8fbba6c6b9c6090611889b797b9c5f")
    ],
    [
      BigInt("0x0c817fd42d5f7a41215e3d07ba197216adb4c3790705da95eb63b982bfcaf75a"),
      BigInt("0x13abe3f5239915d39f7e13c2c24970b6df8cf86ce00a22002bc15866e52b5a96"),
      BigInt("0x2106feea546224ea12ef7f39987a46c85c1bc3dc29bdbd7a92cd60acb4d391ce"),
      BigInt("0x21ca859468a746b6aaa79474a37dab49f1ca5a28c748bc7157e1b3345bb0f959")
    ],
    [
      BigInt("0x05ccd6255c1e6f0c5cf1f0df934194c62911d14d0321662a8f1a48999e34185b"),
      BigInt("0x0f0e34a64b70a626e464d846674c4c8816c4fb267fe44fe6ea28678cb09490a4"),
      BigInt("0x0558531a4e25470c6157794ca36d0e9647dbfcfe350d64838f5b1a8a2de0d4bf"),
      BigInt("0x09d3dca9173ed2faceea125157683d18924cadad3f655a60b72f5864961f1455")
    ],
    [
      BigInt("0x0328cbd54e8c0913493f866ed03d218bf23f92d68aaec48617d4c722e5bd4335"),
      BigInt("0x2bf07216e2aff0a223a487b1a7094e07e79e7bcc9798c648ee3347dd5329d34b"),
      BigInt("0x1daf345a58006b736499c583cb76c316d6f78ed6a6dffc82111e11a63fe412df"),
      BigInt("0x176563472456aaa746b694c60e1823611ef39039b2edc7ff391e6f2293d2c404")
    ]
  ];

  // node_modules/@zkpassport/poseidon2/dist/esm/bn254/instance.js
  var bn254Field = new F1Field(BigInt("21888242871839275222246405745257275088548364400416034343698204186575808495617"));
  var instance = null;
  function getPoseidon2BN254() {
    if (!instance) {
      instance = new Poseidon2(getPoseidon2Params(4, 5, 8, 56, MAT_DIAG4_M_1, MAT_INTERNAL4, RC4), bn254Field);
    }
    return instance;
  }

  // node_modules/@zkpassport/poseidon2/dist/esm/bn254/hash.js
  var F = getPoseidon2BN254().primeField;
  var permute = getPoseidon2BN254().permute.bind(getPoseidon2BN254());
  var Mode;
  (function(Mode3) {
    Mode3[Mode3["ABSORB"] = 0] = "ABSORB";
    Mode3[Mode3["SQUEEZE"] = 1] = "SQUEEZE";
  })(Mode || (Mode = {}));

  // node_modules/@zkpassport/poseidon2/dist/esm/bn254/hash-async.js
  var F2 = getPoseidon2BN254().primeField;
  var permute2 = getPoseidon2BN254().permute.bind(getPoseidon2BN254());
  var Mode2;
  (function(Mode3) {
    Mode3[Mode3["ABSORB"] = 0] = "ABSORB";
    Mode3[Mode3["SQUEEZE"] = 1] = "SQUEEZE";
  })(Mode2 || (Mode2 = {}));

  // node_modules/@zkpassport/poseidon2/dist/esm/bn254/index.js
  var permute3 = (input) => getPoseidon2BN254().permute(input);
  var F3 = getPoseidon2BN254().primeField;

  // vendor/confidential-sdk/dist/crypto/poseidon2.js
  function sponge(inputs) {
    const m = inputs.length;
    const iv = frMod(BigInt(m) * POSEIDON2_IV_BASE);
    let state = [0n, 0n, 0n, iv];
    const full = Math.floor(m / 3);
    for (let i = 0; i < full; i++) {
      state[0] = frAdd(state[0], inputs[i * 3]);
      state[1] = frAdd(state[1], inputs[i * 3 + 1]);
      state[2] = frAdd(state[2], inputs[i * 3 + 2]);
      state = permute3(state);
    }
    const remainder = m - full * 3;
    if (remainder !== 0 || m === 0) {
      for (let i = 0; i < remainder; i++) {
        state[i] = frAdd(state[i], inputs[full * 3 + i]);
      }
      state = permute3(state);
    }
    return state[0];
  }
  function poseidonWithDomain(d2, inputs) {
    return sponge([d2, ...inputs]);
  }
  function spongeSqueeze3(d2, sx, sigma) {
    const iv = frMod(3n * POSEIDON2_IV_BASE);
    const state = permute3([d2, sx, sigma, iv]);
    return [state[0], state[1], state[2]];
  }
  function spongeSqueeze2(d2, sx, sigma) {
    const [m0, m1] = spongeSqueeze3(d2, sx, sigma);
    return [m0, m1];
  }
  var vkFromSk = (sk, addrF) => poseidonWithDomain(DOMAIN.VIEWING_KEY, [sk, addrF]);
  var deriveSpendR = (vk, sigma) => poseidonWithDomain(DOMAIN.SPEND_RANDOMNESS, [vk, sigma]);
  var deriveTransferBlind = (s2, sigma) => poseidonWithDomain(DOMAIN.TRANSFER_BLINDING, [s2, sigma]);
  var deriveEphemeralRE = (vk, sigma) => {
    const rE = poseidonWithDomain(DOMAIN.EPHEMERAL_KEY, [vk, sigma]);
    if (rE === 0n)
      throw new ZeroEphemeralScalarError();
    return rE;
  };
  var ZeroEphemeralScalarError = class extends Error {
    constructor() {
      super("derived r_e is zero - resample sigma");
      this.name = "ZeroEphemeralScalarError";
    }
  };
  var encryptAmount = (vTransfer, s2, sigma) => frAdd(vTransfer, poseidonWithDomain(DOMAIN.TRANSFER_AMOUNT, [s2, sigma]));
  var encryptBalance = (vNew, vk, sigma) => frAdd(vNew, poseidonWithDomain(DOMAIN.ENCRYPTED_BALANCE, [vk, sigma]));
  function encryptAuditorSender(sAs, sigma, plain) {
    const [m0, m1, m2] = spongeSqueeze3(DOMAIN.AUDITOR_SENDER, sAs, sigma);
    return {
      vAudS: frAdd(plain.amount, m0),
      bAudS: frAdd(plain.vNew, m1),
      rAudS: frAdd(plain.rNew, m2)
    };
  }

  // vendor/confidential-sdk/dist/crypto/grumpkin.js
  var Fr = Field(FR_MODULUS);
  var Fp = Field(FP_MODULUS);
  var Grumpkin = weierstrassN({
    p: FR_MODULUS,
    n: FP_MODULUS,
    h: 1n,
    a: 0n,
    b: Fr.create(-17n),
    Gx: G_X,
    Gy: G_Y
  }, {
    Fp: Fr,
    Fn: Fp,
    allowInfinityPoint: true
  });
  var G = Grumpkin.BASE;
  var H = Grumpkin.fromAffine({ x: H_X, y: H_Y });
  var IDENTITY = Grumpkin.ZERO;
  function scalarMul(scalar, p) {
    let s2 = scalar % FP_MODULUS;
    if (s2 < 0n)
      s2 += FP_MODULUS;
    if (s2 === 0n)
      return Grumpkin.ZERO;
    return p.multiply(s2);
  }
  function commit(value, randomness) {
    return scalarMul(value, G).add(scalarMul(randomness, H));
  }
  function ecdh(scalar, p) {
    const s2 = scalarMul(scalar, p);
    if (s2.is0())
      throw new Error("ecdh produced the identity (degenerate key)");
    const { x, y } = s2.toAffine();
    return poseidonWithDomain(DOMAIN.ECDH_SHARED_SECRET, [x, y]);
  }
  function pointCoords(p) {
    if (p.is0())
      return { x: 0n, y: 0n };
    return p.toAffine();
  }
  function pointToBytes(p) {
    const out = new Uint8Array(64);
    if (p.is0())
      return out;
    const { x, y } = p.toAffine();
    out.set(toBytes32BE(x), 0);
    out.set(toBytes32BE(y), 32);
    return out;
  }
  function pointFromBytes(b) {
    if (b.length !== 64)
      throw new Error(`expected 64 bytes, got ${b.length}`);
    let allZero = true;
    for (const byte of b) {
      if (byte !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero)
      return Grumpkin.ZERO;
    const x = fromBytesBE(b.subarray(0, 32));
    const y = fromBytesBE(b.subarray(32, 64));
    return Grumpkin.fromAffine({ x, y });
  }

  // vendor/confidential-sdk/dist/crypto/keys.js
  function deriveKeys(sk, addrF) {
    const vk = vkFromSk(sk, addrF);
    const Y = scalarMul(sk, H);
    const PVK = scalarMul(vk, H);
    return { sk, vk, Y, PVK, addrF };
  }
  function generateKeys(addrF) {
    return deriveKeys(randomScalar(), addrF);
  }

  // node_modules/@noble/hashes/esm/utils.js
  /*! noble-hashes - MIT License (c) 2022 Paul Miller (paulmillr.com) */
  function isBytes2(a) {
    return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array";
  }
  function abytes2(b, ...lengths) {
    if (!isBytes2(b))
      throw new Error("Uint8Array expected");
    if (lengths.length > 0 && !lengths.includes(b.length))
      throw new Error("Uint8Array expected of length " + lengths + ", got length=" + b.length);
  }
  function aexists(instance2, checkFinished = true) {
    if (instance2.destroyed)
      throw new Error("Hash instance has been destroyed");
    if (checkFinished && instance2.finished)
      throw new Error("Hash#digest() has already been called");
  }
  function aoutput(out, instance2) {
    abytes2(out);
    const min = instance2.outputLen;
    if (out.length < min) {
      throw new Error("digestInto() expects output buffer of length at least " + min);
    }
  }
  function clean(...arrays) {
    for (let i = 0; i < arrays.length; i++) {
      arrays[i].fill(0);
    }
  }
  function createView(arr) {
    return new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
  }
  function rotr(word, shift) {
    return word << 32 - shift | word >>> shift;
  }
  function utf8ToBytes2(str) {
    if (typeof str !== "string")
      throw new Error("string expected");
    return new Uint8Array(new TextEncoder().encode(str));
  }
  function toBytes(data2) {
    if (typeof data2 === "string")
      data2 = utf8ToBytes2(data2);
    abytes2(data2);
    return data2;
  }
  var Hash = class {
  };
  function createHasher(hashCons) {
    const hashC = (msg) => hashCons().update(toBytes(msg)).digest();
    const tmp = hashCons();
    hashC.outputLen = tmp.outputLen;
    hashC.blockLen = tmp.blockLen;
    hashC.create = () => hashCons();
    return hashC;
  }

  // node_modules/@noble/hashes/esm/_md.js
  function setBigUint64(view, byteOffset, value, isLE) {
    if (typeof view.setBigUint64 === "function")
      return view.setBigUint64(byteOffset, value, isLE);
    const _32n = BigInt(32);
    const _u32_max = BigInt(4294967295);
    const wh = Number(value >> _32n & _u32_max);
    const wl = Number(value & _u32_max);
    const h2 = isLE ? 4 : 0;
    const l = isLE ? 0 : 4;
    view.setUint32(byteOffset + h2, wh, isLE);
    view.setUint32(byteOffset + l, wl, isLE);
  }
  function Chi(a, b, c) {
    return a & b ^ ~a & c;
  }
  function Maj(a, b, c) {
    return a & b ^ a & c ^ b & c;
  }
  var HashMD = class extends Hash {
    constructor(blockLen, outputLen, padOffset, isLE) {
      super();
      this.finished = false;
      this.length = 0;
      this.pos = 0;
      this.destroyed = false;
      this.blockLen = blockLen;
      this.outputLen = outputLen;
      this.padOffset = padOffset;
      this.isLE = isLE;
      this.buffer = new Uint8Array(blockLen);
      this.view = createView(this.buffer);
    }
    update(data2) {
      aexists(this);
      data2 = toBytes(data2);
      abytes2(data2);
      const { view, buffer, blockLen } = this;
      const len = data2.length;
      for (let pos = 0; pos < len; ) {
        const take = Math.min(blockLen - this.pos, len - pos);
        if (take === blockLen) {
          const dataView = createView(data2);
          for (; blockLen <= len - pos; pos += blockLen)
            this.process(dataView, pos);
          continue;
        }
        buffer.set(data2.subarray(pos, pos + take), this.pos);
        this.pos += take;
        pos += take;
        if (this.pos === blockLen) {
          this.process(view, 0);
          this.pos = 0;
        }
      }
      this.length += data2.length;
      this.roundClean();
      return this;
    }
    digestInto(out) {
      aexists(this);
      aoutput(out, this);
      this.finished = true;
      const { buffer, view, blockLen, isLE } = this;
      let { pos } = this;
      buffer[pos++] = 128;
      clean(this.buffer.subarray(pos));
      if (this.padOffset > blockLen - pos) {
        this.process(view, 0);
        pos = 0;
      }
      for (let i = pos; i < blockLen; i++)
        buffer[i] = 0;
      setBigUint64(view, blockLen - 8, BigInt(this.length * 8), isLE);
      this.process(view, 0);
      const oview = createView(out);
      const len = this.outputLen;
      if (len % 4)
        throw new Error("_sha2: outputLen should be aligned to 32bit");
      const outLen = len / 4;
      const state = this.get();
      if (outLen > state.length)
        throw new Error("_sha2: outputLen bigger than state");
      for (let i = 0; i < outLen; i++)
        oview.setUint32(4 * i, state[i], isLE);
    }
    digest() {
      const { buffer, outputLen } = this;
      this.digestInto(buffer);
      const res = buffer.slice(0, outputLen);
      this.destroy();
      return res;
    }
    _cloneInto(to) {
      to || (to = new this.constructor());
      to.set(...this.get());
      const { blockLen, buffer, length, finished, destroyed, pos } = this;
      to.destroyed = destroyed;
      to.finished = finished;
      to.length = length;
      to.pos = pos;
      if (length % blockLen)
        to.buffer.set(buffer);
      return to;
    }
    clone() {
      return this._cloneInto();
    }
  };
  var SHA256_IV = /* @__PURE__ */ Uint32Array.from([
    1779033703,
    3144134277,
    1013904242,
    2773480762,
    1359893119,
    2600822924,
    528734635,
    1541459225
  ]);

  // node_modules/@noble/hashes/esm/sha2.js
  var SHA256_K = /* @__PURE__ */ Uint32Array.from([
    1116352408,
    1899447441,
    3049323471,
    3921009573,
    961987163,
    1508970993,
    2453635748,
    2870763221,
    3624381080,
    310598401,
    607225278,
    1426881987,
    1925078388,
    2162078206,
    2614888103,
    3248222580,
    3835390401,
    4022224774,
    264347078,
    604807628,
    770255983,
    1249150122,
    1555081692,
    1996064986,
    2554220882,
    2821834349,
    2952996808,
    3210313671,
    3336571891,
    3584528711,
    113926993,
    338241895,
    666307205,
    773529912,
    1294757372,
    1396182291,
    1695183700,
    1986661051,
    2177026350,
    2456956037,
    2730485921,
    2820302411,
    3259730800,
    3345764771,
    3516065817,
    3600352804,
    4094571909,
    275423344,
    430227734,
    506948616,
    659060556,
    883997877,
    958139571,
    1322822218,
    1537002063,
    1747873779,
    1955562222,
    2024104815,
    2227730452,
    2361852424,
    2428436474,
    2756734187,
    3204031479,
    3329325298
  ]);
  var SHA256_W = /* @__PURE__ */ new Uint32Array(64);
  var SHA256 = class extends HashMD {
    constructor(outputLen = 32) {
      super(64, outputLen, 8, false);
      this.A = SHA256_IV[0] | 0;
      this.B = SHA256_IV[1] | 0;
      this.C = SHA256_IV[2] | 0;
      this.D = SHA256_IV[3] | 0;
      this.E = SHA256_IV[4] | 0;
      this.F = SHA256_IV[5] | 0;
      this.G = SHA256_IV[6] | 0;
      this.H = SHA256_IV[7] | 0;
    }
    get() {
      const { A, B, C, D, E, F: F4, G: G2, H: H2 } = this;
      return [A, B, C, D, E, F4, G2, H2];
    }
    // prettier-ignore
    set(A, B, C, D, E, F4, G2, H2) {
      this.A = A | 0;
      this.B = B | 0;
      this.C = C | 0;
      this.D = D | 0;
      this.E = E | 0;
      this.F = F4 | 0;
      this.G = G2 | 0;
      this.H = H2 | 0;
    }
    process(view, offset) {
      for (let i = 0; i < 16; i++, offset += 4)
        SHA256_W[i] = view.getUint32(offset, false);
      for (let i = 16; i < 64; i++) {
        const W15 = SHA256_W[i - 15];
        const W2 = SHA256_W[i - 2];
        const s0 = rotr(W15, 7) ^ rotr(W15, 18) ^ W15 >>> 3;
        const s1 = rotr(W2, 17) ^ rotr(W2, 19) ^ W2 >>> 10;
        SHA256_W[i] = s1 + SHA256_W[i - 7] + s0 + SHA256_W[i - 16] | 0;
      }
      let { A, B, C, D, E, F: F4, G: G2, H: H2 } = this;
      for (let i = 0; i < 64; i++) {
        const sigma1 = rotr(E, 6) ^ rotr(E, 11) ^ rotr(E, 25);
        const T1 = H2 + sigma1 + Chi(E, F4, G2) + SHA256_K[i] + SHA256_W[i] | 0;
        const sigma0 = rotr(A, 2) ^ rotr(A, 13) ^ rotr(A, 22);
        const T2 = sigma0 + Maj(A, B, C) | 0;
        H2 = G2;
        G2 = F4;
        F4 = E;
        E = D + T1 | 0;
        D = C;
        C = B;
        B = A;
        A = T1 + T2 | 0;
      }
      A = A + this.A | 0;
      B = B + this.B | 0;
      C = C + this.C | 0;
      D = D + this.D | 0;
      E = E + this.E | 0;
      F4 = F4 + this.F | 0;
      G2 = G2 + this.G | 0;
      H2 = H2 + this.H | 0;
      this.set(A, B, C, D, E, F4, G2, H2);
    }
    roundClean() {
      clean(SHA256_W);
    }
    destroy() {
      this.set(0, 0, 0, 0, 0, 0, 0, 0);
      clean(this.buffer);
    }
  };
  var sha256 = /* @__PURE__ */ createHasher(() => new SHA256());

  // packages/core/src/group.ts
  var N = FP_MODULUS;
  var ScalarField = Fp;
  function modN(x) {
    const r = x % N;
    return r < 0n ? r + N : r;
  }
  var secureScalar = () => {
    for (; ; ) {
      const s2 = modN(bytesToBigInt(randomBytes(64)));
      if (s2 !== 0n) return s2;
    }
  };
  function mul(scalar, p) {
    if (p.is0()) return IDENTITY;
    return scalarMul(modN(scalar), p);
  }
  function bytesToBigInt(b) {
    let x = 0n;
    for (const byte of b) x = x << 8n | BigInt(byte);
    return x;
  }
  function toHex(b) {
    return HexBuffer.from(b).toString("hex");
  }
  function fromHex(h2) {
    const clean2 = h2.startsWith("0x") ? h2.slice(2) : h2;
    const bad = clean2.search(/[^0-9a-fA-F]/);
    if (bad !== -1) throw new Error(`bad hex: a character that is not hex at position ${bad} of ${clean2.length}`);
    if (clean2.length % 2 !== 0) throw new Error(`bad hex: an odd number of characters (${clean2.length})`);
    return new Uint8Array(HexBuffer.from(clean2, "hex"));
  }

  // packages/core/src/proofs.ts
  var POK_DOMAIN = "WARRANT_DKG_POK_V1";
  var TWO_128 = 1n << 128n;
  function be32(n2) {
    const out = new Uint8Array(4);
    new DataView(out.buffer).setUint32(0, n2, false);
    return out;
  }
  function challenge(domain, ctx, points) {
    const d2 = new TextEncoder().encode(domain);
    const parts = [be32(d2.length), d2, be32(ctx.length), ctx, ...points.map((p) => pointToBytes(p))];
    const total = parts.reduce((s2, p) => s2 + p.length, 0);
    const buf = new Uint8Array(total);
    let off = 0;
    for (const p of parts) {
      buf.set(p, off);
      off += p.length;
    }
    const digest = sha256(buf);
    let c = 0n;
    for (let i = 0; i < 16; i += 1) c = c << 8n | BigInt(digest[i]);
    return c;
  }
  function proofFromBytes(b) {
    if (b.length !== 48) throw new Error(`expected 48 bytes, got ${b.length}`);
    let c = 0n;
    for (let i = 0; i < 16; i += 1) c = c << 8n | BigInt(b[i]);
    let z = 0n;
    for (let i = 16; i < 48; i += 1) z = z << 8n | BigInt(b[i]);
    return { c, z };
  }
  function wellFormed(p) {
    return p.c >= 0n && p.c < TWO_128 && p.z >= 0n && p.z < N;
  }
  function isUsablePoint(p) {
    try {
      p.assertValidity();
    } catch {
      return false;
    }
    return !p.is0();
  }
  function proveSchnorr(domain, x, X, ctx, rng = secureScalar) {
    const t = rng();
    const T = mul(t, H);
    const c = challenge(domain, ctx, [H, X, T]);
    return { c, z: modN(t + c * x) };
  }
  function verifySchnorr(domain, proof, X, ctx) {
    if (!wellFormed(proof) || !isUsablePoint(X)) return false;
    const T = mul(proof.z, H).subtract(mul(proof.c, X));
    return challenge(domain, ctx, [H, X, T]) === proof.c;
  }
  function provePok(x, X, ctx, rng = secureScalar) {
    return proveSchnorr(POK_DOMAIN, x, X, ctx, rng);
  }
  function verifyPok(proof, X, ctx) {
    return verifySchnorr(POK_DOMAIN, proof, X, ctx);
  }

  // packages/core/src/dkg.ts
  function checkParams(p) {
    if (!Number.isInteger(p.n) || !Number.isInteger(p.t) || p.t < 2 || p.t > p.n || p.n > 255) {
      throw new Error(`bad DKG parameters t=${p.t} n=${p.n}`);
    }
  }
  function pokCtx(ctx, dealer) {
    const out = new Uint8Array(ctx.length + 4);
    out.set(ctx, 0);
    new DataView(out.buffer).setUint32(ctx.length, dealer, false);
    return out;
  }
  function evalPoly(coeffs, x) {
    let acc = 0n;
    for (let k = coeffs.length - 1; k >= 0; k -= 1) acc = modN(acc * x + coeffs[k]);
    return acc;
  }
  function evalCommitments(commitments, x) {
    let acc = IDENTITY;
    for (let k = commitments.length - 1; k >= 0; k -= 1) acc = mul(x, acc).add(commitments[k]);
    return acc;
  }
  function deal(dealer, params, rng = secureScalar) {
    checkParams(params);
    if (!Number.isInteger(dealer) || dealer < 1 || dealer > params.n) throw new Error(`bad dealer index ${dealer}`);
    const coeffs = Array.from({ length: params.t }, () => rng());
    const commitments = coeffs.map((a) => mul(a, H));
    const pok = provePok(coeffs[0], commitments[0], pokCtx(params.ctx, dealer), rng);
    const shares2 = /* @__PURE__ */ new Map();
    for (let i = 1; i <= params.n; i += 1) shares2.set(i, evalPoly(coeffs, BigInt(i)));
    return { dealer, commitments, pok, shares: shares2 };
  }
  function publicPart(d2) {
    return { dealer: d2.dealer, commitments: d2.commitments, pok: d2.pok };
  }
  function verifyDealing(pub, params) {
    if (pub.commitments.length !== params.t) return false;
    for (const c of pub.commitments) {
      try {
        c.assertValidity();
      } catch {
        return false;
      }
      if (c.is0()) return false;
    }
    return verifyPok(pub.pok, pub.commitments[0], pokCtx(params.ctx, pub.dealer));
  }
  function verifyShare(pub, recipient, share) {
    if (share < 0n || share >= N) return false;
    return mul(share, H).equals(evalCommitments(pub.commitments, BigInt(recipient)));
  }
  function finalShare(recipient, params, dealings, received) {
    checkParams(params);
    if (dealings.length !== params.n || received.size !== params.n) throw new Error("need one dealing and one share from every dealer");
    let k = 0n;
    for (const pub of dealings) {
      const share = received.get(pub.dealer);
      if (share === void 0) throw new Error(`no share from dealer ${pub.dealer}`);
      if (!verifyDealing(pub, params)) throw new Error(`dealing ${pub.dealer} is invalid`);
      if (!verifyShare(pub, recipient, share)) throw new Error(`share from dealer ${pub.dealer} to guardian ${recipient} does not match the commitments`);
      k = modN(k + share);
    }
    return k;
  }
  function groupKey(dealings) {
    return dealings.reduce((acc, d2) => acc.add(d2.commitments[0]), IDENTITY);
  }
  function verificationKey(index, dealings) {
    return dealings.reduce((acc, d2) => acc.add(evalCommitments(d2.commitments, BigInt(index))), IDENTITY);
  }

  // packages/core/src/threshold.ts
  function lagrangeAtZero(indices) {
    const set = new Set(indices);
    if (set.size !== indices.length) throw new Error("indices must be distinct");
    const out = /* @__PURE__ */ new Map();
    for (const i of indices) {
      let num2 = 1n;
      let den = 1n;
      for (const j of indices) {
        if (j === i) continue;
        num2 = ScalarField.mul(num2, BigInt(j));
        den = ScalarField.mul(den, ScalarField.sub(BigInt(j), BigInt(i)));
      }
      out.set(i, ScalarField.mul(num2, ScalarField.inv(den)));
    }
    return out;
  }

  // packages/core/src/delivery.ts
  var DELIVERY_DOMAIN = "WARRANT_DELIVERY_V1";
  var TWO_1282 = 1n << 128n;
  function indexedCtx(ctx, index) {
    const out = new Uint8Array(ctx.length + 4);
    out.set(ctx, 0);
    new DataView(out.buffer).setUint32(ctx.length, index, false);
    return out;
  }
  function deliverPartial(index, share, rE, A, ctx, rng = secureScalar) {
    if (!isUsablePoint(rE) || !isUsablePoint(A)) throw new Error("R_e and A must be valid, non-identity points");
    const Ki = mul(share, H);
    const t = rng();
    const U = mul(t, H);
    const V = mul(share, rE).add(mul(t, A));
    const w1 = rng();
    const w2 = rng();
    const T1 = mul(w1, H);
    const T2 = mul(w2, H);
    const T3 = mul(w1, rE).add(mul(w2, A));
    const c = challenge(DELIVERY_DOMAIN, indexedCtx(ctx, index), [H, Ki, U, V, rE, A, T1, T2, T3]);
    return { index, U, V, proof: { c, z1: modN(w1 + c * share), z2: modN(w2 + c * t) } };
  }
  function verifyDelivery(d2, Ki, rE, A, ctx) {
    const { c, z1, z2 } = d2.proof;
    if (c < 0n || c >= TWO_1282 || z1 < 0n || z1 >= N || z2 < 0n || z2 >= N) return false;
    if (![Ki, rE, A, d2.U, d2.V].every(isUsablePoint)) return false;
    const T1 = mul(z1, H).subtract(mul(c, Ki));
    const T2 = mul(z2, H).subtract(mul(c, d2.U));
    const T3 = mul(z1, rE).add(mul(z2, A)).subtract(mul(c, d2.V));
    return challenge(DELIVERY_DOMAIN, indexedCtx(ctx, d2.index), [H, Ki, d2.U, d2.V, rE, A, T1, T2, T3]) === c;
  }
  function openDelivery(a, d2) {
    return d2.V.subtract(mul(a, d2.U));
  }
  function deliveryProofFromBytes(b) {
    if (b.length !== 80) throw new Error(`expected 80 bytes, got ${b.length}`);
    const read = (from, to) => {
      let x = 0n;
      for (let i = from; i < to; i += 1) x = x << 8n | BigInt(b[i]);
      return x;
    };
    return { c: read(0, 16), z1: read(16, 48), z2: read(48, 80) };
  }

  // packages/core/src/open.ts
  function sharedSecretFromPoint(S) {
    if (S.is0()) throw new Error("shared point is the identity (degenerate key)");
    const { x, y } = S.toAffine();
    return poseidonWithDomain(DOMAIN.ECDH_SHARED_SECRET, [x, y]);
  }
  function openSenderChannel(S, ev) {
    const s2 = sharedSecretFromPoint(S);
    const [mV, mB, mR] = spongeSqueeze3(DOMAIN.AUDITOR_SENDER, s2, ev.sigma);
    return {
      amount: frMod(ev.vAudS - mV),
      senderBalance: frMod(ev.bAudS - mB),
      senderBlinding: frMod(ev.rAudS - mR)
    };
  }
  function openRecipientChannel(S, ev) {
    const s2 = sharedSecretFromPoint(S);
    const [mV, mR] = spongeSqueeze2(DOMAIN.AUDITOR_RECIPIENT, s2, ev.sigma);
    return { amount: frMod(ev.vAudR - mV), rTransfer: frMod(ev.rAudR - mR) };
  }
  function openTransfer(S, ev) {
    const snd = openSenderChannel(S, ev);
    const rcp = openRecipientChannel(S, ev);
    return {
      amount: snd.amount,
      senderBalance: snd.senderBalance,
      senderBlinding: snd.senderBlinding,
      rTransfer: rcp.rTransfer,
      channelsAgree: snd.amount === rcp.amount
    };
  }
  function opensCommitment(amount, rTransfer, cTransfer) {
    return commit(amount, rTransfer).equals(cTransfer);
  }

  // packages/core/src/wire.ts
  var SCOPE_TAG = "WARRANT_SCOPE_V1";
  var BUNDLE_TAG = "WARRANT_BUNDLE_V1";
  var utf8 = (s2) => new TextEncoder().encode(s2);
  function be322(n2) {
    if (!Number.isInteger(n2) || n2 < 0 || n2 > 4294967295) throw new Error(`not a u32: ${n2}`);
    const out = new Uint8Array(4);
    new DataView(out.buffer).setUint32(0, n2, false);
    return out;
  }
  function concat(...parts) {
    const out = new Uint8Array(parts.reduce((s2, p) => s2 + p.length, 0));
    let off = 0;
    for (const p of parts) {
      out.set(p, off);
      off += p.length;
    }
    return out;
  }
  function fixed(b, len, what) {
    if (b.length !== len) throw new Error(`${what}: expected ${len} bytes, got ${b.length}`);
    return b;
  }
  function strkey(address) {
    if (!/^[GC][A-Z2-7]{55}$/.test(address)) throw new Error(`not a G or C strkey: ${address}`);
    return utf8(address);
  }
  function networkId(passphrase) {
    return sha256(utf8(passphrase));
  }
  function instanceCtx(netId, contractId) {
    return concat(fixed(netId, 32, "network id"), strkey(contractId));
  }
  function dkgCtx(instance2, epoch) {
    return concat(instance2, be322(epoch));
  }
  function deliveryCtx(instance2, warrant, event, rE) {
    return concat(instance2, be322(warrant), fixed(event.txHash, 32, "tx hash"), be322(event.eventIndex), fixed(rE, 64, "R_e"));
  }
  function scopeItemBytes(it) {
    return concat(fixed(it.event.txHash, 32, "tx hash"), be322(it.event.eventIndex), fixed(it.rE, 64, "R_e"));
  }
  function deliveryItemBytes(it) {
    return concat(scopeItemBytes(it), fixed(it.u, 64, "U"), fixed(it.v, 64, "V"), fixed(it.proof, 80, "proof"));
  }
  function scopeHash(items, salt) {
    return sha256(concat(utf8(SCOPE_TAG), fixed(salt, 32, "salt"), be322(items.length), ...items.map(scopeItemBytes)));
  }
  function bundleHash(warrant, guardian, items) {
    return sha256(concat(utf8(BUNDLE_TAG), be322(warrant), be322(guardian), be322(items.length), ...items.map(deliveryItemBytes)));
  }

  // packages/core/src/sealing.ts
  var TAG = 16;
  var NONCE = 12;
  var BOX_OVERHEAD = 32 + NONCE + TAG;

  // packages/core/src/orders.ts
  var ORDER_TEXT_TAG = "WARRANT_ORDER_TEXT_V1";
  var utf82 = (s2) => new TextEncoder().encode(s2);
  var sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  function salt32(salt) {
    if (salt.length !== 32) throw new Error(`salt: expected 32 bytes, got ${salt.length}`);
    return salt;
  }
  function orderCommitment(salt, text) {
    return sha256(concat(utf82(ORDER_TEXT_TAG), salt32(salt), utf82(text)));
  }
  function publishedOrderMatches(commitment, text, salt) {
    return salt.length === 32 && sameBytes(orderCommitment(salt, text), commitment);
  }

  // packages/core/src/reshare.ts
  function dealerSet(dealings) {
    const d2 = dealings.map((x) => x.dealer);
    if (d2.length < 2 || new Set(d2).size !== d2.length) throw new Error("need at least two distinct dealers");
    return d2;
  }
  function reshareVerification(K, dealings, n2 = 3) {
    const d2 = dealerSet(dealings);
    const lambda = lagrangeAtZero(d2);
    let b0 = IDENTITY;
    let b1 = IDENTITY;
    for (const x of dealings) {
      b0 = b0.add(mul(lambda.get(x.dealer), x.b0));
      b1 = b1.add(mul(lambda.get(x.dealer), x.b1));
    }
    if (!b0.equals(K)) throw new Error("the dealings do not interpolate to the group key K");
    if (b1.equals(IDENTITY)) throw new Error("B1 is the identity: every new share would be k");
    const out = Array.from({ length: n2 }, (_, k) => K.add(mul(BigInt(k + 1), b1)));
    if (out.some((p) => p.equals(IDENTITY))) throw new Error("a new verification share is the identity");
    return out;
  }

  // packages/tools/src/snapshot.ts
  var SNAPSHOT_VERSION = 1;
  var hex = (b) => toHex(b);
  var unhex = (h2) => fromHex(h2);
  var eventRefJson = (e) => ({ txHash: hex(e.txHash), eventIndex: e.eventIndex });
  var eventRefOf = (e) => ({ txHash: unhex(e.txHash), eventIndex: e.eventIndex });
  var eventKey = (e) => `${e.txHash}#${e.eventIndex}`;
  var scopeItemJson = (s2) => ({ event: eventRefJson(s2.event), rE: hex(s2.rE) });
  var scopeItemOf = (s2) => ({ event: eventRefOf(s2.event), rE: unhex(s2.rE) });
  var deliveryItemJson = (d2) => ({ event: eventRefJson(d2.event), rE: hex(d2.rE), u: hex(d2.u), v: hex(d2.v), proof: hex(d2.proof) });
  var deliveryItemOf = (d2) => ({ event: eventRefOf(d2.event), rE: unhex(d2.rE), u: unhex(d2.u), v: unhex(d2.v), proof: unhex(d2.proof) });
  var guardianJson = (g, label) => ({
    index: g.index,
    address: g.address,
    x25519: hex(g.x25519),
    suspended: g.suspended,
    suspendedIn: g.suspendedIn,
    ...label ? { label } : {}
  });
  var dealingJson = (dealer, d2) => ({ dealer, a0: hex(d2.a0), a1: hex(d2.a1), pok: hex(d2.pok), shares: d2.shares.length });
  var groupKeyJson = (g) => ({ epoch: g.epoch, key: hex(g.key), verification: g.verification.map(hex), inRegistry: g.inRegistry, rotated: g.rotated });
  var authorityJson = (address, a, label) => ({
    address,
    key: hex(a.key),
    x25519: hex(a.x25519),
    labelHash: hex(a.labelHash),
    state: a.state,
    approvals: [...a.approvals],
    ...label ? { label } : {}
  });
  var warrantRecordJson = (w) => ({ ...w, scopeHash: hex(w.scopeHash), legalBasisHash: hex(w.legalBasisHash) });
  var revealedScopeJson = (s2) => ({ items: s2.items.map(scopeItemJson), salt: hex(s2.salt), revealedAt: s2.revealedAt });
  var violationJson = (v) => ({ guardian: v.guardian, kind: v.kind, event: eventRefJson(v.event), slot: v.slot, recordedAt: v.recordedAt });

  // site/src/merge.ts
  function withEvents(r, events, eventsFrom) {
    if (r.snapshot) return { ...r, eventsFrom, snapshot: { ...r.snapshot, events } };
    return { ...r, eventsFrom, events };
  }
  function mergeRecord(prev, fresh) {
    if (!prev) return { record: fresh, conflicts: [] };
    const cmp = compareRecords(prev, fresh);
    const conflicts = [...cmp.differences];
    const older = eventsOf(prev).filter((e) => e.ledger < fresh.eventsFrom);
    const events = [...older, ...eventsOf(fresh)];
    const eventsFrom = older.length > 0 || prev.eventsFrom < fresh.eventsFrom ? Math.min(prev.eventsFrom, fresh.eventsFrom) : fresh.eventsFrom;
    if (fresh.format === "unreadable" && prev.format !== "unreadable") {
      const kept = {
        ...prev,
        readAt: fresh.readAt,
        liveUntilLedger: null,
        stateFrom: prev.stateFrom ?? prev.readAt.iso,
        gaps: [.../* @__PURE__ */ new Set([...prev.gaps.filter((g) => !g.startsWith("the instance entry")), `the instance entry is no longer live on the ledger; its state is the one read on ${prev.stateFrom ?? prev.readAt.iso}`])]
      };
      return { record: withEvents(kept, events, eventsFrom), conflicts };
    }
    let record = withEvents(fresh, events, eventsFrom);
    if (record.snapshot && prev.snapshot && prev.snapshot.token === record.snapshot.token) {
      const have = new Set(record.snapshot.transfers.map((t) => eventKey(t.event)));
      const keep = prev.snapshot.transfers.filter((t) => !have.has(eventKey(t.event)));
      if (keep.length > 0) {
        const transfers = [...record.snapshot.transfers, ...keep];
        const kept = new Set(keep.map((t) => eventKey(t.event)));
        const gaps = record.snapshot.gaps.filter((g) => ![...kept].some((k) => g.includes(k)));
        record = { ...record, snapshot: { ...record.snapshot, transfers, gaps } };
      }
    }
    return { record, conflicts };
  }

  // packages/chain/src/network.ts
  var TESTNET = {
    name: "testnet",
    passphrase: "Test SDF Network ; September 2015",
    rpcUrl: "https://soroban-testnet.stellar.org",
    horizonUrl: "https://horizon-testnet.stellar.org",
    friendbotUrl: "https://friendbot.stellar.org"
  };

  // packages/chain/src/executable.ts
  var NOT_PLAIN_WASM = "is not a plain Wasm hash (a CAP-85 external reference can be repointed by its owner)";
  var hex2 = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  function executableOf(entry, contractId) {
    const v = new DataView(entry.buffer, entry.byteOffset, entry.byteLength);
    const at2 = (o) => o + 4 <= entry.length ? v.getInt32(o) : null;
    if (at2(0) !== 6 || at2(4) !== 0 || at2(8) !== 1 || at2(44) !== 20 || at2(52) !== 19) return { kind: "unknown", detail: "the ledger entry is not a contract instance entry" };
    if (at2(48) !== 1) return { kind: "unknown", detail: "the instance entry is not persistent" };
    if (contractId.length !== 32 || entry.subarray(12, 44).some((b, i) => b !== contractId[i])) return { kind: "unknown", detail: "the ledger entry returned is the instance of another contract" };
    const type = at2(56);
    switch (type) {
      case 0:
        return entry.length >= 92 ? { kind: "wasm", sha256: hex2(entry.subarray(60, 92)) } : { kind: "unknown", detail: "the Wasm hash is cut short" };
      case 1:
        return { kind: "stellar-asset" };
      case 2:
        return { kind: "external-ref" };
      case null:
        return { kind: "unknown", detail: "the entry ends before the executable" };
      default:
        return { kind: "unknown", detail: `executable type ${type}` };
    }
  }
  function wasmOf(x) {
    return x.kind === "wasm" ? x.sha256 : null;
  }
  function notPlainWasm(x) {
    switch (x.kind) {
      case "wasm":
        return `the plain Wasm hash ${x.sha256}`;
      case "stellar-asset":
        return "a Stellar asset contract (built into the network, not Wasm)";
      case "external-ref":
        return "a CAP-85 external reference, which its owner can repoint to other code";
      case "unknown":
        return `of a type this reader does not know (${x.detail})`;
      case "not-live":
        return "missing from the ledger (archived, expired or never deployed)";
      case "not-read":
        return "not read (an in-memory contract has no ledger entry)";
    }
  }

  // packages/chain/src/token-rules.ts
  function tokenProblem(w, registry, pins) {
    const tw = wasmOf(w.token);
    if (tw === null || !pins.tokenWasm.includes(tw)) return { kind: "token-code", found: w.token };
    if (w.auditor !== registry) return { kind: "token-registry", found: w.auditor };
    const vw = w.verifierExecutable ? wasmOf(w.verifierExecutable) : null;
    if (w.verifier === null || vw === null || !pins.verifierWasm.includes(vw)) return { kind: "verifier-code", verifier: w.verifier, found: w.verifierExecutable };
    if (!pins.verifiers.includes(w.verifier)) return { kind: "verifier-unpinned", verifier: w.verifier };
    if (w.verifierHasAdmin) return { kind: "verifier-admin", verifier: w.verifier };
    if (!Array.isArray(w.verifierRoles) || w.verifierRoles.length > 0) return { kind: "verifier-roles", verifier: w.verifier, roles: Array.isArray(w.verifierRoles) ? w.verifierRoles : null };
    const wanted = Object.keys(pins.verificationKeys);
    const bad = wanted.filter((c) => w.verificationKeys[c] !== pins.verificationKeys[c]);
    if (wanted.length === 0 || bad.length > 0) return { kind: "verifier-keys", verifier: w.verifier, circuits: wanted.length === 0 ? ["(no pinned key)"] : bad };
    return null;
  }
  function tokenProblemText(problem, t, registry) {
    switch (problem.kind) {
      case "token-code": {
        const what = problem.found.kind === "wasm" ? `wasm ${problem.found.sha256}` : notPlainWasm(problem.found);
        return {
          en: `the instance file's token ${t} runs ${what}, not the pinned code of OpenZeppelin's confidential token (wasm/SHA256SUMS): its "transfers" prove nothing`,
          pt: `o token ${t} do arquivo da instância roda ${what}, não o código fixado do token confidencial da OpenZeppelin (wasm/SHA256SUMS): as "transferências" dele não provam nada`
        };
      }
      case "token-registry":
        return {
          en: `the token ${t} is wired to the registry ${problem.found ?? "(none)"}, not to this contract's registry ${registry}: this key does not audit it`,
          pt: `o token ${t} está ligado ao registro ${problem.found ?? "(nenhum)"}, não ao registro deste contrato, ${registry}: esta chave não o audita`
        };
      case "verifier-code":
        return {
          en: `the verifier of the token ${t} (${problem.verifier ?? "none"}) does not run the pinned verifier code of OpenZeppelin (wasm/SHA256SUMS): its proofs prove nothing`,
          pt: `o verificador do token ${t} (${problem.verifier ?? "nenhum"}) não roda o código fixado do verificador da OpenZeppelin (wasm/SHA256SUMS): as provas dele não provam nada`
        };
      case "verifier-unpinned":
        return {
          en: `the verifier ${problem.verifier} of the token ${t} is not one this repository pins (deployments/confidential-token.json): it is read only as it is today, so nothing shows which keys it held when the transfers were made`,
          pt: `o verificador ${problem.verifier} do token ${t} não é um dos fixados neste repositório (deployments/confidential-token.json): ele só é lido como está hoje, então nada mostra que chaves ele tinha quando as transferências foram feitas`
        };
      case "verifier-admin":
        return {
          en: `the verifier ${problem.verifier} of the token ${t} still has an admin, who can change its verification keys`,
          pt: `o verificador ${problem.verifier} do token ${t} ainda tem um administrador, que pode trocar as chaves de verificação`
        };
      case "verifier-roles":
        return problem.roles === null ? {
          en: `the list of roles of the verifier ${problem.verifier} of the token ${t} could not be read: nothing shows that no account can change its verification keys`,
          pt: `não deu para ler a lista de papéis do verificador ${problem.verifier} do token ${t}: nada mostra que nenhuma conta pode trocar as chaves de verificação`
        } : {
          en: `the verifier ${problem.verifier} of the token ${t} holds accounts in the roles ${problem.roles.join(", ")}, which can change its verification keys`,
          pt: `o verificador ${problem.verifier} do token ${t} tem contas nos papéis ${problem.roles.join(", ")}, que podem trocar as chaves de verificação`
        };
      case "verifier-keys":
        return {
          en: `the verifier ${problem.verifier} of the token ${t} does not hold the SDK's verification keys (circuits ${problem.circuits.join(", ")}): its proofs prove nothing`,
          pt: `o verificador ${problem.verifier} do token ${t} não guarda as chaves de verificação do SDK (circuitos ${problem.circuits.join(", ")}): as provas dele não provam nada`
        };
    }
  }

  // packages/tools/src/checks.ts
  var ok = (text, tx2) => ({ verdict: "ok", text, ...tx2 ? { tx: tx2 } : {} });
  var fail = (text, tx2) => ({ verdict: "fail", text, ...tx2 ? { tx: tx2 } : {} });
  var warn = (text, tx2) => ({ verdict: "warn", text, ...tx2 ? { tx: tx2 } : {} });
  var info = (text, tx2) => ({ verdict: "info", text, ...tx2 ? { tx: tx2 } : {} });
  var unchecked = (text, tx2) => ({ verdict: "unchecked", text, ...tx2 ? { tx: tx2 } : {} });
  var short = (h2) => h2.length > 16 ? `${h2.slice(0, 8)}...${h2.slice(-6)}` : h2;
  var eventName = (s2, e) => {
    const t = s2.transfers.find((x) => eventKey(x.event) === eventKey(e));
    return t?.label ?? `event ${short(e.txHash)}#${e.eventIndex}`;
  };
  var isoTime = (t) => new Date(t * 1e3).toISOString().replace(".000Z", "Z");
  var instanceBytes = (s2) => instanceCtx(networkId(TESTNET.passphrase), s2.contract);
  function tryPoint(b) {
    try {
      return pointFromBytes(b);
    } catch {
      return null;
    }
  }
  function tryDelivery(index, it) {
    try {
      return { index, U: pointFromBytes(it.u), V: pointFromBytes(it.v), proof: deliveryProofFromBytes(it.proof) };
    } catch {
      return null;
    }
  }
  function publicDealings(s2, epoch) {
    const d2 = s2.dkg.find((x) => x.epoch === epoch);
    if (!d2) return null;
    const out = d2.disqualified ?? [];
    const qual = [1, 2, 3].filter((j) => !out.includes(j));
    const used = d2.dealings.filter((x) => qual.includes(x.dealer));
    if (qual.length < 2 || used.length !== qual.length) return null;
    return used.map((x) => ({ dealer: x.dealer, commitments: [pointFromBytes(unhex(x.a0)), pointFromBytes(unhex(x.a1))], pok: proofFromBytes(unhex(x.pok)) }));
  }
  function verificationKeyOf(s2, epoch, index, generation = 1) {
    if (generation <= 1) {
      const d2 = publicDealings(s2, epoch);
      return d2 ? verificationKey(index, d2) : null;
    }
    return recomputedGeneration(s2, epoch, generation)?.[index - 1] ?? null;
  }
  function recomputedGeneration(s2, epoch, g) {
    const gen = s2.generations?.find((x) => x.generation === g);
    const r = gen?.reshare != null ? s2.reshares?.find((x) => x.id === gen.reshare) : void 0;
    const dealings = publicDealings(s2, epoch);
    if (!gen || !r || !dealings || gen.dealers.length < 2) return null;
    const before = [1, 2, 3].map((i) => verificationKeyOf(s2, epoch, i, g - 1));
    const used = gen.dealers.map((j) => r.dealings.find((d2) => d2.dealer === j));
    if (used.some((d2) => d2 === void 0) || before.some((p) => p === null)) return null;
    if (used.some((d2) => !pointFromBytes(unhex(d2.b0)).equals(before[d2.dealer - 1]))) return null;
    try {
      return reshareVerification(groupKey(dealings), used.map((d2) => ({ dealer: d2.dealer, b0: pointFromBytes(unhex(d2.b0)), b1: pointFromBytes(unhex(d2.b1)) })));
    } catch {
      return null;
    }
  }
  function generationChecks(s2, epoch, K) {
    const gens = s2.generations ?? [];
    if (gens.length <= 1) return [];
    const out = [];
    const hexOf = (p) => HexBuffer.from(pointToBytes(p)).toString("hex");
    for (const gen of gens.slice(1)) {
      const g = gen.generation;
      const r = s2.reshares?.find((x) => x.id === gen.reshare);
      const tx2 = s2.events.find((e) => e.name === "reshare_completed" && e.topics[0] === gen.reshare)?.txHash;
      if (!r || r.phase !== "Completed") {
        out.push(fail(`generation ${g}: the redistribution that made it (${gen.reshare ?? "none"}) is not a completed one`, tx2));
        continue;
      }
      const prev = gens.find((x) => x.generation === g - 1);
      const left = (prev?.guardians ?? []).filter((o) => !gen.guardians.some((n2) => n2.address === o.address));
      const joined = gen.guardians.filter((n2) => !(prev?.guardians ?? []).some((o) => o.address === n2.address));
      out.push(
        info(
          `generation ${g}: redistribution ${r.id} approved by guardians [${r.approvals.join(",")}], dealt by [${gen.dealers.join(",")}], confirmed by all three new guardians${left.length === 0 ? " (the same guardians: a refresh of the shares)" : `: ${left.map((x) => short(x.address)).join(", ")} left, ${joined.map((x) => short(x.address)).join(", ")} joined`}`,
          tx2
        )
      );
      for (const j of gen.dealers) {
        const d2 = r.dealings.find((x) => x.dealer === j);
        const Kj = verificationKeyOf(s2, epoch, j, g - 1);
        const good = d2 !== void 0 && Kj !== null && pointFromBytes(unhex(d2.b0)).equals(Kj);
        out.push(
          good ? ok(`generation ${g}: dealer ${j} dealt b0 = K_${j} of generation ${g - 1}: it redistributed its own share, not a value of its choosing`) : fail(`generation ${g}: dealer ${j}'s b0 is not K_${j} of generation ${g - 1}`)
        );
      }
      const Kp = recomputedGeneration(s2, epoch, g);
      for (let i = 1; i <= 3; i += 1) {
        const mine = Kp?.[i - 1];
        out.push(
          mine && hexOf(mine) === gen.verification[i - 1] ? ok(`generation ${g}: K'_${i} = K + ${i}·sum(lambda_j b1_j) recomputed from the dealings equals the contract's`) : fail(`generation ${g}: K'_${i} recomputed from the dealings differs from the contract's`)
        );
      }
    }
    const last = gens[gens.length - 1];
    const gk = s2.groupKey;
    out.push(
      last.verification.every((v, k) => v === gk.verification[k]) ? ok(`group_key() reports the K_i of generation ${last.generation}, the current one`) : fail(`group_key() does not report the K_i of the current generation ${last.generation}`)
    );
    const completed = s2.events.filter((e) => e.name === "reshare_completed").map((e) => e.ledger);
    if (completed.length === 0) {
      out.push(hexOf(K) === gk.key ? ok(`guardians replaced, same key: ${gens.length - 1} redistribution(s) kept K = ${short(gk.key)}`) : fail(`the key changed across the generations of shares`));
      out.push(unchecked("that the registry was not written again after the redistributions is NOT checked: no reshare_completed event in this snapshot to date them"));
      return out;
    }
    const firstReshare = Math.min(...completed);
    const keyWrittenAfter = s2.events.some((e) => e.name === "key_set" && e.ledger >= firstReshare);
    out.push(
      hexOf(K) === gk.key && !keyWrittenAfter ? ok(`guardians replaced, same key: ${gens.length - 1} redistribution(s) kept K = ${short(gk.key)}, and the registry was not written again`) : fail(`the key changed across the generations of shares`)
    );
    return out;
  }
  function revealedScalar(share) {
    if (share === null || share === void 0) return null;
    return bytesToBigInt(typeof share === "string" ? unhex(share) : share);
  }
  function loneKeyHolders(d2) {
    const qual = [1, 2, 3].filter((j) => !(d2.disqualified ?? []).includes(j));
    return [1, 2, 3].filter((m) => qual.filter((j) => j !== m).every((j) => d2.complaints.some((c) => c.against === j && c.by !== m && c.outcome === "ShareRevealed")));
  }
  function revealedShareChecks(d2, verification) {
    const revealed = d2.complaints.filter((c) => c.outcome === "ShareRevealed");
    if (revealed.length === 0) return [];
    const out = [];
    const value = /* @__PURE__ */ new Map();
    for (const c of revealed) {
      const x = d2.dealings.find((y) => y.dealer === c.against);
      const s2 = revealedScalar(c.share);
      const pub = x ? { dealer: x.dealer, commitments: [pointFromBytes(unhex(x.a0)), pointFromBytes(unhex(x.a1))], pok: proofFromBytes(unhex(x.pok)) } : null;
      if (s2 === null || !pub || !verifyShare(pub, c.by, s2)) out.push(fail(`complaint of guardian ${c.by} against dealer ${c.against}: decided ShareRevealed, but the revealed share does not match the dealer's commitments`));
      else value.set(`${c.by}/${c.against}`, s2);
    }
    const qual = [1, 2, 3].filter((j) => !(d2.disqualified ?? []).includes(j));
    for (const g of d2.disqualified ?? []) {
      const parts = qual.map((j) => value.get(`${g}/${j}`));
      if (parts.some((p) => p === void 0)) continue;
      const kg = parts.reduce((acc, p) => modN(acc + p), 0n);
      const same = toHex(pointToBytes(mul(kg, H))) === verification[g - 1];
      out.push(
        fail(
          `the share k_${g} of disqualified guardian ${g} is public: every dealer in the key revealed f_j(${g}) on chain, and k_${g}·H ${same ? "equals" : "does NOT equal"} K_${g}; any one other guardian adds its own share and computes k`
        )
      );
    }
    const lone = loneKeyHolders(d2);
    const list2 = revealed.map((c) => `${c.by} against ${c.against}`).join(", ");
    out.push(
      lone.length > 0 ? fail(`the key of epoch ${d2.epoch} is not 2-of-3: guardian(s) [${lone.join(",")}] can compute k alone from their own share and the shares revealed on chain (complaints ${list2})`) : ok(`no guardian can compute k alone from the shares revealed on chain in answer to complaints (${list2})`)
    );
    return out;
  }
  function supersededText(pin, pins) {
    const lacks = [];
    let cur = pin;
    const seen = /* @__PURE__ */ new Set();
    while (cur.supersededBy && !seen.has(cur.supersededBy)) {
      seen.add(cur.supersededBy);
      lacks.push(cur.lacks ?? `the security fixes of ${cur.supersededBy}`);
      const next = pins.find((p) => p.name === cur.supersededBy);
      if (!next) {
        cur = { name: cur.supersededBy };
        break;
      }
      cur = next;
    }
    return `superseded (the current build is ${cur.name}): it lacks ${lacks.join("; and ")}`;
  }
  function codeLine(w, pins, file) {
    const pin = pins.find((p) => p.sha256 === w);
    if (!pin) return fail(`the instance runs wasm ${short(w)}${file}, which is not a pinned build of deployments/warrant-wasm.json: its code is not this repository's`);
    const which = pin.name ? ` (${pin.name}${pin.commit ? `, built from commit ${pin.commit.slice(0, 7)} of this repository` : ""})` : " (built from a commit of this repository)";
    if (pin.role === "gate" || pin.role === "bench")
      return fail(`the instance runs wasm ${short(w)}${file}, the pinned build ${pin.name ?? short(w)}, which is ${pin.role === "gate" ? "the gate skeleton" : "a cost bench"} and not a build for a Warrant instance: it does not hold the protocol's checks`);
    if (pin.supersededBy)
      return warn(`the instance runs wasm ${short(w)}${file}, the pinned build ${pin.name ?? short(w)}, ${supersededText(pin, pins)}`);
    if (file) return warn(`the instance runs wasm ${short(w)}${file}, a pinned build of deployments/warrant-wasm.json${which}: no ledger entry was read, so the code it runs now is not checked`);
    return ok(`the instance runs wasm ${short(w)}, a pinned build of deployments/warrant-wasm.json${which}`);
  }
  function tokenVerdict(s2, pins) {
    if (!s2.token) return null;
    const t = short(s2.token);
    if (s2.tokenWiringError !== void 0) return { verdict: "unchecked", text: `the token ${t} could not be read on the network (${s2.tokenWiringError}), so that it is the instance's confidential token is NOT checked` };
    if (!s2.tokenWiring) return { verdict: "unchecked", text: `this snapshot has no reading of the token ${t} (taken before Dec 20, 2026, or by a reader that does not read it), so that it is the instance's confidential token is NOT checked` };
    if (!pins || pins.tokenWasm.length === 0 || pins.verifierWasm.length === 0 || Object.keys(pins.verificationKeys).length === 0 || pins.verifiers.length === 0)
      return { verdict: "unchecked", text: `the token ${t} was compared with no pin (wasm/SHA256SUMS, the SDK's verification keys and deployments/confidential-token.json are not here: run from a checkout of the repository)` };
    const problem = tokenProblem(s2.tokenWiring, s2.registry, pins);
    if (problem) return { verdict: "fail", text: tokenProblemText(problem, s2.token, s2.registry).en };
    const at2 = s2.tokenWiringLedger !== void 0 ? ` (read at ledger ${s2.tokenWiringLedger}; none of it can change)` : "";
    return {
      verdict: "ok",
      text: `token ${t}: the pinned code of OpenZeppelin's confidential token, wired to this contract's registry ${short(s2.registry)} and to a pinned verifier (deployments/confidential-token.json) with the SDK's verification keys, no admin and no account in any role${at2}`
    };
  }
  var lineOf = (v, tx2) => ({ verdict: v.verdict, text: v.text, ...tx2 ? { tx: tx2 } : {} });
  function setupChecks(s2, pinned, token) {
    const out = [];
    const addrs = new Set(s2.guardians.map((g) => g.address));
    out.push(
      s2.guardians.length === 3 && addrs.size === 3 ? ok(`3 distinct guardians: ${s2.guardians.map((g) => `${g.index} ${short(g.address)}${g.label ? ` (${g.label})` : ""}`).join(", ")}`) : fail(`expected 3 distinct guardians, found ${s2.guardians.length}`)
    );
    for (const g of s2.guardians.filter((x) => x.suspended)) out.push(warn(`guardian ${g.index} is suspended (violation in warrant ${g.suspendedIn ?? "?"})`));
    const listsSet = (list2, set) => !!list2 && list2.length === set.length && set.every((g, k) => list2.some((n2) => n2.index === k + 1 && n2.address === g.address && n2.x25519 === g.x25519));
    const chainSet = [...s2.guardians].sort((a, b) => a.index - b.index);
    const previous = s2.named?.previousGuardians;
    const live = s2.reshares?.find((r) => r.phase === "Voting" || r.phase === "Dealing");
    const latest = s2.reshares?.reduce((a, r) => !a || r.id > a.id ? r : a, void 0);
    let compared = s2.named?.guardians ?? [];
    if (previous && !listsSet(compared, chainSet)) {
      if (live && listsSet(compared, live.newGuardians)) {
        if (listsSet(previous, chainSet)) {
          out.push(info(`the instance file names the new guardians of redistribution ${live.id} (${live.phase}), and the chain's current guardians in previousGuardians: both match; until it completes, the labels shown are those of previousGuardians`));
          compared = [];
        } else compared = previous;
      } else if (!live && latest?.phase === "Cancelled" && listsSet(compared, latest.newGuardians) && listsSet(previous, chainSet)) {
        out.push(warn(`the instance file still names the new guardians of redistribution ${latest.id}, which was cancelled; its previousGuardians are the chain's current guardians: the operator runs npm run operator -- update-guardians and publishes the file`));
        compared = [];
      }
    }
    const unmatched = previous && listsSet(previous, chainSet) ? "; its previousGuardians are the chain's guardians, but no redistribution to the guardians it names is in progress" : "";
    for (const n2 of compared) {
      const g = s2.guardians.find((x) => x.index === n2.index);
      const pending2 = s2.reshares?.find((r) => (r.phase === "Voting" || r.phase === "Dealing") && r.newGuardians[n2.index - 1]?.address === n2.address);
      const pendingKey = pending2?.newGuardians[n2.index - 1]?.x25519;
      if (!g) out.push(fail(`the instance file names guardian ${n2.index} as ${short(n2.address)}, but the chain has no guardian ${n2.index}`));
      else if (g.address !== n2.address && pending2 && pendingKey !== n2.x25519)
        out.push(fail(`the instance file names guardian ${n2.index} as ${short(n2.address)}, the new guardian of redistribution ${pending2.id}, with X25519 key ${short(n2.x25519)}, but the redistribution has ${short(pendingKey ?? "")} (no label is shown for it)`));
      else if (g.address !== n2.address && pending2)
        out.push(
          warn(`the instance file names guardian ${n2.index} as ${short(n2.address)}, the new guardian of redistribution ${pending2.id} (${pending2.phase}); until it completes, the chain's guardian ${n2.index} is ${short(g.address)}, shown with no label`)
        );
      else if (g.address !== n2.address) out.push(fail(`the instance file names guardian ${n2.index} as ${short(n2.address)}, but the chain's guardian ${n2.index} is ${short(g.address)}: the file does not describe this instance${unmatched} (no label is shown for it)`));
      else if (g.x25519 !== n2.x25519) out.push(fail(`the instance file names guardian ${n2.index} with X25519 key ${short(n2.x25519)}, but the chain has ${short(g.x25519)} for ${short(g.address)} (no label is shown for it)`));
    }
    const tv = tokenVerdict(s2, token);
    if (tv) out.push(lineOf(tv));
    if (s2.named?.registry !== void 0 && (s2.named.registry !== s2.registry || s2.named.auditorId !== s2.auditorId)) {
      out.push(
        fail(
          `the instance file names registry ${short(s2.named.registry)} and auditor id ${s2.named.auditorId}, but the contract's config() is registry ${short(s2.registry)}, auditor id ${s2.auditorId}: the file does not describe this instance (the registry key below is read where the contract points)`
        )
      );
    }
    if (s2.executable !== void 0) {
      out.push(fail(`the instance's executable ${NOT_PLAIN_WASM}: it is ${s2.executable}`));
    } else if (pinned && pinned.length === 0) {
      out.push(unchecked("the code the instance runs was not compared with any pinned build: no deployments/warrant-wasm.json here (run npm run verify from a checkout of the repository)"));
    } else if (pinned) {
      const w = s2.wasmSha256;
      const file = s2.wasmFrom === "instance-file" ? " (from the instance file, not read from the ledger)" : "";
      const pins = pinned.map((p) => typeof p === "string" ? { sha256: p } : p);
      out.push(w === void 0 ? fail("the wasm the instance runs could not be read") : codeLine(w, pins, file));
    }
    const gk = s2.groupKey;
    if (!gk) {
      const cur = s2.dkg.find((d2) => d2.epoch === s2.epoch);
      out.push(fail(`no group key yet: DKG epoch ${s2.epoch} is ${cur?.phase ?? "unknown"} (round 1 [${cur?.posted.join(",") ?? ""}], round 2 [${cur?.shared.join(",") ?? ""}], confirmed [${cur?.confirmed.join(",") ?? ""}])`));
      return out;
    }
    const epoch = s2.dkg.find((d2) => d2.epoch === gk.epoch);
    out.push(epoch?.phase === "Confirmed" ? ok(`DKG epoch ${gk.epoch} confirmed by guardians [${epoch.confirmed.join(",")}]`) : fail(`DKG epoch ${gk.epoch} is not confirmed`));
    for (const d2 of s2.dkg.filter((x) => x.phase === "Failed")) {
      const qualified = [1, 2, 3].filter((j) => !(d2.disqualified ?? []).includes(j)).length;
      const lone = qualified >= 2 ? loneKeyHolders(d2) : [];
      const why = lone.length > 0 ? `: the shares revealed on chain would have let guardian(s) [${lone.join(",")}] compute k alone` : "";
      out.push(info(`DKG epoch ${d2.epoch} failed (complaints ${d2.complaints.map((c) => `${c.by} against ${c.against}`).join(", ")})${why} and was restarted`));
    }
    const dealings = publicDealings(s2, gk.epoch);
    if (!dealings) {
      out.push(fail(`the dealings of epoch ${gk.epoch} (every dealer not disqualified) are not all readable`));
      return out;
    }
    const params = { n: 3, t: 2, ctx: dkgCtx(instanceBytes(s2), gk.epoch) };
    for (const d2 of dealings) {
      const tx2 = s2.events.find((e) => e.name === "dkg_round1" && e.topics[0] === gk.epoch && e.topics[1] === d2.dealer)?.txHash;
      out.push(
        verifyDealing(d2, params) ? ok(`dealer ${d2.dealer}: proof of knowledge of a_${d2.dealer}0 verifies here (the contract also checked it in post_dkg)`, tx2) : fail(`dealer ${d2.dealer}: proof of knowledge does NOT verify`, tx2)
      );
    }
    for (const j of epoch?.disqualified ?? []) out.push(info(`dealer ${j} left the key of epoch ${gk.epoch} (a complaint decided against it, or silent past the DKG deadline): K and every K_i are sums over the other dealers`));
    const K = groupKey(dealings);
    const Khex = HexBuffer.from(pointToBytes(K)).toString("hex");
    const sum = dealings.map((d2) => `A_${d2.dealer}0`).join(" + ");
    out.push(Khex === gk.key ? ok(`group key K = ${sum} = ${short(gk.key)}, equal to the contract's group_key()`) : fail(`sum of A_j0 ${short(Khex)} differs from the contract's group key ${short(gk.key)}`));
    const first = (s2.generations?.length ?? 0) > 1 ? s2.generations[0].verification : gk.verification;
    for (let i = 1; i <= 3; i += 1) {
      const Ki = HexBuffer.from(pointToBytes(verificationKey(i, dealings))).toString("hex");
      out.push(Ki === first[i - 1] ? ok(`K_${i} recomputed from the commitments equals the contract's`) : fail(`K_${i} differs from the contract's`));
    }
    if (epoch) out.push(...revealedShareChecks(epoch, first));
    out.push(...generationChecks(s2, gk.epoch, K));
    const keyTx = s2.events.filter((e) => e.name === "key_set").pop()?.txHash;
    const from = s2.registryFrom === "config" ? "; registry and auditor id read from the contract's config()" : " (registry and auditor id as this snapshot recorded them, before verify compared them with the contract's config())";
    if (s2.registryKey === null) out.push(fail(`registry ${short(s2.registry)} has no key for auditor id ${s2.auditorId}`));
    else if (s2.registryKey === gk.key) out.push(ok(`registry get_key(${s2.auditorId}) == K: every new transfer under auditor id ${s2.auditorId} is encrypted to the quorum${from}`, keyTx));
    else out.push(fail(`registry get_key(${s2.auditorId}) = ${short(s2.registryKey)} is NOT the group key: the registry's manager rotated it after the DKG (drift)`, keyTx));
    out.push(info("Nobody ever held the whole key: not provable from outside. The protocol never needs the key, but public data cannot show it was never assembled."));
    return out;
  }
  function computeState(w, profile, now) {
    if (w.decision === "Rejected") return "Rejected";
    if (w.decision === "Pending") return now > w.expiresAt ? "Expired" : "Open";
    const unpublished = w.delivered.filter((g) => !w.published.includes(g));
    if (w.revealedAt !== null) return w.delivered.length > 0 && unpublished.length === 0 ? "Published" : "Revealed";
    if (profile.publicTrail && now > w.noticeAt + profile.grace) return "Late";
    return w.delivered.length >= 2 ? "Delivered" : "Approved";
  }
  function classifyItem(scope, it) {
    const s2 = scope.find((x) => eventKey(x.event) === eventKey(it.event));
    if (!s2) return "OutOfScope";
    return s2.rE === it.rE ? "in-scope" : "WrongPoint";
  }
  function eventTx(s2, name, id, extra) {
    return s2.events.find((e) => e.name === name && e.topics[0] === id && (!extra || extra(e.data ?? {})))?.txHash;
  }
  function transferOf(s2, e) {
    return s2.transfers.find((t) => eventKey(t.event) === eventKey(e));
  }
  function pointOwner(s2, rE) {
    return s2.transfers.find((t) => t.transfer.rE === rE);
  }
  function orderTextLine(what, commitment, o, noticeAt, now, a) {
    if (o.text !== void 0) {
      let matches = false;
      try {
        matches = o.salt !== void 0 ? publishedOrderMatches(unhex(commitment), o.text, unhex(o.salt)) : toHex(sha256(new TextEncoder().encode(o.text))) === commitment;
      } catch {
        matches = false;
      }
      if (!matches) return fail(`${what}: the published text does NOT match the commitment on chain ${short(commitment)}`);
      if (now < noticeAt) return warn(`${what} is public before the notice date ${isoTime(noticeAt)}: the text tips off the target (it opens the commitment ${short(commitment)})`);
      if (o.salt === void 0) return info(`${what}: kept in the clear by an older run (before order texts were sealed); it matches its plain SHA-256 ${short(commitment)} on chain`);
      return ok(`${what}: the text published at the notice date, with its salt, opens the commitment made when the warrant was opened (${short(commitment)})`);
    }
    const sealed = (o.sealedFor?.length ?? 0) > 0;
    if (!a.approved && a.unapproved !== null && sealed) {
      return ok(`${what}: stays sealed, as it should: warrant ${a.warrant} was ${a.unapproved}; only its salted commitment ${short(commitment)} is public, and the authority keeps its own sealed copy to show it to whoever must check it`);
    }
    if (now < noticeAt) {
      return sealed ? info(`${what}: sealed until the notice date ${isoTime(noticeAt)}; only its salted commitment ${short(commitment)} is public, with one sealed copy for each of guardians ${o.sealedFor.join(", ")}`) : info(`${what}: not public before the notice date ${isoTime(noticeAt)}; only its commitment ${short(commitment)} is on chain`);
    }
    if (!a.approved || !sealed && !a.sealedFormat) return null;
    const why = what === "legal basis" ? `warrant ${a.warrant} was approved and its notice date passed` : "the extension was applied and the notice date passed";
    return sealed ? warn(`${what}: ${why}, but the authority has not published the text (npm run authority -- publish ${a.warrant} --record); only its commitment ${short(commitment)} is public`) : warn(`${what}: ${why}, but the instance file has neither a sealed copy nor the published text (only its commitment ${short(commitment)} is public); the authority files and publishes it with npm run authority -- publish ${a.warrant} --record`);
  }
  function warrantChecks(s2, id, token) {
    const wj = s2.warrants.find((x) => x.id === id);
    if (!wj) return [fail(`warrant ${id} does not exist in ${short(s2.contract)} (there are ${s2.warrants.length})`)];
    const w = wj.warrant;
    const out = [];
    const auth = s2.authorities.find((a) => a.address === w.authority);
    out.push(info(`warrant ${id}: authority ${auth?.label ?? short(w.authority)}, legal basis commitment ${short(w.legalBasisHash)}, opened ${isoTime(w.openedAt)}, expires ${isoTime(w.expiresAt)}, notice ${isoTime(w.noticeAt)}`, eventTx(s2, "warrant_opened", id)));
    out.push(auth ? ok(`authority registered with a proof of possession of its key ${short(auth.key)} (checked on chain at registration), state ${auth.state}`) : fail("the warrant's authority is not registered"));
    const approval = {
      approved: w.decision === "Approved",
      unapproved: w.decision === "Rejected" ? "rejected" : w.decision === "Pending" && s2.ledgerTime > w.expiresAt ? "never approved (it expired)" : null,
      warrant: id,
      sealedFormat: s2.sealedOrders === true
    };
    const legal = orderTextLine("legal basis", w.legalBasisHash, { ...wj.legalText !== void 0 ? { text: wj.legalText } : {}, ...wj.legalSalt ? { salt: wj.legalSalt } : {}, ...wj.legalSealedFor ? { sealedFor: wj.legalSealedFor } : {} }, w.noticeAt, s2.ledgerTime, approval);
    if (legal) out.push(legal);
    const st = computeState(w, s2.profile, s2.ledgerTime);
    const near = [-15, 15].some((d2) => computeState(w, s2.profile, s2.ledgerTime + d2) === wj.status.state);
    out.push(st === wj.status.state ? ok(`state ${st}, recomputed from the record and the ledger clock`) : near ? info(`state ${wj.status.state} (a ledger boundary: recomputed ${st} at the snapshot time)`) : fail(`contract says ${wj.status.state}, recomputed ${st}`));
    const votesOk = w.approvals.every((g) => !w.rejections.includes(g));
    const counted = (votes) => votes.filter((g) => !s2.guardians.find((x) => x.index === g)?.suspended).length;
    const decided = w.decision === "Approved" ? w.approvals.length >= 2 : w.decision === "Rejected" ? w.rejections.length >= 2 : counted(w.approvals) < 2 && counted(w.rejections) < 2;
    out.push(
      votesOk && decided ? ok(`votes: approvals [${w.approvals.join(",")}], rejections [${w.rejections.join(",")}], decision ${w.decision} (2 of 3 needed)`, eventTx(s2, "warrant_approved", id) ?? eventTx(s2, "warrant_rejected", id)) : fail(`votes inconsistent with the decision ${w.decision}: approvals [${w.approvals.join(",")}], rejections [${w.rejections.join(",")}]`)
    );
    for (const d2 of wj.deliveries) {
      const okD = w.approvals.includes(d2.guardian) && d2.deliveredAt <= w.expiresAt;
      const tx2 = eventTx(s2, "delivery_committed", id, (x) => Number(x.guardian) === d2.guardian);
      out.push(okD ? ok(`guardian ${d2.guardian} delivered (it approved; before expiry): commitment ${short(d2.bundleHash)}, envelope ${unhex(d2.envelope).length} bytes`, tx2) : fail(`guardian ${d2.guardian} delivered without approving or after expiry`, tx2));
    }
    if (w.delivered.length !== wj.deliveries.length) out.push(fail(`delivered [${w.delivered.join(",")}] but ${wj.deliveries.length} delivery records readable`));
    for (const e of wj.extensions) {
      const inLimit = e.newNoticeAt <= w.originalNoticeAt + s2.profile.maxExtension && (w.sunsetAt === null || e.newNoticeAt <= w.sunsetAt);
      out.push(inLimit ? ok(`notice extended from ${isoTime(e.previousNoticeAt)} to ${isoTime(e.newNoticeAt)} under order ${short(e.orderHash)}, approved by [${e.approvers.join(",")}], within the profile`) : fail(`extension to ${isoTime(e.newNoticeAt)} is beyond the profile's limit`));
      const order = orderTextLine(`extension order ${short(e.orderHash)}`, e.orderHash, { ...e.orderText !== void 0 ? { text: e.orderText } : {}, ...e.orderSalt ? { salt: e.orderSalt } : {}, ...e.orderSealedFor ? { sealedFor: e.orderSealedFor } : {} }, w.noticeAt, s2.ledgerTime, approval);
      if (order) out.push(order);
    }
    if (w.decision !== "Approved") return out;
    if (!s2.profile.publicTrail) {
      out.push(info("profile without public trail: nothing is revealed on chain"));
      return out;
    }
    if (!wj.scope) {
      if (s2.ledgerTime < w.noticeAt) out.push(info(`scope and bundles sealed until the notice date ${isoTime(w.noticeAt)}`));
      else if (st === "Late") {
        const unpublished = w.delivered.filter((g) => !w.published.includes(g));
        out.push(warn(`LATE: notice was ${isoTime(w.noticeAt)} (grace ${s2.profile.grace} s); scope not revealed; unpublished deliveries of guardians ${unpublished.join(" and ")}`));
      } else out.push(info(`notice date passed at ${isoTime(w.noticeAt)}; within the grace period`));
      if (w.lateFlaggedAt !== null) out.push(info(`LATE recorded on chain at ${isoTime(w.lateFlaggedAt)}`, eventTx(s2, "warrant_late", id)));
      return out;
    }
    const scope = wj.scope;
    const sh = HexBuffer.from(scopeHash(scope.items.map(scopeItemOf), unhex(scope.salt))).toString("hex");
    out.push(sh === w.scopeHash ? ok(`revealed scope (${scope.items.length} event(s)) hashes to the scope_hash committed when the warrant was opened`, eventTx(s2, "scope_revealed", id)) : fail("revealed scope does NOT match scope_hash"));
    out.push(scope.revealedAt >= w.noticeAt ? ok(`revealed at ${isoTime(scope.revealedAt)}, not before the notice date`) : fail("revealed before the notice date"));
    if (w.lateFlaggedAt !== null) out.push(info(`it had been flagged LATE on chain at ${isoTime(w.lateFlaggedAt)}`, eventTx(s2, "warrant_late", id)));
    for (const it of scope.items) {
      const t = transferOf(s2, it.event);
      if (!t)
        out.push(
          unchecked(`${eventName(s2, it.event)}: transfer not in this snapshot (older than the RPC window? npm run verify -- --archive <file> reads it from the token's event archive), R_e not checkable here: the scope's point was NOT compared with the transfer it names`)
        );
      else if (t.transfer.rE !== it.rE) out.push(fail(`${eventName(s2, it.event)}: the scope's R_e is NOT the transfer's on chain (a false scope)`));
      else if (!s2.token)
        out.push(
          unchecked(`${eventName(s2, it.event)}: the scope's R_e is the R_e of that transaction's event, but no token was named (--contract without --token), so that it is a transfer of the instance's confidential token is NOT checked: run with --token C... or --instance <file>`)
        );
      else {
        const tv = tokenVerdict(s2, token);
        out.push(tv.verdict === "ok" ? ok(`${eventName(s2, it.event)}: the scope's R_e is the transfer's R_e on chain`) : lineOf({ verdict: tv.verdict, text: `${eventName(s2, it.event)}: the scope's R_e is the R_e of that event, but ${tv.text}` }));
      }
    }
    const A = auth ? pointFromBytes(unhex(auth.key)) : null;
    const recomputed = [];
    const proofs = /* @__PURE__ */ new Map();
    const badOnChain = new Set(wj.violations.filter((v) => v.kind === "BadProof").map((v) => `${v.guardian}/${v.slot}`));
    const inst = instanceBytes(s2);
    let unread = 0;
    let incomplete = 0;
    for (const d2 of wj.deliveries) {
      const pub = wj.published.find((p) => p.guardian === d2.guardian);
      if (!pub && w.published.includes(d2.guardian)) {
        unread += 1;
        out.push(fail(`guardian ${d2.guardian}: its bundle is published on chain, but its items could not be read (published(${id}, ${d2.guardian}) returned none): its points and delivery proofs were NOT checked`));
        continue;
      }
      if (!pub) {
        out.push(st === "Revealed" ? warn(`guardian ${d2.guardian}: bundle not published yet`) : info(`guardian ${d2.guardian}: bundle not published`));
        continue;
      }
      const bh = HexBuffer.from(bundleHash(id, d2.guardian, pub.items.map(deliveryItemOf))).toString("hex");
      out.push(bh === d2.bundleHash ? ok(`guardian ${d2.guardian}: published bundle (${pub.items.length} item(s)) matches the commitment made at delivery`, eventTx(s2, "delivery_published", id, (x) => Number(x.guardian) === d2.guardian)) : fail(`guardian ${d2.guardian}: published bundle does NOT match its commitment`));
      const missing = scope.items.filter((x) => !pub.items.some((it) => eventKey(it.event) === eventKey(x.event) && classifyItem(scope.items, it) === "in-scope"));
      if (missing.length > 0) {
        incomplete += 1;
        out.push(warn(`guardian ${d2.guardian}: its published delivery lacks ${missing.length} of the ${scope.items.length} transfers of the scope (${missing.map((x) => eventName(s2, x.event)).join(", ")}); the contract records no violation for a missing one`));
      }
      const Ki = verificationKeyOf(s2, w.epoch, d2.guardian, w.generation ?? 1);
      pub.items.forEach((it, slot) => {
        const cls = classifyItem(scope.items, it);
        if (cls !== "in-scope") recomputed.push({ guardian: d2.guardian, kind: cls, event: eventKey(it.event), slot });
        const item = deliveryItemOf(it);
        const del = tryDelivery(d2.guardian, item);
        const rE = tryPoint(item.rE);
        const proofOk = Ki !== null && A !== null && del !== null && rE !== null && verifyDelivery(del, Ki, rE, A, deliveryCtx(inst, id, item.event, item.rE));
        proofs.set(`${d2.guardian}/${slot}`, proofOk);
        const label = eventName(s2, it.event);
        if (cls === "in-scope") {
          const recorded = badOnChain.has(`${d2.guardian}/${slot}`);
          out.push(proofOk ? ok(`guardian ${d2.guardian}, slot ${slot}: ${label}, in scope, correct point, delivery proof verifies against K_${d2.guardian}, R_e and the authority's key`) : warn(`VIOLATION guardian ${d2.guardian}, slot ${slot}: ${label}: delivery proof does NOT verify (BadProof${recorded ? ", recorded by the contract" : ": the authority's opening fails for it; a contract with challenge_item records it when anyone asks"})`));
        } else if (cls === "WrongPoint") {
          const owner = pointOwner(s2, it.rE);
          out.push(warn(`VIOLATION guardian ${d2.guardian}, slot ${slot}: labelled ${label} but carries ${owner ? `the R_e of ${owner.label ?? eventName(s2, owner.event)}` : "another event's R_e"}: WrongPoint${proofOk ? " (its proof verifies for the point it carries: a real share of another event, smuggled out)" : ""}`));
        } else {
          out.push(warn(`VIOLATION guardian ${d2.guardian}, slot ${slot}: ${label} is not in the scope: OutOfScope${proofOk ? " (a real share of an event outside the warrant)" : ""}`));
        }
      });
    }
    const all = wj.violations.map((v) => ({ guardian: v.guardian, kind: v.kind, event: eventKey(v.event), slot: v.slot }));
    const onChain = all.filter((v) => v.kind !== "BadProof");
    const key = (v) => `${v.guardian}/${v.kind}/${v.event}/${v.slot}`;
    const falseBad = all.filter((v) => v.kind === "BadProof" && proofs.get(`${v.guardian}/${v.slot}`) !== false);
    const same = recomputed.length === onChain.length && recomputed.map(key).sort().join() === onChain.map(key).sort().join() && falseBad.length === 0;
    const summary = all.length === 0 ? "none" : all.map((v) => `${v.kind} by guardian ${v.guardian}`).join(", ");
    if (same) out.push(ok(`violations recomputed here equal the contract's: ${summary}`, eventTx(s2, "scope_violation", id)));
    else if (falseBad.length > 0) out.push(fail(`the contract records BadProof for ${falseBad.map((v) => `guardian ${v.guardian}, slot ${v.slot}`).join("; ")}, but that proof verifies here (or the item is not published)`));
    else out.push(fail(`violations differ: recomputed ${recomputed.map(key).join(" ")}, contract ${onChain.map(key).join(" ")}`));
    const gen = w.generation ?? 1;
    const many = (s2.generations?.length ?? 0) > 1;
    for (const g of new Set(all.map((v) => v.guardian))) {
      const addr2 = s2.generations?.find((x) => x.generation === gen)?.guardians.find((x) => x.index === g)?.address ?? s2.guardians.find((x) => x.index === g)?.address;
      const who = many ? `guardian ${g} of generation ${gen} (${addr2 ? short(addr2) : "?"})` : `guardian ${g}`;
      const now = s2.guardians.find((x) => x.address === addr2);
      const ev = s2.events.find((e) => e.name === "guardian_suspended" && e.data?.address === addr2);
      if (now?.suspended) out.push(ok(`${who} is suspended on chain (suspended in warrant ${now.suspendedIn})`));
      else if (!now && ev) out.push(ok(`${who} left the guardians, and its address is suspended on chain (warrant ${String(ev.data.warrant)})`, ev.txHash));
      else if (!now && s2.gaps.length > 0) out.push(warn(`${who} left the guardians; its suspension, kept by address, shows only in the guardian_suspended event, which is not among the events read (${s2.gaps.join("; ")})`));
      else out.push(fail(`${who} has a violation but its address is not suspended`));
    }
    if (st === "Published" && unread === 0 && incomplete === 0) out.push(ok(`trail published: scope revealed and every delivered bundle published, read and checked`));
    return out;
  }

  // site/src/model.ts
  var data = (e) => e.data !== null && typeof e.data === "object" && !Array.isArray(e.data) ? e.data : {};
  var n = (v) => typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : null;
  var list = (v) => Array.isArray(v) ? v.map(n).filter((x) => x !== null) : [];
  var enumName = (v) => Array.isArray(v) && typeof v[0] === "string" ? v[0] : typeof v === "string" ? v : null;
  var topicId = (e) => n(e.topics[0]);
  var shortHash = (h2) => h2.length > 16 ? `${h2.slice(0, 8)}...${h2.slice(-6)}` : h2;
  var utc = (t) => new Date(t * 1e3).toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
  var and = (xs) => xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
  var guardians = (xs) => xs.length === 1 ? `guardian ${xs[0]}` : `guardians ${and(xs)}`;
  var VIOLATION_TEXT = {
    WrongPoint: "an item labelled as a transfer of the scope but computed on another transfer's point: a partial of a transfer the warrant does not name",
    OutOfScope: "an item for a transfer outside the warrant's scope",
    BadProof: "an item whose delivery proof does not verify"
  };
  function describe(e, names) {
    const d2 = data(e);
    const id = topicId(e);
    const g = n(d2.guardian);
    switch (e.name) {
      case "dkg_round1":
        return { text: `Guardian ${n(e.topics[1]) ?? "?"} posts its key-ceremony commitments; the contract checks its proof of knowledge (epoch ${id ?? "?"})`, tone: "neutral" };
      case "dkg_round2":
        return { text: `Guardian ${n(e.topics[1]) ?? "?"} posts its shares, each sealed to one other guardian (epoch ${id ?? "?"})`, tone: "neutral" };
      case "dkg_confirmed":
        return { text: `Guardian ${n(e.topics[1]) ?? "?"} checks its shares against the commitments and confirms (epoch ${id ?? "?"})`, tone: "neutral" };
      case "dkg_complaint":
        return { text: `Guardian ${n(d2.by) ?? "?"} complains on chain: the share from guardian ${n(d2.against) ?? "?"} does not verify`, tone: "warn" };
      case "dkg_blame": {
        const outcome = enumName(d2.outcome);
        return outcome === "DealerFault" ? { text: `Guardian ${n(d2.against) ?? "?"} is disqualified: its revealed share does not match its commitments`, tone: "bad" } : { text: `Guardian ${n(d2.against) ?? "?"} reveals the share in question; it matches its commitments, so nobody is blamed`, tone: "neutral" };
      }
      case "dkg_failed":
        return { text: `Key ceremony epoch ${id ?? "?"} fails${list(d2.disqualified).length ? ` (${guardians(list(d2.disqualified))} disqualified)` : ""}; epoch ${n(d2.next_epoch) ?? "?"} starts`, tone: "warn" };
      case "dkg_timeout":
        return { text: `Silent past the deadline: ${guardians(list(d2.silent))} disqualified${d2.key_made === true ? "; the key is made from the confirmations there are" : ""}`, tone: "warn" };
      case "key_set":
        return { text: `The group key goes into the registry for auditor id ${n(d2.auditor_id) ?? "?"}${d2.rotated === true ? ", replacing the previous key" : ""}: new transfers are encrypted to the quorum`, tone: "ok" };
      case "key_pending":
        return { text: "Key ceremony complete; the registry does not accept the key yet (the contract is not its manager yet), and anyone can write it later", tone: "neutral" };
      case "pop_session":
        return { text: `Proof of possession: session ${n(d2.session) ?? "?"} opens`, tone: "neutral" };
      case "pop_commit":
        return { text: `Guardian ${g ?? "?"} commits its nonces (session ${n(d2.session) ?? "?"})`, tone: "neutral" };
      case "pop_challenge":
        return { text: `Signers fixed: ${guardians(list(d2.signers))}; the registry's challenge is computed (session ${n(d2.session) ?? "?"})`, tone: "neutral" };
      case "pop_response":
        return { text: `Guardian ${g ?? "?"}'s partial response checks out (session ${n(d2.session) ?? "?"})`, tone: "neutral" };
      case "pop_fault":
        return { text: `Guardian ${g ?? "?"}'s partial response is wrong: refused, the guardian is blamed, and a new session opens without it`, tone: "bad" };
      case "pop_complete":
        return { text: "The two partial responses add up to a valid proof of possession; the registry accepts the key with it", tone: "ok" };
      case "pop_silent":
        return { text: `Guardian ${g ?? "?"} committed and never responded: blamed, and a new session opens without it`, tone: "bad" };
      case "authority_proposed":
        return { text: `${names.authority(String(e.topics[0]))} registers as an authority; the contract checks its proof of possession of its key`, tone: "neutral" };
      case "authority_approval":
        return { text: `Guardian ${g ?? "?"} endorses ${names.authority(String(e.topics[0]))}`, tone: "neutral" };
      case "authority_active":
        return { text: `${names.authority(String(e.topics[0]))} is active: endorsed by ${guardians(list(d2.approvers))}`, tone: "neutral" };
      case "warrant_opened":
        return { text: `${typeof d2.authority === "string" ? names.authority(d2.authority) : "An authority"} opens warrant ${id ?? "?"}: the scope is sealed under its hash; notice date ${n(d2.notice_at) !== null ? utc(n(d2.notice_at)) : "?"}`, tone: "neutral" };
      case "warrant_vote":
        return d2.approve === false ? { text: `Guardian ${g ?? "?"} votes to reject`, tone: "neutral" } : { text: `Guardian ${g ?? "?"} votes to approve`, tone: "neutral" };
      case "warrant_approved":
        return { text: `Approved by ${guardians(list(d2.approvers))}: two of three`, tone: "neutral" };
      case "reshare_proposed":
        return { text: `Guardian ${n(d2.proposer) ?? "?"} proposes to replace the guardians (redistribution ${id ?? "?"}); the key stays the same`, tone: "neutral" };
      case "reshare_vote":
        return { text: `Guardian ${g ?? "?"} approves redistribution ${id ?? "?"}`, tone: "neutral" };
      case "reshare_held":
        return { text: `Guardian ${g ?? "?"} approves redistribution ${id ?? "?"}, but an approved warrant still waits for a delivery: the approval is not counted, and the proposer is spared the cooldown`, tone: "neutral" };
      case "reshare_approved":
        return { text: `Redistribution ${id ?? "?"} approved by ${guardians(list(d2.approvers))}: the current guardians deal their shares`, tone: "neutral" };
      case "reshare_dealing":
        return { text: `Guardian ${n(d2.dealer) ?? "?"} deals its share to the new guardians; the contract checks that its b0 is its K_${n(d2.dealer) ?? "i"}`, tone: "neutral" };
      case "reshare_confirmed":
        return { text: `New guardian ${n(d2.guardian) ?? "?"} checks its subshares and confirms over dealers ${list(d2.dealers).join(", ")}`, tone: "neutral" };
      case "reshare_completed":
        return { text: `Guardians replaced, same key: generation ${n(d2.generation) ?? "?"} starts with new verification shares; the registry is not written`, tone: "ok" };
      case "reshare_cancelled":
        return { text: `Redistribution ${id ?? "?"} stood still for a day and was cancelled; the guardians stay as they were`, tone: "warn" };
      case "warrant_rejected":
        return { text: `Rejected by ${guardians(list(d2.rejecters))}: two of three`, tone: "neutral" };
      case "delivery_committed":
        return { text: `Guardian ${g ?? "?"} delivers its encrypted partial and commits to it (commitment ${typeof d2.bundle_hash === "string" ? shortHash(d2.bundle_hash) : "?"})`, tone: "neutral" };
      case "extension_requested":
        return { text: `The authority asks to move the notice date to ${n(d2.new_notice_at) !== null ? utc(n(d2.new_notice_at)) : "?"} under a new order (its hash is on chain)`, tone: "neutral" };
      case "extension_vote":
        return { text: `Guardian ${g ?? "?"} votes to move the notice date`, tone: "neutral" };
      case "notice_extended":
        return { text: `Notice date moved from ${n(d2.previous_notice_at) !== null ? utc(n(d2.previous_notice_at)) : "?"} to ${n(d2.new_notice_at) !== null ? utc(n(d2.new_notice_at)) : "?"}, approved by ${guardians(list(d2.approvers))}`, tone: "neutral" };
      case "warrant_late": {
        const un = list(d2.unpublished);
        const nd = list(d2.undelivered);
        const never = nd.length ? `; ${guardians(nd)} approved and never delivered` : "";
        return { text: `LATE recorded: nothing was published by the notice date plus its grace${un.length ? `; unpublished deliveries of ${guardians(un)}` : ""}${never}`, tone: "warn" };
      }
      case "scope_revealed":
        return { text: `Scope revealed: ${n(d2.items) ?? "?"} transfer(s), accepted because it hashes to the scope hash committed at opening`, tone: "ok" };
      case "delivery_published": {
        const v = n(d2.violations) ?? 0;
        return { text: `Guardian ${g ?? "?"}'s delivery published: ${n(d2.items) ?? "?"} item(s), checked against its commitment; ${v === 0 ? "no violation" : `${v} violation(s)`}`, tone: v === 0 ? "ok" : "bad" };
      }
      case "scope_violation": {
        const kind = enumName(d2.kind) ?? "violation";
        return { text: `Violation recorded: ${kind} by guardian ${g ?? "?"}, item ${n(d2.slot) ?? "?"}: ${VIOLATION_TEXT[kind] ?? "see the contract's interface"}`, tone: "bad" };
      }
      case "item_checked":
        return d2.valid === true ? { text: `On request, the contract checks guardian ${g ?? "?"}'s delivery proof for item ${n(d2.slot) ?? "?"}: valid`, tone: "ok" } : { text: `On request, the contract checks guardian ${g ?? "?"}'s delivery proof for item ${n(d2.slot) ?? "?"}: invalid, recorded as BadProof`, tone: "bad" };
      case "guardian_suspended":
        if (id === 0) return { text: `A guardian that left, ${typeof d2.address === "string" ? shortHash(d2.address) : "?"}, is suspended by address for its violation in warrant ${n(d2.warrant) ?? "?"}: if it is named again, it comes back suspended`, tone: "bad" };
        return { text: `Guardian ${id ?? "?"} is suspended for its violation in warrant ${n(d2.warrant) ?? "?"}: it can no longer vote, endorse, extend or deliver`, tone: "bad" };
      default:
        return { text: `Contract event ${e.name}`, tone: "neutral" };
    }
  }
  var WARRANT_EVENTS = /* @__PURE__ */ new Set(["warrant_opened", "warrant_vote", "warrant_approved", "warrant_rejected", "delivery_committed", "extension_requested", "extension_vote", "notice_extended", "warrant_late", "scope_revealed", "delivery_published", "scope_violation", "item_checked"]);
  function warrantOf(e) {
    if (WARRANT_EVENTS.has(e.name)) return topicId(e);
    if (e.name === "guardian_suspended") return n(data(e).warrant);
    return null;
  }
  function step(e, names) {
    const d2 = describe(e, names);
    return { key: eventIdentity(e), at: e.closedAt, ledger: e.ledger, txHash: e.txHash, text: d2.text, tone: d2.tone, event: e.name };
  }
  function normalize(r) {
    const s2 = r.snapshot;
    if (s2) {
      return {
        registry: s2.registry,
        auditorId: s2.auditorId,
        publicTrail: s2.profile.publicTrail,
        profileName: s2.profile.name,
        grace: s2.profile.grace,
        guardians: s2.guardians.map((g) => ({ index: g.index, address: g.address, x25519: g.x25519, label: g.label ?? null, suspended: g.suspended, suspendedIn: g.suspendedIn })),
        groupKey: s2.groupKey?.key ?? null,
        keyEpoch: s2.groupKey?.epoch ?? null,
        confirmedBy: s2.dkg.find((d2) => d2.epoch === s2.groupKey?.epoch)?.confirmed ?? [],
        generations: s2.generations ?? [],
        registryKey: s2.registryKey,
        labels: { ...s2.labels ?? {}, ...Object.fromEntries(s2.authorities.filter((a) => a.label).map((a) => [a.address, a.label])) },
        warrants: s2.warrants.map(
          (w) => ({
            id: w.id,
            authority: w.warrant.authority,
            scopeHash: w.warrant.scopeHash,
            legalBasisHash: w.warrant.legalBasisHash,
            legalText: w.legalText ?? null,
            legalSalt: w.legalSalt ?? null,
            legalSealedFor: w.legalSealedFor ?? null,
            openedAt: w.warrant.openedAt,
            expiresAt: w.warrant.expiresAt,
            noticeAt: w.warrant.noticeAt,
            originalNoticeAt: w.warrant.originalNoticeAt,
            approvals: w.warrant.approvals,
            rejections: w.warrant.rejections,
            delivered: w.warrant.delivered,
            published: w.warrant.published,
            revealedAt: w.warrant.revealedAt,
            lateFlaggedAt: w.warrant.lateFlaggedAt,
            state: w.status.state,
            lateAfter: w.status.lateAfter,
            violations: w.violations,
            extensions: w.extensions,
            scopeItems: w.scope ? w.scope.items.length : null
          })
        )
      };
    }
    const o = r.older;
    return {
      registry: o?.registry ?? null,
      auditorId: o?.auditorId ?? null,
      publicTrail: o?.publicTrail ?? null,
      profileName: o?.profileName ?? null,
      grace: o?.grace ?? null,
      guardians: (o?.guardians ?? []).map((g) => ({ ...g, x25519: null, label: null })),
      groupKey: o?.groupKey ?? null,
      keyEpoch: null,
      confirmedBy: [],
      generations: [],
      registryKey: o?.registryKey ?? null,
      labels: {},
      warrants: (o?.warrants ?? []).map(
        (w) => ({
          ...w,
          legalText: null,
          legalSalt: null,
          legalSealedFor: null,
          lateAfter: w.noticeAt !== null && o?.grace !== null && o?.grace !== void 0 && o.publicTrail ? w.noticeAt + o.grace : null,
          extensions: null,
          scopeItems: null
        })
      )
    };
  }
  var TONE_OF_STATE = { Open: "neutral", Approved: "neutral", Delivered: "neutral", Rejected: "neutral", Expired: "neutral", Late: "warn", Revealed: "warn", Published: "ok" };
  function legalBasisState(commitment, text, salt, sealedFor, noticeAt, now, unapproved = false, sealedFormat = false) {
    if (!commitment) return { state: null, text: null };
    if (text !== null) {
      let matches = false;
      try {
        matches = salt !== null ? publishedOrderMatches(fromHex(commitment), text, fromHex(salt)) : toHex(sha256(new TextEncoder().encode(text))) === commitment;
      } catch {
        matches = false;
      }
      if (!matches) return { state: "mismatch", text };
      if (noticeAt !== null && now < noticeAt) return { state: "early", text };
      return { state: salt === null ? "legacy" : "published", text };
    }
    const sealed = (sealedFor?.length ?? 0) > 0;
    if (unapproved && sealed) return { state: "unapproved", text: null };
    if (noticeAt !== null && now < noticeAt) return { state: "sealed", text: null };
    if (unapproved) return { state: null, text: null };
    return { state: sealed || sealedFormat ? "unpublished" : null, text: null };
  }
  function legalOf(w, commitment, noticeAt, now, o, unapproved, sealedFormat) {
    const pub = commitment ? o.publishedDocuments?.[commitment] : void 0;
    const legacy = commitment ? o.documents?.[commitment] : void 0;
    const text = w?.legalText ?? pub?.text ?? legacy ?? null;
    const salt = w?.legalText != null ? w.legalSalt : pub?.salt ?? null;
    const sealed = commitment ? o.sealedDocuments?.[commitment] : void 0;
    const sealedFor = w?.legalSealedFor ?? (sealed ? Object.keys(sealed.boxes).map(Number).filter((x) => x >= 1) : null);
    const r = legalBasisState(commitment, text, salt, sealedFor, noticeAt, now, unapproved, sealedFormat || o.sealedDocuments !== void 0);
    return { legalText: r.text, legalState: r.state };
  }
  function instanceView(r, o) {
    const s2 = normalize(r);
    const labels = { ...s2.labels, ...o.labels ?? {} };
    const names = { authority: (a) => labels[a] ? `${labels[a]} (${shortHash(a)})` : `Authority ${shortHash(a)}` };
    const events = eventsOf(r);
    const pin = r.wasmSha256 ? o.pins.find((p) => p.sha256 === r.wasmSha256) : void 0;
    const blamed = new Set(events.filter((e) => e.name === "pop_fault" || e.name === "pop_silent").map((e) => n(data(e).guardian)));
    const ceremony = events.filter((e) => warrantOf(e) === null).map((e) => step(e, names));
    const keySet = [...events].reverse().find((e) => e.name === "key_set");
    const keyEpoch = s2.keyEpoch ?? (keySet ? topicId(keySet) : null);
    const confirmedBy = [...s2.confirmedBy.length ? s2.confirmedBy : events.filter((e) => e.name === "dkg_confirmed" && keyEpoch !== null && topicId(e) === keyEpoch).map((e) => n(e.topics[1])).filter((x) => x !== null)].sort((a, b) => a - b);
    const warrantIds = /* @__PURE__ */ new Set([...s2.warrants.map((w) => w.id), ...events.map(warrantOf).filter((x) => x !== null)]);
    const warrants = [...warrantIds].sort((a, b) => a - b).map((id) => {
      const w = s2.warrants.find((x) => x.id === id);
      const evs = events.filter((e) => warrantOf(e) === id);
      const opened = evs.find((e) => e.name === "warrant_opened");
      const od = opened ? data(opened) : {};
      const approvals = w?.approvals ?? evs.filter((e) => e.name === "warrant_vote" && data(e).approve !== false).map((e) => n(data(e).guardian));
      const rejections = w?.rejections ?? evs.filter((e) => e.name === "warrant_vote" && data(e).approve === false).map((e) => n(data(e).guardian));
      const delivered = w?.delivered ?? evs.filter((e) => e.name === "delivery_committed").map((e) => n(data(e).guardian));
      const published = w?.published ?? evs.filter((e) => e.name === "delivery_published").map((e) => n(data(e).guardian));
      const violationEvents = evs.filter((e) => e.name === "scope_violation");
      const violations = (w?.violations.length ? w.violations.map((v) => ({ guardian: v.guardian, kind: v.kind, slot: v.slot })) : violationEvents.map((e) => ({ guardian: n(data(e).guardian) ?? 0, kind: enumName(data(e).kind) ?? "?", slot: n(data(e).slot) ?? 0 }))).map((v) => ({
        ...v,
        explanation: VIOLATION_TEXT[v.kind] ?? "",
        txHash: violationEvents.find((e) => n(data(e).guardian) === v.guardian && n(data(e).slot) === v.slot && enumName(data(e).kind) === v.kind)?.txHash ?? null
      }));
      const lateEvent = evs.find((e) => e.name === "warrant_late");
      const lateFlaggedAt = w?.lateFlaggedAt ?? null;
      const state = w?.state ?? (rejections.length >= 2 ? "Rejected" : published.length > 0 && delivered.every((g) => published.includes(g)) ? "Published" : evs.some((e) => e.name === "scope_revealed") ? "Revealed" : lateEvent ? "Late" : delivered.length >= 2 ? "Delivered" : approvals.length >= 2 ? "Approved" : "Open");
      const revealed = evs.find((e) => e.name === "scope_revealed");
      const extensionEvents = evs.filter((e) => e.name === "notice_extended");
      const extensions = (w?.extensions ?? extensionEvents.map((e) => ({ previousNoticeAt: n(data(e).previous_notice_at) ?? 0, newNoticeAt: n(data(e).new_notice_at) ?? 0, approvers: list(data(e).approvers), orderHash: "", recordedAt: 0 }))).map((x) => ({
        from: x.previousNoticeAt,
        to: x.newNoticeAt,
        approvers: x.approvers,
        txHash: extensionEvents.find((e) => n(data(e).new_notice_at) === x.newNoticeAt)?.txHash ?? null
      }));
      const authority = w?.authority ?? (typeof od.authority === "string" ? od.authority : null);
      const legalBasisHash = w?.legalBasisHash ?? (typeof od.legal_basis_hash === "string" ? od.legal_basis_hash : null);
      const rows = [1, 2, 3].map((i) => ({
        index: i,
        vote: approvals.includes(i) ? "approved" : rejections.includes(i) ? "rejected" : null,
        delivered: delivered.includes(i),
        published: published.includes(i),
        violations: violations.filter((v) => v.guardian === i).map((v) => v.kind)
      }));
      const tone = violations.length > 0 ? "bad" : TONE_OF_STATE[state] ?? "neutral";
      return {
        id,
        state,
        tone,
        authority,
        authorityLabel: authority ? labels[authority] ?? null : null,
        legalBasisHash,
        ...legalOf(w, legalBasisHash, w?.noticeAt ?? n(od.notice_at), r.readAt.ledgerTime, o, state === "Rejected" || state === "Expired", r.snapshot?.sealedOrders === true),
        scopeHash: w?.scopeHash ?? (typeof od.scope_hash === "string" ? od.scope_hash : null),
        openedAt: w?.openedAt ?? (opened ? Math.floor(Date.parse(opened.closedAt) / 1e3) : null),
        expiresAt: w?.expiresAt ?? n(od.expires_at),
        noticeAt: w?.noticeAt ?? n(od.notice_at),
        originalNoticeAt: w?.originalNoticeAt ?? n(od.notice_at),
        lateAfter: w?.lateAfter ?? null,
        guardians: rows,
        openable: delivered.length >= 2,
        scopeItems: w?.scopeItems ?? (revealed ? n(data(revealed).items) : null),
        revealedAt: w?.revealedAt ?? (revealed ? Math.floor(Date.parse(revealed.closedAt) / 1e3) : null),
        violations,
        checks: evs.filter((e) => e.name === "item_checked").map((e) => ({ guardian: n(data(e).guardian) ?? 0, slot: n(data(e).slot) ?? 0, valid: data(e).valid === true, txHash: e.txHash })),
        extensions,
        late: lateFlaggedAt !== null || lateEvent || state === "Late" ? { flaggedAt: lateFlaggedAt ?? (lateEvent ? Math.floor(Date.parse(lateEvent.closedAt) / 1e3) : null), txHash: lateEvent?.txHash ?? null } : null,
        steps: evs.map((e) => step(e, names))
      };
    });
    return {
      contract: r.contract,
      format: r.format,
      readAt: r.readAt,
      stateFrom: r.stateFrom ?? null,
      build: {
        name: pin?.name ?? null,
        commit: pin?.commit ?? null,
        sha256: r.wasmSha256,
        caveat: pin?.role === "gate" || pin?.role === "bench" ? `not a build for an instance (${pin.role === "gate" ? "the gate skeleton" : "a cost bench"})` : pin?.supersededBy ? supersededText(pin, o.pins) : null
      },
      mode: r.mode,
      registry: s2.registry,
      auditorId: s2.auditorId,
      registryHoldsGroupKey: s2.groupKey && s2.registryKey !== void 0 ? s2.registryKey === s2.groupKey : null,
      boundToThis: r.mode === "Bound" && r.boundTo !== void 0 ? r.boundTo === r.contract : null,
      publicTrail: s2.publicTrail,
      profileName: s2.profileName,
      grace: s2.grace,
      guardians: s2.guardians.map((g) => ({ ...g, popBlamed: blamed.has(g.index) })),
      keyEpoch,
      confirmedBy,
      keySetTx: keySet?.txHash ?? null,
      generations: s2.generations.slice(1).map((g, k) => {
        const before = s2.generations[k].guardians.map((x) => x.address);
        const after = g.guardians.map((x) => x.address);
        return {
          generation: g.generation,
          reshare: g.reshare,
          dealers: g.dealers,
          left: before.filter((a) => !after.includes(a)),
          joined: after.filter((a) => !before.includes(a)),
          startedAt: g.startedAt,
          txHash: events.find((e) => e.name === "reshare_completed" && topicId(e) === g.reshare)?.txHash ?? null
        };
      }),
      ceremony,
      warrants,
      liveUntilLedger: r.liveUntilLedger,
      gaps: [...r.gaps, ...r.snapshot?.gaps ?? []]
    };
  }

  // packages/tools/src/collect.ts
  var namedKeyHex = (text) => typeof text === "string" ? text.trim().replace(/^x25519:/, "").toLowerCase() : "";
  function namedGuardians(gs) {
    return gs?.map((g) => ({ index: g.index, address: g.address, x25519: namedKeyHex(g.x25519), ...g.label ? { label: g.label } : {} }));
  }
  function labelOf(info2, index, address, x25519) {
    for (const list2 of [info2.guardians, info2.previousGuardians]) {
      const n2 = list2?.find((g) => g.index === index);
      if (n2?.label && n2.address === address && (x25519 === void 0 || namedKeyHex(n2.x25519) === x25519)) return n2.label;
    }
    return void 0;
  }
  function orderTextOf(info2, commitment) {
    const pub = info2.publishedDocuments?.[commitment];
    const legacy = info2.documents?.[commitment];
    const sealed = info2.sealedDocuments?.[commitment];
    const sealedFor = sealed ? Object.keys(sealed.boxes).map(Number).filter((r) => r >= 1).sort((a, b) => a - b) : void 0;
    return {
      ...pub ? { text: pub.text, salt: pub.salt } : legacy !== void 0 ? { text: legacy } : {},
      ...sealedFor ? { sealedFor } : {}
    };
  }
  var legalFields = (o) => ({
    ...o.text !== void 0 ? { legalText: o.text } : {},
    ...o.salt ? { legalSalt: o.salt } : {},
    ...o.sealedFor ? { legalSealedFor: o.sealedFor } : {}
  });
  async function collect(reader, info2, opts = {}) {
    const chain = reader.chain;
    const gaps = [];
    const { sequence, closeTime } = await reader.ledger();
    const exe = await chain.executable();
    const fromFile = exe.kind === "not-read" && info2.wasmSha256 !== void 0;
    const wasm = exe.kind === "wasm" ? exe.sha256 : fromFile ? info2.wasmSha256 : void 0;
    const config = await chain.config();
    const named = info2.registry !== "" || info2.auditorId >= 0 || info2.guardians ? {
      ...info2.registry !== "" || info2.auditorId >= 0 ? { registry: info2.registry, auditorId: info2.auditorId } : {},
      ...info2.guardians ? { guardians: info2.guardians.map((g) => ({ index: g.index, address: g.address, x25519: namedKeyHex(g.x25519) })) } : {},
      ...info2.previousGuardians ? { previousGuardians: info2.previousGuardians.map((g) => ({ index: g.index, address: g.address, x25519: namedKeyHex(g.x25519) })) } : {}
    } : void 0;
    const guardians2 = (await chain.guardians()).map((g) => guardianJson(g, labelOf(info2, g.index, g.address, hex(g.x25519))));
    const epoch = await chain.epoch();
    const dkg = [];
    for (let e = 1; e <= epoch; e += 1) {
      const st = await chain.dkgStatus(e);
      const dealings = [];
      for (let j = 1; j <= 3; j += 1) {
        const d2 = await chain.dealing(e, j);
        if (d2) dealings.push(dealingJson(j, d2));
      }
      dkg.push({ ...st, dealings });
    }
    const gk = await chain.groupKey();
    const registryKey = await reader.registryKey(config.registry, config.auditorId);
    let tokenRead = {};
    if (info2.token && reader.tokenWiring) {
      try {
        tokenRead = { tokenWiring: await reader.tokenWiring(info2.token) };
      } catch (err) {
        tokenRead = { tokenWiringError: err instanceof Error ? err.message : String(err) };
      }
    }
    const reshareFields = await collectGenerations(chain, (i, address) => labelOf(info2, i, address));
    const { events, gaps: eventGaps } = await reader.events(info2.deployedLedger);
    gaps.push(...eventGaps);
    const count = await chain.warrantCount();
    const warrants = [];
    const authorityAddrs = new Set(events.filter((e) => e.name === "authority_proposed").map((e) => String(e.topics[0])));
    const wantTransfers = /* @__PURE__ */ new Map();
    for (const t of opts.transfers ?? []) wantTransfers.set(eventKey(t.event), t);
    for (let id = 1; id <= count; id += 1) {
      const w = await chain.warrant(id);
      authorityAddrs.add(w.authority);
      const status = await chain.status(id);
      const deliveries = [];
      for (const g of w.delivered) {
        const d2 = await chain.delivery(id, g);
        if (d2) deliveries.push({ guardian: g, bundleHash: hex(d2.bundleHash), envelope: hex(d2.envelope), deliveredAt: d2.deliveredAt });
      }
      const scope = await chain.scope(id);
      const published = [];
      for (const g of w.published) {
        const items = await reader.published(id, g);
        if (items) published.push({ guardian: g, items: items.map(deliveryItemJson) });
      }
      for (const it of scope?.items ?? []) if (!wantTransfers.has(eventKey(eventRefJson(it.event)))) wantTransfers.set(eventKey(eventRefJson(it.event)), { event: eventRefJson(it.event) });
      for (const p of published) for (const it of p.items) if (!wantTransfers.has(eventKey(it.event))) wantTransfers.set(eventKey(it.event), { event: it.event });
      const legalHash = hex(w.legalBasisHash);
      warrants.push({
        id,
        warrant: warrantRecordJson(w),
        status,
        deliveries,
        scope: scope ? revealedScopeJson(scope) : null,
        published,
        violations: (await chain.violations(id)).map(violationJson),
        extensions: (await reader.extensions(id)).map((x) => {
          const o = orderTextOf(info2, x.orderHash);
          return { ...x, ...o.text !== void 0 ? { orderText: o.text } : {}, ...o.salt ? { orderSalt: o.salt } : {}, ...o.sealedFor ? { orderSealedFor: o.sealedFor } : {} };
        }),
        ...legalFields(orderTextOf(info2, legalHash))
      });
    }
    const authorities = [];
    for (const a of authorityAddrs) {
      const rec = await chain.authority(a);
      if (rec) authorities.push(authorityJson(a, rec, info2.labels?.[a]));
    }
    const transfers = [];
    for (const t of wantTransfers.values()) {
      const found = await reader.transfer(eventRefOf(t.event));
      if (found) transfers.push({ ...found, ...t.label ? { label: t.label } : {} });
      else {
        const why = reader.whyNot?.(eventRefOf(t.event));
        gaps.push(`transfer ${t.event.txHash}#${t.event.eventIndex} not readable (${why ?? "older than the RPC window?"})`);
      }
    }
    const known = new Map((opts.knownTxs ?? []).map((t) => [t.hash, t]));
    const hashes = /* @__PURE__ */ new Set([...events.map((e) => e.txHash), ...known.keys(), ...info2.deployTx ? [info2.deployTx] : []]);
    let txs = [];
    if (opts.readTxs !== false) {
      const read = await reader.txs([...hashes]);
      const byHash = new Map(read.map((t) => [t.hash, t]));
      txs = [...hashes].map((h2) => {
        const r = byHash.get(h2);
        const k = known.get(h2);
        return r ? { ...r, ...k?.who ? { who: k.who } : {}, ...k?.label ? { label: k.label } : {} } : void 0;
      }).filter((t) => t !== void 0);
      for (const h2 of hashes) if (!byHash.has(h2)) gaps.push(`transaction ${h2} not readable (older than the RPC window?)`);
    }
    txs.sort((a, b) => a.ledger - b.ledger || a.hash.localeCompare(b.hash));
    return {
      version: SNAPSHOT_VERSION,
      network: "testnet",
      takenAt: new Date(closeTime * 1e3).toISOString(),
      ledger: sequence,
      ledgerTime: closeTime,
      contract: info2.contract,
      ...info2.deployedLedger !== void 0 ? { deployedLedger: info2.deployedLedger } : {},
      ...info2.deployTx ? { deployTx: info2.deployTx } : {},
      ...wasm ? { wasmSha256: wasm } : {},
      ...fromFile ? { wasmFrom: "instance-file" } : {},
      ...exe.kind !== "wasm" && exe.kind !== "not-read" ? { executable: notPlainWasm(exe) } : {},
      ...info2.sealedDocuments !== void 0 ? { sealedOrders: true } : {},
      registry: config.registry,
      auditorId: config.auditorId,
      registryFrom: "config",
      ...named ? { named } : {},
      token: info2.token,
      ...tokenRead,
      profile: config.profile,
      guardians: guardians2,
      epoch,
      dkg,
      groupKey: gk ? groupKeyJson(gk) : null,
      ...reshareFields,
      registryKey: registryKey ? hex(registryKey) : null,
      authorities,
      warrants,
      transfers,
      events,
      txs,
      ...info2.labels && Object.keys(info2.labels).length > 0 ? { labels: { ...info2.labels } } : {},
      gaps
    };
  }
  async function collectGenerations(chain, label) {
    const current = await chain.generation();
    const generations = [];
    for (let g = 1; g <= current; g += 1) {
      const r = await chain.generationInfo(g);
      if (!r) return {};
      generations.push({
        generation: r.generation,
        guardians: r.guardians.map((x) => guardianJson(x, g === current ? label(x.index, x.address) : void 0)),
        verification: r.verification.map(hex),
        startedAt: r.startedAt,
        endedAt: r.endedAt,
        reshare: r.reshare,
        dealers: [...r.dealers]
      });
    }
    if (generations.length === 0) return {};
    const reshares = [];
    for (let id = 1; ; id += 1) {
      const r = await chain.reshareState(id);
      if (!r) break;
      const dealings = [];
      for (const j of r.dealt) {
        const d2 = await chain.reshareDealing(id, j);
        if (d2) dealings.push({ dealer: j, b0: hex(d2.b0), b1: hex(d2.b1), shares: d2.shares.length });
      }
      reshares.push({ ...r, newGuardians: r.newGuardians.map((c) => ({ address: c.address, x25519: hex(c.x25519) })), dealings });
    }
    const departed = {};
    for (const g of generations.slice(0, -1)) {
      for (const x of g.guardians) {
        const t = await chain.departedAt(x.address);
        if (t !== null) departed[x.address] = t;
      }
    }
    return { generations, reshares, ...Object.keys(departed).length > 0 ? { departed } : {} };
  }

  // packages/chain/src/errors.ts
  var ERROR_NAMES = {
    1: "NotGuardian",
    2: "AlreadyPosted",
    3: "DkgIncomplete",
    4: "InvalidPoint",
    5: "KeyNotSet",
    6: "UnknownWarrant",
    7: "AlreadyVoted",
    8: "NotApproved",
    9: "NotApprover",
    10: "AlreadyDelivered",
    11: "BadProof",
    12: "KeyAlreadySet",
    13: "BadGuardians",
    14: "WrongEpoch",
    15: "DkgClosed",
    16: "NotPosted",
    17: "AlreadyConfirmed",
    18: "BadShares",
    19: "UnknownAuthority",
    20: "AuthorityExists",
    21: "AuthorityNotApproved",
    22: "Suspended",
    23: "BadTimes",
    24: "Expired",
    25: "AlreadyDecided",
    26: "NoticeNotReached",
    27: "ExtensionNotAllowed",
    28: "AlreadyRevealed",
    29: "ScopeMismatch",
    30: "TooManyItems",
    31: "ScopeNotRevealed",
    32: "NoDelivery",
    33: "AlreadyPublished",
    34: "BundleMismatch",
    35: "NoPublicTrail",
    36: "EnvelopeTooLarge",
    37: "NotLate",
    38: "BadProfile",
    39: "AuthorityActive",
    40: "AlreadyFlagged",
    41: "ExtensionNotRequested",
    42: "NoSuchItem",
    43: "AlreadyChallenged",
    44: "BadTtl",
    45: "AlreadyComplained",
    46: "NoComplaint",
    47: "AnswerWindowOpen",
    48: "ComplaintOpen",
    49: "WrongMode",
    50: "PopNotOpen",
    51: "NotSigner",
    52: "NonceReused",
    53: "Blamed",
    54: "PopSessionActive",
    55: "NoPopProof",
    56: "DkgActive",
    57: "Disqualified",
    58: "BadX25519",
    63: "UnknownGeneration",
    64: "ReshareActive",
    65: "WarrantsPending",
    66: "UnknownReshare",
    67: "ReshareClosed",
    68: "BadDealing",
    69: "BadDealerSet",
    70: "NotNewGuardian",
    71: "ReshareWindowOpen",
    72: "KeyMismatch",
    73: "ReshareNotApproved",
    74: "EarlierGeneration",
    75: "ReshareCooldown",
    76: "CardsMismatch"
  };

  // site/src/shim/stellar-sdk.ts
  var unavailable2 = (what) => () => {
    throw new Error(`${what} is not part of the transparency page`);
  };
  var Address = new Proxy(unavailable2("Address"), { get: () => unavailable2("Address") });
  var nativeToScVal = unavailable2("nativeToScVal");
  var scValToNative = unavailable2("scValToNative");
  var xdr = new Proxy({}, { get: () => new Proxy(unavailable2("xdr"), { get: () => unavailable2("xdr") }) });

  // packages/chain/src/scval.ts
  var QUICKNET = {
    chainHash: new Uint8Array(HexBuffer.from("52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971", "hex")),
    genesis: 1692803367,
    period: 3
  };
  var bytes = (v) => {
    if (v instanceof Uint8Array) return new Uint8Array(v);
    throw new Error(`expected bytes, got ${typeof v}`);
  };
  var num = (v) => {
    if (typeof v === "number") return v;
    if (typeof v === "bigint") return Number(v);
    throw new Error(`expected a number, got ${typeof v}`);
  };
  var opt = (v, f) => v === null || v === void 0 ? null : f(v);
  var nums = (v) => v.map(num);
  var enumName2 = (v) => {
    if (Array.isArray(v) && typeof v[0] === "string") return v[0];
    if (typeof v === "string") return v;
    throw new Error(`expected an enum, got ${JSON.stringify(v)}`);
  };
  var obj = (v) => {
    if (v === null || typeof v !== "object") throw new Error("expected a struct");
    return v;
  };
  var toEventRef = (v) => {
    const o = obj(v);
    return { txHash: bytes(o.tx_hash), eventIndex: num(o.event_index) };
  };
  var toScopeItem = (v) => {
    const o = obj(v);
    return { event: toEventRef(o.event), rE: bytes(o.r_e) };
  };
  var toDeliveryItem = (v) => {
    const o = obj(v);
    return { event: toEventRef(o.event), rE: bytes(o.r_e), u: bytes(o.u), v: bytes(o.v), proof: bytes(o.proof) };
  };
  var generationOf = (o) => o.generation === void 0 ? 1 : num(o.generation);
  function toGuardians(v) {
    return v.map((g, i) => {
      const o = obj(g);
      return { index: i + 1, address: String(o.address), x25519: bytes(o.x25519), suspended: Boolean(o.suspended), suspendedIn: opt(o.suspended_in, num) };
    });
  }
  function toConfig(v) {
    const o = obj(v);
    const p = obj(o.profile);
    const t = obj(o.ttl);
    return {
      registry: String(o.registry),
      auditorId: num(o.auditor_id),
      profile: {
        name: String(p.name),
        minNotice: num(p.min_notice),
        maxNotice: num(p.max_notice),
        maxExtension: num(p.max_extension),
        grace: num(p.grace),
        sunset: "Forbidden",
        publicTrail: Boolean(p.public_trail)
      },
      mode: enumName2(o.mode),
      ttl: { trail: num(t.trail), working: num(t.working) }
    };
  }
  function toDkgStatus(v) {
    const o = obj(v);
    return {
      epoch: num(o.epoch),
      phase: enumName2(o.phase),
      posted: nums(o.posted),
      shared: nums(o.shared),
      confirmed: nums(o.confirmed),
      complaints: o.complaints.map(toComplaint),
      disqualified: nums(o.disqualified),
      updatedAt: num(o.updated_at)
    };
  }
  function toComplaint(v) {
    const o = obj(v);
    return { by: num(o.by), against: num(o.against), filedAt: num(o.filed_at), outcome: enumName2(o.outcome), share: opt(o.share, bytes) };
  }
  function toDealing(v) {
    const o = obj(v);
    return {
      a0: bytes(o.a0),
      a1: bytes(o.a1),
      pok: bytes(o.pok),
      shares: o.shares.map((s2) => ({ to: num(obj(s2).to), ciphertext: bytes(obj(s2).ciphertext) }))
    };
  }
  function toGroupKey(v) {
    const o = obj(v);
    return { epoch: num(o.epoch), key: bytes(o.key), verification: o.verification.map(bytes), inRegistry: Boolean(o.in_registry), rotated: Boolean(o.rotated) };
  }
  function toAuthority(v) {
    const o = obj(v);
    return { key: bytes(o.key), x25519: bytes(o.x25519), labelHash: bytes(o.label_hash), state: enumName2(o.state), approvals: nums(o.approvals), generation: generationOf(o) };
  }
  function toWarrant(v) {
    const o = obj(v);
    return {
      authority: String(o.authority),
      epoch: num(o.epoch),
      generation: generationOf(o),
      scopeHash: bytes(o.scope_hash),
      legalBasisHash: bytes(o.legal_basis_hash),
      openedAt: num(o.opened_at),
      expiresAt: num(o.expires_at),
      originalNoticeAt: num(o.original_notice_at),
      noticeAt: num(o.notice_at),
      sunsetAt: opt(o.sunset_at, num),
      approvals: nums(o.approvals),
      rejections: nums(o.rejections),
      decision: enumName2(o.decision),
      delivered: nums(o.delivered),
      published: nums(o.published),
      revealedAt: opt(o.revealed_at, num),
      lateFlaggedAt: opt(o.late_flagged_at, num)
    };
  }
  function toWarrantStatus(v) {
    const o = obj(v);
    return {
      id: num(o.id),
      state: enumName2(o.state),
      decision: enumName2(o.decision),
      noticeAt: num(o.notice_at),
      lateAfter: opt(o.late_after, num),
      sunsetAt: opt(o.sunset_at, num),
      approvals: nums(o.approvals),
      rejections: nums(o.rejections),
      delivered: nums(o.delivered),
      published: nums(o.published),
      unpublished: nums(o.unpublished),
      extensions: num(o.extensions),
      violations: num(o.violations)
    };
  }
  function toDelivery(v) {
    const o = obj(v);
    return { bundleHash: bytes(o.bundle_hash), envelope: bytes(o.envelope), deliveredAt: num(o.delivered_at) };
  }
  function toRevealedScope(v) {
    const o = obj(v);
    return { items: o.items.map(toScopeItem), salt: bytes(o.salt), revealedAt: num(o.revealed_at) };
  }
  var toDeliveryItems = (v) => v.map(toDeliveryItem);
  function toViolations(v) {
    return v.map((x) => {
      const o = obj(x);
      return { guardian: num(o.guardian), kind: enumName2(o.kind), event: toEventRef(o.event), slot: num(o.slot), recordedAt: num(o.recorded_at) };
    });
  }
  function toGenerationInfo(v) {
    const o = obj(v);
    return {
      generation: num(o.generation),
      guardians: toGuardians(o.guardians),
      verification: o.verification.map(bytes),
      startedAt: num(o.started_at),
      endedAt: opt(o.ended_at, num),
      reshare: opt(o.reshare, num),
      dealers: nums(o.dealers)
    };
  }
  function toReshareState(v) {
    const o = obj(v);
    return {
      id: num(o.id),
      generation: num(o.generation),
      newGuardians: o.new_guardians.map((c) => ({ address: String(obj(c).address), x25519: bytes(obj(c).x25519) })),
      phase: enumName2(o.phase),
      approvals: nums(o.approvals),
      held: o.held === true,
      dealt: nums(o.dealt),
      dealers: nums(o.dealers),
      confirmed: nums(o.confirmed),
      proposedAt: num(o.proposed_at),
      updatedAt: num(o.updated_at),
      verification: o.verification === void 0 ? [] : o.verification.map(bytes)
    };
  }
  function toReshareDealing(v) {
    const o = obj(v);
    return { b0: bytes(o.b0), b1: bytes(o.b1), shares: o.shares.map((s2) => ({ to: num(obj(s2).to), ciphertext: bytes(obj(s2).ciphertext) })) };
  }

  // site/src/rpc.ts
  var TESTNET_RPC = "https://soroban-testnet.stellar.org";
  var RpcError = class extends Error {
    constructor(message, code = null, transient = false) {
      super(message);
      this.code = code;
      this.transient = transient;
      this.name = "RpcError";
    }
    code;
    transient;
  };
  var BUSY = /queue (is )?full|busy|try again|retry later|timed? ?out|rate limit|too many/i;
  function makeRpc(o = {}) {
    const url = o.url ?? TESTNET_RPC;
    const doFetch = o.fetch ?? ((...a) => fetch(...a));
    const attempts = o.attempts ?? 4;
    const timeoutMs = o.timeoutMs ?? 2e4;
    const sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    let id = 0;
    const once = async (method, params) => {
      const ctl = typeof AbortController === "function" ? new AbortController() : null;
      const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
      let res;
      try {
        res = await doFetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: id += 1, method, ...params ? { params } : {} }),
          ...ctl ? { signal: ctl.signal } : {}
        });
      } catch (err) {
        throw new RpcError(`${method}: the RPC could not be reached (${err instanceof Error ? err.message : String(err)})`, null, true);
      } finally {
        if (timer) clearTimeout(timer);
      }
      if (!res.ok) throw new RpcError(`${method}: the RPC answered HTTP ${res.status}`, res.status, res.status === 429 || res.status >= 500);
      const body = await res.json();
      if (body.error !== void 0) {
        const msg = body.error.message ?? JSON.stringify(body.error);
        throw new RpcError(`${method}: ${msg}`, body.error.code ?? null, BUSY.test(msg));
      }
      return body.result;
    };
    return async (method, params) => {
      let last;
      for (let a = 1; a <= attempts; a += 1) {
        try {
          return await once(method, params);
        } catch (err) {
          last = err;
          if (!(err instanceof RpcError) || !err.transient || a === attempts) throw err;
          await sleep(Math.min(8e3, 500 * 2 ** (a - 1)));
        }
      }
      throw last;
    };
  }
  async function pool(tasks, limit) {
    const out = new Array(tasks.length);
    let next = 0;
    const worker = async () => {
      while (next < tasks.length) {
        const i = next++;
        out[i] = await tasks[i]();
      }
    };
    await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
    return out;
  }

  // site/src/xdr.ts
  var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var B64_INDEX = new Map([...B64].map((c, i) => [c, i]));
  function fromBase64(s2) {
    const clean2 = s2.replace(/[\s=]/g, "");
    const out = new Uint8Array(Math.floor(clean2.length * 3 / 4));
    let bits = 0;
    let acc = 0;
    let o = 0;
    for (const c of clean2) {
      const v = B64_INDEX.get(c);
      if (v === void 0) throw new Error(`not base64: ${c}`);
      acc = acc << 6 | v;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        out[o++] = acc >> bits & 255;
      }
    }
    return out.subarray(0, o);
  }
  function toBase64(b) {
    let s2 = "";
    for (let i = 0; i < b.length; i += 3) {
      const n2 = b[i] << 16 | (b[i + 1] ?? 0) << 8 | (b[i + 2] ?? 0);
      s2 += B64[n2 >> 18 & 63] + B64[n2 >> 12 & 63];
      s2 += i + 1 < b.length ? B64[n2 >> 6 & 63] : "=";
      s2 += i + 2 < b.length ? B64[n2 & 63] : "=";
    }
    return s2;
  }
  var toHex2 = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  var B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  function crc16xmodem(data2) {
    let crc = 0;
    for (const byte of data2) {
      crc ^= byte << 8;
      for (let i = 0; i < 8; i += 1) crc = crc & 32768 ? (crc << 1 ^ 4129) & 65535 : crc << 1 & 65535;
    }
    return crc;
  }
  function base32(data2) {
    let out = "";
    let bits = 0;
    let acc = 0;
    for (const byte of data2) {
      acc = acc << 8 | byte;
      bits += 8;
      while (bits >= 5) {
        bits -= 5;
        out += B32[acc >> bits & 31];
      }
      acc &= (1 << bits) - 1;
    }
    if (bits > 0) out += B32[acc << 5 - bits & 31];
    return out;
  }
  function unbase32(s2) {
    const out = [];
    let bits = 0;
    let acc = 0;
    for (const c of s2) {
      const v = B32.indexOf(c);
      if (v < 0) throw new Error(`not base32: ${c}`);
      acc = acc << 5 | v;
      bits += 5;
      if (bits >= 8) {
        bits -= 8;
        out.push(acc >> bits & 255);
      }
      acc &= (1 << bits) - 1;
    }
    return new Uint8Array(out);
  }
  var VERSION = { G: 6 << 3, C: 2 << 3, M: 12 << 3, B: 1 << 3, L: 11 << 3 };
  function encodeStrKey(version, payload) {
    const body = new Uint8Array(1 + payload.length);
    body[0] = version;
    body.set(payload, 1);
    const crc = crc16xmodem(body);
    const full = new Uint8Array(body.length + 2);
    full.set(body);
    full[body.length] = crc & 255;
    full[body.length + 1] = crc >> 8;
    return base32(full);
  }
  function decodeStrKey(s2) {
    const raw = unbase32(s2);
    if (raw.length < 3) throw new Error(`not a strkey: ${s2}`);
    const body = raw.subarray(0, raw.length - 2);
    const crc = crc16xmodem(body);
    if (raw[raw.length - 2] !== (crc & 255) || raw[raw.length - 1] !== crc >> 8) throw new Error(`bad strkey checksum: ${s2}`);
    if (encodeStrKey(body[0], body.subarray(1)) !== s2) throw new Error(`not a canonical strkey: ${s2}`);
    return { version: body[0], payload: body.slice(1) };
  }
  var TAGS = ["bool", "void", "error", "u32", "i32", "u64", "i64", "timepoint", "duration", "u128", "i128", "u256", "i256", "bytes", "string", "symbol", "vec", "map", "address", "instance", "instanceKey", "nonceKey"];
  var XdrReader = class {
    constructor(b) {
      this.b = b;
      this.view = new DataView(b.buffer, b.byteOffset, b.byteLength);
    }
    b;
    o = 0;
    view;
    get done() {
      return this.o === this.b.length;
    }
    need(n2) {
      if (this.o + n2 > this.b.length) throw new Error("XDR ends too early");
    }
    u32() {
      this.need(4);
      const v = this.view.getUint32(this.o);
      this.o += 4;
      return v;
    }
    i32() {
      this.need(4);
      const v = this.view.getInt32(this.o);
      this.o += 4;
      return v;
    }
    u64() {
      this.need(8);
      const v = this.view.getBigUint64(this.o);
      this.o += 8;
      return v;
    }
    i64() {
      this.need(8);
      const v = this.view.getBigInt64(this.o);
      this.o += 8;
      return v;
    }
    bool() {
      const v = this.u32();
      if (v > 1) throw new Error(`bad XDR bool ${v}`);
      return v === 1;
    }
    fixed(n2) {
      this.need(n2);
      const v = this.b.slice(this.o, this.o + n2);
      this.o += n2 + (4 - n2 % 4) % 4;
      return v;
    }
    varBytes() {
      return this.fixed(this.u32());
    }
  };
  function readAddress(r) {
    const kind = r.i32();
    switch (kind) {
      case 0: {
        const keyType = r.i32();
        if (keyType !== 0) throw new Error(`unsupported public key type ${keyType}`);
        return encodeStrKey(VERSION.G, r.fixed(32));
      }
      case 1:
        return encodeStrKey(VERSION.C, r.fixed(32));
      case 2: {
        const id = r.u64();
        const key = r.fixed(32);
        const idBytes = new Uint8Array(8);
        new DataView(idBytes.buffer).setBigUint64(0, id);
        const payload = new Uint8Array(40);
        payload.set(key);
        payload.set(idBytes, 32);
        return encodeStrKey(VERSION.M, payload);
      }
      case 3: {
        const t = r.i32();
        const h2 = r.fixed(32);
        const payload = new Uint8Array(33);
        payload[0] = t;
        payload.set(h2, 1);
        return encodeStrKey(VERSION.B, payload);
      }
      case 4:
        return encodeStrKey(VERSION.L, r.fixed(32));
      default:
        throw new Error(`unknown ScAddress type ${kind}`);
    }
  }
  function readMap(r) {
    const n2 = r.u32();
    const out = [];
    for (let i = 0; i < n2; i += 1) out.push({ key: readScVal(r), val: readScVal(r) });
    return out;
  }
  function readScVal(r) {
    const code = r.i32();
    const t = TAGS[code];
    switch (t) {
      case "bool":
        return { t, v: r.bool() };
      case "void":
      case "instanceKey":
        return { t };
      case "error": {
        const kind = r.i32();
        return { t, kind, code: kind === 0 ? r.u32() : r.i32() };
      }
      case "u32":
        return { t, v: r.u32() };
      case "i32":
        return { t, v: r.i32() };
      case "u64":
      case "timepoint":
      case "duration":
        return { t, v: r.u64() };
      case "i64":
        return { t, v: r.i64() };
      case "u128": {
        const hi = r.u64();
        return { t, v: hi << 64n | r.u64() };
      }
      case "i128": {
        const hi = r.i64();
        return { t, v: hi << 64n | r.u64() };
      }
      case "u256":
      case "i256": {
        const a = t === "u256" ? r.u64() : r.i64();
        const b = r.u64();
        const c = r.u64();
        const d2 = r.u64();
        return { t, v: a << 192n | b << 128n | c << 64n | d2 };
      }
      case "bytes":
        return { t, v: r.varBytes() };
      case "string":
      case "symbol":
        return { t, v: r.varBytes() };
      case "vec": {
        if (!r.bool()) return { t, v: null };
        const n2 = r.u32();
        const v = [];
        for (let i = 0; i < n2; i += 1) v.push(readScVal(r));
        return { t, v };
      }
      case "map":
        return { t, v: r.bool() ? readMap(r) : null };
      case "address":
        return { t, v: readAddress(r) };
      case "instance": {
        const exe = r.i32();
        if (exe !== 0 && exe !== 1) throw new Error(`contract executable type ${exe} is not one this reader decodes: not a plain Wasm hash`);
        const wasm = exe === 0 ? r.fixed(32) : null;
        return { t, wasm, storage: r.bool() ? readMap(r) : null };
      }
      case "nonceKey":
        return { t, v: r.i64() };
      default:
        throw new Error(`unknown ScVal type ${code}`);
    }
  }
  function decodeScVal(base64) {
    const r = new XdrReader(fromBase64(base64));
    const v = readScVal(r);
    if (!r.done) throw new Error("trailing bytes after an ScVal");
    return v;
  }
  var utf83 = new TextDecoder("utf-8", { fatal: true });
  function toNative(v) {
    switch (v.t) {
      case "void":
        return null;
      case "bool":
      case "u32":
      case "i32":
      case "address":
        return v.v;
      case "u64":
      case "i64":
      case "timepoint":
      case "duration":
      case "u128":
      case "i128":
      case "u256":
      case "i256":
        return v.v;
      case "bytes":
        return v.v;
      case "string":
      case "symbol":
        try {
          return utf83.decode(v.v);
        } catch {
          return v.v;
        }
      case "vec":
        return (v.v ?? []).map(toNative);
      case "map":
        return Object.fromEntries((v.v ?? []).map((e) => [toNative(e.key), toNative(e.val)]));
      case "error":
        return v.kind === 0 ? { type: "contract", code: v.code } : { type: "system", code: v.code };
      case "instance":
        return { wasm: v.wasm, storage: v.storage };
      case "instanceKey":
        return null;
      case "nonceKey":
        return v.v;
    }
  }
  function jsonSafe(v) {
    if (v instanceof Uint8Array) return toHex2(v);
    if (typeof v === "bigint") return v <= BigInt(Number.MAX_SAFE_INTEGER) && v >= -BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v.toString();
    if (Array.isArray(v)) return v.map(jsonSafe);
    if (v !== null && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, jsonSafe(x)]));
    return v;
  }
  var XdrWriter = class {
    parts = [];
    u32(v) {
      this.parts.push(v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255);
      return this;
    }
    i32(v) {
      return this.u32(v >>> 0);
    }
    u64(v) {
      for (let s2 = 56n; s2 >= 0n; s2 -= 8n) this.parts.push(Number(v >> s2 & 0xffn));
      return this;
    }
    bool(v) {
      return this.u32(v ? 1 : 0);
    }
    fixed(b) {
      for (const x of b) this.parts.push(x);
      for (let i = 0; i < (4 - b.length % 4) % 4; i += 1) this.parts.push(0);
      return this;
    }
    varBytes(b) {
      return this.u32(b.length).fixed(b);
    }
    bytes() {
      return new Uint8Array(this.parts);
    }
  };
  function writeAddress(w, address) {
    const k = decodeStrKey(address);
    if (k.version === VERSION.G) w.i32(0).i32(0).fixed(k.payload);
    else if (k.version === VERSION.C) w.i32(1).fixed(k.payload);
    else throw new Error(`only G... and C... addresses are written here: ${address}`);
  }
  var ascii = new TextEncoder();
  function writeScVal(w, v) {
    w.i32(TAGS.indexOf(v.t));
    switch (v.t) {
      case "bool":
        w.bool(v.v);
        return;
      case "void":
      case "instanceKey":
        return;
      case "u32":
        w.u32(v.v);
        return;
      case "i32":
        w.i32(v.v);
        return;
      case "u64":
      case "timepoint":
      case "duration":
      case "i64":
        w.u64(BigInt.asUintN(64, v.v));
        return;
      case "bytes":
      case "string":
      case "symbol":
        w.varBytes(v.v);
        return;
      case "vec":
        w.bool(v.v !== null);
        if (v.v) {
          w.u32(v.v.length);
          for (const x of v.v) writeScVal(w, x);
        }
        return;
      case "map":
        w.bool(v.v !== null);
        if (v.v) {
          w.u32(v.v.length);
          for (const e of v.v) {
            writeScVal(w, e.key);
            writeScVal(w, e.val);
          }
        }
        return;
      case "address":
        writeAddress(w, v.v);
        return;
      default:
        throw new Error(`writing ScVal ${v.t} is not supported here`);
    }
  }
  var u32 = (v) => ({ t: "u32", v });
  var sym = (s2) => ({ t: "symbol", v: ascii.encode(s2) });
  var addr = (a) => ({ t: "address", v: a });
  function contractInstanceKey(contract) {
    return contractDataKey(contract, { t: "instanceKey" });
  }
  function contractDataKey(contract, key) {
    const w = new XdrWriter();
    w.i32(6);
    writeAddress(w, contract);
    writeScVal(w, key);
    w.i32(1);
    return toBase64(w.bytes());
  }
  function decodeContractData(base64) {
    const r = new XdrReader(fromBase64(base64));
    const type = r.i32();
    if (type !== 6) throw new Error(`ledger entry type ${type} is not CONTRACT_DATA`);
    const ext = r.i32();
    if (ext !== 0) throw new Error(`unsupported contract data extension ${ext}`);
    const contract = readAddress(r);
    const key = readScVal(r);
    const durability = r.i32();
    const val = readScVal(r);
    return { contract, key, durability, val };
  }
  var NULL_ACCOUNT = encodeStrKey(VERSION.G, new Uint8Array(32));
  function invokeEnvelope(contract, fn, args) {
    const w = new XdrWriter();
    w.i32(2);
    w.i32(0).fixed(new Uint8Array(32));
    w.u32(100);
    w.u64(0n);
    w.i32(0);
    w.i32(0);
    w.u32(1);
    w.bool(false);
    w.i32(24);
    w.i32(0);
    writeAddress(w, contract);
    w.varBytes(ascii.encode(fn));
    w.u32(args.length);
    for (const a of args) writeScVal(w, a);
    w.u32(0);
    w.i32(0);
    w.u32(0);
    return toBase64(w.bytes());
  }

  // site/src/reader.ts
  var ContractFailure = class extends Error {
    constructor(fn, code) {
      super(`${fn}: Error(Contract, #${code}) ${ERROR_NAMES[code] ?? ""}`.trim());
      this.fn = fn;
      this.code = code;
      this.name = "ContractFailure";
    }
    fn;
    code;
    get errorName() {
      return ERROR_NAMES[this.code] ?? `#${this.code}`;
    }
  };
  var HostFailure = class extends Error {
    constructor(fn, detail) {
      super(`${fn}: ${detail}`);
      this.fn = fn;
      this.detail = detail;
      this.name = "HostFailure";
    }
    fn;
    detail;
  };
  async function simulateRead(rpc, contract, fn, args = []) {
    const res = await rpc("simulateTransaction", { transaction: invokeEnvelope(contract, fn, args) });
    if (res.error) {
      const m = /Error\(Contract, #(\d+)\)/.exec(res.error);
      if (m) throw new ContractFailure(fn, Number(m[1]));
      throw new HostFailure(fn, res.error.split("\n")[0]);
    }
    const x = res.results?.[0]?.xdr;
    if (!x) throw new HostFailure(fn, "the simulation returned no result");
    return toNative(decodeScVal(x));
  }
  async function orNull(p, notFound) {
    try {
      return await p;
    } catch (err) {
      if (err instanceof ContractFailure && notFound.includes(err.errorName)) return null;
      throw err;
    }
  }
  async function instanceEntry(rpc, contract) {
    const res = await rpc("getLedgerEntries", { keys: [contractInstanceKey(contract)] });
    const e = res.entries?.[0];
    if (!e) return null;
    if (e.liveUntilLedgerSeq !== void 0 && e.liveUntilLedgerSeq < res.latestLedger) return null;
    const executable = executableOf(fromBase64(e.xdr), decodeStrKey(contract).payload);
    return { wasm: wasmOf(executable), executable, liveUntil: e.liveUntilLedgerSeq ?? null, latest: res.latestLedger };
  }
  async function latestLedger(rpc) {
    const l = await rpc("getLatestLedger");
    if (l.closeTime !== void 0) {
      const t = /^\d+$/.test(String(l.closeTime)) ? Number(l.closeTime) : NaN;
      if (!Number.isSafeInteger(t) || t <= 0) throw new Error(`getLatestLedger returned the close time ${JSON.stringify(l.closeTime)} for ledger ${l.sequence}, not a time: the time of the chain is unknown, read again`);
      return { sequence: l.sequence, closeTime: t };
    }
    const res = await rpc("getLedgers", { startLedger: l.sequence, pagination: { limit: 1 } });
    const closeTime = Number(res.ledgers?.[0]?.ledgerCloseTime);
    if (!Number.isSafeInteger(closeTime) || closeTime <= 0) throw new Error(`getLedgers returned no close time for ledger ${l.sequence}: the time of the chain is unknown, read again`);
    return { sequence: l.sequence, closeTime };
  }
  function eventJson(e) {
    const [name, ...rest] = e.topic.map((t) => toNative(decodeScVal(t)));
    return {
      name: name === void 0 ? "" : String(name),
      txHash: e.txHash,
      ledger: e.ledger,
      closedAt: e.ledgerClosedAt,
      topics: rest.map(jsonSafe),
      data: jsonSafe(toNative(decodeScVal(e.value)))
    };
  }
  var WINDOW_MARGIN = 12;
  var WINDOW_RETRIES = 3;
  var OUT_OF_RANGE = /startLedger must be within the ledger range/i;
  function cursorLedger(cursor) {
    const toid = /^(\d+)/.exec(cursor)?.[1];
    return toid ? Number(BigInt(toid) >> 32n) : Number.MAX_SAFE_INTEGER;
  }
  async function scanEvents(rpc, contracts, fromLedger) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await scanOnce(rpc, contracts, fromLedger);
      } catch (err) {
        if (attempt + 1 >= WINDOW_RETRIES || !OUT_OF_RANGE.test(err instanceof Error ? err.message : String(err))) throw err;
      }
    }
  }
  async function scanOnce(rpc, contracts, fromLedger) {
    const byContract = new Map(contracts.map((c) => [c, []]));
    const health = await rpc("getHealth");
    const floor = health.oldestLedger + WINDOW_MARGIN;
    let from = Math.max(fromLedger ?? floor, floor);
    if (from > health.latestLedger) from = health.latestLedger;
    const groups = [];
    for (let i = 0; i < contracts.length; i += 5) groups.push(contracts.slice(i, i + 5));
    const batches = [];
    for (let i = 0; i < groups.length; i += 5) batches.push(groups.slice(i, i + 5));
    let to = health.latestLedger;
    let oldest = health.oldestLedger;
    for (const batch of batches) {
      const filters = batch.map((ids) => ({ type: "contract", contractIds: ids }));
      let page = await rpc("getEvents", { startLedger: from, filters, pagination: { limit: 1e3 } });
      const push = (evs) => {
        for (const e of evs) byContract.get(e.contractId)?.push(eventJson(e));
      };
      push(page.events);
      const end = page.latestLedger;
      oldest = page.oldestLedger ?? oldest;
      for (let guard = 0; guard < 2e3 && cursorLedger(page.cursor) < end; guard += 1) {
        page = await rpc("getEvents", { filters, pagination: { cursor: page.cursor, limit: 1e3 } });
        push(page.events);
      }
      to = Math.max(to, end);
    }
    return { byContract, from, to, oldestLedger: oldest };
  }
  async function orOlder(p, older, notFound = []) {
    try {
      return await p;
    } catch (err) {
      if (err instanceof HostFailure && /non-existent contract function|MissingValue/.test(err.detail)) return older();
      if (err instanceof ContractFailure && notFound.includes(err.errorName)) return older();
      throw err;
    }
  }
  var SimChain = class {
    constructor(rpc, contractId) {
      this.rpc = rpc;
      this.contractId = contractId;
    }
    rpc;
    contractId;
    read(fn, args = []) {
      return simulateRead(this.rpc, this.contractId, fn, args);
    }
    async executable() {
      return (await instanceEntry(this.rpc, this.contractId))?.executable ?? { kind: "not-live" };
    }
    async now() {
      return (await latestLedger(this.rpc)).closeTime;
    }
    async config() {
      return toConfig(await this.read("config"));
    }
    async guardians() {
      return toGuardians(await this.read("guardians"));
    }
    async epoch() {
      return Number(await this.read("epoch"));
    }
    async dkgStatus(epoch) {
      return toDkgStatus(await this.read("dkg_status", [u32(epoch)]));
    }
    dealing(epoch, dealer) {
      return orNull(this.read("dealing", [u32(epoch), u32(dealer)]).then(toDealing), ["NotPosted"]);
    }
    groupKey() {
      return orNull(this.read("group_key").then(toGroupKey), ["KeyNotSet"]);
    }
    authority(address) {
      return orNull(this.read("authority", [addr(address)]).then(toAuthority), ["UnknownAuthority"]);
    }
    async warrantCount() {
      return Number(await this.read("warrant_count"));
    }
    warrant(id) {
      return orNull(this.read("warrant", [u32(id)]).then(toWarrant), ["UnknownWarrant"]);
    }
    async status(id) {
      return toWarrantStatus(await this.read("status", [u32(id)]));
    }
    delivery(id, guardian) {
      return orNull(this.read("delivery", [u32(id), u32(guardian)]).then(toDelivery), ["NoDelivery"]);
    }
    scope(id) {
      return orNull(this.read("scope", [u32(id)]).then(toRevealedScope), ["ScopeNotRevealed"]);
    }
    async violations(id) {
      return toViolations(await this.read("violations", [u32(id)]));
    }
    generation() {
      return orOlder(
        this.read("generation").then((v) => Number(v)),
        async () => await this.groupKey() ? 1 : 0
      );
    }
    generationInfo(g) {
      return orOlder(this.read("generation_info", [u32(g)]).then(toGenerationInfo), () => null, ["UnknownGeneration"]);
    }
    reshareState(id) {
      return orOlder(this.read("reshare_state", [u32(id)]).then(toReshareState), () => null, ["UnknownReshare"]);
    }
    reshareDealing(id, dealer) {
      return orOlder(this.read("reshare_dealing", [u32(id), u32(dealer)]).then(toReshareDealing), () => null, ["NotPosted", "UnknownReshare"]);
    }
    departedAt(address) {
      return orOlder(
        this.read("departed_at", [addr(address)]).then((v) => v === null || v === void 0 ? null : Number(v)),
        () => null
      );
    }
  };
  var FetchReader = class {
    constructor(rpc, info2, scanned = null, transfers = null) {
      this.rpc = rpc;
      this.info = info2;
      this.scanned = scanned;
      this.transfers = transfers;
      this.sim = new SimChain(rpc, info2.contract);
      this.chain = this.sim;
    }
    rpc;
    info;
    scanned;
    transfers;
    /** Only the reads of CollectReads exist: collect() calls no other. */
    chain;
    sim;
    ledger() {
      return latestLedger(this.rpc);
    }
    async registryKey(registry, auditorId) {
      try {
        const v = await simulateRead(this.rpc, registry, "get_key", [u32(auditorId)]);
        return v instanceof Uint8Array ? v : null;
      } catch (err) {
        if (err instanceof ContractFailure || err instanceof HostFailure) return null;
        throw err;
      }
    }
    published(id, guardian) {
      return orNull(this.sim.read("published", [u32(id), u32(guardian)]).then(toDeliveryItems), ["NoDelivery"]);
    }
    async extensions(id) {
      const v = await this.sim.read("extensions", [u32(id)]);
      return v.map((e) => ({
        orderHash: toHex2(e.order_hash),
        previousNoticeAt: Number(e.previous_notice_at),
        newNoticeAt: Number(e.new_notice_at),
        approvers: e.approvers.map(Number),
        recordedAt: Number(e.recorded_at)
      }));
    }
    transfer(ref) {
      return this.transfers ? this.transfers(ref) : Promise.resolve(null);
    }
    whyNot(ref) {
      return this.transfers?.whyNot?.(ref);
    }
    async events(fromLedger) {
      if (this.scanned) return { events: this.scanned.events, gaps: [] };
      const scan = await scanEvents(this.rpc, [this.info.contract], fromLedger ?? null);
      return { events: scan.byContract.get(this.info.contract) ?? [], gaps: [] };
    }
    async txs() {
      return [];
    }
    /** The named token's wiring, read as chain/token.ts reads it (judged by the checks with the pins built into the page). */
    tokenWiring(token) {
      return readTokenWiring(this.rpc, token);
    }
  };
  var ascii2 = new TextDecoder();
  function keyName(k) {
    const one = (v) => v.t === "symbol" || v.t === "string" ? ascii2.decode(v.v) : v.t === "u32" ? String(v.v) : `<${v.t}>`;
    return k.t === "vec" ? (k.v ?? []).map(one).join(":") : one(k);
  }
  async function contractRead(rpc, contract) {
    const res = await rpc("getLedgerEntries", { keys: [contractInstanceKey(contract)] });
    const e = res.entries?.[0];
    if (!e) return { executable: { kind: "not-live" }, storage: /* @__PURE__ */ new Map(), roles: null };
    const executable = executableOf(fromBase64(e.xdr), decodeStrKey(contract).payload);
    const storage = /* @__PURE__ */ new Map();
    if (executable.kind !== "wasm") return { executable, storage, roles: null };
    const d2 = decodeContractData(e.xdr);
    if (d2.val.t === "instance") for (const kv of d2.val.storage ?? []) storage.set(keyName(kv.key), kv.val);
    return { executable, storage, roles: await rolesOf(rpc, contract) };
  }
  async function rolesOf(rpc, contract) {
    const key = { t: "vec", v: [sym("ExistingRoles")] };
    const res = await rpc("getLedgerEntries", { keys: [contractDataKey(contract, key)] });
    const e = res.entries?.[0];
    if (!e) return null;
    try {
      const d2 = decodeContractData(e.xdr);
      const same = d2.contract === contract && d2.durability === 1 && keyName(d2.key) === "ExistingRoles" && d2.key.t === "vec";
      if (!same || d2.val.t !== "vec") return null;
      const roles = (d2.val.v ?? []).map((r) => r.t === "symbol" ? ascii2.decode(r.v) : null);
      return roles.every((r) => r !== null) ? roles : null;
    } catch {
      return null;
    }
  }
  async function readTokenWiring(rpc, token) {
    const t = await contractRead(rpc, token);
    const addressOf = (v2) => v2?.t === "address" ? v2.v : null;
    const auditor = addressOf(t.storage.get("Auditor"));
    const verifier = addressOf(t.storage.get("Verifier"));
    const v = verifier ? await contractRead(rpc, verifier) : null;
    const verificationKeys = {};
    for (const [k, val] of v?.storage ?? []) {
      const m = /^VerificationKey:(\d+)$/.exec(k);
      if (m && val.t === "bytes") verificationKeys[m[1]] = toHex2(sha256(val.v));
    }
    return {
      token: t.executable,
      auditor,
      verifier,
      verifierExecutable: v ? v.executable : null,
      verifierHasAdmin: v ? v.storage.has("Admin") : false,
      verifierRoles: v ? v.roles : null,
      verificationKeys
    };
  }
  var numOr = (v) => typeof v === "number" ? v : typeof v === "bigint" ? Number(v) : null;
  var strOr = (v) => typeof v === "string" ? v : null;
  var hexOr = (v) => v instanceof Uint8Array ? toHex2(v) : null;
  var numsOr = (v) => Array.isArray(v) ? v.map((x) => numOr(x)).filter((x) => x !== null) : [];
  var enumOr = (v) => Array.isArray(v) && typeof v[0] === "string" ? v[0] : typeof v === "string" ? v : null;
  var objOr = (v) => v !== null && typeof v === "object" && !(v instanceof Uint8Array) ? v : {};
  async function tryRead(chain, fn, args = []) {
    try {
      return await chain.read(fn, args);
    } catch (err) {
      if (err instanceof ContractFailure || err instanceof HostFailure) return void 0;
      throw err;
    }
  }
  async function readOlder(rpc, contract) {
    const chain = new SimChain(rpc, contract);
    const cfg = objOr(await tryRead(chain, "config"));
    const profile = objOr(cfg.profile);
    const guardians2 = await tryRead(chain, "guardians") ?? [];
    const gk = objOr(await tryRead(chain, "group_key"));
    const registry = strOr(cfg.registry);
    const auditorId = numOr(cfg.auditor_id);
    let registryKey = null;
    if (registry && auditorId !== null) registryKey = hexOr(await tryRead(new SimChain(rpc, registry), "get_key", [u32(auditorId)]));
    const count = numOr(await tryRead(chain, "warrant_count")) ?? 0;
    const warrants = [];
    for (let id = 1; id <= count; id += 1) {
      const w = objOr(await tryRead(chain, "warrant", [u32(id)]));
      const st = objOr(await tryRead(chain, "status", [u32(id)]));
      const vs = await tryRead(chain, "violations", [u32(id)]) ?? [];
      warrants.push({
        id,
        authority: strOr(w.authority),
        scopeHash: hexOr(w.scope_hash),
        legalBasisHash: hexOr(w.legal_basis_hash),
        openedAt: numOr(w.opened_at),
        expiresAt: numOr(w.expires_at),
        noticeAt: numOr(w.notice_at),
        originalNoticeAt: numOr(w.original_notice_at),
        approvals: numsOr(w.approvals),
        rejections: numsOr(w.rejections),
        decision: enumOr(w.decision),
        delivered: numsOr(w.delivered),
        published: numsOr(w.published),
        revealedAt: numOr(w.revealed_at),
        lateFlaggedAt: numOr(w.late_flagged_at),
        state: enumOr(st.state),
        violations: vs.map((x) => {
          const o = objOr(x);
          const ev = objOr(o.event);
          return {
            guardian: numOr(o.guardian) ?? 0,
            kind: enumOr(o.kind) ?? "OutOfScope",
            event: { txHash: hexOr(ev.tx_hash) ?? "", eventIndex: numOr(ev.event_index) ?? 0 },
            slot: numOr(o.slot) ?? 0,
            recordedAt: numOr(o.recorded_at) ?? 0
          };
        })
      });
    }
    return {
      registry,
      auditorId,
      profileName: strOr(profile.name),
      publicTrail: typeof profile.public_trail === "boolean" ? profile.public_trail : null,
      grace: numOr(profile.grace),
      guardians: guardians2.map((g, i) => {
        const o = objOr(g);
        return { index: i + 1, address: strOr(o.address) ?? "", suspended: o.suspended === true, suspendedIn: numOr(o.suspended_in) };
      }),
      groupKey: hexOr(gk.key),
      registryKey,
      warrants
    };
  }
  async function readInstance(rpc, contract, o = {}) {
    const head = await latestLedger(rpc);
    const readAt = { ledger: head.sequence, ledgerTime: head.closeTime, iso: new Date(head.closeTime * 1e3).toISOString() };
    const scan = o.scan ?? await scanEvents(rpc, [contract], o.deployedLedger ?? null);
    const events = scan.byContract.get(contract) ?? [];
    const eventsFrom = scan.from;
    const gaps = [];
    if (o.deployedLedger !== void 0 && scan.from > o.deployedLedger) gaps.push(`events before ledger ${scan.from} are outside the RPC window (about 7 days)`);
    const entry = await instanceEntry(rpc, contract);
    if (!entry) {
      return { contract, readAt, format: "unreadable", wasmSha256: null, liveUntilLedger: null, mode: null, events, eventsFrom, gaps: [...gaps, "the instance entry is not live on the ledger (archived or expired): its state cannot be read now"] };
    }
    if (entry.executable.kind !== "wasm") gaps.push(`the instance's executable ${NOT_PLAIN_WASM}: it is ${notPlainWasm(entry.executable)}`);
    const base = { contract, readAt, wasmSha256: entry.wasm, liveUntilLedger: entry.liveUntil, eventsFrom };
    try {
      const config = await new SimChain(rpc, contract).config();
      const info2 = {
        contract,
        // What the instance file names: collect() reads the contract's config() and fails a file that names another registry or id.
        registry: o.registry ?? "",
        auditorId: o.auditorId ?? -1,
        token: o.token ?? "",
        ...o.deployedLedger !== void 0 ? { deployedLedger: o.deployedLedger } : {},
        ...o.guardians ? { guardians: o.guardians } : {},
        ...o.previousGuardians ? { previousGuardians: o.previousGuardians } : {},
        ...o.labels ? { labels: o.labels } : {},
        ...o.documents ? { documents: o.documents } : {},
        ...o.sealedDocuments ? { sealedDocuments: o.sealedDocuments } : {},
        ...o.publishedDocuments ? { publishedDocuments: o.publishedDocuments } : {}
      };
      const reader = new FetchReader(rpc, info2, { events }, o.transfers ?? null);
      const snapshot = await collect(reader, info2, { readTxs: false });
      snapshot.gaps.push(...gaps);
      let boundTo;
      if (config.mode === "Bound") {
        try {
          const v = await simulateRead(rpc, config.registry, "get_auditor", [u32(config.auditorId)]);
          boundTo = typeof v === "string" ? v : null;
        } catch (err) {
          if (!(err instanceof ContractFailure || err instanceof HostFailure)) throw err;
          boundTo = null;
        }
      }
      return { ...base, readAt: { ledger: snapshot.ledger, ledgerTime: snapshot.ledgerTime, iso: snapshot.takenAt }, format: "current", mode: config.mode, ...boundTo !== void 0 ? { boundTo } : {}, snapshot, gaps: [] };
    } catch (err) {
      if (err instanceof RpcError) throw err;
      gaps.push(`the reads of this build have older shapes than the verifier's (${err instanceof Error ? err.message : String(err)}): the page shows its trail and the fields it can pick`);
    }
    const older = await readOlder(rpc, contract);
    const mode = events.some((e) => e.name.startsWith("pop_")) ? "Bound" : "V080";
    return { ...base, format: "older", mode, older, events, gaps };
  }
  async function readInstances(rpc, items, fromLedger, concurrency = 2) {
    const scan = await scanEvents(rpc, items.map((i) => i.contract), fromLedger);
    const records = await pool(
      items.map((i) => () => readInstance(rpc, i.contract, { ...i.options, scan })),
      concurrency
    );
    return { records, scan };
  }

  // deployments/confidential-token.json
  var confidential_token_default = {
    what: "The confidential token a Warrant instance names must run OpenZeppelin's code and be wired to one of these verifiers (packages/chain/src/token.ts, the guardian's review and npm run verify). A verifier is read only as it is today, so its address is pinned here with its whole history: who deployed it and with what arguments, the five verification keys it registered (the SDK bundle's, vendor/confidential-sdk/circuits/vks), and the renunciation of the manager role and of the admin, after which the pinned verifier code lets no one change a key. Add a verifier only with the same record, read from the network while its deployment is in the RPC's window (about seven days); packages/chain/test/token.test.ts checks every record.",
    read: {
      at: "2026-12-20T03:05:00Z",
      rpc: "https://soroban-testnet.stellar.org",
      ledgers: [
        6221390,
        6342299
      ],
      how: "getEvents of each address over the RPC's whole window (from 50 ledgers after its oldest), getTransaction of the deployment and of each key registration (the key bytes are the call's second argument)"
    },
    code: {
      what: "Copies, for the transparency page (which reads no file): the SHA-256 of the token's and of the verifier's code (wasm/SHA256SUMS) and of the five verification keys of the SDK bundle (vendor/confidential-sdk/circuits/vks). site/test checks that they equal those files.",
      tokenWasm: "c8464491d0a9e1d3f0b26ec2d1a7d1fa8aae4601cacad8b732c935711a136cd3",
      verifierWasm: "f6ca9bcf48d84f421bb487f0b521e3b091c608a1077662423ec951eff239f628",
      verificationKeys: {
        "0": "f994f89b761fac6905926971ab43a60928e39449dbabe934c32d3e13540c3f51",
        "1": "9af904154ad8a92861cb2064e499d777ef571a3144636f549263fe8f5a28af74",
        "2": "cd77164631a37072d9ef85413b63f12dbaf7720a7c9069afc07277b02932b963",
        "3": "c979e925ba265e207dd0de919dc29577e270bf7f75340a487e0d1b6396394ddc",
        "4": "8e5fc7db817e6ba1a536f9b1f98bc75e64ce14e35f636d7f05ca22ed7a8fd656"
      }
    },
    verifiers: [
      {
        network: "testnet",
        address: "CAEYQ5TWWCWHX74KDVMBLUVQY3ZHT7SYXKYVGXWKUQ6VI2FDDAS5HZXS",
        use: "the shared testnet verifier: the gate stack (gate/logs/1-deploy-stack.log, gate/deployments/testnet.json) and every token of the guides, the demo and the reference instance",
        deployedBy: "GC7NPP34FI2URIZEIIBSIAC4C3FTKDE32VFWM2ZBJTQLSYNUEBDGR7Q5",
        deploy: {
          tx: "49cdefe86d421568e41ea503f672132f231f791c38aabf8526f427875db6ec92",
          ledger: 6266433,
          wasm: "f6ca9bcf48d84f421bb487f0b521e3b091c608a1077662423ec951eff239f628",
          args: {
            admin: "GC7NPP34FI2URIZEIIBSIAC4C3FTKDE32VFWM2ZBJTQLSYNUEBDGR7Q5",
            manager: "GC7NPP34FI2URIZEIIBSIAC4C3FTKDE32VFWM2ZBJTQLSYNUEBDGR7Q5"
          }
        },
        keys: [
          {
            circuit: 0,
            name: "register",
            tx: "0c55fde311529d9872af56c9db1c45f9a6134d745ae6b37346d175813b20fb55",
            ledger: 6266434,
            sha256: "f994f89b761fac6905926971ab43a60928e39449dbabe934c32d3e13540c3f51"
          },
          {
            circuit: 1,
            name: "withdraw",
            tx: "d33a1f9bf746cc5c2a379d7753790d6282e90f112ca030887619e3e707b47730",
            ledger: 6266435,
            sha256: "9af904154ad8a92861cb2064e499d777ef571a3144636f549263fe8f5a28af74"
          },
          {
            circuit: 2,
            name: "transfer",
            tx: "c68e391d0994a5d369978ba4adb256fed86a43bf702e6c4e5259b7b499adf777",
            ledger: 6266436,
            sha256: "cd77164631a37072d9ef85413b63f12dbaf7720a7c9069afc07277b02932b963"
          },
          {
            circuit: 3,
            name: "spender_transfer",
            tx: "5ede307ee8fc060e7cbf45f3fcdf21e9bbe6b5e329b66cfbdd295942556b918d",
            ledger: 6266437,
            sha256: "c979e925ba265e207dd0de919dc29577e270bf7f75340a487e0d1b6396394ddc"
          },
          {
            circuit: 4,
            name: "set_spender",
            tx: "7e424be5a7639384be48e52009cb448ba2b3bcff12ebbb4ce3b3928571b4df46",
            ledger: 6266438,
            sha256: "8e5fc7db817e6ba1a536f9b1f98bc75e64ce14e35f636d7f05ca22ed7a8fd656"
          }
        ],
        renounced: {
          manager: {
            tx: "af3f940e68e7f0bff94d2c72920670f9ebc282b178ef01c9f5c414f45e7bdadf",
            ledger: 6266439
          },
          admin: {
            tx: "c996dcdacc2475782af6b7aa142d4b1da4d8c54af3e770bf9efbf07835d0ba25",
            ledger: 6266440
          }
        },
        events: [
          {
            ledger: 6266433,
            tx: "49cdefe86d421568e41ea503f672132f231f791c38aabf8526f427875db6ec92",
            name: "role_granted",
            topics: [
              "manager",
              "GC7NPP34FI2URIZEIIBSIAC4C3FTKDE32VFWM2ZBJTQLSYNUEBDGR7Q5"
            ]
          },
          {
            ledger: 6266434,
            tx: "0c55fde311529d9872af56c9db1c45f9a6134d745ae6b37346d175813b20fb55",
            name: "verification_key_registered",
            topics: [
              "0"
            ]
          },
          {
            ledger: 6266435,
            tx: "d33a1f9bf746cc5c2a379d7753790d6282e90f112ca030887619e3e707b47730",
            name: "verification_key_registered",
            topics: [
              "1"
            ]
          },
          {
            ledger: 6266436,
            tx: "c68e391d0994a5d369978ba4adb256fed86a43bf702e6c4e5259b7b499adf777",
            name: "verification_key_registered",
            topics: [
              "2"
            ]
          },
          {
            ledger: 6266437,
            tx: "5ede307ee8fc060e7cbf45f3fcdf21e9bbe6b5e329b66cfbdd295942556b918d",
            name: "verification_key_registered",
            topics: [
              "3"
            ]
          },
          {
            ledger: 6266438,
            tx: "7e424be5a7639384be48e52009cb448ba2b3bcff12ebbb4ce3b3928571b4df46",
            name: "verification_key_registered",
            topics: [
              "4"
            ]
          },
          {
            ledger: 6266439,
            tx: "af3f940e68e7f0bff94d2c72920670f9ebc282b178ef01c9f5c414f45e7bdadf",
            name: "role_revoked",
            topics: [
              "manager",
              "GC7NPP34FI2URIZEIIBSIAC4C3FTKDE32VFWM2ZBJTQLSYNUEBDGR7Q5"
            ]
          },
          {
            ledger: 6266440,
            tx: "c996dcdacc2475782af6b7aa142d4b1da4d8c54af3e770bf9efbf07835d0ba25",
            name: "admin_renounced",
            topics: [
              "GC7NPP34FI2URIZEIIBSIAC4C3FTKDE32VFWM2ZBJTQLSYNUEBDGR7Q5"
            ]
          }
        ]
      },
      {
        network: "testnet",
        address: "CARPYMPYEJSOVQHLQZKXEEUFDOXTGXPF2IGNR4Q626FPXKEFDUAFONJR",
        use: "the verifier of the pop run's own stack (contracts/warrant/evidence/testnet-pop.log, token CAUGUB5UEGBJD3AZTLT6F6VEN5E6FQC2LVRR7BDQKJO2YM4ZV4RIFHPG)",
        deployedBy: "GAOLQ5PHBWMVQALLP4BFF56O35UCCKL5IKXENT6LODMC2DPPV4GKCBPR",
        deploy: {
          tx: "eb65ba57342752285ce2599cdbb4cffc7118c178bb3bc2d4e9843b60192a82ac",
          ledger: 6276327,
          wasm: "f6ca9bcf48d84f421bb487f0b521e3b091c608a1077662423ec951eff239f628",
          args: {
            admin: "GAOLQ5PHBWMVQALLP4BFF56O35UCCKL5IKXENT6LODMC2DPPV4GKCBPR",
            manager: "GAOLQ5PHBWMVQALLP4BFF56O35UCCKL5IKXENT6LODMC2DPPV4GKCBPR"
          }
        },
        keys: [
          {
            circuit: 0,
            name: "register",
            tx: "230cb76e581c012e08d3d1cd3beb163552bc63fea74197a31d1d0ca0b6c90bd0",
            ledger: 6276328,
            sha256: "f994f89b761fac6905926971ab43a60928e39449dbabe934c32d3e13540c3f51"
          },
          {
            circuit: 1,
            name: "withdraw",
            tx: "ca483aa58262df03e7670bd7bf1cdd2dc08e020a475bb87c00d8909c870fc2cb",
            ledger: 6276329,
            sha256: "9af904154ad8a92861cb2064e499d777ef571a3144636f549263fe8f5a28af74"
          },
          {
            circuit: 2,
            name: "transfer",
            tx: "b271e7ce6c44e20d7195815fef30b965f81c5d58a0d45259e3ebd2508af426df",
            ledger: 6276330,
            sha256: "cd77164631a37072d9ef85413b63f12dbaf7720a7c9069afc07277b02932b963"
          },
          {
            circuit: 3,
            name: "spender_transfer",
            tx: "ba82d75d2cd58e8bf2652a1b3fe53b2889d42e6a2063e13ebff24f29e8bf0766",
            ledger: 6276331,
            sha256: "c979e925ba265e207dd0de919dc29577e270bf7f75340a487e0d1b6396394ddc"
          },
          {
            circuit: 4,
            name: "set_spender",
            tx: "5cbd9645787c39fccf5dbbe4ce45a3c3f07f595752228709ca08b46c1cf169cb",
            ledger: 6276332,
            sha256: "8e5fc7db817e6ba1a536f9b1f98bc75e64ce14e35f636d7f05ca22ed7a8fd656"
          }
        ],
        renounced: {
          manager: {
            tx: "e315fac71566af7ee6e6ec01a7bed0bb6366fd3ad8a2c9ce7804d6cccf8dbb21",
            ledger: 6276333
          },
          admin: {
            tx: "c6ca505917d5ee204057ab6cf40d3e7a14bf5c1694944d38bb43578cac9185eb",
            ledger: 6276334
          }
        },
        events: [
          {
            ledger: 6276327,
            tx: "eb65ba57342752285ce2599cdbb4cffc7118c178bb3bc2d4e9843b60192a82ac",
            name: "role_granted",
            topics: [
              "manager",
              "GAOLQ5PHBWMVQALLP4BFF56O35UCCKL5IKXENT6LODMC2DPPV4GKCBPR"
            ]
          },
          {
            ledger: 6276328,
            tx: "230cb76e581c012e08d3d1cd3beb163552bc63fea74197a31d1d0ca0b6c90bd0",
            name: "verification_key_registered",
            topics: [
              "0"
            ]
          },
          {
            ledger: 6276329,
            tx: "ca483aa58262df03e7670bd7bf1cdd2dc08e020a475bb87c00d8909c870fc2cb",
            name: "verification_key_registered",
            topics: [
              "1"
            ]
          },
          {
            ledger: 6276330,
            tx: "b271e7ce6c44e20d7195815fef30b965f81c5d58a0d45259e3ebd2508af426df",
            name: "verification_key_registered",
            topics: [
              "2"
            ]
          },
          {
            ledger: 6276331,
            tx: "ba82d75d2cd58e8bf2652a1b3fe53b2889d42e6a2063e13ebff24f29e8bf0766",
            name: "verification_key_registered",
            topics: [
              "3"
            ]
          },
          {
            ledger: 6276332,
            tx: "5cbd9645787c39fccf5dbbe4ce45a3c3f07f595752228709ca08b46c1cf169cb",
            name: "verification_key_registered",
            topics: [
              "4"
            ]
          },
          {
            ledger: 6276333,
            tx: "e315fac71566af7ee6e6ec01a7bed0bb6366fd3ad8a2c9ce7804d6cccf8dbb21",
            name: "role_revoked",
            topics: [
              "manager",
              "GAOLQ5PHBWMVQALLP4BFF56O35UCCKL5IKXENT6LODMC2DPPV4GKCBPR"
            ]
          },
          {
            ledger: 6276334,
            tx: "c6ca505917d5ee204057ab6cf40d3e7a14bf5c1694944d38bb43578cac9185eb",
            name: "admin_renounced",
            topics: [
              "GAOLQ5PHBWMVQALLP4BFF56O35UCCKL5IKXENT6LODMC2DPPV4GKCBPR"
            ]
          }
        ]
      },
      {
        network: "testnet",
        address: "CDAAY7YX2W5FAYFEBLJ27BH5VSYH3OEYNCYYXP5G7FST4AKJE4PDCZ6R",
        use: "the verifier of the pop-rfc9591 run's own stack (contracts/warrant/evidence/testnet-pop-rfc9591.log, token CASQE3K3UGDO7Z3PERLGIFSECVGPZQYJQI6F7W57PC6QY4BFZKENOBGD)",
        deployedBy: "GA5QVPEK2622NKRSOSWQY5BJCBUNK64VOJ24ZQHRU2XIX62J6RURFE5G",
        deploy: {
          tx: "cb6dbf590fae9a7ceac3463200313ec66d3e99a987105bb811ee0c260bc18bf2",
          ledger: 6286360,
          wasm: "f6ca9bcf48d84f421bb487f0b521e3b091c608a1077662423ec951eff239f628",
          args: {
            admin: "GA5QVPEK2622NKRSOSWQY5BJCBUNK64VOJ24ZQHRU2XIX62J6RURFE5G",
            manager: "GA5QVPEK2622NKRSOSWQY5BJCBUNK64VOJ24ZQHRU2XIX62J6RURFE5G"
          }
        },
        keys: [
          {
            circuit: 0,
            name: "register",
            tx: "af32a6ce755026e3fe0390dcdc703bb41bfb00d08695c9b6fe8686d1918df3d3",
            ledger: 6286361,
            sha256: "f994f89b761fac6905926971ab43a60928e39449dbabe934c32d3e13540c3f51"
          },
          {
            circuit: 1,
            name: "withdraw",
            tx: "41b6e97a41363d8d3f3538aaad0489cfc076ac23bac1c7fa74df05c6f750827b",
            ledger: 6286362,
            sha256: "9af904154ad8a92861cb2064e499d777ef571a3144636f549263fe8f5a28af74"
          },
          {
            circuit: 2,
            name: "transfer",
            tx: "db3352834a8f11779d453f8cbb2b6a26bf1f03f36ef5191aee90a42ae4719577",
            ledger: 6286363,
            sha256: "cd77164631a37072d9ef85413b63f12dbaf7720a7c9069afc07277b02932b963"
          },
          {
            circuit: 3,
            name: "spender_transfer",
            tx: "d830fa2ded111b35c3c48f0458d4b3c4e839477cc54a6241966ea880949ccb67",
            ledger: 6286364,
            sha256: "c979e925ba265e207dd0de919dc29577e270bf7f75340a487e0d1b6396394ddc"
          },
          {
            circuit: 4,
            name: "set_spender",
            tx: "d6e94995c962f3653291f37ba84d31a3996902bd83da057f617e07f765feff1d",
            ledger: 6286365,
            sha256: "8e5fc7db817e6ba1a536f9b1f98bc75e64ce14e35f636d7f05ca22ed7a8fd656"
          }
        ],
        renounced: {
          manager: {
            tx: "b6e17eff30bde3f2ad8cac72fc1b5e0247e769d8c6c34e7d79479ea816b915ec",
            ledger: 6286366
          },
          admin: {
            tx: "1da1122cc36f610fc5afb103ec37f2056cebf013a9c280828e377b051c4a2277",
            ledger: 6286367
          }
        },
        events: [
          {
            ledger: 6286360,
            tx: "cb6dbf590fae9a7ceac3463200313ec66d3e99a987105bb811ee0c260bc18bf2",
            name: "role_granted",
            topics: [
              "manager",
              "GA5QVPEK2622NKRSOSWQY5BJCBUNK64VOJ24ZQHRU2XIX62J6RURFE5G"
            ]
          },
          {
            ledger: 6286361,
            tx: "af32a6ce755026e3fe0390dcdc703bb41bfb00d08695c9b6fe8686d1918df3d3",
            name: "verification_key_registered",
            topics: [
              "0"
            ]
          },
          {
            ledger: 6286362,
            tx: "41b6e97a41363d8d3f3538aaad0489cfc076ac23bac1c7fa74df05c6f750827b",
            name: "verification_key_registered",
            topics: [
              "1"
            ]
          },
          {
            ledger: 6286363,
            tx: "db3352834a8f11779d453f8cbb2b6a26bf1f03f36ef5191aee90a42ae4719577",
            name: "verification_key_registered",
            topics: [
              "2"
            ]
          },
          {
            ledger: 6286364,
            tx: "d830fa2ded111b35c3c48f0458d4b3c4e839477cc54a6241966ea880949ccb67",
            name: "verification_key_registered",
            topics: [
              "3"
            ]
          },
          {
            ledger: 6286365,
            tx: "d6e94995c962f3653291f37ba84d31a3996902bd83da057f617e07f765feff1d",
            name: "verification_key_registered",
            topics: [
              "4"
            ]
          },
          {
            ledger: 6286366,
            tx: "b6e17eff30bde3f2ad8cac72fc1b5e0247e769d8c6c34e7d79479ea816b915ec",
            name: "role_revoked",
            topics: [
              "manager",
              "GA5QVPEK2622NKRSOSWQY5BJCBUNK64VOJ24ZQHRU2XIX62J6RURFE5G"
            ]
          },
          {
            ledger: 6286367,
            tx: "1da1122cc36f610fc5afb103ec37f2056cebf013a9c280828e377b051c4a2277",
            name: "admin_renounced",
            topics: [
              "GA5QVPEK2622NKRSOSWQY5BJCBUNK64VOJ24ZQHRU2XIX62J6RURFE5G"
            ]
          }
        ]
      },
      {
        network: "testnet",
        address: "CBZZ65BU3LNMPJUDBGM3UUAZLALKXHXVGDMYBTEHKNKRPJIA43TKFEL4",
        use: "the verifier of the pop-phase3 run's own stack (contracts/warrant/evidence/testnet-pop-phase3.log, token CDEG5MAMCSJINOKACGLWFX3S2VKKMWIUIYSQI7ZPVVPSLOJ4KL7A4UTC)",
        deployedBy: "GASWCNAVBC42ZTQ6KIHD7KAPFG3MUI6VMSYAMTLZTMK5XUUSECZG7PLB",
        deploy: {
          tx: "36fe423378811d32214ce0e5235ce39b62ff9fbac421da262633908af484fbf8",
          ledger: 6274561,
          wasm: "f6ca9bcf48d84f421bb487f0b521e3b091c608a1077662423ec951eff239f628",
          args: {
            admin: "GASWCNAVBC42ZTQ6KIHD7KAPFG3MUI6VMSYAMTLZTMK5XUUSECZG7PLB",
            manager: "GASWCNAVBC42ZTQ6KIHD7KAPFG3MUI6VMSYAMTLZTMK5XUUSECZG7PLB"
          }
        },
        keys: [
          {
            circuit: 0,
            name: "register",
            tx: "15986f6a366f95ba1a7278966bb2832e5893e160296f1ca637b5b815d3d1be1a",
            ledger: 6274562,
            sha256: "f994f89b761fac6905926971ab43a60928e39449dbabe934c32d3e13540c3f51"
          },
          {
            circuit: 1,
            name: "withdraw",
            tx: "c2c1c2396ab3c2a6c2abed90021431d0a36c5600ff8c4a925420c0e15d5a2a4b",
            ledger: 6274563,
            sha256: "9af904154ad8a92861cb2064e499d777ef571a3144636f549263fe8f5a28af74"
          },
          {
            circuit: 2,
            name: "transfer",
            tx: "7050467e39846a482a414cb8e43166877442512105983221f434dbceedf80e8f",
            ledger: 6274564,
            sha256: "cd77164631a37072d9ef85413b63f12dbaf7720a7c9069afc07277b02932b963"
          },
          {
            circuit: 3,
            name: "spender_transfer",
            tx: "b39326117ee6b32a2d6b3961b4d70d5490887e890758e194b12598eeebfb7aba",
            ledger: 6274565,
            sha256: "c979e925ba265e207dd0de919dc29577e270bf7f75340a487e0d1b6396394ddc"
          },
          {
            circuit: 4,
            name: "set_spender",
            tx: "da7c340bd9a494172b30f87e9e2ac7e85407736caa5fee11cb4290d4fcd4b19a",
            ledger: 6274566,
            sha256: "8e5fc7db817e6ba1a536f9b1f98bc75e64ce14e35f636d7f05ca22ed7a8fd656"
          }
        ],
        renounced: {
          manager: {
            tx: "e4e6cf9f7ca2d7faa7703fa95c8b6b599ad93f60412837e96f308a24afe8a9a6",
            ledger: 6274567
          },
          admin: {
            tx: "c97eecc4c3e9b052ebf0c0e18b43317f2b7ff8d4f110583de0b3459d35e18820",
            ledger: 6274568
          }
        },
        events: [
          {
            ledger: 6274561,
            tx: "36fe423378811d32214ce0e5235ce39b62ff9fbac421da262633908af484fbf8",
            name: "role_granted",
            topics: [
              "manager",
              "GASWCNAVBC42ZTQ6KIHD7KAPFG3MUI6VMSYAMTLZTMK5XUUSECZG7PLB"
            ]
          },
          {
            ledger: 6274562,
            tx: "15986f6a366f95ba1a7278966bb2832e5893e160296f1ca637b5b815d3d1be1a",
            name: "verification_key_registered",
            topics: [
              "0"
            ]
          },
          {
            ledger: 6274563,
            tx: "c2c1c2396ab3c2a6c2abed90021431d0a36c5600ff8c4a925420c0e15d5a2a4b",
            name: "verification_key_registered",
            topics: [
              "1"
            ]
          },
          {
            ledger: 6274564,
            tx: "7050467e39846a482a414cb8e43166877442512105983221f434dbceedf80e8f",
            name: "verification_key_registered",
            topics: [
              "2"
            ]
          },
          {
            ledger: 6274565,
            tx: "b39326117ee6b32a2d6b3961b4d70d5490887e890758e194b12598eeebfb7aba",
            name: "verification_key_registered",
            topics: [
              "3"
            ]
          },
          {
            ledger: 6274566,
            tx: "da7c340bd9a494172b30f87e9e2ac7e85407736caa5fee11cb4290d4fcd4b19a",
            name: "verification_key_registered",
            topics: [
              "4"
            ]
          },
          {
            ledger: 6274567,
            tx: "e4e6cf9f7ca2d7faa7703fa95c8b6b599ad93f60412837e96f308a24afe8a9a6",
            name: "role_revoked",
            topics: [
              "manager",
              "GASWCNAVBC42ZTQ6KIHD7KAPFG3MUI6VMSYAMTLZTMK5XUUSECZG7PLB"
            ]
          },
          {
            ledger: 6274568,
            tx: "c97eecc4c3e9b052ebf0c0e18b43317f2b7ff8d4f110583de0b3459d35e18820",
            name: "admin_renounced",
            topics: [
              "GASWCNAVBC42ZTQ6KIHD7KAPFG3MUI6VMSYAMTLZTMK5XUUSECZG7PLB"
            ]
          }
        ]
      }
    ]
  };

  // deployments/warrant-wasm.json
  var warrant_wasm_default = {
    what: "Every contract wasm we deployed, pinned to the commit it was built from. CI rebuilds each pin with `stellar contract build` from `git archive <commit>` and compares the SHA-256 (scripts/check-wasm-pins.mjs). Add a pin for every new deployment.",
    toolchain: "rustc 1.100.1, target wasm32v1-none; stellar-cli as recorded per pin",
    pins: [
      {
        name: "warrant-skeleton",
        role: "gate",
        commit: "60c8019df0211f54ce74ce5b90d9beaa403a5259",
        crate: "contracts/warrant",
        artifact: "target/wasm32v1-none/release/warrant.wasm",
        sha256: "d2444136fff4f37c5adcce48010320c2b49e75022ed69bafd9cd13c0cdd69d8b",
        bytes: 14958,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CDQSZRJLUIHVSVQPTXSKE6BVWEVHGKHPEB5B37NDQFN24EHPIUO4MDYY"],
        note: "Gate skeleton (npm run gate:warrant). Hash read back from testnet on 2026-12-15."
      },
      {
        name: "warrant-proof-bench",
        role: "bench",
        commit: "2658744c67e7ae69a64260d43f7b7e3c477cfa88",
        crate: "contracts/warrant",
        artifact: "target/wasm32v1-none/release/warrant.wasm",
        sha256: "00180c9a235e9fc74ed9d141bdcbf26243a8ac730d95dddb0f9331285cc7bdaa",
        bytes: 16944,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CA3GHMIO2ZXWSPHYXCSAW5KX27WZYAFWIAOIWCFDKG62ZFFLZH42UXUH"],
        note: "Stateless instance for proof-check costs (npm run gate:proof-costs); build log gate/logs/5b-warrant-build.log."
      },
      {
        name: "warrant-cycle-1",
        role: "instance",
        supersededBy: "warrant-phase4",
        lacks: "the fixes of the internal review (docs/INTERNAL_REVIEW.md): dkg_timeout, blame of a silent signer in pop_restart, votes of suspended guardians not counted, low-order X25519 keys refused, ShareRevealed; and every feature of the phases after it",
        commit: "153b7688cb8c535b45c186fabc93207ab1b09846",
        crate: "contracts/warrant",
        artifact: "target/wasm32v1-none/release/warrant.wasm",
        sha256: "eef33ea7ccdb876be45b8d78b7cbbb285faf74151ab37109a2f4036fce803039",
        bytes: 53097,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CA6DZGWFBRY36APSBB7SYZJY2M2ZKQEC26CGB2EFY4OH7LTG3PGSDPMQ"],
        note: "First full cycle (npm run gate:cycle); gate/logs/7-warrant-cycle.log."
      },
      {
        name: "warrant-cycle-2",
        role: "instance",
        supersededBy: "warrant-phase4",
        lacks: "the fixes of the internal review (docs/INTERNAL_REVIEW.md): dkg_timeout, blame of a silent signer in pop_restart, votes of suspended guardians not counted, low-order X25519 keys refused, ShareRevealed; and every feature of the phases after it",
        commit: "a20133f923e78f8f150aa1179671be76d52fac66",
        crate: "contracts/warrant",
        artifact: "target/wasm32v1-none/release/warrant.wasm",
        sha256: "7b53113901c88d7514cd7c92a3801deb8e81164e1bbe68bc0f277072d95eabc2",
        bytes: 53128,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CAN3VAOH5HXDZZVJRDNJLRWC3G6THOFPAULBQTFYJYUKEGF75KP36TLF", "CA5DGMUEXROFKU52SPAPXDVHXDPEBXM6EJW27MWNCZGIHNLB6P5WNFFN"],
        note: "Second full cycle (npm run gate:cycle); gate/deployments/testnet-cycle.json. The contract source is unchanged since this commit; the same wasm was deployed by npm run operator in the guardian command run (npm run test:e2e), gate/deployments/testnet-guardian-e2e.json."
      },
      {
        name: "warrant-phase2",
        role: "instance",
        supersededBy: "warrant-phase4",
        lacks: "the fixes of the internal review (docs/INTERNAL_REVIEW.md): dkg_timeout, blame of a silent signer in pop_restart, votes of suspended guardians not counted, low-order X25519 keys refused, ShareRevealed; and the phase 3 changes (threshold proof of possession, verifiable DKG blame, storage lifetimes per instance)",
        commit: "cec059a2d14708ebb6493cc3e95e179ef35912ca",
        crate: "contracts/warrant",
        artifact: "target/wasm32v1-none/release/warrant.wasm",
        sha256: "cde12b2eacc37868ae4a33d21f728cc993bb83625f572735e1415f41efe62623",
        bytes: 63077,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CCZYXO4H2QNSSOHCOZ3PMCNP7HUJ7QAJMSE5PNGSZSFZGNJVCAINVVJC"],
        note: "Extension requested by the authority, challenge_item with GLV, sunsets refused by new instances. Phase 2 test instance (auditor id 13): contracts/warrant/evidence/testnet-phase2.json. Its recorded demo (instance CDS7SK34B43VMABOLIOEKWRJ4CC5Z4ZVLBXTMJ5QPG3RW2KS6BN35ZSQ) is in fixtures/demo at commit 251e26f; since phase 3, npm run demo deploys warrant-phase3."
      },
      {
        name: "warrant-phase3",
        role: "instance",
        supersededBy: "warrant-phase4",
        lacks: "the fixes of the internal review (docs/INTERNAL_REVIEW.md): dkg_timeout, blame of a silent signer in pop_restart, votes of suspended guardians not counted, low-order X25519 keys refused, ShareRevealed",
        commit: "e48f51cd3ec0daacfe9cc52497405e88974c1f6a",
        crate: "contracts/warrant",
        artifact: "target/wasm32v1-none/release/warrant.wasm",
        sha256: "255e29956efe2322f34d4284af3f49276207ab3b9bdf4fc0e1d02d3fb7308438",
        bytes: 84933,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CDL4NEF3YPGJB3T6IIATMAWTJMKKNCTY6H6I4SFGFVTEG53XZ3FKLGXQ", "CAPHWCUSJBL4BNQVIHWWUEF2B4KIU3VVFQQSNZXDSKYGNA2RLAC2TXBW", "CAWNY2Q3EYZ4LGOGQVPYUIP4H4T5JSL556DSKX65BBGBESE445Z6GNFV"],
        popBinding: "v1",
        note: "Threshold proof of possession for the #983 registry (bound mode), verifiable DKG blame, storage lifetimes per instance, no sunset. The first contract is the npm run demo:pop instance (bound to the #983 registry CBU6XIRXLI444I5REDF7LCJBHAW32C3CIWB3XGGJVUU4CMDCZFYQHXYH), the second a V080 instance deployed only to measure the deploy cost (both in contracts/warrant/evidence/testnet-pop-phase3.json), the third a full npm run demo on this build (10 steps, 25 facts ok and the 2 expected warnings, evidence package ACCEPTED). Its npm run demo -- --full run (instance CDDFHVSCXTJGKJ5TV2CL3FJGGQEWSYRTGFTMBBF2VEK2RHUDOFWEKOJ5, 28 facts: 26 ok and the 2 expected warnings, ACCEPTED) is in fixtures/demo at commit 58b242e; since phase 4, npm run demo deploys warrant-phase4."
      },
      {
        name: "warrant-phase4",
        role: "instance",
        commit: "ed0f3bf43973ee8f8f0c4b3182c54bbb88d7887f",
        crate: "contracts/warrant",
        artifact: "target/wasm32v1-none/release/warrant.wasm",
        sha256: "a165917f1c39594b6aa1a4d1b2fbd260b37e1bc09d4dbb7babd01101fde5306e",
        bytes: 89194,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CAX2FGFYRCEFF7M3OW6QZA3UMWXVTHPDMHXKURM6SQXKXMZ2EOFXIBMT", "CC7GFYBO5X7FABCQX3SANOZJLTLEV23VCH7O3ZADV4QGXHI65XXXZJ63", "CBIVJ4Q4LIM7O74YQCPVZYXDY6JXA6IUPCHCT6U7KBUH3EP4LWN7TMBW"],
        popBinding: "v1",
        note: "The phase 3 build with the fixes of the internal review (docs/INTERNAL_REVIEW.md): dkg_timeout, blame of a silent signer in pop_restart, votes of suspended guardians not counted, low-order X25519 keys refused, ShareRevealed. Rebuilt from git archive of this commit with the same hash. The first contract is the npm run demo:pop instance (bound to the #983 registry CCJTDHO3VZ6MXF7L3DZCOCDX7GABC73BGSZBB3MARMPWJSNP6B7VSWSV), the second a V080 instance deployed only to measure the deploy cost (both in contracts/warrant/evidence/testnet-pop.json), the third the npm run demo -- --full run recorded in fixtures/demo (28 facts: 26 ok and the 2 expected warnings, ACCEPTED). Until warrant-rfc9591, npm run demo, npm run doctor and npm run operator -- deploy deployed this build from wasm/warrant/; npm run operator -- deploy --wasm wasm/warrant/warrant-a165917f.wasm still does.",
        supersededBy: "warrant-dec18",
        lacks: "the fixes of the reviews of Dec 17 and Dec 18 in the contract: a key that one guardian could compute alone from the shares revealed in answer to complaints is refused (dkg_failed, review of Dec 17); silence in the proof of possession keeps a signer out of the next session only, and a wrong partial stays on record in PopState.faulted (audit of Dec 18, C1); a guardian that has not voted joins an approved warrant until two guardians delivered, two deliveries serve a warrant, and warrant_late names the approvers that never delivered (C2); dkg_timeout disqualifies every silent guardian at once (C3); publish_delivery takes a bundle up to MAX_BUNDLE_ITEMS and checks it item by item (C5); and the redistribution of the shares with the same key, with an event for every redistribution vote (reshare_vote), and no RESHARE_COOLDOWN for a proposal that a pending warrant held"
      },
      {
        name: "warrant-rfc9591",
        role: "instance",
        commit: "9bf33ffe1c6a897959fa6ee918e4abb05924e71d",
        crate: "contracts/warrant",
        artifact: "target/wasm32v1-none/release/warrant.wasm",
        sha256: "088fd0054f916a82dfc1528abd29fbfae8daa8d65dc0b5fea411791745c4e208",
        bytes: 90320,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CANLSU7QNENSVI3XRHEHPQOCLBGB4FWZXYX2WMZ2XOTRQHDZ2QLXZMPQ", "CA272R7J33WYUKMEDFUHY4ZQK36XF7ZSM3X7CJIXFX7EZPNKR3KSJMOI", "CDHOTIGSIWEIR6DKYYEJYCCKBAKCMZK4Y3XTAYQUOXPEDUNKPDWPOPVF"],
        popBinding: "rfc9591",
        note: "The warrant-phase4 build with the binding factors of RFC 9591 (section 4.4) in the threshold proof of possession, full size instead of 128 bits, and lib.rs split into modules (dkg, pop, warrants, trail) with no other change of behavior. The first contract is the npm run demo:pop instance (contracts/warrant/evidence/testnet-pop-rfc9591.json), the second the three guardian processes of packages/guardian/test/e2e/pop.e2e.ts (testnet-pop-guardians-rfc9591.json), the third the commands of both guardian guides in Portuguese, from init to the published trail (testnet-guide-cycle-rfc9591.json). Until warrant-dec18, npm run demo, npm run doctor and npm run operator -- deploy deployed this build from wasm/warrant/.",
        supersededBy: "warrant-dec18",
        lacks: "the fixes of the reviews of Dec 17 and Dec 18 in the contract: a key that one guardian could compute alone from the shares revealed in answer to complaints is refused (dkg_failed, review of Dec 17); silence in the proof of possession keeps a signer out of the next session only, and a wrong partial stays on record in PopState.faulted (audit of Dec 18, C1); a guardian that has not voted joins an approved warrant until two guardians delivered, two deliveries serve a warrant, and warrant_late names the approvers that never delivered (C2); dkg_timeout disqualifies every silent guardian at once (C3); publish_delivery takes a bundle up to MAX_BUNDLE_ITEMS and checks it item by item (C5); and the redistribution of the shares with the same key, with an event for every redistribution vote (reshare_vote), and no RESHARE_COOLDOWN for a proposal that a pending warrant held"
      },
      {
        name: "warrant-reshare",
        role: "instance",
        supersededBy: "warrant-dec18",
        lacks: "the fixes of the reviews of Dec 17 and Dec 18 in the contract: a key that one guardian could compute alone from the shares revealed in answer to complaints is refused (dkg_failed, review of Dec 17); silence in the proof of possession keeps a signer out of the next session only, and a wrong partial stays on record in PopState.faulted (audit of Dec 18, C1); a guardian that has not voted joins an approved warrant until two guardians delivered, two deliveries serve a warrant, and warrant_late names the approvers that never delivered (C2); dkg_timeout disqualifies every silent guardian at once (C3); publish_delivery takes a bundle up to MAX_BUNDLE_ITEMS and checks it item by item (C5); and, in the redistribution, an event for every redistribution vote (reshare_vote), and no RESHARE_COOLDOWN for a proposal that a pending warrant held",
        commit: "ae406d7eb38a10093ed171889aafffe9d22a7959",
        crate: "contracts/warrant",
        artifact: "target/wasm32v1-none/release/warrant.wasm",
        sha256: "36a86125cd2ed18c6ccacd84df038fdeac3d9ebc290f606a1e725be09f7a477a",
        bytes: 114573,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CBDJIMI5VROWOYCUO4O3LXUXC53TD5ADGGWRULPT7D3FCAHZWI2UZVP7"],
        popBinding: "rfc9591",
        note: "The first build with the redistribution of the shares (branch f10-reshare): the local build that packages/guardian/test/e2e/reshare.ts deployed on Dec 18 for contracts/warrant/evidence/testnet-reshare.json, not pinned then (the evidence says so). Rebuilt on Dec 20 from git archive of this commit with rustc 1.100.1 and stellar-cli 30.0.1: the same hash, and the same as the wasm the contract runs on testnet (stellar contract fetch)."
      },
      {
        name: "warrant-dec18",
        role: "instance",
        supersededBy: "warrant-dec20",
        lacks: "the fixes of the verification of Dec 20 in the contract: a guardian that has not voted joins an approved warrant until it expires, also after two deliveries, so a junk delivery from the first voter does not keep the warrant from being served (verification of Dec 20, N1); a second redistribution approval that a pending warrant holds is marked on the proposal (Reshare.held, the reshare_held event), vote_reshare returns whether it counted, and only such a proposal spares its proposer RESHARE_COOLDOWN (N2); and vote_reshare names the cards it approves (cards_hash) and is refused for any other cards (CardsMismatch, 76)",
        commit: "fd93135e4311e846aecca17b6d95d5a77ef8c035",
        crate: "contracts/warrant",
        artifact: "target/wasm32v1-none/release/warrant.wasm",
        sha256: "01ec874a029f5d400e4187913d916d55e6c813a35456357c7445141bdd44abe4",
        bytes: 117890,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CDQMVWYQCDACMVXZO2RMDCGYVEZAJCLQA5L7ASRFA22AWN2KW2JNU7YW", "CBXHHPQKYB63DKMTTORBULL4TCRIYJPGMGG7UOK6RBN23UGNPR4R3HZH", "CCWK5AW5DHHPDXH2F34D5V4GA7IWIOJX2OPYSTAVTZBG6JTSBV4EVXTK", "CBCOLN72LMN356VRRTLCJ6GOTVJKFYEJWU4UXC7GURJT76TENNXRDGCW", "CBWYT4Q5KBRLVVYYIQKRBMKGXMIG4CTKAM6OQSG3GXPWMNLKOEKRKMV4", "CDXGF776ZPWNQEXSA2WJSO5DCGFZSAI6C7QVTDWT2NBVMHWWVKA6UOOH"],
        popBinding: "rfc9591",
        note: "The contract of warrant-rfc9591 with the redistribution of the shares with the same key and the fixes of the reviews of Dec 17 and Dec 18: a key that one guardian could compute alone from the shares revealed in answer to complaints is refused (dkg_failed, review of Dec 17); silence in the proof of possession keeps a signer out of the next session only, and a wrong partial stays on record in PopState.faulted (audit of Dec 18, C1); a guardian that has not voted joins an approved warrant until two guardians delivered, two deliveries serve a warrant, and warrant_late names the approvers that never delivered (C2); dkg_timeout disqualifies every silent guardian at once (C3); publish_delivery takes a bundle up to MAX_BUNDLE_ITEMS and checks it item by item (C5); and an event for every redistribution vote (reshare_vote), and no RESHARE_COOLDOWN for a proposal that a pending warrant held. Built twice from git archive of this commit, in two folders, with rustc 1.100.1 (wasm32v1-none) and stellar-cli 30.0.1: the same hash both times. The first contract is the three guardian processes of packages/guardian/test/e2e/pop.e2e.ts (contracts/warrant/evidence/testnet-pop-guardians-dec18.json); the second the live npm run demo -- --fresh --full (recorded in fixtures/demo until the warrant-dec20 demo replaced it; its run record is contracts/warrant/evidence/testnet-demo-live-dec18.json, from commit 053ebf2); the third the redistribution of packages/guardian/test/e2e/reshare.ts (contracts/warrant/evidence/testnet-reshare-dec18.json); the fourth the complaint of npm run dkg-failures -- complaint (contracts/warrant/evidence/testnet-dkg-complaint-dec18.json); the fifth and sixth instances T and R of npm run dkg-failures -- setup (contracts/warrant/evidence/testnet-dkg-deadlines-setup-dec18.json), whose finish runs once both one-day windows closed. npm run demo, npm run doctor and npm run operator -- deploy deploy this build from wasm/warrant/."
      },
      {
        name: "warrant-dec20",
        role: "instance",
        commit: "892ad3b98304b891a829207dd5eeec6608b63d3f",
        crate: "contracts/warrant",
        artifact: "target/wasm32v1-none/release/warrant.wasm",
        sha256: "a5717a3635d6e7a557902ba7db95d5293c50e7622ebeca2cb332845fc6d5a880",
        bytes: 119638,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CD6CRFCHYCZ7RZQJD5GC3PI454XG372UR3RYSSWCCTAFNTFCXM2JRRBK", "CBAB4GGTDGZOZB4IL6H2KJSLMTGANRE63BEZHMPY7SB76IRACVLRRHUU", "CCUFKFGS54WUQPI6SELBASTU75HXRBUU3IM7O3FVRNXV4JO55NQNZ25A", "CAEXZCEK3N6LSLR4NU3VPFDXWDEYD5MAL553S2CDB7HTSVLRQWSGHLMU", "CDSJNC4N2YXKYRY7CKSC5J472XKIXQ4B6SW4R2HJ3SK2U2GW6YMRJ55Q", "CBQHVVA62UN5WP4BGQVYJ3RCEMDJGF6E2WOXPBP7IEFCSMHCS6SHKVEE", "CAKE7VMJXFQOQJYHXGU4ICI7NWP6HHRTBYXSYO2XGW22BTQNZD6EZVK5", "CDNW2TJW7ML4FDCEJV5223DEJMJ5CM4J2G4T2JEU2VRFVUS2DA55PPF5", "CDDGXVDYNTC35KTL4EIX2WAN7YO4V3PT7YH74QZRWWNKE2RY6PYHYWVU", "CBGXXY7MPUQGP4NRSAMT2FUYLYK6DF6WW44ZJG7W2N553IKEWOGFLC2Z", "CC4RTSSTJIQ2LXXJAB3YBPUPIDFVG2TKT7GRRX3SHPPQR433HVNMRXKQ", "CAFQOGPQKTZZAIHSIFAVLP3PVNNZRDN3UUVXEIYNZN2PDPDDXNOQLRN4", "CBKEBEFBST7EUXEHB7LH2KEBD562YTZMGDB6NYI2EAGVFNX5LWNZ2NBQ", "CAN5N2NQ2PRRLRYGJHPOQ3RXD4P2FMJVHSRKZFS52NRCCHTXV7RURGKF", "CAZGCHWEPMA6OCZCUJSAEUNOMCYKCBVIUIBOWWRSFFVPTY3YWYDCKCEI", "CC4Z5TPJCELRBRNVXBUAVAFORL2EPVYGRFVQQKACGZBAHG2G4UJAFV3X", "CDZVGVVC4FDV5UMDJYEV6I6DZNV2DF7AKRERYXA7AW6Q25RRNLMNNBKU", "CDCL4I34BJ4AG3ZLMRTJS4LT2WW3IOIGSFKOWHEVKBF33GQMVFBBP2TP", "CAFPJRJYGR6D45QQ7LWYAJKHOA5NOY5OBACZ3GLJEDBH45A2DM6LLKIX"],
        popBinding: "rfc9591",
        note: "The contract of warrant-dec18 with the fixes of the verification of Dec 20: a guardian that has not voted joins an approved warrant until it expires, also after two deliveries, so a junk delivery from the first voter does not keep the warrant from being served (verification of Dec 20, N1); a second redistribution approval that a pending warrant holds is marked on the proposal (Reshare.held, the reshare_held event), vote_reshare returns whether it counted, and only such a proposal spares its proposer RESHARE_COOLDOWN (N2); and vote_reshare names the cards it approves (cards_hash) and is refused for any other cards (CardsMismatch, 76). Built twice from git archive of this commit, in two folders, with rustc 1.100.1 (wasm32v1-none) and stellar-cli 30.0.1: the same hash both times. npm run demo, npm run doctor and npm run operator -- deploy deploy this build from wasm/warrant/. The first six contracts are the runs of the morning of Dec 20, with the guardian client before round 3 of the verification of Dec 20: the three guardian processes of packages/guardian/test/e2e/pop.e2e.ts (contracts/warrant/evidence/testnet-pop-guardians-dec20-first.json), the live npm run demo -- --fresh --full (contracts/warrant/evidence/testnet-demo-live-dec20-first.json, its run record, which fixtures/demo held until the final run), the redistribution of packages/guardian/test/e2e/reshare.ts (contracts/warrant/evidence/testnet-reshare-dec20-first.json), the complaint of npm run dkg-failures -- complaint (contracts/warrant/evidence/testnet-dkg-complaint-dec20-first.json), and instances T and R of npm run dkg-failures -- setup (contracts/warrant/evidence/testnet-dkg-deadlines-setup-dec20-first.json). The next six are the same runs with the client of round 3 (14967a4), kept as records under -dec20-second: contracts/warrant/evidence/testnet-pop-guardians-dec20-second.json, contracts/warrant/evidence/testnet-demo-live-dec20-second.json (the run record, which fixtures/demo held until the last run), contracts/warrant/evidence/testnet-reshare-dec20-second.json, contracts/warrant/evidence/testnet-dkg-complaint-dec20-second.json and instances T and R of contracts/warrant/evidence/testnet-dkg-deadlines-setup-dec20-second.json. The last six are the same runs with the final client (e4424f7: round 3 with update-guardians keeping previousGuardians, approve and extend voting only what a screen showed, and a complaint signed in an authorization entry counted as signed): contracts/warrant/evidence/testnet-pop-guardians-dec20.json, fixtures/demo, contracts/warrant/evidence/testnet-reshare-dec20.json, contracts/warrant/evidence/testnet-dkg-complaint-dec20.json and instances T and R of contracts/warrant/evidence/testnet-dkg-deadlines-setup-dec20.json, whose finish ran on Dec 22, 2026 (contracts/warrant/evidence/testnet-dkg-deadlines-dec20.json). The last contract is the reference instance that reference/testnet.json names since Dec 22: three people made its key, each on their own computer (contracts/warrant/evidence/testnet-reference-ceremony-dec22.json)."
      },
      {
        name: "grumpkin-bench",
        commit: "0e548d1621d9a53b822361fd8ac75ce2c6670c38",
        crate: "contracts/grumpkin-bench",
        artifact: "target/wasm32v1-none/release/grumpkin_bench.wasm",
        sha256: "b9c4f0fd26f989527c2a30dd63073791d7e674682bb49aeade9c31c1f15c9b51",
        bytes: 6625,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CDNZA6TCYLWPUV72MAKCQNBUM6ZX3WW6SVZOJGGQCR5NPH65U4CXVHBW"],
        note: "Cost bench with OpenZeppelin v0.8.0 arithmetic (npm run gate:bench); build log gate/logs/5-grumpkin-bench-build.log."
      }
    ]
  };

  // site/src/recheck.ts
  var PAGE_PINS = warrant_wasm_default.pins.filter((p) => p.crate === "contracts/warrant").map((p) => ({ sha256: p.sha256, name: p.name, commit: p.commit, ...p.role ? { role: p.role } : {}, ...p.supersededBy ? { supersededBy: p.supersededBy } : {}, ...p.lacks ? { lacks: p.lacks } : {} }));
  var PAGE_TOKEN_PINS = {
    tokenWasm: [confidential_token_default.code.tokenWasm],
    verifierWasm: [confidential_token_default.code.verifierWasm],
    verificationKeys: { ...confidential_token_default.code.verificationKeys },
    verifiers: confidential_token_default.verifiers.filter((v) => v.network === "testnet").map((v) => v.address)
  };
  function recheck(s2, pinned) {
    const t0 = Date.now();
    const lines = [...setupChecks(s2, pinned && pinned.length > 0 ? pinned : PAGE_PINS, PAGE_TOKEN_PINS), ...s2.warrants.flatMap((w) => warrantChecks(s2, w.id, PAGE_TOKEN_PINS))];
    const count = (v) => lines.filter((l) => l.verdict === v).length;
    return { lines, ok: count("ok"), warn: count("warn"), fail: count("fail"), unchecked: count("unchecked"), info: count("info"), ms: Date.now() - t0 };
  }

  // site/src/runs.ts
  var REPO_URL = "https://github.com/otavioturatti/warrant";
  var doc2 = (path, anchor = "") => `${REPO_URL}/blob/main/${path}${anchor ? `#${anchor}` : ""}`;
  var ONE_COMPUTER = "Three guardian accounts on one computer";
  var RUNS = [
    {
      contract: "CAN5N2NQ2PRRLRYGJHPOQ3RXD4P2FMJVHSRKZFS52NRCCHTXV7RURGKF",
      token: "CAOPNE72G5FWYVXKYCDZSMLBNDOYOWNA5TOWIJQ2DBIB27LWUOSUH7M4",
      name: "Full demo, Dec 20",
      title: "The recorded npm run demo -- --full, on the current build warrant-dec20",
      summary: "One warrant for one real confidential transfer, with the text of each court order sealed to the guardians until its notice date. Guardians 1 and 2 approve and deliver; guardian 2 slips in a partial of another transfer on purpose. The notice date moves under a new order two guardians approve, nobody publishes in time and anyone records LATE while the scope is still sealed; at publication the contract records guardian 2's WrongPoint violation and suspends it, then checks one published proof on request.",
      date: "2026-12-20",
      guardians: `${ONE_COMPUTER}, three separate guardian processes`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 17", href: doc2("docs/EVIDENCE.md", "17-dec-20-the-current-build-warrant-dec20") },
        { label: "fixtures/demo", href: doc2("fixtures/demo/README.md") }
      ],
      labels: { GAY6IQVAWMD4YKFOL36YGMP75OIRBAXD2X676TG5GYFTMWT4L664CPS2: "Example Court (testnet fiction)" },
      transferLabels: {
        "07470316cf2d37303432795068f1bd716d9cf1d6b60247e6e4670dc02ed36beb#0": "transfer 1 (Alice to Bob, 25 XLM)",
        "4bc7474d35a3e4e6ecaab13afa776699c6106d46b3e411bf09460677dd563f3c#0": "transfer 2 (Alice to Bob, 17.5 XLM)",
        "38b647d70acbd7f5913af862d7e98d2468198b8860b4e79fef65d91a0b0dad92#0": "transfer 3 (Carol, institutional, to Bob, 9.9 XLM)"
      },
      sealedDocuments: {
        "ddae68b0a409cb8515671c837f2c28bdea19c1fd994c567afb8e58d2045a02e8": {
          "kind": "legal-basis",
          "authority": "GAY6IQVAWMD4YKFOL36YGMP75OIRBAXD2X676TG5GYFTMWT4L664CPS2",
          "boxes": {
            "0": "3a57737ee32484c8f1510b1b4380cbb508903f621c721464a2af0681faddd5211aae6bb83ddec5cc757a75e0ee3b8fae17390a3f0c1e760a0ab7911136b43d34dc16cbacd3360556e11668a58ecc9e769ea5c2a2cb352bb26c623aa643e1889312258af8eda9c071e51093ab3a6691569bd7487cff95fe839eb0b4a2db9d36eb256efbc9d9bc8e56c8367d8c4e6bcbcd103e4ac24e5506667aae18b7dd30ea95a1c2db4e1f81c65e4bf38dc34b8fd8aa579a346b5d8f2f570b86093afa4925ee9414f6a72cfd9c9b5cc8a83b93fd83b6c42ff940b1818faa3afacf8b1d6738281e4ce87e943de741e33ec08c709a3c7a349f9eaa9054d5d53fc42ba1c274a02e9956d96f084e81c649ba448e0520abc180c6131e3f0dab819f2e437ee30ccad0a30ee863e5fd35c87f5c3482ff5f86ffdd4788bd44431c500d578650",
            "1": "c25071a262929c31729dfe79924a63d6834c57e23ee5e4e8d6bdacd9bacb7728c48b1e669cb2e260f485d6300c58c641c1f11a82bc96f0cdef5766c4b9412032b180f68cba5371c0cb40ee1663c0418d4c6f3df9fd4ae5b33e5d8ecb544fe2b3af17869881c411c63607c0b91a2a38e75a293b168b65a56b2553f5ab6e3fc3a31f3f18c1d90434e14a08c32fe39a67859d5861e3e2f0af3517acf9f9707fc5f66eb96198652d767db3a2149a8bfcf9972cfe322fd6dbf3f29257e6b7270c4d54a4aefb809596c64ae5462d24993e45bba0cf0cf66c9e7cf487e3617c0a48067039f4a7b4fd8d3e1ef5812a0c7bb86949462fdadc2f64da5922ca1b7b35dde19e2b34bbfb601b4a3b64671cb8d4217d64d566886c40e98cdbc0d8876631d13c941a52dfe8218c8b5efc30af965c7cd1846d381594a5d676cad3ef2690",
            "2": "04c82f92127e8f0869a8efa8f8dde68c9b6b45f6a287b34100ac9dcbf8089a2a42abab32b19f0303a98d1d7613dba54155bd9aab9f4610cb188bd7685bfba2be05fd92c58dcfe77f221b91ebdacbe265e63a64e7ede6edde56968cb96aebd1eb5db5cdba862659566d9d9fac377742576c26d8c4e0cfb0d750550156c1e33a803489d64796c543c5d56b7d8ec4c04d2d040f41386aec24c8143ce30e07d1dde95906bda8567b97b0edecf8cd1ccd03b7d2160b3b73e3f04f6cca5454ea075a2af593016eaaab1cc2aeee634139f993f91e7a33e11717b9ff6f29b601ab98470d16b95d8dab1246e015bdc3c0f9675cb9a5fc0327b6d720964e24fe675ef0c5e684261cd2145c3276ea231a40d662ace609c3df7392ae794aadaf0a475e8d2924b1cf415753741ace17250aff672337a9facb90ffa421229655d227aa",
            "3": "e3095f420375844c69e2c6dfa307800b56a0cb2175d90b246bade2c366005d72ede8c083e1485ec97b2ea487abb40459b63c6762a170ccafc32cf6864b8405bf8e74ab2b0b239a2ef3437e5e66badddddab766ffef97e5b69bfad433dca3cdee7f2a889c5faaf3c18bcbd29f3800c523161fc09bbda3cc9905b475569a5362b34879e41382fcc37c38a1f7507266c0a22ceb274d26c298629f1300b06dbd4774ed6c1de84a2b26e6217970048c97431e8e773e3e662833e6c07351941ba22d73b383d41a9d42bdff3112f1f82759207a7e3878623b021ecb41b6d2b5ec11a5b5c7e78966cb50be8f0e9a258b42c187dfa774da25ec968641fcdfd745092a6b1a523c0a2e11973ab969ee73070be7e69469525a7d3a9f5401ddeff5774e8bb1dcb7c6660cc02f5c517a39471614160284e75e929e016588be25f144d2"
          }
        },
        "1f8c86377a6c868d8a7b8cc9bb074eac36c47490c282901e50f729f9c3f619bd": {
          "kind": "extension-order",
          "authority": "GAY6IQVAWMD4YKFOL36YGMP75OIRBAXD2X676TG5GYFTMWT4L664CPS2",
          "boxes": {
            "0": "8594fb56a8575457e44ed2a0e9adccf1d838edfd8161e65a1032e2fdefe9ba2fcb721e4ff3735d6fb9457501b35b0972bbb2406e7ecf5394ab3b5b1e60b9c787913db799ba33c7ce534478087217689bdc3ff238f16a2b6fefaa5a259990cbd57b989c8cd8a113a1f2694747dfca530112627100a89a04ebe5e6dba697409c62dd4fe432cef7065a6b0b79d26bf385d3eea5186893becbd4faddd5a3d31ebd860e03116eb6575f833458da5a61724ca65b9e776c328238a6d827bfc569fdd890458b258bd38bbb0093780c6fefad44e87736e0e979cccf79179fccad30c40c47a9cba579a9bcf63341005f121ce453461762ba860df3372e7040bca3bd6166dee8f8118fbb172a9473417a0497081da00349eeb41505872fbafacc9164e90322a1683700ffb011a02bec0a7555202fa8be4f870f3a098dcf802f1f11",
            "1": "d18ec90490d1f18767354b64b189a8e374ca7c76df7ebae09ff980d47beeb005b8065feea40ec10779a92dd3b4b47bdf43596aa43133ea9ae92d019d856abf0093d2f99d2dde4044f5c4ca9508fbdb90f3228e3b107bc5fcbd3a763036fdccddfd5fb6d63034632af512e23b50a51aefb30f03abfb3aea6a19131e2458d18a9333e939560dcc4604bc99dbb2fac5bcd5de55a7af4fd9c6ea784ac39eb8144640bd8a71337e0443936c6434f51b47dbb59e34569e50409cecb39879c21742f7c68cba6446b6997e5c178c3ec5d0e51799d28a4eea8e9058caccb511617cf330be0fe3e47ec3d37b98c89fd26ede163efec105c33c357b34fc1d1e24e66d2a59613b2242691d75c4254243ee17f3541a8b39a3d070b7fb164f94efa951bd7a16d686c1b4eba494a262c7317a3d43ac78d0b762ac524b6205d30289a78a",
            "2": "ddfd673d19eb1982bf9ba57def6427921910fe00bb7c9fd457b6126e76574c4b37d7405945a1ff6508ac60a8ebe22999c2798792c53a43deb51a5078107a759b893355444d1ad5cfcc3f8aeb35159770ad7e2741f433b034dbc57de3312d74196184aa0659c6835a568b0ba4aee3d0ebf4ba17f403ac3bb385c034dd79213f8b3b7bdf958ff8f900f2df2e46477970da325205ecd70a3a601027c0979bffd0e7c93f62d015d5f2c8697f2270cf1ea6bbcbf6e40e281d6775b4b89d3e5d20b69a4cb904a6ebc7a674b1d57bfc63c2d0a1eb5ff72e9b9e3df5a7d5d216558027e567485113d3f65ff7836a439e18b91024c67a72723cde5d4353aacf22f6134e6ee3de2a7be8489ea2a8c5c56c83babf8f9b95e9df8fab2ba1a0f23db408fcc1b84da1a52b34f84794808af0ee5d57577882398ee44fca6831366aaf73",
            "3": "ea0a11a1b7a09d8424bd5a4bc03144a4f46b2c0be7bf8cd3ab64f2287957102b2dff15e8249128f39a47b0299c5e26b602f18f6ae1ef303e862786e8a5fe8247717e49dcadcb102d41955c4375938651024b8676409ae6901fcf4fb7a19a791f2f65ed69257b098d086b5e85697ebe6fce3a04bd2f25285a20184bf476c866fb74a2c605d875120fe360034244463f2747cc18b4c151790c8ff4b10637370a26fe57e6ead55468bd4e1aea91763dd42b6bcd40459c8c31bbfeb0fbe332009bc6c8eb94085ac32ae3df6b3b628567e015ad08f04d28bca5c6e21d03725efb9a864ef00d994cdea26a1264883b83e7c4c72eb5bfda6934fb03cbdbf5464d656d1ac9a1e9d2289c0ac8767f3efc5c59ac4143fbdb62f4235241325e8ebd6f9258cdbc6884b230cc9e73d3709d095ce97c76cc1f068bc7c095a8dc451689"
          }
        }
      },
      publishedDocuments: {
        "ddae68b0a409cb8515671c837f2c28bdea19c1fd994c567afb8e58d2045a02e8": {
          "text": "Example Court (testnet fiction), order 0001/2026: disclose the amount of transfer 1 between Alice and Bob. Demo only, not a real order.",
          "salt": "7328850ac911bed552fb6d1f9cc8297fac2f12c4779765829a711f2e84408686"
        },
        "1f8c86377a6c868d8a7b8cc9bb074eac36c47490c282901e50f729f9c3f619bd": {
          "text": "Example Court (testnet fiction), order 0002/2026: the investigation continues; the notice date of warrant 1 moves later. Demo only, not a real order.",
          "salt": "3836622cc87c1d95fa9b9a015326f7dc490fc13136afee70793c444991e99a71"
        }
      },
      recordedTxs: [
        { hash: "1c629217640192ef8da57b580f0a74492590f5e8e2536bede4deee56cd37ae01", what: "The issuer deploys the Warrant contract (no admin; three guardians, two needed)" },
        { hash: "d4382bba81bd31c9c5babd8e922db08879798268fb6188fc89a2b4616fbf54c7", what: "The issuer grants the contract the registry's manager role, its only signature" }
      ]
    },
    {
      contract: "CBIVJ4Q4LIM7O74YQCPVZYXDY6JXA6IUPCHCT6U7KBUH3EP4LWN7TMBW",
      token: "CBUXL5PPMPQFK43P3EDYLGNNFZZ62BCARPITCNEVTBT62WHZLUEBOI3M",
      name: "Full demo, Dec 16",
      title: "The npm run demo -- --full recorded on Dec 16, on the build warrant-phase4",
      summary: "One warrant for one real confidential transfer. Guardians 1 and 2 approve and deliver; guardian 2 slips in a partial of another transfer on purpose. The notice date moves under a new order two guardians approve, nobody publishes in time and anyone records LATE; at publication the contract records guardian 2's WrongPoint violation and suspends it, then checks one published proof on request.",
      date: "2026-12-16",
      guardians: `${ONE_COMPUTER}, three separate guardian processes`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 5", href: doc2("docs/EVIDENCE.md", "5-dec-16-the-recorded-npm-run-demo------full-on-warrant-phase4") },
        { label: "contracts/warrant/evidence/testnet-demo-live-dec16.json", href: doc2("contracts/warrant/evidence/testnet-demo-live-dec16.json") }
      ],
      labels: { GCLQL24F55WG2AUXJEAYY76EQ5DLZTK2OUTHK367DTJL43C66AUOPVBZ: "Example Court (testnet fiction)" },
      transferLabels: {
        "4d5e71ebb2819512c9d5db99eb5d90dff255334e7c356e0862b964fd5fc1b053#0": "transfer 1 (Alice to Bob, 25 XLM)",
        "ba4a02b1a94bfdbd40393e2adf0ee568f7f81774760a8d20b152c4e40a190174#0": "transfer 2 (Alice to Bob, 17.5 XLM)",
        "bb90b5742e6f978eb7eda44523e665fb37b0021eb27f26116a265721db599a7c#0": "transfer 3 (Carol, institutional, to Bob, 9.9 XLM)"
      },
      documents: {
        "23737ec6b67edbcd2235dc4f7ee955d4745a56dec87e5504e52545ff1d67d25f": "Example Court (testnet fiction), order 0001/2026: disclose the amount of transfer 1 between Alice and Bob. Demo only, not a real order."
      },
      recordedTxs: [
        { hash: "fe30b87cd29fdf90ff6d058118e04010778ae32cf741010515c6834b4a2b8b54", what: "The issuer deploys the Warrant contract (no admin; three guardians, two needed)" },
        { hash: "62ecb027a7175e8a57cbec55cea8656d6750151cc6c5e198bd90673c5e0d054c", what: "The issuer grants the contract the registry's manager role, its only signature" }
      ]
    },
    {
      contract: "CAX2FGFYRCEFF7M3OW6QZA3UMWXVTHPDMHXKURM6SQXKXMZ2EOFXIBMT",
      name: "Proof of possession",
      title: "npm run demo:pop on the registry of the #983 fix",
      summary: "The registry binds auditor id 0 to this contract. In the threshold proof of possession guardian 2 sends a wrong partial on purpose and is blamed; guardians 1 and 3 finish and the registry accepts the key. The registry's manager then fails to rotate the key on its own. One warrant follows, with a synthetic scope.",
      date: "2026-12-16",
      guardians: `${ONE_COMPUTER}, driven by one script`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 4", href: doc2("docs/EVIDENCE.md", "4-dec-16-warrant-phase4-with-the-983-registry-npm-run-demopop") },
        { label: "contracts/warrant/evidence/testnet-pop.json", href: doc2("contracts/warrant/evidence/testnet-pop.json") }
      ],
      recordedTxs: [
        { hash: "cdf4b2971027c5da0961de7c5ebd2c6da96f103df40b5502bc1559a9cb35f022", what: "The issuer deploys the Warrant contract in Bound mode" },
        { hash: "d1b3f9c726c888ef5fb112278a5b73060db815dc16d52a391894eb474eca5d0c", what: "The registry's manager binds auditor id 0 to the contract (bind_auditor)" },
        { hash: "f13099c0a51324b7d28ae2eca0493d876cc12ca1232e2ebf9147be6de4d57b73", what: "The registry's manager tries rotate_key on id 0 with a key of its own: fails on chain" }
      ]
    },
    {
      contract: "CDHOTIGSIWEIR6DKYYEJYCCKBAKCMZK4Y3XTAYQUOXPEDUNKPDWPOPVF",
      token: "CCTVBSRX6M7BVNA3WSKWOZPXT2X5LKLOJNMJZ7QDK7YILGHOSZ35Z52F",
      name: "Guardian guides",
      title: "The guardian guides in Portuguese on the build with the binding factors of RFC 9591",
      summary: "The build warrant-rfc9591, whose threshold proof of possession uses the binding factors of RFC 9591. Three guardian processes, each with its own state folder, run the commands of both guardian guides in Portuguese: the key ceremony and the proof of possession on the registry of the #983 fix, a real confidential transfer under the key, warrant 1 approved and delivered by guardians 1 and 2, warrant 2 rejected by guardians 2 and 3, and the trail of warrant 1 published at its notice date.",
      date: "2026-12-16",
      guardians: `${ONE_COMPUTER}, three separate guardian processes`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 8", href: doc2("docs/EVIDENCE.md", "8-dec-16-the-build-with-the-binding-factors-of-rfc-9591") },
        { label: "contracts/warrant/evidence/testnet-guide-cycle-rfc9591.json", href: doc2("contracts/warrant/evidence/testnet-guide-cycle-rfc9591.json") }
      ],
      labels: { GAYE5AJ7Q5CR2KC2PEW6HV2EONKU4ZYPTX77KGI5FJ7O4GZOABU4I6RL: "Example Court, testnet fiction" },
      transferLabels: { "d925ba72d0724792fa881b53014d199e7dc9baa34f5ebe66c5d5237a7911d147#0": "the guide cycle transfer (5.5 XLM)" },
      documents: {
        "44b8df805e7dbd5e52fca2e2fe7546ed559306d0d16420ba24ebde9966e85c9f": "Example Court, testnet fiction: order 2026-12-16/guide-1",
        "5e88d0a23cf3fff48e0e7a448ef9cb5ef145694b21a52e334b10ae60bb48b474": "Example Court, testnet fiction: order 2026-12-16/guide-2"
      },
      recordedTxs: [
        { hash: "2152a8c561cdf14a056c9ffad0c0f1d99c69dadaa0777483d0ea06a7a9ab6bb1", what: "npm run operator -- deploy --mode bound deploys the contract" },
        { hash: "177792f9bc931914567eb00b317cbb861bd4406bbe7e2989d6ab539b30fcce50", what: "The registry binds auditor id 0 to the contract (bind_auditor)" }
      ]
    },
    {
      contract: "CBTVBT2POW5IV336XCRMRYRUPDJI5MJKUZ6FO45AKUJ4YEJCOI65GOC2",
      token: "CAJLRWHX4RVEHITRZZ6KEUF7DEPQ2J4MDKH3DMOD4K5JTLWE5CNSBUAF",
      name: "Sealed orders",
      title: "The guardian guides with each court order sealed to the guardians until its notice date",
      summary: "The build warrant-rfc9591, with the text of each court order sealed to each guardian: on chain and in the instance file only a salted commitment and the sealed copies. The authority reads each text from a file. Three guardian processes run the commands of both guardian guides in Portuguese; a leaked copy of the text is refused, and an entry that does not open its commitment is set aside. Warrant 1 is approved, delivered and extended under a new sealed order; at the notice date its trail is published, and the authority publishes its texts with their salts, checked against the commitments. Warrant 2 is refused: its text stays sealed after its notice date. Warrant 3 is opened with a notice date 30 days away: its text stays sealed.",
      date: "2026-12-17",
      guardians: `${ONE_COMPUTER}, three separate guardian processes`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 11", href: doc2("docs/EVIDENCE.md", "11-dec-17-the-court-order-texts-sealed-to-each-guardian") },
        { label: "contracts/warrant/evidence/testnet-guide-cycle-tipoff.json", href: doc2("contracts/warrant/evidence/testnet-guide-cycle-tipoff.json") }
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
        { hash: "8559db2a67ba5167866c415f9f9914d037608580a97678e1babe73ef63f19f6b", what: "The registry binds auditor id 0 to the contract (bind_auditor)" }
      ]
    },
    {
      contract: "CAZGCHWEPMA6OCZCUJSAEUNOMCYKCBVIUIBOWWRSFFVPTY3YWYDCKCEI",
      token: "CCWVFUQLU3BX3ENLGOYTDLH5MU6D3TWVD45BSVHKARBHQ4ZF5FIHDEJ2",
      name: "Guardians replaced, Dec 20",
      title: "Guardians replaced, same key, on the current build warrant-dec20",
      summary: "Three guardian processes make the key with the commands of the guides and prove possession of it to the registry of the #983 fix; a confidential transfer of 6.6 XLM goes under the key. Guardian 1 proposes replacing guardian 3 by guardian 4, guardian 2 approves in Portuguese, its vote naming the new guardians' cards, guardians 1 and 2 deal their shares, and guardians 1, 2 and 4 confirm, each proving it holds its new share: generation 2 starts with the same key and the registry unchanged. A warrant on the transfer from before is approved and delivered by guardians 1 and 4 (indices 1 and 3 of generation 2), and the authority opens it; the run ends there and nobody publishes the trail, so the warrant shows LATE.",
      date: "2026-12-20",
      guardians: `${ONE_COMPUTER}, four separate guardian processes`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 17", href: doc2("docs/EVIDENCE.md", "17-dec-20-the-current-build-warrant-dec20") },
        { label: "contracts/warrant/evidence/testnet-reshare-dec20.json", href: doc2("contracts/warrant/evidence/testnet-reshare-dec20.json") }
      ],
      transferLabels: { "b0009a39565f43f91d25d08564f202bddcd61396a89838f9bad818eb0dda7d3d#0": "the transfer made before the replacement (6.6 XLM)" },
      recordedTxs: [
        { hash: "910998dee11237a91bbcf89d0e89273312a77803d399de340806c75268af1699", what: "The operator deploys the contract in Bound mode" },
        { hash: "c6977445b9e63a2eb873093764a8e4afd320712a94f543ed1ed16f85c946306e", what: "The registry binds auditor id 0 to the contract (bind_auditor)" }
      ]
    },
    {
      contract: "CBDJIMI5VROWOYCUO4O3LXUXC53TD5ADGGWRULPT7D3FCAHZWI2UZVP7",
      token: "CCGKGCFCJ5AXPOLOYILH37VIXPOLW33J42RKEGXPYTFFRBKIOFZT3NQI",
      name: "Guardians replaced, Dec 18",
      title: "Guardians replaced, same key, on the build pinned as warrant-reshare",
      summary: "Three guardian processes make the key with the commands of the guides and prove possession of it to the registry of the #983 fix; a confidential transfer of 6.6 XLM goes under the key. Guardian 1 proposes replacing guardian 3 by guardian 4, guardian 2 approves in Portuguese, guardians 1 and 2 deal their shares, and guardians 1, 2 and 4 confirm, each proving it holds its new share: generation 2 starts with the same key and the registry unchanged. A warrant on the transfer from before is approved and delivered by guardians 1 and 4 (indices 1 and 3 of generation 2), and the authority opens it; the run ends there and nobody publishes the trail, so the warrant shows LATE.",
      date: "2026-12-18",
      guardians: `${ONE_COMPUTER}, four separate guardian processes`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 14", href: doc2("docs/EVIDENCE.md", "14-dec-18-guardians-replaced-same-key") },
        { label: "contracts/warrant/evidence/testnet-reshare.json", href: doc2("contracts/warrant/evidence/testnet-reshare.json") }
      ],
      transferLabels: { "a6a8eaca9983a4babec72ff12bdef0193cfabac81a0e2e8d6c83ad4d46b647d5#0": "the transfer made before the replacement (6.6 XLM)" },
      recordedTxs: [
        { hash: "596727f3e47412334b51d139ab5c089e9f778d9d01c763a3ccc35f19fc82251a", what: "The operator deploys the contract in Bound mode" },
        { hash: "d6e2a51820d0f522520f0d6f172712c38891714fd4b640cf93f34316404c01d9", what: "The registry binds auditor id 0 to the contract (bind_auditor)" }
      ]
    },
    {
      contract: "CBFDC27WDCVCTC62QDWIEKT4CNKBZ7YF6VGW2LWWLS3GPYPQVWJXVACW",
      name: "Guardian processes",
      title: "The proof of possession inside the guardian command",
      summary: "Three guardian processes, each with its own state folder, run the key ceremony and the threshold proof of possession with the commands of the guardian guides; the key is in the registry 101 s after the start. No warrant.",
      date: "2026-12-16",
      guardians: `${ONE_COMPUTER}, three separate guardian processes`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 6", href: doc2("docs/EVIDENCE.md", "6-dec-16-the-proof-of-possession-inside-the-guardian-command") },
        { label: "contracts/warrant/evidence/testnet-pop-guardians.json", href: doc2("contracts/warrant/evidence/testnet-pop-guardians.json") }
      ],
      recordedTxs: [
        { hash: "73dab67e74aace2ca9c9aaf15354cc681b79fc56b5ce0a740d31ab235ccc37cf", what: "npm run operator -- deploy --mode bound deploys the contract" },
        { hash: "42d1e8e1e26b17500aa1c34459e9706f81cd7f7b948ac94c86b0abcc1f03129e", what: "The registry binds auditor id 0 to the contract (bind_auditor)" }
      ]
    },
    {
      contract: "CAUKTL2VEDPLQUAEFMOFKVTV54PRS2MGT2ZGYSODKMS53EVHFE5NUZ3I",
      name: "Silent guardian",
      title: "A guardian goes silent during the proof of possession",
      summary: "Guardian 2's process commits and is killed. An hour later pop_restart blames it (pop_silent) and guardians 1 and 3 finish. A short-lived instance: its records were set to live about a day on the ledger, so later reads of its state come from this archive. No warrant.",
      date: "2026-12-16",
      guardians: `${ONE_COMPUTER}, the proof of possession as separate guardian processes`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 7", href: doc2("docs/EVIDENCE.md", "7-dec-16-a-guardian-goes-silent-during-the-proof-of-possession") },
        { label: "contracts/warrant/evidence/testnet-pop-silent.json", href: doc2("contracts/warrant/evidence/testnet-pop-silent.json") }
      ],
      recordedTxs: [{ hash: "974f8a729b436da37c6c04a756c18ff67917e5fb878bb4df66f1a98690602b71", what: "The operator deploys the short-lived contract in Bound mode" }]
    },
    {
      contract: "CCZYXO4H2QNSSOHCOZ3PMCNP7HUJ7QAJMSE5PNGSZSFZGNJVCAINVVJC",
      name: "Phase 2 build",
      title: "The warrant-phase2 build: the paths the first runs had not reached",
      summary: "A complaint in the key ceremony, a key written later with finalize_key, a notice date moved by two guardians, an OutOfScope violation at publication, a BadProof violation found by challenge_item, a warrant rejected by two guardians and a LATE flag. The scoped transfers were synthetic.",
      date: "2026-12-16",
      guardians: `${ONE_COMPUTER}, the real guardian, authority and operator commands`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 3", href: doc2("docs/EVIDENCE.md", "3-dec-16-the-warrant-phase2-build") },
        { label: "contracts/warrant/evidence/testnet-phase2.json", href: doc2("contracts/warrant/evidence/testnet-phase2.json") }
      ],
      recordedTxs: [
        { hash: "08f3027483f099e4038f9dda607bb3ee05ce177069d541a95d6e121e7fb01df7", what: "The operator deploys the contract" },
        { hash: "8464ee82a9139a54c34e0b97cf9bbb72191ee15f8eab198a3a32eb8c1488fb22", what: "The registry admin grants the contract the manager role, after the key ceremony" }
      ]
    },
    {
      contract: "CA5DGMUEXROFKU52SPAPXDVHXDPEBXM6EJW27MWNCZGIHNLB6P5WNFFN",
      name: "Guardian command",
      title: "The guardian command, three processes",
      summary: "Each guardian is a separate process with its own state folder. Warrant 1 is approved, delivered and published at its notice date; warrant 2 is published only after anyone flagged it LATE; warrant 3 is rejected by two guardians; warrant 4 expires with one approval; for warrant 5 two guardians approve in the command's interactive mode, in Portuguese, and the trail is published.",
      date: "2026-12-15",
      guardians: `${ONE_COMPUTER}, three separate guardian processes`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 2", href: doc2("docs/EVIDENCE.md", "2-dec-15-the-guardian-command-three-processes") },
        { label: "gate/deployments/testnet-guardian-e2e.json", href: doc2("gate/deployments/testnet-guardian-e2e.json") }
      ],
      recordedTxs: [{ hash: "361d050fdbef53f78af0095913c58dfdbca9c636dcf4979a98a94c7c61faa24d", what: "npm run operator -- deploy, from three guardian cards" }]
    },
    {
      contract: "CAN3VAOH5HXDZZVJRDNJLRWC3G6THOFPAULBQTFYJYUKEGF75KP36TLF",
      name: "Gate cycle",
      title: "The gate run on the OpenZeppelin contracts",
      summary: "The first full cycle: a key ceremony with every proof of knowledge checked on chain, a warrant opened, delivered and published, a second warrant flagged LATE, and guardian 2's WrongPoint violation recorded at publication.",
      date: "2026-12-15",
      guardians: `${ONE_COMPUTER}, driven by one script`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 1", href: doc2("docs/EVIDENCE.md", "1-dec-15-the-gate-runs-on-the-openzeppelin-contracts") },
        { label: "gate/deployments/testnet-cycle.json", href: doc2("gate/deployments/testnet-cycle.json") }
      ],
      recordedTxs: []
    }
  ];
  var explorerTx2 = (hash2) => `https://stellar.expert/explorer/testnet/tx/${hash2}`;
  var explorerContract2 = (id) => `https://stellar.expert/explorer/testnet/contract/${id}`;
  var explorerAccount2 = (id) => `https://stellar.expert/explorer/testnet/account/${id}`;
  var docLink = doc2;

  // site/src/render.ts
  var tx = (hash2, label, context) => {
    if (!hash2) return null;
    const text = label ?? `tx ${hash2.slice(0, 8)}`;
    return h("a", { class: "tx", href: explorerTx2(hash2), rel: "noopener", target: "_blank", "aria-label": context ? `${text}, transaction: ${context}` : `${text}, transaction ${hash2.slice(0, 8)}` }, text);
  };
  var account = (address, label) => h("a", { class: "addr", href: explorerAccount2(address), rel: "noopener", target: "_blank", title: address }, label ? `${label} ` : "", h("span", { class: "mono" }, shortHash(address)));
  var contractLink = (id) => h("a", { class: "addr", href: explorerContract2(id), rel: "noopener", target: "_blank", title: id }, h("span", { class: "mono" }, id));
  var hash = (value, title) => value ? h("span", { class: "mono hash", title: `${title}: ${value}` }, shortHash(value)) : h("span", { class: "muted" }, "not read");
  var when = (t) => t === null ? h("span", { class: "muted" }, "not read") : h("time", { class: "mono", datetime: new Date(t * 1e3).toISOString() }, utc(t));
  var requester = (label, role) => label === null ? null : role === "reference" ? label : label.replace(/^(.+), testnet fiction$/, "$1 (testnet fiction)");
  var andList = (xs) => xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
  var guardiansText = (xs) => xs.length === 0 ? "none yet" : xs.length === 1 ? `guardian ${xs[0]}` : `guardians ${andList(xs)}`;
  var Guardians = (xs) => xs.length === 1 ? `Guardian ${xs[0]}` : `Guardians ${andList(xs)}`;
  var STAMP_TEXT = {
    Open: "Open",
    Approved: "Approved",
    Delivered: "Delivered",
    Rejected: "Refused",
    Expired: "Expired",
    Late: "Late",
    Revealed: "Revealed",
    Published: "Published"
  };
  var VIOLATION_WORDS = {
    WrongPoint: "delivered a part for the wrong transfer",
    OutOfScope: "delivered outside the warrant",
    BadProof: "sent an invalid proof"
  };
  var violationWords = (kind) => VIOLATION_WORDS[kind] ?? kind;
  function stamp(text, tone, title) {
    return h("span", { class: `tag tag-${tone}`, title: title ?? null }, text);
  }
  var stateTone = (state) => state === "Late" || state === "Revealed" ? "warn" : state === "Published" ? "ok" : "neutral";
  function pending(w) {
    const g = w.state === "Revealed" ? w.guardians.filter((x) => x.delivered && !x.published).map((x) => x.index) : [];
    return g.length === 0 ? "" : `, ${guardiansText(g)} ${g.length === 1 ? "has" : "have"} not published`;
  }
  function outcomeParts(w) {
    const out = [{ text: `${STAMP_TEXT[w.state] ?? w.state}${pending(w)}`, tone: stateTone(w.state) }];
    if (w.late && w.state !== "Late") out.push({ text: "Was late", tone: "warn" });
    const byGuardian = /* @__PURE__ */ new Map();
    for (const v of w.violations) byGuardian.set(v.guardian, [...byGuardian.get(v.guardian) ?? [], v.kind]);
    for (const [g, kinds] of [...byGuardian].sort((a, b) => a[0] - b[0]))
      out.push({ text: `Guardian ${g} caught: ${kinds.map(violationWords).join("; ")}`, tone: "bad", title: kinds.map((k) => `${k}: ${VIOLATION_TEXT[k] ?? k}`).join(". ") });
    return out;
  }
  function stamps(w) {
    return outcomeParts(w).map((p, i) => [i ? " " : "", stamp(`${p.text}.`, p.tone, p.title)]);
  }
  var SOURCE_TEXT = { archive: "archive only", live: "new, live", both: "archive and live agree" };
  function marked(e) {
    if (!e.live) return /* @__PURE__ */ new Map();
    return new Map([...e.sources].filter(([, s2]) => s2 !== "both"));
  }
  function sourceTag(s2) {
    if (!s2) return null;
    return h("span", { class: `src src-${s2}`, title: s2 === "archive" ? "Read from the archive in the repository; older than what the RPC still serves, or the page is offline" : s2 === "live" ? "Read live from the testnet; newer than the archive" : "In the archive and on the live testnet, identical" }, SOURCE_TEXT[s2]);
  }
  function custody(steps, sources) {
    return h(
      "ol",
      { class: "custody" },
      steps.map(
        (s2) => h(
          "li",
          { class: `step step-${s2.tone}` },
          h("time", { class: "mono step-time", datetime: s2.at }, s2.at.replace("T", " ").replace(/Z$/, " UTC")),
          h("span", { class: "step-text" }, s2.text, " ", h("span", { class: "step-links" }, tx(s2.txHash, void 0, s2.text), sourceTag(sources.get(s2.key))))
        )
      )
    );
  }
  function renderSources(archive, live) {
    const arch = archive ? h("p", null, h("strong", null, "Archive: "), `read from the testnet on ${archive.takenAt.replace("T", " ").replace(/\.\d+Z$|Z$/, " UTC")} at ledger ${archive.ledger}, kept in the repository as `, h("span", { class: "mono" }, "site/data/archive.js"), ". The public RPC keeps events for about 7 days; the archive keeps them after that.") : h("p", null, h("strong", null, "Archive: "), "not found next to this page (site/data/archive.js). Only the live testnet can be shown.");
    let liveLine;
    switch (live.state) {
      case "off":
        liveLine = h("p", null, h("strong", null, "Live: "), live.reason);
        break;
      case "reading":
        liveLine = h("p", { "aria-live": "polite" }, h("strong", null, "Live: "), `reading the testnet from your browser (${live.detail})...`);
        break;
      case "done":
        liveLine = h("p", { "aria-live": "polite" }, h("strong", null, "Live: "), `read from the testnet RPC by your browser at ledger ${live.ledger} (${live.at.replace("T", " ").replace(/\.\d+Z$|Z$/, " UTC")}). Each case file says whether the archive and the chain agree.`);
        break;
      case "failed":
        liveLine = h("p", { "aria-live": "polite" }, h("strong", null, "Live: "), `the testnet could not be read (${live.error}). Showing the archive only.`);
        break;
    }
    return h("div", { class: "sources-inner" }, arch, liveLine);
  }
  var REFERENCE_NOT_LOADED = "The reference instance could not be loaded: reload the page, or read reference/testnet.json in the repository.";
  function renderSummary(entries, reference) {
    const demos = entries.filter((e) => e.role === "demo");
    const ws = entries.flatMap((e) => e.view.warrants);
    const violations = ws.reduce((a, w) => a + w.violations.length, 0);
    const late = ws.filter((w) => w.late).length;
    const rejected = ws.filter((w) => w.state === "Rejected").length;
    const parts = [
      `${demos.length} demonstration instance${demos.length === 1 ? "" : "s"} on the testnet`,
      `${ws.length} warrant${ws.length === 1 ? "" : "s"}`,
      `${violations} guardian violation${violations === 1 ? "" : "s"} caught and recorded by the contract`,
      `${late} warrant${late === 1 ? "" : "s"} recorded late`,
      `${rejected} warrant${rejected === 1 ? "" : "s"} refused by two guardians`
    ];
    return h(
      "p",
      { class: "summary" },
      `On this register: ${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}. `,
      reference === "shown" ? "The reference instance, named in reference/testnet.json, is listed first." : reference === "not deployed" ? "The reference instance is not deployed yet: reference/testnet.json names no contract." : REFERENCE_NOT_LOADED
    );
  }
  function numbered(entries) {
    const all = entries.flatMap((e, order) => e.view.warrants.map((w) => ({ e, order, w })));
    all.sort((a, b) => (a.w.openedAt ?? Infinity) - (b.w.openedAt ?? Infinity) || a.order - b.order || a.w.id - b.w.id);
    return all.map(({ e, w }, i) => ({ e, w, no: i + 1 }));
  }
  function caseOrder(entries, firstRun) {
    const rank = (e) => e.role === "reference" ? 0 : e.contract === firstRun ? 1 : 2;
    return entries.map((e, i) => ({ e, i })).sort((a, b) => rank(a.e) - rank(b.e) || (b.e.run?.date ?? "").localeCompare(a.e.run?.date ?? "") || a.i - b.i).map((x) => x.e);
  }
  function referenceLabels(e, archive) {
    const out = {};
    if (e.role !== "reference") return out;
    const gs = archive?.reference.file.guardians ?? [];
    for (const g of gs) {
      const key = namedKeyHex(g.x25519);
      if (g.label && g.address && key !== "" && e.view.guardians.some((x) => x.index === g.index && x.address === g.address && x.x25519 === key)) out[g.address] = g.label;
    }
    return out;
  }
  var nameOf = (e, index, labels) => {
    const g = e.view.guardians.find((x) => x.index === index);
    return g && labels[g.address] || `Guardian ${index}`;
  };
  var xy = (deg, r) => {
    const a = (deg - 90) * Math.PI / 180;
    return [Number((150 + r * Math.cos(a)).toFixed(1)), Number((150 + r * Math.sin(a)).toFixed(1))];
  };
  var at = (deg, r) => xy(deg, r).join(" ");
  function drawSeal(id, desc, parts, small, extra = "") {
    const R = 126;
    const hatch = `${id}-hatch`;
    return s(
      "svg",
      { class: `seal${small ? " seal-small" : ""}${extra ? ` ${extra}` : ""}`, viewBox: "0 0 300 300", role: "img", "aria-labelledby": `${id}-t` },
      s("title", { id: `${id}-t` }, desc),
      s("defs", null, s("pattern", { id: hatch, width: 9, height: 9, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" }, s("rect", { width: 9, height: 9, class: "hatch-bg" }), s("rect", { width: 4, height: 9, class: "hatch-line" }))),
      s("circle", { class: "seal-ring", cx: 150, cy: 150, r: 140 }),
      parts.map((p, i) => {
        const a0 = i * 120;
        const [lx, ly] = xy(a0 + 60, R * 0.58);
        const [bx, by] = xy(a0 + 60, R * 0.92);
        return s(
          "g",
          { class: `seal-part is-${p.look}${p.look === "filled" && i === 1 ? " is-second" : ""}`, style: `--i: ${i}` },
          s("path", { d: `M150 150 L${at(a0, R)} A${R} ${R} 0 0 1 ${at(a0 + 120, R)} Z`, fill: p.look === "partial" ? `url(#${hatch})` : null }),
          small ? null : s(
            "text",
            { x: lx, y: ly - (p.lines.length - 1) * 7, "text-anchor": "middle" },
            p.lines.map((line, j) => s("tspan", { class: j === 0 ? "seal-name" : "seal-why", x: lx, dy: j === 0 ? 0 : 14 }, line))
          ),
          p.caught ? s(
            "g",
            { class: "seal-caught" },
            s("circle", { cx: bx, cy: by, r: small ? 22 : 12 }),
            s("path", { d: small ? `M${bx - 9} ${by - 9} L${bx + 9} ${by + 9} M${bx + 9} ${by - 9} L${bx - 9} ${by + 9}` : `M${bx - 5} ${by - 5} L${bx + 5} ${by + 5} M${bx + 5} ${by - 5} L${bx - 5} ${by + 5}` })
          ) : null
        );
      }),
      [0, 120, 240].map((deg) => {
        const [x2, y2] = xy(deg, R + 2);
        return s("line", { class: "seal-crack", x1: 150, y1: 150, x2, y2 });
      }),
      s("circle", { class: "seal-hub", cx: 150, cy: 150, r: 28 }),
      s("circle", { class: "seal-key", cx: 150, cy: 144, r: 6.5 }),
      s("path", { class: "seal-key", d: "M147 147 h6 l2 14 h-10 z" })
    );
  }
  function currentEpoch(e) {
    const dkg = (e.live?.snapshot ?? e.archived?.snapshot)?.dkg ?? [];
    return dkg.reduce((a, d2) => a && a.epoch >= d2.epoch ? a : d2, null);
  }
  function keyBeingMade(e) {
    const cur = currentEpoch(e);
    return cur !== null && cur.phase === "Collecting" && (e.view.keyEpoch === null || cur.epoch > e.view.keyEpoch);
  }
  function keySeal(e, labels, small = false) {
    const v = e.view;
    const cur = currentEpoch(e);
    const parts = [1, 2, 3].map((index) => {
      const g = v.guardians.find((x) => x.index === index);
      const name = nameOf(e, index, labels);
      if (g?.suspended) return { look: "suspended", lines: [name, "suspended"] };
      if (v.keyEpoch !== null && v.confirmedBy.includes(index)) return { look: "filled", lines: g?.popBlamed ? [name, "proof of possession", "blamed"] : [name, "key confirmed"] };
      if (g?.popBlamed) return { look: "hollow", lines: [name, "proof of possession", "blamed"] };
      if (cur?.disqualified.includes(index)) return { look: "hollow", lines: [name, "disqualified"] };
      if (keyBeingMade(e)) return { look: "waiting", lines: [name, "key being made"] };
      return { look: "hollow", lines: [name, "not confirmed"] };
    });
    const desc = `Key of the reference instance, held in three parts: ${parts.map((p, i) => `${p.lines[0] !== `Guardian ${i + 1}` ? `Guardian ${i + 1}, ` : ""}${p.lines.join(", ")}`).join("; ")}.`;
    return drawSeal(`key-${small ? "s" : "l"}-${e.contract.slice(0, 8)}`, desc, parts, small);
  }
  function warrantPart(w, g, name) {
    const caught = g.violations.length > 0;
    const tail = caught ? ["caught by the contract"] : [];
    if (g.vote === "approved" && g.delivered) return { look: "filled", lines: [name, "delivered its part", ...tail], caught };
    if (g.vote === "approved") return { look: "partial", lines: [name, "approved, did not", "deliver", ...tail], caught };
    if (g.vote === "rejected") return { look: "hollow", lines: [name, "refused", ...tail], caught };
    return { look: "waiting", lines: [name, w.state === "Open" ? "has not voted" : "did not take part", ...tail], caught };
  }
  function warrantCaption(w) {
    const pick = (f) => w.guardians.filter(f).map((g) => g.index);
    const delivered = pick((g) => g.vote === "approved" && g.delivered);
    const approved = pick((g) => g.vote === "approved");
    const onlyApproved = pick((g) => g.vote === "approved" && !g.delivered);
    const refused = pick((g) => g.vote === "rejected");
    const none = pick((g) => g.vote === null);
    const out = [];
    if (w.openable) {
      out.push(`opened by ${guardiansText(delivered)}.`);
      if (onlyApproved.length) out.push(`${Guardians(onlyApproved)} approved but did not deliver.`);
      if (refused.length) out.push(`${Guardians(refused)} refused.`);
    } else if (w.state === "Rejected") {
      out.push(`refused by ${guardiansText(refused)}, so nothing can be opened.`);
      if (approved.length) out.push(`${Guardians(approved)} approved.`);
    } else {
      out.push(approved.length ? `approved by ${guardiansText(approved)}${delivered.length ? `, delivered by ${guardiansText(delivered)}` : ", with no part delivered"}; not opened.` : "no guardian has approved it; not opened.");
      if (refused.length) out.push(`${Guardians(refused)} refused.`);
    }
    if (none.length) out.push(`${Guardians(none)} ${w.state === "Open" ? `${none.length === 1 ? "has" : "have"} not voted yet` : "did not take part"}.`);
    for (const g of w.guardians) if (g.violations.length) out.push(`The contract caught guardian ${g.index}: ${g.violations.map(violationWords).join("; ")}.`);
    return out.join(" ");
  }
  function warrantSeal(e, w, labels) {
    const parts = [1, 2, 3].map((i) => warrantPart(w, w.guardians.find((g) => g.index === i) ?? { index: i, vote: null, delivered: false, published: false, violations: [] }, nameOf(e, i, labels)));
    const desc = `Warrant ${w.id}, one part per guardian: ${parts.map((p) => p.lines.join(", ")).join("; ")}.`;
    return drawSeal(`warrant-${e.contract.slice(0, 8)}-${w.id}`, desc, parts, false);
  }
  function keyLine(e) {
    const v = e.view;
    const cur = currentEpoch(e);
    if (keyBeingMade(e) && cur) {
      const [n2, what] = cur.confirmed.length ? [cur.confirmed.length, "confirmed the key"] : cur.shared.length ? [cur.shared.length, "sent their sealed shares"] : [cur.posted.length, "posted their part"];
      return `On the reference instance the key ceremony is under way: ${n2} of 3 guardians have ${what}.`;
    }
    if (v.keyEpoch !== null) {
      const made = [...v.ceremony].reverse().find((x) => x.event === "key_set" || x.event === "key_pending") ?? [...v.ceremony].reverse().find((x) => x.event === "dkg_confirmed");
      return `On the reference instance the group key was made${made ? ` on ${made.at.slice(0, 10)}` : ""}${v.confirmedBy.length ? `, confirmed by ${guardiansText(v.confirmedBy)}` : ""}.`;
    }
    return "The reference instance has no group key yet.";
  }
  function renderHero(entries, archive, reference) {
    const ref = entries.find((e2) => e2.role === "reference") ?? null;
    const list2 = numbered(entries);
    const newest = (xs) => xs[xs.length - 1] ?? null;
    const pickRef = newest(list2.filter((x) => x.e.role === "reference"));
    const pick = pickRef ?? newest(list2);
    const rule = h("p", { class: "seal-rule" }, "Two of the three must deliver their parts to open one named transfer, and the chain records every step.");
    const refLine = ref ? h("p", { class: "seal-key-line" }, keyLine(ref), " ", h("a", { href: `#case-${ref.contract}` }, "Open the reference case file")) : reference === "not deployed" ? h("p", { class: "seal-key-line" }, "The reference instance is not deployed yet: ", h("span", { class: "mono" }, "reference/testnet.json"), " names no contract.") : h("p", { class: "seal-key-line" }, REFERENCE_NOT_LOADED);
    if (!pick) {
      return h("div", { class: "reference-inner" }, h("p", { class: "seal-caption" }, archive || entries.length ? "No warrant has been opened yet." : "No warrant could be loaded yet."), rule, refLine);
    }
    const { e, w } = pick;
    return h(
      "div",
      { class: "reference-inner" },
      warrantSeal(e, w, referenceLabels(e, archive)),
      h("p", { class: "seal-caption" }, h("a", { href: `#w-${e.contract}-${w.id}` }, `Warrant ${w.id} of ${e.role === "reference" ? "the reference instance" : e.run?.name ?? "a demonstration"}`), `: ${warrantCaption(w)}`),
      e.role === "demo" ? h("p", { class: "seal-note" }, `This is a demonstration warrant on a test instance (${e.run?.name ?? "demonstration"}, three guardian accounts on one computer). ${ref ? "The reference instance has no warrant yet." : reference === "not deployed" ? "The reference instance is not deployed yet." : "The reference instance could not be loaded."}`) : null,
      rule,
      refLine
    );
  }
  var VOTE_TEXT = { approved: "approved", rejected: "refused" };
  function guardianWords(g) {
    const did = [g.vote ? VOTE_TEXT[g.vote] : "no vote", g.delivered ? "delivered" : "", g.published ? "published" : ""].filter(Boolean);
    return `Guardian ${g.index}: ${did.join(", ")}${g.violations.length ? `; caught: ${g.violations.map(violationWords).join("; ")}` : ""}`;
  }
  function dots(w) {
    return h(
      "span",
      { class: "dots", "aria-hidden": "true" },
      w.guardians.map((g) => h("span", { class: `dot dot-${g.vote ?? "none"}${g.violations.length ? " dot-caught" : ""}`, title: guardianWords(g) }))
    );
  }
  function voteCount(w) {
    if (w.state === "Rejected") return "refused";
    const yes = w.guardians.filter((g) => g.vote === "approved").length;
    const no = w.guardians.filter((g) => g.vote === "rejected").length;
    return `${yes} of 3 approved${no ? `, ${no} refused` : ""}`;
  }
  function renderDocket(entries, archive) {
    const list2 = numbered(entries);
    if (list2.length === 0) return h("p", { class: "muted register-empty" }, archive || entries.length ? "No warrant has been opened on any listed instance yet." : "No warrant could be loaded: the archive did not arrive and the testnet was not read.");
    const allDemo = list2.every((x) => x.e.role === "demo");
    const rows = list2.map(
      ({ e, w }) => h(
        "li",
        { class: `docket-row state-${w.state.toLowerCase()}` },
        h("span", { class: "reg-no", title: `warrant ${w.id} of its instance` }, `${w.id}`),
        h(
          "div",
          { class: "reg-case" },
          h("a", { href: `#w-${e.contract}-${w.id}` }, e.run?.name ?? "Reference", " ", h("span", { class: "nowrap" }, `warrant ${w.id}`)),
          e.role === "demo" && !allDemo ? h("span", { class: "demo-chip" }, "demo") : null,
          h("span", { class: "reg-who" }, "Requested by ", requester(w.authorityLabel, e.role) ?? (w.authority ? h("span", { class: "mono" }, shortHash(w.authority)) : "not read"))
        ),
        h("div", { class: "reg-votes" }, dots(w), h("span", { class: "reg-count" }, voteCount(w)), h("span", { class: "visually-hidden" }, `. ${w.guardians.map(guardianWords).join(". ")}.`)),
        w.openedAt !== null ? h("time", { class: "reg-date", datetime: new Date(w.openedAt * 1e3).toISOString() }, `${utc(w.openedAt).slice(0, 16)} UTC`) : h("span", { class: "reg-date muted" }, "not read"),
        h("p", { class: "reg-outcome" }, stamps(w))
      )
    ).reverse();
    return h(
      "div",
      { class: "register-box" },
      allDemo ? h("p", { class: "register-note" }, "All warrants below are demonstrations: three guardian accounts on one computer.") : null,
      h("div", { class: "register-head", "aria-hidden": "true" }, h("span", null, "Warrant"), h("span", null, "Case"), h("span", null, "Votes"), h("span", null, "Opened"), h("span", null, "Outcome")),
      h("ol", { class: "register", "aria-label": "Every warrant on this page, the newest first; each numbered by its id on its own instance" }, rows)
    );
  }
  function renderCaseIndex(ordered) {
    return h(
      "ol",
      { class: "case-index" },
      ordered.map(
        (e, i) => h(
          "li",
          null,
          h("a", { href: `#case-${e.contract}` }, h("span", { class: "ci-no" }, `${i + 1}`), " ", e.run?.title ?? "The reference instance"),
          h("span", { class: "ci-meta" }, `${e.role === "reference" ? "Reference instance" : `Demonstration, ${e.run?.date ?? ""}`}; ${e.view.warrants.length ? `${e.view.warrants.length} warrant${e.view.warrants.length === 1 ? "" : "s"}` : "no warrant"}`)
        )
      )
    );
  }
  function field(label, ...value) {
    return [h("dt", null, label), h("dd", null, ...value)];
  }
  function modeText(v) {
    if (v.mode === "Bound")
      return [
        "Bound: the registry of the OpenZeppelin #983 fix binds auditor id ",
        String(v.auditorId ?? "?"),
        " to this contract, which sets the key only with a proof of possession. ",
        v.boundToThis === true ? h("span", { class: "yes" }, "Read on chain: the registry binds the id to this contract.") : v.boundToThis === false ? h("span", { class: "no" }, "Read on chain: the registry binds the id to another address.") : null
      ];
    if (v.mode === "V080") return ["V080: the contract is a manager of OpenZeppelin's unmodified v0.8.0 auditor registry and writes the key itself (auditor id ", String(v.auditorId ?? "?"), ")."];
    return h("span", { class: "muted" }, "not read");
  }
  function buildCaveat(caveat) {
    const current = /current build is ([\w.-]+)/.exec(caveat)?.[1];
    return h("details", { class: "caveat" }, h("summary", null, h("span", { class: "o-warn" }, current ? `Older build, superseded by ${current}` : "Not the current build")), h("p", null, caveat));
  }
  function recheckBlock(e, r) {
    const fails = r.lines.filter((l) => l.verdict === "fail");
    const waiting = fails.length > 0 && fails.every((l) => /^no group key yet/.test(l.text));
    const counts = `${r.ok} ok, ${r.warn} warning(s) (misbehaviour the contract recorded)${waiting ? "" : `, ${r.fail} failed`}${r.unchecked ? `, ${r.unchecked} not checked (data the page could not read: npm run verify checks them)` : ""}, in ${r.ms} ms.`;
    const head = waiting ? [stamp("Waiting for the key ceremony", "warn"), ` The ceremony is still collecting its rounds, so there is no group key to check yet. In your browser, the other checks of npm run verify: ${counts}`] : r.fail ? [stamp("Check failed", "bad"), ` Failed: ${fails.map((l) => l.text).join("; ")}. In your browser, the checks of npm run verify: ${counts}`] : [stamp(r.unchecked ? "Not fully checked" : "Rechecked here", r.unchecked ? "warn" : "ok"), ` In your browser, the checks of npm run verify: ${counts}`];
    return h(
      "details",
      { class: "recheck" },
      h("summary", null, head, e.recheckTransfersFromArchive ? " The transfers' points come from the archive: the browser does not read the token." : ""),
      h(
        "ul",
        { class: "check-lines" },
        r.lines.map(
          (l) => h(
            "li",
            { class: `check check-${waiting && l.verdict === "fail" ? "wait" : l.verdict}` },
            h("span", { class: "verdict" }, l.verdict === "ok" ? "ok" : l.verdict === "warn" ? "warning" : l.verdict === "fail" ? waiting ? "waiting" : "failed" : l.verdict === "unchecked" ? "not checked" : "note"),
            " ",
            l.text,
            " ",
            l.tx && /^[0-9a-f]{64}$/.test(l.tx) ? tx(l.tx, void 0, l.text) : null
          )
        )
      )
    );
  }
  function provenance(e) {
    const v = e.view;
    const lines = [];
    if (e.live && e.archived && e.comparison) {
      const c = e.comparison;
      if (c.agreement === "differs") {
        lines.push(h("p", { class: "agree agree-bad" }, stamp("Differs", "bad"), ` The live chain contradicts the archive on ${c.differences.length} point(s):`), h("ul", { class: "diffs" }, c.differences.map((d2) => h("li", null, d2))));
      } else {
        const facts = c.factsCompared ? `${c.factsMatched} of ${c.factsCompared} permanent facts` : "no state (the instance entry cannot be read now)";
        lines.push(
          h(
            "p",
            { class: "agree agree-ok" },
            stamp("Archive = chain", "ok"),
            ` ${facts} and ${c.events.matched} event(s) read the same live as in the archive`,
            c.events.archiveOnly ? `; ${c.events.archiveOnly} older event(s) are past the RPC's window, so only the archive has them` : "",
            c.events.newSinceArchive ? `; ${c.events.newSinceArchive} event(s) are newer than the archive` : "",
            "."
          )
        );
      }
      if (c.changed.length) lines.push(h("p", { class: "muted" }, "Changed since the archive: ", c.changed.join("; "), "."));
    } else if (e.live && !e.archived) {
      lines.push(h("p", null, "Read live only: the archive does not hold this instance yet."));
    } else if (e.archived) {
      lines.push(h("p", null, `From the archive (state read at ledger ${e.archived.readAt.ledger}, ${e.archived.readAt.iso.replace("T", " ").replace(/\.\d+Z$|Z$/, " UTC")}).`, e.liveError ? ` Live read failed: ${e.liveError}.` : ""));
    }
    if (v.stateFrom) lines.push(h("p", { class: "muted" }, `The instance's entries are no longer live on the ledger; its state is the one read on ${v.stateFrom.slice(0, 10)}. The trail of events and the links stay.`));
    let check;
    if (e.recheckRunning) check = h("p", { "aria-live": "polite" }, "Rechecking the proofs in your browser...");
    else if (e.recheck) check = recheckBlock(e, e.recheck);
    else if (v.format === "older")
      check = h("p", { class: "muted" }, "The checks of npm run verify read the current contract format, and this build predates it: the page shows its trail and the fields it can read. The run is in docs/EVIDENCE.md.");
    else check = null;
    return h("div", { class: "provenance" }, lines, check);
  }
  function guardianCopies(v, labels) {
    return h(
      "ol",
      { class: "seats", "aria-label": "Guardians" },
      v.guardians.map(
        (g) => h(
          "li",
          { class: `seat${g.suspended ? " is-suspended" : ""}` },
          h("span", { class: "seat-no", "aria-hidden": "true" }, String(g.index)),
          h(
            "div",
            { class: "seat-body" },
            h("span", { class: "seat-name" }, `Guardian ${g.index}`, labels[g.address] || g.label ? h("span", { class: "seat-label" }, ` ${labels[g.address] ?? g.label}`) : null),
            account(g.address),
            g.suspended ? stamp(`Suspended in warrant ${g.suspendedIn ?? "?"}`, "bad") : null,
            g.popBlamed ? stamp("Blamed in the proof of possession", "warn") : null,
            !g.suspended && !g.popBlamed ? h("span", { class: "seat-state" }, "in good standing") : null
          )
        )
      )
    );
  }
  function legalBasis(w) {
    const commitment = hash(w.legalBasisHash, w.legalState === "legacy" ? "SHA-256 of the legal basis (an older run)" : "Salted commitment to the legal basis");
    const quote = w.legalText !== null ? h("span", { class: "legal-text" }, ` "${w.legalText}"`) : null;
    switch (w.legalState) {
      case "sealed":
        return [commitment, h("span", { class: "muted" }, " (sealed: the text is encrypted to each guardian until the notice date; only this salted commitment is public)")];
      case "published":
        return [commitment, quote, h("span", { class: "muted" }, " (published at the notice date; with its salt it opens the commitment made at opening)")];
      case "mismatch":
        return [commitment, quote, h("span", { class: "o-bad" }, " (this published text does NOT open the commitment on chain)")];
      case "early":
        return [commitment, quote, h("span", { class: "o-warn" }, " (public before the notice date: it tips off the target)")];
      case "legacy":
        return [commitment, quote, h("span", { class: "muted" }, " (an older run kept the text in the clear; it matches the SHA-256 on chain)")];
      case "unpublished":
        return [commitment, h("span", { class: "o-warn" }, " (the warrant was approved and the notice date passed, but the authority has not published the text)")];
      case "unapproved":
        return [commitment, h("span", { class: "muted" }, " (the warrant was not approved: its text stays sealed; only this salted commitment is public)")];
      default:
        return [commitment, h("span", { class: "muted" }, " (only its hash is on chain; the text stays off chain)")];
    }
  }
  function warrantSection(e, w) {
    const notice = [when(w.noticeAt)];
    if (w.originalNoticeAt !== null && w.noticeAt !== null && w.originalNoticeAt !== w.noticeAt) notice.push(h("span", { class: "muted" }, ` (first set to ${utc(w.originalNoticeAt)})`));
    const outcome = [];
    if (w.state === "Rejected") outcome.push(h("li", null, "Two guardians refused it: nothing was delivered, nothing can be opened."));
    if (w.openable) outcome.push(h("li", null, "Two guardians delivered their encrypted partials: enough for the authority to open the named transfer. The opening itself happens off chain; the chain records the deliveries."));
    else if (w.state !== "Rejected") outcome.push(h("li", null, "Fewer than two deliveries: the transfer cannot be opened."));
    for (const x of w.extensions) outcome.push(h("li", null, `Notice date moved from ${utc(x.from)} to ${utc(x.to)} under a new order, approved by guardians ${x.approvers.join(" and ")}. `, tx(x.txHash, void 0, "notice date moved")));
    if (w.late) outcome.push(h("li", { class: "o-warn" }, `Late${w.late.flaggedAt !== null ? `, recorded on ${utc(w.late.flaggedAt)}` : ""}: the trail was not published by the notice date plus its grace. `, tx(w.late.txHash, void 0, "late recorded")));
    if (w.revealedAt !== null) outcome.push(h("li", null, `Scope revealed on ${utc(w.revealedAt)}${w.scopeItems !== null ? `: ${w.scopeItems} transfer(s)` : ""}, checked by the contract against the hash committed at opening.`));
    for (const v of w.violations)
      outcome.push(h("li", { class: "o-bad" }, `Guardian ${v.guardian} caught (${v.kind}), item ${v.slot}: ${v.explanation}. The guardian was suspended. `, tx(v.txHash, void 0, `guardian ${v.guardian} caught, ${v.kind}`)));
    for (const c of w.checks) outcome.push(h("li", { class: c.valid ? "" : "o-bad" }, `Anyone may ask the contract to check a published delivery proof: guardian ${c.guardian}'s item ${c.slot} was ${c.valid ? "valid" : "invalid (BadProof)"}. `, tx(c.txHash, void 0, `proof of guardian ${c.guardian} checked`)));
    return h(
      "section",
      { class: `warrant tone-${w.tone}`, id: `w-${e.contract}-${w.id}`, "aria-labelledby": `wh-${e.contract}-${w.id}` },
      h("header", { class: "warrant-head" }, h("h4", { id: `wh-${e.contract}-${w.id}` }, `Warrant ${w.id}`), h("div", { class: "stamps" }, stamps(w))),
      h(
        "dl",
        { class: "fields" },
        field("Requested by", w.authority ? account(w.authority, requester(w.authorityLabel, e.role)) : h("span", { class: "muted" }, "not read")),
        field("Legal basis", ...legalBasis(w)),
        field(
          "Scope",
          hash(w.scopeHash, "Scope hash committed at opening"),
          h("span", { class: "muted" }, w.revealedAt !== null ? ` (hash committed at opening; the scope was revealed on ${utc(w.revealedAt)})` : " (hash committed at opening; the transfers stay sealed until the notice date)")
        ),
        field("Opened", when(w.openedAt)),
        field("Votes and deliveries close", when(w.expiresAt)),
        field("Notice date", ...notice),
        w.lateAfter !== null ? field("Late after", when(w.lateAfter)) : null
      ),
      h(
        "table",
        { class: "votes" },
        h("caption", { class: "visually-hidden" }, `What each guardian did on warrant ${w.id}`),
        h("thead", null, h("tr", null, h("th", { scope: "col" }, "Guardian"), h("th", { scope: "col" }, "Vote"), h("th", { scope: "col" }, "Delivered"), h("th", { scope: "col" }, "Published"), h("th", { scope: "col" }, "Violation"))),
        h(
          "tbody",
          null,
          w.guardians.map(
            (g) => h(
              "tr",
              null,
              h("th", { scope: "row" }, `Guardian ${g.index}`),
              h("td", null, g.vote ? VOTE_TEXT[g.vote] : "no vote"),
              h("td", null, g.delivered ? "yes" : "no"),
              h("td", null, g.published ? "yes" : "no"),
              h("td", { class: g.violations.length ? "no" : "", title: g.violations.length ? g.violations.map((k) => VIOLATION_TEXT[k] ?? k).join(". ") : null }, g.violations.length ? g.violations.join(", ") : "none")
            )
          )
        )
      ),
      h("ul", { class: "votes-lines", "aria-hidden": "true" }, w.guardians.map((g) => h("li", { class: g.violations.length ? "o-bad" : null }, guardianWords(g)))),
      h("ul", { class: "outcome-list" }, outcome),
      h("details", { class: "custody-box", open: w.violations.length > 0 }, h("summary", null, `Chain of custody: ${w.steps.length} step(s), each with its transaction`), custody(w.steps, marked(e)))
    );
  }
  function renderCase(e, archive, no = null) {
    const v = e.view;
    const run = e.run;
    const guardianLabels = referenceLabels(e, archive);
    const liveUntil = v.liveUntilLedger !== null ? `ledger ${v.liveUntilLedger} (around ${new Date((v.readAt.ledgerTime + (v.liveUntilLedger - v.readAt.ledger) * 5) * 1e3).toISOString().slice(0, 10)}), extended by every write` : "not live now";
    const ws = v.warrants.length;
    return h(
      "article",
      { class: `case case-${e.role}`, id: `case-${e.contract}`, "aria-labelledby": `ch-${e.contract}` },
      h("p", { class: "case-tab" }, no !== null ? h("span", { class: "case-no" }, `Case file ${no}`) : null, e.role === "reference" ? "Reference instance" : `Demonstration, ${run?.date ?? ""}`),
      h(
        "header",
        { class: "case-head" },
        e.role === "reference" ? keySeal(e, guardianLabels, true) : null,
        h("h3", { id: `ch-${e.contract}` }, run?.title ?? "The reference instance"),
        e.role === "demo" ? h("p", { class: "demo-banner" }, h("strong", null, "Demonstration. "), `${run?.guardians ?? "Three guardian accounts on one computer"}. It shows the protocol at work, not three independent operators.`) : h("p", { class: "ref-banner" }, h("strong", null, "Reference instance. "), "Named in reference/testnet.json; meant for guardians who are different people, each on their own computer."),
        run ? h("p", { class: "case-summary" }, run.summary) : null
      ),
      guardianCopies(v, guardianLabels),
      provenance(e),
      h(
        "details",
        { class: "case-more" },
        h("summary", null, `The full case file: contract, rules, ${ws ? `${ws} warrant${ws === 1 ? "" : "s"}` : "the key ceremony"} and every step on chain`),
        h(
          "dl",
          { class: "fields" },
          field("Contract", contractLink(v.contract)),
          field(
            "Code",
            v.build.name ? [`pinned build ${v.build.name}`, h("span", { class: "muted" }, ` (built from commit ${v.build.commit?.slice(0, 7)}; wasm `), hash(v.build.sha256, "SHA-256 of the wasm the instance runs"), h("span", { class: "muted" }, ")"), v.build.caveat ? buildCaveat(v.build.caveat) : null] : v.build.sha256 ? ["wasm ", hash(v.build.sha256, "SHA-256"), h("span", { class: "no" }, " (not a build pinned in deployments/warrant-wasm.json)")] : h("span", { class: "muted" }, "not read")
          ),
          field("Threshold", "2 of 3 guardians, fixed in the contract"),
          field("Registry", modeText(v)),
          field(
            "Auditor key",
            v.registryHoldsGroupKey === true ? h("span", { class: "yes" }, `The registry's key for auditor id ${v.auditorId} is the guardians' group key${v.keyEpoch !== null ? ` (key ceremony epoch ${v.keyEpoch}${v.confirmedBy.length ? `, confirmed by guardians ${v.confirmedBy.join(", ")}` : ""})` : ""}. `) : v.registryHoldsGroupKey === false ? h("span", { class: "no" }, "The registry's key is not the guardians' group key. ") : h("span", { class: "muted" }, "not read. "),
            tx(v.keySetTx, "key written", "the group key written to the registry")
          ),
          v.generations.length ? field(
            "Guardians",
            v.generations.map((g) => [
              h("span", { class: "yes" }, `guardians replaced, same key: generation ${g.generation}`),
              ` (redistribution ${g.reshare ?? "?"}, dealt by guardians ${g.dealers.join(" and ")}${g.left.length ? `; left: ${g.left.map((a) => `${a.slice(0, 6)}...${a.slice(-4)}`).join(", ")}; joined: ${g.joined.map((a) => `${a.slice(0, 6)}...${a.slice(-4)}`).join(", ")}` : "; the same guardians, shares refreshed"}). The group key and the registry's key did not change; earlier transfers stay openable by the new guardians. `,
              tx(g.txHash, "completed", `redistribution ${g.reshare ?? "?"} completed`)
            ])
          ) : null,
          field(
            "Public trail",
            v.publicTrail === true ? `On (profile ${v.profileName ?? "?"}): at the notice date the scope and the deliveries become public, and violations are recorded on chain${v.grace !== null ? `; late after ${v.grace} s of grace` : ""}.` : v.publicTrail === false ? `Off (profile ${v.profileName ?? "?"}): nothing is revealed on chain; deviations are seen only by the guardians and the authority.` : h("span", { class: "muted" }, "not read")
          ),
          field("Record", `instance entry live until ${liveUntil}.`)
        ),
        ws ? h("div", { class: "warrants" }, v.warrants.map((w) => warrantSection(e, w))) : h("p", { class: "no-warrants" }, "No warrant on this instance: it shows the key ceremony and the proof of possession."),
        h("details", { class: "custody-box" }, h("summary", null, `Key ceremony, proof of possession and authorities: ${v.ceremony.length} step(s)`), custody(v.ceremony, marked(e))),
        run && run.recordedTxs.length ? h("details", { class: "custody-box" }, h("summary", null, `Transactions the run recorded outside the contract's events: ${run.recordedTxs.length}`), h("ul", { class: "recorded" }, run.recordedTxs.map((t) => h("li", null, t.what, " ", tx(t.hash, void 0, t.what))))) : null,
        v.gaps.length ? h("p", { class: "muted gaps" }, "Not available: ", v.gaps.join("; "), ".") : null,
        run ? h("p", { class: "evidence" }, "Recorded in ", run.evidence.map((x, i) => [i ? " and " : "", h("a", { href: x.href, rel: "noopener", target: "_blank" }, x.label)]), ".") : null
      )
    );
  }
  var footerLinks = { repo: REPO_URL, evidence: docLink("docs/EVIDENCE.md"), verify: docLink("docs/REFERENCE.md", "claims-and-how-to-check-each-one") };

  // vendor/confidential-sdk/dist/witness/common.js
  function fieldIn(x) {
    return toHex32(x);
  }
  function pointIn(prefix, p) {
    const { x, y } = pointCoords(p);
    return { [`${prefix}_x`]: toHex32(x), [`${prefix}_y`]: toHex32(y) };
  }

  // vendor/confidential-sdk/dist/witness/transfer.js
  function buildTransferWitness(p) {
    const { keys, v, r, amount, pvkB, kAudR, kAudS } = p;
    if (amount < 0n)
      throw new Error("transfer amount must be non-negative");
    const vNew = v - amount;
    if (vNew < 0n)
      throw new Error("transfer amount exceeds spendable balance");
    const sigma = p.sigma ?? randomScalar();
    const rE = p.rE ?? deriveEphemeralRE(keys.vk, sigma);
    const cSpend = commit(v, r);
    const rNew = deriveSpendR(keys.vk, sigma);
    const cSpendNew = commit(vNew, rNew);
    const bTilde = encryptBalance(vNew, keys.vk, sigma);
    const rePoint = scalarMul(rE, H);
    const sX = ecdh(rE, pvkB);
    const rTransfer = deriveTransferBlind(sX, sigma);
    const cTransfer = commit(amount, rTransfer);
    const vTilde = encryptAmount(amount, sX, sigma);
    const sArX = ecdh(rE, kAudR);
    const mR = spongeSqueeze2(DOMAIN.AUDITOR_RECIPIENT, sArX, sigma);
    const vAudR = frAdd(amount, mR[0]);
    const rAudR = frAdd(rTransfer, mR[1]);
    const sAsX = ecdh(rE, kAudS);
    const { vAudS, bAudS, rAudS } = encryptAuditorSender(sAsX, sigma, { amount, vNew, rNew });
    const inputs = {
      sk: fieldIn(keys.sk),
      v: fieldIn(v),
      r: fieldIn(r),
      v_transfer: fieldIn(amount),
      r_e: fieldIn(rE),
      ...pointIn("c_spend", cSpend),
      ...pointIn("y", keys.Y),
      ...pointIn("pvk_b", pvkB),
      addr_f: fieldIn(keys.addrF),
      ...pointIn("k_aud_r", kAudR),
      ...pointIn("k_aud_s", kAudS),
      ...pointIn("c_spend_new", cSpendNew),
      ...pointIn("c_transfer", cTransfer),
      ...pointIn("r_e", rePoint),
      v_tilde: fieldIn(vTilde),
      b_tilde: fieldIn(bTilde),
      sigma: fieldIn(sigma),
      v_tilde_aud_r: fieldIn(vAudR),
      r_tilde_aud_r: fieldIn(rAudR),
      v_tilde_aud_s: fieldIn(vAudS),
      b_tilde_aud_s: fieldIn(bAudS),
      r_tilde_aud_s: fieldIn(rAudS)
    };
    return {
      inputs,
      payload: {
        cSpendNew,
        cTransfer,
        rE: rePoint,
        vTilde,
        bTilde,
        sigma,
        vAudR,
        rAudR,
        vAudS,
        bAudS,
        rAudS
      },
      next: { v: vNew, r: rNew, cSpend: cSpendNew },
      recipientView: { vTransfer: amount, rTransfer, cTransfer },
      rEScalar: rE
    };
  }

  // site/src/trial.ts
  var GUARDIANS = [1, 2, 3];
  var THRESHOLD = 2;
  function newTrial(movements) {
    const instance2 = crypto.getRandomValues(new Uint8Array(64));
    const params = { n: GUARDIANS.length, t: THRESHOLD, ctx: instance2 };
    const dealings = GUARDIANS.map((j) => deal(j, params));
    const pub = dealings.map(publicPart);
    const shares2 = new Map(GUARDIANS.map((i) => [i, finalShare(i, params, pub, new Map(dealings.map((d2) => [d2.dealer, d2.shares.get(i)])))]));
    const K = groupKey(pub);
    const a = secureScalar();
    const A = mul(a, H);
    const events = movements.map((m, i) => {
      const w = buildTransferWitness({ keys: generateKeys(randomScalar()), v: m.before, r: randomScalar(), amount: m.amount, pvkB: generateKeys(randomScalar()).PVK, kAudR: K, kAudS: K }).payload;
      const txHash = crypto.getRandomValues(new Uint8Array(32));
      return {
        event: { type: "transfer", ledger: 0, txHash: "", cursor: "", from: m.from, to: m.to, rE: w.rE, vTilde: w.vTilde, sigma: w.sigma, bTilde: w.bTilde, vAudR: w.vAudR, rAudR: w.rAudR, vAudS: w.vAudS, bAudS: w.bAudS, rAudS: w.rAudS },
        cTransfer: w.cTransfer,
        ref: { txHash, eventIndex: i }
      };
    });
    let named = null;
    const parts = /* @__PURE__ */ new Map();
    return {
      transfers: events.map((e) => ({ from: e.event.from, to: e.event.to, sealed: toHex32(e.event.vAudS).replace(/^0x/, "") })),
      name(i) {
        if (named !== null) throw new Error("the warrant already names a transfer");
        if (!events[i]) throw new Error(`no transfer ${i}`);
        named = i;
      },
      named: () => named,
      deliver(g) {
        const share = shares2.get(g);
        if (share === void 0) throw new Error(`no guardian ${g}`);
        if (named === null) throw new Error("no warrant to deliver on");
        if (parts.has(g)) throw new Error(`guardian ${g} already delivered`);
        const e = events[named];
        const ctx = deliveryCtx(instance2, 1, e.ref, pointToBytes(e.event.rE));
        const sealed = deliverPartial(g, share, e.event.rE, A, ctx);
        if (!verifyDelivery(sealed, verificationKey(g, pub), e.event.rE, A, ctx)) return false;
        parts.set(g, openDelivery(a, sealed));
        return true;
      },
      delivered: () => [...parts.keys()],
      attempt(i) {
        const e = events[i];
        if (!e || parts.size === 0) return { ok: false };
        const used = [...parts.keys()].slice(0, THRESHOLD);
        const lambda = lagrangeAtZero(used);
        const S = used.reduce((acc, g) => acc.add(mul(lambda.get(g), parts.get(g))), IDENTITY);
        const o = openTransfer(S, e.event);
        return o.channelsAgree && opensCommitment(o.amount, o.rTransfer, e.cTransfer) ? { ok: true, amount: o.amount, balance: o.senderBalance } : { ok: false };
      }
    };
  }

  // site/src/trial-view.ts
  var PEOPLE = [["Ana", "Bruno"], ["Clara", "Davi"], ["Elisa", "Fabio"], ["Gil", "Helena"]];
  var WHO = { 1: "Law firm", 2: "Audit firm", 3: "University lab" };
  var UNIT = 10000000n;
  function randomMovements() {
    const pick = (max) => BigInt(crypto.getRandomValues(new Uint32Array(1))[0] % max);
    return PEOPLE.map(([from, to]) => {
      const amount = (1000n + pick(5e5)) * (UNIT / 100n);
      return { from, to, amount, before: amount + (1000n + pick(9e5)) * (UNIT / 100n) };
    });
  }
  function shares(x) {
    const whole = (x / UNIT).toString().replace(/\B(?=(\d{3})+$)/g, ",");
    return `${whole}.${(x % UNIT).toString().padStart(7, "0").replace(/0{1,5}$/, "")}`;
  }
  function mountTrial(body, make = () => newTrial(randomMovements()), defer = (f) => f()) {
    let trial;
    let opened = { ok: false };
    let others = null;
    const start = (focus) => {
      replace(body, h("p", { class: "try-wait" }, "Making a key among three guardians and encrypting four transfers, in your browser..."));
      defer(() => {
        opened = { ok: false };
        others = null;
        try {
          trial = make();
        } catch (err) {
          replace(body, h("p", { class: "try-wait" }, `This part could not run in this browser (${err instanceof Error ? err.message : String(err)}). The register below does not need it.`));
          return;
        }
        draw(focus);
      });
    };
    const act = (f) => () => {
      f();
      draw(true);
    };
    const row = (t, i) => {
      const named = trial.named();
      const result = named === i ? opened : others?.get(i);
      const amount = result?.ok ? h("strong", { class: "try-open" }, shares(result.amount)) : result && others ? h("span", { class: "try-still" }, "Still closed") : h("span", { class: "try-sealed mono", title: "The encrypted amount" }, `${t.sealed.slice(0, 12)}...`);
      return h(
        "li",
        { class: `try-row${named === i ? " is-named" : ""}` },
        h("span", { class: "try-no" }, i + 1),
        h("span", { class: "try-who" }, `${t.from} to ${t.to}`),
        h("span", { class: "try-amount" }, amount),
        h("span", { class: "try-pick" }, named === null ? h("button", { type: "button", class: "btn", "aria-label": `Name transfer ${i + 1}, ${t.from} to ${t.to}, in the warrant`, onclick: act(() => trial.name(i)) }, "Name it") : named === i ? "Named in the warrant" : null)
      );
    };
    const seal = () => {
      const done = trial.delivered();
      const parts = [1, 2, 3].map((g) => {
        const name = `Guardian ${g}`;
        if (done.includes(g)) return { look: "filled", lines: [name, "part delivered"] };
        return opened.ok ? { look: "hollow", lines: [name, "not needed"] } : { look: "waiting", lines: [name, trial.named() === null ? "holds a share" : "no part yet"] };
      });
      return drawSeal("try-seal", `${done.length} of the 2 parts needed have been delivered.`, parts, false, "seal-still");
    };
    const guide = () => {
      const named = trial.named();
      if (named === null) {
        return [h("h3", null, "Step 1 of 3: you are the court"), h("p", null, "Name one transfer. The public sees who paid whom, never the amount: the grey code is the amount, encrypted.")];
      }
      const done = trial.delivered();
      if (!opened.ok) {
        return [
          h("h3", null, "Step 2 of 3: you are the guardians"),
          done.length === 0 ? h("p", null, `The warrant names transfer ${named + 1}. Each guardian holds one share of the key. Approve as any two.`) : h("p", null, `Guardian ${done[0]}'s part arrived and its proof checks. Alone it opens nothing: the page just tried, and the result does not match the transfer. Approve as one more.`),
          h(
            "div",
            { class: "try-actions try-votes" },
            [1, 2, 3].map(
              (g) => h(
                "button",
                { type: "button", class: "btn", disabled: done.includes(g), "aria-label": `Approve as guardian ${g}, the ${WHO[g].toLowerCase()}`, onclick: act(() => {
                  if (trial.deliver(g)) opened = trial.attempt(named);
                }) },
                done.includes(g) ? "Approved" : "Approve",
                h("small", null, `Guardian ${g}, ${WHO[g].toLowerCase()}`)
              )
            )
          )
        ];
      }
      const t = trial.transfers[named];
      const again = h("button", { type: "button", class: others ? "btn" : "btn btn-quiet", onclick: () => start(true) }, "Start again with new amounts");
      const result = h("p", null, `Transfer ${named + 1} is open: `, h("strong", null, `${shares(opened.amount)} shares`), `, and ${t.from}'s balance right after it, ${shares(opened.balance)}. The amount matches the commitment inside the transfer.`);
      if (!others) {
        return [
          h("h3", null, "Step 3 of 3: the court has its answer"),
          result,
          h(
            "div",
            { class: "try-actions" },
            h("button", { type: "button", class: "btn", onclick: act(() => {
              others = new Map(trial.transfers.map((_, i) => [i, trial.attempt(i)]).filter(([i]) => i !== named));
            }) }, "Try the other transfers with the same two parts"),
            again
          )
        ];
      }
      return [
        h("h3", null, "The others stay closed"),
        result,
        h("p", null, "The page tried the same two parts on the other three, and none matched. A part works for one transfer only."),
        h("p", null, "Two guardians who agree to cheat could make parts for the others: no 2 of 3 key prevents that. On the chain, a published delivery that goes beyond its warrant is ", h("a", { href: "#docket" }, "recorded as a violation"), "."),
        h("div", { class: "try-actions" }, again)
      ];
    };
    const draw = (focus) => {
      const steps = h("div", { class: "try-guide", role: "status", tabindex: "-1" }, guide());
      replace(
        body,
        h(
          "div",
          { class: "try-grid" },
          h("ol", { class: "try-list", "aria-label": "Four made-up transfers of a fund's shares" }, trial.transfers.map(row)),
          h("div", { class: "try-desk" }, seal(), steps)
        )
      );
      if (focus) {
        steps.focus?.({ preventScroll: true });
        steps.scrollIntoView?.({ block: "nearest" });
      }
    };
    start(false);
  }

  // site/src/main.ts
  function sourcesOf(archived, live) {
    const a = new Set(archived ? eventsOf(archived).map(eventIdentity) : []);
    const l = new Set(live ? eventsOf(live).map(eventIdentity) : []);
    const out = /* @__PURE__ */ new Map();
    for (const k of a) out.set(k, l.has(k) ? "both" : "archive");
    for (const k of l) if (!a.has(k)) out.set(k, "live");
    return out;
  }
  function readOptionsFor(role, contract, file) {
    if (role === "reference" && file) {
      return {
        ...typeof file.registry === "string" ? { registry: file.registry } : {},
        ...typeof file.auditorId === "number" ? { auditorId: file.auditorId } : {},
        ...typeof file.token === "string" ? { token: file.token } : {},
        ...Array.isArray(file.guardians) ? { guardians: namedGuardians(file.guardians) } : {},
        ...Array.isArray(file.previousGuardians) ? { previousGuardians: namedGuardians(file.previousGuardians) } : {},
        ...file.labels ? { labels: file.labels } : {},
        ...file.documents ? { documents: file.documents } : {},
        ...file.sealedDocuments ? { sealedDocuments: file.sealedDocuments } : {},
        ...file.publishedDocuments ? { publishedDocuments: file.publishedDocuments } : {}
      };
    }
    const run = RUNS.find((r) => r.contract === contract);
    return {
      ...run?.token ? { token: run.token } : {},
      ...run?.labels ? { labels: run.labels } : {},
      ...run?.documents ? { documents: run.documents } : {},
      ...run?.sealedDocuments ? { sealedDocuments: run.sealedDocuments } : {},
      ...run?.publishedDocuments ? { publishedDocuments: run.publishedDocuments } : {}
    };
  }
  function viewOptions(pins, opts) {
    return {
      pins,
      ...opts.labels ? { labels: opts.labels } : {},
      ...opts.documents ? { documents: opts.documents } : {},
      ...opts.sealedDocuments ? { sealedDocuments: opts.sealedDocuments } : {},
      ...opts.publishedDocuments ? { publishedDocuments: opts.publishedDocuments } : {}
    };
  }
  function boot(o) {
    useDocument(o.document);
    const defer = o.defer ?? ((f) => setTimeout(f, 0));
    let archive = null;
    let archiveError = null;
    try {
      archive = o.archive === void 0 ? null : parseArchive(o.archive);
    } catch (err) {
      archiveError = err instanceof Error ? err.message : String(err);
    }
    const pins = [...PAGE_PINS];
    let referenceFile = archive?.reference.file ?? null;
    const entries = [];
    const makeEntry = (role, contract, archived) => {
      const run = RUNS.find((r) => r.contract === contract) ?? null;
      if (!archived) return null;
      const opts = readOptionsFor(role, contract, referenceFile);
      return {
        contract,
        role,
        run,
        archived,
        live: null,
        liveError: null,
        comparison: null,
        view: instanceView(archived, viewOptions(pins, opts)),
        sources: sourcesOf(archived, null),
        recheck: null,
        recheckTransfersFromArchive: false,
        recheckRunning: false
      };
    };
    if (archive?.reference.record) {
      const e = makeEntry("reference", archive.reference.record.contract, archive.reference.record);
      if (e) entries.push(e);
    }
    for (const run of RUNS) {
      const e = makeEntry("demo", run.contract, archive?.records[run.contract] ?? null);
      if (e) entries.push(e);
    }
    let live = o.offline || !o.fetch ? { state: "off", reason: o.fetch ? "not read (the page was opened with ?offline). Showing the archive." : "this browser offers no fetch. Showing the archive." } : { state: "reading", detail: "starting" };
    const el = (id) => o.document.getElementById(id);
    const ordered = () => caseOrder(entries, RUNS[0]?.contract ?? null);
    const hashNow = () => o.hash ? o.hash() : /#.*$/.exec(o.href)?.[0] ?? "";
    const reveal = () => {
      let id = hashNow().replace(/^#/, "");
      try {
        id = decodeURIComponent(id);
      } catch {
      }
      const target = id ? el(id) : null;
      if (!target) return null;
      const isDetails = (n2) => n2.tagName?.toLowerCase() === "details";
      for (let n2 = target; n2; n2 = n2.parentNode) if (isDetails(n2)) n2.setAttribute("open", "");
      for (const c of Array.from(target.childNodes)) if (isDetails(c)) c.setAttribute("open", "");
      return target;
    };
    const renderCaseOf = (e) => {
      const old = el(`case-${e.contract}`);
      const fresh = renderCase(e, archive, ordered().indexOf(e) + 1);
      if (old?.parentNode) old.parentNode.replaceChild(fresh, old);
      reveal();
    };
    const renderAll = () => {
      const state = entries.some((e) => e.role === "reference") ? "shown" : referenceFile && typeof referenceFile.contract !== "string" ? "not deployed" : "not loaded";
      const sources = el("sources");
      if (sources) replace(sources, renderSources(archive, live), archiveError ? `The archive could not be read: ${archiveError}.` : null);
      const summary = el("summary");
      if (summary) replace(summary, renderSummary(entries, state));
      const reference = el("reference-body");
      if (reference) replace(reference, renderHero(entries, archive, state));
      const docket = el("docket-body");
      if (docket) replace(docket, renderDocket(entries, archive));
      const index = el("case-index");
      if (index) replace(index, renderCaseIndex(ordered()));
      const cases = el("cases");
      if (cases) replace(cases, ordered().map((e, i) => renderCase(e, archive, i + 1)));
      reveal();
    };
    const rechecks = (list2) => new Promise((resolve) => {
      const todo = list2.filter((e) => (e.live ? displayed(e) : e.archived)?.snapshot);
      for (const e of todo) e.recheckRunning = true;
      for (const e of todo) renderCaseOf(e);
      const next = () => {
        const e = todo.shift();
        if (!e) return resolve();
        defer(() => {
          const rec = e.live ? displayed(e) : e.archived;
          try {
            e.recheck = rec?.snapshot ? recheck(rec.snapshot, pins) : null;
          } catch (err) {
            e.recheck = null;
            e.liveError = e.liveError ?? `the recheck stopped: ${err instanceof Error ? err.message : String(err)}`;
          }
          e.recheckTransfersFromArchive = Boolean(e.live?.snapshot && rec?.snapshot && rec.snapshot.transfers.length > e.live.snapshot.transfers.length);
          e.recheckRunning = false;
          renderCaseOf(e);
          next();
        });
      };
      next();
    });
    const displayedRecords = /* @__PURE__ */ new Map();
    const displayed = (e) => displayedRecords.get(e.contract) ?? e.archived;
    renderAll();
    const page = { entries, live, archive, done: Promise.resolve(), reveal };
    const goLive = async (fetchImpl) => {
      const rpc = makeRpc({ fetch: fetchImpl, attempts: 3, ...o.sleep ? { sleep: o.sleep } : {} });
      if (/^https?:/.test(o.href)) {
        try {
          const inRepository = /\/site\/[^/]*$/.test(new URL(o.href).pathname);
          const res = await fetchImpl(new URL(inRepository ? "../reference/testnet.json" : "reference/testnet.json", o.href).toString());
          if (res.ok) referenceFile = await res.json();
        } catch {
        }
      }
      const refContract = typeof referenceFile?.contract === "string" ? referenceFile.contract : null;
      const items = [...refContract ? [{ role: "reference", contract: refContract }] : [], ...RUNS.map((r) => ({ role: "demo", contract: r.contract }))];
      const firstLedgers = entries.map((e) => e.archived ? eventsOf(e.archived)[0]?.ledger : void 0).filter((x) => x !== void 0);
      live = { state: "reading", detail: `${items.length} instance(s)` };
      renderAll();
      const { records, scan } = await readInstances(
        rpc,
        items.map((i) => ({ contract: i.contract, options: readOptionsFor(i.role, i.contract, referenceFile) })),
        firstLedgers.length ? Math.min(...firstLedgers) : null,
        3
      );
      for (const r of records) {
        const item = items.find((i) => i.contract === r.contract);
        let e = entries.find((x) => x.contract === r.contract);
        if (!e) {
          const opts2 = readOptionsFor(item.role, r.contract, referenceFile);
          e = { contract: r.contract, role: item.role, run: RUNS.find((x) => x.contract === r.contract) ?? null, archived: null, live: null, liveError: null, comparison: null, view: instanceView(r, { pins, ...opts2.labels ? { labels: opts2.labels } : {} }), sources: /* @__PURE__ */ new Map(), recheck: null, recheckTransfersFromArchive: false, recheckRunning: false };
          if (item.role === "reference") entries.unshift(e);
          else entries.push(e);
        }
        e.live = r;
        const shown = e.archived ? mergeRecord(e.archived, r).record : r;
        displayedRecords.set(e.contract, shown);
        e.comparison = e.archived ? compareRecords(e.archived, r) : null;
        const opts = readOptionsFor(item.role, r.contract, referenceFile);
        e.view = instanceView(shown, viewOptions(pins, opts));
        e.sources = sourcesOf(e.archived, r);
      }
      live = { state: "done", ledger: scan.to, at: records[0]?.readAt.iso ?? (/* @__PURE__ */ new Date()).toISOString() };
      page.live = live;
      renderAll();
      await rechecks(entries.filter((e) => e.live));
    };
    page.done = (async () => {
      await rechecks(entries);
      if (live.state === "reading" && o.fetch) {
        try {
          await goLive(o.fetch);
        } catch (err) {
          live = { state: "failed", error: err instanceof Error ? err.message : String(err) };
          page.live = live;
          for (const e of entries) if (!e.live) e.liveError = null;
          renderAll();
          await rechecks(entries);
        }
      }
    })();
    return page;
  }
  if (typeof window !== "undefined" && typeof document !== "undefined" && document.getElementById("cases")) {
    const offline = /[?&]offline\b/.test(window.location.search);
    const page = boot({
      document,
      archive: window.WARRANT_ARCHIVE,
      href: window.location.href,
      fetch: typeof window.fetch === "function" ? window.fetch.bind(window) : void 0,
      offline,
      hash: () => window.location.hash
    });
    window.warrantPage = page;
    const tryBody = document.getElementById("try-body");
    if (tryBody) {
      const mount = () => mountTrial(tryBody, void 0, (f) => void setTimeout(f, 50));
      if (typeof IntersectionObserver === "function") {
        const seen = new IntersectionObserver((es) => {
          if (!es.some((x) => x.isIntersecting)) return;
          seen.disconnect();
          mount();
        }, { rootMargin: "300px" });
        seen.observe(tryBody);
      } else mount();
    }
    const go = () => page.reveal()?.scrollIntoView();
    window.addEventListener("hashchange", go);
    document.addEventListener("click", (ev) => {
      const a = ev.target?.closest?.("a[href^='#']");
      if (a && a.getAttribute("href") === window.location.hash) setTimeout(go, 0);
    });
    if (window.location.hash) {
      go();
      void page.done.then(go);
    }
  }
})();
