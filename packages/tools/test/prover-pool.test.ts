import assert from "node:assert/strict";
import { test } from "node:test";

import { ProverPool } from "../src/demo/prover-pool.js";

class FakeProver {
  busy = false;
  destroyed = false;
  async prove(x: number): Promise<number> {
    assert.equal(this.busy, false, "two proofs at once on one prover");
    this.busy = true;
    await new Promise((r) => setTimeout(r, 20));
    this.busy = false;
    return x;
  }
  async destroy(): Promise<void> {
    this.destroyed = true;
  }
}

test("prover pool: proofs at the same time on one circuit never share a prover, and close destroys every prover made", async () => {
  const made: FakeProver[] = [];
  const pool = new ProverPool<string, FakeProver>(() => {
    const p = new FakeProver();
    made.push(p);
    return p;
  });
  const got = await Promise.all([pool.use("transfer", (p) => p.prove(1)), pool.use("transfer", (p) => p.prove(2)), pool.use("deposit", (p) => p.prove(3))]);
  assert.deepEqual(got, [1, 2, 3]);
  assert.equal(made.length, 3);
  assert.equal(await pool.use("transfer", (p) => p.prove(4)), 4);
  assert.equal(made.length, 3, "an idle prover is reused");
  await assert.rejects(pool.use("transfer", async () => {
    throw new Error("witness failed");
  }), /witness failed/);
  assert.equal(made.length, 3, "a failed proof gives its prover back");
  await pool.close();
  assert.ok(made.every((p) => p.destroyed), "every prover is destroyed, so no worker thread keeps the process alive");
  assert.equal(pool.size, 0);
});
