# Contributing to Vantar

Vantar is built by a three-person team. This file is the short version. Details are linked, not repeated.

## Where things are

| Need | Read |
|---|---|
| What each person owns, who decides what | `docs/06-team/responsibilities.md` |
| Tasks, acceptance criteria | `docs/06-team/team-a-tasks.md`, `team-b-tasks.md`, `team-c-tasks.md` (index: `task-board.md`) |
| Cross-team dependencies | `docs/06-team/integration-dependencies.md` |
| Review rules by risk | `docs/06-team/pr-review-guidelines.md` |
| Milestones, risks, daily checklist | `docs/06-team/integration-plan.md` |
| Code, naming, logging, config, secrets, dependencies, Git rules | `docs/05-engineering/coding-standards.md` |
| Tests and CI | `docs/05-engineering/testing-strategy.md` |
| Contracts and API changes | `docs/05-engineering/api-contracts.md` |
| Security rules | `SECURITY.md` |

## Workflow

1. Pick one of your tasks from your team file (A-nnn, B-nnn or C-nnn). One task per branch.
2. Branch from `main`: `feat/<task-id>-<slug>` (or `fix/`, `docs/`, `chore/`, `sec/`). Keep it short-lived.
3. Commit with Conventional Commits and a `Refs: A-nnn` (your task id) footer, for example `feat(policy): add vip-protection rule`.
4. Write or update tests first for anything in the authority path (gateway, authority, policy, approval, grants, adapters).
5. Run the checks locally (lint, type check, tests, secret scan, `node scripts/checks/forbidden-paths.mjs`) and review your own full diff.
6. Open a pull request using the template and name the task id. Every change goes through a PR, including documentation. Nobody pushes directly to `main`.
7. Review depends on risk. Normal changes: self-review and passing CI, then merge. Security-critical and shared-contract changes: Team A approval before merge. Ask another team only when a shared interface or their integration is affected. See `docs/06-team/pr-review-guidelines.md`. No change needs all three teams.
8. Squash merge through the PR when the required checks pass and any required approval is given. Delete the branch. Update the task status in your team file and the board.

## Rules that are never skipped

- **Contracts belong to A.** Do not change `packages/contracts` or gateway behavior without a `contract-change` issue approved by A.
- **No Microsoft path from the agent.** Graph hosts, Graph SDKs and Microsoft credentials appear only under `services/execution-adapters/`. CI enforces it.
- **No secrets** in code, tests, issues, pull requests, logs or chat. Use `FAKE-` values in tests.
- **Cloud and tenant changes need approval.** Tasks labeled `needs-approval` wait for the user's go-ahead before creating resources or touching the tenant.
- **Wipe safety.** Live wipe only on registry test devices, only with explicit team sign-off.
- **Fail closed.** If a change could turn a `BLOCK` into an allow on an error path, it needs a test that proves it does not.
- **The UI never decides.** Authorization and approval rules are enforced by the backend.

## Using AI assistants

Allowed. This repository has used [Kiro](https://kiro.dev) ([Claude](https://github.com/claude)) and [Grok Build](https://github.com/cursoragent). You remain accountable for the result. Do not paste secrets, tenant data or personal data into prompts. Review generated code as strictly as any other. Disclose significant generated parts in the pull request. Coding agents are listed under [Contributors](README.md#contributors) and on GitHub as `claude` and `cursoragent` from commit `Co-authored-by` trailers.

## Reviewing

Check in order: contract and acceptance criteria, fail-closed behavior, tests that would fail without the change, secrets and logs, least privilege, clarity. Review within one working day when a review is required.

## Documentation

One fact has one home. Link instead of copying. Decisions with lasting effect become ADRs in `docs/01-architecture/architecture-decisions/`. Open questions go to the decision log.

## License

The repository is licensed under the [Apache License 2.0](LICENSE). Contributions are submitted under the same license (section 5 of the license). Check that any third-party code you add is compatible with it, and keep its notices.
