import type { RequestRegistry } from "./types.ts";

export const DEFAULT_MAX_REQUEST_IDS = 100_000;

/**
 * Test and local implementation. A request id can be reserved once, by one session, ever (until restart).
 * The check and the insert run in one synchronous step, so concurrent callers get one `true`.
 * When the registry holds `maxEntries` ids it refuses every new id (fail closed). B-010 replaces it with
 * a shared store that expires ids with the session.
 */
export function createInMemoryRequestRegistry(options: { maxEntries?: number } = {}): RequestRegistry {
  const max = options.maxEntries ?? DEFAULT_MAX_REQUEST_IDS;
  const reserved = new Map<string, string>();
  return {
    reserve(sessionId: string, requestId: string): boolean {
      if (typeof sessionId !== "string" || typeof requestId !== "string" || sessionId.length === 0 || requestId.length === 0) return false;
      if (reserved.has(requestId)) return false;
      if (!Number.isInteger(max) || max < 1 || reserved.size >= max) return false;
      reserved.set(requestId, sessionId);
      return true;
    },
  };
}
