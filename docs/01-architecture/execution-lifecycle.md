# Execution Lifecycle

Status: draft v0.1. Field names come from [runtime-authority-model](runtime-authority-model.md). Invariants (INV-xx) come from [trust-boundaries](trust-boundaries.md).

## 1. Request lifecycle

```mermaid
sequenceDiagram
    autonumber
    participant A as Claw-SD-01
    participant G as MCP Gateway
    participant I as Identity / Registry / Integrity
    participant E as Authority Evaluator
    participant P as Policy Engine
    participant AP as Approval Service
    participant X as Execution Adapter
    participant M as Microsoft / KB
    participant AU as Audit

    A->>G: tools/call (session token, toolId, operation, args)
    G->>I: validate session, resolve delegated identity, verify tool hash
    G->>E: build Authority Context
    E->>E: effective authority + composition
    E->>P: evaluate(context)
    P-->>G: decision + reasons + policyVersion
    G->>AU: decision event
    alt ALLOW
        G->>X: execute(signed single-use grant)
        X->>X: verify grant, request, target
        X->>M: call with Vantar-held credential
        M-->>X: result
        X->>AU: execution event
        X-->>G: minimized result
        G-->>A: result + decisionId
    else REQUIRE_APPROVAL
        G->>AP: create approval(requestId, target, digest)
        G-->>A: pending(approvalId)
    else BLOCK
        G-->>A: denied(reasons code)
    end
```

Steps 1 to 7 of the evaluation pipeline are in the authority model, section 4.

## 2. Decision workflows

```mermaid
flowchart TD
    S[Tool call arrives] --> V{Session, tool hash,<br/>context valid?}
    V -- no --> B[BLOCK]
    V -- yes --> PE{Policy and<br/>composition result}
    PE -- no allow rule / deny rule / error --> B
    PE -- approval rule --> R[REQUIRE_APPROVAL]
    PE -- allow --> AL[ALLOW]
    AL --> EX[Issue grant, adapter executes]
    R --> Q[Approval queued]
    B --> AB[Audit, return denial, adapter never called]
    EX --> AE[Audit execution]
```

| Decision | Agent sees | Adapter called | Audit |
|---|---|---|---|
| ALLOW | Result | Yes | decision + execution |
| REQUIRE_APPROVAL | Pending, `approvalId` | Only after approval and revalidation | decision, approval, then execution |
| BLOCK | Denial with reason code, no internal policy detail | Never (INV-06) | decision |

## 3. Approval and revalidation

```mermaid
sequenceDiagram
    autonumber
    participant G as Gateway
    participant AP as Approval Service
    participant H as Approver (Workspace)
    participant P as Policy Engine
    participant X as Adapter

    G->>AP: create(requestId, op, target, argsDigest, policyVersion)
    AP->>H: notify, show target and operation
    H->>AP: approve / reject (authenticated)
    alt rejected or expired
        AP-->>G: closed
        Note over G: request ends as BLOCK
    else approved
        AP->>G: approval token (single-use, bound, expiring)
        G->>P: revalidate(fresh context, current policyVersion)
        alt still not BLOCK
            G->>X: execute(grant bound to approval)
            X->>X: verify binding, mark token consumed
        else changed to BLOCK
            G-->>G: discard approval, audit
        end
    end
```

Rules:
- The approval binds `requestId`, operation, `targetResource`, and a digest of normalized arguments. Any difference at execution time rejects the grant (INV-04).
- The token is single-use and expires. Policy and resource attributes are re-resolved after approval. Revalidation can only confirm or tighten, never relax, and any `BLOCK` result discards the approval (INV-05).
- The requester or the agent cannot approve their own request. Role rules for approvers are in the policy set (to be defined).

## 4. Execution isolation

- Adapters are separate modules with no policy logic and no inbound path from the agent.
- Each adapter holds only the credential and API scope its target needs. Entra/Graph, Intune and Knowledge Base are separated.
- An adapter executes only a grant that is signed by the control plane, unexpired, unconsumed, and matching the call it receives.
- Egress is limited to the required endpoints. Results are filtered before they return to the agent.

## 5. Audit event lifecycle

Six separate categories, defined with schemas in [api-contracts](../05-engineering/api-contracts.md) section 7.

```mermaid
flowchart LR
    E1[tool.request] --> E2[authority.evaluation]
    E2 --> E3[policy.decision]
    E3 --> E4[approval.requested]
    E4 --> E5[approval.resolved]
    E5 --> E6[approval.revalidated]
    E3 --> E7[execution.started]
    E6 --> E7
    E7 --> E8[execution.outcome]
```

- Events share `requestId`, plus `agentId`, `sessionId`, `taskId` and `policyVersion`, and are ordered by `sequence`.
- `execution.started` is written before the adapter calls the target. If any event before execution cannot be written, the request ends as `BLOCK` (INV-10, INV-11). If `execution.outcome` cannot be written after the call, the adapter retries and raises an alarm.
- The audit store is append-only by IAM design and tamper-evident through a hash chain. DynamoDB is not immutable by default and the design does not claim it is.
- Sensitive values (tokens, secrets, full payloads) are not logged. The argument digest stands in for them.
- Storage and retention are unresolved decisions.