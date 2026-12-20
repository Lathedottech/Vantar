import { createServer, type IncomingMessage, type Server } from "node:http";
import { DEFAULT_LIMITS } from "./handler.ts";
import type { HttpRequest, HttpResponse } from "./types.ts";

/**
 * Local `node:http` transport for the MCP handler (development and tests).
 * The deployed gateway hosting (B-010) wraps the same handler.
 */
export function createMcpHttpServer(
  handle: (request: HttpRequest) => Promise<HttpResponse>,
  maxRequestBytes = DEFAULT_LIMITS.maxRequestBytes,
): Server {
  return createServer(async (req, res) => {
    const body = await readBody(req, maxRequestBytes);
    const out: HttpResponse = body === null
      ? { status: 413, headers: { "cache-control": "no-store" }, body: "" }
      : await handle({ method: req.method ?? "", path: (req.url ?? "").split("?")[0], headers: lowerCaseHeaders(req), body });
    res.writeHead(out.status, out.headers);
    res.end(out.body);
  });
}

/** Reads the body as UTF-8, or returns null once it exceeds the limit (the rest is discarded). */
async function readBody(req: IncomingMessage, limit: number): Promise<string | null> {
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
  return Buffer.concat(chunks).toString("utf8");
}

function lowerCaseHeaders(req: IncomingMessage): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(req.headers)) {
    out[name.toLowerCase()] = Array.isArray(value) ? value.join(", ") : value;
  }
  return out;
}
