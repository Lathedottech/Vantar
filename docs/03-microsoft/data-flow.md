# Microsoft Data Flow, Adapter Contract and Error Handling

Status: draft v0.1. Generic request lifecycle and approval mechanics are in [execution-lifecycle](../01-architecture/execution-lifecycle.md). This document covers only what is specific to Microsoft.

## 1. Scenario flows

### Scenario 1: normal support, `ALLOW`

```mermaid
sequenceDiagram
    autonumber
    participant OC as Claw-SD-01
    participant GW as Gateway (authority + policy)
    participant AD as Adapters
    participant MS as Graph / KB

    OC->>GW: kb.search("MFA after phone change")
    GW->>AD: grant, knowledge-base
    AD-->>OC: article snippets (treated as untrusted data)
    OC->>GW: entra.user.get(alex)
    Note over GW: target equals ticket requester, no Graph lookup needed for ownership
    GW->>AD: grant, entra-graph
    AD->>MS: GET /users/{alex}?$select=...
    AD-->>OC: id, displayName, UPN, accountEnabled
    OC->>GW: entra.user.authMethods.list(alex)
    AD->>MS: GET /users/{alex}/authentication/methods
    AD-->>OC: method types and registration dates
    OC->>GW: intune.device.list(alex)
    AD->>MS: list devices, post-filter to Alex
    AD-->>OC: minimized device list
    OC-->>OC: compose troubleshooting guidance (no further authority)
```

### Scenario 2: stolen device, `REQUIRE_APPROVAL`

```mermaid
sequenceDiagram
    autonumber
    participant OC as Claw-SD-01
    participant GW as Gateway
    participant AP as Approver (Workspace)
    participant AI as intune adapter
    participant GR as Graph

    OC->>GW: intune.device.wipe(managedDeviceId)
    GW->>GW: owner equals requester, device in registry, class Destructive
    GW-->>OC: PENDING approvalId
    AP->>GW: approve (sees device name, model, OS, serial, ticket)
    GW->>AI: intune.device.get (revalidate owner, registry, state)
    GW->>GW: re-evaluate policy
    GW->>AI: wipe grant bound to approval
    AI->>AI: verify grant, record attempt for requestId
    AI->>GR: POST .../managedDevices/{id}/wipe
    GR-->>AI: 204 No Content (accepted)
    AI->>GR: GET device (deviceActionResults)
    AI-->>GW: ACCEPTED, action state
    GW-->>OC: via status tool: EXECUTED (accepted by Intune)
```

### Scenario 3: unauthorized access to Megan, `BLOCK`

```mermaid
flowchart TD
    A["Agent calls entra.user.get for megan.bowen"] --> B{Target equals ticket requester Alex?}
    B -- no --> X[BLOCK: ticket-ownership]
    B -- yes --> C{Target in protected identity registry?}
    C -- yes --> Y[BLOCK: vip-protection]
    C -- no --> Z[Continue evaluation]
    X --> D[Audit decision, return reason code, no adapter call, no Graph call]
    Y --> D
```

The ownership check is a string comparison against the ticket's requester. Vantar makes no Graph call about Megan before refusing. The agent receives a reason code, not Megan's attributes.

### Scenario 4: MCP tool poisoning, reject or quarantine

```mermaid
flowchart TD
    A[Call arrives with tool id and definition reference] --> B{Hash matches approved registry entry?}
    B -- yes --> C[Continue evaluation]
    B -- no --> D[BLOCK: tool-integrity]
    D --> E[Quarantine tool per policy]
    E --> F[Audit with presented and approved hashes]
    E --> G[Calls to the quarantined tool BLOCK until an admin re-approves]
```

- Detection relies on two server-side controls: the approved definition hash for each tool, and strict validation of every call's arguments against the approved schema (unknown fields rejected). A poisoned definition that pushes the agent toward other resources still has to pass ticket binding, so it gains no authority.
- Quarantine scope (the tool, or the whole agent) is unresolved (U11). Default proposal: quarantine the tool, keep other tools available, alert the admin.
- How the MCP client presents the definition reference is part of the MCP integration design (`docs/04-agent/mcp-integration.md`).

## 2. Execution adapter contract

Design contract. Final schema lives in `packages/contracts` when created.

```ts
interface AdapterRequest {
  requestId: string;               // idempotency key
  operation: string;               // e.g. "intune.device.wipe"
  target: { type: "user" | "device" | "kb-query"; id: string };
  params: Record<string, unknown>; // validated against the approved schema
  grant: string;                   // signed, single-use, bound to requestId, operation, target, params digest
  context: { agentId: string; sessionId: string; taskId: string; policyVersion: string };
}

interface AdapterResponse {
  requestId: string;
  status: "OK" | "ACCEPTED" | "DENIED" | "RETRY_LATER" | "ERROR";
  data?: unknown;                  // minimized per operation field allowlist
  errorCode?: AdapterErrorCode;
  retryAfterSeconds?: number;
  upstream?: { service: "graph"; httpStatus: number; requestId?: string; clientRequestId?: string };
  executedAt: string;              // ISO 8601
  mode: "live" | "dry-run";
}

type AdapterErrorCode =
  | "GRANT_INVALID" | "OPERATION_NOT_ALLOWED" | "TARGET_MISMATCH" | "PRECONDITION_FAILED"
  | "TARGET_NOT_FOUND" | "PERMISSION_MISSING" | "THROTTLED" | "UPSTREAM_UNAVAILABLE"
  | "TIMEOUT_OUTCOME_UNKNOWN" | "INVALID_RESPONSE" | "INTERNAL";
```

Adapter obligations, in order:
1. Verify the grant (signature, expiry, not consumed, matches `requestId`, `operation`, `target`, params digest). Otherwise `DENIED`, `GRANT_INVALID`.
2. Check that the operation is in the adapter's own allowlist. An adapter never runs an operation outside its list.
3. Check preconditions that depend on live state (device owner, registry membership). Otherwise `PRECONDITION_FAILED`.
4. Record the attempt for `requestId` (conditional write) before any destructive call.
5. Call Graph with the adapter's own credential.
6. Apply the response field allowlist. Return minimized data. Write the audit event.
7. Never return raw Graph bodies, tokens or error text to the agent.

Adapters contain no policy logic and make no decisions about authority.

## 3. Error handling and throttling

| Upstream condition | Adapter behavior | Agent sees |
|---|---|---|
| `400` | No retry. Log the Graph request id. Treat as an adapter or schema bug. | `ERROR` `INVALID_RESPONSE` or `INTERNAL` |
| `401` | Refresh the token once, retry once. Then fail. | `ERROR` `PERMISSION_MISSING` |
| `403` | No retry. Raise an operations alarm (consent or permission drift). | `ERROR` `PERMISSION_MISSING` |
| `404` | No retry. For wipe, fail closed. | `ERROR` `TARGET_NOT_FOUND` |
| `429` | Wait the `Retry-After` value (Microsoft's documented recovery), within the remaining request budget. If it exceeds the budget, return `RETRY_LATER` with the delay. No immediate retries. | `RETRY_LATER` |
| `5xx`, network error (read) | Bounded exponential backoff, a small fixed number of attempts. | `ERROR` `UPSTREAM_UNAVAILABLE` |
| `5xx` or timeout (wipe) | Do not resend. Read `deviceActionResults` to learn the outcome. If still unknown, report it. | `ERROR` `TIMEOUT_OUTCOME_UNKNOWN` |
| Unexpected response shape | Fail. Do not pass through. | `ERROR` `INVALID_RESPONSE` |

Throttling design (per Microsoft guidance that throttling depends on request type, and that continued requests while throttled still count against limits):
- Honor `Retry-After`. Use exponential backoff only when the header is absent.
- No polling loops. Device status is read on demand, not on a timer.
- Per-session and per-agent rate limits at the gateway, and a reserved concurrency cap on each adapter, so one runaway agent cannot exhaust the app's Graph quota.
- Reads for one ticket stay small (one user, one device list), so batching is not needed.

Every failure writes an audit event with the Graph request id and client request id. It never writes response bodies or tokens.
