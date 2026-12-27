/**
 * Quarantine state (A-037). Scope decision U11/D-051 is OPEN. Until the owner decides:
 *  - policy scope SESSION (canary): keyed by sessionId + agentId.
 *  - policy scope TOOL (integrity mismatch): keyed by agentId + toolId, across sessions,
 *    because a changed definition is a property of the tool. The policy file names TOOL as the default proposal.
 * Release is only possible through the separate `QuarantineAdmin` object. Nothing releases automatically.
 */
export type QuarantineScopeName = "TOOL" | "SESSION";

export type QuarantineReason = "CANARY" | "INTEGRITY_MISMATCH" | "POLICY";

export interface QuarantineRecord {
  scope: QuarantineScopeName;
  key: string;
  reason: QuarantineReason;
  sessionId: string;
  agentId: string;
  toolId: string;
}

/** Read and record. Held by the gateway. Cannot release. */
export interface QuarantineStore {
  isSessionQuarantined(sessionId: string, agentId: string): boolean;
  isToolQuarantined(agentId: string, toolId: string): boolean;
  quarantine(scope: QuarantineScopeName, ctx: { sessionId: string; agentId: string; toolId: string }, reason: QuarantineReason): void;
  list(): readonly QuarantineRecord[];
}

/** Release authority. Must only be handed to the admin code path. */
export interface QuarantineAdmin {
  release(scope: QuarantineScopeName, ctx: { sessionId: string; agentId: string; toolId: string }, actorId: string): { released: boolean };
}

const part = (s: string): string => `${s.length}:${s}`;
export const sessionKey = (sessionId: string, agentId: string): string => `S|${part(sessionId)}|${part(agentId)}`;
export const toolKey = (agentId: string, toolId: string): string => `T|${part(agentId)}|${part(toolId)}`;

function keyFor(scope: QuarantineScopeName, c: { sessionId: string; agentId: string; toolId: string }): string {
  return scope === "SESSION" ? sessionKey(c.sessionId, c.agentId) : toolKey(c.agentId, c.toolId);
}

export function createInMemoryQuarantine(): { store: QuarantineStore; admin: QuarantineAdmin } {
  const records = new Map<string, QuarantineRecord>();
  const store: QuarantineStore = {
    isSessionQuarantined: (sessionId, agentId) => records.has(sessionKey(sessionId, agentId)),
    isToolQuarantined: (agentId, toolId) => records.has(toolKey(agentId, toolId)),
    quarantine(scope, ctx, reason) {
      const key = keyFor(scope, ctx);
      if (records.has(key)) return;
      records.set(key, Object.freeze({ scope, key, reason, sessionId: ctx.sessionId, agentId: ctx.agentId, toolId: ctx.toolId }));
    },
    list: () => [...records.values()],
  };
  const admin: QuarantineAdmin = {
    release(scope, ctx, actorId) {
      if (typeof actorId !== "string" || actorId.trim() === "") return { released: false };
      return { released: records.delete(keyFor(scope, ctx)) };
    },
  };
  return { store, admin };
}

/**
 * Records quarantine from a policy-engine EvaluationDetail (`evaluateDetailed(...).quarantine`).
 * `signals` includes "CANARY" when a canary rule fired. Never throws.
 */
export function recordQuarantine(
  store: QuarantineStore,
  ctx: { sessionId: string; agentId: string; toolId: string },
  detail: { quarantine: readonly string[]; signals?: readonly string[] },
): void {
  try {
    const reason: QuarantineReason = detail.signals?.includes("CANARY") ? "CANARY" : "INTEGRITY_MISMATCH";
    for (const s of detail.quarantine) {
      if (s === "TOOL" || s === "SESSION") store.quarantine(s, ctx, reason);
    }
  } catch {
    // Recording failed. The current call is already BLOCK; nothing to widen here.
  }
}
