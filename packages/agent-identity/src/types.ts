export interface Clock {
  now(): number;
}

export interface RandomSource {
  bytes(length: number): Uint8Array;
}

export interface IdGenerator {
  next(prefix: string): string;
}

export interface Deps {
  clock: Clock;
  random: RandomSource;
  ids: IdGenerator;
}

export type AgentStatus = "ACTIVE" | "DISABLED";

export interface AgentRecord {
  agentId: string;
  status: AgentStatus;
  /** SHA-256 hex of the current token, or null when none is issued or it was revoked. */
  tokenHash: string | null;
}

export interface AgentStore {
  get(agentId: string): AgentRecord | undefined;
  put(record: AgentRecord): void;
  list(): AgentRecord[];
}

export interface Requester {
  upn: string;
  objectId?: string;
}

export interface TicketRecord {
  ticketId: string;
  requester: Requester;
  subject: string;
  body: string;
  assignedAgentId: string;
  status: "OPEN" | "IN_PROGRESS" | "PENDING_APPROVAL" | "RESOLVED" | "ESCALATED";
  createdAt: string;
}

export interface TicketSource {
  /** Tickets assigned to the agent, in assignment order. */
  listAssigned(agentId: string): TicketRecord[];
}

export type CloseReason = "COMPLETE" | "ESCALATED" | "BLOCKED" | "TIMEOUT" | "PENDING_APPROVAL";
export type SessionStatus = "OPEN" | "PENDING_APPROVAL" | "CLOSED";

export interface DelegatedIdentity {
  upn: string;
  objectId?: string;
  assertedBy: "vantar-ticket-registry";
}

export interface SessionRecord {
  sessionId: string;
  /** SHA-256 hex of the session token. */
  tokenHash: string;
  agentId: string;
  /** Agent token hash at creation; the session dies if the agent token changes. */
  agentTokenHash: string;
  ticketId: string;
  delegatedIdentity: DelegatedIdentity;
  createdAt: number;
  expiresAt: number;
  status: SessionStatus;
  closeReason?: CloseReason;
}

export interface SessionStore {
  get(sessionId: string): SessionRecord | undefined;
  put(record: SessionRecord): void;
  list(): SessionRecord[];
}

export interface AgentSessionResponse {
  sessionId: string;
  sessionToken: string;
  ticketId: string;
  expiresAt: string;
}

export type SessionValidation =
  | { ok: true; session: SessionRecord }
  | { ok: false; code: "SESSION_INVALID" };

export interface SessionContext {
  sessionId: string;
  agentId: string;
  ticketId: string;
  delegatedIdentity: DelegatedIdentity;
}
