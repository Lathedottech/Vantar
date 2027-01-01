# AGENTS

Guidance for coding agents working in this repository, including **Grok Build**, Kiro, and others. Full rules: [CONTRIBUTING](CONTRIBUTING.md), [coding standards](docs/05-engineering/coding-standards.md), [PR and review rules](docs/06-team/pr-review-guidelines.md).

## Before you change anything

1. Read the task in the team file (`docs/06-team/team-a-tasks.md`, `team-b-tasks.md` or `team-c-tasks.md`). Work only on that task.
2. Create a branch from `main` for that one task: `feat/`, `fix/`, `docs/`, `chore/` or `sec/`, followed by the task id, for example `feat/B-010-gateway-hosting`.
3. Never push to `main`. Every change goes through a pull request.

## Rules that are never skipped

- Do not create AWS resources, change IAM, or touch the tenant without the owner's go-ahead. Tasks marked `needs-approval` wait for it.
- Do not put secrets, tokens, tenant ids, personal data or credentials in code, tests, logs, commits or chat. Test values use the `FAKE-` prefix.
- Only code under `services/execution-adapters/` may reference Microsoft Graph hosts, SDKs or credentials. The forbidden-path check enforces this.
- Services and packages must not read `process.env` outside a config module, or import files from `agent/`.
- Fail closed: on an error or missing data, return `BLOCK` or refuse. Never default to allow.
- Security-critical changes (authorization, identity, grants, adapters, approvals, IAM, egress, MCP enforcement) need Team A's approval before merge.

## Commands

| Purpose | Command |
|---|---|
| Forbidden-path check | `node scripts/checks/forbidden-paths.mjs` |
| Unit tests | `npm test` |
| Type check | `npm run typecheck` |
| Install (CI uses this too) | `npm install --ignore-scripts` |

`npm ci` is not used yet, because `package-lock.json` is out of sync with the Amplify dependencies (see PR #5).

## Commits and the task board

- Conventional Commits, with a `Refs: <task-id>` footer.
- Update the task's status in the team file and in `docs/06-team/task-board.md`, in the same branch.
