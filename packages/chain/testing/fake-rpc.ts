/**
 * TEST SUPPORT: a JSON-RPC server on 127.0.0.1 that answers like the Stellar
 * RPC, so the real SDK client can be pointed at it (with allowHttp). Each
 * request goes to `answer(method, n)`, n counting the calls of that method
 * from 1. An answer is a result, a JSON-RPC error object, or an HTTP status.
 */

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export type FakeAnswer = { result: unknown } | { error: { code: number; message: string; data?: unknown } } | { status: number; body?: string };

export interface FakeRpc {
  url: string;
  /** Methods in the order they were called. */
  calls: string[];
  close(): Promise<void>;
}

export async function fakeRpc(answer: (method: string, n: number) => FakeAnswer): Promise<FakeRpc> {
  const calls: string[] = [];
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    let body = "";
    req.on("data", (c: Buffer) => (body += c.toString("utf8")));
    req.on("end", () => {
      const msg = JSON.parse(body) as { id: number; method: string };
      calls.push(msg.method);
      const a = answer(msg.method, calls.filter((m) => m === msg.method).length);
      if ("status" in a) {
        res.writeHead(a.status, { "content-type": "text/plain" });
        res.end(a.body ?? "");
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, ...a }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    calls,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
