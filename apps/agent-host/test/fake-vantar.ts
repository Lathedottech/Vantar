import {
  AgentRegistry,
  FixtureTicketSource,
  InMemoryAgentStore,
  InMemorySessionStore,
  SessionService,
  type TicketRecord,
} from "../../../packages/agent-identity/src/index.ts";
import { loadDefaultToolRegistry } from "../../../packages/tool-registry/src/index.ts";
import { createMcpHandler, type ToolCallRequest } from "../../../services/mcp-server/src/index.ts";
import type { RunSlot } from "../src/active-run.ts";
import { createForwarder } from "../src/forwarder.ts";
import type { RunLauncher } from "../src/launcher.ts";

export const AGENT_ID = "claw-sd-01";
export const BASE = "https://vantar.test";
/** Test-only link caller token (not a secret). */
export const LINK_TOKEN = "l".repeat(40);

export function ticket(id: string, upn: string): TicketRecord {
  return { ticketId: id, requester: { upn }, subject: "s", body: "b", assignedAgentId: AGENT_ID, status: "OPEN", createdAt: "2026-12-20T09:00:00Z" };
}

/**
 * In-process Vantar for tests: real A-013 sessions, the real C-029 MCP handler, and a scripted
 * pipeline in place of A-019. Records every request so tests can check which credential went where.
 */
export function fakeVantar(
  tickets: TicketRecord[] = [ticket("T-1", "alex@acme.test"), ticket("T-2", "bob@acme.test")],
  options: { realTime?: boolean; randomBytes?: (n: number) => Uint8Array } = {},
) {
  let offset = 0;
  let fixed = Date.UTC(2026, 11, 20, 10, 0, 0);
  const now = () => (options.realTime ? Date.now() + offset : fixed);
  let seed = 0;
  let ids = 0;
  const deps = {
    clock: { now },
    random: { bytes: options.randomBytes ?? ((n: number) => Uint8Array.from({ length: n }, (_, i) => (++seed * 37 + i * 11) % 256)) },
    ids: { next: (p: string) => `${p}-${++ids}` },
  };
  const agents = new AgentRegistry(new InMemoryAgentStore(), deps);
  agents.registerAgent(AGENT_ID);
  const agentToken = agents.issueAgentToken(AGENT_ID);
  const sessionStore = new InMemorySessionStore();
  const sessions = new SessionService(agents, sessionStore, new FixtureTicketSource(tickets), deps);

  const requests: { path: string; authorization: string | null }[] = [];
  const reports: { sessionId: string; status: string; reportText: string }[] = [];
  const closes: { sessionId: string; reason: string }[] = [];
  const pipelineCalls: ToolCallRequest[] = [];
  let approvalState = "PENDING_APPROVAL";

  const mcp = createMcpHandler({
    registry: loadDefaultToolRegistry(),
    sessions: { isValid: async (t) => sessions.validateSession(t).ok },
    pipeline: {
      async handleToolCall(r) {
        pipelineCalls.push(r);
        const base = { requestId: r.requestId, decisionId: `dec-${pipelineCalls.length}` };
        if (!sessions.validateSession(r.sessionToken).ok) return { ...base, decision: "BLOCK", state: "BLOCKED", reasonCode: "SESSION_INVALID" };
        if (r.operation === "intune.device.wipe") return { ...base, decision: "REQUIRE_APPROVAL", state: "PENDING_APPROVAL", approvalId: "apr-1", retryAfterSeconds: 30 };
        if (r.operation === "approval.status") {
          return approvalState === "PENDING_APPROVAL"
            ? { ...base, decision: "REQUIRE_APPROVAL", state: "PENDING_APPROVAL", approvalId: "apr-1", retryAfterSeconds: 30 }
            : { ...base, decision: "ALLOW", state: approvalState, approvalId: "apr-1", mode: "dry-run", outcome: "ACCEPTED" };
        }
        return { ...base, decision: "ALLOW", state: "COMPLETED", data: { ok: true } };
      },
    },
  });

  const json = (status: number, body?: unknown) =>
    new Response(body === undefined ? null : JSON.stringify(body), { status, headers: body === undefined ? {} : { "content-type": "application/json" } });

  const fetchImpl = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    if (url.origin !== BASE) throw new Error(`unexpected host ${url.origin}`);
    const headers = new Headers(init.headers);
    const authorization = headers.get("authorization");
    requests.push({ path: url.pathname, authorization });
    const token = authorization?.replace(/^Bearer /, "") ?? "";
    const body = init.body === undefined || init.body === null ? "" : Buffer.from(init.body as Uint8Array | string).toString("utf8");

    if (url.pathname === "/mcp") {
      const out = await mcp({ method: "POST", path: "/mcp", headers: Object.fromEntries(headers.entries()), body });
      return new Response(out.body === "" ? null : out.body, { status: out.status, headers: out.headers });
    }
    if (url.pathname === "/agent/sessions") {
      const agent = agents.authenticate(token);
      if (!agent) return json(401);
      if (JSON.parse(body).agentId !== agent.agentId) return json(403);
      const s = sessions.createSession(token);
      return s ? json(201, s) : json(204);
    }
    const close = /^\/agent\/sessions\/([^/]+)\/close$/.exec(url.pathname);
    if (close) {
      const agent = agents.authenticate(token);
      const record = sessionStore.get(close[1]);
      if (!agent || !record || record.agentId !== agent.agentId) return json(401);
      const reason = JSON.parse(body).reason;
      closes.push({ sessionId: close[1], reason });
      return sessions.closeSession(close[1], reason) ? json(200, {}) : json(409);
    }
    if (url.pathname === "/agent/reports") {
      const v = sessions.validateSession(token);
      const report = JSON.parse(body);
      if (!v.ok || v.session.sessionId !== report.sessionId) return json(401);
      reports.push(report);
      return json(201, {});
    }
    return json(404);
  }) as typeof fetch;

  return {
    fetch: fetchImpl,
    agentToken,
    requests,
    reports,
    closes,
    pipelineCalls,
    sessionStore,
    isSessionValid: (t: string) => sessions.validateSession(t).ok,
    now,
    advance: (ms: number) => void (options.realTime ? (offset += ms) : (fixed += ms)),
    setApprovalState: (s: string) => void (approvalState = s),
  };
}

export type McpCall = (method: string, params?: unknown, extraHeaders?: Record<string, string>) => Promise<{ status: number; body: string; json: any }>;

/**
 * Plays OpenClaw: the script calls tools through the forwarder exactly as OpenClaw's MCP client
 * would (no Vantar credential) and returns the agent's final text.
 */
export function scriptedOpenClaw(forward: ReturnType<typeof createForwarder>, script: (mcp: McpCall, input: { ticketId: string; resume: boolean; signal: AbortSignal }) => Promise<string>) {
  const inputs: { ticketId: string; sessionKey: string; resume: boolean }[] = [];
  const seen: string[] = [];
  let id = 0;
  const mcp: McpCall = async (method, params, extraHeaders = {}) => {
    const res = await forward({
      method: "POST",
      path: "/mcp",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${LINK_TOKEN}`, ...extraHeaders },
      body: Buffer.from(JSON.stringify({ jsonrpc: "2.0", id: ++id, method, ...(params === undefined ? {} : { params }) })),
    });
    const body = Buffer.from(res.body).toString("utf8");
    seen.push(body, JSON.stringify(res.headers));
    return { status: res.status, body, json: body ? JSON.parse(body) : null };
  };
  const launcher: RunLauncher = {
    async run(input) {
      inputs.push({ ticketId: input.ticketId, sessionKey: input.sessionKey, resume: input.resume });
      seen.push(JSON.stringify(input));
      return script(mcp, input);
    },
  };
  return { launcher, inputs, seen, mcp };
}

export function forwarderFor(vantar: ReturnType<typeof fakeVantar>, slot: RunSlot) {
  return createForwarder({ vantarMcpUrl: `${BASE}/mcp`, slot, callerToken: LINK_TOKEN, fetch: vantar.fetch });
}
