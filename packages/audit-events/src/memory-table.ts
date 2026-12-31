import type { AuditEvent, AuditTablePort, SessionRange } from "./types.ts";

// In-memory AuditTablePort with the DynamoDB semantics the writer relies on: putIfAbsent is a conditional
// put on (requestId, sequence), reads are strongly consistent, items cannot be updated or deleted.
// For tests and local runs. `tamper` exists only so tests can simulate an administrator who bypassed
// the table policy; production code has no such path.

export interface InMemoryAuditTable extends AuditTablePort {
  /** Every stored event, in write order. */
  all(): AuditEvent[];
  readonly tamper: {
    replace(requestId: string, sequence: number, change: (event: AuditEvent) => AuditEvent): void;
    remove(requestId: string, sequence: number): void;
  };
}

export function createInMemoryAuditTable(): InMemoryAuditTable {
  const items = new Map<string, AuditEvent>();
  const order: string[] = [];
  const key = (requestId: string, sequence: number) => `${requestId}\u0000${sequence}`;
  // A macrotask between read and write lets concurrent appends interleave, as they would against DynamoDB.
  const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

  return {
    async listByRequest(requestId) {
      await tick();
      return [...items.values()]
        .filter((e) => e.requestId === requestId)
        .sort((a, b) => a.sequence - b.sequence)
        .map((e) => structuredClone(e));
    },
    async putIfAbsent(event) {
      await tick();
      const k = key(event.requestId, event.sequence);
      if (items.has(k)) return "EXISTS";
      items.set(k, structuredClone(event));
      order.push(k);
      return "WRITTEN";
    },
    async listBySession(sessionId, range: SessionRange) {
      await tick();
      return [...items.values()]
        .filter((e) => e.sessionId === sessionId)
        .filter((e) => (range.from === undefined || e.occurredAt >= range.from) && (range.to === undefined || e.occurredAt <= range.to))
        .sort((a, b) => (a.occurredAt === b.occurredAt ? a.sequence - b.sequence : a.occurredAt < b.occurredAt ? -1 : 1))
        .slice(0, range.limit)
        .map((e) => structuredClone(e));
    },
    all: () => order.map((k) => items.get(k)).filter((e): e is AuditEvent => e !== undefined).map((e) => structuredClone(e)),
    tamper: {
      replace(requestId, sequence, change) {
        const k = key(requestId, sequence);
        const e = items.get(k);
        if (e !== undefined) items.set(k, change(structuredClone(e)));
      },
      remove(requestId, sequence) {
        items.delete(key(requestId, sequence));
      },
    },
  };
}
