# PR and Review Guidelines

Status: v0.3, 2026-12-15. Applies to every change merged into `main`, including documentation. Review effort follows risk. No change needs review by all three teams. Related: [coding-standards](../05-engineering/coding-standards.md), [testing-strategy](../05-engineering/testing-strategy.md), [integration-dependencies](integration-dependencies.md), [CONTRIBUTING](../../CONTRIBUTING.md).

## 1. Pull request requirement

Every task is delivered through a pull request. This includes documentation tasks.

1. **Branch.** Create a dedicated branch from `main` for one task: `feat/<task-id>-<slug>`, `fix/…`, `docs/…`, `chore/…` or `sec/…`. Example: `feat/A-013-agent-identity`.
2. **Link the task.** The PR title or description names the task id, for example `A-013`. Commits carry a `Refs: A-013` footer.
3. **CI.** The required checks pass: forbidden paths, secret scan, and lint, types, unit and dependency audit (`.github/workflows/ci.yml`).
4. **Self-review.** The author reads the full diff, runs the relevant local checks, and completes the PR template checklist.
5. **Review by class.** Section 2 decides whether another person must approve.
6. **Merge.** Only through the PR, after the checks and any required review. Squash merge. Delete the branch afterward.

No one pushes directly to `main`, including administrators. If the branch rules cannot technically block a push yet (see section 6), this rule applies anyway.

## 2. Change classes

| Class | Examples | Required before merge |
|---|---|---|
| **Normal** | Documentation, README, UI changes, isolated non-security features, ordinary bug fixes | Self-review and passing CI. No mandatory reviewer. Ask for a cross-team review only when section 3 applies. |
| **Security-critical** | Authorization and Policy Engine. Identity and delegation. Tenant isolation. Gateway and execution enforcement (grants, adapters, fail-closed paths). Approval and revalidation logic. IAM, KMS, secrets and security boundaries (agent isolation, egress, tool exposure). MCP enforcement and bypass protection. Audit write rules. Security vulnerability fixes. | **Team A approval**, relevant security tests pass, and no bypass path is introduced. |
| **Shared contract** | API schemas and contracts in `packages/contracts/`, Authority Context, MCP request and result schemas, audit and approval event schemas, adapter contract, policy file format | **Team A approval**, a linked `contract-change` issue, and fixtures that validate. Affected consumers review only the part they consume. |

The class depends on what the change does, not on who writes it. B and C may implement security-critical code, and Team A reviews it. A change that fits two classes follows the stricter one. When in doubt, mark it security-critical and ask Team A in the PR.

### Path guide

| Paths | Default class |
|---|---|
| `docs/`, `README.md`, `apps/workspace/` (components without authorization or token handling), `agent/sd-support/` wording, scenario examples | Normal |
| `services/` (all), `packages/agent-identity/`, `packages/tool-registry/`, `packages/audit-events/`, `policies/`, `tests/security/` | Security-critical |
| `infrastructure/agent-ec2/`, the egress allowlist, OpenClaw tool policy and credential configuration | Security-critical |
| IAM, KMS, Secrets Manager and audit table definitions in `infrastructure/amplify/` and `infrastructure/aws/` | Security-critical |
| `.github/workflows/`, `.github/CODEOWNERS`, `scripts/checks/` | Security-critical (they enforce these rules) |
| `packages/contracts/`, `policies/schema/` | Shared contract |
| Workspace code that handles authorization, tokens or approval actions | Security-critical |

## 3. Cross-team review

Request a review from another team only when:
- a shared interface changes,
- another team's integration is affected, or
- the task's acceptance criteria require cross-team validation (for example contract sign-off in A-003 and A-004).

Name the reviewer and the reason in the PR. The reviewer looks at the affected interface only. Unaffected teams are not asked.

## 4. Team A's own security-critical changes

Team A is one person, and GitHub does not count an author's approval of their own PR. For security-critical PRs authored by Team A:
- the security test suite is the independent control, and the PR lists which tests cover the change,
- the PR describes the fail-closed paths,
- another member reviews only the interface they consume, when section 3 applies,
- if branch rules require code-owner approval, Team A may merge under the administrator exception in section 6, and the PR records that.

## 5. Pull request content

Use the template in `.github/pull_request_template.md`. Keep it short:
- task id and one-line purpose,
- how it was tested,
- change class and who needs to approve,
- security impact (none, or what changed) for security-critical and contract changes,
- screenshot for visible UI changes,
- checklist: self-review done, no secrets, logs reviewed, docs updated.

Size: one task. If a PR grows beyond a few hundred changed lines, split it.

## 6. Branch protection status and recommendation

Checked through the GitHub API on 2026-12-15. Nothing was changed.

| Question | Current state |
|---|---|
| Are direct pushes to `main` blocked? | **No.** Classic branch protection is off (`protected: false`). A ruleset named `protect main` is active, but its branch list is empty, so it applies to no branch. |
| Are pull requests required? | **No.** The ruleset has no pull request rule. |
| Are CI checks required? | **No.** CI runs on pushes and PRs (the three checks passed on `main`), but nothing requires them before merge. |
| Are approvals required? | **No.** No approval count and no code-owner rule are configured. |
| Can Team A be required as code owner on security-critical paths? | **Yes**, with the limits listed below. `.github/CODEOWNERS` already names `@ousssamarahmani` on those paths. A ruleset can require code-owner review. |

The ruleset contains only "block deletion" and "block force push". Even those apply to no branch until `main` is added to its target.

Recommended configuration (needs the repository owner's approval before anyone applies it):
1. Edit the `protect main` ruleset and target the default branch.
2. Keep "block deletion" and "block force push".
3. Add "require a pull request before merging", with 0 general approvals, "require review from code owners" on, and "dismiss stale approvals when new commits are pushed" on.
4. Add "require status checks to pass": `Forbidden paths (SEC-11, SEC-13 static)`, `Secret scan (gitleaks)`, and `Lint, types, unit, dependency audit`.
5. Allow only squash merge, and turn on automatic branch deletion after merge.
6. Bypass list: the repository administrator only, "for pull requests only", for the case in section 4.

Limitations of GitHub for this repository:
- **No GitHub teams.** It is a personal-account repository, so CODEOWNERS can name only usernames, not `@org/team-a`. Each team must be listed by its member's username.
- **Author approval does not count.** If the only code owner of a path is the PR author, code-owner review cannot be met without a bypass. This affects Team A on its own security-critical PRs (section 4).
- **Code-owner review applies to every owned path.** With "require review from code owners" on, any path listed in CODEOWNERS requires its owner's approval. Today CODEOWNERS also lists Team B and the Team C placeholder on normal paths, such as `apps/workspace/` and `docs/02-aws/`. That would force reviews on normal changes. To match this policy, CODEOWNERS should list owners only on security-critical and shared-contract paths. General ownership stays documented in [responsibilities](responsibilities.md). This edit is a security-critical change to `.github/` and is not made here.
- **Placeholder owner.** `@OWNER_C` is not a real account. GitHub reports it as an error, and Team C's paths have no effective owner until it is replaced.
- **CI on PRs.** Required status checks only work once the check names exist on the PR. The current workflow already reports the three names.

## 7. Using AI assistants

Allowed. The author remains accountable and reviews the output. The change class does not change because an assistant wrote it. An assistant works on a branch and opens a PR like anyone else. It does not merge security-critical or contract PRs.

## 8. Deliberately not required

- Review of every PR by all three teams.
- Approval meetings or change boards.
- Review of generated files, lockfile-only updates or formatting-only changes beyond CI.
- Cross-team review of documentation unless it changes a decision another team depends on.

## 9. Changes merged before this policy

Three commits were pushed directly to `main` on 2026-12-14 and 2026-12-15 without a PR: `4817ece` (decision log, requirements, contract schemas), `8e3cd7d` (A-001 and A-002 review) and `5dd570f` (policy format, ADR-0008, policy files). They include shared-contract and security-critical content. They remain reviewable through the A-003, A-004 and A-007 review PRs before those tasks are marked done.
