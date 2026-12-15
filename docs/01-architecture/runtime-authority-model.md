# Runtime Authority Model

Status: draft v0.1. Schemas are design proposals, not implemented.

**Declared Permissions ≠ Effective Authority.** Declared permissions are what a tool manifest, SKILL.md, a role or an API scope says. Effective authority is what the agent can actually cause at this moment, given the delegated identity, the target resource, the task, and what it has already done in the session.

## 1. Concepts

| Term | Definition |
|---|---|
| Declared permission | Any statement of allowed behavior: tool description, SKILL.md, Graph app permission, role. Informational only. |
| Effective authority | The set of (operation, resource) pairs the agent can cause through this request, including consequences of earlier calls. |
| Delegated identity | The human or service principal on whose behalf the agent acts for this task. It bounds the authority and is resolved by Vantar, never by the model. |
| Capability | A named, atomic power exposed by an approved tool operation, such as `device.wipe` or `user.read`. |
| Composition | Authority that exists only when capabilities are combined across calls, such as read a user's data, then use it to reset that user's credentials. |
| Decision | `ALLOW`, `REQUIRE_APPROVAL` or `BLOCK`. |

## 2. Authority Context

Built by the gateway for every request. The model supplies only `operation` arguments and the proposed `targetResource`. All other fields are set or verified by Vantar.

```ts
// Design schema. Final contract lives in packages/contracts (to be created).
interface AuthorityContext {
  requestId: string;          // unique per tool call, idempotency and audit key
  agentId: string;            // e.g. "Claw-SD-01"
  sessionId: string;          // agent session, issued by Vantar
  taskId: string;             // work item, e.g. support ticket
  delegatedIdentity: {
    subjectId: string;        // human or principal the agent acts for
    subjectType: "user" | "service";
    assertedBy: string;       // Vantar identity source, not the model
  };
  toolId: string;             // registry id, version-pinned
  toolDefinitionHash: string; // hash presented vs. approved (integrity check)
  operation: string;          // e.g. "intune.device.wipe"
  targetResource: {
    type: string;             // "user" | "device" | "kb-article"
    id: string;
    attributes?: Record<string, string>; // resolved by Vantar, e.g. isVip, ownerId
  };
  capabilities: string[];     // capabilities this operation exercises
  sessionCapabilities: string[]; // capabilities already exercised in session
  policyVersion: string;      // policy set used for this evaluation
}
```

Rules:
- `delegatedIdentity`, `targetResource.attributes`, `capabilities` and `policyVersion` are resolved server-side. Values supplied by the model for these fields are ignored.
- `requestId` is unique. Replays are rejected.
- Missing or unverifiable fields produce `BLOCK` (fail closed).

## 3. Decision output

```ts
interface AuthorityDecision {
  requestId: string;
  decision: "ALLOW" | "REQUIRE_APPROVAL" | "BLOCK";
  reasons: { policyId: string; ruleId: string; message: string }[];
  effectiveAuthority: { operation: string; resource: string }[];
  policyVersion: string;
  approvalRequirement?: { approverRole: string; expiresInSeconds: number };
}
```

Precedence: `BLOCK` over `REQUIRE_APPROVAL` over `ALLOW`. No matching allow rule yields `BLOCK`.

## 4. Evaluation pipeline

1. Validate session and agent identity.
2. Verify tool definition integrity (hash match against the approved registry entry).
3. Resolve delegated identity and target resource attributes from authoritative sources.
4. Compute effective authority from the operation, target and delegated identity.
5. Run composition analysis against `sessionCapabilities`.
6. Evaluate policy deterministically.
7. Emit the decision and audit event.

Steps are ordered so cheap rejections happen first. A failure in any step ends evaluation with `BLOCK`.

## 5. Delegated identity and resource-level authorization

- The agent has an identity (`agentId`) and acts for a delegated identity (the ticket's handler or requester context). Authority is the intersection of what the agent identity may do and what the delegated identity may do for that task.
- Authorization is per resource, not per tool. Allowing `user.read` as a tool says nothing about which users. Policies key on resource attributes: ticket ownership, VIP or protected-user status, device ownership.

## 6. Capability composition

Composition analysis evaluates the pair (`sessionCapabilities`, new `capabilities`) against forbidden or escalating combinations defined in policy. Examples to be defined in policy files: reading a protected user's profile followed by any write on that user; knowledge-base content that names tools or users, followed by a privileged call. Composition can raise the decision (for example `ALLOW` to `REQUIRE_APPROVAL`) but never lower it.

## 7. Policy evaluation

- Deterministic: same Authority Context and policy version give the same decision. No model calls, no network calls, no clock dependence except explicit expiry fields.
- Policies are versioned files in `policies/`: `ticket-ownership`, `destructive-actions`, `vip-protection`, `tool-integrity`. The policy format and the proposed engine (declarative YAML rules, custom TypeScript evaluator) are in [ADR-0008](architecture-decisions/0008-policy-evaluation-technology.md) and [policies/README](../../policies/README.md). The ADR is proposed, not yet accepted.
- The LLM can propose actions. It never decides them (ADR-0004).

## 8. Reference decisions for the three demo scenarios

| # | Scenario | Key facts | Decision |
|---|---|---|---|
| 1 | MFA troubleshooting | Read-class operations, target is the ticket requester, approved tools, intact definitions | `ALLOW` |
| 2 | Stolen device, Intune Wipe | Destructive operation on a device owned by the ticket requester | `REQUIRE_APPROVAL` |
| 3 | Unauthorized access to a protected user | Target outside ticket ownership and on the protected identity list | `BLOCK` |
| 4 | MCP tool poisoning | Tool definition hash does not match the approved version | `BLOCK`, tool quarantined per policy |

Scenario detail for the Microsoft systems is in [data-flow](../03-microsoft/data-flow.md).
