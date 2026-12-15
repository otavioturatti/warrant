/**
 * The only network this code talks to: the Stellar testnet. Every URL the
 * guardian and authority commands fetch is listed here, and a test scans the
 * sources so no other host slips in.
 */

export const TESTNET = {
  name: "testnet",
  passphrase: "Test SDF Network ; September 2015",
  rpcUrl: "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
  friendbotUrl: "https://friendbot.stellar.org",
} as const;

/** The mainnet passphrase, kept only to refuse it. */
export const MAINNET_PASSPHRASE = "Public Global Stellar Network ; September 2015";

/** Hosts the commands may fetch from: testnet RPC and Horizon, Friendbot, and the public drand relays. */
export const FETCH_HOSTS: readonly string[] = [
  "soroban-testnet.stellar.org",
  "horizon-testnet.stellar.org",
  "friendbot.stellar.org",
  "api.drand.sh",
  "api2.drand.sh",
  "api3.drand.sh",
  "drand.cloudflare.com",
];

/** Hosts that only appear in printed links (never fetched). */
export const LINK_HOSTS: readonly string[] = ["stellar.expert"];

export const explorerTx = (hash: string): string => `https://stellar.expert/explorer/testnet/tx/${hash}`;
export const explorerContract = (id: string): string => `https://stellar.expert/explorer/testnet/contract/${id}`;
export const explorerAccount = (id: string): string => `https://stellar.expert/explorer/testnet/account/${id}`;

/** Throws unless the passphrase is the testnet's. */
export function assertTestnet(passphrase: string): void {
  if (passphrase !== TESTNET.passphrase) {
    throw new Error(`refusing network "${passphrase}": Warrant runs on the Stellar testnet only (${TESTNET.passphrase})`);
  }
}
