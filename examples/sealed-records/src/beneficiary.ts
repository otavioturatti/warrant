/**
 * One record of the register of an aid programme: a beneficiary's name, CPF
 * (the Brazilian taxpayer number), address and benefit, as JSON padded to a
 * fixed size so the sealed register does not reveal how long a name or an
 * address is.
 *
 * Every beneficiary in this example is invented. Each one is marked
 * `fictitious`, and its CPF fails the CPF check digits on purpose, so it
 * cannot be the number of a real person; `assertFictitious` refuses any
 * record that is not so, and the demo calls it before sealing.
 */

export interface Beneficiary {
  fictitious: boolean;
  name: string;
  cpf: string;
  address: string;
  benefit: string;
}

/** Bytes of a record before sealing: be16(length) || JSON || zero padding. */
export const RECORD_BYTES = 256;

export const FICTITIOUS_BENEFICIARIES: readonly Beneficiary[] = [
  {
    fictitious: true,
    name: "Ana Exemplo Souza (fictitious)",
    cpf: "123.456.789-10",
    address: "Rua Inexistente 101, Juazeiro BA (fictitious)",
    benefit: "emergency aid, BRL 600 a month (fictitious programme)",
  },
  {
    fictitious: true,
    name: "Joao Inventado Lima (fictitious)",
    cpf: "987.654.321-99",
    address: "Sitio Imaginario, rural zone, Petrolina PE (fictitious)",
    benefit: "emergency aid, BRL 600 a month (fictitious programme)",
  },
  {
    fictitious: true,
    name: "Rita Suposta Costa (fictitious)",
    cpf: "246.813.579-00",
    address: "Travessa Nenhuma 7, Crato CE (fictitious)",
    benefit: "emergency aid, BRL 600 a month (fictitious programme)",
  },
];

/**
 * True when the 11 digits pass both CPF check digits (and are not one digit
 * repeated). Each check digit is (10 * sum(d_i * w_i)) mod 11, with 10 read
 * as 0, over weights 10..2 for the first and 11..2 for the second.
 */
export function cpfCheckDigitsValid(cpf: string): boolean {
  const d = cpf.replace(/[.-]/g, "");
  if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
  const check = (len: number): number => {
    let sum = 0;
    for (let i = 0; i < len; i += 1) sum += Number(d[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return check(9) === Number(d[9]) && check(10) === Number(d[10]);
}

/** Refuses a record that is not marked fictitious, or whose CPF passes the check digits. The error never repeats the CPF. */
export function assertFictitious(b: Beneficiary): void {
  if (b.fictitious !== true) throw new Error(`"${b.name}" is not marked fictitious: this example seals fictitious records only`);
  if (cpfCheckDigitsValid(b.cpf)) throw new Error(`the CPF of "${b.name}" passes the CPF check digits, so it could be a real person's: this example uses only CPFs that fail them`);
}

const KEYS = ["fictitious", "name", "cpf", "address", "benefit"] as const;

export function encodeBeneficiary(b: Beneficiary): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(Object.fromEntries(KEYS.map((k) => [k, b[k]]))));
  if (json.length > RECORD_BYTES - 2) throw new Error(`record too long: ${json.length} bytes of JSON, at most ${RECORD_BYTES - 2}`);
  const out = new Uint8Array(RECORD_BYTES);
  new DataView(out.buffer).setUint16(0, json.length, false);
  out.set(json, 2);
  return out;
}

export function decodeBeneficiary(bytes: Uint8Array): Beneficiary {
  if (bytes.length !== RECORD_BYTES) throw new Error(`a record has ${RECORD_BYTES} bytes, not ${bytes.length}`);
  const len = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(0, false);
  if (len > RECORD_BYTES - 2 || bytes.subarray(2 + len).some((x) => x !== 0)) throw new Error("not a padded record");
  const o = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(2, 2 + len))) as Record<string, unknown>;
  if (typeof o.fictitious !== "boolean" || KEYS.slice(1).some((k) => typeof o[k] !== "string")) throw new Error("not a beneficiary record");
  return { fictitious: o.fictitious, name: o.name as string, cpf: o.cpf as string, address: o.address as string, benefit: o.benefit as string };
}
