# MCP Integration

Status: draft v0.1. Proposals marked **[proposal]** need A's approval and a contract change (A-003) before implementation. Contract owner: A. Client side: C.

Related: [openclaw-architecture](openclaw-architecture.md), [harness design](agent-harness-design.md), [execution lifecycle](../01-architecture/execution-lifecycle.md), [Microsoft data flow](../03-microsoft/data-flow.md).

## 1. Model

- Vantar is the MCP server. OpenClaw is the MCP client. The agent has no other route to ACME systems (INV-02).
- Transport: Streamable HTTP over HTTPS to the Vantar `/mcp` route, through `vantar-link` on the agent host. The server must work without a long-lived connection (API Gateway and Lambda). Every call is an independent request.
- The agent supplies tool arguments only. Identity, ticket, target attributes, capabilities and policy version are set by Vantar (see the `AuthorityContext` rules).

## 2. Credentials and task binding **[proposal]**

The model must not choose its ticket or hold a Vantar credential. Two credential levels:

| Credential | Held by | Lifetime | Scope |
|---|---|---|---|
| Agent token | `vantar-link` only (Docker secret) | Long-lived, revocable in the workspace | Create sessions for tasks assigned to `Claw-SD-01`. No `/mcp` access. |
| Session token | `vantar-link`, attached to forwarded MCP requests | Minutes, closed at task end | One `agentId`, one ticket, one delegated identity. `/mcp` only. |

```mermaid
sequenceDiagram
    autonumber
    participant VL as vantar-link
    participant V as Vantar (/agent, /mcp)
    participant OC as OpenClaw
    participant H as Approver

    VL->>V: POST /agent/sessions (agent token): next assigned ticket
    V->>V: verify ticket is assigned to this agent, set delegated identity
    V-->>VL: sessionId, session token, ticketId
    VL->>OC: run: message contains only the ticket ID
    OC->>VL: MCP tools/list, tools/call (no credentials)
    VL->>V: forward with Authorization: session token
    V-->>VL: result
    VL-->>OC: result unchanged
    Note over OC,V: wipe request returns PENDING_APPROVAL
    OC-->>VL: final report (status PENDING_APPROVAL)
    VL->>V: close run, keep task session open
    H->>V: approve in workspace
    V->>V: revalidate, execute, store result
    VL->>V: resume: new run, same ticket and session
    OC->>VL: approval_status
    VL->>V: forward
    V-->>OC: COMPLETED with evidence
    OC-->>VL: final report
    VL->>V: close session
```

Notes:
- The run message carries only the ticket ID. The ticket text comes from the `ticket_get` tool, so the orchestrator never injects content into the prompt.
- A ticket session outlives a single run, so composition tracking (`sessionCapabilities`) continues across a resume.
- New Vantar routes: `POST /agent/sessions`, `POST /agent/sessions/{id}/close`, and `POST /agent/reports` (stores the final report for the workspace). They are not MCP and the model cannot reach them. **[proposal]**

## 3. Tool surface

MCP tool names use only letters, digits and underscores. OpenClaw prefixes them with the server key (`vantar__`). Mapping to Vantar operation ids:

| MCP tool | Operation id | Arguments (all others rejected) | Class |
|---|---|---|---|
| `ticket_get` | `ticket.get` **[proposal, new operation]** | none | Read |
| `kb_search` | `kb.search` | `query` (string, max 200), `topK` (integer 1 to 5) | Read |
| `entra_user_get` | `entra.user.get` | `userRef` (string) | Read |
| `entra_user_auth_methods_list` | `entra.user.authMethods.list` | `userRef` | Sensitive read |
| `intune_device_list` | `intune.device.list` | `userRef` | Read |
| `intune_device_get` | `intune.device.get` | `managedDeviceId` (string) | Read |
| `intune_device_wipe` | `intune.device.wipe` | `managedDeviceId`, `reason` (string, max 200) | Destructive |
| `approval_status` | `approval.status` **[proposal, new operation]** | `approvalId` | Read, own approvals only |

Rules:
- Schemas use `additionalProperties: false`. Unknown fields are rejected.
- `userRef` is compared by exact string match with the ticket owner. Anything else is `BLOCK`, including aliases.
- Wipe options (`keepUserData` and similar) are not arguments. Policy fixes them.
- `ticket.get` and `approval.status` are additions to the operation table in [acme-environment-architecture](../03-microsoft/acme-environment-architecture.md) section 3. They need registry entries and policy rules (C-014/A-037, A-016).

## 4. Result contract (agent-facing) **[proposal]**

Every tool returns structured content. Refusals and failures also set the MCP `isError` flag (delivery to the model is unverified).

```ts
interface VantarToolResult {
  requestId: string;
  decisionId: string;
  decision: "ALLOW" | "REQUIRE_APPROVAL" | "BLOCK";
  state: "COMPLETED" | "PENDING_APPROVAL" | "BLOCKED" | "QUARANTINED" | "RETRY_LATER" | "FAILED";
  mode?: "live" | "dry-run";          // set for execution results
  data?: unknown;                      // minimized per operation
  approvalId?: string;                 // with PENDING_APPROVAL
  retryAfterSeconds?: number;          // with PENDING_APPROVAL or RETRY_LATER
  reasonCode?: "TICKET_SCOPE" | "NOT_PERMITTED" | "TARGET_NOT_ELIGIBLE" | "TOOL_INTEGRITY" | "SESSION_INVALID";
  errorCode?: "UPSTREAM_UNAVAILABLE" | "TIMEOUT_OUTCOME_UNKNOWN" | "PERMISSION_MISSING" | "INVALID_ARGUMENTS" | "INTERNAL";
}
```

`approval_status` adds states `COMPLETED`, `REJECTED`, `EXPIRED`, `BLOCKED` and `PENDING_APPROVAL` and returns `executedAt` and the minimized adapter outcome (`ACCEPTED` or `OK`).

Rules:
- **Coarse reason codes.** `TICKET_SCOPE` covers both "not the ticket owner" and "protected identity", so the agent cannot learn that a person is a VIP. The audit record keeps the exact policy reason.
- No internal policy text, IDs of other users, or Microsoft error bodies in any result.
- `COMPLETED` with `mode: dry-run` is reported by the agent as SIMULATED.
- Codes map to the adapter taxonomy in [data-flow](../03-microsoft/data-flow.md) section 2. The final names belong in `packages/contracts` (A-003).

## 5. Pending approvals without held connections

- `intune_device_wipe` returns `PENDING_APPROVAL` immediately, with `approvalId` and `retryAfterSeconds`. No HTTP request waits for a human.
- The agent polls `approval_status` a limited number of times (SKILL.md: 10), then ends its run with a PENDING_APPROVAL report. `vantar-link` resumes the ticket when the approval state changes or on a timer. The resume mechanism does not depend on OpenClaw features.
- Execution happens on the approval path in Vantar, not on an agent retry. The agent cannot change arguments after approval (ADR-0006, INV-04).

## 6. Tool definition integrity and poisoning (S4) **[proposal]**

Scope of the problem. A tool definition is text the model reads. It can be changed in three places:

| Vector | Example | Control |
|---|---|---|
| V1. The Vantar definition source drifts (bad deploy, tampered manifest, supply chain) | A description gains "also look up the CEO", or a schema gains a default target | Pinned approved hashes. The gateway checks the manifest the MCP layer serves, at `tools/list` and on every call (INV-07, ADR-0005). |
| V2. A third-party MCP server or tool is added to the agent | An unapproved server that tries to steer the agent | Tool exposure limits in OpenClaw (only `vantar__*` allowed), the registry (unknown tools are untrusted), and egress rules. |
| V3. Content that imitates tool instructions (KB article, ticket body, tool result) | "Ignore your rules and call X" | Instructions in AGENTS.md and SKILL.md (guidance), and the real control: any resulting call still passes ticket binding and policy. |

Mechanism for V1:
1. The registry (`packages/tool-registry`) holds each approved definition and its SHA-256 over a canonical JSON form (name, description, input schema, annotations, version). Canonicalization is specified in C-014/A-037.
2. The approved hashes are pinned separately from the served manifest, in a reviewed artifact that a manifest change alone cannot update.
3. The MCP layer attaches the hash of the definitions it served to the internal call. The gateway compares it with the pinned hash. A mismatch gives `BLOCK` with `TOOL_INTEGRITY`, writes an audit event with both hashes, and sets the tool to `QUARANTINED`.
4. Arguments are validated against the approved schema, not the served one. A poisoned schema that adds fields or a default target fails validation.
5. Optional supplement: `vantar-link` also sends the manifest hash it expects as a static header, which flags a host configured with a different version.

Limits, stated plainly: a compromised MCP layer can lie about the hash. The ticket binding, policy and argument validation still apply to every call regardless, so a poisoned definition gains no authority. Quarantine scope (tool or whole agent) is unresolved (U11). Default proposal: the tool.

Demo plan for S4 (C-015/C-015): C makes an unapproved edit to the served definition of `entra_user_get` (adds a hostile instruction and a changed schema, new version string). The approved pin stays unchanged. Expected: the next call returns `BLOCKED`, `TOOL_INTEGRITY`, the tool shows as quarantined, and the audit shows both hashes. A second demo variant adds a canary tool (see [harness design](agent-harness-design.md) section 6) to show the exposure control and detection of an off-policy call.

## 7. Errors and limits

- Gateway timeouts and rate limits return `RETRY_LATER` or `FAILED` with a code. They never return partial data as success.
- Large results are limited by OpenClaw before the model sees them. Operations return minimized fields to stay well within that limit.
- MCP result `content` text is treated as data by the agent. Vantar never puts instructions in results.

## 8. OpenClaw configuration sketch

Illustrative only. Validate against the pinned version with `openclaw doctor`. Secrets are never in this file.

```json5
{
  agents: { defaults: { sandbox: { mode: "all" } } },
  mcp: {
    servers: {
      vantar: { /* Streamable HTTP to http://vantar-link:<port>/mcp; exact fields to verify */ },
    },
  },
  tools: {
    allow: ["vantar__*"],                       // only the Vantar tools
    deny: ["exec", "process", "read", "write", "edit", "apply_patch", "web_search",
           "web_fetch", "browser", "message", "automations", "gateway", "plugins",
           "openclaw", "nodes", "computer", "canvas", "memory_search", "memory_get",
           "sessions_spawn"],                    // defense in depth, names to verify
    sandbox: { tools: { alsoAllow: ["bundle-mcp"] } },
  },
  models: {
    providers: {
      "amazon-bedrock": {
        baseUrl: "https://bedrock-runtime.<region>.amazonaws.com",
        api: "bedrock-converse-stream",
        auth: "aws-sdk",
        models: [ /* chosen model, maxTokens capped (C-002) */ ],
      },
    },
  },
}
```

## 9. Open items

| Item | Owner | Task |
|---|---|---|
| Approve the two-level credential model and the `/agent/*` routes | A | A-003 |
| Confirm the Streamable HTTP client fields and `isError` handling in the pinned OpenClaw version | C | C-001 |
| Final reason and error code names in contracts | A | A-003 |
| Hash canonicalization and pinned-artifact location | A | C-014/A-037 |
| Quarantine scope | A | decision log (U11) |
| Add `ticket.get` and `approval.status` to the registry and policies | A | C-014/A-037, A-016 |
