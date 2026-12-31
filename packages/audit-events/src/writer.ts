import { canonicalJson } from "../../grants/src/index.ts";
import { EVENT_TYPES_BY_CATEGORY, computeEventHash } from "./chain.ts";
import type { AuditEvent, AuditEventDraft, AuditSink, AuditTablePort, IdGenerator } from "./types.ts";

// Durable audit writer (B-013). Replaces the gateway's in-memory sink behind the same AuditSink interface.
// Every failure rejects. The gateway turns a rejection before execution into BLOCK (INV-10, SEC-15).

const ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const ACTOR_TYPES = new Set(["AGENT", "SYSTEM", "HUMAN", "ADAPTER"]);
/** Canonical JSON size cap for one payload. DynamoDB allows 400 KB per item; audit payloads are small. */
const MAX_PAYLOAD_BYTES = 16_384;
/** Payload keys that must never reach the audit trail (SEC-16). Digests and ids are allowed. */
const FORBIDDEN_KEY = /token|secret|password|passwd|credential|authorization|cookie|private.?key|client.?assertion/i;
/** Values that look like bearer tokens or JWTs. */
const FORBIDDEN_VALUE = /^bearer\s|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\./i;

export type AuditWriteErrorCode = "INVALID_DRAFT" | "FORBIDDEN_CONTENT" | "CHAIN_CONFLICT" | "ABORTED" | "STORAGE";

/** Fixed code only. The message never holds draft or payload values. */
export class AuditWriteError extends Error {
  readonly code: AuditWriteErrorCode;
  constructor(code: AuditWriteErrorCode) {
    super(code);
    this.name = "AuditWriteError";
    this.code = code;
  }
}

export interface AuditWriterOptions {
  table: AuditTablePort;
  ids: IdGenerator;
  /** Attempts when another writer takes the same sequence number at the same time. Default 5. */
  maxAttempts?: number;
}

function isId(v: unknown): v is string {
  return typeof v === "string" && ID.test(v);
}

/** A function, so the check is repeated after each await (the signal can be aborted meanwhile). */
function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
}

/** Walks the payload. Rejects forbidden keys, token-like strings and anything not plain JSON. */
function assertCleanPayload(value: unknown, depth = 0): void {
  if (depth > 8) throw new AuditWriteError("INVALID_DRAFT");
  if (value === null || typeof value === "boolean" || typeof value === "number") return;
  if (typeof value === "string") {
    if (FORBIDDEN_VALUE.test(value)) throw new AuditWriteError("FORBIDDEN_CONTENT");
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) assertCleanPayload(item, depth + 1);
    return;
  }
  if (isPlainObject(value)) {
    for (const [key, item] of Object.entries(value)) {
      if (FORBIDDEN_KEY.test(key)) throw new AuditWriteError("FORBIDDEN_CONTENT");
      assertCleanPayload(item, depth + 1);
    }
    return;
  }
  throw new AuditWriteError("INVALID_DRAFT");
}

function validateDraft(draft: AuditEventDraft): void {
  if (!isPlainObject(draft)) throw new AuditWriteError("INVALID_DRAFT");
  if (!EVENT_TYPES_BY_CATEGORY[draft.category]?.includes(draft.eventType)) throw new AuditWriteError("INVALID_DRAFT");
  for (const id of [draft.requestId, draft.agentId, draft.sessionId, draft.taskId, draft.tenantId, draft.actor?.id]) {
    if (!isId(id)) throw new AuditWriteError("INVALID_DRAFT");
  }
  if (!ACTOR_TYPES.has(draft.actor.type)) throw new AuditWriteError("INVALID_DRAFT");
  if (typeof draft.occurredAt !== "string" || !TIMESTAMP.test(draft.occurredAt)) throw new AuditWriteError("INVALID_DRAFT");
  if (draft.eventId !== undefined && !isId(draft.eventId)) throw new AuditWriteError("INVALID_DRAFT");
  if (draft.policyVersion !== undefined && !isId(draft.policyVersion)) throw new AuditWriteError("INVALID_DRAFT");
  if (!isPlainObject(draft.payload)) throw new AuditWriteError("INVALID_DRAFT");
  assertCleanPayload(draft.payload);
  // The payload must be in the canonical subset the hash covers (ASCII text, integers), checked before any I/O.
  let canonical: string;
  try {
    canonical = canonicalJson(draft.payload);
  } catch {
    throw new AuditWriteError("INVALID_DRAFT");
  }
  if (Buffer.byteLength(canonical, "utf8") > MAX_PAYLOAD_BYTES) throw new AuditWriteError("INVALID_DRAFT");
}

function sameEvent(stored: AuditEvent, draft: AuditEventDraft): boolean {
  return stored.requestId === draft.requestId && stored.sessionId === draft.sessionId && stored.eventType === draft.eventType;
}

export function createAuditWriter(options: AuditWriterOptions): AuditSink {
  const maxAttempts = options.maxAttempts ?? 5;
  const { table, ids } = options;

  async function append(draft: AuditEventDraft, signal?: AbortSignal): Promise<AuditEvent> {
    validateDraft(draft);
    // One id for every attempt, so a retry after a lost reply finds the event it already wrote.
    const eventId = draft.eventId ?? ids.next("evt");
    if (!isId(eventId)) throw new AuditWriteError("INVALID_DRAFT");
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (isAborted(signal)) throw new AuditWriteError("ABORTED");
      let chain: AuditEvent[];
      try {
        chain = await table.listByRequest(draft.requestId, signal);
      } catch {
        throw new AuditWriteError("STORAGE");
      }
      const existing = chain.find((e) => e.eventId === eventId);
      if (existing !== undefined) {
        if (!sameEvent(existing, draft)) throw new AuditWriteError("CHAIN_CONFLICT");
        return structuredClone(existing);
      }
      const head = chain.at(-1);
      // A chain belongs to one session, and the stored chain must be contiguous before it is extended.
      if (head !== undefined && head.sessionId !== draft.sessionId) throw new AuditWriteError("CHAIN_CONFLICT");
      if (head !== undefined && head.sequence !== chain.length - 1) throw new AuditWriteError("CHAIN_CONFLICT");
      const unsealed: Omit<AuditEvent, "eventHash"> = {
        schemaVersion: "1.0",
        eventId,
        eventType: draft.eventType,
        category: draft.category,
        requestId: draft.requestId,
        sequence: chain.length,
        occurredAt: draft.occurredAt,
        agentId: draft.agentId,
        sessionId: draft.sessionId,
        taskId: draft.taskId,
        tenantId: draft.tenantId,
        actor: { type: draft.actor.type, id: draft.actor.id },
        ...(draft.policyVersion === undefined ? {} : { policyVersion: draft.policyVersion }),
        payload: structuredClone(draft.payload),
        prevEventHash: head?.eventHash ?? null,
      };
      let event: AuditEvent;
      try {
        event = { ...unsealed, eventHash: computeEventHash(unsealed) };
      } catch {
        throw new AuditWriteError("INVALID_DRAFT");
      }
      if (isAborted(signal)) throw new AuditWriteError("ABORTED");
      let result: "WRITTEN" | "EXISTS";
      try {
        result = await table.putIfAbsent(event, signal);
      } catch {
        throw new AuditWriteError("STORAGE");
      }
      if (result === "WRITTEN") return structuredClone(event);
      // Another writer took this sequence number. Read the chain again and retry.
    }
    throw new AuditWriteError("CHAIN_CONFLICT");
  }

  return { append };
}
