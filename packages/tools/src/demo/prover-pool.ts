/**
 * The demo proves several things at once (Alice's and Carol's transfers, the
 * three deposits). The SDK's CircuitProver creates its proving backend on the
 * first proof, after an await: two proofs started together on one prover each
 * create a backend, and the first one is never destroyed. Its worker threads
 * then keep the process alive after the demo ends. So each proof in flight
 * gets a prover of its own, idle ones are reused, and close() destroys every
 * prover the pool made.
 */
export class ProverPool<K, P extends { destroy(): Promise<void> }> {
  readonly #idle = new Map<K, P[]>();
  readonly #all: P[] = [];

  constructor(private readonly make: (key: K) => P) {}

  /** Runs f with a prover of circuit `key` that nothing else uses meanwhile. */
  async use<T>(key: K, f: (p: P) => Promise<T>): Promise<T> {
    let idle = this.#idle.get(key);
    if (!idle) {
      idle = [];
      this.#idle.set(key, idle);
    }
    let p = idle.pop();
    if (!p) {
      p = this.make(key);
      this.#all.push(p);
    }
    try {
      return await f(p);
    } finally {
      idle.push(p);
    }
  }

  /** How many provers the pool holds. */
  get size(): number {
    return this.#all.length;
  }

  async close(): Promise<void> {
    const all = this.#all.splice(0);
    this.#idle.clear();
    await Promise.all(all.map((p) => p.destroy()));
  }
}
