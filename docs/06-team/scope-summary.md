# Scope Summary

Status: draft v0.3. Result of the MVP scope reduction and workload rebalancing. Task detail is in the team files: [A](team-a-tasks.md), [B](team-b-tasks.md), [C](team-c-tasks.md). Dependencies: [integration-dependencies](integration-dependencies.md). Milestones and risks: [integration-plan](integration-plan.md).

## 1. What changed

- **Ownership split into architecture and implementation.** A keeps the Authority Model, security architecture, policy semantics, security-critical gateway decisions, Microsoft integration design and the security acceptance criteria, and reviews security-critical work. B implements AWS persistence, backend infrastructure, approval persistence and APIs, audit storage and queries, the adapter framework and read adapters, the Workspace and deployment. C implements OpenClaw, the MCP client and server surface, tool definitions, protocol tests, attack fixtures and agent end-to-end tests.
- **Consolidation.** 114 tasks became 76. Small related tasks were merged into coherent work packages. Each file lists the absorbed ids, so no old id is lost.
- **Classification.** Every task is `MVP_REQUIRED`, `OPTIONAL` or `DEFERRED`.
- **No security requirement was removed.** INV-01 to INV-11, the three canonical scenarios and SEC-01 to SEC-16 are all still covered. Optional and deferred items are conveniences and polish, not controls.
- **Scope reduction is modest.** Most of the work is required by the canonical scenarios and the security requirements, so the main gain is balance, not volume.

## 2. Person-days per team

Estimates use S=0.5, M=1.5, L=3.5 person-days (an assumption to calibrate in week one).

| Team | Before: tasks / days | MVP tasks / days | Share of MVP | Optional days | Deferred days |
|---|---|---|---|---|---|
| A | 55 / 84.5 | 24 / 56 | 38% | 1.5 | 0 |
| B | 31 / 37.5 | 23 / 45.5 | 31% | 4 | 1.5 |
| C | 28 / 34 | 20 / 44 | 30% | 2 | 0.5 |
| Total | 114 / 156 | 67 / 145.5 | 100% | 7.5 | 2 |

Target was about 40 / 30 / 30. The result is about 38.5 / 31 / 30. A stays highest because the decision path, policy semantics and the security review remain with A, and because the early critical path runs through A. P0 MVP effort is about 54 days for A, 43 for B and 43.5 for C.

A still carries about 56 days. If A cannot supply that capacity before the deadline, cut scope using the [descope order](integration-plan.md#7-descope-order). Do not move policy semantics or the grant and approval rules to another team.

## 3. MVP tasks

### Team A: Authority Architecture and Security

| Id | Task | Size | Priority | Phase |
|---|---|---|---|---|
| A-001 | Decision log | S | P0 | 0 |
| A-002 | Requirements and traceability | M | P0 | 0 |
| A-003 | Core and gateway contracts | L | P0 | 0 |
| A-004 | Execution authorization, approval and audit contracts, release v0.1 | L | P0 | 0 |
| A-007 | Policy format and engine decision | M | P0 | 0 |
| A-009 | Microsoft tenant verification and integration design | M | P0 | 0 |
| A-013 | Agent identity and ticket-bound sessions | L | P0 | 1 |
| A-015 | Authority Context and protected resource resolution | L | P0 | 1 |
| A-016 | Policy Engine core with ticket-ownership policy | L | P0 | 1 |
| A-018 | Grant signing and verification | M | P0 | 1 |
| A-019 | Gateway decision pipeline with stub adapters | L | P0 | 1 |
| A-022 | Agent isolation verification | M | P0 | 2 |
| A-023 | Entra registrations, consent and credential loading | M | P0 | 3 |
| A-025 | Graph authentication and adapter authorization hooks | M | P0 | 3 |
| A-030 | Intune wipe handler: preconditions and dry-run | M | P0 | 3 |
| A-034 | Live Microsoft verification | S | P1 | 3 |
| A-035 | Effective Authority Evaluator | L | P0 | 4 |
| A-036 | Capability Composition (minimal) | M | P1 | 4 |
| A-037 | Tool pinning, tool-integrity policy and canary quarantine | L | P0 | 4 |
| A-039 | VIP-protection and destructive-actions policies | M | P0 | 4 |
| A-042 | Approval semantics, revalidation and approved execution | L | P0 | 5 |
| A-052 | Blocked-never-executes proof and fault injection | L | P0 | 7 |
| A-054 | Final integration, policy freeze and technical review | M | P0 | 7 |
| A-056 | Security acceptance criteria and review of delegated work | L | P0 | 1 |

### Team B: Fullstack and AWS

| Id | Task | Size | Priority | Phase |
|---|---|---|---|---|
| B-001 | Repository, CI and forbidden-path checks | L | P0 | 0 |
| B-003 | Amplify plan, region and budget | S | P0 | 0 |
| B-004 | Amplify Gen 2 scaffold, Cognito and public URL | L | P0 | 0 |
| B-005 | Amplify Skill evidence capture | S | P0 | 0 |
| B-007 | Data models, session and audit tables, KMS key | L | P0 | 1 |
| B-010 | Gateway hosting | M | P0 | 1 |
| B-011 | Adapter infrastructure and IAM checks | M | P0 | 3 |
| B-012 | Approval API and real-time updates | M | P0 | 5 |
| B-013 | Audit persistence, reader and chain verification | L | P0 | 1 |
| B-015 | CloudWatch alarms | S | P1 | 5 |
| B-016 | Workspace shell, navigation and safe rendering | M | P0 | 6 |
| B-019 | Decision and runtime activity views | L | P0 | 6 |
| B-021 | Approval queue and actions | L | P0 | 6 |
| B-023 | Audit and Evidence timeline | M | P0 | 6 |
| B-024 | Workspace integration with the real agent backend | M | P0 | 6 |
| B-025 | Landing page | M | P1 | 6 |
| B-028 | Public deployment readiness | M | P0 | 7 |
| B-029 | Judging criteria and submission checklist | S | P0 | 0 |
| B-030 | AWS documentation as built | S | P1 | 7 |
| B-032 | Approval persistence, state machine and approver validation | L | P0 | 5 |
| B-033 | Adapter framework and mock Graph | M | P0 | 3 |
| B-034 | Entra and Intune read adapters | L | P0 | 3 |
| B-035 | Knowledge Base adapter | M | P0 | 3 |

### Team C: Agentic Runtime

| Id | Task | Size | Priority | Phase |
|---|---|---|---|---|
| C-001 | OpenClaw feasibility spike | M | P0 | 0 |
| C-002 | Bedrock model and Knowledge Base source | M | P0 | 0 |
| C-004 | EC2 host, Docker isolation and egress proxy | L | P0 | 2 |
| C-006 | vantar-link: sessions, forwarding and lifecycle | L | P0 | 2 |
| C-007 | OpenClaw container, Bedrock and tool exposure | L | P0 | 2 |
| C-009 | MCP client connection and first mediated call | M | P0 | 2 |
| C-010 | Claw-SD-01 instruction files validated | M | P0 | 2 |
| C-013 | Knowledge Base content | S | P0 | 3 |
| C-014 | Tool definitions and manifest | M | P0 | 1 |
| C-015 | Scenario 3 mechanics: tool poisoning and unauthorized access | L | P0 | 4 |
| C-019 | Status tool and pending-approval handling | L | P0 | 5 |
| C-021 | Scenario 1 package: MFA support (ALLOW) | M | P0 | 7 |
| C-022 | Scenario 2 package: stolen device (REQUIRE_APPROVAL) | M | P0 | 7 |
| C-023 | Scenario 3 package: poisoning and unauthorized access (BLOCK) | M | P0 | 7 |
| C-025 | Agent behavioral and end-to-end suite | L | P0 | 7 |
| C-026 | Demo script and recording | M | P0 | 7 |
| C-028 | Agent runtime runbook | S | P1 | 7 |
| C-029 | MCP server protocol surface | L | P0 | 1 |
| C-030 | MCP protocol and attack regression tests | L | P0 | 7 |
| C-031 | Technical article | M | P0 | 7 |

## 4. Optional and deferred tasks

Optional tasks are built only if time remains. Deferred tasks are out of the MVP. Neither is needed for the three canonical scenarios or any security invariant.

| Id | Task | Class | Size | Effect if not done |
|---|---|---|---|---|
| A-031 | Intune wipe handler: live execution | OPTIONAL | M | Wipe runs as a labeled dry run. Becomes MVP_REQUIRED if A-009 confirms an Intune license and an enrolled test device. |
| B-006 | AWS learning notes | OPTIONAL | S | No learning notes. |
| B-017 | Agent management UI | OPTIONAL | M | Seeded agent and an admin script issue tokens. |
| B-026 | Accessibility and CSP hardening | DEFERRED | M | Basic accessibility and plain-text rendering from B-016 and B-021 remain. |
| B-027 | UI component and smoke tests | OPTIONAL | M | Manual smoke test only. |
| B-036 | Steering files and root documents | OPTIONAL | S | Placeholders remain in steering and root documents. |
| C-018 | Canary tool demonstration | OPTIONAL | S | Canary variant not shown. Tool poisoning and unauthorized access still shown. |
| C-020 | Report-versus-audit check | OPTIONAL | M | Reports are not machine-checked against audit. The Workspace still shows Vantar records as source of truth. |
| C-027 | Agent documentation finalization | DEFERRED | S | Agent documents stay as designed, not as built. |

## 5. Critical path

Longest chain of MVP dependencies, by effort only: **about 30.5 person-days**.

`A-003` > `A-013` > `A-015` > `A-016` > `A-019` > `C-009` > `C-015` > `C-023` > `C-025` > `A-054` > `C-031`

The first five links are Team A core runtime tasks, then the real-agent integration and scenario packages (C), then the final review (A) and the article (C). B and C have slack early and can build against contracts and stubs while A completes the core. The approval chain (`B-032` > `A-042` > `C-022`) and the Microsoft chain (`B-033` > `B-034` > `C-021`) run in parallel with the critical path and are close to it.

## 6. First tasks to execute

| # | Task | Owner | Why first |
|---|---|---|---|
| 1 | A-003 Core and gateway contracts | A | Unblocks B and C |
| 2 | A-009 Microsoft tenant verification | A | Longest external uncertainty (Intune license, test device, consent) |
| 3 | B-003 Amplify plan, region and budget | B | Settles the Free Tier question, unblocks Bedrock and EC2 |
| 4 | C-001 OpenClaw feasibility spike | C | Settles MCP and credential assumptions in the contracts |
| 5 | B-001 Repository, CI and forbidden-path checks | B | Enables reviews, the board and security checks |

Start alongside: B-005 (Amplify Skill evidence), B-029 (verify official rules), A-056 (security criteria for delegated work), A-001 and A-002.

