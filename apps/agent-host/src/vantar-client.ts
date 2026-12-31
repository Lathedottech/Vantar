/**
 * Client for the Vantar agent routes (api-contracts section 3). Holds the agent token;
 * sends it only on /agent/sessions routes and only to the configured gateway.
 */

export type CloseReason = "COMPLETE" | "ESCALATED" | "BLOCKED" | "TIMEOUT" | "PENDING_APPROVAL";
export type ReportStatus = "COMPLETE" | "PENDING_APPROVAL" | "BLOCKED" | "ESCALATE";

export interface AgentSession {
  sessionId: string;
  sessionToken: string;
  ticketId: string;
  /** Epoch milliseconds. */
  expiresAt: number;
}

export type Fetch = typeof fetch;

const ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/;
const SESSION_TOKEN = /^vst_[A-Za-z0-9_-]{43}$/;
export const REPORT_MAX_CHARS = 20_000;
const TIMEOUT_MS = 15_000;

export class VantarClient {
  #base: string;
  #agentId: string;
  #agentToken: string;
  #fetch: Fetch;

  constructor(baseUrl: string, agentId: string, agentToken: string, fetchImpl: Fetch = fetch) {
    this.#base = baseUrl;
    this.#agentId = agentId;
    this.#agentToken = agentToken;
    this.#fetch = fetchImpl;
  }

  /** Next assigned ticket as a new session, or null when there is no work (204). */
  async createSession(): Promise<AgentSession | null> {
    const res = await this.#post("/agent/sessions", this.#agentToken, { agentId: this.#agentId });
    if (res.status === 204) return null;
    if (res.status !== 201) throw new Error(`POST /agent/sessions returned ${res.status}`);
    const body = (await res.json()) as Record<string, unknown>;
    const expiresAt = typeof body.expiresAt === "string" ? Date.parse(body.expiresAt) : Number.NaN;
    if (
      typeof body.sessionId !== "string" || !ID.test(body.sessionId) ||
      typeof body.ticketId !== "string" || !ID.test(body.ticketId) ||
      typeof body.sessionToken !== "string" || !SESSION_TOKEN.test(body.sessionToken) ||
      !Number.isFinite(expiresAt)
    ) {
      throw new Error("POST /agent/sessions returned an invalid session");
    }
    return { sessionId: body.sessionId, sessionToken: body.sessionToken, ticketId: body.ticketId, expiresAt };
  }

  async closeSession(sessionId: string, reason: CloseReason): Promise<void> {
    if (!ID.test(sessionId)) throw new Error("invalid sessionId");
    const res = await this.#post(`/agent/sessions/${encodeURIComponent(sessionId)}/close`, this.#agentToken, { reason });
    if (!res.ok) throw new Error(`POST /agent/sessions/{id}/close returned ${res.status}`);
  }

  /** Stores the agent's final report. The text is untrusted and is only truncated, never edited. */
  async postReport(session: AgentSession, status: ReportStatus, reportText: string): Promise<void> {
    const res = await this.#post("/agent/reports", session.sessionToken, {
      sessionId: session.sessionId,
      status,
      reportText: reportText.slice(0, REPORT_MAX_CHARS),
    });
    if (!res.ok) throw new Error(`POST /agent/reports returned ${res.status}`);
  }

  #post(path: string, token: string, body: unknown): Promise<Response> {
    return this.#fetch(this.#base + path, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  }
}
