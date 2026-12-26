# Security

Full model: [trust boundaries](../../docs/01-architecture/trust-boundaries.md) (invariants INV-01 to INV-11). Reporting and testing rules: [SECURITY.md](../../SECURITY.md).

## Rules for code and config

- The agent is untrusted. It never holds a Microsoft credential and has no route to Microsoft APIs or to the adapters (INV-01).
- The model never authorizes an action. Only the policy engine decides (INV-03).
- A blocked request never reaches an execution adapter (INV-06).
- Default is deny. Errors, timeouts and missing fields give `BLOCK` (INV-10).
- Every decision and execution produces an audit event (INV-11).
- Logs never contain tokens, secrets, certificate keys, argument values or raw Graph responses.

## Secrets and identity

- Secrets live in AWS Secrets Manager. Configuration holds references (ARNs), never values.
- No long-lived access keys. Use IAM Identity Center sign-in with the least-privilege role (Vantar-Developer for normal work).
- AdministratorAccess is for one-time IAM setup only, and the admin signs out afterwards.
- Cognito self sign-up is off. Only administrators create accounts (B-004).
- Test data uses `FAKE-` values. Real tenant ids and user identifiers stay out of the repository.

## Before merging

- Security-critical changes need Team A's approval and passing security tests (`tests/security/`).
- The forbidden-path check and the secret scan (gitleaks) run in CI on every pull request.
