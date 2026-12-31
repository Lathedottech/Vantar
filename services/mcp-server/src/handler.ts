import { randomUUID } from "node:crypto";
import type { ToolRegistry } from "../../../packages/tool-registry/src/index.ts";
import { failedResult, isErrorState, isVantarToolResult } from "./result.ts";
import type { GatewayPipeline, HttpRequest, HttpResponse, SessionVerifier, VantarToolResult } from "./types.ts";

/** MCP revisions this server accepts. The newest is offered when the client asks for another. */
export const SUPPORTED_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"] as const;
export const MCP_PATH = "/mcp";
export const DEFAULT_LIMITS = { maxRequestBytes: 64 * 1024, maxResultBytes: 256 * 1024 };

/** JSON-RPC 2.0 error codes. */
const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;

const SESSION_TOKEN = /^vst_[A-Za-z0-9_-]{43}$/;

export interface McpHandlerOptions {
  registry: ToolRegistry;
  sessions: SessionVerifier;
  pipeline: GatewayPipeline;
  serverVersion?: string;
  limits?: Partial<typeof DEFAULT_LIMITS>;
  newRequestId?: () => string;
  /** Receives internal errors for operational logs. Must not log argument values or tokens. */
  onInternalError?: (stage: string, error: unknown) => void;
}

type JsonRpcId = string | number;
type Message = { jsonrpc: "2.0"; id?: JsonRpcId; method?: string; params?: unknown; result?: unknown; error?: unknown };

/**
 * Transport-agnostic MCP Streamable HTTP handler (JSON responses only, stateless, no SSE).
 * It never throws: every failure becomes an HTTP error, a JSON-RPC error or a FAILED tool result.
 */
export function createMcpHandler(options: McpHandlerOptions): (request: HttpRequest) => Promise<HttpResponse> {
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const newRequestId = options.newRequestId ?? (() => `req-${randomUUID()}`);
  const report = options.onInternalError ?? (() => {});
  const serverInfo = { name: "vantar", version: options.serverVersion ?? options.registry.manifestVersion };

  return async function handle(request: HttpRequest): Promise<HttpResponse> {
    try {
      return await route(request);
    } catch (error) {
      report("handler", error);
      return rpcError(null, INTERNAL_ERROR, "Internal error", 500);
    }
  };

  async function route(request: HttpRequest): Promise<HttpResponse> {
    if (request.path !== MCP_PATH) return plain(404);
    // Stateless server: no server-initiated stream (GET) and no session to delete (DELETE).
    if (request.method !== "POST") return { ...plain(405), headers: { ...plain(405).headers, allow: "POST" } };
    // Only server-to-server callers (vantar-link). A browser Origin is refused (DNS rebinding).
    if (request.headers.origin !== undefined) return plain(403);

    const token = bearerToken(request.headers.authorization);
    if (!token) return plain(401);
    if (!/^application\/json\s*(;|$)/i.test(request.headers["content-type"] ?? "")) return plain(415);
    if (Buffer.byteLength(request.body, "utf8") > limits.maxRequestBytes) return plain(413);
    const version = request.headers["mcp-protocol-version"];
    if (version !== undefined && !(SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(version)) {
      return rpcError(null, INVALID_REQUEST, "Unsupported protocol version", 400);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(request.body);
    } catch {
      return rpcError(null, PARSE_ERROR, "Parse error", 400);
    }
    const message = asMessage(parsed);
    if (!message) return rpcError(null, INVALID_REQUEST, "Invalid request", 400);

    // Notifications and responses from the client need no answer.
    if (message.id === undefined) return plain(202);

    if (!(await options.sessions.isValid(token))) return plain(401);

    switch (message.method) {
      case "initialize":
        return rpcResult(message.id, initializeResult(message.params));
      case "ping":
        return rpcResult(message.id, {});
      case "tools/list":
        return rpcResult(message.id, { tools: options.registry.tools.map((t) => t.definition) });
      case "tools/call":
        return callTool(message.id, message.params, token);
      default:
        return rpcError(message.id, METHOD_NOT_FOUND, "Method not found");
    }
  }

  function initializeResult(params: unknown) {
    const requested = isRecord(params) ? params.protocolVersion : undefined;
    const protocolVersion = typeof requested === "string" && (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
      ? requested
      : SUPPORTED_PROTOCOL_VERSIONS[0];
    // No `instructions`: the server sends the model no free text beyond the approved definitions.
    return { protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo };
  }

  async function callTool(id: JsonRpcId, params: unknown, token: string): Promise<HttpResponse> {
    if (!isRecord(params) || Object.keys(params).some((k) => k !== "name" && k !== "arguments" && k !== "_meta")) {
      return rpcError(id, INVALID_PARAMS, "Invalid params");
    }
    const tool = typeof params.name === "string" ? options.registry.get(params.name) : undefined;
    if (!tool) return rpcError(id, INVALID_PARAMS, "Unknown tool");

    const requestId = newRequestId();
    const check = options.registry.checkCall(tool.name, params.arguments);
    if (!check.ok) return toolResult(id, failedResult(requestId, "INVALID_ARGUMENTS"));

    let result: VantarToolResult;
    try {
      const answer = await options.pipeline.handleToolCall({
        requestId,
        sessionToken: token,
        toolId: tool.toolId,
        operation: tool.operationId,
        arguments: (params.arguments ?? {}) as Record<string, unknown>,
        presentedDefinitionHash: tool.definitionHash,
      });
      if (!isVantarToolResult(answer) || answer.requestId !== requestId) {
        report("pipeline-result", new Error("pipeline returned an invalid VantarToolResult"));
        result = failedResult(requestId, "INTERNAL");
      } else {
        result = answer;
      }
    } catch (error) {
      report("pipeline", error);
      result = failedResult(requestId, "INTERNAL");
    }

    const response = toolResult(id, result);
    if (Buffer.byteLength(response.body, "utf8") > limits.maxResultBytes) {
      report("result-size", new Error("tool result exceeds maxResultBytes"));
      return toolResult(id, failedResult(requestId, "INTERNAL"));
    }
    return response;
  }
}

function toolResult(id: JsonRpcId, result: VantarToolResult): HttpResponse {
  return rpcResult(id, {
    content: [{ type: "text", text: JSON.stringify(result) }],
    structuredContent: result,
    isError: isErrorState(result.state),
  });
}

function asMessage(value: unknown): Message | null {
  // Batches (arrays) are not part of MCP since 2025-06-18 and are refused.
  if (!isRecord(value) || value.jsonrpc !== "2.0") return null;
  const hasId = Object.hasOwn(value, "id");
  if (hasId && !(typeof value.id === "string" || (typeof value.id === "number" && Number.isInteger(value.id)))) return null;
  if (typeof value.method === "string") {
    if (value.params !== undefined && !isRecord(value.params)) return null;
    return value as Message;
  }
  // A response from the client (to a server request): only valid with an id; it is acknowledged and ignored.
  if (hasId && (Object.hasOwn(value, "result") || Object.hasOwn(value, "error"))) return { jsonrpc: "2.0" };
  return null;
}

function bearerToken(header: string | undefined): string | null {
  const match = /^Bearer (\S+)$/.exec(header ?? "");
  return match && SESSION_TOKEN.test(match[1]) ? match[1] : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const JSON_HEADERS = { "content-type": "application/json", "cache-control": "no-store" };

function rpcResult(id: JsonRpcId, result: unknown): HttpResponse {
  return { status: 200, headers: { ...JSON_HEADERS }, body: JSON.stringify({ jsonrpc: "2.0", id, result }) };
}

function rpcError(id: JsonRpcId | null, code: number, message: string, status = 200): HttpResponse {
  return { status, headers: { ...JSON_HEADERS }, body: JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }) };
}

function plain(status: number): HttpResponse {
  return { status, headers: { "cache-control": "no-store" }, body: "" };
}
