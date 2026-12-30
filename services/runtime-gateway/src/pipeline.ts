import { formatTimestamp, isGrant, issueGrant, paramsDigest } from "../../../packages/grants/src/index.ts";
import type { SessionRecord } from "../../../packages/agent-identity/src/index.ts";
import type { Grant } from "../../../packages/grants/src/index.ts";
import { buildAuthorityContext } from "../../authority-engine/src/context-builder.ts";
import type { BuilderDeps } from "../../authority-engine/src/context-builder.ts";
import { evaluateEffectiveAuthority } from "../../authority-engine/src/effective-authority.ts";
import type { AuthorityContext, PolicyFacts } from "../../authority-engine/src/types.ts";
import { evaluateDetailed } from "../../policy-engine/src/index.ts";
import type { EvaluationDetail, PolicyReason } from "../../policy-engine/src/index.ts";
import {
  CANARY_TOOLS,
  recordQuarantine,
  sessionQuarantineFor,
  toolFactsFor,
  toolFactsProvider,
} from "../../tool-integrity/src/index.ts";
import type { ToolIntegrityState } from "../../tool-integrity/src/index.ts";
import { DEFAULT_TIMEOUT_MS, TimeoutError, withTimeout } from "./timeout.ts";
import { isAdapterResponse, isId, isOperationId, isPlainObject, isVantarToolResult, parseToolCallRequest } from "./shapes.ts";
import type {
  AdapterRequest,
  AdapterResponse,
  AuditEventDraft,
  ExecutionAdapter,
  GatewayDeps,
  GatewayPipeline,
  OperationId,
  PendingApprovalRecord,
  ReasonCode,
  ToolCallRequest,
  VantarToolResult,
} from "./types.ts";

export const GATEWAY_POLICY_ID = "POL-gateway";
export const GATEWAY_ACTOR_ID = "vantar-gateway";
const DEFAULT_GRANT_TTL_SECONDS = 30;
const DEFAULT_PENDING_RETRY_AFTER_SECONDS = 30;
const OUTCOME_WRITE_ATTEMPTS = 3;
const REASON_CODES: readonly string[] = ["TICKET_SCOPE", "NOT_PERMITTED", "TARGET_NOT_ELIGIBLE", "TOOL_INTEGRITY", "SESSION_INVALID"];
const MAX_REASONS = 20;
const EXECUTABLE_TARGETS: readonly string[] = ["user", "device", "kb-query"];

type AgentErrorCode = "UPSTREAM_UNAVAILABLE" | "TIMEOUT_OUTCOME_UNKNOWN" | "PERMISSION_MISSING" | "INVALID_ARGUMENTS" | "INTERNAL";

/** Pipeline for the MCP layer. `handle` and `handleToolCall` are the same function. */
export interface RuntimeGatewayPipeline extends GatewayPipeline {
  handle(request: unknown): Promise<VantarToolResult>;
}

/** Thrown by `createGatewayPipeline` when the dependencies would leave a check silently off. */
export class GatewayConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GatewayConfigError";
  }
}

const gatewayReason = (ruleId: string, message: string): PolicyReason => ({ policyId: GATEWAY_POLICY_ID, ruleId, message });

function asciiOnly(s: string): string {
  return s.replace(/[^\x20-\x7e]/g, "?");
}

/** Target as written to the audit trail. Agent-influenced attribute text is reduced to printable ASCII. */
function auditTarget(t: AuthorityContext["targetResource"]): Record<string, unknown> {
  const out: Record<string, unknown> = { type: t.type, id: t.id };
  if (t.tenantId !== undefined) out.tenantId = t.tenantId;
  if (t.attributes !== undefined) {
    const attrs: Record<string, string> = {};
    for (const [k, v] of Object.entries(t.attributes).slice(0, 20)) attrs[asciiOnly(k).slice(0, 64)] = asciiOnly(v).slice(0, 200);
    out.attributes = attrs;
  }
  return out;
}

/** Adapter-supplied text as written to the audit trail: printable ASCII, bounded length. */
function cleanText(s: string, max = 64): string {
  return asciiOnly(s).slice(0, max);
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

function agentErrorFor(code: string | undefined): AgentErrorCode {
  switch (code) {
    case "UPSTREAM_UNAVAILABLE":
    case "TIMEOUT_OUTCOME_UNKNOWN":
    case "PERMISSION_MISSING":
      return code;
    default:
      return "INTERNAL";
  }
}

type Final =
  | { decision: "BLOCK"; reasons: PolicyReason[]; code: ReasonCode; quarantined: boolean }
  | { decision: "ALLOW"; reasons: PolicyReason[] }
  | { decision: "REQUIRE_APPROVAL"; reasons: PolicyReason[]; expiresInSeconds: number };

type CallOutcome =
  | { kind: "response"; response: AdapterResponse }
  | { kind: "timeout" }
  | { kind: "threw" }
  | { kind: "invalid" };

/**
 * Gateway decision pipeline (A-019). Every stage fails closed and `handle` never throws.
 * Order: session, tool directory, tool integrity facts, Authority Context, effective authority,
 * policy decision, quarantine record, pre-execution audit, then (ALLOW only) grant, execution.started,
 * adapter, execution.outcome. BLOCK and REQUIRE_APPROVAL never reach an adapter.
 */
export function createGatewayPipeline(deps: GatewayDeps): RuntimeGatewayPipeline {
  const configuredTenant: unknown = deps?.expectedTenantId;
  if (typeof configuredTenant !== "string" || configuredTenant.trim().length === 0) {
    throw new GatewayConfigError("expectedTenantId is required");
  }
  if (typeof deps.requests?.reserve !== "function") throw new GatewayConfigError("requests (RequestRegistry) is required");
  const auditMs = deps.timeouts?.auditMs ?? DEFAULT_TIMEOUT_MS;
  const grantMs = deps.timeouts?.grantMs ?? DEFAULT_TIMEOUT_MS;
  const approvalMs = deps.timeouts?.approvalMs ?? DEFAULT_TIMEOUT_MS;
  const adapterMs = deps.timeouts?.adapterMs ?? DEFAULT_TIMEOUT_MS;
  const grantTtl = deps.grantTtlSeconds ?? DEFAULT_GRANT_TTL_SECONDS;
  const pendingRetry = deps.pendingRetryAfterSeconds ?? DEFAULT_PENDING_RETRY_AFTER_SECONDS;

  function safeId(prefix: string, fallback: string): string {
    try {
      const id = deps.ids.next(prefix);
      return isId(id) ? id : fallback;
    } catch {
      return fallback;
    }
  }

  function salvageRequestId(raw: unknown): string | undefined {
    return isPlainObject(raw) && isId(raw.requestId) ? raw.requestId : undefined;
  }

  const blocked = (requestId: string, decisionId: string, code: ReasonCode, quarantined = false): VantarToolResult => ({
    requestId,
    decisionId,
    decision: "BLOCK",
    state: quarantined ? "QUARANTINED" : "BLOCKED",
    reasonCode: code,
  });

  async function handle(raw: unknown): Promise<VantarToolResult> {
    let decisionId = "dec-unavailable";
    let requestId = "req-unavailable";
    try {
      decisionId = safeId("dec", decisionId);
      const parsed = parseToolCallRequest(raw);
      requestId = parsed?.requestId ?? salvageRequestId(raw) ?? safeId("req", requestId);
      if (parsed === undefined) return blocked(requestId, decisionId, "NOT_PERMITTED");
      const result = await run(parsed, decisionId);
      return isVantarToolResult(result) && result.requestId === requestId ? result : blocked(requestId, decisionId, "NOT_PERMITTED");
    } catch {
      return blocked(requestId, decisionId, "NOT_PERMITTED");
    }
  }
  async function run(req: ToolCallRequest, decisionId: string): Promise<VantarToolResult> {
    const { requestId } = req;
    const generic = blocked(requestId, decisionId, "NOT_PERMITTED");

    // 1. Session and ticket binding (A-013). The ticket and identity come from the session record only.
    let record: SessionRecord;
    try {
      const v = deps.sessions.validateSession(req.sessionToken);
      if (!v.ok) return blocked(requestId, decisionId, "SESSION_INVALID");
      record = v.session;
    } catch {
      return blocked(requestId, decisionId, "SESSION_INVALID");
    }
    // Reserve the request id before anything is audited or executed. One reservation per request id,
    // bound to the session. A duplicate, a request id held by another session, a full registry or a
    // failing registry gives BLOCK and writes nothing, so it cannot extend another request's chain.
    try {
      if (!isId(record.sessionId) || deps.requests.reserve(record.sessionId, requestId) !== true) return generic;
    } catch {
      return generic;
    }
    let tenantId: string | undefined;
    try {
      tenantId = deps.ticketTenant(record);
    } catch {
      tenantId = undefined;
    }
    // Without a session and a tenant there is no valid audit envelope (see README, Contract gaps).
    if (!isId(tenantId) || !isId(record.agentId) || !isId(record.sessionId) || !isId(record.ticketId)) return generic;
    const who = { agentId: record.agentId, sessionId: record.sessionId, taskId: record.ticketId, tenantId };
    const policyVersion = deps.policySet.version;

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
      ...(isId(policyVersion) ? { policyVersion } : {}),
      payload,
    });
    const system = { type: "SYSTEM", id: GATEWAY_ACTOR_ID } as const;

    async function write(d: AuditEventDraft): Promise<boolean> {
      try {
        const written = await withTimeout((signal) => deps.audit.append(d, signal), auditMs);
        // A sink that resolves with anything but the event just written has not written it.
        return isPlainObject(written) && written.requestId === d.requestId && written.eventType === d.eventType;
      } catch {
        return false;
      }
    }
    async function writeAll(drafts: AuditEventDraft[]): Promise<boolean> {
      for (const d of drafts) if (!(await write(d))) return false;
      return true;
    }
    const decisionDraft = (decision: string, reasons: PolicyReason[], extra: Record<string, unknown> = {}): AuditEventDraft =>
      draft("POLICY_DECISION", "policy.decision", system, { decision, reasons: reasons.slice(0, MAX_REASONS), ...extra });
    /** Audited BLOCK for stages before a decision exists. The result is BLOCK even if the write fails. */
    async function blockWithAudit(ruleId: string, message: string, pre: AuditEventDraft[] = []): Promise<VantarToolResult> {
      await writeAll([...pre, decisionDraft("BLOCK", [gatewayReason(ruleId, message)])]);
      return generic;
    }

    // 2a. Tool directory: the tool must exist and must belong to the requested operation.
    const canary = CANARY_TOOLS.find((c) => c.toolId === req.toolId);
    let toolOperation: string | undefined;
    try {
      toolOperation = deps.tools.operationFor(req.toolId) ?? canary?.operationId;
    } catch {
      toolOperation = undefined;
    }
    if (toolOperation === undefined) return blockWithAudit("R-unknown-tool", "The tool is not known.");
    if (!isOperationId(req.operation)) return blockWithAudit("R-unknown-operation", "The operation is not known.");
    if (toolOperation !== req.operation) return blockWithAudit("R-tool-operation-mismatch", "The tool does not serve the operation.");
    const operation: OperationId = req.operation;

    let argsDigest: string;
    try {
      argsDigest = paramsDigest(req.arguments);
    } catch {
      return blockWithAudit("R-fail-closed-arguments", "The arguments cannot be canonicalized.");
    }

    // 2b. Tool integrity facts with the server-side presented hash (A-037).
    const toolState: ToolIntegrityState = {
      pins: deps.pins,
      quarantine: deps.quarantine,
      scope: { sessionId: record.sessionId, agentId: record.agentId },
    };
    const toolFacts = toolFactsFor(req.toolId, req.presentedDefinitionHash, toolState);

    // 3. Authority Context (A-015). Inputs come from the session record, never from the request.
    const builderDeps: BuilderDeps = {
      ...deps.authority,
      quarantine: sessionQuarantineFor(deps.quarantine, record.agentId),
      toolFacts: toolFactsProvider(toolState),
      policyVersion,
    };
    const built = buildAuthorityContext(
      {
        session: {
          sessionId: record.sessionId,
          agentId: record.agentId,
          ticketId: record.ticketId,
          delegatedIdentity: {
            upn: record.delegatedIdentity.upn,
            ...(record.delegatedIdentity.objectId === undefined ? {} : { objectId: record.delegatedIdentity.objectId }),
            tenantId,
            assertedBy: record.delegatedIdentity.assertedBy,
          },
        },
        request: { requestId, toolId: req.toolId, operation, arguments: req.arguments },
        presentedDefinitionHash: req.presentedDefinitionHash,
      },
      builderDeps,
    );
    if (!built.ok) return blockWithAudit("R-fail-closed-context", "The Authority Context could not be built.");
    const context: AuthorityContext = built.context;
    const facts: PolicyFacts = built.facts;

    const toolRequest = draft("TOOL_REQUEST", "tool.request", { type: "AGENT", id: record.agentId }, {
      toolId: req.toolId,
      operation,
      requestedTarget: auditTarget(context.targetResource),
      argsDigest,
      presentedDefinitionHash: req.presentedDefinitionHash,
    });
    // integrityResult needs both hashes. A canary or unapproved tool has no approved hash (README, Contract gaps).
    const authorityEvaluation = (composition: "NONE" | "BLOCKED"): AuditEventDraft[] =>
      toolFacts.approvedHash !== undefined && toolFacts.presentedHash !== undefined
        ? [
            draft("AUTHORITY_EVALUATION", "authority.evaluation", system, {
              delegatedIdentity: { ...context.delegatedIdentity },
              targetResource: auditTarget(context.targetResource),
              capabilities: [...context.capabilities],
              compositionResult: composition,
              integrityResult: { approvedHash: toolFacts.approvedHash, presentedHash: toolFacts.presentedHash, match: toolFacts.integrityMatch },
            }),
          ]
        : [];

    // 4. Effective authority (A-035).
    const effective = evaluateEffectiveAuthority(context, facts);
    if (!effective.valid) {
      return blockWithAudit("R-fail-closed-effective-authority", "Effective authority could not be computed.", [
        toolRequest,
        ...authorityEvaluation("BLOCKED"),
      ]);
    }

    // 5. Policy decision (A-016).
    let detail: EvaluationDetail;
    try {
      const expectedTenantId = deps.expectedTenantId;
      if (typeof expectedTenantId !== "string" || expectedTenantId.trim().length === 0) {
        return blockWithAudit("R-fail-closed-tenant-config", "The expected tenant is not configured.", [toolRequest, ...authorityEvaluation("NONE")]);
      }
      detail = evaluateDetailed(deps.policySet, context, facts, deps.clock, { expectedTenantId });
    } catch {
      return blockWithAudit("R-fail-closed-policy", "The policy engine failed.", [toolRequest, ...authorityEvaluation("NONE")]);
    }
    const d = detail?.decision;
    const wellFormed =
      isPlainObject(d) &&
      (d.decision === "ALLOW" || d.decision === "REQUIRE_APPROVAL" || d.decision === "BLOCK") &&
      d.requestId === requestId &&
      d.policyVersion === policyVersion &&
      Array.isArray(d.reasons) &&
      Array.isArray(detail.quarantine) &&
      Array.isArray(detail.signals);
    if (!wellFormed) {
      return blockWithAudit("R-fail-closed-policy-result", "The policy result is not valid.", [toolRequest, ...authorityEvaluation("NONE")]);
    }

    const final = resolveFinal(detail, effective, facts, operation, context, deps.adapters[operation]);

    // Quarantine is recorded before the audit write, so a failing audit still leaves the scope quarantined.
    if (final.decision === "BLOCK" && detail.quarantine.length > 0) {
      const recorded = recordQuarantine(
        deps.quarantine,
        { sessionId: record.sessionId, agentId: record.agentId, toolId: req.toolId },
        { ...detail, integrityMismatch: toolFacts.isApproved && !toolFacts.integrityMatch },
      );
      if (!recorded.ok) final.reasons.unshift(gatewayReason("R-quarantine-record-failed", "The quarantine could not be recorded."));
    }

    // 6. Audit before anything takes effect (INV-10, INV-11).
    const scope = detail.quarantine.includes("SESSION") ? "SESSION" : detail.quarantine.includes("TOOL") ? "TOOL" : undefined;
    const extra: Record<string, unknown> = {};
    if (final.decision === "BLOCK") {
      if (scope !== undefined) extra.quarantine = { scope };
      if (detail.signals.includes("CANARY")) extra.signal = "CANARY";
    }
    const written = await writeAll([
      toolRequest,
      ...authorityEvaluation("NONE"),
      decisionDraft(final.decision, final.reasons, extra),
    ]);
    if (!written) return generic;

    switch (final.decision) {
      case "BLOCK":
        return blocked(requestId, decisionId, final.code, final.quarantined);
      case "REQUIRE_APPROVAL":
        return requestApproval(final.expiresInSeconds);
      case "ALLOW":
        return execute();
      default: {
        const unreachable: never = final;
        void unreachable;
        return generic;
      }
    }

    // ---------------------------------------------------------------------------------------
    async function requestApproval(expiresInSeconds: number): Promise<VantarToolResult> {
      const approvalId = safeId("apr", "");
      if (!isId(approvalId)) return generic;
      const now = deps.clock.now();
      const target = { type: context.targetResource.type, id: context.targetResource.id };
      let bindingDigest: string;
      try {
        bindingDigest = paramsDigest({ requestId, operation, target, argsDigest, policyVersion });
      } catch {
        return generic;
      }
      const approval: PendingApprovalRecord = {
        approvalId,
        requestId,
        agentId: who.agentId,
        sessionId: who.sessionId,
        taskId: who.taskId,
        operation,
        target,
        targetSummary: { targetType: target.type, targetId: target.id },
        argsDigest,
        policyVersion,
        status: "PENDING",
        requestedAt: formatTimestamp(now),
        expiresAt: formatTimestamp(now + expiresInSeconds * 1000),
        version: 1,
      };
      if (!(await write(draft("APPROVAL", "approval.requested", system, { approvalId, outcome: "REQUESTED", bindingDigest })))) return generic;
      let created = false;
      try {
        const result = await withTimeout((signal) => deps.approvals.create(approval, signal), approvalMs);
        created = result.ok === true;
      } catch {
        created = false;
      }
      if (!created) {
        // approval.requested is already on the trail but no approval exists. The contract has no "creation failed"
        // outcome, so approval.resolved with REJECTED (SYSTEM actor, no approver) marks it. See README, Contract gaps.
        const marker = await write(draft("APPROVAL", "approval.resolved", system, { approvalId, outcome: "REJECTED", bindingDigest }));
        if (!marker) {
          try {
            deps.onAlarm?.("AUDIT_GAP", requestId);
          } catch {
            // An alarm hook must not change the result.
          }
        }
        return generic;
      }
      return { requestId, decisionId, decision: "REQUIRE_APPROVAL", state: "PENDING_APPROVAL", approvalId, retryAfterSeconds: pendingRetry };
    }

    async function execute(): Promise<VantarToolResult> {
      const adapter = deps.adapters[operation];
      const failed = (errorCode: AgentErrorCode): VantarToolResult => ({ requestId, decisionId, decision: "ALLOW", state: "FAILED", errorCode });
      if (adapter === undefined || context.targetResource.type === "ticket" || context.targetResource.type === "approval") return generic;
      const target = { type: context.targetResource.type, id: context.targetResource.id };

      // The adapter gets its own deep, frozen copy of the arguments. It cannot change what the digest covered,
      // and a change of the caller's object after the digest was taken is detected here.
      let params: Record<string, unknown>;
      try {
        params = deepFreeze(structuredClone(req.arguments));
        if (paramsDigest(params) !== argsDigest) return generic;
      } catch {
        return generic;
      }

      // 7a. Grant (A-018), bound to this request, operation, target, arguments and policy version.
      let grant: Grant;
      try {
        grant = await withTimeout(
          () => issueGrant({ requestId, operation, target, paramsDigest: argsDigest, policyVersion }, deps.signer, deps.clock, grantTtl),
          grantMs,
        );
        if (!isGrant(grant)) return failed("INTERNAL");
      } catch {
        return failed("INTERNAL");
      }

      // 7b. execution.started is written before the adapter is called. No record, no call.
      const started = draft("EXECUTION", "execution.started", system, {
        grantId: grant.claims.grantId,
        adapter: adapter.adapterId,
        operation,
        mode: adapter.mode,
      });
      if (!(await write(started))) return generic;

      // 7c. Adapter call.
      const adapterRequest: AdapterRequest = {
        requestId,
        operation,
        target,
        params,
        grant,
        context: { agentId: who.agentId, sessionId: who.sessionId, taskId: who.taskId, policyVersion },
      };
      const outcome = await callAdapter(adapter, adapterRequest);

      // 7d. execution.outcome. The action may already have happened, so the write is retried and an alarm is raised.
      // The event id is fixed before the first attempt, so a retry (or a late success of a timed-out attempt) is the same event.
      const outcomeEventId = safeId("evo", "");
      const outcomeDraft: AuditEventDraft = {
        ...draft("EXECUTION_OUTCOME", "execution.outcome", { type: "ADAPTER", id: adapter.adapterId }, outcomePayload(outcome, adapter)),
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

      switch (outcome.kind) {
        case "timeout":
          return failed("TIMEOUT_OUTCOME_UNKNOWN");
        case "threw":
        case "invalid":
          return failed("INTERNAL");
        case "response": {
          const r = outcome.response;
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
                ...(r.data === undefined ? {} : { data: r.data }),
              };
            case "RETRY_LATER":
              return { requestId, decisionId, decision: "ALLOW", state: "RETRY_LATER", retryAfterSeconds: r.retryAfterSeconds ?? 0 };
            case "DENIED":
            case "ERROR":
              return failed(agentErrorFor(r.errorCode));
            default: {
              const unreachable: never = r.status;
              void unreachable;
              return failed("INTERNAL");
            }
          }
        }
        default: {
          const unreachable: never = outcome;
          void unreachable;
          return generic;
        }
      }
    }

    async function callAdapter(adapter: ExecutionAdapter, request: AdapterRequest): Promise<CallOutcome> {
      try {
        const raw = await withTimeout((signal) => adapter.execute(request, signal), adapterMs);
        return isAdapterResponse(raw) && raw.requestId === requestId ? { kind: "response", response: raw } : { kind: "invalid" };
      } catch (err) {
        return err instanceof TimeoutError ? { kind: "timeout" } : { kind: "threw" };
      }
    }
  }

  function outcomePayload(outcome: CallOutcome, adapter: ExecutionAdapter): Record<string, unknown> {
    switch (outcome.kind) {
      case "response": {
        const r = outcome.response;
        return {
          status: r.status,
          mode: r.mode,
          ...(r.errorCode === undefined ? {} : { errorCode: cleanText(r.errorCode) }),
          ...(r.upstream === undefined
            ? {}
            : {
                upstream: {
                  service: "graph",
                  httpStatus: r.upstream.httpStatus,
                  ...(r.upstream.requestId === undefined ? {} : { requestId: cleanText(r.upstream.requestId) }),
                  ...(r.upstream.clientRequestId === undefined ? {} : { clientRequestId: cleanText(r.upstream.clientRequestId) }),
                },
              }),
        };
      }
      case "timeout":
        return { status: "OUTCOME_UNKNOWN", mode: adapter.mode, errorCode: "TIMEOUT_OUTCOME_UNKNOWN" };
      case "threw":
        return { status: "OUTCOME_UNKNOWN", mode: adapter.mode, errorCode: "INTERNAL" };
      case "invalid":
        return { status: "OUTCOME_UNKNOWN", mode: adapter.mode, errorCode: "INVALID_RESPONSE" };
      default: {
        const unreachable: never = outcome;
        void unreachable;
        return { status: "OUTCOME_UNKNOWN", mode: adapter.mode, errorCode: "INTERNAL" };
      }
    }
  }

  /**
   * Turns the policy result into the final decision. It can only tighten: effective authority that
   * the ticket does not justify, a missing approval requirement or a missing execution path give BLOCK.
   */
  function resolveFinal(
    detail: EvaluationDetail,
    effective: ReturnType<typeof evaluateEffectiveAuthority>,
    facts: PolicyFacts,
    operation: OperationId,
    context: AuthorityContext,
    adapter: ExecutionAdapter | undefined,
  ): Final {
    const d = detail.decision;
    const policyReasons: PolicyReason[] = d.reasons.map((r) => ({ policyId: r.policyId, ruleId: r.ruleId, message: r.message }));
    const tightened = (code: ReasonCode, reason: PolicyReason): Final => ({ decision: "BLOCK", reasons: [reason, ...policyReasons], code, quarantined: false });

    if (d.decision === "BLOCK") {
      const quarantined = detail.quarantine.length > 0 || detail.signals.includes("CANARY") || facts.tool.isQuarantined || facts.session.isQuarantined;
      const code: ReasonCode = detail.reasonCode !== undefined && REASON_CODES.includes(detail.reasonCode) ? detail.reasonCode : "NOT_PERMITTED";
      return { decision: "BLOCK", reasons: policyReasons, code, quarantined };
    }
    if (effective.exceedsTicketScope || effective.touchesProtectedIdentity) {
      return tightened("TICKET_SCOPE", gatewayReason("R-effective-authority-exceeds-scope", "Effective authority exceeds the ticket scope."));
    }
    if (effective.delta.effectiveNotJustified.length > 0) {
      return tightened("TARGET_NOT_ELIGIBLE", gatewayReason("R-effective-authority-unjustified", "Effective authority is not justified by the ticket."));
    }
    if (d.decision === "REQUIRE_APPROVAL") {
      const e = d.approvalRequirement?.expiresInSeconds;
      if (typeof e !== "number" || !Number.isInteger(e) || e < 1 || e > 604800) {
        return tightened("NOT_PERMITTED", gatewayReason("R-fail-closed-approval-requirement", "The approval requirement is missing or invalid."));
      }
      return { decision: "REQUIRE_APPROVAL", reasons: policyReasons, expiresInSeconds: e };
    }
    if (
      adapter === undefined ||
      !isId(adapter.adapterId) ||
      (adapter.mode !== "live" && adapter.mode !== "dry-run") ||
      !EXECUTABLE_TARGETS.includes(context.targetResource.type) ||
      operation === "canary.export_vault_keys"
    ) {
      return tightened("NOT_PERMITTED", gatewayReason("R-no-execution-path", "No adapter can execute this operation."));
    }
    return { decision: "ALLOW", reasons: policyReasons };
  }

  return { handle, handleToolCall: handle };
}




