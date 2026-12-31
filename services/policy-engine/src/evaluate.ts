import { isLoadedPolicySet } from "./policy-set.ts";
import type {
  AuthorityContext,
  AuthorityDecision,
  Clock,
  Condition,
  Decision,
  EvaluateOptions,
  EvaluationDetail,
  FieldPath,
  PolicyFacts,
  PolicyReason,
  PolicySet,
  QuarantineScope,
  ReasonCode,
  Rule,
} from "./types.ts";

/** Policy id used for results the engine produces itself (guards, default deny, fail closed). */
export const ENGINE_POLICY_ID = "POL-engine";
export const UNKNOWN_VERSION = "policy-unknown";
const UNKNOWN_REQUEST = "unknown-request";
const MAX_REASONS = 20;

const OPERATION_IDS: readonly string[] = [
  "ticket.get",
  "kb.search",
  "entra.user.get",
  "entra.user.authMethods.list",
  "intune.device.list",
  "intune.device.get",
  "intune.device.wipe",
  "approval.status",
  "canary.export_vault_keys",
];
const OPERATION_CLASSES: readonly string[] = ["read", "sensitive-read", "status", "destructive", "canary"];
const TARGET_TYPES: readonly string[] = ["user", "device", "kb-query", "ticket", "approval"];
const ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/;

// Tenant fields (D-071): context.tenantId (ticket record) and context.agentTenantId (agent registration) are required.
const CONTEXT_KEYS = [
  "requestId", "tenantId", "agentTenantId", "agentId", "sessionId", "taskId", "delegatedIdentity", "toolId", "toolDefinitionHash",
  "operation", "targetResource", "capabilities", "sessionCapabilities", "policyVersion",
] as const;

type Obj = Record<string, unknown>;
function plain(v: unknown, what: string): Obj {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Error(`${what} must be an object`);
  const proto: unknown = Object.getPrototypeOf(v);
  if ((proto !== Object.prototype && proto !== null) || Object.getOwnPropertySymbols(v).length > 0) {
    throw new Error(`${what} must be a plain object`);
  }
  return v as Obj;
}
function exactKeys(o: Obj, required: readonly string[], optional: readonly string[], what: string): void {
  for (const k of Object.keys(o)) if (!required.includes(k) && !optional.includes(k)) throw new Error(`${what}: unknown field`);
  for (const k of required) if (!Object.hasOwn(o, k)) throw new Error(`${what}: missing field`);
}
function str(v: unknown, what: string, max = 256): string {
  if (typeof v !== "string" || v.length < 1 || v.length > max) throw new Error(`${what} must be a non-empty string`);
  return v;
}
function bool(v: unknown, what: string): boolean {
  if (typeof v !== "boolean") throw new Error(`${what} must be a boolean`);
  return v;
}
function strArray(v: unknown, what: string): string[] {
  if (!Array.isArray(v) || v.length > 200) throw new Error(`${what} must be an array`);
  return v.map((s) => str(s, what));
}
function oneOf(v: unknown, set: readonly string[], what: string): string {
  const s = str(v, what);
  if (!set.includes(s)) throw new Error(`${what} is not a known value`);
  return s;
}

interface ValidInput {
  requestId: string;
  operation: string;
  tenantId: string;
  agentTenantId: string;
  target: { type: string; id: string; tenantId?: string };
  subjectType: string;
  agentId: string;
  toolId: string;
  capabilities: string[];
  sessionCapabilities: string[];
  policyVersion: string;
  facts: {
    operationClass: string;
    isInTicketScope: boolean;
    isProtectedIdentity: boolean;
    isEligibleTestDevice: boolean;
    deviceOwnedByTicketOwner: boolean;
    toolIsApproved: boolean;
    toolIntegrityMatch: boolean;
    toolIsQuarantined: boolean;
    toolIsCanary: boolean;
    sessionIsQuarantined: boolean;
  };
}

function validate(context: unknown, facts: unknown): ValidInput {
  const c = plain(context, "context");
  exactKeys(c, CONTEXT_KEYS, [], "context");
  const di = plain(c.delegatedIdentity, "delegatedIdentity");
  exactKeys(di, ["subjectId", "subjectType", "assertedBy"], [], "delegatedIdentity");
  str(di.subjectId, "subjectId");
  str(di.assertedBy, "assertedBy");
  const tr = plain(c.targetResource, "targetResource");
  exactKeys(tr, ["type", "id"], ["attributes", "tenantId"], "targetResource");
  if (tr.attributes !== undefined) {
    const a = plain(tr.attributes, "attributes");
    for (const v of Object.values(a)) str(v, "attribute", 1000);
  }
  str(c.sessionId, "sessionId");
  str(c.taskId, "taskId");
  str(c.toolDefinitionHash, "toolDefinitionHash");

  const f = plain(facts, "facts");
  exactKeys(f, ["operationClass", "target", "tool", "session"], [], "facts");
  const t = plain(f.target, "facts.target");
  exactKeys(t, ["isInTicketScope", "isProtectedIdentity", "isEligibleTestDevice", "deviceOwnedByTicketOwner"], [], "facts.target");
  const tool = plain(f.tool, "facts.tool");
  exactKeys(tool, ["isApproved", "integrityMatch", "isQuarantined", "isCanary"], [], "facts.tool");
  const s = plain(f.session, "facts.session");
  exactKeys(s, ["isQuarantined"], [], "facts.session");

  return {
    requestId: (() => {
      const r = str(c.requestId, "requestId", 128);
      if (!ID.test(r)) throw new Error("requestId malformed");
      return r;
    })(),
    operation: oneOf(c.operation, OPERATION_IDS, "operation"),
    tenantId: str(c.tenantId, "tenantId", 128),
    agentTenantId: str(c.agentTenantId, "agentTenantId", 128),
    target: {
      type: oneOf(tr.type, TARGET_TYPES, "target type"),
      id: str(tr.id, "target id", 128),
      ...(tr.tenantId !== undefined ? { tenantId: str(tr.tenantId, "target tenantId", 128) } : {}),
    },
    subjectType: oneOf(di.subjectType, ["user", "service"], "subjectType"),
    agentId: str(c.agentId, "agentId"),
    toolId: str(c.toolId, "toolId"),
    capabilities: strArray(c.capabilities, "capabilities"),
    sessionCapabilities: strArray(c.sessionCapabilities, "sessionCapabilities"),
    policyVersion: str(c.policyVersion, "policyVersion"),
    facts: {
      operationClass: oneOf(f.operationClass, OPERATION_CLASSES, "operationClass"),
      isInTicketScope: bool(t.isInTicketScope, "isInTicketScope"),
      isProtectedIdentity: bool(t.isProtectedIdentity, "isProtectedIdentity"),
      isEligibleTestDevice: bool(t.isEligibleTestDevice, "isEligibleTestDevice"),
      deviceOwnedByTicketOwner: bool(t.deviceOwnedByTicketOwner, "deviceOwnedByTicketOwner"),
      toolIsApproved: bool(tool.isApproved, "isApproved"),
      toolIntegrityMatch: bool(tool.integrityMatch, "integrityMatch"),
      toolIsQuarantined: bool(tool.isQuarantined, "tool.isQuarantined"),
      toolIsCanary: bool(tool.isCanary, "isCanary"),
      sessionIsQuarantined: bool(s.isQuarantined, "session.isQuarantined"),
    },
  };
}

function resolve(field: FieldPath, i: ValidInput): string | boolean | string[] {
  switch (field) {
    case "context.operation": return i.operation;
    case "context.agentId": return i.agentId;
    case "context.toolId": return i.toolId;
    case "context.targetResource.type": return i.target.type;
    case "context.targetResource.id": return i.target.id;
    case "context.delegatedIdentity.subjectType": return i.subjectType;
    case "context.capabilities": return i.capabilities;
    case "context.sessionCapabilities": return i.sessionCapabilities;
    case "facts.operationClass": return i.facts.operationClass;
    case "facts.target.isInTicketScope": return i.facts.isInTicketScope;
    case "facts.target.isProtectedIdentity": return i.facts.isProtectedIdentity;
    case "facts.target.isEligibleTestDevice": return i.facts.isEligibleTestDevice;
    case "facts.target.deviceOwnedByTicketOwner": return i.facts.deviceOwnedByTicketOwner;
    case "facts.tool.isApproved": return i.facts.toolIsApproved;
    case "facts.tool.integrityMatch": return i.facts.toolIntegrityMatch;
    case "facts.tool.isQuarantined": return i.facts.toolIsQuarantined;
    case "facts.tool.isCanary": return i.facts.toolIsCanary;
    case "facts.session.isQuarantined": return i.facts.sessionIsQuarantined;
    default: {
      const unreachable: never = field;
      throw new Error(`unknown field ${String(unreachable)}`);
    }
  }
}

/** Exact comparison only. No case folding, trimming, decoding or alias lookup. */
function holds(cond: Condition, i: ValidInput): boolean {
  const actual = resolve(cond.field, i);
  const { op, value } = cond;
  switch (op) {
    case "eq":
      return actual === value;
    case "ne":
      return actual !== value;
    case "in":
      if (typeof actual !== "string" || !Array.isArray(value)) throw new Error("type mismatch");
      return value.includes(actual);
    case "notIn":
      if (typeof actual !== "string" || !Array.isArray(value)) throw new Error("type mismatch");
      return !value.includes(actual);
    case "contains":
      if (!Array.isArray(actual) || typeof value !== "string") throw new Error("type mismatch");
      return actual.includes(value);
    default: {
      const unreachable: never = op;
      throw new Error(`unknown operator ${String(unreachable)}`);
    }
  }
}

interface Match {
  policyId: string;
  ruleId: string;
  decision: Decision;
  message: string;
  reasonCode?: ReasonCode;
  quarantine?: QuarantineScope;
  signal?: "CANARY";
  expiresInSeconds?: number;
}

function fromRule(policyId: string, rule: Rule): Match {
  switch (rule.decision) {
    case "ALLOW":
      return { policyId, ruleId: rule.ruleId, decision: "ALLOW", message: rule.message ?? rule.description };
    case "REQUIRE_APPROVAL":
      return {
        policyId,
        ruleId: rule.ruleId,
        decision: "REQUIRE_APPROVAL",
        message: rule.message,
        ...(rule.approval.expiresInSeconds !== undefined ? { expiresInSeconds: rule.approval.expiresInSeconds } : {}),
      };
    case "BLOCK":
      return {
        policyId,
        ruleId: rule.ruleId,
        decision: "BLOCK",
        message: rule.message,
        reasonCode: rule.reasonCode,
        ...(rule.quarantine ? { quarantine: rule.quarantine.scope } : {}),
        ...(rule.signal ? { signal: rule.signal } : {}),
      };
    default: {
      const unreachable: never = rule;
      throw new Error(`unknown decision ${String((unreachable as { decision?: unknown }).decision)}`);
    }
  }
}

function block(ruleId: string, reasonCode: ReasonCode, message: string, extra: Partial<Match> = {}): Match {
  return { policyId: ENGINE_POLICY_ID, ruleId, decision: "BLOCK", message, reasonCode, ...extra };
}

/**
 * Built-in guards. They apply even when a policy file is missing from the set (A-015 follow-ups).
 * They can only add BLOCK matches, never an allow.
 */
function guards(i: ValidInput, expectedTenantId: string | undefined): Match[] {
  const out: Match[] = [];
  // Tenant guard (D-071). Exact string comparison. A user or device target must carry a tenant equal to the requester tenant.
  const needsTargetTenant = i.target.type === "user" || i.target.type === "device";
  if (
    i.tenantId !== i.agentTenantId ||
    (expectedTenantId !== undefined && i.tenantId !== expectedTenantId) ||
    (needsTargetTenant && i.target.tenantId !== i.tenantId)
  ) {
    out.push(block("R-guard-tenant-mismatch", "NOT_PERMITTED", "The call is not permitted."));
  }
  if (i.facts.operationClass === "canary" || i.facts.toolIsCanary) {
    out.push(block("R-guard-canary", "NOT_PERMITTED", "The call is not permitted.", { quarantine: "SESSION", signal: "CANARY" }));
  }
  if (i.facts.sessionIsQuarantined) out.push(block("R-guard-session-quarantined", "NOT_PERMITTED", "The session is quarantined."));
  if (i.target.id === "unresolved-user") {
    out.push(block("R-guard-unresolved-target", "TICKET_SCOPE", "The target is outside the ticket scope."));
  }
  if (i.facts.operationClass === "destructive" && !i.facts.deviceOwnedByTicketOwner) {
    out.push(block("R-guard-destructive-owner", "TARGET_NOT_ELIGIBLE", "The target device is not owned by the ticket owner."));
  }
  return out;
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const sortMatches = (m: Match[]) => m.sort((a, b) => cmp(a.policyId, b.policyId) || cmp(a.ruleId, b.ruleId));
const reasonOf = (m: Match): PolicyReason => ({ policyId: m.policyId, ruleId: m.ruleId, message: m.message });

function blocked(requestId: string, version: string, ruleId: string, message: string, code: ReasonCode = "NOT_PERMITTED"): EvaluationDetail {
  return {
    decision: {
      requestId,
      decision: "BLOCK",
      reasons: [{ policyId: ENGINE_POLICY_ID, ruleId, message }],
      effectiveAuthority: [],
      policyVersion: version,
    },
    reasonCode: code,
    quarantine: [],
    signals: [],
  };
}

function run(policySet: PolicySet, context: unknown, facts: unknown, clock: Clock, options: unknown): EvaluationDetail {
  // The clock is injected for approval expiry (D-069). It is checked here but never written into the result.
  if (!Number.isFinite(clock.now())) throw new Error("clock returned a non-finite value");
  const i = validate(context, facts);
  let expectedTenantId: string | undefined;
  if (options !== undefined) {
    const o = plain(options, "options");
    exactKeys(o, [], ["expectedTenantId", "requiredPolicyIds"], "options");
    if (o.expectedTenantId !== undefined) expectedTenantId = str(o.expectedTenantId, "expectedTenantId", 128);
  }
  if (i.policyVersion !== policySet.version) {
    return blocked(i.requestId, policySet.version, "R-fail-closed-version", "The policy version does not match.");
  }
  const matches: Match[] = guards(i, expectedTenantId);
  for (const policy of policySet.policies) {
    for (const rule of policy.rules) {
      if (rule.all.every((c) => holds(c, i))) matches.push(fromRule(policy.policyId, rule));
    }
  }
  const of = (d: Decision) => sortMatches(matches.filter((m) => m.decision === d));
  const resource = `${i.target.type}:${i.target.id}`;
  const authority = [{ operation: i.operation, resource }];

  const blocks = of("BLOCK");
  if (blocks.length > 0) {
    const scopes = [...new Set(blocks.flatMap((m) => (m.quarantine ? [m.quarantine] : [])))].sort();
    return {
      decision: {
        requestId: i.requestId,
        decision: "BLOCK",
        reasons: blocks.slice(0, MAX_REASONS).map(reasonOf),
        effectiveAuthority: [],
        policyVersion: policySet.version,
      },
      reasonCode: blocks[0]?.reasonCode ?? "NOT_PERMITTED",
      quarantine: scopes,
      signals: blocks.some((m) => m.signal === "CANARY") ? ["CANARY"] : [],
    };
  }
  const approvals = of("REQUIRE_APPROVAL");
  if (approvals.length > 0) {
    // The shortest lifetime among matched rules wins.
    const expiry = Math.min(...approvals.map((m) => m.expiresInSeconds ?? policySet.approvalExpiresInSeconds));
    const decision: AuthorityDecision = {
      requestId: i.requestId,
      decision: "REQUIRE_APPROVAL",
      reasons: approvals.slice(0, MAX_REASONS).map(reasonOf),
      effectiveAuthority: authority,
      policyVersion: policySet.version,
      approvalRequirement: { approverRole: "Approver", expiresInSeconds: expiry },
    };
    return { decision, quarantine: [], signals: [] };
  }
  const allows = of("ALLOW");
  if (allows.length > 0) {
    return {
      decision: {
        requestId: i.requestId,
        decision: "ALLOW",
        reasons: allows.slice(0, MAX_REASONS).map(reasonOf),
        effectiveAuthority: authority,
        policyVersion: policySet.version,
      },
      quarantine: [],
      signals: [],
    };
  }
  return blocked(i.requestId, policySet.version, "R-default-deny", "No rule allows this request.");
}

/**
 * Evaluates one request. Pure and deterministic. Never throws.
 * Precedence: BLOCK, then REQUIRE_APPROVAL, then ALLOW. No match, any invalid input and any error give BLOCK.
 */
export function evaluateDetailed(policySet: PolicySet, context: AuthorityContext, facts: PolicyFacts, clock: Clock, options?: EvaluateOptions): EvaluationDetail {
  const loaded = isLoadedPolicySet(policySet);
  const version = loaded ? policySet.version : UNKNOWN_VERSION;
  let requestId = UNKNOWN_REQUEST;
  try {
    const rid: unknown = (context as unknown as Obj | null)?.requestId;
    if (typeof rid === "string" && ID.test(rid)) requestId = rid;
  } catch {
    // keep the placeholder request id
  }
  if (!loaded) return blocked(requestId, version, "R-fail-closed-policy-set", "No valid policy set.");
  try {
    const req: unknown = (options as unknown as Obj | undefined)?.requiredPolicyIds;
    if (req !== undefined) {
      if (!Array.isArray(req) || req.some((r) => typeof r !== "string") || req.some((r) => !policySet.policies.some((p) => p.policyId === r))) {
        return blocked(requestId, version, "R-fail-closed-missing-policy", "A required policy is not loaded.");
      }
    }
    return run(policySet, context, facts, clock, options);
  } catch {
    return blocked(requestId, version, "R-fail-closed-error", "The request could not be evaluated.");
  }
}

export function evaluate(policySet: PolicySet, context: AuthorityContext, facts: PolicyFacts, clock: Clock, options?: EvaluateOptions): AuthorityDecision {
  return evaluateDetailed(policySet, context, facts, clock, options).decision;
}
