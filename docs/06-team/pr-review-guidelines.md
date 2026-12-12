# PR and Review Guidelines

Status: draft v0.2. Lightweight rules for a three-person hackathon team. Review effort is proportional to risk. No change requires review by all three members. Related: [coding-standards](../05-engineering/coding-standards.md), [testing-strategy](../05-engineering/testing-strategy.md), [integration-dependencies](integration-dependencies.md).

## 1. Change classes

| Class | Examples | Who reviews | Required before merge |
|---|---|---|---|
| Normal | Documentation, UI styling, non-sensitive frontend components, agent prompts and non-security configuration, notes, scenario seed content | None by default. One quick review by the affected owner only if it changes a shared interface or another team's work. | Task reference, self-check, relevant tests and required CI checks pass |
| Security-critical | Runtime Gateway authorization, Policy Engine, Authority Context, grants, Microsoft credential handling, Execution Adapters, approval validation, agent isolation and network boundaries (egress allowlist, container and EC2 config), tool exposure and credential configuration of the agent, MCP enforcement and bypass protection, IAM, KMS and secrets, audit write rules | Team A | A's approval, relevant security tests pass, no direct bypass path introduced |
| Shared contract | API schemas, Authority Context, MCP request and result schemas, audit events, approval events, adapter contract | Team A owns the change. Only the consumers whose integration is affected review. | A's approval, `contract-change` issue, fixtures validate, version tag for released contracts |

A change that fits two classes follows the stricter one. When in doubt, ask A in the pull request.

Class depends on what the code does, not on who writes it. B and C implement parts of the security-critical path (audit and approval persistence, adapters, the adapter framework, the MCP surface, egress and tool exposure, CI checks). Those pull requests are security-critical: the implementer owns the code and the tests, and A reviews against the criteria in [team-a-tasks](team-a-tasks.md) section 5.

## 2. Path guide

| Paths | Class |
|---|---|
| `docs/`, `README.md`, `apps/workspace/` (styling, non-sensitive components), `agent/sd-support/` (wording), `agent/sd-support/examples/` | Normal |
| `services/runtime-gateway/`, `services/authority-engine/`, `services/policy-engine/`, `services/approval-service/`, `services/mcp-server/`, `services/execution-adapters/`, `packages/agent-identity/`, `packages/tool-registry/`, `packages/audit-events/`, `policies/`, `tests/security/` | Security-critical (A reviews, even when B or C wrote it) |
| `infrastructure/agent-ec2/`, the egress allowlist, OpenClaw tool policy and credential configuration | Security-critical |
| IAM, KMS, Secrets Manager and audit table definitions in `infrastructure/amplify/` and `infrastructure/aws/` | Security-critical |
| `packages/contracts/` and event schemas | Shared contract |
| Workspace code that handles authorization, token display or approval actions | Security-critical, review by A |

## 3. Rules by class

### Normal
- One owner. The pull request names the task id (for example `A-016`).
- Self-check the diff, run the relevant tests, confirm CI is green, then merge. Self-merge is allowed.
- Ask for one lightweight review (one reviewer, one pass) only when the change affects a shared interface or someone else's work. State the reason in the pull request.

### Security-critical
- A reviews and records the security impact in the pull request.
- For changes authored by A in this class, the independent control is the security test suite. A states which tests cover the change and walks through the fail-closed paths. Another member looks only when the change touches their component (for example the agent host or the Workspace), and then only at that interface.
- Required: relevant tests from `tests/security` pass, and the pull request states how the change keeps `BLOCK` the result on every error path.
- Never merge a change that creates a route from the agent to Microsoft APIs or adapters, or an adapter that makes an authorization decision.
- Review within one working day. If A is unavailable and the change blocks others, ask for a short call instead of waiting.

### Shared contract
- Open a `contract-change` issue with reason and affected consumers. A decides.
- Affected consumers review only what they consume. Unaffected teams are not asked.
- One pull request updates the schema, generated types, fixtures and the contract document together.
- Released contracts are tagged `contracts-vMAJOR.MINOR`. Breaking changes need the affected consumers' acknowledgement before merge.

## 4. Pull request content

Keep it short.
- Task id and one-line purpose.
- How it was tested.
- Class (normal, security-critical, shared contract) and who needs to look.
- For security-critical and contract changes: the security impact (none, or what) and the effect on other teams.
- Screenshot for visible UI changes.
- Checklist: no secrets, logs reviewed, docs updated.

Size guide: small, one task. If it grows over a few hundred changed lines, split it.

## 5. Merge rules

- `main` is protected. Required CI checks must pass for every class (lint, type check, unit, contracts, integration, security, build, as the testing strategy defines them).
- Squash merge. Commit message follows Conventional Commits with `Refs: A-xxx`, `B-xxx` or `C-xxx`.
- Cloud or tenant changes tagged `needs-approval` wait for the user's approval.
- Live wipe mode and enabling any demo-only switch in the judged configuration are security-critical and need A.

## 6. Using AI assistants

Allowed. The author remains accountable and reviews the output. The review class does not change because an assistant wrote the code.

## 7. What is deliberately not required

- Review of every pull request by every member.
- Separate approval meetings or change boards.
- Review of generated files, lockfile-only updates, or formatting-only changes beyond CI.
- Reviews of documentation by anyone other than the owner, unless it states a decision others depend on.
