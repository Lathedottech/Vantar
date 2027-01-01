# Team A: Authority Architecture and Security

Owner: **Team Member A**, Technical Lead and Authority Architect. This file is the source of truth for Team A's tasks. Version 0.3 (MVP scope reduction and workload rebalancing). Scope summary: [scope-summary](scope-summary.md). Coordination: [integration-dependencies](integration-dependencies.md). Review rules: [pr-review-guidelines](pr-review-guidelines.md).

## 1. Mission

Make Vantar's authority decisions correct, enforceable and provable. A owns the architecture, the policy semantics and the security acceptance criteria, implements the security-critical decision path, and reviews security-critical work implemented by B and C.

## 2. Scope and ownership

**A owns and implements:** Authority Model and contracts, agent identity and session logic, Authority Context and protected resource resolution, Effective Authority, Capability Composition, the deterministic Policy Engine and its policies, grant signing and verification, the gateway decision pipeline, tool schema pinning and quarantine, the Graph authentication module, app registrations and consent, the wipe handler, approval semantics and revalidation, the blocked-never-executes proof, final integration.

**A owns but does not implement** (design, security acceptance criteria and review only): approval persistence and APIs, audit storage, adapter framework, Entra and Intune read adapters, Knowledge Base adapter, MCP protocol surface, tool definitions, protocol and attack tests, infrastructure and IAM. These are implemented by B or C. A's criteria for each are listed in section 5, and A reviews them as security-critical changes ([pr-review-guidelines](pr-review-guidelines.md)).

## 3. Conventions

- Fields: Phase, Priority (P0, P1, P2), Estimate (S 0.5, M 1.5, L 3.5 person-days), Scope class (`MVP_REQUIRED`, `OPTIONAL`, `DEFERRED`), Status (`NOT_STARTED`, `IN_PROGRESS`, `BLOCKED`, `REVIEW`, `DONE`), Depends (essential only, cross-team in bold), Replaces (earlier task ids this one absorbs, including `TASK-nnn` ids), Labels.
- Task ids are stable. Absorbed ids are not reused. See section 7.
- Tests are part of each implementation task. They are not separate tasks except the cross-cutting proofs.
- Consolidated estimates are rounded to the nearest of S, M, L, so they may differ slightly from the sum of the parts.
- `needs-approval` tasks create no cloud resources and make no tenant changes until the user approves.

## 4. Task list

### Phase 0: Engineering foundation

### A-001 · Decision log
`Phase 0 · P0 · S · MVP_REQUIRED · DONE · Depends: none · Replaces: TASK-101 · Labels: team-a, architecture, documentation`
**Objective and scope:** One log of every open decision with owner and gate (license, AWS compute, policy technology, OpenClaw mechanism, Microsoft licensing, GitHub configuration, quarantine scope, wipe parameters, KB source).
**Deliverables:** `docs/01-architecture/decision-log.md`.
- [x] Every open item named in the project documents appears once with owner and gate.

### A-002 · Requirements and traceability
`Phase 0 · P0 · M · MVP_REQUIRED · DONE · Depends: none · Replaces: TASK-101 · Labels: team-a, architecture, documentation, testing`
**Objective and scope:** `REQ-` ids mapped to INV-01..11, ADRs, scenarios and test ids.
**Deliverables:** `.kiro/specs/runtime-authority/requirements.md`, traceability table.
- [x] Every INV maps to at least one REQ and one test id. Each canonical scenario maps to REQs and tasks.

### A-003 · Core and gateway contracts
`Phase 0 · P0 · L · MVP_REQUIRED · DONE · Depends: none · Replaces: TASK-102, TASK-103, A-006 · Labels: team-a, architecture, security, backend`
**Objective and scope:** JSON Schema and generated types for `AuthorityContext`, `AuthorityDecision`, `VantarToolResult`, `Ticket`, error and reason codes, plus the gateway API: `/mcp` tool surface, `/agent/sessions` and `/agent/reports`, pending and status semantics. Designs exist in the architecture and MCP documents.
**Deliverables:** `packages/contracts/schemas`, OpenAPI for HTTP routes, updated `api-contracts.md` and `mcp-integration.md`.
- [x] Schemas are strict (`additionalProperties: false`) and fixtures pass in CI. Agent-facing reason codes never distinguish a VIP from any other non-owner.
- [x] C confirms OpenClaw can follow the contract, or the gap is in the decision log.

### A-004 · Execution authorization, approval and audit contracts, release v0.1
`Phase 0 · P0 · L · MVP_REQUIRED · IN_PROGRESS · Depends: A-003 · Replaces: TASK-102, A-005, A-008 · Labels: team-a, security, architecture`
**Objective and scope:** The grant (claims, signing, expiry, single use), the adapter request and response, what an adapter verifies, `ApprovalRecord` and its state machine rules, the six-category audit event schemas with hash-chain rules and canonicalization test vectors. Tag `contracts-v0.1` and collect consumer sign-off. Must be approved before adapter work starts.
**Deliverables:** schemas, test vectors, `contracts-v0.1` tag, `contract-change` issue template.
- [ ] Adapters need no authorization logic beyond verifying the grant. B and C confirm the contracts they consume.
- [ ] Each audit category has valid and invalid samples. Hash vectors are fixed. Milestone M1 criteria are met.

### A-007 · Policy format and engine decision
`Phase 0 · P0 · M · MVP_REQUIRED · DONE · Depends: A-003 · Replaces: TASK-104 · Labels: team-a, architecture, security`
**Objective and scope:** Choose the evaluation technology (custom evaluator, OPA or Cedar) and define the schema for the four policy files.
**Deliverables:** ADR, `policies/` schema, four skeleton files.
- [ ] ADR lists rejected options and states the determinism guarantee. Skeletons validate.

### A-009 · Microsoft tenant verification and integration design
`Phase 0 · P0 · M · MVP_REQUIRED · REVIEW · Depends: none · Replaces: TASK-105 · Labels: team-a, microsoft, security`
**Objective and scope:** Read-only verification of the ACME tenant: tenant ID, object IDs of Alex Wilber and Megan Bowen, Intune license, an enrolled dedicated test device, the administrator who can grant consent. Settle which Microsoft design assumptions hold. `needs-approval`.
**Deliverables:** verification record without secrets, decision-log updates (U1 to U4, wipe live or dry-run).
- [x] Each of U1 to U4 is resolved or marked blocked with the dry-run fallback chosen.

Public record: [a-009-verification-record](../03-microsoft/a-009-verification-record.md). U1–U4 are blocked pending owner enrollment after issue #55. Wipe is labeled dry-run (D-038). Registry loader rejects `FAKE-` outside tests (D-070). Real ids are never in the repository.

### A-056 · Security acceptance criteria and review of delegated work
`Phase 1 · P0 · L · MVP_REQUIRED · NOT_STARTED · Depends: none · Replaces: new · Labels: team-a, security, architecture`
**Objective and scope:** A's recurring reviewer role: write the security acceptance criteria for delegated tasks before they start (section 5) and review each delegated security-critical pull request. Budgeted as about 3.5 person-days across the project.
**Deliverables:** section 5 criteria kept current, recorded reviews on security-critical pull requests.
- [ ] Every delegated security-critical task has its criteria in section 5 before work begins.
- [ ] Every security-critical pull request has A's recorded review, or a recorded reason it did not need one.

### Phase 1: Core runtime foundation

### A-013 · Agent identity and ticket-bound sessions
`Phase 1 · P0 · L · MVP_REQUIRED · DONE · Depends: A-003 · Replaces: TASK-202, A-014 · Labels: team-a, security, backend`
**Objective and scope:** Issue, hash, validate, expire and revoke agent and session tokens. Implement `/agent/sessions` logic: next ticket assigned to the agent, delegated identity from the ticket record, short-lived session token bound to agent and ticket. Storage uses B-007 tables, in-memory first.
**Deliverables:** `packages/agent-identity` and session service, tests.
- [x] Missing, unknown, revoked, disabled-agent and expired tokens are rejected. A caller-supplied ticket or identity is ignored.
- [x] A session token cannot be used for another ticket.

### A-015 · Authority Context and protected resource resolution
`Phase 1 · P0 · L · MVP_REQUIRED · DONE · Depends: A-003, A-013 · Replaces: TASK-111, TASK-203, A-010, A-027 · Labels: team-a, security, backend`
**Objective and scope:** Build the Authority Context with server-set fields. Resolve ticket owner, protected identity, device owner and eligible test device from Vantar registries with no Microsoft call for ownership. Include unit fixtures.
**Deliverables:** `services/authority-engine` context and resolver modules, registries loader, tests.
- [ ] Model-supplied identity, capabilities and policy version are ignored. Unverifiable fields give `BLOCK`.
- [ ] A request for Megan is refused with no Graph call. A device outside the registry is not eligible.

### A-016 · Policy Engine core with ticket-ownership policy
`Phase 1 · P0 · L · MVP_REQUIRED · DONE · Depends: A-007, A-015 · Replaces: TASK-204, A-048 · Labels: team-a, security, backend, testing`
**Objective and scope:** Deterministic evaluation, precedence (`BLOCK`, then `REQUIRE_APPROVAL`, then `ALLOW`), default deny, injected clock, the `ticket-ownership` policy, table-driven and property tests.
**Deliverables:** `services/policy-engine`, `policies/ticket-ownership.yaml`, tests.
- [ ] Identical input and version give identical output. No allow rule gives `BLOCK`. All alias, case and encoding variants of a non-owner give `BLOCK`.
- [ ] At least 90 percent line and branch coverage for the authority and policy packages.

### A-018 · Grant signing and verification
`Phase 1 ┬Ě P0 ┬Ě M ┬Ě MVP_REQUIRED ┬Ě REVIEW ┬Ě Depends: A-004 ┬Ě Replaces: TASK-206 ┬Ě Labels: team-a, security, backend`
**Objective and scope:** Create and verify grants (KMS HMAC with a local test double), expiry, binding to request, operation, target and parameters digest, single-use tracking.
**Deliverables:** grant library, tests.
- [ ] Forged, expired, replayed, wrong-operation and wrong-target grants are rejected. Comparison is constant time.

### A-019 · Gateway decision pipeline with stub adapters
`Phase 1 · P0 · L · MVP_REQUIRED · NOT_STARTED · Depends: A-013, A-015, A-016, A-018, **C-014** · Replaces: TASK-208 · Labels: team-a, backend, security`
**Objective and scope:** Security-critical pipeline: validate session, build context, check tool integrity, evaluate, audit, issue grant, call a stub adapter. Fails closed at every stage. The MCP protocol layer is C-029. The audit writer is the in-memory implementation until B-013.
**Deliverables:** `services/runtime-gateway` pipeline, counting stub adapters.
- [ ] A local harness returns the expected decision for each canonical scenario input.
- [ ] A counting stub shows zero adapter calls for every `BLOCK`.

### Phase 2: Agent runtime integration

### A-022 · Agent isolation verification
`Phase 2 · P0 · M · MVP_REQUIRED · NOT_STARTED · Depends: **C-004** · Replaces: TASK-307, A-053 · Labels: team-a, security, agent-runtime`
**Objective and scope:** Independent verification (SEC-11 deployed part): no route from the agent container to Microsoft hosts, the metadata service or adapters, and no Microsoft or Vantar credential in the container.
**Deliverables:** written test report with commands and results.
- [ ] Connections to Microsoft hosts and the metadata service fail from the container. Image and environment scan finds no credential. C can repeat the report.

### Phase 3: Microsoft integrations

### A-023 · Entra registrations, consent and credential loading
`Phase 3 · P0 · M · MVP_REQUIRED · NOT_STARTED · Depends: A-009, **B-011** · Replaces: TASK-401, TASK-403, A-024 · Labels: team-a, microsoft, security`
**Objective and scope:** Create the three registrations (entra-read, intune-read, intune-wipe) with certificate credentials, obtain consent for exactly the permissions in the matrix, and store each private key in its own secret. `needs-approval`.
**Deliverables:** registrations, consent record kept outside the repository, runbook.
- [ ] Granted permissions equal `permissions-matrix.md`. No `ReadWrite` or directory-wide permission. No credential value appears in the repository, chat, logs or environment variables.

### A-025 · Graph authentication and adapter authorization hooks
`Phase 3 · P0 · M · MVP_REQUIRED · NOT_STARTED · Depends: A-004, A-018 · Replaces: TASK-404, A-026 · Labels: team-a, microsoft, security`
**Objective and scope:** Certificate-based app-only token acquisition with in-memory caching, one refresh on `401`, `Retry-After` handling, and the grant-verification hook adapters must call. Used by B-034 and A-030.
**Deliverables:** Graph client module, grant hook, tests with a mock token endpoint.
- [ ] `429` waits for `Retry-After`. `403` is not retried. Tokens are never logged. An adapter call without a verified grant is refused.

### A-030 · Intune wipe handler: preconditions and dry-run
`Phase 3 · P0 · M · MVP_REQUIRED · NOT_STARTED · Depends: A-025, A-015, **B-033** · Replaces: TASK-407 · Labels: team-a, microsoft, security`
**Objective and scope:** Wipe handler built on the adapter framework: registry eligibility and owner check, parameters fixed by policy, attempt recorded before acting, `dry-run` as default with labeled output.
**Deliverables:** wipe handler (dry-run path), tests.
- [ ] A device outside the registry is refused before any Graph call. Dry-run output carries `mode: dry-run` and makes no Graph call.

### A-031 · Intune wipe handler: live execution
`Phase 3 · P1 · M · OPTIONAL · NOT_STARTED · Depends: A-030, A-009 · Replaces: TASK-407 · Labels: team-a, microsoft, security`
**Objective and scope:** Live wipe on a registry device with `deviceActionResults` reporting and `TIMEOUT_OUTCOME_UNKNOWN` handling without resending. Becomes `MVP_REQUIRED` only if A-009 confirms an Intune license and an enrolled test device. `needs-approval`.
**Deliverables:** live path enabled by reviewed configuration.
- [ ] A timeout never triggers a second wipe request. Live mode runs only after team sign-off and never on an unlisted device.

A-009 decided labeled dry-run for the MVP (D-038). Do not enable live execution and do not grant `DeviceManagementManagedDevices.PrivilegedOperations.All` without written sign-off on the exact device. The dry-run handler (A-030) already refuses live unless `liveEnabled` is true.

### A-034 · Live Microsoft verification
`Phase 3 · P1 · S · MVP_REQUIRED · NOT_STARTED · Depends: **B-034**, A-023 · Replaces: TASK-409 · Labels: team-a, microsoft, testing`
**Objective and scope:** Manual check from a trusted machine that live reads for Alex succeed through the adapters and nothing is read for Megan. Not run from CI. `needs-approval`.
**Deliverables:** short test log.
- [ ] Reads succeed for Alex. No read occurs for Megan. No live wipe unless A-031 is approved.

### Phase 4: Advanced authority enforcement

### A-035 · Effective Authority Evaluator
`Phase 4 · P0 · L · MVP_REQUIRED · REVIEW · Depends: A-015 · Replaces: TASK-203 · Labels: team-a, security, backend, testing`
**Objective and scope:** Compute the authority a request would exercise from operation, target, delegated identity and task, and expose it to policy and to the decision record. Includes tests.
**Deliverables:** evaluator, tests.
- [ ] The decision record lists effective authority as operation and resource pairs. The same operation gives different results for the ticket owner and a non-owner.

### A-036 · Capability Composition (minimal)
`Phase 4 · P1 · M · MVP_REQUIRED · NOT_STARTED · Depends: A-035 · Replaces: TASK-205 · Labels: team-a, security, backend`
**Objective and scope:** Track session capabilities and implement one composition rule that raises a decision. Only one rule in the MVP.
**Deliverables:** composition module, rule, tests.
- [ ] A sequence allowed alone gives a higher decision in combination. A property test shows composition never lowers a decision.

### A-037 · Tool pinning, tool-integrity policy and canary quarantine
`Phase 4 · P0 · L · MVP_REQUIRED · REVIEW · Depends: **C-014**, A-016 · Replaces: TASK-201, A-038, A-041 · Labels: team-a, security, backend`
**Objective and scope:** Canonical JSON form and SHA-256 hashes with a pinned approved-hash artifact. Verification at `tools/list` and every call. Strict validation against the approved schema. The `tool-integrity` policy and quarantine state (scope decision U11). Canary tool class: any call is `BLOCKED`, high-severity audit, quarantine per policy, synthetic data only.
**Deliverables:** hashing code, pinned artifact, policy file, quarantine state, canary registry entry, tests.
- [ ] A changed description or schema is detected with fixed test vectors. Later calls to a quarantined target are blocked. Both hashes are in the audit.
- [ ] A canary call reaches no adapter and returns no real data.

### A-039 · VIP-protection and destructive-actions policies
`Phase 4 · P0 · M · MVP_REQUIRED · NOT_STARTED · Depends: A-016, A-015 · Replaces: TASK-204, A-040 · Labels: team-a, security`
**Objective and scope:** `vip-protection.yaml` (any protected identity is `BLOCK`, no exception in the MVP) and `destructive-actions.yaml` (destructive operations return at least `REQUIRE_APPROVAL`, and `BLOCK` for an ineligible target or different owner).
**Deliverables:** two policy files, tests.
- [ ] Megan by UPN, object ID, alias, case and encoding variants is blocked with the same response as any non-owner. Wipe on an eligible owned device gives `REQUIRE_APPROVAL`, on an unlisted device `BLOCK`.

### Phase 5: Human Approval and audit

### A-042 · Approval semantics, revalidation and approved execution
`Phase 5 · P0 · L · MVP_REQUIRED · NOT_STARTED · Depends: A-004, A-018, A-015, **B-032** · Replaces: TASK-501, A-044, A-045 · Labels: team-a, security, backend, testing`
**Objective and scope:** Own the approval rules: digest binding of request, operation, target, arguments and policy version. After approval, rebuild context and re-evaluate. A `BLOCK` discards the approval. Issue a grant bound to the approval and invoke the adapter once. B-032 supplies persistence and state transitions. Includes SEC-07 and SEC-10 tests.
**Deliverables:** revalidation and execution handler, tests.
- [ ] A policy version change or target owner change after approval prevents execution and is audited.
- [ ] A replayed approval cannot produce a second grant or execution. `execution.started` is written before the adapter call.
- [ ] Wipe without approval cannot execute by any path, including a reused ALLOW grant and a direct adapter call.

### Phase 7: Testing and hackathon submission

### A-052 · Blocked-never-executes proof and fault injection
`Phase 7 · P0 · L · MVP_REQUIRED · NOT_STARTED · Depends: A-019, **B-033** · Replaces: TASK-505 · Labels: team-a, testing, security`
**Objective and scope:** SEC-12 and SEC-14: counting adapter over every `BLOCK` reason, property test with random faults, adapter-side refusal cases, and the deployed check procedure.
**Deliverables:** `tests/security` suite and deployed procedure.
- [ ] All four layers in the testing strategy pass. Any counterexample becomes a stored regression case.

### A-054 · Final integration, policy freeze and technical review
`Phase 7 · P0 · M · MVP_REQUIRED · NOT_STARTED · Depends: A-052, **C-025**, **B-028** · Replaces: TASK-610 · Labels: team-a, architecture, hackathon`
**Objective and scope:** Freeze the policy version, review P0 work, run all suites on `main`, confirm milestones M9 and M10.
**Deliverables:** review record, submission commit.
- [ ] All P0 tasks across teams are `DONE`. Security and end-to-end suites pass.

## 5. Security acceptance criteria for delegated work

A writes and keeps these before the owner starts (A-056). They are the security part of each task's acceptance criteria.

| Task (owner) | Security acceptance criteria |
|---|---|
| B-001 (B) CI and forbidden-path checks | A deliberate Graph host, Graph SDK, `agent/` import or stray `process.env` fails CI. The rule list is approved by A. |
| B-007 (B) models, tables, KMS | No Vantar role can `UpdateItem` or `DeleteItem` on `AuditEvent`. `Agent` never returns token material. Tables encrypted. |
| B-010 (B) gateway hosting | Unauthenticated requests rejected. Logs hold no tokens or argument values. Reserved concurrency set. |
| B-011 (B) adapter infrastructure | Only the gateway and approval roles can invoke an adapter. No function URL. No adapter can read another's secret. Checked by policy simulation. |
| B-013 (B) audit persistence | Writers have `PutItem` only. Hash chain follows A-004 vectors. A pre-execution write failure produces `BLOCK`. Chain verifier detects a changed or removed event. |
| B-032 (B) approval persistence | Single-use consume under concurrency (DynamoDB Local). Expiry enforced on read. Only `Approver` can resolve, never the requester or agent. SEC-08 and SEC-09 pass. |
| B-033, B-034, B-035 (B) adapters | Adapters call the grant-verification hook first and contain no policy logic. Field allowlists and owner post-filter applied. No credential access outside A-025. |
| C-004 (C) host and egress | Hop limit 1, no inbound rules, allowlist limited to the Bedrock host, no Docker socket. Allowlist changes reviewed by A. |
| C-006 (C) vantar-link | Agent token only in `vantar-link`. MCP traffic forwarded unchanged. OpenClaw holds no Vantar credential. |
| C-007 (C) OpenClaw and tool exposure | Only approved Vantar tools allowed. All built-in execution, file, web and plugin tools denied. No Microsoft credential. |
| C-014 (C) tool definitions | Strict argument schemas. Risk classes and operation ids match A's classification. A approves before pinning. |
| C-029 (C) MCP surface | Fails closed on malformed input. Coarse reason codes only. `PENDING_APPROVAL` returns without holding the request. |
| C-030 (C) protocol and attack tests | Cover SEC-01 to SEC-06 with assertions that no adapter is called. |

## 6. Dependencies on other teams

| Need | From | Needed by |
|---|---|---|
| Tool definitions and manifest | C-014 | A-019, A-037 |
| Tables, models, KMS key, adapter infrastructure | B-007, B-011 | A-013, A-018, A-023 |
| Adapter framework | B-033 | A-030, A-052 |
| Approval persistence | B-032 | A-042 |
| Host and egress controls | C-004 | A-022 |
| End-to-end suite and public deployment | C-025, B-028 | A-054 |

Full list: [integration-dependencies](integration-dependencies.md).

## 7. Absorbed, moved and deferred ids

| Earlier id | Now |
|---|---|
| A-005, A-008 | A-004 |
| A-006 | A-003 |
| A-010 | A-015 (unit fixtures), C-030 (attack fixtures) |
| A-011 | B-036 (OPTIONAL) |
| A-012 | C-014 |
| A-014 | A-013 |
| A-017, A-047 | B-013 |
| A-020 | C-029 |
| A-021 | B-001 |
| A-024 | A-023 |
| A-026 | A-025 |
| A-027 | A-015 |
| A-028, A-029, A-033 | B-034 |
| A-032 | B-035 |
| A-038, A-041 | A-037 |
| A-040 | A-039 |
| A-043 | B-032 |
| A-044, A-045 | A-042 |
| A-046 | C-019 |
| A-048 | A-016 and A-035 (tests included) |
| A-049, A-050 | C-030 |
| A-051 | B-032 (SEC-08, SEC-09) and A-042 (SEC-07, SEC-10) |
| A-053 | A-022 (SEC-11 deployed), B-001 (SEC-11 static, SEC-13), B-013 (SEC-15, SEC-16) |
| A-055 | C-031 |

## 8. Definition of Done

A Team A task is done when its acceptance criteria are checked, the change is merged to `main` with relevant tests passing, no secret or credential is committed, the authority path fails closed, contracts are unchanged or have an approved `contract-change`, related documents are updated, and security-critical changes meet the review rule in [pr-review-guidelines](pr-review-guidelines.md).

## 9. Current progress summary

As of 2026-12-14. Three tasks are complete (A-001, A-002, A-003). A-003 accepted by owner 2026-12-15; OpenClaw confirmation tracked as D-057.

| Status | Tasks |
|---|---|
| NOT_STARTED | 18 |
| IN_PROGRESS | 1 |
| BLOCKED | 0 |
| REVIEW | 2 |
| DONE | 4 |
| **Total** | **25** |

| Scope class | Tasks | Person-days |
|---|---|---|
| MVP_REQUIRED | 24 | 56 |
| OPTIONAL | 1 | 1.5 |
| DEFERRED | 0 | 0 |

| Phase (MVP tasks) | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| Tasks | 6 | 6 | 1 | 4 | 4 | 1 | 0 | 2 |

Done: A-001, A-002, A-003, A-013. In review: A-007, A-015, A-009 (verification record, dry-run wipe, D-070 loader). In progress: A-004. A-031 stays optional and disabled.
