import { isId } from "./shapes.ts";
import type { ApprovalStore, CreateApprovalResult, PendingApprovalRecord } from "./types.ts";

export interface InMemoryApprovalStore extends ApprovalStore {
  get(approvalId: string): PendingApprovalRecord | undefined;
  list(): readonly PendingApprovalRecord[];
}

/** Test and local implementation. One approval per approvalId and per requestId. B-032 replaces it. */
export function createInMemoryApprovalStore(): InMemoryApprovalStore {
  const byId = new Map<string, PendingApprovalRecord>();
  const requests = new Set<string>();
  return {
    create(record: PendingApprovalRecord): Promise<CreateApprovalResult> {
      try {
        if (record.status !== "PENDING" || record.version !== 1 || !isId(record.approvalId) || !isId(record.requestId)) {
          return Promise.resolve({ ok: false, reason: "STORE_ERROR" });
        }
        if (byId.has(record.approvalId) || requests.has(record.requestId)) return Promise.resolve({ ok: false, reason: "DUPLICATE" });
        byId.set(record.approvalId, structuredClone(record));
        requests.add(record.requestId);
        return Promise.resolve({ ok: true });
      } catch {
        return Promise.resolve({ ok: false, reason: "STORE_ERROR" });
      }
    },
    get: (approvalId) => {
      const r = byId.get(approvalId);
      return r === undefined ? undefined : structuredClone(r);
    },
    list: () => [...byId.values()].map((r) => structuredClone(r)),
  };
}
