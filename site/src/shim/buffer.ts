/**
 * The two uses of Node's Buffer in the shared code the page bundles: hex of
 * bytes (Buffer.from(bytes).toString("hex")) and bytes of hex
 * (Buffer.from(text, "hex")). Injected as the global Buffer of the bundle.
 */

class HexBuffer extends Uint8Array {
  static override from(value: unknown, encoding?: unknown): HexBuffer {
    if (typeof value === "string") {
      if (encoding !== "hex") throw new Error("only hex strings are supported here");
      const out = new HexBuffer(value.length / 2);
      for (let i = 0; i < out.length; i += 1) out[i] = parseInt(value.slice(2 * i, 2 * i + 2), 16);
      return out;
    }
    const bytes = value as ArrayLike<number>;
    const out = new HexBuffer(bytes.length);
    out.set(bytes);
    return out;
  }

  static isBuffer(v: unknown): boolean {
    return v instanceof HexBuffer;
  }

  override toString(encoding?: string): string {
    if (encoding === "hex") return Array.from(this, (x) => x.toString(16).padStart(2, "0")).join("");
    return super.toString();
  }
}

export { HexBuffer as Buffer };
