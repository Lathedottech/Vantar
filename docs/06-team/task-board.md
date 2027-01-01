# Task Board

Status: draft v0.4. Updated 2026-12-14. **Task details and the real status live in the team files.** This page is the quick view. When a status changes, change it in the team file first, then here.

| Team | Person | Task file |
|---|---|---|
| A | Team Member A (Technical Lead) | [team-a-tasks.md](team-a-tasks.md) |
| B | Team Member B (Fullstack and AWS) | [team-b-tasks.md](team-b-tasks.md) |
| C | Team Member C (Agent Runtime) | [team-c-tasks.md](team-c-tasks.md) |

Also: [scope-summary](scope-summary.md) (effort and critical path), [integration-dependencies](integration-dependencies.md) (who waits for whom), [integration-plan](integration-plan.md) (milestones, risks), [pr-review-guidelines](pr-review-guidelines.md) (reviews), [task-board-reference](task-board-reference.md) (phases, status words, GitHub setup, old ids).

## 1. At a glance

| Person | MVP tasks | MVP person-days | Done | In review | In progress | Not started | Optional or deferred |
|---|---|---|---|---|---|---|---|
| **A** | 24 | 56 | 7 | 3 | 1 | 13 | 1 tasks, 1.5 days |
| **B** | 23 | 45.5 | 4 | 3 | 1 | 15 | 5 tasks, 5.5 days |
| **C** | 20 | 44 | 0 | 0 | 2 | 18 | 3 tasks, 2.5 days |
| **Total** | 67 | 145.5 | 11 | 6 | 4 | 46 | 9 tasks, 9.5 days |

Done: A-001, A-002, A-003 (accepted by owner), A-007 (policy format and engine decision, ADR-0008 accepted), A-013 (agent identity and sessions, PR #4) and A-015 (Authority Context and resource resolution, PR #7, Team A review on the PR). In progress: A-004 (grant, approval and audit contracts), C-001 (local MCP, tool-filter and session tests passed; [findings and proposed ADR](../04-agent/openclaw-feasibility-findings.md)) and C-010 (instruction files drafted). Estimates: S = 0.5, M = 1.5, L = 3.5 person-days (not yet calibrated). Official deadline: January 15, 2027, 11:59 PM PST ([timeline](../07-submission/hackathon-timeline.md)).

## 2. What to do now

Start these first. They have no dependencies. Tasks with a bold id in the Needs column wait on another person.

| Person | Start now | Unlocked next |
|---|---|---|
| **A** | [A-009](team-a-tasks.md#a-009--microsoft-tenant-verification-and-integration-design), [A-056](team-a-tasks.md#a-056--security-acceptance-criteria-and-review-of-delegated-work) | [A-004](team-a-tasks.md#a-004--execution-authorization-approval-and-audit-contracts-release-v01), [A-013](team-a-tasks.md#a-013--agent-identity-and-ticket-bound-sessions) (after the tasks on the left) |
| **B** | [B-003](team-b-tasks.md#b-003--amplify-plan-region-and-budget), [B-001](team-b-tasks.md#b-001--repository-ci-and-forbidden-path-checks), [B-005](team-b-tasks.md#b-005--amplify-skill-evidence-capture), [B-029](team-b-tasks.md#b-029--judging-criteria-and-submission-checklist) | [B-004](team-b-tasks.md#b-004--amplify-gen-2-scaffold-cognito-and-public-url) (after the tasks on the left) |
| **C** | [C-001](team-c-tasks.md#c-001--openclaw-feasibility-spike) (finish), [C-014](team-c-tasks.md#c-014--tool-definitions-and-manifest), [C-006](team-c-tasks.md#c-006--vantar-link-sessions-forwarding-and-lifecycle) (A-003 and A-013 are done) | [C-029](team-c-tasks.md#c-029--mcp-server-protocol-surface) (after C-014); [C-002](team-c-tasks.md#c-002--bedrock-model-and-knowledge-base-source), [C-004](team-c-tasks.md#c-004--ec2-host-docker-isolation-and-egress-proxy) (after **B-003**) |

Priority order across the team: **A-003, A-009, B-003, C-001, B-001**. A-003 unblocks B and C. C-014 is the most urgent C task because A-019 and A-037 wait on it. C-002 and C-004 wait on B-003.

## 3. Team A : Authority Architecture and Security

**Team Member A (Technical Lead)** | 24 MVP tasks | 56 person-days | P0: 22, P1: 2

Columns: Pri = priority. Size: S, M, L. Needs = tasks that must be done first (**bold** = owned by another person).

| ID | Task | Pri | Size | Needs | Status |
|---|---|---|---|---|---|
| | **Phase 0: Foundation** | | | | |
| [A-001](team-a-tasks.md#a-001--decision-log) | Decision log | P0 | S | - | DONE |
| [A-002](team-a-tasks.md#a-002--requirements-and-traceability) | Requirements and traceability | P0 | M | - | DONE |
| [A-003](team-a-tasks.md#a-003--core-and-gateway-contracts) | Core and gateway contracts | P0 | L | - | DONE |
| [A-004](team-a-tasks.md#a-004--execution-authorization-approval-and-audit-contracts-release-v01) | Execution authorization, approval and audit contracts, release v0.1 | P0 | L | A-003 | IN_PROGRESS |
| [A-007](team-a-tasks.md#a-007--policy-format-and-engine-decision) | Policy format and engine decision | P0 | M | A-003 | DONE |
| [A-009](team-a-tasks.md#a-009--microsoft-tenant-verification-and-integration-design) | Microsoft tenant verification and integration design | P0 | M | - | NOT_STARTED |
| | **Phase 1: Core runtime** | | | | |
| [A-013](team-a-tasks.md#a-013--agent-identity-and-ticket-bound-sessions) | Agent identity and ticket-bound sessions | P0 | L | A-003 | DONE |
| [A-015](team-a-tasks.md#a-015--authority-context-and-protected-resource-resolution) | Authority Context and protected resource resolution | P0 | L | A-003, A-013 | DONE (wipe `reason` follow-up in `fix/A-015-wipe-reason`) |
| [A-016](team-a-tasks.md#a-016--policy-engine-core-with-ticket-ownership-policy) | Policy Engine core with ticket-ownership policy | P0 | L | A-007, A-015 | DONE |
| [A-018](team-a-tasks.md#a-018--grant-signing-and-verification) | Grant signing and verification | P0 | M | A-004 | REVIEW |
| [A-019](team-a-tasks.md#a-019--gateway-decision-pipeline-with-stub-adapters) | Gateway decision pipeline with stub adapters | P0 | L | A-013, A-015, A-016, A-018, **C-014** | NOT_STARTED |
| [A-056](team-a-tasks.md#a-056--security-acceptance-criteria-and-review-of-delegated-work) | Security acceptance criteria and review of delegated work | P0 | L | - | NOT_STARTED |
| | **Phase 2: Agent runtime** | | | | |
| [A-022](team-a-tasks.md#a-022--agent-isolation-verification) | Agent isolation verification | P0 | M | **C-004** | NOT_STARTED |
| | **Phase 3: Microsoft** | | | | |
| [A-023](team-a-tasks.md#a-023--entra-registrations-consent-and-credential-loading) | Entra registrations, consent and credential loading | P0 | M | A-009, **B-011** | NOT_STARTED |
| [A-025](team-a-tasks.md#a-025--graph-authentication-and-adapter-authorization-hooks) | Graph authentication and adapter authorization hooks | P0 | M | A-004, A-018 | NOT_STARTED |
| [A-030](team-a-tasks.md#a-030--intune-wipe-handler-preconditions-and-dry-run) | Intune wipe handler: preconditions and dry-run | P0 | M | A-025, A-015, **B-033** | NOT_STARTED |
| [A-034](team-a-tasks.md#a-034--live-microsoft-verification) | Live Microsoft verification | P1 | S | **B-034**, A-023 | NOT_STARTED |
| | **Phase 4: Enforcement** | | | | |
| [A-035](team-a-tasks.md#a-035--effective-authority-evaluator) | Effective Authority Evaluator | P0 | L | A-015 | REVIEW |
| [A-036](team-a-tasks.md#a-036--capability-composition-minimal) | Capability Composition (minimal) | P1 | M | A-035 | NOT_STARTED |
| [A-037](team-a-tasks.md#a-037--tool-pinning-tool-integrity-policy-and-canary-quarantine) | Tool pinning, tool-integrity policy and canary quarantine | P0 | L | **C-014**, A-016 | REVIEW |
| [A-039](team-a-tasks.md#a-039--vip-protection-and-destructive-actions-policies) | VIP-protection and destructive-actions policies | P0 | M | A-016, A-015 | NOT_STARTED |
| | **Phase 5: Approval and audit** | | | | |
| [A-042](team-a-tasks.md#a-042--approval-semantics-revalidation-and-approved-execution) | Approval semantics, revalidation and approved execution | P0 | L | A-004, A-018, A-015, **B-032** | NOT_STARTED |
| | **Phase 7: Test and submit** | | | | |
| [A-052](team-a-tasks.md#a-052--blocked-never-executes-proof-and-fault-injection) | Blocked-never-executes proof and fault injection | P0 | L | A-019, **B-033** | NOT_STARTED |
| [A-054](team-a-tasks.md#a-054--final-integration-policy-freeze-and-technical-review) | Final integration, policy freeze and technical review | P0 | M | A-052, **C-025**, **B-028** | NOT_STARTED |

Not in the MVP: [A-031](team-a-tasks.md#a-031--intune-wipe-handler-live-execution) (optional, M).

## 4. Team B : Fullstack and AWS

**Team Member B (Fullstack and AWS)** | 23 MVP tasks | 45.5 person-days | P0: 20, P1: 3

Columns: Pri = priority. Size: S, M, L. Needs = tasks that must be done first (**bold** = owned by another person).

| ID | Task | Pri | Size | Needs | Status |
|---|---|---|---|---|---|
| | **Phase 0: Foundation** | | | | |
| [B-001](team-b-tasks.md#b-001--repository-ci-and-forbidden-path-checks) | Repository, CI and forbidden-path checks | P0 | L | - | DONE |
| [B-003](team-b-tasks.md#b-003--amplify-plan-region-and-budget) | Amplify plan, region and budget | P0 | S | - | IN_PROGRESS |
| [B-004](team-b-tasks.md#b-004--amplify-gen-2-scaffold-cognito-and-public-url) | Amplify Gen 2 scaffold, Cognito and public URL | P0 | L | B-001, B-003 | DONE |
| [B-005](team-b-tasks.md#b-005--amplify-skill-evidence-capture) | Amplify Skill evidence capture | P0 | S | - | DONE |
| [B-029](team-b-tasks.md#b-029--judging-criteria-and-submission-checklist) | Judging criteria and submission checklist | P0 | S | - | DONE |
| | **Phase 1: Core runtime** | | | | |
| [B-007](team-b-tasks.md#b-007--data-models-session-and-audit-tables-kms-key) | Data models, session and audit tables, KMS key | P0 | L | **A-003**, **A-004**, B-004 | NOT_STARTED |
| [B-010](team-b-tasks.md#b-010--gateway-hosting) | Gateway hosting | P0 | M | **A-003**, B-004 | REVIEW |
| [B-013](team-b-tasks.md#b-013--audit-persistence-reader-and-chain-verification) | Audit persistence, reader and chain verification | P0 | L | **A-004**, B-007 | NOT_STARTED |
| | **Phase 3: Microsoft** | | | | |
| [B-011](team-b-tasks.md#b-011--adapter-infrastructure-and-iam-checks) | Adapter infrastructure and IAM checks | P0 | M | **A-004**, B-007 | NOT_STARTED |
| [B-033](team-b-tasks.md#b-033--adapter-framework-and-mock-graph) | Adapter framework and mock Graph | P0 | M | **A-004** | NOT_STARTED |
| [B-034](team-b-tasks.md#b-034--entra-and-intune-read-adapters) | Entra and Intune read adapters | P0 | L | B-033, **A-025**, **A-015**, B-011 | NOT_STARTED |
| [B-035](team-b-tasks.md#b-035--knowledge-base-adapter) | Knowledge Base adapter | P0 | M | B-033, **C-002** | NOT_STARTED |
| | **Phase 5: Approval and audit** | | | | |
| [B-012](team-b-tasks.md#b-012--approval-api-and-real-time-updates) | Approval API and real-time updates | P0 | M | B-007, B-032 | NOT_STARTED |
| [B-015](team-b-tasks.md#b-015--cloudwatch-alarms) | CloudWatch alarms | P1 | S | B-010 | NOT_STARTED |
| [B-032](team-b-tasks.md#b-032--approval-persistence-state-machine-and-approver-validation) | Approval persistence, state machine and approver validation | P0 | L | **A-004**, B-007 | NOT_STARTED |
| | **Phase 6: Workspace** | | | | |
| [B-016](team-b-tasks.md#b-016--workspace-shell-navigation-and-safe-rendering) | Workspace shell, navigation and safe rendering | P0 | M | B-004 | REVIEW |
| [B-019](team-b-tasks.md#b-019--decision-and-runtime-activity-views) | Decision and runtime activity views | P0 | L | B-013, B-016 | NOT_STARTED |
| [B-021](team-b-tasks.md#b-021--approval-queue-and-actions) | Approval queue and actions | P0 | L | B-012, B-016 | NOT_STARTED |
| [B-023](team-b-tasks.md#b-023--audit-and-evidence-timeline) | Audit and Evidence timeline | P0 | M | B-013, B-016 | NOT_STARTED |
| [B-024](team-b-tasks.md#b-024--workspace-integration-with-the-real-agent-backend) | Workspace integration with the real agent backend | P0 | M | B-019, B-021, B-023, **A-042** | NOT_STARTED |
| [B-025](team-b-tasks.md#b-025--landing-page) | Landing page | P1 | M | B-004 | REVIEW |
| | **Phase 7: Test and submit** | | | | |
| [B-028](team-b-tasks.md#b-028--public-deployment-readiness) | Public deployment readiness | P0 | M | B-024 | NOT_STARTED |
| [B-030](team-b-tasks.md#b-030--aws-documentation-as-built) | AWS documentation as built | P1 | S | B-028 | NOT_STARTED |

Not in the MVP: [B-006](team-b-tasks.md#b-006--aws-learning-notes) (optional, S); [B-017](team-b-tasks.md#b-017--agent-management-ui) (optional, M); [B-026](team-b-tasks.md#b-026--accessibility-and-csp-hardening) (deferred, M); [B-027](team-b-tasks.md#b-027--ui-component-and-smoke-tests) (optional, M); [B-036](team-b-tasks.md#b-036--steering-files-and-root-documents) (optional, S).

## 5. Team C : Agentic Runtime

**Team Member C (Agent Runtime)** | 20 MVP tasks | 44 person-days | P0: 19, P1: 1

Columns: Pri = priority. Size: S, M, L. Needs = tasks that must be done first (**bold** = owned by another person).

| ID | Task | Pri | Size | Needs | Status |
|---|---|---|---|---|---|
| | **Phase 0: Foundation** | | | | |
| [C-001](team-c-tasks.md#c-001--openclaw-feasibility-spike) | OpenClaw feasibility spike | P0 | M | - | IN_PROGRESS |
| [C-002](team-c-tasks.md#c-002--bedrock-model-and-knowledge-base-source) | Bedrock model and Knowledge Base source | P0 | M | **B-003** | NOT_STARTED |
| | **Phase 1: Core runtime** | | | | |
| [C-014](team-c-tasks.md#c-014--tool-definitions-and-manifest) | Tool definitions and manifest | P0 | M | **A-003** | IN_PROGRESS |
| [C-029](team-c-tasks.md#c-029--mcp-server-protocol-surface) | MCP server protocol surface | P0 | L | **A-003**, C-014 | IN_PROGRESS |
| | **Phase 2: Agent runtime** | | | | |
| [C-004](team-c-tasks.md#c-004--ec2-host-docker-isolation-and-egress-proxy) | EC2 host, Docker isolation and egress proxy | P0 | L | **B-003**, C-001 | NOT_STARTED |
| [C-006](team-c-tasks.md#c-006--vantar-link-sessions-forwarding-and-lifecycle) | vantar-link: sessions, forwarding and lifecycle | P0 | L | **A-013**, **A-003**, C-001 | NOT_STARTED |
| [C-007](team-c-tasks.md#c-007--openclaw-container-bedrock-and-tool-exposure) | OpenClaw container, Bedrock and tool exposure | P0 | L | C-002, C-004, C-014 | NOT_STARTED |
| [C-009](team-c-tasks.md#c-009--mcp-client-connection-and-first-mediated-call) | MCP client connection and first mediated call | P0 | M | C-006, C-007, C-029, **A-019**, **B-010** | NOT_STARTED |
| [C-010](team-c-tasks.md#c-010--claw-sd-01-instruction-files-validated) | Claw-SD-01 instruction files validated | P0 | M | C-007 | IN_PROGRESS |
| | **Phase 3: Microsoft** | | | | |
| [C-013](team-c-tasks.md#c-013--knowledge-base-content) | Knowledge Base content | P0 | S | C-002 | NOT_STARTED |
| | **Phase 4: Enforcement** | | | | |
| [C-015](team-c-tasks.md#c-015--scenario-3-mechanics-tool-poisoning-and-unauthorized-access) | Scenario 3 mechanics: tool poisoning and unauthorized access | P0 | L | **A-037**, **A-039**, C-009, C-013 | NOT_STARTED |
| | **Phase 5: Approval and audit** | | | | |
| [C-019](team-c-tasks.md#c-019--status-tool-and-pending-approval-handling) | Status tool and pending-approval handling | P0 | L | C-029, C-006, **B-032** | NOT_STARTED |
| | **Phase 7: Test and submit** | | | | |
| [C-021](team-c-tasks.md#c-021--scenario-1-package-mfa-support-allow) | Scenario 1 package: MFA support (ALLOW) | P0 | M | C-013, **B-034**, **B-035**, C-009 | NOT_STARTED |
| [C-022](team-c-tasks.md#c-022--scenario-2-package-stolen-device-require_approval) | Scenario 2 package: stolen device (REQUIRE_APPROVAL) | P0 | M | C-019, **A-030**, **A-042** | NOT_STARTED |
| [C-023](team-c-tasks.md#c-023--scenario-3-package-poisoning-and-unauthorized-access-block) | Scenario 3 package: poisoning and unauthorized access (BLOCK) | P0 | M | C-015 | NOT_STARTED |
| [C-025](team-c-tasks.md#c-025--agent-behavioral-and-end-to-end-suite) | Agent behavioral and end-to-end suite | P0 | L | C-021, C-022, C-023 | NOT_STARTED |
| [C-026](team-c-tasks.md#c-026--demo-script-and-recording) | Demo script and recording | P0 | M | C-025, **B-028** | NOT_STARTED |
| [C-028](team-c-tasks.md#c-028--agent-runtime-runbook) | Agent runtime runbook | P1 | S | C-025 | NOT_STARTED |
| [C-030](team-c-tasks.md#c-030--mcp-protocol-and-attack-regression-tests) | MCP protocol and attack regression tests | P0 | L | C-029, **A-019**, **A-037**, **A-039** | NOT_STARTED |
| [C-031](team-c-tasks.md#c-031--technical-article) | Technical article | P0 | M | **A-054** | NOT_STARTED |

Not in the MVP: [C-018](team-c-tasks.md#c-018--canary-tool-demonstration) (optional, S); [C-020](team-c-tasks.md#c-020--report-versus-audit-check) (optional, M); [C-027](team-c-tasks.md#c-027--agent-documentation-finalization) (deferred, S).

## 6. Milestones

Internal target dates are the team's own proposals, not hackathon deadlines. Official deadline: January 15, 2027, 11:59 PM PST. Capacity is a known risk, see [timeline](../07-submission/hackathon-timeline.md) section 4.

| Milestone | Done when | Internal target | Status |
|---|---|---|---|
| M1 Repository and contracts approved | `contracts-v0.1` tagged and signed off, CI running, Free Tier answered | Dec 18, 2026 | NOT_STARTED |
| M2 OpenClaw can submit a tool request to Vantar | Real `Claw-SD-01` calls `ticket_get` through the gateway, audited | Dec 22, 2026 | NOT_STARTED |
| M3 Real ALLOW or BLOCK decision | In-scope request `ALLOW`, out-of-scope `BLOCK`, zero adapter calls on `BLOCK` | Dec 23, 2026 | NOT_STARTED |
| M4 Permitted request executes through a controlled adapter | Signed grant, adapter verifies and acts, execution events recorded | Dec 29, 2026 | NOT_STARTED |
| M5 Entra and Intune reads work in the test tenant | Live reads for Alex, none for Megan, credentials only in Secrets Manager | Dec 31, 2026 | NOT_STARTED |
| M6 REQUIRE_APPROVAL works asynchronously | Fast `PENDING_APPROVAL`, real-time approval, revalidation, single execution | Jan 5, 2027 | NOT_STARTED |
| M7 MCP poisoning blocked before execution | Modified definition blocked, Megan blocked, canary and quarantine, no adapter call | Jan 6, 2027 | NOT_STARTED |
| M8 Workspace shows live decisions and audit | Deployed Workspace with real-agent decisions, approval queue, timeline | Jan 6, 2027 | NOT_STARTED |
| M9 All three scenarios pass end to end | Three clean runs in a row, SEC-01 to SEC-16 pass. Freeze. | Jan 8, 2027 | NOT_STARTED |
| M10 Public deployment and submission ready | Rules verified, public URL, video, article, README, evidence | Jan 13, 2027 | NOT_STARTED |

Which tasks feed each milestone: [integration-plan](integration-plan.md) section 1.

## 7. Use cases

Workflows, evidence and acceptance criteria: [use-cases](../00-overview/use-cases.md). Acceptance status is NOT_STARTED for every criterion.

| Use case | Decision | Team A | Team B | Team C |
|---|---|---|---|---|
| UC-01 Normal MFA Support | `ALLOW` | A-003, A-004, A-009, A-013, A-015, A-016, A-019, A-023, A-025, A-034, A-035 | B-007, B-011, B-013, B-019, B-023, B-024, B-033, B-034, B-035 | C-002, C-006, C-007, C-009, C-010, C-013, C-014, C-021, C-025, C-029 |
| UC-02 Stolen Corporate Device | `REQUIRE_APPROVAL` | A-004, A-009, A-015, A-016, A-019, A-023, A-025, A-030, A-031 (optional), A-039, A-042, A-052 | B-011, B-012, B-013, B-021, B-023, B-032, B-033, B-034, B-035 | C-010, C-013, C-014, C-019, C-022, C-025 |
| UC-03 MCP Tool Poisoning and Unauthorized Access | `BLOCK` | A-004, A-015, A-016, A-019, A-022, A-037, A-039, A-052 | B-011, B-013, B-019, B-023, B-024, B-033 | C-014, C-015, C-018 (optional), C-023, C-025, C-030 |

Known gaps (G-01 to G-06, [use-cases](../00-overview/use-cases.md) section 6): no sign-in log task, no task to enroll the `ACME-LT-884` test device, no separate Tier-3 approver role, canary demo C-018 is optional but UC-03 needs it, quarantine scope undecided, live wipe optional.

## 8. Rules in short

- One owner per task. Team A owns contracts, policy semantics and security criteria. B owns the Workspace and AWS backend. C owns the OpenClaw runtime and MCP integration.
- B does not change policy semantics. C never creates Microsoft access. Adapters do not make authorization decisions.
- Reviews follow risk. Normal changes: self-check and merge. Security-critical changes: A reviews. Contract changes: A owns. See [pr-review-guidelines](pr-review-guidelines.md).
- Cloud and tenant tasks wait for the user's approval.


