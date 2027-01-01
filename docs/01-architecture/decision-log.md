# Decision Log

Status: v0.1, task A-001, reviewed 2026-12-14 (72 entries).

This log lists every project decision found in the design documents, with its owner and the task that closes it. It records what each source document says and adds no new decisions. When a decision changes state, update its row and keep the Id.

Key: **DECIDED** is settled (an accepted ADR, or a fact fixed by the team). **PROPOSED** is a recommendation in a document that nobody has approved yet. **OPEN** is unresolved. "External" means the answer depends on something outside the repository (tenant, license, device, official rules).

Closing task: for DECIDED rows, the task that implements or verifies the decision. For PROPOSED and OPEN rows, the task that approves or settles it.

## 1. DECIDED

| Id | Decision or question | Owner | Closing task | Source | Notes |
|---|---|---|---|---|---|
| D-001 | Record architecture decisions as ADRs | A | A-001 | [ADR-0001](architecture-decisions/0001-record-architecture-decisions.md) | Accepted (design baseline) |
| D-002 | Control plane separated from execution plane, mediation mandatory | A | A-019 | [ADR-0002](architecture-decisions/0002-control-plane-execution-plane-separation.md) | Accepted (design baseline) |
| D-003 | Microsoft credentials live only in Vantar execution adapters | A | A-025 | [ADR-0003](architecture-decisions/0003-graph-credentials-only-in-vantar-backend.md) | Accepted (design baseline) |
| D-004 | Deterministic policy decides, the LLM never authorizes | A | A-016 | [ADR-0004](architecture-decisions/0004-deterministic-policy-llm-non-authoritative.md) | Accepted (design baseline) |
| D-005 | MCP tool definitions are untrusted until approved and pinned | A | A-037 | [ADR-0005](architecture-decisions/0005-tool-definition-integrity.md) | Accepted (design baseline) |
| D-006 | Approvals are bound to the request and revalidated before execution | A | A-042 | [ADR-0006](architecture-decisions/0006-approval-binding-and-revalidation.md) | Accepted (design baseline) |
| D-007 | TypeScript; Amplify Gen 2 for the Workspace; OpenClaw in Docker on EC2 with Bedrock | Team | B-004 | [ADR-0007](architecture-decisions/0007-technology-baseline.md) | Compute, policy technology, OpenClaw version and mechanism stay open (see OPEN) |
| D-008 | Repository license is Apache-2.0 | Team | B-001 | Project owner brief | LICENSE file added in commit dc133b0. Not stated in a document in `docs/` |
| D-009 | Repository is `ousssamarahmani/Vantar` on a personal GitHub account, public, no GitHub organization | Team | B-001 | Project owner brief | Not stated in a document in `docs/` |
| D-010 | Canonical scenarios are UC-01 (MFA support, ALLOW), UC-02 (stolen device, REQUIRE_APPROVAL), UC-03 (poisoning and unauthorized access, BLOCK) | Team | C-025 | [use-cases](../00-overview/use-cases.md) | |
| D-011 | Ownership split: A architecture and security, B AWS and Workspace, C agent runtime | Team | A-056 | [scope-summary](../06-team/scope-summary.md) section 1, [responsibilities](../06-team/responsibilities.md) | |
| D-012 | MVP scope is 67 tasks (A 24, B 23, C 20), 145.5 person-days; the rest is OPTIONAL or DEFERRED | Team | A-054 | [scope-summary](../06-team/scope-summary.md) sections 2 to 4 | Effort is not yet calibrated (see D-047) |
| D-013 | No security requirement was removed in the scope reduction (INV-01 to INV-11, SEC-01 to SEC-16 covered) | A | A-056 | [scope-summary](../06-team/scope-summary.md) section 1 | |

## 2. PROPOSED

| Id | Decision or question | Owner | Closing task | Source | Notes |
|---|---|---|---|---|---|
| D-014 | Backend compute is API Gateway plus Lambda, one gateway Lambda with in-process modules, one Lambda per adapter | B | B-010 | [aws-reference-architecture](../02-aws/aws-reference-architecture.md) section 1, [overview](../00-overview/overview.md) | ADR-0007 lists backend compute as open |
| D-015 | Grants are signed with a KMS HMAC key | A | A-018 | [aws-services-matrix](../02-aws/aws-services-matrix.md), [iam-security-model](../02-aws/iam-security-model.md) | Fallback: HMAC secret in Secrets Manager |
| D-016 | Graph app credential is a certificate rather than a client secret | A | A-023 | [iam-security-model](../02-aws/iam-security-model.md), [entra-graph-integration](../03-microsoft/entra-graph-integration.md) | iam-security-model says "to be decided" |
| D-017 | Two-level agent credential: long-lived opaque agent token held only by `vantar-link`, short-lived ticket-bound session tokens | A | A-003 | [deployment-architecture](../02-aws/deployment-architecture.md), [mcp-integration](../04-agent/mcp-integration.md) sections 2 and 9 | Alternative: SigV4 through a host proxy. Also AWS open point 3 |
| D-018 | OpenClaw Bedrock credential: Bedrock API key as Docker secret (option B), else instance role (option A), host proxy (C) only if both fail | C | C-007 | [openclaw-architecture](../04-agent/openclaw-architecture.md) section 5 | Depends on whether a key can be limited to named models (D-029) |
| D-019 | Vantar calls Microsoft app-only with its own application identity | A | A-009 | [acme-environment-architecture](../03-microsoft/acme-environment-architecture.md) A1 | Listed as an assumption |
| D-020 | Vantar owns ticket data; a Vantar registry lists protected identities and wipe-eligible devices | A | A-015 | [acme-environment-architecture](../03-microsoft/acme-environment-architecture.md) A2, A3 | Related to D-036 |
| D-021 | Split the `intune` adapter into read and wipe handlers | A | A-030 | [acme-environment-architecture](../03-microsoft/acme-environment-architecture.md) U10 | Marked "recommended" |
| D-022 | UC-01 uses account status plus authentication methods, not sign-in logs | Team | A-009 | [use-cases](../00-overview/use-cases.md) G-01 | See D-040 |
| D-023 | If no enrolled device exists, the wipe runs as a labeled dry run | A | A-030 | [use-cases](../00-overview/use-cases.md) G-02, G-06 | See D-038 |
| D-024 | The Workspace `Approver` group serves as the Tier-3 Security Lead | B | B-004 | [use-cases](../00-overview/use-cases.md) G-03 | |
| D-025 | Promote C-018 (canary demonstration) to MVP_REQUIRED, size S | Team | C-018 | [use-cases](../00-overview/use-cases.md) G-04 | "Needs approval" |
| D-026 | OpenClaw exposure: no published ports, no channels, no ClawHub, telemetry off, pinned reviewed image | C | C-004 | [openclaw-architecture](../04-agent/openclaw-architecture.md) section 6 | |
| D-027 | Package manager is npm workspaces, lockfile committed, `npm ci` in CI | B | B-001 | [coding-standards](../05-engineering/coding-standards.md) | "Verify" that Amplify Gen 2 defaults to npm |
| D-028 | CODEOWNERS mapping per path, A required reviewer on B and C security paths | A | B-001 | [responsibilities](../06-team/responsibilities.md) section 4 | |
| D-029 | Bedrock API key limited to named models | C | C-001 | [openclaw-architecture](../04-agent/openclaw-architecture.md) section 2 | Listed under "not verified". Condition for D-018 |
| D-030 | Short CloudWatch retention, no debug logging in `main` | B | B-015 | [cost-estimates](../02-aws/cost-estimates.md) | |
| D-031 | Dates in the timeline are internal targets, not commitments, until the 2026-12-18 decision point | Team | A-054 | [hackathon-timeline](../07-submission/hackathon-timeline.md) sections 4 and 5 | See D-047 |
| D-032 | Add `ticket.get` and `approval.status` to the tool registry and policies | A | C-014 | [mcp-integration](../04-agent/mcp-integration.md) section 9 | |
| D-055 | Policy engine technology: declarative YAML rules with a custom TypeScript evaluator (OPA and Cedar rejected) | A | A-007 | [ADR-0008](architecture-decisions/0008-policy-evaluation-technology.md), [policies/README](../../policies/README.md) | ACCEPTED (owner) 2026-12-14. Accept the ADR to move it to DECIDED |
| D-035 | Bedrock model (cost and tool-use quality) | C | C-002 | [bedrock-model-and-knowledge-base](../04-agent/bedrock-model-and-knowledge-base.md) sections 2 and 4, [openclaw-architecture](../04-agent/openclaw-architecture.md) section 5 | Claude Haiku 5.5 through the EU geo cross-region inference profile `eu.anthropic.claude-haiku-5-5` from eu-central-1 (six EU destination regions). `maxTokens` 1024. About 3 to 4 USD for the project at unverified prices. Haiku 5.5 is still refused for the account pending AWS. Awaiting Team A review, price check and the test prompt |
| D-037 | Knowledge Base source and its adapter credential | C | C-002 | [bedrock-model-and-knowledge-base](../04-agent/bedrock-model-and-knowledge-base.md) section 3, [acme-environment-architecture](../03-microsoft/acme-environment-architecture.md) U5 | Static Markdown articles in `services/execution-adapters/knowledge-base/articles/`, packaged with the B-035 adapter. No credential, no Microsoft permission. Bedrock Knowledge Bases, SharePoint and S3 rejected. Awaiting Team A review |

## 3. OPEN

| Id | Decision or question | Owner | Closing task | Source | Notes |
|---|---|---|---|---|---|
| D-033 | AWS region, and Bedrock model access in that region | B | B-003 | [aws-reference-architecture](../02-aws/aws-reference-architecture.md) section 7 | OpenClaw defaults to `us-east-1` |
| D-034 | Does the Amplify Free Tier ("Basic" plan) cover the Gen 2 backend (Cognito, AppSync, DynamoDB, Lambda)? | B | B-003 | [cost-estimates](../02-aws/cost-estimates.md) section 2, [hackathon-strategy](../00-overview/hackathon-strategy.md) Q2 | External: hackathon rules and Amplify console. Needed before deployment step 1 |
| D-036 | Ticket source and requester mapping | A | A-015 | [acme-environment-architecture](../03-microsoft/acme-environment-architecture.md) U6 | A2 proposes Vantar-owned tickets (D-020) |
| D-038 | Wipe live or labeled dry run | A | A-031 | [hackathon-strategy](../00-overview/hackathon-strategy.md) Q6, [use-cases](../00-overview/use-cases.md) G-06 | A-031 is OPTIONAL. Becomes MVP_REQUIRED if A-009 confirms license and device. External |
| D-039 | Wipe parameters (`keepEnrollmentData`, `keepUserData`) for the demo device | A | A-030 | [acme-environment-architecture](../03-microsoft/acme-environment-architecture.md) U8 | Fixed by policy, never by the model |
| D-040 | Are sign-in logs required for UC-01? | Team | A-009 | [use-cases](../00-overview/use-cases.md) G-01 | Needs a new task and permission review if yes |
| D-041 | Does `managedDevices` lookup and `$filter` on `userPrincipalName` or `userId` work in this tenant? | A | B-034 | [acme-environment-architecture](../03-microsoft/acme-environment-architecture.md) U7 | Device lookup method |
| D-042 | Intune license active in the ACME tenant | A | A-009 | [acme-environment-architecture](../03-microsoft/acme-environment-architecture.md) U1 | External |
| D-043 | Test device `ACME-LT-884` enrolled in Intune, with OS and `managedDeviceId` | A | A-009 | [acme-environment-architecture](../03-microsoft/acme-environment-architecture.md) U2, [use-cases](../00-overview/use-cases.md) G-02 | External. No task performs the enrollment |
| D-044 | Tenant ID and Entra object IDs of Alex Wilber and Megan Bowen | A | A-009 | [acme-environment-architecture](../03-microsoft/acme-environment-architecture.md) U3 | External |
| D-045 | Which admin account can grant tenant-wide admin consent | A | A-023 | [acme-environment-architecture](../03-microsoft/acme-environment-architecture.md) U4 | External |
| D-046 | Do Intune scope tags or RBAC limit app-only calls? | A | A-009 | [acme-environment-architecture](../03-microsoft/acme-environment-architecture.md) U9 | Vantar scopes either way |
| D-047 | Team capacity and calibration of S/M/L weights (0.5/1.5/3.5 days); descope decision on 2026-12-18 | Team | A-054 | [hackathon-timeline](../07-submission/hackathon-timeline.md) section 4, [scope-summary](../06-team/scope-summary.md) | MVP effort is about twice weekday capacity at current estimates |
| D-048 | Team availability and holidays, 2026-12-14 to 2027-01-13 | Team | A-054 | [hackathon-timeline](../07-submission/hackathon-timeline.md) section 9 | |
| D-049 | Do app-only authentication-method results mask phone numbers? | A | A-025 | [acme-environment-architecture](../03-microsoft/acme-environment-architecture.md) U13, [permissions-matrix](../03-microsoft/permissions-matrix.md) | Adapter removes them either way |
| D-050 | Is Conditional Access for workload identities licensed? | A | A-023 | [acme-environment-architecture](../03-microsoft/acme-environment-architecture.md) U12 | Optional hardening. External |
| D-051 | Quarantine scope on tool-integrity failure: tool or session | A | A-037 | [acme-environment-architecture](../03-microsoft/acme-environment-architecture.md) U11, [use-cases](../00-overview/use-cases.md) G-05, [mcp-integration](../04-agent/mcp-integration.md) section 9 | Also hackathon-strategy Q5 |
| D-052 | Hash canonicalization (JSON canonical form) and pinned-artifact location | A | A-037 | [api-contracts](../05-engineering/api-contracts.md) section 8, [mcp-integration](../04-agent/mcp-integration.md) section 9 | Also affects A-018 and B-013 |
| D-053 | Final reason and error code names in contracts | A | A-003 | [api-contracts](../05-engineering/api-contracts.md) section 8 | |
| D-054 | Approve agent control routes (`/agent/*`) | A | A-003 | [api-contracts](../05-engineering/api-contracts.md) section 8, [mcp-integration](../04-agent/mcp-integration.md) section 9 | Goes with D-017 |
| D-056 | OpenClaw version to pin | C | C-001 | [openclaw-architecture](../04-agent/openclaw-architecture.md) sections 2 and 7 | Record in an ADR once chosen |
| D-057 | OpenClaw MCP client fields (remote URL, static headers), `isError` handling, deny names that remove built-in tools, sandbox without Docker socket, per-run MCP changes | C | C-001 | [openclaw-architecture](../04-agent/openclaw-architecture.md) section 2, [mcp-integration](../04-agent/mcp-integration.md) section 9 | |
| D-058 | Task-resume mechanism (heartbeat, scheduled check or ticket event) | C | C-006 | [aws-reference-architecture](../02-aws/aws-reference-architecture.md) section 6, [mcp-integration](../04-agent/mcp-integration.md) | ADR-0007 lists OpenClaw integration mechanism as open. C-006 proposes a timer resume (`LINK_RESUME_SECONDS`) with the same session and OpenClaw session key, verified with OpenClaw 2026.12.15 ([agent-host](../../apps/agent-host/README.md)) |
| D-059 | IaC tool for the EC2 stack (CDK is the default) | C | C-004 | [aws-reference-architecture](../02-aws/aws-reference-architecture.md) section 7 | |
| D-060 | Audit retention, S3 export and Object Lock (mode and period) | Team (A and B) | B-013 | [api-contracts](../05-engineering/api-contracts.md) section 8, [execution-lifecycle](execution-lifecycle.md) | Optional, post-MVP unless time allows |
| D-061 | Hackathon rules R1 to R8 verified against the official text, and official dates | B | B-029 | [hackathon-strategy](../00-overview/hackathon-strategy.md) Q1, [hackathon-timeline](../07-submission/hackathon-timeline.md) section 9 | External |
| D-062 | Category tag list and format; which tag to choose | B | B-029 | [hackathon-strategy](../00-overview/hackathon-strategy.md) R7, Q4 | External |
| D-063 | Disclosure needed for AI-assisted development and OpenClaw usage | B | B-029 | [hackathon-strategy](../00-overview/hackathon-strategy.md) Q3 | External |
| D-064 | Accepted format of Amplify Skill evidence | B | B-005 | [hackathon-strategy](../00-overview/hackathon-strategy.md) section 4.1, [integration-plan](../06-team/integration-plan.md) R16 | External. Evidence goes under `docs/07-submission/evidence/` |
| D-065 | Must the agent host stay running during judging? What may change after the deadline? | B | B-029 | [hackathon-timeline](../07-submission/hackathon-timeline.md) section 9 | External |
| D-066 | GitHub settings: branch protection, CODEOWNERS activation, repository topics and description | B | B-001 | [team-b-tasks](../06-team/team-b-tasks.md) B-001 | Branch protection and CODEOWNERS are in B-001. No document specifies topics or description |
| D-067 | Credential rotation: Graph certificate validity and rotation runbook, KMS grant key rotation policy, and confirmation of Secrets Manager as the secret store | A | A-023 | [entra-graph-integration](../03-microsoft/entra-graph-integration.md) section 6, [iam-security-model](../02-aws/iam-security-model.md) section 3, [ADR-0003](architecture-decisions/0003-graph-credentials-only-in-vantar-backend.md) | Found in review of A-001 |
| D-068 | Vulnerability reporting channel in SECURITY.md (GitHub private reporting or a named address) | Team | B-001 | [SECURITY.md](../../SECURITY.md) | Found in review of A-001. Depends on D-066 |
| D-069 | Lifetimes for session tokens, grants and approvals (values set in configuration) | A | A-013 | [coding-standards](../05-engineering/coding-standards.md) section 7, [api-contracts](../05-engineering/api-contracts.md) section 5 | Found in review of A-001. Approval TTL is also used by A-042 |
| D-070 | Verified registries are seeded from verified A-009 output, and loaders reject `FAKE-` values outside tests | A | A-009, A-015 | [test-environment-requirements](../03-microsoft/test-environment-requirements.md) | PROPOSED. No task seeds registries today |
| D-071 | Add `tenantId` to the contracts | A | A-004, A-025, B-034, B-013 | [test-environment-requirements](../03-microsoft/test-environment-requirements.md) | ACCEPTED. Team A: ACCEPTED (owner). Team B: CONDITIONAL SIGN-OFF, conditions met by the rules below. Team B: CONDITIONAL SIGN-OFF (conditions below, answered by Team A). Team C: SIGNED OFF 2026-12-20 (no Team C component supplies or forwards `tenantId`; `vantar-link` binds sessions to agent and ticket only, and MCP tool schemas reject `tenantId` as an extra argument, tested in C-014 and C-029. Notes: a tenant mismatch reaches the agent only as a coarse reason code, with the exact reason kept in audit; C-030 adds a `tenantId`-argument test and a foreign-tenant BLOCK test with no adapter call). Trust sources: requester `tenantId` comes from the ticket record (B-007 `Ticket` model, filled by the ticket source) and must equal `VANTAR_TENANT_ID`; `agent.tenantId` comes from the agent registration; `target.tenantId` comes from verified registries (A-009). Never from agent or tool arguments (rejected as extra fields). Any mismatch between them gives BLOCK (A-016). A-025 checks the Graph token `tid` claim against `VANTAR_TENANT_ID` before any adapter gets a token. B-034 tests cover a foreign-tenant response. Adding `tenantId` to the audit context changes the canonical JSON, so A-004 must regenerate the hash vectors before B-013 is built. The contract change is made in A-004 |
| D-072 | Approver identity is an Entra user, not a free-text name | A | A-009 | [tenant-setup-guide](../03-microsoft/tenant-setup-guide.md) | PROPOSED |
| D-073 | Add required `keyId` to `GrantClaims` for key rotation. It is signed with the other claims and the adapter looks up the verification key by it | A | A-004, A-018, B-007 | [api-contracts](../05-engineering/api-contracts.md) | ACCEPTED (owner). Before the `contracts-v0.1` tag, so version stays `0.1.0-draft`. `verifyGrant` rejects a mismatch with `KEY_ID_MISMATCH` |
| D-074 | Add optional `effectiveAuthority` (new definition `EffectiveAuthority`) to `AuthorityEvaluationPayload` | A | A-004, A-035 | [api-contracts](../05-engineering/api-contracts.md) | ACCEPTED (owner). Optional, so existing audit events and hash vectors do not change |
