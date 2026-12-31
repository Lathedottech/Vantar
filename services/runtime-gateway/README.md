# runtime-gateway

Task A-019. The gateway decision pipeline: `createGatewayPipeline(deps)` returns `{ handle, handleToolCall }`. `handleToolCall` is the `GatewayPipeline` interface of the MCP layer (`services/mcp-server/src/types.ts`, C-029); `handle` is the same function. It never throws. Every stage fails closed (INV-10). This is a library with stub adapters. Hosting is B-010, the MCP protocol layer is C-029, the real audit writer is B-013, approval persistence is B-032 and approval semantics are A-042.

Test: `node --test "services/runtime-gateway/test/*.test.ts"`

## Stages

| # | Stage | Module | Failure gives |
|---|---|---|---|
| 0 | Strict request parse: exactly `requestId`, `sessionToken`, `toolId`, `operation`, `arguments`, `presentedDefinitionHash`. Any other field (identity, tenant, capabilities, policy version, grant) is refused | `src/shapes.ts` | BLOCK `NOT_PERMITTED`, no audit |
| 1 | Session and ticket binding. The ticket, identity and agent come from the session record | `packages/agent-identity` | BLOCK `SESSION_INVALID`, no audit |
| 2 | Tool directory (unknown tool, unknown operation, tool and operation differ), argument digest, tool integrity facts with the server-side presented hash | `services/tool-integrity` | audited BLOCK `NOT_PERMITTED` |
| 3 | Authority Context | `services/authority-engine` `buildAuthorityContext` | audited BLOCK |
| 4 | Effective authority. Invalid gives BLOCK. A valid result can only tighten: an `ALLOW` or `REQUIRE_APPROVAL` whose effective authority exceeds the ticket scope, touches a protected identity or is not justified becomes BLOCK | `evaluateEffectiveAuthority` | audited BLOCK |
| 5 | Policy decision with the injected policy set and `expectedTenantId`. A malformed engine result is BLOCK. Quarantine is recorded with `recordQuarantine` (`checkAndRecord`) | `services/policy-engine`, `tool-integrity` | audited BLOCK |
| 6 | `tool.request`, `authority.evaluation`, `policy.decision` are written through `AuditSink` before anything else happens | `AuditSink` | BLOCK, nothing executes |
| 1b | Request id reservation (`deps.requests`), bound to the session. A duplicate is refused | `RequestRegistry` | BLOCK `NOT_PERMITTED`, no audit |
| 7 | `ALLOW`: issue a grant, write `execution.started`, call the adapter, write `execution.outcome`. `REQUIRE_APPROVAL`: write `approval.requested`, create a `PENDING` record. `BLOCK`: return | `packages/grants`, `ApprovalStore`, `ExecutionAdapter` | see below |

Every external call (audit, grant signer, approval store, adapter) has a timeout (`deps.timeouts`, default 5 s).

## What the agent receives

| Case | Result |
|---|---|
| `ALLOW`, adapter OK or ACCEPTED | `COMPLETED`, `mode` from the adapter (`dry-run` for the stubs), `outcome`, `executedAt`, `data` |
| `ALLOW`, adapter `RETRY_LATER` | `RETRY_LATER` with `retryAfterSeconds` |
| `ALLOW`, adapter DENIED or ERROR | `FAILED` with `PERMISSION_MISSING`, `UPSTREAM_UNAVAILABLE`, `TIMEOUT_OUTCOME_UNKNOWN` or `INTERNAL` |
| `ALLOW`, grant issue fails, adapter throws, times out or answers with an invalid response | `FAILED` (`INTERNAL`, or `TIMEOUT_OUTCOME_UNKNOWN`). The outcome is audited as `OUTCOME_UNKNOWN` |
| `REQUIRE_APPROVAL` | `PENDING_APPROVAL`, `approvalId`, `retryAfterSeconds`. No grant, no adapter call |
| `BLOCK` | `BLOCKED` with a coarse `reasonCode`, or `QUARANTINED` when a tool or session quarantine applies. Never policy internals, never an adapter call |
| Pre-execution audit write fails, or the approval record cannot be created | `BLOCKED` `NOT_PERMITTED`. Nothing executes |

Exact policy ids, rule ids and messages go to the `policy.decision` event only. Gateway-made reasons use policy id `POL-gateway` (`R-unknown-tool`, `R-tool-operation-mismatch`, `R-fail-closed-*`, `R-effective-authority-*`, `R-no-execution-path`, `R-quarantine-record-failed`).

## Use cases

| Case | Input | Result |
|---|---|---|
| UC-01 | Reads for Alex (`kb.search`, `entra.user.get`, `entra.user.authMethods.list`, `intune.device.list`, `intune.device.get`) | `ALLOW`, `COMPLETED`, dry-run, one stub call each. Another user: `BLOCK` `TICKET_SCOPE` |
| UC-02 | `intune.device.wipe` of Alex's registered test device | `REQUIRE_APPROVAL`, `PENDING_APPROVAL`, pending record, zero adapter calls, no grant. Another user's or an unknown device: `BLOCK` |
| UC-03 | Megan lookup / changed tool hash / canary | `BLOCK` `TICKET_SCOPE`; `QUARANTINED` `TOOL_INTEGRITY` (tool quarantined, later calls blocked); `QUARANTINED` `NOT_PERMITTED` (session quarantined, `signal: CANARY`). Zero adapter calls |

## Pieces in `src/`

- `pipeline.ts`: the pipeline.
- `types.ts`: `GatewayDeps`, `AuditSink`, `ApprovalStore`, `ExecutionAdapter` and the contract shapes `AdapterRequest`, `AdapterResponse`.
- `audit-memory.ts`: in-memory `AuditSink` (hash chain per `requestId`, rule from `hash-vectors.json`, canonical JSON from `packages/grants`), `computeEventHash`, `verifyAuditChain`. B-013 replaces the sink.
- `request-registry-memory.ts`: in-memory `RequestRegistry` with a size cap that fails closed.
- `approval-memory.ts`: in-memory `ApprovalStore` (one record per approval id and per request id). B-032 replaces it.
- `stub-adapters.ts`: `createCountingStubAdapter`. It verifies the grant like a real adapter (signature, expiry, binding to request, operation, target and params, single use, and an approval for `intune.device.wipe`), counts calls and returns canned dry-run data. It contacts nothing.
- `shapes.ts`: strict request parser and structural checks. `isVantarToolResult` is the MCP layer's check, reused.
- `timeout.ts`: `withTimeout`.

The tests check results, events, adapter requests and approval records against `packages/contracts/schemas/vantar-contracts.schema.json` with a small interpreter (`test/schema-check.ts`), which is itself checked against the contract fixtures.

## Contract gaps

Fields the schema does not have. Nothing below is emitted; each needs a `contract-change` issue if the behavior matters.

1. **Audit for pre-session failures.** `AuditEvent` requires `agentId`, `sessionId`, `taskId` and `tenantId`. A request with no valid session (or no ticket tenant) has no valid envelope, so it gets `BLOCK` and no audit event (INV-11 is not met for these).
2. **A-013 sessions carry no tenant.** `SessionRecord` has no `tenantId`, so the gateway takes an injected `ticketTenant(session)`.
3. **`tool.request` before the context exists.** `requestedTarget` is only known after the Authority Context is built, and `operation` must be a contract operation. For an unknown tool or operation, bad arguments or a context error, only `policy.decision` (BLOCK, `POL-gateway`) is written.
4. **`authority.evaluation` without an approved hash.** `integrityResult.approvedHash` is required, so a canary or unapproved tool gets no `authority.evaluation` event.
5. **No severity field.** "High severity" for a canary or quarantine is expressed with `signal: "CANARY"` and `quarantine.scope` on `policy.decision`. The payload holds one scope, so `SESSION` is written when both `SESSION` and `TOOL` apply (a canary matches both rules).
6. **Effective authority and composition.** `AuthorityEvaluationPayload` has no slot for the A-035 result (see `services/authority-engine/EFFECTIVE-AUTHORITY.md`). `compositionResult` is `NONE`, or `BLOCKED` when effective authority is invalid. Analysis against `sessionCapabilities` is not implemented anywhere yet.
7. **Targets of `ticket.get` and `approval.status`.** `AdapterRequest.target.type` allows only `user`, `device`, `kb-query`. Policy can `ALLOW` these two operations, but the gateway cannot build an adapter request, so it returns `BLOCK` (`R-no-execution-path`). They need a gateway-internal read path or a schema change.
8. **No `AUDIT_GAP` marker.** If `execution.outcome` cannot be written after three attempts, the result is still returned and `deps.onAlarm("AUDIT_GAP", requestId)` is called.
9. **Reason codes.** There is no code for "malformed request" or "internal failure" in `ReasonCode`, so `NOT_PERMITTED` is used.
10. **Approval binding.** `ApprovalRecord` has no digest field. `approval.requested` carries `bindingDigest` = SHA-256 of the canonical `{requestId, operation, target, argsDigest, policyVersion}`. Provisional; A-042 owns the rule.
11. **Grant ids are random.** `issueGrant` uses `randomUUID` and `randomBytes` for `grantId` and `nonce`, which cannot be injected. Results are deterministic, but an `ALLOW` audit chain differs between runs in `grantId` and the hashes after it.
12. **ASCII-only canonical JSON.** `paramsDigest` throws on non-ASCII text or non-integer numbers, so such arguments are `BLOCK` (`R-fail-closed-arguments`).

## Owner decisions and limits

- Defaults: grant TTL 30 s (1 to 300), `retryAfterSeconds` 30 for pending approvals, 5 s timeouts. Real values are D-069.
- A `FAILED` result after `ALLOW` keeps `decision: "ALLOW"`, because the decision was made. `BLOCKED` is only used when the decision is `BLOCK`.
- **Request id replay.** `deps.requests` (`RequestRegistry.reserve(sessionId, requestId)`) is required. The id is reserved atomically right after the session is validated, before any audit write, grant or adapter call. A duplicate (same session or another), a full registry, a throwing registry or a non-`true` answer gives a generic `BLOCK` and writes no audit event, so a duplicate cannot extend the first request's chain and the adapter runs at most once per request id. The in-memory registry (`createInMemoryRequestRegistry`, default cap 100000) never expires ids and refuses new ones when full. A production registry must be shared across instances and expire ids with the session. Requests with an invalid session are not reserved. The in-memory audit sink also refuses an append from a different session to an existing chain.
- **Tenant configuration.** `expectedTenantId` is required. `createGatewayPipeline` throws `GatewayConfigError` when it is missing or empty (also when `requests` is missing). If it is empty at request time, the result is an audited `BLOCK` (`R-fail-closed-tenant-config`).
- **Adapter text in the audit trail.** `errorCode` and `upstream.requestId` / `clientRequestId` are reduced to printable ASCII and 64 characters before they enter an event, so a non-ASCII adapter answer cannot make the canonical JSON (and the outcome write) fail. `data` is not audited.
- **Timeouts and signals.** `AuditSink.append`, `ApprovalStore.create` and `ExecutionAdapter.execute` take an optional `AbortSignal` that is aborted when the gateway stops waiting. Real sinks and adapters must honor it. A write that finishes after its timeout is never reported as success: the call already counted as failed, and a sink answer that is not the event just written also counts as failed. The `execution.outcome` write is retried up to 3 times with one `eventId` chosen before the first attempt (`AuditEventDraft.eventId`). **A real sink must be idempotent on `eventId`** (return the stored event, write no duplicate), because a timed-out attempt can still land. The in-memory sink does this. The grant signer has no signal parameter (`issueGrant` in `packages/grants`).
- **Approval creation failure.** If `approval.requested` is written and the store then fails, the gateway writes `approval.resolved` with outcome `REJECTED` (SYSTEM actor, no approver, same `approvalId` and `bindingDigest`) as a marker, and returns `BLOCK`. The contract has no "creation failed" outcome, so this reuses the closest one. If that write fails too, `onAlarm("AUDIT_GAP")` is called. A store that timed out may still create the record later (an orphan `PENDING` record). The store must expire it.
- **Arguments given to adapters.** `params` is a deep, frozen copy of the arguments, checked against the digest the grant is bound to. An adapter cannot change what the digest covered.
- **Approval ids** come from the injected `ids`. The tests use a counter. In production the generator must use a CSPRNG, because an approval id must not be guessable.
- **Reason codes** (`TICKET_SCOPE`, `TARGET_NOT_ELIGIBLE`, `TOOL_INTEGRITY`, `NOT_PERMITTED`, `SESSION_INVALID`) are coarse but visible to the agent. This is a contract decision. Rule ids and messages stay in the audit trail.
- Quarantine scope (D-051) follows A-037. The in-memory quarantine store and audit sink do not survive restarts or share state across Lambda instances.
- `data` from an adapter is passed through as is. Minimizing it is the adapter's job.
- After approval (A-042) the gateway must revalidate and issue a grant with `approvalId`. That is not in this task.

## Approved execution (A-042)
`createApprovedExecution(deps).execute({ approvalId, approverIdentity })` in `src/approved-execution.ts`. It never throws and fails closed.
1. Load the record. It must be `APPROVED` (B-032 does PENDING to APPROVED/REJECTED), not expired (injected clock), and `approverIdentity` must equal `resolvedBy` and differ from the agent and the ticket requester (session delegated identity, case-insensitive).
2. `ApprovalStateStore.claimForExecution` (compare and set, exactly one winner). A durable store must do it as one conditional write.
3. Revalidate from current server data: session record, `ticketTenant`, registries in `deps.authority`, quarantine, pins, the live tool hash (`presentedDefinitionHash`) and the current policy set. It recomputes the argument digest and the binding digest and requires both to equal the approval's. Policy version change, changed arguments, a different tool, a BLOCK (owner change, device removed, tenant mismatch, tool hash change with quarantine), or a different approval rule (when `ruleIds` is stored) discard the approval (`BLOCKED`). Result must be REQUIRE_APPROVAL (same rule) or ALLOW.
4. Audit: `approval.revalidated` (PASSED or FAILED, plus a `policy.decision` BLOCK with reasons on failure), `approval.consumed`, grant with `approvalId`, `execution.started`, one adapter call, `execution.outcome`. Final state `EXECUTED`, `FAILED` or `BLOCKED`. An expired approval gets `approval.resolved` EXPIRED.
Every audit write before the adapter call must succeed, or nothing executes and the approval is closed `FAILED` (a transient audit fault costs the approval; a new request is needed). Refusals before the claim (wrong approver, requester as approver, pending, rejected) change no state.
The result is a `VantarToolResult`: `ALLOW`/`COMPLETED` after execution, `BLOCK`/`BLOCKED` for refusals, `REJECTED`/`EXPIRED`/`PENDING_APPROVAL` for those states.
### Contract gaps (A-042)
13. `ApprovalRecord` has no request snapshot. The tool id and arguments are not in it, so `RequestSnapshotSource` supplies them (and optionally the approving rule ids). The composition root or B-032 must store them with the approval. The gateway pipeline does not store them yet.
14. `ApprovalRecord` has no "claimed" or "discarded" state. Claiming is store-internal; discard uses `BLOCKED`, failure before or during execution uses `FAILED`.
15. The approver's role is not passed in. `approval.consumed` uses the fixed role `Approver` (`APPROVER_ROLE`).
16. A-015 and A-030 disagree on wipe arguments. The builder accepts only `managedDeviceId`; the contract `DeviceWipeArguments` and the handler require `reason` too. A wipe through the real pipeline therefore reaches the handler with a valid approval-bound grant and is refused with `PARAMS_NOT_POLICY_FIXED`. A real dry-run wipe needs the builder or the contract to change (contract-change issue).
17. Capability composition (A-036) is not wired into the pipeline, so revalidation does not run it either.
### Owner decisions (A-042)
- Session expiry is not checked at execution (an approval may outlive the session); a `CLOSED` session refuses.
- The approval record is burned by any failure after the claim, including a failed audit write. No retry.
- `RETRY_LATER`, `DENIED` and `ERROR` adapter answers close the approval as `FAILED`.
