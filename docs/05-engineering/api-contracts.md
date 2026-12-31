# API Contracts

Status: draft v0.1 (proposal, pending A's approval in A-003 and A-003). Owner: A. Consumers: B (workspace, Amplify), C (agent host). Existing definitions are linked, not repeated: `AuthorityContext` and `AuthorityDecision` in [runtime-authority-model](../01-architecture/runtime-authority-model.md), tool surface and agent-facing result in [mcp-integration](../04-agent/mcp-integration.md), adapter request and response in [Microsoft data flow](../03-microsoft/data-flow.md).

## 1. Principles

- **Single source of truth:** JSON Schema files in `packages/contracts/schemas/`, with TypeScript types generated from them. HTTP routes are described in `packages/contracts/openapi/`. A hand-written type that duplicates a schema is a defect.
- **Validate at every trust boundary:** gateway input, adapter input, AppSync resolvers, and any value read back from storage that a less-trusted component could have written.
- **Strict by default:** `additionalProperties: false`, explicit maximum lengths, enumerated values.
- **Versioned:** `contracts-vMAJOR.MINOR`. Additive optional fields are minor. Anything else is major and needs both consumers to acknowledge.
- **A owns it.** B and C propose changes with a `contract-change` issue (see [responsibilities](../06-team/responsibilities.md)). The Amplify Data models must match the schemas field for field.
- **Idempotency and correlation:** every request has a `requestId`. State-changing calls are idempotent per `requestId`.

## 2. API inventory

| API | Caller to callee | Authentication | Contract |
|---|---|---|---|
| MCP `/mcp` | `vantar-link` (for OpenClaw) to gateway | Session token | MCP tools, see [mcp-integration](../04-agent/mcp-integration.md) sections 3 and 4 |
| `POST /agent/sessions` | `vantar-link` to gateway | Agent token | Section 3 |
| `POST /agent/sessions/{sessionId}/close` | `vantar-link` to gateway | Agent token | Section 3 |
| `POST /agent/reports` | `vantar-link` to gateway | Session token | Section 3 |
| Workspace API (AppSync) | Browser to AppSync | Cognito user pool, group rules | Section 4 |
| Create approval | Gateway to AppSync | IAM (gateway role) | Section 4 |
| Adapter invoke | Gateway or approval resolver to adapter | IAM resource policy plus grant | Section 5 |
| Audit write | Gateway, resolver, adapters to audit table | IAM, `PutItem` only | Section 7 |

All routes marked **[proposal]** below remain proposals until approved.

## 3. Agent control routes [proposal]

`POST /agent/sessions` request: `{ "agentId": string }`. The gateway chooses the next ticket assigned to that agent. The caller cannot name a ticket.
Response `201`: `{ "sessionId", "sessionToken", "ticketId", "expiresAt" }`. `204` when there is no assigned work.

`POST /agent/sessions/{sessionId}/close` request: `{ "reason": "COMPLETE" | "ESCALATED" | "BLOCKED" | "TIMEOUT" | "PENDING_APPROVAL" }`. `PENDING_APPROVAL` keeps the ticket session open for resume. Response `204`.

`POST /agent/reports` request: `{ "sessionId", "status": "COMPLETE" | "PENDING_APPROVAL" | "BLOCKED" | "ESCALATE", "reportText": string (max 20000) }`. Stored as untrusted text. Response `202`.

Error envelope for all HTTP routes: `{ "error": { "code": string, "message": string, "requestId": string } }`.

| Status | Meaning |
|---|---|
| 400 | Malformed JSON |
| 401 | Missing, unknown, revoked or expired token |
| 403 | Valid token, not allowed for this route or resource |
| 404 | Unknown resource (also used to avoid revealing existence) |
| 409 | State conflict (for example session already closed) |
| 413 | Body too large |
| 422 | Schema validation failed |
| 429 | Rate limited, with `Retry-After` |
| 5xx | Fault. The caller must treat the outcome of state-changing calls as unknown and check status before retrying. |

## 4. Workspace API (AppSync)

Models and custom operations. Types are generated from the schemas. Authorization uses Cognito groups `Admin`, `Approver`, `Viewer`.

| Operation | Kind | Allowed | Notes |
|---|---|---|---|
| `Agent` list, get | Query | Admin, Viewer | Never returns token material |
| `Agent` create, update, `issueAgentToken`, `revokeAgentToken` | Mutation | Admin | Token shown once, stored hashed |
| `Approval` list, get | Query | Approver, Admin, Viewer | Fields per `ApprovalRecord` |
| `onApprovalChange` | Subscription | Approver, Admin, Viewer | Fires on create and update |
| `createApproval` | Mutation | Gateway role only (IAM). Not exposed to user pools. | Publishes the subscription event |
| `resolveApproval(approvalId, decision: APPROVE or REJECT)` | Mutation | Approver | Server checks status, expiry, binding, requester not equal to approver, revalidation |
| `getDecision(requestId)`, `listDecisions(filter)` | Query | Admin, Viewer, Approver | Served from the audit reader |
| `listAuditEvents(requestId or sessionId)` | Query | Admin, Viewer, Approver | Read-only audit reader |

`ApprovalRecord` (design): `approvalId`, `requestId`, `agentId`, `sessionId`, `taskId`, `operation`, `target {type,id}`, `targetSummary` (display fields for the approver), `argsDigest`, `policyVersion`, `status` (`PENDING`, `APPROVED`, `EXECUTED`, `REJECTED`, `EXPIRED`, `BLOCKED`, `FAILED`), `requestedAt`, `expiresAt`, `resolvedBy`, `resolvedAt`, `executionOutcome` (minimized), `version` (for conditional updates).

## 5. Grant and adapter contract

- Adapter request and response: [Microsoft data flow](../03-microsoft/data-flow.md) section 2.
- **Grant claims** (design): `grantId`, `requestId`, `operation`, `target {type,id}`, `paramsDigest`, `approvalId` (optional), `policyVersion`, `issuedAt`, `expiresAt` (seconds, not minutes), `nonce`. The signature is a KMS HMAC over the canonical JSON of the claims. Adapters verify the signature, expiry, binding to the call, and that `grantId` has not been used.
- A grant is never given to the agent. It exists only inside Vantar.

## 6. Contract change process

1. Open a `contract-change` issue with the reason and the consumers affected.
2. A approves or rejects. Approved changes update the schema, the generated types, fixtures and this document in one pull request.
3. CI validates all fixtures against the new schemas and runs consumer checks.
4. A tags `contracts-vX.Y`. Consumers update within one working day.

The issue form is `.github/ISSUE_TEMPLATE/contract-change.yml`.

### 6.1 Changes included in v0.1 before tagging (D-071 tenant fields, D-073 grant `keyId`, D-074 `effectiveAuthority`)
Additive for the agent surface, breaking for producers: new required fields. v0.1 was never tagged, so the fields are part of v0.1 itself (`0.1.0-draft`) and no major bump is needed. After the `contracts-v0.1` tag, a new required field is a major change (section 1).

| Contract | Field | Required | Source |
|---|---|---|---|
| `Ticket` | `tenantId` | yes | Ticket source (B-007 `Ticket` model), never the agent |
| `AuthorityContext` | `tenantId` | yes | Requester tenant, copied from the verified ticket record |
| `AuthorityContext` | `agentTenantId` | yes | Agent registration |
| `TargetResource` | `tenantId` | no (schema) | Verified registries (A-009). Policy requires it for `user` and `device` targets |
| `AuditEvent` envelope | `tenantId` | yes | Gateway, from the session's ticket record |
| `GrantClaims` (D-073) | `keyId` | yes | Signer key id, set by `issueGrant` and covered by the MAC. The adapter picks the verification key by it (key rotation) |
| `AuthorityEvaluationPayload` (D-074) | `effectiveAuthority` | no | Authority engine. New definition `EffectiveAuthority`. Optional, so existing audit events and hash vectors do not change |

Rules:
- `tenantId` comes only from the ticket record, the agent registration and verified registries. It never comes from the agent or from tool arguments. The `*Arguments` schemas reject it as an extra property (fixtures `<Type>.tenant-id.json`).
- Any mismatch between requester tenant, agent tenant and target tenant gives `BLOCK` (A-016, A-025).
- The audit envelope change alters the canonical JSON. The hash vectors in `packages/contracts/fixtures/hash-vectors.json` are regenerated; `paramsDigest` is unchanged.
`EffectiveAuthority` shape (D-074), aligned to the evaluator `evaluateEffectiveAuthority` in `services/authority-engine/src/effective-authority.ts`:

- `delta.effectiveNotJustified` is a list of `{ operation, resource: { type, id }, basis }` pairs (same shape as `effective` items). `delta.declaredNotEffective` is a list of capability strings (1 to 64 characters, at most 50).
- `reason` is optional and present only when `valid` is `false`. It is one of the evaluator's fixed reason strings (for example `unknown operation`, `facts malformed`), never an input value, at most 200 characters. The schema does not enumerate them, so a new evaluator reason needs no contract change. When `valid` is `false`, treat the result as `BLOCK`; the evaluator then sets all three flags to `true` and returns empty `effective` and `delta` lists.
- `packages/contracts/test/effective-authority-schema.test.ts` validates real evaluator results against the schema, so the two cannot drift silently.

Key lookup for rotation (D-073), in `@vantar/grants`:

- `KeyRing` is `get(keyId): Signer | undefined`; `createKeyRing(signers)` is the in-memory implementation (duplicate ids throw).
- `verifyGrant` takes either one `Signer` (unchanged) or a `KeyRing`. With a key ring it reads `claims.keyId` from the still unverified grant only to choose the key, rejects an unknown id with `UNKNOWN_KEY_ID` before any other processing (a missing or malformed id is `MALFORMED_GRANT`), verifies the MAC with the chosen key, and then still requires `claims.keyId` to equal the chosen signer's `keyId` (`KEY_ID_MISMATCH`). A forged `keyId` cannot select a key that did not sign the claims, because the MAC must verify. Passing neither or both of `verify` and `get` is rejected as `INTERNAL_ERROR`.
- `isGrantClaims` validates every required claim, including both `keyId` and `grantId`.

## 7. Audit event contract

### 7.1 Event categories

The audit trail records six separate kinds of event, never merged into one record, so each step can be attributed, queried and tested on its own.

| Category | `eventType` values | What it records |
|---|---|---|
| Tool request | `tool.request` | What the agent asked for: tool, operation, requested target, argument digest, session, presented definition hash |
| Authority evaluation | `authority.evaluation` | Resolved delegated identity and target attributes, effective authority, capabilities, composition result, tool integrity result |
| Policy decision | `policy.decision` | `ALLOW`, `REQUIRE_APPROVAL` or `BLOCK`, policy and rule ids, policy version |
| Approval | `approval.requested`, `approval.resolved`, `approval.revalidated`, `approval.consumed` | Approver identity and role, outcome, binding digest, revalidation result |
| Execution | `execution.started` | Grant id, adapter, attempt recorded before the call |
| Execution outcome | `execution.outcome` | Result status, mode (live or dry-run), upstream request ids, error code. Records `OUTCOME_UNKNOWN` when applicable. |

[execution-lifecycle](../01-architecture/execution-lifecycle.md) section 5 uses these names.

### 7.2 Envelope

```ts
interface AuditEvent {
  schemaVersion: string;
  eventId: string;            // unique, sortable
  eventType: string;          // see table
  category: "TOOL_REQUEST" | "AUTHORITY_EVALUATION" | "POLICY_DECISION"
          | "APPROVAL" | "EXECUTION" | "EXECUTION_OUTCOME";
  requestId: string;
  sequence: number;           // monotonic within a requestId
  occurredAt: string;         // ISO 8601
  agentId: string;
  sessionId: string;
  taskId: string;
  tenantId: string;           // requester tenant from the ticket record (D-071)
  actor: { type: "AGENT" | "SYSTEM" | "HUMAN" | "ADAPTER"; id: string };
  policyVersion?: string;
  payload: Record<string, unknown>;   // category-specific, validated by schema
  prevEventHash: string | null;       // hash of the previous event for this requestId
  eventHash: string;                  // hash over the canonical event including prevEventHash
}
```

Payloads hold identifiers and digests, not secrets, tokens or full argument values.

### 7.3 Integrity: what DynamoDB does and does not give

DynamoDB is not immutable by default. Any principal with write permission to the table can overwrite or delete items. The design therefore provides append-only behavior and tamper evidence by explicit controls, and states what remains possible.

| Control | Effect | Limit |
|---|---|---|
| IAM: audit writers get `PutItem` only. No `UpdateItem` or `DeleteItem` for any Vantar role. | Application bugs and compromised Vantar roles cannot rewrite history | Account administrators and anyone who can change IAM can still alter items |
| Conditional put (`attribute_not_exists` on the key) | An event id or sequence cannot be overwritten by a duplicate write | Applies only to writes that use it |
| Hash chain per `requestId` (`prevEventHash`, `eventHash`) | Altering or removing an event breaks the chain, which a verification job can detect | Detects, does not prevent. Does not cover deletion of a whole request chain without an external anchor |
| Periodic export to S3 with Object Lock (optional, post-MVP unless time allows) | Gives a retention-enforced copy outside the table | Adds cost and setup. Retention mode and period are open decisions |
| DynamoDB point-in-time recovery (optional) | Restores after accidental loss | Not tamper evidence |

The design claims tamper-evident and append-only by IAM, not immutable.

### 7.4 Write rules

- Events are written in order, before the step they describe takes effect: `execution.started` before the adapter calls the target, `policy.decision` before the response is returned.
- If `tool.request`, `authority.evaluation`, `policy.decision` or `execution.started` cannot be written, the request ends as `BLOCK` and nothing is executed (INV-10, INV-11).
- `execution.outcome` is written after the call. If that write fails, the adapter retries, then raises an alarm and an `AUDIT_GAP` marker, because the action already happened and cannot be undone.
- Each category has its own schema and tests (see [testing-strategy](testing-strategy.md) SEC-15).

## 8. Open items

| Item | Owner | Task |
|---|---|---|
| Approve agent control routes and two-level token model | A | A-003 |
| Final names for reason and error codes | A | A-003 |
| Hash canonicalization (JSON canonical form) for definitions, grants and audit events | A | C-014/A-037, A-018, B-013 |
| S3 export and Object Lock decision | A and B | decision log |
