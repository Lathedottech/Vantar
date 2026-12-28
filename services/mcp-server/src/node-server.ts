import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { DEFAULT_LIMITS } from "./handler.ts";
import type { HttpRequest, HttpResponse } from "./types.ts";

/**
 * Local `node:http` transport for the MCP handler (development and tests).
 * The deployed gateway hosting (B-010) wraps the same handler.
 *
 * The request callback never rejects: a client that aborts mid-body, a socket error or a
 * failure in the handler ends that one request (500, or the socket is dropped when no
 * response can be sent). It never becomes an unhandled rejection that stops the process.
 */
export function createMcpHttpServer(
  handle: (request: HttpRequest) => Promise<HttpResponse>,
  maxRequestBytes = DEFAULT_LIMITS.maxRequestBytes,
): Server {
  return createServer((req, res) => {
    // Without a listener, an 'error' on the request (client reset) would be thrown.
    req.on("error", () => {});
    serve(handle, maxRequestBytes, req, res).catch(() => fail(res));
  });
}

async function serve(
  handle: (request: HttpRequest) => Promise<HttpResponse>,
  maxRequestBytes: number,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const body = await readBody(req, maxRequestBytes);
  const out: HttpResponse = body === null
    ? { status: 413, headers: { "cache-control": "no-store" }, body: "" }
    : await handle({ method: req.method ?? "", path: (req.url ?? "").split("?")[0], headers: lowerCaseHeaders(req), body });
  if (res.destroyed) return;
  res.writeHead(out.status, out.headers);
  res.end(out.body);
}

/** Answers 500 when headers can still be sent, else drops the socket. */
function fail(res: ServerResponse): void {
  if (res.destroyed) return;
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.writeHead(500, { "cache-control": "no-store" });
  res.end();
}

/**
 * Reads the body as UTF-8, or returns null once it exceeds the limit (the rest is discarded).
 * Rejects if the client aborts or the socket fails before the body is complete.
 */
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
  if (!req.complete) throw new Error("request aborted before the body was complete");
  return Buffer.concat(chunks).toString("utf8");
}

function lowerCaseHeaders(req: IncomingMessage): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(req.headers)) {
    out[name.toLowerCase()] = Array.isArray(value) ? value.join(", ") : value;
  }
  return out;
}
