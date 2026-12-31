// Audit event types (B-013). They mirror AuditEvent in packages/contracts/schemas/vantar-contracts.schema.json
// and the AuditSink interface the gateway pipeline uses (services/runtime-gateway/src/types.ts).

export type AuditCategory =
  | "TOOL_REQUEST"
  | "AUTHORITY_EVALUATION"
  | "POLICY_DECISION"
  | "APPROVAL"
  | "EXECUTION"
  | "EXECUTION_OUTCOME";

export type AuditEventType =
  | "tool.request"
  | "authority.evaluation"
  | "policy.decision"
  | "approval.requested"
  | "approval.resolved"
  | "approval.revalidated"
  | "approval.consumed"
  | "execution.started"
  | "execution.outcome";

export interface AuditEventDraft {
  /** Set only for events a writer may retry. A second append with the same id returns the stored event. */
  eventId?: string;
  eventType: AuditEventType;
  category: AuditCategory;
  requestId: string;
  occurredAt: string;
  agentId: string;
  sessionId: string;
  taskId: string;
  tenantId: string;
  actor: { type: "AGENT" | "SYSTEM" | "HUMAN" | "ADAPTER"; id: string };
  policyVersion?: string;
  payload: Record<string, unknown>;
}

export interface AuditEvent extends AuditEventDraft {
  schemaVersion: "1.0";
  eventId: string;
  sequence: number;
  prevEventHash: string | null;
  eventHash: string;
}

/** Append-only writer. Resolves only when the event is durably written. Any rejection before execution means BLOCK. */
export interface AuditSink {
  append(draft: AuditEventDraft, signal?: AbortSignal): Promise<AuditEvent>;
}

/**
 * Storage the writer and the reader use. The DynamoDB implementation maps it onto the AuditEvent table
 * (partition requestId, sort sequence, index bySession). Tests use createInMemoryAuditTable.
 */
export interface AuditTablePort {
  /** Every event of one request, in sequence order, read with strong consistency. */
  listByRequest(requestId: string, signal?: AbortSignal): Promise<AuditEvent[]>;
  /** Writes only if no item with the same requestId and sequence exists (attribute_not_exists). */
  putIfAbsent(event: AuditEvent, signal?: AbortSignal): Promise<"WRITTEN" | "EXISTS">;
  /** Events of one session in occurredAt order, optionally within [from, to]. At most `limit` events. */
  listBySession(sessionId: string, range: SessionRange, signal?: AbortSignal): Promise<AuditEvent[]>;
}

export interface SessionRange {
  from?: string;
  to?: string;
  limit: number;
}

export interface IdGenerator {
  next(prefix: string): string;
}
