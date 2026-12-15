/** The public record of the gate's testnet deployment (gate/deployments/testnet.json). */

import { DEPLOY_FILE, NET, readJson, writeJson } from "./net.js";

export interface Deployment {
  network: string;
  deployer?: string;
  wasmHashes?: Record<string, string>;
  verifier?: string;
  verifierVks?: Record<string, string>;
  verifierRenounced?: boolean;
  registry?: string;
  token?: string;
  underlying?: string;
  tokenDeployedAtLedger?: number;
  addrF?: string;
  auditorKeys?: Record<string, { x: string; y: string; what: string }>;
  registeredLedger?: Record<string, number>;
  [k: string]: unknown;
}

export const loadDeployment = (): Deployment => readJson<Deployment>(DEPLOY_FILE, { network: NET.name });
export const saveDeployment = (d: Deployment): void => writeJson(DEPLOY_FILE, d);
