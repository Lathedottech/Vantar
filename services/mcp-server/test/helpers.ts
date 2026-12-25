import { loadDefaultToolRegistry } from "../../../packages/tool-registry/src/index.ts";
import { createMcpHandler, type McpHandlerOptions } from "../src/handler.ts";
import type { GatewayPipeline, HttpRequest, ToolCallRequest } from "../src/types.ts";

export const VALID_TOKEN = "vst_" + "A".repeat(43);
export const EXPIRED_TOKEN = "vst_" + "B".repeat(43);
export const registry = loadDefaultToolRegistry();

export type Answer = (request: ToolCallRequest) => unknown | Promise<unknown>;

/** Stub for A-019. Counts calls so tests can prove a rejected call never reached the pipeline. */
export function countingPipeline(answer: Answer = allowCompleted): GatewayPipeline & { calls: ToolCallRequest[] } {
  const calls: ToolCallRequest[] = [];
  return {
    calls,
    async handleToolCall(request) {
      calls.push(request);
      return answer(request);
    },
  };
}

export const allowCompleted: Answer = (r) => ({ requestId: r.requestId, decisionId: "dec-1", decision: "ALLOW", state: "COMPLETED", mode: "live", data: { ok: true } });

export function setup(answer?: Answer, overrides: Partial<McpHandlerOptions> = {}) {
  const pipeline = countingPipeline(answer);
  const errors: string[] = [];
  let n = 0;
  const handle = createMcpHandler({
    registry,
    pipeline,
    sessions: { isValid: async (token) => token === VALID_TOKEN },
    newRequestId: () => `req-${++n}`,
    onInternalError: (stage) => errors.push(stage),
    ...overrides,
  });
  return { handle, pipeline, errors };
}

export function post(body: unknown, headers: Record<string, string | undefined> = {}): HttpRequest {
  return {
    method: "POST",
    path: "/mcp",
    headers: { "content-type": "application/json", authorization: `Bearer ${VALID_TOKEN}`, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  };
}

export function rpc(method: string, params?: unknown, id: number | string = 1) {
  return { jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) };
}

export function callTool(name: unknown, args?: unknown, id: number | string = 1) {
  return rpc("tools/call", { name, ...(args === undefined ? {} : { arguments: args }) }, id);
}
