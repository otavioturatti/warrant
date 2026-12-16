/**
 * Test support: anchors held in memory instead of read from the RPC. Nothing
 * in src/ imports this file.
 */

import { randomBytes } from "node:crypto";

import { toHex } from "@warrant/core";

import type { AnchorLookup, DataEntry } from "../src/anchor.js";

export class MemoryAnchors implements AnchorLookup {
  private readonly txs = new Map<string, DataEntry[]>();

  /** Records a transaction with one manage_data entry and returns its (random) hash. */
  add(source: string, name: string, value: Uint8Array): Uint8Array {
    const hash = new Uint8Array(randomBytes(32));
    this.txs.set(toHex(hash), [{ source, name, value }]);
    return hash;
  }

  async dataEntriesOf(txHash: Uint8Array): Promise<DataEntry[] | null> {
    return this.txs.get(toHex(txHash)) ?? null;
  }
}
