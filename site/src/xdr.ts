/**
 * The few XDR structures the transparency page reads and writes, by hand, so
 * the page needs no Stellar SDK: ScVal (decode and encode), StrKey
 * addresses, the contract-instance ledger key and entry, and a transaction
 * envelope that only exists to be simulated. Decoded values follow the
 * conventions of the SDK's scValToNative (bytes as Uint8Array, 64-bit and
 * larger integers as bigint, addresses as G.../C... strings, maps as objects
 * keyed by their decoded keys); test/xdr.test.ts compares the two.
 */

// ---------------------------------------------------------------- base64

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_INDEX = new Map([...B64].map((c, i) => [c, i] as const));

export function fromBase64(s: string): Uint8Array {
  const clean = s.replace(/[\s=]/g, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let acc = 0;
  let o = 0;
  for (const c of clean) {
    const v = B64_INDEX.get(c);
    if (v === undefined) throw new Error(`not base64: ${c}`);
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >> bits) & 0xff;
    }
  }
  return out.subarray(0, o);
}

export function toBase64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i]! << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    s += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]!;
    s += i + 1 < b.length ? B64[(n >> 6) & 63]! : "=";
    s += i + 2 < b.length ? B64[n & 63]! : "=";
  }
  return s;
}

export const toHex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

export function fromHex(h: string): Uint8Array {
  if (h.length % 2 !== 0 || /[^0-9a-f]/i.test(h)) throw new Error("not hex");
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(h.slice(2 * i, 2 * i + 2), 16);
  return out;
}

// ---------------------------------------------------------------- StrKey

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function crc16xmodem(data: Uint8Array): number {
  let crc = 0;
  for (const byte of data) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i += 1) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

function base32(data: Uint8Array): string {
  let out = "";
  let bits = 0;
  let acc = 0;
  for (const byte of data) {
    acc = (acc << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += B32[(acc >> bits) & 31];
    }
    acc &= (1 << bits) - 1;
  }
  if (bits > 0) out += B32[(acc << (5 - bits)) & 31];
  return out;
}

function unbase32(s: string): Uint8Array {
  const out: number[] = [];
  let bits = 0;
  let acc = 0;
  for (const c of s) {
    const v = B32.indexOf(c);
    if (v < 0) throw new Error(`not base32: ${c}`);
    acc = (acc << 5) | v;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
    }
    acc &= (1 << bits) - 1;
  }
  return new Uint8Array(out);
}

/** StrKey version bytes: G (account), C (contract), M (muxed account), B (claimable balance), L (liquidity pool). */
export const VERSION = { G: 6 << 3, C: 2 << 3, M: 12 << 3, B: 1 << 3, L: 11 << 3 } as const;

export function encodeStrKey(version: number, payload: Uint8Array): string {
  const body = new Uint8Array(1 + payload.length);
  body[0] = version;
  body.set(payload, 1);
  const crc = crc16xmodem(body);
  const full = new Uint8Array(body.length + 2);
  full.set(body);
  full[body.length] = crc & 0xff;
  full[body.length + 1] = crc >> 8;
  return base32(full);
}

/** The version byte and payload of a StrKey, after checking its checksum. */
export function decodeStrKey(s: string): { version: number; payload: Uint8Array } {
  const raw = unbase32(s);
  if (raw.length < 3) throw new Error(`not a strkey: ${s}`);
  const body = raw.subarray(0, raw.length - 2);
  const crc = crc16xmodem(body);
  if (raw[raw.length - 2] !== (crc & 0xff) || raw[raw.length - 1] !== crc >> 8) throw new Error(`bad strkey checksum: ${s}`);
  if (encodeStrKey(body[0]!, body.subarray(1)) !== s) throw new Error(`not a canonical strkey: ${s}`);
  return { version: body[0]!, payload: body.slice(1) };
}

export const isContractId = (s: string): boolean => {
  try {
    const k = decodeStrKey(s);
    return k.version === VERSION.C && k.payload.length === 32;
  } catch {
    return false;
  }
};

export const isAccountId = (s: string): boolean => {
  try {
    const k = decodeStrKey(s);
    return k.version === VERSION.G && k.payload.length === 32;
  } catch {
    return false;
  }
};

// ---------------------------------------------------------------- ScVal model

/** An ScVal as a tagged value. Only the arms the Warrant contracts use are modelled in full. */
export type ScVal =
  | { t: "bool"; v: boolean }
  | { t: "void" }
  | { t: "error"; kind: number; code: number }
  | { t: "u32"; v: number }
  | { t: "i32"; v: number }
  | { t: "u64" | "i64" | "timepoint" | "duration" | "u128" | "i128" | "u256" | "i256"; v: bigint }
  | { t: "bytes"; v: Uint8Array }
  | { t: "string" | "symbol"; v: Uint8Array }
  | { t: "vec"; v: ScVal[] | null }
  | { t: "map"; v: { key: ScVal; val: ScVal }[] | null }
  | { t: "address"; v: string }
  | { t: "instance"; wasm: Uint8Array | null; storage: { key: ScVal; val: ScVal }[] | null }
  | { t: "instanceKey" }
  | { t: "nonceKey"; v: bigint };

const TAGS = ["bool", "void", "error", "u32", "i32", "u64", "i64", "timepoint", "duration", "u128", "i128", "u256", "i256", "bytes", "string", "symbol", "vec", "map", "address", "instance", "instanceKey", "nonceKey"] as const;

// ---------------------------------------------------------------- reading

export class XdrReader {
  private o = 0;
  private readonly view: DataView;

  constructor(private readonly b: Uint8Array) {
    this.view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  }

  get done(): boolean {
    return this.o === this.b.length;
  }

  private need(n: number): void {
    if (this.o + n > this.b.length) throw new Error("XDR ends too early");
  }

  u32(): number {
    this.need(4);
    const v = this.view.getUint32(this.o);
    this.o += 4;
    return v;
  }

  i32(): number {
    this.need(4);
    const v = this.view.getInt32(this.o);
    this.o += 4;
    return v;
  }

  u64(): bigint {
    this.need(8);
    const v = this.view.getBigUint64(this.o);
    this.o += 8;
    return v;
  }

  i64(): bigint {
    this.need(8);
    const v = this.view.getBigInt64(this.o);
    this.o += 8;
    return v;
  }

  bool(): boolean {
    const v = this.u32();
    if (v > 1) throw new Error(`bad XDR bool ${v}`);
    return v === 1;
  }

  fixed(n: number): Uint8Array {
    this.need(n);
    const v = this.b.slice(this.o, this.o + n);
    this.o += n + ((4 - (n % 4)) % 4);
    return v;
  }

  varBytes(): Uint8Array {
    return this.fixed(this.u32());
  }
}

function readAddress(r: XdrReader): string {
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
      const h = r.fixed(32);
      const payload = new Uint8Array(33);
      payload[0] = t;
      payload.set(h, 1);
      return encodeStrKey(VERSION.B, payload);
    }
    case 4:
      return encodeStrKey(VERSION.L, r.fixed(32));
    default:
      throw new Error(`unknown ScAddress type ${kind}`);
  }
}

function readMap(r: XdrReader): { key: ScVal; val: ScVal }[] {
  const n = r.u32();
  const out: { key: ScVal; val: ScVal }[] = [];
  for (let i = 0; i < n; i += 1) out.push({ key: readScVal(r), val: readScVal(r) });
  return out;
}

export function readScVal(r: XdrReader): ScVal {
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
      return { t, v: (hi << 64n) | r.u64() };
    }
    case "i128": {
      const hi = r.i64();
      return { t, v: (hi << 64n) | r.u64() };
    }
    case "u256":
    case "i256": {
      const a = t === "u256" ? r.u64() : r.i64();
      const b = r.u64();
      const c = r.u64();
      const d = r.u64();
      return { t, v: (a << 192n) | (b << 128n) | (c << 64n) | d };
    }
    case "bytes":
      return { t, v: r.varBytes() };
    case "string":
    case "symbol":
      return { t, v: r.varBytes() };
    case "vec": {
      if (!r.bool()) return { t, v: null };
      const n = r.u32();
      const v: ScVal[] = [];
      for (let i = 0; i < n; i += 1) v.push(readScVal(r));
      return { t, v };
    }
    case "map":
      return { t, v: r.bool() ? readMap(r) : null };
    case "address":
      return { t, v: readAddress(r) };
    case "instance": {
      const exe = r.i32();
      // 0 is a Wasm hash, 1 a Stellar asset (no body); any other type (a CAP-85 external reference is 2) has a body this reader does not know.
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

export function decodeScVal(base64: string): ScVal {
  const r = new XdrReader(fromBase64(base64));
  const v = readScVal(r);
  if (!r.done) throw new Error("trailing bytes after an ScVal");
  return v;
}

const utf8 = new TextDecoder("utf-8", { fatal: true });

/** The value as the SDK's scValToNative returns it. */
export function toNative(v: ScVal): unknown {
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
        return utf8.decode(v.v);
      } catch {
        return v.v;
      }
    case "vec":
      return (v.v ?? []).map(toNative);
    case "map":
      return Object.fromEntries((v.v ?? []).map((e) => [toNative(e.key) as string, toNative(e.val)]));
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

/** Bytes as hex, bigint as a number when it fits (else a decimal string), recursively: as the snapshot files store values. */
export function jsonSafe(v: unknown): unknown {
  if (v instanceof Uint8Array) return toHex(v);
  if (typeof v === "bigint") return v <= BigInt(Number.MAX_SAFE_INTEGER) && v >= -BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v.toString();
  if (Array.isArray(v)) return v.map(jsonSafe);
  if (v !== null && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, jsonSafe(x)]));
  return v;
}

// ---------------------------------------------------------------- writing

export class XdrWriter {
  private parts: number[] = [];

  u32(v: number): this {
    this.parts.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
    return this;
  }

  i32(v: number): this {
    return this.u32(v >>> 0);
  }

  u64(v: bigint): this {
    for (let s = 56n; s >= 0n; s -= 8n) this.parts.push(Number((v >> s) & 0xffn));
    return this;
  }

  bool(v: boolean): this {
    return this.u32(v ? 1 : 0);
  }

  fixed(b: Uint8Array): this {
    for (const x of b) this.parts.push(x);
    for (let i = 0; i < (4 - (b.length % 4)) % 4; i += 1) this.parts.push(0);
    return this;
  }

  varBytes(b: Uint8Array): this {
    return this.u32(b.length).fixed(b);
  }

  bytes(): Uint8Array {
    return new Uint8Array(this.parts);
  }
}

function writeAddress(w: XdrWriter, address: string): void {
  const k = decodeStrKey(address);
  if (k.version === VERSION.G) w.i32(0).i32(0).fixed(k.payload);
  else if (k.version === VERSION.C) w.i32(1).fixed(k.payload);
  else throw new Error(`only G... and C... addresses are written here: ${address}`);
}

const ascii = new TextEncoder();

export function writeScVal(w: XdrWriter, v: ScVal): void {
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

export const u32 = (v: number): ScVal => ({ t: "u32", v });
export const sym = (s: string): ScVal => ({ t: "symbol", v: ascii.encode(s) });
export const addr = (a: string): ScVal => ({ t: "address", v: a });

export function encodeScVal(v: ScVal): string {
  const w = new XdrWriter();
  writeScVal(w, v);
  return toBase64(w.bytes());
}

// ---------------------------------------------------------------- ledger keys and entries

/** LedgerKey of a contract's instance entry (CONTRACT_DATA, key SCV_LEDGER_KEY_CONTRACT_INSTANCE, persistent). */
export function contractInstanceKey(contract: string): string {
  return contractDataKey(contract, { t: "instanceKey" });
}

/** LedgerKey of a persistent CONTRACT_DATA entry of `contract` under `key`. */
export function contractDataKey(contract: string, key: ScVal): string {
  const w = new XdrWriter();
  w.i32(6); // LedgerEntryType CONTRACT_DATA
  writeAddress(w, contract);
  writeScVal(w, key);
  w.i32(1); // ContractDataDurability PERSISTENT
  return toBase64(w.bytes());
}

/** A CONTRACT_DATA LedgerEntryData, as getLedgerEntries returns it in `xdr`. */
export function decodeContractData(base64: string): { contract: string; key: ScVal; durability: number; val: ScVal } {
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

// ---------------------------------------------------------------- simulation envelope

/** The source of simulated reads: the all-zero account (nothing is signed or sent). */
export const NULL_ACCOUNT = encodeStrKey(VERSION.G, new Uint8Array(32));

/**
 * A TransactionEnvelope (ENVELOPE_TYPE_TX) with one invokeHostFunction
 * operation calling `contract.fn(args)`, from the all-zero account, unsigned:
 * what simulateTransaction needs for a read.
 */
export function invokeEnvelope(contract: string, fn: string, args: ScVal[]): string {
  const w = new XdrWriter();
  w.i32(2); // ENVELOPE_TYPE_TX
  w.i32(0).fixed(new Uint8Array(32)); // sourceAccount: KEY_TYPE_ED25519, all zero
  w.u32(100); // fee
  w.u64(0n); // seqNum
  w.i32(0); // PRECOND_NONE
  w.i32(0); // MEMO_NONE
  w.u32(1); // one operation
  w.bool(false); // operation source: none
  w.i32(24); // INVOKE_HOST_FUNCTION
  w.i32(0); // HOST_FUNCTION_TYPE_INVOKE_CONTRACT
  writeAddress(w, contract);
  w.varBytes(ascii.encode(fn));
  w.u32(args.length);
  for (const a of args) writeScVal(w, a);
  w.u32(0); // auth entries
  w.i32(0); // transaction ext
  w.u32(0); // signatures
  return toBase64(w.bytes());
}
