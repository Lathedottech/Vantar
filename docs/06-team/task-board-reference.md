# Task Board Reference

Status: draft v0.4. Reference material moved out of [task-board](task-board.md) to keep the board short. Nothing here was removed. Sections 1 to 5 are the earlier board text unchanged, followed by the cross-team blocking table and the absorbed-task map.

## 1. Legacy task ids

Task ids are stable. When a task absorbs others, the absorbed ids are listed in its `Replaces` field and in the absorbed-ids table at the end of each team file. Older `TASK-nnn` ids from the first combined list also appear in `Replaces`. Absorbed ids are never reused.

## 2. Phases

Phases overlap. They describe order of dependency, not a strict sequence.

| Phase | Name | Main content |
|---|---|---|
| 0 | Engineering foundation | Repository, documentation, steering files, ADRs, contracts, team setup, tenant and platform verification |
| 1 | Core runtime foundation | Agent identity, Runtime Gateway, tool request schema, Authority Context, initial Policy Engine, basic audit events, cloud foundations |
| 2 | Agent runtime integration | OpenClaw, Docker isolation, Bedrock, instruction files, MCP connection, first real mediated tool call |
| 3 | Microsoft integrations | Graph authentication, Entra and Intune reads, protected resource validation, Execution Adapters |
| 4 | Advanced authority enforcement | Effective Authority, Capability Composition, tool schema pinning, VIP protection, canary detection, session quarantine |
| 5 | Human Approval and audit | Approval lifecycle, real-time updates, approver validation, revalidation, audit and Execution Evidence |
| 6 | Workspace and integration | Amplify deployment, dashboard, agent status, decisions, approval queue, audit visualization |
| 7 | Testing and hackathon submission | Unit, integration, security and end-to-end tests, public deployment, demo video, article, final README |

## 3. Scope class and status vocabulary

Scope class: `MVP_REQUIRED` (needed for the canonical scenarios or a security requirement), `OPTIONAL` (built only if time remains), `DEFERRED` (outside the MVP).

`NOT_STARTED`, `IN_PROGRESS`, `BLOCKED`, `REVIEW`, `DONE`. A task is `BLOCKED` only when a named dependency or decision is missing. Name it in the issue.

## 4. GitHub setup (not configured yet)

Nothing here assumes GitHub Project automation exists. Setup is task B-001.

Project fields: Task ID, Title, Owner, Workstream (Team A, B or C), Priority, Status, Phase, Estimate, Dependencies, Acceptance Criteria.

Labels: `team-a`, `team-b`, `team-c`, `architecture`, `backend`, `frontend`, `aws`, `microsoft`, `agent-runtime`, `security`, `testing`, `documentation`, `hackathon`, `P0`, `P1`, `P2`. Additional helpers: `contract-change`, `needs-approval`, `blocked`.

Each task block in the team files converts directly to an issue: the heading is the title, the metadata line gives the fields and labels, the objective and deliverables form the body, and the checklist is the acceptance criteria.

```markdown
### X-nnn · Title
`Phase n · P0 · M · MVP_REQUIRED · NOT_STARTED · Depends: ... · Replaces: ... · Labels: team-x, ...`
**Objective and scope:** ...
**Deliverables:** ...
- [ ] verifiable acceptance criterion
```

## 5. Rules in one place

- Every task has exactly one owner. Collaboration is named in the acceptance criteria.
- A owns authority and security contracts. B owns the Workspace and AWS application infrastructure. C owns the OpenClaw runtime and harness.
- B does not redefine policy semantics. C does not create any Microsoft API access. Adapters do not implement authorization logic.
- Review effort follows risk: [pr-review-guidelines](pr-review-guidelines.md).

## 6. Cross-team blocking dependencies

Tasks whose output another team's task lists in its Depends field. Derived from the three team files. [integration-dependencies](integration-dependencies.md) section 6 gives the reasons and also lists softer inputs that are not Depends entries (see below the table).

| Task | Title | Blocks (other teams' tasks) |
|---|---|---|
| A-003 | Core and gateway contracts | B-007, B-010, C-006, C-014, C-029 |
| A-004 | Execution authorization, approval and audit contracts, release v0.1 | B-007, B-011, B-013, B-032, B-033 |
| A-013 | Agent identity and ticket-bound sessions | B-017, C-006 |
| A-015 | Authority Context and protected resource resolution | B-034 |
| A-019 | Gateway decision pipeline with stub adapters | C-009, C-030 |
| A-025 | Graph authentication and adapter authorization hooks | B-034 |
| A-030 | Intune wipe handler: preconditions and dry-run | C-022 |
| A-037 | Tool pinning, tool-integrity policy and canary quarantine | C-015, C-018, C-030 |
| A-039 | VIP-protection and destructive-actions policies | C-015, C-030 |
| A-042 | Approval semantics, revalidation and approved execution | B-024, C-022 |
| A-054 | Final integration, policy freeze and technical review | C-031 |
| B-003 | Amplify plan, region and budget | C-002, C-004 |
| B-010 | Gateway hosting | C-009 |
| B-011 | Adapter infrastructure and IAM checks | A-023 |
| B-013 | Audit persistence, reader and chain verification | C-020 |
| B-028 | Public deployment readiness | A-054, C-026 |
| B-032 | Approval persistence, state machine and approver validation | A-042, C-019 |
| B-033 | Adapter framework and mock Graph | A-030, A-052 |
| B-034 | Entra and Intune read adapters | A-034, C-021 |
| B-035 | Knowledge Base adapter | C-021 |
| C-002 | Bedrock model and Knowledge Base source | B-035 |
| C-004 | EC2 host, Docker isolation and egress proxy | A-022 |
| C-014 | Tool definitions and manifest | A-019, A-037 |
| C-025 | Agent behavioral and end-to-end suite | A-054 |

Softer inputs from [integration-dependencies](integration-dependencies.md) that are not Depends entries in the task files: C-001 findings feed A-003, B-007 tables and the KMS key are used by A-013 and A-018 (in-memory and test-double versions first), real agent events from C feed B-019 and B-024, and A-009 decides live versus dry-run wipe for C-022. Treat them as coordination points, not hard blocks.

## 7. Earlier ids replaced by each task

Each task keeps its id. The `Replaces` field in the team files lists earlier ids it absorbed, including the first combined list (`TASK-nnn`). Summary of the tasks that absorbed others:

| Task | Title | Replaces |
|---|---|---|
| [A-003](team-a-tasks.md#a-003--core-and-gateway-contracts) | Core and gateway contracts | TASK-102, TASK-103, A-006 |
| [A-004](team-a-tasks.md#a-004--execution-authorization-approval-and-audit-contracts-release-v01) | Execution authorization, approval and audit contracts, release v0.1 | TASK-102, A-005, A-008 |
| [A-013](team-a-tasks.md#a-013--agent-identity-and-ticket-bound-sessions) | Agent identity and ticket-bound sessions | TASK-202, A-014 |
| [A-015](team-a-tasks.md#a-015--authority-context-and-protected-resource-resolution) | Authority Context and protected resource resolution | TASK-111, TASK-203, A-010, A-027 |
| [A-016](team-a-tasks.md#a-016--policy-engine-core-with-ticket-ownership-policy) | Policy Engine core with ticket-ownership policy | TASK-204, A-048 |
| [A-022](team-a-tasks.md#a-022--agent-isolation-verification) | Agent isolation verification | TASK-307, A-053 |
| [A-023](team-a-tasks.md#a-023--entra-registrations-consent-and-credential-loading) | Entra registrations, consent and credential loading | TASK-401, TASK-403, A-024 |
| [A-025](team-a-tasks.md#a-025--graph-authentication-and-adapter-authorization-hooks) | Graph authentication and adapter authorization hooks | TASK-404, A-026 |
| [A-037](team-a-tasks.md#a-037--tool-pinning-tool-integrity-policy-and-canary-quarantine) | Tool pinning, tool-integrity policy and canary quarantine | TASK-201, A-038, A-041 |
| [A-039](team-a-tasks.md#a-039--vip-protection-and-destructive-actions-policies) | VIP-protection and destructive-actions policies | TASK-204, A-040 |
| [A-042](team-a-tasks.md#a-042--approval-semantics-revalidation-and-approved-execution) | Approval semantics, revalidation and approved execution | TASK-501, A-044, A-045 |
| [B-001](team-b-tasks.md#b-001--repository-ci-and-forbidden-path-checks) | Repository, CI and forbidden-path checks | TASK-106, B-002, A-021 |
| [B-004](team-b-tasks.md#b-004--amplify-gen-2-scaffold-cognito-and-public-url) | Amplify Gen 2 scaffold, Cognito and public URL | TASK-108, TASK-601, B-009 |
| [B-007](team-b-tasks.md#b-007--data-models-session-and-audit-tables-kms-key) | Data models, session and audit tables, KMS key | TASK-210, TASK-211, B-008 |
| [B-011](team-b-tasks.md#b-011--adapter-infrastructure-and-iam-checks) | Adapter infrastructure and IAM checks | TASK-402, B-014 |
| [B-013](team-b-tasks.md#b-013--audit-persistence-reader-and-chain-verification) | Audit persistence, reader and chain verification | TASK-207, TASK-504, TASK-507, A-017, A-047 |
| [B-016](team-b-tasks.md#b-016--workspace-shell-navigation-and-safe-rendering) | Workspace shell, navigation and safe rendering | TASK-602, B-031 |
| [B-019](team-b-tasks.md#b-019--decision-and-runtime-activity-views) | Decision and runtime activity views | TASK-605, B-018, B-020 |
| [B-021](team-b-tasks.md#b-021--approval-queue-and-actions) | Approval queue and actions | TASK-606, B-022 |
| [B-032](team-b-tasks.md#b-032--approval-persistence-state-machine-and-approver-validation) | Approval persistence, state machine and approver validation | TASK-501, A-043, A-051 |
| [B-034](team-b-tasks.md#b-034--entra-and-intune-read-adapters) | Entra and Intune read adapters | TASK-405, TASK-406, A-028, A-029, A-033 |
| [B-035](team-b-tasks.md#b-035--knowledge-base-adapter) | Knowledge Base adapter | TASK-408, A-032 |
| [B-036](team-b-tasks.md#b-036--steering-files-and-root-documents) | Steering files and root documents | TASK-113, A-011 |
| [C-002](team-c-tasks.md#c-002--bedrock-model-and-knowledge-base-source) | Bedrock model and Knowledge Base source | TASK-110, TASK-112, C-003 |
| [C-004](team-c-tasks.md#c-004--ec2-host-docker-isolation-and-egress-proxy) | EC2 host, Docker isolation and egress proxy | TASK-301, C-005 |
| [C-006](team-c-tasks.md#c-006--vantar-link-sessions-forwarding-and-lifecycle) | vantar-link: sessions, forwarding and lifecycle | TASK-303, TASK-305, C-012 |
| [C-007](team-c-tasks.md#c-007--openclaw-container-bedrock-and-tool-exposure) | OpenClaw container, Bedrock and tool exposure | TASK-302, C-008 |
| [C-009](team-c-tasks.md#c-009--mcp-client-connection-and-first-mediated-call) | MCP client connection and first mediated call | TASK-303, C-011 |
| [C-014](team-c-tasks.md#c-014--tool-definitions-and-manifest) | Tool definitions and manifest | TASK-201, A-012, C-014 |
| [C-015](team-c-tasks.md#c-015--scenario-3-mechanics-tool-poisoning-and-unauthorized-access) | Scenario 3 mechanics: tool poisoning and unauthorized access | TASK-309, C-016, C-017 |
| [C-019](team-c-tasks.md#c-019--status-tool-and-pending-approval-handling) | Status tool and pending-approval handling | TASK-305, TASK-503, A-046 |
| [C-025](team-c-tasks.md#c-025--agent-behavioral-and-end-to-end-suite) | Agent behavioral and end-to-end suite | TASK-310, TASK-506, C-024 |
| [C-029](team-c-tasks.md#c-029--mcp-server-protocol-surface) | MCP server protocol surface | TASK-208, A-020 |
| [C-030](team-c-tasks.md#c-030--mcp-protocol-and-attack-regression-tests) | MCP protocol and attack regression tests | TASK-505, A-010, A-049, A-050 |
| [C-031](team-c-tasks.md#c-031--technical-article) | Technical article | TASK-613, A-055 |

