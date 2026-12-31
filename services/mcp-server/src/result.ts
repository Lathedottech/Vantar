import type { AgentErrorCode, VantarToolResult } from "./types.ts";

const ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/;

const DECISIONS = ["ALLOW", "REQUIRE_APPROVAL", "BLOCK"];
const STATES = ["COMPLETED", "PENDING_APPROVAL", "BLOCKED", "QUARANTINED", "RETRY_LATER", "FAILED", "REJECTED", "EXPIRED"];
const REASON_CODES = ["TICKET_SCOPE", "NOT_PERMITTED", "TARGET_NOT_ELIGIBLE", "TOOL_INTEGRITY", "SESSION_INVALID"];
const ERROR_CODES = ["UPSTREAM_UNAVAILABLE", "TIMEOUT_OUTCOME_UNKNOWN", "PERMISSION_MISSING", "INVALID_ARGUMENTS", "INTERNAL"];
const MODES = ["live", "dry-run"];
const OUTCOMES = ["ACCEPTED", "OK"];

const FIELDS: Record<string, (v: unknown) => boolean> = {
  requestId: (v) => isId(v),
  decisionId: (v) => isId(v),
  decision: (v) => oneOf(v, DECISIONS),
  state: (v) => oneOf(v, STATES),
  mode: (v) => oneOf(v, MODES),
  data: (v) => isPlainObject(v),
  approvalId: (v) => isId(v),
  retryAfterSeconds: (v) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 86400,
  reasonCode: (v) => oneOf(v, REASON_CODES),
  errorCode: (v) => oneOf(v, ERROR_CODES),
  executedAt: (v) => typeof v === "string" && v.length <= 40 && DATE_TIME.test(v),
  outcome: (v) => oneOf(v, OUTCOMES),
};

/**
 * Strict check of `VantarToolResult` (packages/contracts), including its state rules.
 * Unknown fields are refused, so a pipeline cannot leak an exact policy reason or a
 * Microsoft error body through an extra property.
 */
export function isVantarToolResult(value: unknown): value is VantarToolResult {
  if (!isPlainObject(value)) return false;
  const r = value as Record<string, unknown>;
  for (const [key, v] of Object.entries(r)) {
    const check = FIELDS[key];
    if (!Object.hasOwn(FIELDS, key) || !check(v)) return false;
  }
  for (const key of ["requestId", "decisionId", "decision", "state"]) if (!Object.hasOwn(r, key)) return false;

  const has = (k: string) => Object.hasOwn(r, k);
  switch (r.state) {
    case "BLOCKED":
    case "QUARANTINED":
      return r.decision === "BLOCK" && has("reasonCode");
    case "PENDING_APPROVAL":
      return r.decision === "REQUIRE_APPROVAL" && has("approvalId") && has("retryAfterSeconds");
    case "FAILED":
      return has("errorCode");
    case "RETRY_LATER":
      return has("retryAfterSeconds");
    default:
      return true;
  }
}

/** Placeholder decision id for results produced by this layer without a pipeline decision. */
export const NO_DECISION_ID = "dec-none";

/** Result used when the call never reached a decision, or the pipeline answer was unusable. */
export function failedResult(requestId: string, errorCode: AgentErrorCode): VantarToolResult {
  return { requestId, decisionId: NO_DECISION_ID, decision: "BLOCK", state: "FAILED", errorCode };
}

/** States reported to MCP clients with `isError: true`: refusals and failures. */
export function isErrorState(state: string): boolean {
  return state === "BLOCKED" || state === "QUARANTINED" || state === "FAILED" || state === "RETRY_LATER";
}

function isId(v: unknown): boolean {
  return typeof v === "string" && ID.test(v);
}

function oneOf(v: unknown, values: string[]): boolean {
  return typeof v === "string" && values.includes(v);
}

function isPlainObject(v: unknown): boolean {
  return v !== null && typeof v === "object" && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
}
