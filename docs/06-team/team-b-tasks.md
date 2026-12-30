# Team B: Fullstack and AWS

Owner: **Team Member B**, Fullstack Developer and AWS Engineer. This file is the source of truth for Team B's tasks. Version 0.3 (MVP scope reduction and workload rebalancing). Scope summary: [scope-summary](scope-summary.md). Coordination: [integration-dependencies](integration-dependencies.md). Review rules: [pr-review-guidelines](pr-review-guidelines.md).

## 1. Mission

Deliver the public Vantar Workspace and the AWS backend that stores and serves Execution Evidence, so decisions, approvals and audit trails from the real agent are visible and the application stays reachable during judging.

## 2. Scope and ownership

B owns and implements: the React and TypeScript Workspace, landing page, Amplify Gen 2, Cognito, AppSync, DynamoDB tables and persistence, API Gateway and Lambda hosting, KMS key and IAM resources, audit storage and queries, approval persistence, state machine, approver validation and API, the adapter framework, Entra and Intune read adapters and the Knowledge Base adapter, CloudWatch integration, CI and repository configuration, AWS deployment and documentation, the Amplify Skill evidence and the hackathon submission checklist.

B implements security-relevant backend code to the contracts and acceptance criteria that A defines ([team-a-tasks](team-a-tasks.md) section 5). A reviews those changes. B does not change policy semantics, decision logic, grant rules or Microsoft permissions, and adapters contain no authorization logic. The UI displays decisions and never computes or alters them.

## 3. Conventions

Same fields, estimates and statuses as [team-a-tasks](team-a-tasks.md) section 3. Cross-team dependencies are in bold. Learning objectives (Amplify Gen 2, Cognito, AppSync, DynamoDB, Lambda, IAM) are built into task order, see [responsibilities](responsibilities.md) section 6.

## 4. Task list

### Phase 0: Engineering foundation

### B-001 · Repository, CI and forbidden-path checks
`Phase 0 · P0 · L · MVP_REQUIRED · DONE · Depends: none · Replaces: TASK-106, B-002, A-021 · Labels: team-b, testing, security, documentation`
**Objective and scope:** Branch protection, CODEOWNERS and templates from the review guidelines, labels and project fields, `.env.example`, `.gitignore`, CI jobs (lint, type check, unit, schema validation, secret scan, dependency audit), and checks that fail the build for Graph hosts, Graph SDKs or Microsoft credentials outside `services/execution-adapters`, `agent/` imports by services and `process.env` outside the config module (SEC-11 static, SEC-13). No deployment from CI.
**Deliverables:** repository settings, `.github/`, CI workflows, check scripts.
- [ ] A pull request runs all jobs. A planted fake secret and each forbidden-path violation fail CI, and removing them passes.
- [ ] A has approved the forbidden-path rule list.

### B-003 · Amplify plan, region and budget
`Phase 0 · P0 · S · MVP_REQUIRED · IN_PROGRESS · Depends: none · Replaces: TASK-107 · Labels: team-b, aws, hackathon`
**Objective and scope:** Confirm what the required Amplify Free Tier covers for this Gen 2 stack, choose the region, create an AWS Budgets alert.
**Deliverables:** decision-log entries, budget alert.
- [ ] The answer cites the official rules or console and the date. A budget alert exists.

### B-004 · Amplify Gen 2 scaffold, Cognito and public URL
`Phase 0 · P0 · L · MVP_REQUIRED · DONE · Depends: B-001, B-003 · Replaces: TASK-108, TASK-601, B-009 · Labels: team-b, aws, frontend, security`
**Objective and scope:** Deploy the workspace shell on Amplify Hosting from `main`. Cognito user pool with groups `Admin`, `Approver`, `Viewer`, self sign-up off, and a procedure for short-lived judge accounts. `needs-approval`.
**Deliverables:** deployed shell, auth definition, demo account procedure.
- [ ] The public URL loads. An unauthenticated user reads no data. No secret is in the bundle or repository.

### B-005 · Amplify Skill evidence capture
`Phase 0 · P0 · S · MVP_REQUIRED · DONE · Depends: none · Replaces: new · Labels: team-b, hackathon, documentation`
**Objective and scope:** Install and use the Amplify Skill through the AWS Agent Toolkit as required, capturing evidence at the time: commands, output, dates, the session of use and the resulting repository change.
**Deliverables:** `docs/07-submission/evidence/` with an index.
- [ ] Evidence has timestamps and is not reconstructed. The accepted proof format is confirmed in B-029.

### B-006 · AWS learning notes
`Phase 0 · P2 · S · OPTIONAL · NOT_STARTED · Depends: none · Replaces: new · Labels: team-b, aws, documentation`
**Objective and scope:** Short notes per learning objective. Skip first if time is short.
**Deliverables:** `docs/02-aws/learning-notes.md`.
- [ ] One entry per objective once the first related task is done.

### B-029 · Judging criteria and submission checklist
`Phase 0 · P0 · S · MVP_REQUIRED · DONE · Depends: none · Replaces: TASK-612 · Labels: team-b, hackathon, documentation`
**Objective and scope:** Verify requirements R1 to R8 and the judging weights against the official rules and keep the checklist current. Done early because it can change the plan.
**Deliverables:** `docs/07-submission/judging-criteria.md`, `submission-checklist.md`, updated strategy document.
- [ ] Each of R1 to R8 is marked verified with source and date, or listed as open.

### B-036 · Steering files and root documents
`Phase 0 · P2 · S · OPTIONAL · DONE · Depends: none · Replaces: TASK-113, A-011 · Labels: team-b, documentation`
**Objective and scope:** Complete the root `AGENTS.md`, the four steering files and `repository-structure.md`. README, CONTRIBUTING and SECURITY are drafted.
**Deliverables:** the listed files.
- [ ] No placeholder text remains in those files.

### Phase 1: Core runtime foundation

### B-007 · Data models, session and audit tables, KMS key
`Phase 1 · P0 · L · MVP_REQUIRED · NOT_STARTED · Depends: **A-003**, **A-004**, B-004 · Replaces: TASK-210, TASK-211, B-008 · Labels: team-b, aws, backend, security`
**Objective and scope:** Amplify Data models `Agent`, `Approval` and `Ticket` exactly as the contracts define, with Cognito group rules. `Session` and `AuditEvent` tables (on demand, encrypted) and the KMS HMAC grant key. `needs-approval`.
**Deliverables:** Amplify Data schema, infrastructure definitions, permission matrix.
- [ ] Models match the contract fields one to one. `Agent` never returns token material.
- [ ] No Vantar role can `UpdateItem` or `DeleteItem` on `AuditEvent`.

### B-010 · Gateway hosting
`Phase 1 · P0 · M · MVP_REQUIRED · REVIEW · Depends: **A-003**, B-004 · Replaces: TASK-209 · Labels: team-b, aws, backend`
**Objective and scope:** HTTP API with `/mcp` and `/agent/*` routes, Lambda packaging for the gateway handler, throttling, access logs without tokens, reserved concurrency, structured logs to CloudWatch. `needs-approval`.
**Deliverables:** infrastructure definition, deployed stub endpoint.
- [ ] A request without a valid token is rejected. Logs hold no tokens or argument values.

### B-013 · Audit persistence, reader and chain verification
`Phase 1 · P0 · L · MVP_REQUIRED · NOT_STARTED · Depends: **A-004**, B-007 · Replaces: TASK-207, TASK-504, TASK-507, A-017, A-047 · Labels: team-b, aws, backend, security, testing`
**Objective and scope:** Implement the audit writer to A's contract (six categories, sequence, per-request hash chain, conditional puts, pre-execution write failure gives `BLOCK`, `AUDIT_GAP` alarm for a failed outcome write), the read-only reader and queries by request, session and time, and the chain verifier. Includes SEC-15 and SEC-16 tests.
**Deliverables:** `packages/audit-events` implementation, reader function, tests.
- [ ] Hash vectors from A-004 pass. A changed or removed event is detected. Writers have `PutItem` only.
- [ ] Every request has the expected categories in order. No secrets, tokens or argument values appear in events or logs.

### Phase 3: Microsoft integrations (backend)

### B-011 · Adapter infrastructure and IAM checks
`Phase 3 · P0 · M · MVP_REQUIRED · NOT_STARTED · Depends: **A-004**, B-007 · Replaces: TASK-402, B-014 · Labels: team-b, aws, security`
**Objective and scope:** One Lambda per adapter with its own role, an empty secret per registration, KMS verify permission, resource policy limiting invokers to the gateway and approval roles, no function URL. A repeatable policy-simulation script and log. `needs-approval`.
**Deliverables:** infrastructure definition, script and results.
- [ ] The agent cannot invoke any adapter. No adapter can read another adapter's secret. `UpdateItem` and `DeleteItem` are denied on `AuditEvent`.

### B-033 · Adapter framework and mock Graph
`Phase 3 · P0 · M · MVP_REQUIRED · NOT_STARTED · Depends: **A-004** · Replaces: TASK-404 · Labels: team-b, backend, security, testing`
**Objective and scope:** Shared adapter code to A's contract: grant verification call, operation allowlist, idempotency record, field minimization, error taxonomy, and a local mock Graph server with fault injection. No policy logic and no credential access.
**Deliverables:** framework package, mock server.
- [ ] An adapter with no, forged, expired or mismatched grant makes no upstream call. The framework has no dependency on the policy or authority packages.

### B-034 · Entra and Intune read adapters
`Phase 3 · P0 · L · MVP_REQUIRED · NOT_STARTED · Depends: B-033, **A-025**, **A-015**, B-011 · Replaces: TASK-405, TASK-406, A-028, A-029, A-033 · Labels: team-b, backend, microsoft, testing`
**Objective and scope:** `entra.user.get`, `entra.user.authMethods.list`, `intune.device.list`, `intune.device.get` with field allowlists, owner post-filter, device lookup method verified in the tenant, contract tests against the mock Graph for every error row of the Microsoft data-flow document.
**Deliverables:** `services/execution-adapters/entra-graph` and `intune` read handler, tests.
- [ ] Only allowlisted fields are returned. A mixed-owner result returns only the ticket owner's devices. Every error row has a test.

### B-035 · Knowledge Base adapter
`Phase 3 · P0 · M · MVP_REQUIRED · NOT_STARTED · Depends: B-033, **C-002** · Replaces: TASK-408, A-032 · Labels: team-b, backend`
**Objective and scope:** `kb.search` against the chosen source with a result size limit. Results are untrusted data. A static source is acceptable.
**Deliverables:** `services/execution-adapters/knowledge-base`.
- [ ] Results are size limited and carry no credentials. The adapter holds no policy logic.

### Phase 5: Human Approval and audit

### B-032 · Approval persistence, state machine and approver validation
`Phase 5 · P0 · L · MVP_REQUIRED · NOT_STARTED · Depends: **A-004**, B-007 · Replaces: TASK-501, A-043, A-051 · Labels: team-b, aws, backend, security, testing`
**Objective and scope:** Implement the approval store to A's rules: create bound approvals, conditional state transitions, single-use consume, expiry checked on read, role validation (only `Approver`, never the requester or agent), approver identity recorded. Includes SEC-08 and SEC-09 tests against DynamoDB Local.
**Deliverables:** `services/approval-service` persistence and validation, tests.
- [ ] Two concurrent approvals or executions of one approval produce one. A changed digest is rejected. Viewer, unauthenticated, requester and agent attempts leave the approval pending.

### B-012 · Approval API and real-time updates
`Phase 5 · P0 · M · MVP_REQUIRED · NOT_STARTED · Depends: B-007, B-032 · Replaces: TASK-502 · Labels: team-b, aws, backend`
**Objective and scope:** AppSync mutations and subscriptions: create (gateway role only) and resolve (`Approver` only), calling A's revalidation and execution handler (A-042).
**Deliverables:** custom operations, subscription, authorization rules.
- [ ] A new approval appears in a test client within a few seconds. A `Viewer` cannot resolve it.

### B-015 · CloudWatch alarms
`Phase 5 · P1 · S · MVP_REQUIRED · NOT_STARTED · Depends: B-010 · Replaces: new · Labels: team-b, aws, backend`
**Objective and scope:** Short log retention and the minimum alarms from the deployment document (`BLOCK` spike, adapter errors, throttles). Dashboard is deferred.
**Deliverables:** definitions in `infrastructure/monitoring`.
- [ ] Each alarm exists and a test trigger raises it.

### Phase 6: Workspace and integration

### B-016 · Workspace shell, navigation and safe rendering
`Phase 6 · P0 · M · MVP_REQUIRED · REVIEW · Depends: B-004 · Replaces: TASK-602, B-031 · Labels: team-b, frontend, security`
**Objective and scope:** Authenticated routes, role-based navigation, responsive layout. Agent, ticket and tool text is rendered as plain text.
**Deliverables:** `apps/workspace` shell.
- [ ] Each role sees only its screens. Planted script text in a ticket or report renders as text and does not execute.

### B-019 · Decision and runtime activity views
`Phase 6 · P0 · L · MVP_REQUIRED · NOT_STARTED · Depends: B-013, B-016 · Replaces: TASK-605, B-018, B-020 · Labels: team-b, frontend`
**Objective and scope:** Agent status and live request feed, decision list with clear treatment of `ALLOW`, `REQUIRE_APPROVAL` and `BLOCK`, and a decision detail panel (reasons, policy version, target, effective authority).
**Deliverables:** three screens.
- [ ] A real agent request appears within seconds. The three decisions are distinguishable without color alone. The UI shows decisions as returned and never computes them.

### B-021 · Approval queue and actions
`Phase 6 · P0 · L · MVP_REQUIRED · NOT_STARTED · Depends: B-012, B-016 · Replaces: TASK-606, B-022 · Labels: team-b, frontend, security`
**Objective and scope:** Real-time pending list with polling fallback, a detail view (operation, target, requester, expiry) and approve and reject actions.
**Deliverables:** approval screens.
- [ ] A new approval appears without refresh. The requester's attempt to approve is refused by the API and the message is shown. Expired approvals cannot be acted on. Approve and reject are keyboard operable.

### B-023 · Audit and Evidence timeline
`Phase 6 · P0 · M · MVP_REQUIRED · NOT_STARTED · Depends: B-013, B-016 · Replaces: TASK-607 · Labels: team-b, frontend`
**Objective and scope:** Ordered timeline for one request across the six categories with a chain-status indicator.
**Deliverables:** timeline screen.
- [ ] Scenario 2 shows decision, approval, revalidation, execution and outcome in order.

### B-024 · Workspace integration with the real agent backend
`Phase 6 · P0 · M · MVP_REQUIRED · NOT_STARTED · Depends: B-019, B-021, B-023, **A-042** · Replaces: new · Labels: team-b, frontend, backend`
**Objective and scope:** Run the Workspace against the deployed gateway with real agent events and report contract mismatches as `contract-change` issues.
**Deliverables:** integrated build, issue list.
- [ ] A real run of each canonical scenario is visible with the expected decision.

### B-025 · Landing page
`Phase 6 · P1 · M · MVP_REQUIRED · DONE · Depends: B-004 · Replaces: TASK-603 · Labels: team-b, frontend, hackathon`
**Objective and scope:** Thesis, the three decisions and the scenarios, link to the Workspace. Copy from the overview. No unimplemented claims. Keep to one page.
**Deliverables:** landing page.
- [ ] Loads without sign-in and without secrets.

### B-017 · Agent management UI
`Phase 6 · P1 · M · OPTIONAL · NOT_STARTED · Depends: B-007, **A-013**, B-016 · Replaces: TASK-604 · Labels: team-b, frontend`
**Objective and scope:** List agents, issue a token shown once, revoke it. If cut, use a seeded agent and a token issued by an admin script.
**Deliverables:** agent screens.
- [ ] A revoked token fails at the gateway on the next call.

### Phase 7: Testing and hackathon submission

### B-028 · Public deployment readiness
`Phase 7 · P0 · M · MVP_REQUIRED · NOT_STARTED · Depends: B-024 · Replaces: TASK-608 · Labels: team-b, aws, hackathon`
**Objective and scope:** Stable URL, demo accounts, Amplify allowance notifications, a judges' guide, check in a clean browser.
**Deliverables:** guide and readiness record.
- [ ] A fresh browser signs in and views decisions, approvals and the timeline. Allowance and budget status are recorded.

### B-030 · AWS documentation as built
`Phase 7 · P1 · S · MVP_REQUIRED · NOT_STARTED · Depends: B-028 · Replaces: TASK-609 · Labels: team-b, aws, documentation`
**Objective and scope:** Update `docs/02-aws` to the deployed stack, including any adapter split.
**Deliverables:** updated documents.
- [ ] Documents match the deployed resources.

### B-027 · UI component and smoke tests
`Phase 7 · P2 · M · OPTIONAL · NOT_STARTED · Depends: B-024 · Replaces: new · Labels: team-b, frontend, testing`
**Objective and scope:** Component tests for decision and approval views and one smoke path.
**Deliverables:** tests.
- [ ] Component tests run in CI. The smoke path is documented for manual runs.

### B-026 · Accessibility and CSP hardening
`Phase 7 · P2 · M · DEFERRED · NOT_STARTED · Depends: B-024 · Replaces: new · Labels: team-b, frontend, security`
**Objective and scope:** Full accessibility pass and a content security policy beyond the basics in B-016 and B-021.
**Deliverables:** fixes and checklist.
- [ ] Deferred until after the MVP. Not required for submission.

## 5. Dependencies on other teams

| Need | From | Needed by |
|---|---|---|
| Contracts, execution authorization contract | A-003, A-004 | B-007, B-010, B-011, B-013, B-032, B-033 |
| Authority Context and resolver, Graph authentication | A-015, A-025 | B-034 |
| Revalidation and execution handler | A-042 | B-012, B-024 |
| Bedrock and KB source decision | C-002 | B-035 |
| Real agent events | C-009 onward | B-019, B-024 |
| Demo accounts and URL | B-028 | C-026 |

## 6. Absorbed ids

| Earlier id | Now |
|---|---|
| B-002 | B-001 |
| B-008 | B-007 |
| B-009 | B-004 |
| B-014 | B-011 |
| B-018, B-020 | B-019 |
| B-022 | B-021 |
| B-031 | B-016 (basics), B-026 (hardening) |

## 7. Definition of Done

A Team B task is done when its acceptance criteria and A's security criteria for it are checked, the change is merged to `main` with relevant checks passing, no secret is in the repository or bundle, IAM follows the least-privilege model and A has reviewed it where required, the UI shows backend decisions without altering them, and related documents are updated. Cloud resources are created only after approval.

## 8. Current progress summary
As of the last merge (#41). Done: B-001, B-004, B-005, B-025, B-029, B-036. In review: B-010 (merged, token check is format only), B-016 (merged, live sign-in test pending). In progress: B-003 (AWS Support answer on the BCU allowance).
As of 2026-12-24. Done: B-001 (PR #1), B-004 (PR #5 and #12, deployed, see docs/02-aws/amplify-deployment.md section 7), B-005 (PR #6), B-029 (PR #9). In review: B-010 (PR #22, gateway hosting), B-036 (PR #23, steering and root docs), B-016 (PR #28, sign-in and navigation) and B-025 (PR #35, landing page). In progress: B-003 (waiting for the AWS Support answer on the BCU allowance).

| Status | Tasks |
|---|---|
| NOT_STARTED | 19 |
| IN_PROGRESS | 1 |
| BLOCKED | 0 |
| REVIEW | 2 |
| DONE | 6 |
| **Total** | **28** |

| Scope class | Tasks | Person-days |
|---|---|---|
| MVP_REQUIRED | 23 | 45.5 |
| OPTIONAL | 4 | 4 |
| DEFERRED | 1 | 1.5 |

| Phase (MVP tasks) | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| Tasks | 5 | 3 | 0 | 4 | 0 | 3 | 6 | 2 |

No Team B task is in progress except B-003 (see the status line above).
