import { createHash } from "node:crypto";
import { canonicalJson } from "../../../packages/grants/src/index.ts";
import { isId } from "./shapes.ts";
import type { AuditCategory, AuditEvent, AuditEventDraft, AuditEventType, AuditSink, IdGenerator } from "./types.ts";

const EVENT_TYPES_BY_CATEGORY: Readonly<Record<AuditCategory, readonly AuditEventType[]>> = {
  TOOL_REQUEST: ["tool.request"],
  AUTHORITY_EVALUATION: ["authority.evaluation"],
  POLICY_DECISION: ["policy.decision"],
  APPROVAL: ["approval.requested", "approval.resolved", "approval.revalidated", "approval.consumed"],
  EXECUTION: ["execution.started"],
  EXECUTION_OUTCOME: ["execution.outcome"],
};

/**
 * eventHash rule from packages/contracts/fixtures/hash-vectors.json: lowercase hex SHA-256 of the
 * canonical JSON of the event without `eventHash` and with `prevEventHash`. Throws when the event
 * is outside the canonical subset (non-ASCII text, non-integer numbers).
 */
export function computeEventHash(event: Omit<AuditEvent, "eventHash">): string {
  return createHash("sha256").update(canonicalJson(event), "utf8").digest("hex");
}

export type ChainCheck = { ok: true } | { ok: false; index: number; reason: "SEQUENCE" | "PREV_HASH" | "EVENT_HASH" | "REQUEST_ID" };

/** Verifies one request's chain: sequence 0,1,2..., first prev is null, each prev is the earlier eventHash, each hash recomputes. */
export function verifyAuditChain(events: readonly AuditEvent[]): ChainCheck {
  let prev: string | null = null;
  for (const [index, event] of events.entries()) {
    try {
      if (event.requestId !== events[0]!.requestId) return { ok: false, index, reason: "REQUEST_ID" };
      if (event.sequence !== index) return { ok: false, index, reason: "SEQUENCE" };
      if (event.prevEventHash !== prev) return { ok: false, index, reason: "PREV_HASH" };
      const { eventHash, ...rest } = event;
      if (computeEventHash(rest) !== eventHash) return { ok: false, index, reason: "EVENT_HASH" };
      prev = eventHash;
    } catch {
      return { ok: false, index, reason: "EVENT_HASH" };
    }
  }
  return { ok: true };
}

export interface InMemoryAuditSink extends AuditSink {
  /** All events in write order. */
  all(): readonly AuditEvent[];
  /** Events of one request in sequence order. */
  forRequest(requestId: string): readonly AuditEvent[];
}

/**
 * Test and local implementation. Keeps one hash chain per requestId. B-013 replaces it.
 * An invalid draft is rejected without changing the chain.
 */
export function createInMemoryAuditSink(deps: { ids: IdGenerator }): InMemoryAuditSink {
  const events: AuditEvent[] = [];
  const heads = new Map<string, { next: number; hash: string; sessionId: string }>();
  const byEventId = new Map<string, AuditEvent>();
  return {
    append(draft: AuditEventDraft): Promise<AuditEvent> {
      try {
        if (!EVENT_TYPES_BY_CATEGORY[draft.category]?.includes(draft.eventType)) throw new Error("category and eventType differ");
        for (const k of [draft.requestId, draft.agentId, draft.sessionId, draft.taskId, draft.tenantId, draft.actor?.id]) {
          if (!isId(k)) throw new Error("invalid envelope field");
        }
        if (draft.eventId !== undefined) {
          if (!isId(draft.eventId)) throw new Error("invalid event id");
          const stored = byEventId.get(draft.eventId);
          if (stored !== undefined) {
            // Idempotent retry: the same event is returned, nothing is written twice.
            if (stored.requestId !== draft.requestId || stored.sessionId !== draft.sessionId || stored.eventType !== draft.eventType) {
              throw new Error("event id reused for a different event");
            }
            return Promise.resolve(structuredClone(stored));
          }
        }
        const head = heads.get(draft.requestId);
        // A chain belongs to one session. Another session must not extend it.
        if (head !== undefined && head.sessionId !== draft.sessionId) throw new Error("request id belongs to another session");
        const eventId = draft.eventId ?? deps.ids.next("evt");
        if (byEventId.has(eventId)) throw new Error("event id in use");
        if (!isId(eventId)) throw new Error("invalid event id");
        const unsealed: Omit<AuditEvent, "eventHash"> = {
          schemaVersion: "1.0",
          eventId,
          eventType: draft.eventType,
          category: draft.category,
          requestId: draft.requestId,
          sequence: head?.next ?? 0,
          occurredAt: draft.occurredAt,
          agentId: draft.agentId,
          sessionId: draft.sessionId,
          taskId: draft.taskId,
          tenantId: draft.tenantId,
          actor: { type: draft.actor.type, id: draft.actor.id },
          ...(draft.policyVersion === undefined ? {} : { policyVersion: draft.policyVersion }),
          payload: structuredClone(draft.payload),
          prevEventHash: head?.hash ?? null,
        };
        const event: AuditEvent = { ...unsealed, eventHash: computeEventHash(unsealed) };
        events.push(event);
        heads.set(draft.requestId, { next: event.sequence + 1, hash: event.eventHash, sessionId: draft.sessionId });
        byEventId.set(event.eventId, event);
        return Promise.resolve(structuredClone(event));
      } catch (err) {
        return Promise.reject(err instanceof Error ? err : new Error("audit append failed"));
      }
    },
    all: () => events.map((e) => structuredClone(e)),
    forRequest: (requestId) => events.filter((e) => e.requestId === requestId).map((e) => structuredClone(e)),
  };
}
