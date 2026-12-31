import type { SessionRecord, SessionValidation } from "../../../packages/agent-identity/src/index.ts";
import type { Grant, Signer, UsedGrantStore } from "../../../packages/grants/src/index.ts";
import type { BuilderDeps } from "../../authority-engine/src/context-builder.ts";
import type { PolicySet } from "../../policy-engine/src/index.ts";
import type { QuarantineStore, PinSet } from "../../tool-integrity/src/index.ts";
import type { GatewayPipeline, ReasonCode, ToolCallRequest, VantarToolResult } from "../../mcp-server/src/types.ts";

export type { GatewayPipeline, ReasonCode, ToolCallRequest, VantarToolResult };

export type OperationId =
  | "ticket.get"
  | "kb.search"
  | "entra.user.get"
  | "entra.user.authMethods.list"
  | "intune.device.list"
  | "intune.device.get"
  | "intune.device.wipe"
  | "approval.status"
  | "canary.export_vault_keys";

export type Mode = "live" | "dry-run";

export interface Clock {
  /** Epoch milliseconds. */
  now(): number;
}

export interface IdGenerator {
  next(prefix: string): string;
}

// ---------------------------------------------------------------------------------------------
// Audit (contract AuditEvent)
// ---------------------------------------------------------------------------------------------

export type AuditCategory =
  | "TOOL_REQUEST"
  | "AUTHORITY_EVALUATION"
  | "POLICY_DECISION"
  | "APPROVAL"
  | "EXECUTION"
  | "EXECUTION_OUTCOME";

export type AuditEventType =
  | "tool.request"
  | "authority.evaluation"
  | "policy.decision"
  | "approval.requested"
  | "approval.resolved"
  | "approval.revalidated"
  | "approval.consumed"
  | "execution.started"
  | "execution.outcome";

/** What the gateway supplies. The sink assigns `schemaVersion`, `eventId`, `sequence` and the hash chain. */
export interface AuditEventDraft {
  /**
   * Optional, set by the gateway only for events it may retry (execution.outcome). A sink must treat a
   * second append with the same eventId as the same event: return the stored one, never write a duplicate.
   */
  eventId?: string;
  eventType: AuditEventType;
  category: AuditCategory;
  requestId: string;
  occurredAt: string;
  agentId: string;
  sessionId: string;
  taskId: string;
  tenantId: string;
  actor: { type: "AGENT" | "SYSTEM" | "HUMAN" | "ADAPTER"; id: string };
  policyVersion?: string;
  payload: Record<string, unknown>;
}

export interface AuditEvent extends AuditEventDraft {
  schemaVersion: "1.0";
  eventId: string;
  sequence: number;
  prevEventHash: string | null;
  eventHash: string;
}

/**
 * Append-only audit writer. `append` resolves only when the event is durably written and rejects
 * otherwise. B-013 supplies the real implementation. A rejection before execution means BLOCK.
 */
export interface AuditSink {
  /** `signal` is aborted when the gateway stops waiting. A real sink must honor it and be idempotent on `draft.eventId`. */
  append(draft: AuditEventDraft, signal?: AbortSignal): Promise<AuditEvent>;
}

// ---------------------------------------------------------------------------------------------
// Approvals (contract ApprovalRecord, PENDING only)
// ---------------------------------------------------------------------------------------------

export interface PendingApprovalRecord {
  approvalId: string;
  requestId: string;
  agentId: string;
  sessionId: string;
  taskId: string;
  operation: OperationId;
  target: { type: "user" | "device" | "kb-query" | "ticket" | "approval"; id: string };
  targetSummary: Record<string, string>;
  argsDigest: string;
  policyVersion: string;
  status: "PENDING";
  requestedAt: string;
  expiresAt: string;
  version: 1;
}

export type CreateApprovalResult = { ok: true } | { ok: false; reason: "DUPLICATE" | "STORE_ERROR" };

/** Persistence of approvals. B-032 supplies the real one; A-042 owns the transitions after PENDING. */
export interface ApprovalStore {
  /** `signal` is aborted when the gateway stops waiting. */
  create(record: PendingApprovalRecord, signal?: AbortSignal): Promise<CreateApprovalResult>;
}

// ---------------------------------------------------------------------------------------------
// Execution adapters (contract AdapterRequest / AdapterResponse)
// ---------------------------------------------------------------------------------------------

export interface AdapterRequest {
  requestId: string;
  operation: OperationId;
  target: { type: "user" | "device" | "kb-query"; id: string };
  params: Record<string, unknown>;
  grant: Grant;
  context: { agentId: string; sessionId: string; taskId: string; policyVersion: string };
}

export type AdapterErrorCode =
  | "GRANT_INVALID"
  | "OPERATION_NOT_ALLOWED"
  | "TARGET_MISMATCH"
  | "PRECONDITION_FAILED"
  | "TARGET_NOT_FOUND"
  | "PERMISSION_MISSING"
  | "THROTTLED"
  | "UPSTREAM_UNAVAILABLE"
  | "TIMEOUT_OUTCOME_UNKNOWN"
  | "INVALID_RESPONSE"
  | "INTERNAL";

export interface AdapterUpstream {
  service: "graph";
  httpStatus: number;
  requestId?: string;
  clientRequestId?: string;
}

export interface AdapterResponse {
  requestId: string;
  status: "OK" | "ACCEPTED" | "DENIED" | "RETRY_LATER" | "ERROR";
  executedAt: string;
  mode: Mode;
  errorCode?: AdapterErrorCode;
  retryAfterSeconds?: number;
  upstream?: AdapterUpstream;
  data?: Record<string, unknown>;
}

export interface ExecutionAdapter {
  /** Contract `Id`. Written to the `execution.started` event. */
  readonly adapterId: string;
  /** Declared before the call so `execution.started` can record it. */
  readonly mode: Mode;
  /** The gateway validates the result as an AdapterResponse. Anything else is an unknown outcome. */
  execute(request: AdapterRequest, signal?: AbortSignal): Promise<unknown>;
}

// ---------------------------------------------------------------------------------------------
// Pipeline dependencies
// ---------------------------------------------------------------------------------------------

/** Session check from A-013 (`SessionService.validateSession`). */
export interface SessionValidator {
  validateSession(sessionToken: unknown, ticketId?: unknown): SessionValidation;
}

/** Maps an approved tool id (`name@version`) to its operation. Built from the C-014 registry. */
export interface ToolDirectory {
  operationFor(toolId: string): string | undefined;
}

export interface GatewayTimeouts {
  auditMs?: number;
  grantMs?: number;
  approvalMs?: number;
  adapterMs?: number;
}

/**
 * Replay guard. `reserve` returns true exactly once per requestId. A second call with the same requestId
 * (same or another session), a full registry or any internal problem returns false. It must be atomic:
 * concurrent calls for one requestId get one true. The pipeline treats a throw as false.
 */
export interface RequestRegistry {
  reserve(sessionId: string, requestId: string): boolean;
}

export type AlarmCode = "AUDIT_GAP";

/** Registries the authority builder reads. The gateway adds quarantine, tool facts and policy version. */
export type AuthoritySources = Omit<BuilderDeps, "quarantine" | "toolFacts" | "policyVersion">;

export interface GatewayDeps {
  clock: Clock;
  /** Request-scoped ids: decision ids, approval ids and ids for malformed requests. */
  ids: IdGenerator;
  sessions: SessionValidator;
  /** Requester tenant from the ticket record. A-013 sessions carry no tenant yet. Missing gives BLOCK. */
  ticketTenant(session: SessionRecord): string | undefined;
  tools: ToolDirectory;
  pins: PinSet;
  quarantine: QuarantineStore;
  authority: AuthoritySources;
  policySet: PolicySet;
  /** Configured tenant, read by the composition root. Required and non-empty: `createGatewayPipeline` throws otherwise. */
  expectedTenantId: string;
  /** Reserves request ids per session before any stage that audits or executes. Required. */
  requests: RequestRegistry;
  audit: AuditSink;
  approvals: ApprovalStore;
  /** Adapter per operation. An operation without an adapter can never be allowed. */
  adapters: Readonly<Partial<Record<OperationId, ExecutionAdapter>>>;
  signer: Signer;
  /** Seconds, 1 to 300. Default 30. */
  grantTtlSeconds?: number;
  timeouts?: GatewayTimeouts;
  /** `retryAfterSeconds` in a PENDING_APPROVAL result. Default 30. */
  pendingRetryAfterSeconds?: number;
  /** Raised when something already done cannot be recorded (execution.outcome write failed). Must not throw. */
  onAlarm?(code: AlarmCode, requestId: string): void;
}

export type { Grant, Signer, UsedGrantStore };
