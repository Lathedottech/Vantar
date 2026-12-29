/**
 * Quarantine state (A-037). Scope decision U11/D-051 is OPEN. Until the owner decides:
 *  - policy scope SESSION (canary): keyed by sessionId + agentId.
 *  - policy scope TOOL (integrity mismatch): keyed by agentId + toolId, across sessions,
 *    because a changed definition is a property of the tool. The policy file names TOOL as the default proposal.
 * Release is only possible through the separate `QuarantineAdmin` object. Nothing releases automatically.
 *
 * Production note: this store is in-process memory. Lambda instances lose it and do not share it.
 * Production needs persistence and a DynamoDB conditional write (attribute_not_exists) in B-007 so
 * that check-and-record stays atomic across instances.
 */
export type QuarantineScopeName = "TOOL" | "SESSION";
export type QuarantineReason = "CANARY" | "INTEGRITY_MISMATCH" | "POLICY" | "UNKNOWN";
export type QuarantineCtx = { sessionId: string; agentId: string; toolId: string };
export interface QuarantineRecord {
  scope: QuarantineScopeName;
  key: string;
  reason: QuarantineReason;
  sessionId: string;
  agentId: string;
  toolId: string;
}
/** Audit event for the gateway. Plain object, no secrets, no argument values. */
export interface QuarantineAuditEvent {
  type: "QUARANTINE_RECORDED" | "QUARANTINE_RELEASED";
  scope: QuarantineScopeName;
  key: string;
  reasonCode: QuarantineReason | string;
  actorId: string;
}
export type QuarantineFailure = "STORE_FULL" | "AUDIT_FAILED" | "INVALID_INPUT" | "RECORD_ERROR";
export type RecordResult = { ok: true } | { ok: false; reason: QuarantineFailure };
export type CheckAndRecordResult = { alreadyQuarantined: boolean; result: RecordResult };
/** Read and record. Held by the gateway. Has no `release`. */
export interface QuarantineStore {
  isSessionQuarantined(sessionId: string, agentId: string): boolean;
  isToolQuarantined(agentId: string, toolId: string): boolean;
  record(scope: QuarantineScopeName, ctx: QuarantineCtx, reason: QuarantineReason): RecordResult;
  /**
   * One synchronous step: returns whether the scope was already quarantined, then records it.
   * Two simultaneous callers in one process cannot both see "not quarantined".
   * When the store is full the scope is NOT stored; `result` is `{ok:false, reason:"STORE_FULL"}`
   * and the caller must treat the call as blocked.
   */
  checkAndRecord(scope: QuarantineScopeName, ctx: QuarantineCtx, reason: QuarantineReason): CheckAndRecordResult;
  list(): readonly QuarantineRecord[];
}
export type ReleaseResult =
  | { released: true }
  | { released: false; reason: "INVALID_ACTOR" | "INVALID_REASON" | "NOT_FOUND" | "AUDIT_FAILED" };
/** Release authority. Must only be handed to the admin code path. */
export interface QuarantineAdmin {
  release(scope: QuarantineScopeName, ctx: QuarantineCtx, actorId: string, reason: string): ReleaseResult;
}
export interface QuarantineOptions {
  onAudit?: (event: QuarantineAuditEvent) => void;
  maxEntries?: number;
}
export const DEFAULT_MAX_QUARANTINE_ENTRIES = 10000;
const part = (s: string): string => `${s.length}:${s}`;
export const sessionKey = (sessionId: string, agentId: string): string => `S|${part(sessionId)}|${part(agentId)}`;
export const toolKey = (agentId: string, toolId: string): string => `T|${part(agentId)}|${part(toolId)}`;
function keyFor(scope: QuarantineScopeName, c: QuarantineCtx): string {
  return scope === "SESSION" ? sessionKey(c.sessionId, c.agentId) : toolKey(c.agentId, c.toolId);
}
const nonEmpty = (s: unknown): s is string => typeof s === "string" && s.trim() !== "";
/** Returns the store (give this to the gateway) and the admin (release; keep it off the request path). */
export function createInMemoryQuarantine(options: QuarantineOptions = {}): { store: QuarantineStore; admin: QuarantineAdmin } {
  const records = new Map<string, QuarantineRecord>();
  const max = Number.isInteger(options.maxEntries) && (options.maxEntries as number) > 0 ? (options.maxEntries as number) : DEFAULT_MAX_QUARANTINE_ENTRIES;
  const onAudit = options.onAudit;
  const audit = (event: QuarantineAuditEvent): boolean => {
    if (!onAudit) return true;
    try {
      onAudit(event);
      return true;
    } catch (err) {
      void err; // surfaced to the caller as AUDIT_FAILED
      return false;
    }
  };
  function record(scope: QuarantineScopeName, ctx: QuarantineCtx, reason: QuarantineReason): RecordResult {
    if ((scope !== "TOOL" && scope !== "SESSION") || !nonEmpty(ctx?.sessionId) || !nonEmpty(ctx?.agentId) || !nonEmpty(ctx?.toolId)) {
      return { ok: false, reason: "INVALID_INPUT" };
    }
    const key = keyFor(scope, ctx);
    if (records.has(key)) return { ok: true };
    if (records.size >= max) return { ok: false, reason: "STORE_FULL" };
    records.set(key, Object.freeze({ scope, key, reason, sessionId: ctx.sessionId, agentId: ctx.agentId, toolId: ctx.toolId }));
    return audit({ type: "QUARANTINE_RECORDED", scope, key, reasonCode: reason, actorId: "SYSTEM" })
      ? { ok: true }
      : { ok: false, reason: "AUDIT_FAILED" };
  }
  const store: QuarantineStore = {
    isSessionQuarantined: (sessionId, agentId) => records.has(sessionKey(sessionId, agentId)),
    isToolQuarantined: (agentId, toolId) => records.has(toolKey(agentId, toolId)),
    record,
    checkAndRecord(scope, ctx, reason) {
      const already = (scope === "SESSION" || scope === "TOOL") && records.has(keyFor(scope, ctx));
      return { alreadyQuarantined: already, result: record(scope, ctx, reason) };
    },
    list: () => [...records.values()],
  };
  const admin: QuarantineAdmin = {
    release(scope, ctx, actorId, reason) {
      if (!nonEmpty(actorId)) return { released: false, reason: "INVALID_ACTOR" };
      if (!nonEmpty(reason)) return { released: false, reason: "INVALID_REASON" };
      if (scope !== "TOOL" && scope !== "SESSION") return { released: false, reason: "NOT_FOUND" };
      const key = keyFor(scope, ctx);
      if (!records.has(key)) return { released: false, reason: "NOT_FOUND" };
      // Audit first: if the audit cannot be written, the quarantine stays (fail closed).
      if (!audit({ type: "QUARANTINE_RELEASED", scope, key, reasonCode: reason, actorId })) return { released: false, reason: "AUDIT_FAILED" };
      records.delete(key);
      return { released: true };
    },
  };
  return { store, admin };
}
/**
 * Records quarantine from a policy-engine EvaluationDetail (`evaluateDetailed(...).quarantine`).
 * `signals` includes "CANARY" when a canary rule fired. `integrityMismatch` must be set by the caller
 * (from `toolFactsFor`: approved and hash differs). With neither, the reason is UNKNOWN.
 * Never throws. Returns the first failure so the caller can audit it or fail the session.
 */
export function recordQuarantine(
  store: QuarantineStore,
  ctx: QuarantineCtx,
  detail: { quarantine: readonly string[]; signals?: readonly string[]; integrityMismatch?: boolean },
): RecordResult {
  try {
    const reason: QuarantineReason = detail.signals?.includes("CANARY") ? "CANARY" : detail.integrityMismatch === true ? "INTEGRITY_MISMATCH" : "UNKNOWN";
    let failure: RecordResult = { ok: true };
    for (const s of detail.quarantine) {
      if (s === "TOOL" || s === "SESSION") {
        const { result } = store.checkAndRecord(s, ctx, reason);
        if (!result.ok && failure.ok) failure = result;
      }
    }
    return failure;
  } catch (err) {
    void err;
    return { ok: false, reason: "RECORD_ERROR" };
  }
}
