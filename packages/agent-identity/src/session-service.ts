import { AgentRegistry } from "./agent-registry.ts";
import { SESSION_TOKEN_PREFIX, hashesEqual, hashToken, isWellFormedToken, newToken } from "./tokens.ts";
import type {
  AgentSessionResponse,
  CloseReason,
  Deps,
  SessionContext,
  SessionRecord,
  SessionStore,
  SessionValidation,
  TicketRecord,
  TicketSource,
} from "./types.ts";

export const DEFAULT_SESSION_TTL_SECONDS = 900;
const CLOSE_REASONS: readonly string[] = ["COMPLETE", "ESCALATED", "BLOCKED", "TIMEOUT", "PENDING_APPROVAL"];
const INVALID = { ok: false, code: "SESSION_INVALID" } as const;

export interface SessionServiceConfig {
  sessionTtlSeconds?: number;
}

/**
 * Builds the session context from server-held data only. Any other fields on the
 * caller's input (ticket, identity, upn, ...) are never read.
 */
export function buildSessionContext(session: SessionRecord): SessionContext {
  return {
    sessionId: session.sessionId,
    agentId: session.agentId,
    ticketId: session.ticketId,
    delegatedIdentity: { ...session.delegatedIdentity },
  };
}

export class SessionService {
  #agents: AgentRegistry;
  #sessions: SessionStore;
  #tickets: TicketSource;
  #deps: Deps;
  #ttlMs: number;

  constructor(agents: AgentRegistry, sessions: SessionStore, tickets: TicketSource, deps: Deps, config: SessionServiceConfig = {}) {
    this.#agents = agents;
    this.#sessions = sessions;
    this.#tickets = tickets;
    this.#deps = deps;
    this.#ttlMs = (config.sessionTtlSeconds ?? DEFAULT_SESSION_TTL_SECONDS) * 1000;
  }

  /**
   * The caller supplies only its agent token. Ticket and identity come from the ticket source.
   * Returns null for an invalid token or when no ticket is assigned.
   */
  createSession(agentToken: unknown): AgentSessionResponse | null {
    const agent = this.#agents.authenticate(agentToken);
    if (!agent || agent.tokenHash === null) return null;
    const all = this.#sessions.list();
    const ticket = this.#tickets
      .listAssigned(agent.agentId)
      .find((t) => t.assignedAgentId === agent.agentId && this.#isPickable(t, all));
    if (!ticket) return null;

    const now = this.#deps.clock.now();
    const token = newToken(SESSION_TOKEN_PREFIX, this.#deps);
    const record: SessionRecord = {
      sessionId: this.#deps.ids.next("ses"),
      tokenHash: hashToken(token),
      agentId: agent.agentId,
      agentTokenHash: agent.tokenHash,
      ticketId: ticket.ticketId,
      delegatedIdentity: {
        upn: ticket.requester.upn,
        ...(ticket.requester.objectId !== undefined ? { objectId: ticket.requester.objectId } : {}),
        assertedBy: "vantar-ticket-registry",
      },
      createdAt: now,
      expiresAt: now + this.#ttlMs,
      status: "OPEN",
    };
    this.#sessions.put(record);
    return {
      sessionId: record.sessionId,
      sessionToken: token,
      ticketId: record.ticketId,
      expiresAt: new Date(record.expiresAt).toISOString(),
    };
  }

  #isPickable(t: TicketRecord, sessions: SessionRecord[]): boolean {
    if (t.status !== "OPEN" && t.status !== "IN_PROGRESS") return false;
    return !sessions.some(
      (s) =>
        s.ticketId === t.ticketId &&
        (s.status !== "CLOSED" || s.closeReason === "COMPLETE" || s.closeReason === "ESCALATED"),
    );
  }

  /** PENDING_APPROVAL keeps the session resumable until it expires. Other reasons close it. */
  closeSession(sessionId: string, reason: CloseReason): boolean {
    if (!CLOSE_REASONS.includes(reason)) return false;
    const s = this.#sessions.get(sessionId);
    if (!s || s.status === "CLOSED") return false;
    this.#sessions.put(
      reason === "PENDING_APPROVAL"
        ? { ...s, status: "PENDING_APPROVAL", closeReason: reason }
        : { ...s, status: "CLOSED", closeReason: reason },
    );
    return true;
  }

  /** Fails closed: any bad input or internal error yields SESSION_INVALID. */
  validateSession(sessionToken: unknown, ticketId?: unknown): SessionValidation {
    try {
      if (!isWellFormedToken(sessionToken, SESSION_TOKEN_PREFIX)) return INVALID;
      const presented = hashToken(sessionToken);
      let found: SessionRecord | null = null;
      for (const s of this.#sessions.list()) {
        if (hashesEqual(s.tokenHash, presented)) found = s;
      }
      if (!found) return INVALID;
      if (found.status === "CLOSED") return INVALID;
      if (this.#deps.clock.now() >= found.expiresAt) return INVALID;
      const agent = this.#agents.get(found.agentId);
      if (!agent || agent.status !== "ACTIVE" || agent.tokenHash === null) return INVALID;
      if (!hashesEqual(agent.tokenHash, found.agentTokenHash)) return INVALID;
      if (ticketId !== undefined && ticketId !== found.ticketId) return INVALID;
      return { ok: true, session: found };
    } catch {
      return INVALID;
    }
  }
}
