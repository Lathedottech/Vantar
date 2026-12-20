import type { RunSlot } from "./active-run.ts";
import type { Fetch } from "./vantar-client.ts";

/**
 * MCP forwarder between OpenClaw and the Vantar /mcp route (C-006).
 *
 * - OpenClaw sends no credential. Any Authorization it sends is dropped; the session token of
 *   the active run is attached here, so OpenClaw never sees a Vantar token.
 * - Request and response bodies are relayed byte for byte. The forwarder reads them only to
 *   count tool calls and to notice pending approvals; it never edits them.
 * - Only the configured Vantar /mcp URL is called (no caller-chosen destination).
 */

export interface ForwardRequest {
  method: string;
  path: string;
  headers: Record<string, string | undefined>;
  body: Uint8Array;
}

export interface ForwardResponse {
  status: number;
  headers: Record<string, string>;
  body: Uint8Array;
}

export interface ForwarderOptions {
  vantarMcpUrl: string;
  slot: RunSlot;
  fetch?: Fetch;
  maxRequestBytes?: number;
  maxResponseBytes?: number;
  timeoutMs?: number;
  log?: (event: string, fields?: Record<string, unknown>) => void;
}

/** Request headers relayed to Vantar. Everything else, including Authorization and cookies, is dropped. */
const REQUEST_HEADERS = ["content-type", "accept", "mcp-protocol-version", "mcp-session-id"];
/** Response headers relayed to OpenClaw. */
const RESPONSE_HEADERS = ["content-type", "mcp-session-id", "retry-after"];
const BUDGET_EXHAUSTED = -32000;

export function createForwarder(options: ForwarderOptions): (request: ForwardRequest) => Promise<ForwardResponse> {
  const doFetch = options.fetch ?? fetch;
  const maxRequestBytes = options.maxRequestBytes ?? 64 * 1024;
  const maxResponseBytes = options.maxResponseBytes ?? 1024 * 1024;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const log = options.log ?? (() => {});

  return async function forward(request: ForwardRequest): Promise<ForwardResponse> {
    if (request.path !== "/mcp") return empty(404);
    if (request.method !== "POST") return { ...empty(405), headers: { allow: "POST" } };
    if (request.body.byteLength > maxRequestBytes) return empty(413);

    const run = options.slot.current;
    // No ticket session, or the run was stopped: nothing may reach Vantar.
    if (!run || run.stopped) return empty(503);

    const message = parseJson(request.body);
    const isToolCall = isRecord(message) && message.method === "tools/call";
    if (isToolCall && !run.admitToolCall()) {
      log("tool_budget_exhausted", { sessionId: run.session.sessionId, toolCalls: run.toolCalls });
      const id = isRecord(message) && (typeof message.id === "string" || typeof message.id === "number") ? message.id : null;
      return json(200, { jsonrpc: "2.0", id, error: { code: BUDGET_EXHAUSTED, message: "Tool-call budget exhausted. The run is stopped." } });
    }

    const headers: Record<string, string> = {};
    for (const name of REQUEST_HEADERS) {
      const value = request.headers[name];
      if (value !== undefined) headers[name] = value;
    }
    headers.authorization = `Bearer ${run.session.sessionToken}`;

    let upstream: Response;
    try {
      upstream = await doFetch(options.vantarMcpUrl, {
        method: "POST",
        headers,
        body: request.body,
        redirect: "error",
        signal: AbortSignal.any([run.abort.signal, AbortSignal.timeout(timeoutMs)]),
      });
    } catch {
      log("upstream_error", { sessionId: run.session.sessionId });
      return empty(502);
    }

    const body = await readLimited(upstream, maxResponseBytes);
    if (body === null) {
      log("upstream_response_too_large", { sessionId: run.session.sessionId });
      return empty(502);
    }

    if (isToolCall) {
      const reply = parseJson(body);
      if (isRecord(reply) && isRecord(reply.result)) run.observeResult(reply.result.structuredContent);
    }

    const out: Record<string, string> = {};
    for (const name of RESPONSE_HEADERS) {
      const value = upstream.headers.get(name);
      if (value !== null) out[name] = value;
    }
    return { status: upstream.status, headers: out, body };
  };
}

async function readLimited(res: Response, limit: number): Promise<Uint8Array | null> {
  if (!res.body) return new Uint8Array(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function parseJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(Buffer.from(bytes).toString("utf8"));
  } catch {
    return undefined;
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function empty(status: number): ForwardResponse {
  return { status, headers: {}, body: new Uint8Array(0) };
}

function json(status: number, value: unknown): ForwardResponse {
  return { status, headers: { "content-type": "application/json" }, body: Buffer.from(JSON.stringify(value)) };
}
