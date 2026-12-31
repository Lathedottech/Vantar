import { createHash } from "node:crypto";
import { canonicalJson } from "../../grants/src/index.ts";
import type { AuditCategory, AuditEvent, AuditEventType } from "./types.ts";

// Hash chain and order checks (B-013, SEC-15). Pure: no clock, no I/O.

export const EVENT_TYPES_BY_CATEGORY: Readonly<Record<AuditCategory, readonly AuditEventType[]>> = {
  TOOL_REQUEST: ["tool.request"],
  AUTHORITY_EVALUATION: ["authority.evaluation"],
  POLICY_DECISION: ["policy.decision"],
  APPROVAL: ["approval.requested", "approval.resolved", "approval.revalidated", "approval.consumed"],
  EXECUTION: ["execution.started"],
  EXECUTION_OUTCOME: ["execution.outcome"],
};

/**
 * eventHash rule from packages/contracts/fixtures/hash-vectors.json: lowercase hex SHA-256 of the canonical
 * JSON of the event without `eventHash` and with `prevEventHash`. Throws outside the canonical subset.
 */
export function computeEventHash(event: Omit<AuditEvent, "eventHash">): string {
  return createHash("sha256").update(canonicalJson(event), "utf8").digest("hex");
}

export type ChainProblem =
  | "EMPTY"
  | "REQUEST_ID"
  | "SESSION_ID"
  | "SEQUENCE"
  | "PREV_HASH"
  | "EVENT_HASH"
  | "CATEGORY"
  | "ORDER";

/** CLOSED: the request ended (BLOCK decision or execution outcome). OPEN: it can still grow. */
export type ChainState = "OPEN" | "CLOSED";

export type ChainReport =
  | { ok: true; events: number; state: ChainState; decision?: string }
  | { ok: false; index: number; problem: ChainProblem };

type Stage =
  | "START"
  | "REQUESTED"
  | "EVALUATED"
  | "ALLOWED"
  | "BLOCKED"
  | "APPROVAL_PENDING"
  | "APPROVAL_OPEN"
  | "EXECUTING"
  | "DONE";

/**
 * Order rules, from the gateway pipeline (A-019) and execution-lifecycle.md:
 * tool.request only first, authority.evaluation only right after it, one policy.decision before anything else
 * happens; nothing after BLOCK; approval events only after REQUIRE_APPROVAL; execution.started only after ALLOW
 * or a consumed approval; execution.outcome only right after execution.started; nothing after the outcome.
 */
function step(stage: Stage, event: AuditEvent): Stage | undefined {
  switch (event.eventType) {
    case "tool.request":
      return stage === "START" ? "REQUESTED" : undefined;
    case "authority.evaluation":
      return stage === "REQUESTED" ? "EVALUATED" : undefined;
    case "policy.decision": {
      if (stage !== "START" && stage !== "REQUESTED" && stage !== "EVALUATED") return undefined;
      const decision = event.payload["decision"];
      if (decision === "BLOCK") return "BLOCKED";
      if (decision === "ALLOW") return "ALLOWED";
      if (decision === "REQUIRE_APPROVAL") return "APPROVAL_PENDING";
      return undefined;
    }
    case "approval.requested":
      return stage === "APPROVAL_PENDING" ? "APPROVAL_OPEN" : undefined;
    case "approval.resolved": {
      if (stage !== "APPROVAL_OPEN") return undefined;
      const outcome = event.payload["outcome"];
      // A rejected or expired approval ends the request; an approved one waits for revalidation.
      return outcome === "REJECTED" || outcome === "EXPIRED" ? "DONE" : "APPROVAL_OPEN";
    }
    case "approval.revalidated":
      return stage === "APPROVAL_OPEN" ? "APPROVAL_OPEN" : undefined;
    case "approval.consumed":
      return stage === "APPROVAL_OPEN" ? "ALLOWED" : undefined;
    case "execution.started":
      return stage === "ALLOWED" ? "EXECUTING" : undefined;
    case "execution.outcome":
      return stage === "EXECUTING" ? "DONE" : undefined;
    default: {
      const unknownType: never = event.eventType;
      void unknownType;
      return undefined;
    }
  }
}

/**
 * Verifies one request's events, given in sequence order. Detects a changed event (hash), a removed or
 * reordered event (sequence, previous hash), an event of another request or session, and an order the
 * pipeline never produces (for example an execution after BLOCK). Never throws.
 * A removed tail cannot be told apart from a request that has not finished: the report says OPEN.
 */
export function verifyChain(events: readonly AuditEvent[]): ChainReport {
  const first = events[0];
  if (first === undefined) return { ok: false, index: 0, problem: "EMPTY" };
  let prev: string | null = null;
  let stage: Stage = "START";
  let decision: string | undefined;
  for (const [index, event] of events.entries()) {
    try {
      if (event.requestId !== first.requestId) return { ok: false, index, problem: "REQUEST_ID" };
      if (event.sessionId !== first.sessionId) return { ok: false, index, problem: "SESSION_ID" };
      if (event.sequence !== index) return { ok: false, index, problem: "SEQUENCE" };
      if (event.prevEventHash !== prev) return { ok: false, index, problem: "PREV_HASH" };
      const { eventHash, ...rest } = event;
      if (computeEventHash(rest) !== eventHash) return { ok: false, index, problem: "EVENT_HASH" };
      if (!EVENT_TYPES_BY_CATEGORY[event.category]?.includes(event.eventType)) return { ok: false, index, problem: "CATEGORY" };
      const next = step(stage, event);
      if (next === undefined) return { ok: false, index, problem: "ORDER" };
      if (event.eventType === "policy.decision") decision = String(event.payload["decision"]);
      stage = next;
      prev = eventHash;
    } catch {
      return { ok: false, index, problem: "EVENT_HASH" };
    }
  }
  const state: ChainState = stage === "BLOCKED" || stage === "DONE" ? "CLOSED" : "OPEN";
  return decision === undefined ? { ok: true, events: events.length, state } : { ok: true, events: events.length, state, decision };
}
