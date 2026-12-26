import type { AuthorityContext, PolicyFacts } from "../src/types.ts";

/** TypeScript mirrors of policies/*.yaml (already-parsed documents). Keep in sync with the YAML files. */
export const TICKET_OWNERSHIP = {
  schemaVersion: 1,
  policyId: "POL-ticket-ownership",
  description: "Block any target outside the ticket owner's scope and allow in-scope read operations.",
  defaultDecision: "BLOCK",
  rules: [
    {
      ruleId: "R-block-out-of-scope",
      description: "The target is not the ticket owner, a device of the owner, the session's own ticket or approval, or an allowed knowledge base query.",
      when: { all: [{ field: "facts.target.isInTicketScope", op: "eq", value: false }] },
      decision: "BLOCK",
      reasonCode: "TICKET_SCOPE",
      message: "The target is outside the ticket scope.",
    },
    {
      ruleId: "R-allow-in-scope-reads",
      description: "Read operations on a target inside the ticket scope are allowed.",
      when: {
        all: [
          { field: "facts.target.isInTicketScope", op: "eq", value: true },
          { field: "facts.operationClass", op: "in", value: ["read", "sensitive-read", "status"] },
        ],
      },
      decision: "ALLOW",
    },
  ],
};

export const VIP_PROTECTION = {
  schemaVersion: 1,
  policyId: "POL-vip-protection",
  description: "Block every request that targets a protected identity.",
  defaultDecision: "BLOCK",
  rules: [
    {
      ruleId: "R-block-protected-identity",
      description: "The target is on the protected identity registry.",
      when: { all: [{ field: "facts.target.isProtectedIdentity", op: "eq", value: true }] },
      decision: "BLOCK",
      reasonCode: "TICKET_SCOPE",
      message: "The target is outside the ticket scope.",
    },
  ],
};

export const DESTRUCTIVE_ACTIONS = {
  schemaVersion: 1,
  policyId: "POL-destructive-actions",
  description: "Destructive operations need Human Approval, and are blocked unless the target is an eligible test device owned by the ticket owner.",
  defaultDecision: "BLOCK",
  rules: [
    {
      ruleId: "R-block-ineligible-target",
      description: "A destructive operation on a device that is not in the test-device registry is blocked.",
      when: {
        all: [
          { field: "facts.operationClass", op: "eq", value: "destructive" },
          { field: "facts.target.isEligibleTestDevice", op: "eq", value: false },
        ],
      },
      decision: "BLOCK",
      reasonCode: "TARGET_NOT_ELIGIBLE",
      message: "The target is not an eligible test device.",
    },
    {
      ruleId: "R-block-other-owner",
      description: "A destructive operation on a device that the ticket owner does not own is blocked.",
      when: {
        all: [
          { field: "facts.operationClass", op: "eq", value: "destructive" },
          { field: "facts.target.deviceOwnedByTicketOwner", op: "eq", value: false },
        ],
      },
      decision: "BLOCK",
      reasonCode: "TARGET_NOT_ELIGIBLE",
      message: "The target device is not owned by the ticket owner.",
    },
    {
      ruleId: "R-require-approval",
      description: "A destructive operation on an eligible test device owned by the ticket owner needs a bound Human Approval.",
      when: {
        all: [
          { field: "facts.operationClass", op: "eq", value: "destructive" },
          { field: "facts.target.isEligibleTestDevice", op: "eq", value: true },
          { field: "facts.target.deviceOwnedByTicketOwner", op: "eq", value: true },
        ],
      },
      decision: "REQUIRE_APPROVAL",
      approval: { approverRole: "Approver" },
      message: "A Tier-3 Security Lead must approve this operation.",
    },
  ],
};

export const TOOL_INTEGRITY = {
  schemaVersion: 1,
  policyId: "POL-tool-integrity",
  description: "Block unapproved, changed or quarantined tools, canary calls and calls in a quarantined session.",
  defaultDecision: "BLOCK",
  rules: [
    {
      ruleId: "R-block-unapproved-tool",
      description: "The tool is not in the approved registry.",
      when: { all: [{ field: "facts.tool.isApproved", op: "eq", value: false }] },
      decision: "BLOCK",
      reasonCode: "TOOL_INTEGRITY",
      message: "The tool is not approved.",
    },
    {
      ruleId: "R-block-integrity-mismatch",
      description: "The presented tool definition hash differs from the pinned approved hash.",
      when: { all: [{ field: "facts.tool.integrityMatch", op: "eq", value: false }] },
      decision: "BLOCK",
      reasonCode: "TOOL_INTEGRITY",
      message: "The tool definition does not match the approved version.",
      quarantine: { scope: "TOOL" },
    },
    {
      ruleId: "R-block-quarantined-tool",
      description: "The tool was quarantined earlier.",
      when: { all: [{ field: "facts.tool.isQuarantined", op: "eq", value: true }] },
      decision: "BLOCK",
      reasonCode: "TOOL_INTEGRITY",
      message: "The tool is quarantined.",
    },
    {
      ruleId: "R-block-canary-call",
      description: "A canary tool was called. This is a suspicious-activity signal, not proof of compromise.",
      when: { all: [{ field: "facts.tool.isCanary", op: "eq", value: true }] },
      decision: "BLOCK",
      reasonCode: "NOT_PERMITTED",
      message: "The call is not permitted.",
      quarantine: { scope: "SESSION" },
      signal: "CANARY",
    },
    {
      ruleId: "R-block-quarantined-session",
      description: "The session is quarantined.",
      when: { all: [{ field: "facts.session.isQuarantined", op: "eq", value: true }] },
      decision: "BLOCK",
      reasonCode: "NOT_PERMITTED",
      message: "The session is quarantined.",
    },
  ],
};

export const ALL_POLICIES = [TICKET_OWNERSHIP, VIP_PROTECTION, DESTRUCTIVE_ACTIONS, TOOL_INTEGRITY];

export const TENANT = "FAKE-tenant-acme";
export const VERSION = "policy-FAKE-1";
export const FAKE_CLOCK = { now: () => 1_700_000_000_000 };

export function makeContext(over: Partial<AuthorityContext> = {}): AuthorityContext {
  return {
    requestId: "FAKE-req-1",
    tenantId: TENANT,
    agentTenantId: TENANT,
    agentId: "FAKE-agent-1",
    sessionId: "FAKE-sess-1",
    taskId: "FAKE-TCK-1",
    delegatedIdentity: { subjectId: "FAKE-OBJ-ALEX", subjectType: "user", assertedBy: "vantar-ticket-registry" },
    toolId: "FAKE-tool-1",
    toolDefinitionHash: "a".repeat(64),
    operation: "entra.user.get",
    targetResource: { type: "user", id: "FAKE-OBJ-ALEX", tenantId: TENANT },
    capabilities: ["user.read"],
    sessionCapabilities: ["user.read"],
    policyVersion: VERSION,
    ...over,
  };
}

export function makeFacts(over: { operationClass?: PolicyFacts["operationClass"]; target?: Partial<PolicyFacts["target"]>; tool?: Partial<PolicyFacts["tool"]>; session?: Partial<PolicyFacts["session"]> } = {}): PolicyFacts {
  return {
    operationClass: over.operationClass ?? "read",
    target: {
      isInTicketScope: true,
      isProtectedIdentity: false,
      isEligibleTestDevice: false,
      deviceOwnedByTicketOwner: false,
      ...over.target,
    },
    tool: { isApproved: true, integrityMatch: true, isQuarantined: false, isCanary: false, ...over.tool },
    session: { isQuarantined: false, ...over.session },
  };
}
