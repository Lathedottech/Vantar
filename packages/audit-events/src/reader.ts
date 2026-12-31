import { verifyChain, type ChainReport } from "./chain.ts";
import type { AuditEvent, AuditTablePort } from "./types.ts";

// Read-only audit reader (B-013). Serves listAuditEvents(requestId or sessionId) and getDecision(requestId)
// for the Workspace. It never writes. A request read always comes with its chain report.

const ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
export const MAX_SESSION_EVENTS = 200;

export type ReadResult<T> = { ok: true; value: T } | { ok: false; reason: "INVALID_QUERY" | "STORAGE" };

export interface RequestTrail {
  events: AuditEvent[];
  chain: ChainReport;
}

export interface AuditReader {
  byRequest(requestId: unknown, signal?: AbortSignal): Promise<ReadResult<RequestTrail>>;
  bySession(
    sessionId: unknown,
    range?: { from?: unknown; to?: unknown; limit?: unknown },
    signal?: AbortSignal,
  ): Promise<ReadResult<AuditEvent[]>>;
}

function optionalTimestamp(v: unknown): string | undefined | null {
  if (v === undefined) return undefined;
  return typeof v === "string" && TIMESTAMP.test(v) ? v : null;
}

export function createAuditReader(table: AuditTablePort): AuditReader {
  return {
    async byRequest(requestId, signal) {
      if (typeof requestId !== "string" || !ID.test(requestId)) return { ok: false, reason: "INVALID_QUERY" };
      try {
        const events = await table.listByRequest(requestId, signal);
        return { ok: true, value: { events, chain: verifyChain(events) } };
      } catch {
        return { ok: false, reason: "STORAGE" };
      }
    },
    async bySession(sessionId, range = {}, signal) {
      if (typeof sessionId !== "string" || !ID.test(sessionId)) return { ok: false, reason: "INVALID_QUERY" };
      const from = optionalTimestamp(range.from);
      const to = optionalTimestamp(range.to);
      if (from === null || to === null || (from !== undefined && to !== undefined && from > to)) {
        return { ok: false, reason: "INVALID_QUERY" };
      }
      const limit = range.limit === undefined ? MAX_SESSION_EVENTS : range.limit;
      if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > MAX_SESSION_EVENTS) {
        return { ok: false, reason: "INVALID_QUERY" };
      }
      try {
        const events = await table.listBySession(
          sessionId,
          { ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }), limit },
          signal,
        );
        return { ok: true, value: events.slice(0, limit) };
      } catch {
        return { ok: false, reason: "STORAGE" };
      }
    },
  };
}
