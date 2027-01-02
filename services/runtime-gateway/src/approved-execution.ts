import { formatTimestamp, isGrant, issueGrant, paramsDigest, parseTimestamp } from "../../../packages/grants/src/index.ts";
import type { Grant } from "../../../packages/grants/src/index.ts";
import type { SessionRecord } from "../../../packages/agent-identity/src/index.ts";
import { buildAuthorityContext } from "../../authority-engine/src/context-builder.ts";
import type { BuilderDeps } from "../../authority-engine/src/context-builder.ts";
import { evaluateEffectiveAuthority } from "../../authority-engine/src/effective-authority.ts";
import type { AuthorityContext, PolicyFacts } from "../../authority-engine/src/types.ts";
import { evaluateDetailed } from "../../policy-engine/src/index.ts";
import type { EvaluationDetail, PolicyReason } from "../../policy-engine/src/index.ts";
import { CANARY_TOOLS, recordQuarantine, sessionQuarantineFor, toolFactsFor, toolFactsProvider } from "../../tool-integrity/src/index.ts";
import type { ToolIntegrityState } from "../../tool-integrity/src/index.ts";
import { GATEWAY_ACTOR_ID, GATEWAY_POLICY_ID } from "./pipeline.ts";
import { isAdapterResponse, isId, isPlainObject, isVantarToolResult } from "./shapes.ts";
import { DEFAULT_TIMEOUT_MS, TimeoutError, withTimeout } from "./timeout.ts";
import type { InMemoryApprovalStore } from "./approval-memory.ts";
import type {
  AdapterRequest,
  AdapterResponse,
  AuditEventDraft,
  ExecutionAdapter,
  GatewayDeps,
  OperationId,
  PendingApprovalRecord,
  ReasonCode,
  VantarToolResult,
} from "./types.ts";
/** Role written to `approval.consumed`. The caller supplies only an identity, so the role is fixed here (README, Contract gaps). */
export const APPROVER_ROLE = "Approver";
const OUTCOME_WRITE_ATTEMPTS = 3;
const MAX_REASONS = 20;
const REASON_CODES: readonly string[] = ["TICKET_SCOPE", "NOT_PERMITTED", "TARGET_NOT_ELIGIBLE", "TOOL_INTEGRITY", "SESSION_INVALID"];
const EXECUTABLE_TARGETS: readonly string[] = ["user", "device", "kb-query"];
const PENDING_RETRY_AFTER_SECONDS = 30;
// ---------------------------------------------------------------------------------------------
// Approval record and store (contract ApprovalRecord)
// ---------------------------------------------------------------------------------------------
export type ApprovalStatus = "PENDING" | "APPROVED" | "EXECUTED" | "REJECTED" | "EXPIRED" | "BLOCKED" | "FAILED";
export interface ApprovalExecutionOutcome {
  status: "OK" | "ACCEPTED" | "DENIED" | "RETRY_LATER" | "ERROR" | "OUTCOME_UNKNOWN";
  executedAt?: string;
}
/** Contract `ApprovalRecord` in any state. `resolvedBy` and `resolvedAt` are required from APPROVED on. */
export interface ApprovalRecord extends Omit<PendingApprovalRecord, "status" | "version"> {
  status: ApprovalStatus;
  version: number;
  resolvedBy?: string;
  resolvedAt?: string;
  executionOutcome?: ApprovalExecutionOutcome;
}
export type ClaimResult =
  | { ok: true; record: ApprovalRecord }
  | { ok: false; reason: "NOT_FOUND" | "NOT_APPROVED" | "ALREADY_CLAIMED" | "STORE_ERROR" };
/** States A-042 moves an approval into. PENDING to APPROVED or REJECTED belongs to B-032. */
export type FinishStatus = "EXECUTED" | "BLOCKED" | "FAILED" | "EXPIRED";
/**
 * What A-042 needs from approval persistence. B-032 supplies the durable one.
 * `claimForExecution` MUST be one conditional write (compare and set on "APPROVED and not yet claimed"),
 * for example a DynamoDB UpdateItem with a condition expression. A read followed by a write is not enough.
 */
export interface ApprovalStateStore {
  get(approvalId: string, signal?: AbortSignal): Promise<ApprovalRecord | undefined>;
  /** Succeeds exactly once per approval, and only while the record is APPROVED. Later and concurrent calls fail. */
  claimForExecution(approvalId: string, signal?: AbortSignal): Promise<ClaimResult>;
  /**
   * Moves a claimed approval to a final state (`EXECUTED`, `BLOCKED` = discarded, `FAILED`). `EXPIRED` needs no claim.
   * A final state never changes again. Resolves false when the transition is not allowed.
   */
  finish(approvalId: string, status: FinishStatus, executionOutcome?: ApprovalExecutionOutcome, signal?: AbortSignal): Promise<boolean>;
}
export interface InMemoryApprovalStateStore extends ApprovalStateStore {
  /** Test stand-in for the B-032 transition PENDING to APPROVED or REJECTED. */
  resolve(approvalId: string, decision: { status: "APPROVED" | "REJECTED"; resolvedBy: string; resolvedAt: string }): boolean;
  /** Number of successful claims. */
  readonly claims: number;
}
/** Wraps the gateway's in-memory store: PENDING records are read from it, later states are kept here. */
export function createInMemoryApprovalStateStore(base: InMemoryApprovalStore): InMemoryApprovalStateStore {
  const overlay = new Map<string, ApprovalRecord>();
  const claimed = new Set<string>();
  const load = (approvalId: string): ApprovalRecord | undefined => {
    const held = overlay.get(approvalId);
    if (held !== undefined) return held;
    const pending = base.get(approvalId);
    return pending === undefined ? undefined : { ...pending };
  };
  return {
    get(approvalId) {
      try {
        const r = load(approvalId);
        return Promise.resolve(r === undefined ? undefined : structuredClone(r));
      } catch {
        return Promise.reject(new Error("store error"));
      }
    },
    resolve(approvalId, decision) {
      const r = load(approvalId);
      if (r === undefined || r.status !== "PENDING" || !isId(decision.resolvedBy)) return false;
      overlay.set(approvalId, { ...r, status: decision.status, version: r.version + 1, resolvedBy: decision.resolvedBy, resolvedAt: decision.resolvedAt });
      return true;
    },
    claimForExecution(approvalId) {
      // No await between the check and the set: the claim is atomic in one event loop turn.
      try {
        const r = load(approvalId);
        if (r === undefined) return Promise.resolve({ ok: false, reason: "NOT_FOUND" });
        if (claimed.has(approvalId)) return Promise.resolve({ ok: false, reason: "ALREADY_CLAIMED" });
        if (r.status !== "APPROVED") return Promise.resolve({ ok: false, reason: "NOT_APPROVED" });
        claimed.add(approvalId);
        return Promise.resolve({ ok: true, record: structuredClone(r) });
      } catch {
        return Promise.resolve({ ok: false, reason: "STORE_ERROR" });
      }
    },
    finish(approvalId, status, executionOutcome) {
      try {
        const r = load(approvalId);
        if (r === undefined) return Promise.resolve(false);
        const open = r.status === "APPROVED" || (status === "EXPIRED" && r.status === "PENDING");
        if (!open || (status !== "EXPIRED" && !claimed.has(approvalId))) return Promise.resolve(false);
        overlay.set(approvalId, {
          ...r,
          status,
          version: r.version + 1,
          ...(executionOutcome === undefined ? {} : { executionOutcome: { ...executionOutcome } }),
        });
        return Promise.resolve(true);
      } catch {
        return Promise.resolve(false);
      }
    },
    get claims() {
      return claimed.size;
    },
  };
}
// ---------------------------------------------------------------------------------------------
// Dependencies
// ---------------------------------------------------------------------------------------------
/**
 * What the gateway needs to rebuild the request after approval. `ApprovalRecord` holds the digest of the
 * arguments but not the arguments or the tool id, so the composition root persists them next to the approval
 * (README, Contract gaps). They are server-held copies of what the gateway already validated, never agent input at execution time.
 */
export interface RequestSnapshot {
  toolId: string;
  arguments: Record<string, unknown>;
  /** Rule ids of the REQUIRE_APPROVAL decision. When set, revalidation must hit the same rules or ALLOW. */
  ruleIds?: readonly string[];
}
export interface RequestSnapshotSource {
  get(approvalId: string): RequestSnapshot | undefined | Promise<RequestSnapshot | undefined>;
}
export interface ApprovedExecutionDeps
  extends Pick<
    GatewayDeps,
    | "clock"
    | "ids"
    | "ticketTenant"
    | "tools"
    | "pins"
    | "quarantine"
    | "authority"
    | "policySet"
    | "expectedTenantId"
    | "audit"
    | "adapters"
    | "signer"
    | "grantTtlSeconds"
    | "timeouts"
    | "onAlarm"
  > {
  approvals: ApprovalStateStore;
  /** Server-side session lookup by id (A-013 `SessionStore.get`). The record is read as it is now, not as it was at request time. */
  sessions: { get(sessionId: string): SessionRecord | undefined };
  snapshots: RequestSnapshotSource;
  /** Hash of the tool definition the server serves now. Compared with the pin by A-037. */
  presentedDefinitionHash(toolId: string): string | undefined;
}
export interface ApprovedExecution {
  /** Never throws. Anything that is not a clean, revalidated, single execution gives a contract-shaped refusal or failure. */
  execute(input: unknown): Promise<VantarToolResult>;
}
type AgentErrorCode = "UPSTREAM_UNAVAILABLE" | "TIMEOUT_OUTCOME_UNKNOWN" | "PERMISSION_MISSING" | "INVALID_ARGUMENTS" | "INTERNAL";
type CallOutcome =
  | { kind: "response"; response: AdapterResponse }
  | { kind: "timeout" }
  | { kind: "threw" }
  | { kind: "invalid" };
type Revalidated =
  | {
      ok: true;
      operation: OperationId;
      target: { type: "user" | "device" | "kb-query"; id: string };
      params: Record<string, unknown>;
      adapter: ExecutionAdapter;
      decision: "ALLOW" | "REQUIRE_APPROVAL";
      policyVersion: string;
    }
  | { ok: false; reasons: PolicyReason[]; code: ReasonCode; quarantine?: "SESSION" | "TOOL" };
const reason = (ruleId: string, message: string): PolicyReason => ({ policyId: GATEWAY_POLICY_ID, ruleId, message });
function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
function cleanText(s: string, max = 64): string {
  return s.replace(/[^\x20-\x7e]/g, "?").slice(0, max);
}
function agentErrorFor(code: string | undefined): AgentErrorCode {
  return code === "UPSTREAM_UNAVAILABLE" || code === "TIMEOUT_OUTCOME_UNKNOWN" || code === "PERMISSION_MISSING" ? code : "INTERNAL";
}
/**
 * Approved execution (A-042). `execute({ approvalId, approverIdentity })` runs after B-032 has set the approval to APPROVED.
 *
 * Order: load, state, expiry, session, separation of duties, atomic claim, revalidation, audit, grant, `execution.started`,
 * adapter (once), `execution.outcome`, final state. Every stage fails closed and `execute` never throws.
 *
 * Revalidation rebuilds the Authority Context from CURRENT server data: the session record and ticket tenant,
 * the registries in `deps.authority`, the quarantine store, the pins, the live tool definition hash and the current
 * policy set. The only stored input is the request snapshot (tool id and arguments). It recomputes the argument digest
 * and the binding digest and requires both to equal what the approval holds. It can only confirm or tighten.
 */
export function createApprovedExecution(deps: ApprovedExecutionDeps): ApprovedExecution {
  const auditMs = deps.timeouts?.auditMs ?? DEFAULT_TIMEOUT_MS;
  const grantMs = deps.timeouts?.grantMs ?? DEFAULT_TIMEOUT_MS;
  const approvalMs = deps.timeouts?.approvalMs ?? DEFAULT_TIMEOUT_MS;
  const adapterMs = deps.timeouts?.adapterMs ?? DEFAULT_TIMEOUT_MS;
  const grantTtl = deps.grantTtlSeconds ?? 30;
  function safeId(prefix: string, fallback: string): string {
    try {
      const id = deps.ids.next(prefix);
      return isId(id) ? id : fallback;
    } catch {
      return fallback;
    }
  }
  const refusal = (requestId: string, decisionId: string, code: ReasonCode = "NOT_PERMITTED"): VantarToolResult => ({
    requestId,
    decisionId,
    decision: "BLOCK",
    state: "BLOCKED",
    reasonCode: code,
  });
  async function execute(input: unknown): Promise<VantarToolResult> {
    const decisionId = safeId("dec", "dec-unavailable");
    const track = { requestId: "req-unavailable", approvalId: undefined as string | undefined, claimed: false, finished: false };
    try {
      const result = await run(input, decisionId, track);
      return isVantarToolResult(result) && result.requestId === track.requestId ? result : refusal(track.requestId, decisionId);
    } catch {
      // A claimed approval that has not reached a final state is closed as FAILED. It is never left claimed and usable.
      if (track.claimed && !track.finished && track.approvalId !== undefined) await settle(track.approvalId, "FAILED");
      return refusal(track.requestId, decisionId);
    }
  }
  async function settle(approvalId: string, status: FinishStatus, outcome?: ApprovalExecutionOutcome): Promise<boolean> {
    try {
      return (await withTimeout((signal) => deps.approvals.finish(approvalId, status, outcome, signal), approvalMs)) === true;
    } catch {
      return false;
    }
  }
  async function run(
    input: unknown,
    decisionId: string,
    track: { requestId: string; approvalId: string | undefined; claimed: boolean; finished: boolean },
  ): Promise<VantarToolResult> {
    // 1. Input and approval record.
    if (!isPlainObject(input) || !isId(input.approvalId) || !isId(input.approverIdentity) || Object.keys(input).length !== 2) {
      return refusal(track.requestId, decisionId);
    }
    const approvalId = input.approvalId;
    const approver = input.approverIdentity;
    let record: ApprovalRecord | undefined;
    try {
      record = await withTimeout((signal) => deps.approvals.get(approvalId, signal), approvalMs);
    } catch {
      return refusal(track.requestId, decisionId);
    }
    if (record === undefined || record.approvalId !== approvalId || !isId(record.requestId)) return refusal(track.requestId, decisionId);
    const requestId = record.requestId;
    track.requestId = requestId;
    track.approvalId = approvalId;
    const blocked = (code: ReasonCode = "NOT_PERMITTED"): VantarToolResult => refusal(requestId, decisionId, code);
    // 2. Session and audit envelope. Without them there is no valid audit event, so nothing is claimed or discarded.
    let session: SessionRecord | undefined;
    let tenantId: string | undefined;
    try {
      session = deps.sessions.get(record.sessionId);
      tenantId = session === undefined ? undefined : deps.ticketTenant(session);
    } catch {
      session = undefined;
    }
    if (
      session === undefined ||
      !isId(tenantId) ||
      session.sessionId !== record.sessionId ||
      session.agentId !== record.agentId ||
      session.ticketId !== record.taskId ||
      session.status === "CLOSED"
    ) {
      return blocked();
    }
    const who = { agentId: record.agentId, sessionId: record.sessionId, taskId: record.taskId, tenantId };
    const currentVersion = deps.policySet.version;
    const draft = (
      category: AuditEventDraft["category"],
      eventType: AuditEventDraft["eventType"],
      actor: AuditEventDraft["actor"],
      payload: Record<string, unknown>,
    ): AuditEventDraft => ({
      eventType,
      category,
      requestId,
      occurredAt: formatTimestamp(deps.clock.now()),
      ...who,
      actor,
      ...(isId(currentVersion) ? { policyVersion: currentVersion } : {}),
      payload,
    });
    const system = { type: "SYSTEM", id: GATEWAY_ACTOR_ID } as const;
    async function write(d: AuditEventDraft): Promise<boolean> {
      try {
        const written = await withTimeout((signal) => deps.audit.append(d, signal), auditMs);
        return isPlainObject(written) && written.requestId === d.requestId && written.eventType === d.eventType;
      } catch {
        return false;
      }
    }
    // The digest bound when the approval was requested, from the record's own fields (same rule as the pipeline).
    let bound: string;
    try {
      bound = paramsDigest({ requestId, operation: record.operation, target: record.target, argsDigest: record.argsDigest, policyVersion: record.policyVersion });
    } catch {
      return blocked();
    }
    const decisionEvent = (reasons: PolicyReason[], extra: Record<string, unknown> = {}): AuditEventDraft =>
      draft("POLICY_DECISION", "policy.decision", system, { decision: "BLOCK", reasons: reasons.slice(0, MAX_REASONS), ...extra });
    /** Refusal that changes no approval state (wrong caller, wrong state). Audited best effort. */
    async function refuse(ruleId: string, message: string, result: VantarToolResult): Promise<VantarToolResult> {
      await write(decisionEvent([reason(ruleId, message)]));
      return result;
    }
    // 3. State and expiry.
    switch (record.status) {
      case "APPROVED":
        break;
      case "PENDING":
        return refuse("R-approval-pending", "The approval is still pending.", {
          requestId,
          decisionId,
          decision: "REQUIRE_APPROVAL",
          state: "PENDING_APPROVAL",
          approvalId,
          retryAfterSeconds: PENDING_RETRY_AFTER_SECONDS,
        });
      case "REJECTED":
        return refuse("R-approval-rejected", "The approval was rejected.", { requestId, decisionId, decision: "REQUIRE_APPROVAL", state: "REJECTED" });
      case "EXPIRED":
        return refuse("R-approval-expired", "The approval expired.", { requestId, decisionId, decision: "REQUIRE_APPROVAL", state: "EXPIRED" });
      case "EXECUTED":
      case "BLOCKED":
      case "FAILED":
        return refuse("R-approval-not-usable", "The approval was already used or closed.", blocked());
      default: {
        const unreachable: never = record.status;
        void unreachable;
        return blocked();
      }
    }
    const expiresAtMs = parseTimestamp(record.expiresAt);
    if (expiresAtMs === null || deps.clock.now() >= expiresAtMs) {
      const closed = await settle(approvalId, "EXPIRED");
      if (closed) await write(draft("APPROVAL", "approval.resolved", system, { approvalId, outcome: "EXPIRED", bindingDigest: bound }));
      else await write(decisionEvent([reason("R-approval-expired", "The approval expired.")]));
      return { requestId, decisionId, decision: "REQUIRE_APPROVAL", state: "EXPIRED" };
    }
    // 4. Separation of duties. The approver is the person who resolved it, and neither the agent nor the ticket requester.
    if (record.resolvedBy !== approver) return refuse("R-approver-not-resolver", "The caller is not the recorded approver.", blocked());
    const asked = approver.toLowerCase();
    const requesters = [record.agentId, session.agentId, session.delegatedIdentity.upn, session.delegatedIdentity.objectId]
      .filter((v): v is string => typeof v === "string")
      .map((v) => v.toLowerCase());
    if (requesters.includes(asked)) return refuse("R-approver-is-requester", "The approver cannot be the agent or the requester.", blocked());
    // 5. Atomic claim: one winner per approval. Everything after this point runs for at most one caller.
    let claim: ClaimResult;
    try {
      claim = await withTimeout((signal) => deps.approvals.claimForExecution(approvalId, signal), approvalMs);
    } catch {
      return refuse("R-approval-claim-failed", "The approval could not be claimed.", blocked());
    }
    if (!isPlainObject(claim) || claim.ok !== true) return refuse("R-approval-already-claimed", "The approval was already claimed.", blocked());
    track.claimed = true;
    const fail = async (status: "BLOCKED" | "FAILED"): Promise<void> => {
      track.finished = (await settle(approvalId, status)) || track.finished;
    };
    // 6. Revalidation against current data.
    let snapshot: RequestSnapshot | undefined;
    try {
      snapshot = await deps.snapshots.get(approvalId);
    } catch {
      snapshot = undefined;
    }
    const outcome = revalidate(record, session, tenantId, snapshot, bound);
    if (!outcome.ok) {
      // The approval is discarded (BLOCKED) even when the audit write fails. Nothing executes.
      const extra: Record<string, unknown> = outcome.quarantine === undefined ? {} : { quarantine: { scope: outcome.quarantine } };
      await write(
        draft("APPROVAL", "approval.revalidated", system, { approvalId, outcome: "REVALIDATED", revalidationResult: "FAILED", bindingDigest: bound }),
      );
      await write(decisionEvent(outcome.reasons, extra));
      await fail("BLOCKED");
      return blocked(outcome.code);
    }
    const revalidated = await write(
      draft("APPROVAL", "approval.revalidated", system, { approvalId, outcome: "REVALIDATED", revalidationResult: "PASSED", bindingDigest: bound }),
    );
    if (!revalidated) {
      await fail("FAILED");
      return blocked();
    }
    const consumed = await write(
      draft("APPROVAL", "approval.consumed", system, { approvalId, outcome: "CONSUMED", bindingDigest: bound, approver: { id: approver, role: APPROVER_ROLE } }),
    );
    if (!consumed) {
      await fail("FAILED");
      return blocked();
    }
    // 7. Grant bound to the approval, then execution.started, then the adapter.
    const { adapter, operation, target, params, policyVersion } = outcome;
    let grant: Grant;
    try {
      grant = await withTimeout(
        () => issueGrant({ requestId, operation, target, paramsDigest: record.argsDigest, approvalId, policyVersion }, deps.signer, deps.clock, grantTtl),
        grantMs,
      );
      if (!isGrant(grant) || grant.claims.approvalId !== approvalId) {
        await fail("FAILED");
        return { requestId, decisionId, decision: "ALLOW", state: "FAILED", errorCode: "INTERNAL" };
      }
    } catch {
      await fail("FAILED");
      return { requestId, decisionId, decision: "ALLOW", state: "FAILED", errorCode: "INTERNAL" };
    }
    const started = await write(
      draft("EXECUTION", "execution.started", system, { grantId: grant.claims.grantId, adapter: adapter.adapterId, operation, mode: adapter.mode }),
    );
    if (!started) {
      await fail("FAILED");
      return blocked();
    }
    const adapterRequest: AdapterRequest = {
      requestId,
      operation,
      target,
      params,
      grant,
      context: { agentId: who.agentId, sessionId: who.sessionId, taskId: who.taskId, policyVersion },
    };
    const call = await callAdapter(adapter, adapterRequest, requestId);
    // 8. Outcome. The action may have happened, so the write is retried with one fixed event id and an alarm is raised on failure.
    const outcomeEventId = safeId("evo", "");
    const outcomeDraft: AuditEventDraft = {
      ...draft("EXECUTION_OUTCOME", "execution.outcome", { type: "ADAPTER", id: adapter.adapterId }, outcomePayload(call, adapter)),
      ...(outcomeEventId === "" ? {} : { eventId: outcomeEventId }),
    };
    let recorded = false;
    for (let attempt = 0; attempt < OUTCOME_WRITE_ATTEMPTS && !recorded; attempt += 1) recorded = await write(outcomeDraft);
    if (!recorded) {
      try {
        deps.onAlarm?.("AUDIT_GAP", requestId);
      } catch {
        // An alarm hook must not change the result.
      }
    }
    const ok = call.kind === "response" && (call.response.status === "OK" || call.response.status === "ACCEPTED");
    const stored: ApprovalExecutionOutcome =
      call.kind === "response"
        ? { status: call.response.status, executedAt: call.response.executedAt }
        : { status: "OUTCOME_UNKNOWN" };
    track.finished = (await settle(approvalId, ok ? "EXECUTED" : "FAILED", stored)) || track.finished;
    switch (call.kind) {
      case "timeout":
        return { requestId, decisionId, decision: "ALLOW", state: "FAILED", errorCode: "TIMEOUT_OUTCOME_UNKNOWN" };
      case "threw":
      case "invalid":
        return { requestId, decisionId, decision: "ALLOW", state: "FAILED", errorCode: "INTERNAL" };
      case "response": {
        const r = call.response;
        switch (r.status) {
          case "OK":
          case "ACCEPTED":
            return {
              requestId,
              decisionId,
              decision: "ALLOW",
              state: "COMPLETED",
              mode: r.mode,
              outcome: r.status,
              executedAt: r.executedAt,
              approvalId,
              ...(r.data === undefined ? {} : { data: r.data }),
            } as VantarToolResult;
          case "RETRY_LATER":
            return { requestId, decisionId, decision: "ALLOW", state: "RETRY_LATER", retryAfterSeconds: r.retryAfterSeconds ?? 0 };
          case "DENIED":
          case "ERROR":
            return { requestId, decisionId, decision: "ALLOW", state: "FAILED", errorCode: agentErrorFor(r.errorCode) };
          default: {
            const unreachable: never = r.status;
            void unreachable;
            return { requestId, decisionId, decision: "ALLOW", state: "FAILED", errorCode: "INTERNAL" };
          }
        }
      }
      default: {
        const unreachable: never = call;
        void unreachable;
        return blocked();
      }
    }
  }
  async function callAdapter(adapter: ExecutionAdapter, request: AdapterRequest, requestId: string): Promise<CallOutcome> {
    try {
      const raw = await withTimeout((signal) => adapter.execute(request, signal), adapterMs);
      return isAdapterResponse(raw) && raw.requestId === requestId ? { kind: "response", response: raw } : { kind: "invalid" };
    } catch (err) {
      return err instanceof TimeoutError ? { kind: "timeout" } : { kind: "threw" };
    }
  }
  function outcomePayload(call: CallOutcome, adapter: ExecutionAdapter): Record<string, unknown> {
    switch (call.kind) {
      case "response": {
        const r = call.response;
        return {
          status: r.status,
          mode: r.mode,
          ...(r.errorCode === undefined ? {} : { errorCode: cleanText(r.errorCode) }),
        };
      }
      case "timeout":
        return { status: "OUTCOME_UNKNOWN", mode: adapter.mode, errorCode: "TIMEOUT_OUTCOME_UNKNOWN" };
      case "threw":
        return { status: "OUTCOME_UNKNOWN", mode: adapter.mode, errorCode: "INTERNAL" };
      case "invalid":
        return { status: "OUTCOME_UNKNOWN", mode: adapter.mode, errorCode: "INVALID_RESPONSE" };
      default: {
        const unreachable: never = call;
        void unreachable;
        return { status: "OUTCOME_UNKNOWN", mode: adapter.mode, errorCode: "INTERNAL" };
      }
    }
  }
  /** Synchronous and pure apart from reading the injected registries and recording a quarantine. Never throws. */
  function revalidate(
    record: ApprovalRecord,
    session: SessionRecord,
    tenantId: string,
    snapshot: RequestSnapshot | undefined,
    bound: string,
  ): Revalidated {
    const no = (ruleId: string, message: string, code: ReasonCode = "NOT_PERMITTED"): Revalidated => ({
      ok: false,
      reasons: [reason(ruleId, message)],
      code,
    });
    try {
      if (!isPlainObject(snapshot) || !isId(snapshot.toolId) || !isPlainObject(snapshot.arguments)) {
        return no("R-approval-snapshot-missing", "The stored request is missing.");
      }
      const toolId = snapshot.toolId;
      if (CANARY_TOOLS.some((c) => c.toolId === toolId)) return no("R-approval-canary-tool", "A canary tool cannot be executed.");
      if (deps.tools.operationFor(toolId) !== record.operation) return no("R-approval-tool-operation-mismatch", "The tool does not serve the approved operation.");
      // The policy version is part of the binding. A new policy set invalidates every approval made under the old one.
      const policyVersion = deps.policySet.version;
      if (!isId(policyVersion) || policyVersion !== record.policyVersion) {
        return no("R-approval-policy-version-changed", "The policy version changed after approval.");
      }
      let argsDigest: string;
      try {
        argsDigest = paramsDigest(snapshot.arguments);
      } catch {
        return no("R-fail-closed-arguments", "The arguments cannot be canonicalized.");
      }
      if (argsDigest !== record.argsDigest) return no("R-approval-binding-mismatch", "The arguments differ from the approved ones.");
      const presented = deps.presentedDefinitionHash(toolId);
      if (typeof presented !== "string") return no("R-approval-tool-hash-unavailable", "The tool definition hash is not available.", "TOOL_INTEGRITY");
      const toolState: ToolIntegrityState = {
        pins: deps.pins,
        quarantine: deps.quarantine,
        scope: { sessionId: session.sessionId, agentId: session.agentId },
      };
      const toolFacts = toolFactsFor(toolId, presented, toolState);
      const builderDeps: BuilderDeps = {
        ...deps.authority,
        quarantine: sessionQuarantineFor(deps.quarantine, session.agentId),
        toolFacts: toolFactsProvider(toolState),
        policyVersion,
      };
      const built = buildAuthorityContext(
        {
          session: {
            sessionId: session.sessionId,
            agentId: session.agentId,
            ticketId: session.ticketId,
            delegatedIdentity: {
              upn: session.delegatedIdentity.upn,
              ...(session.delegatedIdentity.objectId === undefined ? {} : { objectId: session.delegatedIdentity.objectId }),
              tenantId,
              assertedBy: session.delegatedIdentity.assertedBy,
            },
          },
          request: { requestId: record.requestId, toolId, operation: record.operation, arguments: snapshot.arguments },
          presentedDefinitionHash: presented,
        },
        builderDeps,
      );
      if (!built.ok) return no("R-fail-closed-context", "The Authority Context could not be built.");
      const context: AuthorityContext = built.context;
      const facts: PolicyFacts = built.facts;
      const effective = evaluateEffectiveAuthority(context, facts);
      if (!effective.valid) return no("R-fail-closed-effective-authority", "Effective authority could not be computed.");
      const expectedTenantId = deps.expectedTenantId;
      if (typeof expectedTenantId !== "string" || expectedTenantId.trim().length === 0) {
        return no("R-fail-closed-tenant-config", "The expected tenant is not configured.");
      }
      let detail: EvaluationDetail;
      try {
        detail = evaluateDetailed(deps.policySet, context, facts, deps.clock, { expectedTenantId });
      } catch {
        return no("R-fail-closed-policy", "The policy engine failed.");
      }
      const d = detail?.decision;
      if (
        !isPlainObject(d) ||
        (d.decision !== "ALLOW" && d.decision !== "REQUIRE_APPROVAL" && d.decision !== "BLOCK") ||
        d.requestId !== record.requestId ||
        d.policyVersion !== policyVersion ||
        !Array.isArray(d.reasons) ||
        !Array.isArray(detail.quarantine) ||
        !Array.isArray(detail.signals)
      ) {
        return no("R-fail-closed-policy-result", "The policy result is not valid.");
      }
      const policyReasons: PolicyReason[] = d.reasons.map((r) => ({ policyId: r.policyId, ruleId: r.ruleId, message: r.message }));
      if (d.decision === "BLOCK") {
        const scope = detail.quarantine.includes("SESSION") ? "SESSION" : detail.quarantine.includes("TOOL") ? "TOOL" : undefined;
        if (detail.quarantine.length > 0) {
          const recordedQuarantine = recordQuarantine(
            deps.quarantine,
            { sessionId: session.sessionId, agentId: session.agentId, toolId },
            { ...detail, integrityMismatch: toolFacts.isApproved && !toolFacts.integrityMatch },
          );
          if (!recordedQuarantine.ok) policyReasons.unshift(reason("R-quarantine-record-failed", "The quarantine could not be recorded."));
        }
        const code: ReasonCode = detail.reasonCode !== undefined && REASON_CODES.includes(detail.reasonCode) ? detail.reasonCode : "NOT_PERMITTED";
        return { ok: false, reasons: policyReasons, code, ...(scope === undefined ? {} : { quarantine: scope }) };
      }
      if (effective.exceedsTicketScope || effective.touchesProtectedIdentity) {
        return no("R-effective-authority-exceeds-scope", "Effective authority exceeds the ticket scope.", "TICKET_SCOPE");
      }
      if (effective.delta.effectiveNotJustified.length > 0) {
        return no("R-effective-authority-unjustified", "Effective authority is not justified by the ticket.", "TARGET_NOT_ELIGIBLE");
      }
      if (d.decision === "REQUIRE_APPROVAL" && snapshot.ruleIds !== undefined) {
        const now = new Set(policyReasons.map((r) => r.ruleId));
        const then = new Set(snapshot.ruleIds);
        if (now.size !== then.size || [...now].some((r) => !then.has(r))) return no("R-approval-rule-changed", "A different rule now requires approval.");
      }
      // Binding digest from current data against the digest the approval holds.
      const currentTarget = { type: context.targetResource.type, id: context.targetResource.id };
      const current = paramsDigest({ requestId: record.requestId, operation: context.operation, target: currentTarget, argsDigest, policyVersion });
      if (current !== bound) return no("R-approval-binding-mismatch", "The request differs from the approved one.");
      const adapter = deps.adapters[record.operation];
      if (
        adapter === undefined ||
        !isId(adapter.adapterId) ||
        (adapter.mode !== "live" && adapter.mode !== "dry-run") ||
        !EXECUTABLE_TARGETS.includes(context.targetResource.type) ||
        record.operation === "canary.export_vault_keys"
      ) {
        return no("R-no-execution-path", "No adapter can execute this operation.");
      }
      const targetType = context.targetResource.type;
      if (targetType !== "user" && targetType !== "device" && targetType !== "kb-query") return no("R-no-execution-path", "No adapter can execute this operation.");
      return {
        ok: true,
        operation: record.operation,
        target: { type: targetType, id: context.targetResource.id },
        params: deepFreeze(structuredClone(snapshot.arguments)),
        adapter,
        decision: d.decision,
        policyVersion,
      };
    } catch {
      return no("R-fail-closed-revalidation", "Revalidation failed.");
    }
  }
  return { execute };
}
