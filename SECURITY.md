# Security Policy

Vantar is a Runtime Authority layer for AI agents. It is a hackathon project under active design. There are no released versions. The security model is documented in `docs/01-architecture/trust-boundaries.md` (invariants INV-01 to INV-11).

## Reporting a vulnerability

Report privately to the maintainers. Do not open a public issue for a suspected vulnerability.

- Contact: **not yet decided.** The reporting channel depends on the GitHub repository configuration (open decision). Candidates: GitHub private vulnerability reporting, or a named maintainer address. Update this section when it is chosen.
- Include: affected component, steps to reproduce, impact, and any logs with secrets removed.
- Expect an acknowledgement from the maintainers within a few working days. Fix timelines depend on severity and the project schedule.

## Scope

In scope: the Vantar gateway, authority and policy code, approval workflow, execution adapters, workspace, infrastructure definitions, the agent harness and its configuration.

Out of scope: weaknesses in third-party services (Microsoft, AWS, OpenClaw) unless Vantar's use of them creates the issue, social engineering, and denial of service against the public demo.

## Rules for testing

- Test only against your own deployment or the project's demo environment, with permission.
- Use the ACME demonstration tenant only. Never test against a production tenant or production devices.
- Do not run the Intune wipe against any device that is not in the test-device registry.
- Do not access, copy or share data about people other than the demo users.
- Do not use real credentials in tests.

## Security principles

1. Declared permissions are not effective authority. Vantar decides at execution time: `ALLOW`, `REQUIRE_APPROVAL` or `BLOCK`.
2. Default deny. Errors, timeouts and missing data produce `BLOCK`.
3. The agent is untrusted. It holds no Microsoft credential and has no network route to Microsoft APIs or execution adapters.
4. Language-model output never authorizes an action. Instruction files (`AGENTS.md`, `SKILL.md`) are guidance, not a security boundary.
5. Approvals are bound to one request and target, single use, expiring, and revalidated before execution.
6. A blocked request never reaches an execution adapter.
7. Every decision and execution is audited. The audit store is append-only by IAM design and tamper-evident by hash chain. It is not claimed to be immutable.

## Secrets

- No secret belongs in the repository, in issues, in pull requests, in logs, or in chat and AI-assistant prompts.
- Runtime secrets are in AWS Secrets Manager. Configuration holds references only.
- A secret scan runs before commit and in CI. If a secret is exposed, treat it as compromised, revoke or rotate it first, then clean up the history.
- Report an exposed secret the same way as a vulnerability.

## Supported versions

None yet. The `main` branch is the only maintained line.

## Further reading

- `docs/05-engineering/coding-standards.md` (secret handling, logging, dependencies)
- `docs/05-engineering/testing-strategy.md` (mandatory security tests SEC-01 to SEC-16)
- `docs/02-aws/iam-security-model.md` (roles, risks)
- `docs/03-microsoft/permissions-matrix.md` (Microsoft permissions)
