# System Architecture

Status: draft v0.1. Design only. No component below is implemented.

Vantar is an independent Runtime Authority layer for AI agents. Thesis: **Declared Permissions ≠ Effective Authority.** Vantar decides, at execution time, what an agent can actually do, and returns `ALLOW`, `REQUIRE_APPROVAL` or `BLOCK`.

Related: [authority model](runtime-authority-model.md), [trust boundaries](trust-boundaries.md), [execution lifecycle](execution-lifecycle.md), [ADRs](architecture-decisions/).

## 1. Scope

First use case: ACME Corp Security Desk (SD) Support. Agent `Claw-SD-01` runs on OpenClaw, deployed independently of Vantar. Protected systems: Microsoft Entra ID, Microsoft Graph, Microsoft Intune, ACME Knowledge Base.

Vantar is not a chatbot, a SIEM, a generic dashboard, or a replacement for OpenClaw.

## 2. Control plane and execution plane

| Plane | Responsibility | Components |
|---|---|---|
| Control plane | Decides. Holds no credentials for protected systems. | Identity and Sessions, Tool Registry, Tool Integrity, Authority Evaluator, Composition Analysis, Policy Engine, Approval Service, Audit |
| Execution plane | Acts. Runs only requests carrying a valid `ALLOW` decision or an approved, revalidated approval. Holds the only protected-system credentials. | Execution Adapters |

The MCP Gateway sits between agent and control plane and is the only entry point for the agent. Adapters accept calls only from the gateway's execution path, never from the agent or the workspace UI directly (see ADR-0002, ADR-0003).

## 3. High-level architecture

```mermaid
flowchart LR
    Op[SD Analyst / Approver] --> WS[Vantar Workspace]
    Agent[Claw-SD-01 on OpenClaw] -->|MCP only| GW[MCP Gateway]
    WS --> CP
    GW --> CP[Control Plane<br/>authority decision]
    CP -->|decision + bound grant| EP[Execution Plane<br/>adapters]
    EP --> MS[Entra ID / Graph / Intune]
    EP --> KB[ACME Knowledge Base]
    CP --> AU[(Audit and Evidence)]
    EP --> AU
```

## 4. Component architecture

| # | Component | Plane | Responsibility | Repo location |
|---|---|---|---|---|
| 1 | Agent Identity and Session Management | Control | Issue and validate agent identity, session and task binding. Resolve delegated identity. | `packages/agent-identity`, `services/runtime-gateway` |
| 2 | MCP Gateway | Boundary | Single agent entry point. Authenticates the session, builds the Authority Context, orchestrates the decision. | `services/mcp-server`, `services/runtime-gateway` |
| 3 | Tool Registry | Control | Approved tool definitions, operations, risk class, resource schema. | `packages/tool-registry` |
| 4 | Tool Definition Integrity | Control | Compare presented tool definitions with approved hashes. Unapproved or changed means untrusted. | `packages/tool-registry`, policy `tool-integrity` |
| 5 | Effective Authority Evaluator | Control | Compute the authority the request would exercise, from identity, tool, resource and task. | `services/authority-engine` |
| 6 | Capability Composition Analysis | Control | Detect authority that arises from combining capabilities across calls in a session. | `services/authority-engine` |
| 7 | Deterministic Policy Engine | Control | Pure function: Authority Context and evaluated authority in, decision out. Technology: [ADR-0008](architecture-decisions/0008-policy-evaluation-technology.md) (proposed). | `services/policy-engine`, `policies/` |
| 8 | Human Approval Service | Control | Create, route and consume approvals bound to one request and target. | `services/approval-service` |
| 9 | Execution Adapters | Execution | Perform the operation against Entra/Graph, Intune, Knowledge Base. | `services/execution-adapters/*` |
| 10 | Audit and Evidence Service | Cross-cutting | Append-only record of every decision and execution. | `packages/audit-events` |

```mermaid
flowchart TB
    subgraph Boundary
        GW[MCP Gateway]
    end
    subgraph ControlPlane[Control plane]
        ID[Identity and Sessions]
        TR[Tool Registry]
        TI[Tool Integrity]
        AE[Authority Evaluator]
        CC[Composition Analysis]
        PE[Policy Engine]
        AP[Approval Service]
    end
    subgraph ExecutionPlane[Execution plane]
        EG[Entra / Graph adapter]
        IN[Intune adapter]
        KB[Knowledge Base adapter]
    end
    AU[(Audit and Evidence)]

    GW --> ID
    GW --> TI --> TR
    GW --> AE --> CC
    AE --> PE
    CC --> PE
    PE -.REQUIRE_APPROVAL.-> AP
    AP -.approved, revalidate.-> PE
    PE -->|ALLOW| EG & IN & KB
    GW --> AU
    PE --> AU
    AP --> AU
    EG & IN & KB --> AU
```

## 5. Agent-to-Vantar communication

- Agent to Vantar: MCP over an authenticated channel. The exact OpenClaw integration mechanism and version are unresolved. Whatever the mechanism, the agent's only route to protected systems is the gateway.
- Every call carries session credentials, not Microsoft credentials. The gateway derives identity from the session, never from model-supplied arguments.
- The gateway returns a decision, and on `ALLOW` or approved execution, the adapter's result. On `REQUIRE_APPROVAL` it returns a pending state with an approval reference.

## 6. Deployment architecture (logical)

Compute choices are unresolved. This view shows placement and network trust only.

```mermaid
flowchart LR
    subgraph Agent_Zone[Agent zone: untrusted]
        OC[OpenClaw Claw-SD-01<br/>Docker on EC2]
        BR[Amazon Bedrock model]
        OC --> BR
    end
    subgraph Vantar_AWS[Vantar backend: AWS account, compute TBD]
        GWY[MCP Gateway + Control plane]
        ADP[Execution adapters]
        DB[(DynamoDB: sessions, approvals, audit)]
        SEC[(Secret store: Graph credentials)]
        GWY --> ADP
        GWY --> DB
        ADP --> SEC
    end
    subgraph WorkspaceApp[Workspace: Amplify Gen 2]
        UI[React app + Cognito + AppSync]
    end
    subgraph Protected[Protected systems]
        M365[Entra ID / Graph / Intune]
        KBS[ACME Knowledge Base]
    end
    OC -->|MCP only| GWY
    UI --> GWY
    ADP --> M365
    ADP --> KBS
    OC -.no route.-x M365
```

Confirmed: Amplify Gen 2 hosts the workspace; OpenClaw runs separately (Docker on EC2) with Bedrock as its model. Not confirmed: Vantar backend compute, secret store product, audit storage.

## 7. Agent-to-Microsoft data flow

```mermaid
flowchart LR
    A[Claw-SD-01] -- "1 tool call (no credentials)" --> G[MCP Gateway]
    G -- "2 Authority Context" --> D[Authority + Policy decision]
    D -- "3 ALLOW / approved grant" --> X[Execution adapter]
    X -- "4 Graph / Intune call with Vantar-held credential" --> M[Microsoft APIs]
    M -- "5 response" --> X
    X -- "6 filtered result" --> G
    G -- "7 result + decision id" --> A
    A -. "direct call: no network path, no credential" .-x M
```

Results returned to the agent are minimized to what the task needs (see trust-boundaries, INV-09).

## 8. Open items

Tracked for the decision log: compute for backend services, policy evaluation technology, OpenClaw integration mechanism and version, Microsoft tenant permissions and licensing.
