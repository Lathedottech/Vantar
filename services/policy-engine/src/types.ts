import type { AuthorityContext, PolicyFacts } from "../../authority-engine/src/types.ts";

export type { AuthorityContext, PolicyFacts };

export type Decision = "ALLOW" | "REQUIRE_APPROVAL" | "BLOCK";
/** Coarse, agent-safe reason codes (contract ReasonCode). */
export type ReasonCode = "TICKET_SCOPE" | "NOT_PERMITTED" | "TARGET_NOT_ELIGIBLE" | "TOOL_INTEGRITY" | "SESSION_INVALID";
export type QuarantineScope = "TOOL" | "SESSION";

export type FieldPath =
  | "context.operation"
  | "context.agentId"
  | "context.toolId"
  | "context.targetResource.type"
  | "context.targetResource.id"
  | "context.delegatedIdentity.subjectType"
  | "context.capabilities"
  | "context.sessionCapabilities"
  | "facts.operationClass"
  | "facts.target.isInTicketScope"
  | "facts.target.isProtectedIdentity"
  | "facts.target.isEligibleTestDevice"
  | "facts.target.deviceOwnedByTicketOwner"
  | "facts.tool.isApproved"
  | "facts.tool.integrityMatch"
  | "facts.tool.isQuarantined"
  | "facts.tool.isCanary"
  | "facts.session.isQuarantined";

export type Operator = "eq" | "ne" | "in" | "notIn" | "contains";

export interface Condition {
  readonly field: FieldPath;
  readonly op: Operator;
  readonly value: boolean | string | readonly string[];
}

interface RuleBase {
  readonly ruleId: string;
  readonly description: string;
  readonly all: readonly Condition[];
}
export interface AllowRule extends RuleBase {
  readonly decision: "ALLOW";
  readonly message?: string;
}
export interface ApprovalRule extends RuleBase {
  readonly decision: "REQUIRE_APPROVAL";
  readonly message: string;
  readonly approval: { readonly approverRole: "Approver"; readonly expiresInSeconds?: number };
}
export interface BlockRule extends RuleBase {
  readonly decision: "BLOCK";
  readonly message: string;
  readonly reasonCode: ReasonCode;
  readonly quarantine?: { readonly scope: QuarantineScope };
  readonly signal?: "CANARY";
}
export type Rule = AllowRule | ApprovalRule | BlockRule;

export interface Policy {
  readonly policyId: string;
  readonly description: string;
  readonly rules: readonly Rule[];
}

/** Opaque, validated, frozen. Only `loadPolicySet` creates one that `evaluate` accepts. */
export interface PolicySet {
  readonly version: string;
  readonly approvalExpiresInSeconds: number;
  readonly policies: readonly Policy[];
}

export interface LoadOptions {
  /** Policy version recorded in decisions (commit id of the policy set, task A-054). */
  readonly version?: string;
  /** Approval lifetime for rules that do not set one. Comes from configuration (D-069). */
  readonly approvalExpiresInSeconds?: number;
  /** When set, the load fails unless every listed policyId is present. */
  readonly requiredPolicyIds?: readonly string[];
}

export type LoadResult =
  | { readonly ok: true; readonly policySet: PolicySet }
  | { readonly ok: false; readonly errors: readonly string[] };

export interface EvaluateOptions {
  /** Configured tenant (VANTAR_TENANT_ID, read by the caller). When set, context.tenantId must equal it. */
  readonly expectedTenantId?: string;
  /** When set, the result is BLOCK (POL-engine, NOT_PERMITTED) unless every listed policyId is in the set. */
  readonly requiredPolicyIds?: readonly string[];
}

export interface Clock {
  now(): number;
}

export interface PolicyReason {
  policyId: string;
  ruleId: string;
  message: string;
}
export interface AuthorityDecision {
  requestId: string;
  decision: Decision;
  reasons: PolicyReason[];
  effectiveAuthority: { operation: string; resource: string }[];
  policyVersion: string;
  approvalRequirement?: { approverRole: string; expiresInSeconds: number };
}
/** Decision plus the internal signals the gateway needs. Not agent-facing. */
export interface EvaluationDetail {
  decision: AuthorityDecision;
  /** Coarse code for a BLOCK. Absent for ALLOW and REQUIRE_APPROVAL. */
  reasonCode?: ReasonCode;
  quarantine: readonly QuarantineScope[];
  signals: readonly "CANARY"[];
}
