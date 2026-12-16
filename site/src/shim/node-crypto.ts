/**
 * Stands in for node:crypto in the page's bundle. The page only verifies:
 * it needs no cipher and no key derivation. randomBytes is kept for the
 * modules that import it, from the browser's own generator.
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
