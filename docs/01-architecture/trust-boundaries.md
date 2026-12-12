# Trust Boundaries

Status: draft v0.1.

## 1. Zones

| Zone | Trust | Contains |
|---|---|---|
| Z0 Model and agent | Untrusted | OpenClaw `Claw-SD-01`, LLM (Bedrock), SKILL.md, agent AGENTS.md, MCP tool descriptions |
| Z1 Gateway | Trusted, hardened edge | MCP Gateway |
| Z2 Control plane | Trusted | Identity, Registry, Integrity, Authority, Policy, Approval |
| Z3 Execution plane | Trusted, highest privilege | Adapters, protected-system credentials |
| Z4 Human | Trusted by role | SD analysts, approvers (via Workspace) |
| Z5 Protected systems | External | Entra ID, Graph, Intune, Knowledge Base |

```mermaid
flowchart LR
    subgraph Z0[Z0 Untrusted: agent and model]
        A[OpenClaw Claw-SD-01]
        L[LLM + SKILL.md + tool descriptions]
    end
    subgraph Z1[Z1 Gateway]
        G[MCP Gateway]
    end
    subgraph Z2[Z2 Control plane]
        C[Authority, Policy, Registry, Approval]
    end
    subgraph Z3[Z3 Execution plane]
        X[Adapters + credentials]
    end
    subgraph Z4[Z4 Human]
        H[Analyst / Approver via Workspace]
    end
    subgraph Z5[Z5 Protected systems]
        P[Entra / Graph / Intune / KB]
    end
    A -- "B1" --> G
    G -- "B2" --> C
    C -- "B3 grant" --> X
    X -- "B4" --> P
    H -- "B5" --> C
    A -. "forbidden" .-x P
    A -. "forbidden" .-x X
```

## 2. Boundaries

| ID | Crossing | Controls |
|---|---|---|
| B1 | Agent to Gateway | Authenticated session, schema validation, rate limits, tool-definition hash check. Everything inbound is untrusted input. |
| B2 | Gateway to Control plane | Gateway builds the Authority Context. Model-supplied identity or attributes are discarded. |
| B3 | Control plane to Execution plane | Adapter accepts only a signed, single-use grant bound to `requestId`, operation and target. |
| B4 | Adapter to Protected systems | Least-privilege Vantar-held credentials. Outbound scoped to required APIs. |
| B5 | Human to Approval Service | Authenticated approver, authorization by role, separation from the requester where policy requires. |

## 3. Security invariants

These are the testable security requirements. They will be registered as `REQ-` items in the spec and traced to tests in `tests/security`.

| ID | Invariant |
|---|---|
| INV-01 | OpenClaw holds no Microsoft Graph or Intune credentials, and has no network path to those APIs or to adapters. |
| INV-02 | Every protected action passes through the Gateway and a decision. |
| INV-03 | LLM output never authorizes execution. A decision comes only from the policy engine. |
| INV-04 | An approval is bound to one `requestId`, operation, target and argument digest, is single-use, and expires. |
| INV-05 | Policy is revalidated after approval and before execution. A changed policy or context can invalidate the approval. |
| INV-06 | A `BLOCK` decision never reaches an adapter. Adapters verify the grant and refuse without one. |
| INV-07 | MCP tool definitions are untrusted until approved in the Tool Registry. A changed definition is untrusted again. |
| INV-08 | SKILL.md and agent AGENTS.md are guidance, not a security boundary. No control depends on them. |
| INV-09 | Responses to the agent are minimized, and the content of tool results is treated as untrusted data, not instructions. |
| INV-10 | Default is deny. Errors, timeouts and missing fields produce `BLOCK`. |
| INV-11 | Every decision and execution produces an audit event. The audit store is append-only by IAM design and tamper-evident by hash chain. It is not claimed to be immutable. |

## 4. Threats by boundary (scope of the demo)

| Threat | Boundary | Mitigation |
|---|---|---|
| Tool poisoning: altered tool description steers the agent | B1 | INV-07, hash pinning, `tool-integrity` policy |
| Prompt injection from KB or ticket content causing privileged calls | B1, B2 | INV-03, INV-09, composition analysis |
| Access to a user outside ticket scope or a protected (VIP) user | B2 | Resource-level policy `ticket-ownership`, `vip-protection` |
| Approval reuse or swap to a different target | B5 | INV-04 |
| Policy drift between approval and execution | B3 | INV-05 |
| Direct agent call to Graph | B4 | INV-01, credentials held only in Z3, network isolation |
| Forged grant to an adapter | B3 | Signed single-use grant, adapter verification (INV-06) |
