/**
 * Stands in for @stellar/stellar-sdk in the page's bundle. The page reads
 * the chain with site/src/xdr.ts; it imports packages/chain/src/scval.ts only
 * for the conversions from decoded values to the contract's records, which
 * never call the SDK. The value builders of that file, which do, are not
 * used by the page and fail loudly if anything calls them.
 */

const unavailable = (what: string) => (): never => {
  throw new Error(`${what} is not part of the transparency page`);
};

export const Address = new Proxy(unavailable("Address"), { get: () => unavailable("Address") });
export const nativeToScVal = unavailable("nativeToScVal");
export const scValToNative = unavailable("scValToNative");
export const xdr = new Proxy({}, { get: () => new Proxy(unavailable("xdr"), { get: () => unavailable("xdr") }) });
