# Repository structure

Status: 2026-12-24. Describes what is on `main` now. Planned folders are marked.

## Top level

| Path | Contents |
|---|---|
| `amplify/` | Amplify Gen 2 backend: `backend.ts`, `auth/` (Cognito), `functions/gateway/` (Runtime Gateway stub). Kept at the root because Amplify Gen 2 reads it from there. |
| `amplify.yml` | Amplify Hosting build: installs dependencies, deploys the backend, and serves `apps/workspace`. |
| `apps/workspace/` | Workspace front end. Minimal static page for now (B-016 adds the shell). |
| `packages/` | Shared packages. `agent-identity/` and `contracts/` have code or fixtures. `audit-events/` and `tool-registry/` are planned. |
| `services/` | Service code. `authority-engine/` is built. `runtime-gateway/`, `policy-engine/`, `approval-service/`, `mcp-server/` and `execution-adapters/` are planned. |
| `policies/` | Policy files and their schema (`policies/schema/`). |
| `scripts/checks/` | Forbidden-path check and its tests. |
| `tests/` | Integration, security and end-to-end tests. Planned. |
| `infrastructure/` | Planned for AWS definitions that are not part of the Amplify backend. |
| `agent/sd-support/` | Instruction files for the agent, `AGENTS.md` and `SKILL.md`. Guidance only, not a security boundary. |
| `docs/` | Design and team documents. See the [README](../../README.md) for the index. |
| `.github/` | CI workflow, CODEOWNERS and the pull request template. |
| `.kiro/` | Steering files for Kiro. |

## Rules

- Code that touches Microsoft Graph lives only in `services/execution-adapters/`.
- Services and packages do not import from `agent/`.
- Configuration is read through one config module, not scattered `process.env` reads.

Layout rules and the reasoning behind them: [coding standards](coding-standards.md) section 3.
