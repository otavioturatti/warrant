/**
 * Stands in for node:crypto in the page's bundle. The page verifies,
 * and runs the trial of site/src/trial.ts: neither needs a cipher or a key
 * derivation. randomBytes comes from the browser's own generator.
 */

export function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  globalThis.crypto.getRandomValues(out);
  return out;
}

const unavailable = (what: string) => (): never => {
  throw new Error(`${what} is not part of the transparency page`);
};

export const createCipheriv = unavailable("createCipheriv");
export const createDecipheriv = unavailable("createDecipheriv");
export const hkdfSync = unavailable("hkdfSync");
export const createHash = unavailable("createHash");
