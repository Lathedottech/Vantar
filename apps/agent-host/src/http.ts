import { createServer, type IncomingMessage, type Server } from "node:http";
import type { ForwardRequest, ForwardResponse } from "./forwarder.ts";

/** node:http listener for the forwarder. Bodies are read as bytes with a hard limit. */
export function createForwarderServer(forward: (r: ForwardRequest) => Promise<ForwardResponse>, maxRequestBytes = 64 * 1024): Server {
  return createServer(async (req, res) => {
    let out: ForwardResponse;
    try {
      const body = await readBody(req, maxRequestBytes);
      out = body === null
        ? { status: 413, headers: {}, body: new Uint8Array(0) }
        : await forward({ method: req.method ?? "", path: (req.url ?? "").split("?")[0], headers: headersOf(req), body });
    } catch {
      out = { status: 500, headers: {}, body: new Uint8Array(0) };
    }
    res.writeHead(out.status, { ...out.headers, "cache-control": "no-store" });
    res.end(out.body);
  });
}

async function readBody(req: IncomingMessage, limit: number): Promise<Uint8Array | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) {
      req.resume();
      return null;
    }
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

function headersOf(req: IncomingMessage): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(req.headers)) out[name.toLowerCase()] = Array.isArray(value) ? value.join(", ") : value;
  return out;
}
