# Team Responsibilities

Status: draft v0.3. Overview only. Tasks are in the team files: [Team A](team-a-tasks.md), [Team B](team-b-tasks.md), [Team C](team-c-tasks.md). Scope and workload: [scope-summary](scope-summary.md). Members are referred to as A, B and C until names are added.

## 1. Roles

| Member | Role | Owns | Implements |
|---|---|---|---|
| A | Technical Lead and Authority Architect | Authority Model, security architecture, policy semantics, security-critical gateway decisions, Microsoft integration design, security acceptance criteria, contracts | Decision path (identity, context, evaluator, composition, policy, grants, pipeline), tool pinning and quarantine, Graph authentication, wipe handler, approval semantics and revalidation, blocked-never-executes proof, final integration. Reviews security-critical work by B and C. |
| B | Fullstack Developer and AWS Engineer | Workspace, AWS application infrastructure, deployment | React and TypeScript Workspace, Amplify Gen 2, Cognito, AppSync, DynamoDB persistence, API Gateway hosting, audit persistence and queries, approval persistence and API, adapter framework and read adapters, KB adapter, CI, CloudWatch, deployment and AWS documentation |
| C | Agentic Builder and Agent Runtime Engineer | OpenClaw runtime and harness, MCP integration | OpenClaw, EC2 and Docker isolation, Bedrock, MCP client and server surface, tool definitions, `AGENTS.md` and `SKILL.md`, protocol tests and attack fixtures, scenarios, agent end-to-end tests, demo, article |

Every task has exactly one accountable owner. Collaboration is named in a task's acceptance criteria. Reviewing does not transfer ownership.

## 2. Decision rights

| Decision | Decides | Consulted |
|---|---|---|
| Contracts, decision semantics, policy rules, tool classifications | A | B and C, only where affected |
| Security acceptance criteria for any task | A | Implementing team |
| Microsoft permissions, registrations, consent | A | |
| Agent egress, tool exposure and credentials | C proposes, A approves | |
| OpenClaw version and integration mechanism, Bedrock model | C | A (security), B (cost) |
| Amplify, Cognito, AppSync, DynamoDB configuration and UI | B | A for IAM, KMS and audit |
| Repository license and GitHub configuration | Team decision, B implements | |
| Scope cuts | A decides on the board, with the owners | |

## 3. Guardrails

1. A owns the Authority API, the policy semantics and the security acceptance criteria. B and C do not change them. They propose changes through `contract-change`.
2. No Microsoft path from the agent. Graph hosts, SDKs and credentials appear only under `services/execution-adapters/` and in the Graph authentication module. C never writes Microsoft access code.
3. Adapters, including the ones B implements, make no authorization decisions. They verify the grant that A's contract defines and call A's grant hook.
4. The UI never decides. B displays decisions and sends approver actions. The backend enforces authorization.
5. Every task is merged through a pull request from its own branch. Security-critical and shared-contract changes need Team A approval. Security-critical code may be implemented by B or C, and A reviews it. See [pr-review-guidelines](pr-review-guidelines.md).
6. Changes to the agent's egress, tools or credentials are security-critical and reviewed by A.
7. No secrets in the repository, issues, pull requests, logs or chat.
8. Live wipe only on registry test devices and only with explicit team sign-off.
9. Tasks marked `needs-approval` create no cloud resources and make no tenant changes until the user approves.
10. `SKILL.md` and agent `AGENTS.md` are guidance, not a security boundary.

## 4. CODEOWNERS proposal

Created in `.github/CODEOWNERS` by task B-001. The owner is the accountable implementer. A is a required reviewer for the paths marked security-critical. Before code-owner review is enforced, CODEOWNERS should list owners only on security-critical and shared-contract paths ([pr-review-guidelines](pr-review-guidelines.md) section 6).

| Path | Owner | A required |
|---|---|---|
| `packages/contracts/`, `policies/`, `services/runtime-gateway/`, `services/authority-engine/`, `services/policy-engine/`, `packages/agent-identity/`, `docs/01-architecture/`, `docs/03-microsoft/` | A | |
| `services/execution-adapters/`, `packages/audit-events/`, `services/approval-service/` | B | Yes |
| `services/mcp-server/`, `packages/tool-registry/` | C | Yes |
| `tests/security/` | A for SEC-07, 10, 11, 12, 14. B for SEC-08, 09, 15, 16. C for SEC-01 to 06. | Yes |
| `apps/workspace/`, `infrastructure/amplify/`, `infrastructure/aws/`, `infrastructure/monitoring/`, `docs/02-aws/`, `.github/` | B | For IAM, KMS, secrets, audit table and CI security checks |
| `apps/agent-host/`, `infrastructure/agent-ec2/`, `agent/`, `docs/04-agent/`, `tests/end-to-end/` | C | For network, egress, tool exposure and credential files |
| `docs/00-overview/`, `docs/06-team/`, `docs/07-submission/` | Per-file owner | |

## 5. Escalation

- Blocked more than half a day: label `blocked`, name the missing dependency in the issue, raise it in the daily check.
- Contract or security disagreement: A decides the same day and records the reason in the issue.
- Schedule or scope conflict: A re-orders the work using the descope order in the [integration plan](integration-plan.md).

## 6. Learning plan for B

Learning is built into task order so B learns by shipping. B-006 (optional) keeps notes.

| Objective | First task | Support |
|---|---|---|
| Amplify Gen 2 and Cognito | B-004 | Amplify documentation, small first deploy |
| DynamoDB and persistence | B-007, B-013 | Contracts and test vectors from A |
| AppSync | B-012 | Approval rules from A |
| Lambda and API Gateway | B-010 | A reviews handler packaging |
| IAM fundamentals | B-007, B-011 | A reviews every IAM policy, checks with the policy simulator |

Two pairing sessions of about an hour: before B-007 (IAM model walkthrough) and before B-032 (approval rules).
