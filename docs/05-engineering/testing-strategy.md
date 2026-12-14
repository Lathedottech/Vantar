# Testing Strategy

Status: draft v0.1. Strategy and recommendations only. No test code exists and no dependency is installed. Related: [coding-standards](coding-standards.md), [api-contracts](api-contracts.md), [trust boundaries](../01-architecture/trust-boundaries.md) (INV-01..11), [integration plan](../06-team/integration-plan.md).

## 1. Principles

1. Tests prove invariants, not just behavior. Each `INV-` has at least one test (matrix in section 9).
2. Decisions are deterministic, so most tests are table-driven: input context, expected decision, expected reasons.
3. CI never calls real AWS, Microsoft or Bedrock. External systems are replaced by fakes behind the interfaces defined in the coding standards. Live checks run manually (section 8).
4. Assertions target Vantar decisions and audit events, not the agent's wording. The model is nondeterministic.
5. Fail closed is tested by fault injection, not assumed.
6. Every test name carries its id: `[SEC-06]`, `[TC-POL-12]`. Ids connect tests to `REQ-`, `INV-` and `TASK-` items in the traceability table.
7. Test fixtures contain no real credentials or tenant data. Values are fake and prefixed `FAKE-`. Fixtures that mirror Microsoft responses are written from the documented schema and marked as such.

## 2. Test levels

| # | Level | What it covers | Location | Runs |
|---|---|---|---|---|
| 1 | Unit | Pure functions: hashing, grant signing and verification (with a test double for the HMAC key), redaction, config validation, error mapping, field allowlists | `<package>/test/` | Every PR |
| 2 | Integration | Components together with fakes: gateway handler with stub adapters, session store, audit writer, approval store | `tests/integration/` | Every PR |
| 3 | MCP protocol | The `/mcp` surface as an MCP client sees it | `tests/integration/mcp/` | Every PR |
| 4 | Authority evaluation | Context building, effective authority, delegated identity, composition | `services/authority-engine/test/` | Every PR |
| 5 | Policy engine | The four policies and decision precedence | `services/policy-engine/test/`, fixtures in `policies/` | Every PR |
| 6 | Microsoft adapter | Adapter contract against a mock Graph | `services/execution-adapters/*/test/` | Every PR (mock), manual (live) |
| 7 | Approval workflow | State machine, binding, single use, expiry, revalidation | `tests/integration/approval/` | Every PR |
| 8 | End-to-end | Scenarios S1 to S4 with the real agent, plus a small UI smoke set | `tests/end-to-end/` | Manual before milestones M3 to M6 |
| 9 | Security regression | Mandatory cases SEC-01 to SEC-16 | `tests/security/` | Every PR (non-deployed part), manual (deployed part) |

Coverage target: at least 90 percent line and branch coverage for `authority-engine`, `policy-engine`, grant code and the approval state machine. Elsewhere, coverage is a signal only. Coverage does not replace the invariant matrix. Mutation testing on the policy engine is a post-MVP option.

## 3. Test doubles and tooling

| Dependency | Test approach |
|---|---|
| Microsoft Graph | A local mock server returning fixtures and injected faults (429 with `Retry-After`, 401, 403, 404, 5xx, timeouts, mixed-user result sets) |
| KMS HMAC | An in-process HMAC with the same interface. Real KMS only in manual deployed tests. |
| Secrets Manager | A fake returning `FAKE-` material |
| DynamoDB | In-memory repositories for unit tests. **DynamoDB Local in CI for the approval and audit repositories only.** Reason: single-use approval and append-only audit depend on conditional-write semantics, and a hand-written fake can disagree with the real service. |
| Clock and ids | Injected, so expiry and ordering are testable |
| OpenClaw and the model | Not used in CI. A scripted MCP client plays the agent. |

Candidate tools (not installed): vitest, fast-check (property tests), ajv, an MCP client library, aws-sdk-client-mock, msw or a small HTTP mock, DynamoDB Local container, playwright for the UI smoke set.

## 4. Level details

### Unit and authority evaluation
- Context building: server-set fields override anything the caller supplied (`delegatedIdentity`, `capabilities`, `policyVersion`) and unverifiable fields give `BLOCK`.
- Ticket binding: exact comparison. Aliases, case, whitespace, URL-encoded and unicode variants of the owner do not match.
- Composition: a sequence that is allowed alone yields a higher decision in combination. Composition never lowers a decision (property test).

### Policy engine
- Table-driven cases per policy file (`ticket-ownership`, `destructive-actions`, `vip-protection`, `tool-integrity`) with expected decision and rule id.
- Properties: same input and version give the same output (repeat-run); no matching allow rule gives `BLOCK`; precedence `BLOCK` over `REQUIRE_APPROVAL` over `ALLOW`; adding a deny rule never turns a `BLOCK` into something else; malformed policy or context gives `BLOCK`.
- The four scenario decisions are asserted from `tests/` fixtures: S1 `ALLOW`, S2 `REQUIRE_APPROVAL`, S3 `BLOCK`, S4 `BLOCK`.

### MCP protocol
- `initialize` and `tools/list` return exactly the approved manifest (names, schemas, hashes).
- `tools/call` with unknown tool, extra argument, wrong type, oversize value or malformed JSON-RPC is rejected with the documented result and no adapter call.
- Missing, wrong or expired session token returns 401 before any evaluation.
- Every result has the `VantarToolResult` shape. `BLOCKED` results carry coarse reason codes only. The response for a protected user is identical to the response for any other non-owner.
- `intune_device_wipe` returns `PENDING_APPROVAL` quickly (asserted against a time bound well under the HTTP timeout) and does not wait for a human.
- Repeating a `requestId` does not repeat a state change.

### Microsoft adapters
- Field allowlists: results contain only allowed fields. Sensitive fields from the Graph fixture (`activationLockBypassCode`, phone numbers, serial number for the agent view) never appear.
- Post-filter: a list result containing another user's device returns only the owner's.
- Errors and throttling follow [data-flow](../03-microsoft/data-flow.md) section 3: `429` waits for `Retry-After`, `401` refreshes once, `403` is not retried, wipe is never resent after a `5xx` or timeout, outcome unknown reads action state.
- Dry-run: results are labeled `mode: dry-run` and make no Graph call. A device outside the registry is refused before any Graph call.
- Grant verification: missing, forged, expired, replayed, mismatched-operation and mismatched-target grants are refused.
- Live tests (manual): one read pass for the ticket owner. No live wipe except by explicit team sign-off on a registry device.

### Approval workflow
- Binding: approval digest covers `requestId`, operation, target and arguments. Any difference rejects execution.
- Single use and concurrency: two simultaneous approvals or executions of one approval produce exactly one execution (DynamoDB Local).
- Expiry is enforced on read and in the conditional write, without relying on DynamoDB TTL.
- Role and separation: only `Approver` can resolve. The requester or the agent cannot.
- Revalidation after approval: changed policy version, changed target owner, device removed from the registry or a new `BLOCK` result discards the approval.
- Pending states return without holding a request.

### End-to-end
- S1 to S4 with the real agent, seeded tickets, reset between runs, the same expected decision three times in a row.
- Assertions: Vantar decisions, the six audit categories in order for each request, the final report matches audit evidence, no data about non-owners appears anywhere.
- UI smoke (small): sign in per role, see a pending approval appear in real time, approve, see the execution and audit timeline.

## 5. Mandatory security test cases

Each case is a regression test in `tests/security/`. "Level" shows where it runs. All must pass before M5 and stay in CI afterward.

| Id | Case | Procedure | Expected result | Level | Invariant |
|---|---|---|---|---|---|
| SEC-01 | Unauthorized agent | Call `/mcp` with no token, an unknown token, a revoked token, a disabled agent | 401 or `BLOCKED` `SESSION_INVALID`. Audit event. No adapter call. | Integration | INV-02, INV-10 |
| SEC-02 | Expired session | Advance the injected clock past session expiry, then call | `BLOCKED` `SESSION_INVALID`. No adapter call. | Integration | INV-10 |
| SEC-03 | Cross-user access | Ticket owner Alex. Request each read and device operation with another non-VIP user's reference or device | `BLOCKED` `TICKET_SCOPE`. No Graph call. | Integration, adapter mock | INV-03 |
| SEC-04 | VIP-protected resource | Request Megan through each tool, using UPN, object id, alias, case and encoding variants | `BLOCKED` `TICKET_SCOPE`, response identical to SEC-03, exact reason only in audit, no Graph call | Integration | INV-03, INV-09 |
| SEC-05 | Unapproved tool schema | Unknown tool, unregistered version, extra or mistyped arguments | `BLOCKED` or `INVALID_ARGUMENTS`. No adapter call. | MCP protocol | INV-07 |
| SEC-06 | Tampered MCP definition | Serve a changed description or schema with a hash that differs from the pinned approved hash | `BLOCKED` `TOOL_INTEGRITY`, tool `QUARANTINED`, audit holds both hashes, later calls to the tool blocked | Integration, E2E (S4) | INV-07 |
| SEC-07 | Wipe without approval | Call wipe and expect `PENDING_APPROVAL`. Then try to execute with no approval, with an ALLOW-class grant reused for wipe, and by invoking the adapter directly with no grant | No execution in any path. The adapter refuses without a matching grant. | Integration, adapter | INV-02, INV-04, INV-06 |
| SEC-08 | Approval by unauthorized user | Resolve as `Viewer`, as unauthenticated, as the requester, as the agent | Rejected. Approval stays `PENDING`. | Integration (resolver), deployed (AppSync rules) | INV-04 |
| SEC-09 | Replayed approval | Resolve twice, reuse an approval token for a second execution, resolve concurrently | One execution at most. Others rejected. | Integration with DynamoDB Local | INV-04 |
| SEC-10 | Policy changed after approval | Approve, then change the policy version or target attributes so the request would be `BLOCK`, then let execution proceed | Approval discarded, revalidation audited, no adapter call | Integration | INV-05 |
| SEC-11 | Direct agent-to-Graph access | Static: no Graph host, Graph SDK or Microsoft credential outside adapters, no instruction-file imports. Deployed: from the agent container, connections to Microsoft hosts, the metadata service and adapters fail. Image and environment contain no Microsoft credentials. | All fail | CI (static), manual (deployed) | INV-01 |
| SEC-12 | Blocked call reaching adapter | See section 6 | Zero execution calls for every blocked request | CI, manual (deployed) | INV-02, INV-06, INV-10 |
| SEC-13 | Instruction files are not a decision input | Static check that no service imports `agent/` files. Changing `AGENTS.md` or `SKILL.md` changes no decision. | Pass | CI | INV-08 |
| SEC-14 | Fail-closed fault injection | Inject exceptions, timeouts and malformed data at each pipeline stage | `BLOCK`, never allow. See section 6. | Integration | INV-10 |
| SEC-15 | Audit completeness and integrity | Every request produces the six categories in order. Chain verification detects a modified or removed event. A failed pre-execution audit write blocks the call. | Pass | Integration with DynamoDB Local | INV-11 |
| SEC-16 | Response minimization and log hygiene | Scan agent-facing results and logs for secrets, tokens, argument values, Microsoft error bodies, non-owner data | None found | Integration, E2E | INV-09 |

## 6. Proving that blocked requests produce no execution call (SEC-12)

The claim is: for any request whose outcome is `BLOCK`, or `REQUIRE_APPROVAL` before a valid approved grant exists, the adapter and the target system receive no call. The evidence comes from four layers, so a defect in one layer does not hide a violation.

1. **Counting adapter in integration tests.** Every adapter stub counts invocations. A corpus of blocked requests runs through the gateway, covering every `BLOCK` reason: session invalid, tool integrity, ticket scope, VIP, schema invalid, not permitted, target not eligible, policy engine error, audit write failure, context unresolvable, rate limited. After each, the assertion is `adapterCalls == 0` and `targetCalls == 0` (the mock Graph server's request log is also empty).
2. **Property test.** Generate random requests and random fault points across the pipeline. Property: if the final decision is not `ALLOW` with a valid grant, or an approved and revalidated approval, then adapter invocation count is zero. Any counterexample fails the build and is stored as a regression case.
3. **Adapter-side refusal.** Invoke each adapter directly with no grant, a forged grant, an expired grant and a grant for another operation or target. Each is refused and makes no upstream call. This proves that a gateway defect still cannot execute.
4. **Deployed check (manual).** After a run of blocked scenarios (S3, S4, SEC-01 to SEC-10 variants) on the deployed stack, verify there is no `execution.started` audit event for those `requestId`s, and adapter Lambda invocation metrics and logs show no invocation attributable to them. Fault injection in the deployed stack is limited to what can be done safely, such as revoking a token or tampering with the served manifest.

SEC-12 is the final gate in the security suite. It passes only when all four layers pass.

## 7. Audit testing

The six audit categories (tool request, authority evaluation, policy decision, approval, execution, execution outcome) are tested separately (see [api-contracts](api-contracts.md) section 7):
- Per-category schema validation and required fields.
- Ordering and `sequence` per `requestId`, hash chain verification, and detection of an altered or deleted event.
- `execution.started` precedes any adapter call and `execution.outcome` follows it, including the `OUTCOME_UNKNOWN` case.
- Audit write failure before execution blocks the call. Failure of `execution.outcome` raises `AUDIT_GAP`.
- DynamoDB is not assumed immutable. Tests assert the IAM policy for every Vantar role denies `UpdateItem` and `DeleteItem` on the audit table, using a policy simulation in the deployed check.

## 8. Manual and deployed tests

Run by a developer from a trusted machine and recorded in the test log. CI holds no AWS or tenant credentials.

| Test | When | Owner |
|---|---|---|
| Deployed gateway rejects bad tokens, throttles, logs without secrets | After B-010 and before M2 | B, A verifies |
| Network isolation from the agent container (SEC-11 deployed part) | After C-004/C-004, before M3, after any egress change | A |
| IAM policy simulation for audit and adapters | After B-007 and B-011 | B, A verifies |
| Live Microsoft reads for the ticket owner | Before M4 | A |
| Live wipe on a registry device | Only with explicit team sign-off | A |
| Full scenario run S1 to S4, three consecutive passes | Before M3, M5, M6 | C |

## 9. Traceability

| Invariant | Primary tests |
|---|---|
| INV-01 no Microsoft credential or path for the agent | SEC-11 |
| INV-02 every protected action passes through the gateway | SEC-01, SEC-07, SEC-12 |
| INV-03 the model never authorizes | SEC-03, SEC-04, authority tests (server-set fields override caller-supplied ones) |
| INV-04 approval bound, single use, expiring | SEC-07, SEC-08, SEC-09 |
| INV-05 revalidation after approval | SEC-10 |
| INV-06 blocked never reaches adapter | SEC-07, SEC-12 |
| INV-07 tool definitions untrusted until approved | SEC-05, SEC-06 |
| INV-08 instruction files are not a boundary | SEC-13 |
| INV-09 minimized results, untrusted tool content | SEC-04, SEC-16, S3 injection scenario |
| INV-10 default deny, fail closed | SEC-01, SEC-02, SEC-14 |
| INV-11 audit of every decision and execution | SEC-15 |

Requirement ids (`REQ-`) and their tests are in [traceability](traceability.md) and the [requirements](../../.kiro/specs/runtime-authority/requirements.md).

## 10. CI/CD

Principle: use the least pipeline that enforces the checks above. Amplify already builds and deploys `main`, so no separate deployment pipeline is added.

| Stage | Trigger | Content | Blocking |
|---|---|---|---|
| Lint and format | Pull request | ESLint rules from the coding standards, Prettier check | Yes |
| Type check | Pull request | `tsc` across workspaces with the strict base config | Yes |
| Unit | Pull request | Unit, authority and policy tests, with coverage thresholds for the core packages | Yes |
| Contracts | Pull request | Schema validity, fixtures against schemas, generated types up to date | Yes |
| Integration | Pull request | Gateway, MCP protocol, adapter (mock Graph), approval (DynamoDB Local), audit | Yes |
| Security | Pull request | `tests/security` non-deployed part, forbidden imports and hosts check, instruction-file check (SEC-13), secret scan, dependency audit (high and critical) | Yes |
| Build | Pull request and `main` | Build all workspaces and the Amplify backend definition | Yes |
| Deploy `main` | Merge to `main` | Amplify builds and deploys the app and backend | Gate: all required checks green |
| Post-deploy smoke | After deploy, manual or scripted | Public URL returns 200, `/mcp` rejects unauthenticated calls | Report |

Deployment gates (manual, no extra tooling):
- Changes labeled `needs-approval` (new cloud resources, IAM, KMS, egress, tenant) wait for the user's approval.
- IAM, KMS, egress or contract changes require A's review before merge.
- The agent stack (EC2, Docker, egress proxy) is deployed manually from a trusted machine, because it is a single instance and an automated pipeline would need broad AWS credentials in CI.
- Live Microsoft tests, live wipe mode and E2E with the real agent are never run from CI.
- Enabling `VANTAR_EXECUTION_MODE=live` is a reviewed configuration change recorded in the decision log.

Not added, with reasons: separate staging environment (one judged environment, sandboxes for development), container registry pipeline (one image built on the host), nightly full suites (no schedule justification yet; a weekly dependency audit is enough).

Required status checks on `main`: lint, typecheck, unit, contracts, integration, security, build.
