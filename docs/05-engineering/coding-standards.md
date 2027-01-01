# Coding Standards

Status: draft v0.1. Recommendations only. No dependency is installed and no configuration file has been created. Setup tasks: B-001/B-001 (repository baseline), A-003 (contracts). Related: [testing-strategy](testing-strategy.md), [api-contracts](api-contracts.md), [CONTRIBUTING](../../CONTRIBUTING.md), [SECURITY](../../SECURITY.md).

Tool names below are candidates. Verify current versions and fit before adopting them.

## 1. TypeScript

- Language: TypeScript on the current Node.js LTS, pinned in `package.json` `engines` and a `.nvmrc`. ES modules. One shared base `tsconfig` at the repository root.
- Compiler flags: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `forceConsistentCasingInFileNames`, `verbatimModuleSyntax`.
- No `any`. Use `unknown` at trust boundaries and validate it with the JSON Schema from `packages/contracts` before use. No unchecked type assertions on external data.
- Model states as discriminated unions (`decision`, `state`, `status`). Every `switch` over a union is exhaustive, with a `never` default that fails closed.
- Prefer `readonly` data and pure functions in the authority path. No mutable module state.
- No default exports. One concept per file. Barrel files only at package roots.
- Time and randomness are injected (`Clock`, `IdGenerator`) so the decision path is deterministic and testable.
- Async: always `await` or return promises. Every outbound call has a timeout. No floating promises (lint rule).
- Comments explain why, not what. Public functions of shared packages have a short doc comment.

## 2. React (workspace)

- Function components and hooks, TypeScript props, one component per file, feature folders under `apps/workspace/src/features/<feature>`.
- Data comes from the Amplify generated client and its generated types. The UI never recomputes or alters a decision. It displays what the backend returned.
- Agent output, ticket text, KB text and tool results are untrusted. Render them as plain text. No `dangerouslySetInnerHTML`. If Markdown is rendered, sanitize it.
- Authorization is enforced by the API. Hiding a button is a usability choice, not a control.
- Real-time views use subscriptions with a polling fallback. Show loading, empty, error and stale states for every list.
- Accessibility: semantic elements, labeled controls, keyboard operable approve and reject actions, sufficient contrast.
- No secrets, tokens or tenant data in the bundle, local storage or the console. Tokens live in the auth library's storage only.
- Test UI behavior with component tests. Keep the number of end-to-end UI tests small (see testing strategy).

## 3. Backend modularity

Dependency direction (enforced by lint rules or a dependency checker, and by CODEOWNERS):

```mermaid
flowchart LR
    C[packages/contracts] --> P[packages: agent-identity, tool-registry, audit-events]
    P --> E[services: authority-engine, policy-engine]
    E --> G[services: runtime-gateway, mcp-server, approval-service]
    P --> X[services/execution-adapters]
    C --> X
    G --> A[apps/workspace uses contracts and Amplify client only]
```

Rules:
1. A handler is thin: parse, validate, call domain code, map the result. No policy logic in a handler.
2. `authority-engine` and `policy-engine` are pure libraries. They make no network, file or clock calls.
3. Execution adapters import only `packages/contracts` and the adapter framework. They contain no policy logic and never import the engines.
4. Only code under `services/execution-adapters/*` may reference Graph hosts, Graph SDKs or Microsoft credentials. A CI check enforces it (B-001).
5. Services call each other through contracts, never through another service's internals.
6. External systems (DynamoDB, KMS, Secrets Manager, Graph) sit behind small interfaces (ports) so tests can replace them. Implementations live at the edge.
7. Nothing under `agent/` (instruction files) is imported by services. This keeps INV-08 true.
8. Fail closed. Any unexpected state in the authority path produces `BLOCK`, never a default allow.

## 4. Naming

| Item | Convention | Example |
|---|---|---|
| Files and directories | kebab-case | `tool-integrity.ts`, `execution-adapters/` |
| Types, interfaces, classes, React components | PascalCase | `AuthorityContext`, `ApprovalQueue` |
| Functions, variables, JSON fields | camelCase | `evaluatePolicy`, `requestId` |
| Constants | UPPER_SNAKE_CASE | `MAX_APPROVAL_TTL_SECONDS` |
| Environment variables | `VANTAR_` prefix, UPPER_SNAKE_CASE | `VANTAR_EXECUTION_MODE` |
| Operation ids | lowercase, dot separated | `intune.device.wipe` |
| MCP tool names | lowercase, underscore separated (provider-safe) | `intune_device_wipe` |
| Policy ids and rule ids | `POL-` and `R-` prefixes with kebab-case names | `POL-vip-protection`, `R-block-any-read` |
| Decision, state and code values | UPPER_SNAKE_CASE strings | `REQUIRE_APPROVAL`, `TICKET_SCOPE` |
| IDs in docs | `REQ-`, `TASK-`, `INV-`, `ADR-`, `TC-`, `SEC-` | `SEC-12` |
| Test files | `<unit>.test.ts`, security tests tagged with the test id | `grant.test.ts` |
| AWS resources | `vantar-<env>-<component>` | `vantar-main-audit-events` |

One term per concept across code and docs: "decision" (not verdict), "grant" (not token, for the signed adapter authorization), "session token" and "agent token" as defined in MCP integration.

## 5. Error handling

- Expected failures (invalid input, blocked, not found, upstream throttled) are values: a typed `Result` or a discriminated union. Exceptions are for programmer errors and infrastructure faults.
- A single error taxonomy lives in `packages/contracts`: adapter errors, tool result codes and HTTP problem codes map one to one.
- In the authority path, every caught or uncaught error produces `BLOCK` with an internal reason, an audit event if possible, and a coarse agent-facing code. Never an allow.
- No empty `catch`. No swallowing. Wrap with context (`requestId`, component) and rethrow or convert.
- Every external call has a timeout and a bounded retry policy. Destructive operations are never retried blindly (see the Microsoft data flow).
- Responses never include stack traces, internal paths, Microsoft error bodies or policy text.
- Idempotency: every state-changing operation is keyed by `requestId` and uses conditional writes.

## 6. Structured logging

- One logging module, JSON lines to stdout, no `console.log` (lint rule).
- Required fields: `ts`, `level`, `service`, `event`, `requestId` (when known), `sessionId`, `agentId`, `decisionId`, `durationMs`, `errorCode`, `policyVersion`.
- Never log: tokens, grants, secrets, certificates, argument values, ticket or KB text, Graph response bodies, full user attributes, or the agent's report text. Log identifiers and digests only.
- A redaction function runs on every log object, and a test asserts it removes known sensitive keys.
- Levels: `error` for failed requests and faults, `warn` for blocked-by-integrity or throttling, `info` for lifecycle, `debug` off in `main`.
- Operational logs are not the audit record. Audit events are written separately (see [api-contracts](api-contracts.md) section 7).

## 7. Configuration and environment variables

- Configuration is read once at startup through one typed, validated module. Missing or invalid values stop the process. No scattered `process.env` reads.
- Non-secret configuration may be in environment variables. Secrets are never values in environment variables. Only the secret's ARN or name is.
- Secure defaults: `VANTAR_EXECUTION_MODE=dry-run`, deny when a setting is missing, shortest sensible TTLs.
- Frontend configuration is limited to public Amplify outputs, which contain no secrets (verify against the generated file).

Proposed variables (placeholders belong in `.env.example`):

| Variable | Purpose | Default |
|---|---|---|
| `VANTAR_ENV` | `sandbox` or `main` | none, required |
| `VANTAR_LOG_LEVEL` | Log level | `info` |
| `VANTAR_POLICY_VERSION` | Deployed policy set id (commit id) | set at build |
| `VANTAR_EXECUTION_MODE` | `dry-run` or `live` for the Intune wipe handler | `dry-run` |
| `VANTAR_SESSION_TTL_SECONDS`, `VANTAR_APPROVAL_TTL_SECONDS` | Token and approval lifetimes | short, set in config |
| `VANTAR_AUDIT_TABLE`, `VANTAR_SESSION_TABLE` | Table names | from infrastructure |
| `VANTAR_GRANT_KEY_ARN` | KMS HMAC key for grants | from infrastructure |
| `VANTAR_ADAPTER_ENTRA_ARN`, `VANTAR_ADAPTER_INTUNE_ARN`, `VANTAR_ADAPTER_KB_ARN` | Adapter Lambda ARNs | from infrastructure |
| `VANTAR_TENANT_ID`, `VANTAR_ENTRA_CLIENT_ID`, `VANTAR_INTUNE_READ_CLIENT_ID`, `VANTAR_INTUNE_WIPE_CLIENT_ID` | Tenant and app identifiers (not secrets) | none |
| `VANTAR_AGENT_ID`, `VANTAR_REGISTRY_VERIFIED_AT` | Agent registration id and UTC time of A-009 verification (not secrets) | none |
| `VANTAR_ENTRA_SECRET_ARN`, `VANTAR_INTUNE_READ_SECRET_ARN`, `VANTAR_INTUNE_WIPE_SECRET_ARN` | Secrets Manager references | none |

## 8. Secret handling

1. No secret is committed, pasted in issues or pull requests, put in a chat or AI-assistant prompt, or written to logs.
2. Runtime secrets live in Secrets Manager and are read by the one role that needs them (see the IAM model). Certificates' private keys never leave Secrets Manager except into the memory of the adapter.
3. Tests use obviously fake values prefixed `FAKE-` and never real tenant data.
4. A secret scanner runs locally (pre-commit) and in CI. A finding blocks the merge.
5. If a secret reaches the repository or a log: treat it as compromised, rotate or revoke it immediately, then clean up. Removing the commit is not enough.
6. Local development uses short-lived AWS credentials from a named profile. No long-lived keys in files.
7. `.env` files are ignored by git. `.env.example` has placeholders only.

Recommended `.gitignore` entries: `node_modules/`, `dist/`, `.env`, `.env.*` (but not `.env.example`), `*.pem`, `*.key`, `*.pfx`, `*.p12`, `.amplify/`, `coverage/`, `*.log`, `.DS_Store`, and the OpenClaw state and credentials directories if any are ever mounted into the repository folder.

## 9. Dependency management

- Keep dependencies few. Prefer the platform and standard library. Each new dependency needs a one-line justification in the pull request: purpose, maintenance, license, size, install scripts.
- The package manager is npm workspaces unless B has a documented reason to use another (the Amplify Gen 2 tooling default is npm, verify).
- Lockfile is committed. CI installs with the lockfile only (`npm ci`) and runs with install scripts disabled where the project allows it.
- Versions are pinned by the lockfile. Updates arrive as small, grouped pull requests (a weekly update bot if the GitHub configuration allows it).
- High and critical advisories block merges. A suppression needs a dated comment and an owner.
- Production dependencies in `policy-engine`, `authority-engine` and the grant code are limited to the schema validator and standard library.
- The Microsoft Graph SDK or an HTTP client for Graph is allowed only in `services/execution-adapters/*`.
- Check licenses against the repository license (Apache-2.0).

Candidates (not installed): `typescript`, `eslint` with `typescript-eslint`, `prettier`, `vitest`, `fast-check`, `ajv`, `json-schema-to-typescript`, `@modelcontextprotocol/sdk` (client for protocol tests), `aws-sdk-client-mock`, `msw` or a local mock server for Graph, `gitleaks` (secret scan), `osv-scanner` or `npm audit`, `playwright` (small UI smoke set).

## 10. Linting and formatting rules to enforce

- `no-explicit-any`, `no-floating-promises`, `no-misused-promises`, `switch-exhaustiveness-check`, `no-console`, `eqeqeq`.
- `no-restricted-imports` and `no-restricted-syntax` for: Graph hosts and SDKs outside adapters, `agent/` imports, `process.env` outside the config module, `Date.now()` and `Math.random()` outside the clock and id modules.
- Prettier for formatting. CI fails on unformatted code.

## 11. Git branching

- Trunk-based. `main` is always deployable. Every change reaches `main` through a pull request from a task branch. No direct pushes, including by administrators. Current GitHub enforcement and the recommended rules are in [pr-review-guidelines](../06-team/pr-review-guidelines.md) section 6.
- Short-lived branches (target under two days): `feat/<task-id>-<slug>`, `fix/…`, `docs/…`, `chore/…`, `sec/…` (security-sensitive).
- Merge by squash so history is linear, one commit per task.
- Tags: `contracts-vMAJOR.MINOR` for contract versions. The policy set version is the commit id recorded in `VANTAR_POLICY_VERSION`.

## 12. Commit conventions

Conventional Commits: `type(scope): summary`, summary in the imperative, 72 characters or fewer.
- Types: `feat`, `fix`, `docs`, `test`, `refactor`, `chore`, `ci`, `sec`.
- Scopes: `contracts`, `gateway`, `authority`, `policy`, `approval`, `adapters`, `mcp`, `agent`, `workspace`, `infra`, `docs`, `tests`, `ci`.
- Footer: `Refs: A-123` (a task id from the team files, required). Breaking contract changes add `BREAKING CHANGE:` and the contract version.
- No secrets, tokens or real personal data in commit messages. Signed commits are recommended if the GitHub configuration supports them.

## 13. Pull request standards

- One task per pull request, normally under about 400 changed lines excluding generated files.
- Description: what and why, how it was tested, links to the task and relevant `REQ-`, `INV-` or `ADR-` ids.
- Checklist in the template: tests added or updated, contracts unchanged or `contract-change` linked, no secrets, logs reviewed, docs updated, security impact stated (none or described), IAM or infrastructure impact stated.
- UI changes include a screenshot or short recording.
- A draft pull request is fine for early feedback. A pull request is merged only when all required checks pass.

## 14. Code review requirements

Review effort is proportional to risk. The full rules are in [pr-review-guidelines](../06-team/pr-review-guidelines.md). In short:

- **Normal changes** (documentation, README, UI, isolated non-security features, ordinary bug fixes): author self-review and passing CI. No mandatory reviewer unless another team's interface or integration is affected.
- **Security-critical changes** (authorization and Policy Engine, identity and delegation, tenant isolation, gateway and execution enforcement, approval and revalidation, IAM and security boundaries, security vulnerability fixes): Team A approval, security tests pass, no bypass path.
- **Shared contracts** (API schemas and contracts, event schemas, policy format): Team A approval. Only affected consumers review.
- No change needs review by all three members.
- Reviewers check, in order: contract and acceptance criteria, fail-closed behavior, tests that would fail without the change, secret and log hygiene, least privilege, clarity.
- Code produced with an AI assistant is held to the same standard. The author remains accountable.
## 15. Documentation standards

- One fact, one home. Link to it. Do not copy it.
- Decisions with lasting effect become ADRs. Open questions go to the decision log.
- Diagrams are Mermaid in the document that owns them.
- Status line at the top of each document. Update it when behavior changes.
